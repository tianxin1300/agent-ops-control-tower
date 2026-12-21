/* github.js —— GitHub App 连接与仓库门禁管理模块 */
let ghAppStatusCache = null;
let ghAppStatusPromise = null;

async function ghAppRefresh(force = false, updateUI = true) {
  if (!force && ghAppStatusCache) return ghAppStatusCache;
  if (!force && ghAppStatusPromise) return ghAppStatusPromise;
  if (typeof authToken === "undefined" || !authToken) {
    return { ok: false, connected: false, message: "未登录" };
  }
  ghAppStatusPromise = authFetch(GATEWAY + "/api/github/app/status", { cache: "no-store" })
    .then(r => r.json().catch(() => ({ ok: false, msg: "GitHub 状态响应不是 JSON" })))
    .then(d => {
      ghAppStatusCache = d;
      ghAppStatusPromise = null;
      if (updateUI && typeof updateGithubUI === "function") updateGithubUI(d);
      return d;
    })
    .catch(err => {
      ghAppStatusPromise = null;
      const d = { ok: false, connected: false, message: err?.message || String(err) };
      ghAppStatusCache = d;
      if (updateUI && typeof updateGithubUI === "function") updateGithubUI(d);
      return d;
    });
  return ghAppStatusPromise;
}

function updateGithubUI(status) {
  const badge = document.getElementById("gh-status-badge");
  if (badge) {
    if (status && status.connected) {
      badge.textContent = "GitHub 已连接";
      badge.className = "gh-badge ok";
    } else {
      badge.textContent = "GitHub 未连接";
      badge.className = "gh-badge err";
    }
  }
}
