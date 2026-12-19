'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function loadCrud() {
  const start = worker.indexOf('function codeProjectContextRedact(');
  const end = worker.indexOf('async function codeUpdateFile(', start);
  assert.ok(start >= 0 && end > start, 'project context and memory CRUD helpers exist');
  const sandbox = {
    CODE_PROJECT_CONTEXT_PATH: 'PROJECT_CONTEXT.md',
    codeRepoOk: (_env, repo) => repo === 'owner/app',
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').includes('..'),
    codePathProtected: value => /(^|\/)\.env(?:$|[.\/])/.test(String(value || '')),
    codeMemoryKey: (user, repo) => 'code:memory:' + user + ':' + repo,
    Date, Math, String, Number, Object, Array, Set, Map, RegExp, JSON
  };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.api = { codeProjectContextUpdate, codeProjectContextClear, codeMemoryManage };', sandbox);
  return sandbox.api;
}
function kvHarness(initial = {}) {
  const store = new Map(Object.entries(initial)), calls = [];
  let failGet = false, failPut = false, failDelete = false;
  const env = { KV: {
    get: async key => { calls.push(['get', key]); if (failGet) throw new Error('read failure'); return store.has(key) ? JSON.parse(JSON.stringify(store.get(key))) : null; },
    put: async (key, value, options) => { calls.push(['put', key, options]); if (failPut) throw new Error('write failure'); store.set(key, JSON.parse(value)); },
    delete: async key => { calls.push(['delete', key]); if (failDelete) throw new Error('delete failure'); store.delete(key); }
  }};
  return { env, store, calls, fail: (kind, value = true) => { if (kind === 'get') failGet = value; if (kind === 'put') failPut = value; if (kind === 'delete') failDelete = value; } };
}
test('P2-CONTEXT-CRUD-001: project context edits preserve generated metadata and reject secrets or oversized content', async () => {
  const api = loadCrud(), key = 'code:project-context:owner/app';
  const h = kvHarness({ [key]: { path: 'PROJECT_CONTEXT.md', repo: 'owner/app', ref: 'main', fileCount: 18, content: 'generated context' } });
  const result = await api.codeProjectContextUpdate(h.env, 'owner/app', { content: '# Updated project context\nArchitecture stays as-is.' });
  assert.equal(result.ok, true); assert.equal(result.context.ref, 'main'); assert.equal(result.context.fileCount, 18); assert.equal(result.context.edited, true);
  assert.match(result.context.content, /Updated project context/);
  const secret = await api.codeProjectContextUpdate(h.env, 'owner/app', { content: 'OPENROUTER_API_KEY=sk-abcdefghijklmnopqrstuvwxyz123456' });
  assert.equal(secret.ok, false); assert.equal(secret.status, 400);
  const oversized = await api.codeProjectContextUpdate(h.env, 'owner/app', { content: 'x'.repeat(32001) });
  assert.equal(oversized.ok, false); assert.equal(oversized.status, 400);
});
test('P2-CONTEXT-CRUD-002: context update fails closed on KV errors and clear deletes only the selected repo key', async () => {
  const api = loadCrud(), h = kvHarness({ 'code:project-context:owner/app': { content: 'old' }, 'code:project-context:owner/other': { content: 'other' } });
  h.fail('get');
  const readFailed = await api.codeProjectContextUpdate(h.env, 'owner/app', { content: 'new content' });
  assert.equal(readFailed.ok, false); assert.equal(h.calls.some(call => call[0] === 'put'), false);
  h.fail('get', false); h.fail('put');
  const writeFailed = await api.codeProjectContextUpdate(h.env, 'owner/app', { content: 'new content' });
  assert.equal(writeFailed.ok, false); h.fail('put', false);
  const cleared = await api.codeProjectContextClear(h.env, 'owner/app');
  assert.equal(cleared.cleared, true); assert.equal(h.store.has('code:project-context:owner/app'), false); assert.equal(h.store.has('code:project-context:owner/other'), true);
});
test('P2-MEM-CRUD-001: project memory supports scoped create, edit, delete and clear-all', async () => {
  const api = loadCrud(), h = kvHarness();
  const created = await api.codeMemoryManage(h.env, 'user-1', 'owner/app', 'POST', { text: 'Keep existing module boundaries' });
  assert.equal(created.ok, true); assert.equal(created.memories.length, 1);
  const id = created.memories[0].id; assert.equal(created.memories[0].source, 'user');
  const edited = await api.codeMemoryManage(h.env, 'user-1', 'owner/app', 'PUT', { id, text: 'Preserve existing module boundaries' });
  assert.equal(edited.memories[0].text, 'Preserve existing module boundaries');
  const otherUser = await api.codeMemoryManage(h.env, 'user-2', 'owner/app', 'GET', {});
  assert.deepEqual(JSON.parse(JSON.stringify(otherUser.memories)), []);
  const otherRepo = await api.codeMemoryManage(h.env, 'user-1', 'owner/other', 'GET', {});
  assert.deepEqual(JSON.parse(JSON.stringify(otherRepo.memories)), []);
  const deleted = await api.codeMemoryManage(h.env, 'user-1', 'owner/app', 'DELETE', { id });
  assert.equal(deleted.memories.length, 0);
  await api.codeMemoryManage(h.env, 'user-1', 'owner/app', 'POST', { text: 'Remember safe default one' });
  const cleared = await api.codeMemoryManage(h.env, 'user-1', 'owner/app', 'DELETE', { clear: true });
  assert.equal(cleared.cleared, true); assert.equal(h.store.has('code:memory:user-1:owner/app'), false);
});
test('P2-MEM-CRUD-002: memory mutations reject secrets and fail closed on KV read failures', async () => {
  const api = loadCrud(), h = kvHarness();
  const secret = await api.codeMemoryManage(h.env, 'user-1', 'owner/app', 'POST', { text: 'token=ghp_abcdefghijklmnopqrstuvwxyz123456' });
  assert.equal(secret.ok, false); assert.equal(secret.status, 400);
  h.fail('get');
  const failed = await api.codeMemoryManage(h.env, 'user-1', 'owner/app', 'POST', { text: 'safe memory' });
  assert.equal(failed.ok, false); assert.equal(failed.status, 503); assert.equal(h.calls.some(call => call[0] === 'put'), false);
});
test('P2-MEM-CRUD-003: authenticated routes guard project context and memory CRUD before storage access', () => {
  assert.ok(worker.includes('path === "/api/code/project-context" && (request.method === "PUT" || request.method === "DELETE")'));
  assert.ok(worker.includes('path === "/api/code/memory" && ["GET", "POST", "PUT", "DELETE"].includes(request.method)'));
  const contextStart = worker.indexOf('path === "/api/code/project-context" && (request.method === "PUT"');
  const contextEnd = worker.indexOf('path === "/api/code/memory"', contextStart);
  const contextRoute = worker.slice(contextStart, contextEnd);
  assert.ok(contextRoute.indexOf('if (!user)') < contextRoute.indexOf('codeProjectContextUpdate'));
  assert.ok(contextRoute.indexOf('codeRepoReadAccess(env, user, repo)') < contextRoute.indexOf('codeProjectContextUpdate'));
  const memoryStart = worker.indexOf('path === "/api/code/memory"'), memoryEnd = worker.indexOf('path === "/api/code" && request.method === "POST"', memoryStart);
  const memoryRoute = worker.slice(memoryStart, memoryEnd);
  assert.ok(memoryRoute.indexOf('if (!user)') < memoryRoute.indexOf('codeMemoryManage'));
  assert.ok(memoryRoute.indexOf('codeRepoReadAccess(env, user, repo)') < memoryRoute.indexOf('codeMemoryManage'));
});
