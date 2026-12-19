'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
test('local static server mirrors Pages cache headers for HTML and versioned assets', async (t) => {
  const { createServer } = await import('../server.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'openmanus-static-cache-'));
  const frontend = path.join(root, 'frontend');
  await fs.mkdir(frontend, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(frontend, 'index.html'), '<!doctype html><title>local</title>'),
    fs.writeFile(path.join(frontend, 'app.css'), 'body { color: black; }'),
    fs.writeFile(path.join(frontend, 'app.js'), 'window.localAsset = true;'),
    fs.writeFile(path.join(frontend, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
  ]);

  const server = createServer({ root });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(root, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  const html = await fetch(`${base}/`);
  const css = await fetch(`${base}/app.css?v=${'a'.repeat(40)}`);
  const js = await fetch(`${base}/app.js?v=${'b'.repeat(40)}`);
  const svg = await fetch(`${base}/icon.svg`);

  assert.match(html.headers.get('cache-control') || '', /no-cache.*max-age=0.*must-revalidate/);
  assert.match(css.headers.get('cache-control') || '', /public.*max-age=31536000.*immutable/);
  assert.match(js.headers.get('cache-control') || '', /public.*max-age=31536000.*immutable/);
  assert.match(svg.headers.get('cache-control') || '', /no-store/);
});
