'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function sourceBetween(startText, endText) {
  const start = worker.indexOf(startText);
  const end = worker.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, 'source range exists: ' + startText);
  return worker.slice(start, end);
}

function policySource() {
  const shared = sourceBetween('function workbenchPolicyScopeResolve(', '\nfunction codeTaskManifestAllowsPath');
  const schema = sourceBetween('const FS_TOOL_ARGUMENT_SCHEMAS =', 'function fsToolPolicyCheck(');
  const fsPolicy = sourceBetween('function fsToolPolicyCheck(', '\nconst fsIsWrite');
  return shared + '\n' + schema + '\n' + fsPolicy;
}

function loadAdminAuth() {
  const source = sourceBetween('async function feishuAdminAuth(', '\nconst getKeys =');
  const sandbox = {
    URL, String,
    sameStr: (a, b) => String(a) === String(b),
    userFromReq: async request => {
      const token = String(request.headers.get('Authorization') || '').replace(/^Bearer\s+/, '');
      return token === 'admin-token' ? 'owner-account' : token === 'other-token' ? 'other-account' : null;
    }
  };
  vm.runInNewContext(source + '\nglobalThis.auth = feishuAdminAuth;', sandbox);
  return sandbox.auth;
}

test('FEISHU-ADMIN-001: diagnostic auth requires a bearer token and configured owner account', async () => {
  const auth = loadAdminAuth();
  const env = { AGENT_USER: 'owner-account' };
  const missing = await auth(new Request('https://gateway.test/api/feishu/logs'), env, new URL('https://gateway.test/api/feishu/logs'));
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 401);
  const other = await auth(new Request('https://gateway.test/api/feishu/logs', { headers: { Authorization: 'Bearer other-token' } }), env, new URL('https://gateway.test/api/feishu/logs'));
  assert.equal(other.ok, false);
  assert.equal(other.status, 403);
  const owner = await auth(new Request('https://gateway.test/api/feishu/logs', { headers: { Authorization: 'Bearer admin-token' } }), env, new URL('https://gateway.test/api/feishu/logs'));
  assert.equal(owner.ok, true);
  assert.equal(owner.user, 'owner-account');
});

test('FEISHU-ADMIN-002: Feishu diagnostic routes authenticate before reading logs, tables or running plans', () => {
  const targets = [
    ['async function feishuLogs(', 'async function feishuRelayLog(', 'fsLogList'],
    ['async function feishuToolCheck(', 'async function feishuBindStart(', 'fsTables'],
    ['async function feishuSelfTest(', 'async function handle(request, env, ctx)', 'fsEncryptText'],
    ['async function feishuAgentPlan(', '// ---------- 只读自检', 'fsLLMMsgs']
  ];
  for (const [start, end, sensitive] of targets) {
    const source = sourceBetween(start, end);
    const authAt = source.indexOf('feishuAdminAuth(');
    const sensitiveAt = source.indexOf(sensitive);
    assert.ok(authAt >= 0 && sensitiveAt > authAt, start + ' must authenticate before ' + sensitive);
  }
  assert.match(worker, /feishuSelfTest\(request, env\)/);
});

test('FEISHU-ADMIN-003: agent-plan rejects undeclared args before invoking a read tool', async () => {
  const policy = policySource();
  const plan = sourceBetween('async function feishuAgentPlan(', '// ---------- 只读自检');
  let calls = 0;
  const tool = { name: 'search', params: 'query: search text', write: false, run: async () => { calls++; return { ok: true, text: 'data' }; } };
  const sandbox = {
    URL, Request, Date, String, JSON, Array, Math,
    FS_BUILD: 'test', FS_AGENT_MAX_STEPS: 2, FS_TOOLS: [tool],
    WORK_SYSTEM_PROMPT: '',
    fsTables: () => ({}), workRuntime: () => '', fsAgentSystem: () => '',
    feishuAdminAuth: async () => ({ ok: true, user: 'owner-account' }),
    fsLLMMsgs: async () => JSON.stringify({ tool: 'search', args: { query: 'x', bypass: true } }),
    fsAgentParse: raw => JSON.parse(raw),
    fsIsWrite: () => false,
    fsToolRun: async (cx, tool, args) => tool.run(cx, args),
    json: body => ({ body, status: 200 })
  };
  vm.runInNewContext(policy + '\n' + plan + '\nglobalThis.plan = feishuAgentPlan;', sandbox);
  const url = new URL('https://gateway.test/api/feishu/agent-plan?text=hello');
  const result = await sandbox.plan(new Request(url), { AGENT_USER: 'owner-account' }, {}, url);
  assert.equal(calls, 0);
  assert.equal(result.body.stopped, '工具参数策略拒绝');
  assert.equal(result.body.trace[0].executed, false);
});

