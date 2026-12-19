'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(__dirname, '..', 'frontend/index.html'), 'utf8');
function sourceOf(start, end) {
  const a = worker.indexOf(start), b = worker.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'source markers exist: ' + start);
  return worker.slice(a, b);
}
function loadRunFunctions(fetchImpl, lockImpl) {
  const keys = sourceOf('const codeRunLogKey =', 'function codeRunnerNamespace');
  const functions = sourceOf('async function codeRunIndexLoad', 'async function codeWorkflowStatus');
  const sandbox = {
    URL, Date, Math, JSON, Promise,
    codeRepoOk: (env, repo) => String(env.CODE_REPOS || '').split(',').map(x => x.trim().toLowerCase()).includes(String(repo || '').trim().toLowerCase()),
    codeRepoReadAccess: async () => ({ ok: true }),
    codeTaskPhase: () => 'testing',
    codeTaskPhaseLabel: () => '测试中',
    codeRunnerUpdate: async () => ({ ok: true }),
    codeRunnerLockCall: async (...args) => { sandbox.runnerCalls.push(args); return lockImpl ? await lockImpl(...args) : { ok: true }; },
    codeRunnerCall: async (_env, _user, lockScope, action, payload) => {
      const args = [_env, _user, action, { ...payload, lock_scope: lockScope }];
      sandbox.runnerCalls.push(args);
      return lockImpl ? await lockImpl(...args) : { ok: true };
    },
    codeGhApi: async (env, url, options) => fetchImpl ? await fetchImpl(url, options) : ({ ok: true, status: 202 }),
    codeVerifyErrorLines: value => [String(value || "")],
    codeVerifyKey: user => "code:verify:" + user
  };
  sandbox.runnerCalls = [];
  const bothStatus = sourceOf('async function codeBothStatus', 'async function codeVerifyStart');
  const retry = sourceOf('async function codeRetryRun', 'async function codeGetFile');
  sandbox.codeOwnerGuard = () => '';
  sandbox.codeProductionConfirmation = body => body.confirm_production === true;
  sandbox.codeCommandConfirmation = body => body.confirm_command === true;
  sandbox.codeVerifyRepo = () => 'owner/alpha';
  vm.runInNewContext(keys + '\n' + functions + '\n' + bothStatus + '\n' + retry + '\nglobalThis.out = { codeTaskKey, codeTaskRecord, codeRunLogKey, codeRunIndexKey, codeRunIndexLoad, codeRunIndexSummary, codeRunIndexSave, codePersistRun, codeRunLogs, codeRuns, codeCancelRun, codeRefreshRun, codeBothStatus, codeRetryRun, runnerCalls };', sandbox);
  return sandbox.out;
}
function makeEnv() {
  const data = new Map();
  let writeCount = 0;
  return {
    CODE_REPOS: 'owner/alpha,owner/beta',
    get writeCount() { return writeCount; },
    KV: {
      async get(key, type) {
        const value = data.get(key);
        if (value === undefined) return null;
        if (type === 'json') { try { return JSON.parse(value); } catch { return null; } }
        return value;
      },
      async put(key, value) { writeCount += 1; data.set(key, String(value)); },
      async delete(key) { data.delete(key); }
    },
    data
  };
}
const run = (repo, branch, extra = {}) => ({
  request_id: 'task-' + repo.split('/')[1], run_id: '812345',
  task_id: 'task-' + repo.split('/')[1], project: repo, repo, ref: branch,
  kind: 'verify', workflow: 'verify-project.yml', status: 'completed',
  conclusion: 'success', state: 'success', head_sha: 'a'.repeat(40),
  run_url: 'https://github.com/' + repo + '/actions/runs/812345',
  started_at: '2026-11-29T00:00:00.000Z', ...extra
});
test('RUN-ISOLATION-01: same user indexes are isolated by authorized repository', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  await f.codePersistRun(env, 'user-1', run('owner/alpha', 'feature/alpha'));
  await f.codePersistRun(env, 'user-1', run('owner/beta', 'feature/beta'));
  const a = await f.codeRuns(env, 'user-1', 'owner/alpha');
  const b = await f.codeRuns(env, 'user-1', 'owner/beta');
  assert.deepEqual(Array.from(a.runs, x => x.repo), ['owner/alpha']);
  assert.deepEqual(Array.from(b.runs, x => x.repo), ['owner/beta']);
  assert.notEqual(f.codeRunIndexKey('user-1', 'owner/alpha'), f.codeRunIndexKey('user-1', 'owner/beta'));
});
test('RUN-ISOLATION-02: summary retains project, branch, commit, task and Actions lineage', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  const record = run('owner/alpha', 'feature/alpha', { runs: [
    { kind: 'deploy', run_id: '812345', head_sha: 'b'.repeat(40), status: 'completed', conclusion: 'success', state: 'success', run_url: 'https://github.com/run/812345' },
    { kind: 'worker', run_id: '812346', head_sha: 'c'.repeat(40), status: 'completed', conclusion: 'failure', state: 'failure', run_url: 'https://github.com/run/812346' }
  ], retry_count: 2 });
  await f.codePersistRun(env, 'user-1', record);
  const { runs } = await f.codeRuns(env, 'user-1', 'owner/alpha');
  assert.equal(runs[0].project, 'owner/alpha');
  assert.equal(runs[0].repo, 'owner/alpha');
  assert.equal(runs[0].branch, 'feature/alpha');
  assert.equal(runs[0].head_sha, 'a'.repeat(40));
  assert.equal(runs[0].task_id, 'task-alpha');
  assert.equal(runs[0].actions_run_id, '812345');
  assert.deepEqual(Array.from(runs[0].actions_run_ids), ['812345', '812346']);
  assert.deepEqual(Array.from(runs[0].head_shas), ['b'.repeat(40), 'c'.repeat(40)]);
  assert.equal(runs[0].retry_count, 2);
  assert.deepEqual(Array.from(runs[0].child_runs, x => ({
    kind: x.kind, run_id: x.run_id, status: x.status, conclusion: x.conclusion,
    state: x.state, run_url: x.run_url
  })), [
    { kind: 'deploy', run_id: '812345', status: 'completed', conclusion: 'success', state: 'success', run_url: 'https://github.com/run/812345' },
    { kind: 'worker', run_id: '812346', status: 'completed', conclusion: 'failure', state: 'failure', run_url: 'https://github.com/run/812346' }
  ]);
});
test('RUN-ISOLATION-03: same Actions run ID in two repositories cannot collide in log storage', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  await f.codePersistRun(env, 'user-1', run('owner/alpha', 'feature/alpha', { logs: ['alpha'] }));
  await f.codePersistRun(env, 'user-1', run('owner/beta', 'feature/beta', { logs: ['beta'] }));
  const a = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345');
  const b = await f.codeRunLogs(env, 'user-1', 'owner/beta', '812345');
  assert.deepEqual(Array.from(a.logs), ['alpha']);
  assert.deepEqual(Array.from(b.logs), ['beta']);
  assert.notEqual(a.log_key, b.log_key);
});
test("RUN-ISOLATION-09: same repository and Actions run ID cannot collide across users", async () => {
  const f = loadRunFunctions(), env = makeEnv();
  await f.codePersistRun(env, "user-1", run("owner/alpha", "feature/alpha", { logs: ["user-1"] }));
  await f.codePersistRun(env, "user-2", run("owner/alpha", "feature/alpha", { logs: ["user-2"] }));
  const one = await f.codeRunLogs(env, "user-1", "owner/alpha", "812345");
  const two = await f.codeRunLogs(env, "user-2", "owner/alpha", "812345");
  assert.deepEqual(Array.from(one.logs), ["user-1"]);
  assert.deepEqual(Array.from(two.logs), ["user-2"]);
  assert.notEqual(one.log_key, two.log_key);
});
test("RUN-ISOLATION-10: short commit SHA is not mislabeled as a branch or full head SHA", async () => {
  const f = loadRunFunctions(), env = makeEnv();
  await f.codePersistRun(env, "user-1", run("owner/alpha", "abcdef1234567", { head_sha: "" }));
  const { runs } = await f.codeRuns(env, "user-1", "owner/alpha");
  assert.equal(runs[0].branch, "");
  assert.equal(runs[0].head_sha, "");
});
test('RUN-ISOLATION-04: cross-repository log reads are rejected', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  await f.codePersistRun(env, 'user-1', run('owner/alpha', 'feature/alpha'));
  const result = await f.codeRunLogs(env, 'user-1', 'owner/beta', '812345');
  assert.equal(result.ok, false);
});
test('RUN-ISOLATION-05: unauthorized repositories cannot list or read logs', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  const list = await f.codeRuns(env, 'user-1', 'owner/secret');
  const logs = await f.codeRunLogs(env, 'user-1', 'owner/secret', '812345');
  assert.equal(list.ok, false);
  assert.equal(logs.ok, false);
});
test('RUN-ISOLATION-06: legacy user-only index and repo-less log are not attributed to a project', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  await env.KV.put('code:runs:user-1', JSON.stringify([{ run_id: 'legacy-1', request_id: 'legacy-1' }]));
  await env.KV.put('log:run:legacy-1', JSON.stringify({ ok: true, owner_user: 'user-1', logs: ['legacy'] }));
  const list = await f.codeRuns(env, 'user-1', 'owner/alpha');
  const logs = await f.codeRunLogs(env, 'user-1', 'owner/alpha', 'legacy-1');
  assert.equal(list.runs.length, 0);
  assert.equal(logs.ok, false);
});
test('RUN-ISOLATION-07: repo-less records are not persisted into a guessed project scope', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  const record = { request_id: 'old-task', run_id: 'old-task', status: 'completed' };
  await f.codePersistRun(env, 'user-1', record);
  assert.equal(env.data.has(f.codeRunIndexKey('user-1', 'owner/alpha')), false);
  assert.equal(env.data.has(f.codeRunIndexKey('user-1', 'owner/beta')), false);
});
test('RUN-ISOLATION-08: Durable Object watcher uses the same repo-scoped index writer', () => {
  assert.match(worker, /await codeRunIndexSave\(this\.env, user, record\)/);
  assert.match(worker, /codeRunLogKey\(runId, user, record\.repo\)/);
});

