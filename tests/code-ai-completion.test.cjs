'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const start = worker.indexOf('async function codeCompleteSuggestion(');
const end = worker.indexOf('const codePreferencesKey =', start);
assert.ok(start >= 0 && end > start, 'AI completion handler exists');
function load(overrides = {}) {
  const calls = { model: [], writes: 0 };
  const sandbox = {
    String, Number, Math, JSON, RegExp, Array, Object,
    codeRepoOk: (env, repo) => String(env.CODE_REPOS || '').split(',').map(x => x.trim().toLowerCase()).includes(String(repo || '').trim().toLowerCase()),
    codeRepoReadAccess: async (env, user, repo) => String(env.CODE_REPOS || '').split(',').map(x => x.trim().toLowerCase()).includes(String(repo || '').trim().toLowerCase()) ? { ok: true } : { ok: false, status: 403 },
    codePathProtected: p => /(^|\/)(?:\.env|secrets?|private|certs?)(?:\/|$)|(?:\.pem|\.key)$/i.test(p),
    codeWorkbenchBranchCurrent: async (_env, user, repo) => overrides.current || { ok: true, active: true, branch: 'code/task-1', task_id: 'task-12345678', user, repo },
    codeTaskId: value => String(value || '').trim(),
    codeTaskLoad: async (_env, user, repo, taskId) => ({ owner_user: user, repo, task_id: taskId, task_manifest: { version: 1, objective: 'completion test', base_ref: 'main', allowed_paths: ['src/app.js'], expected_outputs: ['suggestion'], exit_checks: ['bounded'] }, checkpoint: { version: 1, branch: 'code/task-1', base_ref: 'main', base_sha: 'a'.repeat(40), files: {} } }),
    codeTaskManifestNormalize: value => value,
    codeWorkbenchPolicyEvaluate: () => ({ ok: true }),
    codeLLM: async (_env, messages, budget) => { calls.model.push({ messages, budget }); return overrides.model || { text: 'const nextValue = 42;', from: 'test-model' }; }
  };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.api = { codeCompleteSuggestion };', sandbox);
  return { api: sandbox.api, calls };
}
const request = (overrides = {}) => Object.assign({ repo: 'owner/app', path: 'src/app.js', ref: 'code/task-1', content: 'const oldValue = 1;\n', cursor: 20, selection_start: 20, selection_end: 20 }, overrides);
test('P2-COMPLETE-001: completion returns a bounded insertion suggestion with exact prefix, selection, and suffix context', async () => {
  const { api, calls } = load();
  const content = ['const beforeContext = 1;', 'selectedContextValue', 'const afterContext = 3;', ''].join(String.fromCharCode(10));
  const selectionStart = content.indexOf('selectedContextValue');
  const selectionEnd = selectionStart + 'selectedContextValue'.length;
  const result = await api.codeCompleteSuggestion(
    { CODE_REPOS: 'owner/app' },
    'user-a',
    request({ content, cursor: selectionEnd, selection_start: selectionStart, selection_end: selectionEnd })
  );
  assert.equal(result.ok, true); assert.equal(result.suggestion, 'const nextValue = 42;'); assert.equal(result.model, 'test-model');
  const prompt = calls.model[0].messages[1].content;
  assert.ok(prompt.includes('src/app.js'));
  assert.ok(prompt.includes('光标前文'));
  assert.ok(prompt.includes('光标后文'));
  assert.ok(prompt.includes('const beforeContext = 1;'));
  assert.ok(prompt.includes('selectedContextValue'));
  assert.ok(prompt.includes('const afterContext = 3;'));
  assert.equal(calls.model[0].budget, 25000);
});
test('P2-COMPLETE-002: completion denies repositories outside CODE_REPOS and never calls the model', async () => {
  const { api, calls } = load();
  const result = await api.codeCompleteSuggestion({ CODE_REPOS: 'owner/allowed' }, 'user-a', request());
  assert.equal(result.ok, false); assert.equal(result.status, 403); assert.equal(calls.model.length, 0);
});
test('P2-COMPLETE-003: completion refuses protected paths, main branch, and non-owned active branches', async () => {
  const { api } = load();
  assert.equal((await api.codeCompleteSuggestion({ CODE_REPOS: 'owner/app' }, 'u', request({ path: '.env' }))).status, 400);
  assert.equal((await api.codeCompleteSuggestion({ CODE_REPOS: 'owner/app' }, 'u', request({ ref: 'main' }))).status, 409);
  const foreign = load({ current: { ok: true, active: true, branch: 'code/other-task' } });
  assert.equal((await foreign.api.codeCompleteSuggestion({ CODE_REPOS: 'owner/app' }, 'u', request())).status, 409);
});
test('P2-COMPLETE-004: completion rejects invalid cursor, oversized file, and oversized selection', async () => {
  const { api, calls } = load();
  assert.equal((await api.codeCompleteSuggestion({ CODE_REPOS: 'owner/app' }, 'u', request({ cursor: 999 }))).status, 400);
  assert.equal((await api.codeCompleteSuggestion({ CODE_REPOS: 'owner/app' }, 'u', request({ content: 'x'.repeat(60001), cursor: 1 }))).status, 400);
  assert.equal((await api.codeCompleteSuggestion({ CODE_REPOS: 'owner/app' }, 'u', request({ selection_start: 0, selection_end: 5000 }))).status, 400);
  assert.equal(calls.model.length, 0);
});
test('P2-COMPLETE-005: empty model output fails without changing or writing any file', async () => {
  const { api, calls } = load({ model: { text: '', from: 'none' } });
  const result = await api.codeCompleteSuggestion({ CODE_REPOS: 'owner/app' }, 'u', request());
  assert.equal(result.ok, false); assert.equal(result.status, 502); assert.equal(calls.writes, 0);
});
test('P2-COMPLETE-006: API route requires login before invoking the completion model', () => {
  const routeStart = worker.indexOf('path === "/api/code/complete"');
  const routeEnd = worker.indexOf('path === "/api/code/preferences"', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.ok(route.indexOf('if (!user)') < route.indexOf('codeCompleteSuggestion'));
});
