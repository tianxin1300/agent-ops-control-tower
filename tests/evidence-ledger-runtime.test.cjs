'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'worker.js'), 'utf8');
const start = source.indexOf('const CODE_CHANNEL_RECORD_LOCKS = new Map();');
const end = source.indexOf('\n// ================= Slack 渠道集成', start);
assert.ok(start >= 0 && end > start);
const sandbox = { Date, console, Map, Promise, String, Number, Math, Array, Object, Set,
  codeExecutionContextNormalize: value => value,
  codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '' };
vm.runInNewContext(source.slice(start, end) + '\n' +
  'globalThis.record = codeChannelExecutionRecord; globalThis.read = codeChannelExecutionLedgerRead; globalThis.recover = codeChannelExecutionLedgerRecover; globalThis.query = codeChannelExecutionEvidenceQuery; globalThis.isComplete = codeChannelExecutionLedgerIsComplete;', sandbox);

function context(user = 'alice', task = 'task-ledger-1', request = 'req-ledger-1') {
  return { version: 1, user, repo: 'channel/openai_api', ref: 'events', task_id: task,
    operation: 'channel.openai_api.event', session: 'openai:' + request,
    policy: { ok: true, scope: { principal: user, taskKey: task, repo: 'channel/openai_api', ref: 'events' } },
    request_id: request, trace_id: request, ueap: { actor: user, parent_task_id: '', agent_run_id: task, evidence_refs: [] }, at: new Date().toISOString() };
}
function kv(fail = () => false) {
  const rows = new Map();
  return { rows,
    async get(key, type) { if (fail('get', key)) throw new Error('get failed'); const v = rows.get(key); return type === 'json' && typeof v === 'string' ? JSON.parse(v) : v ?? null; },
    async put(key, value) { if (fail('put', key, value)) throw new Error('put failed'); rows.set(key, value); },
    async list({ prefix, limit, cursor }) {
      const matching = [...rows.keys()].filter(k => k.startsWith(prefix)), offset = Number(cursor) || 0;
      const keys = matching.slice(offset, offset + limit).map(name => ({ name })), next = offset + keys.length;
      return { list_complete: next >= matching.length, cursor: String(next), keys };
    }
  };
}

test('S5-LEDGER-RUNTIME-01: evidence sequence survives more than 100 events without overwriting ledger rows', async () => {
  const env = { KV: kv() }, cx = context();
  for (let i = 1; i <= 125; i++) assert.ok(await sandbox.record(env, cx, { type: 'step', event_id: 'event-' + i }, { status: 'accepted' }));
  const primary = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1'));
  assert.equal(primary.evidence_sequence, 125);
  assert.equal(primary.events.length, 100);
  assert.equal(env.KV.rows.size, 126);
  assert.ok(env.KV.rows.has('evidence:ledger:openai_api:task-ledger-1:1'));
  assert.ok(env.KV.rows.has('evidence:ledger:openai_api:task-ledger-1:125'));
});

test('S5-LEDGER-RUNTIME-02: duplicate retries and concurrent events do not reuse evidence numbers', async () => {
  const env = { KV: kv() }, cx = context(), duplicate = { type: 'retryable', event_id: 'same-event' };
  const first = await sandbox.record(env, cx, duplicate, {});
  const replay = await sandbox.record(env, cx, duplicate, {});
  assert.equal(replay.evidence_sequence, first.evidence_sequence);
  await Promise.all(Array.from({ length: 40 }, (_, i) => sandbox.record(env, cx, { type: 'parallel', event_id: 'parallel-' + i }, {})));
  const primary = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1'));
  assert.equal(primary.evidence_sequence, 41);
  const ids = [...env.KV.rows.keys()].filter(k => k.startsWith('evidence:ledger:')).map(k => k.split(':').pop());
  assert.equal(new Set(ids).size, 41);
});

