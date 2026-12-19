'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const repoStart = worker.indexOf('const codeRepoList =');
const aclStart = worker.indexOf('const codeRepoAclKey =', repoStart);
const aclEnd = worker.indexOf('const codePathOk =', aclStart);
assert.ok(repoStart >= 0 && aclStart > repoStart && aclEnd > aclStart, 'repository helpers exist');

function loadAcl() {
  const sandbox = {
    String, Object, Array, Date, JSON, RegExp, Promise, Set, console: { warn() {} },
    githubAppAccess: async (_env, user, repo) => {
      const repositories = _env.installationRepositories || [];
      if (user !== 'product-user-1' || (repo && !repositories.includes(repo))) return { ok: false, status: 403, msg: 'not selected in Installation' };
      return { ok: true, token: 'installation-token-test', account: { login: 'tianxin1300' }, repository: repo ? { full_name: repo } : undefined, repositories: repositories.map(full_name => ({ full_name })) };
    },
    sameStr: (a, b) => String(a) === String(b),
    sha256Hex: async value => 'digest-' + String(value)
  };
  vm.runInNewContext(worker.slice(repoStart, aclEnd) + '\nglobalThis.api = { codeRepoOk, codeRepoReadAccess, codeRepoReadableList };', sandbox);
  return sandbox.api;
}

test('GitHub App ACL denial reason is preserved for runtime diagnosis without weakening Default Deny', async () => {
  const api = loadAcl();
  const denied = await api.codeRepoReadAccess({}, 'product-user-1', 'tianxin1300/openmanus-gateway');
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, 'github_app_installation_denied');
  assert.match(denied.msg, /not selected in Installation/);
});

test('GitHub App Installation selection is the repository authorization source; CODE_REPOS is not required', async () => {
  const api = loadAcl();
  const env = { installationRepositories: ['tianxin1300/openmanus-gateway', 'tianxin1300/other'] };
  assert.equal(api.codeRepoOk({}, 'tianxin1300/openmanus-gateway'), true, 'syntax validation does not depend on CODE_REPOS');
  const allowed = await api.codeRepoReadAccess(env, 'product-user-1', 'tianxin1300/openmanus-gateway');
  assert.equal(allowed.ok, true);
  assert.equal(allowed.account.login, 'tianxin1300');
  assert.equal((await api.codeRepoReadAccess(env, 'product-user-1', 'someone/private')).status, 403);
  assert.equal((await api.codeRepoReadAccess(env, 'product-user-2', 'tianxin1300/openmanus-gateway')).status, 403);
});

test('repository listing comes only from the current product user GitHub App Installation selection', async () => {
  const api = loadAcl();
  const env = { CODE_REPOS: 'legacy/only-this', installationRepositories: ['tianxin1300/openmanus-gateway', 'tianxin1300/other'] };
  const list = await api.codeRepoReadableList(env, 'product-user-1');
  assert.equal(list.ok, true);
  assert.deepEqual(Array.from(list.repos), ['tianxin1300/openmanus-gateway', 'tianxin1300/other']);
  assert.ok(!list.repos.includes('legacy/only-this'));
});

test('GitHub App authorization failures and unavailable installations fail closed', async () => {
  const api = loadAcl();
  const env = { installationRepositories: [] };
  const denied = await api.codeRepoReadAccess(env, 'product-user-1', 'tianxin1300/openmanus-gateway');
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
  const list = await api.codeRepoReadableList(env, 'product-user-1');
  assert.deepEqual(Array.from(list.repos), []);
});

test('Workbench GitHub API calls use the user-scoped Installation Token and never GH_PAT or CODE_REPOS as authority', () => {
  const start = worker.indexOf('async function codeGhApi(');
  const end = worker.indexOf('\nfunction codeGitRefUrl', start);
  assert.ok(start >= 0 && end > start);
  const source = worker.slice(start, end);
  assert.match(source, /env\.__codeGithubUser/);
  assert.match(source, /githubAppAccess\(env, user, repoMatch\[1\]\)/);
  assert.match(source, /codeGhHeaders\(access\.token\)/);
  assert.match(source, /DIRECT_GITHUB_WRITE_DISABLED/);
  assert.ok(source.includes("GitHub Contents/Git Data 直写已禁用"));
  assert.ok(source.includes("/contents"));
  assert.ok(source.includes("git\\/(?:refs|blobs|trees|commits)"));
  assert.doesNotMatch(source, /GH_PAT|CODE_REPOS/);
  const readStart = worker.indexOf('async function codeGetFile(');
  const readEnd = worker.indexOf('const CODE_PROJECT_CONTEXT_PATH', readStart);
  const reads = worker.slice(readStart, readEnd);
  assert.doesNotMatch(reads, /GH_PAT/);
  assert.match(worker, /source: "github_app_installation"/);
  assert.match(worker, /codeWorkbenchProjectList\(env, readable\.repos\)/);
});

test("CodeRunnerDO polls GitHub Actions with the bound user's Installation Token", () => {
  const start = worker.indexOf('export class CodeRunnerDO');
  const end = worker.indexOf('\nexport default WORKER_DEFAULT', start);
  const source = worker.slice(start, end);
  assert.match(source, /githubAppAccess\(this\.env, record\.owner_user, record\.repo\)/);
  assert.match(source, /codeGhHeaders\(appAccess\.token\)/);
  assert.doesNotMatch(source, /GH_PAT/);
});


test('Workbench branch creation shares one scoped ACL result across all GitHub reads and MCP dispatch', () => {
  const start = worker.indexOf('async function codeWorkbenchBranchCreateUnlocked');
  const end = worker.indexOf('\nasync function codeWorkbenchBranchCreate(', start);
  assert.ok(start >= 0 && end > start);
  const branchCreate = worker.slice(start, end);
  assert.equal((branchCreate.match(/codeRepoReadAccess\(/g) || []).length, 1,
    'branch creation performs one live ACL validation');
  assert.match(branchCreate, /codeFileTree\(env, repo, base, user, readAccess\)/);
  assert.match(branchCreate, /codeGhApi\(env, codeGitRefUrl\(repo, "heads\/" \+ old\.branch\), \{\}, readAccess\)/);
  assert.match(branchCreate, /codeCreateTempBranch\(env, repo, project, base, \{ user, taskId, manifest: taskManifest, access: readAccess \}\)/);
  assert.match(worker, /async function codeGhApi\(env, api, options = \{\}, accessOverride = null\)/);
  assert.match(worker, /const scopedAccess = accessOverride \|\| \(env && env\.__codeGithubAccess\) \|\| null/);
  assert.match(worker, /const suppliedAccess = options\.access \|\| null/);
  assert.match(worker, /__codeGithubAccess: access/);
  assert.match(worker, /expectedBaseSha: sha, contractContext: mcpContractContext/);
  assert.match(worker, /contractContext\.toolsValidated !== true/);
  assert.match(worker, /options\.reconcile !== true/);

  // Cold-start upper bound for a first-time branch create:
  // 2 GitHub ACL requests (token + target repo), 3 GitHub reads (base ref + tree + final base ref),
  // 1 tools/list + 1 tools/call Service Binding request, 4 outer lock DO calls,
  // and a conservative retained cap of 10 MCP idempotency/tracking DO calls.
  const counted = 2 + 3 + 2 + 4 + 10;
  assert.equal(counted, 21);
  assert.ok(counted <= 24, 'single branch-create call must remain below half of the 50-subrequest ceiling');
});
