const test = require("node:test");
const assert = require("node:assert/strict");
const buildTestPlan = async input => (await import("../scripts/ci-test-plan.mjs")).buildTestPlan(input);

const allTests = [
  "tests/agent-context-unification.test.cjs",
  "tests/github-app-installation.test.cjs",
  "tests/github-app-touch-target.test.cjs",
  "tests/my-github-mcp-contract.test.cjs",
  "tests/workbench-repo-acl.test.cjs",
  "tests/workbench-worker-runtime-acl.test.cjs",
  "tests/workbench-github-write-runtime-guard.test.cjs",
  "tests/code-permission-guard.test.cjs",
  "tests/agent-conversation-capability.test.cjs",
  "tests/agent-tool-policy.test.cjs",
  "tests/code-auto-debug.test.cjs",
  "tests/code-mode-providers.test.cjs",
  "tests/ci-test-plan.test.cjs",
  "tests/task-manifest.test.cjs",
  "tests/workbench-acceptance.test.cjs",
  "tests/workbench-acceptance-phase1.test.cjs",
  "tests/workbench-behavior.test.cjs",
  "tests/workbench-project-read.test.cjs",
  "tests/workbench-project-registry.test.cjs",
  "tests/workbench-secret-isolation.test.cjs",
  "tests/workflow-cache-coordination.test.cjs",
  "tests/workflow-installation-freeze-inventory.test.cjs",
  "tests/workflow-trigger-contract.test.cjs",
  "tests/runner-log-delivery-closure.test.cjs",
  "tests/runner-log-stream.test.cjs",
  "tests/runner-log-stream-http.test.cjs",
  "tests/runner-oidc-verification.test.cjs",
  "tests/code-runner-target-monitor.test.cjs"
];

test("workflow changes select distinct L1 and L2 coverage", async () => {
  const plan = await buildTestPlan({ changed: [".github/workflows/test-project.yml"], allTests });
  assert.ok(plan.l1Files.includes("tests/workflow-trigger-contract.test.cjs"));
  assert.ok(plan.l2Files.includes("tests/workflow-cache-coordination.test.cjs"));
  assert.ok(plan.l2Files.length > 0);
  assert.equal(plan.l3Required, true);
  assert.equal(plan.l4Required, false);
});

test("module changes select unit tests and separate integration regression", async () => {
  const plan = await buildTestPlan({ changed: ["workbench/tool-policy.js"], allTests });
  assert.ok(plan.l1Files.includes("tests/agent-tool-policy.test.cjs"));
  assert.ok(plan.l2Files.includes("tests/workbench-behavior.test.cjs"));
  assert.ok(plan.l2Files.includes("tests/workbench-project-read.test.cjs"));
  assert.equal(plan.l3Required, true);
  assert.equal(plan.l4Required, false);
});

test("Workbench service policy changes do not trigger the device matrix", async () => {
  const plan = await buildTestPlan({ changed: ["workbench/tool-policy.js"], allTests });
  assert.equal(plan.l4Required, false);
});

test("workbench UI paths trigger the L4 matrix", async () => {
  const plan = await buildTestPlan({ changed: ["workbench/ui/panel.js"], allTests });
  assert.equal(plan.l4Required, true);
});

test("Runner uploader changes always include the streaming and delivery regression suite in PR CI", async () => {
  const plan = await buildTestPlan({ changed: ["scripts/runner-log-stream.py"], allTests });
  for (const file of [
    "tests/runner-log-delivery-closure.test.cjs",
    "tests/runner-log-stream.test.cjs",
    "tests/runner-log-stream-http.test.cjs",
    "tests/runner-oidc-verification.test.cjs",
    "tests/code-runner-target-monitor.test.cjs"
  ]) assert.ok(plan.l1Files.includes(file), file + " must be a required PR CI test");
});
 
test("worker entry ACL changes select only the permission and Workbench ACL regression suites", async () => {
  const plan = await buildTestPlan({ changed: ["worker.js"], allTests });
  assert.deepEqual(plan.l1Files, [
    "tests/agent-conversation-capability.test.cjs",
    "tests/code-permission-guard.test.cjs",
    "tests/github-app-installation.test.cjs",
    "tests/github-app-touch-target.test.cjs"
  ]);
  assert.deepEqual(plan.l2Files, [
    "tests/my-github-mcp-contract.test.cjs",
    "tests/workbench-behavior.test.cjs",
    "tests/workbench-github-write-runtime-guard.test.cjs",
    "tests/workbench-repo-acl.test.cjs",
    "tests/workbench-worker-runtime-acl.test.cjs"
  ]);
  assert.equal(plan.l3Required, true);
  assert.equal(plan.l4Required, false);
});

