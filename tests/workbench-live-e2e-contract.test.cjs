'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const live = fs.readFileSync(path.join(__dirname, 'workbench-live-unique-cases.mjs'), 'utf8');
const e2e = fs.readFileSync(path.join(__dirname, 'workbench-cloudflare-e2e.mjs'), 'utf8');
const wrapper = fs.readFileSync(path.join(__dirname, 'workbench-cloudflare-e2e-worker.mjs'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/workbench-cloudflare-e2e.yml'), 'utf8');
const projectWorkflow = fs.readFileSync(path.join(root, '.github/workflows/test-project.yml'), 'utf8');
const autoDebugWorkflow = fs.readFileSync(path.join(root, '.github/workflows/code-auto-debug-cloudflare-e2e.yml'), 'utf8');
const runtimeE2E = fs.readFileSync(path.join(__dirname, 'workbench-cloudflare-e2e.mjs'), 'utf8');
const autoDebugE2E = fs.readFileSync(path.join(__dirname, 'code-auto-debug-cloudflare-e2e.mjs'), 'utf8');
const mobile = fs.readFileSync(path.join(__dirname, 'workbench-mobile-preview.spec.cjs'), 'utf8');

test('WB3-CONTRACT-001: live matrix declares 110 cases and all four isolated suites', () => {
  for (const name of ['runOnlineCases', 'runRaceCases', 'runRecoveryCases', 'runProjectCases']) assert.ok(e2e.includes('await ' + name + '(liveCtx)'));
  assert.match(e2e, /expectedLiveAttempts\s*=\s*110/);
  assert.match(live, /WB3-ONLINE-030/);
  assert.match(live, /WB3-RACE-020/);
  assert.match(live, /WB3-RECOVER-015/);
  assert.ok(live.includes('liveCase("WB3-PROJECT-" + id'));
  assert.ok(live.includes('["025", "foo..bar", "", true]'));
});

test('WB3-CONTRACT-002: destructive live E2E requests carry explicit confirmations', () => {
  assert.match(e2e, /confirm_merge:\s*true/);
  assert.match(e2e, /confirm_delete:\s*true/);
  assert.match(e2e, /requestBody = \{ \.\.\.body, task_id: active\.task_id \}/);
  assert.match(live, /confirm_rollback:\s*true/);
  assert.match(live, /confirm_delete:\s*true/);
});

test('WB3-CONTRACT-003: E2E-only DO and KV inspection routes require the ephemeral secret', () => {
  assert.ok(wrapper.includes('url.pathname.startsWith("/__e2e/")'));
  assert.ok(wrapper.includes('const providedSecret = request.headers.get("x-workbench-e2e") || ""'));
  assert.ok(wrapper.includes('providedSecret !== env.WORKBENCH_E2E_SECRET'));
  assert.ok(wrapper.includes('env.CODE_CLAIMS.idFromName("e2e:" + scopeRepo + ":" + scope)'));
  assert.ok(wrapper.includes('env.KV.list({ prefix: "code:history" })'));
});

test('WB3-CONTRACT-004: Cloudflare runtime E2E is manual-only and provisions disposable Worker/KV resources', () => {
  assert.match(workflow, /on:\s*workflow_dispatch/);
  assert.doesNotMatch(workflow, /on:\s*\n\s*pull_request/);
  assert.match(workflow, /openmanus-wb-e2e-/);
  assert.match(workflow, /WORKER_NAME="openmanus-wb-e2e-/);
  assert.match(workflow, /WORKER_TEST_TOKEN=/);
  assert.match(workflow, /WORKBENCH_E2E_SECRET=/);
  assert.match(workflow, /KV_NAMESPACE_ID=/);
  assert.match(workflow, /if:\s*always\(\)/);
});

test('WB3-CONTRACT-008: live runtime readiness verifies both Durable Objects and real KV', () => {
  assert.match(wrapper, /\/__e2e\/kv\/probe/);
  assert.match(wrapper, /\/__e2e\/do\/workbench-state/);
  assert.match(e2e, /\/__e2e\/kv\/probe/);
  assert.match(e2e, /\/__e2e\/do\/workbench-state\?repo=/);
  assert.match(e2e, /doResponse\.ok[\s\S]*?workbenchResponse\.ok[\s\S]*?kvResponse\.ok/);
});

test('WB3-CONTRACT-007: Cloudflare Worker readiness allows edge deployment propagation', () => {
  assert.match(e2e, /attempt <= 60/);
  assert.match(e2e, /after 120 seconds/);
});

test('WB3-CONTRACT-006: live KV branch-state assertions wait for propagation after create and discard', () => {
  assert.match(live, /async function waitForCurrent\(worker, repo, predicate, description, timeoutMs = 15000\)/);
  assert.match(live, /waitForCurrent\(worker, repo, \(state\) => state\.active && state\.branch === created\.branch/);
  assert.match(live, /waitForCurrent\(worker, repo, \(state\) => !state\.active/);
});

test('WB3-CONTRACT-005: runtime E2E verifies main SHA and cleans all disposable refs', () => {
  assert.match(e2e, /const mainBefore = .*git\/ref\/heads\/main/);
  assert.match(e2e, /assert\.equal\(mainAfter, mainBefore/);
  assert.match(e2e, /for \(const branch of \[\.\.\.extraBranches\]\.reverse\(\)\)/);
  assert.match(e2e, /await deleteRef\(baseBranch\)/);
});


test('WB3-CONTRACT-011: every mobile browser root navigation uses the CI-local app, not Pages Preview', () => {
  assert.match(mobile, /async function gotoReadyPreview\(page\)/);
  assert.match(mobile, /const baseUrl = process\.env\.PLAYWRIGHT_BASE_URL/);
  assert.match(mobile, /host !== '127\.0\.0\.1' && host !== 'localhost'/);
  assert.match(mobile, /page\.goto\(baseUrl, \{ waitUntil: 'domcontentloaded' \}\)/);
  assert.match(mobile, /response\.status\(\), 'local Gateway server must return HTTP 200'/);
  assert.doesNotMatch(mobile, /waitForPagesPreview|https:\/\/.*pages\.dev/);
  assert.match(mobile, /await gotoReadyPreview\(page\)/);
});


test('WB3-CONTRACT-009: Code Auto Debug retries transient chat-route readiness and redacts response bodies', () => {
  assert.match(autoDebugE2E, /retryTransient = false/);
  assert.match(autoDebugE2E, /const maxAttempts = 60/);
  assert.match(autoDebugE2E, /retryTransient: true/);
  assert.match(autoDebugE2E, /response\.text\(\)/);
  assert.match(autoDebugE2E, /const isEdgeHtml404 = response\.status === 404/);
  assert.match(autoDebugE2E, /const shouldRetry = isEdgeHtml404/);
  assert.match(autoDebugE2E, /replaceAll\(secret, '\[redacted-'/);
  assert.match(autoDebugE2E, /Worker API ' \+ path \+ ' returned HTTP/);
});

test('WB3-CONTRACT-013: isolated Worker bootstrap and transient API retries cover edge propagation', () => {
  assert.match(autoDebugE2E, /const maxAttempts = 60/);
  assert.match(autoDebugE2E, /while \(seedAttempts < 60\)/);
  assert.match(autoDebugE2E, /after up to 120 seconds/);
});

test('WB3-CONTRACT-012: project overview readiness retries transient generation responses', () => {
  assert.match(autoDebugE2E, /api\('\/api\/code\/project-context\?repo=' \+ encodeURIComponent\(repo\), \{ retryTransient: true \}\)/);
});

test('WB3-CONTRACT-010: branch API retries only the transient Durable Object Worker-not-found response', () => {
  assert.ok(e2e.includes('const transientDurableObjectWorkerNotFound = response.status === 500'));
  assert.ok(e2e.includes("path.startsWith('/api/code/branch/')"));
  assert.ok(e2e.includes('/Worker not found/i.test'));
  assert.ok(e2e.includes('edgeScriptNotFound || edgePageNotFound || transientDurableObjectWorkerNotFound'));
  assert.ok(e2e.includes('attempt < 6'));
});

test('WB3-CONTRACT-014: GitHub lifecycle E2E marks exact refs and reclaims them after cancellation', () => {
  assert.match(projectWorkflow, /workbench-e2e-owner:\$\{owner\}\/\$\{repo\}:\$\{runKey\}/);
  assert.match(projectWorkflow, /cleanup-l3-artifacts:[\s\S]*?if:\s*\$\{\{\s*always\(\)\s*\}\}/);
  assert.match(projectWorkflow, /await github\.rest\.git\.deleteRef\(\{\s*owner,\s*repo,\s*ref: `heads\/\$\{branch\}`\s*\}\)/);
  assert.match(projectWorkflow, /openPRs\.some\(pr =>[\s\S]*?pr\.head\.ref === branch[\s\S]*?pr\.base\.ref === branch/);
  assert.doesNotMatch(projectWorkflow, /45987441179-1-(?:head|base)/);
  assert.match(runtimeE2E, /test: E2E branch owner \$\{runId\}/);
  assert.match(runtimeE2E, /recordRef\(branch, sha, baseRef, baseSha\)/);
  assert.match(workflow, /Reclaim exact run-owned GitHub test refs after interruption[\s\S]*?if: always\(\)/);
  assert.match(workflow, /E2E_REF_MANIFEST:/);
  assert.match(autoDebugE2E, /record\.join\('\\t'\) \+ '\\n'/);
  assert.match(autoDebugWorkflow, /Reclaim exact run-owned task refs[\s\S]*?if: always\(\)/);
  assert.match(autoDebugWorkflow, /cleanup-e2e-trigger-ref:[\s\S]*?if:\s*\$\{\{\s*always\(\)\s*\}\}/);
  assert.match(autoDebugWorkflow, /context\.payload\.created !== true/);
  assert.match(autoDebugWorkflow, /latest\.data\.commit\.sha !== context\.sha/);
  assert.match(autoDebugWorkflow, /latest\.data\.commit\.sha !== record\.sha/);
});