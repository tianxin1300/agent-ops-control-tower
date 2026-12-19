'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, generateKeyPairSync } = require('node:crypto');

const githubAppModule = import('../github-app.js');
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });

function memoryKV() {
  const values = new Map();
  return {
    values,
    async get(key, type) {
      const value = values.get(key);
      if (value == null) return null;
      return type === 'json' ? JSON.parse(value) : value;
    },
    async put(key, value) { values.set(key, String(value)); },
    async delete(key) { values.delete(key); }
  };
}
const repoRows = [
  { id: 101, full_name: 'alice/alpha', name: 'alpha', owner: { login: 'alice' }, private: true, default_branch: 'main' },
  { id: 202, full_name: 'alice/beta', name: 'beta', owner: { login: 'alice' }, private: false, default_branch: 'trunk' }
];
function githubMock({ repositories = repoRows, failInstall = false, oauthError = null, installationToken = 'installation-token-test', installationPermissions = { contents: 'read', actions: 'write', metadata: 'read' }, appIdentity = { id: 12345, client_id: 'Iv1.test-client-id', slug: 'openmanus-gateway-app' }, authorizedInstallations = [{ id: 9001, app_id: 12345, account: { id: 77, login: 'alice' } }] } = {}) {
  const calls = [];
  const fetchMock = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method || 'GET';
    const authorization = new Headers(init.headers || {}).get('Authorization') || '';
    const contentType = new Headers(init.headers || {}).get('Content-Type') || '';
    const requestBody = !init.body ? null : (contentType.includes('json') ? JSON.parse(init.body) : Object.fromEntries(new URLSearchParams(init.body)));
    calls.push({ host: url.hostname, path: url.pathname + url.search, method, authorization, body: requestBody });
    const ok = data => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.hostname === 'github.com' && url.pathname === '/login/oauth/access_token' && method === 'POST') {
      if (String(init.body || '').includes('openmanus-oauth-preflight-')) {
        return new Response(JSON.stringify({ error: 'bad_verification_code', error_description: 'The code passed is incorrect or expired.' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (oauthError) return new Response(JSON.stringify(oauthError), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return ok({ access_token: 'user-access-token-test' });
    }
    if (url.pathname === '/app' && method === 'GET') return ok(appIdentity);
    if (url.pathname === '/user' && method === 'GET') return ok({ id: 77, login: 'alice' });
    if (url.pathname === '/user/installations') return ok({ total_count: authorizedInstallations.length, installations: authorizedInstallations });
    if (/^\/app\/installations\/\d+$/.test(url.pathname) && method === 'GET') {
      const installationId = Number(url.pathname.split('/')[3]);
      if (failInstall) return new Response(JSON.stringify({ message: 'installation revoked' }), { status: 404 });
      return ok({ id: installationId, account: { id: 77, login: 'alice' }, permissions: { contents: 'read', actions: 'write', metadata: 'read' } });
    }
    if (/^\/app\/installations\/\d+\/access_tokens$/.test(url.pathname) && method === 'POST') return ok({ token: installationToken, expires_at: '2099-01-01T00:00:00Z', permissions: installationPermissions });
    if (url.pathname === '/repos/alice/alpha' && method === 'GET') return ok({ ...repoRows[0], owner: { id: 77, login: 'alice' } });
    if (url.pathname === '/installation/repositories') return ok({ total_count: repositories.length, repositories });
    if (url.pathname.endsWith('/contents/.github/workflows/controlled-workflow-dispatch-relay.yml')) return ok({
      sha: '42780dec733950d3e7bd6723ae21789085c0b59e',
      content: Buffer.from([
        'on:',
        '  workflow_dispatch:',
        '    inputs:',
        '      target_workflow:',
        '      target_ref:',
        '      target_inputs:',
        '      request_id:',
        '  issue_comment:',
        '    types: [created]',
        'permissions:',
        '  actions: write',
        '  workbench-github-write.yml',
        '  SKIP_DUPLICATE_REQUEST_ID',
        'github.event.issue.number == 77',
        'github.event.comment.author_association',
        'RELAY_ACTIONS_TOKEN: ${{ github.token }}',
        '"Authorization": "Bearer " + token',
        'https://api.github.com/repos/{repo}/actions/workflows/{workflow}/dispatches',
        'method="POST"',
        'TRIGGER_ACTOR: ${{ github.actor }}',
        'if lower == "workbench-github-write.yml":',
        'if os.environ["EVENT_NAME"] != "workflow_dispatch":',
        'if os.environ.get("TRIGGER_ACTOR") != "openmanus-gateway-app[bot]":',
        'mcp-[0-9a-f]{48}',
        'inputs.get("operation") not in {"create_branch", "update_file", "patch_file", "delete_file", "delete_branch", "merge_branch", "rollback"}',
        'expected_branch_sha',
        'patch_file',
        'diff_paths != [(path, path)]',
        'if: startsWith(github.event.comment.body, \'/dispatch \')'
      ].join('\\n')).toString('base64')
    });
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml')) return ok({ id: 1, path: '.github/workflows/controlled-workflow-dispatch-relay.yml', state: 'active' });
    if (url.pathname.endsWith('/actions/workflows/verify-project.yml')) return ok({ id: 2, path: '.github/workflows/verify-project.yml', state: 'active' });
    if (url.pathname.endsWith('/actions/workflows/workbench-github-write.yml')) return ok({ id: 3, path: '.github/workflows/workbench-github-write.yml', state: 'active' });
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches') && method === 'POST') return new Response(JSON.stringify({ workflow_run_id: 555, html_url: 'https://github.com/alice/alpha/actions/runs/555' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ message: 'not mocked: ' + method + ' ' + url.pathname }), { status: 404 });
  };
  return { calls, fetchMock };
}
function request(path, method = 'GET', body) {
  return new Request('https://gateway.test' + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}
async function startConnect(githubAppRoute, e, user, fetchMock = githubMock().fetchMock) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchMock;
  try {
    return await githubAppRoute(request('/api/github/app/install', 'POST', {}), e, user);
  } finally {
    globalThis.fetch = originalFetch;
  }
}
function env(kv) {
  return {
    KV: kv,
    GITHUB_APP_ID: '12345',
    GITHUB_APP_CLIENT_ID: 'Iv1.test-client-id',
    GITHUB_APP_CLIENT_SECRET: 'test-client-secret',
    GITHUB_APP_SLUG: 'openmanus-gateway-app',
    GITHUB_APP_PRIVATE_KEY: privatePem,
    GITHUB_APP_FRONTEND_URL: 'https://zhineng-et5.pages.dev',
    GITHUB_TOKEN: 'legacy-global-token-must-not-be-used'
  };
}
async function getAuthorizationUrl(githubAppRoute, e, started) {
  const payload = await started.json();
  assert.equal(payload.ok, true);
  assert.match(payload.install_url, /^https:\/\/gateway\.test\/api\/github\/app\/install\?ticket=/);
  const launch = await githubAppRoute(new Request(payload.install_url), e, null);
  assert.equal(launch.status, 302);
  const target = new URL(launch.headers.get('Location'));
  assert.equal(target.origin, 'https://github.com');
  assert.equal(target.pathname, '/login/oauth/authorize');
  assert.equal(target.searchParams.get('redirect_uri'), 'https://gateway.test/api/github/app/callback');
  return target;
}

test('GitHub App connect uses a product-user-bound, one-time installation state', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv);
  const started = await startConnect(githubAppRoute, e, 'product-user-1');
  assert.equal(started.status, 200);
  const authorization = await getAuthorizationUrl(githubAppRoute, e, started);
  assert.equal(authorization.searchParams.get('client_id'), 'Iv1.test-client-id');
  const state = authorization.searchParams.get('state');
  assert.equal(state.length, 64);
  assert.ok([...kv.values.keys()].some(key => key.startsWith('github:app:state:v1:')));
});

test('OAuth token exchange surfaces GitHub raw error code and description without exposing secrets', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv);
  const originalFetch = globalThis.fetch;
  try {
    const mock = githubMock({
      oauthError: {
        error: 'incorrect_client_credentials',
        error_description: 'The client_id and/or client_secret passed are incorrect.',
        error_uri: 'https://docs.github.com/oauth/errors'
      }
    });
    globalThis.fetch = mock.fetchMock;
    const started = await startConnect(githubAppRoute, e, 'product-user-oauth-error', mock.fetchMock);
    const authorization = await getAuthorizationUrl(githubAppRoute, e, started);
    const state = authorization.searchParams.get('state');
    const callback = await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + state), e, null);
    const body = await callback.text();
    assert.equal(callback.status, 502);
    assert.match(body, /incorrect_client_credentials/);
    assert.match(body, /client_id and\/or client_secret passed are incorrect/);
    assert.match(body, /https:\/\/gateway\.test\/api\/github\/app\/callback/);
    assert.doesNotMatch(body, /test-client-secret/);
  } finally { globalThis.fetch = originalFetch; }
});

