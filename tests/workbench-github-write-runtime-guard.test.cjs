"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
// These tests execute the shared validator process directly. They are not evidence
// that GitHub Actions has executed the target Job; that remains a separate gate.
const validator = path.join(root, "scripts", "workbench-github-write-validate.py");
const relay = fs.readFileSync(path.join(root, ".github", "workflows", "controlled-workflow-dispatch-relay.yml"), "utf8");
const targetWorkflow = fs.readFileSync(path.join(root, ".github", "workflows", "workbench-github-write.yml"), "utf8");
const testProject = fs.readFileSync(path.join(root, ".github", "workflows", "test-project.yml"), "utf8");

function envFor(operation) {
  return {
    ...process.env,
    REPOSITORY: "tianxin1300/openmanus-gateway",
    CURRENT_REPOSITORY: "tianxin1300/openmanus-gateway",
    TRIGGER_ACTOR: "github-actions[bot]",
    REQUEST_ID: "mcp-" + "a".repeat(48),
    TASK_ID: "task-12345678-1234-4234-9234-123456789abc",
    OPERATION: operation,
    BRANCH: "code/runtime-guard",
    BASE_REF: "main",
    PATH_VALUE: "README.md",
    CONTENT_B64: "",
    PATCH_B64: Buffer.from("diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-old\n+new\n", "utf8").toString("base64"),
    MESSAGE: "runtime guard test",
    EXPECTED_HEAD_SHA: "a".repeat(40),
    EXPECTED_BRANCH_SHA: "b".repeat(40),
    EXPECTED_BLOB_SHA: "c".repeat(40),
    COMMIT_SHA: "d".repeat(40),
    EXPECTED_BASE_SHA: "e".repeat(40),
    PR_TITLE: "",
    PR_BODY: "",
    PR_NUMBER: "",
    APPROVER: "",
    CONFIRM_MAIN_WRITE: "",
    ALLOWED_PATHS_JSON: JSON.stringify(["README.md"])
  };
}

function execute(operation, overrides = {}) {
  return spawnSync("python3", [validator], {
    cwd: root,
    encoding: "utf8",
    env: { ...envFor(operation), ...overrides }
  });
}

test("target workflow invokes the shared validator after the trusted main checkout", () => {
  const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "workbench-github-write.yml"), "utf8");
  assert.match(workflow, /python3 scripts\/workbench-github-write-validate\.py/);
  assert.ok(workflow.indexOf("Checkout trusted repository scripts") >= 0);
  assert.ok(workflow.indexOf("Checkout trusted validator source") < workflow.indexOf("Validate request and task scope"));
  assert.doesNotMatch(workflow, /python3 - <<'PY'/);
});

test("shared validator rejects merge_branch before any Git write", () => {
  const result = execute("merge_branch");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, /Direct main mutation via merge_branch\/rollback is forbidden/);
});

test("shared validator rejects missing task identity before any Git write", () => {
  const result = execute("update_file", { TASK_ID: "" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, /Gateway-bound task_id/);
});

test("shared validator rejects rollback before any Git write", () => {
  const result = execute("rollback");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr + result.stdout, /Direct main mutation via merge_branch\/rollback is forbidden/);
});

test("shared validator accepts a bounded patch_file request with the Gateway Actions bot identity", () => {
  const result = execute("patch_file");
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Workbench request passed repository, branch, task-path, and SHA validation/);
});

test("reusable Target workflow calls are validation-only and exercise the real validator job", () => {
  assert.match(targetWorkflow, /workflow_call:/);
  assert.match(targetWorkflow, /validation_only:/);
  assert.match(targetWorkflow, /Validate negative operation in the reusable Target workflow Job/);
  assert.match(targetWorkflow, /needs: validate/);
  assert.match(targetWorkflow, /github\.workflow_ref == format\('\{0\}\/\.github\/workflows\/workbench-github-write\.yml@refs\/heads\/main'/);
  assert.match(testProject, /uses: \.\/\.github\/workflows\/workbench-github-write\.yml/);
  assert.match(testProject, /operation: merge_branch/);
  assert.match(testProject, /operation: rollback/);
});

test("Relay still requires the OpenManus GitHub App Installation identity", () => {
  assert.match(relay, /TRIGGER_ACTOR:\s*\$\{\{\s*github\.actor\s*\}\}/);
  assert.match(relay, /TRIGGER_ACTOR.*openmanus-gateway-app\[bot\]/);
  assert.match(relay, /Workbench writes require the OpenManus GitHub App Installation identity/);
});
