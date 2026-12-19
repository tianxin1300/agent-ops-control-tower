const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const worker = fs.readFileSync(require('node:path').join(__dirname, '..', 'worker.js'), 'utf8');

function sourceBetween(startToken, endToken) {
  const start = worker.indexOf(startToken);
  const end = worker.indexOf(endToken, start);
  assert.ok(start >= 0 && end > start, 'expected Worker source boundary: ' + startToken);
  return worker.slice(start, end);
}

const schemaSource = sourceBetween('const FS_TOOL_ARGUMENT_SCHEMAS =', 'function fsToolPolicyCheck(');

function loadWorkflowContext({ task = validTask(), branchRecord = null, repoAllowed = true } = {}) {
  const source = sourceBetween('function workbenchPolicyScopeResolve(', '\nconst codeTaskKey');
  const sandbox = {
    URL, Date, String, JSON, Object, Array, Set, Number, RegExp,
    codeVerifyRef: value => typeof value === 'string' && /^[A-Za-z0-9._/-]{1,120}$/.test(value) && !value.includes('..') ? value : null,
    codeRepoOk: (_env, repo) => repoAllowed && ['owner/repo', 'owner/other'].includes(repo),
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeNewTaskId: () => { generatedTaskIds++; return 'task-newtaskid123'; },
    codeTaskMatches: (stored, supplied) => !stored || !supplied || stored === supplied,
    codeTaskManifestNormalize: value => value && value.version === 1 && typeof value.base_ref === 'string' && Array.isArray(value.allowed_paths) ? value : null,
    codeTaskLoad: async (_env, _user, repo, taskId) => task && task.repo.toLowerCase() === repo.toLowerCase() && task.task_id === taskId ? task : null,
    codeTaskRecord: async () => ({ task_id: 'task-legacyid123' }),
    codeWorkbenchBranchKey: () => 'branch-record',
    codeTaskRecordWrites: 0,
    codeNewTaskIdCalls: 0,
    codeTaskManifestAllowsPath: (manifest, path) => !!manifest && manifest.allowed_paths.includes(path),
    codePathOk: path => typeof path === 'string' && !!path && !path.startsWith('/') && !path.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: path => /(^|\/)\.git(?:\/|$)|(^|\/)\.env(?:$|[.\/])/.test(String(path || ''))
  };
  sandbox.codeNewTaskId = () => { sandbox.codeNewTaskIdCalls++; return 'task-newtaskid123'; };
  sandbox.codeTaskRecord = async () => { sandbox.codeTaskRecordWrites++; return { task_id: 'task-legacyid123' }; };
  sandbox.__kv = { get: async () => branchRecord, put: async () => {} };
  vm.runInNewContext(source + '\nglobalThis.invoke = codeWorkflowContext;', sandbox);
  return { invoke: sandbox.invoke, sandbox, env: { KV: sandbox.__kv } };
}

function validTask(overrides = {}) {
  return {
    owner_user: 'user-1',
    repo: 'owner/repo',
    task_id: 'task-abcdefgh1234',
    task_manifest: {
      version: 1, objective: 'change a file', base_ref: 'main',
      allowed_paths: ['worker.js'], expected_outputs: ['updated worker'], exit_checks: ['tests pass']
    },
    checkpoint: {
      version: 1, branch: 'code/task-abcdefgh', base_ref: 'main',
      base_sha: 'a'.repeat(40), files: { 'worker.js': { base_blob_sha: 'b'.repeat(40) } }
    },
    ...overrides
  };
}

