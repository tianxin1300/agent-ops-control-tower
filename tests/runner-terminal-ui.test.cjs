"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

const index = fs.readFileSync(path.join(__dirname, "../frontend/index.html"), "utf8");
const studio = fs.readFileSync(path.join(__dirname, "../frontend/studio.js"), "utf8");
const worker = fs.readFileSync(path.join(__dirname, "../worker.js"), "utf8");
const workflow = fs.readFileSync(path.join(__dirname, "../.github/workflows/workbench-github-write.yml"), "utf8");
const targetWorkflow = fs.readFileSync(path.join(__dirname, "../.github/workflows/test-project.yml"), "utf8");
const streamScript = fs.readFileSync(path.join(__dirname, "../scripts/runner-log-stream.py"), "utf8");
const validationScript = fs.readFileSync(path.join(__dirname, "../scripts/run-test-project-validation.sh"), "utf8");

test("studio readiness marker is published only after initialization", () => {
  const init = studio.indexOf("function init()");
  const marker = studio.indexOf("window.__omStudio = true;");
  const api = studio.indexOf("window.omStudio = {");
  assert.ok(init >= 0 && marker > init, "readiness marker must follow init");
  assert.ok(api > init && api < marker, "studio API must be exposed before readiness");
  assert.equal(studio.slice(0, init).includes("window.__omStudio = true;"), false);
});

test("Runner terminal is a dedicated full-screen page with a file/code entry and no composer entry", () => {
  assert.match(index, /id="runner-terminal-page"[^>]*role="dialog"/);
  assert.match(index, /id="runner-terminal-toolbar"/);
  assert.match(index, /id="runner-terminal-task-id"/);
  assert.match(index, /id="runner-terminal-run-id"/);
  assert.match(index, /id="runner-terminal-branch"/);
  assert.match(index, /id="wb-terminal-status"/);
  assert.match(index, /id="runner-terminal-stop"/);
  assert.match(index, /id="runner-terminal-back"/);
  assert.match(index, /id="runner-terminal-mount">\s*<section id="wb-terminal"/);
  assert.doesNotMatch(index, /id="wb-open-logs"/);
  assert.doesNotMatch(index, /id="wb-logs-dialog"/);
  assert.match(index, /id="wb-terminal-open"/);
  assert.doesNotMatch(index, /id="composer-terminal-open"/);
  assert.doesNotMatch(studio, /"composer-terminal-open"/);
  assert.match(index, /aria-label="GitHub Actions Runner 实时日志"/);
  assert.match(index, /id="wb-terminal-output" role="log" aria-live="polite"/);
  assert.match(studio, /function mountRunnerTerminalPage\(\)/);
  assert.match(studio, /mount\.appendChild\(terminal\)/);
  assert.match(studio, /function openRunnerTerminalPage\(taskId\)/);
  assert.match(studio, /function closeRunnerTerminalPage\(\)/);
  assert.doesNotMatch(studio, /document\.getElementById\("wb-open-logs"\);\s*if \(logsButton\) logsButton\.click\(\);/);
});

