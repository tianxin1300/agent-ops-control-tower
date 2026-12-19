'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function loadFunction(startText, endText, stubs) {
  const start = worker.indexOf(startText);
  const end = worker.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, 'expected Worker function source exists');
  const sandbox = {
    ...stubs,
    codeEditProposalNormalize: stubs.codeEditProposalNormalize || (reply => { const edits = typeof stubs.codeParseEdits === 'function' ? stubs.codeParseEdits(reply) : []; return edits.length ? { schema_version: 1, edits } : null; }),
    codeWorkbenchWithLock: stubs.codeWorkbenchWithLock || (async (_env, _user, _repo, _operation, run) => run()),
    codeVerifyFailureTargets: stubs.codeVerifyFailureTargets || (() => null),
    codeTaskId: stubs.codeTaskId || (value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : ''),
    codeTaskManifestNormalize: stubs.codeTaskManifestNormalize || (value => value && value.version === 1 && Array.isArray(value.allowed_paths) ? value : null),
    codeTaskManifestAllowsPath: stubs.codeTaskManifestAllowsPath || ((manifest, file) => !!manifest && manifest.allowed_paths.includes(file)),
    codeTaskRecord: stubs.codeTaskRecord || (async (_env, _user, _repo, taskId, patch) => ({ task_id: taskId, ...patch })),
    codeWorkbenchPolicyEvaluate: stubs.codeWorkbenchPolicyEvaluate || (() => ({ ok: true })),
    codeTaskLoad: stubs.codeTaskLoad || (async (_env, user, repo, taskId) => {
      const paths = ['src/app.js', 'frontend/devrun.js', 'tests/sample.test.cjs', 'tests/fail.test.cjs', 'tests/failure.test.cjs'];
      return {
        owner_user: user, repo, task_id: taskId,
        task_manifest: { version: 1, objective: 'test task', base_ref: 'main', allowed_paths: paths, expected_outputs: ['test output'], exit_checks: ['tests pass'] },
        checkpoint: { version: 1, branch: 'code/task-1', base_ref: 'main', base_sha: 'a'.repeat(40), files: Object.fromEntries(paths.map(file => [file, { base_blob_sha: 'b'.repeat(40) }])) }
      };
    }),
    Date, String, Number, Object, Array, Set, Map, RegExp, JSON, Math,
  };
  vm.runInNewContext(
    worker.slice(start, end) + '\nglobalThis.invoke = ' + startText.match(/function\s+(\w+)/)[1] + ';',
    sandbox
  );
  return sandbox.invoke;
}

function failedPending(overrides = {}) {
  return {
    id: 'pending-1',
    task_id: 'task-12345678-1234-4234-9234-123456789abc',
    project: '聚合体',
    repo: 'tianxin1300/openmanus-gateway',
    branch: 'code/task-1',
    baseCommit: 'a'.repeat(40),
    status: 'verifying',
    edits: [{ path: 'src/app.js', old: 'before', new: 'after' }],
    auto_debug: {
      status: 'verifying', attempts: 0, max_attempts: 2,
      request_id: 'verify-request-1', head_sha: 'a'.repeat(40),
      error_lines: [], failed_step: ''
    },
    ...overrides
  };
}

