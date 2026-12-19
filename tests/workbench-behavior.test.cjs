"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const workerSource = fs.readFileSync(path.join(root, "worker.js"), "utf8");

function sourceFor(name) {
  const marker = new RegExp("^(?:async\\s+)?function\\s+" + name + "\\s*\\(", "m");
  const match = marker.exec(workerSource);
  assert.ok(match, "worker function exists: " + name);
  const start = match.index;
  const restStart = start + match[0].length;
  const rest = workerSource.slice(restStart);
  const next = /\n(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\(|\nexport class\s+[A-Za-z_$][\w$]*/.exec(rest);
  return workerSource.slice(start, next ? restStart + next.index : workerSource.length);
}

function loadFunction(name, deps = {}) {
  const taskIdDeclaration = /^const CODE_TASK_ID_RE = .*;$/m.exec(workerSource);
  assert.ok(taskIdDeclaration, "production task ID validator exists");
  const pathOkDeclaration = /^const codePathOk = .*;$/m.exec(workerSource);
  assert.ok(pathOkDeclaration, "production path validator exists");
  const helperNames = ["codeTaskId", "codeTaskMatches", "codeDeleteConfirmation", "codePathProtected", "codeTaskManifestNormalize", "codeTaskManifestResolvePaths", "codeTaskManifestBuild", "codeMcpHash"]
    .filter(helper => helper !== name);
  const helpers = [taskIdDeclaration[0], pathOkDeclaration[0], ...helperNames.map(sourceFor)].join("\n");
  const reviewTaskId = "task-review-12345678";
  const scopedDeps = { ...deps };
  if (name === "codeWorkbenchBranchRejectFileUnlocked" && typeof scopedDeps.codeWorkbenchBranchCurrent === "function") {
    const current = scopedDeps.codeWorkbenchBranchCurrent;
    scopedDeps.codeWorkbenchBranchCurrent = async (...args) => {
      const value = await current(...args);
      return { ...value, task_id: value.task_id || reviewTaskId };
    };
  }
  const sandbox = {
    URL, Request, Response, Date, console, TextEncoder, TextDecoder, crypto: require("node:crypto").webcrypto,
    codeVerifyRef: value => typeof value === "string" && value ? value : null,
    codeTaskLoad: async (env, owner, repository, id) => {
      const record = env && env.KV ? await env.KV.get(branchKey, "json").catch(() => null) : null;
      const allowed = ["app.js", "src/app.js", "src/allowed.js", "src/escape.js", "src/new.js", "src/old.js", "a.js"];
      return {
        owner_user: owner, repo: repository, task_id: id,
        task_manifest: { version: 1, objective: "test task", base_ref: "main", allowed_paths: allowed, expected_outputs: ["test output"], exit_checks: ["scope is enforced"] },
        checkpoint: { version: 1, branch: record && record.branch || branch, base_ref: "main", base_sha: baseSha, files: Object.fromEntries(allowed.map(file => [file, { base_blob_sha: baseSha }])) }
      };
    },
    codeTaskRecord: async (_env, _owner, _repository, id, patch) => ({ task_id: id, ...patch }),
    codeTaskManifestAllowsPath: (manifest, target) => !!manifest && Array.isArray(manifest.allowed_paths) && manifest.allowed_paths.includes(target),
    codeTaskCheckpointSnapshot: async () => null,
    codeDeliveryEvidenceNormalize: value => value,

    codeWorkbenchPolicyEvaluate: () => ({ ok: true }), workbenchPolicyDecision: () => ({ ok: true }),
    codeRepoReadAccess: scopedDeps.codeRepoReadAccess || (async (_env, _user, repository) => ({
      ok: true, owner: true, repo: repository, token: "test-installation-token",
      repositories: [], repository: { full_name: repository }
    })),
    ...scopedDeps,
    codeFileTree: scopedDeps.codeFileTree || (async () => ({ ok: true, files: ["src/workbench.js", "src/allowed.js", "a.js", "src/next.js", "src/cleanup.js", "src/concurrent.js", "src/checkpoint.js", "worker.js"] })),
    codeMcpRequestId: scopedDeps.codeMcpRequestId || (async () => "mcp-" + "c".repeat(48)),
    codeGitRefUrl: scopedDeps.codeGitRefUrl || ((repo, ref) => "https://api.github.com/repos/" + repo + "/git/ref/" + String(ref).split("/").map(encodeURIComponent).join("/")),
    codeMcpCall: scopedDeps.codeMcpCall || (async (env, owner, repository, id, name, args, options = {}) => {
      if (name === "dispatch_workflow") {
        const inputs = args && args.target_inputs || {};
        const sha = String(inputs.expected_head_sha || inputs.expected_base_sha || headSha);
        return { ok: true, status: 200, text: JSON.stringify({ status: "completed", conclusion: "success", commit_sha: sha, pr_number: 1, pr_url: "https://github.com/tianxin1300/openmanus-gateway/pull/1" }), request_id: "mcp-review-test-0001" };
      }
      if (name !== "update_file" || typeof scopedDeps.codeUpdateFile !== "function") return { ok: false, status: 501, msg: "unexpected MCP test call" };
      const saved = await scopedDeps.codeUpdateFile(env, repository, args.path, args.content, args.message, args.branch, options.expectedBlobSha);
      return { ok: !!saved.ok, status: saved.status || 200, text: saved.ok ? "Update committed: " + headSha : String(saved.msg || "MCP update failed"), request_id: "mcp-review-test-0001" };
    }),
  };
  vm.runInNewContext(helpers + "\n" + sourceFor(name) + "\nglobalThis.subject = " + name + ";", sandbox, {
    filename: "worker-" + name + ".vm.js",
    timeout: 1000
  });
  if (name === "codeWorkbenchBranchRejectFileUnlocked") {
    const subject = sandbox.subject;
    return (env, owner, body = {}) => subject(env, owner, { ...body, task_id: body.task_id || reviewTaskId });
  }
  return sandbox.subject;
}

function clone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function makeKV(initial = {}) {
  const values = new Map(Object.entries(initial).map(([key, value]) => [key, clone(value)]));
  return {
    values,
    async get(key, type) {
      const value = values.get(key);
      if (type === "json" && typeof value === "string") return JSON.parse(value);
      return clone(value);
    },
    async put(key, value) {
      values.set(key, typeof value === "string" ? JSON.parse(value) : clone(value));
    },
    async delete(key) {
      values.delete(key);
    }
  };
}

function loadRepoPolicy() {
  const start = workerSource.indexOf("const codeRepoList =");
  const end = workerSource.indexOf("const CODE_VERIFY_WORKFLOW", start);
  assert.ok(start >= 0 && end > start, "repo policy declarations exist");
  const sandbox = {};
  vm.runInNewContext(
    workerSource.slice(start, end) + "\n" +
    sourceFor("codePathProtected") + "\n" +
    sourceFor("codePushGuard") + "\n" +
    "globalThis.policy = { codeRepoList, codeRepoOk, codePathOk, codePathProtected, codePushGuard };",
    sandbox,
    { filename: "worker-repo-policy.vm.js", timeout: 1000 }
  );
  return sandbox.policy;
}

const repo = "tianxin1300/openmanus-gateway";
const user = "owner-user";
const branch = "code/project-work";
const baseSha = "a".repeat(40);
const headSha = "b".repeat(40);
const mergeSha = "c".repeat(40);
const branchKey = "branch-record";

test("WB-MANIFEST-CREATE-01: manual Workbench creation persists a server-normalized immutable scope manifest", async () => {
  const writes = { branches: 0, taskPatch: null };
  const create = loadFunction("codeWorkbenchBranchCreateUnlocked", {
    codeVerifyRef: value => value === "main" ? "main" : "",
    codeRepoOk: () => true,
    codePushGuard: () => "",
    codeWorkbenchBranchKey: () => branchKey,
    codeCreateTempBranch: async () => { writes.branches++; return { ok: true, branch, base: "main", sha: baseSha }; },
    codePreviewConfig: () => null,
    codeTaskRecord: async (_env, _user, _repo, taskId, patch) => {
      writes.taskPatch = clone(patch);
      return { task_id: taskId, ...patch, task_manifest: patch.task_manifest, checkpoint: patch.checkpoint };
    }
  });
  const kv = makeKV();
  const result = await create({ KV: kv }, user, {
    repo, project: "project", base: "main", task_id: "task-12345678",
    task_objective: "修复 Workbench 文件保存越界问题，目标文件 src/workbench.js",
    allowed_paths: ["frontend/index.html"]
  });
  assert.equal(result.ok, true);
  assert.equal(writes.branches, 1);
  assert.equal(writes.taskPatch.task_manifest.objective, "修复 Workbench 文件保存越界问题，目标文件 src/workbench.js");
  assert.deepEqual(Array.from(writes.taskPatch.task_manifest.allowed_paths), ["src/workbench.js"]);
  assert.equal(writes.taskPatch.task_manifest.base_ref, "main");
  assert.ok(writes.taskPatch.task_manifest.expected_outputs.length);
  assert.ok(writes.taskPatch.task_manifest.exit_checks.length);
  assert.equal(result.task_manifest, undefined, "branch response must not expose internal manifest data");
});

test("WB-MANIFEST-CREATE-02: manual Workbench creation rejects missing objective or empty/unsafe scope before branch creation", async () => {
  let branchCreates = 0;
  const create = loadFunction("codeWorkbenchBranchCreateUnlocked", {
    codeVerifyRef: value => value === "main" ? "main" : "",
    codeRepoOk: () => true,
    codePushGuard: () => "",
    codeWorkbenchBranchKey: () => branchKey,
    codeCreateTempBranch: async () => { branchCreates++; return { ok: true, branch, base: "main", sha: baseSha }; },
    codePreviewConfig: () => null
  });
  const env = { KV: makeKV() };
  const missingObjective = await create(env, user, { repo, project: "project", task_id: "task-12345678", allowed_paths: ["src/a.js"] });
  const emptyScope = await create(env, user, { repo, project: "project", task_id: "task-12345678", task_objective: "目标" });
  const unsafeScope = await create(env, user, { repo, project: "project", task_id: "task-12345678", task_objective: "目标", allowed_paths: ["../worker.js"] });
  assert.equal(missingObjective.ok, false);
  assert.equal(emptyScope.ok, false);
  assert.equal(unsafeScope.ok, false);
  assert.equal(branchCreates, 0);
});

function standardGuardDeps() {
  return {
    codeRepoOk: (_env, candidate) => candidate.toLowerCase() === repo,
    codePathOk: candidate => /^[A-Za-z0-9._/-]{1,200}$/.test(candidate) && !candidate.split("/").some(part => !part || part === "." || part === ".."),
    codePushGuard: () => ""
  };
}

test("WB-PERM-01: Workbench writes no longer depend on a separate GH_PAT", () => {
  const policy = loadRepoPolicy();
  assert.equal(policy.codePushGuard({ CODE_OWNER: user }, user, repo, "src/app.js"), "");
  assert.ok(workerSource.includes('githubAppAccess(env, user, repoMatch[1])'));
});

test("WB-PERM-02: push is denied when no owner identity is configured", () => {
  const policy = loadRepoPolicy();
  assert.match(policy.codePushGuard({ GH_PAT: "token", CODE_REPOS: repo }, user, repo, "src/app.js"), /CODE_OWNER/);
});

test("WB-PERM-03: an automation or other user cannot push as the owner", () => {
  const policy = loadRepoPolicy();
  const env = { GH_PAT: "token", CODE_OWNER: user, CODE_REPOS: repo };
  assert.match(policy.codePushGuard(env, "automation-bot", repo, "src/app.js"), /只有主人账号/);
});

test("WB-PERM-04: repository authorization comes from the GitHub App Installation, not CODE_REPOS", () => {
  const policy = loadRepoPolicy();
  const env = { CODE_OWNER: user };
  assert.equal(policy.codePushGuard(env, user, "other/project", "src/app.js"), "");
  assert.ok(workerSource.includes('githubAppAccess(env, user, repoMatch[1])'));
});

test("WB-PERM-05: traversal paths and protected secret files cannot be pushed", () => {
  const policy = loadRepoPolicy();
  const env = { GH_PAT: "token", CODE_OWNER: user, CODE_REPOS: repo };
  assert.match(policy.codePushGuard(env, user, repo, "src/../worker.js"), /路径不合法/);
  assert.match(policy.codePushGuard(env, user, repo, "config/.env.local"), /敏感文件/);
  assert.match(policy.codePushGuard(env, user, repo, "private/api_token_key"), /敏感文件/);
});

test("WB-PERM-06: the configured owner can push an ordinary file in an allowlisted repository", () => {
  const policy = loadRepoPolicy();
  const env = { GH_PAT: "token", CODE_OWNER: user, CODE_REPOS: repo + ",owner/second" };
  assert.equal(policy.codePushGuard(env, user, repo, "src/app.js"), "");
});

test("WB-ISO-01: CODE_REPOS registry deduplicates entries and never adds an unlisted repository", () => {
  const start = workerSource.indexOf("const codeRepoList =");
  const end = workerSource.indexOf("const CODE_VERIFY_WORKFLOW", start);
  const registrySource = sourceFor("codeProjectRegistry");
  const sandbox = { CODE_PROJECTS: [] };
  vm.runInNewContext(workerSource.slice(start, end) + "\n" + registrySource +
    "\nglobalThis.list = codeRepoList; globalThis.registry = codeProjectRegistry;", sandbox);
  const legacy = { CODE_REPOS: "owner/one,owner/two,OWNER/ONE,not a repo" };
  assert.deepEqual(Array.from(sandbox.list(legacy)), []);
  const env = { __codeGithubRepos: ["owner/one", "owner/two", "OWNER/ONE", "not a repo"] };
  assert.deepEqual(Array.from(sandbox.list(env)), ["owner/one", "owner/two"]);
  assert.deepEqual(Array.from(sandbox.registry(env), item => item.repo), ["owner/one", "owner/two"]);
});

test("WB-ISO-02: pending edits cannot be created under a different project repository", async () => {
  const calls = [];
  const create = loadFunction("codePendingCreate", {
    codePendingRepo: (_env, candidate) => candidate === repo ? repo : "",
    codeClaimCall: async (...args) => { calls.push(args); return { ok: true }; }
  });
  const result = await create({}, user, repo, { repo: "owner/other", id: "p1", edits: [{ path: "a.js" }] });
  assert.equal(result.ok, false);
  assert.equal(calls.length, 0);
});

test("WB-ISO-03: pending claims fail closed when Durable Object is missing instead of using KV as a lock", async () => {
  const create = loadFunction("codePendingCreate", {
    codePendingRepo: () => repo,
    codeClaimCall: async () => ({ ok: false, configured: false })
  });
  const result = await create({ KV: makeKV() }, user, repo, {
    repo, id: "p1", project: "project", edits: [{ path: "src/app.js" }]
  });
  assert.equal(result.ok, false);
  assert.match(result.msg, /Durable Object/);
});

test("WB-ISO-04: pending discard rejects a snapshot belonging to another repository", async () => {
  let calls = 0;
  const discard = loadFunction("codePendingDiscard", {
    codePendingRepo: () => repo,
    codePendingLoad: async () => null,
    codeClaimState: async () => { calls++; return { ok: true }; },
    codeClaimCall: async () => { calls++; return { ok: true }; }
  });
  const result = await discard({}, user, repo, { repo: "owner/other", id: "p1", branch });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(calls, 0);
});

test("WB-REVIEW-01: saving refuses a stale file SHA and does not overwrite the newer file", async () => {
  let writes = 0;
  const save = loadFunction("codeWorkbenchBranchSaveFileUnlocked", {
    ...standardGuardDeps(),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch, task_id: "task-review-save-0001" }),
    codeTaskRecord: async () => ({ task_id: "task-review-save-0001", checkpoint: { files: { "src/app.js": { base_blob_sha: baseSha } } } }),
    codeGetFile: async () => ({ ok: true, exists: true, sha: headSha }),
    codeUpdateFile: async () => { writes++; return { ok: true }; }
  });
  const result = await save({ GH_PAT: "token" }, user, {
    repo, branch, path: "src/app.js", sha: baseSha, content: "stale edit"
  });
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.equal(result.status, 409);
  assert.equal(writes, 0);
});

