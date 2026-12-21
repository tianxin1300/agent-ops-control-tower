/* auth.js —— 认证与网关连接模块 */
const GATEWAY = (typeof window !== "undefined" && window.__OM_WORKBENCH_PREVIEW__ !== true && window.GatewayClient && typeof window.GatewayClient.getBaseUrl === "function")
  ? window.GatewayClient.getBaseUrl()
  : (() => {
    if (typeof window !== "undefined" && window.__OM_WORKBENCH_PREVIEW__ === true) return "";
    const production = "https://openmanus-gateway.tianxinyuan881.workers.dev";
    const pagesPreview = location.hostname.endsWith(".pages.dev");
    try {
      const raw = new URLSearchParams(location.search).get("gateway") || "";
      const candidate = new URL(raw);
      const expectedHost = location.hostname.replace(/^3000(?=--|-)/, "8787");
      const localPreview = candidate.protocol === "https:" && candidate.hostname === expectedHost && candidate.pathname === "/" && !candidate.username && !candidate.password;
      const workerPreview = pagesPreview &&
        candidate.protocol === "https:" &&
        candidate.hostname.endsWith(".workers.dev") &&
        candidate.hostname !== "openmanus-gateway.tianxinyuan881.workers.dev" &&
        candidate.pathname === "/" && !candidate.username && !candidate.password;
      if (localPreview || workerPreview) return candidate.origin;
    } catch (_) {}
    if (window.DEPLOY_CONFIG && typeof window.DEPLOY_CONFIG.API_BASE === "string") return window.DEPLOY_CONFIG.API_BASE;
    return pagesPreview ? "" : production;
  })();

const BAIDU_MAP_JS_AK = "G9v6x75GVWRzm2R6Db8pey7nihuO3buL";
const AUTH_KEY = (typeof window !== "undefined" && window.GatewayClient && window.GatewayClient.AUTH_KEY) || "openmanus_token";
let authToken = (typeof window !== "undefined" && window.GatewayClient && typeof window.GatewayClient.getToken === "function") ? window.GatewayClient.getToken() : "";
if (!authToken) { try { authToken = localStorage.getItem(AUTH_KEY) || ""; } catch (e) {} }
let authBusy = false;

function setAuthToken(token) {
  authToken = (typeof window !== "undefined" && window.GatewayClient && typeof window.GatewayClient.setToken === "function")
    ? window.GatewayClient.setToken(token)
    : String(token || "");
  try { if (authToken) localStorage.setItem(AUTH_KEY, authToken); else localStorage.removeItem(AUTH_KEY); } catch (e) {}
}

function showAuth(message = "") {
  if (typeof window !== "undefined" && window.__OM_WORKBENCH_PREVIEW__ === true) return;
  const mask = document.getElementById("auth-mask");
  if (!mask) return;
  const wasHidden = mask.classList.contains("hidden");
  mask.classList.remove("hidden");
  if (message) {
    const err = document.getElementById("auth-error");
    if (err) err.textContent = message;
  }
  document.body.classList.add("auth-locked");
  if (wasHidden) setTimeout(() => {
    const user = document.getElementById("auth-user");
    if (user) user.focus();
  }, 0);
}

function hideAuth() {
  const mask = document.getElementById("auth-mask");
  if (mask) mask.classList.add("hidden");
  document.body.classList.remove("auth-locked");
}

function logout(message = "") {
  if (typeof cloudReady !== "undefined") cloudReady = false;
  const mask = document.getElementById("auth-mask");
  const alreadyVisible = mask && !mask.classList.contains("hidden");
  setAuthToken("");
  if (alreadyVisible) {
    if (message) {
      const err = document.getElementById("auth-error");
      if (err) err.textContent = message;
    }
    return;
  }
  showAuth(message || "登录已失效，请重新登录");
}

if (typeof window !== "undefined" && window.GatewayClient && typeof window.GatewayClient.setUnauthorizedHandler === "function") {
  window.GatewayClient.setUnauthorizedHandler((msg) => logout(msg));
}

