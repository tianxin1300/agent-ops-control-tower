'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const profileSource = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const wrangler = fs.readFileSync(path.join(root, 'wrangler.toml'), 'utf8');

function sourceFor(name) {
  const asyncMarker = "async function " + name + "(";
  const syncMarker = "function " + name + "(";
  let start = worker.indexOf(asyncMarker), marker = asyncMarker;
  if (start < 0) { start = worker.indexOf(syncMarker); marker = syncMarker; }
  assert.ok(start >= 0, "worker function exists: " + name);
  const restStart = start + marker.length;
  const candidates = ["\nasync function ", "\nfunction ", "\nexport class "]
    .map(value => worker.indexOf(value, restStart)).filter(value => value >= 0);
  return worker.slice(start, candidates.length ? Math.min(...candidates) : worker.length);
}

function loadCodeClaimDO() {
  const start = worker.indexOf('export class CodeClaimDO {');
  const end = worker.indexOf('export class CodeRunnerDO {', start);
  assert.ok(start >= 0 && end > start, 'CodeClaimDO source exists');
  const sandbox = { URL, Request, Response, JSON, String, Number, Date, Array, Math, console, CODE_PENDING_TTL_MS: 1000, codeDeleteBranch: async () => ({ ok: true }) };
  vm.runInNewContext(worker.slice(start, end).replace('export class CodeClaimDO', 'class CodeClaimDO') + '\nglobalThis.CodeClaimDO = CodeClaimDO;', sandbox);
  return sandbox.CodeClaimDO;
}

function makeStorage() {
  const values = new Map();
  let queue = Promise.resolve();
  return {
    values,
    async get(key) { return values.get(key); },
    async put(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); },
    transaction(fn) {
      const run = queue.then(async () => {
        const draft = new Map(values);
        const txn = {
          get: async key => draft.get(key),
          put: async (key, value) => { draft.set(key, value); },
          delete: async key => { draft.delete(key); }
        };
        const result = await fn(txn);
        values.clear();
        for (const [key, value] of draft) values.set(key, value);
        return result;
      });
      queue = run.then(() => undefined, () => undefined);
      return run;
    }
  };
}

function makeDO() {
  const storage = makeStorage();
  const DO = loadCodeClaimDO();
  return { instance: new DO({ storage }, {}), storage };
}

async function doCall(instance, action, body) {
  const response = await instance.fetch(new Request('https://code-claims/feishu-identity-' + action, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
  }));
  return { status: response.status, data: await response.json() };
}

test('FEISHU-ID-001: existing CODE_CLAIMS namespace hosts identity registry; no new DO namespace or KV binding is added', () => {
  assert.ok(wrangler.includes('name = "CODE_CLAIMS"'));
  assert.equal(wrangler.includes('name = "FEISHU_IDENTITY"'), false);
  assert.ok(worker.includes('idFromName("feishu:identity-registry")'));
  assert.equal(worker.slice(worker.indexOf('async function fsIdentityCall'), worker.indexOf('async function fsFeishuMemoryUser')).includes("env.KV.put"), false);
});

test('FEISHU-ID-002: binding challenge is one-time, hashed, and expires after five minutes', async () => {
  const { instance } = makeDO();
  const hash = 'a'.repeat(64), now = Date.now();
  const started = await doCall(instance, 'start', { user_id: 'account-a', code_hash: hash, expires_at: now + 300000 });
  assert.equal(started.status, 200);
  assert.equal(started.data.ok, true);
  assert.equal(started.data.expires_at, now + 300000);
  const pending = await instance.storage.get('feishu:pending:code:' + hash);
  assert.equal(pending.user_id, 'account-a');
  assert.equal(pending.code, undefined, 'raw binding code must never be stored');
  const open = await doCall(instance, 'redeem', { app_id: 'app-a', open_id: 'ou_123456789', code_hash: hash });
  assert.equal(open.status, 200);
  assert.equal(open.data.ok, true);
  const replay = await doCall(instance, 'redeem', { app_id: 'app-a', open_id: 'ou_123456789', code_hash: hash });
  assert.equal(replay.status, 410);
  assert.equal(replay.data.expired, true);
});

