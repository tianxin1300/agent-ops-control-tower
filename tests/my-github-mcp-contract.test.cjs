'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto, createHmac } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const workerPromise = import('../integrations/my-github-mcp/worker.js').then(m => m.default);
const secret = 'mcp-dispatch-test-secret';
const requestId = 'mcp-test-req-0001';
async function workflowContentResponse(url) {
  const files = {
    ".github/workflows/controlled-workflow-dispatch-relay.yml": fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8'),
    ".github/workflows/workbench-github-write.yml": fs.readFileSync(path.join(__dirname, '../.github/workflows/workbench-github-write.yml'), 'utf8'),
    ".github/workflows/verify-project.yml": fs.readFileSync(path.join(__dirname, '../.github/workflows/verify-project.yml'), 'utf8'),
    ".github/workflows/test-project.yml": fs.readFileSync(path.join(__dirname, '../.github/workflows/test-project.yml'), 'utf8'),
    "scripts/workbench-github-write-validate.py": fs.readFileSync(path.join(__dirname, '../scripts/workbench-github-write-validate.py'), 'utf8'),
    "scripts/runner-log-stream.py": fs.readFileSync(path.join(__dirname, '../scripts/runner-log-stream.py'), 'utf8')
  };
  const filename = Object.keys(files).find(name => url.pathname.endsWith('/contents/' + name));
  if (!filename) return null;
  const bytes = new TextEncoder().encode(files[filename]);
  const prefix = new TextEncoder().encode('blob ' + bytes.length + String.fromCharCode(0));
  const payload = new Uint8Array(prefix.length + bytes.length);
  payload.set(prefix); payload.set(bytes, prefix.length);
  const digest = new Uint8Array(await webcrypto.subtle.digest('SHA-1', payload));
  const sha = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return new Response(JSON.stringify({ encoding: 'base64', content: btoa(binary), sha }), { status: 200 });
}
const context = {
  aud: 'my-github-mcp',
  iat: Math.floor(Date.now() / 1000),
  exp: Math.floor(Date.now() / 1000) + 60,
  user: 'user-a',
  installation_id: '9001',
  installation_token: 'installation-token-a',
  repo: 'tianxin1300/openmanus-gateway',
  task_id: 'task-mcp-test-0001',
  request_id: requestId,
  operation: 'update_file',
  branch: 'code/mcp-test',
  base_ref: 'main',
  expected_head_sha: 'a'.repeat(40),
  expected_blob_sha: 'b'.repeat(40),
  allowed_paths: ['README.md'],
  confirmed: false
};

function storedZip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(value);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    local.push(localHeader, nameBytes, data);
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    central.push(centralHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + data.length;
  }
  const centralBuffer = Buffer.concat(central);
  const localBuffer = Buffer.concat(local);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(localBuffer.length, 16);
  return Buffer.concat([localBuffer, centralBuffer, end]);
}

