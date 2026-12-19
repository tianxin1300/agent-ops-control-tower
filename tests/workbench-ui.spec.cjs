const { test, expect } = require("@playwright/test");
const { createHash } = require("node:crypto");

const REPO = "tianxin1300/openmanus-gateway";
const BRANCH = "code/playwright-ui-fixture";
const TASK_ID = "task-playwright-ui-fixture-20261219";
const TASK_OBJECTIVE = "Workbench UI regression fixture: verify branch-scoped file review, save, verification, merge and discard controls. This fixture targets no repository files.";
const MCP_URL = "https://my-github-mcp.tianxinyuan881.workers.dev/mcp";

function fixtures() {
  return {
    active: false,
    taskId: TASK_ID,
    branchCreatePayload: null,
    changes: [
      { path: "frontend/studio.js", status: "modified", additions: 3, deletions: 1, patch: "@@ -1 +1 @@\n-old\n+new" },
      { path: "README.md", status: "modified", additions: 2, deletions: 0, patch: "@@ -1 +1 @@\n-old\n+new" }
    ],
    rejectFailuresRemaining: 0,
    mergeFailure: false,
    mergePartialFailure: "",
    mergeCalls: 0,
    actualGitHubMergeCount: 0,
    branchStatus: "active",
    discardFailure: false,
    discardAuditFailuresRemaining: 0,
    discardRecovery: false,
    discardCalls: 0,
    history: [],
    rejected: [],
    rejectedPayloads: [],
    rejectAttempts: [],
    mergePayload: null,
    discardPayload: null,
    rollbackPayload: null,
    createCount: 0,
    fileContents: {
      "frontend/index.html": "<!doctype html><html><head><title>Workbench fixture</title></head><body>Initial editor content</body></html>",
      "frontend/studio.js": "/* studio fixture */\nconsole.log('initial');\n",
      "README.md": "# 聚合体\n\n原始说明。\n"
    },
    fileSha: "fixture-blob-sha",
    savePayload: null,
    verifyStartCount: 0,
    verifyPayload: null,
    operationOrder: [],
    completionPayload: null,
    completionCount: 0,
    completionDelay: 0,
    preferences: { personal_style: "先给结论、少改无关文件", project_style: "沿用现有模块结构" },
    preferenceSavePayload: null,
    projectContext: { path: "PROJECT_CONTEXT.md", repo: REPO, content: "# 聚合体\n原项目说明。" },
    projectContextSavePayload: null,
    projectContextClearCount: 0,
    memories: [
      { id: "memory-1", repo: REPO, action: "项目约束", text: "保留现有模块结构", at: "2026-12-01T10:00:00Z" },
      { id: "memory-2", repo: REPO, action: "项目事实", text: "移动端优先", at: "2026-12-01T11:00:00Z" }
    ],
    memorySavePayload: null,
    memoryDeletePayload: null,
    memoryClearCount: 0,
    loginCount: 0,
    githubStatusCalls: 0
  };
}

