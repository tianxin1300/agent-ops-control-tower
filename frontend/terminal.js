/* terminal.js —— 终端、Runner 日志与任务状态模块 */
let runnerEventSource = null;

function connectRunnerTerminal(requestId, taskId, repo) {
  const terminalPage = document.getElementById("runner-terminal-page");
  if (terminalPage && terminalPage.hidden) return;
  if (!requestId || !taskId || !repo || typeof loggedIn === "function" && !loggedIn()) return;
  const output = document.getElementById("wb-terminal-output");
  if (!output) return;

  const url = GATEWAY + "/api/code/runner/logs?repo=" + encodeURIComponent(repo) + "&task_id=" + encodeURIComponent(taskId) + "&request_id=" + encodeURIComponent(requestId);
  if (runnerEventSource) {
    try { runnerEventSource.close(); } catch (e) {}
    runnerEventSource = null;
  }
  try {
    runnerEventSource = new EventSource(url);
    runnerEventSource.onmessage = function (e) {
      try {
        const data = JSON.parse(e.data);
        if (data && data.line) {
          const div = document.createElement("div");
          div.className = "runner-log-line";
          div.textContent = data.line;
          output.appendChild(div);
          output.scrollTop = output.scrollHeight;
        }
      } catch (err) {}
    };
    runnerEventSource.onerror = function () {
      try { runnerEventSource.close(); } catch (e) {}
      runnerEventSource = null;
    };
  } catch (err) {}
}

function openRunnerTerminalPage(taskId) {
  const id = String(taskId || window.__omActiveTaskId || "").trim();
  const page = document.getElementById("runner-terminal-page");
  if (page) {
    page.hidden = false;
    document.body.classList.add("runner-terminal-open");
  }
  const taskNode = document.getElementById("runner-terminal-task-id");
  if (taskNode) taskNode.textContent = id;
}

function closeRunnerTerminalPage() {
  const page = document.getElementById("runner-terminal-page");
  if (page) {
    page.hidden = true;
    document.body.classList.remove("runner-terminal-open");
  }
  if (runnerEventSource) {
    try { runnerEventSource.close(); } catch (e) {}
    runnerEventSource = null;
  }
}
