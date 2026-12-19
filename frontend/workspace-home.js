/**
 * 聊天页与开发台共用同一个 Agent Registry 弹窗和 /api/agents/registry 数据源。
 * 聊天首页内容保持独立；登记簿只通过两个明确入口打开，不接管聊天区全局事件。
 */
function workspaceHomeHTML() {
  return '<div id="empty" class="workspace-home workspace-minimal-empty"></div>';
}

function workspaceAgentRegistryDialogHTML() {
  return `
    <dialog id="workspace-agent-dialog" aria-labelledby="workspace-agent-dialog-title">
      <style>
        #workspace-agent-dialog { width:min(760px,calc(100vw - 28px)); max-width:760px; max-height:min(820px,calc(100dvh - 28px)); padding:0; border:1px solid #3a3a3c; border-radius:14px; background:#18181b; color:#f4f4f5; box-shadow:0 24px 80px #0009; }
        #workspace-agent-dialog::backdrop { background:#0009; }
        #workspace-agent-dialog .workspace-agent-dialog-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 16px; border-bottom:1px solid #303036; }
        #workspace-agent-dialog .workspace-agent-dialog-head strong { font-size:14px; }
        #workspace-agent-dialog button { min-height:34px; padding:6px 11px; border:1px solid #3a3a3c; border-radius:8px; background:#2c2c2e; color:#f4f4f5; font-size:12px; }
        #workspace-agent-dialog button:hover { background:#3a3a3c; }
        #workspace-agent-dialog .workspace-agent-dialog-body { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.08fr); gap:12px; max-height:calc(100dvh - 100px); overflow:auto; padding:14px; }
        #workspace-agent-dialog .workspace-registry-form,#workspace-agent-dialog .workspace-registry-results { min-width:0; padding:13px; border:1px solid #303036; border-radius:10px; background:#202024; }
        #workspace-agent-dialog .workspace-registry-form { display:grid; gap:9px; align-content:start; }
        #workspace-agent-dialog label { display:grid; gap:5px; color:#a1a1aa; font-size:11px; }
        #workspace-agent-dialog input,#workspace-agent-dialog select { width:100%; min-height:36px; padding:7px 9px; border:1px solid #3a3a3c; border-radius:7px; background:#121214; color:#f4f4f5; font-size:12px; }
        #workspace-agent-dialog input::placeholder { color:#71717a; }
        #workspace-agent-dialog .workspace-registry-note,#workspace-agent-dialog .workspace-agent-feedback { color:#a1a1aa; font-size:10px; line-height:1.55; }
        #workspace-agent-dialog .workspace-registry-results-head { display:flex; justify-content:space-between; align-items:center; gap:8px; padding-bottom:9px; border-bottom:1px solid #303036; font-size:12px; }
        #workspace-agent-dialog #workspace-agent-list { display:grid; gap:8px; padding-top:9px; }
        #workspace-agent-dialog .workspace-agent-entry { display:flex; justify-content:space-between; gap:10px; padding:9px 0; border-bottom:1px solid #303036; }
        #workspace-agent-dialog .workspace-agent-entry-main { min-width:0; display:grid; gap:4px; overflow-wrap:anywhere; }
        #workspace-agent-dialog .workspace-agent-entry-main b { font-size:12px; }
        #workspace-agent-dialog .workspace-agent-entry-main span,#workspace-agent-dialog .workspace-agent-entry-main p,#workspace-agent-dialog .workspace-registry-empty { margin:0; color:#a1a1aa; font-size:10px; line-height:1.5; }
        #workspace-agent-dialog .workspace-agent-state { color:#d4d4d8!important; }
        #workspace-agent-dialog button:disabled { opacity:.55; cursor:wait; }
        @media(max-width:620px) { #workspace-agent-dialog .workspace-agent-dialog-body { grid-template-columns:1fr; } }
      </style>
      <div class="workspace-agent-dialog-head">
        <strong id="workspace-agent-dialog-title">Agent 登记簿</strong>
        <button type="button" id="workspace-agent-dialog-close" aria-label="关闭 Agent 登记簿">关闭</button>
      </div>
      <div class="workspace-agent-dialog-body">
        <form id="workspace-agent-form" class="workspace-registry-form">
          <label>Agent 名称<input name="name" maxlength="80" required placeholder="例如：代码审查 Agent"></label>
          <label>唯一 ID<input name="id" maxlength="64" required pattern="[a-z0-9][a-z0-9._-]{1,63}" placeholder="例如：code-reviewer"></label>
          <label>运行协议<select name="runtime"><option value="a2a">A2A</option><option value="mcp">MCP</option><option value="local">本地 Runtime</option></select></label>
          <label>能力声明<input name="capabilities" required placeholder="代码审查, 测试分析, 文档生成"></label>
          <label>说明（可选）<input name="description" maxlength="240" placeholder="Agent 的职责和适用任务"></label>
          <button type="submit">登记 Agent</button>
          <p class="workspace-registry-note">仅保存能力声明，不接收远程 URL、API Key 或其他凭据。所有新登记项均为未验证、不可调度。</p>
        </form>
        <section class="workspace-registry-results" aria-labelledby="workspace-agent-list-title">
          <div class="workspace-registry-results-head">
            <b id="workspace-agent-list-title">已登记的 Agent</b>
            <button type="button" id="workspace-agent-refresh">刷新</button>
          </div>
          <div id="workspace-agent-list" aria-live="polite"><p class="workspace-registry-empty">打开登记簿后读取 Agent…</p></div>
          <p id="workspace-agent-feedback" class="workspace-agent-feedback" role="status" aria-live="polite"></p>
        </section>
      </div>
    </dialog>`;
}

