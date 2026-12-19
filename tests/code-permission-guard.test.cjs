'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const studio = fs.readFileSync(path.join(root, 'frontend/studio.js'), 'utf8');

function sourceOf(startText, endText) {
  const start = worker.indexOf(startText);
  const end = worker.indexOf(endText, start + startText.length);
  assert.ok(start >= 0 && end > start, 'source markers exist: ' + startText);
  return worker.slice(start, end);
}

function load(source, name, globals = {}) {
  const taskId = value => { const id = String(value || "").trim(); return /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(id) ? id : ""; };
  const sandbox = {
    codeRunnerLockCall: async () => ({ ok: true }),
    codeWorkbenchWithLock: async (_env, _user, _repo, _operation, run) => run(),
    codeTaskId: taskId,
    codeTaskMatches: (stored, supplied) => !String(stored || "").trim() || (!!taskId(stored) && taskId(stored) === taskId(supplied)),
    codeWorkflowContext: async (_env, _user, body = {}) => ({ ok: true, repo: body.repo || "owner/repo", ref: body.ref, task_id: taskId(body.task_id) || "task-test-task-12345678" }),
    codeTaskManifestNormalize: value => value && value.version === 1 && Array.isArray(value.allowed_paths) ? value : null,
    codeTaskManifestAllowsPath: (manifest, file) => !!manifest && manifest.allowed_paths.includes(file),
    codeTaskLoad: async (_env, user, repo, id) => ({
      owner_user: user, repo, task_id: id,
      task_manifest: { version: 1, objective: "permission test", base_ref: "main", allowed_paths: ["new.js", "src/app.js"], expected_outputs: ["test"], exit_checks: ["pass"] },
      checkpoint: { version: 1, branch: "code/task", base_ref: "main", base_sha: "a".repeat(40), files: { "new.js": { base_blob_sha: "b".repeat(40) }, "src/app.js": { base_blob_sha: "c".repeat(40) } } }
    }),
    codeTaskRecord: async () => ({ ok: true }),
    codeWorkbenchPolicyEvaluate: () => ({ ok: true }), workbenchPolicyDecision: () => ({ ok: true }),
    ...globals, Date, String, Number, Object, Array, Set, Map, Promise, JSON, Math
  };
  vm.runInNewContext(source + '\nglobalThis.__tested = ' + name + ';', sandbox);
  return sandbox.__tested;
}

function policyHelpers() {
  const policy = load(sourceOf('function codeOwnerGuard(', 'async function codeDeployStart('), '({ codeOwnerGuard, codeCommandConfirmation, codeProductionConfirmation, codeDeleteConfirmation })');
  const mergePolicies = load(sourceOf('function codeMergeConfirmation(', 'const codeHistoryKey ='), '({ codeMergeConfirmation, codeRollbackConfirmation })');
  Object.assign(policy, mergePolicies);
  return policy;
}

function baseEnv() {
  const writes = [];
  return {
    writes,
    env: { CODE_OWNER: 'owner', KV: { async get() { return null; }, async put(key, value) { writes.push({ key, value }); } } }
  };
}

test('P2-PERM-001: owner policy is fail-closed and commands require explicit confirmation', () => {
  const policy = policyHelpers();
  assert.match(policy.codeOwnerGuard({}, 'owner', '运行项目命令'), /CODE_OWNER 未配置/);
  assert.match(policy.codeOwnerGuard({ CODE_OWNER: 'owner' }, 'other', '运行项目命令'), /只有主人账号/);
  assert.equal(policy.codeOwnerGuard({ CODE_OWNER: 'owner' }, 'owner', '运行项目命令'), '');
  assert.equal(policy.codeCommandConfirmation({ confirm_command: true }), true);
  assert.equal(policy.codeCommandConfirmation({ confirm_command: 'true' }), false);
  assert.equal(policy.codeProductionConfirmation({ confirm_production: true }), true);
  assert.equal(policy.codeProductionConfirmation({ confirm_production: 1 }), false);
});