test('OAuth callback rejects mismatched GitHub App identity before exchanging the user code', async () => {
  const { githubAppRoute } = await githubAppModule;
  const e = env(memoryKV());
  const mock = githubMock({ appIdentity: { id: 12345, client_id: 'Iv1.wrong-client-id', slug: 'openmanus-gateway-app' } });
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = mock.fetchMock;
    const started = await startConnect(githubAppRoute, e, 'product-user-app-identity', mock.fetchMock);
    const authorization = await getAuthorizationUrl(githubAppRoute, e, started);
    const state = authorization.searchParams.get('state');
    const callback = await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + state), e, null);
    assert.equal(callback.status, 502);
    assert.match(await callback.text(), /GitHub App identity mismatch/);
    assert.equal(mock.calls.some(call => call.host === 'github.com' && call.path === '/login/oauth/access_token' && !String(call.body?.code || '').startsWith('openmanus-oauth-preflight-')), false);
  } finally { globalThis.fetch = originalFetch; }
});

test('existing App Installation is bound after OAuth without opening the installation/update page', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock(), mcpCalls = [];
  e.__codeMcpCall = async (...args) => {
    mcpCalls.push(args);
    return { ok: true, request_id: "mcp-github-app-test-0001", text: JSON.stringify({ run_id: "555", run_url: "https://github.com/alice/alpha/actions/runs/555", status: "running" }) };
  };
  const originalFetch = globalThis.fetch; globalThis.fetch = mock.fetchMock;
  try {
    const started = await startConnect(githubAppRoute, e, 'product-user-existing-install');
    const authorizationUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    assert.equal(authorizationUrl.pathname, '/login/oauth/authorize');
    const state = authorizationUrl.searchParams.get('state');
    const callback = await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + state), e, null);
    assert.equal(callback.status, 302);
    assert.equal(callback.headers.get('Location'), 'https://zhineng-et5.pages.dev/?github_app=connected');
    const status = await githubAppRoute(request('/api/github/app/status'), e, 'product-user-existing-install');
    const data = await status.json();
    assert.equal(data.connected, true);
    assert.deepEqual(data.repositories.map(repo => repo.full_name), ['alice/alpha', 'alice/beta']);
    assert.deepEqual(data.selected_repository_ids, ['101', '202']);
    assert.ok(!mock.calls.some(call => call.host === 'github.com' && call.path.includes('/apps/openmanus-gateway-app/installations/new')),
      'an existing installation must bind directly without reinstalling or updating the installation');
  } finally { globalThis.fetch = originalFetch; }
});

