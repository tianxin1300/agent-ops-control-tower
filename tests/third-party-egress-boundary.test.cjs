'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
function sliceBetween(a,b){const i=worker.indexOf(a),j=worker.indexOf(b,i);assert.ok(i>=0&&j>i,a+' source exists');return worker.slice(i,j);}

test('EGRESS-001: screenshot endpoint fails closed before contacting third-party screenshot providers', () => {
  const route = sliceBetween('if (path === "/api/connectors/screenshot/execute"', '    // ---- v25 飞书连接器');
  assert.match(route, /SCREENSHOT_EGRESS_UNVERIFIED/);
  assert.match(route, /}, 503\)/);
  assert.doesNotMatch(route, /api\.microlink\.io|image\.thum\.io|fetch\s*\(/);
});

function loadReadPage(stubs = {}) {
  const helper = sliceBetween('async function rpReadLimitedText(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const source = sliceBetween('const RP_LOGIN =', '\n// ---------- v61');
  const sandbox = {
    URL, String, Number, RegExp, Array, Set, Promise, TextDecoder,
    RP_MAX: 1000, T: () => undefined,
    rpPrivate: host => ['localhost', '127.0.0.1', '10.0.0.1'].includes(String(host).toLowerCase()),
    rpHtml: raw => ({ title: '', desc: '', body: String(raw) }),
    fetch: stubs.fetch || (async () => { throw new Error('global fetch must not be used for arbitrary URLs'); })
  };
  vm.runInNewContext(helper + '\n' + source + '\nconst originalReadPage = readPage; globalThis.readPage = (target, env, authContext) => originalReadPage(target, env, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  return sandbox.readPage;
}

test('EGRESS-002: URL reader fails closed when the controlled Gateway egress binding is absent', async () => {
  let globalCalls = 0;
  const readPage = loadReadPage({ fetch: async () => { globalCalls++; throw new Error('global fetch must not be used'); } });
  const result = await readPage('https://public.example.com/article', {});
  assert.equal(result.read_ok, false);
  assert.match(result.user_msg, /EGRESS.*未配置/);
  assert.equal(globalCalls, 0, 'missing binding must not fall back to global fetch');
});

test('EGRESS-003: URL reader uses Gateway egress and rejects private redirect targets before a second request', async () => {
  let egressCalls = 0, globalCalls = 0;
  const readPage = loadReadPage({ fetch: async () => { globalCalls++; throw new Error('global fetch bypass'); } });
  const env = { TENANT_CONTEXT_PROVIDER: { resolveTenantContext: async userId => ({ tenantId: 'tenant-a', userId }) },
      TENANT_POLICY_PROVIDER: { getTenantPolicy: async tenantId => tenantId === 'tenant-a' ? { allowedDomains: ['example.com'] } : null }, EGRESS: { resolve: async () => ["93.184.216.34"], fetch: async (_url, init) => {
    egressCalls++;
    assert.equal(init.redirect, 'manual');
    return { ok: false, status: 302, headers: { get: key => key === 'location' ? 'http://127.0.0.1/admin' : null }, text: async () => '' };
  } } };
  const result = await readPage('https://public.example.com/redirect', env);
  assert.equal(result.read_ok, false);
  assert.equal(egressCalls, 1, 'private redirect destination must never be fetched');
  assert.equal(globalCalls, 0, 'all arbitrary URL requests must use EGRESS');
});

test('EGRESS-004: URL reader uses Gateway egress for successful public content', async () => {
  let egressCalls = 0, globalCalls = 0;
  const readPage = loadReadPage({ fetch: async () => { globalCalls++; throw new Error('global fetch bypass'); } });
  const env = { EGRESS_ALLOWED_DOMAINS: "public.example.com", EGRESS: { resolve: async () => ["93.184.216.34"], fetch: async (_url, init) => {
    egressCalls++;
    assert.equal(init.redirect, 'manual');
    const bytes = new TextEncoder().encode('public source text '.repeat(30));
    return { ok: true, status: 200, headers: { get: key => key === 'content-type' ? 'text/plain' : null }, body: new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } }) };
  } } };
  const result = await readPage('https://public.example.com/article', env);
  assert.equal(result.read_ok, true);
  assert.equal(egressCalls, 1);
  assert.equal(globalCalls, 0);
});