test('P2-PERM-002: verification commands are owner-only and confirmation-gated before dispatch', async () => {
  const policy = policyHelpers();
  const calls = [];
  const verify = load(sourceOf('async function codeVerifyStart(', 'function codeVerifyRedact(text)'), 'codeVerifyStart', {
    codeVerifyRepo: () => 'owner/repo',
    codeVerifyRef: value => value,
    codeOwnerGuard: policy.codeOwnerGuard,
    codeCommandConfirmation: policy.codeCommandConfirmation,
    codeRepoOk: () => true,
    CODE_VERIFY_WORKFLOW: 'verify-project.yml',
    codeGhApi: async (_env, url, options) => { calls.push({ url, options }); return { ok: true }; },
    codeVerifyKey: user => 'verify:' + user,
    codeRunLogKey: () => 'run-log',
    codeVerifyPreview: () => '',
    codePersistRun: async () => ({ ok: true }),
    rand: () => 'abc123'
  });
  const { env } = baseEnv();
  const denied = await verify(env, 'other', { ref: 'feature/test', confirm_command: true });
  assert.equal(denied.status, 403);
  const needsConfirmation = await verify(env, 'owner', { ref: 'feature/test' });
  assert.equal(needsConfirmation.status, 409);
  assert.equal(needsConfirmation.confirmation_required, true);
  assert.equal(calls.length, 0, 'no workflow may dispatch before confirmation');
  const accepted = await verify(env, 'owner', { ref: 'feature/test', confirm_command: true });
  assert.equal(accepted.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /verify-project\.yml\/dispatches$/);
  assert.equal(JSON.parse(calls[0].options.body).ref, 'feature/test');
});

test('P2-PERM-003: production Pages deploy is owner-only, confirmed, and main-only', async () => {
  const policy = policyHelpers();
  const calls = [];
  const deploy = load(sourceOf('async function codeDeployStart(', 'async function codeDeployStatus('), 'codeDeployStart', {
    codeVerifyRepo: () => 'owner/repo',
    codeVerifyRef: value => value,
    codeOwnerGuard: policy.codeOwnerGuard,
    codeProductionConfirmation: policy.codeProductionConfirmation,
    codeRepoOk: () => true,
    CODE_DEPLOY_WORKFLOW: 'deploy-project.yml',
    codeGhApi: async (_env, url, options) => { calls.push({ url, options }); return { ok: true }; },
    codeVerifyKey: user => 'deploy:' + user,
    codeRunLogKey: () => 'run-log',
    codePersistRun: async () => ({ ok: true }),
    rand: () => 'abc123'
  });
  const { env } = baseEnv();
  assert.equal((await deploy(env, 'other', { ref: 'main', confirm_production: true })).status, 403);
  assert.equal((await deploy(env, 'owner', { ref: 'main' })).confirmation_required, true);
  assert.equal((await deploy(env, 'owner', { ref: 'feature/preview', confirm_production: true })).status, 400);
  assert.equal(calls.length, 0, 'rejected production requests must not dispatch');
  const accepted = await deploy(env, 'owner', { ref: 'main', confirm_production: true });
  assert.equal(accepted.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /deploy-project\.yml\/dispatches$/);
});

test('P2-PERM-004: parallel Pages and Worker production deploy is owner-only and main-only', async () => {
  const policy = policyHelpers();
  const calls = [], lockActions = [];
  const both = load(sourceOf('async function codeBothStart(', 'async function codeBothStatus('), 'codeBothStart', {
    codeVerifyRepo: () => 'owner/repo',
    codeVerifyRef: value => value,
    codeOwnerGuard: policy.codeOwnerGuard,
    codeProductionConfirmation: policy.codeProductionConfirmation,
    codeRepoOk: () => true,
    codeRunnerLockCall: async (_env, _user, action) => { lockActions.push(action); return { ok: true }; },
    codeGhApi: async (_env, url, options) => { calls.push({ url, options }); return { ok: true }; },
    CODE_DEPLOY_WORKFLOW: 'deploy-project.yml',
    CODE_WORKER_DEPLOY_WORKFLOW: 'deploy-worker.yml',
    CODE_VERIFY_WORKFLOW: 'verify-project.yml',
    codeVerifyKey: user => 'both:' + user,
    codeRunLogKey: () => 'run-log',
    codePersistRun: async () => ({ ok: true }),
    rand: () => 'abc123'
  });
  const { env } = baseEnv();
  assert.equal((await both(env, 'other', { ref: 'main', confirm_production: true })).status, 403);
  assert.equal((await both(env, 'owner', { ref: 'main' })).confirmation_required, true);
  assert.equal((await both(env, 'owner', { ref: 'feature/preview', confirm_production: true })).status, 400);
  assert.equal(calls.length, 0);
  assert.equal(lockActions.length, 0);
  const accepted = await both(env, 'owner', { ref: 'main', confirm_production: true });
  assert.equal(accepted.ok, true);
  assert.equal(calls.length, 2);
  assert.ok(calls.some(call => call.url.includes('deploy-project.yml/dispatches')));
  assert.ok(calls.some(call => call.url.includes('deploy-worker.yml/dispatches')));
});

