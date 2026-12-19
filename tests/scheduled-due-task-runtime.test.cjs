'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const workerPromise = import('../worker.js').then(module => module.default);
function makeKV(seed, failChildStartLedger = false) {
  const rows = new Map(Object.entries(seed).map(([key, value]) => [key, JSON.stringify(value)]));
  return {
    rows,
    async get(key, type) {
      const value = rows.get(String(key));
      if (value == null) return null;
      return type === 'json' ? JSON.parse(value) : value;
    },
    async put(key, value) {
      if (failChildStartLedger && String(key).startsWith('evidence:ledger:schedule:')) {
        let row; try { row = JSON.parse(String(value)); } catch {}
        if (row && row.event && row.event.type === 'task_execution_started') {
          failChildStartLedger = false;
          throw new Error('injected child ledger failure');
        }
      }
      rows.set(String(key), String(value));
    },
    async delete(key) { rows.delete(String(key)); },
    async list({ prefix = '', limit = 1000 } = {}) {
      return { keys: [...rows.keys()].filter(name => name.startsWith(prefix)).slice(0, limit).map(name => ({ name })) };
    }
  };
}

test('S2/S5-CRON-RUNTIME-01: Worker.scheduled runs a due task and persists parent-linked child lifecycle evidence', async () => {
  const worker = await workerPromise;
  const task = {
    id: 'runtime-due-task', title: 'Runtime due task', prompt: 'Return a short fixed confirmation.',
    enabled: true, repeat: 'daily', timezone: 'UTC', time: '00:00', last_run_day: '', last_status: 'pending', last_result: ''
  };
  const KV = makeKV({ 'tasks:cron-user': [task] });
  const scheduledAt = Math.floor(Date.now() / 300000) * 300000;
  const pending = [];
  const env = { KV, AI: { async run() { return { response: 'cron due-task result' }; } } };
  worker.scheduled({ scheduledTime: scheduledAt }, env, { waitUntil(promise) { pending.push(promise); } });
  assert.equal(pending.length, 1);
  await pending[0];

  const savedTask = (await KV.get('tasks:cron-user', 'json'))[0];
  assert.equal(savedTask.last_status, 'ok');
  assert.equal(savedTask.last_result, 'cron due-task result');
  const records = [...KV.rows.entries()]
    .filter(([key]) => key.startsWith('execution:channel:schedule:'))
    .map(([, value]) => JSON.parse(value));
  assert.equal(records.length, 2, 'one parent Cron execution and one due-task child execution must be durable');
  const parent = records.find(record => record.execution_context.operation === 'channel.schedule.event');
  const child = records.find(record => record.events.some(event => event.source_task_id === 'runtime-due-task'));
  assert.ok(parent && child);
  assert.equal(parent.audit_status, 'complete');
  assert.equal(child.audit_status, 'complete');
  assert.equal(child.execution_context.ueap.parent_task_id, parent.task_id);
  assert.deepEqual(child.events.map(event => event.type), [
    'task_execution_started', 'intent_declared', 'authorization_decided', 'task_execution_completed'
  ]);
  const sourceBoundEvents = child.events.filter(event => event.source_task_id != null);
  assert.equal(sourceBoundEvents.length, 3);
  assert.ok(sourceBoundEvents.every(event => event.source_task_id === 'runtime-due-task'));
  assert.ok(child.events.every(event => event.correlation_id === child.execution_context.request_id));
  assert.equal(child.events.at(-1).type, 'task_execution_completed');
});

test('S2-CRON-RUNTIME-02: Worker.scheduled preserves partial child evidence and refuses model execution after child audit failure', async () => {
  const worker = await workerPromise;
  const task = {
    id: 'runtime-due-task-audit-failure', title: 'Runtime due task audit failure', prompt: 'Must not execute without durable audit.',
    enabled: true, repeat: 'daily', timezone: 'UTC', time: '00:00', last_run_day: '', last_status: 'pending', last_result: ''
  };
  const KV = makeKV({ 'tasks:cron-user': [task] }, true);
  const scheduledAt = Math.floor(Date.now() / 300000) * 300000, pending = [];
  let modelCalls = 0;
  worker.scheduled({ scheduledTime: scheduledAt }, { KV, AI: { async run() { modelCalls++; return { response: 'must not run' }; } } }, { waitUntil(promise) { pending.push(promise); } });
  await pending[0];

  assert.equal(modelCalls, 0);
  const savedTask = (await KV.get('tasks:cron-user', 'json'))[0];
  assert.equal(savedTask.last_status, 'audit_failed');
  assert.match(savedTask.last_result, /审计不可用，已拒绝执行/);
  const child = [...KV.rows.entries()]
    .filter(([key]) => key.startsWith('execution:channel:schedule:'))
    .map(([, value]) => JSON.parse(value))
    .find(record => record.events.some(event => event.source_task_id === 'runtime-due-task-audit-failure'));
  assert.ok(child);
  assert.equal(child.audit_status, 'partial');
  assert.deepEqual(child.events.map(event => event.type), ['task_execution_started']);
  assert.equal(child.pending_ledger_events.length, 1, 'the missing ledger row remains explicitly recoverable');
});
