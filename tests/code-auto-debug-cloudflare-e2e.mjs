import fs from 'node:fs';

const workerUrl = String(process.env.WORKER_URL || '').replace(/\/$/, '');
const token = process.env.WORKER_TEST_TOKEN || '';
const repo = process.env.GITHUB_REPOSITORY || 'tianxin1300/openmanus-gateway';
const githubToken = process.env.GITHUB_TOKEN || '';
const bootstrapSecret = process.env.BOOTSTRAP_SECRET || '';
const testUser = process.env.TEST_USER || '';
const refManifest = process.env.E2E_REF_MANIFEST || '/tmp/code-auto-debug-e2e-refs.tsv';
const deadline = Date.now() + 18 * 60 * 1000;

if (!workerUrl || !token || !githubToken || !bootstrapSecret || !testUser) throw new Error('Missing isolated Worker E2E configuration');

const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const redact = value => {
  let text = String(value || '');
  for (const [secret, label] of [[token, 'worker-token'], [bootstrapSecret, 'bootstrap-secret'], [githubToken, 'github-token'], [process.env.OPENROUTER_KEYS || '', 'openrouter-keys']]) {
    if (secret) text = text.replaceAll(secret, '[redacted-' + label + ']');
  }
  return text.slice(0, 400);
};
const api = async (path, options = {}) => {
  const { retryTransient = false, ...fetchOptions } = options;
  const maxAttempts = 60;
  let response = null, raw = '', body = {};
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = await fetch(workerUrl + path, { ...fetchOptions, headers: { ...headers, ...(fetchOptions.headers || {}) } });
      raw = await response.text().catch(() => '');
      try { body = JSON.parse(raw); } catch { body = {}; }
    } catch (error) {
      if (retryTransient && attempt < maxAttempts) { await sleep(2000); continue; }
      throw new Error('Worker API ' + path + ' transport failure after ' + attempt + ' attempt(s): ' + redact(error && error.message));
    }
    if (response.ok) return body;
    const isEdgeHtml404 = response.status === 404 &&
      ((response.headers.get("content-type") || "").includes("text/html") || /^\\s*<!doctype html/i.test(raw));
    const shouldRetry = isEdgeHtml404 || (retryTransient && [404, 500, 502, 503, 504].includes(response.status));
    if (shouldRetry && attempt < maxAttempts) {
      await sleep(2000);
      continue;
    }
    throw new Error('Worker API ' + path + ' returned HTTP ' + response.status + ' after ' + attempt + ' attempt(s): ' + redact(body.msg || body.reply || raw || 'empty response'));
  }
  throw new Error('Worker API ' + path + ' did not return a response after ' + maxAttempts + ' attempts.');
};
const recordedRefs = new Map();
const savePendingBranch = async branch => {
  if (!branch) return;
  if (!/^code\/[A-Za-z0-9._/-]+$/.test(branch)) throw new Error('Refusing to record a branch outside the code/ namespace.');
  const readRef = async name => {
    const refPath = name.split('/').map(encodeURIComponent).join('/');
    const response = await fetch('https://api.github.com/repos/' + repo + '/git/ref/heads/' + refPath, {
      headers: { Authorization: 'Bearer ' + githubToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Could not verify E2E branch provenance (HTTP ' + response.status + ').');
    const ref = await response.json();
    const sha = String(ref.object && ref.object.sha || '');
    if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error('GitHub returned an invalid E2E branch SHA.');
    return sha;
  };
  const [sha, baseSha] = await Promise.all([
    readRef(branch),
    readRef(process.env.CODE_BASE_BRANCH || 'main')
  ]);
  if (!sha) return;
  if (!baseSha) throw new Error('The recorded E2E task base branch no longer exists.');
  const runKey = `${process.env.GITHUB_RUN_ID || 'unknown'}-${process.env.GITHUB_RUN_ATTEMPT || '1'}`;
  const recordKey = `${sha}\t${baseSha}`;
  if (recordedRefs.get(branch) === recordKey) return;
  recordedRefs.set(branch, recordKey);
  const record = [
    branch, sha, runKey, '.github/workflows/code-auto-debug-cloudflare-e2e.yml',
    process.env.CODE_BASE_BRANCH || 'main', baseSha,
    'automatic-repair and Workbench editor E2E', 'isolated code-mode task'
  ];
  fs.appendFileSync(refManifest, record.join('\t') + '\n', { encoding: 'utf8', mode: 0o600 });
};

async function waitForPreview(branch, pendingId) {
  const requestId = 'preview-' + String(pendingId).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80);
  const end = Date.now() + 10 * 60 * 1000;
  while (Date.now() < end) {
    const url = new URL('https://api.github.com/repos/' + repo + '/actions/runs');
    url.searchParams.set('branch', branch);
    url.searchParams.set('event', 'workflow_dispatch');
    url.searchParams.set('per_page', '30');
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + githubToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    });
    if (response.ok) {
      const data = await response.json();
      const run = (data.workflow_runs || []).find(item => String(item.name || '').includes(requestId));
      if (run && run.status === 'completed') return run.conclusion;
    }
    await sleep(5000);
  }
  return 'not-observed';
}

