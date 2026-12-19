const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

class MemoryKV {
  constructor() {
    this.map = new Map();
    this.putKeys = [];
    this.deleteKeys = [];
  }
  async get(key, opts = {}) {
    if (!this.map.has(key)) return null;
    const val = this.map.get(key);
    return opts?.type === 'json' ? JSON.parse(val) : val;
  }
  async put(key, value) {
    this.putKeys.push(key);
    this.map.set(key, typeof value === 'string' ? value : String(value));
  }
  async delete(key) {
    this.deleteKeys.push(key);
    this.map.delete(key);
  }
}

function makeMockFetch({ workflowExists = true, actionsConclusion = 'success' } = {}) {
  const calls = [];
  const baseSha = '1111111111111111111111111111111111111111';
  const baseTreeSha = '2222222222222222222222222222222222222222';
  const newCommitSha = '3333333333333333333333333333333333333333';
  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || 'GET').toUpperCase();
    calls.push({ method, url: u });

    // Gemini REST endpoint
    if (u.startsWith('https://generativelanguage.googleapis.com/')) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      summary: '新增 multiply',
                      plan: ['更新 src/math.js'],
                      verify_command: 'node --test',
                      edits: [
                        {
                          path: 'src/math.js',
                          action: 'write',
                          rationale: 'add multiply',
                          content: 'export function add(a,b){return a+b;}\nexport function multiply(a,b){return a*b;}\n',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    // GitHub API endpoints
    if (u.includes('/git/ref/heads/main')) {
      return new Response(JSON.stringify({ object: { sha: baseSha } }), { status: 200 });
    }
    if (u.includes(`/git/commits/${baseSha}`)) {
      return new Response(JSON.stringify({ tree: { sha: baseTreeSha } }), { status: 200 });
    }
    if (method === 'POST' && u.endsWith('/git/blobs')) {
      return new Response(JSON.stringify({ sha: '4444444444444444444444444444444444444444' }), { status: 201 });
    }
    if (method === 'POST' && u.endsWith('/git/trees')) {
      return new Response(JSON.stringify({ sha: '5555555555555555555555555555555555555555' }), { status: 201 });
    }
    if (method === 'POST' && u.endsWith('/git/commits')) {
      return new Response(JSON.stringify({ sha: newCommitSha }), { status: 201 });
    }
    if (method === 'POST' && u.endsWith('/git/refs')) {
      return new Response(JSON.stringify({ ref: 'refs/heads/code/task_test', object: { sha: newCommitSha } }), { status: 201 });
    }
    if (method === 'GET' && u.includes('/git/ref/heads/code/')) {
      return new Response(JSON.stringify({ object: { sha: newCommitSha } }), { status: 200 });
    }
    if (method === 'GET' && u.includes('/actions/workflows/slice-verify.yml')) {
      return workflowExists
        ? new Response(JSON.stringify({ id: 99, path: '.github/workflows/slice-verify.yml' }), { status: 200 })
        : new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    }
    if (method === 'POST' && u.endsWith('/dispatches')) {
      return new Response(null, { status: 204 });
    }
    if (method === 'GET' && u.includes('/actions/runs?branch=')) {
      return new Response(
        JSON.stringify({
          workflow_runs: [
            {
              id: 777,
              head_sha: newCommitSha,
              status: 'completed',
              conclusion: actionsConclusion,
              html_url: 'https://github.com/tianxin1300/openmanus-v2/actions/runs/777',
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (method === 'GET' && u.includes('/actions/runs/777/jobs')) {
      return new Response(
        JSON.stringify({
          jobs: [
            {
              name: 'verify',
              status: 'completed',
              conclusion: actionsConclusion,
              steps: [{ name: 'Run allowlisted verification', status: 'completed', conclusion: actionsConclusion }],
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (method === 'POST' && u.endsWith('/pulls')) {
      return new Response(JSON.stringify({ number: 42 }), { status: 201 });
    }
    if (method === 'GET' && u.endsWith('/pulls/42')) {
      return new Response(
        JSON.stringify({
          number: 42,
          html_url: 'https://github.com/tianxin1300/openmanus-v2/pull/42',
          head: { sha: newCommitSha },
          merged: false,
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ error: `Unexpected mock call: ${method} ${u}` }), { status: 500 });
  };
  return { mockFetch, calls, newCommitSha };
}

test('WORKER-SLICE-01: zero node:* imports and zero process.env references', async () => {
  const src = await fs.readFile(path.join(__dirname, '..', 'src', 'worker-slice.js'), 'utf8');
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(codeOnly, /^\s*import\s+.*from\s+['"]node:/m);
  assert.doesNotMatch(codeOnly, /\bprocess\.env\b/);
  assert.doesNotMatch(codeOnly, /\bchild_process\b/);
});

test('WORKER-SLICE-02: status reports cloudflare-worker runtime and fails closed when secrets missing', async () => {
  const { handleSliceWorkerRequest } = await import('../src/worker-slice.js');
  const kv = new MemoryKV();

  const statusRes = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/status'),
    { KV: kv },
    {}
  );
  assert.equal(statusRes.status, 200);
  const status = await statusRes.json();
  assert.equal(status.runtime, 'cloudflare-worker');
  assert.equal(status.transport, 'polling');
  assert.equal(status.executor_kind, 'github-actions-remote');
  assert.equal(status.ai_configured, false);
  assert.equal(status.github.configured, false);

  const runRes = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ instruction: 'add multiply', verify_command: 'node --test' }),
    }),
    { KV: kv, SLICE_GITHUB_TOKEN: 'ghp_dummy_token_000000000000000000', SLICE_GITHUB_REPO: 'tianxin1300/openmanus-v2' },
    {}
  );
  assert.equal(runRes.status, 503);
  const errData = await runRes.json();
  assert.equal(errData.error.code, 'AI_KEY_MISSING');
});

test('WORKER-SLICE-03: optional SLICE_ACCESS_TOKEN enforces Bearer auth on protected routes', async () => {
  const { handleSliceWorkerRequest } = await import('../src/worker-slice.js');
  const kv = new MemoryKV();
  const env = { KV: kv, SLICE_ACCESS_TOKEN: 'secret-token-xyz' };

  const denied = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs'),
    env,
    {}
  );
  assert.equal(denied.status, 401);

  const allowed = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs', {
      headers: { Authorization: 'Bearer secret-token-xyz' },
    }),
    env,
    {}
  );
  assert.equal(allowed.status, 200);
});

test('WORKER-SLICE-04: missing remote workflow fails closed with EXECUTOR_REMOTE_NOT_CONFIGURED', async () => {
  const { handleSliceWorkerRequest } = await import('../src/worker-slice.js');
  const kv = new MemoryKV();
  const { mockFetch } = makeMockFetch({ workflowExists: false });
  const env = {
    KV: kv,
    GEMINI_API_KEY: 'AIzaTestKeyOnlyForUnitTest0000000',
    SLICE_GITHUB_TOKEN: 'ghp_dummy_token_000000000000000000',
    SLICE_GITHUB_REPO: 'tianxin1300/openmanus-v2',
  };

  const res = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ instruction: 'add multiply', verify_command: 'node --test' }),
    }),
    env,
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error.code, 'EXECUTOR_REMOTE_NOT_CONFIGURED');
  assert.equal(body.run.state, 'FAILED');
});

