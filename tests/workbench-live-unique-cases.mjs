import assert from "node:assert/strict";

const q = (value) => encodeURIComponent(String(value));
const pathFor = (repo, ref, file) => "/api/code/file?repo=" + q(repo) + "&ref=" + q(ref) + "&path=" + q(file);
const currentPath = (repo) => "/api/code/branch/current?repo=" + q(repo);

async function waitForCurrent(worker, repo, predicate, description, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let latest = null;
  while (Date.now() < deadline) {
    latest = await worker(currentPath(repo));
    if (predicate(latest)) return latest;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Timed out waiting for branch state: " + description + "; last=" +
    JSON.stringify({ ok: latest && latest.ok, active: latest && latest.active, branch: latest && latest.branch }));
}
const pendingFixture = (repo, runId, scope, overrides = {}) => ({
  id: "pending-" + runId + "-" + scope,
  repo,
  project: "project-" + scope,
  edits: [{ path: "frontend/index.html", content: "fixture-" + scope }],
  ...overrides
});

export async function runOnlineCases(ctx) {
  const { liveCase, worker, repo, runId, baseBranch, testPath, extraBranches, historyRecord } = ctx;
  const scopeCall = async (action, scope, body = {}, allowStatuses = []) => {
    const path = action === "state"
      ? "/__e2e/do/state?repo=" + q(repo) + "&scope=" + q(scope)
      : "/__e2e/do/" + action;
    return worker(path, {
      method: action === "state" ? "GET" : "POST",
      body: action === "state" ? undefined : { repo, scope_repo: repo, scope, ...body },
      auth: false,
      e2e: true,
      allowStatuses
    });
  };
  const makePending = (scope, overrides = {}) => pendingFixture(repo, runId, scope, overrides);
  const createPending = async (scope) => {
    const pending = makePending(scope);
    const created = await scopeCall("create", scope, { pending });
    assert.equal(created.ok, true, "valid pending record must be created in SQLite Durable Object");
    return { pending, version: created.version };
  };

  await liveCase("WB3-ONLINE-001", { route: "/api/code/repos", auth: "valid test token" }, "GET authorized repository registry", "response includes the allowlisted repository", "registry omits the authorized repository", async () => {
    const result = await worker("/api/code/repos");
    assert.equal(result.ok, true);
    assert.ok(JSON.stringify(result).includes(repo));
  });
  await liveCase("WB3-ONLINE-002", { route: "/api/code/projects" }, "GET project registry", "project registry includes the repository and a project label", "project registry is missing or malformed", async () => {
    const result = await worker("/api/code/projects");
    assert.equal(result.ok, true);
    assert.ok(Array.isArray(result.projects));
    assert.ok(result.projects.some((item) => item.repo === repo));
  });
  await liveCase("WB3-ONLINE-003", { route: "/api/code/branch/current", repo }, "read branch state before creating a temporary branch", "no active branch is reported", "stale active branch is reported in a fresh namespace", async () => {
    const result = await worker(currentPath(repo));
    assert.equal(result.ok, true);
    assert.equal(result.active, false);
  });
  await liveCase("WB3-ONLINE-004", { route: "/api/code/tree", ref: baseBranch }, "read real GitHub tree for isolated base branch", "tree request succeeds with a file list", "tree request fails or returns no file list", async () => {
    const result = await worker("/api/code/tree?repo=" + q(repo) + "&ref=" + q(baseBranch));
    assert.equal(result.ok, true);
    assert.ok(Array.isArray(result.files));
  });
  await liveCase("WB3-ONLINE-005", { route: "/api/code/file", ref: baseBranch, path: "package.json" }, "read an existing file from the isolated base branch", "file exists and includes a Git blob SHA", "existing file cannot be read", async () => {
    const result = await worker(pathFor(repo, baseBranch, "package.json"));
    assert.equal(result.ok, true);
    assert.equal(result.exists, true);
    assert.ok(result.sha);
  });
  await liveCase("WB3-ONLINE-006", { route: "/api/code/file", ref: baseBranch, path: "missing-e2e-file-" + runId }, "read a nonexistent file from the isolated base branch", "API reports exists=false without fabricating content", "missing file is reported as present or request errors", async () => {
    const result = await worker(pathFor(repo, baseBranch, "missing-e2e-file-" + runId));
    assert.equal(result.ok, true);
    assert.equal(result.exists, false);
  });
  await liveCase("WB3-ONLINE-007", { route: "/api/code/runs", repo }, "read persisted workflow run index", "response contains a runs array", "run index is not readable or malformed", async () => {
    const result = await worker("/api/code/runs?repo=" + q(repo));
    assert.equal(result.ok, true);
    assert.ok(Array.isArray(result.runs));
  });
  await liveCase("WB3-ONLINE-008", { route: "/api/code/logs", run_id: "missing-" + runId }, "request logs for a nonexistent run", "API rejects missing run record with a client error", "missing run is treated as a successful log result", async () => {
    const result = await worker("/api/code/logs?repo=" + q(repo) + "&run_id=missing-" + q(runId), { allowStatuses: [400, 404] });
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-ONLINE-009", { route: "/api/code/verify", run_id: "missing-" + runId }, "query verification state for a nonexistent run", "API reports no verification record", "missing verification record is fabricated", async () => {
    const result = await worker("/api/code/verify?repo=" + q(repo) + "&run_id=missing-" + q(runId), { allowStatuses: [400, 404] });
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-ONLINE-010", { route: "/api/code/pending", repo }, "read pending review state in a fresh isolated namespace", "pending is null", "an unrelated pending review leaks into the test scope", async () => {
    const result = await worker("/api/code/pending?repo=" + q(repo));
    assert.equal(result.ok, true);
    assert.equal(result.pending, null);
  });
  await liveCase("WB3-ONLINE-011", { route: "/api/code/history", expected_id: historyRecord && historyRecord.id }, "read real commit history through authenticated API", "history contains the real merge record and actor", "authenticated history omits the real merge record", async () => {
    const result = await worker("/api/code/history?repo=" + q(repo));
    assert.equal(result.ok, true);
    assert.ok(Array.isArray(result.history));
    assert.ok(result.history.some((item) => item.id === historyRecord.id && item.actor === "workbench-e2e"));
  });

  const createOnlineBranch = async (project) => {
    const result = await worker("/api/code/branch/create", { method: "POST", body: { repo, project, base: baseBranch } });
    assert.equal(result.ok, true);
    assert.ok(result.branch.startsWith("code/"));
    extraBranches.push(result.branch);
    return result.branch;
  };
  const discardOnlineBranch = async (branch) => {
    const result = await worker("/api/code/branch/discard", { method: "POST", body: { repo, branch, confirm_delete: true } });
    assert.equal(result.ok, true);
  };
  await liveCase("WB3-ONLINE-012", { operation: "create temp branch", project: "online-create-" + runId }, "create and clean one real temporary branch", "branch is created under code/ and deleted after assertion", "branch is absent or cleanup leaks a ref", async () => {
    const branch = await createOnlineBranch("online-create-" + runId);
    await discardOnlineBranch(branch);
    assert.equal((await worker(currentPath(repo))).active, false);
  });
  await liveCase("WB3-ONLINE-013", { operation: "duplicate create", project: "online-duplicate-" + runId }, "create the same active project twice in one isolated scenario", "same persisted branch is returned idempotently", "duplicate create creates a second branch or changes active branch", async () => {
    const project = "online-duplicate-" + runId;
    const first = await createOnlineBranch(project);
    const second = await worker("/api/code/branch/create", { method: "POST", body: { repo, project, base: baseBranch } });
    assert.equal(second.ok, true);
    assert.equal(second.branch, first);
    await discardOnlineBranch(first);
  });
  await liveCase("WB3-ONLINE-014", { operation: "current + diff", project: "online-diff-" + runId }, "read active branch and its initial diff in an isolated scenario", "active branch matches created ref and initial diff is empty", "current branch mismatches or fresh branch has unexpected diff", async () => {
    const branch = await createOnlineBranch("online-diff-" + runId);
    const current = await worker(currentPath(repo));
    assert.equal(current.active, true);
    assert.equal(current.branch, branch);
    const diff = await worker("/api/code/branch/diff?repo=" + q(repo) + "&branch=" + q(branch));
    assert.equal(diff.ok, true);
    assert.ok(Array.isArray(diff.files));
    assert.equal(diff.files.length, 0);
    await discardOnlineBranch(branch);
  });
  await liveCase("WB3-ONLINE-015", { operation: "edit then reject file", path: testPath, project: "online-file-review-" + runId }, "save a real file commit on a disposable branch, reject that file, and verify restoration", "file content returns exactly to base-branch version and branch diff is empty", "file change remains after rejection or branch cleanup fails", async () => {
    const branch = await createOnlineBranch("online-file-review-" + runId);
    const before = await worker(pathFor(repo, branch, testPath));
    assert.equal(before.ok, true);
    assert.equal(before.exists, true);
    const editedContent = "temporary review edit " + runId + "\n";
    const saved = await worker("/api/code/branch/save-file", { method: "POST", body: { repo, branch, path: testPath, content: editedContent, sha: before.sha } });
    assert.equal(saved.ok, true);
    const edited = await worker(pathFor(repo, branch, testPath));
    assert.equal(edited.content, editedContent);
    const rejected = await worker("/api/code/branch/reject-file", { method: "POST", body: { repo, branch, path: testPath, confirm_delete: true } });
    assert.equal(rejected.ok, true);
    const restored = await worker(pathFor(repo, branch, testPath));
    assert.equal(restored.content, before.content);
    const diff = await worker("/api/code/branch/diff?repo=" + q(repo) + "&branch=" + q(branch));
    assert.equal(diff.ok, true);
    assert.equal(diff.files.length, 0);
    await discardOnlineBranch(branch);
  });

  await liveCase("WB3-ONLINE-016", { do_action: "create", pending: null }, "reject a missing pending payload", "Durable Object returns HTTP 400 and stores nothing", "missing pending payload is accepted", async () => {
    const result = await scopeCall("create", "missing-pending-" + runId, { pending: null }, [400]);
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-ONLINE-017", { do_action: "create", pending_repo: "attacker/other" }, "reject pending record whose repo differs from DO request scope", "Durable Object returns 403", "cross-repository pending record is stored", async () => {
    const scope = "repo-mismatch-" + runId;
    const pending = makePending(scope, { repo: "attacker/other" });
    const result = await scopeCall("create", scope, { pending }, [403]);
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-ONLINE-018", { do_action: "create twice", scope: "duplicate" }, "attempt to create a second active pending record in the same DO scope", "second create returns conflict and first record remains", "active pending record is overwritten", async () => {
    const scope = "duplicate-" + runId;
    const first = makePending(scope);
    const created = await scopeCall("create", scope, { pending: first });
    assert.equal(created.ok, true);
    const second = makePending(scope, { id: first.id + "-second" });
    const duplicate = await scopeCall("create", scope, { pending: second }, [409]);
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.conflict, true);
    const state = await scopeCall("state", scope);
    assert.equal(state.pending.id, first.id);
  });
  await liveCase("WB3-ONLINE-019", { do_action: "claim", required: ["pending_id", "version", "project", "operation_id"] }, "reject claim missing operation_id", "Durable Object returns HTTP 400", "incomplete claim enters applying state", async () => {
    const scope = "claim-required-" + runId;
    const { pending } = await createPending(scope);
    const result = await scopeCall("claim", scope, { pending_id: pending.id, project: pending.project, version: 1 }, [400]);
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-ONLINE-020", { do_action: "claim", repo: "attacker/other" }, "reject claim whose repo does not match pending record", "Durable Object returns conflict", "claim crosses repository scope", async () => {
    const scope = "claim-repo-" + runId;
    const { pending } = await createPending(scope);
    const result = await scopeCall("claim", scope, { repo: "attacker/other", pending_id: pending.id, project: pending.project, version: 1, operation_id: "op-" + scope }, [409]);
    assert.equal(result.ok, false);
    assert.equal(result.conflict, true);
  });
  await liveCase("WB3-ONLINE-021", { do_action: "claim", project: "wrong-project" }, "reject claim for a different project", "Durable Object returns conflict", "claim accepts a project mismatch", async () => {
    const scope = "claim-project-" + runId;
    const { pending } = await createPending(scope);
    const result = await scopeCall("claim", scope, { pending_id: pending.id, project: "wrong-project", version: 1, operation_id: "op-" + scope }, [409]);
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-ONLINE-022", { do_action: "claim", version: 2 }, "reject claim with stale pending version", "Durable Object returns conflict", "stale version is accepted", async () => {
    const scope = "claim-version-" + runId;
    const { pending } = await createPending(scope);
    const result = await scopeCall("claim", scope, { pending_id: pending.id, project: pending.project, version: 2, operation_id: "op-" + scope }, [409]);
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-ONLINE-023", { do_action: "claim", version: 1 }, "claim a valid pending record", "exactly one operation becomes applying", "valid claim is not persisted", async () => {
    const scope = "claim-valid-" + runId;
    const { pending } = await createPending(scope);
    const result = await scopeCall("claim", scope, { pending_id: pending.id, project: pending.project, version: 1, operation_id: "op-" + scope });
    assert.equal(result.ok, true);
    assert.equal(result.claimed, true);
    assert.equal(result.pending.status, "applying");
  });
  await liveCase("WB3-ONLINE-024", { do_action: "claim twice", same_operation: true }, "replay an operation while its first claim is still applying", "second request returns replayed=true and in_progress=true with HTTP 409", "duplicate operation is applied twice", async () => {
    const scope = "claim-replay-" + runId;
    const { pending } = await createPending(scope);
    const body = { pending_id: pending.id, project: pending.project, version: 1, operation_id: "op-" + scope };
    const first = await scopeCall("claim", scope, body);
    assert.equal(first.ok, true);
    const second = await scopeCall("claim", scope, body, [409]);
    assert.equal(second.ok, false);
    assert.equal(second.replayed, true);
    assert.equal(second.in_progress, true);
  });
  await liveCase("WB3-ONLINE-025", { do_action: "finish", operation_id: "wrong" }, "reject finish from a different operation than the active claim", "Durable Object returns conflict and preserves applying claim", "foreign operation can finish another operation", async () => {
    const scope = "finish-wrong-op-" + runId;
    const { pending } = await createPending(scope);
    await scopeCall("claim", scope, { pending_id: pending.id, project: pending.project, version: 1, operation_id: "op-" + scope });
    const result = await scopeCall("finish", scope, { pending_id: pending.id, operation_id: "wrong-" + scope, result: { ok: true } }, [409]);
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-ONLINE-026", { do_action: "discard", state: "applying" }, "reject discard while an accept operation is applying", "Durable Object returns busy conflict", "active apply is discarded concurrently", async () => {
    const scope = "discard-busy-" + runId;
    const { pending } = await createPending(scope);
    await scopeCall("claim", scope, { pending_id: pending.id, project: pending.project, version: 1, operation_id: "op-" + scope });
    const result = await scopeCall("discard", scope, { pending_id: pending.id, version: 1 }, [409]);
    assert.equal(result.ok, false);
    assert.equal(result.busy, true);
  });
  await liveCase("WB3-ONLINE-027", { do_action: "finish and replay", operation_id: "stable" }, "finish a claimed operation and replay the same operation id", "result is persisted and replay returns the original result", "replay reruns the completed operation or loses its result", async () => {
    const scope = "finish-replay-" + runId;
    const { pending } = await createPending(scope);
    const operationId = "op-" + scope;
    await scopeCall("claim", scope, { pending_id: pending.id, project: pending.project, version: 1, operation_id: operationId });
    const resultValue = { ok: true, commit_sha: "e2e-" + runId };
    const finished = await scopeCall("finish", scope, { pending_id: pending.id, operation_id: operationId, result: resultValue, status: "applied" });
    assert.equal(finished.ok, true);
    const replay = await scopeCall("claim", scope, { pending_id: pending.id, project: pending.project, version: 1, operation_id: operationId });
    assert.equal(replay.ok, true);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.result, resultValue);
  });
  await liveCase("WB3-ONLINE-028", { do_action: "create after applied" }, "create a new pending record after previous record reached applied state", "new pending record replaces completed record", "completed record blocks a new review forever", async () => {
    const scope = "create-after-applied-" + runId;
    const first = makePending(scope);
    await scopeCall("create", scope, { pending: first });
    const operationId = "op-" + scope;
    await scopeCall("claim", scope, { pending_id: first.id, project: first.project, version: 1, operation_id: operationId });
    await scopeCall("finish", scope, { pending_id: first.id, operation_id: operationId, result: { ok: true }, status: "applied" });
    const second = makePending(scope, { id: first.id + "-next" });
    const created = await scopeCall("create", scope, { pending: second });
    assert.equal(created.ok, true);
    assert.equal(created.pending.id, second.id);
  });
  await liveCase("WB3-ONLINE-029", { do_action: "discard-release", stale_version: 2 }, "release a discarding placeholder only when its version matches", "stale version is rejected and current version restores awaiting_approval", "stale release mutates current pending record", async () => {
    const scope = "discard-release-" + runId;
    const { pending } = await createPending(scope);
    const discarded = await scopeCall("discard", scope, { pending_id: pending.id, version: 1 });
    assert.equal(discarded.ok, true);
    const stale = await scopeCall("discard-release", scope, { pending_id: pending.id, version: 2 }, [409]);
    assert.equal(stale.ok, false);
    const released = await scopeCall("discard-release", scope, { pending_id: pending.id, version: 1 });
    assert.equal(released.ok, true);
    assert.equal(released.pending.status, "awaiting_approval");
  });
  await liveCase("WB3-ONLINE-030", { do_action: "clear", stale_version: 2 }, "clear pending record only after discard reservation and matching version", "wrong version is rejected, correct clear succeeds, state becomes empty", "clear deletes a record without valid discard reservation", async () => {
    const scope = "clear-pending-" + runId;
    const { pending } = await createPending(scope);
    await scopeCall("discard", scope, { pending_id: pending.id, version: 1 });
    const stale = await scopeCall("clear", scope, { pending_id: pending.id, version: 2 }, [409]);
    assert.equal(stale.ok, false);
    const cleared = await scopeCall("clear", scope, { pending_id: pending.id, version: 1 });
    assert.equal(cleared.ok, true);
    assert.equal(cleared.cleared, true);
    const state = await scopeCall("state", scope);
    assert.equal(state.pending, null);
  });
}