test("WB-REVIEW-02: saving refuses a branch that changed after the editor loaded", async () => {
  let reads = 0;
  const save = loadFunction("codeWorkbenchBranchSaveFileUnlocked", {
    ...standardGuardDeps(),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch: "code/newer-branch" }),
    codeGetFile: async () => { reads++; return { ok: true, exists: true, sha: baseSha }; },
    codeUpdateFile: async () => { throw new Error("must not write"); }
  });
  const result = await save({ GH_PAT: "token" }, user, {
    repo, branch, path: "src/app.js", sha: baseSha, content: "edit"
  });
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.equal(reads, 0);
});

test("WB-REVIEW-03: successful file save records actor, path and old/new SHA", async () => {
  let reads = 0;
  const kv = makeKV({ [branchKey]: { branch, task_id: "task-review-save-0001", save_events: [] } });
  const save = loadFunction("codeWorkbenchBranchSaveFileUnlocked", {
    ...standardGuardDeps(),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch, task_id: "task-review-save-0001" }),
    codeTaskRecord: async () => ({ task_id: "task-review-save-0001", checkpoint: { files: { "src/app.js": { base_blob_sha: baseSha } } } }),
    codeWorkbenchBranchKey: () => branchKey,
    codeGetFile: async () => (++reads === 1
      ? { ok: true, exists: true, sha: baseSha }
      : { ok: true, exists: true, sha: headSha, content: "new edit" }),
    codeUpdateFile: async (_env, _repo, _path, _content, _message, targetBranch, sha) => {
      assert.equal(targetBranch, branch);
      assert.equal(sha, baseSha);
      return { ok: true, url: "https://github.com/owner/project/commit/example" };
    }
  });
  const result = await save({ GH_PAT: "token", KV: kv }, user, {
    repo, branch, task_id: "task-review-save-0001", path: "src/app.js", sha: baseSha, content: "new edit"
  });
  const audit = await kv.get(branchKey, "json");
  assert.equal(result.ok, true, result.msg || result.checkpoint_failed && 'checkpoint_failed');
  assert.equal(result.audit_saved, true);
  assert.equal(audit.last_saved_by, user);
  assert.deepEqual(audit.save_events[0].path, "src/app.js");
  assert.equal(audit.save_events[0].previous_sha, baseSha);
  assert.equal(audit.save_events[0].new_sha, headSha);
});

