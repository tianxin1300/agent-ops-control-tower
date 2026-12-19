import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";

const baseUrl = String(process.env.PLAYWRIGHT_BASE_URL || "https://zhineng-et5.pages.dev").replace(/\/$/, "");
const testToken = String(process.env.LIVE_TASK_STATUS_TEST_TOKEN || "").trim();
const historyToken = String(process.env.LIVE_TASK_HISTORY_TOKEN || "").trim();
const requestId = String(process.env.LIVE_TASK_REQUEST_ID || Date.now()).replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 100);
const workerUrl = String(process.env.LIVE_TASK_WORKER_URL || "https://openmanus-gateway.tianxinyuan881.workers.dev").replace(/\/$/, "");
const evidenceDir = "artifacts";
fs.mkdirSync(evidenceDir, { recursive: true });
assert.match(baseUrl, /^https:\/\//, "PLAYWRIGHT_BASE_URL must be HTTPS");
if (!testToken || !historyToken) {
  process.stderr.write("ENVIRONMENT_BLOCKED: configure LIVE_TASK_STATUS_TEST_TOKEN (chat scope) and LIVE_TASK_HISTORY_TOKEN (same user account, cloud-history read/write scope) as repository Actions secrets.\\n");
  process.exit(78);
}

const prompt = "请用中文撰写一篇约3500字的完整 Markdown 文档《普通人的数字工作系统》，覆盖目标管理、知识整理、任务执行、自动化边界、隐私安全、风险控制和日常实践，给出充分解释、具体场景和可执行步骤。必须严格按系统要求将完整文档放入一个独立的 markdown artifact（filename: 数字工作系统.md，type: markdown），聊天气泡只写1-2句简短说明，不要在气泡中重复文档正文。不要创建其他文件，不要截断、拼接或重复内容。";
// Forward the browser's real authenticated request to the production Worker. Pause only the
// transport after the first real task_created event so the 30-second idle indicator is observable;
// no SSE event is fabricated or altered.
let idlePauseMs = 0;
let proxiedResponseBody = "";
const diagnostics = { browser_post: null, proxy_post: null, response: null, sse_first_events_raw: "", frontend_event_callback_count: 0, console_errors: [], page_errors: [], failure: null, panel_dom: "" };
const safeHeaders = headers => Object.fromEntries(Object.entries(headers || {}).map(([key, value]) => [key, /authorization|cookie|token|secret/i.test(key) ? (value ? "[REDACTED; present]" : "") : String(value).slice(0, 2000)]));
const tlsDir = fs.mkdtempSync(path.join(os.tmpdir(), "live-task-proxy-tls-"));
const tlsKeyPath = path.join(tlsDir, "key.pem");
const tlsCertPath = path.join(tlsDir, "cert.pem");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", tlsKeyPath, "-out", tlsCertPath, "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-days", "1"], { stdio: "ignore" });
const proxyServer = https.createServer({ key: fs.readFileSync(tlsKeyPath), cert: fs.readFileSync(tlsCertPath) }, async (req, res) => {
  const origin = req.headers.origin || "https://zhineng-et5.pages.dev";
  const corsHeaders = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": req.headers["access-control-request-headers"] || "authorization,content-type",
    "Access-Control-Allow-Private-Network": "true",
    "Vary": "Origin"
  };
  if (req.method === "OPTIONS") { res.writeHead(204, corsHeaders); res.end(); return; }
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const requestBody = Buffer.concat(chunks).toString("utf8");
    diagnostics.proxy_post = { emitted: true, proxy_url: req.url, method: req.method, headers: safeHeaders(req.headers), body: requestBody.slice(0, 12000) };
    const headers = { "Content-Type": req.headers["content-type"] || "application/json", "Accept": req.headers.accept || "text/event-stream", "Origin": origin };
    for (const key of ["authorization", "cookie", "x-request-id"]) if (req.headers[key]) headers[key] = req.headers[key];
    const upstreamUrl = workerUrl + "/v1/chat/completions";
    diagnostics.upstream_request = { emitted: true, url: upstreamUrl, method: "POST", headers: safeHeaders(headers), body: requestBody.slice(0, 12000) };
    const upstream = await fetch(upstreamUrl, { method: "POST", headers, body: Buffer.concat(chunks) });
    diagnostics.response = { status: upstream.status, headers: safeHeaders(Object.fromEntries(upstream.headers.entries())), body_first_500: "" };
    res.writeHead(upstream.status, { ...corsHeaders, "Content-Type": upstream.headers.get("content-type") || "application/json", "Cache-Control": "no-cache, no-transform" });
    if (!upstream.body) { res.end(); return; }
    const reader = upstream.body.getReader(), decoder = new TextDecoder();
    let pending = "", paused = false, sseCapture = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      if (proxiedResponseBody.length < 20000000) proxiedResponseBody += text.slice(0, 20000000 - proxiedResponseBody.length);
      if (diagnostics.response.body_first_500.length < 500) diagnostics.response.body_first_500 += text.slice(0, 500 - diagnostics.response.body_first_500.length);
      if (sseCapture.length < 12000) {
        sseCapture += text.slice(0, 12000 - sseCapture.length);
        const firstTwo = sseCapture.split(/\r?\n\r?\n/).filter(Boolean);
        if (firstTwo.length >= 2 || /event: task_queued/.test(sseCapture)) diagnostics.sse_first_events_raw = firstTwo.slice(0, 2).join("\n\n").slice(0, 8000);
      }
      if (paused) { res.write(text); continue; }
      pending += text;
      const marker = pending.indexOf("event: task_created");
      const boundary = marker >= 0 ? pending.indexOf("\n\n", marker) : -1;
      if (boundary >= 0) {
        res.write(pending.slice(0, boundary + 2));
        pending = pending.slice(boundary + 2);
        paused = true;
        const pauseStarted = Date.now();
        await new Promise(resolve => setTimeout(resolve, 45000));
        idlePauseMs = Date.now() - pauseStarted;
        if (pending) res.write(pending);
        pending = "";
      } else if (pending.length > 131072) { res.write(pending); pending = ""; }
    }
    if (pending) res.write(pending);
    res.end();
  } catch (error) {
    if (!res.headersSent) res.writeHead(502, { ...corsHeaders, "Content-Type": "text/plain" });
    res.end("production Worker proxy failed: " + String(error?.message || error).slice(0, 200));
  }
});
await new Promise(resolve => proxyServer.listen(0, "127.0.0.1", resolve));
const proxyUrl = "https://127.0.0.1:" + proxyServer.address().port + "/v1/chat/completions";
const browser = await chromium.launch({ headless: true, args: ["--disable-web-security", "--allow-insecure-localhost"] });
const context = await browser.newContext({
  viewport: { width: 810, height: 1080 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  ignoreHTTPSErrors: true,
  userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
});
const page = await context.newPage();
page.on("console", message => { if (message.type() === "error") diagnostics.console_errors.push(message.text().slice(0, 2000)); });
page.on("pageerror", error => diagnostics.page_errors.push(String(error?.stack || error).slice(0, 4000)));
page.on("request", request => {
  if (request.url().includes("/v1/chat/completions") && request.method() === "POST") diagnostics.browser_post = {
    emitted: true, url: request.url(), method: request.method(), headers: safeHeaders(request.headers()), body: String(request.postData() || "").slice(0, 12000)
  };
});
page.on("response", response => {
  if (response.url().includes("/v1/chat/completions") && response.request().method() === "POST") diagnostics.browser_response = {
    status: response.status(), url: response.url(), headers: safeHeaders(response.headers())
  };
});
// Do not mock /api/history: the test reads and writes the same account history used by the iPad preview.
try {
  // Seed the same-origin session before the first document script reads localStorage.
  await page.addInitScript(({ token, historyToken, proxyUrl, workerUrl }) => {
    if (window.top !== window) return;
    localStorage.setItem("openmanus_token", token);
    const originalFetch = window.fetch.bind(window);
    window.fetch = function(input, init) {
      const requestUrl = typeof input === "string" ? input : (input && input.url) || "";
      if (requestUrl.includes("/api/history") && historyToken) {
        const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
        headers.set("Authorization", "Bearer " + historyToken);
        init = { ...(init || {}), headers };
      }
      if (requestUrl.startsWith(workerUrl) && requestUrl.includes("/v1/chat/completions")) {
        return originalFetch(proxyUrl, init);
      }
      return originalFetch(input, init);
    };
    let callback = null;
    Object.defineProperty(window, "__omTaskStatusEvent", {
      configurable: true,
      get() { return callback; },
      set(fn) {
        callback = typeof fn === "function" ? function (...args) {
          window.__omTaskStatusEventCallCount = (window.__omTaskStatusEventCallCount || 0) + 1;
          return fn.apply(this, args);
        } : fn;
      }
    });
    window.__omTaskStatusEventCallCount = 0;
  }, { token: testToken, historyToken, proxyUrl, workerUrl });
  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.locator("#inp").waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await page.locator("#auth-mask").isVisible().catch(() => false), false, "chat test token must authenticate the real Pages browser session");
  const modeSwitch = page.locator("#intent-mode-switch");
  const directModeButton = modeSwitch.locator('[data-exec-mode="direct"]');
  const planModeButton = modeSwitch.locator('[data-exec-mode="plan"]');
  await directModeButton.waitFor({state:"visible",timeout:10000});
  const initialMode = await page.evaluate(() => document.querySelector('#intent-mode-switch [aria-pressed="true"]')?.dataset.execMode);
  assert.ok(initialMode === "direct" || initialMode === "plan", "exactly one execution mode must be selected on page load");
  const assertModeControlStyle = async button => button.evaluate(el => {
    const s = getComputedStyle(el);
    return {background:s.backgroundColor,borderStyle:s.borderTopStyle,borderWidth:s.borderTopWidth,color:s.color};
  });
  const directInitialStyle = await assertModeControlStyle(directModeButton);
  const planInitialStyle = await assertModeControlStyle(planModeButton);
  for (const [label, style] of [["Direct",directInitialStyle],["Plan",planInitialStyle]]) {
    assert.notEqual(style.background, "rgb(0, 0, 0)", label + " must not be hard-coded black");
    assert.notEqual(style.borderStyle, "none", label + " must retain a visible border");
    assert.notEqual(style.borderWidth, "0px", label + " must retain a border width");
  }
  if (initialMode === "direct") {
    await planModeButton.click();
    await page.waitForFunction(() => document.querySelector('#intent-mode-switch [data-exec-mode="plan"]')?.getAttribute("aria-pressed") === "true");
    assert.equal(await directModeButton.getAttribute("aria-pressed"), "false");
    assert.equal(await planModeButton.getAttribute("aria-pressed"), "true");
    await directModeButton.click();
  } else {
    await directModeButton.click();
    await page.waitForFunction(() => document.querySelector('#intent-mode-switch [data-exec-mode="direct"]')?.getAttribute("aria-pressed") === "true");
    assert.equal(await planModeButton.getAttribute("aria-pressed"), "false");
    assert.equal(await directModeButton.getAttribute("aria-pressed"), "true");
    await planModeButton.click();
  }
  await page.waitForFunction(mode => document.querySelector('#intent-mode-switch [data-exec-mode="' + mode + '"]')?.getAttribute("aria-pressed") === "true", initialMode);
  const directPlanVisual = {
    initial_mode: initialMode,
    direct: await assertModeControlStyle(directModeButton),
    plan: await assertModeControlStyle(planModeButton),
    mode_toggle_verified: true
  };
  assert.notEqual(directPlanVisual.direct.background, "rgb(0, 0, 0)");
  assert.notEqual(directPlanVisual.plan.background, "rgb(0, 0, 0)");
  await page.locator("#header-new").click();
  await page.locator("#inp").waitFor({ state: "visible", timeout: 5000 });

  const taskLive = page.locator(".row.assistant .bub .task-live").last();
  const trigger = taskLive.locator(".task-live-trigger");
  const panel = taskLive.locator(".task-live-panel");
  await page.locator("#inp").fill(prompt);
  let output = "";
  const sentAt = Date.now();
  await page.locator("#send").click();

  await taskLive.waitFor({ state: "visible", timeout: 5000 });
  assert.ok(await taskLive.evaluate(el => !!el.closest(".row.assistant .bub")), "task status must belong to its own assistant answer bubble");
  assert.equal(await page.locator("#comp .task-live").count(), 0, "task status must never be mounted in the composer");
  await trigger.click();
  await taskLive.locator(".task-live-event").first().waitFor({ state: "visible", timeout: 3000 });
  const firstStatusMs = Date.now() - sentAt;
  assert.ok(firstStatusMs <= 3000, "first rendered task event must appear within 3 seconds; got " + firstStatusMs + "ms");
  await page.screenshot({ path: path.join(evidenceDir, "01-task-created.png"), fullPage: false });
  await page.evaluate(() => {
    window.__omTaskIdleWarningSeen = false;
    const target = document.querySelector(".row.assistant .bub .task-live .task-live-text");
    new MutationObserver(() => {
      if (target?.textContent?.includes("超过 30 秒无进展，正在检查")) window.__omTaskIdleWarningSeen = true;
    }).observe(target, { childList: true, characterData: true, subtree: true });
  });

  await page.waitForFunction(() => window.__omTaskIdleWarningSeen === true, null, { timeout: 55000 });
  const idleWarningText = await taskLive.locator(".task-live-text").innerText();
  assert.match(idleWarningText, /超过 30 秒无进展，正在检查/);
  await page.screenshot({ path: path.join(evidenceDir, "02-no-progress-warning.png"), fullPage: false });

  await page.waitForFunction(() => {
    const panel = document.querySelector(".row.assistant .bub .task-live .task-live-panel");
    return panel && /任务完成，共\s*\d+(?:\s*\/\s*\d+)?\s*字/.test(document.querySelectorAll(".row.assistant .bub .task-live .task-live-text").item(document.querySelectorAll(".row.assistant .bub .task-live .task-live-text").length - 1)?.textContent || "");
  }, null, { timeout: 500000 });
  const raw = proxiedResponseBody;
  const events = [];
  for (const block of raw.split(/\r?\n\r?\n/)) {
    if (!block.trim()) continue;
    let eventName = "";
    const data = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    }
    const joined = data.join("\n");
    if (!joined || joined === "[DONE]") continue;
    let value;
    try { value = JSON.parse(joined); } catch { continue; }
    const type = eventName || value.type || "";
    if (/^(task_|model_|token_)/.test(type)) events.push({ type, task_id: value.task_id || "", server_time: value.server_time || "", provider: value.provider || "", model: value.model || "", attempt: value.attempt || 0, error_code: value.error_code ?? null, duration_ms: value.duration_ms ?? null, total_chars: value.total_chars ?? value.chars_written ?? null });
    const delta = value.choices?.[0]?.delta?.content;
    if (typeof delta === "string") output += delta;
  }
  const done = events.findLast(x => x.type === "task_done");
  assert.ok(done, "real browser request must receive task_done");
  const outputChars = Array.from(output).length;
  fs.writeFileSync(path.join(evidenceDir, "original-sse-output.txt"), output, "utf8");
  assert.ok(outputChars > 0, "real task must produce a non-empty response; actual characters=" + outputChars);
  assert.equal(Number(done.total_chars), outputChars, "task_done count must equal the actual streamed result character count");
  assert.equal(events[0]?.type, "task_created", "first real browser status must be task_created");
  assert.equal(events[1]?.type, "task_queued", "task_queued must immediately follow task_created");
  const realTaskId = events[0]?.task_id;
  assert.ok(realTaskId, "first status event must include task_id");
  assert.ok(Number.isFinite(Date.parse(events[0]?.server_time || "")), "first status event must include a valid server_time");
  assert.ok(events.every(x => x.task_id === realTaskId && Number.isFinite(Date.parse(x.server_time || ""))), "all real status events must retain the same task_id and server_time");
  const progress = events.filter(x => x.type === "token_progress");
  assert.ok(progress.length >= 10, "real browser stream must receive 200-character progress events");
  progress.forEach((event, index) => assert.equal(event.total_chars, (index + 1) * 200, "progress count must advance by 200"));
  const idleWarningSeen = await page.evaluate(() => window.__omTaskIdleWarningSeen === true);
  assert.ok(idleWarningSeen, "UI must show the 30-second no-progress warning during the real SSE transport pause");
  assert.ok(idlePauseMs >= 30000, "proxy must pause only after the real task_created event for at least 30 seconds");


  await page.waitForTimeout(700); // allow the completed assistant bubble and artifact card to render
  const callbackCount = await page.evaluate(() => window.__omTaskStatusEventCallCount || 0);
  const artifactOpen = /^\s*(`{3,})\s*artifact\b/im.exec(output);
  assert.ok(artifactOpen, "long-form response must be emitted as a markdown artifact, not a chat-bubble essay");
  const artifactLines = output.split(/\r?\n/);
  const artifactStart = artifactLines.findIndex(line => /^\s*`{3,}\s*artifact\b/i.test(line));
  const fenceMatch = /^\s*(`{3,})\s*artifact\b/i.exec(artifactLines[artifactStart]);
  const fenceClose = new RegExp("^\\s*`{" + fenceMatch[1].length + ",}\\s*$");
  let artifactBodyStart = artifactStart + 1;
  while (artifactBodyStart < artifactLines.length && /^\s*(filename|file|name|type|title|language|lang)\s*[:：]/i.test(artifactLines[artifactBodyStart])) artifactBodyStart++;
  if (artifactBodyStart < artifactLines.length && !artifactLines[artifactBodyStart].trim()) artifactBodyStart++;
  let artifactBodyEnd = artifactLines.findLastIndex(line => fenceClose.test(line));
  if (artifactBodyEnd < 0) artifactBodyEnd = artifactLines.length;
  const artifactBody = artifactLines.slice(artifactBodyStart, artifactBodyEnd).join("\n").replace(/^\n+|\s+$/g, "");
  const firstBodyLine = artifactBody.split(/\r?\n/).find(line => line.trim() && !/^\s*#{1,6}\s/.test(line)) || artifactBody.split(/\r?\n/).find(line => line.trim()) || "";
  const lastBodyLine = [...artifactBody.split(/\r?\n/)].reverse().find(line => line.trim()) || "";
  assert.ok(artifactBody.length > 3000, "markdown artifact must contain the complete long-form document");
  const visibleAssistant = page.locator(".row.assistant .bub").last();
  await visibleAssistant.waitFor({state:"visible",timeout:15000});
  const renderedBubble = await visibleAssistant.innerText();
  assert.ok(await visibleAssistant.locator(".art-card").count(), "assistant bubble must show a compact artifact card");
  assert.ok(firstBodyLine.length > 20 && !renderedBubble.includes(firstBodyLine.slice(0,80)), "long-form document body must not be duplicated into the chat bubble");
  const artifactCard = visibleAssistant.locator(".art-card").last();
  await artifactCard.click();
  await page.locator("#preview-pane").waitFor({state:"visible",timeout:10000});
  const previewDocument = page.locator("#preview-body .art-md");
  await previewDocument.waitFor({state:"visible",timeout:10000});
  const previewText = (await previewDocument.evaluate(el => el.textContent)).replace(/\s+/g, " ");
  const normalizedLastBodyLine = lastBodyLine.replace(/[\*_~`]/g, "").replace(/^\s*(?:[-*]\s+|\d+[.)]\s+)/, "").replace(/\s+/g, " ").trim();
  assert.ok(previewText.includes(firstBodyLine.slice(0, Math.min(60, firstBodyLine.length))), "preview pane must render the beginning of the full document");
  assert.ok(previewText.includes(normalizedLastBodyLine.slice(-Math.min(60, normalizedLastBodyLine.length))), "preview pane must render the ending of the full document");
  const previewScrollMetrics = await previewDocument.evaluate(el => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    overflowY: getComputedStyle(el).overflowY
  }));
  assert.ok(["auto","scroll"].includes(previewScrollMetrics.overflowY), "markdown document element must own vertical scrolling");
  assert.ok(previewScrollMetrics.scrollHeight > previewScrollMetrics.clientHeight, "long-form markdown document must overflow its visible iPad viewport");

  const persistedTask = page.locator(".row.assistant .bub .task-live").last();
  await persistedTask.waitFor({ state: "visible", timeout: 15000 });
  assert.match(await persistedTask.locator(".task-live-text").innerText(), /任务完成，共/);
  const persistedPanel = persistedTask.locator(".task-live-panel");
  assert.equal(await persistedPanel.isVisible(), true, "completed task timeline must remain expanded in the live chat");
  const latestEvent = persistedPanel.locator(".task-live-event").last();
  assert.equal(await latestEvent.getAttribute("data-server-time"), done.server_time, "completion row must retain the exact server_time from the real task_done event");
  assert.match(await latestEvent.innerText(), /任务完成，共/);
  await page.screenshot({ path: path.join(evidenceDir, "03-task-done.png"), fullPage: false });

  assert.ok(diagnostics.browser_post, "browser must have made a real chat request to the Worker");
  assert.ok(diagnostics.proxy_post, "proxy must have received the browser chat request");
  assert.ok(diagnostics.response, "proxy must capture the real Worker response");
  assert.equal(diagnostics.response.status, 200, "real Worker chat request must succeed");
  assert.match(diagnostics.response.headers["content-type"] || "", /text\/event-stream/i, "browser must receive the real Worker SSE response");

  const starts = events.filter(x => x.type === "model_start");
  assert.ok(starts.length >= 2, "long task must show a real model change in the live event stream");
  assert.ok(starts.every(x => x.provider && x.model && x.attempt >= 1), "each model_start must expose provider, model, and attempt number");
  await panel.waitFor({ state: "visible" });
  const timelineText = await panel.innerText();
  assert.match(timelineText, /正在用/);
  for (const start of starts) {
    assert.ok(timelineText.includes(start.provider), "model switch row must show provider " + start.provider);
    assert.ok(timelineText.includes(start.model), "model switch row must show model " + start.model);
  }
  assert.ok(starts.some((x, i) => i > 0 && x.model !== starts[0].model), "second model_start must identify a different model");
  assert.ok(callbackCount > 0, "frontend task event callback must observe real SSE events");
  const observedStates = await taskLive.evaluate(el => el.dataset.state);
  assert.ok(["running", "retry", "done"].includes(observedStates), "successful task status must remain non-failed in the UI");

  const dotColors = await taskLive.evaluate(el => {
    const dot = el.querySelector(".task-live-dot");
    const result = {};
    for (const [state, expected] of [["running", "rgb(22, 163, 74)"], ["retry", "rgb(214, 158, 18)"], ["failed", "rgb(220, 38, 38)"]]) {
      el.dataset.state = state;
      result[state] = getComputedStyle(dot).backgroundColor;
      if (result[state] !== expected) throw new Error(state + " dot color mismatch: " + result[state]);
    }
    el.dataset.state = "running";
    return result;
  });

  const evidence = {
    result: "PASS",
    page: baseUrl,
    viewport: "iPad-sized 810x1080",
    task_id: realTaskId,
    task_created_server_time: events[0].server_time,
    task_done_server_time: done.server_time,
    display_only: true,
    direct_plan_visual: directPlanVisual,
    actual_output_characters: outputChars,
    artifact_body_characters: artifactBody.length,
    artifact_card_visible: await visibleAssistant.locator(".art-card").count() > 0,
    chat_bubble_contains_document_body: renderedBubble.includes(firstBodyLine.slice(0,80)),
    preview_contains_document_start: previewText.includes(firstBodyLine.slice(0, Math.min(60, firstBodyLine.length))),
    preview_contains_document_end: previewText.includes(normalizedLastBodyLine.slice(-Math.min(60, normalizedLastBodyLine.length))),
    preview_scrollable_on_ipad: previewScrollMetrics.scrollHeight > previewScrollMetrics.clientHeight && ["auto","scroll"].includes(previewScrollMetrics.overflowY),
    first_status_ms: firstStatusMs,
    model_attempts: starts,
    event_count: events.length,
    frontend_event_callback_count: callbackCount,
    output_chars: outputChars,
    task_done_chars: done.total_chars,
    status_dot_colors: dotColors,
    timeline_contains_model_calls: /正在调用/.test(timelineText),
    idle_warning_seen: idleWarningSeen,
    idle_warning_text: idleWarningText,
    idle_transport_pause_ms: idlePauseMs,
    progress_events: progress.map(x => x.total_chars),
    screenshots: ["01-task-created.png", "02-no-progress-warning.png", "03-task-done.png"]
  };
  fs.writeFileSync(path.join(evidenceDir, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  process.stdout.write(JSON.stringify(evidence, null, 2) + "\n");
} catch (error) {
  diagnostics.failure = String(error?.stack || error).slice(0, 6000);
  try {
    diagnostics.frontend_event_callback_count = await page.evaluate(() => window.__omTaskStatusEventCallCount || 0);
    diagnostics.panel_dom = await page.locator(".row.assistant .bub .task-live").last().evaluate(el => el.outerHTML).catch(() => "task-live element unavailable");
    await page.screenshot({ path: path.join(evidenceDir, "failure-page.png"), fullPage: true, timeout: 15000 });
  } catch (captureError) { diagnostics.failure_capture_error = String(captureError?.message || captureError).slice(0, 1000); }
  fs.writeFileSync(path.join(evidenceDir, "failure-diagnostics.json"), JSON.stringify(diagnostics, null, 2) + "\n");
  process.stderr.write("LIVE_TASK_BROWSER_E2E_FAILED: " + String(error?.message || error).slice(0, 600) + "\n");
  process.stderr.write("FAILURE_EVIDENCE: artifacts/failure-diagnostics.json\n");
  process.exitCode = 1;
} finally {
  if (!diagnostics.failure) {
    try { diagnostics.frontend_event_callback_count = await page.evaluate(() => window.__omTaskStatusEventCallCount || 0); } catch {}
  }
  if (diagnostics.browser_post || diagnostics.proxy_post || diagnostics.upstream_request || diagnostics.response) fs.writeFileSync(path.join(evidenceDir, "network-sse-diagnostics.json"), JSON.stringify(diagnostics, null, 2) + "\n");
  if (diagnostics.failure) {
    diagnostics.failure_screenshot_path = fs.existsSync(path.join(evidenceDir, "failure-page.png")) ? "artifacts/failure-page.png" : null;
    fs.writeFileSync(path.join(evidenceDir, "failure-diagnostics.json"), JSON.stringify(diagnostics, null, 2) + "\n");
  }
  await context.close();
  await browser.close();
  await new Promise(resolve => proxyServer.close(resolve));
  fs.rmSync(tlsDir, { recursive: true, force: true });
}