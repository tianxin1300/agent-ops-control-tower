"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const worker = fs.readFileSync(path.join(__dirname, "../worker.js"), "utf8");
const start = worker.indexOf("let codeRunnerOidcJwksCache");
const end = worker.indexOf("\nasync function handle", start);
assert.ok(start >= 0 && end > start, "OIDC verifier source must exist");
const verifierSource = worker.slice(start, end);

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

function makeToken(privateKey, claims, kid = "test-runner-key") {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
  const payload = base64url(JSON.stringify(claims));
  const signingInput = header + "." + payload;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(signingInput), privateKey).toString("base64url");
  return signingInput + "." + signature;
}

function verifier(publicJwk) {
  const sandbox = {
    crypto: crypto.webcrypto,
    fetch: async () => new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 }),
    atob: value => Buffer.from(value, "base64").toString("binary"),
    TextDecoder, TextEncoder, Uint8Array, JSON, Array, Number, String, Date, Math, RegExp
  };
  vm.runInNewContext(verifierSource + "\nglobalThis.verifyOidc = codeRunnerOidcClaims;", sandbox);
  return sandbox.verifyOidc;
}

function validClaims() {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: "https://token.actions.githubusercontent.com",
    aud: "openmanus-runner-log-v1",
    exp: now + 300,
    iat: now,
    repository: "tianxin1300/openmanus-gateway",
    workflow_ref: "tianxin1300/openmanus-gateway/.github/workflows/workbench-github-write.yml@refs/heads/main",
    ref: "refs/heads/main",
    run_id: "123456789",
    run_attempt: "2",
    sha: "a".repeat(40)
  };
}

test("Runner OIDC verifier accepts a correctly signed GitHub Actions token", async () => {
  const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicJwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "test-runner-key", use: "sig" };
  const token = makeToken(pair.privateKey, validClaims());
  const verify = verifier(publicJwk);
  const claims = await verify(new Request("https://gateway/api/code/runner/logs", {
    headers: { Authorization: "Bearer " + token }
  }));
  assert.equal(claims.repository, "tianxin1300/openmanus-gateway");
  assert.equal(claims.run_id, "123456789");
  assert.equal(claims.run_attempt, "2");
});

test("Runner OIDC verifier rejects invalid signatures, audience and expired tokens", async () => {
  const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicJwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "test-runner-key", use: "sig" };
  const verify = verifier(publicJwk);

  const wrongAudience = validClaims();
  wrongAudience.aud = "other-audience";
  assert.equal(await verify(new Request("https://gateway", {
    headers: { Authorization: "Bearer " + makeToken(pair.privateKey, wrongAudience) }
  })), null);

  const expired = validClaims();
  expired.exp = Math.floor(Date.now() / 1000) - 10;
  assert.equal(await verify(new Request("https://gateway", {
    headers: { Authorization: "Bearer " + makeToken(pair.privateKey, expired) }
  })), null);

  const valid = makeToken(pair.privateKey, validClaims());
  const tampered = valid.slice(0, -2) + "aa";
  assert.equal(await verify(new Request("https://gateway", {
    headers: { Authorization: "Bearer " + tampered }
  })), null);
});

test("Runner log ingestion binds the supplied attempt to the signed OIDC run_attempt claim", () => {
  const start = worker.indexOf('if (path === "/api/code/runner/logs" && request.method === "POST")');
  const end = worker.indexOf('if (path === "/api/code/runner/events" && request.method === "GET")', start);
  assert.ok(start >= 0 && end > start, "Runner log ingestion route must exist");
  const route = worker.slice(start, end);
  assert.match(route, /run_attempt: String\(body\.source_attempt \|\| "1"\)/);
  assert.match(route, /body\.source_attempt/);
  assert.match(route, /run_attempt: String\(body\.source_attempt \|\| "1"\)/);
  assert.match(route, /codeTaskId\(body\.task_id\)/);
  assert.match(route, /body\.task_id !== taskId/, "OIDC task_id must be canonical, not merely normalize to an existing task");
  assert.match(route, /index\.task_id !== taskId/);
  assert.match(route, /index\.target_request_id !== targetRequestId/);
  assert.match(route, /index\.target_workflow !== workflow/);
  assert.match(route, /index\.target_ref/);
  assert.match(route, /claims\.ref !== expectedRef/);
  assert.match(route, /claims\.workflow_ref !== expectedClaims\.workflow_ref/);
  assert.match(route, /claims\.repository !== repo/);
  assert.match(worker, /code\\\/[A-Za-z0-9._/-]+/);
  assert.match(worker, /codeWorkbenchExecutionEvidence/);

});