async function installApiFixtures(page, state) {
  await page.route("**/api/login**", async route => {
    state.loginCount++;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, token: "playwright-ui-token" }) });
  });
  await page.route("**/api/history**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, history: [] }) }));
  // Settings also loads these authenticated endpoints. The UI fixture uses a
  // synthetic login token, so keep them inside the fixture instead of letting
  // the real Worker return 401 and re-open the login dialog mid-test.
  await page.route("**/api/automation-token**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, exists: false })
  }));
  await page.route("**/api/location**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, enabled: false })
  }));

  await page.route("**/api/feishu/bind/start", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, code: "fixture-bind-code" })
  }));
  await page.route("**/api/feishu/bind", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, bound: false, open_id_suffix: "" })
  }));
  await page.route("**/api/connectors**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, connectors: [], groups: [] })
  }));
  await page.route("**/api/feishu/bind", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, bound: false })
  }));

  await page.route("**/api/github/app/status", async route => {
    state.githubStatusCalls++;
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({
        ok: true, connected: true, account: { login: "playwright-user", id: "123" },
        repositories: [{ id: "repo-1", full_name: REPO, owner: "tianxin1300", name: "openmanus-gateway", default_branch: "main", selected: true }],
        selected_repository_ids: ["repo-1"]
      })
    });
  });

  await page.route("**/api/code/**", async route => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    const body = (method === "POST" || method === "PUT" || method === "DELETE") ? (req.postDataJSON() || {}) : {};
    const json = (data, status = 200) => route.fulfill({
      status,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(data)
    });

    if (path === "/api/code/both" && method === "GET") {
      return json({ ok: true, state: "idle", runs: [] });
    }
    if (path === "/api/code/runs" && method === "GET") {
      return json({ ok: true, runs: [] });
    }
    if (path === "/api/code/projects" && method === "GET") {
      return json({ ok: true, source: "CODE_REPOS", projects: [{ repo: REPO, owner: "tianxin1300", name: "openmanus-gateway", label: "聚合体" }] });
    }
    if (path === "/api/code/project-context" && method === "GET") {
      return state.projectContext
        ? json({ ok: true, context: state.projectContext })
        : json({ ok: false, msg: "not found" }, 404);
    }
    if (path === "/api/code/project-context" && method === "PUT") {
      state.projectContextSavePayload = body;
      state.projectContext = { path: "PROJECT_CONTEXT.md", repo: body.repo, content: body.content };
      return json({ ok: true, context: state.projectContext });
    }
    if (path === "/api/code/project-context" && method === "DELETE") {
      state.projectContextClearCount++;
      state.projectContext = null;
      return json({ ok: true, cleared: true });
    }
    if (path === "/api/code/memory" && method === "GET") {
      return json({ ok: true, memories: state.memories });
    }
    if (path === "/api/code/memory" && method === "POST") {
      state.memorySavePayload = body;
      state.memories.unshift({ id: "memory-new", repo: body.repo, action: "用户记忆", text: body.text });
      return json({ ok: true, memories: state.memories });
    }
    if (path === "/api/code/memory" && method === "PUT") {
      state.memorySavePayload = body;
      state.memories = state.memories.map(item => item.id === body.id ? { ...item, text: body.text } : item);
      return json({ ok: true, memories: state.memories });
    }
    if (path === "/api/code/memory" && method === "DELETE") {
      if (body.clear) {
        state.memoryClearCount++;
        state.memories = [];
      } else {
        state.memoryDeletePayload = body;
        state.memories = state.memories.filter(item => item.id !== body.id);
      }
      return json({ ok: true, memories: state.memories, cleared: !!body.clear });
    }
    if (path === "/api/code/preferences" && method === "GET") {
      return json({ ok: true, preferences: state.preferences });
    }
    if (path === "/api/code/preferences" && method === "PUT") {
      state.preferenceSavePayload = body;
      state.preferences = body.preferences;
      return json({ ok: true, preferences: state.preferences });
    }
    if (path === "/api/code/file" && method === "GET") {
      const filePath = url.searchParams.get("path") || "";
      return json({ ok: true, exists: true, repo: REPO, path: filePath, ref: url.searchParams.get("ref") || "main", sha: state.fileSha, content: state.fileContents[filePath] || "# Fixture file\n" });
    }
    if (path === "/api/code/complete" && method === "POST") {
      state.completionPayload = body;
      state.completionCount++;
      if (state.completionDelay) await new Promise(resolve => setTimeout(resolve, state.completionDelay));
      return json({ ok: true, suggestion: "// AI completion suggestion\\nconst completed = true;", model: "fixture-model" });
    }
    if (path.endsWith("/branch/save-file") && method === "POST") {
      state.operationOrder.push("save");
      state.savePayload = body;
      state.fileContents[body.path] = body.content;
      state.fileSha = "fixture-saved-blob-sha";
      state.changes = [{
        path: body.path,
        status: "modified",
        additions: 1,
        deletions: 0,
        patch: "@@ -1 +1 @@\\n+Saved temp-branch content:\\n+" + body.content
      }];
      return json({ ok: true, sha: state.fileSha, audit_saved: true });
    }
    if (path === "/api/code/verify" && method === "POST") {
      state.operationOrder.push("verify");
      state.verifyStartCount++;
      state.verifyPayload = body;
      return json({ ok: true, state: "queued", status: "queued", request_id: "verify-workbench-fixture", ref: body.ref, runs: [] });
    }
    if (path === "/api/code/verify" && method === "GET") {
      return json({ ok: true, state: "success", status: "completed", conclusion: "success", request_id: "verify-workbench-fixture", runs: [{ kind: "verify", status: "completed", conclusion: "success", run_id: 424242, run_url: "https://github.com/" + REPO + "/actions/runs/424242" }], error_lines: [] });
    }

    if (path.endsWith("/repos") && method === "GET") {
      return json({ ok: true, source: "CODE_REPOS", items: [{ full_name: REPO, owner: "tianxin1300", repo: "openmanus-gateway", label: "openmanus-gateway" }] });
    }
    if (path.endsWith("/branch/current")) {
      return json(state.active || state.discardRecovery
        ? { ok: true, active: true, repo: REPO, branch: state.previewBranch || BRANCH, baseBranch: "main", baseCommit: "base-sha", project: "openmanus-gateway", task_id: state.taskId, status: state.discardRecovery ? "discard_history_failed" : state.branchStatus, discard_recovery: state.discardRecovery, branch_deleted: state.discardRecovery }
        : { ok: true, active: false });
    }
    if (path.endsWith("/branch/create") && method === "POST") {
      state.active = true;
      state.createCount++;
      state.branchCreatePayload = body;
      state.taskId = body.task_id;
      return json({ ok: true, active: true, repo: REPO, branch: BRANCH, baseBranch: "main", baseCommit: "base-sha", project: "openmanus-gateway", task_id: body.task_id });
    }
    if (path.endsWith("/tree")) {
      return json(state.previewTree || {
        ok: true,
        ref: url.searchParams.get("ref") || "main",
        commit_sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        files: ["frontend/index.html", "frontend/studio.js", "frontend/visual-system.css", "README.md"],
        file_shas: {
          "frontend/index.html": state.fileSha,
          "frontend/studio.js": "cccccccccccccccccccccccccccccccccccccccc",
          "frontend/visual-system.css": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        }
      });
    }
    if (path.endsWith("/branch/diff")) {
      return json({ ok: true, files: state.changes });
    }
    if (path.endsWith("/branch/reject-file") && method === "POST") {
      state.rejectAttempts.push(body);
      if (state.rejectFailuresRemaining > 0) {
        state.rejectFailuresRemaining--;
        if (body.previous_path) state.renameSourceRestored = true;
        return json({ ok: false, msg: "simulated destination deletion failure after source restoration" }, 500);
      }
      if (body.previous_path) state.renameDestinationDeleted = true;
      state.rejected.push(body.path);
      state.rejectedPayloads.push(body);
      state.changes = state.changes.filter(file => file.path !== body.path);
      return json({ ok: true, rejected: body.path });
    }
    if (path.endsWith("/history")) {
      return json({ ok: true, history: state.history });
    }
    if (path.endsWith("/branch/merge") && method === "POST") {
      state.mergePayload = body;
      state.mergeCalls++;
      if (state.mergeFailure) {
        return json({ ok: false, msg: "main advanced during review", conflict: true, files: ["README.md"] }, 409);
      }
      if (state.mergePartialFailure && state.mergeCalls === 1) {
        state.actualGitHubMergeCount++;
        state.branchStatus = state.mergePartialFailure;
        return json({
          ok: false,
          merged: true,
          branch_deleted: false,
          history_saved: state.mergePartialFailure !== "merged_history_failed",
          msg: state.mergePartialFailure === "merged_history_failed"
            ? "GitHub 已合并，但历史记录保存失败；临时分支已保留"
            : "已合并到 main，但删除临时分支失败"
        }, 400);
      }
      state.active = false;
      if (!state.mergePartialFailure) state.actualGitHubMergeCount++;
      state.history.unshift({
        id: "history-after-push",
        repo: REPO,
        commit_sha: "a".repeat(40),
        at: "2026-11-27T12:00:00Z",
        summary: "Playwright UI push",
        files: body.accepted_paths || []
      });
      return json({ ok: true, merged: true, branch_deleted: true, reply: "已合并到 main" });
    }
    if (path.endsWith("/branch/discard") && method === "POST") {
      state.discardPayload = body;
      state.discardCalls++;
      if (state.discardFailure) {
        return json({ ok: false, msg: "simulated branch deletion failure" }, 503);
      }
      if (state.discardAuditFailuresRemaining > 0) {
        state.discardAuditFailuresRemaining--;
        state.active = false;
        state.discardRecovery = true;
        return json({ ok: false, discarded: true, branch_deleted: true, audit_saved: false, recovery_record_saved: true, msg: "临时分支已删除，但操作者审计记录写入失败" }, 400);
      }
      state.active = false;
      state.discardRecovery = false;
      state.history.unshift({ id: "workbench-discard-" + BRANCH, kind: "workbench_discard", action: "discard", actor: "playwright-user", repo: REPO, branch: BRANCH, at: "2026-11-27T14:00:00Z" });
      return json({ ok: true, main_untouched: true, audit_saved: true, reply: "临时分支已删除，main 未改变。" });
    }
    if (path.endsWith("/rollback") && method === "POST") {
      state.rollbackPayload = body;
      state.active = false;
      return json({ ok: true, reply: "回滚提交已创建" });
    }
    return json({ ok: false, msg: "Unexpected Playwright API request: " + method + " " + path });
  });

  await page.route(MCP_URL, async route => {
    const req = route.request();
    if (req.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type, authorization, mcp-session-id"
      }});
    }
    const rpc = req.postDataJSON() || {};
    let result = {};
    if (rpc.method === "tools/list") {
      result = { tools: [{
        name: "get_file",
        inputSchema: { type: "object", properties: {
          owner: { type: "string" }, repo: { type: "string" },
          path: { type: "string" }, branch: { type: "string" }
        }}
      }]};
    } else if (rpc.method === "tools/call") {
      result = { content: [{ type: "text", text: JSON.stringify({
        content: "<!doctype html><html><body>Playwright preview fixture</body></html>",
        sha: "fixture-blob-sha"
      })}]};
    }
    if (!rpc.id) return route.fulfill({ status: 202, body: "" });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*", "mcp-session-id": "playwright-session" },
      body: JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result })
    });
  });
}