test("WB-REVIEW-03B: file save reports failure when operator audit persistence fails", async () => {
  let reads = 0;
  const save = loadFunction("codeWorkbenchBranchSaveFileUnlocked", {
    ...standardGuardDeps(),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch, task_id: "task-review-save-0001" }),
    codeTaskRecord: async () => ({ task_id: "task-review-save-0001", checkpoint: { files: { "src/app.js": { base_blob_sha: baseSha } } } }),
    codeWorkbenchBranchKey: () => branchKey,
    codeGetFile: async () => (++reads === 1
      ? { ok: true, exists: true, sha: baseSha }
      : { ok: true, exists: true, sha: headSha, content: "new edit" }),
    codeUpdateFile: async () => ({ ok: true, url: "https://github.com/owner/project/commit/example" })
  });
  const env = {
    GH_PAT: "token",
    KV: {
      get: async () => ({ branch, task_id: "task-review-save-0001", save_events: [] }),
      put: async () => { throw new Error("audit unavailable"); }
    }
  };
  const result = await save(env, user, {
    repo, branch, task_id: "task-review-save-0001", path: "src/app.js", sha: baseSha, content: "new edit"
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(result.saved, true);
  assert.equal(result.partial, true);
  assert.equal(result.audit_saved, false);
  assert.match(result.msg, /审计未完整保存/);
});

test("WB-REVIEW-04: renamed-file rejection restores the old path and deletes the new path", async () => {
  const updates = [];
  const deletes = [];
  let branchHeadSha = headSha;
  const kv = makeKV({ [branchKey]: { branch, review_events: [] } });
  const files = {
    [baseSha + ":src/old.js"]: { ok: true, exists: true, text: "original old file", sha: "old-base" },
    [branch + ":src/old.js"]: { ok: true, exists: false },
    [baseSha + ":src/new.js"]: { ok: true, exists: false },
    [branch + ":src/new.js"]: { ok: true, exists: true, sha: "e".repeat(40) }
  };
  const reject = loadFunction("codeWorkbenchBranchRejectFileUnlocked", {
    ...standardGuardDeps(),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch, baseCommit: baseSha }),
    codeWorkbenchBranchKey: () => branchKey,
    codeGhUrl: (_repo, filePath) => "https://api.github.com/repos/" + repo + "/contents/" + filePath,
    codeGetFile: async (_env, _repo, filePath, ref) => files[ref + ":" + filePath],
    codeUpdateFile: async (_env, _repo, filePath, text, _message, targetBranch, sha) => {
      updates.push({ filePath, text, targetBranch, sha });
      return { ok: true };
    },
    codeGhApi: async (_env, url, options) => {
      if (options && options.method === "DELETE") { deletes.push({ url, options }); return { ok: true }; }
      return { ok: true, data: { object: { sha: branchHeadSha } } };
    },
    codeMcpRequestId: async () => "mcp-" + "c".repeat(48),
    codeMcpCall: async (_env, _user, _repo, _id, _name, args) => {
      const inputs = args && args.target_inputs || {};
      if (inputs.operation !== "delete_file") return { ok: false, status: 501, msg: "unexpected review Relay operation" };
      deletes.push({ url: "https://api.github.com/repos/" + repo + "/contents/" + inputs.path, options: { method: "DELETE" } });
      files[branch + ":" + inputs.path] = { ok: true, exists: false };
      branchHeadSha = "d".repeat(40);
      return { ok: true, text: JSON.stringify({ status: "completed", conclusion: "success", commit_sha: branchHeadSha }) };
    }
  });
  const result = await reject({ KV: kv }, user, {
    repo, branch, path: "src/new.js", confirm_delete: true, previous_path: "src/old.js", confirm_delete: true
  });
  assert.equal(result.ok, true);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0], {
    filePath: "src/old.js", text: "original old file", targetBranch: branch, sha: undefined
  });
  assert.equal(deletes.length, 1);
  assert.equal(deletes[0].options.method, "DELETE");
  const audit = await kv.get(branchKey, "json");
  assert.equal(audit.review_events[0].previous_path, "src/old.js");
  assert.equal(audit.review_events[0].path, "src/new.js");
});