function runRelayValidation(overrides = {}) {
  const relay = fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');
  const match = relay.match(/python3 - <<'PY'\n([\s\S]*?)\n\s+PY/);
  assert.ok(match, 'the real Relay validation script must be present in the workflow');
  const script = match[1].replace(/^          /gm, '');
  const output = require('node:os').tmpdir() + '/relay-validation-' + process.pid + '-' + Math.random().toString(16).slice(2);
  const env = {
    ...process.env,
    EVENT_NAME: 'workflow_dispatch',
    CURRENT_REPOSITORY: 'tianxin1300/openmanus-gateway',
    MANUAL_WORKFLOW: 'verify-project.yml',
    MANUAL_REF: 'main',
    MANUAL_INPUTS: JSON.stringify({ ref: 'main' }),
    MANUAL_REQUEST_ID: 'relay-test-0001',
    GITHUB_RUN_ID: '123456789',
    TRIGGER_ACTOR: 'tianxin1300',
    COMMENT_BODY: '',
    COMMENT_NUMBER: '',
    COMMENT_IS_PULL_REQUEST: '',
    COMMENT_ASSOCIATION: '',
    GITHUB_OUTPUT: output,
    ...overrides
  };
  try {
    const result = spawnSync('python3', ['-c', script], { encoding: 'utf8', env, timeout: 5000 });
    return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
  } finally {
    try { fs.unlinkSync(output); } catch {}
  }
}
function signedHeaders(value = context) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return {
    Authorization: 'Bearer ' + secret,
    'X-Openmanus-Context': payload,
    'X-Openmanus-Signature': signature,
    'Content-Type': 'application/json'
  };
}
function rpc(method, params, headers = signedHeaders()) {
  return new Request('https://mcp.test/mcp?access_token=' + encodeURIComponent(secret), {
    method: 'POST', headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
}
test('my-github-mcp preserves original tool names and parameter schemas', async () => {
  const worker = await workerPromise;
  const response = await worker.fetch(rpc('tools/list', {}), { MCP_DISPATCH_TOKEN: secret }, {});
  const payload = await response.json();
  assert.deepEqual(payload.result.tools.map(tool => tool.name), ['dispatch_workflow', 'get_task_status', 'get_file', 'update_file']);
  const [dispatch, getTaskStatus, getFile, updateFile] = payload.result.tools;
  assert.deepEqual(dispatch.inputSchema.required, ['target_workflow', 'target_ref', 'target_inputs']);
  assert.deepEqual(Object.keys(dispatch.inputSchema.properties), ['target_workflow', 'target_ref', 'target_inputs']);
  assert.deepEqual(getTaskStatus.inputSchema.required, ['task_id']);
  assert.deepEqual(Object.keys(getTaskStatus.inputSchema.properties), ['task_id']);
  assert.equal(getTaskStatus.inputSchema.additionalProperties, false);
  assert.deepEqual(getFile.inputSchema.required, ['repo', 'path']);
  assert.deepEqual(Object.keys(getFile.inputSchema.properties), ['repo', 'path', 'branch']);
  assert.deepEqual(updateFile.inputSchema.required, ['repo', 'path', 'content']);
  assert.deepEqual(Object.keys(updateFile.inputSchema.properties), ['repo', 'path', 'branch', 'content', 'message']);
});
test('my-github-mcp get_task_status works with service auth alone and no Gateway browser context', async () => {
  const worker = await workerPromise;
  const originalFetch = globalThis.fetch;
  const taskId = 'task-151144c0-785a-489f-afca-54aa1f156632';
  const expected = {
    ok: true, found: true, task_id: taskId, repo: 'tianxin1300/openmanus-gateway',
    status: 'success', conclusion: 'success', target_status: 'completed',
    log_sequence: 4, gateway_received_count: 4, uploader_confirmed_count: 3,
    last_success_sequence: 3, stream_complete_received: true
  };
  let serviceRequestVerified = false;
  globalThis.fetch = async (input, init = {}) => {
    assert.equal(String(input), 'https://openmanus-gateway.tianxinyuan881.workers.dev/api/internal/mcp/task-status');
    assert.equal(String(init.method || 'GET').toUpperCase(), 'POST');
    const headers = new Headers(init.headers || {});
    assert.equal(headers.get('Authorization'), 'Bearer ' + secret);
    const payload = headers.get('X-Openmanus-Context');
    const signature = headers.get('X-Openmanus-Signature');
    assert.ok(payload && signature);
    assert.equal(signature, createHmac('sha256', secret).update(payload).digest('base64url'));
    const serviceContext = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    assert.equal(serviceContext.iss, 'my-github-mcp');
    assert.equal(serviceContext.aud, 'openmanus-gateway-task-status');
    assert.equal(serviceContext.scope, 'task.status.read');
    assert.equal(Object.prototype.hasOwnProperty.call(serviceContext, 'owner_user'), false);
    assert.equal(serviceContext.repo, 'tianxin1300/openmanus-gateway');
    assert.equal(serviceContext.task_id, taskId);
    assert.equal(serviceContext.method, 'POST');
    assert.equal(serviceContext.path, '/api/internal/mcp/task-status');
    assert.ok(serviceContext.exp > serviceContext.iat);
    assert.equal(JSON.parse(String(init.body)).task_id, taskId);
    serviceRequestVerified = true;
    return new Response(JSON.stringify(expected), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const response = await worker.fetch(rpc('tools/call', {
      name: 'get_task_status', arguments: { task_id: taskId }
    }, { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }), { MCP_DISPATCH_TOKEN: secret }, {});
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(serviceRequestVerified, true);
    assert.deepEqual(JSON.parse(payload.result.content[0].text), expected);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('my-github-mcp dispatch correlates the target workflow Run separately from the Relay Run', async () => {
  const worker = await workerPromise;
  const originalFetch = globalThis.fetch;
  const targetRequestId = 'mcp-target-run-0001';
  const targetContext = { ...context, operation: 'dispatch_workflow', request_id: targetRequestId, branch: 'main' };
  let targetDispatchInputs = null;
  let relayDispatchInputs = null;
  let dispatched = false;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = String(init.method || 'GET').toUpperCase();
    const workflowResponse = await workflowContentResponse(url);
    if (workflowResponse) return workflowResponse;
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches') && method === 'POST') {
      const body = JSON.parse(String(init.body || '{}'));
      relayDispatchInputs = body.inputs;
      targetDispatchInputs = JSON.parse(body.inputs.target_inputs);
      dispatched = true;
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: dispatched ? [{
        id: 200, display_title: 'Dispatch relay · ' + targetRequestId, status: 'completed', conclusion: 'success'
      }] : [] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/workflows/verify-project.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: [{
        id: 201, display_title: 'verify-project · ' + targetRequestId, status: 'in_progress',
        conclusion: null, head_sha: 'd'.repeat(40), html_url: 'https://github.com/tianxin1300/openmanus-gateway/actions/runs/201'
      }] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/runs/200/jobs') || url.pathname.endsWith('/actions/runs/201/jobs')) {
      return new Response(JSON.stringify({ jobs: [{
        id: 300, name: 'verify', status: 'in_progress', conclusion: null,
        steps: [{ name: 'npm test', status: 'in_progress', conclusion: null }]
      }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'unexpected request: ' + url.pathname }), { status: 404 });
  };
  try {
    const response = await worker.fetch(rpc('tools/call', {
      name: 'dispatch_workflow',
      arguments: { target_workflow: 'verify-project.yml', target_ref: 'main', target_inputs: { ref: 'main' } }
    }, signedHeaders(targetContext)), { MCP_DISPATCH_TOKEN: secret }, {});
    const payload = await response.json();
    const resultText = payload.result.content[0].text;
    const result = JSON.parse(resultText);
    assert.equal(relayDispatchInputs.request_id, targetContext.request_id, 'Relay workflow_dispatch uses the signed server request_id');
    assert.equal(targetDispatchInputs.request_id, relayDispatchInputs.request_id, 'target workflow receives the exact same request_id as Relay');
    assert.equal(result.relay_run_id, 200);
    assert.equal(result.target_run_id, 201);
    assert.equal(result.status, 'in_progress');
    assert.equal(result.evidence_valid, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('my-github-mcp rejects a caller target request_id that differs from the signed server request_id', async () => {
  const worker = await workerPromise;
  const originalFetch = globalThis.fetch;
  const targetContext = { ...context, operation: 'dispatch_workflow', request_id: 'mcp-canonical-request-0001', branch: 'main' };
  let relayDispatches = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const workflowResponse = await workflowContentResponse(url);
    if (workflowResponse) return workflowResponse;
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches')) relayDispatches++;
    return new Response(JSON.stringify({ message: 'unexpected request: ' + url.pathname }), { status: 404 });
  };
  try {
    const response = await worker.fetch(rpc('tools/call', {
      name: 'dispatch_workflow',
      arguments: {
        target_workflow: 'verify-project.yml',
        target_ref: 'main',
        target_inputs: { ref: 'main', request_id: 'mcp-caller-supplied-different-0001' }
      }
    }, signedHeaders(targetContext)), { MCP_DISPATCH_TOKEN: secret }, {});
    const payload = await response.json();
    assert.equal(payload.error.code, -32000);
    assert.equal(payload.error.message, 'request_id_mismatch');
    assert.equal(relayDispatches, 0, 'mismatched IDs must be rejected before Relay dispatch');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('my-github-mcp never treats Relay success as target workflow success when Target Run is missing', async () => {
  const worker = await workerPromise;
  const originalFetch = globalThis.fetch;
  const targetRequestId = 'mcp-target-missing-0001';
  const targetContext = { ...context, operation: 'dispatch_workflow', request_id: targetRequestId, branch: 'main' };
  let dispatched = false;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = String(init.method || 'GET').toUpperCase();
    const workflowResponse = await workflowContentResponse(url);
    if (workflowResponse) return workflowResponse;
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches') && method === 'POST') {
      dispatched = true;
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: dispatched ? [{
        id: 210, display_title: 'Dispatch relay · ' + targetRequestId, status: 'completed', conclusion: 'success'
      }] : [] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/workflows/verify-project.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/runs/210/jobs')) {
      return new Response(JSON.stringify({ jobs: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: 'unexpected request: ' + url.pathname }), { status: 404 });
  };
  try {
    const response = await worker.fetch(rpc('tools/call', {
      name: 'dispatch_workflow',
      arguments: { target_workflow: 'verify-project.yml', target_ref: 'main', target_inputs: { ref: 'main' } }
    }, signedHeaders(targetContext)), { MCP_DISPATCH_TOKEN: secret }, {});
    const payload = await response.json();
    const result = JSON.parse(payload.result.content[0].text);
    assert.equal(result.relay_run_id, 210);
    assert.equal(result.target_run_id, null);
    assert.equal(result.target_run_pending, true);
    assert.equal(result.status, 'queued');
    assert.equal(result.conclusion, null);
    assert.equal(result.evidence_valid, false);
    assert.equal(result.evidence_error, 'target_run_not_correlated');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('my-github-mcp rejects tool calls without a signed Gateway identity context', async () => {
  const worker = await workerPromise;
  const response = await worker.fetch(rpc('tools/call', { name: 'get_file', arguments: { repo: context.repo, path: 'README.md' } }, {
    Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json'
  }), { MCP_DISPATCH_TOKEN: secret }, {});
  const payload = await response.json();
  assert.equal(payload.error.code, -32001);
  assert.match(payload.error.message, /Gateway authorization context required/);
});
test('my-github-mcp update_file uses Installation Token and the original Relay, never Contents PUT', async () => {
  const worker = await workerPromise;
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = String(init.method || 'GET').toUpperCase();
    const workflowResponse = await workflowContentResponse(url);
    if (workflowResponse) return workflowResponse;
    calls.push({ path: url.pathname, method, authorization: new Headers(init.headers || {}).get('Authorization'), body: init.body ? JSON.parse(init.body) : null });
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches') && method === 'POST') {
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/runs')) {
      const dispatched = calls.some(call => call.path.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches') && call.method === 'POST');
      const workflow_runs = dispatched ? [{ id: 10, display_title: 'Dispatch relay · ' + requestId, html_url: 'https://github.com/actions/runs/10', status: 'completed', conclusion: 'success' }] : [];
      return new Response(JSON.stringify({ workflow_runs }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/workflows/workbench-github-write.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: [{ id: 11, display_title: 'Workbench Git write · ' + requestId, html_url: 'https://github.com/actions/runs/11', status: 'completed', conclusion: 'success', head_sha: 'c'.repeat(40) }] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/runs/11/jobs')) {
      return new Response(JSON.stringify({ jobs: [{ id: 111, name: 'Execute one authorized Workbench Git operation', status: 'completed', conclusion: 'success', steps: [{ name: 'Validate request', status: 'completed', conclusion: 'success' }] }] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/runs/11/artifacts')) {
      return new Response(JSON.stringify({ artifacts: [{ id: 99, name: 'workbench-result-' + requestId, expired: false }] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/artifacts/99/zip')) {
      const zip = storedZip({
        'workbench-result.json': JSON.stringify({ request_id: requestId, operation: 'update_file', branch: context.branch, commit_sha: 'd'.repeat(40), changed_paths: ['README.md'] }),
        'workbench-run.log': 'validated task scope\\nRESULT_COMMIT_SHA=' + 'd'.repeat(40) + '\\nRESULT_REQUEST_ID=' + requestId + '\\n'
      });
      return new Response(zip, { status: 200, headers: { 'Content-Type': 'application/zip' } });
    }
    return new Response(JSON.stringify({ message: 'unexpected request' }), { status: 404 });
  };
  try {
    const response = await worker.fetch(rpc('tools/call', {
      name: 'update_file',
      arguments: { repo: context.repo, path: 'README.md', branch: context.branch, content: 'new content', message: 'test update' }
    }), { MCP_DISPATCH_TOKEN: secret }, {});
    const payload = await response.json();
    assert.ok(payload.result?.content?.[0]?.text, JSON.stringify(payload));
    assert.equal(payload.result.content[0].text, 'Update committed: ' + 'd'.repeat(40));
    assert.match(payload.result.content[1].text, /RESULT_COMMIT_SHA=/);
    assert.match(payload.result.content[2].text, /"target_run_id":11/);
    assert.match(payload.result.content[2].text, /"id":111/);
    assert.match(payload.result.content[2].text, /"jobs_available":true/);
    assert.match(payload.result.content[2].text, /"relay_jobs_available":false/);
    assert.equal(calls.filter(call => call.path.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches') && call.method === 'POST').length, 1);
    const relayDispatch = calls.find(call => call.path.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches') && call.method === 'POST');
    assert.equal(relayDispatch.body.inputs.request_id, requestId, 'Relay and target must share the signed request_id');
    assert.ok(calls.every(call => call.authorization === 'Bearer installation-token-a'));
    assert.equal(calls.some(call => call.path.includes('/contents/') && call.method === 'PUT'), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
test('my-github-mcp source has no PAT binding dependency or direct Contents PUT path', () => {
  const source = fs.readFileSync(path.join(__dirname, '../integrations/my-github-mcp/worker.js'), 'utf8');
  assert.doesNotMatch(source, /env\.GITHUB_TOKEN/);
  assert.match(source, /context\.installation_token/);
  assert.match(source, /workbench-github-write\.yml/);
  assert.match(source, /X-Openmanus-Signature/);
  assert.match(source, /access_token/);
});

test('my-github-mcp get_file denies reads when the signed task Manifest has no allowed paths', async () => {
  const worker = await workerPromise;
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    calls.push({ url: String(input), method: init.method || 'GET' });
    return new Response(JSON.stringify({ message: 'unexpected request' }), { status: 404 });
  };
  try {
    const emptyScope = { ...context, operation: 'get_file', allowed_paths: [] };
    const response = await worker.fetch(rpc('tools/call', {
      name: 'get_file',
      arguments: { repo: context.repo, path: 'README.md', branch: context.branch }
    }, signedHeaders(emptyScope)), { MCP_DISPATCH_TOKEN: secret }, {});
    const payload = await response.json();
    assert.equal(payload.error.code, -32000);
    assert.match(payload.error.message, /path_outside_task_manifest/);
    assert.equal(calls.length, 0, 'denied read must not issue a GitHub API request');
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('my-github-mcp does not report Workbench write success when target job evidence is unavailable', async () => {
  const worker = await workerPromise;
  const originalFetch = globalThis.fetch;
  const pendingRequestId = requestId + '-missing-jobs';
  const pendingContext = { ...context, request_id: pendingRequestId };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = String(init.method || 'GET').toUpperCase();
    const workflowResponse = await workflowContentResponse(url);
    if (workflowResponse) return workflowResponse;
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches') && method === 'POST') {
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith('/actions/workflows/controlled-workflow-dispatch-relay.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: [{ id: 20, display_title: 'Dispatch relay · ' + pendingRequestId, status: 'completed', conclusion: 'success' }] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/workflows/workbench-github-write.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: [{ id: 21, display_title: 'Workbench Git write · ' + pendingRequestId, status: 'completed', conclusion: 'success', head_sha: 'c'.repeat(40) }] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/runs/21/jobs')) {
      return new Response(JSON.stringify({ message: 'forbidden' }), { status: 403 });
    }
    if (url.pathname.endsWith('/actions/runs/21/artifacts')) {
      return new Response(JSON.stringify({ artifacts: [{ id: 101, name: 'workbench-result-' + pendingRequestId, expired: false }] }), { status: 200 });
    }
    if (url.pathname.endsWith('/actions/artifacts/101/zip')) {
      const zip = storedZip({
        'workbench-result.json': JSON.stringify({ request_id: pendingRequestId, operation: 'update_file', branch: context.branch, commit_sha: 'e'.repeat(40), changed_paths: ['README.md'] }),
        'workbench-run.log': 'RESULT_COMMIT_SHA=' + 'e'.repeat(40) + '\\nRESULT_REQUEST_ID=' + pendingRequestId + '\\n'
      });
      return new Response(zip, { status: 200, headers: { 'Content-Type': 'application/zip' } });
    }
    return new Response(JSON.stringify({ message: 'unexpected request' }), { status: 404 });
  };
  try {
    const response = await worker.fetch(rpc('tools/call', {
      name: 'update_file',
      arguments: { repo: context.repo, path: 'README.md', branch: context.branch, content: 'new content', message: 'test update' }
    }, signedHeaders(pendingContext)), { MCP_DISPATCH_TOKEN: secret }, {});
    const payload = await response.json();
    assert.ok(payload.result?.content?.[0]?.text, JSON.stringify(payload));
    assert.match(payload.result.content[0].text, /^Update pending:/);
    assert.match(payload.result.content[0].text, /target_jobs_missing_or_not_successful|jobs_lookup_failed_http_403/);
    assert.doesNotMatch(payload.result.content[0].text, /^Update committed:/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
test('Relay accepts an allowlisted verification workflow with its exact input schema', () => {
  const result = runRelayValidation();
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('Relay rejects unlisted workflow names, unsafe refs, and unexpected workflow inputs', () => {
  const unknown = runRelayValidation({ MANUAL_WORKFLOW: 'arbitrary-script.yml' });
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /outside the test\/preview\/E2E\/verification allowlist/);

  const unsafeRef = runRelayValidation({ MANUAL_REF: '../main', MANUAL_INPUTS: JSON.stringify({ ref: '../main' }) });
  assert.notEqual(unsafeRef.status, 0);
  assert.match(unsafeRef.stderr, /Invalid target ref/);

  const extraInput = runRelayValidation({ MANUAL_INPUTS: JSON.stringify({ ref: 'main', arbitrary_command: 'echo unsafe' }) });
  assert.notEqual(extraInput.status, 0);
  assert.match(extraInput.stderr, /verify-project requires only ref\/request_id and matching ref/);
});

test('Relay rejects the retired Worker production deployment workflow', () => {
  const result = runRelayValidation({
    MANUAL_WORKFLOW: 'deploy-worker.yml',
    MANUAL_INPUTS: JSON.stringify({ ref: 'main', request_id: 'agentos-main-test-0001' })
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Workflow filename is outside the test\/preview\/E2E\/verification allowlist/);
});

test('Relay rejects Workbench writes from human actors and the public PR-comment route', () => {
  const requestId = 'mcp-' + 'a'.repeat(48);
  const inputs = {
    request_id: requestId, operation: 'update_file', repo: 'tianxin1300/openmanus-gateway',
    branch: 'code/relay-test', base_ref: 'main', expected_head_sha: 'a'.repeat(40),
    allowed_paths_json: JSON.stringify(['README.md']), path: 'README.md',
    content_b64: 'bmV3', expected_blob_sha: 'b'.repeat(40), message: 'negative validation'
  };
  const human = runRelayValidation({
    MANUAL_WORKFLOW: 'workbench-github-write.yml',
    MANUAL_INPUTS: JSON.stringify(inputs),
    MANUAL_REQUEST_ID: requestId,
    TRIGGER_ACTOR: 'tianxin1300'
  });
  assert.notEqual(human.status, 0);
  assert.match(human.stderr, /require the OpenManus GitHub App Installation identity/);

  const publicComment = runRelayValidation({
    EVENT_NAME: 'issue_comment',
    COMMENT_NUMBER: '77',
    COMMENT_IS_PULL_REQUEST: 'true',
    COMMENT_ASSOCIATION: 'OWNER',
    COMMENT_BODY: '/dispatch ' + JSON.stringify({ workflow: 'workbench-github-write.yml', ref: 'main', inputs }),
    TRIGGER_ACTOR: 'openmanus-gateway-app[bot]'
  });
  assert.notEqual(publicComment.status, 0);
  assert.match(publicComment.stderr, /cannot be dispatched through the public PR comment relay/);
});

test('Workbench Git writes forward the immutable task id to the Runner workflow', () => {
  const connector = fs.readFileSync(path.join(__dirname, '../integrations/my-github-mcp/worker.js'), 'utf8');
  const start = connector.indexOf('const targetInputs = {', connector.indexOf('if (name === "update_file")'));
  const end = connector.indexOf('};', start);
  assert.ok(start >= 0 && end > start, 'update_file target input object exists');
  assert.match(connector.slice(start, end), /task_id: context\.task_id/);
});

test('Workbench write workflows reject public PR-comment and direct human dispatch paths', () => {
  const relay = fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');
  const write = fs.readFileSync(path.join(__dirname, '../.github/workflows/workbench-github-write.yml'), 'utf8');
  const writeValidator = fs.readFileSync(path.join(__dirname, '../scripts/workbench-github-write-validate.py'), 'utf8');
  const runnerLogScript = fs.readFileSync(path.join(__dirname, '../scripts/runner-log-stream.py'), 'utf8');
  assert.match(relay, /TRIGGER_ACTOR:\s*\$\{\{\s*github\.actor\s*\}\}/);
  assert.match(relay, /EVENT_NAME.*workflow_dispatch/);
  assert.match(relay, /Workbench writes cannot be dispatched through the public PR comment relay/);
  assert.match(relay, /TRIGGER_ACTOR.*openmanus-gateway-app\[bot\]/);
  assert.match(relay, /mcp-\[0-9a-f\]\{48\}/);
  assert.match(write, /TRIGGER_ACTOR:\s*\$\{\{\s*github\.actor\s*\}\}/);
  assert.match(writeValidator, /v\["TRIGGER_ACTOR"\] != "github-actions\[bot\]"/);
  assert.match(writeValidator, /mcp-\[0-9a-f\]\{48\}/);
  assert.match(relay, /"patch_file"/);
  assert.match(relay, /"delete_branch"/);
  assert.match(relay, /expected_branch_sha/);
  assert.match(write, /PATCH_B64/);
  assert.match(write, /git apply --check/);
  assert.match(writeValidator, /diff_paths != \[\(path, path\)\]/);
  assert.match(writeValidator, /"delete_branch"/);
  assert.match(write, /ACTUAL_BRANCH/);
  assert.match(write, /EXPECTED_BRANCH_SHA/);
  assert.match(write, /id-token:\s*write/);
  assert.match(write, /python3 scripts\/workbench-github-write-validate\.py/);
  assert.match(write, /python3 scripts\/runner-log-stream\.py/);
  assert.match(runnerLogScript, /ACTIONS_ID_TOKEN_REQUEST_TOKEN/);
  assert.match(runnerLogScript, /openmanus-runner-log-v1/);
  const mcpWorker = fs.readFileSync(path.join(__dirname, '../integrations/my-github-mcp/worker.js'), 'utf8');
  assert.match(mcpWorker, /workbench_expected_branch_sha_mismatch/);
});