test("Runner log uploader has valid Python syntax and does not depend on a long-lived PAT", () => {
  const script = path.join(__dirname, "../scripts/runner-log-stream.py");
  const compile = spawnSync("python3", ["-c", "import ast,sys; ast.parse(open(sys.argv[1], encoding='utf-8').read())", script], { encoding: "utf8" });
  assert.equal(compile.status, 0, compile.stderr || compile.stdout);
  const source = fs.readFileSync(script, "utf8");
  assert.match(source, /ACTIONS_ID_TOKEN_REQUEST_TOKEN/);
  assert.match(source, /GITHUB_RUN_ATTEMPT/);
  assert.match(source, /source_attempt/);
  assert.match(source, /TASK_ID/);
  assert.match(source, /"task_id": task_id/);
  assert.match(source, /GITHUB_TOKEN/, "ephemeral token values are redacted if printed");
  assert.doesNotMatch(source, /GH_PAT/, "uploader must not use a long-lived PAT");
});


test("Runner OIDC identity binds Target run_id, never the Relay run_id, and rejects a wrong run", () => {
  const mismatchStart = worker.indexOf("function codeRunnerIdentityMismatches(");
  const mismatchEnd = worker.indexOf("\nlet codeRunnerOidcJwksCache", mismatchStart);
  assert.ok(mismatchStart >= 0 && mismatchEnd > mismatchStart, "identity mismatch helper must exist");
  const codeMcpStart = worker.indexOf("async function codeMcpCall(");
  const targetHelperStart = worker.indexOf("const codeRunnerTargetRunIdentity = function (identity)", codeMcpStart);
  const targetHelperEnd = worker.indexOf("\n    const targetRunId", targetHelperStart);
  assert.ok(codeMcpStart >= 0 && targetHelperStart > codeMcpStart && targetHelperEnd > targetHelperStart,
    "Target-only run identity helper must be inside the isolated MCP call implementation");
  const sandbox = {};
  vm.runInNewContext(worker.slice(mismatchStart, mismatchEnd) + "\nglobalThis.diff = codeRunnerIdentityMismatches;", sandbox);
  vm.runInNewContext(worker.slice(targetHelperStart, targetHelperEnd) + "\nglobalThis.targetId = codeRunnerTargetRunIdentity;", sandbox);

  const relayRunId = "50313204499";
  const targetRunId = "50313239836";
  const sha = "25aeff9be115f71e21f012bb1f598efbf244af8b";
  const runInfo = { relay_run_id: relayRunId, target_run_id: targetRunId, run_id: relayRunId };
  assert.equal(sandbox.targetId(runInfo), targetRunId);
  assert.equal(sandbox.targetId({ relay_run_id: relayRunId, target_run_id: relayRunId }), "",
    "a Relay ID must never be accepted as the Target binding");
  assert.match(worker, /target_run_id: targetRunId \|\| priorTargetRunId \|\| ""/);
  assert.match(worker, /code: "runner_oidc_scope_mismatch"/);
  assert.match(worker, /code: "runner_task_record_mismatch"/);
  assert.match(worker, /runner_task_binding_mismatch/);
  assert.match(worker, /do_relay_run_id/);
  assert.match(worker, /owner_matches/);
  assert.match(worker, /function codeRunnerLogRefusal\(/);
  assert.match(worker, /codeRunnerLogRefusal\("runner_oidc_scope_mismatch"/);
  assert.match(worker, /codeRunnerLogRefusal\("runner_task_record_mismatch"/);
  assert.match(worker, /codeRunnerLogRefusal\(refusalCode, taskId, requestId, diagnostic\)/);
  assert.match(worker, /runner_log_ingress_refused/);

  const claims = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "openmanus-runner-log-v1",
    repository: "tianxin1300/openmanus-gateway",
    workflow_ref: "tianxin1300/openmanus-gateway/.github/workflows/test-project.yml@refs/heads/ci/terminal-acceptance-20261218",
    ref: "refs/heads/ci/terminal-acceptance-20261218",
    run_id: targetRunId,
    run_attempt: "1",
    sha
  };
  const expected = {
    repository: claims.repository,
    workflow_ref: claims.workflow_ref,
    ref: claims.ref,
    run_id: targetRunId,
    run_attempt: "1",
    sha
  };
  const fields = ["repository", "workflow_ref", "ref", "run_id", "run_attempt", "sha"];
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.diff(expected, claims, fields))), {});

  const wrongRunClaims = { ...claims, run_id: relayRunId };
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.diff(expected, wrongRunClaims, fields))), {
    run_id: { expected: targetRunId, actual: relayRunId }
  });

  const wrongDoBinding = { target_run_id: relayRunId, relay_run_id: relayRunId };
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.diff(
    { target_run_id: targetRunId }, wrongDoBinding, ["target_run_id"]
  ))), { target_run_id: { expected: targetRunId, actual: relayRunId } });
});