async function authFetch(url, options = {}) {
  if (typeof window !== "undefined" && window.__OM_WORKBENCH_PREVIEW__ === true) {
    return new Response(JSON.stringify({ ok: false, preview_mode: true, message: "工作台预览仅展示界面，不调用登录态和后端接口" }), {
      status: 503,
      headers: { "Content-Type": "application/json" }
    });
  }
  if (typeof window !== "undefined" && window.GatewayClient && typeof window.GatewayClient.fetch === "function") {
    return window.GatewayClient.fetch(url, options);
  }
  const headers = new Headers(options.headers || {});
  if (authToken) headers.set("Authorization", "Bearer " + authToken);
  const res = await fetch(url, {...options, headers});
  if (res.status === 401) { logout("登录已失效，请重新登录"); throw new Error("登录已失效"); }
  return res;
}

async function loadCloudHistory() {
  if (!authToken) return;
  try {
    const r = await authFetch(GATEWAY + "/api/history", {cache: "no-store"});
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !Array.isArray(d.history)) return;
    const gone = typeof deletedIds === "function" ? deletedIds() : new Set();
    const stamp = c => (c.msgs || []).reduce((n, m) => Math.max(n, m.at || 0), c.updated || 0);
    const byId = new Map();
    [...d.history, ...(typeof chats !== "undefined" ? chats : [])].forEach(c => {
      if (!c || !c.id || gone.has(c.id)) return;
      const existing = byId.get(c.id);
      if (!existing) byId.set(c.id, c);
      else {
        const preferred = stamp(c) >= stamp(existing) ? c : existing;
        const other = preferred === c ? existing : c;
        byId.set(c.id, typeof mergeDispatchReceiptChatSnapshots === "function" ? mergeDispatchReceiptChatSnapshots(preferred, other) : preferred);
      }
    });
    if (typeof chats !== "undefined") {
      chats = [...byId.values()].sort((a, b) => stamp(b) - stamp(a));
      if (!chats.some(c => c.id === cur)) cur = chats[0]?.id || null;
    }
    if (typeof cloudReady !== "undefined") cloudReady = true;
    if (typeof save === "function") save(false);
    if (typeof busy !== "undefined" && !busy && typeof render === "function") render();
  } catch (e) {}
}

async function authSubmit(register = false) {
  if (authBusy) return;
  const userEl = document.getElementById("auth-user");
  const pwEl = document.getElementById("auth-pw");
  const errEl = document.getElementById("auth-error");
  const subEl = document.getElementById("auth-submit");
  const regEl = document.getElementById("auth-register");
  const user = userEl ? userEl.value.trim() : "";
  const pw = pwEl ? pwEl.value : "";
  if (!user || pw.length < 6) {
    if (errEl) errEl.textContent = "请输入账号和至少 6 位密码";
    return;
  }
  authBusy = true;
  if (subEl) subEl.disabled = true;
  if (regEl) regEl.disabled = true;
  if (errEl) errEl.textContent = register ? "正在注册…" : "正在登录…";
  try {
    const r = await fetch(GATEWAY + (register ? "/api/register" : "/api/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user, pw })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok || !d.token) throw new Error(d.msg || d.message || ("服务返回 " + r.status));
    try {
      const ownerKey = typeof OWNER_KEY !== "undefined" ? OWNER_KEY : "openmanus_owner";
      const prev = localStorage.getItem(ownerKey);
      if (prev && prev !== user && typeof chats !== "undefined") {
        chats = [];
        cur = null;
        cloudReady = false;
      }
      localStorage.setItem(ownerKey, user);
    } catch (e) {}
    setAuthToken(d.token);
    hideAuth();
    if (typeof toast === "function") toast(register ? "注册成功，已登录" : "登录成功");
    await loadCloudHistory();
    if (typeof loadModelCatalog === "function") loadModelCatalog(true);
    if (typeof checkStatus === "function") checkStatus(true);
  } catch (e) {
    if (errEl) errEl.textContent = e.message || "登录失败";
  } finally {
    authBusy = false;
    if (subEl) subEl.disabled = false;
    if (regEl) regEl.disabled = false;
  }
}