test('WORKER-SLICE-05: full remote chain (Gemini REST -> Git Data API -> Actions -> approval -> PR SHA check)', async () => {
  const { handleSliceWorkerRequest } = await import('../src/worker-slice.js');
  const kv = new MemoryKV();
  const { mockFetch, newCommitSha } = makeMockFetch({ workflowExists: true, actionsConclusion: 'success' });
  const env = {
    KV: kv,
    GEMINI_API_KEY: 'AIzaTestKeyOnlyForUnitTest0000000',
    SLICE_GITHUB_TOKEN: 'ghp_dummy_token_000000000000000000',
    SLICE_GITHUB_REPO: 'tianxin1300/openmanus-v2',
  };

  // 1. Start run (dispatches remote Actions)
  const startRes = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ instruction: 'add multiply', verify_command: 'node --test' }),
    }),
    env,
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(startRes.status, 202);
  const started = await startRes.json();
  assert.equal(started.run.state, 'VERIFYING');
  assert.equal(started.run.git.commit_sha, newCommitSha);
  const runId = started.run.id;

  // 2. Poll events -> syncs completed Actions run -> transitions to AWAITING_APPROVAL
  const pollRes = await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${runId}/events?after=0&mode=poll`),
    env,
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(pollRes.status, 200);
  const polled = await pollRes.json();
  assert.equal(polled.state, 'AWAITING_APPROVAL');
  assert.equal(polled.run.verification.passed, true);
  assert.ok(polled.run.approval.operation_fingerprint.startsWith('fp_'));
  assert.equal(polled.run.approval.can_approve, true);

  // 3. Open PR on trial repo (never merges, SHA matches)
  const prRes = await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${runId}/github-pr`, { method: 'POST' }),
    env,
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(prRes.status, 200);
  const prData = await prRes.json();
  assert.equal(prData.run.github_pr.sha_match, true);
  assert.equal(prData.run.github_pr.merged, false);

  // 4. Wrong fingerprint rejected
  const badApprove = await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${runId}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation_fingerprint: 'fp_bad' }),
    }),
    env,
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(badApprove.status, 403);

  // 5. Correct fingerprint approves and commits to KV baseline
  const okApprove = await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${runId}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation_fingerprint: polled.run.approval.operation_fingerprint }),
    }),
    env,
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(okApprove.status, 200);
  const approved = await okApprove.json();
  assert.equal(approved.run.state, 'APPROVED');
  const mathAfter = await kv.get('slice:workspace:files', { type: 'json' });
  assert.match(mathAfter['src/math.js'], /multiply/);
});