test('OAuth-first connect falls through to a state-bound install page only when no Installation exists', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv);
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = githubMock({ authorizedInstallations: [] }).fetchMock;
    const started = await startConnect(githubAppRoute, e, 'product-user-new-install');
    const authorizationUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    const firstState = authorizationUrl.searchParams.get('state');
    const firstCallback = await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + firstState), e, null);
    assert.equal(firstCallback.status, 302);
    const installUrl = new URL(firstCallback.headers.get('Location'));
    assert.equal(installUrl.pathname, '/apps/openmanus-gateway-app/installations/new');
    const installState = installUrl.searchParams.get('state');
    assert.match(installState, /^[a-f0-9]{64}$/);
    assert.notEqual(installState, firstState);
    assert.equal([...kv.values.values()].some(value => {
      try { const pending = JSON.parse(value); return pending.user === 'product-user-new-install' && pending.phase === 'installation'; }
      catch { return false; }
    }), true);

    globalThis.fetch = githubMock().fetchMock;
    const secondCallback = await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installState), e, null);
    assert.equal(secondCallback.status, 302);
    const status = await githubAppRoute(request('/api/github/app/status'), e, 'product-user-new-install');
    const data = await status.json();
    assert.equal(data.connected, true);
    assert.deepEqual(data.selected_repository_ids, ['101', '202']);
  } finally { globalThis.fetch = originalFetch; }
});