test('RUN-LIFECYCLE-01: task history exposes stable task identity and explicit lifecycle phase', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  const record = run('owner/alpha', 'feature/alpha', {
    request_id: 'task-lifecycle-1',
    task_id: 'task-lifecycle-1',
    status: 'repairing',
    phase_history: [
      { phase: 'testing', at: '2026-11-30T10:00:00.000Z' },
      { phase: 'repairing', at: '2026-11-30T10:01:00.000Z' }
    ]
  });
  await f.codePersistRun(env, 'user-1', record);
  const { runs } = await f.codeRuns(env, 'user-1', 'owner/alpha');
  assert.equal(runs[0].task_id, 'task-lifecycle-1');
  assert.equal(runs[0].phase, 'repairing');
  assert.equal(runs[0].phase_label, '正在修复');
  assert.deepEqual(Array.from(runs[0].phase_history, x => x.phase), ['testing', 'repairing']);
});
test('RUN-LIFECYCLE-02: lifecycle phase is derived from existing guarded task states', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  const states = [
    ['awaiting_approval', 'modifying'],
    ['verifying', 'testing'],
    ['repairing', 'repairing'],
    ['rolling_back', 'rolling_back'],
    ['completed', 'completed'],
    ['failure', 'failed']
  ];
  for (const [status, phase] of states) {
    const record = run('owner/alpha', 'feature/alpha', {
      request_id: 'phase-' + status, run_id: 'run-' + status, status
    });
    await f.codePersistRun(env, 'user-1', record);
  }
  const { runs } = await f.codeRuns(env, 'user-1', 'owner/alpha');
  for (const [status, phase] of states) {
    const found = runs.find(x => x.request_id === 'phase-' + status);
    assert.ok(found, 'history contains ' + status);
    assert.equal(found.phase, phase, status + ' maps to ' + phase);
  }
});

