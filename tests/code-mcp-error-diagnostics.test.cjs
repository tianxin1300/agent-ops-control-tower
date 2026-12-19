"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const worker = fs.readFileSync(path.resolve(__dirname, "../worker.js"), "utf8");
const githubApp = fs.readFileSync(path.resolve(__dirname, "../github-app.js"), "utf8");
const mcpServer = fs.readFileSync(path.resolve(__dirname, "../integrations/my-github-mcp/worker.js"), "utf8");

test("MCP failure diagnostics include tool, code, request/task IDs, and a redacted summary", () => {
  const start = worker.indexOf("function codeMcpSafeErrorSummary(");
  const end = worker.indexOf("\nasync function codeMcpCall(", start);
  assert.ok(start >= 0 && end > start, "MCP diagnostic helpers must exist before codeMcpCall");
  const sandbox = {};
  vm.runInNewContext(worker.slice(start, end) +
    "\nglobalThis.codeMcpFailureResult = codeMcpFailureResult;", sandbox);
  const failure = sandbox.codeMcpFailureResult(
    "dispatch_workflow", 404, "HTTP_404", "mcp-" + "a".repeat(48),
    "task-" + "b".repeat(32), "Not found Bearer secret-value?access_token=hidden"
  );
  assert.equal(failure.ok, false);
  assert.equal(failure.code, "HTTP_404");
  assert.equal(failure.tool, "dispatch_workflow");
  assert.match(failure.msg, /工具名：dispatch_workflow/);
  assert.match(failure.msg, /错误码：HTTP_404/);
  assert.match(failure.msg, /request_id：mcp-a{48}/);
  assert.match(failure.msg, /task_id：task-b{32}/);
  assert.match(failure.msg, /服务端错误摘要：Not found/);
  assert.doesNotMatch(failure.msg, /secret-value|hidden/);
  assert.ok(failure.error_summary.length <= 240);
});

test("Gateway preserves upstream HTTP and JSON-RPC errors instead of replacing them with a generic message", () => {
  const start = worker.indexOf("async function codeMcpCall(");
  const end = worker.indexOf("\nfunction codeRunnerOidcBytes(", start + 1);
  assert.ok(start >= 0 && end > start);
  const body = worker.slice(start, end);
  assert.match(body, /const responseText = await response\.text\(\)/);
  assert.match(body, /JSONRPC_/);
  assert.match(body, /HTTP_" \+ String\(response\.status\)/);
  assert.match(body, /error_code: failure\.code/);
  assert.match(body, /error_summary: failure\.error_summary/);
  assert.match(body, /return failure;/);
});

test("chat and GitHub App dispatch surfaces retain structured MCP failure fields", () => {
  const fsCallStart = worker.indexOf("async function fsTMcpCall(");
  const fsCallEnd = worker.indexOf("\nasync function fsTDispatchWorkflow(", fsCallStart);
  assert.ok(fsCallStart >= 0 && fsCallEnd > fsCallStart);
  const fsCall = worker.slice(fsCallStart, fsCallEnd);
  assert.match(fsCall, /text: failure\.msg/);
  assert.match(fsCall, /code: failure\.code/);
  assert.match(fsCall, /request_id: failure\.request_id/);
  assert.match(fsCall, /task_id: failure\.task_id/);
  assert.match(githubApp, /code: dispatched && dispatched\.code/);
  assert.match(githubApp, /tool: dispatched && dispatched\.tool/);
  assert.match(githubApp, /task_id: dispatched && dispatched\.task_id/);
  assert.match(githubApp, /request_id: dispatched && dispatched\.request_id/);
  assert.match(githubApp, /error_summary: dispatched && dispatched\.error_summary/);
});


test("chat dispatch forwards authenticated task identity, repository and server-created web-chat entrypoint", async () => {
  const start = worker.indexOf("async function fsTMcpCall(");
  const end = worker.indexOf("\nasync function fsTDispatchWorkflow(", start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const sandbox = {
    codeMcpCall: async (...args) => { calls.push(args); return { ok: true, text: "accepted", request_id: "mcp-" + "a".repeat(48), task_id: args[3] }; }
  };
  vm.runInNewContext(worker.slice(start, end) + "\nglobalThis.subject = fsTMcpCall;", sandbox);
  const taskId = "task-chat-context-123456";
  const result = await sandbox.subject({
    channel: "web_chat", memoryUser: "authenticated-user", repo: "tianxin1300/openmanus-gateway", task_id: taskId,
    env: {}, pendUsed: false
  }, "dispatch_workflow", {
    target_workflow: "test-project.yml", target_ref: "ci/dispatch-task-terminal-closure-20261218",
    target_inputs: { ref: "ci/dispatch-task-terminal-closure-20261218", authorize_l4: "no" }
  });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], "authenticated-user");
  assert.equal(calls[0][2], "tianxin1300/openmanus-gateway");
  assert.equal(calls[0][3], taskId);
  assert.equal(calls[0][6].entrypoint, "web_chat");
  assert.equal(calls[0][6].confirmed, false);
});

test("chat MCP rejects missing repository scope instead of inferring a target repository", async () => {
  const start = worker.indexOf("async function fsTMcpCall(");
  const end = worker.indexOf("\nasync function fsTDispatchWorkflow(", start);
  const sandbox = { codeMcpCall: async () => { throw new Error("must not dispatch"); } };
  vm.runInNewContext(worker.slice(start, end) + "\nglobalThis.subject = fsTMcpCall;", sandbox);
  const missingRepo = await sandbox.subject({
    channel: "web_chat", memoryUser: "authenticated-user", repo: "", task_id: "task-chat-context-123456", env: {}
  }, "dispatch_workflow", {
    target_workflow: "test-project.yml", target_ref: "ci/test",
    target_inputs: { ref: "ci/test", authorize_l4: "no" }
  });
  assert.equal(missingRepo.ok, false);
  assert.match(missingRepo.text, /仓库或 task_id 不可用/);
  const wrongEntry = await sandbox.subject({
    channel: "github_app", memoryUser: "authenticated-user", repo: "tianxin1300/openmanus-gateway",
    task_id: "task-chat-context-123456", env: {}
  }, "dispatch_workflow", { target_workflow: "test-project.yml", target_ref: "ci/test", target_inputs: {} });
  assert.equal(wrongEntry.ok, false);
  assert.match(wrongEntry.text, /已登录的网页聊天任务/);
});

test("Gateway signs the server-created entrypoint and MCP passes verified context unchanged", () => {
  assert.ok(worker.includes("request_id: requestId, operation: name, entrypoint, branch"));
  assert.ok(worker.includes("confirmed: cx.pendUsed === true, entrypoint: cx.channel"));
  assert.ok(mcpServer.includes("return context;"));
  assert.ok(mcpServer.includes("callTool(name, args, context, env)"));
});