test('EGRESS-005: reserved IPv4, IPv6 and IPv4-mapped IPv6 literals are rejected', () => {
  const source = sliceBetween('function rpIpv6Groups(', '\nasync function readPage');
  const sandbox = { String, Number, Array, RegExp };
  vm.runInNewContext(source + '\nglobalThis.isPrivate = rpPrivate;', sandbox);
  for (const host of [
    '10.0.0.1','127.0.0.1','169.254.169.254','metadata','redis','printer','metadata.google.internal','redis.default.svc','printer.home.arpa','hidden.onion','host.example','172.16.0.1','192.168.1.1',
    '100.64.0.1','198.18.0.1','192.0.2.1','192.31.196.1','192.52.193.1','192.88.99.1','192.175.48.1','203.0.113.1',
    '::','::1','::ffff:127.0.0.1','::ffff:7f00:1','fc00::1','fe80::1',
    'ff02::1','2001:db8::1','2002::1','3fff::1'
  ]) assert.equal(sandbox.isPrivate(host), true, host + ' must be blocked');
  for (const host of ['8.8.8.8','1.1.1.1','example.com','api.github.com','192.0.1.1','198.51.99.1','2606:4700:4700::1111','2001:4860:4860::8888'])
    assert.equal(sandbox.isPrivate(host), false, host + ' must remain public');
});

test('EGRESS-016: shared-use NAT64 and special-purpose IPv4 literals are rejected', () => {
  const source = sliceBetween('function rpIpv6Groups(', '\nasync function readPage');
  const sandbox = { String, Number, Array, RegExp };
  vm.runInNewContext(source + '\nglobalThis.isPrivate = rpPrivate;', sandbox);
  for (const host of ['64:ff9b:1::1', '64:ff9b:1:ffff::1', '64:ff9b::a00:1', '64:ff9b::a9fe:a9fe', '64:ff9b::c0a8:101', '192.0.0.170', '192.0.0.171']) {
    assert.equal(sandbox.isPrivate(host), true, host + ' must be blocked as non-global or embed a non-global IPv4 target');
  }
  for (const host of ['8.8.8.8', '1.1.1.1', '192.0.1.1', '198.51.99.1', '64:ff9b::808:808', '2606:4700:4700::1111']) {
    assert.equal(sandbox.isPrivate(host), false, host + ' must remain eligible for public routing');
  }
});