test('RUN-LIFECYCLE-03: terminal Actions result overrides a stale active phase and is appended once', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  const record = run('owner/alpha', 'feature/alpha', {
    phase: 'testing', phase_history: [{ phase: 'testing', at: '2026-11-30T10:00:00.000Z' }],
    status: 'completed', conclusion: 'success', state: 'success'
  });
  await f.codePersistRun(env, 'user-1', record);
  assert.equal(record.phase, 'completed');
  assert.deepEqual(Array.from(record.phase_history, x => x.phase), ['testing', 'completed']);
  await f.codePersistRun(env, 'user-1', record);
  assert.deepEqual(Array.from(record.phase_history, x => x.phase), ['testing', 'completed']);
});
test('RUN-LIFECYCLE-04: phase transitions survive replacement records and retain only the latest 30 events', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  const first = run('owner/alpha', 'feature/alpha', { run_id: '812345', phase: 'queued', status: 'queued', conclusion: null, state: 'queued', phase_history: [] });
  await f.codePersistRun(env, 'user-1', first);
  const next = run('owner/alpha', 'feature/alpha', { run_id: '812345', phase: 'testing', status: 'in_progress', conclusion: null, state: 'running' });
  await f.codePersistRun(env, 'user-1', next);
  assert.deepEqual(Array.from(next.phase_history, x => x.phase), ['queued', 'testing']);
  assert.equal((await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345')).phase, 'testing');

  const longHistory = Array.from({ length: 35 }, (_, index) => ({
    phase: index === 34 ? 'testing' : 'modifying',
    at: '2026-11-30T10:' + String(index).padStart(2, '0') + ':00.000Z'
  }));
  const bounded = run('owner/alpha', 'feature/alpha', {
    run_id: '812346', request_id: 'task-bounded-history', task_id: 'task-bounded-history',
    status: 'in_progress', conclusion: null, state: 'running', phase: 'testing',
    phase_history: longHistory
  });
  await f.codePersistRun(env, 'user-1', bounded);
  assert.equal(bounded.phase_history.length, 30);
  assert.equal(bounded.phase_history[0].at, longHistory[5].at);
  const boundedLogs = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812346');
  assert.equal(boundedLogs.phase_history.length, 30);
  const boundedIndex = await f.codeRuns(env, 'user-1', 'owner/alpha');
  assert.equal(boundedIndex.runs.find(item => item.task_id === 'task-bounded-history').phase_history.length, 30);
});
test('RUN-LIFECYCLE-05: cancel requests target only owned active Actions runs and persist cancelling state', async () => {
  const calls = [];
  const f = loadRunFunctions(async (url, options) => { calls.push({ url, options }); return { ok: true, status: 202 }; });
  const env = makeEnv();
  await f.codePersistRun(env, 'user-1', run('owner/alpha', 'feature/alpha', { status: 'in_progress', conclusion: null, state: 'running' }));
  const result = await f.codeCancelRun(env, 'user-1', { repo: 'owner/alpha', run_id: '812345' });
  assert.equal(result.ok, true);
  assert.equal(result.cancel_requested, true);
  assert.equal(result.confirmed_cancelled, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/repos/owner/alpha/actions/runs/812345/cancel');
  assert.equal(calls[0].options.method, 'POST');
  const saved = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345');
  assert.equal(saved.status, 'cancelling');
  assert.ok(saved.cancel_requested_at);
});
test('RUN-LIFECYCLE-05B: repeated cancel requests are idempotent while GitHub confirmation is pending', async () => {
  const calls = [];
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    return { ok: true, status: 202 };
  });
  const env = makeEnv();
  await f.codePersistRun(env, 'user-1', run('owner/alpha', 'feature/alpha', {
    status: 'in_progress', conclusion: null, state: 'running'
  }));
  const first = await f.codeCancelRun(env, 'user-1', { repo: 'owner/alpha', run_id: '812345' });
  const second = await f.codeCancelRun(env, 'user-1', { repo: 'owner/alpha', run_id: '812345' });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.cancel_requested, true);
  assert.equal(second.confirmed_cancelled, false);
  assert.equal(calls.filter(call => call.method === 'POST').length, 1);
  const saved = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345');
  assert.equal(saved.status, 'cancelling');
  assert.ok(saved.cancel_requested_at);
});

