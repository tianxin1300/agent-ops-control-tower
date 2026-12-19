'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function loadScreenshotRoute(user) {
  const start = worker.indexOf('// Screenshot proxy is fail-closed until provider-side DNS/egress isolation can be independently proven.');
  const end = worker.indexOf('// ---- v25 飞书连接器', start);
  assert.ok(start >= 0 && end > start, 'screenshot route boundary exists');
  const route = worker.slice(start, end);
  let outboundFetches = 0;
  const sandbox = {
    userFromReq: async () => user,
    json: (body, status) => ({ body, status }),
    fetch: async () => { outboundFetches++; throw new Error('outbound fetch must not occur'); },
    String, URL, Object, Array, Promise
  };
  vm.runInNewContext(
    'async function execute(path, request, env, url) { ' + route + ' return null; } globalThis.execute = execute;',
    sandbox
  );
  return { execute: sandbox.execute, outboundFetches: () => outboundFetches };
}

test('SCREENSHOT-EGRESS-001: authenticated screenshot requests fail closed without forwarding target URLs', async () => {
  const h = loadScreenshotRoute('user-1');
  const result = await h.execute('/api/connectors/screenshot/execute', {
    method: 'POST',
    json: async () => ({ token: 'session-token', url: 'https://attacker.example/rebind-target' })
  }, {}, new URL('https://gateway.example/api/connectors/screenshot/execute'));
  assert.equal(result.status, 503);
  assert.equal(result.body.code, 'SCREENSHOT_EGRESS_UNVERIFIED');
  assert.equal(h.outboundFetches(), 0);
});

test('SCREENSHOT-EGRESS-002: unauthenticated screenshot requests are rejected before any egress', async () => {
  const h = loadScreenshotRoute(null);
  const result = await h.execute('/api/connectors/screenshot/execute', {
    method: 'POST',
    json: async () => ({ token: 'invalid', url: 'https://attacker.example/target' })
  }, {}, new URL('https://gateway.example/api/connectors/screenshot/execute'));
  assert.equal(result.status, 401);
  assert.equal(h.outboundFetches(), 0);
});
