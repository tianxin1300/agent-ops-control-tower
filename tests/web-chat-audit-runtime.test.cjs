'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const workerPromise = import('../worker.js').then(module => module.default);
function makeKV(failAtPut = 0) {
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
async function call(worker, KV, modelCalls) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'openai/gpt-oss-120b' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (target.endsWith('/chat/completions')) {
      modelCalls.push(JSON.parse(String(init.body || '{}')));
      return new Response(JSON.stringify({ choices: [{ message: { content: '你好，测试完成。' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error('unexpected external request in Worker runtime test: ' + target);
  };
  try {
  return await worker.fetch(new Request('https://worker.test/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-request-id': 'web-chat-runtime-req' },
    body: JSON.stringify({ text: '请用一句话打招呼', task_id: 'task-web-chat-runtime-task' })
  }), { KV, GROQ_API_KEY: 'runtime-test-key' }, { waitUntil() {} });
  } finally { globalThis.fetch = originalFetch; }
}
function recordFor(KV) {
  const entry = [...KV.rows.entries()].find(([key]) => key === 'execution:channel:web_chat:task-web-chat-runtime-task');
  return entry ? JSON.parse(entry[1]) : null;
}

test('S2-WEBCHAT-RUNTIME-01: Worker.fetch records intent, authorization and execution before successful model response', async () => {
  const worker = await workerPromise, KV = makeKV(), modelCalls = [];
  const response = await call(worker, KV, modelCalls);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.reply, '你好，测试完成。');
  assert.ok(modelCalls.length > 0, 'the configured Workers AI binding must be invoked through /api/chat');
  const record = recordFor(KV);
  assert.ok(record);
  assert.deepEqual(record.events.map(event => event.type), [
    'request_received', 'intent_declared', 'authorization_decided', 'execution_started', 'response_ready'
  ]);
  assert.equal(record.events[2].decision, 'allow');
  assert.equal(record.events[2].scope, 'chat_request');
  assert.equal(record.audit_status, 'complete');
  assert.ok(record.events.every(event => event.task_id === 'task-web-chat-runtime-task'));
  assert.ok(record.events.every(event => event.correlation_id === 'web-chat-runtime-req'));
});

test('S2-WEBCHAT-RUNTIME-02: Worker.fetch rejects before invoking the model when execution-start audit cannot persist', async () => {
  const worker = await workerPromise, KV = makeKV(10), modelCalls = [];
  const response = await call(worker, KV, modelCalls);
  assert.equal(response.status, 503);
  assert.equal(modelCalls.length, 0, 'no model side effect is allowed after a failed execution-start audit');
  assert.match(await response.text(), /execution audit unavailable/);
  const record = recordFor(KV);
  assert.ok(record);
  assert.equal(record.audit_status, 'complete', 'previous audit events must remain durable');
  assert.deepEqual(record.events.map(event => event.type), [
    'request_received', 'intent_declared', 'authorization_decided'
  ]);
});

test('S2-WEBCHAT-RUNTIME-03: a failed Agent tool makes the overall task red and keeps conclusion separate', async () => {
  const source = (await import('node:fs')).readFileSync(require('node:path').join(process.cwd(), 'worker.js'), 'utf8');
  const start = source.indexOf('function codeChatTerminalOutcome(');
  const end = source.indexOf('function codeChannelExecutionContext(', start);
  assert.ok(start >= 0 && end > start);
  const vm = require('node:vm');
  const sandbox = { String, Array };
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.outcome = codeChatTerminalOutcome;', sandbox);
  const failed = sandbox.outcome({ steps: [{ tool: 'get_file', ok: false, text: '403 denied' }] });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.conclusion, 'failure');
  assert.equal(failed.event_type, 'execution_failed');
  assert.equal(failed.failed_tool_count, 1);
  const success = sandbox.outcome({ steps: [{ tool: 'get_file', ok: true }] });
  assert.equal(success.status, 'completed');
  assert.equal(success.conclusion, 'success');
  const awaiting = sandbox.outcome({ awaiting: true, steps: [{ tool: 'write_file', ok: true, held: true }] });
  assert.equal(awaiting.status, 'awaiting_approval');
  assert.equal(awaiting.conclusion, null);
  const failedBeforeApproval = sandbox.outcome({ awaiting: true, steps: [{ tool: 'get_file', ok: false }, { tool: 'write_file', ok: true, held: true }] });
  assert.equal(failedBeforeApproval.status, 'failed');
  assert.equal(failedBeforeApproval.conclusion, 'failure');
  assert.match(source, /terminal\.status !== "failed"/);
});
