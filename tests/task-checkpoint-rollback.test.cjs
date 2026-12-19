'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const repo = 'tianxin1300/openmanus-gateway';
const taskId = 'task-12345678-1234-4234-9234-123456789abc';
const baseSha = 'a'.repeat(40);
const originalBlob = 'b'.repeat(40);

function loadTaskRecord() {
  const start = worker.indexOf('async function codeTaskRecord(');
  const end = worker.indexOf('async function codeTaskCheckpointSnapshot(', start);
  assert.ok(start >= 0 && end > start);
  const rows = new Map();
  const sandbox = {
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeTaskKey: (user, scope, id) => 'task:' + user + ':' + scope + ':' + id,
    codeRepoOk: (_env, value) => value === repo,
    codeVerifyRef: value => typeof value === 'string' && /^[A-Za-z0-9._/-]{1,120}$/.test(value) && !value.includes('..'),
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: value => String(value || '').includes('.env') || String(value || '').includes('secrets/'),
    Date, String, Object, Array, Set, Map, JSON
  };
  sandbox.env = { KV: {
    get: async key => rows.get(key) || null,
    put: async (key, value) => rows.set(key, JSON.parse(value))
  }};
  vm.runInNewContext(worker.slice(start, end) + String.fromCharCode(10) + 'globalThis.record = codeTaskRecord;', sandbox);
  return { record: sandbox.record, env: sandbox.env, rows };
}

test('P2-CHECKPOINT-001: first task checkpoint is persisted with base SHA and original file blobs', async () => {
  const h = loadTaskRecord();
  const row = await h.record(h.env, 'user-a', repo, taskId, {
    status: 'running',
    checkpoint: {
      base_ref: 'main', base_sha: baseSha, branch: 'code/task-checkpoint',
      files: { 'src/app.js': { base_blob_sha: originalBlob }, '../.env': { base_blob_sha: originalBlob } }
    }
  });
  assert.equal(row.checkpoint.base_sha, baseSha);
  assert.equal(row.checkpoint.base_ref, 'main');
  assert.equal(row.checkpoint.branch, 'code/task-checkpoint');
  assert.deepEqual(Object.keys(row.checkpoint.files), ['src/app.js']);
  assert.equal(row.checkpoint.files['src/app.js'].base_blob_sha, originalBlob);
});

test('P2-CHECKPOINT-002: checkpoint base and first original blob are immutable across later updates', async () => {
  const h = loadTaskRecord();
  await h.record(h.env, 'user-a', repo, taskId, {
    checkpoint: { base_ref: 'main', base_sha: baseSha, branch: 'code/task-checkpoint', files: { 'src/app.js': { base_blob_sha: originalBlob } } }
  });
  const conflict = await h.record(h.env, 'user-a', repo, taskId, {
    checkpoint: { base_ref: 'main', base_sha: 'c'.repeat(40), branch: 'code/other', files: {} }
  });
  assert.equal(conflict, null);
  const updated = await h.record(h.env, 'user-a', repo, taskId, {
    checkpoint_files: [
      { path: 'src/app.js', base_blob_sha: 'd'.repeat(40) },
      { path: 'src/new.js', base_blob_sha: null }
    ]
  });
  assert.equal(updated.checkpoint.base_sha, baseSha);
  assert.equal(updated.checkpoint.files['src/app.js'].base_blob_sha, originalBlob);
  assert.equal(updated.checkpoint.files['src/new.js'].base_blob_sha, null);
});

test('P2-CHECKPOINT-008: checkpoint base ref is immutable even when branch and base SHA are unchanged', async () => {
  const h = loadTaskRecord();
  const first = await h.record(h.env, 'user-a', repo, taskId, {
    checkpoint: { base_ref: 'main', base_sha: baseSha, branch: 'code/task-checkpoint', files: {} }
  });
  assert.equal(first.checkpoint.base_ref, 'main');
  const changedRef = await h.record(h.env, 'user-a', repo, taskId, {
    checkpoint: { base_ref: 'release/stable', base_sha: baseSha, branch: 'code/task-checkpoint', files: {} }
  });
  assert.equal(changedRef, null);
  const stored = await h.record(h.env, 'user-a', repo, taskId, { stage: 'still_running' });
  assert.equal(stored.checkpoint.base_ref, 'main');
});

test('P2-CHECKPOINT-010: task record fails closed when KV read throws and performs no write', async () => {
  const h = loadTaskRecord();
  let writes = 0;
  h.env.KV.get = async () => { throw new Error('simulated KV read outage'); };
  h.env.KV.put = async () => { writes++; };
  const result = await h.record(h.env, 'user-a', repo, taskId, {
    status: 'running',
    checkpoint: { base_ref: 'main', base_sha: baseSha, branch: 'code/task-checkpoint', files: {} }
  });
  assert.equal(result, null);
  assert.equal(writes, 0);
});

test('P2-CHECKPOINT-003: task checkpoint snapshot only returns requested task-owned files', async () => {
  const start = worker.indexOf('async function codeTaskCheckpointSnapshot(');
  const end = worker.indexOf('async function codeTaskLoad(', start);
  assert.ok(start >= 0 && end > start);
  const checkpoint = {
    version: 1, base_ref: 'main', base_sha: baseSha, branch: 'code/task-checkpoint',
    files: { 'src/app.js': { base_blob_sha: originalBlob }, 'src/other.js': { base_blob_sha: 'e'.repeat(40) } }
  };
  const sandbox = {
    codeTaskLoad: async () => ({ checkpoint }),
    codePathOk: value => typeof value === 'string' && !!value && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: () => false,
    String, Array, Set, Object
  };
  vm.runInNewContext(worker.slice(start, end) + String.fromCharCode(10) + 'globalThis.snapshot = codeTaskCheckpointSnapshot;', sandbox);
  const selected = await sandbox.snapshot({}, 'user-a', repo, taskId, ['src/app.js']);
  assert.deepEqual(Object.keys(selected.files), ['src/app.js']);
  assert.equal(selected.base_sha, baseSha);
  const unknown = await sandbox.snapshot({}, 'user-a', repo, taskId, ['src/not-owned.js']);
  assert.equal(unknown, null);
});

