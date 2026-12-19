'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function loadAgentRoutes() {
  const agReStart = worker.indexOf('const AG_RE = ');
  const agReEnd = worker.indexOf(';', agReStart) + 1;
  const authStart = worker.indexOf('async function userFromReq(request, env, url, bodyToken) {');
  const authEnd = worker.indexOf('const getKeys =', authStart);
  const routeStart = worker.indexOf('const AGENT_TOOL_CAPABILITIES = Object.freeze({');
  const routeEnd = worker.indexOf('// ---- v92', routeStart);
  assert.ok(agReStart >= 0 && agReEnd > agReStart, 'service-key route allowlist exists');
  assert.ok(authStart >= 0 && authEnd > authStart, 'userFromReq exists');
  assert.ok(routeStart >= 0 && routeEnd > routeStart, 'Dify capability table and routes exist');
  const calls = [];
  const sandbox = {
    Request, Response, URL, JSON, String, Object, Array, RegExp,
    sameStr: (a, b) => String(a) === String(b),
    sha256Hex: async value => 'hash:' + value,
    json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
    agSearch: async (env, body) => { calls.push({ kind: 'search', body }); return { items: [] }; },
    agTodo: async (env, user, action, body) => { calls.push({ kind: 'todo', user, action, body }); return { msg: 'ok' }; },
    agNote: async (env, user, action, body) => { calls.push({ kind: 'note', user, action, body }); return { msg: 'ok' }; },
    agMap: async (env, action, body) => { calls.push({ kind: 'map', action, body }); return { text: 'ok' }; },
    agCronReminders: async (env, opts) => { calls.push({ kind: 'cron', opts }); return { ok: true }; },
    difyChat: async (env, user, query, convKey) => { calls.push({ kind: 'chat', user, query, convKey }); return { answer: 'ok' }; }
  };
  const env = {
    AGENT_USER: 'owner-account', AGENT_TOOL_KEY: 'service-secret', AGENT_OPEN: '1',
    KV: { get: async key => key === 'token:account-token' ? 'alice-account' : null }
  };
  vm.runInNewContext(worker.slice(agReStart, agReEnd) + '\n' + worker.slice(authStart, authEnd) + '\n' + worker.slice(routeStart, routeEnd) + '\nglobalThis.route = agentRoutes; globalThis.capabilities = AGENT_TOOL_CAPABILITIES;', sandbox);
  return { route: sandbox.route, capabilities: sandbox.capabilities, env, calls };
}
async function call(route, env, pathName, method = 'POST', token = '', body = {}, query = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const req = new Request('https://gateway.test' + pathName + query, {
    method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined
  });
  return await route(req, env, new URL(req.url), pathName);
}