test('P2-PERM-005: retrying commands or production deploys repeats the matching confirmation gate', async () => {
  const policy = policyHelpers();
  const calls = [];
  const retry = load(sourceOf('async function codeRetryRun(', 'async function codeGetFile('), 'codeRetryRun', {
    codeVerifyKey: user => 'verify:' + user,
    codeOwnerGuard: policy.codeOwnerGuard,
    codeCommandConfirmation: policy.codeCommandConfirmation,
    codeProductionConfirmation: policy.codeProductionConfirmation,
    codeRepoOk: () => true,
    codeVerifyRepo: () => 'owner/repo',
    codeRunnerLockCall: async () => ({ ok: true }),
    codeGhApi: async (_env, url, options) => { calls.push({ url, options }); return { ok: true }; },
    codePersistRun: async () => ({ ok: true })
  });
  const old = { run_id: '12345', repo: 'owner/repo', status: 'completed', conclusion: 'failure', retry_count: 0 };
  const env = { CODE_OWNER: 'owner', KV: { async get() { return old; }, async put() {} } };
  assert.equal((await retry(env, 'other', { run_id: '12345', kind: 'verify', confirm_command: true })).status, 403);
  assert.equal((await retry(env, 'owner', { run_id: '12345', kind: 'verify' })).confirmation_required, true);
  assert.equal(calls.length, 0);
  const accepted = await retry(env, 'owner', { run_id: '12345', kind: 'verify', confirm_command: true });
  assert.equal(accepted.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /rerun-failed-jobs$/);
});

test('P2-PERM-006: UI asks before command, Pages production deploy and parallel Pages/Worker production deploy', () => {
  assert.match(frontend, /window\.confirm\(approvalText\)/);
  assert.match(frontend, /confirm_command: true/);
  assert.match(frontend, /confirm_production:true/);
  assert.match(frontend, /Pages 生产部署/);
  assert.match(frontend, /Pages \+ Worker 生产部署/);
  assert.match(studio, /window\.confirm\("同时启动会触发 Pages \+ Worker 生产部署到 main/);
  assert.match(studio, /confirm_production: true/);
});

test('P2-PERM-007: production deploy retry requires owner and fresh production confirmation', async () => {
  const policy = policyHelpers();
  const calls = [];
  const retry = load(sourceOf('async function codeRetryRun(', 'async function codeGetFile('), 'codeRetryRun', {
    codeVerifyKey: user => 'verify:' + user,
    codeOwnerGuard: policy.codeOwnerGuard,
    codeCommandConfirmation: policy.codeCommandConfirmation,
    codeProductionConfirmation: policy.codeProductionConfirmation,
    codeRepoOk: () => true,
    codeVerifyRepo: () => 'owner/repo',
    codeGhApi: async (_env, url, options) => { calls.push({ url, options }); return { ok: true }; },
    codePersistRun: async () => ({ ok: true })
  });
  const old = { run_id: '67890', repo: 'owner/repo', status: 'completed', conclusion: 'failure', retry_count: 0, kind: 'deploy' };
  const env = { CODE_OWNER: 'owner', KV: { async get(key) { assert.equal(key, 'verify:owner:deploy'); return old; }, async put() {} } };
  assert.equal((await retry(env, 'other', { run_id: '67890', kind: 'deploy', confirm_production: true })).status, 403);
  assert.equal((await retry(env, 'owner', { run_id: '67890', kind: 'deploy' })).confirmation_required, true);
  assert.equal(calls.length, 0, 'production retry must not dispatch without fresh confirmation');
  const accepted = await retry(env, 'owner', { run_id: '67890', kind: 'deploy', confirm_production: true });
  assert.equal(accepted.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /rerun-failed-jobs$/);
});


test('P2-PERM-008: file reads require an allowlisted repository and reject sensitive paths before GitHub access', async () => {
  const protectedPath = load(sourceOf('function codePathProtected(path) {', 'function codePushGuard('), 'codePathProtected');
  const calls = [];
  const getFile = load(sourceOf('async function codeGetFile(', 'async function codeFileTree('), 'codeGetFile', {
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeRepoReadAccess: async (_env, user, repo) => user === 'owner' && repo === 'owner/repo' ? { ok: true } : { ok: false, status: 403 },
    codePathOk: path => !!path && !path.startsWith('/') && !path.split('/').includes('..'),
    codePathProtected: protectedPath,
    codeVerifyRef: value => value || null,
    codeGhUrl: (_repo, path) => 'https://api.github.com/repos/owner/repo/contents/' + path,
    codeGhApi: async (_env, url) => { calls.push(url); return { status: 404, ok: false, data: null }; },
    TextDecoder,
    atob
  });
  const env = { GH_PAT: 'test', CODE_OWNER: 'owner' };
  assert.equal((await getFile(env, 'other/repo', 'README.md', 'main', 'owner')).ok, false);
  assert.match((await getFile(env, 'owner/repo', '.env', 'main', 'owner')).msg, /敏感文件禁止读取/);
  assert.match((await getFile(env, 'owner/repo', 'secrets/prod.json', 'main', 'owner')).msg, /敏感文件禁止读取/);
  assert.match((await getFile(env, 'owner/repo', 'certs/client.pem', 'main', 'owner')).msg, /敏感文件禁止读取/);
  assert.equal(calls.length, 0, 'denied reads must not call GitHub');
  const missing = await getFile(env, 'owner/repo', 'README.md', 'main', 'owner');
  assert.equal(missing.ok, true);
  assert.equal(missing.exists, false);
  assert.equal(calls.length, 1);
});

test('P2-PERM-009: repository tree omits secret, credential, private-key and backup paths', async () => {
  const protectedPath = load(sourceOf('function codePathProtected(path) {', 'function codePushGuard('), 'codePathProtected');
  const tree = load(sourceOf('async function codeFileTree(', 'const CODE_PROJECT_CONTEXT_PATH'), 'codeFileTree', {
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeRepoReadAccess: async (_env, user, repo) => user === 'owner' && repo === 'owner/repo' ? { ok: true } : { ok: false, status: 403 },
    codeVerifyRef: value => value,
    codeGitRefUrl: () => 'https://github.test/ref',
    codeGhApi: async (_env, url) => url.includes('/git/trees/')
      ? { ok: true, data: { tree: [
          { type: 'blob', path: 'README.md' },
          { type: 'blob', path: '.env' },
          { type: 'blob', path: 'secrets/prod.json' },
          { type: 'blob', path: 'certs/client.pem' },
          { type: 'blob', path: 'src/app.js' },
          { type: 'tree', path: 'secrets' }
        ] } }
      : { ok: true, data: { object: { sha: 'a'.repeat(40) } } },
    codePathOk: path => !!path && !path.startsWith('/') && !path.split('/').includes('..'),
    codePathProtected: protectedPath
  });
  const result = await tree({}, 'owner/repo', 'main', 'owner');
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.files), ['README.md', 'src/app.js']);
});