test("Workbench terminal consumes authenticated SSE with sequence replay and no simulated EventSource output", () => {
  assert.match(studio, /api\("\/api\/code\/runner\/events"/);
  assert.match(studio, /Last-Event-ID/);
  assert.match(studio, /runnerLastSeq/);
  assert.match(studio, /appendRunnerTerminalEntry/);
  assert.match(studio, /output\.textContent/);
  assert.match(studio, /connectRunnerTerminal\(j\.request_id, taskId, j\.repo \|\| state\.project\)/);
  assert.match(studio, /terminalPage && !terminalPage\.hidden/);
  assert.match(studio, /new URLSearchParams\(window\.location\.search/);
  assert.match(studio, /requestedTaskId/);
  assert.match(studio, /var statusPath = "\/api\/code\/mcp\/status\?task_id="/);
  assert.doesNotMatch(studio, /new EventSource/);
  assert.match(worker, /path === "\/api\/code\/runner\/events"/);
  assert.match(worker, /request\.headers\.get\("Last-Event-ID"\)/);
  assert.match(worker, /snapshot\.gap/);
  assert.match(studio, /type === "gap"/);
});

test("terminal keeps a closed stream sentinel after a done event to prevent polling reconnect loops", () => {
  const done = studio.match(/else if \(type === "done"\) \{([\s\S]*?)\n    \} else if \(type === "error"\)/);
  assert.ok(done, "terminal done handler must exist");
  assert.match(done[1], /runnerEventController\.abort\(\)/);
  assert.doesNotMatch(done[1], /runnerEventController = null/);
});

test("Runner log OIDC is restricted to the task-bound validation job", () => {
  assert.ok(workflow.includes("id-token: write"));
  assert.match(workflow, /task_id:\s*\n\s+description: Gateway-bound immutable Workbench task id/);
  assert.ok(workflow.includes("TASK_ID: ${{ inputs.task_id }}"));
  assert.ok(streamScript.includes("ACTIONS_ID_TOKEN_REQUEST_URL"));
  assert.ok(streamScript.includes("openmanus-runner-log-v1"));
  assert.ok(targetWorkflow.includes("task_id:"));
  assert.ok(targetWorkflow.includes("RUNNER_LOG_WORKFLOW: test-project.yml"));
  assert.ok(targetWorkflow.includes("TASK_ID: ${{ inputs.task_id }}"));

  const logJobStart = targetWorkflow.lastIndexOf("  runner-log-stream:");
  assert.ok(logJobStart > 0, "task-bound OIDC Runner job must exist");
  const logJob = targetWorkflow.slice(logJobStart);
  assert.ok(logJob.includes("github.event_name == 'workflow_dispatch' && inputs.task_id != ''"));
  assert.ok(logJob.includes("id-token: write"));
  assert.ok(logJob.includes('STREAM_LOGS: "true"'));
  assert.ok(logJob.includes("RUNNER_LOG_SOURCE_JOB: runner-log-stream"));
  assert.ok(logJob.includes("bash scripts/run-test-project-validation.sh"));
  assert.ok(logJob.includes("Upload sanitized task-bound Runner output artifact"));

  const fastStart = targetWorkflow.indexOf("  fast-validation:");
  const fastEnd = targetWorkflow.indexOf("  target-job-negative-merge-branch:", fastStart);
  assert.ok(fastStart > 0 && fastEnd > fastStart, "fast-validation job boundary exists");
  assert.equal(targetWorkflow.slice(fastStart, fastEnd).includes("id-token: write"), false,
    "untrusted PR validation must not receive an OIDC token");
  assert.ok(targetWorkflow.includes("Run planned L1/L2 tests without task-bound streaming"));
  assert.ok(targetWorkflow.includes("l1_files: ${{ steps.plan.outputs.l1_files }}"));

  assert.ok(worker.includes("claims.workflow_ref !== expectedClaims.workflow_ref"));
  assert.ok(worker.includes("index.target_ref"));
  assert.ok(worker.includes("codeTaskId(body.task_id)"));
  assert.ok(worker.includes("index.task_id !== taskId"));
  assert.ok(worker.includes("run_id: runId"));
  assert.ok(worker.includes('run_attempt: String(body.source_attempt || "1")'));
  assert.ok(worker.includes("body.source_attempt"));
  assert.ok(worker.includes("sha,"));
});
test("full-screen Stop control calls the authenticated task-scoped cancellation endpoint", () => {
  assert.match(studio, /api\("\/api\/code\/mcp\/cancel"/);
  assert.match(studio, /runner-terminal-stop/);
  assert.match(worker, /path === "\/api\/code\/mcp\/cancel"/);
  const start = worker.indexOf('if (path === "/api/code/mcp/cancel" && request.method === "POST")');
  const end = worker.indexOf("// ---- v105", start);
  assert.ok(start >= 0 && end > start);
  const route = worker.slice(start, end);
  for (const token of ["codeOwnerGuard", "code:mcp-task:", "codeTaskLoad", "codeRepoReadAccess", "runner.target_run_id", "codeGhApi", "/cancel", "status: \"cancelling\""]) {
    assert.ok(route.includes(token), "cancel route must enforce " + token);
  }
});

test("chat dispatch receipt labels cancelling distinctly from running", () => {
  assert.match(index, /receipt\.status === "cancelling" \? "cancelling · 正在请求停止"/);
});

test("dispatch status polling continues while the Target Run is cancelling", () => {
  const start = studio.indexOf("function refreshMcpStatus()");
  const end = studio.indexOf("function openRunnerTerminalPage", start);
  assert.ok(start >= 0 && end > start, "task status polling function exists");
  const poll = studio.slice(start, end);
  assert.match(poll, /\["queued", "running", "in_progress", "cancelling"\]\.includes/);
});

test("task-bound validation streams real Runner output while tests execute and redacts secrets", () => {
  const logJobStart = targetWorkflow.lastIndexOf("  runner-log-stream:");
  const logJob = targetWorkflow.slice(logJobStart);
  assert.ok(logJobStart > 0);
  assert.ok(validationScript.includes('python3 scripts/runner-log-stream.py --file "$TEST_LOG" --done-file "$DONE_FILE"'));
  assert.ok(validationScript.includes('while IFS= read -r file; do'));
  assert.ok(validationScript.includes('node --test "$file" 2>&1 | tee -a "$TEST_LOG"'));
  assert.ok(validationScript.includes("FILE_TIMING: level=%s file=%s duration_ms=%s exit=%s"));
  assert.ok(validationScript.includes('tee -a "$TEST_LOG"'));
  assert.ok(validationScript.includes('node scripts/secret-canary-scan.mjs --paths "$TEST_LOG"'));
  assert.ok(validationScript.includes('touch "$DONE_FILE"'));
  assert.ok(validationScript.includes('wait "$STREAM_PID"'));
  assert.equal(validationScript.includes("sleep 0.05"), false);
  assert.ok(streamScript.includes("def secret_values()"));
  assert.ok(streamScript.includes("def redact_line(line, secrets)"));
  assert.ok(streamScript.includes("line = redact_line(raw_line, secrets"));
  assert.ok(streamScript.includes("ACTIONS_ID_TOKEN_REQUEST_TOKEN"));
  assert.ok(logJob.includes("RUNNER_LOG_SOURCE_JOB: runner-log-stream"));
  assert.ok(logJob.includes("GATEWAY_RUNNER_LOG_URL:"));
  assert.equal(logJob.includes("Download sanitized fast-validation Runner output"), false);
});

test("live validation shell syntax and credential redaction are executable", () => {
  const shell = spawnSync("bash", ["-n", path.join(__dirname, "../scripts/run-test-project-validation.sh")], { encoding: "utf8" });
  assert.equal(shell.status, 0, shell.stderr || shell.stdout);

  const probe = spawnSync("python3", ["-c", [
    "import os, runpy, sys",
    "os.environ['SECRET_CANARY'] = 'canary-secret-value-123456'",
    "os.environ['ACTIONS_ID_TOKEN_REQUEST_TOKEN'] = 'oidc-request-token-value-123456'",
    "ns = runpy.run_path(sys.argv[1], run_name='runner_log_stream_test')",
    "values = ns['secret_values']()",
    "print(ns['redact_line']('prefix ' + os.environ['SECRET_CANARY'] + ' ' + os.environ['ACTIONS_ID_TOKEN_REQUEST_TOKEN'] + ' suffix', values))"
  ].join("; "), path.join(__dirname, "../scripts/runner-log-stream.py")], { encoding: "utf8" });
  assert.equal(probe.status, 0, probe.stderr);
  assert.equal(probe.stdout.trim(), "prefix [REDACTED] [REDACTED] suffix");
});


test("mobile terminal header uses compact back control and non-overlapping vertical task metadata", () => {
  const style = index.match(/<style id="runner-terminal-page-style">([\s\S]*?)<\/style>/);
  assert.ok(style, "dedicated terminal page styles exist");
  const mobile = style[1].match(/@media\(max-width:760px\)\{([\s\S]*?)\n\}/);
  assert.ok(mobile, "mobile terminal layout rule exists");
  assert.match(mobile[1], /grid-template-columns:auto minmax\(0,1fr\)/);
  assert.match(mobile[1], /runner-terminal-back[^}]*padding:4px 8px/);
  assert.match(mobile[1], /runner-terminal-meta:nth-of-type\(1\)[^}]*grid-row:2/);
  assert.match(mobile[1], /runner-terminal-meta:nth-of-type\(3\)[^}]*grid-row:3/);
  assert.match(mobile[1], /runner-terminal-meta:nth-of-type\(2\)[^}]*grid-row:4/);
  assert.match(mobile[1], /runner-terminal-meta:nth-of-type\(4\)[^}]*grid-row:5/);
});


