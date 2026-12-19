'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto').webcrypto;

async function sign(secret, timestamp, body) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`v0:${timestamp}:${body}`));
  return 'v0=' + Buffer.from(sig).toString('hex');
}

test('S5-SLACK-ENVELOPE-01: Slack event persists task, request/trace IDs, policy scope, and completion event', async () => {
  const { default: worker } = await import('../worker.js');
  const secret = 'envelope-secret';
  const rows = new Map();
  const env = {
    SLACK_SIGNING_SECRET: secret,
    SLACK_BOT_TOKEN: 'xoxb-test',
    GEMINI_API_KEY: 'gemini-test',
    KV: {
      async get(key, type) { const value = rows.get(key); return type === 'json' && typeof value === 'string' ? JSON.parse(value) : value ?? null; },
      async put(key, value) { rows.set(key, value); }
    }
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('generativelanguage.googleapis.com')) return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '已处理' }] } }] }), { status: 200 });
    if (String(url).includes('slack.com/api/chat.postMessage')) return new Response(JSON.stringify({ ok: true, ts: '2.0' }), { status: 200 });
    return original(url, options);
  };
  try {
    const body = JSON.stringify({ type: 'event_callback', event_id: 'EvEnvelope1', event: { type: 'app_mention', user: 'U1', channel: 'C1', ts: '1.0', text: '<@BOT> 你好' } });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const pending = [];
    const res = await worker.fetch(new Request('https://worker.test/api/slack/events', { method: 'POST', headers: { 'x-slack-request-timestamp': timestamp, 'x-slack-signature': await sign(secret, timestamp, body) }, body }), env, { waitUntil(p) { pending.push(p); } });
    assert.equal(res.status, 200);
    const reply = await res.json();
    assert.match(reply.task_id, /^task-/);
    assert.equal(reply.request_id, 'slack-EvEnvelope1');
    assert.equal(reply.trace_id, reply.request_id);
    await Promise.all(pending);
    const entries = [...rows.entries()].filter(([key]) => key.startsWith('execution:channel:slack:'));
    assert.equal(entries.length, 1);
    const record = JSON.parse(entries[0][1]);
    assert.equal(record.task_id, reply.task_id);
    assert.equal(record.request_id, reply.request_id);
    assert.equal(record.trace_id, reply.trace_id);
    assert.equal(record.execution_context.policy.scope.channel, 'slack');
    assert.equal(record.execution_context.policy.scope.taskKey, reply.task_id);
    assert.equal(record.execution_context.ueap.actor, 'slack:U1');
    assert.equal(record.execution_context.ueap.agent_run_id, reply.task_id);
    assert.deepEqual(record.events.map(event => event.type), ['event_received', 'reply_sent']);
    assert.ok(record.events.every(event => event.correlation_id === reply.trace_id && event.evidence_id));
    const ledger = [...rows.entries()].filter(([key]) => key.startsWith('evidence:ledger:slack:'));
    assert.equal(ledger.length, 2, 'each lifecycle event must have an independently persisted evidence record');
    assert.ok(ledger.every(([, value]) => JSON.parse(value).task_id === reply.task_id));
    assert.equal(record.status, 'completed');
  } finally { globalThis.fetch = original; }
});
