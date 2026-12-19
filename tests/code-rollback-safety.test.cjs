'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function loadRollback(stubs) {
  const startText = 'async function codeRollbackUnlocked(';
  const endText = '\nasync function codeRollback(';
  const start = worker.indexOf(startText);
  const end = worker.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, 'rollback implementation must exist');
  const sandbox = {
    workbenchPolicyDecision: () => ({ ok: true }),
    ...stubs,
    Date, String, Number, Object, Array, Set, Map, Promise, JSON, Math,
    encodeURIComponent
  };
  vm.runInNewContext(
    worker.slice(start, end) + '\nglobalThis.invoke = codeRollbackUnlocked;',
    sandbox
  );
  return sandbox.invoke;
}

const repo = 'tianxin1300/openmanus-gateway';
const currentSha = '1'.repeat(40);
const previousSha = '2'.repeat(40);
const taskSha = '3'.repeat(40);

function rollbackHarness({ currentFileSha, currentFileMode = '100644', baseBranch = 'workbench-candidate' }) {
  const calls = [];
  const savedHistory = [];
  const entries = {
    currentTree: [
      { path: 'src/app.js', type: 'blob', mode: currentFileMode, sha: currentFileSha },
      { path: 'README.md', type: 'blob', mode: '100644', sha: 'readme-unchanged' }
    ],
    targetTree: [
      { path: 'src/app.js', type: 'blob', mode: '100644', sha: 'before-task' },
      { path: 'README.md', type: 'blob', mode: '100644', sha: 'readme-before' }
    ],
    taskTree: [
      { path: 'src/app.js', type: 'blob', mode: '100644', sha: 'after-task' },
      { path: 'README.md', type: 'blob', mode: '100644', sha: 'readme-unchanged' }
    ]
  };
  const item = {
    id: 'push-task-1',
    task_id: 'task-12345678-1234-4234-9234-123456789abc',
    repo,
    project: '聚合体',
    baseBranch,
    previous_sha: previousSha,
    commit_sha: taskSha,
    summary: 'update app',
    files: ['src/app.js'],
    checkpoint: {
      version: 1,
      base_ref: baseBranch,
      base_sha: previousSha,
      branch: 'code/task-1',
      files: { 'src/app.js': { base_blob_sha: 'before-task' } }
    }
  };
  const codeGhApi = async (_env, url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body || '' });
    if (url.endsWith('/git/ref/heads/' + baseBranch)) return { ok: true, data: { object: { sha: currentSha } } };
    if (url.endsWith('/git/commits/' + currentSha)) return { ok: true, data: { tree: { sha: 'currentTree' } } };
    if (url.endsWith('/git/commits/' + previousSha)) return { ok: true, data: { tree: { sha: 'targetTree' } } };
    if (url.endsWith('/git/commits/' + taskSha)) return { ok: true, data: { tree: { sha: 'taskTree' } } };
    if (url.endsWith('/git/trees/currentTree?recursive=1')) return { ok: true, data: { tree: entries.currentTree, truncated: false } };
    if (url.endsWith('/git/trees/targetTree?recursive=1')) return { ok: true, data: { tree: entries.targetTree, truncated: false } };
    if (url.endsWith('/git/trees/taskTree?recursive=1')) return { ok: true, data: { tree: entries.taskTree, truncated: false } };
    if (url.endsWith('/git/trees') && options.method === 'POST') return { ok: true, data: { sha: 'restoredTree' } };
    if (url.endsWith('/git/commits') && options.method === 'POST') return { ok: true, data: { sha: 'rollbackCommit' } };
    if (url.endsWith('/git/ref/heads/' + baseBranch) && options.method === 'PATCH') return { ok: true };
    throw new Error('Unexpected GitHub API call: ' + options.method + ' ' + url);
  };
  const invoke = loadRollback({
    codeHistoryLoad: async () => [item],
    codeRepoOk: () => true,
    codeVerifyRef: value => value,
    codePushGuard: () => '',
    codeGitRefUrl: (_repo, ref) => 'https://api.github.com/repos/' + repo + '/git/ref/' + ref,
    codeGitRefWriteUrl: (_repo, ref) => 'https://api.github.com/repos/' + repo + '/git/ref/' + ref,
    codeGhApi,
    codePathOk: value => typeof value === 'string' && !value.split('/').includes('..'),
    codePathProtected: value => /(^|\/)\.git(?:\/|$)|(^|\/)\.env(?:$|[.\/])|(^|\/)(?:secrets?|credentials?|private|certs?|certificates?|keys?|tokens?|backups?)(?:\/|$)|\.(?:pem|p12|pfx|key|keystore|jks)$/i.test(String(value || '')),
    codeHistorySave: async (_env, _user, _repo, rows) => { savedHistory.push(...rows); }
  });
  return { invoke, calls, savedHistory, item };
}

test('P2-UNDO-MAIN-DENY-01: direct main rollback is rejected before GitHub access', async () => {
  const h = rollbackHarness({ currentFileSha: 'after-task', baseBranch: 'main' });
  const result = await h.invoke({}, 'user-1', { repo, id: 'push-task-1' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.direct_main_write_denied, true);
  assert.equal(h.calls.length, 0, 'main denial must precede all GitHub access');
});

test('P2-UNDO-001: refuse rollback when a task file has later user edits', async () => {
  const h = rollbackHarness({ currentFileSha: 'later-user-edit' });
  const result = await h.invoke({}, 'user-1', { repo, id: 'push-task-1' });
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.match(result.msg, /之后又发生变化/);
  assert.equal(h.calls.some(call => call.method === 'POST' && /\/git\/(trees|commits)$/.test(call.url)), false);
  assert.equal(h.calls.some(call => call.method === 'PATCH'), false);
  assert.equal(h.savedHistory.length, 0);
});

test('P2-UNDO-002: rollback only task-owned paths on current HEAD and preserve unrelated files', async () => {
  const h = rollbackHarness({ currentFileSha: 'after-task' });
  const result = await h.invoke({}, 'user-1', { repo, id: 'push-task-1' });
  assert.equal(result.ok, true);
  const treeCall = h.calls.find(call => call.method === 'POST' && call.url.endsWith('/git/trees'));
  assert.ok(treeCall, 'rollback tree must be created');
  const treeBody = JSON.parse(treeCall.body);
  assert.equal(treeBody.base_tree, 'currentTree');
  assert.deepEqual(treeBody.tree.map(entry => entry.path), ['src/app.js']);
  assert.equal(treeBody.tree[0].sha, 'before-task');
  const commitCall = h.calls.find(call => call.method === 'POST' && call.url.endsWith('/git/commits'));
  assert.ok(commitCall, 'rollback commit must be created');
  assert.deepEqual(JSON.parse(commitCall.body).parents, [currentSha]);
  const updateCall = h.calls.find(call => call.method === 'PATCH');
  assert.ok(updateCall, 'base ref must be updated with a fast-forward-only patch');
  assert.equal(JSON.parse(updateCall.body).force, false);
  assert.ok(h.savedHistory.some(row => row.rollback === true));
});

test('P2-UNDO-003: reject rollback when the immutable checkpoint blob does not match its base commit', async () => {
  const h = rollbackHarness({ currentFileSha: 'after-task' });
  h.item.checkpoint.files['src/app.js'].base_blob_sha = 'different-base-blob';
  const result = await h.invoke({}, 'user-1', { repo, id: 'push-task-1' });
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.match(result.msg, /检查点中的原始文件 SHA/);
  assert.equal(h.calls.some(call => call.method === 'POST' || call.method === 'PATCH'), false);
  assert.equal(h.savedHistory.length, 0);
});