test("GitHub App module changes do not fall back to the full Node suite", async () => {
  const plan = await buildTestPlan({ changed: ["github-app.js"], allTests });
  assert.deepEqual(plan.l1Files, [
    "tests/github-app-installation.test.cjs",
    "tests/github-app-touch-target.test.cjs",
    "tests/my-github-mcp-contract.test.cjs"
  ]);
  assert.deepEqual(plan.l2Files, [
    "tests/workbench-repo-acl.test.cjs",
    "tests/workbench-worker-runtime-acl.test.cjs"
  ]);
  assert.equal(plan.fallbackReason, "");
});


test("test planner changes select their own CI contract test rather than the full suite", async () => {
  const plan = await buildTestPlan({ changed: ["tests/ci-test-plan.test.cjs"], allTests });
  assert.ok(plan.l1Files.includes("tests/ci-test-plan.test.cjs"));
  assert.equal(plan.l1Files.length, 1);
  assert.deepEqual(plan.l2Files, []);
  assert.equal(plan.l3Required, false);
  assert.equal(plan.l4Required, false);
});

test("Playwright harness changes do not trigger frontend L4", async () => {
  const plan = await buildTestPlan({ changed: ["scripts/playwright-smoke.mjs"], allTests });
  assert.equal(plan.l4Required, false);
});

test("unknown changes fall back to the full Node test set", async () => {
  const plan = await buildTestPlan({ changed: ["unknown/new-runtime-area/file.js"], allTests });
  assert.deepEqual(plan.l1Files, [...allTests].sort());
  assert.deepEqual(plan.l2Files, []);
  assert.match(plan.fallbackReason, /unmapped-change/);
});

test("empty diff falls back to the full Node test set", async () => {
  const plan = await buildTestPlan({ changed: [], allTests });
  assert.deepEqual(plan.l1Files, [...allTests].sort());
  assert.equal(plan.l3Required, true);
});

test("documentation mixed with worker entry changes preserves separate L1 and L2 coverage", async () => {
  const plan = await buildTestPlan({ changed: ["worker.js", ".github/copilot-instructions.md", "PROJECT-MEMORY.md"], allTests });
  assert.ok(plan.l1Files.includes("tests/agent-conversation-capability.test.cjs"));
  assert.ok(plan.l1Files.includes("tests/github-app-installation.test.cjs"));
  assert.ok(plan.l2Files.includes("tests/workbench-behavior.test.cjs"));
  assert.ok(plan.l2Files.includes("tests/workbench-repo-acl.test.cjs"));
  assert.ok(plan.l2Files.length < allTests.length);
  assert.equal(plan.fallbackReason, "");
});

test("documentation-only changes are DOCS_ONLY and do not run code tests", async () => {
  const plan = await buildTestPlan({ changed: ["PROJECT-MEMORY.md", ".github/copilot-instructions.md"], allTests });
  assert.deepEqual(plan.l1Files, []);
  assert.deepEqual(plan.l2Files, []);
  assert.deepEqual(plan.levels, []);
  assert.equal(plan.docsOnly, true);
  assert.equal(plan.l3Required, false);
  assert.equal(plan.l4Required, false);
  assert.equal(plan.fallbackReason, "docs-only");
});

test("Worker Wrangler config changes select integration validation without the browser device matrix", async () => {
  const plan = await buildTestPlan({ changed: ["wrangler.toml"], allTests });
  assert.ok(plan.l1Files.includes("tests/ci-test-plan.test.cjs"));
  assert.ok(plan.l2Files.includes("tests/workflow-cache-coordination.test.cjs"));
  assert.equal(plan.l3Required, true);
  assert.equal(plan.l4Required, false);
});


test("test-project reports each test file duration and streams its output while running", () => {
  const fs = require("node:fs");
  const script = fs.readFileSync(require("node:path").resolve(__dirname, "../scripts/run-test-project-validation.sh"), "utf8");
  assert.ok(script.includes('node --test "$file"'));
  assert.ok(script.includes("FILE_START: level=%s file=%s"));
  assert.ok(script.includes("FILE_TIMING: level=%s file=%s duration_ms=%s exit=%s"));
  assert.equal((script.match(/run_tests "L[12]/g) || []).length, 2);
  assert.equal(script.includes('node --test "$file" 2>&1 | tee -a "$TEST_LOG" >/dev/null'), false);
});


test("Workbench repository ACL test changes do not fan out to the full Workbench test group", async () => {
  const plan = await buildTestPlan({ changed: ["tests/workbench-repo-acl.test.cjs"], allTests });
  assert.deepEqual(plan.l1Files, ["tests/workbench-repo-acl.test.cjs"]);
  assert.deepEqual(plan.l2Files, []);
  assert.equal(plan.l3Required, false);
  assert.equal(plan.l4Required, false);
});


test("Workbench Worker runtime ACL test changes do not fan out to the full Workbench test group", async () => {
  const plan = await buildTestPlan({ changed: ["tests/workbench-worker-runtime-acl.test.cjs"], allTests });
  assert.deepEqual(plan.l1Files, ["tests/workbench-worker-runtime-acl.test.cjs"]);
  assert.deepEqual(plan.l2Files, []);
  assert.equal(plan.l3Required, false);
  assert.equal(plan.l4Required, false);
});