test('EGRESS-017: actual Worker.fetch authenticates URL reads and fails closed without EGRESS or global-fetch fallback', async () => {
  const { default: worker } = await import('../worker.js');
  const kv = {
    get: async key => String(key) === 'token:egress-test-token' ? 'owner' : null,
    put: async () => {},
    delete: async () => {},
    list: async () => ({ keys: [] })
  };
  const originalFetch = globalThis.fetch;
  let globalFetchCalls = 0;
  globalThis.fetch = async () => {
    globalFetchCalls++;
    throw new Error('global fetch must never service arbitrary URL reads');
  };
  const request = token => new Request('https://gateway.test/api/fetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, url: 'https://public.example.com/article' })
  });
  try {
    const unauthenticated = await worker.fetch(request('invalid-token'), { KV: kv }, {});
    assert.equal(unauthenticated.status, 401, 'the actual Worker route must authenticate before URL reading');

    const authenticated = await worker.fetch(request('egress-test-token'), {
      KV: kv,
      TENANT_CONTEXT_PROVIDER: { resolveTenantContext: async userId => ({ tenantId: 'tenant-a', userId }) },
      TENANT_POLICY_PROVIDER: { getTenantPolicy: async tenantId => tenantId === 'tenant-a' ? { allowedDomains: ['example.com', 'public.example.com'] } : null }
    }, {});
    assert.equal(authenticated.status, 200);
    const result = await authenticated.json();
    assert.equal(result.read_ok, false, 'missing EGRESS must produce an explicit failed read result');
    assert.match(result.user_msg, /EGRESS.*未配置/);
    assert.equal(globalFetchCalls, 0, 'the actual Worker route must not fall back to global fetch');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('EGRESS-018: actual Worker route uses EGRESS and rejects private redirect hops without global-fetch fallback', async () => {
  const { default: worker } = await import('../worker.js');
  const kv = {
    get: async key => String(key) === 'token:egress-test-token' ? 'owner' : null,
    put: async () => {},
    delete: async () => {},
    list: async () => ({ keys: [] })
  };
  const originalFetch = globalThis.fetch;
  let globalFetchCalls = 0, egressCalls = 0;
  globalThis.fetch = async () => {
    globalFetchCalls++;
    throw new Error('global fetch must never service arbitrary URL reads');
  };
  const request = url => new Request('https://gateway.test/api/fetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'egress-test-token', url })
  });
  try {
    const redirectResponse = await worker.fetch(request('https://public.example.com/redirect'), {
      KV: kv,
      TENANT_CONTEXT_PROVIDER: { resolveTenantContext: async userId => ({ tenantId: 'tenant-a', userId }) },
      TENANT_POLICY_PROVIDER: { getTenantPolicy: async tenantId => tenantId === 'tenant-a' ? { allowedDomains: ['example.com'] } : null },
      EGRESS: { resolve: async host => host === "admin.example.com" ? ["10.0.0.7"] : ["93.184.216.34"], fetch: async (url, init) => {
        egressCalls++;
        assert.equal(url, 'https://public.example.com/redirect');
        assert.equal(init.redirect, 'manual');
        return new Response('', { status: 302, headers: { Location: 'https://admin.example.com/private' } });
      } }
    }, {});
    assert.equal(redirectResponse.status, 200);
    const redirected = await redirectResponse.json();
    assert.equal(redirected.read_ok, false);
    assert.equal(egressCalls, 1, 'private redirect must be denied before a second EGRESS request');

    const publicResponse = await worker.fetch(request('https://public.example.com/article'), {
      KV: kv,
      TENANT_CONTEXT_PROVIDER: { resolveTenantContext: async userId => ({ tenantId: 'tenant-a', userId }) },
      TENANT_POLICY_PROVIDER: { getTenantPolicy: async tenantId => tenantId === 'tenant-a' ? { allowedDomains: ['example.com'] } : null },
      EGRESS: { resolve: async () => ["93.184.216.34"], fetch: async (_url, init) => {
        egressCalls++;
        assert.equal(init.redirect, 'manual');
        return new Response('public source text '.repeat(30), { status: 200, headers: { 'Content-Type': 'text/plain' } });
      } }
    }, {});
    assert.equal(publicResponse.status, 200);
    const publicResult = await publicResponse.json();
    assert.equal(publicResult.read_ok, true);
    assert.match(publicResult.content, /public source text/);
    assert.equal(egressCalls, 2, 'public content must be read only through the EGRESS binding');
    assert.equal(globalFetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('EGRESS-019: public allowlisted HTTPS/443 target passes DNS and emits an allow decision', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, rpPrivate: host => host === '127.0.0.1',
    console: { log: line => logs.push(JSON.parse(line)) } };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let requests = 0;
  const env = { EGRESS_ALLOWED_DOMAINS: "example.com", EGRESS: {
    resolve: async host => { assert.equal(host, "www.example.com"); return ["93.184.216.34"]; },
    fetch: async (_url, init) => { requests++; assert.equal(init.redirect, "manual"); assert.deepEqual(init.resolvedAddresses, ["93.184.216.34"]); return "ok"; }
  } };
  assert.equal(await sandbox.invoke(env, "https://www.example.com:443/path", { headers: { Accept: "text/plain" } }), "ok");
  assert.equal(requests, 1);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === "outbound_request" && x.decision === "allow_https_443_tenant_policy_public_dns"), true);
  console.log("WORKER_EGRESS_LOG_EVIDENCE " + JSON.stringify(logs[0]));
});

test('EGRESS-020: private DNS answer is blocked before transport and emits a deny decision', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, rpPrivate: host => host === "127.0.0.1" || String(host).startsWith("10."),
    console: { log: line => logs.push(JSON.parse(line)) } };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let requests = 0;
  const env = { EGRESS_ALLOWED_DOMAINS: "example.com", EGRESS: {
    resolve: async () => ["10.0.0.7"],
    fetch: async () => { requests++; throw new Error("must not reach transport"); }
  } };
  await assert.rejects(() => sandbox.invoke(env, "https://internal.example.com/", {}), /DNS 解析命中私网/);
  assert.equal(requests, 0);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === "dns_resolution" && x.decision === "deny_private_or_invalid"), true);
  console.log("WORKER_EGRESS_LOG_EVIDENCE " + JSON.stringify(logs[0]));
});