async function openWorkbench(page, expectedBranchText = "code/") {
  // Branch creation now requires the original chat task identity and objective.
  // Seed a real-shaped user message before the app reads its persisted chats;
  // never rely on editor FILE or an implicit placeholder task ID.
  await page.addInitScript(({ taskId, objective }) => {
    localStorage.setItem("openmanus_chats_v2", JSON.stringify([{
      id: "playwright-workbench-ui-fixture",
      title: "Workbench UI regression fixture",
      msgs: [{ at: 1766102400000, role: "user", task_id: taskId, text: objective }]
    }]));
  }, { taskId: TASK_ID, objective: TASK_OBJECTIVE });
  // The L4 job serves the repository's own Gateway + frontend locally.
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#wb-open")).toBeAttached();
  // Auth is intentionally stubbed in this isolated UI harness; keep the real workbench UI unobstructed.
  await page.addStyleTag({ content: "#auth-mask { display: none !important; }" });
  await page.evaluate(() => {
    const mask = document.getElementById("auth-mask");
    if (mask) mask.classList.add("hidden");
    document.body.classList.remove("auth-locked");
  });
  await expect(page.locator("#wb-open")).toBeAttached();
  await expect(page.locator("#auth-mask")).toBeHidden();
  await page.locator("#wb-open").click();
  await expect(page.locator("#wb")).toBeVisible();
  await page.locator('#wb-studio-tabs [data-wbpanel="code"]').click();
  await expect(page.locator('#wb-studio-tabs [data-wbpanel="code"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator("#wb-branch")).toContainText(expectedBranchText);
}

test.beforeEach(async ({ page }, testInfo) => {
  // The profile-preferences test exercises the real login flow with a fixture
  // token; other workbench tests start with a pre-authenticated fixture token.
  if (!testInfo.title.startsWith("profile settings")) {
    await page.addInitScript(() => localStorage.setItem("openmanus_token", "playwright-ui-token"));
  }
  if (!testInfo.title.startsWith("profile settings edit personal preferences and project style")
      && !testInfo.title.startsWith("mobile file search filters paths")
      && !testInfo.title.startsWith("mobile run verification stops when saving is cancelled")) {
    page.on("dialog", dialog => dialog.accept());
  }
});

test("file review, reject one file, accept another, and push only accepted paths", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  await openWorkbench(page);

  const rejectedRow = page.locator(".wb-change-row").filter({ hasText: "frontend/studio.js" });
  await expect(rejectedRow).toBeVisible();
  await rejectedRow.getByRole("button", { name: "拒绝" }).click();
  await expect.poll(() => state.rejected).toEqual(["frontend/studio.js"]);
  await expect(page.locator(".wb-change-row").filter({ hasText: "frontend/studio.js" })).toHaveCount(0);

  const acceptedRow = page.locator(".wb-change-row").filter({ hasText: "README.md" });
  await acceptedRow.getByRole("button", { name: "接受" }).click();
  await expect(acceptedRow.getByRole("button", { name: "已接受" })).toBeVisible();

  await page.locator("#wb-push").click();
  await expect.poll(() => state.mergePayload).not.toBeNull();
  expect(state.mergePayload.accepted_paths).toEqual(["README.md"]);
  await expect(page.locator("#wb-branch")).toContainText("无活动临时分支");
  await expect(page.locator("#wb-version-list")).toContainText("Playwright UI push");
});

test("rejecting a renamed file sends the previous filename so the source path can be restored", async ({ page }) => {
  const state = fixtures();
  state.changes = [{
    path: "new-name.js",
    previous_path: "old-name.js",
    status: "renamed",
    additions: 1,
    deletions: 1,
    patch: "@@ rename"
  }];
  await installApiFixtures(page, state);
  await openWorkbench(page);

  const row = page.locator(".wb-change-row").filter({ hasText: "new-name.js" });
  await row.getByRole("button", { name: "拒绝" }).click();
  await expect.poll(() => state.rejectedPayloads.length).toBe(1);
  expect(state.rejectedPayloads[0]).toMatchObject({
    path: "new-name.js",
    previous_path: "old-name.js",
    branch: BRANCH
  });
  await expect(row).toHaveCount(0);
});

test("failed renamed-file rejection keeps the row retryable after restoring its source path", async ({ page }) => {
  const state = fixtures();
  state.rejectFailuresRemaining = 1;
  state.changes = [{
    path: "new-name.js",
    previous_path: "old-name.js",
    status: "renamed",
    additions: 1,
    deletions: 1,
    patch: "@@ rename"
  }];
  await installApiFixtures(page, state);
  await openWorkbench(page);

  const row = page.locator(".wb-change-row").filter({ hasText: "new-name.js" });
  const reject = row.getByRole("button", { name: "拒绝" });
  await reject.click();

  await expect.poll(() => state.rejectAttempts.length).toBe(1);
  expect(state.rejectAttempts[0]).toMatchObject({
    path: "new-name.js",
    previous_path: "old-name.js",
    branch: BRANCH
  });
  expect(state.renameSourceRestored).toBe(true);
  expect(state.renameDestinationDeleted).toBeUndefined();
  await expect(row).toBeVisible();
  await expect(reject).toBeEnabled();

  await reject.click();
  await expect.poll(() => state.rejectAttempts.length).toBe(2);
  expect(state.rejectAttempts[1]).toMatchObject({
    path: "new-name.js",
    previous_path: "old-name.js",
    branch: BRANCH
  });
  await expect.poll(() => state.renameDestinationDeleted).toBe(true);
  await expect(row).toHaveCount(0);
});

test("mobile workbench opens the dedicated full-screen Runner terminal from the code page toolbar, never the chat composer", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  await page.route("**/api/code/mcp/status**", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ ok: true, found: false })
  }));
  await openWorkbench(page);
  // openWorkbench selects the code panel; the toolbar terminal entry belongs here.
  await expect(page.locator("#wb-terminal-open")).toBeVisible();
  await page.evaluate(() => { window.__omActiveTaskId = "task-fixture-12345678"; });

  await expect(page.locator("#wb-terminal-command-form")).toHaveCount(0);
  await expect(page.locator("#wb-terminal-tab")).toHaveCount(0);
  await expect(page.locator("#wb-terminal-shortcuts")).toHaveCount(0);
  await expect(page.locator("#wb-open-logs")).toHaveCount(0);
  await expect(page.locator("#wb-logs-dialog")).toHaveCount(0);
  await expect(page.locator("#composer-terminal-open")).toHaveCount(0);
  await expect(page.locator("#runner-terminal-page")).toHaveCount(1);
  await expect(page.locator("#wb-terminal")).toHaveCount(1);
  await expect(page.locator("#runner-terminal-toolbar")).toHaveCount(1);
  await expect(page.locator("#runner-terminal-stop")).toBeDisabled();
  await expect(page.locator("#wb-terminal-output")).toBeEmpty();

  const fitsViewport = async () => page.evaluate(() => {
    const terminal = document.querySelector("#runner-terminal-page");
    const rect = terminal.getBoundingClientRect();
    const viewport = window.visualViewport;
    const height = Math.max(240, viewport ? viewport.height : window.innerHeight);
    const top = Math.max(0, viewport ? viewport.offsetTop : 0);
    return {
      all: !terminal.hidden
        && Math.abs(rect.top - top) <= 2
        && Math.abs(rect.height - height) <= 2
        && rect.width >= window.innerWidth - 2
        && rect.bottom <= top + height + 2,
      terminalHeight: rect.height,
      visualHeight: height,
      terminalWidth: rect.width,
      viewportWidth: window.innerWidth
    };
  });

  await page.locator('#wb-studio-tabs [data-wbpanel="chat"]').click();
  await expect(page.locator("#wb-terminal-open")).toBeHidden();
  await expect(page.locator("#composer-terminal-open")).toHaveCount(0);
  await page.locator('#wb-studio-tabs [data-wbpanel="code"]').click();
  await expect(page.locator("#wb-terminal-open")).toBeVisible();
  await page.locator("#wb-terminal-open").click();
  await expect(page.locator("#runner-terminal-page")).toBeVisible();
  await expect(page.locator("#runner-terminal-task-id")).toHaveText("task-fixture-12345678");
  await expect(page.locator("#runner-terminal-run-id")).toContainText("等待 Target Run");
  await expect.poll(fitsViewport).toMatchObject({ all: true });
  await page.setViewportSize({ width: 390, height: 360 });
  await expect.poll(fitsViewport).toMatchObject({ all: true });
  await page.setViewportSize({ width: 390, height: 640 });
  await expect.poll(fitsViewport).toMatchObject({ all: true });
  await page.locator("#runner-terminal-back").click();
  await expect(page.locator("#runner-terminal-page")).toBeHidden();
});
test("merged history recovery remains retryable after reload without a second GitHub merge", async ({ page }) => {
  const state = fixtures();
  state.mergePartialFailure = "merged_history_failed";
  await installApiFixtures(page, state);
  await openWorkbench(page);

  const acceptedRow = page.locator(".wb-change-row").filter({ hasText: "README.md" });
  await acceptedRow.getByRole("button", { name: "接受" }).click();
  await page.locator("#wb-push").click();
  await expect.poll(() => state.mergeCalls).toBe(1);
  await expect(page.getByText("已合并到 main，恢复处理待完成")).toBeVisible();
  await expect(page.locator("#wb-branch")).toContainText("code/");
  expect(state.actualGitHubMergeCount).toBe(1);

  await page.reload({ waitUntil: "domcontentloaded" });
  await openWorkbench(page);
  await expect(page.locator("#wb-branch")).toContainText("code/");
  await page.locator("#wb-push").click();
  await expect.poll(() => state.mergeCalls).toBe(2);
  await expect(page.locator("#wb-branch")).toContainText("无活动临时分支");
  expect(state.actualGitHubMergeCount).toBe(1);
});

