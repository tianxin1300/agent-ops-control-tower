/* studio.js —— 代码模式开关 + 改动预览面板（推 / 不推）
 *
 * 用法：在 index.html 里 </body> 前面加一行（只需加这一行，其余都在这个文件里）：
 *     <script src="studio.js"></script>
 *
 * 做四件事：
 *  1. 输入框上面加一个「代码模式」小药丸开关（颜色和旁边的「定位」药丸一致，手机上也在）。打开后，发给后端的每条聊天请求都带
 *     code_mode:true 和 code_project（聚合体 / 就医伴侣）。后端看到 code_mode 就一定进代码模式，不再猜你说了什么。
 *  2. 后端改完、生成了待推送的修改，就弹出「改动预览」面板：每处改动按 文件 + 行号 + 删除/新增 显示。
 *  3. 面板底下两个按钮：「推」→ 推到 GitHub；「不推」→ 丢弃。点一下就行，不用再打字回「推」。
 *  4. v108 防死循环：面板右上角「强制清空」一键清掉服务器里暂存的改动；发新消息时上一个没处理的预览自动收掉；
 *     10 分钟没点「推 / 不推」自动过期收掉。
 *
 * 后端接口（都要登录，沿用页面里的 authFetch / 登录 token）：
 *     GET  /api/code/pending          读取待推送的修改（带 left = 还剩多少毫秒过期）
 *     POST /api/code/confirm {yes}    yes:true = 推，yes:false = 不推
 *     POST /api/code/clear            强制清空（旧后端没有这个接口时，退回「不推」，效果一样）
 */