test('TSP-001: explicit task ID must resolve to a persisted task in the exact repository and owner scope', async () => {
  const { invoke, env } = loadWorkflowContext();
  const result = await invoke(env, 'user-1', { repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' });
  assert.equal(result.ok, true);
  assert.equal(result.task_id, 'task-abcdefgh1234');
});

test('TSP-002: explicit task ID cannot be replayed against another allowed repository', async () => {
  const { invoke, env } = loadWorkflowContext();
  const result = await invoke(env, 'user-1', { repo: 'owner/other', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
});

test('TSP-003: task ID cannot authorize a different branch or commit ref', async () => {
  const { invoke, env } = loadWorkflowContext({ branchRecord: { branch: 'code/other-task', task_id: 'task-abcdefgh1234' } });
  const result = await invoke(env, 'user-1', { repo: 'owner/repo', ref: 'main', task_id: 'task-abcdefgh1234' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
});

test('TSP-004: missing task record, manifest, or checkpoint fails closed', async () => {
  const { invoke, env } = loadWorkflowContext({ task: null });
  const result = await invoke(env, 'user-1', { repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
});

test('TSP-005: task record owner mismatch fails closed', async () => {
  const { invoke, env } = loadWorkflowContext({ task: validTask({ owner_user: 'someone-else' }) });
  const result = await invoke(env, 'user-1', { repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
});

test('TSP-006: a task-bound branch record with a different task ID is rejected', async () => {
  const { invoke, env } = loadWorkflowContext({ branchRecord: { branch: 'code/task-abcdefgh', task_id: 'task-otherid12345' } });
  const result = await invoke(env, 'user-1', { repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
});

test('TSP-007: unbound owner-confirmed workflow requests remain distinct from task-bound requests', async () => {
  const { invoke, env, sandbox } = loadWorkflowContext({ task: null });
  const result = await invoke(env, 'user-1', { repo: 'owner/repo', ref: 'main' });
  assert.equal(result.ok, true);
  assert.equal(result.task_id, 'task-newtaskid123');
  assert.equal(sandbox.codeNewTaskIdCalls, 1);
});

test('TSP-064: an unbound non-main workflow ref cannot bypass persisted task and branch binding', async () => {
  const { invoke, env, sandbox } = loadWorkflowContext({ task: null });
  const result = await invoke(env, 'user-1', { repo: 'owner/repo', ref: 'code/unbound-task-branch' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(sandbox.codeNewTaskIdCalls, 0, 'denial must occur before creating a synthetic task ID');
});

test('TSP-065: a legacy branch record without a task ID cannot be upgraded into workflow authority', async () => {
  const { invoke, env, sandbox } = loadWorkflowContext({
    task: null,
    branchRecord: { branch: 'code/legacy-unbound', task_id: '' }
  });
  const result = await invoke(env, 'user-1', { repo: 'owner/repo', ref: 'code/legacy-unbound' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(sandbox.codeNewTaskIdCalls, 0);
});

function loadCodeGhApi(fetchImpl) {
  const source = sourceBetween('async function codeGhApi(', '\nfunction codeGitRefUrl');
  const sandbox = {
    URL, AbortSignal, Map, String, JSON, Object,
    codeWorkbenchLocalLockControllers: new Map(),
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeGhHeaders: token => ({ Authorization: 'Bearer ' + token }),
    githubAppAccess: async (_env, user, repo) => user === 'owner' && repo === 'owner/repo' ? { ok: true, token: 'installation-token-test' } : { ok: false, status: 403 },
    T: () => new AbortController().signal,
    fetch: fetchImpl
  };
  vm.runInNewContext(source + '\nglobalThis.invoke = codeGhApi;', sandbox);
  return sandbox.invoke;
}

test('TSP-008: GitHub API helper rejects non-allowlisted hosts before network access', async () => {
  let calls = 0;
  const invoke = loadCodeGhApi(async () => { calls++; throw new Error('must not fetch'); });
  const result = await invoke({ GH_PAT: 'configured' }, 'https://attacker.example/repos/owner/repo/git/refs/heads/main');
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(calls, 0);
});

test('TSP-009: GitHub API helper rejects repositories outside CODE_REPOS before network access', async () => {
  let calls = 0;
  const invoke = loadCodeGhApi(async () => { calls++; throw new Error('must not fetch'); });
  const result = await invoke({ __codeGithubUser: 'owner' }, 'https://api.github.com/repos/attacker/repo/git/refs/heads/main');
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(calls, 0);
});

test('TSP-010: GitHub API helper disables redirects so credentials cannot follow a host change', async () => {
  let captured;
  const invoke = loadCodeGhApi(async (_url, options) => {
    captured = options;
    return { ok: true, status: 200, text: async () => '{"ok":true}' };
  });
  const result = await invoke({ __codeGithubUser: 'owner' }, 'https://api.github.com/repos/owner/repo/git/refs/heads/main');
  assert.equal(result.ok, true);
  assert.equal(captured.redirect, 'error');
});

test('TSP-011: network policy rejects malformed URLs and non-HTTPS GitHub endpoints', async () => {
  let calls = 0;
  const invoke = loadCodeGhApi(async () => { calls++; throw new Error('must not fetch'); });
  for (const url of ['not-a-url', 'http://api.github.com/repos/owner/repo/git/refs/heads/main', 'https://user:pass@api.github.com/repos/owner/repo']) {
    const result = await invoke({ __codeGithubUser: 'owner' }, url);
    assert.equal(result.ok, false);
  }
  assert.equal(calls, 0);
});

test('TSP-012: checkpoint snapshots cannot expand beyond the immutable task manifest paths', async () => {
  const source = sourceBetween('async function codeTaskCheckpointSnapshot(', '\nasync function codeTaskLoad(');
  const manifest = { version: 1, objective: 'scoped task', base_ref: 'main', allowed_paths: ['src/allowed.js'], expected_outputs: ['output'], exit_checks: ['pass'] };
  const task = { task_manifest: manifest, checkpoint: { version: 1, base_ref: 'main', base_sha: 'a'.repeat(40), branch: 'code/task', files: {
    'src/allowed.js': { base_blob_sha: 'b'.repeat(40) },
    'src/outside.js': { base_blob_sha: 'c'.repeat(40) }
  } } };
  const sandbox = {
    codeTaskLoad: async () => task,
    codeTaskManifestNormalize: value => value && value.version === 1 && Array.isArray(value.allowed_paths) ? value : null,
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: () => false,
    String, Array, Set, Object
  };
  vm.runInNewContext(source + '\nglobalThis.snapshot = codeTaskCheckpointSnapshot;', sandbox);
  const allowed = await sandbox.snapshot({}, 'user-1', 'owner/repo', 'task-abcdefgh1234', ['src/allowed.js']);
  assert.deepEqual(Object.keys(allowed.files), ['src/allowed.js']);
  const escaped = await sandbox.snapshot({}, 'user-1', 'owner/repo', 'task-abcdefgh1234', ['src/outside.js']);
  assert.equal(escaped, null);
});

test('TSP-013: every search-source redirect hop revalidates HTTPS and public-host policy', () => {
  const source = sourceBetween('async function codeSearchReadSource(', '\nasync function codeSearchEvidence');
  assert.match(source, /for \(let hop = 0; hop < 4; hop\+\+\)/);
  assert.match(source, /url = new URL\(current\)[\s\S]*?url\.protocol !== "https:"[\s\S]*?rpPrivate\(url\.hostname\)/);
  assert.match(source, /redirect: "manual"/);
  assert.match(source, /current = new URL\(location, url\)\.toString\(\)/);
  assert.match(source, /if \(!location\) return null/);
});

test('TSP-014: search-source fetch rejects non-HTTPS, credentials, and private hosts before network access', async () => {
  const source = sourceBetween('async function codeSearchReadSource(', '\nfunction rpHtml');
  let calls = 0;
  const sandbox = {
    URL, String, T: () => null,
    rpPrivate: host => host === '127.0.0.1' || host === 'localhost',
    fetch: async () => { calls++; throw new Error('must not fetch'); }
  };
  vm.runInNewContext(source + '\nglobalThis.readSource = codeSearchReadSource;', sandbox);
  for (const target of ['http://public.example/a', 'https://user:pass@public.example/a', 'https://127.0.0.1/private']) {
    assert.equal(await sandbox.readSource(target), null);
  }
  assert.equal(calls, 0);
});


test('TSP-026: public URL guard rejects loopback, private, link-local, and reserved IP ranges', () => {
  const source = sourceBetween('function rpIpv6Groups(', '\nasync function readPage');
  const sandbox = { String, Number, RegExp };
  vm.runInNewContext(source + '\nglobalThis.isPrivate = rpPrivate;', sandbox);
  for (const host of ['localhost', '127.0.0.1', '10.0.0.8', '172.16.0.1', '192.168.1.2', '169.254.169.254', '100.64.0.1', '224.0.0.1', '::1', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1', '2001:db8::1', '2002::1', '3fff::1', 'metadata.internal']) {
    assert.equal(sandbox.isPrivate(host), true, host + ' must be denied');
  }
  for (const host of ['8.8.8.8', '1.1.1.1', 'example.com']) assert.equal(sandbox.isPrivate(host), false, host + ' should remain eligible');
});

test('TSP-027: read-page redirect to a private host is denied before the redirected request', async () => {
  const source = sourceBetween('async function readPage(target, env, authContext) {', '\n// ---------- v61');
  const calls = [];
  const sandbox = {
    URL, String, RegExp, RP_MAX: 10000, RP_LOGIN: /please log in/i,
    rpPrivate: host => host === '127.0.0.1' || host === 'localhost',
    rpHtml: raw => ({ title: '', desc: '', body: raw }),
    rpEgressFetch: async (env, url, options) => env.EGRESS.fetch(url, options),
    T: () => null
  };
  vm.runInNewContext(source + '\n' + 'globalThis.readPage = readPage;', sandbox);
  const env = { EGRESS: { fetch: async (url, options) => {
    calls.push({ url: String(url), redirect: options.redirect });
    return { status: 302, ok: false, headers: { get: name => name === 'location' ? 'http://127.0.0.1/admin' : null }, text: async () => '' };
  } } };
  const result = await sandbox.readPage('https://public.example/start', env);
  assert.equal(result.read_ok, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://public.example/start');
  assert.equal(calls[0].redirect, 'manual');
});

test('TSP-028: read-page follows only validated public redirects through Gateway egress', async () => {
  const source = sourceBetween('async function readPage(target, env, authContext) {', '\n// ---------- v61');
  const calls = [];
  const body = 'A'.repeat(360);
  const sandbox = {
    URL, String, RegExp, RP_MAX: 10000, RP_LOGIN: /please log in/i,
    rpPrivate: host => host === '127.0.0.1' || host === 'localhost',
    rpHtml: raw => ({ title: 'Public page', desc: '', body: raw }),
    rpEgressFetch: async (env, url, options) => env.EGRESS.fetch(url, options),
    rpReadLimitedText: async response => response.text(),
    rpHasCredentialQuery: () => false,
    T: () => null
  };
  vm.runInNewContext(source + '\n' + 'globalThis.readPage = readPage;', sandbox);
  const env = { EGRESS: { fetch: async (url, options) => {
    calls.push({ url: String(url), redirect: options.redirect });
    if (calls.length === 1) return { status: 302, ok: false, headers: { get: name => name === 'location' ? 'https://cdn.example/content' : null }, text: async () => '' };
    return { status: 200, ok: true, url: String(url), headers: { get: () => 'text/plain' }, text: async () => body };
  } } };
  const result = await sandbox.readPage('https://public.example/start', env);
  assert.equal(result.read_ok, true);
  assert.equal(result.source, 'direct');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => call.url), ['https://public.example/start', 'https://cdn.example/content']);
  assert.ok(calls.every(call => call.redirect === 'manual'));
});

test('TSP-029: screenshot connector fails closed until provider-side DNS and egress isolation are verified', () => {
  const source = sourceBetween('if (path === "/api/connectors/screenshot/execute"', '// ---- v25 飞书连接器');
  assert.ok(source.includes('SCREENSHOT_EGRESS_UNVERIFIED'));
  assert.ok(source.includes('}, 503)'));
  assert.equal(source.includes('api.microlink.io') || source.includes('image.thum.io') || source.includes('fetch('), false);
});

test('TSP-015: persisted checkpoint_files cannot add paths outside the immutable manifest', async () => {
  const source = sourceBetween('async function codeTaskRecord(', '\nasync function codeTaskCheckpointSnapshot');
  const taskId = 'task-abcdefgh1234';
  const manifest = { version: 1, objective: 'scoped task', base_ref: 'main', allowed_paths: ['src/allowed.js'], expected_outputs: ['output'], exit_checks: ['pass'] };
  const old = { task_manifest: manifest, checkpoint: { version: 1, base_ref: 'main', base_sha: 'a'.repeat(40), branch: 'code/task', created_at: new Date().toISOString(), files: {} } };
  const writes = [];
  const sandbox = {
    codeTaskId: value => String(value || '').startsWith('task-') ? String(value) : '',
    codeTaskKey: () => 'task-key',
    codeRepoOk: () => true,
    codeTaskManifestNormalize: value => value && value.version === 1 ? value : null,
    codeVerificationResultNormalize: () => null,
    codeDeliveryEvidenceNormalize: () => null,
    codeTaskPhase: () => 'testing',
    codeVerifyRef: value => typeof value === 'string' ? value : null,
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: () => false,
    Date, String, JSON, Set, Object, Array, Number
  };
  vm.runInNewContext(source + '\nglobalThis.saveTask = codeTaskRecord;', sandbox);
  const env = { KV: { get: async () => old, put: async (_key, value) => writes.push(JSON.parse(value)) } };
  const denied = await sandbox.saveTask(env, 'user-1', 'owner/repo', taskId, {
    checkpoint_files: [{ path: 'src/outside.js', base_blob_sha: 'c'.repeat(40) }]
  });
  assert.equal(denied, null);
  assert.equal(writes.length, 0);
  const allowed = await sandbox.saveTask(env, 'user-1', 'owner/repo', taskId, {
    checkpoint_files: [{ path: 'src/allowed.js', base_blob_sha: 'b'.repeat(40) }]
  });
  assert.ok(allowed);
  assert.equal(writes.length, 1);
});

test('TSP-016: initial checkpoint cannot contain paths outside the immutable manifest', async () => {
  const source = sourceBetween('async function codeTaskRecord(', '\nasync function codeTaskCheckpointSnapshot');
  const taskId = 'task-abcdefgh1234';
  const manifest = { version: 1, objective: 'scoped task', base_ref: 'main', allowed_paths: ['src/allowed.js'], expected_outputs: ['output'], exit_checks: ['pass'] };
  const writes = [];
  const sandbox = {
    codeTaskId: value => String(value || '').startsWith('task-') ? String(value) : '',
    codeTaskKey: () => 'task-key',
    codeRepoOk: () => true,
    codeTaskManifestNormalize: value => value && value.version === 1 ? value : null,
    codeVerificationResultNormalize: () => null,
    codeDeliveryEvidenceNormalize: () => null,
    codeTaskPhase: () => 'testing',
    codeVerifyRef: value => typeof value === 'string' ? value : null,
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: () => false,
    Date, String, JSON, Set, Object, Array, Number
  };
  vm.runInNewContext(source + '\nglobalThis.saveTask = codeTaskRecord;', sandbox);
  const env = { KV: { get: async () => ({ task_manifest: manifest }), put: async (_key, value) => writes.push(JSON.parse(value)) } };
  const denied = await sandbox.saveTask(env, 'user-1', 'owner/repo', taskId, {
    checkpoint: { version: 1, base_ref: 'main', base_sha: 'a'.repeat(40), branch: 'code/task', files: { 'src/outside.js': { base_blob_sha: 'c'.repeat(40) } } }
  });
  assert.equal(denied, null);
  assert.equal(writes.length, 0);
});

test('TSP-030: a branch-policy KV read failure cannot downgrade a request to the legacy workflow path', async () => {
  const source = sourceBetween('async function codeWorkflowContext(', '\nasync function codeVerifyStart');
  const sandbox = {
    String, URL, Date, JSON, Object, Array, Number, RegExp,
    codeVerifyRef: value => typeof value === 'string' && /^[A-Za-z0-9._/-]{1,120}$/.test(value) && !value.includes('..') ? value : null,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeWorkbenchBranchKey: () => 'branch-record'
  };
  vm.runInNewContext(source + '\nglobalThis.resolve = codeWorkflowContext;', sandbox);
  const env = { KV: { get: async () => { throw new Error('simulated KV outage'); } } };
  const result = await sandbox.resolve(env, 'user-1', { repo: 'owner/repo', ref: 'code/legacy-branch' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.match(result.msg, /拒绝继续或降级到 legacy/);
});

test('TSP-017: real verification handler denies a task/ref mismatch before lock or GitHub side effects', async () => {
  const contextSource = sourceBetween('function workbenchPolicyScopeResolve(', '\nconst codeTaskKey');
  const verifySource = sourceBetween('async function codeVerifyStart(', '\nfunction codeVerifyRedact');
  const task = validTask({ checkpoint: { version: 1, branch: 'code/task-abcdefgh', base_ref: 'main', base_sha: 'a'.repeat(40), files: { 'worker.js': { base_blob_sha: 'b'.repeat(40) } } } });
  let branchRecord = { branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' };
  let lockCalls = 0, githubCalls = 0, kvWrites = 0, persistedRuns = 0, generatedTaskIds = 0;
  const sandbox = {
    URL, Date, String, JSON, Object, Array, Number, RegExp, Set,
    codeVerifyRef: value => typeof value === 'string' && /^[A-Za-z0-9._/-]{1,120}$/.test(value) && !value.includes('..') ? value : null,
    codeRepoOk: (_env, repo) => ['owner/repo', 'owner/other'].includes(repo),
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeNewTaskId: () => 'task-newtaskid123',
    codeTaskMatches: (stored, supplied) => !!stored && !!supplied && stored === supplied,
    codeTaskManifestNormalize: value => value && value.version === 1 && Array.isArray(value.allowed_paths) ? value : null,
    codePathOk: path => typeof path === 'string' && !!path && !path.startsWith('/') && !path.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: path => { const p = String(path || ''); return p === '.env' || p.startsWith('.env/') || p === '.git' || p.startsWith('.git/'); },
    codeTaskLoad: async (_env, user, repo, taskId) => task.owner_user === user && task.repo === repo && task.task_id === taskId ? task : null,
    codeWorkbenchBranchKey: () => 'branch-record',
    codeTaskRecord: async () => null,
    codeOwnerGuard: () => '',
    codeCommandConfirmation: () => true,
    codeRunnerLockCall: async () => { lockCalls++; return { ok: true }; },
    codeGhApi: async () => { githubCalls++; return { ok: true, status: 204, data: null }; },
    CODE_VERIFY_WORKFLOW: 'verify-project.yml',
    codeVerifyKey: () => 'verify-key',
    codePersistRun: async () => { persistedRuns++; },
    codeRunLogKey: () => 'log-key',
    codeVerifyPreview: () => '',
    rand: () => 'abcdef'
  };
  const kv = { get: async () => branchRecord, put: async () => { kvWrites++; } };
  const env = { KV: kv };
  vm.runInNewContext(contextSource + '\n' + verifySource + '\nglobalThis.verify = codeVerifyStart;', sandbox);
  const denied = await sandbox.verify(env, 'user-1', { repo: 'owner/repo', ref: 'main', task_id: 'task-abcdefgh1234', confirm_command: true });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 409);
  assert.equal(lockCalls, 0);
  assert.equal(githubCalls, 0);
  assert.equal(kvWrites, 0);
  assert.equal(persistedRuns, 0);

  branchRecord = null;
  const unbound = await sandbox.verify(env, 'user-1', { repo: 'owner/repo', ref: 'code/unbound-branch', confirm_command: true });
  assert.equal(unbound.ok, false);
  assert.equal(unbound.status, 403);
  assert.equal(generatedTaskIds, 0);
  assert.equal(lockCalls, 0);
  assert.equal(githubCalls, 0);
  assert.equal(kvWrites, 0);
  assert.equal(persistedRuns, 0);

  branchRecord = { branch: 'code/legacy-unbound', task_id: '' };
  const legacy = await sandbox.verify(env, 'user-1', { repo: 'owner/repo', ref: 'code/legacy-unbound', confirm_command: true });
  assert.equal(legacy.ok, false);
  assert.equal(legacy.status, 403);
  assert.equal(generatedTaskIds, 0);
  assert.equal(lockCalls, 0);
  assert.equal(githubCalls, 0);

  branchRecord = { branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' };
  const allowed = await sandbox.verify(env, 'user-1', { repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234', confirm_command: true });
  assert.equal(allowed.ok, true);
  assert.equal(lockCalls, 1);
  assert.equal(githubCalls, 1);
  assert.equal(kvWrites, 1);
  assert.equal(persistedRuns, 1);
});

test('TSP-023: Workbench file reads use the allowlisted redirect-safe GitHub API helper', async () => {
  const source = sourceBetween('async function codeGetFile(', '\nasync function codeFileTree');
  assert.match(source, /codeGhApi\(env, codeGhUrl/);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  let calls = 0, target = '';
  const sandbox = {
    String, Uint8Array, TextDecoder, atob,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeRepoReadAccess: async (_env, user, repo) => user === 'owner' && repo === 'owner/repo' ? { ok: true } : { ok: false, status: 403 },
    codePathOk: path => typeof path === 'string' && !!path,
    codePathProtected: path => path === '.env',
    codeRepoReadAccess: async (_env, user, repo) => user === 'owner' && repo === 'owner/repo' ? { ok: true } : { ok: false, status: 403 },
    codeVerifyRef: ref => ref === 'main',
    codeGhUrl: (repo, path) => 'https://api.github.com/repos/' + repo + '/contents/' + path,
    codeGhApi: async (_env, url) => {
      calls++; target = url;
      return { ok: true, status: 200, data: { type: 'file', content: btoa('hello'), sha: 'a'.repeat(40), size: 5 } };
    }
  };
  vm.runInNewContext(source + '\nglobalThis.readFile = codeGetFile;', sandbox);
  const allowed = await sandbox.readFile({ GH_PAT: 'configured', CODE_OWNER: 'owner', CODE_REPOS: 'owner/repo' }, 'owner/repo', 'src/app.js', 'main', 'owner');
  assert.equal(allowed.ok, true);
  assert.equal(allowed.text, 'hello');
  assert.equal(calls, 1);
  assert.equal(target, 'https://api.github.com/repos/owner/repo/contents/src/app.js?ref=main');
  const denied = await sandbox.readFile({ GH_PAT: 'configured', CODE_OWNER: 'owner', CODE_REPOS: 'owner/repo' }, 'attacker/repo', 'src/app.js', 'main', 'owner');
  assert.equal(denied.ok, false);
  assert.equal(calls, 1);
});

test('TSP-042: Workbench path guard blocks credential stores and common secret-bearing files', () => {
  const source = sourceBetween('function codePathProtected(path) {', 'function codePushGuard(');
  const sandbox = { String, RegExp };
  vm.runInNewContext(source + '\nglobalThis.protectedPath = codePathProtected;', sandbox);
  const blocked = [
    '.env', '.env.production', 'secrets.json', 'config/secrets.json', 'credentials.yaml',
    'tokens.json', 'private-key.json', 'api_keys.json', 'service-account-prod.json',
    'service_account.yaml', 'client_secret.json', 'oauth_token.json', '.aws/credentials',
    '.ssh/id_rsa', '.docker/config.json', '.kube/config', 'kubeconfig', '.npmrc',
    '.pypirc', '.netrc', '.git-credentials', 'certs/client.p12'
  ];
  for (const path of blocked) assert.equal(sandbox.protectedPath(path), true, path + ' must be protected');
  for (const path of ['src/secrets-manager.ts', 'docs/security-policy.md', 'src/token-service.ts', 'README.md']) {
    assert.equal(sandbox.protectedPath(path), false, path + ' is not a credential file');
  }
});

test('TSP-024: Workbench file writes use the allowlisted GitHub API helper and reject protected paths', async () => {
  const source = sourceBetween('async function codeUpdateFile(', '\nfunction codePathProtected(');
  assert.match(source, /codeGhApi\(env, codeGhUrl/);
  assert.doesNotMatch(source, /\bfetch\s*\(/);
  let calls = 0, captured = null;
  const sandbox = {
    String, TextEncoder, btoa,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codePathOk: path => typeof path === 'string' && !!path,
    codePathProtected: path => path === '.env',
    codeRepoReadAccess: async (_env, user, repo) => user === 'owner' && repo === 'owner/repo' ? { ok: true } : { ok: false, status: 403 },
    codeVerifyRef: ref => ref === 'code/task-1' ? ref : null,
    codeGhUrl: (repo, path) => 'https://api.github.com/repos/' + repo + '/contents/' + path,
    codeGhApi: async (_env, url, options) => {
      calls++; captured = { url, options };
      return { ok: true, status: 200, data: { commit: { html_url: 'https://github.com/owner/repo/commit/abc' } } };
    }
  };
  vm.runInNewContext(source + '\nglobalThis.writeFile = codeUpdateFile;', sandbox);
  const allowed = await sandbox.writeFile({ __codeGithubUser: 'owner' }, 'owner/repo', 'src/app.js', 'hello', 'update', 'code/task-1', 'b'.repeat(40));
  assert.equal(allowed.ok, true);
  assert.equal(calls, 1);
  assert.equal(captured.options.method, 'PUT');
  assert.equal(captured.url, 'https://api.github.com/repos/owner/repo/contents/src/app.js');
  assert.equal(JSON.parse(captured.options.body).branch, 'code/task-1');
  const protectedResult = await sandbox.writeFile({ __codeGithubUser: 'owner' }, 'owner/repo', '.env', 'secret', 'update', 'code/task-1');
  assert.equal(protectedResult.ok, false);
  assert.equal(calls, 1);
  const foreignRepo = await sandbox.writeFile({ __codeGithubUser: 'owner' }, 'attacker/repo', 'src/app.js', 'x', 'update', 'code/task-1');
  assert.equal(foreignRepo.ok, false);
  assert.equal(calls, 1);
});

test('TSP-025: workflow dispatch rejects checkpoint paths outside the immutable manifest before side effects', async () => {
  const contextSource = sourceBetween('function workbenchPolicyScopeResolve(', '\nconst codeTaskKey');
  const verifySource = sourceBetween('async function codeVerifyStart(', '\nfunction codeVerifyRedact');
  const task = validTask({ checkpoint: { version: 1, branch: 'code/task-abcdefgh', base_ref: 'main', base_sha: 'a'.repeat(40), files: { 'src/outside.js': { base_blob_sha: 'b'.repeat(40) } } } });
  const branchRecord = { branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' };
  let lockCalls = 0, githubCalls = 0, kvWrites = 0, persistedRuns = 0;
  const sandbox = {
    URL, Date, String, JSON, Object, Array, Number, RegExp, Set,
    codeVerifyRef: value => typeof value === 'string' && /^[A-Za-z0-9._/-]{1,120}$/.test(value) && !value.includes('..') ? value : null,
    codeRepoOk: (_env, repo) => ['owner/repo', 'owner/other'].includes(repo),
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeNewTaskId: () => 'task-newtaskid123',
    codeTaskMatches: (stored, supplied) => !!stored && !!supplied && stored === supplied,
    codeTaskManifestNormalize: value => value && value.version === 1 && Array.isArray(value.allowed_paths) ? value : null,
    codePathOk: path => typeof path === 'string' && !!path && !path.startsWith('/') && !path.split('/').some(part => !part || part === '.' || part === '..'),
    codePathProtected: path => { const p = String(path || ''); return p === '.env' || p.startsWith('.env/') || p === '.git' || p.startsWith('.git/'); },
    codeTaskLoad: async (_env, user, repo, taskId) => task.owner_user === user && task.repo === repo && task.task_id === taskId ? task : null,
    codeWorkbenchBranchKey: () => 'branch-record',
    codeTaskRecord: async () => null,
    codeOwnerGuard: () => '',
    codeCommandConfirmation: () => true,
    codeRunnerLockCall: async () => { lockCalls++; return { ok: true }; },
    codeGhApi: async () => { githubCalls++; return { ok: true, status: 204, data: null }; },
    CODE_VERIFY_WORKFLOW: 'verify-project.yml',
    codeVerifyKey: () => 'verify-key',
    codePersistRun: async () => { persistedRuns++; },
    codeRunLogKey: () => 'log-key',
    codeVerifyPreview: () => '',
    rand: () => 'abcdef'
  };
  const kv = { get: async () => branchRecord, put: async () => { kvWrites++; } };
  const env = { KV: kv };
  vm.runInNewContext(contextSource + '\n' + verifySource + '\nglobalThis.verify = codeVerifyStart;', sandbox);
  const denied = await sandbox.verify(env, 'user-1', { repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234', confirm_command: true });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
  assert.equal(lockCalls, 0);
  assert.equal(githubCalls, 0);
  assert.equal(kvWrites, 0);
  assert.equal(persistedRuns, 0);
});

test('TSP-018: reject-file cannot read or restore a path outside the task manifest', async () => {
  const source = sourceBetween('async function codeWorkbenchBranchRejectFileUnlocked(', '\nasync function codeWorkbenchBranchRejectFile(');
  const task = validTask({ checkpoint: { version: 1, branch: 'code/task-abcdefgh', base_ref: 'main', base_sha: 'a'.repeat(40), files: { 'src/allowed.js': { base_blob_sha: 'b'.repeat(40) } } } });
  let fileReads = 0, githubWrites = 0;
  const sandbox = {
    codeRepoOk: () => true,
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234', baseCommit: 'a'.repeat(40) }),
    codeTaskMatches: (stored, supplied) => stored === supplied,
    codePushGuard: () => null,
    codeDeleteConfirmation: () => true,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeTaskLoad: async () => task,
    codeTaskManifestNormalize: value => value && value.version === 1 ? value : null,
    codeTaskManifestAllowsPath: (manifest, value) => manifest.allowed_paths.includes(value),
    codeGetFile: async () => { fileReads++; return { ok: true, exists: true, sha: 'b'.repeat(40), text: 'baseline' }; },
    codeUpdateFile: async () => { githubWrites++; return { ok: true }; },
    codeGhApi: async () => { githubWrites++; return { ok: true }; },
    codeWorkbenchBranchKey: () => 'branch-key',
    codeTaskRecord: async () => null,
    Date, String, JSON, Set, Array, Object
  };
  vm.runInNewContext(source + '\nglobalThis.rejectFile = codeWorkbenchBranchRejectFileUnlocked;', sandbox);
  const result = await sandbox.rejectFile({ KV: { get: async () => null, put: async () => {} } }, 'user-1', {
    repo: 'owner/repo', branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234',
    path: 'src/outside.js', confirm_delete: true
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(fileReads, 0);
  assert.equal(githubWrites, 0);
});

test('TSP-019: preview dispatch rejects a checkpoint containing an out-of-manifest path before GitHub dispatch', async () => {
  const source = sourceBetween('async function codeWorkbenchBranchPreviewUnlocked(', '\nasync function codeWorkbenchBranchPreview(');
  const task = validTask({ checkpoint: { version: 1, branch: 'code/task-abcdefgh', base_ref: 'main', base_sha: 'a'.repeat(40), files: { 'src/outside.js': { base_blob_sha: 'b'.repeat(40) } } } });
  let githubCalls = 0, kvWrites = 0;
  const sandbox = {
    codePushGuard: () => null,
    codePreviewConfig: () => ({ enabled: true }),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234', preview_status: '' }),
    codeTaskMatches: (stored, supplied) => stored === supplied,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeTaskLoad: async () => task,
    codeTaskManifestNormalize: value => value && value.version === 1 ? value : null,
    codeTaskManifestAllowsPath: (manifest, value) => manifest.allowed_paths.includes(value),
    codeGhApi: async () => { githubCalls++; return { ok: true, status: 204 }; },
    codeWorkbenchBranchKey: () => 'branch-key',
    codeTaskRecord: async () => null,
    rand: () => 'abcdef',
    Date, String, JSON, Set, Array, Object
  };
  vm.runInNewContext(source + '\nglobalThis.preview = codeWorkbenchBranchPreviewUnlocked;', sandbox);
  const result = await sandbox.preview({ KV: { put: async () => { kvWrites++; } } }, 'user-1', 'owner/repo', 'task-abcdefgh1234');
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(githubCalls, 0);
  assert.equal(kvWrites, 0);
});

test('TSP-020: auto-debug repair cannot read, model-edit, or write a path outside the task checkpoint', async () => {
  const source = sourceBetween('async function codeAutoDebugRepair(', '\nasync function codeAutoDebugTick');
  const task = validTask({ checkpoint: { version: 1, branch: 'code/task-abcdefgh', base_ref: 'main', base_sha: 'a'.repeat(40), files: { 'src/allowed.js': { base_blob_sha: 'b'.repeat(40) } } } });
  let fileReads = 0, modelCalls = 0, githubWrites = 0;
  const sandbox = {
    codeWorkbenchWithLock: async (_env, _user, _repo, _operation, callback) => callback(),
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeTaskLoad: async () => task,
    codeTaskManifestNormalize: value => value && value.version === 1 ? value : null,
    codeTaskManifestAllowsPath: (manifest, value) => manifest.allowed_paths.includes(value),
    codePushGuard: () => null,
    codeGetFile: async () => { fileReads++; return { ok: true, exists: true, sha: 'b'.repeat(40), text: 'source' }; },
    codeLLM: async () => { modelCalls++; return { text: '' }; },
    codeUpdateFile: async () => { githubWrites++; return { ok: true }; },
    String, JSON, Set, Array, Object, Number
  };
  vm.runInNewContext(source + '\nglobalThis.repair = codeAutoDebugRepair;', sandbox);
  const result = await sandbox.repair({}, 'user-1', {
    repo: 'owner/repo', branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234',
    baseCommit: 'a'.repeat(40), edits: [{ path: 'src/outside.js', old: 'old', new: 'new' }],
    auto_debug: { attempts: 1, max_attempts: 2, error_lines: ['failure'] }
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(fileReads, 0);
  assert.equal(modelCalls, 0);
  assert.equal(githubWrites, 0);
});

test('TSP-021: pending apply rejects an out-of-manifest path before reads, restores, or merge', async () => {
  const source = sourceBetween('async function codeConfirm(', '\nasync function codeChatEntry');
  const taskId = 'task-pending-apply-12345';
  const pending = {
    id: 'pending-1', task_id: taskId, project: 'scoped-task', repo: 'owner/repo',
    branch: 'code/task-pending', baseBranch: 'main', baseCommit: 'a'.repeat(40),
    staged_on_branch: true, status: 'awaiting_approval',
    edits: [{ path: 'src/outside.js', old: 'before', new: 'after' }]
  };
  const manifest = { version: 1, objective: 'pending apply scope', base_ref: 'main', allowed_paths: ['src/allowed.js'], expected_outputs: ['scoped result'], exit_checks: ['only allowed paths'] };
  const checkpoint = { version: 1, branch: 'code/task-pending', base_ref: 'main', base_sha: 'a'.repeat(40), files: { 'src/allowed.js': { base_blob_sha: 'b'.repeat(40) } } };
  let fileReads = 0, fileWrites = 0, mergeCalls = 0, finishCalls = 0;
  const sandbox = {
    codePendingRepo: () => 'owner/repo',
    codeRepoReadAccess: async () => ({ ok: true }),
    codeOwnerGuard: () => '',
    codePendingLoad: async () => pending,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeTaskMatches: (stored, supplied) => stored === supplied,
    codeTaskLoad: async () => ({ owner_user: 'user-1', repo: 'owner/repo', task_id: taskId, task_manifest: manifest, checkpoint }),
    codeTaskManifestNormalize: value => value && value.version === 1 && Array.isArray(value.allowed_paths) ? value : null,
    codeTaskManifestAllowsPath: (value, target) => !!value && value.allowed_paths.includes(target),
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').some(part => !part || part === '.' || part === '..'),
    codePushGuard: () => '',
    codeDeleteConfirmation: () => true,
    codeClaimCall: async (_env, _user, _repo, action, body) => {
      if (action === 'claim') return { ok: true, claimed: true, pending };
      if (action === 'finish') { finishCalls++; return { ok: true, result: body.result }; }
      return { ok: false };
    },
    codeTaskRecord: async () => ({ ok: true }),
    codeGetFile: async () => { fileReads++; return { ok: true, exists: true, text: 'source', sha: 'b'.repeat(40) }; },
    codeUpdateFile: async () => { fileWrites++; return { ok: true }; },
    codeMergeTempBranch: async () => { mergeCalls++; return { ok: true }; },
    Date, String, JSON, Object, Array, Set, Number, Math
  };
  vm.runInNewContext(source + '\nglobalThis.confirmPending = codeConfirm;', sandbox);
  const result = await sandbox.confirmPending({}, 'user-1', true, {
    repo: 'owner/repo', pending_id: 'pending-1', version: 1, project: 'scoped-task',
    operation_id: 'op-1', task_id: taskId
  });
  assert.equal(result.ok, false);
  assert.equal(result.manifest_violation, true);
  assert.equal(fileReads, 0);
  assert.equal(fileWrites, 0);
  assert.equal(mergeCalls, 0);
  assert.equal(finishCalls, 1);
});


test('TSP-022: shared scope resolver enforces identity, session, task, repo and ref for all execution surfaces', () => {
  const source = sourceBetween('function workbenchPolicyScopeResolve(', '\nfunction codeTaskManifestAllowsPath');
  const sandbox = { String };
  vm.runInNewContext(source + '\nglobalThis.resolve = workbenchPolicyScopeResolve;', sandbox);
  const input = {
    mode: 'user_task', channel: 'workbench_code', principal: 'user-1',
    session: 'code:owner/repo:feature', taskKey: 'task-12345678',
    expectedPrincipal: 'user-1', expectedSession: 'code:owner/repo:feature',
    expectedTaskKey: 'task-12345678', repo: 'owner/repo', expectedRepo: 'owner/repo',
    ref: 'feature', expectedRef: 'feature', access: 'write'
  };
  assert.equal(sandbox.resolve(input).ok, true);
  assert.equal(sandbox.resolve({ ...input, expectedPrincipal: 'user-2' }).reason, 'policy_principal_mismatch');
  assert.equal(sandbox.resolve({ ...input, expectedTaskKey: 'task-other' }).reason, 'policy_task_binding_mismatch');
  assert.equal(sandbox.resolve({ ...input, expectedRepo: 'owner/other' }).reason, 'policy_repo_mismatch');
  assert.equal(sandbox.resolve({ ...input, expectedRef: 'main' }).reason, 'policy_ref_mismatch');
  assert.equal(sandbox.resolve({ ...input, mode: 'admin_readonly', channel: 'admin_plan', access: 'write' }).reason, 'admin_policy_read_only');
});

function loadFsToolPolicy() {
  const sharedPolicySource = sourceBetween('function workbenchPolicyScopeResolve(', '\nfunction codeTaskManifestAllowsPath');
  const schemaSource = sourceBetween('const FS_TOOL_ARGUMENT_SCHEMAS =', 'function fsToolPolicyCheck(');
  const resourceHelper = sourceBetween('function fsResourceUserSelected(', '\nasync function fsResourceGet');
  const policySource = sharedPolicySource + '\n' + schemaSource + '\n' + resourceHelper + '\n' + sourceBetween('function fsToolPolicyCheck(', '\nconst fsIsWrite');
  const tool = { name: 'search', params: 'query: search phrase', run: async () => ({ ok: true, text: 'ok' }) };
  const sandbox = {
    FS_TOOLS: [tool],
    fsTaskKey: (chat, who) => 'fstask:' + chat + ':' + who,
    fsPendKey: (chat, who) => 'fspend:' + chat + ':' + who,
    fsTurnKey: (chat, who) => 'fsturn:' + chat + ':' + who,
    fsIsWrite: (item, args) => typeof item.write === 'function' ? !!item.write(args) : !!item.write,
    fsOwns: async () => true,
    fsToolRun: async (cx, item, args) => item.run(cx, args),
    fsPickMany: (list, spec) => {
      const values = (Array.isArray(spec) ? spec : String(spec == null ? "" : spec).split(/[,，、;；]+/)).map(x => String(x).trim()).filter(Boolean);
      if (!values.length || values.some(x => /^all/i.test(x) || /^(全部|所有|整个)/.test(x))) return { tables: list };
      const tables = list.filter(table => values.includes(table.name) || values.includes(table.table_id));
      return tables.length ? { tables } : { err: "not found" };
    },
    String, Object, Array, Set, Number, RegExp
  };
  vm.runInNewContext(policySource + '\nglobalThis.check = fsToolPolicyCheck;', sandbox);
  const cx = {
    env: {}, msg: {}, writeN: 0,
    chat: 'web:user-1', memoryUser: 'user-1', openId: '', feishuIdentityBound: false,
    toolPolicy: { version: 1, mode: 'user_task', channel: 'web_chat', principal: 'user-1', session: 'web:user-1', taskKey: 'fstask:web:user-1:user-1' },
    taskKey: 'fstask:web:user-1:user-1', pkey: 'fspend:web:user-1:user-1', tkey: 'fsturn:web:user-1:user-1',
    userText: '', T: { list: [] }
  };
  return { check: sandbox.check, sandbox, tool, cx };
}

test('FSP-001: registered FS tool requires authenticated server-derived web task scope', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  assert.equal(check(tool, { query: 'hello' }, cx).ok, true);
});

test('FSP-002: missing execution scope fails closed', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  delete cx.toolPolicy;
  assert.equal(check(tool, { query: 'hello' }, cx).reason, 'missing_or_invalid_execution_scope');
});

test('FSP-003: anonymous web chat cannot gain authority from caller-supplied identity', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  cx.memoryUser = '';
  cx.toolPolicy.principal = '';
  assert.equal(check(tool, { query: 'hello', who: 'victim' }, cx).ok, false);
});

test('FSP-004: another principal cannot replay the task scope', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  cx.toolPolicy.principal = 'user-2';
  assert.equal(check(tool, { query: 'hello' }, cx).reason, 'web_principal_unbound');
});

test('FSP-005: mismatched chat, task, pending, or turn keys fail closed', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  cx.taskKey = 'fstask:other:user-1';
  assert.equal(check(tool, { query: 'hello' }, cx).reason, 'task_session_binding_mismatch');
});

test('FSP-006: Feishu scope requires matching server-authenticated open_id and session keys', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  const openId = 'ou_1234567890';
  cx.chat = 'oc_chat123'; cx.openId = openId; cx.feishuIdentityBound = true; cx.memoryUser = '';
  cx.toolPolicy = { version: 1, mode: 'user_task', channel: 'feishu', principal: openId, session: cx.chat, taskKey: 'fstask:' + cx.chat + ':' + openId };
  cx.taskKey = cx.toolPolicy.taskKey; cx.pkey = 'fspend:' + cx.chat + ':' + openId; cx.tkey = 'fsturn:' + cx.chat + ':' + openId;
  assert.equal(check(tool, { query: 'hello' }, cx).ok, true);
  cx.toolPolicy.principal = 'ou_attacker';
  assert.equal(check(tool, { query: 'hello' }, cx).reason, 'feishu_principal_unbound');
});

test('FSP-007: unbound Feishu identity fails closed', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  cx.chat = 'oc_chat123';
  cx.toolPolicy = { version: 1, mode: 'user_task', channel: 'feishu', principal: 'ou_1234567890', session: cx.chat, taskKey: 'fstask:' + cx.chat + ':ou_1234567890' };
  assert.equal(check(tool, { query: 'hello' }, cx).reason, 'feishu_principal_unbound');
});

test('FSP-008: authenticated admin plan may execute read-only tools', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  cx.adminPrincipal = 'admin-user';
  cx.toolPolicy = { version: 1, mode: 'admin_readonly', channel: 'admin_plan', principal: 'admin-user', session: 'admin-plan' };
  assert.equal(check(tool, { query: 'hello' }, cx, 'admin_readonly').ok, true);
});

test('FSP-009: admin plan cannot execute write or dangerous tools', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.write = true; tool.danger = true; cx.adminPrincipal = 'admin-user';
  cx.toolPolicy = { version: 1, mode: 'admin_readonly', channel: 'admin_plan', principal: 'admin-user', session: 'admin-plan' };
  assert.equal(check(tool, { query: 'hello' }, cx, 'admin_readonly').reason, 'admin_scope_read_only');
});

test('FSP-010: model-supplied identity fields are rejected as undeclared arguments', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  const result = check(tool, { query: 'hello', open_id: 'ou_victim' }, cx);
  assert.equal(result.ok, false); assert.equal(result.reason, 'unknown_args');
});

test('FSP-011: fsAgentExec rejects missing scope before invoking the tool runner', async () => {
  const execSource = sourceBetween('async function fsAgentExec(', '\nasync function fsAgentRun');
  const { tool, sandbox } = loadFsToolPolicy(); let calls = 0;
  tool.run = async () => { calls++; return { ok: true, text: 'ran' }; };
  sandbox.fsToolPolicyCheck = sandbox.check; sandbox.fsIsWrite = () => false; sandbox.FS_MAX_WRITES = 3;
  vm.runInNewContext(execSource + '\nglobalThis.execute = fsAgentExec;', sandbox);
  const result = await sandbox.execute({ toolPolicy: null }, tool, { query: 'hello' }, false);
  assert.equal(result.ok, false); assert.equal(calls, 0);
});

test('FSP-012: fsAgentExec invokes a tool exactly once under a valid bound scope', async () => {
  const execSource = sourceBetween('async function fsAgentExec(', '\nasync function fsAgentRun');
  const { tool, sandbox, cx } = loadFsToolPolicy(); let calls = 0;
  tool.run = async () => { calls++; return { ok: true, text: 'ran' }; };
  sandbox.fsToolPolicyCheck = sandbox.check; sandbox.fsIsWrite = () => false; sandbox.FS_MAX_WRITES = 3;
  vm.runInNewContext(execSource + '\nglobalThis.execute = fsAgentExec;', sandbox);
  const result = await sandbox.execute(cx, tool, { query: 'hello' }, false);
  assert.equal(result.ok, true); assert.equal(calls, 1);
});

test('FSP-013: direct feishuAgentPlan path uses the shared admin-read-only evaluator', () => {
  const source = sourceBetween('async function feishuAgentPlan(', '\n// ---------- 只读自检');
  assert.match(source, /fsToolPolicyCheck\(tool, args, cx, "admin_readonly"\)/);
  assert.match(source, /fsIsWrite\(tool, args\)/);
});

test('FSP-014: web chat ignores caller-supplied who/open_id and resolves Feishu identity from account binding', () => {
  const start = worker.indexOf('if (path === "/api/chat" && request.method === "POST")');
  const end = worker.indexOf('if (path === "/api/code/repos"', start);
  assert.ok(start >= 0 && end > start);
  const source = worker.slice(start, end);
  assert.doesNotMatch(source, /b\.who/); assert.doesNotMatch(source, /b\.open_id/);
  assert.match(source, /fsIdentityCall\(env, "lookup-user", \{ user_id: user \}\)/);
  assert.match(source, /principal: String\(user \|\| ""\)/);
});


test('FSP-015: wiki page creation requires a space ID from the server-side list snapshot', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'create_wiki_page';
  tool.params = 'space_id: id; title: title; content: body';
  const args = { space_id: '123456', title: 'note', content: 'body', space_name: 'Knowledge Base' };
  assert.equal(check(tool, args, cx).reason, 'wiki_space_not_selected_from_server_snapshot');
  cx.resourceRefs = [{ kind: 'wiki_space', token: '123456', type: 'wiki_space', selected: true }];
  assert.equal(check(tool, args, cx).ok, true);
});

test('FSP-016: drive read cannot use an arbitrary model-supplied file token', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_drive_file';
  tool.params = 'file_token: token; type: type; url: link';
  assert.equal(check(tool, { file_token: 'foreign-token', type: 'docx' }, cx).reason, 'drive_resource_not_selected_in_task');
  cx.resourceRefs = [{ kind: 'drive_file', token: 'selected-token', type: 'docx', selected: true }];
  assert.equal(check(tool, { file_token: 'selected-token', type: 'docx' }, cx).ok, true);
});

test('FSP-017: drive deletion requires a matching selected file and type', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'delete_drive_file';
  tool.params = 'file_token: token; type: type; name: display name';
  cx.resourceRefs = [{ kind: 'drive_file', token: 'selected-token', type: 'docx', selected: true }];
  assert.equal(check(tool, { file_token: 'selected-token', type: 'file' }, cx).reason, 'drive_resource_not_selected_in_task');
  assert.equal(check(tool, { file_token: 'selected-token', type: 'docx' }, cx).ok, true);
});

test('FSP-018: read-by-URL is allowed only for a Feishu link present in the current user message', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_drive_file';
  tool.params = 'file_token: token; type: type; url: link';
  cx.link = { kind: 'docx', token: 'user-token' };
  cx.linkUrl = 'https://example.feishu.cn/docx/user-token';
  assert.equal(check(tool, { url: cx.linkUrl }, cx).ok, true);
  assert.equal(check(tool, { url: 'https://attacker.example/file' }, cx).reason, 'drive_url_not_supplied_by_user_or_selected');
});

test('FSP-019: selected resource claims are persisted under the exact chat/principal key', async () => {
  const source = sourceBetween('const fsResourceKey =', '\nfunction fsPickMany');
  const writes = [];
  const sandbox = { FS_TASK_TTL: 1800000, Date, String, JSON, Array };
  vm.runInNewContext(source + '\nglobalThis.remember = fsResourceRemember;', sandbox);
  const cx = {
    env: { KV: { put: async (key, value, options) => writes.push({ key, value: JSON.parse(value), options }) } },
    resourceKey: 'fsresources:web:user-1', resourceRefs: []
  };
  await sandbox.remember(cx, [{ kind: 'drive_file', token: 'token-1', type: 'docx' }]);
  assert.equal(cx.resourceRefs.length, 1);
  assert.equal(cx.resourceRefs[0].selected, false, 'missing selected must persist as default-deny');
  await sandbox.remember(cx, [{ kind: 'drive_file', token: 'token-1', type: 'docx', selected: true }]);
  assert.equal(cx.resourceRefs[0].selected, true, 'only explicit server selection may persist as selected');
  await sandbox.remember(cx, [{ kind: 'drive_file', token: 'token-1', type: 'docx' }]);
  assert.equal(cx.resourceRefs[0].selected, true, 'a later candidate refresh must not revoke an explicit selection');
  assert.equal(writes.length, 3);
  assert.equal(writes[2].key, 'fsresources:web:user-1');
  assert.equal(writes[2].value.refs[0].token, 'token-1');
  assert.equal(writes[2].value.version, 2);
  assert.equal(writes[2].value.refs[0].selected, true);
});

test('FSP-021: destructive approval executes only the exact persisted arguments under the same principal and task', async () => {
  const shared = sourceBetween('function workbenchPolicyScopeResolve(', '\nfunction codeTaskManifestAllowsPath');
  const source = shared + '\n' + schemaSource + '\n' + sourceBetween('function fsToolPolicyCheck(', '\nasync function fsAgentRun');
  const tool = { name: 'delete_drive_file', params: 'file_token: token', write: true, danger: true, run: async () => ({ ok: true }) };
  let saved = null, calls = 0, executedArgs = null;
  const sandbox = {
    FS_TOOLS: [tool], FS_MAX_WRITES: 10, FS_PEND_TTL: 300000, Date, String, Object, Array, Set, Number, RegExp, JSON,
    TextEncoder, crypto: require('node:crypto').webcrypto,
    fsTaskKey: (chat, who) => 'fstask:' + chat + ':' + who,
    fsPendKey: (chat, who) => 'fspend:' + chat + ':' + who,
    fsTurnKey: (chat, who) => 'fsturn:' + chat + ':' + who,
    fsPendSet: async (_env, _key, value) => { saved = value; return true; },
    fsPendDel: async () => { saved = null; return true; },
    fsOwns: async () => true,
    fsToolRun: async (_cx, _tool, args) => { calls++; executedArgs = args; return { ok: true, text: 'deleted' }; }
  };
  vm.runInNewContext(source + '\nglobalThis.execute = fsAgentExec;', sandbox);
  const cx = {
    env: {}, chat: 'web:user-1', memoryUser: 'user-1', openId: '', feishuIdentityBound: false,
    toolPolicy: { version: 1, mode: 'user_task', channel: 'web_chat', principal: 'user-1', session: 'web:user-1', taskKey: 'fstask:web:user-1:user-1' },
    taskKey: 'fstask:web:user-1:user-1', pkey: 'fspend:web:user-1:user-1', tkey: 'fsturn:web:user-1:user-1',
    resourceRefs: [{ kind: 'drive_file', token: 'selected-file', type: '', selected: true }, { kind: 'drive_file', token: 'other-selected-file', type: '', selected: true }],
    pend: null, writeN: 0, msg: {}
  };

  const held = await sandbox.execute(cx, tool, { file_token: 'selected-file' }, false);
  assert.equal(held.held, true); assert.equal(calls, 0); assert.ok(saved && saved.approval);
  cx.pend = saved;
  const result = await sandbox.execute(cx, tool, { file_token: 'other-selected-file' }, true);
  assert.equal(result.ok, true); assert.equal(calls, 1);
  assert.equal(executedArgs.file_token, 'selected-file');
});

test('FSP-062: configured KV is authoritative for pending approvals and cache cannot resurrect missing records', async () => {
  const source = sourceBetween('const FS_PEND = new Map();', '\nconst FS_TASK = new Map()');
  const sandbox = { Map, Date, JSON, FS_PEND_TTL: 300000 };
  vm.runInNewContext(source + '\nglobalThis.pendingGet = fsPendGet; globalThis.pendingSet = fsPendSet; globalThis.pendingDel = fsPendDel; globalThis.pendingMap = FS_PEND;', sandbox);
  const cached = { tool: 'delete_drive_file', at: Date.now(), args: { file_token: 'cached' } };
  sandbox.pendingMap.set('approval', cached);
  const missing = { KV: { get: async () => null, put: async () => {}, delete: async () => {} } };
  assert.equal(await sandbox.pendingGet(missing, 'approval'), null, 'missing durable record must override isolate cache');
  sandbox.pendingMap.set('approval', cached);
  const unreadable = { KV: { get: async () => { throw new Error('KV unavailable'); }, put: async () => {}, delete: async () => {} } };
  assert.equal(await sandbox.pendingGet(unreadable, 'approval'), null, 'KV read failure must not fall back to isolate cache');
  assert.equal(sandbox.pendingMap.has('approval'), false);
  assert.equal(await sandbox.pendingGet({}, 'approval'), null, 'no-KV mode has no cached approval after durable miss invalidation');
  const writeFail = { KV: { put: async () => { throw new Error('write failed'); }, delete: async () => {} } };
  assert.equal(await sandbox.pendingSet(writeFail, 'new-approval', cached), false);
  assert.equal(sandbox.pendingMap.has('new-approval'), false, 'failed durable write must not create an in-memory approval');
  const deleteFail = { KV: { delete: async () => { throw new Error('delete failed'); } } };
  assert.equal(await sandbox.pendingDel(deleteFail, 'approval'), false, 'failed durable revocation must be surfaced');
});

test('FSP-063: confirmed destructive tool cannot run when durable approval deletion fails', async () => {
  const shared = sourceBetween('function workbenchPolicyScopeResolve(', '\nfunction codeTaskManifestAllowsPath');
  const source = shared + '\n' + schemaSource + '\n' + sourceBetween('function fsToolPolicyCheck(', '\nasync function fsAgentRun');
  const tool = { name: 'delete_drive_file', params: 'file_token: token', write: true, danger: true, run: async () => ({ ok: true }) };
  let saved = null, calls = 0;
  const sandbox = {
    FS_TOOLS: [tool], FS_MAX_WRITES: 10, FS_PEND_TTL: 300000, Date, String, Object, Array, Set, Number, RegExp, JSON,
    TextEncoder, crypto: require('node:crypto').webcrypto,
    fsTaskKey: (chat, who) => 'fstask:' + chat + ':' + who,
    fsPendKey: (chat, who) => 'fspend:' + chat + ':' + who,
    fsTurnKey: (chat, who) => 'fsturn:' + chat + ':' + who,
    fsPendSet: async (_env, _key, value) => { saved = value; return true; },
    fsPendDel: async () => false,
    fsOwns: async () => true,
    fsToolRun: async () => { calls++; return { ok: true, text: 'deleted' }; }
  };
  vm.runInNewContext(source + '\nglobalThis.execute = fsAgentExec;', sandbox);
  const cx = {
    env: { KV: {} }, chat: 'web:user-1', memoryUser: 'user-1', openId: '', feishuIdentityBound: false,
    toolPolicy: { version: 1, mode: 'user_task', channel: 'web_chat', principal: 'user-1', session: 'web:user-1', taskKey: 'fstask:web:user-1:user-1' },
    taskKey: 'fstask:web:user-1:user-1', pkey: 'fspend:web:user-1:user-1', tkey: 'fsturn:web:user-1:user-1',
    resourceRefs: [{ kind: 'drive_file', token: 'selected-file', type: '', selected: true }],
    pend: null, writeN: 0, msg: {}
  };
  const held = await sandbox.execute(cx, tool, { file_token: 'selected-file' }, false);
  assert.equal(held.held, true); cx.pend = saved;
  const result = await sandbox.execute(cx, tool, { file_token: 'selected-file' }, true);
  assert.equal(result.ok, false);
  assert.match(result.text, /无法从持久存储中撤销/);
  assert.equal(calls, 0, 'tool side effect must not run while the approval record remains replayable');
});

test('FSP-061: a table name beginning with “All” cannot expand a write/clear target to every configured table', () => {
  const pickSource = sourceBetween('function fsPickTables(', '\nasync function fsClearTable');
  const manySource = sourceBetween('function fsPickMany(', '\nfunction fsParseStamp');
  const selectionSource = sourceBetween('function fsResourceUserSelected(', '\nasync function fsResourceGet');
  const sandbox = { String, Number, Array, Set, RegExp, fsNorm: s => String(s || "").replace(/[\\s　]/g, "").replace(/[—–－_·]/g, "-").toLowerCase() };
  vm.runInNewContext(pickSource + '\n' + manySource + '\n' + selectionSource + '\nglobalThis.pick = fsPickMany; globalThis.selected = fsResourceUserSelected;', sandbox);
  const list = [
    { name: 'All Tasks', table_id: 'tbl_tasks', app_token: 'app' },
    { name: 'Projects', table_id: 'tbl_projects', app_token: 'app' }
  ];
  assert.deepEqual(Array.from(sandbox.pick(list, 'All Tasks').tables, x => x.table_id), ['tbl_tasks']);
  assert.deepEqual(Array.from(sandbox.pick(list, 'all').tables, x => x.table_id), ['tbl_tasks', 'tbl_projects']);
  const cx = { userText: '清空 All Tasks', resourceRefs: list.map(x => ({ kind: 'bitable_table', token: x.table_id, type: x.app_token, name: x.name, selected: false })) };
  assert.equal(sandbox.selected(cx, cx.resourceRefs[0]), true);
  assert.equal(sandbox.selected(cx, cx.resourceRefs[1]), false);
  cx.userText = '清空 all tables';
  assert.equal(sandbox.selected(cx, cx.resourceRefs[0]), true);
  assert.equal(sandbox.selected(cx, cx.resourceRefs[1]), true);
});

test('FSP-060: anyOf argument groups require a non-empty resource selector', () => {
  const source = sourceBetween('const FS_TOOL_ARGUMENT_SCHEMAS =', '\nfunction fsToolPolicyCheck(');
  const sandbox = { Object, Array, String, Number, RegExp, Set };
  vm.runInNewContext(source + '\nglobalThis.validate = fsToolArgsValidate;', sandbox);
  const cases = [
    [{ name: 'delete_drive_file' }, { file_token: '' }],
    [{ name: 'read_drive_file' }, { file_token: '' }],
    [{ name: 'find_person' }, { open_id: '' }],
    [{ name: 'find_chat' }, { chat_id: '' }],
    [{ name: 'my_drive' }, { file_token: '' }],
    [{ name: 'delete_calendar_event' }, { event_ids: [] }]
  ];
  for (const [tool, args] of cases) {
    assert.equal(sandbox.validate(tool, args).ok, false, tool.name + ' must reject empty target selectors');
  }
  assert.equal(sandbox.validate({ name: 'delete_drive_file' }, { file_token: 'selected-token' }).ok, true);
  assert.equal(sandbox.validate({ name: 'read_drive_file' }, { url: 'https://tenant.feishu.cn/docx/selected' }).ok, true);
});

test('FSP-059: confirmation re-authorizes the exact persisted approval arguments, not replacement model arguments', async () => {
  const shared = sourceBetween('function workbenchPolicyScopeResolve(', '\nfunction codeTaskManifestAllowsPath');
  const source = shared + '\n' + schemaSource + '\n' + sourceBetween('function fsToolPolicyCheck(', '\nasync function fsAgentRun');
  const tool = { name: 'delete_drive_file', params: 'file_token: token', write: true, danger: true, run: async () => ({ ok: true }) };
  let saved = null, calls = 0;
  const sandbox = {
    FS_TOOLS: [tool], FS_MAX_WRITES: 10, FS_PEND_TTL: 300000, Date, String, Object, Array, Set, Number, RegExp, JSON,
    TextEncoder, crypto: require('node:crypto').webcrypto,
    fsTaskKey: (chat, who) => 'fstask:' + chat + ':' + who,
    fsPendKey: (chat, who) => 'fspend:' + chat + ':' + who,
    fsTurnKey: (chat, who) => 'fsturn:' + chat + ':' + who,
    fsPendSet: async (_env, _key, value) => { saved = value; return true; },
    fsPendDel: async () => { saved = null; return true; },
    fsOwns: async () => true,
    fsToolRun: async () => { calls++; return { ok: true, text: 'deleted' }; }
  };
  vm.runInNewContext(source + '\nglobalThis.execute = fsAgentExec;', sandbox);
  const cx = {
    env: {}, chat: 'web:user-1', memoryUser: 'user-1', openId: '', feishuIdentityBound: false,
    toolPolicy: { version: 1, mode: 'user_task', channel: 'web_chat', principal: 'user-1', session: 'web:user-1', taskKey: 'fstask:web:user-1:user-1' },
    taskKey: 'fstask:web:user-1:user-1', pkey: 'fspend:web:user-1:user-1', tkey: 'fsturn:web:user-1:user-1',
    resourceRefs: [{ kind: 'drive_file', token: 'selected-file', type: '', selected: true }, { kind: 'drive_file', token: 'other-selected-file', type: '', selected: true }],
    pend: null, writeN: 0, msg: {}
  };
  const held = await sandbox.execute(cx, tool, { file_token: 'selected-file' }, false);
  assert.equal(held.held, true); assert.equal(calls, 0); cx.pend = saved;
  // Simulate the approved resource claim disappearing while another resource remains selected.
  cx.resourceRefs = [{ kind: 'drive_file', token: 'other-selected-file', type: '', selected: true }];
  const result = await sandbox.execute(cx, tool, { file_token: 'other-selected-file' }, true);
  assert.equal(result.ok, false);
  assert.match(result.text, /drive_resource_not_selected_in_task/);
  assert.equal(calls, 0, 'the persisted approved target must be re-authorized before any tool side effect');
});

test('FSP-022: altered persisted approval arguments fail closed before tool side effects', async () => {
  const shared = sourceBetween('function workbenchPolicyScopeResolve(', '\nfunction codeTaskManifestAllowsPath');
  const source = shared + '\n' + schemaSource + '\n' + sourceBetween('function fsToolPolicyCheck(', '\nasync function fsAgentRun');
  const tool = { name: 'delete_drive_file', params: 'file_token: token', write: true, danger: true, run: async () => ({ ok: true }) };
  let saved = null, calls = 0, executedArgs = null;
  const sandbox = {
    FS_TOOLS: [tool], FS_MAX_WRITES: 10, FS_PEND_TTL: 300000, Date, String, Object, Array, Set, Number, RegExp, JSON,
    TextEncoder, crypto: require('node:crypto').webcrypto,
    fsTaskKey: (chat, who) => 'fstask:' + chat + ':' + who,
    fsPendKey: (chat, who) => 'fspend:' + chat + ':' + who,
    fsTurnKey: (chat, who) => 'fsturn:' + chat + ':' + who,
    fsPendSet: async (_env, _key, value) => { saved = value; return true; },
    fsPendDel: async () => { saved = null; return true; },
    fsOwns: async () => true,
    fsToolRun: async (_cx, _tool, args) => { calls++; executedArgs = args; return { ok: true, text: 'deleted' }; }
  };
  vm.runInNewContext(source + '\nglobalThis.execute = fsAgentExec;', sandbox);
  const cx = {
    env: {}, chat: 'web:user-1', memoryUser: 'user-1', openId: '', feishuIdentityBound: false,
    toolPolicy: { version: 1, mode: 'user_task', channel: 'web_chat', principal: 'user-1', session: 'web:user-1', taskKey: 'fstask:web:user-1:user-1' },
    taskKey: 'fstask:web:user-1:user-1', pkey: 'fspend:web:user-1:user-1', tkey: 'fsturn:web:user-1:user-1',
    resourceRefs: [{ kind: 'drive_file', token: 'selected-file', type: '', selected: true }, { kind: 'drive_file', token: 'other-selected-file', type: '', selected: true }],
    pend: null, writeN: 0, msg: {}
  };

  await sandbox.execute(cx, tool, { file_token: 'selected-file' }, false);
  cx.pend = saved; cx.pend.args.file_token = 'attacker-file';
  const result = await sandbox.execute(cx, tool, { file_token: 'selected-file' }, true);
  assert.equal(result.ok, false); assert.match(result.text, /审批已过期/); assert.equal(calls, 0);
});

test('FSP-024: personal drive search claims use the same drive_file resource kind as the read/delete gate', () => {
  const start = worker.indexOf('async function fsTMyDrive(');
  const end = worker.indexOf('\nasync function ', start + 20);
  assert.ok(start >= 0 && end > start);
  assert.match(worker.slice(start, end), /kind: String\(h\.type \|\| ""\)\.toLowerCase\(\) === "folder" \? "drive_folder" : "drive_file"/);
});

test('FSP-025: calendar event deletion requires an event selected by the current session', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'delete_calendar_event'; tool.params = 'event_id: id; event_ids: ids';
  assert.equal(check(tool, { event_id: 'foreign-event' }, cx).reason, 'calendar_event_not_selected_from_current_session');
  cx.resourceRefs = [{ kind: 'calendar_event', token: 'selected-event', type: 'primary', selected: true }];
  assert.equal(check(tool, { event_id: 'selected-event' }, cx).ok, true);
});

test('FSP-026: group membership cannot use an arbitrary model-supplied open_id', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'add_to_group'; tool.params = 'chat_id: selected group id; members: ids';
  assert.equal(check(tool, { chat: 'group', members: ['ou_attacker'] }, cx).reason, 'unknown_args');
  const chatId = 'oc_selected';
  cx.resourceRefs = [{ kind: 'feishu_chat', token: chatId, type: 'chat_id', selected: true }, { kind: 'feishu_user', token: 'ou_selected', type: 'open_id', selected: true }];
  assert.equal(check(tool, { chat_id: chatId, members: ['ou_selected'] }, cx).ok, true);
});

test('FSP-028: Feishu API URLs are restricted to official HTTPS origins and open-apis paths', () => {
  const source = sourceBetween('const FEISHU_API_ORIGINS =', '\n// 识别链接');
  const sandbox = { URL, Set, Error, fetch: async (url, init) => ({ url, init }) };
  vm.runInNewContext(source + '\nglobalThis.safeUrl = fsFeishuUrl;', sandbox);
  assert.equal(sandbox.safeUrl('https://open.feishu.cn', '/open-apis/drive/v1/files'), 'https://open.feishu.cn/open-apis/drive/v1/files');
  assert.equal(sandbox.safeUrl('https://open.larksuite.com', '/open-apis/authen/v2/oauth/token'), 'https://open.larksuite.com/open-apis/authen/v2/oauth/token');
  assert.throws(() => sandbox.safeUrl('https://evil.example', '/open-apis/drive/v1/files'), /blocked/);
  assert.throws(() => sandbox.safeUrl('https://open.feishu.cn', 'https://evil.example/open-apis/drive/v1/files'), /blocked/);
  assert.throws(() => sandbox.safeUrl('https://open.feishu.cn', '/admin/export'), /blocked/);
});

test('FSP-029: Feishu fetch wrapper rejects redirects rather than following them', async () => {
  const source = sourceBetween('const FEISHU_API_ORIGINS =', '\n// 识别链接');
  const calls = [];
  const sandbox = { URL, Set, Error, fetch: async (url, init) => { calls.push({ url, init }); return { status: 200 }; } };
  vm.runInNewContext(source + '\nglobalThis.safeFetch = fsFeishuFetch;', sandbox);
  await sandbox.safeFetch('https://open.feishu.cn', '/open-apis/drive/v1/files', { method: 'GET' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.redirect, 'error');
});

test('FSP-030: external search/translation APIs use an exact HTTPS host and path allowlist', async () => {
  const source = sourceBetween('const FEISHU_API_ORIGINS =', '\n// 识别链接');
  const calls = [];
  const sandbox = { URL, Set, Error, fetch: async (url, init) => { calls.push({ url, init }); return { status: 200 }; } };
  vm.runInNewContext(source + '\nglobalThis.externalUrl = fsExternalUrl; globalThis.externalFetch = fsExternalFetch;', sandbox);
  assert.equal(sandbox.externalUrl('https://api.tavily.com/search'), 'https://api.tavily.com/search');
  assert.equal(sandbox.externalUrl('https://openapi.youdao.com/api'), 'https://openapi.youdao.com/api');
  assert.throws(() => sandbox.externalUrl('https://evil.example/search'), /blocked/);
  assert.throws(() => sandbox.externalUrl('https://api.tavily.com/redirect'), /blocked/);
  await sandbox.externalFetch('https://api.tavily.com/search', { method: 'POST' });
  assert.equal(calls[0].init.redirect, 'error');
});

test('FSP-031: Feishu and fixed-provider FS_TOOLS network call sites use the allowlisted fetch wrappers', () => {
  const feishuFns = [
    ['async function feishuToken(', '\nasync function feishuCall'],
    ['async function feishuCall(', '\n// ---- v28'],
    ['async function fsRaw(', '\nasync function fsMetaUrls'],
    ['async function fsOAuthToken(', '\nasync function fsUApi'],
    ['async function fsUApi(', '\nasync function fsUserToken'],
    ['async function fsTMyDrive(', '\n\n// ================= v99s'],
    ['async function feishuChatDownload(', '\nasync function fsTReadChatFile']
  ];
  for (const [start, end] of feishuFns) assert.match(sourceBetween(start, end), /fsFeishuFetch/);
  const externalFns = [
    ['async function tavilyNewsList(', '\n// v97'],
    ['async function cTavily(', '\nasync function cBrave'],
    ['async function cBrave(', '\nasync function cExa'],
    ['async function cExa(', '\nasync function cSerper'],
    ['async function cSerper(', '\n// 主备顺序'],
    ['async function baiduFanyiOne(', '\nasync function youdaoFanyiOne'],
    ['async function youdaoFanyiOne(', '\nasync function mtRun']
  ];
  for (const [start, end] of externalFns) assert.match(sourceBetween(start, end), /fsExternalFetch/);
});

test('FSP-028: Feishu API URLs are restricted to official HTTPS origins and open-apis paths', () => {
  const source = sourceBetween('const FEISHU_API_ORIGINS =', '\n// 识别链接');
  const sandbox = { URL, Set, Error, fetch: async (url, init) => ({ url, init }) };
  vm.runInNewContext(source + '\nglobalThis.safeUrl = fsFeishuUrl;', sandbox);
  assert.equal(sandbox.safeUrl('https://open.feishu.cn', '/open-apis/drive/v1/files'), 'https://open.feishu.cn/open-apis/drive/v1/files');
  assert.equal(sandbox.safeUrl('https://open.larksuite.com', '/open-apis/authen/v2/oauth/token'), 'https://open.larksuite.com/open-apis/authen/v2/oauth/token');
  assert.throws(() => sandbox.safeUrl('https://evil.example', '/open-apis/drive/v1/files'), /blocked/);
  assert.throws(() => sandbox.safeUrl('https://open.feishu.cn', 'https://evil.example/open-apis/drive/v1/files'), /blocked/);
  assert.throws(() => sandbox.safeUrl('https://open.feishu.cn', '/admin/export'), /blocked/);
});

test('FSP-029: Feishu fetch wrapper rejects redirects rather than following them', async () => {
  const source = sourceBetween('const FEISHU_API_ORIGINS =', '\n// 识别链接');
  const calls = [];
  const sandbox = { URL, Set, Error, fetch: async (url, init) => { calls.push({ url, init }); return { status: 200 }; } };
  vm.runInNewContext(source + '\nglobalThis.safeFetch = fsFeishuFetch;', sandbox);
  await sandbox.safeFetch('https://open.feishu.cn', '/open-apis/drive/v1/files', { method: 'GET' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.redirect, 'error');
});

test('FSP-030: external search/translation APIs use an exact HTTPS host and path allowlist', async () => {
  const source = sourceBetween('const FEISHU_API_ORIGINS =', '\n// 识别链接');
  const calls = [];
  const sandbox = { URL, Set, Error, fetch: async (url, init) => { calls.push({ url, init }); return { status: 200 }; } };
  vm.runInNewContext(source + '\nglobalThis.externalUrl = fsExternalUrl; globalThis.externalFetch = fsExternalFetch;', sandbox);
  assert.equal(sandbox.externalUrl('https://api.tavily.com/search'), 'https://api.tavily.com/search');
  assert.equal(sandbox.externalUrl('https://openapi.youdao.com/api'), 'https://openapi.youdao.com/api');
  assert.throws(() => sandbox.externalUrl('https://evil.example/search'), /blocked/);
  assert.throws(() => sandbox.externalUrl('https://api.tavily.com/redirect'), /blocked/);
  await sandbox.externalFetch('https://api.tavily.com/search', { method: 'POST' });
  assert.equal(calls[0].init.redirect, 'error');
});

test('FSP-031: Feishu and fixed-provider FS_TOOLS network call sites use the allowlisted fetch wrappers', () => {
  const feishuFns = [
    ['async function feishuToken(', '\nasync function feishuCall'],
    ['async function feishuCall(', '\n// ---- v28'],
    ['async function fsRaw(', '\nasync function fsMetaUrls'],
    ['async function fsOAuthToken(', '\nasync function fsUApi'],
    ['async function fsUApi(', '\nasync function fsUserToken'],
    ['async function fsTMyDrive(', '\n\n// ================= v99s'],
    ['async function feishuChatDownload(', '\nasync function fsTReadChatFile']
  ];
  for (const [start, end] of feishuFns) assert.match(sourceBetween(start, end), /fsFeishuFetch/);
  const externalFns = [
    ['async function tavilyNewsList(', '\n// v97'],
    ['async function cTavily(', '\nasync function cBrave'],
    ['async function cBrave(', '\nasync function cExa'],
    ['async function cExa(', '\nasync function cSerper'],
    ['async function cSerper(', '\n// 主备顺序'],
    ['async function baiduFanyiOne(', '\nasync function youdaoFanyiOne'],
    ['async function youdaoFanyiOne(', '\nasync function mtRun']
  ];
  for (const [start, end] of externalFns) assert.match(sourceBetween(start, end), /fsExternalFetch/);
});

test('FSP-032: Bitable writes require the exact configured table to be selected in this task', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'clear_tables'; tool.params = 'tables: all or table names';
  cx.T.list = [{ name: 'Tasks', table_id: 'tbl_tasks', app_token: 'app_tasks' }];
  assert.equal(check(tool, { tables: 'Tasks' }, cx).reason, 'bitable_table_not_selected_from_current_session');
  cx.resourceRefs = [{ kind: 'bitable_table', token: 'tbl_tasks', type: 'app_tasks', selected: true }];
  assert.equal(check(tool, { tables: 'Tasks' }, cx).ok, true);
});

test('FSP-033: configured table listing emits task-scoped table resource claims', () => {
  const source = sourceBetween('async function fsTListTables(', '\nasync function fsTAsk');
  assert.match(source, /kind: "bitable_table"/);
  assert.match(source, /table\.table_id/);
  assert.match(source, /table\.app_token/);
});

test('FSP-034: add-to-group rejects arbitrary chat IDs and accepts a chat selected in this session', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'add_to_group'; tool.params = 'chat_id: group id; chat: group; members: ids';
  cx.resourceRefs = [{ kind: 'feishu_user', token: 'ou_member', type: 'open_id', selected: true }];
  assert.equal(check(tool, { chat_id: 'oc_foreign', members: ['ou_member'] }, cx).reason, 'chat_target_not_selected_from_current_session');
  cx.resourceRefs = [
    { kind: 'feishu_chat', token: 'oc_selected', type: 'chat_id', selected: true },
    { kind: 'feishu_user', token: 'ou_member', type: 'open_id', selected: true }
  ];
  assert.equal(check(tool, { chat_id: 'oc_selected', members: ['ou_member'] }, cx).ok, true);
});

test('FSP-035: successful and empty chat searches return the server-resolved chat claim', () => {
  const source = sourceBetween('async function fsTSearchMsgs(', '\nasync function fsTMinutes');
  assert.match(source, /policyResources: \[\{ kind: "feishu_chat", token: String\(cid\), type: "chat_id", name: cname, selected: true \}\]/);
});

test('FSP-036: creating a group persists its server-created chat and member resource claims', () => {
  const source = sourceBetween('async function fsTGroupCreate(', '\nasync function fsTGroupAdd');
  assert.match(source, /kind: "feishu_chat"/);
  assert.match(source, /kind: "feishu_user"/);
});

test('FSP-037: adding members to a selected chat ID persists the chat and member claims', () => {
  const source = sourceBetween('async function fsTGroupAdd(', '\nasync function fsTReadFile');
  assert.match(source, /kind: "feishu_chat"/);
  assert.match(source, /kind: "feishu_user"/);
});

test('FSP-038: upload to a selected Drive folder requires a folder resource claim', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'upload_drive_file'; tool.params = 'folder_token: folder; name: file name';
  assert.equal(check(tool, { folder_token: 'folder-foreign', name: 'report.txt', content: 'body' }, cx).reason, 'drive_folder_not_selected_from_current_session');
  cx.resourceRefs = [{ kind: 'drive_folder', token: 'folder-selected', type: 'folder', selected: true }];
  assert.equal(check(tool, { folder_token: 'folder-selected', name: 'report.txt', content: 'body' }, cx).ok, true);
});

test('FSP-039: Drive search results distinguish folders from files for resource policy', () => {
  const search = sourceBetween('async function fsTSearchDrive(', '\nasync function fsTMyDrive');
  const personal = sourceBetween('async function fsTMyDrive(', '\n\n// ================= v99s');
  assert.match(search, /kind: String\(h\.type \|\| ""\)\.toLowerCase\(\) === "folder" \? "drive_folder" : "drive_file"/);
  assert.match(personal, /kind: String\(h\.type \|\| ""\)\.toLowerCase\(\) === "folder" \? "drive_folder" : "drive_file"/);
});

test('FSP-040: reading a minute rejects arbitrary model-supplied tokens and URLs', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_minutes'; tool.params = 'url: link; minute_token: token';
  assert.equal(check(tool, { minute_token: 'foreign-minute' }, cx).reason, 'minute_not_supplied_by_user_or_selected_from_current_chat');
  assert.equal(check(tool, { url: 'https://evil.example/minutes/foreign' }, cx).reason, 'minute_not_supplied_by_user_or_selected_from_current_chat');
});

test('FSP-041: a minute selected from chat search is reusable only through its persisted claim', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_minutes'; tool.params = 'url: link; minute_token: token';
  cx.resourceRefs = [{ kind: 'feishu_minute', token: 'minute-selected', type: 'minute_token', selected: true }];
  assert.equal(check(tool, { minute_token: 'minute-selected' }, cx).ok, true);
  cx.linkUrl = 'https://open.feishu.cn/minutes/user-selected';
  cx.link = true;
  assert.equal(check(tool, { url: cx.linkUrl }, cx).ok, true);
});

test('FSP-046: a generic user-supplied link cannot authorize an arbitrary minute token', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_minutes'; tool.params = 'url: link; minute_token: token';
  cx.linkUrl = 'https://docs.example.com/meeting-notes';
  cx.link = true;
  const result = check(tool, { url: cx.linkUrl, minute_token: 'foreignminute123' }, cx);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'minute_not_supplied_by_user_or_selected_from_current_chat');
});

test('FSP-047: a model-supplied minute URL cannot be masked by a different selected token', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_minutes'; tool.params = 'url: link; minute_token: token';
  cx.resourceRefs = [{ kind: 'feishu_minute', token: 'selectedminute123', type: 'minute_token', selected: true }];
  const result = check(tool, {
    url: 'https://attacker.example/minutes/foreignminute123',
    minute_token: 'selectedminute123'
  }, cx);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'minute_token_url_mismatch');
});

test('FSP-048: a user-supplied minute URL cannot be paired with a different token', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_minutes'; tool.params = 'url: link; minute_token: token';
  cx.linkUrl = 'https://open.feishu.cn/minutes/userminute123';
  cx.link = true;
  const result = check(tool, { url: cx.linkUrl, minute_token: 'foreignminute123' }, cx);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'minute_token_url_mismatch');
});

test('FSP-049: a selected minute token remains valid with a non-minute context link', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_minutes'; tool.params = 'url: link; minute_token: token';
  cx.linkUrl = 'https://docs.example.com/meeting-notes';
  cx.link = true;
  cx.resourceRefs = [{ kind: 'feishu_minute', token: 'selectedminute123', type: 'minute_token', selected: true }];
  assert.equal(check(tool, { url: cx.linkUrl, minute_token: 'selectedminute123' }, cx).ok, true);
});

test('FSP-050: mixed minute URL/token bypass is blocked before the FS runner side effect', async () => {
  const execSource = sourceBetween('async function fsAgentExec(', '\nasync function fsAgentRun');
  const { tool, sandbox, cx } = loadFsToolPolicy();
  tool.name = 'read_minutes'; tool.params = 'url: link; minute_token: token';
  cx.resourceRefs = [{ kind: 'feishu_minute', token: 'selectedminute123', type: 'minute_token', selected: true }];
  let calls = 0;
  tool.run = async () => { calls++; return { ok: true, text: 'unexpected read' }; };
  sandbox.fsToolPolicyCheck = sandbox.check;
  sandbox.FS_MAX_WRITES = 3;
  vm.runInNewContext(execSource + '\nglobalThis.execute = fsAgentExec;', sandbox);
  const result = await sandbox.execute(cx, tool, {
    url: 'https://attacker.example/minutes/foreignminute123',
    minute_token: 'selectedminute123'
  }, false);
  assert.equal(result.ok, false);
  assert.equal(calls, 0);
});

test('FSP-042: multiple minute candidates are persisted as selectable task resources', () => {
  const source = sourceBetween('async function fsTMinutes(', '\nfunction fsMemberIds');
  assert.match(source, /policyResources: \[\.\.\.seen\.keys\(\)\]/);
  assert.match(source, /kind: "feishu_minute"/);
});

test('FSP-043: created calendar events and uploaded files persist resource claims', () => {
  const cal = sourceBetween('async function fsTCalCreate(', '\nasync function fsTCalList');
  const upload = sourceBetween('async function fsTUpload(', '\nasync function fsTMyCal');
  assert.match(cal, /kind: "calendar_event"/);
  assert.match(upload, /kind: "drive_file"/);
});

test('FSP-045: uploaded Drive files preserve both generic and extension-specific resource claims', () => {
  const source = sourceBetween('async function fsTUpload(', '\nasync function fsTMyCal');
  assert.match(source, /kind: "drive_file", token: String\(ft\), type: "file"/);
  assert.match(source, /type: String\(name\)\.split\("\."\)\.pop\(\)\.toLowerCase\(\)/);
});

test('FSP-044: deleting a Drive folder requires a drive_folder claim, not a drive_file claim', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'delete_drive_file'; tool.params = 'file_token: token; type: file or folder';
  assert.equal(check(tool, { file_token: 'folder-1', type: 'folder' }, cx).reason, 'drive_resource_not_selected_in_task');
  cx.resourceRefs = [{ kind: 'drive_folder', token: 'folder-1', type: 'folder', selected: true }];
  assert.equal(check(tool, { file_token: 'folder-1', type: 'folder' }, cx).ok, true);
});

test('FSP-027: calendar candidates remain unselected until the user chooses', () => {
  const cal = sourceBetween('async function fsTCalList(', '\nasync function fsTCalDelete');
  const person = sourceBetween('async function fsTFindPerson(', '\nasync function fsFindChat');
  assert.match(cal, /policyResources: l\.items\.map/);
  assert.match(cal, /selected: false/);
  assert.match(person, /kind: "feishu_user"/);
  assert.match(person, /selected: false/);
  assert.match(person, /selected: true/);
  const members = sourceBetween('function fsMemberIds(', '\nasync function fsTGroupCreate');
  assert.match(members, /x\.selected === true/);
  assert.match(members, /selected\.name/);
});

test('FSP-023: expired destructive approval is rejected before invoking the runner', async () => {
  const shared = sourceBetween('function workbenchPolicyScopeResolve(', '\nfunction codeTaskManifestAllowsPath');
  const source = shared + '\n' + schemaSource + '\n' + sourceBetween('function fsToolPolicyCheck(', '\nasync function fsAgentRun');
  const tool = { name: 'delete_drive_file', params: 'file_token: token', write: true, danger: true, run: async () => ({ ok: true }) };
  let saved = null, calls = 0, executedArgs = null;
  const sandbox = {
    FS_TOOLS: [tool], FS_MAX_WRITES: 10, FS_PEND_TTL: 300000, Date, String, Object, Array, Set, Number, RegExp, JSON,
    TextEncoder, crypto: require('node:crypto').webcrypto,
    fsTaskKey: (chat, who) => 'fstask:' + chat + ':' + who,
    fsPendKey: (chat, who) => 'fspend:' + chat + ':' + who,
    fsTurnKey: (chat, who) => 'fsturn:' + chat + ':' + who,
    fsPendSet: async (_env, _key, value) => { saved = value; return true; },
    fsPendDel: async () => { saved = null; return true; },
    fsOwns: async () => true,
    fsToolRun: async (_cx, _tool, args) => { calls++; executedArgs = args; return { ok: true, text: 'deleted' }; }
  };
  vm.runInNewContext(source + '\nglobalThis.execute = fsAgentExec;', sandbox);
  const cx = {
    env: {}, chat: 'web:user-1', memoryUser: 'user-1', openId: '', feishuIdentityBound: false,
    toolPolicy: { version: 1, mode: 'user_task', channel: 'web_chat', principal: 'user-1', session: 'web:user-1', taskKey: 'fstask:web:user-1:user-1' },
    taskKey: 'fstask:web:user-1:user-1', pkey: 'fspend:web:user-1:user-1', tkey: 'fsturn:web:user-1:user-1',
    resourceRefs: [{ kind: 'drive_file', token: 'selected-file', type: '', selected: true }, { kind: 'drive_file', token: 'other-selected-file', type: '', selected: true }],
    pend: null, writeN: 0, msg: {}
  };

  await sandbox.execute(cx, tool, { file_token: 'selected-file' }, false);
  cx.pend = saved; cx.pend.approval.expires_at = Date.now() - 1;
  const result = await sandbox.execute(cx, tool, { file_token: 'selected-file' }, true);
  assert.equal(result.ok, false); assert.equal(calls, 0);
});
test('FSP-020: every FS_TOOLS execution surface routes through the shared runner and resource recorder', () => {
  const exec = sourceBetween('async function fsAgentExec(', '\nasync function fsAgentRun');
  const plan = sourceBetween('async function feishuAgentPlan(', '\n// ---------- 只读自检');
  assert.match(exec, /fsToolRun\(cx, tool, args\)/);
  assert.match(plan, /fsToolRun\(cx, tool, args\)/);
  const runner = sourceBetween('async function fsToolRun(', '\nfunction fsAgentParse');
  assert.match(runner, /fsResourceRemember\(cx, result\.policyResources\)/);
});


test('FSP-051: creating a Wiki page under a parent requires a server-selected node claim', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'create_wiki_page';
  tool.params = 'space_id: space; title: title; content: body; parent_node_token: parent';
  cx.resourceRefs = [{ kind: 'wiki_space', token: 'space-12345', type: 'wiki_space', selected: true }];
  const result = check(tool, {
    space_id: 'space-12345', title: 'Child page', content: 'body', space_name: 'Knowledge Base', parent_node_token: 'parent-1'
  }, cx);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'wiki_parent_not_selected_from_same_space');
});

test('FSP-052: a Wiki parent claim from another space cannot authorize page creation', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'create_wiki_page';
  tool.params = 'space_id: space; title: title; content: body; parent_node_token: parent';
  cx.resourceRefs = [
    { kind: 'wiki_space', token: 'space-12345', type: 'wiki_space', selected: true },
    { kind: 'wiki_node', token: 'parent-1', type: 'other-space-67890', selected: true }
  ];
  const result = check(tool, {
    space_id: 'space-12345', title: 'Child page', content: 'body', space_name: 'Knowledge Base', parent_node_token: 'parent-1'
  }, cx);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'wiki_parent_not_selected_from_same_space');
});

