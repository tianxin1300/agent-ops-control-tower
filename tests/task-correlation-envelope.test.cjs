'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '../worker.js'), 'utf8');

function loadCodeTaskRecord() {
  let eventCounter = 0;
  const start = worker.indexOf('async function codeTaskRecord(');
  const end = worker.indexOf('async function codeTaskCheckpointSnapshot(', start);
  assert.ok(start >= 0 && end > start, 'codeTaskRecord source exists');
  const sandbox = {
    String, Number, Object, Array, Set, Map, Promise, Date, JSON, RegExp, Math,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeRepoOk: () => true,
    codeTaskKey: (user, repo, taskId) => 'task:' + user + ':' + repo.toLowerCase() + ':' + taskId,
    codeTaskManifestNormalize: value => value && typeof value === 'object' ? value : null,
    codeVerificationResultNormalize: value => value && typeof value === 'object' ? value : null,
    codeDeliveryEvidenceNormalize: value => value && typeof value === 'object' ? value : null,
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: () => false,
    rand: () => 'event-' + (++eventCounter)
  };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.__record = codeTaskRecord;', sandbox);
  return sandbox.__record;
}

function memoryKV() {
  const rows = new Map();
  return {
    rows,
    async get(key) { return rows.has(key) ? rows.get(key) : null; },
    async put(key, value) { rows.set(key, JSON.parse(value)); }
  };
}

test('P0-UEAP-001: task correlation id is stable and event envelope is server-authored', async () => {
  const recordTask = loadCodeTaskRecord();
  const KV = memoryKV();
  const env = { KV };
  const id = 'task-12345678-1234-4234-9234-123456789abc';
  const first = await recordTask(env, 'user-a', 'owner/repo', id, {
    status: 'running',
    event: {
      type: 'task.created',
      schema_version: 99,
      event_id: 'forged-event',
      task_id: 'task-forged',
      correlation_id: 'corr-forged',
      at: '1970-01-01T00:00:00.000Z',
      detail: 'created'
    }
  });
  assert.equal(first.correlation_id, 'corr-' + id);
  assert.equal(first.events[0].schema_version, 1);
  assert.match(first.events[0].event_id, /^evt-/);
  assert.notEqual(first.events[0].event_id, 'forged-event');
  assert.equal(first.events[0].task_id, id);
  assert.equal(first.events[0].correlation_id, first.correlation_id);
  assert.equal(first.events[0].type, 'task.created');
  assert.notEqual(first.events[0].at, '1970-01-01T00:00:00.000Z');
  assert.equal(first.events[0].detail, 'created');

  const second = await recordTask(env, 'user-a', 'owner/repo', id, {
    stage: 'testing',
    event: { type: 'task.testing' }
  });
  assert.equal(second.correlation_id, first.correlation_id);
  assert.equal(second.events.length, 2);
  assert.equal(second.events[1].correlation_id, first.correlation_id);
  assert.notEqual(second.events[0].event_id, second.events[1].event_id);
});

test('P0-UEAP-002: child task inherits its parent correlation id without sharing task identity', async () => {
  const recordTask = loadCodeTaskRecord();
  const KV = memoryKV();
  const env = { KV };
  const parentId = 'task-parent12345678';
  const childId = 'task-child12345678';
  const parent = await recordTask(env, 'user-a', 'owner/repo', parentId, { event: { type: 'task.created' } });
  const child = await recordTask(env, 'user-a', 'owner/repo', childId, {
    parent_task_id: parentId,
    event: { type: 'task.child.created' }
  });
  assert.equal(child.task_id, childId);
  assert.equal(child.parent_task_id, parentId);
  assert.notEqual(child.task_id, parent.task_id);
  assert.equal(child.correlation_id, parent.correlation_id);
  assert.equal(child.events[0].task_id, childId);
  assert.equal(child.events[0].parent_task_id, parentId);
  assert.equal(child.events[0].correlation_id, parent.correlation_id);

  const grandchildId = 'task-grandchild123456';
  const grandchild = await recordTask(env, 'user-a', 'owner/repo', grandchildId, {
    parent_task_id: childId,
    event: { type: 'task.grandchild.created' }
  });
  assert.equal(grandchild.parent_task_id, childId);
  assert.equal(grandchild.task_id, grandchildId);
  assert.equal(grandchild.correlation_id, parent.correlation_id);
  assert.equal(grandchild.events[0].correlation_id, parent.correlation_id);
});

test('P0-UEAP-003: persisted parent lineage cannot be rewritten by later patches', async () => {
  const recordTask = loadCodeTaskRecord();
  const KV = memoryKV();
  const env = { KV };
  const parentId = 'task-parent12345678';
  const childId = 'task-child12345678';
  const otherParentId = 'task-otherparent1234';
  await recordTask(env, 'user-a', 'owner/repo', parentId, { event: { type: 'task.created' } });
  await recordTask(env, 'user-a', 'owner/repo', otherParentId, { event: { type: 'task.created' } });
  const child = await recordTask(env, 'user-a', 'owner/repo', childId, { parent_task_id: parentId });
  const updated = await recordTask(env, 'user-a', 'owner/repo', childId, {
    parent_task_id: otherParentId,
    event: { type: 'task.updated' }
  });
  assert.equal(child.parent_task_id, parentId);
  assert.equal(updated.parent_task_id, parentId);
  assert.equal(updated.events.at(-1).parent_task_id, parentId);
  assert.equal(updated.correlation_id, child.correlation_id);
});

test('P0-UEAP-004: parent correlation lookup is isolated by user and repository scope', async () => {
  const recordTask = loadCodeTaskRecord();
  const KV = memoryKV();
  const env = { KV };
  const parentId = 'task-parent12345678';
  await recordTask(env, 'user-a', 'owner/repo', parentId, { event: { type: 'task.created' } });
  const parentKey = 'task:user-a:owner/repo:' + parentId;
  KV.rows.get(parentKey).correlation_id = 'corr-user-a-private';
  const otherUserChild = await recordTask(env, 'user-b', 'owner/repo', 'task-userbchild12345', {
    parent_task_id: parentId
  });
  const otherRepoChild = await recordTask(env, 'user-a', 'other/repo', 'task-otherrepochild123', {
    parent_task_id: parentId
  });
  assert.notEqual(otherUserChild.correlation_id, 'corr-user-a-private');
  assert.notEqual(otherRepoChild.correlation_id, 'corr-user-a-private');
});

test('P0-UEAP-005: client-supplied correlation id cannot replace the persisted task correlation', async () => {
  const recordTask = loadCodeTaskRecord();
  const KV = memoryKV();
  const env = { KV };
  const id = 'task-client12345678';
  const record = await recordTask(env, 'user-a', 'owner/repo', id, {
    correlation_id: 'corr-client-controlled',
    event: { type: 'task.created' }
  });
  assert.equal(record.correlation_id, 'corr-' + id);
  assert.equal(record.events[0].correlation_id, 'corr-' + id);
});