test('FEISHU-ID-003: one Feishu open_id and one aggregate account cannot be linked to different counterparts', async () => {
  const { instance } = makeDO();
  const hashA = 'b'.repeat(64), hashB = 'c'.repeat(64), now = Date.now();
  await doCall(instance, 'start', { user_id: 'account-a', code_hash: hashA, expires_at: now + 300000 });
  await doCall(instance, 'redeem', { app_id: 'app-a', open_id: 'ou_123456789', code_hash: hashA });
  await doCall(instance, 'start', { user_id: 'account-b', code_hash: hashB, expires_at: now + 300000 });
  const sameOpen = await doCall(instance, 'redeem', { app_id: 'app-a', open_id: 'ou_123456789', code_hash: hashB });
  assert.equal(sameOpen.status, 409);
  assert.equal(sameOpen.data.conflict, 'open_id_bound');
  const hashC = 'd'.repeat(64);
  const startSameUser = await doCall(instance, 'start', { user_id: 'account-a', code_hash: hashC, expires_at: now + 300000 });
  assert.equal(startSameUser.status, 409, 'an already-bound account cannot start a second binding');
});

test('FEISHU-ID-004: DO transactions serialize competing claims for the same Feishu identity', async () => {
  const { instance } = makeDO();
  const now = Date.now(), hashA = 'e'.repeat(64), hashB = 'f'.repeat(64);
  await doCall(instance, 'start', { user_id: 'account-a', code_hash: hashA, expires_at: now + 300000 });
  await doCall(instance, 'start', { user_id: 'account-b', code_hash: hashB, expires_at: now + 300000 });
  const results = await Promise.all([
    doCall(instance, 'redeem', { app_id: 'app-a', open_id: 'ou_race123456', code_hash: hashA }),
    doCall(instance, 'redeem', { app_id: 'app-a', open_id: 'ou_race123456', code_hash: hashB })
  ]);
  assert.equal(results.filter(x => x.data.ok).length, 1);
  assert.equal(results.filter(x => x.data.conflict === 'open_id_bound').length, 1);
});

test('FEISHU-ID-005: lookup and explicit unbind update both directions atomically', async () => {
  const { instance } = makeDO();
  const hash = '1'.repeat(64), now = Date.now();
  await doCall(instance, 'start', { user_id: 'account-a', code_hash: hash, expires_at: now + 300000 });
  await doCall(instance, 'redeem', { app_id: 'app-a', open_id: 'ou_123456789', code_hash: hash });
  const byOpen = await doCall(instance, 'lookup-open', { app_id: 'app-a', open_id: 'ou_123456789' });
  const byUser = await doCall(instance, 'lookup-user', { user_id: 'account-a' });
  assert.equal(byOpen.data.user_id, 'account-a');
  assert.equal(byUser.data.open_id, 'ou_123456789');
  const removed = await doCall(instance, 'unbind', { user_id: 'account-a' });
  assert.equal(removed.data.unbound, true);
  assert.equal((await doCall(instance, 'lookup-open', { app_id: 'app-a', open_id: 'ou_123456789' })).data.bound, false);
  assert.equal((await doCall(instance, 'lookup-user', { user_id: 'account-a' })).data.bound, false);
});

test('FEISHU-ID-006: Feishu memory resolution fails closed and never reads or writes KV', async () => {
  const calls = [];
  const fn = sourceFor('fsFeishuMemoryUser');
  const sandbox = { fsMemoryUser: async ({ env, openId }) => { if (openId) calls.push([env.FEISHU_APP_ID, openId]); return openId ? 'account-a' : ''; } };
  vm.runInNewContext(fn + '\nglobalThis.resolve = fsFeishuMemoryUser;', sandbox);
  const env = { FEISHU_APP_ID: "app-a", KV: { get: async () => { throw new Error('KV must not be used'); }, put: async () => { throw new Error('KV must not be used'); } } };
  assert.equal(await sandbox.resolve(env, 'ou_123456789'), 'account-a');
  assert.equal(await sandbox.resolve(env, ''), '');
  assert.deepEqual(calls, [['app-a', 'ou_123456789']]);
  const failSandbox = { fsMemoryUser: async () => '' };
  vm.runInNewContext(fn + '\nglobalThis.resolve = fsFeishuMemoryUser;', failSandbox);
  assert.equal(await failSandbox.resolve(env, 'ou_123456789'), '');
});

