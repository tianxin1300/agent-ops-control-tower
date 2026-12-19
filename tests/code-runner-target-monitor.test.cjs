"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const workerSource = fs.readFileSync(path.join(__dirname, "../worker.js"), "utf8");
const start = workerSource.indexOf("export class CodeRunnerDO");
const end = workerSource.indexOf("\nexport default WORKER_DEFAULT", start);
assert.ok(start >= 0 && end > start, "CodeRunnerDO source must exist");
const classSource = workerSource.slice(start, end).replace("export class CodeRunnerDO", "class CodeRunnerDO");

class MemoryStorage {
  constructor() { this.values = new Map(); this.alarmAt = 0; }
  async get(key) { return this.values.has(key) ? this.values.get(key) : undefined; }
  async put(key, value) { this.values.set(key, value); }
  async delete(key) { return this.values.delete(key); }
  async setAlarm(at) { this.alarmAt = at; }
  async deleteAlarm() { this.alarmAt = 0; }
  async transaction(callback) { return callback(this); }
}

function createRunner(fetchImpl = async () => { throw new Error("unexpected fetch"); }) {
  const storage = new MemoryStorage();
  const state = { storage };
  const sandbox = {
    Response, URL, JSON, String, Number, Date, Array, Math, Object, RegExp,
    fetch: fetchImpl,
    githubAppAccess: async () => ({ ok: true, token: "installation-token" }),
    codeGhHeaders: token => ({ Authorization: "Bearer " + token, Accept: "application/vnd.github+json" }),
    codeRunLogKey: (run, user, repo) => "run:" + run + ":" + user + ":" + repo,
    codeRunIndexSave: async () => ({ ok: true }),
    codeTaskPhase: () => "testing"
  };
  vm.runInNewContext(classSource + "\nglobalThis.CodeRunnerDO = CodeRunnerDO;", sandbox);
  return { runner: new sandbox.CodeRunnerDO(state, {}), storage };
}

function post(runner, action, body) {
  return runner.fetch(new Request("https://runner/" + action, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  })).then(response => response.json());
}

const record = {
  kind: "mcp",
  request_id: "mcp-" + "a".repeat(48),
  owner_user: "user-1",
  repo: "tianxin1300/openmanus-gateway",
  task_id: "task-1",
  target_workflow: "verify-project.yml",
  target_ref: "main",
  ref: "main",
  relay_run_id: "9000",
  target_run_id: "9001",
  head_sha: "b".repeat(40),
  status: "running",
  conclusion: null
};

test("CodeRunnerDO atomically binds one Target Run and rejects a conflicting run", async () => {
  const { runner, storage } = createRunner();
  await post(runner, "update", { ...record, target_run_id: "", head_sha: "", status: "queued" });
  const binding = {
    request_id: record.request_id, owner_user: record.owner_user, repo: record.repo,
    task_id: record.task_id, workflow: record.target_workflow,
    run_id: "9001", sha: record.head_sha
  };
  const first = await post(runner, "bind-target", binding);
  assert.equal(first.ok, true);
  assert.equal(first.runner.target_run_id, "9001");
  const duplicate = await post(runner, "bind-target", binding);
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.already_bound, true);
  const conflict = await post(runner, "bind-target", { ...binding, run_id: "9002" });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.msg, "runner_target_already_bound");
  const current = await storage.get("runner");
  assert.equal(current.target_run_id, "9001");
  assert.equal(current.head_sha, record.head_sha);
});