test('P2-PERM-010: file rejection is owner-gated and requires explicit delete confirmation', async () => {
  const policy = policyHelpers();
  let deletes = 0, currentReads = 0;
  const reject = load(sourceOf('async function codeWorkbenchBranchRejectFileUnlocked(', 'async function codeWorkbenchBranchRejectFile('), 'codeWorkbenchBranchRejectFileUnlocked', {
    codeRepoOk: () => true,
    codePathOk: path => !!path && !path.startsWith('/') && !path.split('/').includes('..'),
    codeWorkbenchBranchCurrent: async () => { currentReads++; return { ok: true, active: true, branch: 'code/task', baseCommit: 'base', task_id: 'task-test-task-12345678' }; },
    codePushGuard: (_env, user) => user === 'owner' ? '' : '只有主人账号能推送',
    codeDeleteConfirmation: policy.codeDeleteConfirmation,
    codeGhUrl: (_repo, path) => 'https://api.github.test/repos/owner/repo/contents/' + path,
    codeGetFile: async (_env, _repo, _path, ref, _user) => ref === 'base'
      ? { ok: true, exists: false }
      : { ok: true, exists: true, sha: 'a'.repeat(40) },
    codeGhApi: async (_env, _url, options) => { if (options.method === 'DELETE') deletes++; return { ok: true }; },
    codeHistoryLoad: async () => [],
    codeHistorySave: async () => {},
    codeWorkbenchBranchKey: () => 'branch',
    codeCut: value => value
  });
  const env = { KV: { async get() { return { branch: 'code/task' }; }, async put() {} } };
  assert.equal((await reject(env, 'other', { repo: 'owner/repo', path: 'new.js', branch: 'code/task', task_id: 'task-test-task-12345678', confirm_delete: true })).ok, false);
  assert.equal(currentReads, 0, 'non-owner is denied before reading branch metadata');
  assert.equal((await reject(env, 'owner', { repo: 'owner/repo', path: 'new.js', branch: 'code/task', task_id: 'task-test-task-12345678' })).confirmation_required, true);
  assert.equal(deletes, 0, 'no delete may occur before confirmation');
  const accepted = await reject(env, 'owner', { repo: 'owner/repo', path: 'new.js', branch: 'code/task', task_id: 'task-test-task-12345678', confirm_delete: true });
  assert.equal(accepted.ok, true);
  assert.equal(deletes, 1);
});

