'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const frontend = path.resolve(__dirname, '..', 'frontend');
const html = fs.readFileSync(path.join(frontend, 'index.html'), 'utf8');
const headers = fs.readFileSync(path.join(frontend, '_headers'), 'utf8');

function gitBlobSha(buffer) {
  return createHash('sha1')
    .update('blob ' + buffer.length + '\0')
    .update(buffer)
    .digest('hex');
}

test('every local script and stylesheet URL is content-addressed by its exact Git blob SHA', () => {
  const markup = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script\s*>/gi, '');
  const tags = [...markup.matchAll(/<(?:script|link)\b[^>]*>/gi)].map(match => match[0]);
  const assets = [];
  for (const tag of tags) {
    const attr = /(?:src|href)=["']([^"']+)["']/i.exec(tag);
    if (!attr) continue;
    const raw = attr[1];
    if (/^(?:https?:|\/\/|data:|#)/i.test(raw)) continue;
    const url = new URL(raw, 'https://pages.invalid/');
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!relative || !/\.(?:css|js)$/i.test(relative)) continue;
    const file = path.join(frontend, relative);
    assert.ok(fs.existsSync(file), 'referenced local asset must exist: ' + relative);
    const source = fs.readFileSync(file);
    const expected = gitBlobSha(source);
    assert.equal(url.searchParams.get('v'), expected, relative + ' URL must carry the current Git blob SHA');
    assets.push(relative);
  }
  assert.ok(assets.length >= 9, 'the page must version all active CSS/JS assets');
  assert.equal(new Set(assets).size, assets.length, 'active local assets should not be duplicated in the entry HTML');
});

test('Pages revalidates HTML and permits immutable caching only for content-addressed root assets', () => {
  assert.match(headers, /^\/\s*\n\s*Cache-Control:\s*no-cache,\s*max-age=0,\s*must-revalidate/im);
  assert.match(headers, /^\/index\.html\s*\n\s*Cache-Control:\s*no-cache,\s*max-age=0,\s*must-revalidate/im);
  assert.match(headers, /^\/\*\.html\s*\n\s*Cache-Control:\s*no-cache,\s*max-age=0,\s*must-revalidate/im);
  assert.match(headers, /^\/\*\.css\s*\n\s*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/im);
  assert.match(headers, /^\/\*\.js\s*\n\s*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/im);
});