test("CodeRunnerDO persists monotonic log sequence and deduplicates Runner retries", async () => {
  const { runner, storage } = createRunner();
  const updated = await post(runner, "update", record);
  assert.equal(updated.ok, true);
  assert.ok(storage.alarmAt > 0);

  const base = {
    request_id: record.request_id, repo: record.repo, workflow: record.target_workflow,
    run_id: record.target_run_id, sha: record.head_sha, job_id: "verify",
    source_attempt: 1, step: "npm test", line: "real runner output"
  };
  const first = await post(runner, "append-log", { ...base, source_sequence: 1 });
  assert.equal(first.ok, true);
  assert.equal(first.sequence, 1);
  assert.equal(first.duplicate, false);

  const duplicate = await post(runner, "append-log", { ...base, source_sequence: 1 });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.sequence, 1);

  const second = await post(runner, "append-log", { ...base, source_sequence: 2, line: "next runner line" });
  assert.equal(second.ok, true);
  assert.equal(second.sequence, 2);

  const rerun = await post(runner, "append-log", {
    ...base, source_attempt: 2, source_sequence: 1, line: "first line from rerun attempt"
  });
  assert.equal(rerun.ok, true);
  assert.equal(rerun.duplicate, false);
  assert.equal(rerun.sequence, 3);
  const rerunDuplicate = await post(runner, "append-log", {
    ...base, source_attempt: 2, source_sequence: 1, line: "duplicate retry from rerun attempt"
  });
  assert.equal(rerunDuplicate.ok, true);
  assert.equal(rerunDuplicate.duplicate, true);
  assert.equal(rerunDuplicate.sequence, 3);

  const events = await post(runner, "events", { after: 2 });
  assert.equal(events.ok, true);
  assert.equal(events.sequence, 3);
  assert.deepEqual(events.logs.map(item => item.sequence), [3]);
  assert.equal(events.logs[0].line, "first line from rerun attempt");
  assert.equal(events.logs[0].source_attempt, 2);
});

test("CodeRunnerDO rejects Runner logs whose repo, workflow, run or SHA do not match the stored task", async () => {
  const { runner } = createRunner();
  await post(runner, "update", record);
  const mismatch = await post(runner, "append-log", {
    request_id: record.request_id, repo: record.repo, workflow: record.target_workflow,
    run_id: record.target_run_id, sha: "c".repeat(40), job_id: "verify",
    source_attempt: 1, step: "npm test", source_sequence: 1, line: "forged"
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.msg, "runner_log_identity_mismatch");
});

test("RUNNER-BINDING-INTERLEAVE-01: Workbench write during Runner streaming cannot replace the Runner request binding", async () => {
  const runnerRequestId = record.request_id;
  const workbenchRequestId = "mcp-" + "b".repeat(48);
  const runnerRecord = {
    ...record, request_id: runnerRequestId, target_workflow: "test-project.yml",
    target_ref: "ci/terminal-acceptance-20261218", target_request_id: runnerRequestId,
    target_run_id: "9001", head_sha: "b".repeat(40), status: "running"
  };
  const { runner: runnerDO, storage: runnerStorage } = createRunner();
  await post(runnerDO, "update", runnerRecord);

  // The Workbench write is a separate operation/request and therefore owns a separate DO.
  const { runner: workbenchDO } = createRunner();
  const workbenchRecord = {
    ...runnerRecord, request_id: workbenchRequestId, target_request_id: workbenchRequestId,
    target_workflow: "workbench-github-write.yml", target_ref: "main",
    target_run_id: "", relay_run_id: "", head_sha: "", status: "running"
  };
  const workbenchSaved = await post(workbenchDO, "update", workbenchRecord);
  assert.equal(workbenchSaved.ok, true);

  // Even an accidental attempt to route that operation into the Runner DO is rejected.
  const overwrite = await post(runnerDO, "update", workbenchRecord);
  assert.equal(overwrite.ok, false);
  assert.equal(overwrite.status, 409);
  assert.equal(overwrite.msg, "runner_dispatch_identity_immutable");

  const base = {
    request_id: runnerRequestId, repo: runnerRecord.repo, workflow: runnerRecord.target_workflow,
    run_id: runnerRecord.target_run_id, sha: runnerRecord.head_sha, job_id: "runner-log-stream",
    source_attempt: 1, step: "L1/L2 validation"
  };
  const appended = await post(runnerDO, "append-log", { ...base, source_sequence: 1, line: "L1 test started" });
  assert.equal(appended.ok, true);
  assert.equal(appended.sequence, 1);
  const completed = await post(runnerDO, "append-log", {
    ...base, source_sequence: 2, event_type: "stream_complete", line: "Runner log stream completed"
  });
  assert.equal(completed.ok, true);
  assert.equal(completed.sequence, 2);
  const current = await runnerStorage.get("runner");
  assert.equal(current.request_id, runnerRequestId);
  assert.equal(current.target_workflow, "test-project.yml");
  assert.equal(current.target_ref, "ci/terminal-acceptance-20261218");
  assert.equal(current.log_delivery_complete, true);
  const lastReceived = await runnerStorage.get("last_received_record");
  assert.equal(lastReceived.event_type, "stream_complete");
  assert.equal(lastReceived.sequence, 2);
});

test("CodeRunnerDO monitors Target Run, Job/Step and artifact evidence using the user's Installation Token", async () => {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ path: url.pathname, authorization: new Headers(init.headers || {}).get("Authorization") });
    if (url.pathname.endsWith("/actions/runs/9001")) {
      return new Response(JSON.stringify({
        id: 9001, status: "completed", conclusion: "success",
        head_sha: record.head_sha, html_url: "https://github.com/actions/runs/9001"
      }), { status: 200 });
    }
    if (url.pathname.endsWith("/actions/runs/9001/jobs")) {
      return new Response(JSON.stringify({ jobs: [{
        id: 901, name: "verify", status: "completed", conclusion: "success",
        steps: [{ name: "npm test", status: "completed", conclusion: "success", number: 4 }]
      }] }), { status: 200 });
    }
    if (url.pathname.endsWith("/actions/runs/9001/artifacts")) {
      return new Response(JSON.stringify({ artifacts: [{ id: 902, name: "verify-report", expired: false, size_in_bytes: 123 }] }), { status: 200 });
    }
    if (url.pathname.endsWith("/actions/runs/9000")) {
      return new Response(JSON.stringify({ id: 9000, status: "completed", conclusion: "success", html_url: "https://github.com/actions/runs/9000" }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: "unexpected " + url.pathname }), { status: 404 });
  };
  const { runner, storage } = createRunner(fetchImpl);
  await post(runner, "update", record);
  await runner.alarm();
  const current = await storage.get("runner");
  assert.equal(current.target_run_id, "9001");
  assert.equal(current.status, "completed");
  assert.equal(current.conclusion, "success");
  assert.equal(current.jobs[0].steps[0].name, "npm test");
  assert.equal(current.artifacts[0].id, "902");
  assert.equal(current.relay_conclusion, "success");
  assert.equal(storage.alarmAt, 0);
  assert.ok(calls.every(call => call.authorization === "Bearer installation-token"));
});

