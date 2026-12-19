'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, createHash } = require('node:crypto');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const appPrivateKey = privateKey.export({ type: 'pkcs8', format: 'pem' });

function appEnv(kv) {
  const originalGet = kv.get.bind(kv);
  const key = 'github:app:installation:v1:' + createHash('sha256').update('owner').digest('hex');
  const record = { version: 1, user: 'owner', installation_id: '9001', account_id: '77', account_login: 'owner', github_user_id: '77', github_user_login: 'owner', selected_repository_ids: ['101'], authorized_repository_ids: ['101'] };
  kv.get = async (name, type) => String(name) === key ? record : originalGet(name, type);
  return { KV: kv, GITHUB_APP_ID: '12345', GITHUB_APP_SLUG: 'openmanus-gateway-app', GITHUB_APP_CLIENT_ID: 'Iv1.test-client-id', GITHUB_APP_CLIENT_SECRET: 'test-client-secret', GITHUB_APP_PRIVATE_KEY: appPrivateKey, CODE_OWNER: 'owner', AGENT_USER: 'owner', CODE_REPOS: 'legacy/ignored' };
}
function withAppFetch(fallback) {
  return async (input, init = {}) => {
    const url = new URL(String(input)), method = String(init.method || 'GET').toUpperCase();
    if (url.hostname === 'api.github.com' && url.pathname === '/app/installations/9001' && method === 'GET') return new Response(JSON.stringify({ id: 9001, account: { id: 77, login: 'owner' } }), { status: 200 });
    if (url.hostname === 'api.github.com' && url.pathname === '/app/installations/9001/access_tokens' && method === 'POST') return new Response(JSON.stringify({ token: 'installation-token-test', expires_at: '2099-01-01T00:00:00Z', permissions: { contents: 'read', actions: 'write', metadata: 'read' } }), { status: 200 });
    if (url.hostname === 'api.github.com' && url.pathname === '/repos/owner/app' && method === 'GET') return new Response(JSON.stringify({ id: 101, full_name: 'owner/app', name: 'app', owner: { id: 77, login: 'owner' }, private: true, default_branch: 'main' }), { status: 200 });
    if (url.hostname === 'api.github.com' && url.pathname === '/installation/repositories') return new Response(JSON.stringify({ total_count: 1, repositories: [{ id: 101, full_name: 'owner/app', name: 'app', owner: { login: 'owner' }, private: true, default_branch: 'main' }] }), { status: 200 });
    return fallback(input, init);
  };
}

async function loadWorker() {
  return (await import('../worker.js')).default;
}

function jsonValue(value, type) {
  if (value == null) return null;
  return type === 'json' && typeof value === 'string' ? JSON.parse(value) : value;
}

test('MEMORY-RUNTIME-001: /api/code does not replace project memory when KV read fails', async () => {
  const worker = await loadWorker();
  const memoryKey = 'code:memory:owner:owner/app';
  const originalMemory = JSON.stringify([{ id: 'old-memory', kind: 'chat', repo: 'owner/app', text: 'keep this', at: '2026-12-13T00:00:00.000Z' }]);
  const data = new Map([
    ['token:owner-token', 'owner'],
    [memoryKey, originalMemory]
  ]);
  const writes = [];
  const kv = {
    async get(key, type) {
      if (String(key) === memoryKey) throw new Error('injected project memory read failure');
      return jsonValue(data.get(String(key)), type);
    },
    async put(key, value) { writes.push(String(key)); data.set(String(key), String(value)); },
    async list() { return { keys: [] }; }
  };
  const originalFetch = globalThis.fetch;
  let upstreamCalls = 0;
  globalThis.fetch = withAppFetch(async () => { upstreamCalls++; throw new Error('unexpected external call'); });
  try {
    const response = await worker.fetch(new Request('https://worker.test/api/code', {
      method: 'POST',
      headers: { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '请用一句话说明项目状态' })
    }), appEnv(kv), {});
    await response.text();
    assert.equal(response.status, 502, 'code assistant should report that no model is available in this fixture');
    assert.equal(upstreamCalls, 0, 'the fixture must not call a real model or external service');
    assert.equal(data.get(memoryKey), originalMemory, 'the previous project memory must remain unchanged');
    assert.equal(writes.includes(memoryKey), false, 'no project-memory write may follow a failed read');
  } finally { globalThis.fetch = originalFetch; }
});

test('MEMORY-RUNTIME-002: OpenAI Worker.fetch does not replace chat history when KV read fails', async () => {
  const worker = await loadWorker();
  const beijingDay = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const memoryKey = 'mem:chat:owner:' + beijingDay;
  const originalMemory = JSON.stringify([{ role: 'user', text: 'keep this prior conversation', at: Date.now() - 1000 }]);
  const data = new Map([[memoryKey, originalMemory]]);
  const writes = [];
  let memoryReadFailures = 0;
  const kv = {
    async get(key, type) {
      if (String(key).startsWith('mem:chat:owner:')) {
        memoryReadFailures++;
        throw new Error('injected chat memory read failure');
      }
      return jsonValue(data.get(String(key)), type);
    },
    async put(key, value) { writes.push(String(key)); data.set(String(key), String(value)); },
    async list() { return { keys: [] }; }
  };
  const originalFetch = globalThis.fetch;
  let upstreamCalls = 0;
  globalThis.fetch = async () => { upstreamCalls++; throw new Error('unexpected external call'); };
  try {
    const response = await worker.fetch(new Request('https://worker.test/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-request-id': 'memory-read-failure-runtime' },
      body: JSON.stringify({ messages: [{ role: 'user', content: '请回答一个简单问题' }] })
    }), { KV: kv, AGENT_USER: 'owner' }, { waitUntil() {} });
    await response.text();
    assert.equal(response.status, 200, 'the chat response wrapper remains compatible while memory persistence fails closed');
    assert.ok(memoryReadFailures > 0, 'the injected KV failure must be reached through Worker.fetch');
    assert.equal(upstreamCalls, 0, 'the fixture must not call a real model or external service');
    assert.equal(data.get(memoryKey), originalMemory, 'the prior chat memory must remain unchanged');
    assert.equal(writes.some(key => key.startsWith('mem:chat:owner:')), false, 'no chat-memory write may follow a failed read');
  } finally { globalThis.fetch = originalFetch; }
});