test('FEISHU-ID-007: binding commands are private-chat only and redact codes before logs', () => {
  const commandFn = sourceFor('fsBindingCommand');
  const redactFn = sourceFor('fsRedactBindingText');
  const sandbox = { String, RegExp, fsStripAt: (value) => String(value).replace("@openmanus ", "") };
  vm.runInNewContext(commandFn + '\n' + redactFn + '\nglobalThis.api = { fsBindingCommand, fsRedactBindingText };', sandbox);
  const code = 'a'.repeat(48);
  assert.equal(sandbox.api.fsBindingCommand('@openmanus 绑定 ' + code).code, code);
  assert.equal(sandbox.api.fsBindingCommand('绑定 ' + code + ' extra').malformed, true);
  assert.equal(sandbox.api.fsBindingCommand('请帮我绑定飞书'), null);
  assert.equal(sandbox.api.fsRedactBindingText('绑定 ' + code), '绑定 [redacted]');
  assert.doesNotMatch(sandbox.api.fsRedactBindingText('绑定 ' + code), new RegExp(code));
});

test('FEISHU-ID-008: binding redeem sends only a hash to the identity registry', async () => {
  const code = 'b'.repeat(48), expectedHash = 'c'.repeat(64), calls = [];
  const sandbox = {
    String, RegExp,
    fsBindingCodeHash: async value => value === code ? expectedHash : '',
    fsIdentityCall: async (_env, action, body) => { calls.push([action, body]); return { ok: true }; }
  };
  vm.runInNewContext(sourceFor('fsBindingRedeem') + '\nglobalThis.redeem = fsBindingRedeem;', sandbox);
  const result = await sandbox.redeem({ FEISHU_APP_ID: 'app-a' }, 'ou_123456789', code);
  assert.equal(result.ok, true);
  assert.equal(JSON.stringify(calls), JSON.stringify([['redeem', { app_id: 'app-a', open_id: 'ou_123456789', code_hash: expectedHash }]]));
  assert.doesNotMatch(JSON.stringify(calls), new RegExp(code));
});

test('FEISHU-ID-009: account binding endpoints require a Bearer login token, never a URL token', async () => {
  const sandbox = {
    String, RegExp,
    userFromReq: async () => 'account-a'
  };
  vm.runInNewContext(sourceFor('fsBindingAuthUser') + '\nglobalThis.authUser = fsBindingAuthUser;', sandbox);
  const url = new URL('https://example.test/api/feishu/bind?token=leaked');
  const noBearer = new Request(url);
  assert.equal(await sandbox.authUser(noBearer, {}, url), '');
  const withBearer = new Request(url, { headers: { Authorization: 'Bearer safe-token' } });
  assert.equal(await sandbox.authUser(withBearer, {}, url), 'account-a');
});

test('FEISHU-ID-010: profile settings expose generate, copy, status and explicit unbind controls', () => {
  const start = profileSource.indexOf('if (view === "profile")');
  const end = profileSource.indexOf('} else if (view === "code-preferences")', start);
  const profile = profileSource.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(profile, /飞书账号绑定/);
  assert.ok(profile.includes("/api/feishu/bind/start"));
  assert.ok(profile.includes("copy(data.code)"));
  assert.ok(profile.includes("解除飞书绑定"));
  assert.ok(profile.includes("/api/feishu/bind"));
  assert.ok(profile.includes('method: "DELETE"'));
  assert.ok(profile.includes("绑定码"));
  assert.equal(profile.includes("location.search") || profile.includes("location.href") || profile.includes("URLSearchParams"), false);
});
