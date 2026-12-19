'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const overviewStart = worker.indexOf('const CODE_PROJECT_CONTEXT_PATH =');
const overviewEnd = worker.indexOf('async function codeUpdateFile(', overviewStart);
assert.ok(overviewStart >= 0 && overviewEnd > overviewStart, 'project overview helpers exist');

function loadOverview() {
  const allowStart = worker.indexOf('const codeRepoList =');
  const allowEnd = worker.indexOf('const CODE_VERIFY_WORKFLOW', allowStart);
  const guardStart = worker.indexOf('function codePathProtected(');
  const guardEnd = worker.indexOf('function codePushGuard(', guardStart);
  assert.ok(allowStart >= 0 && allowEnd > allowStart);
  assert.ok(guardStart >= 0 && guardEnd > guardStart);
  const sandbox = { Set, Map, String, JSON, RegExp, Object, Array, sameStr: (a, b) => String(a).toLowerCase() === String(b).toLowerCase(), githubAppAccess: async (env, user, repo) => user === 'owner' && (env.installationRepositories || []).includes(repo) ? { ok: true, token: 'installation-token-test', account: { login: 'owner' }, repository: { full_name: repo } } : { ok: false, status: 403 }, getKeys: value => String(value || '').split(',').map(item => item.trim()).filter(Boolean) };
  vm.runInNewContext(
    worker.slice(allowStart, allowEnd) +
    worker.slice(guardStart, guardEnd) +
    worker.slice(overviewStart, overviewEnd) +
    '\nglobalThis.api = { codeProjectOverview, codeProjectContextSafePath, codeProjectContextRedact };',
    sandbox
  );
  return sandbox.api;
}

test('P2-OVERVIEW-001: project overview reads the complete safe file tree and explains purpose from README/package metadata', async () => {
  const api = loadOverview();
  const reads = [];
  const files = ['README.md', 'package.json', 'src/main.js', 'src/routes/api.js', 'tests/app.test.js', '.env', 'secrets/prod.json', 'certs/client.pem'];
  const result = await api.codeProjectOverview(
    { installationRepositories: ['owner/app'] }, 'owner/app', 'main', { ok: true, files },
    async (_env, _repo, file) => {
      reads.push(file);
      if (file === 'README.md') return { ok: true, exists: true, text: '# App\n\nA workflow automation service for project delivery.' };
      if (file === 'package.json') return { ok: true, exists: true, text: '{"name":"app","description":"A project delivery service","scripts":{"test":"node --test","build":"node build.js"},"dependencies":{"hono":"^4.0.0"}}' };
      return { ok: true, exists: false };
    }, 'owner'
  );
  assert.equal(result.ok, true);
  assert.equal(result.fileCount, 5);
  assert.match(result.content, /A project delivery service/);
  assert.match(result.content, /src\/routes\/api\.js/);
  assert.match(result.content, /tests\/app\.test\.js/);
  assert.doesNotMatch(result.content, /\.env|secrets\/prod|client\.pem/);
  assert.deepEqual(reads, ['README.md', 'package.json']);
});

test('P2-OVERVIEW-002: project overview redacts credentials and private key material', () => {
  const api = loadOverview();
  const raw = 'token=super-secret-value Bearer abcdefghijklmnopqrstuvwxyz012345 ghp_123456789012345678901234567890123456 -----BEGIN PRIVATE KEY-----PRIVATE-----END PRIVATE KEY-----';
  const safe = api.codeProjectContextRedact(raw);
  assert.doesNotMatch(safe, /super-secret-value|abcdefghijklmnopqrstuvwxyz012345|ghp_123456789|PRIVATE-----END/);
  assert.match(safe, /\[REDACTED\]/);
});

test('P2-OVERVIEW-003: oversized project trees fail closed instead of giving Agent a partial file list', async () => {
  const api = loadOverview();
  const files = Array.from({ length: 1800 }, (_, i) => 'src/generated/module-' + i + '.js');
  const result = await api.codeProjectOverview(
    { installationRepositories: ['owner/app'] }, 'owner/app', 'main', { ok: true, files },
    async () => ({ ok: true, exists: false }), 'owner'
  );
  assert.equal(result.ok, false);
  assert.match(result.msg, /安全上下文上限/);
});