test('EGRESS-021: redirect to private DNS hostname is rejected before the next hop', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, rpPrivate: host => host === "127.0.0.1" || String(host).startsWith("10."),
    console: { log: line => logs.push(JSON.parse(line)) } };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let requests = 0;
  const env = { EGRESS_ALLOWED_DOMAINS: "example.com", EGRESS: {
    resolve: async host => host === "admin.example.com" ? ["10.0.0.7"] : ["93.184.216.34"],
    fetch: async () => { requests++; return { status: 302, headers: { get: () => "https://admin.example.com/private" } }; }
  } };
  await assert.rejects(() => sandbox.invoke(env, "https://www.example.com/start", { redirect: "follow" }), error => error.code === 'EGRESS_PRIVATE_DNS_DENIED');
  assert.equal(requests, 1);
  assert.equal(logs.some(x => x.check === "dns_resolution" && x.decision === "deny_private_or_invalid"), true);
  console.log("WORKER_EGRESS_LOG_EVIDENCE " + JSON.stringify(logs[logs.length - 1]));
});

test('EGRESS-006: Baidu diagnostics never forward BAIDU_MAP_AK to Jina', () => {
  const source = sliceBetween('async function baiduDiag(', '\nasync function cMapCore(');
  assert.doesNotMatch(source, /r\.jina\.ai/i);
  assert.match(source, /第三方中转探针已禁用/);
});


test('EGRESS-007: the authenticated read route passes its Worker environment into the guarded reader', () => {
  const route = sliceBetween('if (path === "/api/fetch" && request.method === "POST")', 'if (path === "/api/map/jskey"');
  assert.match(route, /readPage\(target, env, authContext\)/);
});

test('EGRESS-008: real Wrangler config exposes exactly one dedicated MCP service binding', () => {
  const wrangler = fs.readFileSync(path.join(__dirname, '..', 'wrangler.toml'), 'utf8');
  const serviceBlocks = [...wrangler.matchAll(/^\[\[services\]\]\s*\n((?:(?!^\[).*(?:\n|$))*)/gm)];
  assert.equal(serviceBlocks.length, 1, 'there must be exactly one inter-Worker service binding');
  assert.match(serviceBlocks[0][1], /^binding\s*=\s*"MY_GITHUB_MCP"\s*$/m);
  assert.match(serviceBlocks[0][1], /^service\s*=\s*"my-github-mcp"\s*$/m);
  assert.deepEqual(
    [...serviceBlocks[0][1].matchAll(/^\s*(binding|service)\s*=/gm)].map(match => match[1]).sort(),
    ['binding', 'service'],
    'the only service binding must contain only the approved binding and target'
  );
  assert.doesNotMatch(wrangler, /^\s*global_fetch_strictly_public\s*=/m);
  assert.doesNotMatch(wrangler, /^\s*network_id\s*=/m);
});


test('EGRESS-009: the shared egress adapter forces manual redirects even if a caller requests automatic following', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const sandbox = { Object, Error, URL, String, rpPrivate: host => host === 'localhost' || host === '127.0.0.1' };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let received;
  const result = await sandbox.invoke({ EGRESS_ALLOWED_DOMAINS: "public.example.com", EGRESS: { resolve: async () => ["93.184.216.34"], fetch: async (_url, options) => { received = options; return 'ok'; } } },
    'https://public.example.com/path', { redirect: 'follow', method: 'GET' });
  assert.equal(result, 'ok');
  assert.equal(received.redirect, 'manual');
  assert.equal(received.method, 'GET');
});
test('EGRESS-010: search evidence reader uses controlled egress and rejects private redirect destinations', async () => {
  const adapter = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const start = worker.indexOf('async function codeSearchReadSource(');
  const end = worker.indexOf('\nasync function ', start + 1);
  assert.ok(start >= 0 && end > start, 'search evidence reader source exists');
  let egressCalls = 0, globalCalls = 0;
  const sandbox = {
    URL, String, Number, RegExp, Array, Set, Promise,
    T: () => undefined,
    rpPrivate: host => host === '127.0.0.1' || host.endsWith('.local'),
    rpHtml: raw => ({ title: '', desc: '', body: String(raw) }),
    fetch: async () => { globalCalls++; throw new Error('global fetch bypass'); }
  };
  vm.runInNewContext(adapter + '\n' + worker.slice(start, end) + '\nglobalThis.read = codeSearchReadSource;', sandbox);
  const result = await sandbox.read('https://public.example.com/redirect', {
    EGRESS: { resolve: async () => ["93.184.216.34"], fetch: async (_url, options) => {
      egressCalls++;
      assert.equal(options.redirect, 'manual');
      return { status: 302, ok: false, headers: { get: key => key === 'location' ? 'http://127.0.0.1/private' : null } };
    } }
  }, { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['public.example.com'] });
  assert.equal(result, null);
  assert.equal(egressCalls, 1, 'private redirect destination is rejected before a second egress request');
  assert.equal(globalCalls, 0, 'search source reader must never use global fetch');
});