test('callback verifies the GitHub installation, binds it to the initiating product user, and consumes state once', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock();
  const originalFetch = globalThis.fetch; globalThis.fetch = mock.fetchMock;
  try {
    const started = await startConnect(githubAppRoute, e, 'product-user-2');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    const callbackUrl = 'https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state');
    const response = await githubAppRoute(new Request(callbackUrl), e, null);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('Location'), 'https://zhineng-et5.pages.dev/?github_app=connected');
    const stored = [...kv.values.entries()].find(([key]) => key.startsWith('github:app:installation:v1:'));
    assert.ok(stored);
    assert.equal(JSON.parse(stored[1]).user, 'product-user-2');
    assert.equal(JSON.parse(stored[1]).installation_id, '9001');
    assert.equal(JSON.parse(stored[1]).github_user_id, '77');
    assert.equal(JSON.parse(stored[1]).github_user_login, 'alice');
    assert.deepEqual(JSON.parse(stored[1]).selected_repository_ids, ['101', '202'], 'all repositories explicitly authorized in the GitHub App installation are synchronized as product selections');
    assert.ok(!stored[1].includes('user-access-token-test'), 'temporary OAuth user token must not be persisted');
    const replay = await githubAppRoute(new Request(callbackUrl), e, null);
    assert.equal(replay.status, 400);
  } finally { globalThis.fetch = originalFetch; }
});

test('Workbench access reuses the same user-bound GitHub App Installation Token and selected repository set', async () => {
  const { githubAppRoute, githubAppAccess } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock();
  const originalFetch = globalThis.fetch; globalThis.fetch = mock.fetchMock;
  try {
    const started = await startConnect(githubAppRoute, e, 'product-user-workbench');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    const callback = await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state')), e, null);
    assert.equal(callback.status, 302);
    const allowed = await githubAppAccess(e, 'product-user-workbench', 'alice/alpha');
    assert.equal(allowed.ok, true);
    assert.equal(allowed.token, 'installation-token-test');
    assert.equal(allowed.account.login, 'alice');
    assert.equal(allowed.repository.full_name, 'alice/alpha');
    const denied = await githubAppAccess(e, 'another-product-user', 'alice/alpha');
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 403);
    const selected = await githubAppRoute(request('/api/github/app/repositories', 'PUT', { selected_repository_ids: ['101'] }), e, 'product-user-workbench');
    assert.equal(selected.status, 200);
    const unselected = await githubAppAccess(e, 'product-user-workbench', 'alice/beta');
    assert.equal(unselected.ok, false);
    assert.equal(unselected.status, 403);
    const saved = [...kv.values.values()].join('\n');
    assert.ok(!saved.includes('installation-token-test'), 'Installation Token is never persisted');
  } finally { globalThis.fetch = originalFetch; }
});

test('callback synchronizes all repositories explicitly selected in the GitHub App installation', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock();
  const originalFetch = globalThis.fetch; globalThis.fetch = mock.fetchMock;
  try {
    const started = await startConnect(githubAppRoute, e, 'product-user-two-repos');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    const callback = await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state')), e, null);
    assert.equal(callback.status, 302);
    const status = await githubAppRoute(request('/api/github/app/status'), e, 'product-user-two-repos');
    const data = await status.json();
    assert.equal(data.connected, true);
    assert.deepEqual(data.repositories.map(repo => repo.full_name), ['alice/alpha', 'alice/beta']);
    assert.deepEqual(data.selected_repository_ids, ['101', '202']);
    assert.deepEqual(data.repositories.filter(repo => repo.selected).map(repo => repo.id), ['101', '202']);
  } finally { globalThis.fetch = originalFetch; }
});

