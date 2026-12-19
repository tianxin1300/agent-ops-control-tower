"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const worker = fs.readFileSync(path.join(__dirname, "..", "worker.js"), "utf8");
const start = worker.indexOf("function codeExecutionContextNormalize(");
const end = worker.indexOf("\nasync function codeTaskCheckpointSnapshot(", start);
assert.ok(start >= 0 && end > start);
const source = worker.slice(start, end);

function context(operation, requestId = "", user = "owner") {
  return {
    version: 1,
    user,
    repo: "owner/repo",
    ref: "code/task-context",
    task_id: "task-context-0001",
    operation,
    session: "code:owner/repo:code/task-context",
    policy: {
      ok: true,
      scope: {
        version: 1,
        mode: "user_task",
        channel: "workbench_code",
        principal: user,
        session: "code:owner/repo:code/task-context",
        taskKey: "task-context-0001",
        access: "write",
        repo: "owner/repo",
        ref: "code/task-context"
      }
    },
    request_id: requestId,
    at: new Date().toISOString()
  };
}

test("S2-CTX-001: one task accepts create, save, and preview operation contexts without freezing operation metadata", async () => {
  const values = new Map();
  const sandbox = {
    Date, String, JSON, Object, Array, Set, Map, Number, RegExp,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || "").trim()) ? String(value).trim() : "",
    codeVerifyRef: value => /^[A-Za-z0-9._/-]{1,120}$/.test(String(value || "")) ? String(value) : "",
    codeRepoOk: () => true,
    codePathOk: value => typeof value === "string" && !!value,
    codePathProtected: () => false,
    codeTaskManifestNormalize: value => value && value.version === 1 ? value : null,
    codeVerificationResultNormalize: value => value,
    codeDeliveryEvidenceNormalize: value => value
  };
  vm.runInNewContext(source + "\nglobalThis.record = codeTaskRecord;", sandbox);
  const env = { KV: {
    async get(key) { return values.get(key) || null; },
    async put(key, value) { values.set(key, JSON.parse(value)); }
  } };
  const create = await sandbox.record(env, "owner", "owner/repo", "task-context-0001", { execution_context: context("workbench.branch.create") });
  assert.equal(create.execution_context.operation, "workbench.branch.create");
  const save = await sandbox.record(env, "owner", "owner/repo", "task-context-0001", { execution_context: context("workbench.branch.save_file") });
  assert.equal(save.execution_context.operation, "workbench.branch.save_file");
  const preview = await sandbox.record(env, "owner", "owner/repo", "task-context-0001", { execution_context: context("workbench.branch.preview", "preview-1") });
  assert.equal(preview.execution_context.operation, "workbench.branch.preview");
  const tampered = await sandbox.record(env, "owner", "owner/repo", "task-context-0001", { execution_context: context("workbench.branch.merge", "", "attacker") });
  assert.equal(tampered, null);
});

test("S5-UEAP-VALIDATION-001: malformed parent, budget, deadline, and unknown UEAP fields fail closed", () => {
  const sandbox = {
    Date, String, JSON, Object, Array, Set, Map, Number, RegExp,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || "").trim()) ? String(value).trim() : "",
    codeVerifyRef: value => /^[A-Za-z0-9._/-]{1,120}$/.test(String(value || "")) ? String(value) : "",
    codeRepoOk: () => true
  };
  vm.runInNewContext(source + "\nglobalThis.normalize = codeExecutionContextNormalize;", sandbox);
  const valid = context("workbench.branch.create", "request-1");
  valid.ueap = { actor: "owner", parent_task_id: "task-parent-0001", deadline: 1700000000000, budget: 1000, evidence_refs: [] };
  assert.ok(sandbox.normalize(valid));
  for (const ueap of [
    { parent_task_id: "not-a-task" },
    { deadline: -1 },
    { budget: 1.5 },
    { unexpected: true }
  ]) {
    assert.equal(sandbox.normalize({ ...valid, ueap }), null, JSON.stringify(ueap));
  }
});