test('P2-OVERVIEW-007: incomplete GitHub trees fail closed before any documentation reads', async () => {
  const api = loadOverview();
  let reads = 0;
  const result = await api.codeProjectOverview(
    { installationRepositories: ['owner/app'] }, 'owner/app', 'main', { ok: true, files: ['README.md'], truncated: true },
    async () => { reads++; return { ok: true, exists: true, text: 'not complete' }; }, 'owner'
  );
  assert.equal(result.ok, false);
  assert.match(result.msg, /文件树不完整/);
  assert.equal(reads, 0);
});

test('P2-OVERVIEW-004: repositories outside GitHub App selection are denied before reading any files', async () => {
  const api = loadOverview();
  let reads = 0;
  const result = await api.codeProjectOverview(
    { installationRepositories: ['owner/allowed'] }, 'owner/denied', 'main', { ok: true, files: ['README.md'] },
    async () => { reads++; return { ok: true, exists: true, text: 'not allowed' }; }, 'owner'
  );
  assert.equal(result.ok, false);
  assert.equal(reads, 0);
});

test('P2-OVERVIEW-005: project task writes the generated overview before calling the model and injects it into the prompt', () => {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('async function codeConfirm(', start);
  const project = worker.slice(start, end);
  assert.ok(project.indexOf('await codeProjectOverview(') < project.indexOf('await codeLLM('));
  assert.match(project, /code:project-context:/);
  assert.match(project, /【项目全景文件：/);
  assert.ok(worker.includes('path === "/api/code/project-context" && request.method === "GET"'));
});

test('P2-OVERVIEW-006: project overview path filtering excludes sensitive directories and key files', () => {
  const api = loadOverview();
  for (const file of ['.env', '.env.production', 'secrets/prod.json', 'private/key.txt', 'certs/client.pem', 'id_rsa']) {
    assert.equal(api.codeProjectContextSafePath(file), false, file);
  }
  for (const file of ['README.md', 'src/index.js', 'tests/app.test.js', 'docs/ARCHITECTURE.md']) {
    assert.equal(api.codeProjectContextSafePath(file), true, file);
  }
});


function loadProjectTask(stubs) {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('async function codeConfirm(', start);
  const manifestStart = worker.indexOf('function codeTaskManifestNormalize(');
  const manifestEnd = worker.indexOf('\nfunction workbenchPolicyScopeResolve(', manifestStart);
  const pathContract = worker.match(/^const codePathOk = .*;$/m);
  assert.ok(start >= 0 && end > start, 'project task implementation exists');
  assert.ok(manifestStart >= 0 && manifestEnd > manifestStart && pathContract, 'real task manifest and path contracts exist');
  const sandbox = {
    ...stubs,
    codeRepoReadAccess: stubs.codeRepoReadAccess || (async () => ({ ok: true })),
    codeOwnerGuard: stubs.codeOwnerGuard || (() => ""),
    codeVerifyRef: stubs.codeVerifyRef || ((ref) => ref === 'main' ? 'main' : null),
    codeEditProposalNormalize: stubs.codeEditProposalNormalize || (() => null),
    Date, String, Number, Object, Array, Set, Map, RegExp, JSON, Math,
  };
  vm.runInNewContext(
    pathContract[0] + '\n' +
    worker.slice(manifestStart, manifestEnd) + '\n' +
    worker.slice(start, end) + '\nglobalThis.invoke = codeProject;',
    sandbox
  );
  return sandbox.invoke;
}