test('WORKER-SLICE-06: path traversal and .env paths rejected cleanly', async () => {
  const { normalizeAndValidateRelPath } = await import('../src/worker-slice.js');
  for (const bad of ['../secret', '/etc/passwd', 'a\\b.js', '.env', '.env.prod', '.git/config', 'node_modules/a.js']) {
    assert.throws(() => normalizeAndValidateRelPath(bad), (err) => err.code === 'POLICY_PATH_DENIED');
  }
  assert.equal(normalizeAndValidateRelPath('src/math.js'), 'src/math.js');
});

test('WORKER-SLICE-07: status and Gemini call unify SLICE_GEMINI_MODEL and default to gemini-3.5-flash-lite', async () => {
  const { handleSliceWorkerRequest } = await import('../src/worker-slice.js');
  const kv = new MemoryKV();
  const { mockFetch, calls } = makeMockFetch({ workflowExists: true, actionsConclusion: 'success' });

  const defaultStatusRes = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/status'),
    { KV: kv, GEMINI_API_KEY: 'AIzaTestKeyOnlyForUnitTest0000000' },
    {}
  );
  const defaultStatus = await defaultStatusRes.json();
  assert.equal(defaultStatus.ai_model, 'gemini-3.5-flash-lite');

  const defaultRunRes = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ instruction: 'add multiply', verify_command: 'node --test' }),
    }),
    {
      KV: kv,
      GEMINI_API_KEY: 'AIzaTestKeyOnlyForUnitTest0000000',
      SLICE_GITHUB_TOKEN: 'ghp_dummy_token_000000000000000000',
      SLICE_GITHUB_REPO: 'tianxin1300/openmanus-v2',
    },
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(defaultRunRes.status, 202);
  const defaultGeminiCall = calls.find((c) => c.url.startsWith('https://generativelanguage.googleapis.com/'));
  assert.match(defaultGeminiCall.url, /\/models\/gemini-3\.5-flash-lite:generateContent$/);

  calls.length = 0;
  const customEnv = {
    KV: kv,
    GEMINI_API_KEY: 'AIzaTestKeyOnlyForUnitTest0000000',
    SLICE_GEMINI_MODEL: 'models/gemini-3.8-flash',
    SLICE_GITHUB_TOKEN: 'ghp_dummy_token_000000000000000000',
    SLICE_GITHUB_REPO: 'tianxin1300/openmanus-v2',
  };
  const customStatus = await (
    await handleSliceWorkerRequest(new Request('https://example.workers.dev/api/slice/status'), customEnv, {})
  ).json();
  assert.equal(customStatus.ai_model, 'gemini-3.8-flash');

  await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ instruction: 'add multiply', verify_command: 'node --test' }),
    }),
    customEnv,
    {},
    { fetchImpl: mockFetch }
  );
  const customGeminiCall = calls.find((c) => c.url.startsWith('https://generativelanguage.googleapis.com/'));
  assert.match(customGeminiCall.url, /\/models\/gemini-3\.8-flash:generateContent$/);
});