test('legacy single-repository installation automatically syncs newly authorized repositories without overriding later product choices', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv);
  const originalFetch = globalThis.fetch;
  try {
    const initial = githubMock({ repositories: [repoRows[0]] });
    globalThis.fetch = initial.fetchMock;
    const started = await startConnect(githubAppRoute, e, 'product-user-legacy-sync');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state')), e, null);

    const expanded = githubMock();
    globalThis.fetch = expanded.fetchMock;
    const firstStatus = await githubAppRoute(request('/api/github/app/status'), e, 'product-user-legacy-sync');
    const first = await firstStatus.json();
    assert.deepEqual(first.selected_repository_ids, ['101', '202']);
    assert.deepEqual(first.repositories.filter(repo => repo.selected).map(repo => repo.id), ['101', '202']);

    const saved = await githubAppRoute(request('/api/github/app/repositories', 'PUT', { selected_repository_ids: ['101'] }), e, 'product-user-legacy-sync');
    assert.equal(saved.status, 200);

    const thirdRepo = { id: 303, full_name: 'alice/gamma', name: 'gamma', owner: { login: 'alice' }, private: false, default_branch: 'main' };
    const expandedAgain = githubMock({ repositories: [...repoRows, thirdRepo] });
    globalThis.fetch = expandedAgain.fetchMock;
    const nextStatus = await githubAppRoute(request('/api/github/app/status'), e, 'product-user-legacy-sync');
    const next = await nextStatus.json();
    assert.deepEqual(next.selected_repository_ids, ['101', '303']);
    assert.equal(next.repositories.find(repo => repo.id === '202').selected, false);
    assert.equal(next.repositories.find(repo => repo.id === '303').selected, true);
  } finally { globalThis.fetch = originalFetch; }
});

test('callback preselects the sole repository explicitly granted during GitHub App installation', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock({ repositories: [repoRows[0]] });
  const originalFetch = globalThis.fetch; globalThis.fetch = mock.fetchMock;
  try {
    const started = await startConnect(githubAppRoute, e, 'product-user-single-repo');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    const callback = await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state')), e, null);
    assert.equal(callback.status, 302);
    const status = await githubAppRoute(request('/api/github/app/status'), e, 'product-user-single-repo');
    const data = await status.json();
    assert.equal(data.connected, true);
    assert.deepEqual(data.selected_repository_ids, ['101']);
    assert.equal(data.repositories[0].selected, true);
  } finally { globalThis.fetch = originalFetch; }
});

test('callback rejects a spoofed installation ID that the OAuth user cannot access', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock();
  const originalFetch = globalThis.fetch; globalThis.fetch = mock.fetchMock;
  try {
    const start = await startConnect(githubAppRoute, e, 'product-user-spoof');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, start);
    const callbackUrl = 'https://gateway.test/api/github/app/callback?installation_id=9002&code=oauth-code-12345678&state=' + installUrl.searchParams.get('state');
    const response = await githubAppRoute(new Request(callbackUrl), e, null);
    assert.equal(response.status, 403);
    assert.equal([...kv.values.keys()].some(key => key.startsWith('github:app:installation:v1:')), false);
  } finally { globalThis.fetch = originalFetch; }
});

test('callback refuses to guess when the GitHub user has multiple App installations', async () => {
  const { githubAppRoute } = await githubAppModule;
  const installations = [
    { id: 9001, app_id: 12345, account: { id: 77, login: 'alice' } },
    { id: 9002, app_id: 12345, account: { id: 88, login: 'alice-org' } }
  ];
  const kv = memoryKV(), e = env(kv), mock = githubMock({ authorizedInstallations: installations });
  const originalFetch = globalThis.fetch; globalThis.fetch = mock.fetchMock;
  try {
    const start = await startConnect(githubAppRoute, e, 'product-user-multi-install');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, start);
    const callbackUrl = 'https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state');
    const response = await githubAppRoute(new Request(callbackUrl), e, null);
    assert.equal(response.status, 409);
    assert.equal([...kv.values.keys()].some(key => key.startsWith('github:app:installation:v1:')), false);
  } finally { globalThis.fetch = originalFetch; }
});