test('FEISHU-ADMIN-004: agent-plan still executes a valid read tool after policy approval', async () => {
  const policy = policySource();
  const plan = sourceBetween('async function feishuAgentPlan(', '// ---------- 只读自检');
  let calls = 0, round = 0;
  const tool = { name: 'search', params: 'query: search text', write: false, run: async (_cx, args) => { calls++; assert.equal(args.query, 'x'); return { ok: true, text: 'data' }; } };
  const sandbox = {
    URL, Request, Date, String, JSON, Array, Math,
    FS_BUILD: 'test', FS_AGENT_MAX_STEPS: 2, FS_TOOLS: [tool],
    WORK_SYSTEM_PROMPT: '',
    fsTables: () => ({}), workRuntime: () => '', fsAgentSystem: () => '',
    feishuAdminAuth: async () => ({ ok: true, user: 'owner-account' }),
    fsLLMMsgs: async () => ++round === 1 ? JSON.stringify({ tool: 'search', args: { query: 'x' } }) : JSON.stringify({ reply: 'done' }),
    fsAgentParse: raw => JSON.parse(raw),
    fsIsWrite: () => false,
    fsToolRun: async (cx, tool, args) => tool.run(cx, args),
    json: body => ({ body, status: 200 })
  };
  vm.runInNewContext(policy + '\n' + plan + '\nglobalThis.plan = feishuAgentPlan;', sandbox);
  const url = new URL('https://gateway.test/api/feishu/agent-plan?text=hello');
  const result = await sandbox.plan(new Request(url), { AGENT_USER: 'owner-account' }, {}, url);
  assert.equal(calls, 1);
  assert.equal(result.body.final.reply, 'done');
});


test('FEISHU-TOOL-001: file downloads use the shared Feishu origin and redirect guard', () => {
  const download = sourceBetween('async function feishuDownload(', '\nasync function feishuReadFile');
  assert.match(download, /fsFeishuFetch\(base,/);
  assert.doesNotMatch(download, /\bfetch\s*\(/);
});

test('FEISHU-TOOL-002: shared Feishu fetch blocks untrusted origins and disables redirects', async () => {
  const source = sourceBetween('const FEISHU_API_ORIGINS =', '\nconst FS_EXTERNAL_API_RULES =');
  let calls = 0, captured = null;
  const sandbox = {
    URL, String, Set,
    fetch: async (url, options) => {
      calls++; captured = { url: String(url), options };
      return { ok: true, status: 200 };
    }
  };
  vm.runInNewContext(source + '\nglobalThis.safeFetch = fsFeishuFetch;', sandbox);
  await sandbox.safeFetch('https://open.feishu.cn', '/open-apis/drive/v1/files/file-token/download', {
    headers: { Authorization: 'Bearer masked-test-token' }
  });
  assert.equal(captured.options.redirect, 'error');
  assert.equal(captured.url, 'https://open.feishu.cn/open-apis/drive/v1/files/file-token/download');
  assert.throws(() => sandbox.safeFetch('https://attacker.example', '/open-apis/drive/v1/files/file-token/download', {
    headers: { Authorization: 'Bearer masked-test-token' }
  }), /origin.*path policy/);
  assert.equal(calls, 1);
});
