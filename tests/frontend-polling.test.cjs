'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const chat = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const studio = fs.readFileSync(path.join(root, 'frontend/studio.js'), 'utf8');

test('POLL-001: GitHub App status deduplicates requests and stops automatic retries after 401', () => {
  assert.match(studio, /if \(ghAppStatusPromise\) return ghAppStatusPromise/);
  assert.match(studio, /if \(quiet && \(document\.hidden \|\| now < ghAppUnauthorizedUntil \|\| now < ghAppRetryAt\)\)/);
  assert.match(studio, /if \(r\.status === 401\)/);
  assert.match(studio, /ghAppUnauthorizedUntil = Date\.now\(\) \+ 300000/);
  assert.match(studio, /ghAppBackoffMs = Math\.min\(300000, ghAppBackoffMs \* 2\)/);
  assert.match(studio, /if \(quiet && ghAppStatusValue && now - ghAppStatusAt < 60000\)/);
});

test('POLL-002: model catalog waits for authentication, visibility and a five-minute minimum interval', () => {
  assert.match(chat, /if \(!authToken \|\| document\.hidden\) return Promise\.resolve\(null\)/);
  assert.match(chat, /MODEL_CATALOG_MIN_INTERVAL_MS = 300000/);
  assert.match(chat, /if \(response\.status === 401\)/);
  assert.match(chat, /modelCatalogRetryAt = Date\.now\(\) \+ 300000/);
  assert.match(chat, /document\.addEventListener\("visibilitychange", \(\) => \{ if \(!document\.hidden\) loadModelCatalog\(\); \}\)/);
});

test('POLL-003: /agg status checks have a one-minute floor, visibility pause and 401 cooldown', () => {
  assert.match(chat, /STATUS_MIN_INTERVAL_MS = 60000/);
  assert.match(chat, /if \(document\.hidden\) return null/);
  assert.match(chat, /if \(response\.status === 401\)/);
  assert.match(chat, /statusRetryAt = Date\.now\(\) \+ 300000/);
  assert.match(chat, /\$\("status-refresh"\)\.onclick = \(\) => checkStatus\(true\)/);
});