test('repository selection is a server-side subset of the live installation and dispatch defaults to deny', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock({ authorizedInstallations: [{ id: 9002, app_id: 12345, account: { id: 77, login: 'alice' } }] }), mcpCalls = [];
  e.__codeMcpCall = async (...args) => {
    mcpCalls.push(args);
    return { ok: true, request_id: "mcp-github-app-test-0001", text: JSON.stringify({ run_id: "555", run_url: "https://github.com/alice/alpha/actions/runs/555", status: "running" }) };
  };
  const originalFetch = globalThis.fetch; globalThis.fetch = mock.fetchMock;
  try {
    const start = await startConnect(githubAppRoute, e, 'product-user-3');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, start);
    await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state')), e, null);
    const before = await githubAppRoute(request('/api/github/app/status'), e, 'product-user-3');
    const status = await before.json();
    assert.equal(status.connected, true);
    assert.deepEqual(status.repositories.map(item => item.id), ['101', '202']);
    assert.deepEqual(status.selected_repository_ids, ['101', '202']);
    assert.deepEqual(status.permissions, { contents: 'read', actions: 'write', metadata: 'read' });
    assert.equal(status.capabilities.contents_read, true);
    assert.equal(status.capabilities.actions_dispatch, true);
    assert.equal(status.capabilities.direct_contents_write, false);
    assert.equal(status.capabilities.direct_git_ref_write, false);
    assert.equal(status.capabilities.write_via_relay, true);
    const outsideInstallation = await githubAppRoute(request('/api/github/app/dispatch', 'POST', { repository_id: '999' }), e, 'product-user-3');
    assert.equal(outsideInstallation.status, 403);
    const saved = await githubAppRoute(request('/api/github/app/repositories', 'PUT', { selected_repository_ids: ['101'] }), e, 'product-user-3');
    assert.equal(saved.status, 200);
    const unselected = await githubAppRoute(request('/api/github/app/dispatch', 'POST', { repository_id: '202' }), e, 'product-user-3');
    assert.equal(unselected.status, 403);
    const outside = await githubAppRoute(request('/api/github/app/repositories', 'PUT', { selected_repository_ids: ['999'] }), e, 'product-user-3');
    assert.equal(outside.status, 403);
    const dispatched = await githubAppRoute(request('/api/github/app/dispatch', 'POST', { repository_id: '101', target_ref: 'main' }), e, 'product-user-3');
    assert.equal(dispatched.status, 202);
    const result = await dispatched.json();
    assert.equal(result.repository, 'alice/alpha');
    assert.equal(result.relay_workflow, 'controlled-workflow-dispatch-relay.yml');
    assert.equal(result.target_workflow, 'verify-project.yml');
    assert.equal(result.relay_run_id, '555');
    assert.equal(result.relay_run_url, 'https://github.com/alice/alpha/actions/runs/555');
    assert.equal(mcpCalls.length, 1);
    assert.equal(mcpCalls[0][3], 'dispatch_workflow');
    assert.equal(mcpCalls[0][4].target_workflow, 'verify-project.yml');
    assert.equal(mcpCalls[0][4].target_ref, 'main');
    assert.equal(mcpCalls[0][4].target_inputs.ref, 'main');
    assert.match(mcpCalls[0][4].target_inputs.request_id, /^github-app-/);
    const tokenMint = mock.calls.find(call => call.method === 'POST' && call.path.endsWith('/access_tokens'));
    if (tokenMint) assert.equal(tokenMint.body, null, 'Installation Token inherits only the permissions already granted to the GitHub App Installation');
    assert.ok(mock.calls.some(call => call.authorization === 'Bearer installation-token-test'),
      'GitHub App API calls use the Installation Token, never the global fallback token');
    assert.equal(mock.calls.some(call => call.method === 'POST' && call.path.endsWith('/dispatches')), false, 'GitHub App route must not dispatch Relay directly');
    assert.ok(mock.calls.every(call => call.authorization !== 'Bearer legacy-global-token-must-not-be-used'));
    assert.ok(mock.calls.some(call => call.authorization === 'Bearer user-access-token-test' && call.path.startsWith('/user/installations')));
  } finally { globalThis.fetch = originalFetch; }
});