test('WORKER-SLICE-08: Actions failure sets FAILED, approval=null, exposes failed step, and UI hides approval', async () => {
  const { handleSliceWorkerRequest } = await import('../src/worker-slice.js');
  const kv = new MemoryKV();
  const { mockFetch } = makeMockFetch({ workflowExists: true, actionsConclusion: 'failure' });
  const env = {
    KV: kv,
    GEMINI_API_KEY: 'AIzaTestKeyOnlyForUnitTest0000000',
    SLICE_GITHUB_TOKEN: 'ghp_dummy_token_000000000000000000',
    SLICE_GITHUB_REPO: 'tianxin1300/openmanus-v2',
  };

  const startRes = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ instruction: 'add docs', verify_command: 'node --test' }),
    }),
    env,
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(startRes.status, 202);
  const { run } = await startRes.json();

  const pollRes = await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${run.id}/events?after=0&mode=poll`),
    env,
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(pollRes.status, 200);
  const polled = await pollRes.json();
  assert.equal(polled.state, 'FAILED');
  assert.equal(polled.run.approval, null);
  assert.equal(polled.run.error.code, 'EXECUTOR_FAILED');
  assert.match(polled.run.error.message, /Run allowlisted verification/);
  assert.deepEqual(polled.run.verification.failed_steps, ['verify / Run allowlisted verification (failure)']);

  const sliceJs = await fs.readFile(path.join(__dirname, '..', 'frontend', 'slice', 'app.js'), 'utf8');
  assert.match(sliceJs, /isBlockedFailure/);
  assert.match(sliceJs, /6\. 未进入审批/);
});

test('WORKER-SLICE-09: zero KV writes on read/unchanged polls and minimal KV writes per full run', async () => {
  const { handleSliceWorkerRequest } = await import('../src/worker-slice.js');
  const kv = new MemoryKV();
  let actionsPollCount = 0;
  const baseMock = makeMockFetch({ workflowExists: true, actionsConclusion: 'success' });
  const newCommitSha = baseMock.newCommitSha;

  const steppedFetch = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'GET' && u.includes('/actions/runs?branch=')) {
      actionsPollCount += 1;
      if (actionsPollCount === 1) {
        return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
      }
      if (actionsPollCount <= 3) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              { id: 777, head_sha: newCommitSha, status: 'queued', conclusion: null, html_url: 'https://github.com/tianxin1300/openmanus-v2/actions/runs/777' },
            ],
          }),
          { status: 200 }
        );
      }
      if (actionsPollCount <= 10) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              { id: 777, head_sha: newCommitSha, status: 'in_progress', conclusion: null, html_url: 'https://github.com/tianxin1300/openmanus-v2/actions/runs/777' },
            ],
          }),
          { status: 200 }
        );
      }
    }
    return baseMock.mockFetch(url, init);
  };

  const env = {
    KV: kv,
    GEMINI_API_KEY: 'AIzaTestKeyOnlyForUnitTest0000000',
    SLICE_GITHUB_TOKEN: 'ghp_dummy_token_000000000000000000',
    SLICE_GITHUB_REPO: 'tianxin1300/openmanus-v2',
  };

  // Read-only endpoints do 0 KV writes
  await handleSliceWorkerRequest(new Request('https://example.workers.dev/api/slice/status'), env, {});
  await handleSliceWorkerRequest(new Request('https://example.workers.dev/api/slice/workspace/files'), env, {});
  assert.equal(kv.putKeys.length, 0);

  // Start run -> 3 writes (slice:run, slice:index, slice:audit)
  const startRes = await handleSliceWorkerRequest(
    new Request('https://example.workers.dev/api/slice/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ instruction: 'add multiply', verify_command: 'node --test' }),
    }),
    env,
    {},
    { fetchImpl: steppedFetch }
  );
  assert.equal(startRes.status, 202);
  const { run } = await startRes.json();
  assert.equal(kv.putKeys.length, 3);

  // Poll 1: not yet listed -> 0 writes
  await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${run.id}/events?after=0&mode=poll`),
    env,
    {},
    { fetchImpl: steppedFetch }
  );
  assert.equal(kv.putKeys.length, 3);

  // Poll 2: actions_run_id first discovered (queued) -> 1 write (slice:run only)
  await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${run.id}/events?after=0&mode=poll`),
    env,
    {},
    { fetchImpl: steppedFetch }
  );
  assert.equal(kv.putKeys.length, 4);

  // Polls 3..10: status queued/in_progress with same actions_run_id -> 0 writes, live status returned
  let latestPoll;
  for (let i = 3; i <= 10; i += 1) {
    const r = await handleSliceWorkerRequest(
      new Request(`https://example.workers.dev/api/slice/runs/${run.id}/events?after=0&mode=poll`),
      env,
      {},
      { fetchImpl: steppedFetch }
    );
    latestPoll = await r.json();
    assert.equal(kv.putKeys.length, 4);
  }
  assert.equal(latestPoll.state, 'VERIFYING');
  assert.equal(latestPoll.run.verification.actions_status, 'in_progress');

  // Poll 11: Actions completed -> 3 writes (slice:run, slice:index, slice:audit) -> total 7 writes
  const doneRes = await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${run.id}/events?after=0&mode=poll`),
    env,
    {},
    { fetchImpl: steppedFetch }
  );
  const done = await doneRes.json();
  assert.equal(done.state, 'AWAITING_APPROVAL');
  assert.equal(kv.putKeys.length, 7);

  // Open PR -> 2 writes (slice:run, slice:audit; slice:index untouched since state unchanged) -> total 9
  const prRes = await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${run.id}/github-pr`, { method: 'POST' }),
    env,
    {},
    { fetchImpl: steppedFetch }
  );
  assert.equal(prRes.status, 200);
  assert.equal(kv.putKeys.length, 9);

  // Approve -> 4 writes (slice:workspace:files, slice:run, slice:index, slice:audit) -> total 13
  const approveRes = await handleSliceWorkerRequest(
    new Request(`https://example.workers.dev/api/slice/runs/${run.id}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation_fingerprint: done.run.approval.operation_fingerprint }),
    }),
    env,
    {},
    { fetchImpl: steppedFetch }
  );
  assert.equal(approveRes.status, 200);
  assert.equal(kv.putKeys.length, 13);
});