test("failed file rejection keeps the diff visible and allows a successful retry", async ({ page }) => {
  const state = fixtures();
  state.rejectFailuresRemaining = 1;
  await installApiFixtures(page, state);
  await openWorkbench(page);

  const row = page.locator(".wb-change-row").filter({ hasText: "frontend/studio.js" });
  const reject = row.getByRole("button", { name: "拒绝" });
  await reject.click();
  await expect(row).toBeVisible();
  await expect(reject).toBeEnabled();
  expect(state.rejected).toEqual([]);

  await reject.click();
  await expect.poll(() => state.rejected).toEqual(["frontend/studio.js"]);
  await expect(row).toHaveCount(0);
  await expect(page.locator("#wb-branch")).toContainText("code/");
});

test("merge conflict keeps the temporary branch and accepted diff available", async ({ page }) => {
  const state = fixtures();
  state.mergeFailure = true;
  await installApiFixtures(page, state);
  await openWorkbench(page);

  const acceptedRow = page.locator(".wb-change-row").filter({ hasText: "README.md" });
  await acceptedRow.getByRole("button", { name: "接受" }).click();
  await page.locator("#wb-push").click();

  await expect.poll(() => state.mergePayload).not.toBeNull();
  expect(state.mergePayload.accepted_paths).toEqual(["README.md"]);
  await expect(page.getByText("合并冲突：临时分支已保留")).toBeVisible();
  await expect(page.locator("#wb-branch")).toContainText("code/");
  await expect(page.locator("#wb-push")).toBeEnabled();
  await expect(page.locator(".wb-change-row").filter({ hasText: "README.md" })).toBeVisible();
});

test("discard audit failure keeps a retry path after the branch is already deleted", async ({ page }) => {
  const state = fixtures();
  state.discardAuditFailuresRemaining = 1;
  await installApiFixtures(page, state);
  await openWorkbench(page);

  await page.locator("#wb-discard").click();
  await expect.poll(() => state.discardCalls).toBe(1);
  await expect(page.getByText("临时分支已删除，审计/状态清理待完成")).toBeVisible();
  await expect(page.locator("#wb-branch")).toContainText("code/");

  await page.reload({ waitUntil: "domcontentloaded" });
  await openWorkbench(page);
  await expect(page.locator("#wb-branch")).toContainText("审计待补写");
  await expect(page.locator("#wb-save")).toBeDisabled();
  await expect(page.locator("#wb-push")).toBeDisabled();

  await page.locator("#wb-discard").click();
  await expect.poll(() => state.discardCalls).toBe(2);
  await expect(page.locator("#wb-branch")).toContainText("无活动临时分支");
  await expect(page.locator("#wb-version-list")).toContainText("操作记录：discard");
  await expect(page.locator("#wb-version-list")).toContainText("操作者 playwright-user");
});

