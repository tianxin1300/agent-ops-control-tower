'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, createHash } = require('node:crypto');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const appPrivateKey = privateKey.export({ type: 'pkcs8', format: 'pem' });
const installationKey = 'github:app:installation:v1:' + createHash('sha256').update('owner').digest('hex');

const workerPromise = import('../worker.js').then(module => module.default);

const repo = 'owner/app';
const user = 'owner';
const branch = 'code/discard-runtime';
const taskId = 'task-discard-runtime';
const baseSha = 'a'.repeat(40);
const branchKey = `code:workbench-branch:${user}:${repo}`;
const taskKey = `code:task:${user}:${repo}:${taskId}`;
const historyKey = `code:history:${user}:${repo}`;

function jsonValue(value) {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function makeKV(initial = {}) {
  const values = new Map(Object.entries(initial).map(([key, value]) => [key, jsonValue(value)]));
  let failTaskDiscardWrite = false;
  let failBranchRead = false;
  return {
    values,
    setFailTaskDiscardWrite(value) { failTaskDiscardWrite = !!value; },
    setFailBranchRead(value) { failBranchRead = !!value; },
    async get(key, type) {
      key = String(key);
      if (key === installationKey) return { version: 1, user: 'owner', installation_id: '9001', account_id: '77', account_login: 'owner', github_user_id: '77', github_user_login: 'owner', selected_repository_ids: ['101'], authorized_repository_ids: ['101'] };
      if (failBranchRead && key === branchKey) throw new Error('branch KV unavailable');
      const value = values.get(key);
      if (value == null) return null;
      return type === 'json' ? JSON.parse(value) : value;
    },
    async put(key, value) {
      key = String(key);
      if (failTaskDiscardWrite && key === taskKey) {
        const parsed = JSON.parse(String(value));
        if (parsed.status === 'discarded') throw new Error('task terminal event unavailable');
      }
      values.set(key, String(value));
    },
    async delete(key) { values.delete(String(key)); },
    async list({ prefix = '' } = {}) {
      return { keys: [...values.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) };
    }
  };
}

function taskRecord() {
  return {
    task_id: taskId,
    owner_user: user,
    repo,
    status: 'running',
    task_manifest: {
      version: 1,
      objective: 'discard runtime recovery',
      base_ref: 'main',
      allowed_paths: ['README.md'],
      expected_outputs: ['README.md'],
      exit_checks: ['preserve recovery state']
    },
    checkpoint: {
      version: 1,
      base_ref: 'main',
      base_sha: baseSha,
      branch,
      files: { 'README.md': { base_blob_sha: null } }
    },
    events: []
  };
}

function branchRecord() {
  return {
    repo,
    project: 'discard-runtime',
    branch,
    baseBranch: 'main',
    baseCommit: baseSha,
    task_id: taskId,
    status: 'active'
  };
}

function makeNamespace() {
  const calls = [];
  const stub = {
    async fetch(url, init = {}) {
      calls.push({ url: String(url), body: init.body ? JSON.parse(String(init.body)) : null });
      return new Response(JSON.stringify({ ok: true, released: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
  };
  return { calls, idFromName: name => name, get: () => stub };
}

function makeEnvironment(KV, extra = {}) {
  return {
    KV,
    CODE_OWNER: user,
    CODE_REPOS: 'legacy/ignored',
    GITHUB_APP_ID: '12345',
    GITHUB_APP_SLUG: 'openmanus-gateway-app',
    GITHUB_APP_CLIENT_ID: 'Iv1.test-client-id',
    GITHUB_APP_CLIENT_SECRET: 'test-client-secret',
    GITHUB_APP_PRIVATE_KEY: appPrivateKey,
    CODE_CLAIMS: makeNamespace(),
    CODE_RUNNER: makeNamespace(),
    ...extra
  };
}

function request(body) {
  return new Request('https://worker.test/api/code/branch/discard', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer owner-token',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
}

function installGitHub(branchState) {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input), method = String(init.method || 'GET').toUpperCase();
    const target = new URL(url);
    if (target.hostname === 'api.github.com' && target.pathname === '/app/installations/9001' && method === 'GET') return new Response(JSON.stringify({ id: 9001, account: { id: 77, login: 'owner' } }), { status: 200 });
    if (target.hostname === 'api.github.com' && target.pathname === '/app/installations/9001/access_tokens' && method === 'POST') return new Response(JSON.stringify({ token: 'installation-token-test', expires_at: '2099-01-01T00:00:00Z', permissions: { contents: 'read', actions: 'write', metadata: 'read' } }), { status: 200 });
    if (target.hostname === 'api.github.com' && target.pathname === '/repos/owner/app' && method === 'GET') return new Response(JSON.stringify({ id: 101, full_name: 'owner/app', name: 'app', owner: { id: 77, login: 'owner' }, private: true, default_branch: 'main' }), { status: 200 });
    if (target.hostname === 'api.github.com' && target.pathname === '/installation/repositories') return new Response(JSON.stringify({ total_count: 1, repositories: [{ id: 101, full_name: 'owner/app', name: 'app', owner: { login: 'owner' }, private: true, default_branch: 'main' }] }), { status: 200 });
    calls.push({ url, method: init.method || 'GET' });
    if (url.endsWith('/git/ref/heads/' + branch)) {
      if (branchState.deleted) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      return new Response(JSON.stringify({ object: { sha: baseSha } }), { status: 200 });
    }
    if (url.endsWith('/git/refs/heads/' + branch) && (init.method || 'GET') === 'DELETE') {
      if (branchState.deleted) return new Response(JSON.stringify({ message: 'Reference does not exist' }), { status: 404 });
      branchState.deleted = true;
      branchState.deleteSuccesses = (branchState.deleteSuccesses || 0) + 1;
      return new Response(null, { status: 204 });
    }
    throw new Error('unexpected GitHub request in discard runtime test: ' + url);
  };
  return { calls, restore() { globalThis.fetch = originalFetch; } };
}

test('S4-DISCARD-RUNTIME-01: direct GitHub ref deletion is denied before task audit mutation', async () => {
  const worker = await workerPromise;
  const KV = makeKV({
    ['token:owner-token']: user,
    [branchKey]: branchRecord(),
    [taskKey]: taskRecord()
  });
  const branchState = { deleted: false };
  const github = installGitHub(branchState);
  try {
    const response = await worker.fetch(request({ repo, branch, task_id: taskId, confirm_delete: true }), makeEnvironment(KV), {});
    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.equal(payload.ok, false);
    assert.match(payload.msg, /GitHub Contents\/Git Data 直写已禁用/);
    assert.equal(branchState.deleted, false, 'the branch must remain untouched until the Relay write path is available');
    assert.equal(github.calls.filter(call => call.method === 'DELETE').length, 0, 'direct GitHub ref deletion must never be attempted');
    assert.equal(JSON.parse(KV.values.get(branchKey)).status, 'discard_delete_failed');
    assert.equal(JSON.parse(KV.values.get(taskKey)).status, 'authorizing');
    assert.equal(KV.values.has(historyKey), false, 'a denied remote mutation must not create a success history row');
  } finally {
    github.restore();
  }
});
test('S4-DISCARD-RUNTIME-02: branch-record KV read failure fails closed before GitHub or lock side effects', async () => {
  const worker = await workerPromise;
  const KV = makeKV({ ['token:owner-token']: user });
  KV.setFailBranchRead(true);
  const github = installGitHub({ deleted: false });
  const claims = makeNamespace();
  const runner = makeNamespace();
  const env = makeEnvironment(KV, { CODE_CLAIMS: claims, CODE_RUNNER: runner });
  try {
    const response = await worker.fetch(request({ repo, branch, confirm_delete: true }), env, {});
    assert.equal(response.status, 503);
    assert.match((await response.json()).msg, /读取当前任务分支授权记录失败/);
    assert.equal(github.calls.length, 0);
    assert.equal(claims.calls.length, 0);
    assert.equal(runner.calls.length, 0);
  } finally {
    github.restore();
  }
});

test('S4-DISCARD-RUNTIME-03: concurrent discard is rejected by the real route lock before branch deletion', async () => {
  const worker = await workerPromise;
  const KV = makeKV({
    ['token:owner-token']: user,
    [branchKey]: branchRecord(),
    [taskKey]: taskRecord()
  });
  const github = installGitHub({ deleted: false });
  const claims = makeNamespace();
  const runner = makeNamespace();
  claims.get = () => ({
    async fetch(url) {
      const action = String(url).split('/').pop();
      return new Response(JSON.stringify(action === 'branch-lock' ? { ok: false, busy: true, msg: 'busy' } : { ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
  });
  try {
    const response = await worker.fetch(request({ repo, branch, task_id: taskId, confirm_delete: true }), makeEnvironment(KV, { CODE_CLAIMS: claims, CODE_RUNNER: runner }), {});
    assert.equal(response.status, 409);
    assert.equal((await response.json()).busy, true);
    assert.equal(github.calls.filter(call => call.method === 'DELETE').length, 0);
    assert.equal(KV.values.has(branchKey), true);
  } finally {
    github.restore();
  }
});