test('RUN-LIFECYCLE-06: cancellation rejects cross-user, unknown and already terminal runs', async () => {
  const calls = [];
  const f = loadRunFunctions(async (url, options) => { calls.push(url); return { ok: true, status: 202 }; });
  const env = makeEnv();
  await f.codePersistRun(env, 'user-1', run('owner/alpha', 'feature/alpha', { status: 'completed', conclusion: 'success', state: 'success' }));
  const terminal = await f.codeCancelRun(env, 'user-1', { repo: 'owner/alpha', run_id: '812345' });
  const foreign = await f.codeCancelRun(env, 'user-2', { repo: 'owner/alpha', run_id: '812345' });
  const unknown = await f.codeCancelRun(env, 'user-1', { repo: 'owner/alpha', run_id: '999999' });
  assert.equal(terminal.ok, false);
  assert.equal(foreign.ok, false);
  assert.equal(unknown.ok, false);
  assert.equal(calls.length, 0);
});
test('RUN-LIFECYCLE-07: cancel endpoint is authenticated and does not report cancellation before GitHub confirms it', () => {
  assert.match(worker, /path === "\/api\/code\/cancel" && request\.method === "POST"/);
  assert.match(worker, /confirmed_cancelled: false/);
});

test('RUN-LIFECYCLE-08: workbench exposes remote cancel and persisted phase history', () => {
  const detail = frontend.slice(frontend.indexOf('function renderRunnerRecordDetail'), frontend.indexOf('async function loadRunHistory'));
  assert.match(detail, /取消远端任务/);
  assert.match(detail, /\/api\/code\/cancel/);
  assert.match(detail, /阶段历史/);
});

test('RUN-LIFECYCLE-14: single failed verify and Pages runs expose explicitly confirmed retry actions', () => {
  const detail = frontend.slice(frontend.indexOf('function renderRunnerRecordDetail'), frontend.indexOf('async function loadRunHistory'));
  assert.match(detail, /kind !== "both" && \["deploy", "verify"\]\.includes\(kind\)/);
  assert.match(detail, /record\.status === "completed" && retryableConclusion/);
  assert.match(detail, /重试失败的 Pages 部署任务/);
  assert.match(detail, /重试失败的验证任务/);
  assert.match(detail, /payload\.confirm_production = true/);
  assert.match(detail, /payload\.confirm_command = true/);
  assert.match(detail, /\/api\/code\/retry/);
  assert.match(detail, /重新运行失败的 Pages 部署任务会再次触发生产部署/);
  assert.match(detail, /重新运行失败的验证任务会再次执行项目命令/);
  assert.match(detail, /\^\[0-9\]\+\$/);
});

test('RUN-LIFECYCLE-09: equal-length replacement history cannot erase previously persisted phase events', async () => {
  const f = loadRunFunctions(), env = makeEnv();
  const first = run('owner/alpha', 'feature/alpha', {
    phase: 'modifying', status: 'in_progress', conclusion: null, state: 'running',
    phase_history: [
      { phase: 'queued', at: '2026-11-30T10:00:00.000Z' },
      { phase: 'modifying', at: '2026-11-30T10:01:00.000Z' }
    ]
  });
  await f.codePersistRun(env, 'user-1', first);
  const replacement = run('owner/alpha', 'feature/alpha', {
    phase: 'repairing', status: 'repairing', conclusion: null, state: 'repairing',
    phase_history: [
      { phase: 'queued', at: '2026-11-30T10:00:00.000Z' },
      { phase: 'repairing', at: '2026-11-30T10:02:00.000Z' }
    ]
  });
  await f.codePersistRun(env, 'user-1', replacement);
  assert.deepEqual(Array.from(replacement.phase_history, x => x.phase), ['queued', 'modifying', 'repairing']);
});