test('FSP-053: a Wiki parent selected from the exact chosen space is accepted', () => {
  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'create_wiki_page';
  tool.params = 'space_id: space; title: title; content: body; parent_node_token: parent';
  cx.resourceRefs = [
    { kind: 'wiki_space', token: 'space-12345', type: 'wiki_space', selected: true },
    { kind: 'wiki_node', token: 'parent-1', type: 'space-12345', selected: true }
  ];
  const result = check(tool, {
    space_id: 'space-12345', title: 'Child page', content: 'body', space_name: 'Knowledge Base', parent_node_token: 'parent-1'
  }, cx);
  assert.equal(result.ok, true);
});

test('FSP-054: Wiki create helper independently rejects an unselected parent before the API boundary', () => {
  const create = sourceBetween('async function fsTWikiCreate(', '\nasync function fsTFindPerson');
  assert.match(create, /parentAuthorized = Array\.isArray\(cx\.resourceRefs\)/);
  assert.match(create, /ref\.kind === "wiki_node"/);
  assert.match(create, /if \(!parentAuthorized\) return/);
});

test('FSP-055: Wiki search emits parent-node claims bound to the exact source space', () => {
  const wikiSearch = sourceBetween('async function fsWikiFind(', '\nasync function fsTSearchDocs');
  const docsSearch = sourceBetween('async function fsTSearchDocs(', '\nasync function fsTWikiSpaces');
  assert.ok(wikiSearch.includes('space_id: String(s.id || "")'));
  assert.ok(docsSearch.includes('kind: String(h.type || "").toLowerCase() === "wiki" ? "wiki_node" : "drive_file"'));
  assert.ok(docsSearch.includes('String(h.space_id || "")'));
});


