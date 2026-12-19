"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

const workflow = fs.readFileSync(
  path.resolve(__dirname, "../.github/workflows/controlled-workflow-dispatch-relay.yml"),
  "utf8"
);

function extractRelayValidator() {
  const stepStart = workflow.indexOf("      - name: Parse and validate dispatch request");
  const runMarker = "        run: |\n";
  const runStart = workflow.indexOf(runMarker, stepStart);
  const nextStep = workflow.indexOf("\n      - name:", runStart);
  assert.ok(stepStart >= 0 && runStart > stepStart && nextStep > runStart, "Relay validation step exists");
  const shell = workflow.slice(runStart + runMarker.length, nextStep)
    .split("\n")
    .map(line => line.startsWith("          ") ? line.slice(10) : line)
    .join("\n");
  const match = shell.match(/(?:^|\n)python3 - <<'PY'\n([\s\S]*?)\nPY(?:\n|$)/);
  assert.ok(match, "Relay Python validator heredoc exists");
  return match[1];
}

const validator = extractRelayValidator();

function validateWorkbench(inputs, requestId, suppliedRequestId = requestId) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-workbench-policy-"));
  try {
    return spawnSync("python3", ["-c", validator], {
      encoding: "utf8",
      env: {
        ...process.env,
        EVENT_NAME: "workflow_dispatch",
        CURRENT_REPOSITORY: "tianxin1300/openmanus-gateway",
        MANUAL_WORKFLOW: "workbench-github-write.yml",
        MANUAL_REF: "main",
        MANUAL_INPUTS: JSON.stringify({ ...inputs, task_id: "task-12345678-1234-4123-8123-123456789abc", request_id: suppliedRequestId }),
        MANUAL_REQUEST_ID: requestId,
        TRIGGER_ACTOR: "openmanus-gateway-app[bot]",
        GITHUB_RUN_ID: "50250000002",
        GITHUB_OUTPUT: path.join(tempDir, "output.txt")
      }
    });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function validate(targetRef, inputs) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-policy-"));
  try {
    return spawnSync("python3", ["-c", validator], {
      encoding: "utf8",
      env: {
        ...process.env,
        EVENT_NAME: "workflow_dispatch",
        CURRENT_REPOSITORY: "tianxin1300/openmanus-gateway",
        MANUAL_WORKFLOW: "test-project.yml",
        MANUAL_REF: targetRef,
        MANUAL_INPUTS: JSON.stringify(inputs),
        MANUAL_REQUEST_ID: "relay-policy-test-20261218",
        TRIGGER_ACTOR: "tianxin1300",
        GITHUB_RUN_ID: "50250000001",
        GITHUB_OUTPUT: path.join(tempDir, "output.txt")
      }
    });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

test("Relay allows matching ci/* branches for test-project with explicit authorization", () => {
  const branch = "ci/actions-first-phase-20261218";
  const result = validate(branch, { ref: branch, authorize_l4: "yes" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /passed repository, workflow-category, ref, and input validation/i);
});

test("Relay continues to allow matching legacy fix/p0-* branches", () => {
  const branch = "fix/p0-agent-execution-chain";
  const result = validate(branch, { ref: branch, authorize_l4: "yes" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("Relay allows code/* only when the matching Workbench task_id is present", () => {
  const branch = "code/workbench-task-20261219";
  const taskId = "task-12345678-1234-4234-9234-123456789abc";
  const allowed = validate(branch, { ref: branch, authorize_l4: "no", task_id: taskId });
  assert.equal(allowed.status, 0, allowed.stderr || allowed.stdout);
  const missingTask = validate(branch, { ref: branch, authorize_l4: "no" });
  assert.notEqual(missingTask.status, 0);
  assert.match(missingTask.stderr, /matching ci\/\*, fix\/p0-\* or task-bound code\/\* refs/i);
  const traversal = validate("code/../main", { ref: "code/../main", authorize_l4: "no", task_id: taskId });
  assert.notEqual(traversal.status, 0, "task-bound code refs must not contain traversal segments");
});

test("Relay forwards a well-formed task_id for task-correlated test-project dispatch", () => {
  const branch = "ci/dispatch-task-terminal-closure-20261218";
  const result = validate(branch, { ref: branch, authorize_l4: "no", task_id: "task-12345678-1234-4234-9234-123456789abc" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("Relay rejects malformed task_id values for test-project", () => {
  const branch = "ci/dispatch-task-terminal-closure-20261218";
  const result = validate(branch, { ref: branch, authorize_l4: "no", task_id: "mcp-not-a-task-id" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /task_id is invalid/i);
});

test("Relay rejects main for test-project even when ref matches", () => {
  const result = validate("main", { ref: "main", authorize_l4: "yes" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /matching ci\/\*, fix\/p0-\* or task-bound code\/\* refs/i);
});

test("Relay rejects a ref input that differs from target_ref", () => {
  const result = validate("ci/actions-first-phase-20261218", {
    ref: "ci/another-branch",
    authorize_l4: "yes"
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /matching ci\/\*, fix\/p0-\* or task-bound code\/\* refs/i);
});

test("Relay rejects test-project requests without explicit authorize_l4", () => {
  const result = validate("ci/actions-first-phase-20261218", {
    ref: "ci/actions-first-phase-20261218"
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /requires ref\/authorize_l4/i);
});

test("Relay rejects invalid authorize_l4 values", () => {
  const branch = "ci/actions-first-phase-20261218";
  const result = validate(branch, { ref: branch, authorize_l4: "maybe" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /authorize_l4 must be the explicit no\/yes choice/i);
});

const targetWorkflow = fs.readFileSync(
  path.resolve(__dirname, "../.github/workflows/test-project.yml"),
  "utf8"
);
const workbenchWriteWorkflow = fs.readFileSync(
  path.resolve(__dirname, "../.github/workflows/workbench-github-write.yml"),
  "utf8"
);

test("Relay accepts Workbench request_id only when it matches the Gateway-generated ID", () => {
  const requestId = "mcp-" + "a".repeat(48);
  const inputs = {
    task_id: "task-12345678-1234-4234-9234-123456789abc",
    operation: "create_branch",
    repo: "tianxin1300/openmanus-gateway",
    branch: "code/relay-request-id-test",
    base_ref: "main",
    expected_head_sha: "a".repeat(40),
    allowed_paths_json: JSON.stringify(["README.md"]),
    message: "Relay request_id contract test"
  };
  const accepted = validateWorkbench(inputs, requestId);
  assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout);

  const mismatch = validateWorkbench(inputs, requestId, requestId + "f");
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /request_id must match the server-generated relay request/);
});

test("Relay allowlist change preserves merge_branch and rollback runtime denials", () => {
  assert.match(targetWorkflow, /target-job-negative-merge-branch:/);
  assert.match(targetWorkflow, /target-job-negative-rollback:/);
  assert.match(workbenchWriteWorkflow, /Direct main mutation via merge_branch\/rollback is forbidden/);
  assert.match(workbenchWriteWorkflow, /Direct merge_branch is forbidden/);
  assert.match(workbenchWriteWorkflow, /Direct rollback is forbidden/);
  const operationStart = workflow.indexOf("              operation_fields = {");
  const operationEnd = workflow.indexOf(String.fromCharCode(10) + "              }", operationStart);
  assert.ok(operationStart >= 0 && operationEnd > operationStart, "Relay Workbench operation allowlist exists");
  assert.doesNotMatch(workflow.slice(operationStart, operationEnd), /merge_branch|rollback/);
});

test("task-bound dispatch produces fresh, secret-scanned live Runner output", () => {
  const validate = targetWorkflow.slice(
    targetWorkflow.indexOf("      - name: Validate reusable evidence manifest"),
    targetWorkflow.indexOf("      - name: Create masked output-scan canary")
  );
  const fastStart = targetWorkflow.indexOf("  fast-validation:");
  const fastEnd = targetWorkflow.indexOf("  target-job-negative-merge-branch:", fastStart);
  const fastValidation = targetWorkflow.slice(fastStart, fastEnd);
  const logJobStart = targetWorkflow.lastIndexOf("  runner-log-stream:");
  const logJob = targetWorkflow.slice(logJobStart);
  const validationScript = fs.readFileSync(path.resolve(__dirname, "../scripts/run-test-project-validation.sh"), "utf8");

  assert.ok(validate.includes("TASK_ID: ${{ inputs.task_id }}"));
  assert.ok(validate.includes('if [[ -n "$TASK_ID" ]]; then'));
  assert.ok(validate.includes("reuse=false"));
  assert.ok(fastValidation.includes("Run planned L1/L2 tests without task-bound streaming"));
  assert.ok(fastValidation.includes("inputs.task_id != ''"));
  assert.ok(logJobStart > 0, "task-bound OIDC Runner job must exist");
  assert.ok(logJob.includes("STREAM_LOGS: \"true\""));
  assert.ok(logJob.includes("TASK_ID: ${{ inputs.task_id }}"));
  assert.ok(logJob.includes("REQUEST_ID: ${{ inputs.request_id }}"));
  assert.ok(logJob.includes("RUNNER_LOG_SOURCE_JOB: runner-log-stream"));
  assert.ok(logJob.includes("bash scripts/run-test-project-validation.sh"));
  assert.ok(logJob.includes("Upload sanitized task-bound Runner output artifact"));
  assert.ok(validationScript.includes('python3 scripts/runner-log-stream.py --file "$TEST_LOG" --done-file "$DONE_FILE"'));
  assert.ok(validationScript.includes('node scripts/secret-canary-scan.mjs --paths "$TEST_LOG"'));
  assert.ok(validationScript.includes('wait "$STREAM_PID"'));
  assert.doesNotMatch(logJob, /REUSED_PASS_EVIDENCE|Download sanitized fast-validation Runner output|output was withheld|output was unavailable/);
});