test("failed discard keeps the active branch and permits another attempt", async ({ page }) => {
  const state = fixtures();
  state.discardFailure = true;
  await installApiFixtures(page, state);
  await openWorkbench(page);

  await page.locator("#wb-discard").click();
  await expect.poll(() => state.discardPayload).not.toBeNull();
  await expect(page.locator("#wb-branch")).toContainText("code/");
  await expect(page.locator("#wb-discard")).toBeEnabled();
  expect(state.active).toBe(true);
});

test("discard preserves main, then history rollback creates a new active branch", async ({ page }) => {
  const state = fixtures();
  state.history = [{
    id: "history-before-rollback",
    repo: REPO,
    commit_sha: "b".repeat(40),
    at: "2026-11-26T10:00:00Z",
    summary: "previous stable version",
    files: ["frontend/studio.js"]
  }];
  await installApiFixtures(page, state);
  await openWorkbench(page);

  await page.locator("#wb-discard").click();
  await expect.poll(() => state.discardPayload).not.toBeNull();
  expect(state.discardPayload.branch).toBe(BRANCH);
  await expect(page.locator("#wb-branch")).toContainText("无活动临时分支");

  await page.locator("#wb-version-details > summary").click();
  const version = page.locator(".wb-version-row").filter({ hasText: "previous stable version" });
  await expect(version).toBeVisible();
  const rollback = version.getByRole("button", { name: "回滚" });
  await expect(rollback).toBeEnabled();
  await rollback.click();

  await expect.poll(() => state.rollbackPayload).toEqual({ id: "history-before-rollback", confirm_rollback: true });
  await expect(page.locator("#wb-branch")).toContainText("code/");
  expect(state.createCount).toBe(2);
});


test("mobile workbench opens a file, edits and saves only to its temp branch, then starts verification", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  await page.route("**/vs/loader.js", route => route.abort());
  await openWorkbench(page);

  const readme = page.locator("#wb-file-list button").filter({ hasText: "README.md" });
  await expect(readme).toBeVisible();
  await readme.click();
  await expect(page.locator("#wb-file")).toContainText("README.md");

  const editor = page.locator("#wb-editor textarea");
  await expect(editor).toBeVisible();
  await expect(editor).toHaveValue("# 聚合体\n\n原始说明。\n");
  await editor.fill("# 聚合体\n\n修改后的说明。\n");
  await expect(page.locator("#wb-state")).toContainText("有未保存的修改");

  await page.evaluate(() => setAuthToken("playwright-ui-token"));
  await page.locator("#wb-ci").click();
  await expect.poll(() => state.verifyStartCount).toBe(1);
  await expect.poll(() => state.savePayload).not.toBeNull();
  expect(state.savePayload).toMatchObject({
    repo: REPO,
    branch: BRANCH,
    path: "README.md",
    sha: "fixture-blob-sha",
    content: "# 聚合体\n\n修改后的说明。\n"
  });
  expect(state.operationOrder).toEqual(["save", "verify"]);
  expect(state.verifyPayload.ref).toBe(BRANCH);
  await expect(page.locator("#wb-state")).toContainText("验证通过", { timeout: 15000 });
});


test("mobile editor previews, accepts, safely undoes, and shows saved AI completion diff", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  await page.route("**/vs/loader.js", route => route.abort());
  await openWorkbench(page);
  const readme = page.locator("#wb-file-list button").filter({ hasText: "README.md" });
  await expect(readme).toBeVisible();
  await readme.click();
  const editor = page.locator("#wb-editor textarea");
  await expect(editor).toBeVisible();
  await page.evaluate(() => setAuthToken("playwright-ui-token"));
  const selection = await editor.evaluate(el => {
    const start = el.value.indexOf("原始说明");
    const end = start + "原始说明".length;
    el.setSelectionRange(start, end);
    return { start, end };
  });
  const cursor = selection.start;
  const selectionEnd = selection.end;
  const original = await editor.inputValue();
  const suggestion = "// AI completion suggestion\\nconst completed = true;";
  const inserted = original.slice(0, cursor) + suggestion + original.slice(selectionEnd);
  const cursorInserted = original.slice(0, cursor) + suggestion + original.slice(cursor);

  await page.locator("#wb-complete").click();
  await expect.poll(() => state.completionCount).toBe(1);
  expect(state.completionPayload).toMatchObject({
    repo: REPO,
    path: "README.md",
    ref: BRANCH,
    cursor: selectionEnd,
    selection_start: cursor,
    selection_end: selectionEnd,
    content: original
  });
  await expect(page.locator("#wb-res pre")).toContainText("const completed = true;");
  const apply = page.locator("#wb-res button").first();
  await expect(apply).toBeVisible();
  expect(state.savePayload).toBeNull();

  // Moving the selection without editing text invalidates the original suggestion.
  const movedCursor = cursor > 0 ? cursor - 1 : Math.min(original.length, 1);
  await editor.evaluate((el, at) => el.setSelectionRange(at, at), movedCursor);
  await apply.click();
  await expect(editor).toHaveValue(original);
  await expect(apply).toBeDisabled();
  await expect(apply).toHaveText("建议已过期");
  await expect(page.locator("#wb-state")).toContainText("光标或选区已变化");

  await editor.evaluate((el, range) => el.setSelectionRange(range.start, range.end), { start: cursor, end: selectionEnd });
  await page.locator("#wb-complete").click();
  await expect.poll(() => state.completionCount).toBe(2);
  await expect(apply).toHaveText("插入补全");
  await apply.click();
  await expect(editor).toHaveValue(inserted);
  await expect(page.locator("#wb-state")).toContainText("尚未保存");
  expect(state.savePayload).toBeNull();

  const undo = page.locator("#wb-res button").filter({ hasText: "撤销本次补全" });
  await expect(undo).toBeVisible();
  await editor.fill(inserted + "\\n// user edit after completion");
  await undo.click();
  await expect(editor).toHaveValue(inserted + "\\n// user edit after completion");
  await expect(page.locator("#wb-state")).toContainText("已阻止整段撤销");

  await editor.fill(inserted);
  await undo.click();
  await expect(editor).toHaveValue(original);
  await expect(page.locator("#wb-state")).toContainText("本次 AI 补全已撤销");
  expect(state.savePayload).toBeNull();

  await editor.evaluate((el, at) => { el.focus(); el.setSelectionRange(at, at); }, cursor);
  await page.locator("#wb-complete").click();
  await expect.poll(() => state.completionCount).toBe(3);
  expect(state.completionPayload).toMatchObject({
    cursor,
    selection_start: cursor,
    selection_end: cursor
  });
  await expect(apply).toHaveText("插入补全");
  await apply.click();
  await expect(editor).toHaveValue(cursorInserted);
  expect(state.savePayload).toBeNull();

  await page.locator("#wb-save").click();
  await expect.poll(() => state.savePayload).not.toBeNull();
  expect(state.savePayload).toMatchObject({
    repo: REPO,
    branch: BRANCH,
    path: "README.md",
    sha: "fixture-blob-sha",
    content: cursorInserted
  });
  await expect(page.locator("#wb-state")).toContainText("已保存到临时分支");
  const diff = page.locator("#wb-change-list .wb-file-diff");
  await expect(diff).toHaveCount(1);
  await diff.locator("summary").click();
  await expect(diff.locator("pre")).toContainText("const completed = true;");
});