(function () {
  "use strict";
  if (window.__omStudio) return;

  var KEY_ON = "om_code_mode", KEY_PROJ = "om_code_project", PROJECTS = [];
  var state = { on: false, project: window.OM_CODE_PROJECT || "聚合体" };
  var requestedTaskId = "";
  var requestedTaskRepo = "";
  var requestedPanel = "terminal";
  try {
    var initialQuery = new URLSearchParams(window.location.search || "");
    requestedTaskId = String(initialQuery.get("task_id") || "").trim();
    requestedTaskRepo = String(initialQuery.get("repo") || "").trim();
    requestedPanel = initialQuery.get("panel") === "task" ? "task" : "terminal";
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(requestedTaskRepo)) state.project = requestedTaskRepo;
    if (requestedTaskId) window.__omActiveTaskId = requestedTaskId;
  } catch (e) {}
  var mcpMissingAttempts = 0;
  var panelState = "";   // "" | "pending"（等你点推/不推）| "result"（已出结果，等你关掉）
  var autoDebugTimer = null, mcpPollTimer = 0, mcpLastNotice = "";
  var runnerEventController = null, runnerEventKey = "", runnerLastSeq = 0;

  function ls(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) {}
    return null;
  }
  state.on = ls(KEY_ON) === "1";
  var saved = ls(KEY_PROJ); if (saved) state.project = saved;

  function gw() {
    try {
      if (typeof window !== "undefined" && window.GatewayClient && typeof window.GatewayClient.getBaseUrl === "function") return window.GatewayClient.getBaseUrl();
      return typeof GATEWAY !== "undefined" ? GATEWAY : "";
    } catch (e) { return ""; }
  }
  function loggedIn() {
    try {
      if (typeof window !== "undefined" && window.GatewayClient && typeof window.GatewayClient.isAuthenticated === "function") return window.GatewayClient.isAuthenticated();
      return typeof authToken === "undefined" ? true : !!authToken;
    } catch (e) { return true; }
  }
  // 开发台 API 统一走主聊天 authFetch；仅在主入口尚未就绪时回退到同一 GatewayClient。
  function api(path, opt) {
    if (typeof authFetch === "function") return authFetch(gw() + path, opt || {});
    if (typeof window !== "undefined" && window.GatewayClient && typeof window.GatewayClient.fetch === "function") {
      return window.GatewayClient.fetch(path, opt || {});
    }
    return Promise.reject(new Error("主聊天认证入口尚未初始化，开发台请求已停止。"));
  }
  function loadProjects(refreshStatus) {
    if (!loggedIn()) return Promise.resolve();
    var statusRequest = refreshStatus ? ghAppRefresh(true, false) : (ghAppStatusPromise || ghAppRefresh(true, false));
    var githubRepos = [];
    return Promise.resolve(statusRequest).then(function (status) {
      if (!status || status.ok !== true || !status.connected) throw new Error("GitHub App 未连接；请先在主聊天页连接 GitHub。");
      var selected = new Set((Array.isArray(status.selected_repository_ids) ? status.selected_repository_ids : []).map(String));
      githubRepos = (Array.isArray(status.repositories) ? status.repositories : []).filter(function (repo) {
        return repo && selected.has(String(repo.id)) && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(repo.full_name || ""));
      });
      return api("/api/code/projects", { cache: "no-store" }).then(function (response) {
        return response.json().catch(function () { return { ok: false, msg: "项目列表响应不是 JSON" }; });
      });
    }).then(function (data) {
      if (!data || data.ok !== true || !Array.isArray(data.projects)) throw new Error((data && data.msg) || "读取 Worker 代码访问仓库失败");
      var codeByName = new Map(data.projects.filter(function (project) {
        return project && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(project.repo || ""));
      }).map(function (project) { return [String(project.repo).toLowerCase(), project]; }));
      PROJECTS = githubRepos.filter(function (repo) { return codeByName.has(String(repo.full_name).toLowerCase()); })
        .map(function (repo) { return codeByName.get(String(repo.full_name).toLowerCase()); });
      if (sel) {
        sel.replaceChildren();
        githubRepos.forEach(function (repo) {
          var project = codeByName.get(String(repo.full_name).toLowerCase());
          var option = el("option", "", project
            ? String(project.label || project.repo) + " · " + project.repo
            : String(repo.full_name) + " · 代码访问未启用");
          option.value = String(repo.full_name);
          option.disabled = !project;
          sel.appendChild(option);
        });
        var selectedProject = PROJECTS.find(function (project) { return project.repo === state.project || project.label === state.project; }) || PROJECTS[0];
        state.project = selectedProject ? selectedProject.repo : "";
        sel.value = state.project;
        sel.disabled = !selectedProject;
        if (selectedProject) ls(KEY_PROJ, state.project);
      }
      if (!PROJECTS.length) {
        state.on = false; ls(KEY_ON, "0");
        if (box) box.disabled = true;
        if (hintEl) hintEl.textContent = githubRepos.length
          ? "GitHub 已连接 · 已授权仓库 " + githubRepos.length + " 个，但未通过 GitHub App Installation 仓库访问门禁"
          : "GitHub 已连接，但尚未选择授权仓库";
        syncToggle();
      } else {
        if (box) box.disabled = false;
        if (hintEl) hintEl.textContent = "GitHub 已连接 · 已授权仓库 " + githubRepos.length + " 个 · Agent 可访问 " + PROJECTS.length + " 个";
        syncToggle();
      }
    }).catch(function (error) {
      PROJECTS = [];
      state.on = false; ls(KEY_ON, "0");
      if (sel) { sel.replaceChildren(); sel.disabled = true; }
      if (box) box.disabled = true;
      if (hintEl) hintEl.textContent = "GitHub/代码仓库状态读取失败：" + (error && error.message || error);
      syncToggle();
      toast("开发台 GitHub 仓库状态读取失败，已禁用代码模式");
    });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;   // 一律用 textContent：后端返回的代码里就算有 <script>，也只会当文字显示
    return n;
  }

  /* ---------- 样式已统一迁移至 /studio-components.css 与 /visual-system.css ---------- */

  /* ---------- 小提示 ---------- */
  var toastTimer = 0;
  function toast(msg) {
    var t = document.getElementById("om-toast");
    if (!t) { t = el("div"); t.id = "om-toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }

  /* ---------- 开关：输入框上面的一行小药丸 ---------- */
  var box = null, sel = null, hintEl = null, hint0 = null;
  function syncToggle() {
    if (!box) return;
    box.classList.toggle("om-on", state.on);
    box.setAttribute("aria-pressed", state.on ? "true" : "false");
    box.title = state.on ? "代码模式：开。点一下关闭" : "代码模式：关。打开后，发的消息会直接进入「改代码 → 预览 → 推 / 不推」流程";
    if (sel) sel.hidden = !state.on;
    if (hintEl) hintEl.hidden = !state.on;
    var inp = document.getElementById("inp");
    if (inp) { if (hint0 === null) hint0 = inp.getAttribute("placeholder") || ""; inp.setAttribute("placeholder", state.on ? "代码模式：说想改什么…" : hint0); }
  }
  var ghAppPanel = null, ghAppStatus = null, ghAppRepos = [], ghAppSelected = [], ghAppConnected = false, ghAppConnectButton = null, ghAppSavedNotice = null, ghAppSavedNoticeTimer = 0, ghAppStatusPromise = null, ghAppStatusValue = null, ghAppStatusAt = 0, ghAppUnauthorizedUntil = 0, ghAppRetryAt = 0, ghAppBackoffMs = 5000;
  function ghAppUpdateButtonLabel() {
    if (!ghAppConnectButton) return;
    var selectedCount = ghAppSelected.length;
    ghAppConnectButton.replaceChildren(el("span", "om-github-button-text", ghAppConnected ? "GitHub 仓库 " + selectedCount : "连接 GitHub"));
    ghAppConnectButton.setAttribute("aria-label", ghAppConnected
      ? "GitHub 仓库，已选 " + selectedCount + " 个"
      : "连接 GitHub App 并管理授权仓库");
  }
  function ghAppShowSavedNotice(count) {
    if (!ghAppSavedNotice) return;
    ghAppSavedNotice.textContent = "已保存 " + count + " 个仓库";
    ghAppSavedNotice.hidden = false;
    clearTimeout(ghAppSavedNoticeTimer);
    ghAppSavedNoticeTimer = setTimeout(function () {
      if (ghAppSavedNotice) ghAppSavedNotice.hidden = true;
    }, 2000);
  }
  function ghAppMessage(message, href) {
    if (!ghAppStatus) return;
    ghAppStatus.replaceChildren(document.createTextNode(String(message || "")));
    if (href && String(href).startsWith("https://github.com/")) {
      ghAppStatus.appendChild(document.createTextNode(" · "));
      var link = el("a", "", "查看 Relay Run"); link.href = href; link.target = "_blank"; link.rel = "noopener noreferrer";
      ghAppStatus.appendChild(link);
    }
  }
  function ghAppRefresh(quiet, updatePanel) {
    var updateUi = updatePanel !== false;
    var now = Date.now();
    if (ghAppStatusPromise) return ghAppStatusPromise;
    if (quiet && (document.hidden || now < ghAppUnauthorizedUntil || now < ghAppRetryAt)) return Promise.resolve(ghAppStatusValue);
    if (quiet && ghAppStatusValue && now - ghAppStatusAt < 60000) return Promise.resolve(ghAppStatusValue);
    if (updateUi && ghAppPanel) ghAppPanel.hidden = false;
    if (updateUi && ghAppConnectButton) ghAppConnectButton.setAttribute("aria-expanded", "true");
    if (updateUi) ghAppMessage("服务端状态：正在查询 GitHub App Installation…");
    var request = api("/api/github/app/status", { cache: "no-store", rawUnauthorized: true }).then(function (r) {
      if (r.status === 401) {
        ghAppStatusValue = null;
        ghAppUnauthorizedUntil = Date.now() + 300000;
        throw Object.assign(new Error("GitHub 授权状态返回 HTTP 401；自动重试已暂停 5 分钟。"), { status: 401 });
      }
      if (!r.ok) throw Object.assign(new Error("GitHub 授权状态返回 HTTP " + r.status), { status: r.status });
      return r.json().catch(function () { throw new Error("GitHub 状态响应无法解析（HTTP " + r.status + "）"); });
    }).then(function (j) {
      if (!j || !j.ok) throw new Error(j && j.msg || "GitHub 授权状态读取失败");
      ghAppConnected = !!j.connected;
      ghAppRepos = Array.isArray(j.repositories) ? j.repositories : [];
      ghAppSelected = Array.isArray(j.selected_repository_ids) ? j.selected_repository_ids.map(String) : [];
      ghAppStatusValue = j; ghAppStatusAt = Date.now();
      ghAppUnauthorizedUntil = 0; ghAppRetryAt = 0; ghAppBackoffMs = 5000;
      if (updateUi && ghAppConnectButton) {
        ghAppUpdateButtonLabel();
        ghAppConnectButton.setAttribute("aria-expanded", "true");
      }
      if (updateUi && ghAppPanel) {
        ghAppPanel.hidden = false;
        ghAppRender(j);
      }
      if (updateUi) {
        var names = ghAppRepos.map(function (repo) { return repo.full_name; }).filter(Boolean);
        ghAppMessage(ghAppConnected
          ? "服务端状态：已安装 · GitHub 账号 @" + (j.account && j.account.login || "unknown") +
            " · Installation 授权仓库 " + ghAppRepos.length + " 个 · 聚合体已选 " + ghAppSelected.length +
            " 个" + (names.length ? "：" + names.join("、") : "")
          : "服务端状态：未安装（当前聚合体账号没有可用的 GitHub App Installation）");
      }
      return j;
    }).catch(function (e) {
      if (!e || e.status !== 401) {
        ghAppRetryAt = Date.now() + ghAppBackoffMs;
        ghAppBackoffMs = Math.min(300000, ghAppBackoffMs * 2);
      }
      if (updateUi) {
        if (ghAppPanel) ghAppPanel.hidden = false;
        ghAppMessage("服务端状态：查询失败 · " + (e && e.message || e));
        if (!quiet) toast("GitHub Installation 状态查询失败");
      }
      return null;
    }).finally(function () {
      if (ghAppStatusPromise === request) ghAppStatusPromise = null;
    });
    ghAppStatusPromise = request;
    return request;
  }
  // One shared GitHub App status reader for the main chat, code mode and Workbench.
  // Workbench forces a fresh read without opening or otherwise changing the main-chat panel.
  function ghAppResumeAfterInstall() {
    // Installation 状态属于服务端持久状态；每次页面初始化/刷新都主动读取，
    // 不依赖 GitHub 是否把浏览器自动带回并附加 query 参数。
    return ghAppRefresh(false);
  }
  function ghAppRender(data) {
    if (!ghAppPanel) return;
    ghAppPanel.replaceChildren();
    if (ghAppStatus) ghAppPanel.appendChild(ghAppStatus);
    ghAppMessage(data.connected && data.account ? "已连接 @" + data.account.login + " · Installation 仓库 " + ghAppRepos.length + " 个" : "尚未连接 GitHub App");
    if (!data.connected) {
      ghAppPanel.appendChild(el("div", "om-meta", "点击“连接 GitHub”，在 GitHub 安装页选择允许此应用访问的仓库。"));
      return;
    }
    var list = el("div", "om-github-repo-list");
    ghAppRepos.forEach(function (repo) {
      var row = el("div", "om-github-repo-row"); row.style.cssText = "display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--line,#ddd)";
      var label = el("label", ""); label.style.cssText = "display:flex;align-items:center;gap:8px;min-width:0;flex:1";
      var check = el("input"); check.type = "checkbox"; check.checked = ghAppSelected.indexOf(String(repo.id)) >= 0;
      check.setAttribute("aria-label", "授权仓库 " + repo.full_name);
      check.addEventListener("change", function () {
        var id = String(repo.id);
        ghAppSelected = check.checked ? ghAppSelected.concat([id]) : ghAppSelected.filter(function (x) { return x !== id; });
        run.disabled = !check.checked || !data.selected_repository_ids.map(String).includes(id);
      });
      label.appendChild(check); label.appendChild(el("span", "", repo.full_name)); row.appendChild(label);
      var run = el("button", "om-refresh", "运行验证"); run.type = "button";
      run.disabled = ghAppSelected.indexOf(String(repo.id)) < 0;
      run.addEventListener("click", function () {
        if (run.disabled) return;
        run.disabled = true; ghAppMessage("正在触发 " + repo.full_name + " 的受控 Relay…");
        api("/api/github/app/dispatch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repository_id: String(repo.id), target_ref: repo.default_branch || "main" }) })
          .then(function (r) { return r.json().catch(function () { return { ok: false, msg: "调度响应无法解析（HTTP " + r.status + "）" }; }); })
          .then(function (result) { ghAppMessage(result && result.ok ? result.message : (result && result.msg || "Relay 触发失败"), result && result.relay_run_url); run.disabled = false; })
          .catch(function (error) { ghAppMessage("Relay 触发失败：" + (error && error.message || error)); run.disabled = false; });
      });
      row.appendChild(run); list.appendChild(row);
    });
    ghAppPanel.appendChild(list);
    var save = el("button", "om-refresh", "保存授权仓库"); save.type = "button";
    save.addEventListener("click", function () {
      save.disabled = true; ghAppMessage("正在保存仓库选择…");
      var saveUrl = new URL("/api/github/app/repositories", gw() || window.location.origin).toString();
      api("/api/github/app/repositories", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ selected_repository_ids: ghAppSelected }) })
        .then(function (r) {
          return r.json().catch(function () { return { ok: false, msg: "保存响应不是有效 JSON", http_status: r.status }; })
            .then(function (result) { result.http_status = r.status; return result; });
        })
        .then(function (result) {
          if (!result || !result.ok) {
            var detail = "HTTP " + (result && result.http_status || "未知") + " · " + (result && result.msg || "保存失败");
            if (result && result.request_id) detail += " · 请求 ID " + result.request_id;
            throw new Error(detail);
          }
          ghAppSelected = Array.isArray(result.selected_repository_ids) ? result.selected_repository_ids.map(String) : ghAppSelected.slice();
          if (ghAppConnectButton) {
            ghAppUpdateButtonLabel();
            ghAppConnectButton.setAttribute("aria-expanded", "false");
          }
          if (ghAppPanel) ghAppPanel.hidden = true;
          ghAppShowSavedNotice(ghAppSelected.length);
        }).catch(function (error) {
          var detail = error && error.message || String(error);
          ghAppMessage("保存失败：PUT " + saveUrl + "；未获得成功响应。若错误为网络层 Load failed，通常表示浏览器拦截了跨域预检或连接失败。详情：" + detail);
        })
        .finally(function () { save.disabled = false; });
    });
    ghAppPanel.appendChild(save);
  }
  var ghAppLastTouchAt = 0;
  function activateGitHubConnect(event) {
    if (event && event.type === "touchend") {
      if (event.cancelable) event.preventDefault();
      ghAppLastTouchAt = Date.now();
    } else if (event && event.type === "click" && Date.now() - ghAppLastTouchAt < 800) {
      return; // suppress the synthetic click following the touchend activation
    }
    if (!ghAppConnectButton || ghAppConnectButton.disabled) return;
    if (ghAppConnected) {
      ghAppPanel.hidden = !ghAppPanel.hidden;
      ghAppConnectButton.setAttribute("aria-expanded", ghAppPanel.hidden ? "false" : "true");
      ghAppUpdateButtonLabel();
      ghAppMessage(ghAppPanel.hidden ? "GitHub 仓库面板已收起" : "正在刷新 GitHub 授权仓库…");
      if (!ghAppPanel.hidden) ghAppRefresh(false);
      return;
    }
    ghAppConnectButton.disabled = true;
    ghAppConnectButton.setAttribute("aria-busy", "true");
    ghAppConnectButton.textContent = "正在连接 GitHub…";
    ghAppMessage("正在请求 GitHub 用户授权并查找现有安装…");
    api("/api/github/app/install", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
      .then(function (r) { return r.json().catch(function () { return { ok: false, msg: "连接响应无法解析" }; }); })
      .then(function (j) {
        if (!j || !j.ok || !String(j.install_url || "").startsWith("https://")) throw new Error(j && j.msg || "GitHub 后端安装入口无效");
        var launch = new URL(j.install_url);
        var gatewayOrigin = new URL(gw() || window.location.origin).origin;
        if (launch.origin !== gatewayOrigin || launch.pathname !== "/api/github/app/install" || !launch.searchParams.get("ticket")) throw new Error("GitHub 后端安装入口校验失败");
        ghAppMessage("正在进入聚合体后端授权入口…");
        window.location.assign(launch.toString());
      }).catch(function (error) {
        ghAppMessage("连接 GitHub 失败：" + (error && error.message || error));
      }).finally(function () {
        ghAppConnectButton.disabled = false;
        ghAppConnectButton.removeAttribute("aria-busy");
        if (!ghAppConnected) ghAppUpdateButtonLabel();
      });
  }

  function mountGitHubApp(toolbarBar) {
    ghAppConnectButton = el("button", "om-refresh om-github-connect-button", "连接 GitHub");
    ghAppConnectButton.id = "om-github-connect";
    ghAppConnectButton.type = "button";
    ghAppConnectButton.setAttribute("aria-label", "连接 GitHub App 并管理授权仓库");
    ghAppConnectButton.setAttribute("aria-expanded", "false");
    ghAppPanel = el("div", "om-github-app-panel"); ghAppPanel.hidden = true; ghAppPanel.style.cssText = "width:100%;max-height:42vh;overflow:auto;padding:10px;border:1px solid var(--line,#ddd);border-radius:10px;background:var(--panel,#fff)";
    ghAppStatus = el("div", "om-meta"); ghAppStatus.setAttribute("role", "status"); ghAppStatus.setAttribute("aria-live", "polite");
    ghAppPanel.appendChild(ghAppStatus);
    ghAppConnectButton.addEventListener("click", activateGitHubConnect);
    ghAppConnectButton.addEventListener("touchend", activateGitHubConnect, { passive: false });
    ghAppSavedNotice = el("div", "om-meta");
    ghAppSavedNotice.setAttribute("role", "status");
    ghAppSavedNotice.setAttribute("aria-live", "polite");
    ghAppSavedNotice.style.cssText = "padding:4px 2px";
    ghAppSavedNotice.hidden = true;
    toolbarBar.appendChild(ghAppConnectButton);
    toolbarBar.appendChild(ghAppSavedNotice);
    toolbarBar.appendChild(ghAppPanel);
    ghAppResumeAfterInstall();
  }

  function mountToggle() {
    if (document.getElementById("om-code-toggle")) return;
    box = el("button", "om-chip"); box.id = "om-code-toggle"; box.type = "button";
    box.appendChild(document.createElement("i")); box.appendChild(el("span", "", "代码模式"));
    sel = el("select"); sel.id = "om-code-project"; sel.setAttribute("aria-label", "代码模式要改的项目"); sel.disabled = true;
    sel.value = state.project;
    hintEl = el("span", "om-hint", "改完先预览，点「推」才推");
    var bothBtn = el("button", "", "同时启动"); bothBtn.id = "om-both-start"; bothBtn.type = "button";
    var bothStatus = el("span", ""); bothStatus.id = "om-both-status"; bothStatus.setAttribute("role", "status"); bothStatus.setAttribute("aria-live", "polite");
    var historyBtn = el("button", "om-refresh", "历史版本"); historyBtn.type = "button"; historyBtn.addEventListener("click", showHistory);
    bothBtn.addEventListener("click", startBoth);
    sel.addEventListener("change", function () { state.project = sel.value; ls(KEY_PROJ, state.project); currentPending = null; hide(); toast("代码模式：现在改「" + state.project + "」"); refreshPending(true); });
    box.addEventListener("click", function () {
      if (state.on) {
        state.on = false; ls(KEY_ON, "0"); syncToggle();
        toast("代码模式已关：回到普通聊天"); hide();
        return;
      }
      state.on = true; ls(KEY_ON, "1"); syncToggle();
      loadProjects(true).then(function () {
        if (!state.on) return;
        if (!PROJECTS.length) {
          state.on = false; ls(KEY_ON, "0"); syncToggle();
          toast("当前没有同时通过 GitHub 授权与 Worker 代码访问门禁的仓库");
          return;
        }
        toast("代码模式已开：之后每条消息都直接改「" + state.project + "」的代码");
        check();
      });
    });
    var toolbar = document.getElementById("composer-toolbar");
    var inner = document.getElementById("composer-inner");
    if (toolbar || inner) {
      var bar = el("div"); bar.id = "om-code-bar"; bar.appendChild(box); bar.appendChild(sel); bar.appendChild(hintEl); bar.appendChild(bothBtn); bar.appendChild(historyBtn); bar.appendChild(bothStatus);
      mountGitHubApp(bar);
      if (toolbar) toolbar.insertBefore(bar, toolbar.firstChild);
      else inner.insertBefore(bar, inner.firstChild);   // 放在输入框区域最上面；输入框收起时它也跟着收起
    } else { box.classList.add("om-float"); document.body.appendChild(box); document.body.appendChild(sel); sel.style.cssText = "position:fixed;left:130px;bottom:94px;z-index:999"; }   // 页面上没有输入框区域时的备用位置
    syncToggle();
  }

  /* ---------- 主页「同时启动」事件按钮：直接触发 Pages + Worker 后端任务 ---------- */
  var bothPollTimer = 0, bothBusy = false, bothButton = null, bothStatusNode = null;
  function setBothStatus(message, href) {
    if (!bothStatusNode) return;
    while (bothStatusNode.firstChild) bothStatusNode.removeChild(bothStatusNode.firstChild);
    bothStatusNode.appendChild(document.createTextNode(String(message || "")));
    if (href && /^https:\/\//.test(href)) {
      bothStatusNode.appendChild(document.createTextNode(" · "));
      var a = el("a", "", "查看 Actions"); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
      bothStatusNode.appendChild(a);
    }
  }
  function bothStateLabel(j) {
    var runs = Array.isArray(j && j.runs) ? j.runs : [];
    var parts = runs.map(function (r) {
      var name = r.kind === "worker" ? "Worker" : "Pages";
      var status = r.conclusion || r.status || "queued";
      return name + "：" + status;
    });
    return (j.state || j.status || "queued") + (parts.length ? "（" + parts.join("；") + "）" : "");
  }
  function refreshBothStatus(quiet) {
    return api("/api/code/both", { method: "GET", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return { ok: false, msg: "状态响应无法解析（HTTP " + r.status + "）" }; }); })
      .then(function (j) {
        if (!j || !j.ok) { if (!quiet) setBothStatus(j && j.msg || "读取部署状态失败"); return null; }
        var id = j.request_id || j.run_id || "任务编号暂不可用";
        setBothStatus("任务 " + id + " · " + bothStateLabel(j), j.actions_url || j.run_url);
        if (j.state === "success" || j.state === "failure") {
          if (bothPollTimer) clearInterval(bothPollTimer);
          bothPollTimer = 0;
          if (bothButton) { bothButton.disabled = false; bothButton.textContent = "同时启动"; }
        } else if (!bothPollTimer) {
          bothPollTimer = setInterval(function () { refreshBothStatus(true); }, 5000);
        }
        return j;
      })
      .catch(function (e) { if (!quiet) setBothStatus("状态读取失败：" + (e && e.message || e)); return null; });
  }
  function startBoth() {
    if (bothBusy) return;
    if (!window.confirm("同时启动会触发 Pages + Worker 生产部署到 main，可能更新线上网站和 Worker。临时分支请使用独立 Preview。确认继续？")) return;
    if (bothButton) { bothButton.disabled = true; bothButton.textContent = "启动中…"; }
    bothBusy = true; setBothStatus("正在请求后端启动 Pages + Worker…");
    api("/api/code/both", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ref: "main", confirm_production: true }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, msg: "服务器返回非 JSON 响应（HTTP " + r.status + "）" }; }); })
      .then(function (j) {
        if (!j || !j.ok) {
          setBothStatus((j && j.msg) || "同时启动失败" + (j && j.active_request_id ? " · 现有任务 " + j.active_request_id : ""));
          if (bothButton) { bothButton.disabled = false; bothButton.textContent = "同时启动"; }
          return;
        }
        var id = j.request_id || j.run_id || "任务编号暂不可用";
        setBothStatus("已提交任务 " + id + " · " + bothStateLabel(j), j.actions_url || j.run_url);
        if (!bothPollTimer && j.state !== "success" && j.state !== "failure") {
          bothPollTimer = setInterval(function () { refreshBothStatus(true); }, 5000);
        }
        refreshBothStatus(true);
      })
      .catch(function (e) {
        setBothStatus("启动请求失败：" + (e && e.message || e));
        if (bothButton) { bothButton.disabled = false; bothButton.textContent = "同时启动"; }
      })
      .finally(function () { bothBusy = false; if (bothButton && bothButton.textContent === "启动中…") { bothButton.disabled = false; bothButton.textContent = "同时启动"; } });
  }

  /* ---------- 开着代码模式时，聊天请求带上 code_mode ---------- */
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try {
      var url = typeof input === "string" ? input : (input && input.url) || "";
      if (state.on && /\/v1\/chat\/completions(?:[?#]|$)/.test(url) && init && typeof init.body === "string") {
        var b = JSON.parse(init.body);
        b.code_mode = true; b.code_project = state.project; b.task_mode = "code";
        if (panelState === "pending") hide();   // v108：新消息一发出，上一个没处理的预览就收掉（后端同时把它从 KV 里丢掉）
        var p = realFetch(input, Object.assign({}, init, { body: JSON.stringify(b) }));
        var after = function () { setTimeout(check, 300); };
        p.then(function (r) { try { r.clone().text().then(after, after); } catch (e) { after(); } }, function () {});
        return p;
      }
    } catch (e) { /* 改写失败就原样发，别影响正常聊天 */ }
    return realFetch(input, init);
  };

  /* ---------- 改动预览面板 ---------- */
  var panel = null, stEl = null, yesBtn = null, noBtn = null, fcBtn = null, footer = null, closeTimer = 0, expTimer = 0, reopenBtn = null, currentPending = null, panelCollapsed = false, refreshBusy = false;
  function ensurePanel() {
    if (panel) return panel;
    panel = el("div"); panel.id = "om-code-panel"; panel.hidden = true;
    panel.setAttribute("role", "region"); panel.setAttribute("aria-label", "代码改动预览");
    document.body.appendChild(panel);
    reopenBtn = el("button", ""); reopenBtn.id = "om-code-reopen"; reopenBtn.type = "button"; reopenBtn.textContent = "▤ 查看待处理改动"; reopenBtn.setAttribute("aria-label", "重新打开代码改动预览");
    reopenBtn.addEventListener("click", function () { panelCollapsed = false; if (currentPending) render(currentPending); else refreshPending(true); });
    document.body.appendChild(reopenBtn);
    return panel;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function hide() { clearTimeout(closeTimer); clearTimeout(expTimer); clearTimeout(autoDebugTimer); if (panel) panel.hidden = true; if (reopenBtn) reopenBtn.classList.remove("on"); panelState = ""; panelCollapsed = false; currentPending = null; }
  function collapse() { clearTimeout(closeTimer); if (panel) panel.hidden = true; if (reopenBtn) reopenBtn.classList.add("on"); panelCollapsed = true; }
  function refreshPending(quiet) {
    if (refreshBusy) return Promise.resolve(); refreshBusy = true;
    if (stEl && !quiet) say("正在刷新待处理改动…");
    return api("/api/code/pending?repo=" + encodeURIComponent(state.project), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok && j.pending && j.pending.edits && j.pending.edits.length) {
        currentPending = j.pending; render(j.pending);
        if (panelCollapsed) { panel.hidden = true; if (reopenBtn) reopenBtn.classList.add("on"); }
        if (["verifying", "repairing", "rolling_back"].includes(j.pending.status)) {
          clearTimeout(autoDebugTimer); autoDebugTimer = setTimeout(check, 2500);
        } else clearTimeout(autoDebugTimer);
      } else {
        currentPending = null; hide();
        if (j && j.auto_debug_result) toast(j.auto_debug_result.message || "自动修复失败，本次临时分支已回滚。");
        else if (!quiet) toast("当前没有待处理的改动");
      }
    }).catch(function (e) { if (!quiet) toast("刷新失败：" + (e && e.message || e)); })
      .finally(function () { refreshBusy = false; });
  }
  function linkify(node, text) {   // 文字里的网址变成可点的链接（只处理 http / https）
    clear(node);
    String(text).split(/(https?:\/\/[^\s]+)/).forEach(function (part) {
      if (/^https?:\/\//.test(part)) { var a = el("a", "", part); a.href = part; a.target = "_blank"; a.rel = "noopener noreferrer"; node.appendChild(a); }
      else if (part) node.appendChild(document.createTextNode(part));
    });
  }
  function diffBox(old, nw) {
    var pre = el("div", "om-diff");
    String(old).split("\n").forEach(function (l) { pre.appendChild(el("div", "om-del", "- " + l)); });
    String(nw).split("\n").forEach(function (l) { pre.appendChild(el("div", "om-add", "+ " + l)); });
    return pre;
  }
  var fileDecision = {}, conflictChoices = {};
  function selectedPaths() { return Object.keys(fileDecision).filter(function (p) { return fileDecision[p] !== false; }); }
  function loadHistory(host) {
    api("/api/code/history?repo=" + encodeURIComponent(state.project), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (j) {
      clear(host);
      (j.history || []).filter(function (h) { return h && h.commit_sha; }).slice(0, 30).forEach(function (h) {
        var row = el("div", "om-history-row");
        row.appendChild(el("span", "", (h.commit_sha || "").slice(0, 12) + " · " + (h.at || "时间未知") + " · " + (h.summary || "代码修改") + " · " + (h.files || []).join(", ")));
        var b = el("button", "", "回滚"); b.type = "button";
        b.addEventListener("click", function () {
          if (!window.confirm("确定创建新回滚提交，恢复到这个版本之前的文件内容？不会重写或删除 main 历史。")) return;
          b.disabled = true;
          api("/api/code/rollback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: h.id, repo: String(h.repo || state.project) }) })
            .then(function (x) { return x.json(); }).then(function (d) { toast(d.reply || d.msg || (d.ok ? "回滚提交已创建" : "回滚失败")); if (d.ok) loadHistory(host); else b.disabled = false; })
            .catch(function () { b.disabled = false; toast("回滚请求失败，结果未确认"); });
        });
        row.appendChild(b); host.appendChild(row);
      });
      if (!(j.history || []).some(function (h) { return h && h.commit_sha; })) host.appendChild(el("div", "om-meta", "暂无已推送版本"));
    }).catch(function () { clear(host); host.appendChild(el("div", "om-meta", "历史版本读取失败")); });
  }
  function showHistory() {
    var root = ensurePanel(); clear(root); panelState = "history";
    var head = el("div", "om-ph"); head.appendChild(el("strong", "", "历史版本"));
    var close = el("button", "om-x", "×"); close.type = "button"; close.addEventListener("click", hide); head.appendChild(close); root.appendChild(head);
    var list = el("div", "om-history"); list.style.maxHeight = "60vh"; root.appendChild(list); loadHistory(list); root.hidden = false;
  }
  function loadTree(host, p, body) {
    var search = el("input"); search.placeholder = "搜索文件…"; search.setAttribute("aria-label", "搜索文件"); host.appendChild(search);
    var list = el("div"); host.appendChild(list); var files = [];
    api("/api/code/tree?repo=" + encodeURIComponent(p.repo || "") + "&ref=" + encodeURIComponent(p.branch || p.baseBranch || "main"), { cache: "no-store" })
      .then(function (r) { return r.json(); }).then(function (j) { if (!j || !j.ok) throw new Error(j && j.msg || "读取失败"); files = j.files || []; paint(); })
      .catch(function () { list.appendChild(el("div", "om-meta", "文件树读取失败")); });
    function paint() {
      clear(list); var q = search.value.trim().toLowerCase();
      files.filter(function (x) { return !q || x.toLowerCase().indexOf(q) >= 0; }).slice(0, 500).forEach(function (f) {
        var b = el("button", "", "▸ " + f); b.type = "button";
        b.addEventListener("click", function () {
          var cards = body.querySelectorAll(".om-edit"), target = null;
          Array.prototype.forEach.call(cards, function (card) { if (card.dataset.file === f) target = card; });
          if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
        });
        list.appendChild(b);
      });
    }
    search.addEventListener("input", paint);
  }
  function renderConflicts(items) {
    var root = ensurePanel(), old = root.querySelector(".om-conflicts"); if (old) old.remove();
    var box = el("div", "om-history om-conflicts"); box.appendChild(el("strong", "", "冲突合并"));
    (items || []).forEach(function (c) {
      var row = el("div", "om-history-row"); row.appendChild(el("span", "", c.path));
      ["mine", "theirs", "merge"].forEach(function (choice) {
        var b = el("button", conflictChoices[c.path] && conflictChoices[c.path].choice === choice ? "om-picked" : "", choice === "mine" ? "我的" : choice === "theirs" ? "对方版本" : "手动合并");
        b.type = "button";
        b.addEventListener("click", function () {
          var content = choice === "merge" ? window.prompt("请输入该文件完整的合并内容", c.merge || c.mine || c.theirs || "") : "";
          if (choice === "merge" && content === null) return;
          conflictChoices[c.path] = { choice: choice, content: content || "" }; renderConflicts(items);
        });
        row.appendChild(b);
      });
      box.appendChild(row);
    });
    root.appendChild(box);
  }
  function render(p) {
    clearTimeout(closeTimer); clearTimeout(expTimer);
    currentPending = p; fileDecision = {}; (p.edits || []).forEach(function (e) { fileDecision[e.path] = true; });
    var root = ensurePanel(); clear(root); panelState = "pending";
    var head = el("div", "om-ph");
    head.appendChild(el("strong", "", "改动预览"));
    head.appendChild(el("span", "om-meta", (p.project || state.project) + " · " + p.branch + " · " + p.edits.length + " 处"));
    if (p.preview_url) { var pl = el("a", "om-preview-link", "当前线上预览 · 共用登录"); pl.href = p.preview_url; pl.target = "_blank"; pl.rel = "noopener noreferrer"; pl.title = "打开当前生产站点；不会加载过期的临时 Pages 预览"; head.appendChild(pl); }
    var refreshBtn = el("button", "om-refresh", "刷新 ↻"); refreshBtn.type = "button"; refreshBtn.addEventListener("click", function () { refreshPending(false); }); head.appendChild(refreshBtn);
    var touchY = null; head.addEventListener("touchstart", function (ev) { if (ev.touches && ev.touches.length === 1) touchY = ev.touches[0].clientY; }, {passive:true});
    head.addEventListener("touchend", function (ev) { if (touchY == null || !ev.changedTouches || !ev.changedTouches.length) return; var dy = ev.changedTouches[0].clientY - touchY; touchY = null; if (Math.abs(dy) > 42) refreshPending(false); }, {passive:true});
    fcBtn = el("button", "om-fc", "强制清空"); fcBtn.type = "button"; fcBtn.title = "删除本次临时分支并清除待处理记录"; fcBtn.addEventListener("click", forceClear); head.appendChild(fcBtn);
    var x = el("button", "om-x", "×"); x.type = "button"; x.setAttribute("aria-label", "收起改动预览"); x.addEventListener("click", collapse); head.appendChild(x); root.appendChild(head);
    var layout = el("div", "om-layout"), tree = el("aside", "om-tree"), body = el("div", "om-pb");
    loadTree(tree, p, body); layout.appendChild(tree);
    if (p.summary) { var s = el("div", "om-meta", "需求：" + p.summary); s.style.marginBottom = "8px"; s.style.whiteSpace = "normal"; body.appendChild(s); }
    (p.warn || []).forEach(function (w) { body.appendChild(el("div", "om-warn", "⚠️ " + w)); });
    (p.edits || []).forEach(function (e) {
      var card = el("div", "om-edit"); card.dataset.file = e.path;
      card.appendChild(el("div", "om-file", e.path + (e.line ? " · 第 " + e.line + " 行" : "")));
      card.appendChild(diffBox(e.old, e.new));
      var actions = el("div", "om-file-actions");
      var accept = el("button", "om-picked", "接受"), reject = el("button", "", "拒绝"); accept.type = reject.type = "button";
      accept.addEventListener("click", function () { fileDecision[e.path] = true; accept.className = "om-picked"; reject.className = ""; });
      reject.addEventListener("click", function () { fileDecision[e.path] = false; reject.className = "om-rejected"; accept.className = ""; });
      actions.appendChild(accept); actions.appendChild(reject); card.appendChild(actions); body.appendChild(card);
    });
    layout.appendChild(body); root.appendChild(layout);
    var hist = el("div", "om-history"); hist.appendChild(el("strong", "", "历史版本")); var histRows = el("div"); hist.appendChild(histRows); root.appendChild(hist); loadHistory(histRows);
    footer = el("div", "om-pf"); stEl = el("div", "om-st", "修改只写入临时分支；点推送后才合并到 main。");
    noBtn = el("button", "om-btn om-no", "丢弃"); noBtn.type = "button";
    yesBtn = el("button", "om-btn om-yes", "推送已接受文件"); yesBtn.type = "button";
    noBtn.addEventListener("click", function () { decide(false); }); yesBtn.addEventListener("click", function () { decide(true); });
    footer.appendChild(stEl); footer.appendChild(noBtn); footer.appendChild(yesBtn); root.appendChild(footer);
    root.hidden = !!panelCollapsed; if (reopenBtn) reopenBtn.classList.toggle("on", !!panelCollapsed); body.scrollTop = 0;
    if (["verifying", "repairing", "rolling_back"].includes(p.status)) {
      yesBtn.disabled = true; noBtn.disabled = true;
      if (p.status === "verifying") say("正在运行测试与构建；通过后才开放推送审核…");
      else if (p.status === "repairing") say("测试失败，Agent 正在读取错误日志并自动修复（第 " + Number(p.auto_debug && p.auto_debug.attempts || 0) + " / " + Number(p.auto_debug && p.auto_debug.max_attempts || 2) + " 次）…");
      else say("自动修复已达到上限，正在回滚本次临时分支…");
    } else if (p.auto_debug && p.auto_debug.status === "passed") {
      say("测试与构建已通过。请检查下面的 diff，再决定接受哪些文件。", "om-okc");
    }
    if (!["verifying", "repairing", "rolling_back"].includes(p.status)) {
      var left = typeof p.left === "number" ? p.left : 10 * 60 * 1000;
      expTimer = setTimeout(function () { if (panelState !== "pending") return; hide(); toast("预览超过 10 分钟未处理，已自动丢弃"); clearOnServer().catch(function () {}); }, Math.max(1000, left));
    }
  }
  function busy(b) { if (yesBtn) yesBtn.disabled = b; if (noBtn) noBtn.disabled = b; if (fcBtn) fcBtn.disabled = b; }
  function say(text, cls) { if (!stEl) return; stEl.className = "om-st" + (cls ? " " + cls : ""); linkify(stEl, text); }
  function showResult(text, ok, still, wasNo) {
    say(text, ok ? "om-okc" : "om-errc");
    if (still) { busy(false); if (yesBtn) yesBtn.textContent = "重试"; if (noBtn) noBtn.textContent = "丢弃临时分支"; panelState = "pending"; return; }   // 失败后保留分支和剩余修改，可直接重试
    clearTimeout(expTimer); panelState = "result";
    if (yesBtn) yesBtn.remove(); if (noBtn) noBtn.remove(); if (fcBtn) fcBtn.remove();
    var c = el("button", "om-btn", "关闭"); c.type = "button"; c.addEventListener("click", hide); footer.appendChild(c);
    if (wasNo && ok) closeTimer = setTimeout(hide, 1500);
  }
  function decide(yes) {
    var p = currentPending;
    if (!p || !(p.pending_id || p.id) || !Number.isInteger(Number(p.version)) || !p.project) {
      busy(false); say("预览信息不完整，请先刷新改动预览再操作。", "om-errc"); return;
    }
    var selected = yes ? selectedPaths() : [];
    if (!yes && !window.confirm("不推会删除本次临时分支及其中的未接受改动，main 不会改变。确定拒绝？")) return;
    if (yes && !selected.length && !window.confirm("没有选择接受任何文件；继续将删除本次临时分支及全部未接受改动。确定继续？")) return;
    var operationId = "studio-" + (window.crypto && typeof window.crypto.randomUUID === "function" ? window.crypto.randomUUID() : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
    var payload = {
      yes: !!yes,
      repo: String(p.repo || state.project),
      pending_id: String(p.pending_id || p.id),
      version: Number(p.version),
      project: String(p.project),
      task_id: String(p.task_id || ""),
      operation_id: operationId,
      accepted_paths: yes ? selected : null,
      confirm_delete: !yes || (yes && !selected.length),
      conflict_resolutions: conflictChoices
    };
    busy(true); say(yes ? "正在接受并合并到 " + (p.baseBranch || "main") + "…" : "正在拒绝并删除临时修改…");
    api("/api/code/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, reply: "服务器返回的不是 JSON（HTTP " + r.status + "）" }; }); })
      .then(function (j) {
        var message = j.reply || j.msg || (j.ok ? "操作完成" : "操作失败");
        if (j.conflicts && j.conflicts.length) renderConflicts(j.conflicts);
        return api("/api/code/pending?repo=" + encodeURIComponent(state.project), { cache: "no-store" }).then(function (r) { return r.json(); }).catch(function () { return null; }).then(function (pj) {
          var still = !!(pj && pj.ok && pj.pending && pj.pending.edits && pj.pending.edits.length);
          if (still) currentPending = pj.pending;
          else if (j.ok) currentPending = null;
          showResult(message, !!j.ok, still, !yes);
        });
      })
      .catch(function (e) { showResult("请求失败：" + (e && e.message || e), false, true, !yes); });
  }

  /* ---------- v108：强制清空 / 自动过期时清服务器里的暂存 ---------- */
  function clearOnServer() {
    return api("/api/code/force-clear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repo: String((currentPending && currentPending.repo) || state.project || "") }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, msg: "服务器返回的不是 JSON（HTTP " + r.status + "）" }; }); });
  }
  function forceClear() {
    busy(true); say("正在清空…");
    clearOnServer().then(function (j) {
      if (j && j.ok === true) { hide(); toast("已强制清空，面板已关闭"); }
      else { busy(false); say((j && (j.reply || j.msg)) || "清空失败", "om-errc"); }
    }).catch(function (e) { busy(false); say("清空失败：" + (e && e.message || e), "om-errc"); });
  }

  /* ---------- 读取待推送的修改 ---------- */

  function closeRunnerTerminal() {
    if (runnerEventController) {
      try { runnerEventController.abort(); } catch (e) {}
    }
    runnerEventController = null;
    runnerEventKey = "";
  }
  function runnerTerminalStatus(value) {
    var node = document.getElementById("wb-terminal-status");
    if (node) node.textContent = String(value || "");
    if (typeof syncRunnerTerminalDots === "function") syncRunnerTerminalDots(window.__omActiveTaskStatus || "running");
  }
  function appendRunnerTerminalEntry(entry, eventId) {
    var output = document.getElementById("wb-terminal-output");
    if (!output || !entry) return;
    var sequence = Number(entry.sequence || eventId || 0);
    if (!Number.isSafeInteger(sequence) || sequence <= runnerLastSeq) return;
    runnerLastSeq = sequence;
    var prefix = [entry.job_id, entry.step].filter(Boolean).join(" / ") || "Runner";
    var line = String(entry.line || "");
    var level = /\b(error|failed|failure|fatal|exception)\b|❌|错误|失败/i.test(line) ? "error" :
      /\b(warn|warning)\b|⚠|警告/i.test(line) ? "warn" :
      /\b(success|passed|pass|completed)\b|✓|✔|成功|通过/i.test(line) ? "success" : "info";
    var group = output.lastElementChild;
    if (!group || group.tagName !== "DETAILS" || group.dataset.groupKey !== prefix) {
      group = document.createElement("details");
      group.className = "runner-log-group";
      group.dataset.groupKey = prefix;
      group.open = true;
      var summary = document.createElement("summary");
      summary.className = "runner-log-prefix";
      summary.textContent = prefix;
      var lines = document.createElement("div");
      lines.className = "runner-log-lines";
      group.append(summary, lines);
      output.appendChild(group);
    }
    var lineHost = group.querySelector(".runner-log-lines");
    var lineNode = document.createElement("div");
    lineNode.className = "runner-log-line";
    lineNode.dataset.level = level;
    lineNode.textContent = line;
    lineHost.appendChild(lineNode);
    while (output.textContent.length > 60000 && output.firstElementChild && output.firstElementChild !== group) {
      output.firstElementChild.remove();
    }
    while (output.textContent.length > 60000 && lineHost.firstElementChild && lineHost.firstElementChild !== lineNode) {
      lineHost.firstElementChild.remove();
    }
    output.scrollTop = output.scrollHeight;
  }
  function applyRunnerTerminalEvent(type, data, eventId) {
    if (type === "log") appendRunnerTerminalEntry(data, eventId);
    else if (type === "status") {
      var relay = data.relay_run_id ? "Relay #" + data.relay_run_id : "Relay 等待关联";
      var target = data.target_run_id ? "Target #" + data.target_run_id : "Target 等待关联";
      runnerTerminalStatus(relay + " · " + target + " · " + String(data.status || "queued") + (data.conclusion ? " / " + data.conclusion : ""));
    } else if (type === "gap") {
      runnerTerminalStatus("日志回放窗口存在序号缺口：从 " + String(data.oldest_sequence || 0) + " 起补齐可用记录；当前序号 " + String(data.current_sequence || 0));
    } else if (type === "done") {
      runnerTerminalStatus("终态：" + String(data.conclusion || data.status || "completed"));
      // Keep the aborted controller as a same-task terminal sentinel so polling
      // cannot reconnect to an already completed Runner stream.
      if (runnerEventController) runnerEventController.abort();
    } else if (type === "error") {
      var statusCode = Number(data.http_status || 0);
      var category = String(data.category || data.message || "stream_error").replace(/[^a-zA-Z0-9_.:-]/g, "").slice(0, 96);
      runnerTerminalStatus("日志读取异常" + (statusCode ? " · HTTP " + statusCode : "") + " · " + (category || "stream_error"));
    }
  }
  function parseRunnerSseBlock(block) {
    var event = "message", id = "", data = [];
    String(block || "").split(/\r?\n/).forEach(function (line) {
      if (line.indexOf("event:") === 0) event = line.slice(6).trim();
      else if (line.indexOf("id:") === 0) id = line.slice(3).trim();
      else if (line.indexOf("data:") === 0) data.push(line.slice(5).replace(/^ /, ""));
    });
    if (!data.length) return;
    try { applyRunnerTerminalEvent(event, JSON.parse(data.join("\n")), id); } catch (e) {}
  }
  function connectRunnerTerminal(requestId, taskId, repo) {
    var terminalPage = document.getElementById("runner-terminal-page");
    if (terminalPage && terminalPage.hidden) return;
    if (!requestId || !taskId || !repo || !loggedIn() || (!state.on && !requestedTaskId)) return;
    var panel = document.getElementById("wb-terminal");
    var output = document.getElementById("wb-terminal-output");
    if (!panel || !output || typeof AbortController !== "function" || typeof ReadableStream === "undefined") return;
    var key = String(repo) + "|" + String(taskId) + "|" + String(requestId);
    if (runnerEventKey === key && runnerEventController) return;
    closeRunnerTerminal();
    runnerEventKey = key;
    runnerLastSeq = 0;
    output.textContent = "";
    runnerTerminalStatus("OIDC 认证 · 等待 Runner 事件");
    var controller = new AbortController();
    runnerEventController = controller;
    var query = "?repo=" + encodeURIComponent(repo) + "&task_id=" + encodeURIComponent(taskId) + "&request_id=" + encodeURIComponent(requestId);
    (async function () {
      while (!controller.signal.aborted) {
        try {
          var response = await api("/api/code/runner/events" + query + "&after=" + encodeURIComponent(String(runnerLastSeq)), {
            cache: "no-store",
            signal: controller.signal,
            headers: { "Accept": "text/event-stream", "Last-Event-ID": String(runnerLastSeq) }
          });
          if (!response.ok || !response.body || typeof response.body.getReader !== "function") {
            throw new Error("Runner SSE HTTP " + response.status);
          }
          var reader = response.body.getReader();
          var decoder = new TextDecoder();
          var buffer = "";
          while (!controller.signal.aborted) {
            var part = await reader.read();
            if (part.done) {
              // The Worker intentionally rotates bounded SSE streams. EOF is normal;
              // reconnect silently with the last acknowledged sequence.
              break;
            }
            buffer += decoder.decode(part.value, { stream: true });
            var split;
            while ((split = buffer.indexOf("\n\n")) >= 0) {
              var block = buffer.slice(0, split);
              buffer = buffer.slice(split + 2);
              parseRunnerSseBlock(block);
            }
          }
        } catch (error) {
          if (controller.signal.aborted) break;
          var message = String(error && error.message || "");
          var httpMatch = message.match(/HTTP\s+(\d{3})/i);
          var httpStatus = httpMatch ? Number(httpMatch[1]) : 0;
          var category = httpStatus ? "http_error" : /network|fetch|load failed|failed to fetch/i.test(message) ? "network_error" : "stream_read_error";
          runnerTerminalStatus("日志连接异常" + (httpStatus ? " · HTTP " + httpStatus : "") + " · " + category + "；按 sequence 重试");
        }
        if (!controller.signal.aborted) await new Promise(function (resolve) { setTimeout(resolve, 800); });
      }
    })();
  }

  function renderMcpTaskStatus(data) {
    var label = document.getElementById("wb-task-status-label");
    var content = document.getElementById("wb-task-status-content");
    var links = document.getElementById("wb-task-run-links");
    if (!data) return;
    if (label) label.textContent = String(data.status || "queued") + (data.conclusion ? " · conclusion=" + data.conclusion : "") +
      (data.test_conclusion ? " · tests=" + data.test_conclusion : "") +
      (data.delivery_conclusion ? " · delivery=" + data.delivery_conclusion : "") +
      (data.log_delivery_state ? " · logs=" + data.log_delivery_state : "");
    var headerTask = document.getElementById("runner-terminal-task-id");
    var headerRun = document.getElementById("runner-terminal-run-id");
    var headerBranch = document.getElementById("runner-terminal-branch");
    var stopButton = document.getElementById("runner-terminal-stop");
    var terminalStatus = String(data.status || "queued").toLowerCase();
    var visibleTerminalStatus = document.getElementById("wb-terminal-status");
    if (visibleTerminalStatus) visibleTerminalStatus.textContent = String(data.status || "queued") +
      (data.conclusion ? " · conclusion=" + data.conclusion : "") +
      (data.test_conclusion ? " · tests=" + data.test_conclusion : "") +
      (data.delivery_conclusion ? " · delivery=" + data.delivery_conclusion : "") +
      (data.log_delivery_state ? " · logs=" + data.log_delivery_state : "");
    if (headerTask) headerTask.textContent = String(data.task_id || requestedTaskId || window.__omActiveTaskId || "—");
    if (headerBranch) headerBranch.textContent = String(data.ref || "—");
    if (headerRun) {
      var targetRunId = String(data.target_run_id || "");
      var relayRunId = String(data.relay_run_id || "");
      var runId = targetRunId || relayRunId;
      var runUrl = String(data.target_run_url || data.relay_run_url || "");
      headerRun.textContent = runId ? "#" + runId : "等待 Target Run";
      if (/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d+$/.test(runUrl)) {
        headerRun.href = runUrl; headerRun.hidden = false;
      } else { headerRun.removeAttribute("href"); }
    }
    window.__omActiveTaskStatus = terminalStatus;
    if (typeof syncRunnerTerminalDots === "function") syncRunnerTerminalDots(terminalStatus);
    if (stopButton) {
      stopButton.disabled = !/^\d{1,20}$/.test(String(data.target_run_id || "")) ||
        ["completed", "failed", "cancelled"].includes(terminalStatus) || terminalStatus === "cancelling";
    }
    if (!content || !links) return;
    content.replaceChildren(); links.replaceChildren();
    function item(name, value) {
      var card = document.createElement("div"); card.className = "wb-task-status-item";
      var small = document.createElement("small"); small.textContent = name;
      var strong = document.createElement("strong"); strong.textContent = String(value || "—");
      card.append(small, strong); content.appendChild(card);
    }
    function runLink(labelText, id, url) {
      var runId = String(id || "");
      if (!runId) return;
      var repoParts = String(data.repo || "").split("/");
      var repoPath = repoParts.length === 2 && repoParts.every(function (part) { return /^[A-Za-z0-9_.-]+$/.test(part); }) ? repoParts.join("/") : "";
      var href = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d+/.test(String(url || ""))
        ? String(url) : (/^\d+$/.test(runId) && repoPath ? "https://github.com/" + repoPath + "/actions/runs/" + runId : "");
      if (!href) return;
      var link = el("a", "", labelText + " #" + runId); link.href = href; link.target = "_blank"; link.rel = "noopener noreferrer"; links.appendChild(link);
    }
    item("task_id", data.task_id);
    item("工作流", data.workflow);
    item("ref", data.ref);
    item("执行状态", data.status);
    item("conclusion", data.conclusion || data.target_conclusion || "等待终态");
    item("head SHA", data.head_sha);
    item("日志 sequence", data.log_sequence);
    item("最后成功 sequence", data.last_success_sequence);
    item("stream_complete", data.stream_complete_received ? "已收到" : "未收到");
    item("最后接收记录", data.last_received_record ? "seq " + data.last_received_record.sequence + " · source " + data.last_received_record.source_sequence + " · " + data.last_received_record.job_id : "尚未收到");
    item("日志投递状态", data.log_delivery_state || "unknown");
    item("测试结论", data.test_conclusion || "尚无独立测试结论");
    item("投递结论", data.delivery_conclusion || "尚无独立投递结论");
    runLink("Relay Run", data.relay_run_id, data.relay_run_url);
    runLink("Target Run", data.target_run_id, data.target_run_url);
  }

  function renderPersistedTaskDetail(task) {
    if (!task || typeof task !== "object") return;
    var page = document.getElementById("runner-terminal-page");
    if (!page) return;
    var details = document.getElementById("runner-terminal-task-details");
    if (!details) {
      details = document.createElement("details");
      details.id = "runner-terminal-task-details";
      details.className = "runner-terminal-task-details";
      var summary = document.createElement("summary");
      summary.textContent = "持久化任务详情 · 点击展开";
      details.appendChild(summary);
      var body = document.createElement("div");
      body.id = "runner-terminal-task-details-body";
      details.appendChild(body);
      var toolbar = document.getElementById("runner-terminal-toolbar");
      if (toolbar && toolbar.parentNode === page) toolbar.insertAdjacentElement("afterend", details);
      else page.insertBefore(details, page.firstChild);
    }
    var bodyNode = document.getElementById("runner-terminal-task-details-body");
    if (!bodyNode) return;
    bodyNode.replaceChildren();
    bodyNode.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:7px;padding:8px 12px";
    function item(label, value) {
      var box = document.createElement("div");
      box.style.cssText = "min-width:0;padding:7px 9px;border:1px solid #354052;border-radius:7px;background:#1a2230";
      var name = document.createElement("small"); name.textContent = label;
      name.style.cssText = "display:block;color:#9eabc0;font-size:10px;margin-bottom:3px";
      var content = document.createElement("strong"); content.textContent = String(value == null || value === "" ? "—" : value);
      content.style.cssText = "display:block;color:#e5eaf2;font-size:11px;overflow-wrap:anywhere";
      box.append(name, content); bodyNode.appendChild(box);
    }
    item("task_id", task.task_id);
    item("任务状态", task.status);
    item("阶段", task.stage);
    item("repo", task.repo);
    item("工作分支", task.branch || task.checkpoint && task.checkpoint.branch);
    item("提交 SHA", task.commit_sha);
    item("Diff HEAD SHA", task.diff_head_sha);
    item("执行 SHA", task.execution_sha);
    item("Runner Run ID", task.execution_run_id);
    item("测试结论", task.test_conclusion);
    item("日志投递结论", task.delivery_conclusion);
    item("日志完成", task.log_delivery_complete === true ? "true" : task.log_delivery_complete === false ? "false" : "—");
    item("日志 sequence", task.log_sequence);
    item("PR HEAD SHA", task.pr_head_sha);
    item("审批状态", task.approval_status);
    item("PR 编号", task.pr_number);
    if (task.pr_url && /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9][0-9]*$/.test(String(task.pr_url))) {
      var link = document.createElement("a"); link.href = task.pr_url; link.target = "_blank"; link.rel = "noopener noreferrer";
      link.textContent = "打开待审 PR"; link.style.cssText = "grid-column:1/-1;color:#9fc0f5;font-size:12px";
      bodyNode.appendChild(link);
    }
    var events = Array.isArray(task.events) ? task.events.slice(-8) : [];
    if (events.length) {
      var history = document.createElement("pre");
      history.style.cssText = "grid-column:1/-1;white-space:pre-wrap;overflow-wrap:anywhere;color:#cbd5e1;background:#111720;border:1px solid #354052;border-radius:7px;padding:8px;font:10px/1.5 ui-monospace,monospace";
      history.textContent = events.map(function (event) {
        return [event.at || "", event.type || "event", event.branch || "", event.diff_head_sha || event.execution_sha || event.head_sha || ""].filter(Boolean).join(" · ");
      }).join("\n");
      bodyNode.appendChild(history);
    }
  }

  function refreshPersistedTaskDetail(taskId, repo) {
    var id = String(taskId || requestedTaskId || window.__omActiveTaskId || "");
    var scope = String(repo || requestedTaskRepo || state.project || "");
    if (!id || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(scope) || !loggedIn()) return Promise.resolve(null);
    var query = "?repo=" + encodeURIComponent(scope) + "&task_id=" + encodeURIComponent(id);
    return api("/api/code/tasks" + query, { cache: "no-store" })
      .then(function (response) { return response.json().catch(function () { return { ok: false }; }); })
      .then(function (result) {
        if (!result || result.ok !== true || !result.task || String(result.task.task_id || "") !== id ||
            String(result.task.repo || "").toLowerCase() !== scope.toLowerCase()) return null;
        renderPersistedTaskDetail(result.task);
        return result.task;
      })
      .catch(function () { return null; });
  }

  /* ---------- 读取 task_id 对应的 dispatch 任务 ---------- */
  function refreshMcpStatus() {
    if ((!state.on && !requestedTaskId) || !loggedIn()) {
      if (mcpPollTimer) clearTimeout(mcpPollTimer); mcpPollTimer = 0;
      if (!requestedTaskId) closeRunnerTerminal();
      return Promise.resolve(null);
    }
    var taskId = String(requestedTaskId || window.__omActiveTaskId || "");
    if (!taskId) return Promise.resolve(null);
    refreshPersistedTaskDetail(taskId, requestedTaskRepo || state.project);
    var statusPath = "/api/code/mcp/status?task_id=" + encodeURIComponent(taskId);
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(state.project || ""))) statusPath += "&repo=" + encodeURIComponent(state.project);
    return api(statusPath, { cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (j) {
        if (!j || j.ok !== true || j.found !== true) {
          mcpMissingAttempts++;
          var label = document.getElementById("wb-task-status-label");
          if (label && requestedTaskId) label.textContent = mcpMissingAttempts >= 20 ? "未找到任务记录" : "等待 Gateway 创建任务记录…";
          if (requestedTaskId && mcpMissingAttempts < 20 && !mcpPollTimer) mcpPollTimer = setTimeout(function () { mcpPollTimer = 0; refreshMcpStatus(); }, 2500);
          return null;
        }
        mcpMissingAttempts = 0;
        if (j.repo) state.project = String(j.repo);
        renderMcpTaskStatus(j);
        refreshPersistedTaskDetail(taskId, j.repo || requestedTaskRepo || state.project);
        var terminalPage = document.getElementById("runner-terminal-page");
        if (j.request_id && (j.repo || state.project) && terminalPage && !terminalPage.hidden) connectRunnerTerminal(j.request_id, taskId, j.repo || state.project);
        if (["queued", "running", "in_progress", "cancelling"].includes(String(j.status || "").toLowerCase())) {
          if (!mcpPollTimer) mcpPollTimer = setTimeout(function () { mcpPollTimer = 0; refreshMcpStatus(); }, 2500);
          return j;
        }
        if (mcpPollTimer) clearTimeout(mcpPollTimer); mcpPollTimer = 0;
        var noticeKey = String(j.request_id || "") + ":" + String(j.status || "") + ":" + String(j.conclusion || j.commit_sha || "");
        if (noticeKey !== mcpLastNotice) {
          mcpLastNotice = noticeKey;
          if (j.workflow === "test-project.yml" || (requestedTaskId && j.conclusion && !j.tool)) {
            if (j.conclusion) toast("任务已结束 · conclusion=" + String(j.conclusion));
          } else if (j.status === "completed") {
            toast(String(j.message || "MCP Relay 写入已完成") + " · commit " + String(j.commit_sha || "").slice(0, 12) + (j.needs_resume ? "；原多文件请求的后续阶段尚未自动恢复。" : ""));
          } else {
            toast(String(j.message || "MCP Relay 写入失败"));
          }
        }
        return j;
      })
      .catch(function () {
        mcpMissingAttempts++;
        var label = document.getElementById("wb-task-status-label");
        if (label) label.textContent = mcpMissingAttempts >= 20 ? "任务状态读取失败" : "状态接口暂时不可用，正在重试…";
        if (requestedTaskId && mcpMissingAttempts < 20 && !mcpPollTimer) mcpPollTimer = setTimeout(function () { mcpPollTimer = 0; refreshMcpStatus(); }, 2500);
        return null;
      });
  }
  function check() {
    if (!state.on || !loggedIn()) return;
    refreshPending(true);
    refreshMcpStatus();
  }

  function mountRunnerTerminalPage() {
    var mount = document.getElementById("runner-terminal-mount");
    var terminal = document.getElementById("wb-terminal");
    if (mount && terminal && terminal.parentNode !== mount) mount.appendChild(terminal);
    return !!(mount && terminal);
  }

  function openRunnerTerminalPage(taskId) {
    var id = String(taskId || window.__omActiveTaskId || requestedTaskId || "").trim();
    if (!/^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(id)) {
      if (typeof toast === "function") toast("当前对话没有可打开的 Agent 任务终端");
      return false;
    }
    requestedTaskId = id;
    window.__omActiveTaskId = id;
    var workbenchButton = document.getElementById("wb-open");
    if (workbenchButton && !document.body.classList.contains("wb-open")) workbenchButton.click();
    var codeTab = document.querySelector('#wb-studio-tabs button[data-wbpanel="code"]');
    if (codeTab) codeTab.click();
    mountRunnerTerminalPage();
    var page = document.getElementById("runner-terminal-page");
    if (!page) return false;
    page.hidden = false;
    page.setAttribute("aria-hidden", "false");
    document.body.classList.add("runner-terminal-open");
    var taskNode = document.getElementById("runner-terminal-task-id");
    if (taskNode) taskNode.textContent = id;
    var output = document.getElementById("wb-terminal-output");
    if (output && !runnerEventController) output.textContent = "正在读取任务状态并连接真实 GitHub Actions Runner 日志…";
    refreshPersistedTaskDetail(id, requestedTaskRepo || state.project);
    refreshMcpStatus();
    return true;
  }

  function closeRunnerTerminalPage() {
    var page = document.getElementById("runner-terminal-page");
    if (page) { page.hidden = true; page.setAttribute("aria-hidden", "true"); }
    document.body.classList.remove("runner-terminal-open");
    closeRunnerTerminal();
    var workbenchButton = document.getElementById("wb-open");
    if (workbenchButton && !document.body.classList.contains("wb-open")) workbenchButton.click();
    var codeTab = document.querySelector('#wb-studio-tabs button[data-wbpanel="code"]');
    if (codeTab) codeTab.click();
  }

  async function stopCurrentMcpTask() {
    var taskId = String(requestedTaskId || window.__omActiveTaskId || "");
    var button = document.getElementById("runner-terminal-stop");
    if (!taskId || !loggedIn()) { if (typeof toast === "function") toast("当前任务不可停止"); return; }
    if (button) button.disabled = true;
    try {
      var response = await api("/api/code/mcp/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task_id: taskId })
      });
      var result = await response.json().catch(function () { return {}; });
      if (!response.ok || !result.ok) throw new Error(result.msg || ("HTTP " + response.status));
      runnerTerminalStatus("已请求 GitHub 停止 · 等待 Actions 确认最终状态");
      if (typeof toast === "function") toast("已提交停止请求，最终状态以 GitHub Actions 确认结果为准");
      refreshMcpStatus();
    } catch (error) {
      if (button) button.disabled = false;
      if (typeof toast === "function") toast("停止失败：" + (error && error.message || error));
    }
  }

  function bindRunnerTerminalControls() {
    ["wb-terminal-open"].forEach(function (id) {
      var button = document.getElementById(id);
      if (button && !button.__runnerTerminalBound) {
        button.__runnerTerminalBound = true;
        button.addEventListener("click", function () {
          openRunnerTerminalPage(window.__omActiveTaskId || requestedTaskId);
        });
      }
    });
    var back = document.getElementById("runner-terminal-back");
    if (back && !back.__runnerTerminalBound) {
      back.__runnerTerminalBound = true;
      back.addEventListener("click", closeRunnerTerminalPage);
    }
    var stop = document.getElementById("runner-terminal-stop");
    if (stop && !stop.__runnerTerminalBound) {
      stop.__runnerTerminalBound = true;
      stop.addEventListener("click", stopCurrentMcpTask);
    }
  }

  function init() {
    mountRunnerTerminalPage();
    bindRunnerTerminalControls();
    mountToggle();
    var ready = loadProjects();
    if (typeof document.getElementById === "function") {
      bothButton = document.getElementById("om-both-start");
      bothStatusNode = document.getElementById("om-both-status");
      if (bothStatusNode) refreshBothStatus(true);
    }
    Promise.resolve(ready).then(function () { if (state.on && PROJECTS.length) setTimeout(check, 800); });
    window.omStudio = {
      state: state, check: check, hide: hide,
      openTask: function (taskId, repo) {
        requestedTaskId = String(taskId || "");
        if (requestedTaskId) window.__omActiveTaskId = requestedTaskId;
        if (repo) state.project = String(repo);
        return refreshMcpStatus();
      },
      openTerminal: openRunnerTerminalPage,
      enable: function () { if (!state.on && box) box.click(); },
      disable: function () { if (state.on && box) box.click(); }
    };
    window.__omStudio = true;
    if (requestedTaskId) {
      var openTaskView = function () { openRunnerTerminalPage(requestedTaskId); };
      if (document.readyState === "complete") setTimeout(openTaskView, 100);
      else window.addEventListener("load", function () { setTimeout(openTaskView, 100); }, { once: true });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  // One shared GitHub App status reader for the main chat, code mode and Workbench.
  // Workbench forces a fresh read without opening or otherwise changing the main-chat panel.
  if (typeof window !== "undefined") window.refreshGitHubAppStatus = function () { return ghAppRefresh(true, false); };
})();
