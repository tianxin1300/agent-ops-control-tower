'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function loadSearch(stubs = {}) {
  const start = worker.indexOf('async function rpReadLimitedText(');
  const end = worker.indexOf('async function codeProject(', start);
  assert.ok(start >= 0 && end > start, 'private search helpers must exist');
  const values = new Map(), writes = [];
  let globalFetchCalls = 0, egressFetchCalls = 0;
  const sandbox = {
    URL, Date, String, Number, Math, JSON, Promise, Set, Map, TextDecoder,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeRepoOk: stubs.codeRepoOk || (() => true),
    runConnectors: stubs.runConnectors || (async () => ({ results: [{ id: 'searchpool', name: 'Search Pool', items: [{ title: 'Source title', url: 'https://source.example.com/article', extra: 'snippet', src: 'Tavily', published_at: '2026-11-30T10:00:00Z' }] }] })),
    rpPrivate: stubs.rpPrivate || (host => String(host).includes('localhost') || String(host).includes('127.0.0.1')),
    rpHtml: stubs.rpHtml || (raw => ({ title: 'Source title', desc: '', body: String(raw) })),
    T: () => undefined,
    rand: () => 'abc123',
    fetch: stubs.fetch || (async () => { globalFetchCalls++; throw new Error('global fetch must not be used for arbitrary source URLs'); }),
    env: { TENANT_CONTEXT_PROVIDER: { resolveTenantContext: async userId => ({ tenantId: "tenant-1", userId }) }, TENANT_POLICY_PROVIDER: { getTenantPolicy: async tenantId => tenantId === "tenant-1" ? { allowedDomains: ["example.com"] } : null }, EGRESS: stubs.noEgress ? undefined : { resolve: async () => ["93.184.216.34"], fetch: async (...args) => {
      egressFetchCalls++;
      if (stubs.egressFetch) return stubs.egressFetch(...args);
      const bytes = new TextEncoder().encode('Original source text. '.repeat(12));
      return { ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'text/plain' : null }, body: new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } }) };
    } }, KV: {
      async put(key, value, options) { values.set(key, JSON.parse(value)); writes.push({ key, value: JSON.parse(value), options }); },
      async get(key) { return values.get(key) || null; }
    } }
  };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.api = { codeSearchEvidenceKey, codeSearchUsageKey, codeSearchReadSource, codeSearchEvidence, codeSearchRecordUsage };', sandbox);
  return { api: sandbox.api, env: sandbox.env, values, writes, globalFetchCalls: () => globalFetchCalls, egressFetchCalls: () => egressFetchCalls };
}

test('SEARCH-CODE-01: Code Mode search uses only the existing Search Pool and persists evidence in user/repo/task-scoped KV', async () => {
  const calls = [];
  const loaded = loadSearch({ runConnectors: async (ids, query) => { calls.push({ ids, query }); return { results: [{ id: 'searchpool', name: 'Search Pool', items: [{ title: 'Source title', url: 'https://source.example.com/article', src: 'Tavily', published_at: '2026-11-30T10:00:00Z' }] }] }; } });
  const result = await loaded.api.codeSearchEvidence(loaded.env, 'user-1', 'owner/repo', 'task-12345678', 'external fact');
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ ids: ['searchpool'], query: 'external fact' }]);
  assert.equal(loaded.writes.length, 1);
  assert.ok(loaded.writes[0].key.startsWith('code:web-search:evidence:user-1:'));
  assert.ok(loaded.writes[0].key.includes('owner/repo:task-12345678:ws-'));
  assert.equal(loaded.writes[0].options.expirationTtl, 2592000);
  assert.equal(loaded.writes[0].value.status, 'ok');
  assert.equal(loaded.egressFetchCalls(), 1);
  assert.equal(loaded.globalFetchCalls(), 0);
  assert.match(loaded.writes[0].value.items[0].original_text, /Original source text/);
});

test('SEARCH-CODE-02: search evidence rejects private redirect targets and does not follow them', async () => {
  const calls = [];
  const loaded = loadSearch({ egressFetch: async (url, options) => { calls.push({ url: String(url), redirect: options.redirect }); return { ok: false, status: 302, headers: { get: () => 'http://127.0.0.1/admin' }, async text() { return ''; } }; } });
  const result = await loaded.api.codeSearchReadSource('https://source.example.com/redirect', loaded.env, { tenantId: 'tenant-1', userId: 'user-1', allowedDomains: ['example.com'] });
  assert.equal(result, null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].redirect, 'manual');
  assert.equal(loaded.egressFetchCalls(), 1);
  assert.equal(loaded.globalFetchCalls(), 0);
});

test('SEARCH-CODE-03: search usage audit requires a cited source URL and stays private', async () => {
  const loaded = loadSearch();
  const evidence = { evidence_id: 'ws-one', items: [{ id: 'r01', title: 'Source title', url: 'https://source.example.com/article', time: '2026-11-30T10:00:00Z' }] };
  const rejected = await loaded.api.codeSearchRecordUsage(loaded.env, 'user-1', 'owner/repo', 'task-12345678', [evidence], 'No citation');
  assert.equal(rejected.ok, false);
  const accepted = await loaded.api.codeSearchRecordUsage(loaded.env, 'user-1', 'owner/repo', 'task-12345678', [evidence], 'This uses https://source.example.com/article');
  assert.equal(accepted.ok, true);
  assert.match(accepted.citations, /Source title/);
  assert.equal(loaded.writes.length, 2);
  assert.ok(loaded.writes.every(x => x.key.startsWith('code:web-search:usage:user-1:')));
});

test('SEARCH-CODE-04: Code Mode search is bounded to two calls and audits citations before creating a preview', () => {
  const start = worker.indexOf('async function codeProject('), end = worker.indexOf('\nasync function codeConfirm(', start);
  assert.ok(start >= 0 && end > start);
  const source = worker.slice(start, end);
  assert.match(source, /NEED_SEARCH/);
  assert.match(source, /searchCount >= 2/);
  assert.match(source, /codeSearchEvidence\(env, user, scopeRepo, taskId, query\)/);
  assert.match(source, /codeSearchRecordUsage\(env, user, scopeRepo, taskId, searchEntries, last \|\| ""\)/);
});


test('SEARCH-CODE-05: search evidence fails closed and records the reason when Gateway egress is not configured', async () => {
  let connectorCalls = 0;
  const loaded = loadSearch({
    noEgress: true,
    runConnectors: async () => { connectorCalls++; return { results: [] }; },
    fetch: async () => { throw new Error('global fetch must never be reached'); }
  });
  const result = await loaded.api.codeSearchEvidence(loaded.env, 'user-1', 'owner/repo', 'task-12345678', 'external fact');
  assert.equal(result.ok, false);
  assert.match(result.error, /EGRESS 未配置/);
  assert.equal(connectorCalls, 0);
  assert.equal(loaded.globalFetchCalls(), 0);
  assert.equal(loaded.writes.length, 1);
  assert.equal(loaded.writes[0].value.status, 'failed');
});