async function workspaceRegistryRequest(method, body) {
  if (!GATEWAY) throw new Error("当前页面未配置可用的 Worker 地址。");
  const options = {
    method,
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  };
  const response = await authFetch(GATEWAY + "/api/agents/registry", options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.msg || data.message || ("服务返回 " + response.status));
  return data;
}

async function workspaceLoadAgentRegistry(dialog) {
  const list = dialog && dialog.querySelector("#workspace-agent-list");
  if (!list) return;
  list.textContent = "正在读取…";
  try {
    const data = await workspaceRegistryRequest("GET");
    list.replaceChildren();
    const agents = Array.isArray(data.agents) ? data.agents : [];
    if (!agents.length) {
      const empty = document.createElement("p");
      empty.className = "workspace-registry-empty";
      empty.textContent = "还没有登记 Agent。登记后仍需完成协议握手和身份验证。";
      list.appendChild(empty);
      return;
    }
    for (const agent of agents) {
      const card = document.createElement("article");
      card.className = "workspace-agent-entry";
      const main = document.createElement("div");
      main.className = "workspace-agent-entry-main";
      const name = document.createElement("b");
      name.textContent = String(agent.name || "未命名 Agent");
      const meta = document.createElement("span");
      meta.textContent = String(agent.id || "") + " · " + String(agent.runtime || "").toUpperCase();
      const caps = document.createElement("p");
      caps.textContent = Array.isArray(agent.capabilities) ? agent.capabilities.join(" · ") : "";
      const state = document.createElement("span");
      state.className = "workspace-agent-state";
      state.textContent = "未验证 · 不可调度";
      main.append(name, meta, caps, state);
      if (agent.description) {
        const description = document.createElement("p");
        description.textContent = String(agent.description);
        main.appendChild(description);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "workspace-agent-remove";
      remove.textContent = "移除";
      remove.dataset.agentRemove = String(agent.id || "");
      card.append(main, remove);
      list.appendChild(card);
    }
  } catch (error) {
    list.textContent = "Agent 登记暂不可用：" + String(error && error.message || error);
  }
}

function workspaceInitAgentRegistry() {
  const openButtons = Array.from(document.querySelectorAll("#wb-agent-registry-open, #chat-agent-registry-open"));
  const unboundButtons = openButtons.filter(button => button.dataset.registryBound !== "true");
  if (!unboundButtons.length) return;
  unboundButtons.forEach(button => { button.dataset.registryBound = "true"; });
  if (!document.getElementById("workspace-agent-dialog")) {
    document.body.insertAdjacentHTML("beforeend", workspaceAgentRegistryDialogHTML());
  }
  const dialog = document.getElementById("workspace-agent-dialog");
  if (!dialog) return;
  const closeButton = dialog.querySelector("#workspace-agent-dialog-close");
  const close = () => {
    if (dialog.open) dialog.close();
    openButtons.forEach(button => button.setAttribute("aria-expanded", "false"));
  };
  unboundButtons.forEach(openButton => {
    openButton.addEventListener("click", () => {
      if (!dialog.open) dialog.showModal();
      openButtons.forEach(button => button.setAttribute("aria-expanded", "true"));
      workspaceLoadAgentRegistry(dialog);
    });
  });
  closeButton.addEventListener("click", close);
  dialog.addEventListener("close", () => openButtons.forEach(button => button.setAttribute("aria-expanded", "false")));
  dialog.addEventListener("click", async event => {
    if (event.target === dialog) { close(); return; }
    const target = event.target && event.target.closest ? event.target : null;
    if (!target || !dialog.contains(target)) return;
    if (target.id === "workspace-agent-refresh") {
      target.disabled = true;
      try { await workspaceLoadAgentRegistry(dialog); }
      finally { target.disabled = false; }
      return;
    }
    const remove = target.closest("[data-agent-remove]");
    if (remove) {
      if (!confirm("移除这个 Agent 的登记信息？")) return;
      remove.disabled = true;
      const feedback = dialog.querySelector("#workspace-agent-feedback");
      try {
        await workspaceRegistryRequest("DELETE", { id: remove.dataset.agentRemove });
        if (feedback) feedback.textContent = "登记已移除。";
        await workspaceLoadAgentRegistry(dialog);
      } catch (error) {
        remove.disabled = false;
        if (feedback) feedback.textContent = "移除失败：" + String(error && error.message || error);
      }
    }
  });
  dialog.addEventListener("submit", async event => {
    const form = event.target;
    if (!form || form.id !== "workspace-agent-form" || !dialog.contains(form)) return;
    event.preventDefault();
    const values = new FormData(form);
    const body = {
      id: String(values.get("id") || "").trim(),
      name: String(values.get("name") || "").trim(),
      runtime: String(values.get("runtime") || ""),
      capabilities: String(values.get("capabilities") || "").split(/[,，、;；]/).map(value => value.trim()).filter(Boolean),
      description: String(values.get("description") || "").trim()
    };
    const submit = form.querySelector('button[type="submit"]');
    const feedback = dialog.querySelector("#workspace-agent-feedback");
    if (submit) submit.disabled = true;
    if (feedback) feedback.textContent = "正在登记…";
    try {
      await workspaceRegistryRequest("POST", body);
      form.reset();
      if (feedback) feedback.textContent = "登记已保存；当前状态为未验证 / 不可调度。";
      await workspaceLoadAgentRegistry(dialog);
    } catch (error) {
      if (feedback) feedback.textContent = "登记失败：" + String(error && error.message || error);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", workspaceInitAgentRegistry, { once: true });
  else workspaceInitAgentRegistry();
  window.addEventListener("load", workspaceInitAgentRegistry, { once: true });
}