test("CodeRunnerDO reports a sequence gap when the bounded replay window has advanced", async () => {
  const { runner, storage } = createRunner();
  await post(runner, "update", record);
  await storage.put("logs", [{ sequence: 5, line: "retained" }]);
  await storage.put("log_sequence", 5);
  const events = await post(runner, "events", { after: 1 });
  assert.equal(events.gap, true);
  assert.equal(events.oldest_sequence, 5);
  assert.equal(events.sequence, 5);
});

test("CodeRunnerDO preserves an OIDC-bound Target Run when the dispatch response is still pending", async () => {
  const { runner, storage } = createRunner();
  await post(runner, "update", { ...record, status: "running", jobs: [{ id: "job-1" }] });
  await post(runner, "update", {
    ...record, status: "queued", target_run_id: "", head_sha: "", relay_run_id: "",
    relay_run_url: "", conclusion: null, jobs: []
  });
  const current = await storage.get("runner");
  assert.equal(current.target_run_id, record.target_run_id);
  assert.equal(current.head_sha, record.head_sha);
  assert.equal(current.status, "running");
  assert.equal(current.jobs[0].id, "job-1");
});

test("CodeRunnerDO fails visibly when no Target Run can be correlated after bounded polling", async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ workflow_runs: [] }), { status: 200 });
  const { runner, storage } = createRunner(fetchImpl);
  await post(runner, "update", { ...record, target_run_id: "", status: "queued", watch_attempts: 39 });
  await runner.alarm();
  const current = await storage.get("runner");
  assert.equal(current.status, "failed");
  assert.equal(current.conclusion, "target_run_not_correlated");
  assert.equal(storage.alarmAt, 0);
});
