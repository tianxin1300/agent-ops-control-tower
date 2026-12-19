"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

async function loadWorker() {
  return (await import("../worker.js")).default;
}

function task(id, marker) {
  return {
    id,
    title: "手动运行隔离测试",
    prompt: "请回复固定结果，不查询外部连接器。",
    enabled: true,
    repeat: "daily",
    last_status: "pending",
    last_result: marker
  };
}

function makeKv(seed = {}, failLedgerAt = 0) {
  const data = new Map(Object.entries(seed).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]));
  let ledgerWrites = 0;
  return {
    data,
    async get(key, type) {
      const value = data.get(String(key));
      if (value == null) return null;
      return type === "json" ? JSON.parse(String(value)) : String(value);
    },
    async put(key, value) {
      const name = String(key);
      if (name.startsWith("evidence:ledger:schedule:")) {
        ledgerWrites++;
        if (failLedgerAt && ledgerWrites === failLedgerAt) throw new Error("simulated evidence ledger write failure");
      }
      data.set(name, String(value));
    },
    async delete(key) { data.delete(String(key)); },
    async list({ prefix = "" } = {}) {
      return { keys: [...data.keys()].filter(name => name.startsWith(prefix)).map(name => ({ name })) };
    }
  };
}

function makeEnv(KV, aiRun) {
  return {
    KV,
    AI: { async run(_model, input) { return aiRun(input); } }
  };
}

function request(userToken, requestId) {
  return new Request("https://worker.test/api/tasks/schedules/shared-schedule-id/run", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + userToken,
      "Content-Type": "application/json",
      "X-Request-ID": requestId
    },
    body: "{}"
  });
}

test("SCH-MANUAL-RUNTIME-001: Worker.fetch binds the authenticated owner to memory, task result, envelope, and ledger events", async () => {
  const worker = await loadWorker();
  const kv = makeKv({
    "token:alice-token": "alice",
    "token:bob-token": "bob",
    "tasks:alice": [task("shared-schedule-id", "alice-old-result")],
    "tasks:bob": [task("shared-schedule-id", "bob-old-result")],
    "mem:todo:alice": [{ text: "ALICE_PRIVATE_MARKER" }],
    "mem:todo:bob": [{ text: "BOB_PRIVATE_MARKER" }]
  });
  const modelCalls = [];
  const env = makeEnv(kv, input => {
    modelCalls.push(input.messages);
    return { response: "scheduled result" };
  });

  for (const [token, owner, requestId] of [
    ["alice-token", "alice", "manual-run-alice"],
    ["bob-token", "bob", "manual-run-bob"]
  ]) {
    const response = await worker.fetch(request(token, requestId), env, {});
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.status, "ok");
    const tasks = await kv.get("tasks:" + owner, "json");
    assert.equal(tasks[0].last_result, "scheduled result");
    assert.equal(tasks[0].last_status, "ok");
  }

  assert.equal(modelCalls.length, 2, "each authenticated owner executes exactly one model request");
  assert.match(JSON.stringify(modelCalls[0]), /ALICE_PRIVATE_MARKER/);
  assert.doesNotMatch(JSON.stringify(modelCalls[0]), /BOB_PRIVATE_MARKER/);
  assert.match(JSON.stringify(modelCalls[1]), /BOB_PRIVATE_MARKER/);
  assert.doesNotMatch(JSON.stringify(modelCalls[1]), /ALICE_PRIVATE_MARKER/);
  assert.equal((await kv.get("tasks:alice", "json"))[0].last_result, "scheduled result");
  assert.equal((await kv.get("tasks:bob", "json"))[0].last_result, "scheduled result");

  const records = [...kv.data.entries()]
    .filter(([key]) => key.startsWith("execution:channel:schedule:"))
    .map(([, value]) => JSON.parse(value));
  assert.equal(records.length, 2);
  for (const record of records) {
    const owner = record.execution_context.user;
    const expectedRequestId = owner === "alice" ? "manual-run-alice" : "manual-run-bob";
    assert.equal(record.execution_context.channel, undefined, "channel is represented by the validated repo/operation contract");
    assert.equal(record.execution_context.repo, "channel/schedule");
    assert.equal(record.execution_context.request_id, expectedRequestId);
    assert.equal(record.execution_context.trace_id, expectedRequestId);
    assert.deepEqual(record.events.map(event => event.type), [
      "task_execution_started", "intent_declared", "authorization_decided", "task_execution_completed"
    ]);
    assert.ok(record.events.every(event => event.correlation_id === expectedRequestId));
    assert.ok(record.events.every(event => event.task_id === record.execution_context.task_id));
    assert.ok(record.events.every(event => event.source_task_id === "shared-schedule-id"));
    assert.ok(record.events.every(event => event.execution_mode === "manual"));
    assert.equal(record.events[2].decision, "allow");
    assert.equal(record.events[2].reason, "authenticated_owner_task");
    assert.equal(record.events[3].result_status, "ok");
  }
});

test("SCH-MANUAL-RUNTIME-002: initial evidence ledger failure rejects the run before model execution", async () => {
  const worker = await loadWorker();
  const kv = makeKv({
    "token:alice-token": "alice",
    "tasks:alice": [task("shared-schedule-id", "unchanged")]
  }, 1);
  let modelCalls = 0;
  const env = makeEnv(kv, () => { modelCalls++; return { response: "should not run" }; });

  const response = await worker.fetch(request("alice-token", "manual-run-audit-start"), env, {});
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.status, "audit_failed");
  assert.match(body.msg, /审计不可用/);
  assert.equal(modelCalls, 0, "model execution must not begin until start, intent, and authorization events persist");
  const tasks = await kv.get("tasks:alice", "json");
  assert.equal(tasks[0].last_status, "audit_failed");
  assert.equal(tasks[0].last_result, "计划任务执行审计不可用，已拒绝执行");
});

test("SCH-MANUAL-RUNTIME-003: terminal evidence ledger failure never reports a successful run", async () => {
  const worker = await loadWorker();
  const kv = makeKv({
    "token:alice-token": "alice",
    "tasks:alice": [task("shared-schedule-id", "unchanged")]
  }, 4);
  let modelCalls = 0;
  const env = makeEnv(kv, () => { modelCalls++; return { response: "computed result" }; });

  const response = await worker.fetch(request("alice-token", "manual-run-audit-terminal"), env, {});
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.status, "audit_failed");
  assert.match(body.msg, /终态审计不可用/);
  assert.equal(modelCalls, 1, "the task may execute, but missing terminal evidence must block success reporting");
  const tasks = await kv.get("tasks:alice", "json");
  assert.equal(tasks[0].last_status, "audit_failed");
  assert.equal(tasks[0].last_result, "计划任务终态审计不可用，结果不可视为完成");
});
