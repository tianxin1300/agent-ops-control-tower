'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, createHash } = require('node:crypto');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const appPrivateKey = privateKey.export({ type: 'pkcs8', format: 'pem' });

function appEnv(env, kv, user = 'owner') {
  const originalGet = kv.get.bind(kv);
  const installationKey = 'github:app:installation:v1:' + createHash('sha256').update(String(user)).digest('hex');
  const record = {
    version: 1, user: String(user), installation_id: '9001',
    account_id: '77', account_login: 'owner',
    github_user_id: '77', github_user_login: 'owner',
    selected_repository_ids: ['101'], authorized_repository_ids: ['101']
  };
  kv.get = async (key, type) => {
    if (String(key) === installationKey) return record;
    return originalGet(key, type);
  };
  return Object.assign(env, {
    GITHUB_APP_ID: '12345', GITHUB_APP_SLUG: 'openmanus-gateway-app',
    GITHUB_APP_CLIENT_ID: 'Iv1.test-client-id', GITHUB_APP_CLIENT_SECRET: 'test-client-secret',
    GITHUB_APP_PRIVATE_KEY: appPrivateKey
  });
}
function withAppFetch(fallback) {
  return async (input, init = {}) => {
    const url = new URL(String(input));
    const method = String(init.method || 'GET').toUpperCase();
    if (url.hostname === 'api.github.com' && url.pathname === '/app/installations/9001' && method === 'GET') {
      return new Response(JSON.stringify({ id: 9001, account: { id: 77, login: 'owner' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.hostname === 'api.github.com' && url.pathname === '/app/installations/9001/access_tokens' && method === 'POST') {
      return new Response(JSON.stringify({ token: 'installation-token-test', expires_at: '2099-01-01T00:00:00Z', permissions: { contents: 'read', actions: 'write', metadata: 'read' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.hostname === 'api.github.com' && url.pathname === '/repos/owner/app' && method === 'GET') {
      return new Response(JSON.stringify({ id: 101, full_name: 'owner/app', name: 'app', owner: { id: 77, login: 'owner' }, private: true, default_branch: 'main' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.hostname === 'api.github.com' && url.pathname === '/installation/repositories') {
      return new Response(JSON.stringify({ total_count: 1, repositories: [{ id: 101, full_name: 'owner/app', name: 'app', owner: { login: 'owner' }, private: true, default_branch: 'main' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return fallback(input, init);
  };
}


test("TSP-050: actual Worker uses the current user's GitHub App Installation and selected repositories", async () => {
  const { default: worker } = await import('../worker.js');
  const data = new Map([
    ['token:owner-token', 'owner'],
    ['token:guest-token', 'guest']
  ]);
  const kv = {
    async get(key, type) {
      const value = data.get(String(key));
      if (value == null) return null;
      return type === 'json' ? JSON.parse(String(value)) : value;
    },
    async put(key, value) { data.set(String(key), String(value)); },
    async delete(key) { data.delete(String(key)); },
    async list({ prefix = '' } = {}) { return { keys: [...data.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) }; }
  };
  const env = appEnv({ KV: kv, CODE_REPOS: 'legacy/not-authoritative' }, kv);
  const originalFetch = globalThis.fetch;
  let contentReads = 0;
  globalThis.fetch = withAppFetch(async input => {
    const url = String(input);
    if (url.includes('/contents/')) {
      contentReads++;
      return new Response(JSON.stringify({ type: 'file', content: Buffer.from('hello').toString('base64'), sha: 'abc123', size: 5 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ message: 'unexpected GitHub request' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  });
  const call = (path, token) => worker.fetch(new Request('https://worker.test' + path, { headers: { Authorization: 'Bearer ' + token } }), env, {});
  try {
    const ownerRead = await call('/api/code/file?repo=owner%2Fapp&path=README.md&ref=main', 'owner-token');
    assert.equal(ownerRead.status, 200);
    assert.equal((await ownerRead.json()).content, 'hello');
    assert.equal(contentReads, 1, 'Installation-selected repository is readable without GH_PAT or CODE_REPOS');

    const guestDenied = await call('/api/code/file?repo=owner%2Fapp&path=README.md&ref=main', 'guest-token');
    assert.equal(guestDenied.status, 403, "a different product user cannot borrow the connected user's Installation");
    const outsideDenied = await call('/api/code/file?repo=owner%2Fother&path=README.md&ref=main', 'owner-token');
    assert.equal(outsideDenied.status, 403, 'a repository outside the App Installation selection is denied');
    assert.equal(contentReads, 1, 'denied requests never reach the repository contents endpoint');

    const legacyAcl = await worker.fetch(new Request('https://worker.test/api/code/repo-acl?repo=owner%2Fapp&user=guest', { method: 'DELETE', headers: { Authorization: 'Bearer owner-token' } }), env, {});
    assert.equal(legacyAcl.status, 410, 'the second repository ACL system is retired');
  } finally { globalThis.fetch = originalFetch; }
});

test('TSP-068: actual Worker branch-current route distinguishes task KV outage from missing task before mutations', async () => {
  const { default: worker } = await import('../worker.js');
  const branchKey = 'code:workbench-branch:owner:owner/app';
  const taskKey = 'code:task:owner:owner/app:task-abcdefgh1234';
  const branchRecord = { branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234', baseCommit: 'a'.repeat(40), baseBranch: 'main' };
  const data = new Map([['token:owner-token', 'owner'], [branchKey, JSON.stringify(branchRecord)]]);
  let failTaskRead = true, puts = 0, deletes = 0, githubReads = 0;
  const kv = {
    async get(key, type) {
      key = String(key);
      if (key === taskKey && failTaskRead) throw new Error('task KV unavailable');
      const value = data.get(key);
      if (value == null) return null;
      return type === 'json' ? JSON.parse(String(value)) : value;
    },
    async put(key, value) { if (/^code:(?:task|workbench-branch|pend):/.test(String(key))) puts++; data.set(String(key), String(value)); },
    async delete(key) { deletes++; data.delete(String(key)); },
    async list({ prefix = '' } = {}) { return { keys: [...data.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) }; }
  };
  const env = appEnv({ KV: kv, CODE_OWNER: 'owner', CODE_REPOS: 'legacy/not-authoritative' }, kv);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = withAppFetch(async () => {
    githubReads++;
    return new Response(JSON.stringify({ object: { sha: 'b'.repeat(40) } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  try {
    const request = () => new Request('https://worker.test/api/code/branch/current?repo=owner%2Fapp', { headers: { Authorization: 'Bearer owner-token' } });
    const outage = await worker.fetch(request(), env, {});
    assert.equal(outage.status, 503, 'configured task KV read failure must remain a service-unavailable result');
    assert.match((await outage.json()).msg, /读取持久化任务记录失败/);
    assert.equal(puts, 0);
    assert.equal(deletes, 0);
    assert.equal(githubReads, 1, 'only the read-only branch-ref lookup may occur before task authorization is confirmed');

    failTaskRead = false;
    const missing = await worker.fetch(request(), env, {});
    assert.equal(missing.status, 403, 'a genuinely absent persisted task is forbidden, not a KV outage');
    assert.equal(puts, 0);
    assert.equal(deletes, 0);
    assert.equal(githubReads, 2);
  } finally { globalThis.fetch = originalFetch; }
});


test('TSP-070: actual Worker verify route fails closed on configured task-store outage before dispatch', async () => {
  const { default: worker } = await import('../worker.js');
  const branchKey = 'code:workbench-branch:owner:owner/app';
  const taskKey = 'code:task:owner:owner/app:task-abcdefgh1234';
  const data = new Map([['token:owner-token', 'owner'], [branchKey, JSON.stringify({ branch: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234' })]]);
  let puts = 0, githubCalls = 0;
  const kv = {
    async get(key, type) {
      key = String(key);
      if (key === taskKey) throw new Error('task store unavailable');
      const value = data.get(key);
      if (value == null) return null;
      return type === 'json' ? JSON.parse(String(value)) : value;
    },
    async put(key, value) { if (!String(key).startsWith('github:app:installation:v1:')) puts++; data.set(String(key), String(value)); },
    async delete(key) { data.delete(String(key)); },
    async list({ prefix = '' } = {}) { return { keys: [...data.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) }; }
  };
  const env = appEnv({ KV: kv, CODE_OWNER: 'owner', CODE_REPOS: 'legacy/not-authoritative' }, kv);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = withAppFetch(async () => { githubCalls++; return new Response('{}', { status: 204 }); });
  const request = (body) => new Request('https://worker.test/api/code/verify', { method: 'POST', headers: { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const outage = await worker.fetch(request({ repo: 'owner/app', ref: 'code/task-abcdefgh', task_id: 'task-abcdefgh1234', confirm_command: true }), env, {});
    assert.equal(outage.status, 503, 'configured task-store read failure must stop verification before workflow dispatch');
    assert.equal(githubCalls, 0);
    assert.equal(puts, 0);

  } finally { globalThis.fetch = originalFetch; }
});


test('TSP-071: actual Worker save/reject/merge routes fail closed on task-store outage before GitHub writes', async () => {
  const { default: worker } = await import('../worker.js');
  const taskId = 'task-abcdefgh1234';
  const branch = 'code/task-abcdefgh';
  const branchKey = 'code:workbench-branch:owner:owner/app';
  const taskKey = 'code:task:owner:owner/app:' + taskId;
  const data = new Map([
    ['token:owner-token', 'owner'],
    [branchKey, JSON.stringify({
      repo: 'owner/app', branch, task_id: taskId,
      baseCommit: 'a'.repeat(40), baseBranch: 'main'
    })]
  ]);
  let taskReadAttempts = 0, kvPuts = 0, kvDeletes = 0;
  const kv = {
    async get(key, type) {
      key = String(key);
      if (key === taskKey) {
        taskReadAttempts++;
        throw new Error('task store unavailable');
      }
      const value = data.get(key);
      if (value == null) return null;
      return type === 'json' ? JSON.parse(String(value)) : value;
    },
    async put(key, value) { if (/^code:(?:task|workbench-branch|pend):/.test(String(key))) kvPuts++; data.set(String(key), String(value)); },
    async delete(key) { kvDeletes++; data.delete(String(key)); },
    async list({ prefix = '' } = {}) {
      return { keys: [...data.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) };
    }
  };
  const env = appEnv({ KV: kv, CODE_OWNER: 'owner', CODE_REPOS: 'legacy/not-authoritative', CODE_CLAIMS: {} }, kv);
  const originalFetch = globalThis.fetch;
  const githubRequests = [];
  globalThis.fetch = withAppFetch(async (input, init = {}) => {
    const url = String(input), method = String(init.method || 'GET').toUpperCase();
    githubRequests.push({ url, method });
    if (method === 'GET' && url.includes('/git/ref/heads/')) {
      return new Response(JSON.stringify({ object: { sha: 'a'.repeat(40) } }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response(JSON.stringify({ message: 'unexpected GitHub side effect' }), {
      status: 500, headers: { 'Content-Type': 'application/json' }
    });
  });
  const call = (path, body) => worker.fetch(new Request('https://worker.test' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }), env, {});
  try {
    const save = await call('/api/code/branch/save-file', {
      repo: 'owner/app', path: 'README.md', branch, task_id: taskId,
      content: 'changed', sha: 'b'.repeat(40)
    });
    assert.equal(save.status, 503, 'save-file must surface a task-store outage, not treat it as a missing task');
    assert.match((await save.json()).msg, /读取持久化任务记录失败|任务范围清单读取失败/);

    const reject = await call('/api/code/branch/reject-file', {
      repo: 'owner/app', path: 'README.md', branch, task_id: taskId,
      confirm_delete: true
    });
    assert.equal(reject.status, 503, 'reject-file must fail closed before reading/restoring files');
    assert.match((await reject.json()).msg, /读取持久化任务记录失败|任务范围清单读取失败/);

    const merge = await call('/api/code/branch/merge', {
      repo: 'owner/app', branch, task_id: taskId, confirm_merge: true
    });
    assert.equal(merge.status, 503, 'merge must fail closed when the task manifest cannot be read');
    assert.match((await merge.json()).msg, /读取持久化任务记录失败|任务范围清单读取失败/);

    assert.ok(taskReadAttempts >= 3, 'each real Worker route must reach the injected task-store failure');
    assert.equal(kvPuts, 0, 'no checkpoint or task state may be written after authorization-store failure');
    assert.equal(kvDeletes, 0, 'no pending/branch/task record may be deleted after authorization-store failure');
    assert.equal(githubRequests.filter(request => request.method !== 'GET').length, 0,
      'no GitHub write, preview dispatch or merge request may occur after task-store failure');
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('TSP-072: actual Worker pending route distinguishes pending KV outage from a genuinely absent pending record', async () => {
  const { default: worker } = await import('../worker.js');
  const pendingKey = 'code:pend:owner:owner/app';
  const autoDebugKey = 'code:auto-debug-result:owner:owner/app';
  const data = new Map([['token:owner-token', 'owner']]);
  let failPendingRead = true, pendingReads = 0, autoDebugReads = 0, puts = 0, deletes = 0, githubWrites = 0;
  const kv = {
    async get(key, type) {
      key = String(key);
      if (key === pendingKey) {
        pendingReads++;
        if (failPendingRead) throw new Error('pending KV unavailable');
      }
      if (key === autoDebugKey) autoDebugReads++;
      const value = data.get(key);
      if (value == null) return null;
      return type === 'json' ? JSON.parse(String(value)) : value;
    },
    async put(key, value) { if (/^code:(?:task|workbench-branch|pend):/.test(String(key))) puts++; data.set(String(key), String(value)); },
    async delete(key) { deletes++; data.delete(String(key)); },
    async list({ prefix = '' } = {}) {
      return { keys: [...data.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) };
    }
  };
  const env = appEnv({ KV: kv, CODE_OWNER: 'owner', CODE_REPOS: 'legacy/not-authoritative' }, kv);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = withAppFetch(async (_input, init = {}) => {
    if (String(init.method || 'GET').toUpperCase() !== 'GET') githubWrites++;
    return new Response(JSON.stringify({ message: 'unexpected GitHub request' }), {
      status: 404, headers: { 'Content-Type': 'application/json' }
    });
  });
  const request = () => new Request('https://worker.test/api/code/pending?repo=owner%2Fapp', {
    headers: { Authorization: 'Bearer owner-token' }
  });
  try {
    const outage = await worker.fetch(request(), env, {});
    assert.equal(outage.status, 503, 'pending KV outage must not be presented as an empty pending list');
    assert.match((await outage.json()).msg, /读取持久化待处理任务状态失败/);
    assert.equal(pendingReads, 1);
    assert.equal(autoDebugReads, 0, 'must stop before reading the secondary auto-debug result as if pending were absent');
    assert.equal(githubWrites, 0);
    assert.equal(puts, 0);
    assert.equal(deletes, 0);

    failPendingRead = false;
    const missing = await worker.fetch(request(), env, {});
    assert.equal(missing.status, 200);
    const payload = await missing.json();
    assert.equal(payload.pending, null, 'a successful KV read with no record is a genuine empty state');
    assert.equal(pendingReads, 2);
    assert.equal(autoDebugReads, 1);
    assert.equal(githubWrites, 0);
    assert.equal(puts, 0);
    assert.equal(deletes, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('TSP-073: actual Worker reject-file reports partial completion when task audit persistence fails after GitHub restore', async () => {
  const { default: worker } = await import('../worker.js');
  const taskId = 'task-abcdefgh1234';
  const branch = 'code/task-abcdefgh';
  const branchKey = 'code:workbench-branch:owner:owner/app';
  const taskKey = 'code:task:owner:owner/app:' + taskId;
  const manifest = {
    version: 1, objective: 'Restore the reviewed README change',
    base_ref: 'main', allowed_paths: ['README.md'],
    expected_outputs: ['README restored to base'], exit_checks: ['review event persisted']
  };
  const taskRecord = {
    owner_user: 'owner', repo: 'owner/app', task_id: taskId,
    task_manifest: manifest,
    checkpoint: {
      version: 1, base_ref: 'main', base_sha: 'a'.repeat(40),
      branch, created_at: new Date().toISOString(),
      files: { 'README.md': { base_blob_sha: 'a'.repeat(40) } }
    }
  };
  const branchRecord = {
    repo: 'owner/app', project: 'app', branch, task_id: taskId,
    baseBranch: 'main', baseCommit: 'a'.repeat(40), status: 'active'
  };
  const data = new Map([
    ['token:owner-token', 'owner'],
    [branchKey, JSON.stringify(branchRecord)],
    [taskKey, JSON.stringify(taskRecord)]
  ]);
  let taskReads = 0, branchAuditWrites = 0, taskWrites = 0, githubRestoreWrites = 0;
  const kv = {
    async get(key, type) {
      key = String(key);
      if (key === taskKey) {
        taskReads++;
        if (taskReads >= 4) throw new Error('task audit KV read unavailable after GitHub restore');
      }
      const value = data.get(key);
      if (value == null) return null;
      return type === 'json' ? JSON.parse(String(value)) : value;
    },
    async put(key, value) {
      key = String(key);
      if (key === branchKey) branchAuditWrites++;
      if (key === taskKey) taskWrites++;
      data.set(key, String(value));
    },
    async delete(key) { data.delete(String(key)); },
    async list({ prefix = '' } = {}) {
      return { keys: [...data.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })) };
    }
  };
  const lockNamespace = {
    idFromName: name => name,
    get: () => ({
      async fetch() { return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
    })
  };
  const env = appEnv({
    KV: kv, CODE_OWNER: 'owner', CODE_REPOS: 'legacy/not-authoritative',
    CODE_CLAIMS: lockNamespace, CODE_RUNNER: lockNamespace
  }, kv);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = withAppFetch(async (input, init = {}) => {
    const url = String(input), method = String(init.method || 'GET').toUpperCase();
    if (method === 'GET' && url.includes('/git/ref/heads/')) {
      return new Response(JSON.stringify({ object: { sha: 'a'.repeat(40) } }), {
        status: 200, headers: { 'Content-Type': 'application/json' }
      });
    }
    if (method === 'GET' && url.includes('/contents/README.md')) {
      const isBase = url.includes('ref=main');
      return new Response(JSON.stringify({
        type: 'file', content: Buffer.from(isBase ? 'base content' : 'staged content').toString('base64'),
        sha: isBase ? 'a'.repeat(40) : 'b'.repeat(40), size: 12
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (method === 'PUT' && url.includes('/contents/README.md')) {
      githubRestoreWrites++;
      return new Response(JSON.stringify({ content: { sha: 'c'.repeat(40) }, commit: { sha: 'd'.repeat(40) } }), {
        status: 201, headers: { 'Content-Type': 'application/json' }
      });
    }
    return new Response(JSON.stringify({ message: 'unexpected GitHub request' }), {
      status: 404, headers: { 'Content-Type': 'application/json' }
    });
  });
  const request = new Request('https://worker.test/api/code/branch/reject-file', {
    method: 'POST',
    headers: { Authorization: 'Bearer owner-token', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo: 'owner/app', path: 'README.md', branch, task_id: taskId, confirm_delete: true
    })
  });
  try {
    const response = await worker.fetch(request, env, {});
    assert.equal(response.status, 400, 'direct Contents restore must be rejected until it is routed through Relay');
    const payload = await response.json();
    assert.equal(payload.ok, false);
    assert.match(payload.msg, /GitHub Contents\/Git Data 直写已禁用/);
    assert.equal(githubRestoreWrites, 0, 'the denied direct Contents write must never reach GitHub');
    assert.equal(branchAuditWrites, 0, 'a denied remote write must not create a success audit event');
    assert.equal(taskWrites, 0, 'a denied remote write must not mutate the durable task record');
    assert.equal(data.has(branchKey), true, 'the branch authorization record remains available for a later Relay-backed retry');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