test('DIFY-BOUNDARY-001: tool routes fail closed without bearer even when AGENT_USER and AGENT_OPEN are set', async () => {
  const { route, env, calls } = loadAgentRoutes();
  const res = await call(route, env, '/api/agent/tool/todo/add', 'POST', '', { text: 'x' });
  assert.equal(res.status, 401); assert.equal(calls.length, 0);
});
test('DIFY-BOUNDARY-002: query/body tokens and GET cannot invoke Agent side effects', async () => {
  const { route, env, calls } = loadAgentRoutes();
  const get = await call(route, env, '/api/agent/cron/run', 'GET', '', {}, '?token=account-token');
  assert.equal(get.status, 405);
  const body = await call(route, env, '/api/agent/tool/todo/add', 'POST', '', { text: 'x', token: 'account-token' });
  assert.equal(body.status, 401); assert.equal(calls.length, 0);
});
test('DIFY-BOUNDARY-003: service bearer maps to fixed AGENT_USER, not caller-supplied user_id', async () => {
  const { route, env, calls } = loadAgentRoutes();
  const spoof = await call(route, env, '/api/agent/tool/todo/add', 'POST', 'service-secret', { text: 'x', user_id: 'victim-account' });
  assert.equal(spoof.status, 400); assert.equal(calls.length, 0);
  const res = await call(route, env, '/api/agent/tool/todo/add', 'POST', 'service-secret', { text: 'x' });
  assert.equal(res.status, 200); assert.equal(calls[0].user, 'owner-account');
  assert.equal(Object.hasOwn(calls[0].body, 'user_id'), false);
});
test('DIFY-BOUNDARY-004: service principal cannot invoke destructive account-only tools', async () => {
  const { route, env, calls } = loadAgentRoutes();
  const res = await call(route, env, '/api/agent/tool/todo/clear', 'POST', 'service-secret', {});
  assert.equal(res.status, 403); assert.equal(calls.length, 0);
});
test('DIFY-BOUNDARY-005: service principal cannot impersonate an account in Dify chat', async () => {
  const { route, env, calls } = loadAgentRoutes();
  const res = await call(route, env, '/api/agent/chat', 'POST', 'service-secret', { query: 'hello' });
  assert.equal(res.status, 401); assert.equal(calls.length, 0);
});
test('DIFY-BOUNDARY-006: account bearer binds Dify conversation to authenticated user', async () => {
  const { route, env, calls } = loadAgentRoutes();
  const res = await call(route, env, '/api/agent/chat', 'POST', 'account-token', { query: 'hello', project_id: 'session-a' });
  assert.equal(res.status, 200); assert.equal(calls[0].user, 'alice-account');
  assert.equal(calls[0].convKey, 'session-a');
});
test('DIFY-BOUNDARY-007: unknown routes and unsupported methods are denied', async () => {
  const { route, env } = loadAgentRoutes();
  const unknown = await call(route, env, '/api/agent/tool/unknown', 'POST', 'account-token', {});
  assert.equal(unknown.status, 404);
  const method = await call(route, env, '/api/agent/tool/search', 'GET', 'account-token', {});
  assert.equal(method.status, 405);
});
test('DIFY-BOUNDARY-008: capability table distinguishes read/write/destructive/external-send scopes', () => {
  const { capabilities } = loadAgentRoutes();
  assert.equal(capabilities['/api/agent/tool/search'], 'account_or_service:read');
  assert.equal(capabilities['/api/agent/tool/todo/add'], 'account_or_service:write');
  assert.equal(capabilities['/api/agent/tool/todo/clear'], 'account:destructive');
  assert.equal(capabilities['/api/agent/cron/run'], 'account_or_service:external-send');
  assert.equal(capabilities['/api/translate'], 'account_or_service:translate');
});
test('DIFY-BOUNDARY-009: OpenAPI declares bearer security and fixed service principal boundary', () => {
  const start = worker.indexOf('const OPENMANUS_TOOLS_YAML = ');
  const end = worker.indexOf(';\n// ================= /v90', start) + 1;
  assert.ok(start >= 0 && end > start);
  const sandbox = {};
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.yaml = OPENMANUS_TOOLS_YAML;', sandbox);
  assert.match(sandbox.yaml, /^security:\n  - OpenManusBearer: \[\]/m);
  assert.match(sandbox.yaml, /OpenManusBearer:\n      type: http\n      scheme: bearer/);
  assert.match(sandbox.yaml, /AGENT_TOOL_KEY/);
  assert.match(sandbox.yaml, /固定 AGENT_USER 服务身份/);
});
test('DIFY-BOUNDARY-010: translate rejects anonymous and body-token fallback', () => {
  const start = worker.indexOf('if (path === "/api/translate" && request.method === "POST")');
  const end = worker.indexOf('// ---- v29', start);
  assert.ok(start >= 0 && end > start);
  const source = worker.slice(start, end);
  assert.match(source, /Authorization/);
  assert.match(source, /userFromReq\(request, env, url, ""\)/);
  assert.match(source, /const b = await request\.json\(\)/);
  assert.match(source, /const text = String\(b\.text/);
  assert.doesNotMatch(source, /AGENT_OPEN|const anon|b\.token/);
});
test('DIFY-BOUNDARY-011: service principal can use only explicitly granted external-send capability', async () => {
  const { route, env, calls } = loadAgentRoutes();
  const res = await call(route, env, '/api/agent/cron/run', 'POST', 'service-secret', {});
  assert.equal(res.status, 200); assert.equal(calls[0].kind, 'cron');
});


test('DIFY-BOUNDARY-012: non-object JSON bodies fail closed before tool side effects', async () => {
  for (const body of [null, [], 'not-an-object', 7]) {
    const { route, env, calls } = loadAgentRoutes();
    const res = await call(route, env, '/api/agent/tool/todo/add', 'POST', 'service-secret', body);
    assert.equal(res.status, 400);
    assert.equal(calls.length, 0);
  }
});
test('DIFY-BOUNDARY-013: translate rejects non-object JSON bodies before model calls', () => {
  const start = worker.indexOf('if (path === "/api/translate" && request.method === "POST")');
  const end = worker.indexOf('// ---- v29', start);
  assert.ok(start >= 0 && end > start);
  const source = worker.slice(start, end);
  assert.match(source, /const b = await request\.json\(\)\.catch\(\(\) => null\)/);
  assert.match(source, /if \(!b \|\| typeof b !== "object" \|\| Array\.isArray\(b\)\)/);
});