test('P2-CHECKPOINT-004: rollback phases remain visible as distinct terminal states', () => {
  const start = worker.indexOf('function codeTaskPhase(record)');
  const end = worker.indexOf('function codeTaskPhaseLabel(', start);
  assert.ok(start >= 0 && end > start);
  const labelEnd = worker.indexOf('function codeRunIndexSummary(', end);
  const sandbox = { Set, String };
  vm.runInNewContext(worker.slice(start, labelEnd) + String.fromCharCode(10) + 'globalThis.phase = codeTaskPhase; globalThis.label = codeTaskPhaseLabel;', sandbox);
  assert.equal(sandbox.phase({ status: 'rolling_back' }), 'rolling_back');
  assert.equal(sandbox.phase({ status: 'rolled_back' }), 'rolled_back');
  assert.equal(sandbox.phase({ status: 'rollback_failed' }), 'rollback_failed');
  assert.equal(sandbox.label('rolled_back'), '已回滚');
  assert.equal(sandbox.label('rollback_failed'), '回滚失败');
});


test('P2-CHECKPOINT-009: AI task persists the base checkpoint before staging and rejects stale branch blobs', () => {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('async function codeConfirm(', start);
  assert.ok(start >= 0 && end > start);
  const project = worker.slice(start, end);
  const checkpoint = project.indexOf('const checkpointFiles = Object.fromEntries');
  const persisted = project.indexOf('await codeTaskRecord(env, user, scopeRepo, taskId', checkpoint);
  const read = project.indexOf('await codeGetFile(env, proj.repo, path, temp.branch, user)', persisted);
  const compare = project.indexOf('current.sha !== expectedBlob', read);
  const write = project.indexOf('await codeMcpCall(env, user, proj.repo, taskId, "dispatch_workflow"', compare);
  const fallbackWrite = project.indexOf('await codeUpdateFile(env, proj.repo, path, final.out[path]', compare);
  assert.ok(checkpoint >= 0 && persisted > checkpoint);
  assert.ok(read > persisted && compare > read && (write > compare || fallbackWrite > compare));
  assert.match(project.slice(compare, write), /checkpoint_conflict/);
});


test('P2-CHECKPOINT-011: checkpoint snapshot propagates task KV read failure', async () => {
  const start = worker.indexOf('async function codeTaskCheckpointSnapshot(');
  const end = worker.indexOf('async function codeTaskLoad(', start);
  assert.ok(start >= 0 && end > start);
  let readOptions = null;
  const sandbox = {
    codeTaskLoad: async (_env, _user, _repo, _taskId, options) => {
      readOptions = options;
      throw new Error('simulated task KV read outage');
    },
    codeTaskManifestNormalize: value => value || null,
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: () => false,
    String, Array, Set, Object
  };
  vm.runInNewContext(
    worker.slice(start, end) +
      String.fromCharCode(10) +
      'globalThis.snapshot = codeTaskCheckpointSnapshot;',
    sandbox
  );

  await assert.rejects(
    () => sandbox.snapshot({}, 'user-a', repo, taskId, ['src/app.js']),
    /simulated task KV read outage/
  );
  assert.equal(readOptions.strictRead, true, 'snapshot must distinguish a KV outage from a missing task');
});

test('P2-CHECKPOINT-012: Workbench merge validates the persisted checkpoint before PR creation without post-write rereads', () => {
  const mergeStart = worker.indexOf('async function codeWorkbenchBranchMergeUnlocked(');
  const mergeEnd = worker.indexOf('async function codeWorkbenchBranchMerge(', mergeStart);
  assert.ok(mergeStart >= 0 && mergeEnd > mergeStart);
  const workbenchMerge = worker.slice(mergeStart, mergeEnd);
  assert.match(workbenchMerge, /taskRecord = taskId \? await codeTaskLoad\(env, user, repo, taskId, \{ strictRead: true \}\) : null/);
  assert.match(workbenchMerge, /taskRecord\.checkpoint/);
  assert.match(workbenchMerge, /taskRecord\.checkpoint\.base_sha/);
  assert.doesNotMatch(workbenchMerge, /codeTaskCheckpointSnapshot/);

  const confirmStart = worker.indexOf('async function codeConfirm(');
  const confirmEnd = worker.indexOf('\nasync function ', confirmStart + 10);
  assert.ok(confirmStart >= 0 && confirmEnd > confirmStart);
  const confirm = worker.slice(confirmStart, confirmEnd);
  assert.equal((confirm.match(/try \{ checkpoint = await codeTaskCheckpointSnapshot\(/g) || []).length, 2);
  assert.equal((confirm.match(/checkpoint_status: "unavailable"/g) || []).length, 2);

  const routeStart = worker.indexOf('if (path === "/api/code/tasks" && request.method === "GET")');
  const routeEnd = worker.indexOf('if (path === "/api/code/history"', routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart);
  const taskRoute = worker.slice(routeStart, routeEnd);
  assert.doesNotMatch(taskRoute, /task = await codeTaskLoad\(env, user, repo, taskId\) \|\| task/);
});
