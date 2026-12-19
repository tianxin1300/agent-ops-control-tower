import assert from "node:assert/strict";

const baseUrl = String(process.env.LIVE_TASK_WORKER_URL || "").replace(/\/$/, "");
const token = String(process.env.LIVE_TASK_STATUS_TEST_TOKEN || "").trim();
const requestId = String(process.env.LIVE_TASK_REQUEST_ID || Date.now()).replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 100);
assert.match(baseUrl, /^https:\/\//, "LIVE_TASK_WORKER_URL must be HTTPS");

const taskId = "task-live-failure-" + requestId;
const invalidModel = "openmanus-e2e/nonexistent-model-404";
const prompt = "请用中文简短说明：为什么模型服务需要故障切换？请给出三个要点。";
const startedAt = Date.now();
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(new Error("failure rotation E2E timed out")), 120000);
const headers = { "Content-Type": "application/json", Accept: "text/event-stream" };
if (token) headers.Authorization = "Bearer " + token;
const events = [];
let output = "", taskDone = null;

function consume(block) {
  if (!block.trim()) return;
  let name = "";
  const data = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) name = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trim());
  }
  const raw = data.join("\n");
  if (!raw || raw === "[DONE]") return;
  let value;
  try { value = JSON.parse(raw); } catch { return; }
  const type = name || value.type || "";
  if (/^(task_|model_)/.test(type)) {
    events.push({
      type,
      provider: value.provider || "",
      model: value.model || "",
      error_code: value.error_code ?? null,
      duration_ms: value.duration_ms ?? null,
      attempt: value.attempt ?? null,
      server_time: value.server_time || ""
    });
    if (type === "task_done") taskDone = value;
    if (type === "task_failed") throw new Error("Worker task_failed: " + String(value.error || "unknown").slice(0, 200));
    return;
  }
  const delta = value.choices?.[0]?.delta?.content;
  if (typeof delta === "string") output += delta;
}

try {
  const response = await fetch(baseUrl + "/v1/chat/completions", {
    method: "POST",
    headers,
    signal: controller.signal,
    body: JSON.stringify({
      model: invalidModel,
      provider: "Gemini",
      messages: [{ role: "user", content: prompt }],
      message: prompt,
      stream: true,
      task_id: taskId,
      request_id: "live-task-failure-" + requestId,
      disable_kaggle_fallback: true,
      connectors: false
    })
  });
  assert.equal(response.status, 200, "Worker chat endpoint must return HTTP 200");
  assert.match(response.headers.get("content-type") || "", /text\/event-stream/i);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf("\n\n")) >= 0) {
      consume(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
    }
  }
  if (buffer.trim()) consume(buffer);

  const firstStart = events.findIndex(e => e.type === "model_start");
  assert.ok(firstStart >= 0, "first model_start is required");
  const failedStart = events[firstStart];
  assert.equal(failedStart.provider, "Gemini");
  assert.equal(failedStart.model, invalidModel, "the intentionally invalid model must be attempted first; events=" + JSON.stringify(events));
  const errorIndex = events.findIndex((e, i) => i > firstStart && (e.type === "model_error" || e.type === "model_timeout"));
  assert.ok(errorIndex > firstStart, "real upstream failure event must follow the first model_start");
  assert.equal(events[firstStart].attempt, 1, "the first model_start must be attempt 1");
  const failure = events[errorIndex];
  assert.ok(Number.isFinite(Date.parse(failure.server_time)), "real upstream failure must carry server_time");
  assert.ok([404, 429, "timeout"].includes(failure.error_code), "first upstream model must produce a real 404/429/timeout; got " + JSON.stringify({ failure, events }));
  assert.ok(Number.isFinite(failure.duration_ms) && failure.duration_ms >= 0, "failure duration_ms must be recorded");
  const retryIndex = events.findIndex((e, i) => i > errorIndex && e.type === "model_retry");
  assert.ok(retryIndex > errorIndex, "model_retry must follow model_error/model_timeout");
  assert.equal(retryIndex, errorIndex + 1, "model_retry must immediately follow the real upstream failure event");
  assert.equal(events[retryIndex].error_code, failure.error_code, "model_retry must carry the first upstream error code");
  assert.ok(events[retryIndex].duration_ms >= 0, "model_retry must carry the first attempt duration");
  const nextStartIndex = events.findIndex((e, i) => i > retryIndex && e.type === "model_start");
  assert.ok(nextStartIndex > retryIndex, "next model_start must follow model_retry");
  assert.equal(nextStartIndex, retryIndex + 1, "the next model_start must immediately follow model_retry");
  assert.equal(events[nextStartIndex].attempt, events[retryIndex].attempt, "fallback model_start must expose the retry attempt number");
  assert.ok(Number.isFinite(Date.parse(events[retryIndex].server_time)) && Number.isFinite(Date.parse(events[nextStartIndex].server_time)), "retry and fallback start must carry server_time");
  assert.notEqual(events[nextStartIndex].model, invalidModel, "fallback must start a different model");
  assert.ok(taskDone, "fallback must complete and emit task_done");
  assert.ok(output.trim().length > 0, "fallback must return real model output");
  assert.equal(Number(taskDone.total_chars || taskDone.chars_written), Array.from(output).length, "task_done must equal actual fallback output characters");

  process.stdout.write(JSON.stringify({
    result: "PASS",
    task_id: taskId,
    elapsed_ms: Date.now() - startedAt,
    first_model: failedStart.model,
    first_error_type: failure.type,
    first_error_code: failure.error_code,
    first_error_duration_ms: failure.duration_ms,
    retry_event: events[retryIndex],
    next_model: events[nextStartIndex].model,
    output_chars: Array.from(output).length,
    task_done_chars: taskDone.total_chars || taskDone.chars_written || 0,
    event_sequence: events.map(e => e.type)
  }, null, 2) + "\n");
} catch (error) {
  process.stderr.write("LIVE_TASK_FAILURE_E2E_FAILED: " + String(error?.message || error).slice(0, 500) + "\n");
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
}
