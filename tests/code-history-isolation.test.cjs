'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'studio.js'), 'utf8');

function harness() {
  const allowStart = worker.indexOf('const codeRepoList =');
  const allowEnd = worker.indexOf('const CODE_VERIFY_WORKFLOW', allowStart);
  const historyStart = worker.indexOf('const codeHistoryKey =');
  const historyEnd = worker.indexOf('const codeWorkbenchBranchKey', historyStart);
  assert.ok(allowStart >= 0 && allowEnd > allowStart);
  assert.ok(historyStart >= 0 && historyEnd > historyStart);
  const sandbox = { String, Set, Map, JSON, Array };
  vm.runInNewContext(worker.slice(allowStart, allowEnd) + worker.slice(historyStart, historyEnd) +
    '\nglobalThis.api = { codeHistoryKey, codeHistoryLoad, codeHistorySave };', sandbox);
  return sandbox.api;
}

function kvHarness(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async get(key) { return data.has(key) ? data.get(key) : null; },
    async put(key, value) { data.set(key, JSON.parse(value)); }
  };
}

test('P2-HISTORY-001: history keys are isolated by user and normalized repository', () => {
  const api = harness();
  assert.equal(api.codeHistoryKey('user-1', 'Owner/Alpha'), 'code:history:user-1:owner/alpha');
  assert.notEqual(api.codeHistoryKey('user-1', 'owner/alpha'), api.codeHistoryKey('user-1', 'owner/beta'));
  assert.notEqual(api.codeHistoryKey('user-1', 'owner/alpha'), api.codeHistoryKey('user-2', 'owner/alpha'));
});

test('P2-HISTORY-002: saving history for one project never writes another project record', async () => {
  const api = harness(), kv = kvHarness();
  const env = { KV: kv, CODE_REPOS: 'owner/alpha,owner/beta' };
  await api.codeHistorySave(env, 'user-1', 'owner/alpha', [
    { id: 'a1', repo: 'owner/alpha', commit_sha: 'a'.repeat(40) },
    { id: 'b1', repo: 'owner/beta', commit_sha: 'b'.repeat(40) }
  ]);
  assert.deepEqual(kv.data.get(api.codeHistoryKey('user-1', 'owner/alpha')).map(x => x.id), ['a1']);
  assert.equal(kv.data.has(api.codeHistoryKey('user-1', 'owner/beta')), false);
});

test('P2-HISTORY-003: legacy history is migrated only after filtering to the selected repository', async () => {
  const api = harness();
  const legacy = [
    { id: 'a1', repo: 'owner/alpha', commit_sha: 'a'.repeat(40) },
    { id: 'b1', repo: 'owner/beta', commit_sha: 'b'.repeat(40) }
  ];
  const kv = kvHarness({ 'code:history:user-1': legacy });
  const env = { KV: kv, CODE_REPOS: 'owner/alpha,owner/beta' };
  const alpha = await api.codeHistoryLoad(env, 'user-1', 'owner/alpha');
  const beta = await api.codeHistoryLoad(env, 'user-1', 'owner/beta');
  assert.deepEqual(alpha.map(x => x.id), ['a1']);
  assert.deepEqual(beta.map(x => x.id), ['b1']);
  assert.deepEqual(kv.data.get(api.codeHistoryKey('user-1', 'owner/alpha')).map(x => x.id), ['a1']);
  assert.deepEqual(kv.data.get(api.codeHistoryKey('user-1', 'owner/beta')).map(x => x.id), ['b1']);
});

test('P2-HISTORY-004: history helpers remain user/repository scoped and the HTTP boundary enforces GitHub App selection', async () => {
  const api = harness(), kv = kvHarness();
  const env = { KV: kv, CODE_REPOS: 'legacy/ignored' };
  assert.equal((await api.codeHistoryLoad(env, 'user-1', 'owner/beta')).length, 0);
  await api.codeHistorySave(env, 'user-1', 'owner/beta', [{ id: 'b1', repo: 'owner/beta' }]);
  assert.equal(kv.data.get(api.codeHistoryKey('user-1', 'owner/beta'))[0].id, 'b1');
  const routeStart = worker.indexOf('if (path === "/api/code/history" && request.method === "GET")');
  const routeEnd = worker.indexOf('if (path === "/api/code/rollback"', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.match(route, /codeRepoReadAccess\(env, user, repo\)/);
  assert.ok(route.indexOf('codeRepoReadAccess') < route.indexOf('codeHistoryLoad'));
});

test('P2-HISTORY-005: history and rollback frontend requests carry the selected repository', () => {
  assert.match(frontend, /\/api\/code\/history\?repo=" \+ encodeURIComponent\(state\.project\)/);
  assert.match(frontend, /body: JSON\.stringify\(\{ id: h\.id, repo: String\(h\.repo \|\| state\.project\) \}\)/);
  assert.match(worker, /url\.searchParams\.get\("repo"\)/);
  assert.match(worker, /codeHistoryLoad\(env, user, repo\)/);
});

test('P2-HISTORY-006: legacy three-argument history writer infers repo from the scoped record', async () => {
  const api = harness(), kv = kvHarness();
  const env = { KV: kv, CODE_REPOS: 'owner/alpha,owner/beta' };
  await api.codeHistorySave(env, 'user-1', [{ id: 'a1', repo: 'owner/alpha', commit_sha: 'a'.repeat(40) }]);
  assert.deepEqual(kv.data.get(api.codeHistoryKey('user-1', 'owner/alpha')).map(x => x.id), ['a1']);
  assert.equal(kv.data.has(api.codeHistoryKey('user-1', 'owner/beta')), false);
});
test('P2-HISTORY-007: operational discard audits cannot evict rollback-capable commit history', async () => {
  const api = harness(), kv = kvHarness();
  const env = { KV: kv, CODE_REPOS: 'owner/alpha' };
  const commit = {
    id: 'merge-keep', kind: 'commit', repo: 'owner/alpha',
    commit_sha: 'c'.repeat(40), previous_sha: 'p'.repeat(40), at: '2026-11-30T00:00:00.000Z'
  };
  await api.codeHistorySave(env, 'user-1', 'owner/alpha', [commit]);
  for (let i = 1; i <= 25; i++) {
    const rows = await api.codeHistoryLoad(env, 'user-1', 'owner/alpha');
    await api.codeHistorySave(env, 'user-1', 'owner/alpha', [
      { id: 'discard-' + i, kind: 'workbench_discard', repo: 'owner/alpha', at: '2026-11-30T00:00:' + String(i).padStart(2, '0') + '.000Z' },
      ...rows
    ]);
  }
  const history = await api.codeHistoryLoad(env, 'user-1', 'owner/alpha');
  assert.ok(history.some(row => row.id === 'merge-keep' && row.previous_sha === 'p'.repeat(40)));
  assert.equal(history.filter(row => row.kind === 'workbench_discard').length, 20);
  assert.equal(history.filter(row => row.kind === 'commit').length, 1);
});