test("WB-REVIEW-05: rejecting a newly added file deletes only the staged file", async () => {
  const deleted = [];
  let branchHeadSha = headSha, deletedFile = false;
  const reject = loadFunction("codeWorkbenchBranchRejectFileUnlocked", {
    ...standardGuardDeps(),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch, baseCommit: baseSha }),
    codeWorkbenchBranchKey: () => branchKey,
    codeGhUrl: (_repo, filePath) => "https://api.github.com/repos/" + repo + "/contents/" + filePath,
    codeGetFile: async (_env, _repo, _path, ref) => ref === baseSha
      ? { ok: true, exists: false }
      : deletedFile ? { ok: true, exists: false } : { ok: true, exists: true, sha: headSha },
    codeGhApi: async (_env, _url, options) => {
      if (options && options.method === "DELETE") { deleted.push(options); return { ok: true }; }
      return { ok: true, data: { object: { sha: branchHeadSha } } };
    },
    codeMcpRequestId: async () => "mcp-" + "c".repeat(48),
    codeMcpCall: async (_env, _user, _repo, _id, _name, args) => {
      const inputs = args && args.target_inputs || {};
      if (inputs.operation !== "delete_file") return { ok: false, status: 501, msg: "unexpected review Relay operation" };
      deleted.push({ url: "https://api.github.com/repos/" + repo + "/contents/" + inputs.path, options: { method: "DELETE" } });
      deletedFile = true; branchHeadSha = "d".repeat(40);
      return { ok: true, text: JSON.stringify({ status: "completed", conclusion: "success", commit_sha: branchHeadSha }) };
    }
  });
  const result = await reject({ KV: makeKV() }, user, { repo, branch, path: "src/new.js", confirm_delete: true });
  assert.equal(result.ok, true);
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0].options.method, "DELETE");
  assert.match(deleted[0].url, /\/src\/new\.js$/);
});

test("WB-REVIEW-06: rejecting an unsafe path stops before reading or writing GitHub files", async () => {
  let calls = 0;
  const reject = loadFunction("codeWorkbenchBranchRejectFileUnlocked", {
    ...standardGuardDeps(),
    codeGetFile: async () => { calls++; return { ok: true }; },
    codeGhApi: async () => { calls++; return { ok: true }; }
  });
  const result = await reject({}, user, { repo, branch, path: "../.env" });
  assert.equal(result.ok, false);
  assert.equal(calls, 0);
});

test("WB-REVIEW-07: failure to delete a rejected new file is reported and is not audited as complete", async () => {
  const kv = makeKV({ [branchKey]: { branch, review_events: [] } });
  const reject = loadFunction("codeWorkbenchBranchRejectFileUnlocked", {
    ...standardGuardDeps(),
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch, baseCommit: baseSha }),
    codeWorkbenchBranchKey: () => branchKey,
    codeGhUrl: (_repo, filePath) => "https://api.github.com/repos/" + repo + "/contents/" + filePath,
    codeGetFile: async (_env, _repo, _path, ref) => ref === baseSha
      ? { ok: true, exists: false }
      : { ok: true, exists: true, sha: headSha },
    codeGhApi: async (_env, _url) => ({ ok: true, data: { object: { sha: headSha } } }),
    codeMcpRequestId: async () => "mcp-" + "c".repeat(48),
    codeMcpCall: async () => ({ ok: false, status: 403, msg: "denied" })
  });
  const result = await reject({ KV: kv }, user, { repo, branch, path: "src/new.js", confirm_delete: true });
  assert.equal(result.ok, false);
  assert.match(result.msg, /删除新增文件失败/);
  assert.equal((await kv.get(branchKey, "json")).review_events.length, 0);
});

function mergeHarness(options = {}) {
  const record = options.record || {
    task_id: "task-12345678", branch, baseBranch: "main", baseCommit: baseSha, project: "project", preview_url: ""
  };
  if (!record.task_id && options.taskRecord !== null) record.task_id = "task-12345678";
  const baseBranch = record.baseBranch || "main";
  const suppliedTaskRecord = options.taskRecord;
  const suppliedManifest = suppliedTaskRecord ? suppliedTaskRecord.task_manifest : {
    version: 1, objective: "merge test", base_ref: baseBranch,
    allowed_paths: ["src/app.js", "src/keep.js", "src/reject.js", "src/old.js", "src/new.js", "src/injected.js", "src/escape.js", "src/allowed.js"],
    expected_outputs: ["only task-owned files"], exit_checks: ["all changed paths remain in scope"]
  };
  const defaultTaskRecord = {
    owner_user: user, repo, task_id: record.task_id || "task-12345678", task_manifest: suppliedManifest,
    checkpoint: { version: 1, branch: record.branch || branch, base_ref: baseBranch, base_sha: baseSha,
      files: Object.fromEntries((suppliedManifest && suppliedManifest.allowed_paths || []).map(file => [file, { base_blob_sha: baseSha }])) },
    ...(suppliedTaskRecord || {})
  };
  const taskRecord = suppliedTaskRecord === null ? null : defaultTaskRecord;
  const kv = makeKV({ [branchKey]: record });
  const compareQueue = (options.compares || [[{ filename: "src/app.js" }]]).slice();
  const calls = { gh: [], rejects: [], merges: [], prCreates: [], deletes: [], history: [], taskRecords: [] };
  const state = { merged: false };
  const sharedDeps = {
    codeRepoOk: () => true,
    codePushGuard: (_env, _user, _repo, filePath) => options.guard && options.guard(filePath) || "",
    codeWorkbenchBranchKey: () => branchKey,
    codeTaskLoad: async () => taskRecord,
    codeVerifyRef: value => value || "main",
    codeTaskManifestAllowsPath: (manifest, target) => !!manifest && Array.isArray(manifest.allowed_paths) && manifest.allowed_paths.includes(target),
    codeGitRefUrl: (_repo, ref) => "ref:" + ref,
    codeGhApi: async (_env, url) => {
      calls.gh.push(url);
      if (url.includes("/compare/")) {
        const files = compareQueue.length ? compareQueue.shift() : [];
        return { ok: true, data: { base_commit: { sha: baseSha }, commits: [{ sha: headSha }], files } };
      }
      if (url.includes("/pulls/1")) return { ok: true, data: {
        state: state.merged ? "closed" : "open", merged: state.merged,
        head: { ref: record.branch || branch, sha: headSha }, base: { ref: "main" },
        merge_commit_sha: state.merged ? mergeSha : null,
        html_url: "https://github.com/tianxin1300/openmanus-gateway/pull/1"
      } };
      if (url === "ref:heads/" + baseBranch) return { ok: true, data: { object: { sha: options.currentBaseSha || baseSha } } };
      if (url === "ref:heads/" + (record.branch || branch)) return { ok: true, data: { object: { sha: headSha } } };
      return { ok: false, msg: "unexpected URL " + url };
    },
    codeWorkbenchBranchRejectFileUnlocked: async (_env, _user, body) => {
      calls.rejects.push(body);
      return options.rejectResult || { ok: true };
    },
    codeMcpRequestId: async () => "mcp-" + "c".repeat(48),
    codeMcpCall: async (_env, _user, _repo, _taskId, _name, args) => {
      const inputs = args && args.target_inputs || {};
      if (inputs.operation === "create_pr") {
        calls.prCreates.push(args);
        return { ok: true, status: 200, text: JSON.stringify({
          status: "completed", conclusion: "success", commit_sha: inputs.expected_head_sha || headSha,
          pr_number: 1, pr_url: "https://github.com/tianxin1300/openmanus-gateway/pull/1"
        }) };
      }
      if (inputs.operation === "merge_pr") {
        calls.merges.push(args);
        if (options.mergeResult) return options.mergeResult;
        state.merged = true;
        return { ok: true, status: 200, text: JSON.stringify({
          status: "completed", conclusion: "success", merged: true, commit_sha: mergeSha
        }) };
      }
      return { ok: false, status: 501, msg: "unexpected Workbench Relay operation" };
    },
    codeHistoryLoad: async () => [],
    codeHistorySave: async (_env, _user, rows) => { calls.history.push(rows); },
    codeTaskRecord: async (_env, _user, _repo, id, patch) => {
      calls.taskRecords.push({ id, patch });
      if (options.taskRecordResult === null && patch && patch.status === "committed") return null;
      if (typeof options.taskRecordResult === "function") return options.taskRecordResult(calls.taskRecords.length, id, patch);
      return { ...(taskRecord || {}), task_id: id, ...patch };
    },
    codeDeleteBranch: async (...args) => {
      calls.deletes.push(args);
      return options.deleteResult || { ok: true };
    },
    codeOwnerGuard: () => "",
    codeWorkbenchExecutionContext: () => ({ operation: "workbench.branch.approve_merge" }),
    codeWorkbenchExecutionEvidence: async (_env, _user, _repo, _taskId, _branch) => ({ ok: true, execution_sha: headSha, run_id: "8801" })
  };
  const mergeImpl = loadFunction("codeWorkbenchBranchMergeUnlocked", sharedDeps);
  const approveImpl = loadFunction("codeWorkbenchBranchApproveUnlocked", sharedDeps);
  const merge = (env, owner, body = {}) => mergeImpl(env, owner, {
    ...body,
    ...(options.omitTaskId || body.task_id != null || !record.task_id ? {} : { task_id: record.task_id })
  });
  const approve = async (env, owner, body = {}) => {
    const current = await kv.get(branchKey, "json");
    return approveImpl(env, owner, {
      ...body, repo, confirm_pr_merge: true,
      pr_number: current && current.pr_number || 1,
      expected_head_sha: current && current.pr_head_sha || headSha
    });
  };
  return { merge, approve, kv, calls, record, state };
}

