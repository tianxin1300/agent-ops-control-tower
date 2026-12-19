'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');

test('LIVE-TASK-001: streamed task events are server-stamped and correlated to the server task id', () => {
  assert.match(worker, /const emitTaskEvent = async \(type, detail = \{\}\) =>/);
  assert.match(worker, /task_id: apiTaskId, server_time: new Date\(\)\.toISOString\(\)/);
  assert.match(worker, /emitTaskEvent\("task_created"/);
  assert.match(worker, /emitTaskEvent\("task_queued"/);
  assert.match(worker, /emitTaskEvent\("task_done"/);
  assert.match(worker, /emitTaskEvent\("task_failed"/);
  assert.match(worker, /apiAuditReady && apiExecution/);
  assert.match(worker, /responseHeaders\["X-OpenManus-Trace-Id"\] = apiRequestId/);
  const createdAt = worker.indexOf('await emitTaskEvent("task_created"');
  const streamIdentityAt = worker.indexOf('apiPrincipal = (await userFromReq', createdAt);
  assert.ok(createdAt >= 0 && streamIdentityAt > createdAt, "SSE task_created must be flushed before asynchronous identity/audit preflight");
});

test('LIVE-TASK-002: provider rotation emits provider/model start, timeout, error and retry events', () => {
  assert.match(worker, /onModelEvent\("model_start", \{ provider: name, model/);
  assert.match(worker, /onModelEvent\(timedOut \? "model_timeout" : "model_error"/);
  assert.match(worker, /onModelEvent\("model_retry"/);
  assert.match(worker, /error_code: errorCode, duration_ms: durationMs/);
  assert.match(worker, /status = r\.status \|\| 0; detail = r\.detail \|\| r\.err \|\| ""/);
  assert.match(worker, /const failureMeta = \{\};\s*try \{\s*const r = await callOAI/);
  assert.match(worker, /duration_ms: Number\(failureMeta\.duration_ms\) \|\| 0/);
  assert.match(worker, /status: r\.status \|\| 0, detail: r\.detail \|\| r\.err/);
  assert.match(worker, /const canonicalOrder = \["OpenRouter", "Groq", "Gemini", "NVIDIA"\]/);
  assert.match(worker, /requested && canonicalOrder\.includes\(requested\) \? \[requested, \.\.\.canonicalOrder\.filter/);
  assert.match(worker, /return name === requested && opts\.model \? \[opts\.model, \.\.\.canonical\.filter/);
  assert.match(worker, /return \(name === requested && opts\.model\)/);
  assert.match(worker, /const geminiModels = opts\.modelOnly && name === requested && opts\.model/);
  assert.match(worker, /lastStatus = res\.status/);
  assert.match(worker, /duration_ms: lastDuration/);
  assert.match(worker, /error_code: errorCode, duration_ms: durationMs/);
  assert.match(worker, /onModelEvent\("model_retry", \{ provider: "Gemini"/);
  assert.match(worker, /onModelEvent\("task_continue"/);
  assert.match(worker, /onModelEvent: emitTaskEvent/);
});

test('LIVE-TASK-003: streamed output emits progress every 200 characters and final total', () => {
  assert.match(worker, /nextProgressChars = 200/);
  assert.match(worker, /while \(progressChars >= nextProgressChars\)/);
  assert.match(worker, /nextProgressChars \+= 200/);
  assert.match(worker, /total_chars: progressChars/);
  assert.match(worker, /const emitProgressForText = async/);
  assert.match(worker, /Array\.from\(String\(value \|\| ""\)\)\.length/);
  assert.match(worker, /if \(rest\) await write\(sse\(rest\)\)/);
  assert.match(worker, /const written = await rawWrite\(output\);\s*if \(visibleDelta\) await emitProgressForText\(visibleDelta\)/);
});

test('LIVE-TASK-004: task status is rendered inside its own assistant bubble, never in the composer', () => {
  assert.match(frontend, /async function readSSE\(r, onDelta, extra = \{\}, onTaskEvent = \(\) => \{\}\)/);
  assert.match(frontend, /line\.startsWith\("event:"\)/);
  assert.match(frontend, /line\.startsWith\("data:"\)/);
  assert.match(frontend, /function createTaskStatusUI\(m\)/);
  assert.match(frontend, /const taskStatusUI = m\.role === "assistant" \? createTaskStatusUI\(m\) : null/);
  assert.match(frontend, /am\.taskStatus = \{(?:task_id:chatTaskId,)?state:"running"/);
  assert.match(frontend, /const taskStatus = am\.taskStatus/);
  assert.match(frontend, /e\.task_id !== chatTaskId/);
  assert.doesNotMatch(frontend, /id="task-live"/);
  assert.doesNotMatch(frontend, /#comp[^\\n]*task-live/);
  assert.match(frontend, /超过 30 秒无进展，正在检查/);
  assert.match(frontend, /max-height:min\(42vh,340px\)/);
  assert.match(frontend, /-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent/);
  assert.match(frontend, /@media\(max-width:600px\)/);
});

test('LIVE-TASK-005: long-writing provider slots stay in one task until the frontend confirms the final total', () => {
  assert.match(worker, /apiOutcome === "completed" && b\.writing_rotation !== true/);
  assert.match(worker, /长文模型轮换请求结束，等待前端判断是否续写/);
  assert.match(frontend, /window\.__omTaskStatusEvent\(type, event\)/);
  assert.match(frontend, /window\.__omTaskStatusEvent\("task_done", \{ task_id: taskId/);
  assert.match(frontend, /window\.__omTaskStatusEvent\("task_failed", \{ task_id: taskId/);
});

test('LIVE-TASK-006: named task SSE events and OpenAI deltas are parsed from the same stream', async () => {
  const vm = require('node:vm');
  const start = frontend.indexOf('async function readSSE(');
  const end = frontend.indexOf('async function requestReply(', start);
  assert.ok(start >= 0 && end > start, 'readSSE source boundary exists');
  const sandbox = { TextDecoder, SyntaxError, JSON, String };
  vm.runInNewContext(frontend.slice(start, end) + '\nglobalThis.__readSSE = readSSE;', sandbox);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('event: task_created\ndata: {"type":"task_created","task_id":"task-live-123","server_time":"2026-12-15T14:00:00.000Z"}\n\n'));
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"hello "}}]}\n\n'));
      controller.enqueue(encoder.encode('event: token_progress\ndata: {"type":"token_progress","task_id":"task-live-123","server_time":"2026-12-15T14:00:01.000Z","chars_written":200}\n\n'));
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"world"}}]}\n\n'));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  const events = [], deltas = [];
  const output = await sandbox.__readSSE(new Response(stream), value => deltas.push(value), {}, (type, event) => events.push({type, event}));
  assert.equal(output, 'hello world');
  assert.deepEqual(deltas, ['hello ', 'hello world']);
  assert.deepEqual(events.map(x => x.type), ['task_created', 'token_progress']);
  assert.equal(events[0].event.task_id, 'task-live-123');
  assert.equal(events[1].event.chars_written, 200);
});


test('LIVE-TASK-007: retry attempt identity is announced and adopted before later status events', () => {
  const codeProjectStart = worker.indexOf('async function codeProject(');
  const codeProjectEnd = worker.indexOf('\nasync function codeConfirm(', codeProjectStart);
  const codeProject = worker.slice(codeProjectStart, codeProjectEnd);
  assert.match(codeProject, /attempt, project: tag,[\s\S]*event: \{ type: "created"[\s\S]*attempt/);
  assert.match(codeProject, /createdTaskRecord[\s\S]*onTaskAttempt\(\{ task_id: taskId, parent_task_id: parentTaskId, attempt \}\)/);
  const chatStart = worker.indexOf('async function codeChatEntry(');
  const chatEnd = worker.indexOf('\n// 前端带 stream:true', chatStart);
  const chat = worker.slice(chatStart, chatEnd);
  assert.match(chat, /priorTask\.attempt[\s\S]*taskId = codeNewTaskId\(\)/);
  assert.match(chat, /parentTaskId = taskId/, "each subsequent retry must link to the immediately preceding attempt");
  assert.match(chat, /codeProject\(env, user, proj, req, history, !!o\.ui, taskId, parentTaskId, attempt, o\.onTaskAttempt\)/);
  const routeStart = worker.indexOf('codeResult = await codeChatEntry');
  const routeEnd = worker.indexOf('if (codeResult)', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.match(route, /onTaskAttempt: async attemptInfo[\s\S]*emitTaskEvent\("task_attempt"/);
  const handlerStart = frontend.indexOf('const onTaskEvent =');
  const handlerEnd = frontend.indexOf('window.__omTaskStatusEvent = onTaskEvent', handlerStart);
  const handler = frontend.slice(handlerStart, handlerEnd);
  assert.match(frontend, /let chatTaskId = taskMessage\.task_id/);
  assert.match(handler, /type === "task_attempt"[\s\S]*e\.parent_task_id[\s\S]*chatTaskId/);
  assert.match(handler, /taskMessage\.task_id = nextTaskId/);
  assert.match(handler, /window\.__omActiveTaskId = nextTaskId/);
});