test('EGRESS-011: WHATWG URL normalization exposes alternate IPv4 literals before the private-host guard', async () => {
  let egressCalls = 0;
  const readPage = loadReadPage();
  const env = { EGRESS_ALLOWED_DOMAINS: "public.example.com", EGRESS: { resolve: async () => ["93.184.216.34"], fetch: async () => { egressCalls++; throw new Error('private literal reached egress'); } } };
  for (const target of [
    'http://2130706433/admin',
    'http://0x7f000001/admin',
    'http://0177.0.0.1/admin',
    'http://127.1/admin'
  ]) {
    const result = await readPage(target, env);
    assert.equal(result.status, 400, target + ' must be rejected before any egress request');
  }
  assert.equal(egressCalls, 0, 'alternate IPv4 encodings must be rejected before egress');
});

test('EGRESS-012: shared egress boundary rejects unsafe targets before invoking the VPC binding', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const sandbox = {
    Object, Error, URL, String,
    rpPrivate: host => ['localhost', '127.0.0.1', '10.0.0.1'].includes(String(host).toLowerCase())
  };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let egressCalls = 0;
  const env = { EGRESS_ALLOWED_DOMAINS: "public.example.com", EGRESS: { resolve: async () => ["93.184.216.34"], fetch: async () => { egressCalls++; return 'unexpected'; } } };
  for (const target of [
    'ftp://public.example/file',
    'https://user:pass@public.example/private',
    'http://localhost/admin',
    'https://127.0.0.1/latest/meta-data',
    'https://10.0.0.1/internal',
    'https://public.example:8443/private',
    'http://public.example:8080/private'
  ]) {
    await assert.rejects(() => sandbox.invoke(env, target), /EGRESS/);
  }
  await assert.rejects(() => sandbox.invoke(env, 'https://public.example.com/write', { method: 'POST', body: 'secret' }), /permits GET/);
  await assert.rejects(() => sandbox.invoke(env, 'https://public.example.com/private', { headers: { Authorization: 'Bearer secret' } }), /permits only/);
  await assert.rejects(() => sandbox.invoke(env, 'https://public.example.com/private', { headers: { Cookie: 'session=secret' } }), /permits only/);
  assert.equal(egressCalls, 0, 'unsafe URL, method, body or credential headers must be rejected before the VPC binding is called');
});

test('EGRESS-013: shared egress adapter rejects credential headers in tuple-array HeadersInit', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const sandbox = { Object, Error, URL, String, Array, rpPrivate: () => false };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let egressCalls = 0, received;
  const env = { EGRESS_ALLOWED_DOMAINS: "public.example.com", EGRESS: { resolve: async () => ["93.184.216.34"], fetch: async (_url, options) => { egressCalls++; received = options; return 'ok'; } } };
  for (const headers of [
    [['Authorization', 'Bearer secret']],
    [['Proxy-Authorization', 'Basic secret']],
    [['Cookie', 'session=secret']],
    [['Cookie2', 'session=secret']],
    [['X-API-Key', 'secret']],
    [['X-Auth-Token', 'secret']]
  ]) {
    await assert.rejects(() => sandbox.invoke(env, 'https://public.example.com/path', { headers }),
      /permits only/);
  }
  assert.equal(egressCalls, 0, 'tuple-array credential headers must be rejected before EGRESS');
  const safeHeaders = [['Accept', 'text/plain']];
  assert.equal(await sandbox.invoke(env, 'https://public.example.com/path', { headers: safeHeaders }), 'ok');
  assert.equal(egressCalls, 1);
  assert.equal(JSON.stringify(received.headers), JSON.stringify({ Accept: 'text/plain' }));
});