test('RUN-LIFECYCLE-11: selected history refresh reads the remote Actions result and persists cancellation', async () => {
  const calls = [];
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    if (url.endsWith('/actions/runs/812345')) return { ok: true, status: 200, data: {
      status: 'completed', conclusion: 'cancelled', html_url: 'https://github.com/owner/alpha/actions/runs/812345',
      head_sha: 'd'.repeat(40), updated_at: '2026-11-30T12:00:00.000Z'
    }};
    throw new Error('unexpected GitHub request: ' + url);
  });
  const env = makeEnv();
  await f.codePersistRun(env, 'user-1', run('owner/alpha', 'feature/alpha', {
    run_id: '812345', status: 'in_progress', state: 'running', conclusion: null, phase: 'testing',
    phase_history: [{ phase: 'queued', at: '2026-11-30T11:00:00.000Z' }, { phase: 'testing', at: '2026-11-30T11:01:00.000Z' }]
  }));
  const refreshed = await f.codeRefreshRun(env, 'user-1', { repo: 'owner/alpha', run_id: '812345' });
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.status, 'completed');
  assert.equal(refreshed.conclusion, 'cancelled');
  assert.equal(refreshed.phase, 'cancelled');
  assert.deepEqual(Array.from(refreshed.phase_history, item => item.phase), ['queued', 'testing', 'cancelled']);
  assert.ok(calls.some(call => call.url.endsWith('/actions/runs/812345')));
  const saved = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345');
  assert.equal(saved.conclusion, 'cancelled');
  assert.equal(saved.phase, 'cancelled');
});
test('RUN-LIFECYCLE-10: parallel cancellation persists to the both key and refreshes as cancelled', async () => {
  const calls = [];
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    if (options && options.method === 'POST') return { ok: true, status: 202 };
    if (url.endsWith('/actions/runs/812345')) {
      return { ok: true, status: 200, data: { status: 'completed', conclusion: 'cancelled', html_url: 'https://github.com/owner/alpha/actions/runs/812345' } };
    }
    throw new Error('unexpected GitHub request: ' + url);
  });
  const env = makeEnv();
  const record = run('owner/alpha', 'feature/alpha', {
    request_id: 'both-task-1', run_id: 'both-task-1', task_id: 'both-task-1',
    kind: 'both', status: 'in_progress', conclusion: null, state: 'running',
    runs: [{ kind: 'deploy', workflow: 'deploy-project.yml', run_id: '812345', status: 'in_progress', conclusion: null }]
  });
  await f.codePersistRun(env, 'user-1', record);
  await env.KV.put('code:verify:user-1:both', JSON.stringify(record));
  const requested = await f.codeCancelRun(env, 'user-1', { repo: 'owner/alpha', run_id: 'both-task-1' });
  assert.equal(requested.ok, true);
  const cancelState = await env.KV.get('code:verify:user-1:both', 'json');
  assert.ok(cancelState.cancel_requested_at);
  assert.equal(cancelState.status, 'cancelling');
  const refreshed = await f.codeBothStatus(env, 'user-1');
  assert.equal(refreshed.state, 'cancelled');
  assert.equal(refreshed.status, 'completed');
  assert.equal(refreshed.conclusion, 'cancelled');
  assert.equal(refreshed.phase, 'cancelled');
  assert.ok(f.runnerCalls.some(args => args[2] === 'release'));
  assert.equal(calls.filter(x => x.method === 'POST').length, 1);
});



test('RUN-LIFECYCLE-13: externally cancelled parallel child is never classified as overall success', async () => {
  const mock = async url => {
    if (url.endsWith('/actions/runs/812345')) return { ok: true, status: 200, data: { status: 'completed', conclusion: 'success' } };
    if (url.endsWith('/actions/runs/812346')) return { ok: true, status: 200, data: { status: 'completed', conclusion: 'cancelled' } };
    throw new Error('unexpected GitHub request: ' + url);
  };
  const makeParallel = () => run('owner/alpha', 'main', {
    request_id: 'both-external-cancel-1', run_id: 'both-external-cancel-1', task_id: 'both-external-cancel-1',
    kind: 'both', status: 'in_progress', conclusion: null, state: 'running',
    runs: [
      { kind: 'deploy', workflow: 'deploy-project.yml', run_id: '812345', status: 'in_progress', conclusion: null },
      { kind: 'worker', workflow: 'deploy-worker.yml', run_id: '812346', status: 'in_progress', conclusion: null }
    ]
  });

  const statusEnv = makeEnv();
  const statusFns = loadRunFunctions(mock);
  const statusRecord = makeParallel();
  await statusEnv.KV.put('code:verify:user-1:both', JSON.stringify(statusRecord));
  const polled = await statusFns.codeBothStatus(statusEnv, 'user-1');
  assert.equal(polled.state, 'cancelled');
  assert.equal(polled.status, 'completed');
  assert.equal(polled.conclusion, 'cancelled');
  assert.ok(statusFns.runnerCalls.some(args => args[2] === 'release'));

  const refreshEnv = makeEnv();
  const refreshFns = loadRunFunctions(mock);
  const refreshRecord = makeParallel();
  await refreshFns.codePersistRun(refreshEnv, 'user-1', refreshRecord);
  await refreshEnv.KV.put('code:verify:user-1:both', JSON.stringify(refreshRecord));
  const refreshed = await refreshFns.codeRefreshRun(refreshEnv, 'user-1', {
    repo: 'owner/alpha', run_id: 'both-external-cancel-1'
  });
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.state, 'cancelled');
  assert.equal(refreshed.status, 'completed');
  assert.equal(refreshed.conclusion, 'cancelled');
  assert.equal(refreshed.phase, 'cancelled');

  assert.ok(worker.includes('const cancelled = runs.some((r) => r.conclusion === "cancelled");'));
  assert.ok(worker.includes('const cancelled = record.runs.some(run => run.conclusion === "cancelled");'));

  const mixedEnv = makeEnv();
  const mixedFns = loadRunFunctions(async url => {
    if (url.endsWith('/actions/runs/812345')) return { ok: true, status: 200, data: { status: 'completed', conclusion: 'failure' } };
    if (url.endsWith('/actions/runs/812345/jobs?per_page=20')) return { ok: true, status: 200, data: { jobs: [] } };
    if (url.endsWith('/actions/runs/812346')) return { ok: true, status: 200, data: { status: 'completed', conclusion: 'cancelled' } };
    throw new Error('unexpected GitHub request: ' + url);
  });
  await mixedEnv.KV.put('code:verify:user-1:both', JSON.stringify(makeParallel()));
  const mixed = await mixedFns.codeBothStatus(mixedEnv, 'user-1');
  assert.equal(mixed.state, 'failure');
  assert.equal(mixed.conclusion, 'failure');
  assert.ok(worker.includes('record.state = running ? "running" : failed ? "failure" : cancelled ? "cancelled" : "success";'));
});