function tickHarness({ runs, diagnostics = true, discardResult = { ok: true, cleared: true }, branchHeadSha = '', workbenchLockResult = null } = {}) {
  const pending = failedPending();
  const verificationRun = (runs || [{ id: 101, name: 'verify-project · verify-request-1', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/run/101', head_sha: 'a'.repeat(40) }])[0];
  const calls = [];
  const env = { KV: { put: async (...args) => calls.push(['kv.put', ...args]) } };
  const codeGhApi = async (_env, url, options = {}) => {
    calls.push(['github', url, options.method || 'GET']);
    if (url.includes('/actions/workflows/verify-project.yml/runs?')) return {
      ok: true,
      data: { workflow_runs: runs || [{
        id: 101, name: 'verify-project · verify-request-1',
        status: 'completed', conclusion: 'failure', html_url: 'https://github.com/run/101',
        head_sha: 'a'.repeat(40)
      }] }
    };
    if (url.endsWith('/actions/runs/101')) return { ok: true, data: { conclusion: verificationRun.conclusion || 'failure' } };
    if (url.includes('/git/ref/')) return { ok: true, data: { object: { sha: branchHeadSha || verificationRun.head_sha || 'a'.repeat(40) } } };
    if (url.endsWith('/actions/runs/101/jobs?per_page=30')) return {
      ok: true, data: { jobs: [{ id: 202, conclusion: 'failure', steps: [{ name: 'npm test', conclusion: 'failure' }] }] }
    };
    if (url.includes('/check-runs?check_name=')) return {
      ok: true,
      data: { check_runs: diagnostics ? [
        {
          external_id: 'verify-request-from-another-run', conclusion: 'failure',
          output: { summary: 'not ok 1 - unrelated newer verification' }
        },
        {
          external_id: 'verify-request-1', conclusion: 'failure',
          output: { summary: 'not ok 1 - injected assertion\nAssertionError: expected 2, actual 1' }
        }
      ] : [] }
    };
    if (url.endsWith('/actions/runs/303')) return { ok: true, data: { conclusion: 'success' } };
    if (url.includes('/actions/workflows/deploy-branch-preview.yml/dispatches')) return { ok: true, status: 204 };
    throw new Error('Unexpected GitHub API request: ' + url);
  };
  const codePendingUpdate = async (_env, _user, _repo, current, patch) => {
    Object.assign(current, patch);
    calls.push(['pending.update', current.status, current.auto_debug && current.auto_debug.attempts]);
    return { ok: true, pending: current };
  };
  const codeAutoDebugRepair = async (_env, _user, current) => {
    calls.push(['repair', current.auto_debug.attempts, current.auto_debug.error_lines]);
    return {
      ok: true,
      pending: {
        ...current,
        status: 'verifying',
        auto_debug: { ...current.auto_debug, status: 'verifying', request_id: 'repair-request-2', run_id: '', head_sha: 'b'.repeat(40) }
      }
    };
  };
  const codePendingDiscard = async () => { calls.push(['discard']); return discardResult; };
  const codeVerifyErrorLines = value => String(value || '').split('\n').filter(Boolean);
  const invoke = loadFunction(
    'async function codeAutoDebugTick(',
    '\nfunction codePendingView(',
    {
      codeGhApi, codePendingUpdate, codeAutoDebugRepair, codePendingDiscard,
      codeVerifyErrorLines, CODE_VERIFY_WORKFLOW: 'verify-project.yml',
      codeTaskId: value => String(value || ''),
      codeGitRefUrl: (_repo, ref) => 'https://api.github.com/git/ref/' + ref,
      codeTaskRecord: async (_env, _user, _repo, taskId, patch) => { calls.push(['task.record', taskId, patch.status, patch.stage]); return { task_id: taskId, ...patch }; },
      codeWorkbenchWithLock: async (_env, _user, _repo, operation, run) => { calls.push(['workbench.lock', operation]); return workbenchLockResult || await run(); },
      codeTempPreview: () => 'https://preview-code-task.zhineng-et5.pages.dev',
      codeTempPreviewBranch: () => 'preview-code-task',
      rand: () => 'abc123'
    }
  );
  return { invoke, pending, calls, env };
}

test('P2-AUTO-RUNTIME-008: cancelled or timed-out verification safely rolls back without waiting for diagnostics', async () => {
  for (const conclusion of ['cancelled', 'timed_out']) {
    const h = tickHarness({ runs: [{
      id: 101, name: 'verify-project · verify-request-1', status: 'completed',
      conclusion, html_url: 'https://github.com/run/101', head_sha: 'a'.repeat(40)
    }], diagnostics: false });
    const result = await h.invoke(h.env, 'user-1', h.pending.repo, h.pending);
    assert.equal(result.rolled_back, true, conclusion);
    assert.equal(result.rollback_failed, false, conclusion);
    assert.equal(result.pending, null, conclusion);
    assert.ok(h.calls.some(call => call[0] === 'discard'), conclusion);
    assert.ok(h.calls.some(call => call[0] === 'kv.put' && String(call[1]).includes('code:auto-debug-result:')), conclusion);
  }
});

test('P2-AUTO-RUNTIME-009: later user edits on the task branch prevent automatic rollback deletion', async () => {
  const h = tickHarness({
    diagnostics: false,
    branchHeadSha: 'c'.repeat(40),
    runs: [{
      id: 101, name: 'verify-project · verify-request-1', status: 'completed',
      conclusion: 'cancelled', html_url: 'https://github.com/run/101', head_sha: 'a'.repeat(40)
    }]
  });
  const result = await h.invoke(h.env, 'user-1', h.pending.repo, h.pending);
  assert.equal(result.rolled_back, false);
  assert.equal(result.rollback_failed, true);
  assert.equal(result.rollback_conflict, true);
  assert.ok(result.pending);
  assert.equal(result.pending.status, 'rollback_failed');
  assert.equal(h.calls.some(call => call[0] === 'discard'), false);
  assert.ok(h.calls.some(call => call[0] === 'task.record' && call[2] === 'rollback_failed'));
  const lockIndex = h.calls.findIndex(call => call[0] === 'workbench.lock' && call[1] === 'auto_rollback');
  const branchReadIndex = h.calls.findIndex(call => call[0] === 'github' && String(call[1]).includes('/git/ref/'));
  assert.ok(lockIndex >= 0);
  assert.ok(branchReadIndex > lockIndex, 'branch SHA must be checked only after acquiring the same Workbench write lock');
});

test('P2-AUTO-RUNTIME-010: cancelled verification retains pending branch when cleanup fails', async () => {
  const h = tickHarness({
    runs: [{
      id: 101, name: 'verify-project · verify-request-1', status: 'completed',
      conclusion: 'cancelled', html_url: 'https://github.com/run/101', head_sha: 'a'.repeat(40)
    }],
    discardResult: { ok: false, cleared: false, msg: 'simulated branch cleanup failure' }
  });
  const result = await h.invoke(h.env, 'user-1', h.pending.repo, h.pending);
  assert.equal(result.rolled_back, false);
  assert.equal(result.rollback_failed, true);
  assert.ok(result.pending);
  assert.equal(result.pending.status, 'rollback_failed');
});

test('P2-AUTO-RUNTIME-001: a real failed verification enters repair once and advances to a new verification request', async () => {
  const h = tickHarness();
  const result = await h.invoke(h.env, 'user-1', h.pending.repo, h.pending);
  assert.equal(result.ok, true);
  assert.equal(result.repaired, true);
  assert.equal(result.pending.auto_debug.attempts, 1);
  assert.equal(result.pending.auto_debug.request_id, 'repair-request-2');
  assert.ok(h.calls.some(call => call[0] === 'repair'));
  assert.ok(h.calls.some(call => call[0] === 'github' && call[1].includes('/check-runs?check_name=') && call[1].includes('&filter=all&per_page=100')));
});

test('P2-AUTO-RUNTIME-002: successful verification opens approval only after dispatching the preview', async () => {
  const pending = failedPending({
    auto_debug: { status: 'verifying', attempts: 1, max_attempts: 2, request_id: 'verify-request-1', head_sha: 'a'.repeat(40) }
  });
  const calls = [];
  const codeGhApi = async (_env, url, options = {}) => {
    calls.push(url);
    if (url.includes('/actions/workflows/verify-project.yml/runs?')) return {
      ok: true, data: { workflow_runs: [{
        id: 303, name: 'verify-project · verify-request-1', status: 'completed',
        conclusion: 'success', html_url: 'https://github.com/run/303'
      }] }
    };
    if (url.endsWith('/actions/runs/303')) return { ok: true, data: { conclusion: 'success' } };
    if (url.includes('/actions/workflows/deploy-branch-preview.yml/dispatches')) return { ok: true, status: 204 };
    throw new Error('Unexpected GitHub API request: ' + url);
  };
  const codePendingUpdate = async (_env, _user, _repo, current, patch) => {
    Object.assign(current, patch);
    return { ok: true, pending: current };
  };
  const invoke = loadFunction(
    'async function codeAutoDebugTick(',
    '\nfunction codePendingView(',
    {
      codeGhApi, codePendingUpdate, codeAutoDebugRepair: async () => { throw new Error('repair must not run on success'); },
      codePendingDiscard: async () => { throw new Error('discard must not run on success'); },
      codeVerifyErrorLines: String, CODE_VERIFY_WORKFLOW: 'verify-project.yml',
      codeTempPreview: () => 'https://preview-code-task.zhineng-et5.pages.dev',
      codeTempPreviewBranch: () => 'preview-code-task'
    }
  );
  const result = await invoke({}, 'user-1', pending.repo, pending);
  assert.equal(result.passed, true);
  assert.equal(result.pending.status, 'awaiting_approval');
  assert.equal(result.pending.auto_debug.status, 'passed');
  assert.ok(calls.some(url => url.includes('/actions/workflows/deploy-branch-preview.yml/dispatches')));
});

test('P2-AUTO-RUNTIME-003: exhausted repair attempts roll back only the task branch and persist the result', async () => {
  const pending = failedPending({
    auto_debug: { status: 'verifying', attempts: 2, max_attempts: 2, request_id: 'verify-request-1', head_sha: 'a'.repeat(40) }
  });
  const h = tickHarness({ discardResult: { ok: true, cleared: true } });
  Object.assign(h.pending, pending);
  const result = await h.invoke(h.env, 'user-1', h.pending.repo, h.pending);
  assert.equal(result.rolled_back, true);
  assert.equal(result.result.rolled_back, true);
  assert.match(result.result.message, /原基线和用户已有改动未覆盖/);
  assert.ok(h.calls.some(call => call[0] === 'discard'));
  assert.ok(h.calls.some(call => call[0] === 'kv.put'));
});

test('P2-AUTO-RUNTIME-004: missing request-matched diagnostics never invokes the model blindly', async () => {
  const h = tickHarness({ diagnostics: false });
  let repairs = 0;
  const invoke = loadFunction(
    'async function codeAutoDebugTick(',
    '\nfunction codePendingView(',
    {
      codeGhApi: async (_env, url) => {
        if (url.includes('/actions/workflows/verify-project.yml/runs?')) return {
          ok: true, data: { workflow_runs: [{ id: 101, name: 'verify-project · verify-request-1', status: 'completed', conclusion: 'failure' }] }
        };
        if (url.endsWith('/actions/runs/101')) return { ok: true, data: { conclusion: 'failure' } };
        if (url.endsWith('/actions/runs/101/jobs?per_page=30')) return { ok: true, data: { jobs: [{ id: 202, conclusion: 'failure', steps: [{ name: 'npm test', conclusion: 'failure' }] }] } };
        if (url.includes('/check-runs?check_name=')) return { ok: true, data: { check_runs: [] } };
        throw new Error('Unexpected URL ' + url);
      },
      codePendingUpdate: h.pendingUpdate || (async () => ({ ok: true, pending: h.pending })),
      codeAutoDebugRepair: async () => { repairs++; return { ok: true }; },
      codePendingDiscard: async () => ({ ok: true, cleared: true }),
      codeVerifyErrorLines: String, CODE_VERIFY_WORKFLOW: 'verify-project.yml'
    }
  );
  const result = await invoke(h.env, 'user-1', h.pending.repo, h.pending);
  assert.equal(result.diagnostics_pending, true);
  assert.equal(repairs, 0);
});


test('P2-AUTO-RUNTIME-005: repair uses the existing model chain, applies only task-owned files, and dispatches a fresh verification', async () => {
  const pending = failedPending();
  pending.auto_debug.error_lines = ['not ok 1 - expected 2, actual 1', 'AssertionError: expected 2'];
  pending.auto_debug.failed_step = 'npm test';
  const calls = [];
  const codeGetFile = async (_env, _repo, file, ref) => {
    calls.push(['read', file, ref]);
    return { ok: true, exists: true, sha: 'file-sha-1', text: 'const value = 1;\\n' };
  };
  const codeLLM = async (_env, messages, timeout) => {
    calls.push(['model', timeout, messages[1].content]);
    return { text: 'SEARCH/REPLACE block', from: 'existing-code-model' };
  };
  const codeParseEdits = () => [{ path: 'src/app.js', old: 'const value = 1;', new: 'const value = 2;' }];
  const codeApply = (files, edits) => ({
    errs: [],
    done: [{ path: 'src/app.js', old: edits[0].old, new: edits[0].new, line: 1 }],
    out: { ...files, 'src/app.js': 'const value = 2;\\n' }
  });
  const codeUpdateFile = async (_env, _repo, file, text, message, branch, sha) => {
    calls.push(['write', file, text, branch, sha, message]);
    return { ok: true };
  };
  const codeGhApi = async (_env, url, options = {}) => {
    calls.push(['github', url, options.method || 'GET']);
    if (url.includes('/git/ref/heads/')) return { ok: true, data: { object: { sha: 'b'.repeat(40) } } };
    if (url.includes('/actions/workflows/verify-project.yml/dispatches')) return { ok: true, status: 204 };
    throw new Error('Unexpected GitHub API request: ' + url);
  };
  const codePendingUpdate = async (_env, _user, _repo, current, patch, edits) => {
    Object.assign(current, patch);
    if (edits) current.edits = edits;
    return { ok: true, pending: current };
  };
  const invoke = loadFunction(
    'async function codeAutoDebugRepair(',
    'async function codeAutoDebugTick(',
    {
      codeGetFile, codeLLM, codeParseEdits, codeApply, codeUpdateFile, codeGhApi,
      codePushGuard: () => '',
      codePendingUpdate, codeAutoDebugTestIntegrity: () => ({ ok: true }), codeEditRules: () => 'existing edit rules',
      codeGitRefUrl: (_repo, ref) => 'https://api.github.com/repos/owner/repo/git/ref/' + ref,
      codeCut: value => String(value),
      CODE_BLOCK_RE: /$^/g,
      CODE_VERIFY_WORKFLOW: 'verify-project.yml',
      rand: () => 'repair123'
    }
  );
  const result = await invoke({ KV: { get: async () => ({ content: 'PROJECT_CONTEXT.md' }) } }, 'user-1', pending);
  assert.equal(result.ok, true);
  assert.equal(result.pending.auto_debug.request_id, 'repair-pending-1-0-repair123');
  assert.equal(result.pending.auto_debug.head_sha, 'b'.repeat(40));
  assert.ok(calls.some(call => call[0] === 'model' && call[1] === 60000 && call[2].includes('AssertionError')));
  assert.deepEqual(calls.filter(call => call[0] === 'write').map(call => call[1]), ['src/app.js']);
  assert.ok(calls.some(call => call[0] === 'github' && call[2] === 'POST'));
});


test('P2-AUTO-RUNTIME-006: repair integrity guard rejects deleted tests/assertions and skip/todo bypasses', () => {
  const guard = loadFunction(
    'function codeAutoDebugTestIntegrity(',
    'async function codeAutoDebugRepair(',
    {}
  );
  const before = { 'tests/sample.test.cjs': "test('injected', () => { assert.equal(1, 2); });\\n" };
  const removed = { 'tests/sample.test.cjs': "test('injected', () => {});\\n" };
  const corrected = { 'tests/sample.test.cjs': "test('injected', () => { assert.equal(1, 1); });\\n" };
  const skipped = { 'tests/sample.test.cjs': "test.skip('injected', () => { assert.equal(1, 2); });\\n" };
  assert.equal(guard(before, removed).ok, false);
  assert.equal(guard(before, skipped).ok, false);
  assert.equal(guard(before, corrected).ok, true);
});

test('P2-AUTO-RUNTIME-007: repair prompt locates changed code deep inside a large file', async () => {
  const filler = Array.from({ length: 900 }, (_, i) => '// filler-' + i + ' abcdefghijklmnopqrstuvwxyz').join('\n');
  const brokenLine = 'if (!window.__omDev) return;';
  const fixedLine = 'if (window.__omDev) return;';
  const largeSource = filler + '\n' + brokenLine + '\nwindow.__omDev = true;\n';
  const pending = failedPending({
    summary: '恢复 devrun 初始化幂等保护',
    edits: [{ path: 'frontend/devrun.js', old: fixedLine, new: brokenLine, line: 901 }]
  });
  pending.auto_debug.error_lines = ['P2-AUTO-E2E-001: devrun bootstrap remains idempotent', 'AssertionError: initialization guard must prevent duplicate mounting'];
  const calls = [];
  const codeGetFile = async () => ({ ok: true, exists: true, sha: 'large-file-sha', text: largeSource });
  const codeLLM = async (_env, messages, timeout) => {
    calls.push(['model', timeout, messages[1].content]);
    return { text: 'SEARCH/REPLACE block', from: 'existing-code-model' };
  };
  const codeParseEdits = () => [{ path: 'frontend/devrun.js', old: brokenLine, new: fixedLine }];
  const codeApply = (files, edits) => ({
    errs: [],
    done: [{ path: 'frontend/devrun.js', old: edits[0].old, new: edits[0].new, line: 901 }],
    out: { ...files, 'frontend/devrun.js': largeSource.replace(brokenLine, fixedLine) }
  });
  const codeUpdateFile = async (_env, _repo, file, text, message, branch, sha) => {
    calls.push(['write', file, text.includes(fixedLine), branch, sha, message]);
    return { ok: true };
  };
  const codeGhApi = async (_env, url, options = {}) => {
    if (url.includes('/git/ref/heads/')) return { ok: true, data: { object: { sha: 'b'.repeat(40) } } };
    if (url.includes('/actions/workflows/verify-project.yml/dispatches')) return { ok: true, status: 204 };
    throw new Error('Unexpected GitHub API request: ' + url);
  };
  const codePendingUpdate = async (_env, _user, _repo, current, patch, edits) => {
    Object.assign(current, patch); if (edits) current.edits = edits;
    return { ok: true, pending: current };
  };
  const invoke = loadFunction(
    'async function codeAutoDebugRepair(',
    'async function codeAutoDebugTick(',
    {
      codeGetFile, codeLLM, codeParseEdits, codeApply, codeUpdateFile, codeGhApi,
      codePushGuard: () => '', codePendingUpdate,
      codeAutoDebugTestIntegrity: () => ({ ok: true }), codeEditRules: () => 'existing edit rules',
      codeGitRefUrl: (_repo, ref) => 'https://api.github.com/repos/owner/repo/git/ref/' + ref,
      codeCut: (value, limit) => String(value).slice(0, limit),
      CODE_BLOCK_RE: /$^/g, CODE_VERIFY_WORKFLOW: 'verify-project.yml', rand: () => 'repair123'
    }
  );
  const result = await invoke({ KV: { get: async () => ({ content: 'PROJECT_CONTEXT.md' }) } }, 'user-1', pending);
  const prompt = calls.find(call => call[0] === 'model')[2];
  assert.equal(result.ok, true);
  assert.ok(prompt.includes('恢复 devrun 初始化幂等保护'));
  assert.ok(prompt.includes(brokenLine));
  assert.ok(prompt.includes('改动点字符偏移'));
  assert.ok(!prompt.includes('// filler-0 abcdefghijklmnopqrstuvwxyz'));
  assert.ok(calls.some(call => call[0] === 'write' && call[1] === 'frontend/devrun.js' && call[2] === true));
});


test('P2-AUTO-RUNTIME-011: an abandoned model repair rolls back after the bounded repair deadline', async () => {
  const h = tickHarness();
  h.pending.status = 'repairing';
  h.pending.auto_debug.status = 'repairing';
  h.pending.auto_debug.repair_started_at = Date.now() - 120001;
  h.pending.auto_debug.run_id = '101';
  const result = await h.invoke(h.env, 'user-1', h.pending.repo, h.pending);
  assert.equal(result.rolled_back, true);
  assert.equal(result.rollback_failed, false);
  assert.equal(result.pending, null);
  assert.ok(h.calls.some(call => call[0] === 'discard'));
  assert.ok(h.calls.some(call => call[0] === 'kv.put' && String(call[1]).includes('code:auto-debug-result:')));
});


test('P2-AUTO-RUNTIME-012: automatic rollback fails closed when the shared Workbench write lock is unavailable', async () => {
  const h = tickHarness({
    diagnostics: false,
    runs: [{
      id: 101, name: 'verify-project · verify-request-1', status: 'completed',
      conclusion: 'cancelled', html_url: 'https://github.com/run/101', head_sha: 'a'.repeat(40)
    }],
    workbenchLockResult: { ok: false, busy: true, msg: 'simulated Workbench lock contention' }
  });
  const result = await h.invoke(h.env, 'user-1', h.pending.repo, h.pending);
  assert.equal(result.rolled_back, false);
  assert.equal(result.rollback_failed, true);
  assert.ok(result.pending);
  assert.equal(h.calls.some(call => call[0] === 'github' && String(call[1]).includes('/git/ref/')), false);
  assert.equal(h.calls.some(call => call[0] === 'discard'), false);
});


test('P2-AUTO-RUNTIME-013: a failed task-branch file write never dispatches verification', async () => {
  const pending = failedPending();
  const calls = [];
  const invoke = loadFunction(
    'async function codeAutoDebugRepair(',
    'async function codeAutoDebugTick(',
    {
      codeGetFile: async (_env, _repo, file, ref) => ({ ok: true, exists: true, sha: 'file-sha-1', text: 'const value = 1;\n' }),
      codeLLM: async () => ({ text: 'SEARCH/REPLACE block', from: 'existing-code-model' }),
      codeParseEdits: () => [{ path: 'src/app.js', old: 'const value = 1;', new: 'const value = 2;' }],
      codeApply: files => ({ errs: [], done: [{ path: 'src/app.js', old: 'const value = 1;', new: 'const value = 2;', line: 1 }], out: { ...files, 'src/app.js': 'const value = 2;\n' } }),
      codeUpdateFile: async (_env, _repo, file) => {
        calls.push(['write', file]);
        return { ok: false, msg: 'simulated GitHub Contents API failure' };
      },
      codeGhApi: async (_env, url, options = {}) => { calls.push(['github', url, options.method || 'GET']); throw new Error('GitHub API must not be called after a failed file write'); },
      codePushGuard: () => '',
      codePendingUpdate: async () => { calls.push(['pending.update']); return { ok: true, pending }; },
      codeAutoDebugTestIntegrity: () => ({ ok: true }),
      codeEditRules: () => 'existing edit rules',
      codeGitRefUrl: (_repo, ref) => 'https://api.github.com/repos/owner/repo/git/ref/' + ref,
      codeCut: value => String(value),
      CODE_BLOCK_RE: /$^/g,
      CODE_VERIFY_WORKFLOW: 'verify-project.yml',
      rand: () => 'repair123'
    }
  );
  const result = await invoke({ KV: { get: async () => ({ content: 'PROJECT_CONTEXT.md' }) } }, 'user-1', pending);
  assert.equal(result.ok, false);
  assert.match(result.msg, /自动修复写入临时分支失败：src\/app\.js/);
  assert.deepEqual(calls.filter(call => call[0] === 'write'), [['write', 'src/app.js']]);
  assert.equal(calls.some(call => call[0] === 'github'), false);
  assert.equal(calls.some(call => call[0] === 'pending.update'), false);
});

test('P2-AUTO-RUNTIME-014: a failed verification redispatch is reported after the repair write and does not claim success', async () => {
  const pending = failedPending();
  const calls = [];
  const invoke = loadFunction(
    'async function codeAutoDebugRepair(',
    'async function codeAutoDebugTick(',
    {
      codeGetFile: async () => ({ ok: true, exists: true, sha: 'file-sha-1', text: 'const value = 1;\n' }),
      codeLLM: async () => ({ text: 'SEARCH/REPLACE block', from: 'existing-code-model' }),
      codeParseEdits: () => [{ path: 'src/app.js', old: 'const value = 1;', new: 'const value = 2;' }],
      codeApply: files => ({ errs: [], done: [{ path: 'src/app.js', old: 'const value = 1;', new: 'const value = 2;', line: 1 }], out: { ...files, 'src/app.js': 'const value = 2;\n' } }),
      codeUpdateFile: async (_env, _repo, file) => { calls.push(['write', file]); return { ok: true }; },
      codeGhApi: async (_env, url, options = {}) => {
        calls.push(['github', url, options.method || 'GET']);
        if (url.includes('/git/ref/heads/')) return { ok: true, data: { object: { sha: 'b'.repeat(40) } } };
        if (url.includes('/actions/workflows/verify-project.yml/dispatches')) return { ok: false, msg: 'simulated workflow dispatch failure' };
        throw new Error('Unexpected GitHub API request: ' + url);
      },
      codePushGuard: () => '',
      codePendingUpdate: async () => { calls.push(['pending.update']); return { ok: true, pending }; },
      codeAutoDebugTestIntegrity: () => ({ ok: true }),
      codeEditRules: () => 'existing edit rules',
      codeGitRefUrl: (_repo, ref) => 'https://api.github.com/repos/owner/repo/git/ref/' + ref,
      codeCut: value => String(value),
      CODE_BLOCK_RE: /$^/g,
      CODE_VERIFY_WORKFLOW: 'verify-project.yml',
      rand: () => 'repair123'
    }
  );
  const result = await invoke({ KV: { get: async () => ({ content: 'PROJECT_CONTEXT.md' }) } }, 'user-1', pending);
  assert.equal(result.ok, false);
  assert.match(result.msg, /修复已写入，但无法重新启动验证/);
  assert.deepEqual(calls.filter(call => call[0] === 'write'), [['write', 'src/app.js']]);
  assert.ok(calls.some(call => call[0] === 'github' && call[2] === 'POST'));
  assert.equal(calls.some(call => call[0] === 'pending.update'), false);
});

test('P2-AUTO-RUNTIME-015: a failed Pages preview dispatch is persisted as a warning, not a false preview success', async () => {
  const pending = failedPending({
    auto_debug: { status: 'verifying', attempts: 1, max_attempts: 2, request_id: 'verify-request-1', head_sha: 'a'.repeat(40) }
  });
  const calls = [];
  const codeGhApi = async (_env, url, options = {}) => {
    calls.push([url, options.method || 'GET']);
    if (url.includes('/actions/workflows/verify-project.yml/runs?')) return {
      ok: true, data: { workflow_runs: [{
        id: 303, name: 'verify-project · verify-request-1', status: 'completed',
        conclusion: 'success', html_url: 'https://github.com/run/303'
      }] }
    };
    if (url.endsWith('/actions/runs/303')) return { ok: true, data: { conclusion: 'success' } };
    if (url.includes('/actions/workflows/deploy-branch-preview.yml/dispatches')) return { ok: false, msg: 'simulated Pages dispatch failure' };
    throw new Error('Unexpected GitHub API request: ' + url);
  };
  const codePendingUpdate = async (_env, _user, _repo, current, patch) => {
    Object.assign(current, patch);
    return { ok: true, pending: current };
  };
  const invoke = loadFunction(
    'async function codeAutoDebugTick(',
    '\nfunction codePendingView(',
    {
      codeGhApi, codePendingUpdate,
      codeAutoDebugRepair: async () => { throw new Error('repair must not run on success'); },
      codePendingDiscard: async () => { throw new Error('discard must not run on success'); },
      codeVerifyErrorLines: String, CODE_VERIFY_WORKFLOW: 'verify-project.yml',
      codeTempPreview: () => 'https://preview-code-task.zhineng-et5.pages.dev',
      codeTempPreviewBranch: () => 'preview-code-task'
    }
  );
  const result = await invoke({}, 'user-1', pending.repo, pending);
  assert.equal(result.ok, true);
  assert.equal(result.pending.status, 'awaiting_approval');
  assert.equal(result.pending.auto_debug.status, 'passed');
  assert.equal(result.pending.preview_status, 'failed');
  assert.equal(result.pending.preview_url, '');
  assert.match(result.pending.preview_error, /simulated Pages dispatch failure/);
  assert.ok(result.pending.warn.some(item => item.includes('预览未能启动')));
  assert.ok(calls.some(call => call[0].includes('/deploy-branch-preview.yml/dispatches')));
});

function loadEditProposalNormalize() {
  const start = worker.indexOf("const CODE_BLOCK_RE =");
  const end = worker.indexOf("function codeApply(", start);
  assert.ok(start >= 0 && end > start, "edit proposal parser source exists");
  const sandbox = {
    codePathOk: value => typeof value === "string" && !!value && !value.startsWith("/") && !value.split("/").some(part => !part || part === "." || part === ".."),
    codePathProtected: value => String(value || "") === ".env" || String(value || "").startsWith(".env/")
  };
  vm.runInNewContext(worker.slice(start, end) + "\nglobalThis.normalize = codeEditProposalNormalize;", sandbox);
  return sandbox.normalize;
}

test("P2-STRUCTURED-001: edit proposal schema rejects missing paths, truncated blocks and mixed valid/invalid structures", () => {
  const normalize = loadEditProposalNormalize();
  const valid = "<<<<<<< SEARCH src/app.js\nconst value = 1;\n=======\nconst value = 2;\n>>>>>>> REPLACE";
  const accepted = normalize(valid);
  assert.equal(accepted.schema_version, 1);
  assert.equal(accepted.edits.length, 1);
  assert.equal(accepted.edits[0].path, "src/app.js");
  assert.equal(normalize(valid + "\n<<<<<<< SEARCH src/other.js\nconst x = 1;\n=======\nconst x = 2;"), null);
  assert.equal(normalize(valid.replace("<<<<<<< SEARCH", "<<<<<<<<<< SEARCH")), null);
  assert.equal(normalize(valid.replace("=======", "==========")), null);
  assert.equal(normalize(valid.replace(">>>>>>> REPLACE", ">>>>>>>>>> REPLACE")), null);
  assert.equal(normalize("<<<<<<< SEARCH\nconst x = 1;\n=======\nconst x = 2;\n>>>>>>> REPLACE"), null);
  assert.equal(normalize("<<<<<<< SEARCH .env\nSECRET=1\n=======\nSECRET=2\n>>>>>>> REPLACE"), null);
});