test("profile settings edit personal preferences and project style through the authorized project API", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  const unauthorizedResponses = [];
  page.on("response", response => { if (response.status() === 401) unauthorizedResponses.push(response.url()); });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#auth-user").fill("playwright@example.test");
  await page.locator("#auth-pw").fill("playwright-password");
  await page.locator("#auth-submit").click();
  await expect.poll(() => state.loginCount).toBe(1);
  await expect(page.locator("#auth-mask")).toBeHidden();
  await expect(page.locator("#toast")).toHaveCSS("pointer-events", "none");
  const settingsButton = page.locator("#user-settings");
  const settingsInViewport = await settingsButton.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
  });
  if (!settingsInViewport) await page.locator("#menu").click();
  await expect(settingsButton).toBeInViewport();
  await page.locator("#user-settings").click();
  await page.locator('[data-setting-view="profile"]').click();
  const preferenceRow = page.locator("#settings-detail-content .settings-control").filter({ hasText: "代码助手偏好" });
  await preferenceRow.getByRole("button", { name: "管理" }).click();

  const personal = page.getByLabel("个人偏好（跨授权项目共享）");
  const project = page.getByLabel("当前项目风格");
  await expect(personal).toHaveValue("先给结论、少改无关文件");
  await expect(project).toHaveValue("沿用现有模块结构");
  await personal.fill("先核对仓库现状，先跑测试，再汇报");
  await project.fill("只做最小补充，不引入新框架");

  await page.locator("#settings-detail-content").getByRole("button", { name: "保存", exact: true }).click();
  await expect.poll(() => state.preferenceSavePayload).not.toBeNull();
  expect(state.preferenceSavePayload).toMatchObject({
    repo: REPO,
    preferences: {
      personal_style: "先核对仓库现状，先跑测试，再汇报",
      project_style: "只做最小补充，不引入新框架"
    }
  });
  await expect(page.locator("#settings-detail-content .settings-note").filter({ hasText: "已保存。个人偏好跨授权项目共享" })).toHaveCount(1);

  // This test owns its confirm dialogs; the global auto-accept listener is disabled for this test.
  state.preferenceSavePayload = null;
  const clearButton = page.locator("#settings-detail-content").getByRole("button", { name: "清空当前偏好" });
  page.once("dialog", dialog => dialog.dismiss());
  await clearButton.click();
  await expect.poll(() => state.preferenceSavePayload).toBeNull();

  page.once("dialog", dialog => dialog.accept());
  await clearButton.click();
  await expect.poll(() => state.preferenceSavePayload).not.toBeNull();
  expect(state.preferenceSavePayload).toMatchObject({
    repo: REPO,
    preferences: { personal_style: "", project_style: "" }
  });
  await expect(personal).toHaveValue("");
  await expect(project).toHaveValue("");
  await expect(page.locator("#settings-detail-content .settings-note").filter({ hasText: "已保存。个人偏好跨授权项目共享" })).toHaveCount(1);
  expect(unauthorizedResponses).toEqual([]);
});


test("profile settings manage project context and project chat memories through scoped APIs", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#auth-user").fill("playwright@example.test");
  await page.locator("#auth-pw").fill("playwright-password");
  await page.locator("#auth-submit").click();
  await expect.poll(() => state.loginCount).toBe(1);
  await expect(page.locator("#auth-mask")).toBeHidden();
  await expect(page.locator("#toast")).toBeHidden();
  const settingsButton = page.locator("#user-settings");
  const visible = await settingsButton.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
  });
  if (!visible) await page.locator("#menu").click();
  await page.locator("#user-settings").click();
  await page.locator('[data-setting-view="profile"]').click();
  const preferenceRow = page.locator("#settings-detail-content .settings-control").filter({ hasText: "代码助手偏好" });
  await preferenceRow.getByRole("button", { name: "管理" }).click();

  const context = page.getByLabel("项目说明（PROJECT_CONTEXT.md）");
  await expect(context).toHaveValue("# 聚合体\n原项目说明。");
  await context.fill("# 聚合体\n修改后的项目说明。");
  await page.getByRole("button", { name: "保存项目说明" }).click();
  await expect.poll(() => state.projectContextSavePayload).not.toBeNull();
  expect(state.projectContextSavePayload).toMatchObject({ repo: REPO, content: "# 聚合体\n修改后的项目说明。" });
  await page.getByRole("button", { name: "清空项目说明" }).click();
  await expect.poll(() => state.projectContextClearCount).toBe(1);
  await expect(context).toHaveValue("");

  const firstMemory = page.getByLabel("项目记忆 1");
  await expect(firstMemory).toHaveValue("保留现有模块结构");
  await firstMemory.fill("继续复用当前模块结构");
  await page.getByRole("button", { name: "保存记忆 1" }).click();
  await expect.poll(() => state.memorySavePayload && state.memorySavePayload.id).toBe("memory-1");
  expect(state.memorySavePayload.text).toBe("继续复用当前模块结构");

  await page.getByRole("button", { name: "删除记忆 2" }).click();
  await expect.poll(() => state.memoryDeletePayload).toMatchObject({ repo: REPO, id: "memory-2" });
  expect(state.memories.some(item => item.id === "memory-2")).toBe(false);

  await page.getByLabel("新增项目记忆").fill("所有修改先经过回归测试");
  await page.getByRole("button", { name: "添加项目记忆" }).click();
  await expect.poll(() => state.memorySavePayload && state.memorySavePayload.text).toBe("所有修改先经过回归测试");
  await expect(page.getByLabel("项目记忆 1")).toHaveValue("所有修改先经过回归测试");

  await page.getByRole("button", { name: "清空项目记忆" }).click();
  await expect.poll(() => state.memoryClearCount).toBe(1);
  expect(state.memories).toEqual([]);
  await expect(page.locator("#settings-detail-content")).toContainText("当前项目暂无记忆");
});