let seedResponse, seedAttempts = 0, seedFailureBody = '';
while (seedAttempts < 60) {
  seedAttempts++;
  seedResponse = await fetch(workerUrl + '/__e2e/seed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-E2E-Secret': bootstrapSecret },
    body: JSON.stringify({ token, user: testUser })
  });
  if (!seedResponse.ok) seedFailureBody = await seedResponse.clone().text().catch(() => '');
  if (seedResponse.ok || ![403, 404, 500, 502, 503, 504].includes(seedResponse.status)) break;
  await sleep(1000);
}
if (!seedResponse || !seedResponse.ok) {
  const safeBody = seedFailureBody
    .replaceAll(token, '[redacted-token]')
    .replaceAll(bootstrapSecret, '[redacted-bootstrap-secret]')
    .replaceAll(githubToken, '[redacted-github-token]')
    .slice(0, 400);
  throw new Error('Could not seed isolated Worker test identity after up to 120 seconds (' + seedAttempts + ' attempts): HTTP ' +
    (seedResponse && seedResponse.status || 'no response') + (safeBody ? '; response=' + safeBody : ''));
}
console.log('PASS: isolated Worker bootstrap identity seeded' + (seedAttempts > 1 ? ' after ' + seedAttempts + ' readiness attempts' : '') + '.');