export async function runRaceCases(ctx) {
  const { liveCase, worker, repo, runId } = ctx;
  const scope = "race-" + runId;
  const doCall = (action, body = {}, allowStatuses = [400, 404, 409]) => worker(
    "/__e2e/do/" + action,
    { method: "POST", body: { repo, scope_repo: repo, scope, ...body }, auth: false, e2e: true, allowStatuses }
  );
  const lock = (action, lockId, token, extra = {}, statuses = [400, 404, 409]) => doCall(action, { lock_id: lockId, token, ...extra }, statuses);

  await liveCase("WB3-RACE-001", { lock_id: "", token: "owner" }, "reject lock request with empty lock id", "HTTP 400 and no lock stored", "empty lock id is accepted", async () => {
    const result = await lock("branch-lock", "", "owner");
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-RACE-002", { lock_id: "missing-token" }, "reject lock request with empty token", "HTTP 400 and no lock stored", "empty lock token is accepted", async () => {
    const result = await lock("branch-lock", "missing-token", "");
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-RACE-003", { lock_id_length: 241 }, "reject lock id above the 240-character bound", "HTTP 400", "oversized lock id is stored", async () => {
    const result = await lock("branch-lock", "x".repeat(241), "owner");
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-RACE-004", { token_length: 241 }, "reject token above the 240-character bound", "HTTP 400", "oversized token is stored", async () => {
    const result = await lock("branch-lock", "valid-id", "x".repeat(241));
    assert.equal(result.ok, false);
  });
  await liveCase("WB3-RACE-005", { lock_id: "first-acquire" }, "acquire a fresh lock", "exactly one lock owner is persisted", "first lock acquisition fails", async () => {
    const result = await lock("branch-lock", "first-" + runId, "owner-a");
    assert.equal(result.ok, true);
    assert.equal(result.acquired, true);
    await lock("branch-unlock", "first-" + runId, "owner-a");
  });
  await liveCase("WB3-RACE-006", { lock_id: "same-owner-reentry" }, "attempt re-entry using the same token while lease is active", "second acquisition is busy rather than silently reentrant", "same-token re-entry overwrites active lease", async () => {
    const id = "same-owner-" + runId;
    await lock("branch-lock", id, "owner");
    const result = await lock("branch-lock", id, "owner");
    assert.equal(result.ok, false);
    assert.equal(result.busy, true);
    await lock("branch-unlock", id, "owner");
  });
  await liveCase("WB3-RACE-007", { lock_id: "rival-owner" }, "reject a competing owner token", "rival receives busy while original owner remains valid", "rival takes over an unexpired lease", async () => {
    const id = "rival-" + runId;
    await lock("branch-lock", id, "owner-a");
    const rival = await lock("branch-lock", id, "owner-b");
    assert.equal(rival.ok, false);
    assert.equal(rival.busy, true);
    const released = await lock("branch-unlock", id, "owner-a");
    assert.equal(released.released, true);
  });
  await liveCase("WB3-RACE-008", { lock_id: "wrong-renew-token" }, "reject renew from a token that does not own the lease", "stale=true and original lease remains releasable", "foreign token renews another owner's lease", async () => {
    const id = "wrong-renew-" + runId;
    await lock("branch-lock", id, "owner-a");
    const stale = await lock("branch-renew", id, "owner-b");
    assert.equal(stale.ok, false);
    assert.equal(stale.stale, true);
    assert.equal((await lock("branch-unlock", id, "owner-a")).released, true);
  });
  await liveCase("WB3-RACE-009", { lock_id: "owner-renew" }, "renew a lease using its current owner token", "renewed=true", "valid owner cannot renew lease", async () => {
    const id = "owner-renew-" + runId;
    await lock("branch-lock", id, "owner");
    const renewed = await lock("branch-renew", id, "owner");
    assert.equal(renewed.ok, true);
    assert.equal(renewed.renewed, true);
    await lock("branch-unlock", id, "owner");
  });
  await liveCase("WB3-RACE-010", { lock_id: "wrong-unlock-token" }, "reject unlock from a non-owner token", "stale=true and owner can still release", "foreign token releases active lease", async () => {
    const id = "wrong-unlock-" + runId;
    await lock("branch-lock", id, "owner-a");
    const stale = await lock("branch-unlock", id, "owner-b");
    assert.equal(stale.ok, false);
    assert.equal(stale.stale, true);
    assert.equal((await lock("branch-unlock", id, "owner-a")).released, true);
  });
  await liveCase("WB3-RACE-011", { lock_id: "owner-unlock" }, "release lease with its owner token", "released=true", "owner cannot release its lease", async () => {
    const id = "owner-unlock-" + runId;
    await lock("branch-lock", id, "owner");
    const result = await lock("branch-unlock", id, "owner");
    assert.equal(result.ok, true);
    assert.equal(result.released, true);
  });
  await liveCase("WB3-RACE-012", { lock_id: "duplicate-unlock" }, "reject duplicate unlock after successful release", "second unlock returns stale=true", "already released lease is treated as active", async () => {
    const id = "duplicate-unlock-" + runId;
    await lock("branch-lock", id, "owner");
    await lock("branch-unlock", id, "owner");
    const result = await lock("branch-unlock", id, "owner");
    assert.equal(result.ok, false);
    assert.equal(result.stale, true);
  });
  await liveCase("WB3-RACE-013", { lock_id: "renew-after-release" }, "reject renew after lease was released", "stale=true", "released lease is renewed", async () => {
    const id = "renew-after-release-" + runId;
    await lock("branch-lock", id, "owner");
    await lock("branch-unlock", id, "owner");
    const result = await lock("branch-renew", id, "owner");
    assert.equal(result.ok, false);
    assert.equal(result.stale, true);
  });
  await liveCase("WB3-RACE-014", { lock_id: "reacquire-after-release" }, "allow a fresh acquisition after previous owner released", "new owner acquires and releases cleanly", "released lock remains permanently blocked", async () => {
    const id = "reacquire-" + runId;
    await lock("branch-lock", id, "owner-a");
    await lock("branch-unlock", id, "owner-a");
    const reacquired = await lock("branch-lock", id, "owner-b");
    assert.equal(reacquired.ok, true);
    assert.equal(reacquired.acquired, true);
    await lock("branch-unlock", id, "owner-b");
  });
  await liveCase("WB3-RACE-015", { lock_ids: ["independent-a", "independent-b"] }, "hold two different lock ids in the same Durable Object", "both independent leases are acquired simultaneously", "one lock id blocks an unrelated lock id", async () => {
    const a = "independent-a-" + runId, b = "independent-b-" + runId;
    assert.equal((await lock("branch-lock", a, "owner-a")).ok, true);
    assert.equal((await lock("branch-lock", b, "owner-b")).ok, true);
    assert.equal((await lock("branch-unlock", a, "owner-a")).released, true);
    assert.equal((await lock("branch-unlock", b, "owner-b")).released, true);
  });
  await liveCase("WB3-RACE-016", { lock_ids: ["CaseID", "caseid"] }, "verify lock ids are case-sensitive", "case variants can hold independent leases", "case variants collide unexpectedly", async () => {
    const upper = "CaseID-" + runId, lower = "caseid-" + runId;
    assert.equal((await lock("branch-lock", upper, "owner-a")).ok, true);
    assert.equal((await lock("branch-lock", lower, "owner-b")).ok, true);
    await lock("branch-unlock", upper, "owner-a");
    await lock("branch-unlock", lower, "owner-b");
  });
  await liveCase("WB3-RACE-017", { lock_id: "empty-operation" }, "acquire a lease when optional operation metadata is omitted", "lock succeeds with an empty operation label", "optional operation metadata is incorrectly mandatory", async () => {
    const result = await doCall("branch-lock", { lock_id: "empty-operation-" + runId, token: "owner" });
    assert.equal(result.ok, true);
    assert.equal(result.acquired, true);
    await lock("branch-unlock", "empty-operation-" + runId, "owner");
  });
  await liveCase("WB3-RACE-018", { action: "unknown" }, "reject unknown Durable Object action", "HTTP 404", "unknown action is accepted", async () => {
    const result = await doCall("unknown", { lock_id: "x", token: "x" }, [404]);
    assert.equal(result.ok, false);
  });
  const concurrent = async (id, tokens) => {
    let releaseGate;
    const gate = new Promise((resolve) => { releaseGate = resolve; });
    const requests = tokens.map(async (token) => {
      await gate;
      const result = await lock("branch-lock", id, token);
      return { token, result };
    });
    releaseGate();
    const results = await Promise.all(requests);
    const winners = results.filter((item) => item.result.ok === true);
    const losers = results.filter((item) => item.result.ok !== true);
    assert.equal(winners.length, 1, "exactly one concurrent contender must win");
    assert.equal(losers.length, tokens.length - 1, "all other contenders must lose");
    assert.ok(losers.every((item) => item.result.busy === true), "all losing contenders must observe busy");
    assert.equal((await lock("branch-unlock", id, winners[0].token)).released, true);
  };
  await liveCase("WB3-RACE-019", { contenders: 2, dispatch: "Promise.all barrier" }, "release two HTTP lock requests from the same start gate", "one winner and one busy response", "both requests acquire or neither wins", async () => {
    await concurrent("simultaneous-two-" + runId, ["two-a-" + runId, "two-b-" + runId]);
  });
  await liveCase("WB3-RACE-020", { contenders: 3, dispatch: "Promise.all barrier" }, "release three HTTP lock requests from the same start gate", "one winner and two busy responses", "multiple contenders acquire or all are rejected", async () => {
    await concurrent("simultaneous-three-" + runId, ["three-a-" + runId, "three-b-" + runId, "three-c-" + runId]);
  });
}

