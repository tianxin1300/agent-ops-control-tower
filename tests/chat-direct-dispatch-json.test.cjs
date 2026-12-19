"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const worker = fs.readFileSync(path.join(__dirname, "../worker.js"), "utf8");

function loadDirectParser() {
  const start = worker.indexOf("function fsAgentParse(");
  const end = worker.indexOf("\nfunction fsFixJson(", start);
  assert.ok(start >= 0 && end > start);
  const fixEnd = worker.indexOf("\nconst fsWd", end);
  assert.ok(fixEnd > end);
  const sandbox = {};
  vm.runInNewContext(worker.slice(start, fixEnd) + "\nglobalThis.parse = fsDirectDispatchParse;", sandbox);
  return sandbox.parse;
}

test("flat command JSON dispatches the exact requested test-project workflow", () => {
  const parse = loadDirectParser();
  const branch = "ci/dispatch-task-terminal-closure-20261218";
  const parsed = parse(JSON.stringify({
    protocol_version: 1,
    target_workflow: "test-project.yml",
    target_ref: branch,
    target_inputs: { ref: branch, authorize_l4: "no" }
  }));
  assert.deepEqual(JSON.parse(JSON.stringify(parsed)), {
    args: {
      target_workflow: "test-project.yml",
      target_ref: branch,
      target_inputs: { ref: branch, authorize_l4: "no" }
    }
  });
});

test("direct JSON does not turn unrelated or malformed content into a dispatch", () => {
  const parse = loadDirectParser();
  assert.equal(parse('{"tool":"create_doc","args":{"title":"x"}}'), null);
  assert.equal(parse('{"tool":"dispatch_workflow","args":'), null);
  assert.equal(parse("Please dispatch " + JSON.stringify({
    target_workflow: "test-project.yml", target_ref: "ci/test", target_inputs: { ref: "ci/test", authorize_l4: "no" }
  })), null);
});

test("runWorkChat executes direct dispatch JSON before any model call and through fsAgentExec", async () => {
  const runStart = worker.indexOf("async function runWorkChat(o) {");
  const runEnd = worker.indexOf("\nfunction fsAgentSystem(cx)", runStart);
  assert.ok(runStart >= 0 && runEnd > runStart);
  const parserStart = worker.indexOf("function fsAgentParse(");
  const parserEnd = worker.indexOf("\nconst fsWd", parserStart);
  assert.ok(parserStart >= 0 && parserEnd > parserStart);
  const calls = [];
  const sandbox = {
    FS_TOOLS: [{ name: "dispatch_workflow" }],
    fsTables: () => ({}),
    fsAgentExec: async (...args) => { calls.push(args); return { ok: true, text: "Relay accepted request", request_id: "mcp-" + "a".repeat(48) }; },
    fsIsWrite: () => true,
    fsLLMMsgs: async () => { throw new Error("model must not be called for direct dispatch JSON"); }
  };
  vm.runInNewContext(worker.slice(parserStart, parserEnd) + "\n" + worker.slice(runStart, runEnd) + "\nglobalThis.subject = runWorkChat;", sandbox);
  const branch = "ci/dispatch-task-terminal-closure-20261218";
  const args = { target_workflow: "test-project.yml", target_ref: branch, target_inputs: { ref: branch, authorize_l4: "no" } };
  const cx = { commandMode: true, task_id: "task-direct-dispatch-123456", steps: [], T: {}, deadline: Date.now() + 30000 };
  const result = await sandbox.subject({ env: {}, cx, text: JSON.stringify({ protocol_version: 1, ...args }) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].name, "dispatch_workflow");
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][2])), args);
  assert.equal(calls[0][3], false);
  assert.equal(result.reply, "Relay accepted request");
  assert.equal(result.steps[0].tool, "dispatch_workflow");
});