test('TSP-032: absent KV is an expected isolated environment, but non-main workflow authorization still fails closed', async () => {
  const source = sourceBetween('async function codeWorkflowContext(', String.fromCharCode(10) + 'async function codeVerifyStart');
  let generated = 0;
  const sandbox = {
    String, URL, Date, JSON, Object, Array, Number, RegExp,
    codeVerifyRef: value => typeof value === 'string' && /^[A-Za-z0-9._/-]{1,120}$/.test(value) && !value.includes('..') ? value : null,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeNewTaskId: () => { generated++; return 'task-generated123'; },
    workbenchPolicyDecision: () => ({ ok: true, scope: { access: 'write' } })
  };
  vm.runInNewContext(source + String.fromCharCode(10) + 'globalThis.resolve = codeWorkflowContext;', sandbox);
  const result = await sandbox.resolve({}, 'user-1', { repo: 'owner/repo', ref: 'code/legacy-branch' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(generated, 0, 'missing KV must not be replaced with a synthetic task ID');
});

test('TSP-033: an explicit task binding still requires persisted task state when KV is absent', async () => {
  const source = sourceBetween('async function codeWorkflowContext(', String.fromCharCode(10) + 'async function codeVerifyStart');
  const sandbox = {
    String, URL, Date, JSON, Object, Array, Number, RegExp,
    codeVerifyRef: value => typeof value === 'string' && /^[A-Za-z0-9._/-]{1,120}$/.test(value) && !value.includes('..') ? value : null,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeNewTaskId: () => 'task-generated123',
    workbenchPolicyDecision: () => ({ ok: true, scope: { access: 'write' } }),
    codeTaskLoad: async () => null
  };
  vm.runInNewContext(source + String.fromCharCode(10) + 'globalThis.resolve = codeWorkflowContext;', sandbox);
  const result = await sandbox.resolve({}, 'user-1', { repo: 'owner/repo', ref: 'code/task-branch', task_id: 'task-abcdefgh1234' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.match(result.msg, /服务端授权绑定/);
});


test('TSP-034: real codeTaskLoad distinguishes KV outage from missing task and fails closed', async () => {
  const contextSource = sourceBetween('async function codeWorkflowContext(', '\nasync function codeVerifyStart');
  const branchRecord = { branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' };
  const storedTask = {
    owner_user: 'user-1',
    repo: 'owner/repo',
    task_id: 'task-abcdefgh1234',
    task_manifest: {
      version: 1, objective: 'change a file', base_ref: 'main',
      allowed_paths: ['worker.js'], expected_outputs: ['updated worker'], exit_checks: ['tests pass']
    },
    checkpoint: {
      version: 1, branch: 'code/task-abcdefgh', base_ref: 'main',
      base_sha: 'a'.repeat(40), files: { 'worker.js': { base_blob_sha: 'b'.repeat(40) } }
    }
  };
  const sandbox = {
    String, URL, Date, JSON, Object, Array, Number, RegExp,
    codeVerifyRef: value => typeof value === 'string' && /^[A-Za-z0-9._/-]{1,120}$/.test(value) && !value.includes('..') ? value : null,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeTaskMatches: (stored, supplied) => !!stored && !!supplied && stored === supplied,
    codeTaskManifestNormalize: value => value && value.version === 1 && typeof value.base_ref === 'string' && Array.isArray(value.allowed_paths) ? value : null,
    codeWorkbenchBranchKey: () => 'branch-record',
    codeWorkbenchPolicyEvaluate: () => ({ ok: true, scope: { access: 'write' } })
  };
  // contextSource spans codeWorkflowContext through codeTaskLoad, so it already contains the real task key/loader definitions.
  vm.runInNewContext(contextSource + '\nglobalThis.resolve = codeWorkflowContext;', sandbox);

  const failedReads = [];
  const outage = await sandbox.resolve({ KV: { get: async key => {
    failedReads.push(key);
    if (key === 'branch-record') return branchRecord;
    throw new Error('simulated task-record KV outage');
  } } }, 'user-1', {
    repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234'
  });
  assert.equal(outage.ok, false);
  assert.equal(outage.status, 503);
  assert.match(outage.msg, /读取持久化任务记录失败/);
  assert.deepEqual(failedReads, ['branch-record', 'code:task:user-1:owner/repo:task-abcdefgh1234']);

  const missing = await sandbox.resolve({ KV: { get: async key => key === 'branch-record' ? branchRecord : null } }, 'user-1', {
    repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234'
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 403);
  assert.match(missing.msg, /未形成一致的服务端授权绑定/);

  const valid = await sandbox.resolve({ KV: { get: async key => key === 'branch-record' ? branchRecord : storedTask } }, 'user-1', {
    repo: 'owner/repo', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234'
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.task_id, 'task-abcdefgh1234');
});


test('TSP-035: branch creation fails closed when the existing branch authorization record cannot be read', async () => {
  const source = sourceBetween('async function codeWorkbenchBranchCreateUnlocked(', '\nasync function codeWorkbenchBranchCreate(');
  let githubCalls = 0;
  const sandbox = {
    String, Object, Array, Date, JSON, RegExp,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeNewTaskId: () => 'task-newtaskid123',
    codeVerifyRef: value => value === 'main' ? value : null,
    codeTaskManifestNormalize: value => value && value.objective && Array.isArray(value.allowed_paths) && value.allowed_paths.length ? value : null,
    codeWorkbenchPolicyEvaluate: () => ({ ok: true }),
    codePushGuard: () => null,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeWorkbenchBranchKey: () => 'branch-record',
    codeGhApi: async () => { githubCalls++; return { ok: true }; }
  };
  vm.runInNewContext(source + '\nglobalThis.createBranch = codeWorkbenchBranchCreateUnlocked;', sandbox);
  const result = await sandbox.createBranch({ KV: { get: async () => { throw new Error('simulated KV outage'); } } }, 'user-1', {
    repo: 'owner/repo', base: 'main', task_objective: 'update a file', allowed_paths: ['worker.js']
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(result.checkpoint_failed, true);
  assert.equal(githubCalls, 0, 'must not create or inspect a GitHub branch after an authorization-store read failure');
  const malformed = await sandbox.createBranch({ KV: { get: async () => ({ task_id: 'bad-id', branch: 'code/valid-branch' }) } }, 'user-1', {
    repo: 'owner/repo', base: 'main', task_objective: 'update a file', allowed_paths: ['worker.js']
  });
  assert.equal(malformed.ok, false);
  assert.equal(malformed.status, 503);
  assert.equal(githubCalls, 0, 'must not proceed when the persisted task binding is malformed');
  const numericTaskId = await sandbox.createBranch({ KV: { get: async () => ({ task_id: 0, branch: 'code/valid-branch' }) } }, 'user-1', {
    repo: 'owner/repo', base: 'main', task_objective: 'update a file', allowed_paths: ['worker.js']
  });
  assert.equal(numericTaskId.ok, false);
  assert.equal(numericTaskId.status, 503);
});

test('TSP-036: branch-current resolver distinguishes KV outage and malformed records from an absent branch', async () => {
  const source = sourceBetween('async function codeWorkbenchBranchCurrent(', '\nasync function codeWorkbenchBranchCreateUnlocked(');
  const sandbox = {
    String, Object, Array,
    codeVerifyRef: value => typeof value === 'string' && value.length > 0 && !value.includes('..') ? value : null,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeWorkbenchBranchKey: () => 'branch-record',
    codeGhApi: async () => { throw new Error('GitHub must not be called'); }
  };
  vm.runInNewContext(source + '\nglobalThis.currentBranch = codeWorkbenchBranchCurrent;', sandbox);
  const failed = await sandbox.currentBranch({ KV: { get: async () => { throw new Error('simulated KV outage'); } } }, 'user-1', 'owner/repo');
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 503);
  const malformed = await sandbox.currentBranch({ KV: { get: async () => [] } }, 'user-1', 'owner/repo');
  assert.equal(malformed.ok, false);
  assert.equal(malformed.status, 503);
  for (const invalid of [{}, { branch: 'not a code ref' }, { branch: 'code/valid-branch', task_id: 'bad-id' }, { branch: 'code/valid-branch', task_id: 0 }, { branch: 'code/valid-branch', task_id: false }, { branch: 'code/valid-branch', task_id: ' ' }]) {
    const denied = await sandbox.currentBranch({ KV: { get: async () => invalid } }, 'user-1', 'owner/repo');
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 503);
  }
  const absent = await sandbox.currentBranch({ KV: { get: async () => null } }, 'user-1', 'owner/repo');
  assert.equal(absent.ok, true);
  assert.equal(absent.active, false);
});


test('TSP-037: pending force-clear cannot delete a branch without the exact persisted task authorization', async () => {
  const source = sourceBetween('async function codePendingDiscard(', '\nasync function codePendingSweep(');
  const pending = {
    id: 'pending-1', task_id: 'task-abcdefgh1234', repo: 'owner/repo',
    branch: 'code/task-abcdefgh', baseBranch: 'main', baseCommit: 'a'.repeat(40),
    edits: [{ path: 'worker.js' }], status: 'awaiting_approval'
  };
  const manifest = {
    version: 1, objective: 'change a file', base_ref: 'main',
    allowed_paths: ['worker.js'], expected_outputs: ['updated worker'], exit_checks: ['tests pass']
  };
  const validRecord = {
    owner_user: 'user-1', repo: 'owner/repo', task_id: pending.task_id,
    task_manifest: manifest,
    checkpoint: { version: 1, branch: pending.branch, base_ref: 'main', base_sha: pending.baseCommit, files: { 'worker.js': { base_blob_sha: 'b'.repeat(40) } } }
  };
  let policyCalls = 0, deleteCalls = 0, claimCalls = [];
  let loadedRecord = validRecord, readFails = false, policyAllowed = true, legacyPolicyAllowed = false, legacyPolicyCalls = 0;
  const sandbox = {
    String, Object, Array, Date, JSON, RegExp, Set, Number,
    codePendingRepo: (_env, repo) => repo === 'owner/repo' ? 'owner/repo' : '',
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeTaskLoad: async (_env, _user, _repo, taskId, options) => {
      assert.equal(options.strictRead, true);
      if (readFails) throw new Error('simulated task KV read failure');
      return loadedRecord && loadedRecord.task_id === taskId ? loadedRecord : null;
    },
    codeTaskManifestNormalize: value => value && value.version === 1 && Array.isArray(value.allowed_paths) ? value : null,
    codeTaskManifestAllowsPath: (value, path) => !!value && value.allowed_paths.includes(path),
    codePathOk: path => typeof path === 'string' && !!path && !path.startsWith('/') && !path.split('/').some(part => !part || part === '.' || part === '..'),
    codeWorkbenchPolicyEvaluate: input => { policyCalls++; assert.equal(input.operation, 'workbench.branch.discard'); return policyAllowed ? { ok: true } : { ok: false, reason: 'simulated policy deny' }; },
    workbenchPolicyDecision: () => { legacyPolicyCalls++; return legacyPolicyAllowed ? { ok: true } : { ok: false, reason: 'legacy policy deny' }; },
    codeClaimState: async () => ({ ok: true, pending, version: 1 }),
    codeClaimCall: async (_env, _user, _repo, action) => { claimCalls.push(action); return { ok: true }; },
    codeDeleteBranch: async () => { deleteCalls++; return { ok: true }; }
  };
  vm.runInNewContext(source + '\nglobalThis.discardPending = codePendingDiscard;', sandbox);
  const env = { KV: { delete: async () => {} } };

  const deniedRecord = { ...validRecord, task_id: 'task-otherid12345' };
  loadedRecord = deniedRecord;
  const crossTask = await sandbox.discardPending(env, 'user-1', 'owner/repo', pending);
  assert.equal(crossTask.ok, false);
  assert.equal(crossTask.status, 403);
  assert.equal(deleteCalls, 0);
  assert.equal(claimCalls.length, 0);

  loadedRecord = validRecord;
  readFails = true;
  const readFailure = await sandbox.discardPending(env, 'user-1', 'owner/repo', pending);
  assert.equal(readFailure.ok, false);
  assert.equal(readFailure.status, 503);
  assert.equal(deleteCalls, 0);
  assert.equal(claimCalls.length, 0);

  readFails = false;
  const badPathPending = { ...pending, edits: [{ path: 'secrets.txt' }] };
  const outOfScope = await sandbox.discardPending(env, 'user-1', 'owner/repo', badPathPending);
  assert.equal(outOfScope.ok, false);
  assert.equal(outOfScope.status, 403);
  assert.equal(deleteCalls, 0);
  assert.equal(claimCalls.length, 0);

  policyAllowed = false;
  const policyDenied = await sandbox.discardPending(env, 'user-1', 'owner/repo', pending);
  assert.equal(policyDenied.ok, false);
  assert.equal(policyDenied.status, 403);
  assert.equal(deleteCalls, 0);
  assert.equal(claimCalls.length, 0);
  policyAllowed = true;

  const legacyPending = { ...pending, task_id: '' };
  const legacyDenied = await sandbox.discardPending(env, 'user-1', 'owner/repo', legacyPending);
  assert.equal(legacyDenied.ok, false);
  assert.equal(legacyDenied.status, 403);
  assert.equal(legacyPolicyCalls, 1);
  assert.equal(deleteCalls, 0);
  assert.equal(claimCalls.length, 0);

  const accepted = await sandbox.discardPending(env, 'user-1', 'owner/repo', pending);
  assert.equal(accepted.ok, true);
  assert.equal(policyCalls, 2, 'one policy denial and one accepted authorization must be evaluated');
  assert.equal(deleteCalls, 1);
  assert.deepEqual(claimCalls, ['discard', 'clear']);
});


test('TSP-038: cron pending cleanup enforces key repo, persisted task, and discard policy before branch deletion', async () => {
  const source = sourceBetween('async function codePendingSweep(', '\n\nfunction codeAutoDebugTestIntegrity(');
  const pending = {
    id: 'pending-expired', task_id: 'task-abcdefgh1234', repo: 'owner/repo',
    branch: 'code/task-abcdefgh', baseBranch: 'main', baseCommit: 'a'.repeat(40),
    created_at: 1000000000000, edits: [{ path: 'worker.js' }]
  };
  const manifest = {
    version: 1, objective: 'expire a task', base_ref: 'main',
    allowed_paths: ['worker.js'], expected_outputs: ['expired cleanup'], exit_checks: ['scope remains locked']
  };
  const taskRecord = {
    owner_user: 'user-1', repo: 'owner/repo', task_id: pending.task_id, task_manifest: manifest,
    checkpoint: { version: 1, branch: pending.branch, base_ref: 'main', base_sha: pending.baseCommit, files: { 'worker.js': { base_blob_sha: 'b'.repeat(40) } } }
  };
  let record = pending, readFails = false, taskMismatch = false, policyAllowed = true;
  let branchDeletes = 0, keyDeletes = 0, policyCalls = 0;
  const sandbox = {
    String, Object, Array, JSON, RegExp, Set, Number,
    Date: { now: () => 2000000000000 },
    CODE_PENDING_TTL_MS: 600000,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeTaskLoad: async (_env, user, repo, taskId, options) => {
      assert.equal(options.strictRead, true);
      if (readFails) throw new Error('simulated task KV read failure');
      return !taskMismatch && taskRecord.task_id === taskId ? taskRecord : null;
    },
    codeTaskManifestNormalize: value => value && value.version === 1 && Array.isArray(value.allowed_paths) ? value : null,
    codeTaskManifestAllowsPath: (value, path) => !!value && value.allowed_paths.includes(path),
    codePathOk: path => typeof path === 'string' && !!path && !path.startsWith('/') && !path.split('/').some(part => !part || part === '.' || part === '..'),
    codeWorkbenchPolicyEvaluate: input => { policyCalls++; assert.equal(input.operation, 'workbench.branch.discard'); return policyAllowed ? { ok: true } : { ok: false, reason: 'simulated policy deny' }; },
    workbenchPolicyDecision: () => ({ ok: false, reason: 'legacy scope not accepted' }),
    codeDeleteBranch: async () => { branchDeletes++; return { ok: true }; }
  };
  vm.runInNewContext(source + '\nglobalThis.sweepPending = codePendingSweep;', sandbox);
  const makeEnv = (get) => ({ KV: {
    list: async () => ({ keys: [{ name: 'code:pend:user-1:owner/repo' }], list_complete: true }),
    get,
    delete: async () => { keyDeletes++; }
  } });

  readFails = true;
  let result = await sandbox.sweepPending(makeEnv(async () => { throw new Error('simulated pending KV read failure'); }));
  assert.equal(result.failed, 1);
  assert.equal(branchDeletes, 0);
  assert.equal(keyDeletes, 0);

  readFails = false;
  result = await sandbox.sweepPending(makeEnv(async () => ({ ...pending, repo: 'owner/other' })));
  assert.equal(result.failed, 1);
  assert.equal(branchDeletes, 0);
  assert.equal(keyDeletes, 0);

  taskMismatch = true;
  result = await sandbox.sweepPending(makeEnv(async () => pending));
  assert.equal(result.failed, 1);
  assert.equal(branchDeletes, 0);
  assert.equal(keyDeletes, 0);
  taskMismatch = false;

  policyAllowed = false;
  result = await sandbox.sweepPending(makeEnv(async () => pending));
  assert.equal(result.failed, 1);
  assert.equal(branchDeletes, 0);
  assert.equal(keyDeletes, 0);

  policyAllowed = true;
  result = await sandbox.sweepPending(makeEnv(async () => pending));
  assert.equal(result.count, 1);
  assert.equal(result.failed, 0);
  assert.equal(branchDeletes, 1);
  assert.equal(keyDeletes, 1);
  assert.equal(policyCalls, 2, 'one denied and one accepted task policy evaluation must occur');
});


test('TSP-039: every temporary branch deletion is constrained to an allowlisted repository and code/* ref', async () => {
  const source = sourceBetween('async function codeDeleteBranch(', '\nasync function codeMergeTempBranch(');
  let githubCalls = 0, lastUrl = '';
  const sandbox = {
    String, Array,
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeGitRefWriteUrl: (repo, ref) => 'https://api.github.test/repos/' + repo + '/git/refs/' + ref,
    codeGhApi: async (_env, url, options) => { githubCalls++; lastUrl = url; assert.equal(options.method, 'DELETE'); return { ok: true }; }
  };
  vm.runInNewContext(source + '\nglobalThis.deleteBranch = codeDeleteBranch;', sandbox);
  const deniedRepo = await sandbox.deleteBranch({}, 'owner/other', 'code/other-user-branch');
  assert.equal(deniedRepo.ok, false);
  assert.equal(deniedRepo.status, 403);
  assert.equal(githubCalls, 0);
  const deniedRef = await sandbox.deleteBranch({}, 'owner/repo', 'main');
  assert.equal(deniedRef.ok, false);
  assert.equal(githubCalls, 0);
  const accepted = await sandbox.deleteBranch({}, 'owner/repo', 'code/task-123');
  assert.equal(accepted.ok, true);
  assert.equal(githubCalls, 1);
  assert.equal(lastUrl, 'https://api.github.test/repos/owner/repo/git/refs/heads/code/task-123');
});


test('TSP-040: manual branch discard distinguishes KV outage, malformed binding, and absence', async () => {
  const source = sourceBetween('async function codeWorkbenchBranchDiscardUnlocked(', '\nasync function codeWorkbenchBranchDiscard(');
  const sandbox = {
    String, Object, Array, Date, JSON, RegExp,
    codeRepoOk: () => true,
    codePushGuard: () => '',
    codeDeleteConfirmation: () => true,
    codeWorkbenchBranchKey: () => 'branch-record',
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeTaskMatches: (stored, supplied) => !stored || !supplied || stored === supplied,
    workbenchPolicyDecision: () => ({ ok: false, reason: 'legacy deny' }),
    codeDeleteBranch: async () => { throw new Error('must not delete'); }
  };
  vm.runInNewContext(source + '\nglobalThis.discard = codeWorkbenchBranchDiscardUnlocked;', sandbox);
  const body = { repo: 'owner/repo', confirm_delete: true };
  const failed = await sandbox.discard({ KV: { get: async () => { throw new Error('simulated KV outage'); } } }, 'user-1', body);
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 503);
  const malformed = await sandbox.discard({ KV: { get: async () => ({ branch: 'code/valid-branch', task_id: 0 }) } }, 'user-1', body);
  assert.equal(malformed.ok, false);
  assert.equal(malformed.status, 503);
  const absent = await sandbox.discard({ KV: { get: async () => null } }, 'user-1', body);
  assert.equal(absent.ok, true);
  assert.equal(absent.already_absent, true);
  const legacyDenied = await sandbox.discard({ KV: { get: async () => ({ branch: 'code/valid-branch', task_id: '' }) } }, 'user-1', body);
  assert.equal(legacyDenied.ok, false);
  assert.equal(legacyDenied.status, 403);
});

test('TSP-041: manual branch merge fails closed on KV outage and malformed branch/task bindings', async () => {
  const source = sourceBetween('async function codeWorkbenchBranchMergeUnlocked(', '\nasync function codeWorkbenchBranchMerge(');
  const sandbox = {
    String, Object, Array, Date, JSON, RegExp,
    codeRepoOk: () => true,
    codePushGuard: () => '',
    codeWorkbenchBranchKey: () => 'branch-record',
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '').trim()) ? String(value).trim() : '',
    codeTaskMatches: (stored, supplied) => !stored || !supplied || stored === supplied,
    codeTaskLoad: async () => { throw new Error('must not load task before record validation'); },
    codeTaskManifestNormalize: () => null,
    codeWorkbenchPolicyEvaluate: () => ({ ok: false })
  };
  vm.runInNewContext(source + '\nglobalThis.merge = codeWorkbenchBranchMergeUnlocked;', sandbox);
  const body = { repo: 'owner/repo' };
  const failed = await sandbox.merge({ KV: { get: async () => { throw new Error('simulated KV outage'); } } }, 'user-1', body);
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 503);
  const malformed = await sandbox.merge({ KV: { get: async () => ({ branch: 'code/valid-branch', task_id: false }) } }, 'user-1', body);
  assert.equal(malformed.ok, false);
  assert.equal(malformed.status, 503);
  const absent = await sandbox.merge({ KV: { get: async () => null } }, 'user-1', body);
  assert.equal(absent.ok, false);
  assert.equal(absent.status, 404);
});

test('FSP-056: hyphenated Feishu open_id values are accepted only with a selected directory claim', () => {
  const identitySource = sourceBetween('const FS_OPEN =', '\nconst FS_META_TYPES');
  const memberSource = sourceBetween('function fsMemberIds(', '\nasync function fsTGroupCreate');
  const identitySandbox = { String, Array };
  vm.runInNewContext(
    identitySource + '\n' + memberSource +
    '\nglobalThis.memberPattern = FS_MEMBER_RE; globalThis.resolveMembers = fsMemberIds;',
    identitySandbox
  );

  const member = 'ou_member-abc_123';
  assert.equal(identitySandbox.memberPattern.test(member), true);
  const parsed = identitySandbox.resolveMembers({
    openId: 'ou_sender-abc_123',
    resourceRefs: [{ kind: 'feishu_user', token: member, type: 'open_id', selected: true }]
  }, [member]);
  assert.equal(parsed.err, undefined);
  assert.equal(parsed.list.length, 1);
  assert.equal(parsed.list[0], member);

  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'add_to_group';
  tool.params = 'chat_id: selected group; members: selected directory IDs';
  cx.chat = 'chat-1';
  cx.openId = 'ou_sender-abc_123';
  cx.feishuIdentityBound = true;
  const taskKey = 'fstask:chat-1:ou_sender-abc_123';
  cx.toolPolicy = { version: 1, mode: 'user_task', channel: 'feishu', principal: cx.openId, session: cx.chat, taskKey };
  cx.taskKey = taskKey;
  cx.pkey = 'fspend:chat-1:ou_sender-abc_123';
  cx.tkey = 'fsturn:chat-1:ou_sender-abc_123';
  cx.resourceRefs = [
    { kind: 'feishu_chat', token: 'oc_selected', type: 'chat_id', selected: true },
    { kind: 'feishu_user', token: member, type: 'open_id', selected: true }
  ];
  assert.equal(check(tool, { chat_id: 'oc_selected', members: [member] }, cx).ok, true);

  cx.resourceRefs[1].selected = false;
  assert.equal(check(tool, { chat_id: 'oc_selected', members: [member] }, cx).reason, 'group_member_not_selected_from_server_directory');

  cx.resourceRefs[1].selected = true;
  for (const invalid of ['person@example.com', 'arbitrary-text', 'ou_short']) {
    assert.equal(
      check(tool, { chat_id: 'oc_selected', members: [invalid] }, cx).reason,
      'group_member_not_selected_from_server_directory',
      invalid + ' must not authorize a group member'
    );
  }
});

test('FSP-057: legacy resource claims default-deny and only an exact unique current user selection promotes a candidate', async () => {
  const getSource = sourceBetween('async function fsResourceGet(', '\nasync function fsResourceRemember');
  let record = { version: 1, at: Date.now(), refs: [
    { kind: 'drive_file', token: 'legacy-file', type: 'docx', name: 'Legacy.docx', selected: true }
  ] };
  const sandbox = {
    FS_TASK_TTL: 1800000, Date, String, JSON, Array,
    KV: { get: async () => record }
  };
  vm.runInNewContext(getSource + '\nglobalThis.load = fsResourceGet;', sandbox);
  const legacy = await sandbox.load({ KV: sandbox.KV }, 'resource-key');
  assert.equal(legacy.length, 0, 'v1 records written under default-allow semantics must be invalidated');
  record = { version: 2, at: 'invalid-time', refs: [
    { kind: 'drive_file', token: 'forged-file', type: 'docx', selected: true }
  ] };
  assert.equal((await sandbox.load({ KV: sandbox.KV }, 'resource-key')).length, 0, 'malformed timestamps must invalidate the record');
  record = { version: 2, at: Date.now() + 120000, refs: [
    { kind: 'drive_file', token: 'future-file', type: 'docx', selected: true }
  ] };
  assert.equal((await sandbox.load({ KV: sandbox.KV }, 'resource-key')).length, 0, 'future-dated records must not extend selection lifetime');
  record = { version: 2, at: Date.now(), refs: [
    { kind: 'drive_file', token: 'legacy-file', type: 'docx', name: 'Legacy.docx' },
    { kind: 'drive_file', token: 'selected-file', type: 'docx', name: 'Selected.docx', selected: true }
  ] };
  const loaded = await sandbox.load({ KV: sandbox.KV }, 'resource-key');
  assert.equal(loaded[0].selected, false, 'v2 records without selected must normalize to false');
  assert.equal(loaded[1].selected, true, 'only explicit true survives v2 persistence');

  const { check, tool, cx } = loadFsToolPolicy();
  tool.name = 'read_drive_file'; tool.params = 'file_token: token; type: type';
  cx.resourceRefs = [{ kind: 'drive_file', token: 'candidate-1', type: 'docx', name: 'Budget Plan.docx', selected: false }];
  assert.equal(check(tool, { file_token: 'candidate-1', type: 'docx' }, cx).reason, 'drive_resource_not_selected_in_task');
  cx.userText = 'Please read candidate-10';
  assert.equal(check(tool, { file_token: 'candidate-1', type: 'docx' }, cx).reason, 'drive_resource_not_selected_in_task', 'a longer token sharing the prefix must not select this resource');
  cx.userText = 'Please read Budget Plan.docx';
  assert.equal(check(tool, { file_token: 'candidate-1', type: 'docx' }, cx).ok, true, 'exact unique name in the current user message selects the server-returned candidate');
  cx.resourceRefs.push({ kind: 'drive_file', token: 'candidate-2', type: 'docx', name: 'Budget Plan.docx', selected: false });
  assert.equal(check(tool, { file_token: 'candidate-1', type: 'docx' }, cx).reason, 'drive_resource_not_selected_in_task', 'ambiguous duplicate names must not auto-select either candidate');
});

test('FSP-058: server search and list results remain candidates until explicit user selection', () => {
  const candidates = [
    sourceBetween('async function fsTCalList(', '\nasync function fsTCalDelete'),
    sourceBetween('async function fsTListTables(', '\nasync function fsTAsk'),
    sourceBetween('async function fsTSearchDrive(', '\n// v99o'),
    sourceBetween('async function fsTSearchDocs(', '\nasync function fsTWikiSpaces'),
    sourceBetween('async function fsTWikiSpaces(', '\nasync function fsTFindPerson'),
    sourceBetween('async function fsTMyDrive(', '\n\n// ================= v99s')
  ];
  for (const source of candidates) {
    assert.match(source, /selected: false/, 'search/list result must be an unselected candidate');
  }
  assert.match(worker.slice(worker.indexOf('function fsResourceUserSelected('), worker.indexOf('async function fsResourceGet')), /sameName\.length === 1/);
  assert.match(worker.slice(worker.indexOf('function fsResourceUserSelected('), worker.indexOf('async function fsResourceGet')), /text\.indexOf\(token\)/);
  assert.match(worker.slice(worker.indexOf('function fsResourceUserSelected('), worker.indexOf('async function fsResourceGet')), /tokenAt \+ token\.length/);
});


test('TSP-066: branch-current task lookup propagates KV outage as 503 instead of missing-task denial', async () => {
  const source = sourceBetween('async function codeWorkbenchBranchCurrent(', '\nasync function codeWorkbenchBranchCreateUnlocked(');
  let lookupOptions = null;
  const sandbox = {
    String, Object, Array,
    codeVerifyRef: value => typeof value === 'string' && value.startsWith('code/') && !value.includes('..') ? value : null,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeWorkbenchBranchKey: () => 'branch-record',
    codeGhApi: async () => ({ ok: true, status: 200 }),
    codeGitRefUrl: (_repo, ref) => ref,
    codeTaskLoad: async (_env, _user, _repo, _taskId, options) => {
      lookupOptions = options;
      if (options && options.strictRead === true) throw new Error('simulated task KV outage');
      return null;
    },
    codeTaskManifestNormalize: value => value || null,
    codePreviewConfig: () => null
  };
  vm.runInNewContext(source + '\n' + 'globalThis.currentBranch = codeWorkbenchBranchCurrent;', sandbox);
  const result = await sandbox.currentBranch({
    KV: { get: async () => ({ branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234', baseCommit: 'a'.repeat(40), baseBranch: 'main' }) }
  }, 'user-1', 'owner/repo');
  assert.equal(lookupOptions.strictRead, true, 'branch resolver must request strict persisted-task reads');
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.match(result.msg, /读取持久化任务记录失败/);
});


test('TSP-067: recovery, confirmation and task-detail authorization readers use strict task KV semantics', () => {
  const repairStart = worker.indexOf('async function codeAutoDebugRepair(');
  const tickStart = worker.indexOf('async function codeAutoDebugTick(', repairStart);
  const repair = worker.slice(repairStart, tickStart);
  assert.ok(repairStart >= 0 && tickStart > repairStart);
  assert.match(repair, /codeTaskLoad\(env, user, repo, scopedTaskId, \{ strictRead: true \}\)/);
  assert.match(repair, /status: 503/);

  const confirmStart = worker.indexOf('async function codeConfirm(');
  const confirmEnd = worker.indexOf('\nasync function ', confirmStart + 10);
  const confirm = worker.slice(confirmStart, confirmEnd);
  assert.ok(confirmStart >= 0 && confirmEnd > confirmStart);
  assert.equal((confirm.match(/codeTaskLoad\([^;]+strictRead: true/g) || []).length, 2, 'discard and apply paths both require strict persisted-task reads');
  assert.match(confirm, /status: 503/);
  assert.ok(confirm.indexOf('strictRead: true') < confirm.indexOf('codeDeleteBranch'), 'task authorization must be read before branch deletion');

  const taskRouteStart = worker.indexOf('if (path === "/api/code/tasks" && request.method === "GET")');
  const taskRouteEnd = worker.indexOf('if (path === "/api/code/history"', taskRouteStart);
  const taskRoute = worker.slice(taskRouteStart, taskRouteEnd);
  assert.ok(taskRouteStart >= 0 && taskRouteEnd > taskRouteStart);
  assert.match(taskRoute, /codeTaskLoad\(env, user, repo, taskId, \{ strictRead: true \}\)/);
  assert.match(taskRoute, /return json\(\{ ok: false, msg: "读取持久化任务记录失败[^\n]+\}, 503\)/);
});


test('TSP-069: non-read-only branch actions cannot auto-promote a legacy branch into an unmanifested task', async () => {
  const source = sourceBetween('async function codeWorkbenchBranchCurrent(', '\nasync function codeWorkbenchBranchCreateUnlocked(');
  let githubCalls = 0, taskRecordWrites = 0;
  const sandbox = {
    String, Object, Array,
    codeVerifyRef: value => typeof value === 'string' && value.startsWith('code/') && !value.includes('..') ? value : null,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeRepoOk: (_env, repo) => repo === 'owner/repo',
    codeWorkbenchBranchKey: () => 'branch-record',
    codeGitRefUrl: (_repo, ref) => ref,
    codeGhApi: async () => { githubCalls++; return { ok: true, status: 200 }; },
    codeTaskRecord: async () => { taskRecordWrites++; return { checkpoint: {}, task_manifest: null }; },
    codePreviewConfig: () => null
  };
  vm.runInNewContext(source + '\n' + 'globalThis.currentBranch = codeWorkbenchBranchCurrent;', sandbox);
  const result = await sandbox.currentBranch({ KV: { get: async () => ({ branch: 'code/legacy-task', baseCommit: 'a'.repeat(40), baseBranch: 'main' }) } }, 'user-1', 'owner/repo');
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.match(result.msg, /禁止.*自动补造任务授权/);
  assert.equal(githubCalls, 1, 'only a read-only branch-ref lookup may occur; no branch write or delete is permitted');
  assert.equal(taskRecordWrites, 0, 'legacy promotion must not create orphan task/checkpoint state');
});