test('P2-PERM-011: temporary branch discard requires explicit confirmation before deleting the branch', async () => {
  const policy = policyHelpers();
  let deleted = 0;
  const discard = load(sourceOf('async function codeWorkbenchBranchDiscardUnlocked(', 'async function codeWorkbenchBranchDiscard('), 'codeWorkbenchBranchDiscardUnlocked', {
    codeRepoOk: () => true,
    codePushGuard: () => '',
    codeDeleteConfirmation: policy.codeDeleteConfirmation,
    codeWorkbenchBranchKey: () => 'branch',
    codeDeleteBranch: async () => { deleted++; return { ok: true }; },
    codeHistoryLoad: async () => [],
    codeHistorySave: async () => {},
    codeWorkbenchBranchDiscard: async () => ({ ok: true })
  });
  const record = { branch: 'code/task', repo: 'owner/repo', project: '聚合体' };
  const env = { KV: { async get() { return record; }, async put() {}, async delete() {} } };
  assert.equal((await discard(env, 'owner', { repo: 'owner/repo', branch: 'code/task' })).confirmation_required, true);
  assert.equal(deleted, 0, 'branch must remain intact without confirmation');
  const accepted = await discard(env, 'owner', { repo: 'owner/repo', branch: 'code/task', confirm_delete: true });
  assert.equal(accepted.ok, true);
  assert.equal(deleted, 1);
});


test('P2-PERM-012: merge cannot implicitly delete or restore unaccepted files without explicit confirmation', async () => {
  const policy = policyHelpers();
  let compareCalls = 0, rejected = 0, branchDeletes = 0;
  const merge = load(sourceOf('async function codeWorkbenchBranchMergeUnlocked(', 'async function codeWorkbenchBranchMerge('), 'codeWorkbenchBranchMergeUnlocked', {
    codeRepoOk: () => true,
    codePathOk: value => typeof value === 'string' && !!value && !value.split('/').includes('..') && !value.startsWith('/'),
    codePathProtected: value => {
      const normalized = String(value || '').replaceAll("\\", "/");
      const parts = normalized.split("/");
      const protectedNames = ["secrets", "secret", "credentials", "credential", "private", "certs", "certificates", "keys", "tokens", "backups"];
      const lower = normalized.toLowerCase();
      return parts.some(part => part === ".git" || part === ".env" || part.startsWith(".env.") || protectedNames.includes(part.toLowerCase()))
        || [".pem", ".p12", ".pfx", ".key", ".keystore", ".jks"].some(ext => lower.endsWith(ext));
    },
    codePushGuard: () => '',
    codeWorkbenchBranchKey: () => 'branch-key',
    codeDeleteConfirmation: policy.codeDeleteConfirmation,
    codeMergeConfirmation: policy.codeMergeConfirmation,
    codeGhApi: async () => {
      compareCalls++;
      return compareCalls === 1
        ? { ok: true, data: { files: [{ filename: 'new.js', status: 'added' }] } }
        : { ok: true, data: { files: [] } };
    },
    codeWorkbenchBranchRejectFileUnlocked: async (_env, _user, body) => {
      assert.equal(body.confirm_delete, true);
      rejected++;
      return { ok: true };
    },
    codeDeleteBranch: async () => { branchDeletes++; return { ok: true }; }
  });
  const record = { repo: 'owner/repo', branch: 'code/task', task_id: 'task-test-task-12345678', baseBranch: 'main', baseCommit: 'a'.repeat(40), status: 'active' };
  const env = { KV: { async get() { return record; }, async delete() {} } };
  const denied = await merge(env, 'owner', { repo: 'owner/repo', branch: 'code/task', task_id: 'task-test-task-12345678', accepted_paths: [], confirm_merge: true });
  assert.equal(denied.status, 409);
  assert.equal(denied.confirmation_required, true);
  assert.equal(rejected, 0);
  assert.equal(branchDeletes, 0);
  compareCalls = 0;
  const accepted = await merge(env, 'owner', { repo: 'owner/repo', branch: 'code/task', task_id: 'task-test-task-12345678', accepted_paths: [], confirm_merge: true, confirm_delete: true });
  assert.equal(accepted.ok, true);
  assert.equal(rejected, 1);
  assert.equal(branchDeletes, 1);
});