test("Runner SSE preflight explicitly permits the authenticated Last-Event-ID header", () => {
  assert.match(worker, /"Access-Control-Allow-Headers": "Content-Type,Authorization,Last-Event-ID"/);
  const routeStart = worker.indexOf('if (path === "/api/code/runner/events" && request.method === "GET")');
  assert.ok(routeStart > 0);
  assert.match(worker, /"Access-Control-Allow-Origin": "\*"/);
});


test("dispatch receipt replaces raw JSON replies and retains both raw sources only in expandable details", () => {
  const start = index.indexOf("function dispatchReceiptHumanReply(");
  const end = index.indexOf("\nasync function requestReply(", start);
  assert.ok(start >= 0 && end > start, "dispatch receipt helpers exist");
  const sandbox = {};
  vm.runInNewContext(
    index.slice(start, end) +
      "\nglobalThis.humanReply = dispatchReceiptHumanReply; globalThis.rawDetails = dispatchReceiptRawDetails;",
    sandbox
  );
  const rawJson = '{"ok":true,"request_id":"mcp-' + "a".repeat(48) + '"}';
  const step = { ok: true, text: rawJson };
  assert.equal(sandbox.humanReply(rawJson, step), "已受理，正在等待 Runner 执行。");
  assert.equal(sandbox.rawDetails(rawJson, step), rawJson, "reply equal to raw JSON is retained in details");
  const replyContainingJson = "调度返回内容：" + rawJson + "；等待后续状态。";
  assert.equal(sandbox.humanReply(replyContainingJson, step), "已受理，正在等待 Runner 执行。");
  assert.equal(sandbox.rawDetails(replyContainingJson, step), rawJson + "\n\n" + replyContainingJson,
    "reply containing JSON and dispatchStep raw text are both retained only in details");
  assert.equal(sandbox.humanReply(replyContainingJson, { ok: false, text: rawJson }),
    "调度未受理，具体原因请展开下方原始详情。");
  assert.ok(!sandbox.humanReply(replyContainingJson, step).includes(rawJson));
  assert.equal(sandbox.rawDetails(rawJson, { ok: true, text: "" }), rawJson,
    "raw reply is retained when dispatchStep.text is empty");
});

test("Runner terminal folds job/step prefixes and colors each line by semantic severity", () => {
  assert.ok(studio.includes("group.dataset.groupKey = prefix"));
  assert.ok(studio.includes("lineNode.dataset.level = level"));
  assert.match(studio, /runner-log-lines/);
  assert.match(index, /id="wb-terminal-output" role="log"/);
  assert.match(index, /dispatch-receipt-target/);
  assert.match(index, /row\("目标结论"/);
  assert.match(index, /row\("测试结论"/);
  assert.match(index, /row\("投递结论"/);
});
