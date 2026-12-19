"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

const worker = fs.readFileSync(path.resolve(__dirname, "../worker.js"), "utf8");

function loadPatchBuilder() {
  const start = worker.indexOf("function codePatchDiffOperations(");
  const end = worker.indexOf("\nfunction codeMcpBase64(", start);
  assert.ok(start >= 0 && end > start, "codeUnifiedPatch must exist in worker.js");
  const sandbox = { TextEncoder };
  vm.runInNewContext(worker.slice(start, end) + "\nglobalThis.codeUnifiedPatch = codeUnifiedPatch;", sandbox);
  return sandbox.codeUnifiedPatch;
}

test("Workbench AI production path calls the server-gated patch_file Relay", () => {
  const start = worker.indexOf("async function codeProject(");
  const end = worker.indexOf("\nasync function codeConfirm(", start);
  assert.ok(start >= 0 && end > start);
  const body = worker.slice(start, end);
  assert.match(body, /codeUnifiedPatch\(path, current\.text, final\.out\[path\]\)/);
  assert.match(body, /operation: "patch_file"/);
  assert.match(body, /codeMcpCall\(env, user, proj\.repo, taskId, "dispatch_workflow", dispatchArgs, \{/);
  assert.match(body, /internalWorkbench: true/);
  assert.match(body, /reconcile: attempt > 0/);
  assert.match(body, /patch_file_pending/);
});

test("generated unified patch applies cleanly and produces the exact AI result", () => {
  const makePatch = loadPatchBuilder();
  const before = "const alpha = 1;\nfunction keep() {\n  return alpha;\n}\nconst omega = 9;\n";
  const after = "const alpha = 2;\nfunction keep() {\n  return alpha + 1;\n}\nconst omega = 9;\n";
  const patch = makePatch("src/app.js", before, after);
  assert.match(patch, /^diff --git a\/src\/app\.js b\/src\/app\.js/m);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workbench-patch-"));
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src/app.js"), before);
    const check = spawnSync("git", ["apply", "--check"], { cwd: dir, input: patch, encoding: "utf8" });
    assert.equal(check.status, 0, check.stderr || check.stdout);
    const apply = spawnSync("git", ["apply"], { cwd: dir, input: patch, encoding: "utf8" });
    assert.equal(apply.status, 0, apply.stderr || apply.stdout);
    assert.equal(fs.readFileSync(path.join(dir, "src/app.js"), "utf8"), after);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("unified patch preserves multiple separated hunks from the earlier patch builder contract", () => {
  const makePatch = loadPatchBuilder();
  const before = "line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\nline 9\nline 10\nline 11\n";
  const after = "LINE 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8\nline 9\nline 10\nLINE 11\n";
  const patch = makePatch("src/app.js", before, after);
  assert.equal((patch.match(/^@@ /gm) || []).length, 2);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workbench-patch-multihunk-"));
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src/app.js"), before);
    const check = spawnSync("git", ["apply", "--check"], { cwd: dir, input: patch, encoding: "utf8" });
    assert.equal(check.status, 0, check.stderr || check.stdout);
    const apply = spawnSync("git", ["apply"], { cwd: dir, input: patch, encoding: "utf8" });
    assert.equal(apply.status, 0, apply.stderr || apply.stdout);
    assert.equal(fs.readFileSync(path.join(dir, "src/app.js"), "utf8"), after);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("codeProject skips unchanged file outputs before creating a temporary branch", () => {
  const source = fs.readFileSync(path.resolve(__dirname, "../worker.js"), "utf8");
  const start = source.indexOf("async function codeProject(");
  const end = source.indexOf("\nasync function codeConfirm(", start);
  assert.ok(start >= 0 && end > start);
  const caller = source.slice(start, end);
  const noOp = caller.indexOf("const changedPaths = new Set(");
  const branchCreate = caller.indexOf("codeCreateTempBranch(");
  assert.ok(noOp >= 0 && branchCreate > noOp, "unchanged outputs must be filtered before a temp branch is created");
  assert.ok(caller.includes("!Object.prototype.hasOwnProperty.call(files, path)"), "new empty files must remain real changes");
  assert.ok(caller.includes("no_changes: true"));
  assert.ok(caller.includes('stage: "no_changes"'));
});

test("unified patch supports UTF-8 content plus insertion and deletion", () => {
  const makePatch = loadPatchBuilder();
  const before = "标题\n保留这一行\n删除这行\n结尾\n";
  const after = "标题\n新增：你好，世界 🌍\n保留这一行\n结尾\n";
  const patch = makePatch("src/app.js", before, after);
  assert.ok(patch);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workbench-patch-utf8-"));
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "src/app.js"), before);
    const check = spawnSync("git", ["apply", "--check"], { cwd: dir, input: patch, encoding: "utf8" });
    assert.equal(check.status, 0, check.stderr || check.stdout);
    const apply = spawnSync("git", ["apply"], { cwd: dir, input: patch, encoding: "utf8" });
    assert.equal(apply.status, 0, apply.stderr || apply.stdout);
    assert.equal(fs.readFileSync(path.join(dir, "src/app.js"), "utf8"), after);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("unchanged files produce an empty patch without mutating content", () => {
  const makePatch = loadPatchBuilder();
  assert.equal(makePatch("src/app.js", "保持原样\n", "保持原样\n"), "");
});

test("patch builder fails closed for CRLF and missing final newline", () => {
  const makePatch = loadPatchBuilder();
  assert.equal(makePatch("src/app.js", "a\r\nb\r\n", "a\r\nc\r\n"), null);
  assert.equal(makePatch("src/app.js", "a\nb", "a\nc"), null);
  assert.equal(makePatch("../worker.js", "a\n", "b\n"), null);
});

test("stable request IDs are accepted for server-side reconciliation only", () => {
  assert.match(worker, /const suppliedRequestId =[\s\S]{0,180}options\.requestId/);
  assert.match(worker, /reusedRunnerDispatch = await env\.KV\.get\("code:mcp-runner:" \+ suppliedRequestId/);
  assert.match(worker, /const requestId = suppliedRequestId && !reusedRunnerDispatch[\s\S]{0,120}await codeMcpRequestId/);
  assert.match(worker, /codeMcpClaimReplay\(claim, requestId, options\)/);
  assert.match(worker, /options\.reconcile === true[\s\S]{0,120}return null/);
});

test("legacy Gateway codeUpdateFile calls use the existing MCP update_file Relay, not Contents PUT", () => {
  const start = worker.indexOf("async function codeUpdateFile(");
  const end = worker.indexOf("\nfunction codePathProtected(", start);
  assert.ok(start >= 0 && end > start);
  const body = worker.slice(start, end);
  const relayStart = body.indexOf('if (String(repo).trim().toLowerCase() === "tianxin1300/openmanus-gateway")');
  const fallbackStart = body.indexOf("  const access = await codeRepoReadAccess", relayStart);
  assert.ok(relayStart >= 0 && fallbackStart > relayStart);
  const gatewayPath = body.slice(relayStart, fallbackStart);
  assert.match(gatewayPath, /codeMcpCall\(env, principal, repo, taskId, "update_file"/);
  assert.doesNotMatch(gatewayPath, /method:\s*"PUT"/);
  assert.match(gatewayPath, /expectedBlobSha/);
  const callsites = [...worker.matchAll(/codeUpdateFile\(/g)].filter(match => {
    const lineStart = worker.lastIndexOf("\n", match.index) + 1;
    const line = worker.slice(lineStart, worker.indexOf("\n", match.index));
    return !/^\s*async function codeUpdateFile\(/.test(line);
  });
  assert.equal(callsites.length, 8);
  for (const match of callsites) {
    const line = worker.slice(match.index, worker.indexOf("\n", match.index));
    assert.match(line, /, user, (?:taskId|scopedTaskId)\)/);
  }
});

test("running patch_file requests can be rechecked only through the authenticated task record", () => {
  const start = worker.indexOf('if (path === "/api/code/mcp/status"');
  const end = worker.indexOf('if (path === "/api/code/pending"', start);
  assert.ok(start >= 0 && end > start);
  const route = worker.slice(start, end);
  assert.match(route, /userFromReq\(request, env, url/);
  assert.match(route, /codeOwnerGuard/);
  assert.match(route, /codeTaskLoad\(env, user, repo, taskId, \{ strictRead: true \}\)/);
  assert.match(route, /saved\.request_id/);
  assert.match(route, /internalWorkbench: tool === "dispatch_workflow", requestId: saved\.request_id, reconcile: true/);
  assert.match(route, /manifest\.allowed_paths\.includes\(pathValue\)/);
});

test("Workbench Studio rechecks a pending patch_file request for the active authenticated task", () => {
  const studio = fs.readFileSync(path.resolve(__dirname, "../frontend/studio.js"), "utf8");
  assert.match(studio, /function refreshMcpStatus\(\)/);
  assert.match(studio, /window\.__omActiveTaskId/);
  assert.match(studio, /\/api\/code\/mcp\/status/);
  assert.match(studio, /setTimeout\(function \(\) \{ mcpPollTimer = 0; refreshMcpStatus\(\); \}, 2500\)/);
});

test("running Relay update_file requests are persisted and rechecked with the original request ID", () => {
  const updateStart = worker.indexOf("async function codeUpdateFile(");
  const updateEnd = worker.indexOf("\nfunction codePathProtected(", updateStart);
  const updateBody = worker.slice(updateStart, updateEnd);
  assert.match(updateBody, /mcp_request:[\s\S]{0,400}tool: "update_file"/);
  assert.match(updateBody, /args: \{ repo, path, branch: safeBranch, content: String\(text\)/);
  const routeStart = worker.indexOf('if (path === "/api/code/mcp/status"');
  const routeEnd = worker.indexOf('if (path === "/api/code/pending"', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.match(route, /saved\.tool === "update_file"/);
  assert.match(route, /codeMcpCall\(env, user, repo, taskId, tool, args/);
  assert.match(route, /requestId: saved\.request_id, reconcile: true/);
  assert.match(route, /Update committed:/);
});

test("Studio reports the actual reconciled MCP operation result", () => {
  const studio = fs.readFileSync(path.resolve(__dirname, "../frontend/studio.js"), "utf8");
  assert.match(studio, /String\(j\.message \|\| "MCP Relay 写入已完成"\)/);
  assert.match(studio, /String\(j\.message \|\| "MCP Relay 写入失败"\)/);
});

test("new files and non-LF files use the bounded Relay update_file path instead of failing or direct writes", () => {
  const start = worker.indexOf("async function codeProject(");
  const end = worker.indexOf("\nasync function codeConfirm(", start);
  const body = worker.slice(start, end);
  assert.match(body, /!current\.exists \|\| !String\(current\.text \|\| ""\)\.endsWith\("\\n"\) \|\| \/\\r\//);
  assert.match(body, /codeUpdateFile\(env, proj\.repo, path, final\.out\[path\],[\s\S]{0,180}user, taskId\)/);
  assert.match(body, /staged\.pending/);
});

test("patch_file binds checkpoint SHA, compares Gateway live SHA, and forwards checkpoint SHA", () => {
  const start = worker.indexOf("async function codeProject(");
  const end = worker.indexOf("\nasync function codeConfirm(", start);
  const body = worker.slice(start, end);
  assert.match(body, /const expectedBlob = checkpointFiles\[path\] && checkpointFiles\[path\]\.base_blob_sha/);
  assert.match(body, /expected_blob_sha: expectedBlob/);
  const mcpStart = worker.indexOf("async function codeMcpCall(");
  const mcpEnd = worker.indexOf("\nfunction ", mcpStart + 10);
  const mcp = worker.slice(mcpStart, mcpEnd > mcpStart ? mcpEnd : undefined);
  assert.match(mcp, /checkpointBlobSha = String\(checkpoint\.files && checkpoint\.files\[patchPath\] && checkpoint\.files\[patchPath\]\.base_blob_sha/);
  assert.match(mcp, /expectedBlobSha !== checkpointBlobSha/);
  assert.match(mcp, /expected_blob_sha: expectedBlobSha/);
  assert.match(mcp, /expected_blob_sha: expectedBlobSha[\s\S]{0,100}allowed_paths_json/);
});

test("Gateway and Actions independently reject direct merge_branch and rollback main writes", () => {
  const start = worker.indexOf("async function codeMcpCall(");
  const end = worker.indexOf("\nfunction ", start + 10);
  const body = worker.slice(start, end > start ? end : undefined);
  assert.match(body, /\["merge_branch", "rollback"\]\.includes\(operation\)[\s\S]{0,220}direct_main_write_denied/);
  const workflow = fs.readFileSync(path.resolve(__dirname, "../.github/workflows/workbench-github-write.yml"), "utf8");
  const validator = fs.readFileSync(path.resolve(__dirname, "../scripts/workbench-github-write-validate.py"), "utf8");
  assert.match(validator, /if v\["OPERATION"\] in \{"merge_branch", "rollback"\}:[\s\S]{0,160}Direct main mutation/);
  assert.match(workflow, /merge_branch\)[\s\S]{0,180}Direct merge_branch is forbidden/);
  assert.match(workflow, /rollback\)[\s\S]{0,180}Direct rollback is forbidden/);
  assert.doesNotMatch(workflow, /git push origin HEAD:refs\/heads\/main/);
});

test("legacy merge and rollback helpers cannot mutate main outside the MCP workflow gate", () => {
  const mergeStart = worker.indexOf("async function codeMergeTempBranch(");
  const mergeEnd = worker.indexOf("\nfunction codeMergeConfirmation(", mergeStart);
  const merge = worker.slice(mergeStart, mergeEnd);
  assert.match(merge, /safeBase === "main"[\s\S]{0,180}direct_main_write_denied/);
  const rollbackStart = worker.indexOf("async function codeRollbackUnlocked(");
  const rollbackEnd = worker.indexOf("\nasync function ", rollbackStart + 10);
  const rollback = worker.slice(rollbackStart, rollbackEnd);
  assert.match(rollback, /base === "main"[\s\S]{0,180}direct_main_write_denied/);
});

test("Relay and Actions require and independently compare expected_blob_sha for patch_file", () => {
  const relay = fs.readFileSync(path.resolve(__dirname, "../.github/workflows/controlled-workflow-dispatch-relay.yml"), "utf8");
  const action = fs.readFileSync(path.resolve(__dirname, "../.github/workflows/workbench-github-write.yml"), "utf8");
  const validator = fs.readFileSync(path.resolve(__dirname, "../scripts/workbench-github-write-validate.py"), "utf8");
  assert.match(relay, /"patch_file"/);
  assert.match(relay, /patch_file requires bounded patch_b64 and expected_blob_sha/);
  assert.match(validator, /patch_file requires bounded patch_b64 and expected_blob_sha/);
  assert.match(action, /ACTUAL_BLOB=.*git rev-parse/);
  assert.match(action, /test "\$ACTUAL_BLOB" = "\$EXPECTED_BLOB_SHA"/);
});


test("Gateway Workbench branch creation persists Manifest/checkpoint before protected Relay dispatch", () => {
  const start = worker.indexOf("async function codeCreateTempBranch(");
  const end = worker.indexOf("\nasync function codeDeleteBranch(", start);
  assert.ok(start >= 0 && end > start);
  const body = worker.slice(start, end);
  assert.match(body, /scopeRepo === "tianxin1300\/openmanus-gateway"/);
  assert.match(body, /codeTaskRecord\(env, principal, scopeRepo, taskId/);
  assert.match(body, /checkpoint, task_manifest: manifest/);
  assert.match(body, /operation: "create_branch"/);
  assert.match(body, /codeMcpCall\(env, principal, scopeRepo, taskId, "dispatch_workflow"/);
  assert.match(body, /codeMcpCall\(env, principal, scopeRepo, taskId, "dispatch_workflow", attemptDispatchArgs/);
  assert.match(body, /当前 attempt 已有 Relay 派发在途/);
  assert.doesNotMatch(body, /for \(let attempt = 0; attempt < 3; attempt\+\+\)/, "an accepted pending Relay request must not be redispatched");
  assert.match(body, /target_inputs: \{ \.\.\.dispatchArgs\.target_inputs, task_id: taskId, request_id: requestId \}/, "Relay inputs must carry the authenticated task_id and attempt request_id");
  assert.match(body, /const attemptRecord = await codeTaskRecord[\s\S]*mcp_request: \{ request_id: requestId, attempt: attemptNumber[\s\S]*target_inputs: attemptDispatchArgs.target_inputs/);
  assert.match(body, /attemptRecord\.mcp_request\.target_inputs[\s\S]*task_id[\s\S]*request_id/, "read-back must verify both persisted Relay correlation ids");
  const dispatchCall = body.indexOf('codeMcpCall(env, principal, scopeRepo, taskId, "dispatch_workflow", attemptDispatchArgs');
  assert.ok(body.indexOf("const attemptRecord = await codeTaskRecord") < dispatchCall, "attempt and request_id must be persisted together before MCP dispatch");
  assert.match(body, /priorRequest && priorInputs && priorInputs.operation === "create_branch"/);
});

test("codeMcpCall revalidates create/delete branch operations against the immutable checkpoint", () => {
  const start = worker.indexOf("async function codeMcpCall(");
  const end = worker.indexOf("\nfunction ", start + 10);
  const body = worker.slice(start, end > start ? end : undefined);
  assert.match(body, /\["create_branch", "delete_branch", "create_pr", "merge_pr"\]\.includes\(workbenchOperation\)/);
  assert.match(body, /targetBranch !== String\(checkpoint && checkpoint\.branch/);
  assert.match(body, /expectedInputSha !== String\(checkpoint && checkpoint\.base_sha/);
  assert.match(body, /allowed_paths_json: JSON\.stringify\(allowedPaths\)/);
});

test("pending Workbench branch creation is reconciled without dispatching a second branch", () => {
  const start = worker.indexOf('if (path === "/api/code/mcp/status"');
  const end = worker.indexOf('if (path === "/api/code/pending"', start);
  assert.ok(start >= 0 && end > start);
  const route = worker.slice(start, end);
  assert.match(route, /"patch_file", "create_branch", "delete_branch", "delete_file"/);
  assert.match(route, /task\.stage === "branch_creation_pending"/);
  assert.match(route, /codeWorkbenchBranchKey\(user, repo\)/);
  const helperStart = worker.indexOf("async function codeCreateTempBranch(");
  const helperEnd = worker.indexOf("\nasync function codeDeleteBranch(", helperStart);
  const helper = worker.slice(helperStart, helperEnd);
  assert.match(helper, /priorRequest && priorRequest\.tool === "dispatch_workflow"/);
  assert.match(helper, /priorRequest\.request_id/);
});

test("Gateway branch deletion uses task-bound protected Relay, never Git Data DELETE", () => {
  const start = worker.indexOf("async function codeDeleteBranch(");
  const end = worker.indexOf("\nasync function codeMergeTempBranch(", start);
  assert.ok(start >= 0 && end > start);
  const body = worker.slice(start, end);
  const gatewayStart = body.indexOf('if (scopeRepo === "tianxin1300/openmanus-gateway")');
  const gatewayEnd = body.indexOf("\n  }\n  return await codeGhApi", gatewayStart);
  assert.ok(gatewayStart >= 0 && gatewayEnd > gatewayStart);
  const gateway = body.slice(gatewayStart, gatewayEnd);
  assert.match(gateway, /codeTaskLoad\(env, principal, scopeRepo, taskId/);
  assert.match(gateway, /codeWorkbenchPolicyEvaluate\(/);
  assert.match(gateway, /operation: "delete_branch"/);
  assert.match(gateway, /codeMcpCall\(env, principal, scopeRepo, taskId, "dispatch_workflow"/);
  assert.doesNotMatch(gateway, /method: "DELETE"/);
  assert.match(gateway, /resultSha === headSha/);
});

test("Gateway branch deletion call sites pass authenticated task scope", () => {
  const calls = [...worker.matchAll(/codeDeleteBranch\(/g)].filter(match => {
    const lineStart = worker.lastIndexOf("\n", match.index) + 1;
    const line = worker.slice(lineStart, worker.indexOf("\n", match.index));
    return !/^\s*async function codeDeleteBranch\(/.test(line) && !/codeDeleteBranch\(env, repo, scratch\)/.test(line);
  });
  assert.ok(calls.length >= 20);
  for (const match of calls) {
    const line = worker.slice(match.index, worker.indexOf("\n", match.index));
    assert.match(line, /, (?:user, (?:taskId|old\.task_id|p\.task_id)|p\.owner_user, p\.task_id)\)/, line);
  }
  assert.match(worker, /pending: \{ \.\.\.pending, owner_user: String\(user\) \}/);
});