test('repository selection returns the upstream GitHub error details and correlation ID', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = githubMock().fetchMock;
    const started = await startConnect(githubAppRoute, e, 'product-user-save-error');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state')), e, null);

    globalThis.fetch = githubMock({ failInstall: true }).fetchMock;
    const response = await githubAppRoute(request('/api/github/app/repositories', 'PUT', { selected_repository_ids: ['101'] }), e, 'product-user-save-error');
    assert.equal(response.status, 404);
    const result = await response.json();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'GITHUB_REPOSITORY_SELECTION_FAILED');
    assert.match(result.request_id, /.+/);
    assert.match(result.msg, /GitHub API HTTP 404: installation revoked/);
    assert.equal(result.upstream.http_status, 404);
    assert.equal(result.upstream.message, 'installation revoked');
  } finally { globalThis.fetch = originalFetch; }
});

test('removed installation repositories are removed from saved selection before dispatch', async () => {
  const { githubAppRoute } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), initial = githubMock();
  const originalFetch = globalThis.fetch; globalThis.fetch = initial.fetchMock;
  try {
    const start = await startConnect(githubAppRoute, e, 'product-user-4');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, start);
    await githubAppRoute(new Request('https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state')), e, null);
    await githubAppRoute(request('/api/github/app/repositories', 'PUT', { selected_repository_ids: ['101'] }), e, 'product-user-4');
  } finally { globalThis.fetch = originalFetch; }
  const revoked = githubMock({ repositories: [repoRows[1]] });
  globalThis.fetch = revoked.fetchMock;
  try {
    const denied = await githubAppRoute(request('/api/github/app/dispatch', 'POST', { repository_id: '101' }), e, 'product-user-4');
    assert.equal(denied.status, 403);
    const stored = [...kv.values.entries()].find(([key]) => key.startsWith('github:app:installation:v1:'));
    assert.deepEqual(JSON.parse(stored[1]).selected_repository_ids, []);
  } finally { globalThis.fetch = originalFetch; }
});