test('EGRESS-014: shared response reader enforces the byte cap while streaming and cancels oversized bodies', async () => {
  const helper = sliceBetween('async function rpReadLimitedText(', '\nasync function rpEgressFetch');
  const sandbox = { Number, TextDecoder };
  vm.runInNewContext(helper + '\nglobalThis.readLimited = rpReadLimitedText;', sandbox);

  let cancelled = false, reads = 0;
  const oversized = {
    headers: { get: () => null },
    body: {
      getReader() {
        return {
          async read() {
            reads++;
            if (reads === 1) return { done: false, value: new Uint8Array(8) };
            return { done: false, value: new Uint8Array(5) };
          },
          async cancel() { cancelled = true; },
          releaseLock() {}
        };
      }
    }
  };
  await assert.rejects(() => sandbox.readLimited(oversized, 10), /response exceeds the configured body limit/);
  assert.equal(cancelled, true, 'oversized response stream must be cancelled immediately');
  assert.equal(reads, 2, 'reader must stop at the first chunk that crosses the byte limit');

  let contentLengthCancelled = false;
  const declaredOversized = {
    headers: { get: () => '11' },
    body: { async cancel() { contentLengthCancelled = true; } }
  };
  await assert.rejects(() => sandbox.readLimited(declaredOversized, 10), /response exceeds the configured body limit/);
  assert.equal(contentLengthCancelled, true, 'declared oversized bodies must be cancelled before reading');
});


test('EGRESS-022: tenant authContext permits public HTTPS/443 allowlisted host and records tenant-scoped allow log', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, console: { log: line => logs.push(JSON.parse(line)) }, rpPrivate: host => host === '127.0.0.1' };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let calls = 0;
  const authContext = { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['tenant-a.example.com'] };
  const result = await sandbox.invoke({ EGRESS: {
    resolve: async host => { assert.equal(host, 'tenant-a.example.com'); return ['93.184.216.34']; },
    fetch: async (_url, init) => { calls++; assert.equal(init.redirect, 'manual'); return 'public-ok'; }
  } }, 'https://tenant-a.example.com:443/article', { headers: { Accept: 'text/plain' } }, authContext);
  assert.equal(result, 'public-ok');
  assert.equal(calls, 1);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'outbound_request' && x.decision === 'allow_https_443_tenant_policy_public_dns'), true);
});

test('EGRESS-023: private DNS answer is blocked before transport with tenant-scoped DNS evidence', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, console: { log: line => logs.push(JSON.parse(line)) }, rpPrivate: host => String(host).startsWith('10.') };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let calls = 0;
  const authContext = { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['tenant-a.example.com'] };
  await assert.rejects(() => sandbox.invoke({ EGRESS: {
    resolve: async () => ['10.0.0.7'],
    fetch: async () => { calls++; throw new Error('private DNS must not reach transport'); }
  } }, 'https://tenant-a.example.com/', {}, authContext), error => error.code === 'EGRESS_PRIVATE_DNS_DENIED' && error.status === 403);
  assert.equal(calls, 0);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'dns_resolution' && x.decision === 'deny_private_or_invalid'), true);
});

test('EGRESS-024: redirect is manually followed hop-by-hop and private DNS on the next hop is denied', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, console: { log: line => logs.push(JSON.parse(line)) }, rpPrivate: host => String(host).startsWith('10.') };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let calls = 0;
  const authContext = { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['example.com'] };
  await assert.rejects(() => sandbox.invoke({ EGRESS: {
    resolve: async host => host === 'admin.example.com' ? ['10.0.0.9'] : ['93.184.216.34'],
    fetch: async (_url, init) => {
      calls++; assert.equal(init.redirect, 'manual');
      return { status: 302, headers: { get: key => key.toLowerCase() === 'location' ? 'https://admin.example.com/private' : null }, body: { cancel: async () => {} } };
    }
  } }, 'https://www.example.com/start', {}, authContext), error => error.code === 'EGRESS_PRIVATE_DNS_DENIED');
  assert.equal(calls, 1);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'dns_resolution' && x.decision === 'deny_private_or_invalid'), true);
});

test('EGRESS-025: tenant A authContext cannot access tenant B domain; returns 403 and logs tenant isolation, not SSRF', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, console: { log: line => logs.push(JSON.parse(line)) }, rpPrivate: () => false };
  vm.runInNewContext(helper + '\nglobalThis.invoke = (env, target, options, authContext) => rpEgressFetch(env, target, options, authContext || { tenantId: "tenant-a", userId: "user-a", allowedDomains: ["example.com", "public.example.com", "public.example"] });', sandbox);
  let dnsCalls = 0, transportCalls = 0;
  const authContextA = { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['tenant-a.example.com'] };
  await assert.rejects(() => sandbox.invoke({ EGRESS: {
    resolve: async () => { dnsCalls++; return ['93.184.216.34']; },
    fetch: async () => { transportCalls++; return 'must-not-run'; }
  } }, 'https://tenant-b.example.com/private', {}, authContextA), error => error.status === 403 && error.code === 'TENANT_DOMAIN_DENIED');
  assert.equal(dnsCalls, 0);
  assert.equal(transportCalls, 0);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'tenant_isolation' && x.decision === 'deny_tenant_domain_scope'), true);
  assert.equal(logs.some(x => x.check === 'dns_resolution' || x.check === 'url_validation'), false);
  console.log('WORKER_EGRESS_LOG_EVIDENCE ' + JSON.stringify(logs.find(x => x.check === 'tenant_isolation')));
});

