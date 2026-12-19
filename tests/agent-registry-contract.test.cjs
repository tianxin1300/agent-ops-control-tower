'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
function loadRegistry() {
  const start = worker.indexOf('const AGENT_REGISTRY_PREFIX = "agent:registry:v1:";');
  const end = worker.indexOf('async function handle(request, env, ctx)', start);
  assert.ok(start >= 0 && end > start, 'Agent registry route must be defined before the main request handler');
  const sandbox = {
    String, Number, Math, Array, JSON, Object, Date, encodeURIComponent,
    json: (body, status = 200) => ({ body, status }),
    userFromReq: async (_request, env) => env.user || ''
  };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.registry = agentRegistryRoute;', sandbox);
  return sandbox.registry;
}
function makeEnv(user) {
  const store = new Map();
  return {
    user,
    KV: {
      get: async (key, type) => { const raw = store.get(key); return raw == null ? null : type === 'json' ? JSON.parse(raw) : raw; },
      put: async (key, value) => store.set(key, value),
      delete: async key => store.delete(key),
      list: async ({ prefix }) => ({ keys: [...store.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) })
    }
  };
}
function request(method, body) {
  return { method, json: async () => body };
}
const url = new URL('https://example.test/api/agents/registry');

test('AGREG-REG-001: registry stores declared capability under authenticated account and never marks it dispatchable', async () => {
  const route = loadRegistry(), env = makeEnv('alice');
  const result = await route(request('POST', { id: 'review-agent', name: 'Review Agent', runtime: 'a2a', capabilities: ['code-review'] }), env, url);
  assert.equal(result.status, 201);
  assert.equal(result.body.agent.state, 'declared_unverified');
  assert.equal(result.body.agent.verified, false);
  assert.equal(result.body.agent.dispatchable, false);
  const listed = await route(request('GET'), env, url);
  assert.equal(listed.body.total, 1);
  assert.equal(listed.body.agents[0].name, 'Review Agent');
});

test('AGREG-REG-002: caller cannot spoof owner identity or inject endpoints and credentials', async () => {
  const route = loadRegistry(), env = makeEnv('alice');
  for (const payload of [
    { id: 'agent-one', name: 'Agent', runtime: 'mcp', capabilities: ['search'], owner_user: 'victim' },
    { id: 'agent-two', name: 'Agent', runtime: 'mcp', capabilities: ['search'], endpoint: 'https://attacker.test' },
    { id: 'agent-three', name: 'Agent', runtime: 'mcp', capabilities: ['search'], api_key: 'secret' }
  ]) {
    const result = await route(request('POST', payload), env, url);
    assert.equal(result.status, 400);
  }
});

test('AGREG-REG-003: registry records are isolated between authenticated accounts', async () => {
  const route = loadRegistry(), alice = makeEnv('alice'), bob = makeEnv('bob');
  await route(request('POST', { id: 'my-agent', name: 'Alice Agent', runtime: 'mcp', capabilities: ['search'] }), alice, url);
  const result = await route(request('GET'), bob, url);
  assert.equal(result.body.total, 0);
});

test('AGREG-REG-004: only the owning account can remove a registered Agent', async () => {
  const route = loadRegistry(), alice = makeEnv('alice'), bob = makeEnv('bob');
  await route(request('POST', { id: 'owned-agent', name: 'Owned Agent', runtime: 'local', capabilities: ['testing'] }), alice, url);
  const denied = await route(request('DELETE', { id: 'owned-agent' }), bob, url);
  assert.equal(denied.status, 404);
  const removed = await route(request('DELETE', { id: 'owned-agent' }), alice, url);
  assert.equal(removed.body.deleted, 'owned-agent');
  assert.equal((await route(request('GET'), alice, url)).body.total, 0);
});

test('AGREG-REG-005: malformed IDs, unsupported runtimes and empty capability declarations are rejected', async () => {
  const route = loadRegistry(), env = makeEnv('alice');
  const cases = [
    { id: '../escape', name: 'Bad', runtime: 'mcp', capabilities: ['search'] },
    { id: 'bad-runtime', name: 'Bad', runtime: 'http', capabilities: ['search'] },
    { id: 'no-capability', name: 'Bad', runtime: 'a2a', capabilities: [] }
  ];
  for (const payload of cases) assert.equal((await route(request('POST', payload), env, url)).status, 400);
});

test('AGREG-REG-006: persistence failure fails closed instead of reporting a saved Agent', async () => {
  const route = loadRegistry(), env = makeEnv('alice');
  env.KV.put = async () => { throw new Error('KV write unavailable'); };
  const result = await route(request('POST', { id: 'write-fails', name: 'Write Fails', runtime: 'mcp', capabilities: ['search'] }), env, url);
  assert.equal(result.status, 503);
  assert.equal(result.body.ok, false);
});

test('AGREG-REG-007: KV read and delete failures fail closed', async () => {
  const route = loadRegistry(), env = makeEnv('alice');
  env.KV.list = async () => { throw new Error('KV list unavailable'); };
  assert.equal((await route(request('GET'), env, url)).status, 503);
  env.KV.list = async () => ({ keys: [] });
  env.KV.get = async () => { throw new Error('KV read unavailable'); };
  assert.equal((await route(request('POST', { id: 'read-fails', name: 'Read Fails', runtime: 'mcp', capabilities: ['search'] }), env, url)).status, 503);
  assert.equal((await route(request('DELETE', { id: 'delete-fails' }), env, url)).status, 503);
});
