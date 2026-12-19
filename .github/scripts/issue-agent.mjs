import fs from "node:fs/promises";
import path from "node:path";

const apiRoot = "https://api.github.com";
const repository = process.env.GITHUB_REPOSITORY;
const token = process.env.GH_TOKEN;
const backend = String(process.env.OPENMANUS_API_URL || "").replace(/\/+$/, "");
const userToken = process.env.OPENMANUS_USER_TOKEN;
const requestedIssue = String(process.env.ISSUE_NUMBER || "").trim();
const runId = String(process.env.RUN_ID || "local");
const logDir = "agent-logs";
const logFile = path.join(logDir, `issue-agent-${runId}.log`);
const logLines = [];
const credentialValues = [token, userToken, process.env.SECRET_CANARY].filter(value => typeof value === "string" && value.length >= 16);
let credentialOutputBlocked = false;
function containsCredential(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return credentialValues.some(secret => text.includes(secret));
}
const log = (event, details = {}) => {
  const record = { at: new Date().toISOString(), event, ...details };
  if (containsCredential(record)) {
    credentialOutputBlocked = true;
    process.exitCode = 1;
    logLines.push(JSON.stringify({ at: new Date().toISOString(), event: "credential_output_blocked" }));
    return;
  }
  const line = JSON.stringify(record);
  logLines.push(line);
  process.stdout.write(line + "\n");
};
const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
  "Content-Type": "application/json"
};
async function gh(route, options = {}) {
  const response = await fetch(apiRoot + route, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
    signal: AbortSignal.timeout(20000)
  });
  const body = await response.text();
  let data = {};
  try { data = body ? JSON.parse(body) : {}; } catch {}
  if (!response.ok) throw new Error(`GitHub API ${response.status}: ${body.slice(0, 800)}`);
  return data;
}
async function ensureLabel(name, color, description) {
  try {
    await gh(`/repos/${repository}/labels`, {
      method: "POST",
      body: JSON.stringify({ name, color, description })
    });
  } catch (error) {
    if (!String(error.message).includes("422")) throw error;
  }
}
async function labels(issueNumber, add, remove = []) {
  if (add.length) await gh(`/repos/${repository}/issues/${issueNumber}/labels`, {
    method: "POST", body: JSON.stringify({ labels: add })
  });
  for (const label of remove) {
    try {
      await gh(`/repos/${repository}/issues/${issueNumber}/labels/${encodeURIComponent(label)}`, { method: "DELETE" });
    } catch (error) {
      if (!String(error.message).includes("404")) throw error;
    }
  }
}
async function comment(issueNumber, body) {
  if (credentialOutputBlocked) throw new Error("Credential-bearing output was detected; Issue publication blocked");
  if (containsCredential(body)) throw new Error("Issue comment contains a credential; publication blocked");
  await gh(`/repos/${repository}/issues/${issueNumber}/comments`, {
    method: "POST", body: JSON.stringify({ body })
  });
}
async function requeueForModelPool(issueNumber, reason, detail = {}) {
  const retryMessage = "全部限流超时，下一轮再试";
  log("model_pool_exhausted", { issue: issueNumber, message: retryMessage, ...detail });
  await labels(issueNumber, ["bot:ready"], ["bot:running", "bot:failed"]);
  log("issue_requeued", { issue: issueNumber, reason });
}
function hasUnverifiableRepoContext(answer) {
  return /(?:读不到|无法读取仓库|无法访问仓库|无法独立核验|没有仓库读取能力|缺少仓库上下文)/i.test(String(answer || ""));
}
function selectQueueIssue(found) {
  const candidate = Array.isArray(found) ? found.find(item => item && !item.pull_request) : found;
  return candidate && !candidate.pull_request && candidate.state === "open" ? candidate : null;
}

