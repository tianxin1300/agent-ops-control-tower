"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadWorkspaceStores() {
  const code = fs.readFileSync(path.join(__dirname, "..", "frontend", "workspace-stores.js"), "utf8");
  const storage = new Map();
  const sandbox = {
    window: {
      localStorage: {
        getItem(k) {
          return storage.has(k) ? storage.get(k) : null;
        },
        setItem(k, v) {
          storage.set(k, String(v));
        },
      },
    },
    Set,
    Object,
    Array,
    String,
    Date,
  };
  sandbox.globalThis = sandbox.window;
  vm.runInNewContext(code, sandbox, { filename: "frontend/workspace-stores.js" });
  return sandbox.window.WorkspaceStores;
}

test("WorkspaceStores exposes SessionStore, WorkbenchModeStore, CanvasViewStore, ToolHubStore", async () => {
  const stores = loadWorkspaceStores();
  assert.ok(stores.SessionStore);
  assert.ok(stores.WorkbenchModeStore);
  assert.ok(stores.CanvasViewStore);
  assert.ok(stores.ToolHubStore);

  stores.SessionStore.setExecutionMode("plan");
  assert.equal(stores.SessionStore.get().executionMode, "plan");
  stores.SessionStore.setExecutionMode("direct");
  assert.equal(stores.SessionStore.get().executionMode, "direct");

  stores.SessionStore.pushTrace({ stage: "verify", action: "test", tool: "coderunner", status: "ok" });
  assert.equal(stores.SessionStore.get().traces.length, 1);

  assert.equal(stores.CanvasViewStore.normalizeTab("preview"), "prev");
  assert.equal(stores.CanvasViewStore.normalizeTab("sandbox"), "run");
  stores.CanvasViewStore.setTab("trace");
  assert.equal(stores.CanvasViewStore.get().tab, "trace");
  stores.CanvasViewStore.setTab("artifacts");
  assert.equal(stores.CanvasViewStore.get().tab, "artifacts");

  await stores.ToolHubStore.refresh({ hasAuth: false });
  assert.equal(stores.ToolHubStore.get().status, "unauth");
  assert.equal(stores.ToolHubStore.get().connectors.length, 0);

  await stores.ToolHubStore.refresh({
    hasAuth: true,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      async json() {
        return { connectors: [{ id: "github", name: "GitHub", connected: true }], groups: [] };
      },
    }),
  });
  assert.equal(stores.ToolHubStore.get().status, "ready");
  assert.equal(stores.ToolHubStore.get().connectors.length, 1);
});

test("Polymorphic Workbench DOM exposes Intent Router Bar and 4-state Right Canvas", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "frontend", "index.html"), "utf8");
  const home = fs.readFileSync(path.join(__dirname, "..", "frontend", "workspace-home.js"), "utf8");

  for (const id of [
    "composer-toolbar",
    "toolhub-chip",
    "toolhub-popover",
    "intent-mode-switch",
    "wb-trace",
    "wb-artifacts",
  ]) {
    assert.ok(html.includes('id="' + id + '"'), id + " must exist in frontend/index.html");
  }
  for (const tab of ["prev", "run", "trace", "artifacts"]) {
    assert.ok(html.includes('data-wbtab="' + tab + '"'), "tab " + tab + " must exist in #wb-right");
  }
  assert.match(html, /src="\/workspace-stores\.js\?v=[a-f0-9]{40}"/);
  assert.ok(home.includes("workspace-minimal-empty"), "home must be minimalist empty");
});

