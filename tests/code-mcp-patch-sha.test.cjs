"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

const root = path.resolve(__dirname, "..");
const workerSource = fs.readFileSync(path.join(root, "worker.js"), "utf8");

function sourceFor(name) {
  const marker = new RegExp("^(?:async\\s+)?function\\s+" + name + "\\s*\\(", "m");
  const match = marker.exec(workerSource);
  assert.ok(match, "worker function exists: " + name);
  const restStart = match.index + match[0].length;
  const rest = workerSource.slice(restStart);
  const next = /\n(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\(|\nexport class\s+[A-Za-z_$][\w$]*/.exec(rest);
  return workerSource.slice(match.index, next ? restStart + next.index : workerSource.length);
}

const repo = "tianxin1300/openmanus-gateway";
const user = "test-user";
const taskId = "task-patch-sha-12345678";
const branch = "code/patch-sha-test";
const headSha = "a".repeat(40);
const blobSha = "b".repeat(40);
const allowedPath = "src/app.js";

function makeSubject(overrides = {}) {
  const calls = { github: [], fetch: [], binding: [], runner: [] };
  const sandbox = {
    URL, Request, Response, TextEncoder, TextDecoder, Date, console, Buffer,
    crypto: webcrypto,
    codeTaskId: value => String(value || ""),
    codeVerifyRef: value => typeof value === "string" && value ? value : null,
    codePathOk: value => typeof value === "string" && !!value && !value.startsWith("/") && !value.split("/").some(part => !part || part === "." || part === ".."),
    codePathProtected: () => false,
    codeTaskManifestNormalize: value => value,
    codeTaskLoad: async () => ({
      status: "running",
      task_manifest: { version: 1, allowed_paths: [allowedPath] },
      checkpoint: { version: 1, branch, base_ref: "main", base_sha: headSha, files: { [allowedPath]: { base_blob_sha: blobSha } } },
      ...(overrides.task || {})
    }),
    githubAppAccess: async () => ({
      ok: true, token: "installation-token", installation_id: "123",
      repositories: [{ full_name: repo }]
    }),
    codeMcpRequestId: async () => "mcp-" + "c".repeat(48),
    codeMcpFailureResult: (name, status, code, requestId, taskId, summary) => ({
      ok: false, status, code, request_id: requestId, task_id: taskId,
      msg: String(code || "MCP_CALL_FAILED") + " " + String(summary || "")
    }),
    codeMcpSafeErrorSummary: value => String(value || "").slice(0, 300),
    codeGhApi: async (_env, url) => {
      calls.github.push(url);
      if (url.includes("/git/ref/heads/")) return overrides.refResult || { ok: true, data: { object: { sha: headSha } } };
      return overrides.fileResult || { ok: true, data: { sha: blobSha } };
    },
    codeRunnerCall: async (...args) => { calls.runner.push(args); return overrides.claimResult || { ok: true }; },
    codeMcpClaimReplay: () => overrides.replayResult || null,
    codeMcpB64url: bytes => Buffer.from(bytes).toString("base64url"),
    fetch: async (url, init) => {
      calls.fetch.push({ url, init });
      throw new Error("PUBLIC_GLOBAL_FETCH_MUST_NOT_BE_USED_FOR_MCP");
    }
  };
  vm.runInNewContext(sourceFor("codeMcpCall") + "\nglobalThis.subject = codeMcpCall;", sandbox, {
    filename: "worker-codeMcpCall-patch-sha.vm.js",
    timeout: 1000
  });
  const tools = [
    { name: "dispatch_workflow", inputSchema: { type: "object", properties: { target_workflow: {}, target_ref: {}, target_inputs: {} }, required: ["target_workflow", "target_ref", "target_inputs"], additionalProperties: false } },
    { name: "get_file", inputSchema: { type: "object", properties: { repo: {}, path: {}, branch: {} }, required: ["repo", "path"], additionalProperties: false } },
    { name: "update_file", inputSchema: { type: "object", properties: { repo: {}, path: {}, branch: {}, content: {}, message: {} }, required: ["repo", "path", "content"], additionalProperties: false } },
    { name: "future_approved_tool", inputSchema: { type: "object", properties: { value: {} }, required: ["value"], additionalProperties: false } }
  ];
  const serviceBinding = {
      fetch: async request => {
        const rpc = await request.json();
        if (rpc.method === "tools/list") {
          return new Response(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result: { tools } }), { status: 200 });
        }
        const payload = request.headers.get("X-Openmanus-Context") || "";
        const signature = request.headers.get("X-Openmanus-Signature") || "";
        const key = await webcrypto.subtle.importKey(
          "raw", new TextEncoder().encode("test-dispatch-secret"),
          { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
        );
        const signatureValid = !!payload && !!signature && await webcrypto.subtle.verify(
          "HMAC", key, Buffer.from(signature, "base64url"), new TextEncoder().encode(payload)
        );
        if (!signatureValid) {
          return new Response(JSON.stringify({
            jsonrpc: "2.0", id: rpc.id,
            error: { code: -32001, message: "Gateway authorization context required" }
          }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
        calls.binding.push({
          url: request.url,
          init: {
            method: request.method,
            headers: {
              "X-Openmanus-Context": request.headers.get("X-Openmanus-Context"),
              "X-Openmanus-Signature": request.headers.get("X-Openmanus-Signature")
            },
            body: JSON.stringify(rpc)
          }
        });
        return new Response(JSON.stringify({
          jsonrpc: "2.0", id: rpc.id,
          result: { content: [{ type: "text", text: JSON.stringify({ status: "running", run_id: "98765" }) }] }
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
    };
  const subject = async (env, ...args) => sandbox.subject({
    ...env,
    MY_GITHUB_MCP: Object.prototype.hasOwnProperty.call(env || {}, "MY_GITHUB_MCP")
      ? env.MY_GITHUB_MCP : serviceBinding,
    ...(Object.prototype.hasOwnProperty.call(env || {}, "KV") ? {} : { KV: { put: async () => undefined } })
  }, ...args);
  return { subject, calls, serviceBinding };
}

function patchArgs(extra = {}) {
  return {
    target_workflow: "workbench-github-write.yml",
    target_ref: "main",
    target_inputs: {
      operation: "patch_file",
      repo,
      branch,
      base_ref: "main",
      path: allowedPath,
      patch_b64: Buffer.from("diff --git a/src/app.js b/src/app.js\n").toString("base64"),
      allowed_paths_json: JSON.stringify([allowedPath]),
      message: "patch one file",
      ...extra
    }
  };
}

 
function deleteArgs(extra = {}) {
  return {
    target_workflow: "workbench-github-write.yml",
    target_ref: "main",
    target_inputs: {
      operation: "delete_file", repo, branch, base_ref: "main", path: allowedPath,
      expected_head_sha: headSha, expected_blob_sha: blobSha,
      allowed_paths_json: JSON.stringify([allowedPath]), message: "reject generated file",
      ...extra
    }
  };
}

test("MCP-PATCH-SHA-01: internal patch_file dispatch signs live branch HEAD and file Blob SHA", async () => {
  const { subject, calls } = makeSubject();
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret" },
    user, repo, taskId, "dispatch_workflow", patchArgs(),
    { internalWorkbench: true }
  );

  assert.equal(result.ok, true);
  assert.equal(calls.github.length, 2);
  assert.match(calls.github[0], new RegExp("/git/ref/heads/" + branch.replace("/", "\\/")));
  assert.ok(calls.github[1].includes("/contents/src/app.js?ref=" + encodeURIComponent(branch)));
  assert.equal(calls.binding.length, 1, "MCP JSON-RPC must travel through MY_GITHUB_MCP.fetch");
  assert.equal(calls.fetch.length, 0, "MCP must never fall back to public global fetch");

  const request = calls.binding[0].init;
  const signedContext = JSON.parse(Buffer.from(request.headers["X-Openmanus-Context"], "base64url").toString("utf8"));
  const rpc = JSON.parse(request.body);
  assert.equal(signedContext.expected_head_sha, headSha);
  assert.equal(signedContext.expected_blob_sha, blobSha);
  assert.equal(signedContext.internal_workbench, true);
  assert.equal(signedContext.entrypoint, "workbench");
  assert.deepEqual(signedContext.allowed_paths, [allowedPath]);
  assert.equal(rpc.params.arguments.target_inputs.expected_head_sha, headSha);
  assert.equal(rpc.params.arguments.target_inputs.expected_blob_sha, blobSha);
  assert.equal(rpc.params.arguments.target_inputs.repo, repo);
  assert.equal(rpc.params.arguments.target_inputs.branch, branch);
});

test("MCP-PATCH-SHA-02: stale caller SHA is rejected before MCP dispatch", async () => {
  const { subject, calls } = makeSubject();
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret" },
    user, repo, taskId, "dispatch_workflow", patchArgs({ expected_blob_sha: "d".repeat(40) }),
    { internalWorkbench: true }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.match(result.msg, /patch_file 请求 SHA 与服务端检查点不一致/);
  assert.equal(calls.binding.length, 0);
});

test("MCP-PATCH-SHA-03: stale caller branch HEAD is rejected before MCP dispatch", async () => {
  const { subject, calls } = makeSubject();
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret" },
    user, repo, taskId, "dispatch_workflow", patchArgs({ expected_head_sha: "e".repeat(40) }),
    { internalWorkbench: true }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.match(result.msg, /HEAD SHA 已变化/);
  assert.equal(calls.binding.length, 0);
});

test("MCP-PATCH-SHA-04: patch_file cannot resolve a missing live Blob SHA", async () => {
  const { subject, calls } = makeSubject({ fileResult: { ok: false, status: 404 } });
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret" },
    user, repo, taskId, "dispatch_workflow", patchArgs(),
    { internalWorkbench: true }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.match(result.msg, /无法读取 patch_file 当前文件 Blob SHA/);
  assert.equal(calls.binding.length, 0);
});

test("MCP-PATCH-SHA-05: patch_file rejects paths outside the task Manifest before GitHub lookup", async () => {
  const { subject, calls } = makeSubject();
  const args = patchArgs();
  args.target_inputs.path = "src/other.js";
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret" },
    user, repo, taskId, "dispatch_workflow", args,
    { internalWorkbench: true }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.match(result.msg, /Manifest.allowed_paths/);
  assert.equal(calls.github.length, 0);
});

test("MCP-PATCH-SHA-06: internal delete_file dispatch signs live branch HEAD and file Blob SHA", async () => {
  const { subject, calls } = makeSubject();
  const result = await subject({ MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "dispatch_workflow", deleteArgs(), { internalWorkbench: true });
  assert.equal(result.ok, true);
  assert.equal(calls.github.length, 2);
  assert.equal(calls.binding.length, 1);
  const request = calls.binding[0].init;
  const signedContext = JSON.parse(Buffer.from(request.headers["X-Openmanus-Context"], "base64url").toString("utf8"));
  const rpc = JSON.parse(request.body);
  assert.equal(signedContext.expected_head_sha, headSha);
  assert.equal(signedContext.expected_blob_sha, blobSha);
  assert.equal(rpc.params.arguments.target_inputs.expected_head_sha, headSha);
  assert.equal(rpc.params.arguments.target_inputs.expected_blob_sha, blobSha);
});

test("MCP-PATCH-SHA-07: completed patch_file recheck reuses persisted SHA context without rereading the mutated file", async () => {
  const args = patchArgs({ expected_head_sha: headSha, expected_blob_sha: blobSha });
  const requestId = "mcp-" + "c".repeat(48);
  const { subject, calls } = makeSubject({
    task: { mcp_request: { request_id: requestId, task_id: taskId, repo, tool: "dispatch_workflow",
      target_workflow: "workbench-github-write.yml", target_ref: "main", target_inputs: args.target_inputs, status: "running" } },
    replayResult: { ok: true, status: 200, request_id: requestId, replayed: true,
      text: JSON.stringify({ status: "completed", conclusion: "success", commit_sha: "f".repeat(40) }) }
  });
  const result = await subject({ MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "dispatch_workflow", args, { internalWorkbench: true, requestId, reconcile: true });
  assert.equal(result.ok, true);
  assert.equal(result.replayed, true);
  assert.equal(calls.github.length, 0);
  assert.equal(calls.binding.length, 0);
});

test("MCP-PATCH-SHA-08: completed delete_file recheck reuses persisted SHA context after the file is gone", async () => {
  const args = deleteArgs();
  const requestId = "mcp-" + "c".repeat(48);
  const { subject, calls } = makeSubject({
    task: { mcp_request: { request_id: requestId, task_id: taskId, repo, tool: "dispatch_workflow",
      target_workflow: "workbench-github-write.yml", target_ref: "main", target_inputs: args.target_inputs, status: "running" } },
    replayResult: { ok: true, status: 200, request_id: requestId, replayed: true,
      text: JSON.stringify({ status: "completed", conclusion: "success", commit_sha: "f".repeat(40) }) }
  });
  const result = await subject({ MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "dispatch_workflow", args, { internalWorkbench: true, requestId, reconcile: true });
  assert.equal(result.ok, true);
  assert.equal(result.replayed, true);
  assert.equal(calls.github.length, 0);
  assert.equal(calls.binding.length, 0);
});

test("MCP-PATCH-SHA-09: completed update_file recheck reuses persisted SHA context after the file changes", async () => {
  const args = { repo, path: allowedPath, branch, content: "const safe = true;\n", message: "write file" };
  const requestId = "mcp-" + "c".repeat(48);
  const { subject, calls } = makeSubject({
    task: { mcp_request: { request_id: requestId, task_id: taskId, repo, tool: "update_file",
      args, expected_head_sha: headSha, expected_blob_sha: blobSha, status: "running" } },
    replayResult: { ok: true, status: 200, request_id: requestId, replayed: true, text: "Update committed: " + "f".repeat(40) }
  });
  const result = await subject({ MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "update_file", args, { requestId, reconcile: true });
  assert.equal(result.ok, true);
  assert.equal(result.replayed, true);
  assert.equal(calls.github.length, 0);
  assert.equal(calls.binding.length, 0);
});

test("MCP-PATCH-SHA-10: changing live branch and Blob SHA does not create a second idempotency key for the same patch", async () => {
  const sandbox = { crypto: webcrypto, TextEncoder };
  vm.runInNewContext(sourceFor("codeMcpCanonicalJson") + "\n" + sourceFor("codeMcpRequestId") +
    "\nglobalThis.makeId = codeMcpRequestId;", sandbox);
  const first = patchArgs({ expected_head_sha: "1".repeat(40), expected_blob_sha: "2".repeat(40) });
  const second = patchArgs({ expected_head_sha: "3".repeat(40), expected_blob_sha: "4".repeat(40) });
  const firstId = await sandbox.makeId(user, taskId, "dispatch_workflow", first);
  const secondId = await sandbox.makeId(user, taskId, "dispatch_workflow", second);
  assert.equal(firstId, secondId);
});


test("MCP-PATCH-SHA-11: running duplicate patch_file rechecks reuse the original signed SHA context", async () => {
  const priorHead = "f".repeat(40), priorBlob = blobSha;
  const args = patchArgs({ expected_head_sha: priorHead, expected_blob_sha: priorBlob });
  const requestId = "mcp-" + "c".repeat(48);
  const priorContext = { branch, base_ref: "main", allowed_paths: [allowedPath], expected_head_sha: priorHead,
    expected_blob_sha: priorBlob, confirmed: false, internal_workbench: true };
  const saved = { request_id: requestId, task_id: taskId, repo, tool: "dispatch_workflow",
    target_workflow: "workbench-github-write.yml", target_ref: "main", target_inputs: args.target_inputs, status: "running" };
  const { subject, calls } = makeSubject({
    task: { mcp_request: saved },
    claimResult: { ok: true, duplicate: true, runner: { status: "running", dispatch_args: args, dispatch_context: priorContext } },
    replayResult: null
  });
  const result = await subject({ MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "dispatch_workflow", args, { internalWorkbench: true, requestId, reconcile: true });
  assert.equal(result.ok, true);
  assert.equal(calls.binding.length, 1);
  assert.equal(calls.github.length, 0);
  const request = calls.binding[0].init;
  const signedContext = JSON.parse(Buffer.from(request.headers["X-Openmanus-Context"], "base64url").toString("utf8"));
  const rpc = JSON.parse(request.body);
  assert.equal(signedContext.expected_head_sha, priorHead);
  assert.equal(signedContext.expected_blob_sha, priorBlob);
  assert.equal(rpc.params.arguments.target_inputs.expected_head_sha, priorHead);
  assert.equal(rpc.params.arguments.target_inputs.expected_blob_sha, priorBlob);
});
test("MCP-PATCH-SHA-12: internal create_branch dispatch is bound to the persisted base SHA", async () => {
  const { subject, calls } = makeSubject();
  const args = {
    target_workflow: "workbench-github-write.yml",
    target_ref: "main",
    target_inputs: { operation: "create_branch", repo, branch, base_ref: "main",
      expected_head_sha: headSha, allowed_paths_json: JSON.stringify([allowedPath]) }
  };
  const result = await subject({ MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "dispatch_workflow", args, { internalWorkbench: true });
  assert.equal(result.ok, true);
  assert.equal(calls.github.length, 1);
  assert.equal(calls.binding.length, 1);
  const request = calls.binding[0].init;
  const signedContext = JSON.parse(Buffer.from(request.headers["X-Openmanus-Context"], "base64url").toString("utf8"));
  const rpc = JSON.parse(request.body);
  assert.equal(signedContext.internal_workbench, true);
  assert.equal(signedContext.expected_head_sha, headSha);
  assert.equal(rpc.params.arguments.target_inputs.expected_head_sha, headSha);
});

test("MCP-PATCH-SHA-13: create_branch rejects a changed base before Relay dispatch", async () => {
  const { subject, calls } = makeSubject({ refResult: { ok: true, data: { object: { sha: "9".repeat(40) } } } });
  const args = {
    target_workflow: "workbench-github-write.yml",
    target_ref: "main",
    target_inputs: { operation: "create_branch", repo, branch, base_ref: "main",
      expected_head_sha: headSha, allowed_paths_json: JSON.stringify([allowedPath]) }
  };
  const result = await subject({ MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "dispatch_workflow", args, { internalWorkbench: true });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(calls.binding.length, 0);
});

test("MCP-PATCH-SHA-14: running update_file retries reuse original SHA context instead of dispatching a new write", async () => {
  const priorHead = "d".repeat(40), priorBlob = "e".repeat(40);
  const priorArgs = { repo, path: allowedPath, branch, content: "const safe = true;\\n", message: "retry update" };
  const requestId = "mcp-" + "c".repeat(48);
  const priorContext = { branch, base_ref: "main", allowed_paths: [allowedPath], expected_head_sha: priorHead,
    expected_blob_sha: priorBlob, confirmed: false, internal_workbench: false };
  const saved = { request_id: requestId, task_id: taskId, repo, tool: "update_file", args: priorArgs,
    expected_head_sha: priorHead, expected_blob_sha: priorBlob, status: "running" };
  const { subject, calls } = makeSubject({
    task: { mcp_request: saved },
    claimResult: { ok: true, duplicate: true, runner: { status: "running", tool: "update_file",
      dispatch_args: priorArgs, dispatch_context: priorContext } },
    replayResult: null
  });
  const result = await subject({ MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "update_file", priorArgs, { requestId, reconcile: true });
  assert.equal(result.ok, true);
  assert.equal(calls.binding.length, 1);
  assert.equal(calls.github.length, 0);
  const request = calls.binding[0].init;
  const signedContext = JSON.parse(Buffer.from(request.headers["X-Openmanus-Context"], "base64url").toString("utf8"));
  const rpc = JSON.parse(request.body);
  assert.equal(signedContext.internal_workbench, false);
  assert.equal(signedContext.expected_head_sha, priorHead);
  assert.equal(signedContext.expected_blob_sha, priorBlob);
  assert.equal(rpc.params.arguments.content, priorArgs.content);
});

test("MCP-PATCH-SHA-14: missing Runner correlation persistence refuses Workbench dispatch", async () => {
  const { subject, calls } = makeSubject();
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret", KV: null },
    user, repo, taskId, "dispatch_workflow", patchArgs(),
    { internalWorkbench: true }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(calls.binding.length, 0);
});


test("MCP-PATCH-SHA-15: missing Service Binding fails closed without public-fetch fallback", async () => {
  const { subject, calls } = makeSubject();
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret", MY_GITHUB_MCP: null },
    user, repo, taskId, "dispatch_workflow", patchArgs(),
    { internalWorkbench: true }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.match(result.msg, /MCP_SERVICE_BINDING_MISSING/);
  assert.equal(calls.binding.length, 0);
  assert.equal(calls.fetch.length, 0, "missing binding must not fall back to public global fetch");
});

test("MCP-PATCH-SHA-16: caller request_id is replaced by one server-generated id across context, JSON-RPC, and Relay inputs", async () => {
  const { subject, calls } = makeSubject();
  const supplied = "user-controlled-request-id";
  const args = patchArgs({ request_id: supplied });
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret" },
    user, repo, taskId, "dispatch_workflow", args,
    { internalWorkbench: true }
  );
  assert.equal(result.ok, true);
  assert.equal(calls.binding.length, 1);
  assert.equal(calls.fetch.length, 0);
  const request = calls.binding[0].init;
  const context = JSON.parse(Buffer.from(request.headers["X-Openmanus-Context"], "base64url").toString("utf8"));
  const rpc = JSON.parse(request.body);
  const relayInputs = rpc.params.arguments.target_inputs;
  assert.match(context.request_id, /^mcp-[0-9a-f]{48}$/);
  assert.notEqual(context.request_id, supplied);
  assert.equal(rpc.id, context.request_id);
  assert.equal(relayInputs.request_id, context.request_id);
  assert.equal(relayInputs.request_id, result.request_id);
});

test("MCP-PATCH-SHA-17: caller request_id does not alter the server idempotency key", async () => {
  const sandbox = { crypto: webcrypto, TextEncoder };
  vm.runInNewContext(sourceFor("codeMcpCanonicalJson") + "\n" + sourceFor("codeMcpRequestId") +
    "\nglobalThis.makeId = codeMcpRequestId;", sandbox);
  const first = patchArgs({ request_id: "attacker-value-one" });
  const second = patchArgs({ request_id: "attacker-value-two" });
  assert.equal(
    await sandbox.makeId(user, taskId, "dispatch_workflow", first),
    await sandbox.makeId(user, taskId, "dispatch_workflow", second)
  );
});

test("MCP-PATCH-SHA-19: saved Workbench request mismatch is rejected before dispatch", async () => {
  const requestId = "mcp-" + "c".repeat(48);
  const args = patchArgs({ task_id: taskId, request_id: requestId });
  const saved = {
    request_id: requestId, task_id: taskId, repo, tool: "dispatch_workflow",
    target_workflow: "workbench-github-write.yml", target_ref: "main",
    target_inputs: { ...args.target_inputs, task_id: "task-other-12345678" }
  };
  const { subject, calls } = makeSubject({ task: { mcp_request: saved } });
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret" }, user, repo, taskId,
    "dispatch_workflow", args, { internalWorkbench: true, requestId, reconcile: true }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.error_code, "mcp_request_reconcile_mismatch");
  assert.equal(calls.binding.length, 0);
});

test("MCP-PATCH-SHA-18: tampering with signed context remains rejected by MCP signature verification", async () => {
  const { subject, calls, serviceBinding } = makeSubject();
  const tamperingBinding = {
    fetch: async request => {
      if (request.method === "POST") {
        const rpc = await request.clone().json();
        if (rpc.method === "tools/call") {
          const context = JSON.parse(Buffer.from(
            request.headers.get("X-Openmanus-Context"), "base64url"
          ).toString("utf8"));
          context.request_id = "mcp-" + "f".repeat(48);
          const headers = new Headers(request.headers);
          headers.set("X-Openmanus-Context", Buffer.from(JSON.stringify(context)).toString("base64url"));
          request = new Request(request, { headers });
        }
      }
      return serviceBinding.fetch(request);
    }
  };
  const result = await subject(
    { MCP_DISPATCH_TOKEN: "test-dispatch-secret", MY_GITHUB_MCP: tamperingBinding },
    user, repo, taskId, "dispatch_workflow", patchArgs({ request_id: "caller-value" }),
    { internalWorkbench: true }
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 502);
  assert.equal(result.code, "JSONRPC_-32001");
  assert.equal(calls.fetch.length, 0);
});