export async function runRecoveryCases(ctx) {
  const { liveCase, worker, repo, runId, baseBranch, historyRecord, extraBranches, gh, deleteRef } = ctx;
  const current = () => worker("/api/code/branch/current?repo=" + q(repo));
  const create = (project, base = baseBranch, allowStatuses = [400, 404]) => worker("/api/code/branch/create", { method: "POST", body: { repo, project, base }, allowStatuses });
  const discard = async (branch, allowStatuses = [400, 404]) => {
    const active = await current();
    const body = { repo, branch, confirm_delete: true };
    if (active && active.active && active.task_id) body.task_id = active.task_id;
    const result = await worker("/api/code/branch/discard", { method: "POST", body, allowStatuses });
    if (result.ok) await waitForCurrent(worker, repo, (state) => !state.active, "discarded branch " + branch + " to become inactive");
    return result;
  };
  const refPath = (branch) => "git/ref/heads/" + branch.split("/").map(encodeURIComponent).join("/");
  const refExists = async (branch) => {
    try { await gh(refPath(branch)); return true; }
    catch (error) { if (error.status === 404) return false; throw error; }
  };

  await liveCase("WB3-RECOVER-001", { base: "missing-base-" + runId }, "create a temp branch from a nonexistent base ref", "request fails and no active branch record remains", "invalid base creates an active branch record", async () => {
    const result = await create("recover-missing-base-" + runId, "missing-base-" + runId, [400, 404]);
    assert.equal(result.ok, false);
    assert.equal((await current()).active, false);
  });
  await liveCase("WB3-RECOVER-002", { base: "../main" }, "reject a syntactically invalid base ref", "request fails before branch state is persisted", "path-like base ref is accepted", async () => {
    const result = await create("recover-invalid-base-" + runId, "../main", [400, 404]);
    assert.equal(result.ok, false);
    assert.equal((await current()).active, false);
  });
  await liveCase("WB3-RECOVER-003", { branch: "code/not-created-" + runId }, "discard a branch that was never created", "cleanup is idempotent and reports already_absent", "missing branch cleanup throws or creates state", async () => {
    const result = await discard("code/not-created-" + runId);
    assert.equal(result.ok, true);
    assert.equal(result.already_absent, true);
  });
  await liveCase("WB3-RECOVER-004", { history_id: historyRecord && historyRecord.id }, "rollback the real merge while its history row is still within retention", "authenticated history and raw KV both contain the row and rollback creates a new commit", "history row is missing or rollback does not complete", async () => {
    assert.ok(historyRecord, "real merge history row must exist");
    const history = await worker("/api/code/history?repo=" + q(repo));
    const visible = (history.history || []).find((row) => row.id === historyRecord.id);
    const raw = await worker("/__e2e/kv/history", { auth: false, e2e: true });
    const rawVisible = (raw.rows || []).find((row) => row.id === historyRecord.id);
    console.log("OBSERVED HISTORY BEFORE ROLLBACK: " + JSON.stringify({ authenticatedIds: (history.history || []).map((row) => row.id), rawIds: (raw.rows || []).map((row) => row.id), visible: !!visible, rawVisible: !!rawVisible }));
    assert.equal(history.ok, true);
    assert.ok(visible);
    assert.ok(rawVisible);
    const result = await worker("/api/code/rollback", { method: "POST", body: { repo, id: historyRecord.id, confirm_rollback: true } });
    assert.equal(result.ok, true);
    assert.ok(result.commit_sha);
  });
  await liveCase("WB3-RECOVER-005", { history_id: "unknown-" + runId }, "reject rollback for an unknown history id without moving target ref", "HTTP 400 and target branch SHA remains unchanged", "unknown history id changes branch ref", async () => {
    const before = (await gh(refPath(baseBranch))).object.sha;
    const result = await worker("/api/code/rollback", { method: "POST", body: { repo, id: "unknown-" + runId, confirm_rollback: true }, allowStatuses: [400] });
    assert.equal(result.ok, false);
    const after = (await gh(refPath(baseBranch))).object.sha;
    assert.equal(after, before);
  });
  await liveCase("WB3-RECOVER-006", { branch: "code/no-active-" + runId }, "reject merge when no active temp branch exists", "request fails without changing target branch", "merge starts without an active temp branch", async () => {
    const result = await worker("/api/code/branch/merge", { method: "POST", body: { repo, branch: "code/no-active-" + runId, confirm_merge: true }, allowStatuses: [400] });
    assert.equal(result.ok, false);
    assert.equal((await current()).active, false);
  });
  await liveCase("WB3-RECOVER-007", { recovery: "stale ref then current read" }, "read current branch after its GitHub ref was externally deleted", "stale KV branch record is cleared and current reports inactive", "stale branch record remains active", async () => {
    const created = await create("recover-stale-current-" + runId);
    await waitForCurrent(worker, repo, (state) => state.active && state.branch === created.branch, "stale-current branch to become visible");
    assert.equal(created.ok, true);
    extraBranches.push(created.branch);
    await deleteRef(created.branch);
    const result = await current();
    assert.equal(result.ok, true);
    assert.equal(result.active, false);
  });
  await liveCase("WB3-RECOVER-008", { recovery: "stale ref then discard" }, "discard a temp branch whose GitHub ref was externally deleted", "404 is treated as already deleted and KV record is cleared", "cleanup fails permanently on an already absent ref", async () => {
    const created = await create("recover-stale-discard-" + runId);
    await waitForCurrent(worker, repo, (state) => state.active && state.branch === created.branch, "stale-discard branch to become visible");
    assert.equal(created.ok, true);
    extraBranches.push(created.branch);
    await deleteRef(created.branch);
    const result = await discard(created.branch);
    assert.equal(result.ok, true);
    assert.equal((await current()).active, false);
  });
  await liveCase("WB3-RECOVER-009", { recovery: "stale ref then replacement create" }, "create a replacement project after the persisted temp ref disappeared", "stale record is cleared and a new branch is created", "stale record blocks recovery or old branch is reused", async () => {
    const old = await create("recover-stale-old-" + runId);
    await waitForCurrent(worker, repo, (state) => state.active && state.branch === old.branch, "stale-old branch to become visible");
    assert.equal(old.ok, true);
    extraBranches.push(old.branch);
    await deleteRef(old.branch);
    const replacement = await create("recover-stale-new-" + runId);
    assert.equal(replacement.ok, true);
    await waitForCurrent(worker, repo, (state) => state.active && state.branch === replacement.branch, "replacement stale-ref branch to become visible");
    assert.notEqual(replacement.branch, old.branch);
    extraBranches.push(replacement.branch);
    assert.equal((await discard(replacement.branch)).ok, true);
  });
  await liveCase("WB3-RECOVER-010", { recovery: "stale ref then merge then cleanup" }, "reject merge of a temp branch deleted upstream and then clean stale record", "merge fails safely and discard treats upstream 404 as cleaned", "merge reports success or stale record cannot be cleared", async () => {
    const created = await create("recover-stale-merge-" + runId);
    await waitForCurrent(worker, repo, (state) => state.active && state.branch === created.branch, "stale-merge branch to become visible");
    assert.equal(created.ok, true);
    extraBranches.push(created.branch);
    await deleteRef(created.branch);
    const merged = await worker("/api/code/branch/merge", { method: "POST", body: { repo, branch: created.branch, confirm_merge: true }, allowStatuses: [400, 404] });
    assert.equal(merged.ok, false);
    const cleaned = await discard(created.branch);
    assert.equal(cleaned.ok, true);
    assert.equal((await current()).active, false);
  });
  await liveCase("WB3-RECOVER-011", { recovery: "wrong branch discard" }, "reject discard request naming a different branch while preserving active record", "wrong ref is rejected and actual active branch remains intact", "wrong branch name clears active record", async () => {
    const created = await create("recover-wrong-discard-" + runId);
    assert.equal(created.ok, true);
    extraBranches.push(created.branch);
    await waitForCurrent(worker, repo, (state) => state.active && state.branch === created.branch, "wrong-discard fixture branch to become visible");
    const wrong = await discard("code/wrong-" + runId, [400]);
    assert.equal(wrong.ok, false);
    const active = await waitForCurrent(worker, repo, (state) => state.active && state.branch === created.branch, "wrong branch discard to preserve the actual active branch");
    assert.equal(active.branch, created.branch);
    assert.equal((await discard(created.branch)).ok, true);
    await waitForCurrent(worker, repo, (state) => !state.active, "correctly discarded branch to become inactive");
  });
  await liveCase("WB3-RECOVER-012", { recovery: "recreate after discard", project: "recover-recreate-" + runId }, "recreate the same project after a successful discard", "new branch ref differs from the deleted ref", "stale deleted ref is returned as active", async () => {
    const project = "recover-recreate-" + runId;
    const first = await create(project);
    assert.equal(first.ok, true);
    extraBranches.push(first.branch);
    await waitForCurrent(worker, repo, (state) => state.active && state.branch === first.branch, "first recreate fixture branch to become visible");
    assert.equal((await discard(first.branch)).ok, true);
    await waitForCurrent(worker, repo, (state) => !state.active, "first recreated project branch to be discarded");
    const second = await create(project);
    assert.equal(second.ok, true);
    assert.notEqual(second.branch, first.branch);
    extraBranches.push(second.branch);
    await waitForCurrent(worker, repo, (state) => state.active && state.branch === second.branch, "replacement project branch to become visible");
    assert.equal((await discard(second.branch)).ok, true);
    await waitForCurrent(worker, repo, (state) => !state.active, "replacement project branch to be discarded");
  });
  await liveCase("WB3-RECOVER-013", { project: "recover-missing-repo-" + runId }, "reject branch create without repository scope", "HTTP 400/403 and no active record", "request without repository scope creates a branch", async () => {
    const result = await worker("/api/code/branch/create", { method: "POST", body: { project: "recover-missing-repo-" + runId, base: baseBranch }, allowStatuses: [400, 403] });
    assert.equal(result.ok, false);
    assert.equal((await current()).active, false);
  });
  await liveCase("WB3-RECOVER-014", { recovery: "base ref deleted before create" }, "create and then delete an auxiliary base ref before using it", "temp branch create fails cleanly and does not leave a record", "missing auxiliary base creates a stale active record", async () => {
    const main = await gh("git/ref/heads/main");
    const auxiliary = "recover-base-" + runId;
    await gh("git/refs", "POST", { ref: "refs/heads/" + auxiliary, sha: main.object.sha });
    await deleteRef(auxiliary);
    const result = await create("recover-deleted-base-" + runId, auxiliary, [400, 404]);
    assert.equal(result.ok, false);
    assert.equal((await current()).active, false);
  });
  await liveCase("WB3-RECOVER-015", { route: "/api/code/force-clear", pending: null }, "run force-clear with no pending review record", "cleanup route is idempotent and leaves branch state inactive", "no-op cleanup errors or fabricates active branch", async () => {
    const result = await worker("/api/code/force-clear", { method: "POST", body: { repo } });
    assert.equal(result.ok, true);
    assert.equal((await current()).active, false);
  });
}