function projectTaskHarness(overrides = {}) {
  const calls = [];
  const overviewContent = '# PROJECT_CONTEXT.md\n\nUNIQUE_PROJECT_OVERVIEW_FOR_MODEL\n\n## 完整文件结构\n- src/main.js\n';
  const env = {
    CODE_CLAIMS: {},
    KV: {
      put: async (key, value) => {
        calls.push(['kv.put', key, JSON.parse(value)]);
        if (overrides.kvError) throw new Error('KV write denied');
      }
    }
  };
  const stubs = {
    codePendingRepo: (_env, repo) => repo,
    codeTaskId: value => /^task-[a-z0-9-]+$/.test(String(value || '')) ? String(value) : '',
    codeNewTaskId: () => 'task-generated-fallback',
    codeTaskRecord: async (...args) => {
      calls.push(['task.record', ...args]);
      const patch = args[4] || {};
      return { ok: true, owner_user: args[1], repo: args[2], task_id: args[3], task_manifest: patch.task_manifest || undefined };
    },
    codePendingLoad: async () => null,
    codePendingActive: () => false,
    codeFileTree: async (_env, repo, ref) => {
      calls.push(['tree', repo, ref]);
      return overrides.tree || { ok: true, files: ['README.md', 'package.json', 'src/main.js'], totalFiles: 3, truncated: false };
    },
    codeProjectOverview: async (_env, repo, ref, tree) => {
      calls.push(['overview', repo, ref, tree.files.length]);
      return overrides.overview || {
        ok: true, path: 'PROJECT_CONTEXT.md', repo, ref, purpose: 'A test project',
        fileCount: tree.files.length, content: overviewContent
      };
    },
    codePreferencesLoad: async () => ({}),
    agentContextBuild: async (_env, input) => {
      calls.push(['cognitive', input.user, input.repo, input.channel]);
      return { systemPrompt: 'shared cognitive context' };
    },
    codePreferencesPrompt: () => '',
    codePathProtected: path => String(path).startsWith('.env'),
    codePushGuard: () => '',
    codeWorkbenchPolicyEvaluate: input => { calls.push(['policy', input]); return overrides.policy || { ok: true }; },
    codeCreateTempBranch: async () => { calls.push(['branch.create']); return { ok: true, branch: 'code/test', base: 'main', sha: 'a'.repeat(40) }; },
    codeGetFile: async (_env, repo, path, ref) => {
      calls.push(['read.file', repo, path, ref]);
      return { ok: true, exists: true, sha: 'a'.repeat(40), text: 'export const value = 1;\n' };
    },
    textOf: value => String(value || ''),
    codeEditRules: () => 'existing edit rules',
    codeKeywords: () => [],
    codePick: value => value,
    codeShow: (path, content) => '### ' + path + '\n' + content,
    codeLLM: async (_env, messages) => {
      calls.push(['model', messages]);
      return { text: 'ASK: Which behavior should be prioritized?', from: 'test-model' };
    },
    codeParseEdits: () => [],
    codeCut: value => String(value)
  };
  return {
    calls, env, overviewContent,
    invoke: loadProjectTask(stubs)
  };
}

test('P2-OVERVIEW-008: project task persists the generated overview and sends its exact content to the model before editing', async () => {
  const h = projectTaskHarness();
  const result = await h.invoke(
    h.env, 'user-1',
    { names: ['Demo'], repo: 'owner/app', files: ['src/main.js'] },
    'Please update src/main.js after understanding the project',
    [], false, 'task-project-context-001'
  );

  assert.equal(result.ok, true);
  assert.equal(result.ask, true);
  const names = h.calls.map(call => call[0]);
  assert.ok(names.indexOf('tree') >= 0);
  assert.ok(names.indexOf('overview') > names.indexOf('tree'));
  assert.ok(names.indexOf('kv.put') > names.indexOf('overview'));
  assert.ok(names.indexOf('model') > names.indexOf('kv.put'));

  const stored = h.calls.find(call => call[0] === 'kv.put');
  assert.equal(stored[1], 'code:project-context:owner/app');
  assert.equal(stored[2].path, 'PROJECT_CONTEXT.md');
  assert.equal(stored[2].content, h.overviewContent);

  const modelCall = h.calls.find(call => call[0] === 'model');
  assert.match(modelCall[1][1].content, /【项目全景文件：PROJECT_CONTEXT\.md】/);
  assert.ok(modelCall[1][1].content.includes(h.overviewContent));
});

