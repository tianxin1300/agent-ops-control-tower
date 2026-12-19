import assert from "node:assert/strict";

const baseUrl = String(process.env.LIVE_TASK_WORKER_URL || "").replace(/\/$/, "");
const token = String(process.env.LIVE_TASK_STATUS_TEST_TOKEN || "").trim();
const requestId = String(process.env.LIVE_TASK_REQUEST_ID || Date.now()).replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 100);
assert.match(baseUrl, /^https:\/\//, "LIVE_TASK_WORKER_URL must be HTTPS");

const taskId = "task-live-e2e-" + requestId;
const prompt = "请用中文写一篇不少于2200个汉字的完整长文，主题为“人工智能如何提升普通人的学习与工作效率”。必须连续输出正文，不要只给提纲，不要提前结束；至少包含引言、学习场景、工作场景、风险与边界、实施建议和结论。不要输出 CHAPTER_COMPLETE 标记。";
const controller = new AbortController();
const overallTimer = setTimeout(() => controller.abort(new Error("live task timed out after 240 seconds")), 240000);
const startedAt = Date.now();
let firstStatusAt = 0, firstTimer = null, full = "", doneEvent = null, failedEvent = null;
const events = [], modelStarts = [];
const headers = { "Content-Type": "application/json", Accept: "text/event-stream" };
if (token) headers.Authorization = "Bearer " + token;

function consumeBlock(block) {
  if (!block.trim()) return;
  let eventName = "";
  const data = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) eventName = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trim());
  }
  const raw = data.join("\n");
  if (!raw || raw === "[DONE]") return;
  let payload;
  try { payload = JSON.parse(raw); } catch { return; }
  const type = eventName || payload.type || "";
  if (type.startsWith("task_") || type.startsWith("model_") || type.startsWith("token_")) {
    if (!firstStatusAt) {
      firstStatusAt = Date.now();
      if (firstTimer) clearTimeout(firstTimer);
    }
    assert.equal(payload.task_id, taskId, type + " must carry the server task id");
    assert.ok(payload.server_time, type + " must carry server_time");
    events.push({ type, task_id: payload.task_id || "", server_time: payload.server_time, provider: payload.provider || "", model: payload.model || "", attempt: payload.attempt || 0, chars_written: payload.chars_written || payload.total_chars || 0, error_code: payload.error_code || "", duration_ms: payload.duration_ms ?? null });
    if (type === "model_start") {
      assert.ok(payload.provider, "model_start must include provider");
      assert.ok(payload.model, "model_start must include model");
      modelStarts.push({ provider: payload.provider, model: payload.model });
      process.stdout.write("MODEL " + payload.provider + " " + payload.model + "\n");
    }
    if (type === "task_done") doneEvent = payload;
    if (type === "task_failed") failedEvent = payload;
    return;
  }
  const delta = payload.choices?.[0]?.delta?.content;
  if (typeof delta === "string" && delta) full += delta;
}

try {
  const response = await fetch(baseUrl + "/v1/chat/completions", {
    method: "POST",
    headers,
    signal: controller.signal,
    body: JSON.stringify({
      model: "auto",
      messages: [{ role: "user", content: prompt }],
      message: prompt,
      stream: true,
      task_id: taskId,
      request_id: "live-task-status-" + requestId,
      disable_kaggle_fallback: true,
      connectors: false
    })
  });
  assert.equal(response.status, 200, "Worker chat endpoint must return HTTP 200; got " + response.status);
  assert.match(response.headers.get("content-type") || "", /text\/event-stream/i, "Worker must return an SSE stream");
  assert.ok(response.body, "Worker SSE body is required");
  firstTimer = setTimeout(() => {
    if (!firstStatusAt) controller.abort(new Error("first task status event did not arrive within 3 seconds"));
  }, 3000);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      consumeBlock(block);
    }
  }
  if (buffer.trim()) consumeBlock(buffer);
  if (failedEvent) throw new Error("Worker task_failed: " + JSON.stringify({ event: failedEvent, events, output_tail: full.slice(-600) }));
  assert.ok(firstStatusAt, "at least one task status event must arrive");
  const firstStatusMs = firstStatusAt - startedAt;
  assert.ok(firstStatusMs <= 3000, "first status event must arrive within 3 seconds; got " + firstStatusMs + "ms");
  assert.ok(modelStarts.length > 0, "at least one model_start event is required");
  assert.ok(doneEvent, "task_done event is required");
  const totalChars = Array.from(full).length;
  assert.equal(events[0]?.type, "task_created", "the first real status event must be task_created");
  assert.equal(events[1]?.type, "task_queued", "task_queued must immediately follow task_created");
  const realTaskId = events[0]?.task_id;
  assert.equal(realTaskId, taskId, "first status must include the exact server task_id");
  assert.ok(Number.isFinite(Date.parse(events[0]?.server_time || "")), "first status must include server_time");
  assert.ok(events.every(x => x.task_id === realTaskId && Number.isFinite(Date.parse(x.server_time || ""))), "all status events must retain task_id and server_time");
  assert.ok(totalChars >= 2000, "real long task must generate at least 2000 characters; got " + totalChars);
  const progressEvents = events.filter(x => x.type === "token_progress");
  assert.ok(progressEvents.length >= 10, "200-character token_progress events must be emitted throughout the long task");
  progressEvents.forEach((event, index) => {
    assert.equal(event.chars_written, (index + 1) * 200, "token_progress must advance in exact 200-character increments");
  });
  assert.equal(Number(doneEvent.total_chars || doneEvent.chars_written), totalChars, "task_done total must exactly equal the actual streamed response character count");
  process.stdout.write(JSON.stringify({
    result: "PASS",
    task_id: taskId,
    first_status_ms: firstStatusMs,
    model_attempts: modelStarts,
    event_count: events.length,
    progress_events: progressEvents.length,
    progress_char_sequence: progressEvents.map(x => x.chars_written),
    total_chars: totalChars,
    task_done_chars: doneEvent.total_chars || doneEvent.chars_written,
    event_sequence: events.map(x => x.type)
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write("LIVE_TASK_STATUS_E2E_FAILED: " + String(error && error.message || error).slice(0, 3000) + "\n");
  process.exitCode = 1;
} finally {
  clearTimeout(overallTimer);
  if (firstTimer) clearTimeout(firstTimer);
}