test("WB-MERGE-TASK-01: legacy unbound branch cannot merge without a persisted task", async () => {
  const h = mergeHarness({ record: { branch, baseBranch: "workbench-candidate", baseCommit: baseSha }, taskRecord: null, omitTaskId: true });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.manifest_violation, true);
  assert.equal(h.calls.gh.length, 0);
  assert.equal(h.calls.merges.length, 0);
});

test("WB-MERGE-MANIFEST-01: AI task merge rejects files outside its locked manifest", async () => {
  const h = mergeHarness({
    record: { task_id: "task-12345678", branch, baseBranch: "workbench-candidate", baseCommit: baseSha },
    taskRecord: { execution_mode: "ai_code", task_manifest: { version: 1, objective: "only edit the approved file", base_ref: "workbench-candidate", allowed_paths: ["src/allowed.js"], expected_outputs: ["src/allowed.js updated"], exit_checks: ["diff stays within allowed paths"] } },
    compares: [[{ filename: "src/escape.js" }]]
  });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch, task_id: "task-12345678" });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.manifest_violation, true);
  assert.equal(h.calls.merges.length, 0);
});

test("WB-MERGE-MANIFEST-02: renamed paths must both remain inside the locked manifest", async () => {
  const h = mergeHarness({
    record: { task_id: "task-12345678", branch, baseBranch: "workbench-candidate", baseCommit: baseSha },
    taskRecord: { execution_mode: "ai_code", task_manifest: { version: 1, objective: "rename within scope", base_ref: "workbench-candidate", allowed_paths: ["src/new.js"], expected_outputs: ["src/new.js"], exit_checks: ["both rename paths stay within scope"] } },
    compares: [[{ filename: "src/new.js", previous_filename: "src/outside.js" }]]
  });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch, task_id: "task-12345678" });
  assert.equal(result.ok, false);
  assert.equal(result.manifest_violation, true);
  assert.equal(h.calls.merges.length, 0);
});

test("WB-MERGE-MANIFEST-03: a changed compare diff is rechecked after file rejection", async () => {
  const h = mergeHarness({
    record: { task_id: "task-12345678", branch, baseBranch: "workbench-candidate", baseCommit: baseSha },
    taskRecord: { execution_mode: "ai_code", task_manifest: { version: 1, objective: "keep only reviewed files", base_ref: "workbench-candidate", allowed_paths: ["src/keep.js", "src/reject.js"], expected_outputs: ["reviewed files only"], exit_checks: ["diff remains within scope"] } },
    compares: [
      [{ filename: "src/keep.js" }, { filename: "src/reject.js" }],
      [{ filename: "src/keep.js" }, { filename: "src/injected.js" }]
    ]
  });
  const result = await h.merge({ KV: h.kv }, user, {
    repo, branch, task_id: "task-12345678", accepted_paths: ["src/keep.js"], confirm_delete: true
  });
  assert.equal(result.ok, false);
  assert.equal(result.manifest_violation, true);
  assert.equal(h.calls.rejects.length, 1);
  assert.equal(h.calls.merges.length, 0);
});

test("WB-SAVE-MANIFEST-01: manual Workbench save rejects an out-of-scope path before reading or writing GitHub", async () => {
  let reads = 0, writes = 0;
  const save = loadFunction("codeWorkbenchBranchSaveFileUnlocked", {
    codeRepoOk: () => true,
    codePathOk: candidate => typeof candidate === "string" && !!candidate && !candidate.startsWith("/") && !candidate.split("/").some(part => !part || part === "." || part === ".."),
    codePushGuard: () => "",
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch, task_id: "task-12345678" }),
    codeTaskLoad: async () => ({ task_manifest: { version: 1, objective: "edit one file", base_ref: "workbench-candidate", allowed_paths: ["src/allowed.js"], expected_outputs: ["src/allowed.js"], exit_checks: ["scope"] } }),
    codeTaskManifestAllowsPath: (manifest, target) => !!manifest && Array.isArray(manifest.allowed_paths) && manifest.allowed_paths.includes(target),
    codeGetFile: async () => { reads++; return { ok: true, exists: true, sha: baseSha }; },
    codeUpdateFile: async () => { writes++; return { ok: true }; }
  });
  const result = await save({ KV: makeKV() }, user, {
    repo, branch, task_id: "task-12345678", path: "src/escape.js", content: "x", sha: baseSha
  });
  assert.equal(result.ok, false);
  assert.equal(result.manifest_violation, true);
  assert.equal(reads, 0);
  assert.equal(writes, 0);
});

test("WB-SAVE-MANIFEST-02: manual Workbench save fails closed when the durable task manifest is missing", async () => {
  let reads = 0, writes = 0;
  const save = loadFunction("codeWorkbenchBranchSaveFileUnlocked", {
    codeRepoOk: () => true,
    codePathOk: () => true,
    codePushGuard: () => "",
    codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, branch, task_id: "task-12345678" }),
    codeTaskLoad: async () => null,
    codeTaskManifestAllowsPath: () => false,
    codeGetFile: async () => { reads++; return { ok: true, exists: true, sha: baseSha }; },
    codeUpdateFile: async () => { writes++; return { ok: true }; }
  });
  const result = await save({ KV: makeKV() }, user, {
    repo, branch, task_id: "task-12345678", path: "src/allowed.js", content: "x", sha: baseSha
  });
  assert.equal(result.ok, false);
  assert.equal(result.manifest_violation, true);
  assert.equal(reads, 0);
  assert.equal(writes, 0);
});

