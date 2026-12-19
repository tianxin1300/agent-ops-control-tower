'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const workerPromise = import('../worker.js').then(module => module.default);
function kvStore(failAtPut = 0) {
  const rows = new Map(); let puts = 0;
  return {
    rows,
    async get(key, type) {
      const value = rows.get(String(key));
      if (value == null) return null;
      return type === 'json' ? JSON.parse(String(value)) : String(value);
    },
    async put(key, value) {
      puts++;
      if (failAtPut && puts === failAtPut) throw new Error('injected audit KV write failure');
      rows.set(String(key), String(value));
    },
    async delete(key) { rows.delete(String(key)); },
    async list({ prefix = '' } = {}) { return { keys: [...rows.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) }; }
  };
}
function eventRequest() {
  return new Request('https://worker.test/api/feishu/event', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      header: { event_id: 'feishu-runtime-event-1', event_type: 'im.message.receive_v1', token: 'verify-secret' },
      event: {
        sender: { sender_type: 'user', sender_id: { open_id: 'ou_123456789' } },
        message: { message_id: 'feishu-runtime-message-1', chat_id: 'oc_runtime_chat', chat_type: 'group', message_type: 'image', content: '{}' }
      }
    })
  });
}
function getRecord(kv) {
  const entry = [...kv.rows.entries()].find(([key]) => key.startsWith('execution:channel:feishu:'));
  return entry ? JSON.parse(entry[1]) : null;
}

test('S2-FEISHU-RUNTIME-01: Worker.fetch persists distinct lifecycle events through completed webhook handling', async () => {
  const worker = await workerPromise, KV = kvStore(), pending = [];
  const response = await worker.fetch(eventRequest(), { KV, FEISHU_VERIFY_TOKEN: 'verify-secret' }, { waitUntil(promise) { pending.push(promise); } });
  assert.equal(response.status, 200);
  assert.equal(pending.length, 1);
  await pending[0];
  const record = getRecord(KV);
  assert.ok(record);
  assert.deepEqual(record.events.map(event => event.type), [
    'event_received', 'intent_declared', 'authorization_decided', 'execution_started', 'handler_completed'
  ]);
  assert.ok(record.events.every(event => event.idempotency_key === 'feishu-runtime-event-1:' + event.type));
  assert.equal(record.audit_status, 'complete');
  assert.equal(record.audit_error, '');
  assert.equal(record.execution_context.user, 'feishu:ou_123456789');
  assert.equal(record.execution_context.request_id, 'feishu-feishu-runtime-event-1');
  assert.equal(record.events.at(-1).task_id, record.task_id);
});

test('S2-FEISHU-RUNTIME-02: Worker.fetch refuses to schedule handler when intent audit persistence fails', async () => {
  const worker = await workerPromise, KV = kvStore(4); let scheduled = false;
  const response = await worker.fetch(eventRequest(), { KV, FEISHU_VERIFY_TOKEN: 'verify-secret' }, { waitUntil() { scheduled = true; } });
  assert.equal(response.status, 503);
  assert.equal(scheduled, false);
  assert.equal(await response.text(), JSON.stringify({ code: 1, msg: 'execution audit unavailable' }));
  const record = getRecord(KV);
  assert.ok(record);
  assert.equal(record.audit_status, 'complete', 'the preceding event_received record is preserved');
  assert.deepEqual(record.events.map(event => event.type), ['event_received']);
});