test('S2-LEDGER-RUNTIME-03: primary success plus ledger failure is partial and returns failure', async () => {
  const env = { KV: kv((op, key) => op === 'put' && key.startsWith('evidence:ledger:')) }, cx = context();
  assert.equal(await sandbox.record(env, cx, { type: 'terminal', event_id: 'terminal-1' }, { status: 'completed' }), null);
  const primary = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1'));
  assert.equal(primary.audit_status, 'partial');
  assert.equal(primary.audit_error, 'evidence_ledger_write_failed');
});

test('S2-LEDGER-RUNTIME-04: ledger read is scoped by task, correlation, repository and user', async () => {
  const env = { KV: kv() }, alice = context('alice', 'task-a', 'trace-a'), bob = context('bob', 'task-a', 'trace-a');
  await sandbox.record(env, alice, { type: 'visible', event_id: 'alice-1' }, {});
  await sandbox.record(env, bob, { type: 'foreign', event_id: 'bob-1' }, {});
  const rows = await sandbox.read(env, alice, 100);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].execution_context.user, 'alice');
  assert.equal(rows[0].event.type, 'visible');
});

test('S2-LEDGER-RUNTIME-05: partial ledger can recover missing rows without declaring completeness early', async () => {
  let failLedger = true;
  const env = { KV: kv((op, key) => failLedger && op === 'put' && key.startsWith('evidence:ledger:')) }, cx = context();
  assert.equal(await sandbox.record(env, cx, { type: 'terminal', event_id: 'recover-1' }, { status: 'completed' }), null);
  const partial = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1'));
  assert.equal(partial.audit_status, 'partial');
  failLedger = false;
  assert.ok(await sandbox.recover(env, cx));
  const complete = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1'));
  assert.equal(complete.audit_status, 'complete');
  assert.ok(env.KV.rows.has('evidence:ledger:openai_api:task-ledger-1:1'));
});

test('S2-LEDGER-RUNTIME-06: formal evidence query enforces user, repo, task, correlation and request binding', async () => {
  const env = { KV: kv() }, cx = context('alice', 'task-query001', 'req-query');
  await sandbox.record(env, cx, { type: 'visible', event_id: 'query-1' }, {});
  const ok = await sandbox.query(env, { user: 'alice', repo: 'channel/openai_api', taskId: 'task-query001', correlationId: 'req-query', requestId: 'req-query', limit: 10 });
  assert.equal(ok.ok, true);
  assert.equal(ok.entries.length, 1);
  const crossUser = await sandbox.query(env, { user: 'bob', repo: 'channel/openai_api', taskId: 'task-query001', correlationId: 'req-query', requestId: 'req-query' });
  assert.equal(crossUser.status, 404);
  const wrongCorrelation = await sandbox.query(env, { user: 'alice', repo: 'channel/openai_api', taskId: 'task-query001', correlationId: 'wrong', requestId: 'req-query' });
  assert.equal(wrongCorrelation.entries.length, 0);
  const missingBinding = await sandbox.query(env, { user: 'alice', repo: 'channel/openai_api', taskId: 'task-query001', correlationId: 'req-query' });
  assert.equal(missingBinding.status, 400);
});

test('S2-LEDGER-RUNTIME-07: formal query refuses a partial primary record', async () => {
  const env = { KV: kv((op, key) => op === 'put' && key.startsWith('evidence:ledger:')) }, cx = context();
  assert.equal(await sandbox.record(env, cx, { type: 'terminal', event_id: 'partial-query' }, {}), null);
  const result = await sandbox.query(env, { user: 'alice', repo: 'channel/openai_api', taskId: 'task-ledger-1', correlationId: 'req-ledger-1', requestId: 'req-ledger-1' });
  assert.equal(result.reason, 'evidence_partial');
  assert.equal(result.status, 503);
});