test('RUN-LIFECYCLE-12: parallel retry reruns only the failed child and preserves its successful sibling', async () => {
  const calls = [];
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    return { ok: true, status: 201 };
  });
  const env = makeEnv();
  const record = run('owner/alpha', 'main', {
    request_id: 'both-retry-1', run_id: 'both-retry-1', task_id: 'both-retry-1',
    kind: 'both', status: 'completed', conclusion: 'failure', state: 'failure',
    runs: [
      { kind: 'deploy', workflow: 'deploy-project.yml', run_id: '812345', status: 'completed', conclusion: 'success', state: 'success' },
      { kind: 'worker', workflow: 'deploy-worker.yml', run_id: '812346', status: 'completed', conclusion: 'failure', state: 'failure', error_lines: ['worker failed'] }
    ]
  });
  await f.codePersistRun(env, 'user-1', record);
  await env.KV.put('code:verify:user-1:both', JSON.stringify(record));
  const result = await f.codeRetryRun(env, 'user-1', {
    kind: 'both', target_kind: 'worker', run_id: 'both-retry-1', confirm_production: true
  });
  assert.equal(result.ok, true);
  assert.equal(result.retried_kind, 'worker');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /actions\/runs\/812346\/rerun-failed-jobs$/);
  assert.equal(calls[0].method, 'POST');
  const saved = await env.KV.get('code:verify:user-1:both', 'json');
  assert.equal(saved.runs.find(x => x.kind === 'deploy').conclusion, 'success');
  assert.equal(saved.runs.find(x => x.kind === 'deploy').run_id, '812345');
  assert.equal(saved.runs.find(x => x.kind === 'worker').status, 'queued');
  assert.equal(saved.runs.find(x => x.kind === 'worker').conclusion, null);
  assert.equal(saved.runs.find(x => x.kind === 'worker').run_id, '812346');
});
test('RUN-LIFECYCLE-15: single verify retry requires command confirmation and reruns the same failed Actions run', async () => {
  const calls = [];
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    return { ok: true, status: 201 };
  });
  const env = makeEnv();
  const record = run('owner/alpha', 'feature/alpha', {
    kind: 'verify', workflow: 'verify-project.yml', status: 'completed',
    conclusion: 'failure', state: 'failure', retry_count: 0
  });
  await f.codePersistRun(env, 'user-1', record);
  await env.KV.put('code:verify:user-1', JSON.stringify(record));
  const denied = await f.codeRetryRun(env, 'user-1', { kind: 'verify', run_id: '812345' });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 409);
  assert.equal(calls.length, 0);
  const retried = await f.codeRetryRun(env, 'user-1', { kind: 'verify', run_id: '812345', confirm_command: true });
  assert.equal(retried.ok, true);
  assert.equal(retried.status, 'queued');
  assert.equal(retried.phase, 'testing');
  assert.equal(retried.retry_count, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].url.endsWith("/actions/runs/812345/rerun-failed-jobs"));
  const saved = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345');
  assert.equal(saved.status, 'queued');
  assert.equal(saved.phase, 'testing');
});

test('RUN-LIFECYCLE-16: single Pages retry requires production confirmation and reruns only the failed Actions run', async () => {
  const calls = [];
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    return { ok: true, status: 201 };
  });
  const env = makeEnv();
  const record = run('owner/alpha', 'main', {
    kind: 'deploy', workflow: 'deploy-project.yml', status: 'completed',
    conclusion: 'timed_out', state: 'failure', retry_count: 2
  });
  await f.codePersistRun(env, 'user-1', record);
  await env.KV.put('code:verify:user-1:deploy', JSON.stringify(record));
  const denied = await f.codeRetryRun(env, 'user-1', { kind: 'deploy', run_id: '812345' });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 409);
  assert.equal(calls.length, 0);
  const retried = await f.codeRetryRun(env, 'user-1', { kind: 'deploy', run_id: '812345', confirm_production: true });
  assert.equal(retried.ok, true);
  assert.equal(retried.status, 'queued');
  assert.equal(retried.phase, 'modifying');
  assert.equal(retried.retry_count, 3);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.ok(calls[0].url.endsWith("/actions/runs/812345/rerun-failed-jobs"));
  const saved = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345');
  assert.equal(saved.status, 'queued');
  assert.equal(saved.phase, 'modifying');
});