test('EGRESS-026: tenant policy adapter creates tenant-specific contexts and defaults to deny', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const sandbox = { Object, Error, URL, String, Array, Set };
  vm.runInNewContext(helper + '\nglobalThis.build = rpBuildEgressAuthContext;', sandbox);
  const env = {
    TENANT_CONTEXT_PROVIDER: { resolveTenantContext: async userId => ({ tenantId: userId === 'user-a' ? 'tenant-a' : 'tenant-b', userId }) },
    TENANT_POLICY_PROVIDER: { getTenantPolicy: async tenantId => tenantId === 'tenant-a' ? { allowedDomains: ['tenant-a.example.com'] } : { allowedDomains: ['tenant-b.example.com'] } }
  };
  const a = await sandbox.build(env, 'user-a'), b = await sandbox.build(env, 'user-b');
  assert.deepEqual(Array.from(a.allowedDomains), ['tenant-a.example.com']);
  assert.deepEqual(Array.from(b.allowedDomains), ['tenant-b.example.com']);
  assert.equal(a.tenantId, 'tenant-a');
  assert.equal(b.tenantId, 'tenant-b');
  assert.equal(await sandbox.build({}, 'user-a'), null);
});

test('EGRESS-022: tenant authContext permits public HTTPS/443 allowlisted host and records tenant-scoped allow log', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, console: { log: line => logs.push(JSON.parse(line)) }, rpPrivate: () => false };
  vm.runInNewContext(helper + '\nglobalThis.invoke = rpEgressFetch;', sandbox);
  let calls = 0;
  const authContext = { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['tenant-a.example.com'] };
  const result = await sandbox.invoke({ EGRESS: { resolve: async () => ['93.184.216.34'], fetch: async (_url, init) => { calls++; assert.equal(init.redirect, 'manual'); return 'public-ok'; } } }, 'https://tenant-a.example.com:443/article', { headers: { Accept: 'text/plain' } }, authContext);
  assert.equal(result, 'public-ok'); assert.equal(calls, 1);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'outbound_request' && x.decision === 'allow_https_443_tenant_policy_public_dns'), true);
});

test('EGRESS-023: private DNS answer is blocked before transport with tenant-scoped DNS evidence', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, console: { log: line => logs.push(JSON.parse(line)) }, rpPrivate: host => String(host).startsWith('10.') };
  vm.runInNewContext(helper + '\nglobalThis.invoke = rpEgressFetch;', sandbox);
  let calls = 0; const authContext = { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['tenant-a.example.com'] };
  await assert.rejects(() => sandbox.invoke({ EGRESS: { resolve: async () => ['10.0.0.7'], fetch: async () => { calls++; } } }, 'https://tenant-a.example.com/', {}, authContext), e => e.code === 'EGRESS_PRIVATE_DNS_DENIED' && e.status === 403);
  assert.equal(calls, 0);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'dns_resolution' && x.decision === 'deny_private_or_invalid'), true);
});

test('EGRESS-024: redirect is manually followed hop-by-hop and private DNS on next hop is denied', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, console: { log: line => logs.push(JSON.parse(line)) }, rpPrivate: host => String(host).startsWith('10.') };
  vm.runInNewContext(helper + '\nglobalThis.invoke = rpEgressFetch;', sandbox);
  let calls = 0; const authContext = { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['example.com'] };
  await assert.rejects(() => sandbox.invoke({ EGRESS: {
    resolve: async host => host === 'admin.example.com' ? ['10.0.0.9'] : ['93.184.216.34'],
    fetch: async (_url, init) => { calls++; assert.equal(init.redirect, 'manual'); return { status: 302, headers: { get: key => key.toLowerCase() === 'location' ? 'https://admin.example.com/private' : null }, body: { cancel: async () => {} } }; }
  } }, 'https://www.example.com/start', {}, authContext), e => e.code === 'EGRESS_PRIVATE_DNS_DENIED');
  assert.equal(calls, 1);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'dns_resolution' && x.decision === 'deny_private_or_invalid'), true);
});