test('S2-LEDGER-RUNTIME-08: formal query recovers a recoverable partial record before returning evidence', async () => {
  let failLedger = true;
  const env = { KV: kv((op, key) => failLedger && op === 'put' && key.startsWith('evidence:ledger:')) }, cx = context();
  assert.equal(await sandbox.record(env, cx, { type: 'terminal', event_id: 'query-recover-1' }, {}), null);
  failLedger = false;
  const result = await sandbox.query(env, { user: 'alice', repo: 'channel/openai_api', taskId: 'task-ledger-1', correlationId: 'req-ledger-1', requestId: 'req-ledger-1' });
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 1);
  assert.equal(JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1')).audit_status, 'complete');
});

test('S2-LEDGER-RUNTIME-09: formal query recovers when the ledger exists but final primary write failed', async () => {
  let failFinalPrimary = true;
  const env = { KV: kv((op, key, value) => {
    if (!failFinalPrimary || op !== 'put' || !key.startsWith('execution:channel:')) return false;
    try { return JSON.parse(value).audit_status === 'complete'; } catch { return false; }
  }) }, cx = context();
  assert.equal(await sandbox.record(env, cx, { type: 'terminal', event_id: 'pending-recover-1' }, { status: 'completed' }), null);
  const pending = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1'));
  assert.equal(pending.audit_status, 'pending');
  assert.ok(env.KV.rows.has('evidence:ledger:openai_api:task-ledger-1:1'));
  failFinalPrimary = false;
  const result = await sandbox.query(env, { user: 'alice', repo: 'channel/openai_api', taskId: 'task-ledger-1', correlationId: 'req-ledger-1', requestId: 'req-ledger-1' });
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 1);
  assert.equal(JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1')).audit_status, 'complete');
});

test('S2-LEDGER-RUNTIME-10: an early missing ledger row remains recoverable after the primary event window rolls over', async () => {
  let failFirstLedgerRow = true;
  const env = { KV: kv((op, key) => op === 'put' && failFirstLedgerRow && key === 'evidence:ledger:openai_api:task-ledger-1:1') }, cx = context();
  assert.equal(await sandbox.record(env, cx, { type: 'step', event_id: 'rollover-1' }, {}), null);
  for (let i = 2; i <= 105; i++) {
    assert.equal(await sandbox.record(env, cx, { type: 'step', event_id: 'rollover-' + i }, {}), null);
  }
  const partial = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1'));
  assert.equal(partial.audit_status, 'partial');
  assert.equal(partial.evidence_sequence, 105);
  assert.equal(partial.events.length, 100);
  assert.equal(partial.events.some(event => event.evidence_id === 'req-ledger-1:1'), false);
  assert.ok(partial.pending_ledger_events.some(event => event.evidence_id === 'req-ledger-1:1'));
  failFirstLedgerRow = false;
  const result = await sandbox.query(env, { user: 'alice', repo: 'channel/openai_api', taskId: 'task-ledger-1', correlationId: 'req-ledger-1', requestId: 'req-ledger-1', limit: 100 });
  assert.equal(result.ok, true);
  assert.equal(env.KV.rows.has('evidence:ledger:openai_api:task-ledger-1:1'), true);
  const complete = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-ledger-1'));
  assert.equal(complete.audit_status, 'complete');
  assert.deepEqual(complete.pending_ledger_events, []);
});

test('S2-LEDGER-RUNTIME-11: completeness verification follows KV cursor pages beyond 1000 ledger rows', async () => {
  const env = { KV: kv() }, cx = context(), prefix = 'evidence:ledger:openai_api:' + cx.task_id + ':';
  for (let i = 1; i <= 1001; i++) env.KV.rows.set(prefix + i, JSON.stringify({
    evidence_id: 'req-ledger-1:' + i, correlation_id: 'req-ledger-1', task_id: cx.task_id,
    request_id: cx.request_id, trace_id: cx.trace_id, execution_context: cx
  }));
  assert.equal(await sandbox.isComplete(env, cx, 1001), true);
  env.KV.rows.delete(prefix + 1001);
  assert.equal(await sandbox.isComplete(env, cx, 1001), false);
});