test("Runner refusal logger emits bounded diagnostics without credentials", () => {
  const start = worker.indexOf("function codeRunnerLogRefusal(");
  const end = worker.indexOf("\n}", start) + 2;
  assert.ok(start >= 0 && end > start, "safe refusal logger must exist");
  const calls = [];
  const sandbox = { console: { warn: (...args) => calls.push(args) } };
  vm.runInNewContext(worker.slice(start, end) + "\nglobalThis.logRefusal = codeRunnerLogRefusal;", sandbox);
  const diagnostic = {
    claims: { mismatches: { run_id: { expected: "50313239836", actual: "50313204499" } } },
    do_binding: { mismatches: { target_run_id: { expected: "50313239836", actual: "50313204499" } } }
  };
  sandbox.logRefusal("runner_task_binding_mismatch", "task-safe-test", "mcp-safe-test", diagnostic);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "runner_log_ingress_refused");
  assert.equal(calls[0][1].refusal_code, "runner_task_binding_mismatch");
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1].diagnostic)), diagnostic);
  assert.doesNotMatch(JSON.stringify(calls), /secret-token|Bearer\s+|ACTIONS_ID_TOKEN/);
});

test("Runner 403 classification compares all identity layers and keeps storage outages out of the mismatch path", () => {
  assert.match(worker, /runner_task_record_unavailable/);
  assert.match(worker, /runner_task_state_unavailable/);
  assert.match(worker, /claims: \{ mismatches: claimMismatches \}/);
  assert.match(worker, /task_record: \{ mismatches: taskRecordMismatches \}/);
  assert.match(worker, /do_binding: \{ mismatches: runnerBindingMismatches \}/);
  assert.match(worker, /const claimScopeInvalid =/);
  assert.match(worker, /const refusalCode = Object\.keys\(claimMismatches\)\.length/);
  assert.match(worker, /target_run_id: targetRunId \|\| priorTargetRunId \|\| ""/);
});


test("Runner dispatch identity survives a later Workbench operation replacing the task's mutable mcp_request pointer", () => {
  const helperStart = worker.indexOf("function codeRunnerIdentityMismatches(");
  const helperEnd = worker.indexOf("\nlet codeRunnerOidcJwksCache", helperStart);
  const sandbox = {};
  vm.runInNewContext(worker.slice(helperStart, helperEnd) + "\nglobalThis.diff = codeRunnerIdentityMismatches;", sandbox);
  const syntheticRequestId = "mcp-" + "a".repeat(48);
  const immutableRunnerIndex = {
    owner_user: "user-1",
    repo: "tianxin1300/openmanus-gateway",
    task_id: "task-runner-pointer-drift-1",
    request_id: syntheticRequestId,
    target_workflow: "test-project.yml",
    target_ref: "ci/terminal-acceptance-20261218",
    target_request_id: syntheticRequestId
  };
  const taskRecord = {
    owner_user: "user-1",
    repo: "tianxin1300/openmanus-gateway",
    task_id: immutableRunnerIndex.task_id,
    mcp_request: {
      tool: "dispatch_workflow",
      target_workflow: "workbench-github-write.yml",
      target_ref: "main"
    }
  };
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.diff(
    { owner_user: immutableRunnerIndex.owner_user, repo: immutableRunnerIndex.repo, task_id: immutableRunnerIndex.task_id },
    taskRecord, ["owner_user", "repo", "task_id"]
  ))), {}, "stable task identity remains valid");
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.diff(
    { target_workflow: immutableRunnerIndex.target_workflow, target_ref: immutableRunnerIndex.target_ref,
      target_request_id: immutableRunnerIndex.target_request_id },
    taskRecord.mcp_request, ["target_workflow", "target_ref", "target_request_id"]
  ))), {
    target_workflow: { expected: "test-project.yml", actual: "workbench-github-write.yml" },
    target_ref: { expected: "ci/terminal-acceptance-20261218", actual: "main" },
    target_request_id: { expected: immutableRunnerIndex.target_request_id, actual: "" }
  }, "mutable pointer drift is observable but must not invalidate the per-request Runner index");
  assert.match(worker, /env\.KV\.get\("code:mcp-runner:" \+ requestId, "json"\)/);
  assert.match(worker, /currentMcpPointerMismatches/);
});


test("Runner ingress uses the immutable per-request KV index rather than the mutable per-task index", () => {
  const routeStart = worker.indexOf('if (path === "/api/code/runner/logs" && request.method === "POST")');
  const routeEnd = worker.indexOf('if (path === "/api/code/runner/events" && request.method === "GET")', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.ok(route.includes('env.KV.get("code:mcp-runner:" + requestId, "json")'));
  assert.ok(!route.includes("code:mcp-task-repo:"));
  assert.ok(worker.includes("target_request_id: requestId,"));
  assert.ok(route.includes("owner_user: index.owner_user, repo, task_id: taskId"));
  assert.ok(!route.includes("saved.target_workflow") && !route.includes("saved.target_ref") &&
    !route.includes("saved.target_request_id") && !route.includes("saved.target_run_id") && !route.includes("saved.relay_run_id"));
});