test('RUN-LIFECYCLE-18: concurrent duplicate single-workflow retries dispatch only once', async () => {
  const calls = [];
  const active = new Set();
  const lock = async (_env, _user, action, payload) => {
    if (action === 'claim') {
      if (active.size) return { ok: false, msg: '已有任务占用运行锁' };
      active.add(payload.request_id);
      return { ok: true };
    }
    if (action === 'release') {
      active.delete(payload.request_id);
      return { ok: true };
    }
    return { ok: true };
  };
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    await Promise.resolve();
    return { ok: true, status: 201 };
  }, lock);
  const env = makeEnv();
  const record = run('owner/alpha', 'feature/alpha', {
    kind: 'verify', workflow: 'verify-project.yml', status: 'completed',
    conclusion: 'failure', state: 'failure', retry_count: 0
  });
  await f.codePersistRun(env, 'user-1', record);
  await env.KV.put('code:verify:user-1', JSON.stringify(record));

  const requests = await Promise.all([
    f.codeRetryRun(env, 'user-1', { kind: 'verify', run_id: '812345', confirm_command: true }),
    f.codeRetryRun(env, 'user-1', { kind: 'verify', run_id: '812345', confirm_command: true })
  ]);
  assert.equal(requests.filter(result => result.ok).length, 1);
  assert.equal(requests.filter(result => !result.ok && result.status === 409).length, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  const saved = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345');
  assert.equal(saved.status, 'queued');
  assert.equal(saved.retry_count, 1);
  assert.equal(active.size, 0);
});

test('RUN-LIFECYCLE-19: failed single-workflow retry releases its shared lock for a safe later attempt', async () => {
  const lockActions = [];
  const lock = async (_env, _user, action, payload) => {
    lockActions.push({ action, request_id: payload.request_id });
    return { ok: true };
  };
  const f = loadRunFunctions(async () => ({ ok: false, status: 503, msg: 'rate limited' }), lock);
  const env = makeEnv();
  const record = run('owner/alpha', 'feature/alpha', {
    kind: 'verify', workflow: 'verify-project.yml', status: 'completed',
    conclusion: 'failure', state: 'failure', retry_count: 0
  });
  await f.codePersistRun(env, 'user-1', record);
  await env.KV.put('code:verify:user-1', JSON.stringify(record));
  const result = await f.codeRetryRun(env, 'user-1', {
    kind: 'verify', run_id: '812345', confirm_command: true
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.deepEqual(lockActions.map(item => item.action), ['claim', 'release']);
  assert.equal(lockActions[0].request_id, lockActions[1].request_id);
  const saved = await f.codeRunLogs(env, 'user-1', 'owner/alpha', '812345');
  assert.equal(saved.status, 'completed');
  assert.equal(saved.retry_count, 0);
});

test('RUN-LIFECYCLE-17: task detail derives a readable current phase label from the authoritative phase', () => {
  const detail = frontend.slice(frontend.indexOf('function renderRunnerRecordDetail'), frontend.indexOf('async function loadRunHistory'));
  assert.match(detail, /const phase=String\(record\.phase\|\|""\)\.toLowerCase\(\)/);
  assert.match(detail, /analysis:"正在分析"/);
  assert.match(detail, /modifying:"正在修改"/);
  assert.match(detail, /testing:"正在测试"/);
  assert.match(detail, /repairing:"正在修复"/);
  assert.match(detail, /queued:"等待执行"/);
  assert.match(detail, /completed:"已完成"/);
  assert.match(detail, /failed:"失败"/);
  assert.match(detail, /cancelled:"已取消"/);
  assert.match(detail, /"当前阶段："\+phaseLabel/);
});


test('RUN-LIFECYCLE-20: parallel child retry uses an exclusive operation lock and prevents concurrent duplicate reruns', async () => {
  const calls = [];
  const lockActions = [];
  let active = null;
  const lock = async (_env, _user, action, payload) => {
    lockActions.push({ action, request_id: payload.request_id });
    if (action === 'claim') {
      if (active && active !== payload.request_id) return { ok: false, msg: 'busy' };
      active = payload.request_id;
      return { ok: true };
    }
    if (action === 'release' && active === payload.request_id) active = null;
    return { ok: true };
  };
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    return { ok: true, status: 201 };
  }, lock);
  const env = makeEnv();
  const record = run('owner/alpha', 'main', {
    request_id: 'both-retry-concurrent', run_id: 'both-retry-concurrent',
    kind: 'both', status: 'completed', conclusion: 'failure', state: 'failure',
    runs: [
      { kind: 'deploy', run_id: '812345', status: 'completed', conclusion: 'success', state: 'success' },
      { kind: 'worker', run_id: '812346', status: 'completed', conclusion: 'failure', state: 'failure' }
    ]
  });
  await env.KV.put('code:verify:user-1:both', JSON.stringify(record));
  const results = await Promise.all([
    f.codeRetryRun(env, 'user-1', { kind: 'both', target_kind: 'worker', run_id: 'both-retry-concurrent', confirm_production: true }),
    f.codeRetryRun(env, 'user-1', { kind: 'both', target_kind: 'worker', run_id: 'both-retry-concurrent', confirm_production: true })
  ]);
  assert.equal(results.filter(item => item.ok).length, 1);
  assert.equal(results.filter(item => !item.ok && item.status === 409).length, 1);
  assert.equal(calls.filter(item => item.method === 'POST').length, 1);
  const claim = lockActions.find(item => item.action === 'claim');
  const release = lockActions.find(item => item.action === 'release');
  assert.ok(claim && release);
  assert.equal(claim.request_id, release.request_id);
  assert.notEqual(claim.request_id, 'both-retry-concurrent');
  assert.equal(active, null);
});