test("WB-MERGE-MANIFEST-05: a manual Workbench task without a persisted manifest also fails closed", async () => {
  const h = mergeHarness({
    record: { task_id: "task-12345678", branch, baseBranch: "workbench-candidate", baseCommit: baseSha },
    taskRecord: { execution_mode: "manual" }
  });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch, task_id: "task-12345678" });
  assert.equal(result.ok, false);
  assert.equal(result.manifest_violation, true);
  assert.equal(h.calls.gh.length, 0);
  assert.equal(h.calls.merges.length, 0);
});

test("WB-MERGE-MANIFEST-04: an AI task without a persisted manifest fails closed", async () => {
  const h = mergeHarness({
    record: { task_id: "task-12345678", branch, baseBranch: "workbench-candidate", baseCommit: baseSha },
    taskRecord: { execution_mode: "ai_code" }
  });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch, task_id: "task-12345678" });
  assert.equal(result.ok, false);
  assert.equal(result.manifest_violation, true);
  assert.equal(h.calls.gh.length, 0);
  assert.equal(h.calls.merges.length, 0);
});

test("WB-MERGE-01: a base branch advanced after branch creation blocks merge", async () => {
  const h = mergeHarness({ currentBaseSha: "d".repeat(40) });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.equal(result.base_advanced, true);
  assert.equal(h.calls.merges.length, 0);
  assert.ok(h.kv.values.has(branchKey));
});

test("WB-MERGE-02: mixed file decisions create a PR containing only accepted files after rejected files are restored", async () => {
  const h = mergeHarness({
    compares: [
      [{ filename: "src/keep.js" }, { filename: "src/reject.js", previous_filename: "src/old.js" }],
      [{ filename: "src/keep.js" }]
    ]
  });
  const result = await h.merge({ KV: h.kv }, user, {
    repo, branch, accepted_paths: ["src/keep.js"], summary: "reviewed selection", confirm_delete: true
  });
  assert.equal(result.ok, true);
  assert.equal(result.awaiting_approval, true);
  assert.equal(result.pr_number, 1);
  assert.deepEqual(Array.from(result.files), ["src/keep.js"]);
  assert.equal(h.calls.rejects.length, 1);
  assert.equal(h.calls.rejects[0].path, "src/reject.js");
  assert.equal(h.calls.merges.length, 0, "PR creation must not merge main before owner approval");
  assert.equal(h.calls.history.length, 0);
});

test("WB-MERGE-03: one failed file rejection prevents the entire merge", async () => {
  const h = mergeHarness({
    compares: [[{ filename: "src/keep.js" }, { filename: "src/reject.js" }]],
    rejectResult: { ok: false, msg: "restore failed" }
  });
  const result = await h.merge({ KV: h.kv }, user, {
    repo, branch, accepted_paths: ["src/keep.js"], confirm_delete: true
  });
  assert.equal(result.ok, false);
  assert.match(result.msg, /拒绝文件/);
  assert.equal(h.calls.merges.length, 0);
  assert.ok(h.kv.values.has(branchKey));
});

test("WB-MERGE-04: protected files in the diff block the merge before any GitHub merge call", async () => {
  const h = mergeHarness({
    compares: [[{ filename: "config/.env.production" }]],
    guard: filePath => filePath.includes(".env") ? "protected" : ""
  });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, false);
  assert.match(result.msg, /不允许合并/);
  assert.equal(h.calls.merges.length, 0);
});

test("WB-MERGE-05: failed owner-approved PR merge retains the branch and reports conflict status", async () => {
  const h = mergeHarness({ mergeResult: { ok: false, status: 409, conflict: true, msg: "head changed" } });
  const created = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(created.awaiting_approval, true);
  const result = await h.approve({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, false);
  assert.equal(result.conflict, true);
  assert.equal(h.calls.deletes.length, 0);
  assert.ok(h.kv.values.has(branchKey));
  assert.equal(h.calls.merges.length, 1);
});

test("WB-MERGE-06: branch cleanup failure after an owner-approved PR merge records a retryable state", async () => {
  const h = mergeHarness({ deleteResult: { ok: false, status: 500, msg: "temporary GitHub failure" } });
  const created = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(created.awaiting_approval, true);
  const result = await h.approve({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, true);
  assert.equal(result.merged, true);
  assert.equal(result.cleanup_pending, true);
  assert.equal(result.branch_deleted, false);
  assert.equal(h.calls.history.length, 1);
  const retained = await h.kv.get(branchKey, "json");
  assert.equal(retained.status, "pr_merged_cleanup_pending");
  assert.equal(retained.pr_merge_commit_sha, mergeSha);
  assert.equal(h.calls.merges.length, 1);
});

test("WB-MERGE-07: retrying post-merge cleanup does not perform a second merge", async () => {
  const h = mergeHarness({ record: {
    branch, baseBranch: "workbench-candidate", baseCommit: baseSha, project: "project", status: "merged_cleanup_failed",
    commit_sha: mergeSha
  } });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, true);
  assert.equal(result.cleanup_retry, true);
  assert.equal(h.calls.merges.length, 0);
  assert.equal(h.calls.gh.length, 0);
  assert.equal(h.kv.values.has(branchKey), false);
});

test("WB-MERGE-08: a no-change branch is cleaned up without creating a merge commit", async () => {
  const h = mergeHarness({ compares: [[]] });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, true);
  assert.equal(result.no_changes, true);
  assert.equal(h.calls.merges.length, 0);
  assert.equal(h.calls.deletes.length, 1);
  assert.equal(h.kv.values.has(branchKey), false);
});

test("WB-DISCARD-01: a mismatched branch name cannot delete the currently recorded branch", async () => {
  let deletes = 0;
  const kv = makeKV({ [branchKey]: { branch, baseBranch: "workbench-candidate", project: "project" } });
  const discard = loadFunction("codeWorkbenchBranchDiscardUnlocked", {
    codeRepoOk: () => true,
    codePushGuard: () => "",
    codeWorkbenchBranchKey: () => branchKey,
    codeDeleteBranch: async () => { deletes++; return { ok: true }; }
  });
  const result = await discard({ KV: kv }, user, { repo, branch: "code/other", confirm_delete: true });
  assert.equal(result.ok, false);
  assert.equal(deletes, 0);
  assert.ok(kv.values.has(branchKey));
});

test("WB-DISCARD-02: GitHub branch deletion failure retains the local branch record", async () => {
  const kv = makeKV({ [branchKey]: { branch, baseBranch: "workbench-candidate", project: "project" } });
  const discard = loadFunction("codeWorkbenchBranchDiscardUnlocked", {
    codeRepoOk: () => true,
    codePushGuard: () => "",
    codeWorkbenchBranchKey: () => branchKey,
    codeDeleteBranch: async () => ({ ok: false, status: 502, msg: "network failure" })
  });
  const result = await discard({ KV: kv }, user, { repo, branch, confirm_delete: true });
  assert.equal(result.ok, false);
  assert.match(result.msg, /记录保留/);
  assert.ok(kv.values.has(branchKey));
});

test("WB-DISCARD-03: repeated discard with no branch record is idempotent", async () => {
  const kv = makeKV();
  const discard = loadFunction("codeWorkbenchBranchDiscardUnlocked", {
    codeRepoOk: () => true,
    codePushGuard: () => "",
    codeWorkbenchBranchKey: () => branchKey,
    codeDeleteBranch: async () => { throw new Error("must not delete"); }
  });
  const result = await discard({ KV: kv }, user, { repo, confirm_delete: true });
  assert.equal(result.ok, true);
  assert.equal(result.already_absent, true);
});