test('P2-PERM-013: main merge route wrapper requires explicit confirmation before acquiring its lock', async () => {
  const policy = policyHelpers();
  let lockCalls = 0, mergeCalls = 0;
  const wrapper = load(sourceOf('async function codeWorkbenchBranchMerge(', 'async function codeCompleteSuggestion('), 'codeWorkbenchBranchMerge', {
    codeMergeConfirmation: policy.codeMergeConfirmation,
    codeWorkbenchWithLock: async (_env, _user, _repo, _operation, run) => { lockCalls++; return run(); },
    codeWorkbenchBranchMergeUnlocked: async () => { mergeCalls++; return { ok: true }; }
  });
  const env = {};
  const denied = await wrapper(env, 'owner', { repo: 'owner/repo', branch: 'code/task' });
  assert.equal(denied.status, 409);
  assert.equal(denied.confirmation_required, true);
  assert.equal(lockCalls, 0, 'must reject before acquiring the merge lock');
  assert.equal(mergeCalls, 0, 'must not invoke the internal merge without confirmation');
  const accepted = await wrapper(env, 'owner', { repo: 'owner/repo', branch: 'code/task', confirm_merge: true });
  assert.equal(accepted.ok, true);
  assert.equal(lockCalls, 1);
  assert.equal(mergeCalls, 1);
});


test('P2-PERM-014: history rollback is owner-gated and requires confirmation before history reads or lock acquisition', async () => {
  const policy = policyHelpers();
  let lockCalls = 0, rollbackCalls = 0, historyReads = 0;
  const rollback = load(sourceOf('async function codeRollback(env, user, body) {', 'const CODE_DEPLOY_WORKFLOW'), 'codeRollback', {
    codeOwnerGuard: policy.codeOwnerGuard,
    codeRepoOk: () => true,
    codeRollbackConfirmation: policy.codeRollbackConfirmation,
    codeHistoryLoad: async () => { historyReads++; return [{ id: 'history-1', repo: 'owner/repo' }]; },
    codeWorkbenchWithLock: async (_env, _user, _repo, _operation, run) => { lockCalls++; return run(); },
    codeRollbackUnlocked: async () => { rollbackCalls++; return { ok: true }; }
  });
  const env = { CODE_OWNER: 'owner' };
  const nonOwner = await rollback(env, 'intruder', { repo: 'owner/repo', id: 'history-1', confirm_rollback: true });
  assert.equal(nonOwner.status, 403);
  assert.equal(historyReads, 0, 'non-owner must be rejected before reading rollback history');
  assert.equal(lockCalls, 0, 'non-owner must be rejected before acquiring the rollback lock');
  assert.equal(rollbackCalls, 0, 'non-owner must never reach the Git rollback');
  const denied = await rollback(env, 'owner', { repo: 'owner/repo', id: 'history-1' });
  assert.equal(denied.status, 409);
  assert.equal(denied.confirmation_required, true);
  assert.equal(historyReads, 0);
  assert.equal(lockCalls, 0);
  assert.equal(rollbackCalls, 0);
  const accepted = await rollback(env, 'owner', { repo: 'owner/repo', id: 'history-1', confirm_rollback: true });
  assert.equal(accepted.ok, true);
  assert.equal(historyReads, 1);
  assert.equal(lockCalls, 1);
  assert.equal(rollbackCalls, 1);
});

test('P2-PERM-015: legacy pending rejection and empty acceptance cannot delete a temporary branch without confirmation', async () => {
  const policy = policyHelpers();
  let claims = 0, deletes = 0;
  const pending = { id: 'pending-1', version: 3, project: '聚合体', repo: 'owner/repo', branch: 'code/task', baseBranch: 'main', edits: [{ path: 'src/app.js' }] };
  const confirm = load(sourceOf('async function codeConfirm(', 'async function codeChatEntry('), 'codeConfirm', {
    codePendingRepo: () => 'owner/repo',
    codeRepoReadAccess: async () => ({ ok: true }),
    codeOwnerGuard: () => "",
    codePendingLoad: async () => pending,
    codeDeleteConfirmation: policy.codeDeleteConfirmation,
    codeClaimCall: async (_env, _user, _repo, action, body) => {
      if (action === 'claim') { claims++; return { ok: true, claimed: true, pending }; }
      return { ok: true, result: body.result };
    },
    codeDeleteBranch: async () => { deletes++; return { ok: true }; }
  });
  const env = {};
  const common = { repo: 'owner/repo', pending_id: 'pending-1', version: 3, project: '聚合体', operation_id: 'op-1' };
  const deniedReject = await confirm(env, 'owner', false, common);
  assert.equal(deniedReject.status, 409);
  assert.equal(deniedReject.confirmation_required, true);
  assert.equal(claims, 0);
  assert.equal(deletes, 0);
  const deniedEmpty = await confirm(env, 'owner', true, { ...common, accepted_paths: [] });
  assert.equal(deniedEmpty.status, 409);
  assert.equal(deniedEmpty.confirmation_required, true);
  assert.equal(claims, 0, 'empty acceptance must be rejected before claiming the pending operation');
  assert.equal(deletes, 0);
  const rejected = await confirm(env, 'owner', false, { ...common, confirm_delete: true });
  assert.equal(rejected.ok, true);
  assert.equal(deletes, 1);
  const emptyAccepted = await confirm(env, 'owner', true, { ...common, accepted_paths: [], confirm_delete: true });
  assert.equal(emptyAccepted.ok, true);
  assert.equal(deletes, 2);
});

