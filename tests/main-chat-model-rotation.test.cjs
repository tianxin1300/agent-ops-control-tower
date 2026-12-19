'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'index.html'), 'utf8');
const handlerStart = worker.indexOf('const writingRotation = b.writing_rotation === true;');
const handlerEnd = worker.indexOf('if (!interrupted)', handlerStart);
const handler = worker.slice(handlerStart, handlerEnd);
const routeStart = worker.indexOf('async function tryAllFree(');
const routeEnd = worker.indexOf('// ================= v34 连接器', routeStart);
const route = worker.slice(routeStart, routeEnd);

test('all chat requests rotate OpenRouter, Groq, Gemini, then NVIDIA', () => {
  assert.match(handler, /canonicalRotation: !writingRotation/);
  assert.match(worker, /canonicalRotation: true/); // hot-news validation retries use the same provider chain
  assert.match(route, /const canonicalOrder = \["OpenRouter", "Groq", "Gemini", "NVIDIA"\]/);
  assert.match(route, /requested && canonicalOrder\.includes\(requested\) \? \[requested, \.\.\.canonicalOrder\.filter/);
  assert.match(route, /models: WORK_MODELS\.groq/);
  assert.match(route, /WORK_MODELS\.groq\.filter/);
  assert.match(worker, /const WORK_MODELS = \{/);
  assert.match(worker, /const CODE_OR_MODELS = \[/);
  assert.match(route, /modelOnly: opts\.canonicalRotation \|\| opts\.modelOnly/);
});

test('finish_reason=length resumes with the next provider and preserves already emitted text', () => {
  assert.match(route, /noAutoContinue: opts\.providerOnly === true \|\| opts\.canonicalRotation === true/);
  assert.match(worker, /noAutoContinue: options\.noAutoContinue === true/);
  assert.match(route, /opts\.canonicalRotation && r\.finish_reason === "length"/);
  assert.match(route, /partial = all \|\| r\.text; hops\+\+; attempts\+\+;/);
  assert.match(route, /continue providerLoop/);
  assert.match(route, /name === "Groq" && model === "openai\/gpt-oss-20b"/);
  assert.match(route, /content: partial/);
  assert.match(route, /从断开的地方直接往下写，不要重复上面已写的内容/);
  assert.match(worker, /finish_reason: r\.finish \|\| ""/);
  assert.match(worker, /candidate\.finishReason === "MAX_TOKENS" \? "length"/);
});

test('Kaggle is not invoked by any chat or model-rotation path', () => {
  assert.equal((worker.match(/kaggleStream\(/g) || []).length, 0, 'Kaggle streaming function is fully removed');
  assert.doesNotMatch(handler, /kaggleStream|AGG/);
  assert.match(handler, /不会调用 Kaggle/);
  assert.match(worker, /const SRC_ORDER = \["Groq", "OpenRouter", "Cerebras", "DeepSeek", "Zhipu", "NVIDIA", "Gemini"/);
});

test('the public chat path does not alter credentials, task ID generation, or deployment configuration', () => {
  assert.match(handler, /canonicalRotation: !writingRotation/);
  assert.match(worker, /let apiTaskId =/);
  assert.doesNotMatch(handler, /GROQ_API_KEY\s*=|GEMINI_API_KEY\s*=|OPENROUTER_API_KEY\s*=/);
});

test('task_failed SSE terminal is not overwritten by the post-stream success fallback', () => {
  const start = frontend.indexOf('const onTaskEvent =');
  const end = frontend.indexOf('window.__omTaskStatusEvent = onTaskEvent', start);
  const handler = frontend.slice(start, end);
  assert.match(handler, /type === "task_failed"[\s\S]*am\.failed = true/);
  const finish = frontend.slice(frontend.indexOf('await autoContinuePartial(c, am)'), frontend.indexOf('hardAfterReply(c, am)'));
  assert.match(finish, /if \(!am\.failed && !am\.stopped\)/);
});

test('Code Mode failure and awaiting approval remain distinct terminal states in the chat UI', () => {
  const routeStart = worker.indexOf('codeResult = await codeChatEntry');
  const routeEnd = worker.indexOf('// v94', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.match(route, /codeResult\.pending_id\)\) apiOutcome = "awaiting_approval"/);
  assert.match(route, /codeResult\.pending === true\) apiOutcome = "running"/);
  assert.match(route, /apiFailureCode = "code_mode_exception"/);
  assert.match(route, /emitTaskEvent\("task_failed"/);
  assert.match(route, /emitTaskEvent\("task_awaiting_approval"/);
  assert.match(route, /conclusion: "failure", tool_conclusion: "failure", delivery_conclusion: "not_delivered"/);
  const handlerStart = frontend.indexOf('const onTaskEvent =');
  const handlerEnd = frontend.indexOf('window.__omTaskStatusEvent = onTaskEvent', handlerStart);
  const handler = frontend.slice(handlerStart, handlerEnd);
  assert.match(handler, /task_failed"\) \{ taskState = "failed"; am\.failed = true; taskStatus\.conclusion = "failure"; \}/);
  assert.match(handler, /task_awaiting_approval"\) \{ taskState = "awaiting_approval"; am\.awaitingConfirmation = true; taskStatus\.conclusion = null; taskStatus\.delivery_conclusion = "awaiting_approval"; \}/);
  assert.match(handler, /task_done" \|\| type === "task_awaiting_approval"/);
});
test('Code Mode propagates safe rejection codes and authentication failures into task terminals', () => {
  const entryStart = worker.indexOf('async function codeChatEntry(');
  const entryEnd = worker.indexOf('// 前端带 stream:true', entryStart);
  const entry = worker.slice(entryStart, entryEnd);
  assert.match(entry, /reason: appRepos\.reason \|\| "github_app_installation_denied"/);
  const routeStart = worker.indexOf('if (codeForced || codeIn || codeKind) {');
  const routeEnd = worker.indexOf('// v94', routeStart);
  const route = worker.slice(routeStart, routeEnd);
  assert.match(route, /apiFailureCode = "authentication_required"/);
  assert.match(route, /apiFailureCode = String\(codeResult\.error_code \|\| codeResult\.reason \|\| "code_task_failed"\)/);
  assert.match(route, /error_code: apiFailureCode \|\| "code_task_failed"/);
  assert.match(frontend, /e\.error_code \|\| e\.error \|\| "执行未完成"/);
});