test("mobile file search filters paths and an unsaved file switch is cancelled without losing edits", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  await page.route("**/vs/loader.js", route => route.abort());
  await openWorkbench(page);

  const search = page.locator("#wb-file-search");
  await expect(search).toBeVisible();
  await search.fill("studio.js");
  const visibleFiles = page.locator("#wb-file-list button");
  await expect(visibleFiles).toHaveCount(1);
  await expect(visibleFiles.first()).toHaveText("frontend/studio.js");

  await search.fill("");
  const readme = page.locator("#wb-file-list button").filter({ hasText: "README.md" });
  await readme.click();
  const editor = page.locator("#wb-editor textarea");
  await expect(editor).toHaveValue(state.fileContents["README.md"]);
  const edited = "# 聚合体\n\n尚未保存的移动端修改。\n";
  await editor.fill(edited);
  await expect(page.locator("#wb-state")).toContainText("有未保存的修改");

  let dialogMessage = "";
  page.once("dialog", async dialog => {
    dialogMessage = dialog.message();
    await dialog.dismiss();
  });
  await page.locator("#wb-file-list button").filter({ hasText: "frontend/studio.js" }).click();
  await expect.poll(() => dialogMessage).toContain("未保存修改");
  await expect(page.locator("#wb-file")).toContainText("README.md");
  await expect(editor).toHaveValue(edited);
  expect(state.savePayload).toBeNull();
});

test("mobile AI completion is rejected when the file changes while the model request is pending", async ({ page }) => {
  const state = fixtures();
  state.completionDelay = 1500;
  await installApiFixtures(page, state);
  await page.route("**/vs/loader.js", route => route.abort());
  await openWorkbench(page);
  await page.locator("#wb-file-list button").filter({ hasText: "README.md" }).click();
  await page.evaluate(() => setAuthToken("playwright-ui-token"));

  const editor = page.locator("#wb-editor textarea");
  const original = await editor.inputValue();
  await editor.evaluate(el => el.setSelectionRange(0, 0));
  await page.locator("#wb-complete").click();
  await expect.poll(() => state.completionCount).toBe(1);

  const concurrentEdit = original + "// edited while AI completion was in flight\\n";
  await editor.fill(concurrentEdit);
  await expect(page.locator("#wb-res pre")).toContainText("const completed = true;");

  const apply = page.locator("#wb-res button").first();
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(editor).toHaveValue(concurrentEdit);
  await expect(apply).toBeDisabled();
  await expect(apply).toHaveText("建议已过期");
  await expect(page.locator("#wb-state")).toContainText("文件内容已变化");
  expect(state.savePayload).toBeNull();
});


test("mobile run verification stops when saving is cancelled", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  await page.route("**/vs/loader.js", route => route.abort());
  await openWorkbench(page);
  await page.locator("#wb-file-list button").filter({ hasText: "README.md" }).click();

  const editor = page.locator("#wb-editor textarea");
  await expect(editor).toHaveValue(state.fileContents["README.md"]);
  const edited = "# 聚合体\n\n本次修改尚未保存。\n";
  await editor.fill(edited);
  await expect(page.locator("#wb-state")).toContainText("有未保存的修改");
  await page.evaluate(() => setAuthToken("playwright-ui-token"));

  let dialogCount = 0;
  page.on("dialog", async dialog => {
    dialogCount++;
    if (dialogCount === 1) await dialog.accept();
    else await dialog.dismiss();
  });
  await page.locator("#wb-ci").click();

  await expect.poll(() => dialogCount).toBe(2);
  await expect.poll(() => state.verifyStartCount).toBe(0);
  expect(state.operationOrder).toEqual([]);
  expect(state.savePayload).toBeNull();
  await expect(editor).toHaveValue(edited);
  await expect(page.locator("#wb-state")).toContainText("当前编辑内容未保存，已取消验证");
  await expect(page.locator("#wb-ci")).toBeEnabled();
});

test("workbench restores the shared GitHub App connection and keeps Agent chat mounted", async ({ page }) => {
  const state = fixtures();
  await installApiFixtures(page, state);
  await openWorkbench(page);
  await expect(page.locator("#wb-github-state")).toContainText("GitHub 已连接");
  await expect(page.locator("#wb-github-state")).toContainText("tianxin1300/openmanus-gateway");
  await expect(page.locator("#wb-project")).toHaveValue(REPO);
  expect(state.githubStatusCalls).toBeGreaterThan(0);
  await page.locator('#wb-studio-tabs [data-wbpanel="chat"]').click();
  await expect(page.locator("#wb-chat")).toBeVisible();
  await expect(page.locator("#wb-chat #msgs")).toBeAttached();
  await expect(page.locator("#wb-chat #comp")).toBeAttached();
});