test('P2-PERM-016: automatic repair rechecks owner, repository and protected-path policy before reading or writing', async () => {
  let reads = 0;
  const repair = load(sourceOf('async function codeAutoDebugRepair(', 'function codePendingView('), 'codeAutoDebugRepair', {
    codePushGuard: () => '只有主人账号能推送',
    codeGetFile: async () => { reads++; throw new Error('must not read'); }
  });
  const result = await repair({}, 'non-owner', { repo: 'owner/repo', branch: 'code/task', edits: [{ path: 'src/app.js' }] });
  assert.equal(result.ok, false);
  assert.match(result.msg, /权限策略拒绝/);
  assert.equal(reads, 0);
});

test('P2-PERM-017: legacy UI confirms pending discard and rollback before sending destructive requests', () => {
  assert.match(studio, /不推会删除本次临时分支及其中的未接受改动/);
  assert.match(studio, /confirm_delete: !yes \|\| \(yes && !selected\.length\)/);
  assert.match(frontend, /confirm_rollback: true/);
  assert.match(worker, /confirm_delete: b\.confirm_delete === true/);
});


test('P2-PERM-018: real HTTP merge route rejects missing confirm_merge before lock or Git mutation', async () => {
  const mergePolicy = sourceOf('function codeMergeConfirmation(', 'const codeHistoryKey =');
  const mergeWrapper = sourceOf('async function codeWorkbenchBranchMerge(', 'async function codeCompleteSuggestion(');
  const routeStart = worker.indexOf('if (path === "/api/code/branch/merge" && request.method === "POST")');
  const routeEnd = worker.indexOf('if (path === "/api/code/branch/discard" && request.method === "POST")', routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, 'public merge route markers exist');
  const routeBlock = worker.slice(routeStart, routeEnd);
  let lockCalls = 0, mergeCalls = 0;
  const routeSource = [
    'async function route(request, env) {',
    'const url = new URL(request.url);',
    'const path = url.pathname;',
    routeBlock,
    'return new Response("not found", { status: 404 });',
    '}'
  ].join('\n');
  const handler = load(
    [mergePolicy, mergeWrapper, routeSource].join('\n'),
    'route',
    {
      URL, Request, Response,
      userFromReq: async () => 'owner',
      json: (value, status = 200) => new Response(JSON.stringify(value), {
        status,
        headers: { 'Content-Type': 'application/json' }
      }),
      codeWorkbenchWithLock: async (_env, _user, _repo, _operation, run) => {
        lockCalls++;
        return run();
      },
      codeWorkbenchBranchMergeUnlocked: async () => {
        mergeCalls++;
        return { ok: true, merged: true };
      }
    }
  );
  const env = {
    KV: {
      async get(key) { return key === 'token:api-e2e-token' ? 'owner' : null; }
    }
  };
  const request = body => new Request('https://worker.test/api/code/branch/merge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo: 'owner/repo', branch: 'code/task', token: 'api-e2e-token', ...body })
  });

  const deniedResponse = await handler(request({}), env);
  const denied = await deniedResponse.json();
  assert.equal(deniedResponse.ok, false);
  assert.equal(denied.confirmation_required, true);
  assert.equal(denied.status, 409);
  assert.equal(lockCalls, 0, 'public API must reject before acquiring the merge lock');
  assert.equal(mergeCalls, 0, 'public API must not reach the internal Git merge');

  const acceptedResponse = await handler(request({ confirm_merge: true }), env);
  const accepted = await acceptedResponse.json();
  assert.equal(acceptedResponse.ok, true);
  assert.equal(accepted.merged, true);
  assert.equal(lockCalls, 1);
  assert.equal(mergeCalls, 1);
});


