'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

function fixtureKV({ fail = false, user = 'alice', sequence = 1 } = {}) {
  const rows = new Map();
  const taskId = 'task-api-query001';
  const context = { version: 1, user: 'alice', repo: 'channel/openai_api', ref: 'events', task_id: taskId,
    operation: 'channel.openai_api.event', session: 'openai:req-api-query', policy: { ok: true, scope: { principal: 'alice', taskKey: taskId, repo: 'channel/openai_api', ref: 'events' } },
    request_id: 'req-api-query', trace_id: 'trace-api-query', ueap: { actor: 'alice', parent_task_id: '', agent_run_id: taskId, evidence_refs: [] }, at: new Date().toISOString() };
  rows.set('token:token-query', user);
  rows.set('execution:channel:openai_api:' + taskId, JSON.stringify({ audit_status: 'complete', evidence_sequence: sequence, execution_context: context }));
  for (let i = 1; i <= sequence; i++) rows.set('evidence:ledger:openai_api:' + taskId + ':' + i,
    JSON.stringify({ version: 1, evidence_id: 'trace-api-query:' + i, correlation_id: 'trace-api-query', task_id: taskId, request_id: 'req-api-query', trace_id: 'trace-api-query', execution_context: context, event: { type: 'terminal' } }));
  return { rows,
    async get(key, type) { if (fail && key !== 'agg') throw new Error('KV unavailable'); const value = rows.get(key); return type === 'json' && typeof value === 'string' ? JSON.parse(value) : value ?? null; },
    async put(key, value) { if (fail) throw new Error('KV unavailable'); rows.set(key, value); },
    async list({ prefix, limit, cursor }) {
      if (fail) throw new Error('KV unavailable');
      const matching = [...rows.keys()].filter(key => key.startsWith(prefix)), offset = Number(cursor) || 0;
      const keys = matching.slice(offset, offset + limit).map(name => ({ name })), next = offset + keys.length;
      return { list_complete: next >= matching.length, cursor: String(next), keys };
    }
  };
}

async function fetchEvidence(env, query = '') {
  const { default: worker } = await import('../worker.js');
  return worker.fetch(new Request('https://worker.test/api/code/evidence' + query), env, { waitUntil() {} });
}

const base = '?repo=channel%2Fopenai_api&task_id=task-api-query001&correlation_id=trace-api-query&request_id=req-api-query&token=token-query';

test('S2-EVIDENCE-API-01: Worker.fetch returns only the authenticated user/task/correlation evidence', async () => {
  const response = await fetchEvidence({ KV: fixtureKV() }, base);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.entries.length, 1);
  assert.equal(body.entries[0].task_id, 'task-api-query001');
});

test('S2-EVIDENCE-API-02: missing authentication and cross-user access are rejected', async () => {
  const unauthenticated = await fetchEvidence({ KV: fixtureKV() }, base.replace('&token=token-query', ''));
  assert.equal(unauthenticated.status, 401);
  const crossUser = await fetchEvidence({ KV: fixtureKV({ user: 'bob' }) }, base);
  assert.equal(crossUser.status, 404);
});

test('S2-EVIDENCE-API-03: wrong correlation yields an empty result and KV failure is fail-closed', async () => {
  const empty = await fetchEvidence({ KV: fixtureKV() }, base.replace('trace-api-query', 'trace-wrong'));
  assert.equal(empty.status, 200);
  assert.deepEqual((await empty.json()).entries, []);
  const failed = await fetchEvidence({ KV: fixtureKV({ fail: true }) }, base);
  assert.equal(failed.status, 503, 'token lookup failure must not become an evidence result');
});

test('S2-EVIDENCE-API-04: a complete primary record with a missing ledger row is rejected by Worker.fetch', async () => {
  const env = { KV: fixtureKV() };
  env.KV.rows.delete('evidence:ledger:openai_api:task-api-query001:1');
  const response = await fetchEvidence(env, base);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).ok, false);
  assert.equal(JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-api-query001')).audit_status, 'partial');
});

test('S2-EVIDENCE-API-05: Worker.fetch follows the Ledger cursor across result pages', async () => {
  const env = { KV: fixtureKV({ sequence: 2 }) };
  const first = await fetchEvidence(env, base + '&limit=1');
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.entries.length, 1);
  assert.equal(firstBody.entries[0].evidence_id, 'trace-api-query:1');
  assert.notEqual(firstBody.next_cursor, '');
  const second = await fetchEvidence(env, base + '&limit=1&cursor=' + encodeURIComponent(firstBody.next_cursor));
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.entries.length, 1);
  assert.equal(secondBody.entries[0].evidence_id, 'trace-api-query:2');
  assert.equal(secondBody.next_cursor, '');
});