function isAgentTextPath(path) {
  const value = String(path || "");
  if (!value || value.length > 200 || /(^|\/)\.git(?:\/|$)|(^|\/)node_modules(?:\/|$)|(^|\/)(?:dist|build|coverage|vendor)(?:\/|$)|(^|\/)\.env(?:$|[.\/])|(^|\/)(?:secrets?|credentials?)(?:\/|$)|(^|\/)(?:secrets?|credentials?|tokens?)\.(?:json|ya?ml|toml)$|(^|\/)(?:id_rsa|id_ed25519)$|_token_|_secret/i.test(value)) return false;
  return /\.(?:js|mjs|cjs|ts|tsx|jsx|html|css|json|md|yml|yaml|toml|sql|py|sh)$/i.test(value);
}
async function readRepositorySnapshot() {
  const repoInfo = await gh("/repos/" + repository);
  const ref = String(repoInfo.default_branch || "main");
  const tree = await gh("/repos/" + repository + "/git/trees/" + encodeURIComponent(ref) + "?recursive=1");
  const entries = (tree.tree || [])
    .filter(item => item && item.type === "blob" && isAgentTextPath(item.path))
    .slice(0, 600)
    .map(item => ({ path: item.path, sha: String(item.sha || ""), size: Number(item.size || 0) }));
  if (!entries.length) throw new Error("GitHub repository tree returned no readable source files");
  return { ref, treeSha: String(tree.sha || ""), entries, paths: entries.map(item => item.path) };
}
function parseSelectedPaths(answer, allowedPaths) {
  const value = String(answer || "");
  const candidate = value.match(/\{[\s\S]*\}/)?.[0] || value.match(/\[[\s\S]*\]/)?.[0];
  if (!candidate) return [];
  let parsed;
  try { parsed = JSON.parse(candidate); } catch { return []; }
  const paths = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.paths) ? parsed.paths : [];
  return [...new Set(paths.filter(path => typeof path === "string" && allowedPaths.has(path)))].slice(0, 5);
}
function extractIssueTerms(issue) {
  const text = String(issue?.title || "") + "\n" + String(issue?.body || "");
  const terms = new Set();
  const tick = String.fromCharCode(96);
  const quoted = new RegExp(tick + "([^" + tick + "]+)" + tick, "g");
  for (const match of text.matchAll(quoted)) {
    const value = match[1].trim();
    if (value.length >= 3 && value.length <= 120 && !/\.(?:js|mjs|cjs|ts|tsx|jsx|html|css|json|md|yml|yaml|toml|sql|py|sh)$/i.test(value)) terms.add(value);
  }
  for (const match of text.matchAll(/\b[a-z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*\b/g)) terms.add(match[0]);
  for (const match of text.matchAll(/\/api\/[A-Za-z0-9_./-]+/g)) terms.add(match[0]);
  return [...terms].slice(0, 20);
}
function extractRelevantSnippets(content, issue) {
  const lines = String(content || "").split(/\r?\n/);
  const terms = extractIssueTerms(issue);
  const anchors = [];
  const matched = new Set();
  for (const term of terms) {
    const found = [];
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("<!--")) continue;
      if (!lines[i].toLowerCase().includes(term.toLowerCase())) continue;
      const isDefinition = trimmed.startsWith("async function " + term) ||
        trimmed.startsWith("function " + term) ||
        trimmed.startsWith("const " + term + " ") ||
        trimmed.startsWith("const " + term + "=") ||
        trimmed.startsWith("let " + term + " ") ||
        trimmed.startsWith("let " + term + "=");
      const isRoute = term.startsWith("/api/") && /path\s*===|pathname\s*===|url\.pathname/.test(lines[i]);
      found.push({ line: i, score: (isDefinition || isRoute ? 100 : 10) + (lines[i].length < 500 ? 2 : 0) });
    }
    found.sort((a, b) => b.score - a.score || a.line - b.line);
    for (const hit of found.slice(0, 4)) {
      anchors.push(hit.line);
      matched.add(term);
    }
  }
  const ranges = [...new Set(anchors)].sort((a, b) => a - b).map(line => ({
    start: Math.max(0, line - 20),
    end: Math.min(lines.length - 1, line + 30)
  }));
  const merged = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end + 2) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  if (!merged.length) {
    const fallbackChunk = lines.slice(0, 80).join("\n").slice(0, 10000);
    return { content: fallbackChunk, chunks: [fallbackChunk], matchedTerms: [], fallback: true, totalLines: lines.length };
  }
  const chunks = merged.slice(0, 10).map(range =>
    ("[lines " + (range.start + 1) + "-" + (range.end + 1) + "]\n" + lines.slice(range.start, range.end + 1).join("\n")).slice(0, 10000)
  );
  return { content: chunks.join("\n\n---\n\n").slice(0, 30000), chunks, matchedTerms: [...matched], fallback: false, totalLines: lines.length };
}
async function readRepositoryFile(path, blobSha, issue) {
  if (!/^[a-f0-9]{40}$/i.test(String(blobSha || ""))) {
    throw new Error("Git tree did not provide a valid blob SHA for " + path);
  }
  // Contents API omits inline content for larger files. Read the exact blob
  // selected by the repository tree so large source files remain inspectable.
  const blob = await gh("/repos/" + repository + "/git/blobs/" + encodeURIComponent(blobSha));
  if (!blob || blob.encoding !== "base64" || typeof blob.content !== "string" || !blob.content) {
    throw new Error("GitHub Git Blob API did not return readable content for " + path);
  }
  const decoded = Buffer.from(blob.content.replace(/\n/g, ""), "base64").toString("utf8");
  const snippets = extractRelevantSnippets(decoded, issue);
  return { path, content: snippets.content, chunks: snippets.chunks, matchedTerms: snippets.matchedTerms, fallback: snippets.fallback, totalLines: snippets.totalLines };
}
async function requestCodeAssist(prompt, history = [], budgetMs = 300000) {
  const taskId = String(process.env.OPENMANUS_TASK_ID || "task-issue-agent-" + runId).slice(0, 120);
  const requestId = String(process.env.OPENMANUS_REQUEST_ID || "issue-agent-" + runId).slice(0, 160);
  const response = await fetch(backend + "/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + userToken,
      "X-OpenManus-Task-Id": taskId,
      "X-Request-Id": requestId
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-5",
      provider: "OpenRouter",
      stream: false,
      code_budget_ms: budgetMs,
      task_id: taskId,
      request_id: requestId,
      message: prompt,
      messages: [...history, { role: "user", content: prompt }]
    }),
    signal: AbortSignal.timeout(8 * 60 * 1000)
  });
  log("backend_execution", {
    task_id: response.headers?.get?.("X-OpenManus-Task-Id") || taskId,
    request_id: response.headers?.get?.("X-OpenManus-Request-Id") || requestId,
    trace_id: response.headers?.get?.("X-OpenManus-Trace-Id") || requestId,
    status: response.status
  });
  const raw = await response.text();
  if (!response.ok) {
    const error = new Error("OpenManus backend " + response.status + ": " + raw.slice(0, 1200));
    error.status = response.status;
    throw error;
  }
  let payload;
  try { payload = JSON.parse(raw); } catch { throw new Error("OpenManus backend returned non-JSON response"); }
  const answer = String(payload?.choices?.[0]?.message?.content || payload?.reply || "").trim();
  if (!answer) throw new Error("OpenManus code mode returned an empty response");
  return answer;
}
async function main() {
  if (!repository || !token || !backend || !userToken) throw new Error("Missing required environment configuration");
  await fs.mkdir(logDir, { recursive: true });
  await ensureLabel("bot:ready", "1d76db", "Queued for the OpenManus code-mode issue agent");
  await ensureLabel("bot:running", "fbca04", "Currently being processed by the OpenManus issue agent");
  await ensureLabel("bot:done", "0e8a16", "Processed by the OpenManus issue agent");
  await ensureLabel("bot:failed", "d93f0b", "Processing failed; inspect the workflow log before retrying");

  const query = requestedIssue
    ? `/repos/${repository}/issues/${encodeURIComponent(requestedIssue)}`
    : `/repos/${repository}/issues?state=open&labels=bot%3Aready&sort=created&direction=asc&per_page=100`;
  const found = await gh(query);
  const issue = selectQueueIssue(found);
  if (!issue) {
    log(requestedIssue ? "issue_not_open_or_not_found" : "queue_empty", requestedIssue ? { issue: requestedIssue } : {});
    await fs.writeFile(logFile, logLines.join("\n") + "\n");
    return;
  }
  const issueLabels = (issue.labels || []).map(item => typeof item === "string" ? item : item.name);
  if (!requestedIssue && !issueLabels.includes("bot:ready")) {
    log("issue_not_ready", { issue: issue.number });
    await fs.writeFile(logFile, logLines.join("\n") + "\n");
    return;
  }
  if (issueLabels.includes("bot:running")) {
    log("issue_already_claimed", { issue: issue.number });
    await fs.writeFile(logFile, logLines.join("\n") + "\n");
    return;
  }

  await labels(issue.number, ["bot:running"], ["bot:ready", "bot:failed"]);
  log("issue_claimed", { issue: issue.number, title: issue.title });

  try {
    const snapshot = await readRepositorySnapshot();
    log("repo_tree_loaded", { issue: issue.number, ref: snapshot.ref, tree_sha: snapshot.treeSha, file_count: snapshot.paths.length });
    const selectionPrompt = [
      "你正在为一个 GitHub Issue 选择只读分析所需的仓库文件。",
      "根据 Issue 标题和正文，从下面真实的 GitHub 文件路径清单中选择最相关的 1 到 5 个文件。",
      "只输出 JSON：{\"paths\":[\"path/to/file\"],\"reason\":\"简短理由\"}。不要输出代码，不要猜测不存在的路径。",
      "如果清单里没有相关文件，输出 {\"paths\":[],\"reason\":\"原因\"}。",
      "仓库：" + repository,
      "默认分支：" + snapshot.ref,
      "Issue：#" + issue.number + " " + issue.title,
      issue.body || "（Issue 没有正文）",
      "",
      "真实文件路径清单：",
      snapshot.paths.join("\n")
    ].join("\n");
    const selectionAnswer = await requestCodeAssist(selectionPrompt, [], 90000);
    if (/代码模型都没接上|没有可用的 OPENROUTER_KEYS|全部限流超时/.test(selectionAnswer)) {
      await requeueForModelPool(issue.number, "model_pool_exhausted", { detail: selectionAnswer.slice(0, 1400), phase: "file_selection" });
      return;
    }
    const selectedByModel = parseSelectedPaths(selectionAnswer, new Set(snapshot.paths));
    const issueText = String(issue.title || "") + "\n" + String(issue.body || "");
    const requiredEntries = snapshot.entries.filter(entry => issueText.includes(entry.path));
    const selectedPaths = [...new Set([...requiredEntries.map(entry => entry.path), ...selectedByModel])].slice(0, 5);
    if (!selectedPaths.length) throw new Error("模型未能从真实仓库文件树中选出相关文件；不把无上下文回复标记为完成");
    const entryByPath = new Map(snapshot.entries.map(entry => [entry.path, entry]));
    const files = [];
    const failedPaths = [];
    for (const path of selectedPaths) {
      try { files.push(await readRepositoryFile(path, entryByPath.get(path)?.sha, issue)); }
      catch (error) {
        failedPaths.push(path);
        log("repo_context_file_skipped", { issue: issue.number, path, error: String(error?.message || error).slice(0, 300) });
      }
    }
    const missingRequired = requiredEntries.filter(entry => !files.some(file => file.path === entry.path));
    if (missingRequired.length) {
      throw new Error("Issue 明确要求的核心文件未能读取：" + missingRequired.map(entry => entry.path).join(", ") + "；不允许使用不完整上下文标记为完成");
    }
    if (!files.length) throw new Error("模型选择的仓库文件均无法读取；不把无上下文回复标记为完成");
    log("repo_context_loaded", { issue: issue.number, ref: snapshot.ref, paths: files.map(file => file.path), matched_terms: [...new Set(files.flatMap(file => file.matchedTerms))], fallback_files: files.filter(file => file.fallback).map(file => file.path) });
    const contextMessages = [
      { role: "assistant", content: "【GitHub API 只读仓库快照】仓库：" + repository + "；分支：" + snapshot.ref + "；Tree SHA：" + snapshot.treeSha + "。以下文件内容来自 GitHub Git Blobs API，按 tree 中的 blob SHA 精确读取，未做模型推测。" }
    ];
    for (const file of files) {
      for (const [index, chunk] of (file.chunks || []).slice(0, 5).entries()) {
        if (contextMessages.length >= 10) break;
        contextMessages.push({
          role: "assistant",
          content: "【真实仓库文件：" + file.path + "@" + snapshot.ref + " 片段 " + (index + 1) + (file.fallback ? "（未命中符号，提供文件头部片段）" : "（按 Issue 符号提取相关代码片段）") + "】\n" + chunk
        });
      }
      if (contextMessages.length >= 10) break;
    }
    const prompt = [
      "这是由 GitHub Issues 队列提交给聚合体代码模式的自动化任务。",
      "你已收到通过 GitHub API 实际读取的仓库文件内容；请基于这些文件和 Issue 正文分析，不要声称没有仓库上下文。",
      "本轮自动化只允许分析、定位、给出具体修复方案和验证步骤；不得推送文件、不得创建或合并 PR、不得部署、不得更改 main。",
      "如果现有文件不足以确认根因，明确列出还缺少哪些文件或证据，不要编造已验证的结论。",
      "如果任务要求直接改代码，请说明需要修改的文件、原因、预期行为和应补的测试，不要声称已经修改。",
      "",
      "仓库：" + repository,
      "Issue：#" + issue.number + " " + issue.title,
      "Issue URL：" + issue.html_url,
      "本轮读取文件：" + files.map(file => file.path).join(", "),
      "",
      issue.body || "（Issue 没有正文，请根据标题说明需要补充的信息。）"
    ].join("\n");
    const answer = await requestCodeAssist(prompt, contextMessages, 300000);
    if (/代码模型都没接上|没有可用的 OPENROUTER_KEYS|全部限流超时/.test(answer)) {
      await requeueForModelPool(issue.number, "model_pool_exhausted", { detail: answer.slice(0, 1400), phase: "analysis" });
      return;
    }
    if (hasUnverifiableRepoContext(answer)) {
      const reason = "模型回复表明未能读取仓库上下文，不能视为完成。";
      log("issue_context_unavailable", { issue: issue.number, chars: answer.length });
      await comment(issue.number, [
        "### OpenManus 自动化处理未完成",
        "",
        reason,
        "本轮没有足够的仓库事实支撑分析，因此不会标记为 bot:done。",
        "请补充相关文件路径或先修复只读仓库上下文读取能力，再重新加入 bot:ready 重试。",
        "",
        `自动化运行：${runId}`
      ].join("\n"));
      await labels(issue.number, ["bot:failed"], ["bot:running", "bot:done"]);
      log("issue_failed", { issue: issue.number, reason: "repository_context_unavailable" });
      process.exitCode = 1;
      return;
    }
    log("model_completed", { issue: issue.number, chars: answer.length });
    const safeAnswer = answer.length > 50000 ? answer.slice(0, 50000) + "\n\n（回复过长，完整日志见 Actions artifact。）" : answer;
    await comment(issue.number, [
      "### OpenManus 自动化处理结果",
      "",
      safeAnswer,
      "",
      "---",
      `自动化运行：${runId}`,
      "本轮仅分析，不会自动提交代码、合并 PR 或部署。"
    ].join("\n"));
    await labels(issue.number, ["bot:done"], ["bot:running", "bot:failed"]);
    log("issue_completed", { issue: issue.number });
  } catch (error) {
    const message = String(error?.message || error).slice(0, 1800);
    const timedOut = [408, 504].includes(Number(error?.status)) || error?.name === "TimeoutError" || error?.name === "AbortError" || /timeout|timed out|aborted/i.test(message);
    if (timedOut) {
      await requeueForModelPool(issue.number, "model_timeout", { error: message });
      return;
    }
    log("issue_failed", { issue: issue.number, error: message });
    await comment(issue.number, `### OpenManus 自动化处理失败\n\n${message}\n\n请查看 Actions 运行日志；修复配置后可重新添加 \`bot:ready\` 标签重试。\n\n运行：${runId}`).catch(commentError => log("failure_comment_error", { error: String(commentError) }));
    await labels(issue.number, ["bot:failed"], ["bot:running"]);
    throw error;
  } finally {
    await fs.writeFile(logFile, logLines.join("\n") + "\n");
  }
}
main().catch(async error => {
  log("fatal", { error: String(error?.message || error) });
  await fs.mkdir(logDir, { recursive: true });
  await fs.writeFile(logFile, logLines.join("\n") + "\n");
  process.exitCode = 1;
});
