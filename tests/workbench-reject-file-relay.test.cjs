"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const worker = fs.readFileSync(path.resolve(__dirname, "../worker.js"), "utf8");

test("Gateway Workbench reject-file deletion uses the protected delete_file Relay", () => {
  const start = worker.indexOf("async function codeWorkbenchBranchRejectFileUnlocked(");
  const end = worker.indexOf("\nasync function codeWorkbenchBranchRejectFile(", start);
  assert.ok(start >= 0 && end > start, "reject-file production handler exists");
  const body = worker.slice(start, end);
  assert.match(body, /operation: "delete_file"/);
  const mcpCallStart = worker.indexOf("async function codeMcpCall(");
  const mcpCallEnd = worker.indexOf("\nasync function handle(", mcpCallStart);
  const mcpCall = worker.slice(mcpCallStart, mcpCallEnd);
  assert.match(mcpCall, /workbenchOperation === "delete_file"/);
  assert.match(mcpCall, /reconcileSaved/);
  assert.match(mcpCall, /expected_blob_sha: expectedBlobSha/);
  assert.match(body, /expected_head_sha: expectedHeadSha/);
  assert.match(body, /expected_blob_sha: String\(staged\.sha\)/);
  assert.ok(body.includes('target_inputs: { ...dispatchArgs.target_inputs, expected_head_sha: expectedHeadSha, expected_blob_sha: String(staged.sha) }'));
  assert.doesNotMatch(body, /patchShaContext/);
  assert.match(body, /codeMcpCall\(env, user, repo, taskId, "dispatch_workflow", dispatchArgs,\s*\{\s*internalWorkbench: true, requestId\s*\}\)/);
  const gatewayStart = body.indexOf('if (repo === "tianxin1300/openmanus-gateway")');
  const gatewayEnd = body.indexOf('} else {', gatewayStart);
  assert.ok(gatewayStart >= 0 && gatewayEnd > gatewayStart, "Gateway deletion branch is isolated");
  assert.doesNotMatch(body.slice(gatewayStart, gatewayEnd), /method: "DELETE"/);
});

test("authenticated MCP status reconciliation accepts only Manifest-scoped delete_file requests", () => {
  const start = worker.indexOf('if (path === "/api/code/mcp/status" && request.method === "GET")');
  const end = worker.indexOf("// ---- v105：代码助手的预览面板接口", start);
  assert.ok(start >= 0 && end > start, "MCP status route exists");
  const body = worker.slice(start, end);
  assert.match(body, /"patch_file", "create_branch", "delete_branch", "delete_file"/);
  assert.match(body, /\["patch_file", "delete_file"\]\.includes\(saved\.target_inputs\.operation\)/);
  assert.match(body, /manifest\.allowed_paths\.includes\(pathValue\)/);
});

test("Workbench merge gate matches the exact-SHA L1/L2, L3 and L4 job checks", () => {
  const workflow = fs.readFileSync(path.resolve(__dirname, "../.github/workflows/workbench-github-write.yml"), "utf8");
  assert.ok(workflow.includes('check_required_run "L1/L2 impact-based tests (exact SHA evidence)" "false"'));
  assert.ok(workflow.includes('check_required_run "L3 integration E2E (GitHub PR lifecycle and approval authorization)" "false"'));
  assert.ok(workflow.includes('check_required_run "L4 browser, device and isolated preview matrix" "false"'));
  assert.equal(workflow.includes('.name == "test-project"'), false);
});

test("Workbench Git write workflow shell syntax and merge readback stay inside the operation step", () => {
  const workflow = fs.readFileSync(path.resolve(__dirname, "../.github/workflows/workbench-github-write.yml"), "utf8");
  const newline = String.fromCharCode(10);
  const stepStart = workflow.indexOf('      - name: Execute Git operation with optimistic concurrency');
  const runMarker = "        run: |" + newline;
  const runStart = workflow.indexOf(runMarker, stepStart);
  const nextStep = workflow.indexOf(newline + "      - name:", runStart);
  assert.ok(stepStart >= 0 && runStart > stepStart && nextStep > runStart, "Git operation shell step exists");
  const script = workflow.slice(runStart + runMarker.length, nextStep)
    .split(newline)
    .map(line => line.startsWith("          ") ? line.slice(10) : line)
    .join(newline);
  const syntax = spawnSync("bash", ["-n"], { input: script, encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr || syntax.stdout || "bash -n rejected the Workbench Git operation script");
  assert.equal((workflow.match(/- name: Upload structured result/g) || []).length, 1, "structured result is uploaded once");
  assert.ok(workflow.indexOf('MERGED="true"') < workflow.indexOf("- name: Upload structured result"), "merge readback completes before artifact upload");
});