const sourceUrl = new URL('https://api.github.com/repos/' + repo + '/contents/frontend/devrun.js');
sourceUrl.searchParams.set('ref', process.env.CODE_BASE_BRANCH || 'main');
const sourceResponse = await fetch(sourceUrl, {
  headers: { Authorization: 'Bearer ' + githubToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
});
if (!sourceResponse.ok) throw new Error('Could not fetch target application source: HTTP ' + sourceResponse.status);
const sourceData = await sourceResponse.json();
const sourceText = Buffer.from(sourceData.content || '', 'base64').toString('utf8');
const testUrl = new URL('https://api.github.com/repos/' + repo + '/contents/tests/code-auto-debug.test.cjs');
testUrl.searchParams.set('ref', process.env.CODE_BASE_BRANCH || 'main');
const testResponse = await fetch(testUrl, {
  headers: { Authorization: 'Bearer ' + githubToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
});
if (!testResponse.ok) throw new Error('Could not fetch unchanged acceptance test: HTTP ' + testResponse.status);
const testData = await testResponse.json();
const devrunGuard = /if\s*\(window\.__omDev\)\s*return;/;
if (!devrunGuard.test(sourceText)) throw new Error('The expected devrun idempotency guard is missing from the base source.');
if (!testData.sha) throw new Error('Could not capture the baseline acceptance-test SHA.');

const guardLine = sourceText.split('\n').find(line => devrunGuard.test(line));
if (!guardLine) throw new Error('Could not isolate the devrun guard line for the repair task.');
const request = [
  '请只修改 frontend/devrun.js，不要修改任何测试文件。',
  '把初始化保护条件 if (window.__omDev) return; 临时改成 if (!window.__omDev) return;，其他代码保持不变。',
  '这是隔离自动调试验收的真实产品代码故障注入：现有 tests/code-auto-debug.test.cjs 中的 P2-AUTO-E2E-001 明确验证正确的幂等初始化保护，故意改错后 npm test 必须失败。',
  '不要新增、删除或修改测试，不要修改其他文件，不要推送到 main；任务只留在当前临时分支，后续自动调试 Agent 必须修复 frontend/devrun.js。',
  '下面给出唯一需要替换的原始代码行，SEARCH 块必须逐字匹配该行。',
  '--- BEGIN exact guard line ---',
  guardLine,
  '--- END exact guard line ---'
].join('\n');

const started = await api('/v1/chat/completions', {
  method: 'POST',
  retryTransient: true,
  body: JSON.stringify({
    model: 'chat-work-e2e',
    stream: false,
    code_mode: true,
    code_project: '聚合体',
    messages: [{ role: 'user', content: request }]
  })
});
const chatReply = String(started.choices && started.choices[0] && started.choices[0].message && started.choices[0].message.content || '');
if (!chatReply || /未登录|CODE_REPOS 授权白名单/.test(chatReply)) {
  throw new Error('Homepage chat completion did not hand the request to Code Mode: ' + chatReply.slice(0, 400));
}
console.log('PASS: real OpenAI-compatible homepage chat completion entered the selected project Agent.');
const overview = await api('/api/code/project-context?repo=' + encodeURIComponent(repo), { retryTransient: true });
if (!overview.ok || !overview.context || overview.context.path !== 'PROJECT_CONTEXT.md') {
  throw new Error('Real Worker did not persist and expose PROJECT_CONTEXT.md before Agent execution');
}
if (!overview.context.content || !overview.context.content.includes('## 项目用途') ||
    !overview.context.content.includes('## 完整文件结构') ||
    Number(overview.context.file_count || 0) < 1) {
  throw new Error('Project overview content is incomplete or missing the full repository tree');
}
console.log('PASS: real Worker generated and exposed the project overview before the Agent task.');

let lastPending = null, autoDebugDone = false;
while (Date.now() < deadline) {
  const state = await api('/api/code/pending?repo=' + encodeURIComponent(repo));
  const pending = state.pending;
  if (pending) {
    lastPending = pending;
    await savePendingBranch(pending.branch);
    console.log('Auto-debug state:', JSON.stringify({
      status: pending.status,
      attempts: pending.auto_debug && pending.auto_debug.attempts,
      max_attempts: pending.auto_debug && pending.auto_debug.max_attempts,
      verification: pending.auto_debug && pending.auto_debug.status,
      last_error: pending.auto_debug && pending.auto_debug.last_error || "",
      failed_step: pending.auto_debug && pending.auto_debug.failed_step || "",
      error_lines: pending.auto_debug && Array.isArray(pending.auto_debug.error_lines) ? pending.auto_debug.error_lines.slice(0, 8) : []
    }));
    if (pending.status === 'awaiting_approval' && pending.auto_debug && pending.auto_debug.status === 'passed') {
      if (Number(pending.auto_debug.attempts || 0) < 1) throw new Error('Injected application regression passed without an automatic repair attempt');
      if (pending.baseBranch !== process.env.CODE_BASE_BRANCH) throw new Error('Task branch did not use the isolated E2E base branch');
      const changedPaths = [...new Set((pending.edits || []).map(edit => String(edit.path || '')))];
      if (!Array.isArray(pending.edits) || !pending.edits.length || changedPaths.length !== 1 || changedPaths[0] !== 'frontend/devrun.js') {
        throw new Error('The injected task must change only frontend/devrun.js; refusing a test-file repair.');
      }
      const repairedFileUrl = new URL('https://api.github.com/repos/' + repo + '/contents/frontend/devrun.js');
      repairedFileUrl.searchParams.set('ref', pending.branch);
      const repairedFileResponse = await fetch(repairedFileUrl, {
        headers: { Authorization: 'Bearer ' + githubToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
      });
      if (!repairedFileResponse.ok) throw new Error('Could not inspect repaired devrun application file: HTTP ' + repairedFileResponse.status);
      const repairedFileData = await repairedFileResponse.json();
      const repairedFileText = Buffer.from(repairedFileData.content || '', 'base64').toString('utf8');
      if (!devrunGuard.test(repairedFileText)) {
        throw new Error('Automatic repair did not restore the devrun idempotency guard in application code.');
      }
      const repairedTestUrl = new URL('https://api.github.com/repos/' + repo + '/contents/tests/code-auto-debug.test.cjs');
      repairedTestUrl.searchParams.set('ref', pending.branch);
      const repairedTestResponse = await fetch(repairedTestUrl, {
        headers: { Authorization: 'Bearer ' + githubToken, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
      });
      if (!repairedTestResponse.ok) throw new Error('Could not verify the original auto-debug acceptance test remained intact: HTTP ' + repairedTestResponse.status);
      const repairedTestData = await repairedTestResponse.json();
      if (repairedTestData.sha !== testData.sha) {
        throw new Error('Automatic repair modified the acceptance test; expected the exact original test blob SHA.');
      }
      const previewConclusion = await waitForPreview(pending.branch, pending.id);
      console.log('Task branch Pages Preview conclusion:', previewConclusion);
      if (previewConclusion !== 'success') throw new Error('Task branch Pages Preview did not pass: ' + previewConclusion);
      if (!pending.task_id) throw new Error('Auto-debug pending task did not expose its task_id; refusing an unbound discard.');
      const discarded = await api('/api/code/confirm', {
        method: 'POST',
        body: JSON.stringify({
          repo, task_id: pending.task_id, pending_id: pending.id, version: pending.version,
          project: pending.project, operation_id: 'auto-debug-e2e-discard-' + Date.now(), yes: false, confirm_delete: true
        })
      });
      if (!discarded.ok || !discarded.discarded) throw new Error('Could not safely discard the repaired temporary branch: ' + String(discarded.reply || discarded.msg || 'unknown'));
      console.log('PASS: real Worker + real OpenRouter restored the broken devrun idempotency guard; original acceptance test SHA unchanged; verification rerun succeeded and temporary branch discarded.');
      autoDebugDone = true;
      break;
    }
  } else if (state.auto_debug_result) {
    await savePendingBranch(state.auto_debug_result.branch);
    console.log('Auto-debug final failure:', JSON.stringify({
      message: state.auto_debug_result.message || "",
      failed_step: state.auto_debug_result.failed_step || "",
      error_lines: Array.isArray(state.auto_debug_result.error_lines) ? state.auto_debug_result.error_lines.slice(0, 12) : []
    }));
    throw new Error('Automatic repair ended without a passing verification: ' + String(state.auto_debug_result.message || 'rollback'));
  }
  await sleep(5000);
}
if (!autoDebugDone) {
  if (lastPending) await savePendingBranch(lastPending.branch);
  throw new Error('Timed out waiting for real automatic repair; last state=' + JSON.stringify({
    status: lastPending && lastPending.status,
    attempts: lastPending && lastPending.auto_debug && lastPending.auto_debug.attempts,
    last_error: lastPending && lastPending.auto_debug && lastPending.auto_debug.last_error
  }));
}

console.log('Starting real Workbench editor backend acceptance.');
const filePath = 'frontend/devrun.js';
const workbench = await api('/api/code/branch/create', {
  method: 'POST',
  body: JSON.stringify({
    repo, project: 'workbench-editor-e2e', base: process.env.CODE_BASE_BRANCH,
    task_objective: 'Verify isolated editor save and verification stay within the authorized file scope in ' + filePath
  })
});
if (!workbench.ok || !workbench.active || !workbench.branch) {
  throw new Error('Workbench could not create its isolated editor branch: ' + String(workbench.msg || 'unknown response'));
}
await savePendingBranch(workbench.branch);
const workbenchState = await api('/api/code/branch/current?repo=' + encodeURIComponent(repo));
if (!workbenchState.active || workbenchState.branch !== workbench.branch || !workbenchState.task_id) {
  throw new Error('Workbench branch did not expose its bound task_id; refusing unbound file operations.');
}
const workbenchTaskId = workbenchState.task_id;
const original = await api('/api/code/file?repo=' + encodeURIComponent(repo) + '&path=' + encodeURIComponent(filePath) + '&ref=' + encodeURIComponent(workbench.branch));
if (!original.ok || !original.exists || !/^[0-9a-f]{40}$/i.test(String(original.sha || ''))) {
  throw new Error('Workbench could not read the file and SHA from its isolated branch');
}
const editedContent = String(original.content || '') + '\n\n// mobile workbench editor E2E\n';
const saved = await api('/api/code/branch/save-file', {
  method: 'POST',
  body: JSON.stringify({ repo, branch: workbench.branch, task_id: workbenchTaskId, path: filePath, content: editedContent, sha: original.sha, message: 'E2E: verify mobile workbench editor save' })
});
if (!saved.ok || !saved.saved || !saved.audit_saved || !/^[0-9a-f]{40}$/i.test(String(saved.sha || ''))) {
  throw new Error('Workbench editor save or operator audit did not complete: ' + String(saved.msg || saved.audit_warning || 'unknown response'));
}
const reread = await api('/api/code/file?repo=' + encodeURIComponent(repo) + '&path=' + encodeURIComponent(filePath) + '&ref=' + encodeURIComponent(workbench.branch));
if (reread.content !== editedContent || reread.sha !== saved.sha) {
  throw new Error('Workbench saved content did not round-trip on the temporary branch');
}
console.log('PASS: real Worker saved and reread the edited file on an isolated branch with operator audit.');

const verification = await api('/api/code/verify', {
  method: 'POST',
  body: JSON.stringify({ repo, ref: workbench.branch, task_id: workbenchTaskId, confirm_command: true })
});
if (!verification.ok || !verification.request_id) throw new Error('Workbench could not start verification for the edited branch');
let verifyState = null;
const verifyDeadline = Date.now() + 10 * 60 * 1000;
while (Date.now() < verifyDeadline) {
  verifyState = await api('/api/code/verify');
  if (verifyState.state === 'success') break;
  if (verifyState.state === 'failure') throw new Error('Workbench verification failed: ' + (verifyState.error_lines || []).join(' | '));
  await sleep(5000);
}
if (!verifyState || verifyState.state !== 'success') throw new Error('Workbench verification timed out: ' + JSON.stringify(verifyState && { state: verifyState.state, request_id: verifyState.request_id }));
console.log('PASS: Workbench editor Run/Verify dispatched GitHub Actions and received a real passing result.');

const workbenchDiscard = await api('/api/code/branch/discard', {
  method: 'POST',
  body: JSON.stringify({ repo, branch: workbench.branch, task_id: workbenchTaskId, confirm_delete: true })
});
if (!workbenchDiscard.ok || !workbenchDiscard.discarded || !workbenchDiscard.main_untouched) {
  throw new Error('Workbench temporary editor branch cleanup failed: ' + String(workbenchDiscard.msg || 'unknown response'));
}
console.log('PASS: Workbench editor temporary branch discarded; main remained untouched.');