test("Workbench active-commit preview verifies real HTML and raw CSS/JS Blob responses in an opaque iframe", async ({ page }) => {
  const commitSha = process.env.WORKBENCH_PREVIEW_TEST_REF;
  const previewBranch = process.env.WORKBENCH_PREVIEW_TEST_BRANCH;
  if (!/^[a-f0-9]{40}$/i.test(String(commitSha || ""))) throw new Error("WORKBENCH_PREVIEW_TEST_REF must be the exact PR head SHA.");
  if (!previewBranch || previewBranch.includes("..") || previewBranch.startsWith("/") || previewBranch.endsWith("/")) throw new Error("WORKBENCH_PREVIEW_TEST_BRANCH must identify the active PR branch.");
  const githubToken = process.env.WORKBENCH_GITHUB_TOKEN;
  if (!githubToken) throw new Error("WORKBENCH_GITHUB_TOKEN is required for authenticated exact-commit tree reads.");
  const treeResponse = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${commitSha}?recursive=1`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "openmanus-workbench-preview-l4", authorization: `Bearer ${githubToken}` }
  });
  if (!treeResponse.ok) throw new Error(`GitHub tree for exact PR head failed: HTTP ${treeResponse.status}`);
  const tree = await treeResponse.json();
  if (tree.truncated) throw new Error("Exact PR head tree is truncated; real L4 preview must fail closed.");
  const fileShas = Object.fromEntries((tree.tree || []).filter(item => item.type === "blob" && /^[a-f0-9]{40}$/i.test(item.sha || "")).map(item => [item.path, item.sha]));
  const htmlResponse = await fetch(`https://raw.githubusercontent.com/${REPO}/${commitSha}/frontend/index.html`, { cache: "no-store" });
  if (!htmlResponse.ok) throw new Error(`Active-commit HTML fetch failed: HTTP ${htmlResponse.status}`);
  const activeHtmlBytes = Buffer.from(await htmlResponse.arrayBuffer());
  const activeHtmlSha = createHash("sha1").update(`blob ${activeHtmlBytes.length}\0`).update(activeHtmlBytes).digest("hex");
  const activeHtml = new TextDecoder("utf-8", { fatal: true }).decode(activeHtmlBytes);
  expect(fileShas["frontend/index.html"]).toBe(activeHtmlSha);

  const state = fixtures();
  state.active = true;
  state.previewBranch = previewBranch;
  state.fileContents["frontend/index.html"] = activeHtml;
  state.fileSha = activeHtmlSha;
  state.previewTree = { ok: true, ref: previewBranch, repo: REPO, commit_sha: commitSha, files: Object.keys(fileShas), file_shas: fileShas, truncated: false };
  await installApiFixtures(page, state);
  await page.setViewportSize({ width: 810, height: 1080 });

  const rawResponseTasks = [];
  const requestFrames = [];
  const networkResponses = { productionPages: 0, cspProbe: 0 };
  page.on("request", request => {
    try {
      const url = new URL(request.url());
      requestFrames.push({ frame: request.frame(), url });
    } catch {}
  });
  page.on("response", response => {
    try {
      const url = new URL(response.url());
      if (url.hostname === "zhineng-et5.pages.dev") networkResponses.productionPages++;
      if (url.hostname === "csp-probe.invalid") networkResponses.cspProbe++;
      if (url.hostname === "raw.githubusercontent.com" && url.pathname.startsWith(`/${REPO}/${commitSha}/`)) {
        rawResponseTasks.push((async () => {
          const path = decodeURIComponent(url.pathname.slice(`/${REPO}/${commitSha}/`.length));
          const body = await response.body();
          const digest = createHash("sha1").update(`blob ${body.length}\0`).update(body).digest("hex");
          return { path, url: url.href, status: response.status(), expected: fileShas[path], actual: digest };
        })());
      }
    } catch {}
  });

  await openWorkbench(page, previewBranch);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("openmanus_token"))).toBe("playwright-ui-token");
  const iframe = page.locator("#wb-preview");
  await expect(iframe).toHaveAttribute("sandbox", "allow-scripts");
  const iframeHandle = await iframe.elementHandle();
  const previewFrame = await iframeHandle.contentFrame();
  expect(previewFrame).toBeTruthy();
  const frame = page.frameLocator("#wb-preview");
  await expect(frame.locator('meta[name="om-workbench-preview-source"]')).toHaveAttribute("content", `${REPO}@${previewBranch}#${commitSha}`);
  await expect(frame.locator("body")).not.toHaveClass(/auth-locked/);
  await expect.poll(() => rawResponseTasks.length).toBeGreaterThanOrEqual(3);
  const rawResponses = await Promise.all(rawResponseTasks);
  expect(rawResponses.length).toBeGreaterThanOrEqual(3);
  for (const item of rawResponses) {
    expect(item.status, item.url).toBe(200);
    expect(item.url).toContain(`/${commitSha}/`);
    expect(item.expected, item.path).toMatch(/^[a-f0-9]{40}$/);
    expect(item.actual, item.path).toBe(item.expected);
  }
  expect(rawResponses.some(item => item.path.endsWith(".css"))).toBe(true);
  expect(rawResponses.some(item => item.path.endsWith(".js"))).toBe(true);
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  expect(viewport).toEqual({ width: 810, height: 1080 });
  const result = await frame.locator("body").evaluate(async () => {
    const readToken = target => { try { return target.localStorage.getItem("openmanus_token"); } catch (error) { return error.name; } };
    const [api, pages] = await Promise.all([fetch("/api/code/file"), fetch("https://zhineng-et5.pages.dev/")]);
    const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || "";
    const blockedExternalImage = await new Promise(resolve => {
      const timer = setTimeout(() => { document.removeEventListener("securitypolicyviolation", onViolation); resolve(false); }, 3000);
      const onViolation = event => {
        if (event.violatedDirective.startsWith("img-src") && event.blockedURI.includes("csp-probe.invalid")) {
          clearTimeout(timer);
          document.removeEventListener("securitypolicyviolation", onViolation);
          resolve(true);
        }
      };
      document.addEventListener("securitypolicyviolation", onViolation);
      const probe = new Image();
      probe.src = "https://csp-probe.invalid/workbench-preview-csp-probe.png";
    });
    const stylesheets = [...document.querySelectorAll('link[rel~="stylesheet"]')];
    return { origin: location.origin, token: readToken(window), parentToken: readToken(window.parent), api: api.status, pages: pages.status, css: stylesheets.map(link => link.href), cssLoaded: stylesheets.some(link => !!link.sheet), source: document.querySelector('meta[name="om-workbench-preview-source"]')?.content, csp, blockedExternalImage };
  });
  expect(result.origin).toBe("null");
  expect(result.token).toBe("SecurityError");
  expect(result.parentToken).toBe("SecurityError");
  expect(result.api).toBe(503);
  expect(result.pages).toBe(503);
  expect(result.source).toBe(`${REPO}@${previewBranch}#${commitSha}`);
  expect(result.csp).toContain("connect-src 'none'");
  expect(result.csp).toContain("img-src data: blob:");
  expect(result.blockedExternalImage).toBe(true);
  expect(result.css.length).toBeGreaterThan(0);
  expect(result.css.every(url => url.startsWith("data:text/css;base64,"))).toBe(true);
  expect(result.cssLoaded).toBe(true);
  const previewFrameHosts = requestFrames.filter(item => item.frame === previewFrame).map(item => item.url.hostname);
  expect(previewFrameHosts.some(host => host === "my-github-mcp.tianxinyuan881.workers.dev")).toBe(false);
  expect(previewFrameHosts.some(host => host === "openmanus-gateway.tianxinyuan881.workers.dev")).toBe(false);
  expect(previewFrameHosts.some(host => host === "zhineng-et5.pages.dev")).toBe(false);
  expect(networkResponses.productionPages).toBe(0);
  expect(networkResponses.cspProbe).toBe(0);
});


test("Runner terminal header fits phone width with compact back button and vertical metadata", async ({ page }, testInfo) => {
  if (!testInfo.project.name.includes("iphone")) test.skip();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const layout = await page.evaluate(() => {
    const terminal = document.querySelector("#runner-terminal-page");
    const toolbar = document.querySelector("#runner-terminal-toolbar");
    terminal.hidden = false;
    terminal.setAttribute("aria-hidden", "false");
    document.body.classList.add("runner-terminal-open");
    const rect = selector => {
      const element = document.querySelector(selector);
      const box = element.getBoundingClientRect();
      return { top: box.top, left: box.left, right: box.right, width: box.width, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
    };
    return {
      viewportWidth: window.innerWidth,
      columns: getComputedStyle(toolbar).gridTemplateColumns.split(" ").length,
      back: rect("#runner-terminal-back"),
      task: rect("#runner-terminal-task-id"),
      branch: rect("#runner-terminal-branch"),
      run: rect("#runner-terminal-run-id"),
      status: rect("#wb-terminal-status"),
      stop: rect("#runner-terminal-stop")
    };
  });
  expect(layout.columns).toBe(2);
  expect(layout.back.width).toBeLessThan(90);
  expect(layout.back.right).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.stop.right).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.task.top).toBeLessThan(layout.branch.top);
  expect(layout.branch.top).toBeLessThan(layout.run.top);
  expect(layout.run.top).toBeLessThan(layout.status.top);
  for (const item of [layout.task, layout.branch, layout.run, layout.status]) {
    expect(item.left).toBeGreaterThanOrEqual(0);
    expect(item.right).toBeLessThanOrEqual(layout.viewportWidth);
    expect(item.scrollWidth).toBeLessThanOrEqual(item.clientWidth + 2);
  }
});