test("WB-DISCARD-04: audit failure after branch deletion preserves a recovery record", async () => {
  const kv = makeKV({ [branchKey]: { branch, baseBranch: "workbench-candidate", project: "project" } });
  const discard = loadFunction("codeWorkbenchBranchDiscardUnlocked", {
    codeRepoOk: () => true,
    codePushGuard: () => "",
    codeWorkbenchBranchKey: () => branchKey,
    codeDeleteBranch: async () => ({ ok: true }),
    codeHistoryLoad: async () => [],
    codeHistorySave: async () => { throw new Error("audit unavailable"); }
  });
  const result = await discard({ KV: kv }, user, { repo, branch, confirm_delete: true });
  assert.equal(result.ok, false);
  assert.equal(result.branch_deleted, true);
  assert.equal(result.audit_saved, false);
  assert.equal(result.recovery_record_saved, true);
  assert.equal((await kv.get(branchKey, "json")).status, "discard_history_failed");
});

function rollbackHarness(options = {}) {
  const baseBranch = options.item && options.item.baseBranch || 'workbench-candidate';
  const calls = { requests: [], treeBody: null, commitBody: null, refBody: null, history: [] };
  const item = options.item || {
    id: "history-1", repo, baseBranch, previous_sha: "old-commit", commit_sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    summary: "previous change", files: ["src/app.js"]
  };
  const rollback = loadFunction("codeRollbackUnlocked", {
    codeHistoryLoad: async () => [item],
    codeVerifyRef: value => value,
    codeRepoOk: () => true,
    codePushGuard: () => "",
    codeGitRefUrl: (_repo, ref) => "ref:" + ref,
    codeGitRefWriteUrl: (_repo, ref) => "write:" + ref,
    codePathOk: value => /^[A-Za-z0-9._/-]+$/.test(value) && !value.includes(".."),
    codeGhApi: async (_env, url, request = {}) => {
      calls.requests.push({ url, request });
      if (url === "ref:heads/" + baseBranch) return { ok: true, data: { object: { sha: "current-commit" } } };
      if (url.endsWith("/git/commits/current-commit")) return { ok: true, data: { tree: { sha: "current-tree" } } };
      if (url.endsWith("/git/commits/old-commit")) return { ok: true, data: { tree: { sha: "old-tree" } } };
      if (url.endsWith("/git/commits/" + "a".repeat(40))) return { ok: true, data: { tree: { sha: "applied-tree" } } };
      if (url.endsWith("/git/trees/current-tree?recursive=1")) return { ok: true, data: { truncated: false, tree: [
        { path: "src/app.js", type: "blob", mode: "100644", sha: "new-file" },
        { path: "keep.js", type: "blob", mode: "100644", sha: "keep-file" }
      ] } };
      if (url.endsWith("/git/trees/old-tree?recursive=1")) return { ok: true, data: { truncated: false, tree: [
        { path: "src/app.js", type: "blob", mode: "100644", sha: "old-file" },
        { path: "keep.js", type: "blob", mode: "100644", sha: "keep-old-file" }
      ] } };
      if (url.endsWith("/git/trees/applied-tree?recursive=1")) return { ok: true, data: { truncated: false, tree: [
        { path: "src/app.js", type: "blob", mode: "100644", sha: "new-file" },
        { path: "keep.js", type: "blob", mode: "100644", sha: "keep-old-file" }
      ] } };
      if (url.endsWith("/git/trees") && request.method === "POST") {
        calls.treeBody = JSON.parse(request.body);
        return { ok: true, data: { sha: "restored-tree" } };
      }
      if (url.endsWith("/git/commits") && request.method === "POST") {
        calls.commitBody = JSON.parse(request.body);
        return { ok: true, data: { sha: "rollback-commit" } };
      }
      if (url === "write:heads/" + baseBranch) {
        calls.refBody = JSON.parse(request.body);
        return options.refResult || { ok: true };
      }
      return { ok: false, msg: "unexpected URL " + url };
    },
    codeHistorySave: async (_env, _user, rows) => { calls.history.push(rows); }
  });
  return { rollback, calls, item };
}

test("WB-ROLLBACK-MAIN-DENY-01: direct main rollback is rejected before GitHub access", async () => {
  const h = rollbackHarness({ item: { id: "history-main", repo, baseBranch: "main", previous_sha: "old-commit", files: ["src/app.js"] } });
  const result = await h.rollback({}, user, { repo, id: "history-main" });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.direct_main_write_denied, true);
  assert.equal(h.calls.requests.length, 0, "main denial must precede all GitHub access");
});

test("WB-ROLLBACK-01: rollback refuses history without a verifiable changed-file list", async () => {
  const h = rollbackHarness({ item: { id: "history-2", repo, baseBranch: "workbench-candidate", previous_sha: "old-commit", files: [] } });
  const result = await h.rollback({}, user, { repo, id: "history-2" });
  assert.equal(result.ok, false);
  assert.match(result.msg, /没有可核验的文件清单/);
  assert.equal(h.calls.requests.length, 3);
  assert.equal(h.calls.treeBody, null);
});

test("WB-ROLLBACK-02: rollback creates a new commit on current HEAD and changes only recorded paths", async () => {
  const h = rollbackHarness();
  const result = await h.rollback({}, user, { repo, id: "history-1" });
  assert.equal(result.ok, true);
  assert.equal(h.calls.treeBody.base_tree, "current-tree");
  assert.deepEqual(Array.from(h.calls.treeBody.tree, entry => entry.path), ["src/app.js"]);
  assert.equal(h.calls.treeBody.tree[0].sha, "old-file");
  assert.deepEqual(Array.from(h.calls.commitBody.parents), ["current-commit"]);
  assert.equal(h.calls.refBody.sha, "rollback-commit");
  assert.equal(h.calls.refBody.force, false);
  assert.equal(h.calls.history.length, 1);
});

test("WB-ROLLBACK-03: concurrent base movement prevents ref update and history success", async () => {
  const h = rollbackHarness({ refResult: { ok: false, status: 409, msg: "non-fast-forward" } });
  const result = await h.rollback({}, user, { repo, id: "history-1" });
  assert.equal(result.ok, false);
  assert.match(result.msg, /分支未更新/);
  assert.equal(h.calls.history.length, 0);
});

function loadClaimDO() {
  const start = workerSource.indexOf("export class CodeClaimDO");
  const end = workerSource.indexOf("export class CodeRunnerDO", start);
  assert.ok(start >= 0 && end > start, "CodeClaimDO source exists");
  const source = workerSource.slice(start, end).replace(/^export /m, "");
  const sandbox = {
    CODE_PENDING_TTL_MS: 600000,
    codeDeleteBranch: async () => ({ ok: true }),
    codePendingView: value => value,
    Date, URL, Request, Response, console
  };
  vm.runInNewContext(source + "\nglobalThis.TestDO = CodeClaimDO;", sandbox);
  return sandbox.TestDO;
}

function createDOStorage() {
  const data = new Map();
  return {
    data,
    async get(key) { return clone(data.get(key)); },
    async put(key, value) { data.set(key, clone(value)); },
    async delete(key) { data.delete(key); },
    async setAlarm() {},
    async deleteAlarm() {},
    async transaction(callback) {
      const txn = {
        get: async key => clone(data.get(key)),
        put: async (key, value) => data.set(key, clone(value)),
        delete: async key => data.delete(key)
      };
      return callback(txn);
    }
  };
}

