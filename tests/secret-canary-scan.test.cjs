'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const scanner = path.join(__dirname, '..', 'scripts', 'secret-canary-scan.mjs');

test('secret canary scanner fails closed when the canary or paths are missing', () => {
  const missing = spawnSync(process.execPath, [scanner, '--paths', os.tmpdir()], {
    encoding: 'utf8', env: { ...process.env, SECRET_CANARY: '' }
  });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /refusing to publish outputs/);
  const noPaths = spawnSync(process.execPath, [scanner], {
    encoding: 'utf8', env: { ...process.env, SECRET_CANARY: 'c'.repeat(64) }
  });
  assert.equal(noPaths.status, 2);
});

test('scanner detects canary in stdout, stderr, JSON, exceptions, summaries, artifacts and PR-output captures', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-canary-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const canary = process.env.SECRET_CANARY || crypto.randomBytes(32).toString('hex');
  assert.ok(canary.length >= 32, 'the test must use a real high-entropy canary');
  const surfaces = ['stdout.log', 'stderr.log', 'payload.json', 'exception.txt',
    'step-summary.md', 'artifact/report.bin', 'pr-output.txt'];
  for (const name of surfaces) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'safe output');
  }
  const clean = spawnSync(process.execPath, [scanner, '--paths', root], {
    encoding: 'utf8', env: { ...process.env, SECRET_CANARY: canary }
  });
  assert.equal(clean.status, 0, clean.stderr);
  for (const name of surfaces) {
    const file = path.join(root, name);
    fs.writeFileSync(file, Buffer.concat([Buffer.from('prefix:'), Buffer.from(canary), Buffer.from(':suffix')]));
    const leaked = spawnSync(process.execPath, [scanner, '--paths', root], {
      encoding: 'utf8', env: { ...process.env, SECRET_CANARY: canary }
    });
    assert.equal(leaked.status, 1, `scanner did not block ${name}`);
    assert.match(leaked.stderr, /publication blocked/);
    assert.doesNotMatch(leaked.stderr, new RegExp(canary));
    fs.writeFileSync(file, 'safe output');
  }
});


test('scanner fails closed for missing paths, empty directories, and symbolic links', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-canary-paths-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const canary = 'c'.repeat(64);
  const missing = path.join(root, 'does-not-exist');
  const missingResult = spawnSync(process.execPath, [scanner, '--paths', missing], {
    encoding: 'utf8', env: { ...process.env, SECRET_CANARY: canary }
  });
  assert.equal(missingResult.status, 2);
  assert.match(missingResult.stderr, /refusing to publish outputs/);

  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  const emptyResult = spawnSync(process.execPath, [scanner, '--paths', empty], {
    encoding: 'utf8', env: { ...process.env, SECRET_CANARY: canary }
  });
  assert.equal(emptyResult.status, 2);
  assert.match(emptyResult.stderr, /refusing to publish outputs/);

  const target = path.join(root, 'target.log');
  const link = path.join(root, 'link.log');
  fs.writeFileSync(target, 'safe output');
  fs.symlinkSync(target, link);
  const linkResult = spawnSync(process.execPath, [scanner, '--paths', root], {
    encoding: 'utf8', env: { ...process.env, SECRET_CANARY: canary }
  });
  assert.equal(linkResult.status, 2);
  assert.match(linkResult.stderr, /refusing to publish outputs/);
});

test('scanner checks GitHub and Cloudflare tokens and each comma-separated OpenRouter key', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-canary-credentials-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cases = [
    { name: 'github-token.log', secret: 'g'.repeat(64), env: { GITHUB_TOKEN: 'g'.repeat(64) } },
    { name: 'cloudflare-token.log', secret: 'f'.repeat(64), env: { CLOUDFLARE_API_TOKEN: 'f'.repeat(64) } },
    { name: 'openrouter-key.log', secret: 'o'.repeat(64), env: { OPENROUTER_KEYS: 'first-key-' + 'a'.repeat(48) + ',' + 'o'.repeat(64) } }
  ];
  for (const item of cases) {
    const file = path.join(root, item.name);
    fs.writeFileSync(file, item.secret);
    const result = spawnSync(process.execPath, [scanner, '--paths', file], {
      encoding: 'utf8',
      env: { ...process.env, SECRET_CANARY: 'c'.repeat(64), ...item.env }
    });
    assert.equal(result.status, 1, 'scanner did not block ' + item.name);
    assert.match(result.stderr, /publication blocked/);
    assert.doesNotMatch(result.stderr, new RegExp(item.secret));
  }
});