test('stateless 520-character GitHub App installation tokens pass through unchanged and are never persisted', async () => {
  const { githubAppRoute } = await githubAppModule;
  const statelessToken = 'ghs_1234567890_' + 'a'.repeat(160) + '.' + 'b'.repeat(160) + '.' + 'c'.repeat(183);
  assert.equal(statelessToken.length, 520);
  assert.equal(statelessToken.split('.').length - 1, 2);
  const kv = memoryKV(), e = env(kv), mock = githubMock({ installationToken: statelessToken, authorizedInstallations: [{ id: 9901, app_id: 12345, account: { id: 77, login: 'alice' } }] }), mcpCalls = [];
  e.__codeMcpCall = async (...args) => {
    mcpCalls.push(args);
    return { ok: true, request_id: "mcp-stateless-test-0001", text: JSON.stringify({ run_id: "556", run_url: "https://github.com/alice/alpha/actions/runs/556", status: "running" }) };
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mock.fetchMock;
  try {
    const started = await startConnect(githubAppRoute, e, 'product-user-stateless-token');
    const installUrl = await getAuthorizationUrl(githubAppRoute, e, started);
    const callback = await githubAppRoute(new Request(
      'https://gateway.test/api/github/app/callback?code=oauth-code-12345678&state=' + installUrl.searchParams.get('state')
    ), e, null);
    assert.equal(callback.status, 302);

    const status = await githubAppRoute(request('/api/github/app/status'), e, 'product-user-stateless-token');
    assert.equal(status.status, 200);
    const data = await status.json();
    assert.equal(data.connected, true);
    assert.deepEqual(data.repositories.map(repo => repo.full_name), ['alice/alpha', 'alice/beta']);

    const dispatch = await githubAppRoute(request('/api/github/app/dispatch', 'POST', { repository_id: '101', target_ref: 'main' }), e, 'product-user-stateless-token');
    assert.equal(dispatch.status, 202);
    const installationCalls = mock.calls.filter(call => call.host === 'api.github.com' && call.authorization === 'Bearer ' + statelessToken);
    assert.ok(installationCalls.length >= 1, 'GitHub API calls must receive the complete stateless Installation Token without truncation');
    assert.equal(mcpCalls.length, 1);
    assert.equal(mcpCalls[0][3], 'dispatch_workflow');
    assert.equal(mock.calls.some(call => call.method === 'POST' && call.path.endsWith('/dispatches')), false, 'Installation Token must reach Relay only through original MCP tool');
    assert.ok([...kv.values.values()].every(value => !String(value).includes(statelessToken)),
      'Installation tokens must never be persisted in KV');
  } finally { globalThis.fetch = originalFetch; }
});

test('missing App configuration fails closed and never falls back to GITHUB_TOKEN', async () => {
  const { githubAppRoute } = await githubAppModule;
  const result = await githubAppRoute(request('/api/github/app/install', 'POST', {}), { KV: memoryKV(), GITHUB_TOKEN: 'must-not-be-used' }, 'product-user-5');
  assert.equal(result.status, 503);
  assert.match((await result.json()).msg, /GITHUB_APP_ID/);
});


test('targeted Workbench ACL stays within two GitHub subrequests cold and one warm', async () => {
  const { githubAppAccess } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock({ installationToken: 'ghs_' + 'x'.repeat(520) });
  const user = 'product-user-subrequest-budget';
  const key = 'github:app:installation:v1:' + createHash('sha256').update(user).digest('hex');
  kv.values.set(key, JSON.stringify({
    version: 1, user, installation_id: '9902', account_id: '77', account_login: 'alice',
    selected_repository_ids: ['101'], authorized_repository_ids: ['101'], repository_count_at_connect: 1
  }));
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = mock.fetchMock;
    const beforeCold = mock.calls.length;
    const cold = await githubAppAccess(e, user, 'alice/alpha');
    const coldCalls = mock.calls.slice(beforeCold);
    assert.equal(cold.ok, true);
    assert.equal(coldCalls.length, 2, 'cache miss is exactly one token issue + one target-repository lookup');
    assert.deepEqual(coldCalls.map(call => [call.method, call.path]), [
      ['POST', '/app/installations/9902/access_tokens'],
      ['GET', '/repos/alice/alpha']
    ]);
    assert.equal(cold.token, 'ghs_' + 'x'.repeat(520), 'opaque Installation Token is passed through unchanged');

    const beforeWarm = mock.calls.length;
    const warm = await githubAppAccess(e, user, 'alice/alpha');
    const warmCalls = mock.calls.slice(beforeWarm);
    assert.equal(warm.ok, true);
    assert.equal(warmCalls.length, 1, 'warm ACL check only looks up the requested repository');
    assert.deepEqual([warmCalls[0].method, warmCalls[0].path], ['GET', '/repos/alice/alpha']);
    assert.equal(mock.calls.filter(call => call.method === 'POST' && /\/access_tokens$/.test(call.path)).length, 1);
    assert.equal(mock.calls.some(call => call.path.startsWith('/installation/repositories')), false,
      'targeted ACL must not enumerate or paginate the full Installation repository list');
    assert.equal(mock.calls.some(call => call.path === '/app/installations/9902'), false,
      'targeted ACL must not repeat the separate Installation metadata lookup');
  } finally { globalThis.fetch = originalFetch; }
});


test('targeted Workbench ACL still fails closed when the minted token lacks Actions write permission', async () => {
  const { githubAppAccess } = await githubAppModule;
  const kv = memoryKV(), e = env(kv), mock = githubMock({
    installationPermissions: { contents: 'read', actions: 'read', metadata: 'read' }
  });
  const user = 'product-user-insufficient-token-permissions';
  const key = 'github:app:installation:v1:' + createHash('sha256').update(user).digest('hex');
  kv.values.set(key, JSON.stringify({
    version: 1, user, installation_id: '9903', account_id: '77', account_login: 'alice',
    selected_repository_ids: ['101'], authorized_repository_ids: ['101'], repository_count_at_connect: 1
  }));
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = mock.fetchMock;
    const denied = await githubAppAccess(e, user, 'alice/alpha');
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 403);
    assert.equal(denied.reason, 'installation_permissions_insufficient');
    assert.equal(mock.calls.length, 1, 'permission denial occurs from token metadata without a repository read');
  } finally { globalThis.fetch = originalFetch; }
});
