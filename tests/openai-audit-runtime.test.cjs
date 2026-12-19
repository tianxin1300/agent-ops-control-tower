'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

async function call(env, body = {}) {
  const { default: worker } = await import('../worker.js');
  return worker.fetch(new Request('https://worker.test/v1/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(body.stream ? { 'x-request-id': 'runtime-openai-stream' } : { 'x-request-id': 'runtime-openai-json' }) }, body: JSON.stringify(body)
  }), env, { waitUntil() {} });
}

function auditKV(failAtPut = 0) {
  const rows = new Map(); let puts = 0;
  return { rows,
    async get(key, type) { const value = rows.get(key); return type === 'json' && typeof value === 'string' ? JSON.parse(value) : value ?? null; },
    async put(key, value) { puts++; if (failAtPut && puts === failAtPut) throw new Error('injected audit write failure'); rows.set(key, value); },
    async list() { return { keys: [] }; }
  };
}

test('S2-OPENAI-RUNTIME-01: missing KV rejects before model execution', async () => {
  let upstreamCalled = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { upstreamCalled = true; throw new Error('model must not be called'); };
  try {
    const response = await call({});
    assert.equal(response.status, 503);
    assert.equal(upstreamCalled, false);
    assert.match(await response.text(), /execution_audit_unavailable/);
  } finally { globalThis.fetch = original; }
});

test('S2-OPENAI-RUNTIME-02: intent audit write failure rejects before model execution', async () => {
  const KV = auditKV(4); let upstreamCalled = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { upstreamCalled = true; throw new Error('model must not be called'); };
  try {
    const response = await call({ KV, messages: [{ role: 'user', content: 'test' }] });
    assert.equal(response.status, 503);
    assert.equal(upstreamCalled, false);
    assert.match(await response.text(), /execution_audit_unavailable/);
  } finally { globalThis.fetch = original; }
});

test('S2-OPENAI-RUNTIME-03: authorization audit write failure rejects before model execution', async () => {
  const KV = auditKV(7); let upstreamCalled = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { upstreamCalled = true; throw new Error('model must not be called'); };
  try {
    const response = await call({ KV, messages: [{ role: 'user', content: 'test' }] });
    assert.equal(response.status, 503);
    assert.equal(upstreamCalled, false);
    assert.match(await response.text(), /execution_audit_unavailable/);
  } finally { globalThis.fetch = original; }
});

test('S2-OPENAI-RUNTIME-04: non-streaming business JSON is withheld when terminal audit persistence fails', async () => {
  const KV = auditKV(11);
  const response = await call({ KV }, { task_id: 'runtime-terminal-json', messages: [{ role: 'user', content: 'test' }] });
  const body = await response.text();
  assert.equal(response.status, 200, 'stream wrapper returns before background completion');
  assert.match(body, /execution_audit_unavailable/);
  assert.doesNotMatch(body, /chat\.completion/);
  const taskId = response.headers.get('x-openmanus-task-id');
  const primary = JSON.parse(KV.rows.get('execution:channel:openai_api:' + taskId));
  assert.equal(primary.audit_status, 'partial');
});

test('S2-OPENAI-RUNTIME-05: SSE never emits [DONE] before terminal audit persistence succeeds', async () => {
  const KV = auditKV(11);
  const response = await call({ KV }, { task_id: 'runtime-terminal-sse', stream: true, messages: [{ role: 'user', content: 'test' }] });
  const body = await response.text();
  assert.equal(response.headers.get('content-type').includes('text/event-stream'), true);
  assert.doesNotMatch(body, /data: \[DONE\]/);
  assert.match(body, /执行审计未能完成/);
  const taskId = response.headers.get('x-openmanus-task-id');
  const primary = JSON.parse(KV.rows.get('execution:channel:openai_api:' + taskId));
  assert.equal(primary.audit_status, 'partial');
});