test('EGRESS-025: tenant A authContext cannot access tenant B domain; returns 403 and logs tenant isolation, not SSRF', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const logs = [];
  const sandbox = { Object, Error, URL, String, Array, Set, console: { log: line => logs.push(JSON.parse(line)) }, rpPrivate: () => false };
  vm.runInNewContext(helper + '\nglobalThis.invoke = rpEgressFetch;', sandbox);
  let dnsCalls = 0, transportCalls = 0;
  const authContextA = { tenantId: 'tenant-a', userId: 'user-a', allowedDomains: ['tenant-a.example.com'] };
  await assert.rejects(() => sandbox.invoke({ EGRESS: { resolve: async () => { dnsCalls++; return ['93.184.216.34']; }, fetch: async () => { transportCalls++; } } }, 'https://tenant-b.example.com/private', {}, authContextA), e => e.status === 403 && e.code === 'TENANT_DOMAIN_DENIED');
  assert.equal(dnsCalls, 0); assert.equal(transportCalls, 0);
  assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'tenant_isolation' && x.decision === 'deny_tenant_domain_scope'), true);
  assert.equal(logs.some(x => x.check === 'dns_resolution' || x.check === 'url_validation'), false);
});

test('EGRESS-026: tenant policy adapter creates tenant-specific contexts and defaults to deny', async () => {
  const helper = sliceBetween('function rpEgressAudit(', '\nconst CODE_SEARCH_EVIDENCE_TTL');
  const sandbox = { Object, Error, URL, String, Array, Set };
  vm.runInNewContext(helper + '\nglobalThis.build = rpBuildEgressAuthContext;', sandbox);
  const env = {
    TENANT_CONTEXT_PROVIDER: { resolveTenantContext: async userId => ({ tenantId: userId === 'user-a' ? 'tenant-a' : 'tenant-b', userId }) },
    TENANT_POLICY_PROVIDER: { getTenantPolicy: async tenantId => tenantId === 'tenant-a' ? { allowedDomains: ['tenant-a.example.com'] } : { allowedDomains: ['tenant-b.example.com'] } }
  };
  const a = await sandbox.build(env, 'user-a'), b = await sandbox.build(env, 'user-b');
  assert.deepEqual(Array.from(a.allowedDomains), ['tenant-a.example.com']);
  assert.deepEqual(Array.from(b.allowedDomains), ['tenant-b.example.com']);
  assert.equal(a.tenantId, 'tenant-a'); assert.equal(b.tenantId, 'tenant-b');
  assert.equal(await sandbox.build({}, 'user-a'), null);
});

test('EGRESS-027: actual Worker route returns tenant-isolation 403 for tenant A token targeting tenant B domain', async () => {
  const { default: worker } = await import('../worker.js');
  const logs = [];
  const originalLog = console.log;
  let dnsCalls = 0, transportCalls = 0;
  console.log = line => { try { logs.push(JSON.parse(String(line))); } catch {} };
  const kv = {
    get: async key => String(key) === 'token:tenant-a-token' ? 'user-a' : null,
    put: async () => {}, delete: async () => {}, list: async () => ({ keys: [] })
  };
  const request = new Request('https://gateway.test/api/fetch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'tenant-a-token', url: 'https://tenant-b.example.com/private' })
  });
  try {
    const response = await worker.fetch(request, {
      KV: kv,
      TENANT_CONTEXT_PROVIDER: { resolveTenantContext: async userId => ({ tenantId: 'tenant-a', userId }) },
      TENANT_POLICY_PROVIDER: { getTenantPolicy: async tenantId => tenantId === 'tenant-a' ? { allowedDomains: ['tenant-a.example.com'] } : null },
      EGRESS: {
        resolve: async () => { dnsCalls++; return ['93.184.216.34']; },
        fetch: async () => { transportCalls++; return new Response('unexpected'); }
      }
    }, {});
    assert.equal(response.status, 403);
    const body = await response.json();
    assert.equal(body.code, 'TENANT_DOMAIN_DENIED');
    assert.equal(dnsCalls, 0);
    assert.equal(transportCalls, 0);
    assert.equal(logs.some(x => x.tenantId === 'tenant-a' && x.check === 'tenant_isolation' && x.decision === 'deny_tenant_domain_scope'), true);
    assert.equal(logs.some(x => x.check === 'dns_resolution' || x.check === 'url_validation'), false);
    console.log('WORKER_EGRESS_LOG_EVIDENCE ' + JSON.stringify(logs.find(x => x.check === 'tenant_isolation')));
  } finally {
    console.log = originalLog;
  }
});
