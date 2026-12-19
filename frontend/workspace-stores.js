/**
 * 聚合体单页多态工作台轻量状态域（无重型框架，零假数据）：
 * 1. SessionStore：当前会话、流式执行状态、Plan / Direct 执行模式与真实 Trace 记录
 * 2. WorkbenchModeStore：首页启动台（launchpad）与双栏/三栏工作台（workbench）切换
 * 3. CanvasViewStore：工作台右侧四态视图切换（prev / run / trace / artifacts）
 * 4. ToolHubStore：从后端 /api/connectors 动态拉取的技能与连接器授权状态
 */
(function (root) {
  "use strict";
  if (root.WorkspaceStores) return;

  function lsGet(key, fallback) {
    try {
      var val = root.localStorage && root.localStorage.getItem(key);
      return val == null ? fallback : val;
    } catch (_) {
      return fallback;
    }
  }

  function lsSet(key, value) {
    try {
      if (root.localStorage) root.localStorage.setItem(key, String(value));
    } catch (_) {}
  }

  function createStore(initialState) {
    var state = Object.assign({}, initialState);
    var listeners = new Set();
    return {
      get: function () {
        return state;
      },
      set: function (updater) {
        var patch = typeof updater === "function" ? updater(state) : updater;
        if (!patch || typeof patch !== "object") return state;
        state = Object.assign({}, state, patch);
        listeners.forEach(function (fn) {
          try { fn(state); } catch (_) {}
        });
        return state;
      },
      subscribe: function (fn) {
        if (typeof fn !== "function") return function () {};
        listeners.add(fn);
        return function () { listeners.delete(fn); };
      }
    };
  }

  var initialMode = lsGet("om_execution_mode", "direct") === "plan" ? "plan" : "direct";

  var SessionStore = createStore({
    chatId: "",
    busy: false,
    taskId: "",
    executionMode: initialMode,
    traces: []
  });

  SessionStore.setExecutionMode = function (mode) {
    var normalized = mode === "plan" ? "plan" : "direct";
    lsSet("om_execution_mode", normalized);
    return SessionStore.set({ executionMode: normalized });
  };

  SessionStore.pushTrace = function (entry) {
    if (!entry || typeof entry !== "object") return SessionStore.get();
    var item = {
      at: entry.at || Date.now(),
      stage: String(entry.stage || "execute"),
      action: String(entry.action || ""),
      tool: String(entry.tool || ""),
      status: String(entry.status || "info"),
      detail: String(entry.detail || ""),
      policy: String(entry.policy || "")
    };
    return SessionStore.set(function (prev) {
      var next = prev.traces.concat([item]);
      if (next.length > 80) next = next.slice(-80);
      return { traces: next };
    });
  };

  SessionStore.clearTraces = function () {
    return SessionStore.set({ traces: [] });
  };

  var WorkbenchModeStore = createStore({
    mode: "launchpad"
  });

  WorkbenchModeStore.setMode = function (mode) {
    var next = mode === "workbench" ? "workbench" : "launchpad";
    return WorkbenchModeStore.set({ mode: next });
  };

  var CanvasViewStore = createStore({
    tab: "prev",
    traceExpanded: false
  });

  CanvasViewStore.normalizeTab = function (tab) {
    if (tab === "preview" || tab === "prev") return "prev";
    if (tab === "sandbox" || tab === "run") return "run";
    if (tab === "trace" || tab === "artifacts") return tab;
    return "prev";
  };

  CanvasViewStore.setTab = function (tab) {
    return CanvasViewStore.set({ tab: CanvasViewStore.normalizeTab(tab) });
  };

  CanvasViewStore.setTraceExpanded = function (expanded) {
    return CanvasViewStore.set({ traceExpanded: !!expanded });
  };

  var ToolHubStore = createStore({
    status: "idle",
    error: "",
    connectors: [],
    groups: [],
    lastLoadedAt: 0
  });

  ToolHubStore.refresh = async function (options) {
    var opts = options || {};
    var hasAuth = typeof opts.hasAuth === "function" ? !!opts.hasAuth() : !!opts.hasAuth;
    if (!hasAuth) {
      return ToolHubStore.set({
        status: "unauth",
        error: "未登录，登录后从后端读取授权工具集",
        connectors: [],
        groups: []
      });
    }
    var client = root.GatewayClient;
    var gateway = opts.gateway !== undefined ? String(opts.gateway || "") : (client && typeof client.getBaseUrl === "function" ? client.getBaseUrl() : "");
    var fetchImpl = opts.fetchImpl || (client && typeof client.fetch === "function" ? client.fetch.bind(client) : root.fetch.bind(root));
    ToolHubStore.set({ status: "loading", error: "" });
    try {
      var res = await fetchImpl(gateway + "/api/connectors", { cache: "no-store" });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !Array.isArray(data.connectors)) {
        throw new Error(data.msg || data.message || ("工具集读取失败（HTTP " + res.status + "）"));
      }
      return ToolHubStore.set({
        status: "ready",
        error: "",
        connectors: data.connectors,
        groups: Array.isArray(data.groups) ? data.groups : [],
        lastLoadedAt: Date.now()
      });
    } catch (err) {
      return ToolHubStore.set({
        status: "error",
        error: String((err && err.message) || err || "读取失败"),
        connectors: []
      });
    }
  };

  root.WorkspaceStores = {
    createStore: createStore,
    SessionStore: SessionStore,
    WorkbenchModeStore: WorkbenchModeStore,
    CanvasViewStore: CanvasViewStore,
    ToolHubStore: ToolHubStore
  };
})(typeof window !== "undefined" ? window : globalThis);