export async function runProjectCases(ctx) {
  const { liveCase, worker, repo, runId, baseBranch, extraBranches } = ctx;
  const cases = [
    ["001", "Alpha Project", "alpha-project", false],
    ["002", "UPPER_case", "upper_case", false],
    ["003", " leading and trailing ", "leading-and-trailing", false],
    ["004", "multiple   spaces", "multiple-spaces", false],
    ["005", "path/segment", "path-segment", false],
    ["006", "back\\slash", "back-slash", false],
    ["007", "汉字项目", "project", false],
    ["008", "rocket🚀launch", "rocket-launch", false],
    ["009", "dot.name", "dot.name", false],
    ["010", "under_score", "under_score", false],
    ["011", "dash-name", "dash-name", false],
    ["012", "repeat--hyphen", "repeat--hyphen", false],
    ["013", "tab\tseparator", "tab-separator", false],
    ["014", "line\nseparator", "line-separator", false],
    ["015", "hash#tag", "hash-tag", false],
    ["016", "at@sign", "at-sign", false],
    ["017", "plus+sign", "plus-sign", false],
    ["018", "colon:name", "colon-name", false],
    ["019", "percent%value", "percent-value", false],
    ["020", "amp&value", "amp-value", false],
    ["021", "question?mark", "question-mark", false],
    ["022", "bracket[value]", "bracket-value", false],
    ["023", "accenté", "accent", false],
    ["024", "x".repeat(90), "x".repeat(80), false],
    ["025", "foo..bar", "", true]
  ];
  for (const [id, project, expectedSlug, shouldFail] of cases) {
    await liveCase("WB3-PROJECT-" + id, { project, expected_slug: expectedSlug || "invalid-ref" }, "create temp branch using a distinct project-name normalization edge case and clean it up", shouldFail ? "GitHub rejects invalid double-dot ref and no active record remains" : "branch slug matches the expected sanitized/truncated value and is cleaned", "sanitizer changes the expected slug, invalid ref is accepted, or cleanup leaks a branch", async () => {
      const result = await worker("/api/code/branch/create", {
        method: "POST",
        body: { repo, project, base: baseBranch },
        allowStatuses: shouldFail ? [400, 422] : []
      });
      if (shouldFail) {
        assert.equal(result.ok, false);
        const current = await worker("/api/code/branch/current?repo=" + q(repo));
        assert.equal(current.active, false);
        return;
      }
      assert.equal(result.ok, true);
      assert.ok(result.branch.startsWith("code/" + expectedSlug + "-"), "branch name must begin with sanitized project slug");
      extraBranches.push(result.branch);
      const active = await waitForCurrent(worker, repo, (state) => state.active && state.branch === result.branch, "project branch " + id + " to become visible");
      const discarded = await worker("/api/code/branch/discard", { method: "POST", body: { repo, branch: result.branch, confirm_delete: true, task_id: active.task_id || "" } });
      assert.equal(discarded.ok, true);
      await waitForCurrent(worker, repo, (state) => !state.active, "project branch " + id + " to be discarded");
    });
  }
}
