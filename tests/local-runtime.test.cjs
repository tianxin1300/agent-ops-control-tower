const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

let runtime;
test.before(async () => { runtime = await import('../server.js'); });

test('MemoryKV supports text, JSON, delete and prefix listing', async () => {
  const kv = new runtime.MemoryKV();
  await kv.put('repo:a', JSON.stringify({ ok: true }));
  await kv.put('other', 'value');
  assert.deepEqual(await kv.get('repo:a', { type: 'json' }), { ok: true });
  assert.equal((await kv.list({ prefix: 'repo:' })).keys[0].name, 'repo:a');
  assert.equal(await kv.delete('repo:a'), true);
  assert.equal(await kv.get('repo:a'), null);
});

test('local HTTP server exposes health and same-origin deploy config', async (t) => {
  const server = runtime.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${base}/healthz`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).runtime, 'node-local');
  const config = await fetch(`${base}/deploy-config.js`);
  assert.equal(config.status, 200);
  assert.match(await config.text(), /API_BASE: ""/);
});

test('static server rejects traversal and reports absent assets cleanly', async (t) => {
  const server = runtime.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${base}/%2e%2e/package.json`)).status, 404);
  assert.equal((await fetch(`${base}/not-a-real-asset.js`)).status, 404);
});

test('API requests are forwarded to the Worker with method, path and body intact', async (t) => {
  const calls = [];
  const server = runtime.createServer({ workerImpl: { fetch: async (request) => {
    calls.push({ method: request.method, url: new URL(request.url).pathname, body: await request.text() });
    return new Response(JSON.stringify({ forwarded: true }), { status: 201, headers: { 'content-type': 'application/json' } });
  } } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/test?x=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"value":7}' });
  assert.equal(response.status, 201);
  assert.deepEqual(calls, [{ method: 'POST', url: '/api/test', body: '{"value":7}' }]);
});
