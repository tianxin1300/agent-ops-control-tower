'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function loadLmUserOf(userFromReq = async () => null) {
  const start = worker.indexOf('async function lmUserOf(');
  const end = worker.indexOf('async function lmLoad(', start);
  assert.ok(start >= 0 && end > start, 'lmUserOf exists');
  const sandbox = { String, Object, userFromReq };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.resolveUser = lmUserOf;', sandbox);
  return sandbox.resolveUser;
}

function loadFsMemoryUser(identityCall = async () => ({ ok: true, bound: false })) {
  const start = worker.indexOf('async function fsMemoryUser(');
  const end = worker.indexOf('async function fsAsk(', start);
  assert.ok(start >= 0 && end > start, 'fsMemoryUser exists');
  const sandbox = {
    String,
    sha256Hex: async (value) => {
      let hash = 2166136261;
      for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619) >>> 0;
      return hash.toString(16);
    },
    fsIdentityCall: identityCall
  };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.memoryUser = fsMemoryUser;', sandbox);
  return sandbox.memoryUser;
}

test('FEISHU-MEM-001: authenticated app account remains higher priority than channel identity', async () => {
  const resolve = loadLmUserOf(async () => 'web-account-42');
  const value = await resolve({}, {
    AGENT_USER: 'global-owner',
    __OPENMANUS_FEISHU_MEMORY_USER: 'feishu:sender-hash'
  }, new URL('https://worker.invalid/v1/chat/completions'), '');
  assert.equal(value, 'web-account-42');
});

test('FEISHU-MEM-002: internal Feishu sender identity overrides global AGENT_USER', async () => {
  const resolve = loadLmUserOf();
  const value = await resolve({}, {
    AGENT_USER: 'global-owner',
    __OPENMANUS_FEISHU_MEMORY_USER: 'feishu:sender-hash'
  }, new URL('https://worker.invalid/v1/chat/completions'), '');
  assert.equal(value, 'feishu:sender-hash');
});

test('FEISHU-MEM-003: missing Feishu open_id fails closed instead of falling back to AGENT_USER', async () => {
  const resolve = loadLmUserOf();
  const value = await resolve({}, {
    AGENT_USER: 'global-owner',
    __OPENMANUS_FEISHU_MEMORY_USER: ''
  }, new URL('https://worker.invalid/v1/chat/completions'), '');
  assert.equal(value, '');
});

test('FEISHU-MEM-004: Feishu memory identity is namespaced by app and sender, not exposed as raw open_id', async () => {
  const memoryUser = loadFsMemoryUser();
  const a = await memoryUser({ openId: 'ou-user-a', env: { FEISHU_APP_ID: 'app-a' } });
  const b = await memoryUser({ openId: 'ou-user-b', env: { FEISHU_APP_ID: 'app-a' } });
  const c = await memoryUser({ openId: 'ou-user-a', env: { FEISHU_APP_ID: 'app-b' } });
  assert.match(a, /^feishu:[0-9a-f]+$/);
  assert.notEqual(a, b);
  assert.notEqual(a, c);
  assert.doesNotMatch(a, /ou-user-a/);
});

test('FEISHU-MEM-005: absent sender or app identity produces no persistent memory identity', async () => {
  const memoryUser = loadFsMemoryUser();
  assert.equal(await memoryUser({ openId: '', env: { FEISHU_APP_ID: 'app-a' } }), '');
  assert.equal(await memoryUser({ openId: 'ou-user-a', env: { FEISHU_APP_ID: '' } }), '');
});

test('FEISHU-MEM-006: Feishu ask path passes an explicit internal identity, including an empty fail-closed value', () => {
  const askStart = worker.indexOf('async function fsAsk(');
  const askEnd = worker.indexOf('// ================= v98：飞书建文档', askStart);
  const ask = worker.slice(askStart, askEnd);
  assert.match(ask, /__OPENMANUS_FEISHU_MEMORY_USER:\s*String\(memoryUser\s*\|\|\s*""\)/);
  const taskStart = worker.indexOf('async function fsTAsk(');
  const taskEnd = worker.indexOf('// ================= v99f', taskStart);
  const task = worker.slice(taskStart, taskEnd);
  assert.match(task, /const memoryUser = await fsMemoryUser\(cx\)/);
  assert.match(task, /fsAsk\(cx\.request, cx\.env, cx\.ctx, q, undefined, memoryUser\)/);
});

test('FEISHU-MEM-007: explicit Feishu account binding overrides the isolated sender hash', async () => {
  const calls = [];
  const memoryUser = loadFsMemoryUser(async (_env, action, body) => {
    calls.push([action, body]);
    return { ok: true, bound: true, user_id: 'web-account-42' };
  });
  const value = await memoryUser({ openId: 'ou-user-a', env: { FEISHU_APP_ID: 'app-a' } });
  assert.equal(value, 'web-account-42');
  assert.equal(JSON.stringify(calls), JSON.stringify([['lookup-open', { app_id: 'app-a', open_id: 'ou-user-a' }]]));
});