test('P2-OVERVIEW-009: incomplete overview or failed KV persistence stops before any model call', async () => {
  const failedOverview = projectTaskHarness({
    overview: { ok: false, msg: 'GitHub tree incomplete' }
  });
  const overviewResult = await failedOverview.invoke(
    failedOverview.env, 'user-1',
    { names: ['Demo'], repo: 'owner/app', files: ['src/main.js'] },
    'Update src/main.js', [], false, 'task-project-context-002'
  );
  assert.equal(overviewResult.ok, false);
  assert.equal(failedOverview.calls.some(call => call[0] === 'model'), false);
  assert.equal(failedOverview.calls.some(call => call[0] === 'kv.put'), false);

  const failedKV = projectTaskHarness({ kvError: true });
  const kvResult = await failedKV.invoke(
    failedKV.env, 'user-1',
    { names: ['Demo'], repo: 'owner/app', files: ['src/main.js'] },
    'Update src/main.js', [], false, 'task-project-context-003'
  );
  assert.equal(kvResult.ok, false);
  assert.match(kvResult.reply, /项目全景文件写入 KV 失败/);
  assert.equal(failedKV.calls.some(call => call[0] === 'model'), false);
});


test('P2-OVERVIEW-010: AI project task refuses branch creation when unified task policy denies', async () => {
  const h = projectTaskHarness({ policy: { ok: false, reason: 'workbench_task_scope_incomplete' } });
  const result = await h.invoke(
    h.env, 'user-1',
    { names: ['Demo'], repo: 'owner/app', files: ['src/main.js'] },
    'Please update src/main.js after understanding the project',
    [], false, 'task-project-context-policy-deny'
  );
  assert.equal(result.ok, false);
  assert.match(result.reply, /统一策略拒绝创建代码临时分支/);
  const policy = h.calls.find(call => call[0] === 'policy');
  assert.equal(policy[1].operation, 'workbench.branch.create');
  assert.equal(policy[1].allowUnpersistedTask, undefined);
  assert.equal(policy[1].allowUncheckpointedTask, true);
  assert.equal(policy[1].taskRecord.owner_user, 'user-1');
  assert.equal(policy[1].taskRecord.repo, 'owner/app');
  assert.equal(policy[1].taskRecord.task_id, policy[1].taskId);
  assert.deepEqual(Array.from(policy[1].taskRecord.task_manifest.allowed_paths), ['src/main.js']);
  assert.equal(h.calls.some(call => call[0] === 'model'), false);
  assert.equal(h.calls.some(call => call[0] === 'branch.create'), false);
});

test('P2-OVERVIEW-011: creating a docs file never falls back to default worker.js reads', () => {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('async function codeConfirm(', start);
  const project = worker.slice(start, end);
  const resolverStart = worker.indexOf('function codeTaskManifestResolvePaths(');
  const resolverEnd = worker.indexOf('function codeTaskManifestBuild(', resolverStart);
  const resolver = worker.slice(resolverStart, resolverEnd);
  assert.match(project, /const manifestObjective = lockedManifest \? lockedManifest\.objective : req/);
  assert.match(project, /codeTaskManifestResolvePaths\(manifestObjective, allPaths, proj\.files\)/);
  assert.match(resolver, /newFileIntent/);
  assert.match(resolver, /newFileIntent && !mentioned\.length[\s\S]{0,260}不会回退读取 worker\.js/);
  assert.match(resolver, /newPaths\.push\(wanted\)/);
  assert.match(project, /CODE_NEW_FILE_SENTINEL/);
  assert.match(project, /const isNewFile = newPaths\.includes\(path\)/);
  assert.match(project, /codeUpdateFile\(env, proj\.repo, path, final\.out\[path\]/);
});

test('P2-OVERVIEW-012: explicit missing non-create path fails instead of reading default project files', () => {
  const resolverStart = worker.indexOf('function codeTaskManifestResolvePaths(');
  const resolverEnd = worker.indexOf('function codeTaskManifestBuild(', resolverStart);
  const resolver = worker.slice(resolverStart, resolverEnd);
  assert.match(resolver, /指定路径「" \+ wanted \+ "」在仓库中不存在/);
  assert.match(resolver, /defaultPaths/);
  assert.match(resolver, /if \(!resolved\.length && !newFileIntent\)/);
});