async function doRequest(instance, action, body) {
  const response = await instance.fetch(new Request("https://claim/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  }));
  return { status: response.status, body: await response.json() };
}

test("WB-LOCK-01: a second lock request for the same project is rejected while the first is active", async () => {
  const DO = loadClaimDO();
  const storage = createDOStorage();
  const instance = new DO({ storage }, {});
  const first = await doRequest(instance, "branch-lock", { lock_id: "repo:project", token: "first", operation: "save" });
  const second = await doRequest(instance, "branch-lock", { lock_id: "repo:project", token: "second", operation: "merge" });
  assert.equal(first.body.ok, true);
  assert.equal(second.status, 409);
  assert.equal(second.body.busy, true);
});

test("WB-LOCK-02: an expired or foreign lock token cannot unlock the active operation", async () => {
  const DO = loadClaimDO();
  const storage = createDOStorage();
  const instance = new DO({ storage }, {});
  await doRequest(instance, "branch-lock", { lock_id: "repo:project", token: "owner-token" });
  const wrong = await doRequest(instance, "branch-unlock", { lock_id: "repo:project", token: "other-token" });
  assert.equal(wrong.status, 409);
  assert.equal(wrong.body.stale, true);
  const right = await doRequest(instance, "branch-unlock", { lock_id: "repo:project", token: "owner-token" });
  assert.equal(right.body.released, true);
});

test("WB-LOCK-03: an expired project lock can be safely acquired by a later operation", async () => {
  const DO = loadClaimDO();
  const storage = createDOStorage();
  const instance = new DO({ storage }, {});
  await doRequest(instance, "branch-lock", { lock_id: "repo:project", token: "old-token" });
  const locks = await storage.get("workbench_locks");
  locks["repo:project"].expires_at = Date.now() - 1;
  await storage.put("workbench_locks", locks);
  const next = await doRequest(instance, "branch-lock", { lock_id: "repo:project", token: "new-token" });
  assert.equal(next.body.ok, true);
  assert.equal(next.body.acquired, true);
});

test("WB-PREVIEW-01: an unsupported repository receives no fabricated Pages preview URL", () => {
  const preview = loadFunction("codeTempPreview");
  assert.equal(preview(branch, "owner/other-project"), "");
});

test("WB-PREVIEW-02: Pages preview failure clears the URL and preserves an explicit failed state", async () => {
  const refresh = loadFunction("codeWorkbenchPagesPreviewRefresh", {
    codeGhApi: async () => ({ ok: true, data: { workflow_runs: [{
      id: 123, html_url: "https://github.com/owner/project/actions/runs/123",
      status: "completed", conclusion: "failure", name: "preview-request"
    }] } }),
    codeTempPreview: () => "https://preview-code-preview.zhineng-et5.pages.dev",
    Date
  });
  const record = {
    repo: "tianxin1300/openmanus-gateway", branch, preview_mode: "pages",
    preview_request_id: "preview-request", preview_url: "https://stale.example"
  };
  const result = await refresh({}, record);
  assert.equal(result.ok, true);
  assert.equal(record.preview_status, "failed");
  assert.equal(record.preview_url, "");
  assert.match(record.preview_error, /workflow 失败/);
});

test("WB-PREVIEW-03: Pages preview success accepts only the authenticated same-origin host", async () => {
  const refresh = loadFunction("codeWorkbenchPagesPreviewRefresh", {
    codeGhApi: async () => ({ ok: true, data: { workflow_runs: [{
      id: 124, html_url: "https://github.com/owner/project/actions/runs/124",
      status: "completed", conclusion: "success", name: "preview-request"
    }] } }),
    codeTempPreview: () => "https://zhineng-et5.pages.dev",
    Date
  });
  const record = {
    repo: "tianxin1300/openmanus-gateway", branch, preview_mode: "pages",
    preview_request_id: "preview-request", preview_url: ""
  };
  const result = await refresh({}, record);
  assert.equal(result.ok, true);
  assert.equal(record.preview_status, "ready");
  assert.equal(record.preview_url, "https://zhineng-et5.pages.dev");
});

test("WB-PREVIEW-04: malformed preview hosts are rejected even when the workflow reports success", async () => {
  const refresh = loadFunction("codeWorkbenchPagesPreviewRefresh", {
    codeGhApi: async () => ({ ok: true, data: { workflow_runs: [{
      id: 125, status: "completed", conclusion: "success", name: "preview-request"
    }] } }),
    codeTempPreview: () => "https://attacker.example",
    Date
  });
  const record = {
    repo: "tianxin1300/openmanus-gateway", branch, preview_mode: "pages",
    preview_request_id: "preview-request", preview_url: ""
  };
  const result = await refresh({}, record);
  assert.equal(result.ok, true);
  assert.equal(record.preview_status, "failed");
  assert.equal(record.preview_url, "");
  assert.match(record.preview_error, /地址不合法/);
});


test("WB-MERGE-09: task commit-state persistence failure after owner-approved PR merge keeps a retryable recovery record", async () => {
  const h = mergeHarness({ taskRecordResult: null });
  const created = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(created.awaiting_approval, true);
  const result = await h.approve({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, false);
  assert.equal(result.status, 503);
  assert.equal(result.merged, true);
  assert.equal(result.branch_deleted, true);
  assert.equal(result.task_state_saved, false);
  assert.equal(h.calls.merges.length, 1, "the owner-approved PR merge happened exactly once");
  assert.equal(h.calls.deletes.length, 1, "the temporary GitHub branch was deleted");
  const retained = await h.kv.get(branchKey, "json");
  assert.equal(retained.status, "pr_merged_task_record_failed");
  assert.equal(retained.pr_merge_commit_sha, mergeSha);
  assert.equal(h.kv.values.has(branchKey), true, "the local recovery record must remain until task state is reconciled");
});

test("WB-MERGE-10: retrying merged task-state persistence does not merge a second time", async () => {
  const h = mergeHarness({ record: {
    task_id: "task-12345678", branch, baseBranch: "main", baseCommit: baseSha, project: "project",
    status: "merged_task_record_failed", commit_sha: mergeSha
  } });
  const result = await h.merge({ KV: h.kv }, user, { repo, branch });
  assert.equal(result.ok, true);
  assert.equal(result.cleanup_retry, true);
  assert.equal(result.task_state_saved, true);
  assert.equal(h.calls.merges.length, 0, 'recovery must never repeat the already completed GitHub merge');
  assert.equal(h.calls.gh.length, 0, 'recovery uses persisted merge evidence and must not re-read or re-merge GitHub');
  assert.equal(h.calls.taskRecords.length, 1);
  assert.equal(h.kv.values.has(branchKey), false, 'recovery record is removed only after task state is saved');
});

test("MCP idempotency replays terminal results and never dispatches the same request twice", () => {
  const replay = loadFunction("codeMcpClaimReplay");
  const requestId = "mcp-review-idempotency-0001";
  const completed = replay({
    ok: true, duplicate: true,
    runner: { request_id: requestId, status: "completed", text: "Update committed: " + "a".repeat(40) }
  }, requestId);
  assert.equal(completed.ok, true);
  assert.equal(completed.status, 200);
  assert.equal(completed.replayed, true);
  assert.match(completed.text, /^Update committed:/);

  const failed = replay({
    ok: true, duplicate: true,
    runner: { request_id: requestId, status: "failed", error: "relay failed" }
  }, requestId);
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 502);
  assert.equal(failed.replayed, true);
  assert.equal(failed.msg, "relay failed");

  const running = replay({ ok: true, duplicate: true, dispatching: true }, requestId);
  assert.equal(running.ok, true);
  assert.equal(running.status, 202);
  assert.equal(running.pending, true);
  assert.equal(running.replayed, true);
});

test("MCP request ID arguments are canonical across object key ordering", () => {
  const canonical = loadFunction("codeMcpCanonicalJson");
  const first = { repo: "tianxin1300/openmanus-gateway", target_inputs: { request_id: "same", ref: "code/test" } };
  const reordered = { target_inputs: { ref: "code/test", request_id: "same" }, repo: "tianxin1300/openmanus-gateway" };
  assert.equal(canonical(first), canonical(reordered));
  assert.notEqual(canonical(first), canonical({ ...first, repo: "another/repo" }));
});