test('P2-PERM-019: authenticated execution routes preserve identity and reject non-owner before dispatch', async () => {
  const authSource = sourceOf('function sameStr(', 'const getKeys =');
  const ownerSource = sourceOf('function codeOwnerGuard(', 'function codeCommandConfirmation(');
  const routeBlock = (start, end) => {
    const a = worker.indexOf(start), b = worker.indexOf(end, a);
    assert.ok(a >= 0 && b > a, 'route markers exist: ' + start);
    return worker.slice(a, b);
  };
  const routes = [
    routeBlock('if (path === "/api/code/retry" && request.method === "POST")', 'if (path === "/api/code/verify" && request.method === "POST")'),
    routeBlock('if (path === "/api/code/verify" && request.method === "POST")', 'if (path === "/api/code/verify" && request.method === "GET")'),
    routeBlock('if (path === "/api/code/deploy" && request.method === "POST")', 'if (path === "/api/code/deploy" && request.method === "GET")'),
    routeBlock('if (path === "/api/code/both" && request.method === "POST")', 'if (path === "/api/code/both" && request.method === "GET")'),
    routeBlock('if (path === "/api/code/branch/merge" && request.method === "POST")', 'if (path === "/api/code/branch/discard" && request.method === "POST")'),
    routeBlock('if (path === "/api/code/branch/discard" && request.method === "POST")', 'if (path === "/api/code/tree" && request.method === "GET")'),
    routeBlock('if (path === "/api/code/rollback" && request.method === "POST")', 'if (path === "/api/code/force-clear" && request.method === "POST")')
  ];
  const routeSource = [
    'async function route(request, env) {',
    'const url = new URL(request.url); const path = url.pathname;',
    ...routes,
    'return new Response("not found", { status: 404 });',
    '}'
  ].join('\n');
  const invoked = [];
  const ownerGuard = policyHelpers().codeOwnerGuard;
  const guarded = name => async (env, user) => {
    const denied = ownerGuard(env, user, name);
    invoked.push({ name, user, denied: !!denied });
    return denied ? { ok: false, status: 403, msg: denied } : { ok: true, name };
  };
  const handler = load(authSource + '\n' + ownerSource + '\n' + routeSource, 'route', {
    URL, Request, Response, Headers, Date,
    agentRoutes: async () => null,
    json: (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } }),
    codeRetryRun: guarded('retry'), codeVerifyStart: guarded('verify'),
    codeDeployStart: guarded('deploy'), codeBothStart: guarded('both'),
    codeWorkbenchBranchMerge: guarded('merge'), codeWorkbenchBranchDiscard: guarded('discard'),
    codeRollback: guarded('rollback')
  });
  const users = new Map([
    ['token:owner-token', 'owner'],
    ['token:intruder-token', 'intruder']
  ]);
  const env = { CODE_OWNER: 'owner', KV: { get: async key => users.get(key) || null } };
  const paths = ['/api/code/retry', '/api/code/verify', '/api/code/deploy', '/api/code/both', '/api/code/branch/merge', '/api/code/branch/discard', '/api/code/rollback'];
  for (const path of paths) {
    for (const authorization of ['', 'Bearer invalid-token', 'Bearer expired-token']) {
      const request = new Request('https://worker.test' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) }, body: JSON.stringify({ repo: 'owner/repo', ref: 'main', run_id: '12345', id: 'history-1', kind: 'verify' }) });
      const response = await handler(request, env);
      assert.equal(response.status, 401, path + ' rejects missing/invalid/expired authentication');
    }
    const before = invoked.length;
    const intruder = new Request('https://worker.test' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer intruder-token' }, body: JSON.stringify({ repo: 'owner/repo', ref: 'main', run_id: '12345', id: 'history-1', kind: 'verify' }) });
    const denied = await handler(intruder, env);
    assert.notEqual(denied.status, 200, path + ' rejects an authenticated non-owner');
    assert.equal(invoked.length, before + 1);
    assert.equal(invoked[invoked.length - 1].user, 'intruder', path + ' forwards the authenticated identity');
    assert.equal(invoked[invoked.length - 1].denied, true);
    const owner = new Request('https://worker.test' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner-token' }, body: JSON.stringify({ repo: 'owner/repo', ref: 'main', run_id: '12345', id: 'history-1', kind: 'verify' }) });
    const accepted = await handler(owner, env);
    assert.equal(accepted.status, 200, path + ' dispatches for the configured owner');
    assert.equal(invoked[invoked.length - 1].user, 'owner');
    assert.equal(invoked[invoked.length - 1].denied, false);
  }
});