test('RUN-LIFECYCLE-21: parallel retry releases its operation lock when persistence throws after GitHub accepts', async () => {
  const lockActions = [];
  const lock = async (_env, _user, action, payload) => {
    lockActions.push({ action, request_id: payload.request_id });
    return { ok: true };
  };
  const f = loadRunFunctions(async () => ({ ok: true, status: 201 }), lock);
  const env = makeEnv();
  const record = run('owner/alpha', 'main', {
    request_id: 'both-retry-persist-failure', run_id: 'both-retry-persist-failure',
    kind: 'both', status: 'completed', conclusion: 'failure', state: 'failure',
    runs: [
      { kind: 'deploy', run_id: '812345', status: 'completed', conclusion: 'success', state: 'success' },
      { kind: 'worker', run_id: '812346', status: 'completed', conclusion: 'failure', state: 'failure' }
    ]
  });
  await env.KV.put('code:verify:user-1:both', JSON.stringify(record));
  const originalPut = env.KV.put.bind(env.KV);
  env.KV.put = async (key, value, options) => {
    if (key === 'code:verify:user-1:both') throw new Error('simulated persistence failure');
    return originalPut(key, value, options);
  };
  await assert.rejects(
    f.codeRetryRun(env, 'user-1', { kind: 'both', target_kind: 'worker', run_id: 'both-retry-persist-failure', confirm_production: true }),
    /simulated persistence failure/
  );
  assert.deepEqual(lockActions.map(item => item.action), ['claim', 'release']);
  assert.equal(lockActions[0].request_id, lockActions[1].request_id);
});


test('RUN-LIFECYCLE-22: concurrent cancellation requests are serialized and send only one GitHub cancel POST', async () => {
  const calls = [];
  const lockActions = [];
  let active = null;
  const lock = async (_env, _user, action, payload) => {
    lockActions.push({ action, request_id: payload.request_id, lock_scope: payload.lock_scope });
    if (action === 'claim') {
      if (active && active !== payload.request_id) return { ok: false, msg: 'cancel already processing' };
      active = payload.request_id;
      return { ok: true };
    }
    if (action === 'release' && active === payload.request_id) active = null;
    return { ok: true };
  };
  const f = loadRunFunctions(async (url, options) => {
    calls.push({ url, method: options && options.method || 'GET' });
    return { ok: true, status: 202 };
  }, lock);
  const env = makeEnv();
  await f.codePersistRun(env, 'user-1', run('owner/alpha', 'feature/alpha', {
    status: 'in_progress', conclusion: null, state: 'running'
  }));
  const results = await Promise.all([
    f.codeCancelRun(env, 'user-1', { repo: 'owner/alpha', run_id: '812345' }),
    f.codeCancelRun(env, 'user-1', { repo: 'owner/alpha', run_id: '812345' })
  ]);
  assert.equal(results.filter(item => item.ok).length, 1);
  assert.equal(results.filter(item => !item.ok && item.status === 409).length, 1);
  assert.equal(calls.filter(item => item.method === 'POST').length, 1);
  assert.equal(lockActions.filter(item => item.action === 'claim').length, 2);
  assert.equal(lockActions.filter(item => item.action === 'release').length, 1);
  assert.equal(lockActions.find(item => item.action === 'claim').lock_scope, '__cancel__:owner/alpha:812345');
  assert.equal(active, null);
});


test('RUN-ISOLATION-11: unchanged /api/code/both polling does not write KV repeatedly', async () => {
  const response = { ok: true, status: 200, data: { status: 'in_progress', conclusion: null, html_url: 'https://github.com/run/812345', head_sha: 'a'.repeat(40) } };
  const f = loadRunFunctions(async () => response), env = makeEnv();
  await env.KV.put('code:verify:user-1:both', JSON.stringify({
    request_id: 'task-alpha', task_id: 'task-alpha', repo: 'owner/alpha', ref: 'feature/alpha',
    kind: 'both', status: 'in_progress', state: 'running', conclusion: null,
    runs: [{ kind: 'worker', workflow: 'deploy-worker.yml', run_id: '812345', status: 'in_progress', conclusion: null, run_url: response.data.html_url, head_sha: response.data.head_sha }]
  }));
  const afterSeed = env.writeCount;
  await f.codeBothStatus(env, 'user-1');
  const afterFirstRefresh = env.writeCount;
  await f.codeBothStatus(env, 'user-1');
  assert.equal(afterFirstRefresh, afterSeed + 3, 'first status snapshot persists the changed status and run history records');
  assert.equal(env.writeCount, afterFirstRefresh, 'identical follow-up poll performs no KV writes');
});

test('RUN-ISOLATION-12: task history links Actions run IDs and the exact log key without request-id substitution', async () => {
  const api = loadRunFunctions(), env = makeEnv();
  const taskId = 'task-8d51c3f4-4e19-4a27-8e12-3f4f9c9c2210';
  const item = run('owner/alpha', 'feature/task-link', {
    request_id: 'verify-request-001', task_id: taskId, run_id: '812345',
    run_url: 'https://github.com/owner/alpha/actions/runs/812345',
    log_key: api.codeRunLogKey('812345', 'user-1', 'owner/alpha')
  });
  await api.codePersistRun(env, 'user-1', item);
  const task = env.data.get(api.codeTaskKey('user-1', 'owner/alpha', taskId));
  assert.ok(task);
  const parsed = JSON.parse(task);
  assert.equal(parsed.task_id, taskId);
  assert.equal(parsed.runs[0].request_id, 'verify-request-001');
  assert.equal(parsed.runs[0].run_id, '812345');
  assert.equal(parsed.runs[0].log_key, item.log_key);
  assert.equal(parsed.runs[0].run_url, item.run_url);
});
