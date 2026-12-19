'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const issueAgent = fs.readFileSync(path.join(__dirname, '..', '.github', 'scripts', 'issue-agent.mjs'), 'utf8');

test('S5-OPENAI-ENVELOPE-01: OpenAI-compatible entry exposes correlation headers and lifecycle audit', () => {
  const start = worker.indexOf('if (path === "/v1/chat/completions" && request.method === "POST")');
  const end = worker.indexOf('// 不存在的 /api/ 接口要明确报错', start);
  assert.ok(start >= 0 && end > start);
  const route = worker.slice(start, end);
  assert.match(route, /codeChannelExecutionParentTaskResolve\(env, "openai_api", apiPrincipal, b\.parent_task_id, apiTaskId\)/);
  assert.match(route, /apiParent\.parent_task_id \? \{ parent_task_id: apiParent\.parent_task_id \} : \{\}/);
  assert.match(route, /codeChannelExecutionContext\("openai_api"/);
  assert.match(route, /codeChannelExecutionRecord\(env, apiExecution, \{ type: "request_received"/);
  assert.match(route, /type: "intent_declared", intent: "chat_completion"/);
  assert.match(route, /type: "authorization_decided", decision: "allow"/);
  assert.match(route, /X-OpenManus-Task-Id/);
  assert.match(route, /X-OpenManus-Request-Id/);
  assert.match(route, /X-OpenManus-Trace-Id/);
  assert.ok(route.includes('const terminalType = apiOutcome === "completed" ? "response_ready" : apiOutcome === "awaiting_approval" ? "awaiting_approval" : apiOutcome === "running" ? "in_progress" : "handler_failed"'));
  assert.match(route, /type: terminalType/);
  const resolverStart = worker.indexOf('async function codeChannelExecutionParentTaskResolve(');
  const resolverEnd = worker.indexOf('const CODE_CHANNEL_RECORD_LOCKS', resolverStart);
  const resolver = worker.slice(resolverStart, resolverEnd);
  assert.match(resolver, /record\.audit_status !== 'complete'/);
  assert.match(resolver, /String\(record\.task_id \|\| ''\) !== parentId/);
  assert.match(resolver, /parent\.policy\.scope\.channel !== String\(channel \|\| ''\)\.trim\(\)\.toLowerCase\(\)/);
  assert.match(resolver, /parent\.user !== user \|\| parent\.ueap\.actor !== user/);
});

test('S2-AUDIT-FAIL-CLOSED-01: OpenAI terminal audit failure is observable and cannot remain completed', () => {
  const start = worker.indexOf('if (path === "/v1/chat/completions" && request.method === "POST")');
  const end = worker.indexOf('// 不存在的 /api/ 接口要明确报错', start);
  const route = worker.slice(start, end);
  assert.match(route, /const terminal = apiAuditReady && apiExecution\s*\?\s*await codeChannelExecutionRecord/);
  assert.match(route, /apiAuditReady = true/);
  assert.match(route, /if \(!terminal\)/);
  assert.match(route, /apiOutcome = "audit_failed"/);
  assert.doesNotMatch(route, /codeChannelExecutionRecord\([^\n]+\)\.catch\(\(\) => null\)/);
});

test('S5-SCHEDULE-ENVELOPE-01: scheduled execution records start and terminal lifecycle events', () => {
  const start = worker.indexOf('async scheduled(event, env, ctx)');
  const end = worker.indexOf('// ================= v90：Dify', start);
  assert.ok(start >= 0 && end > start);
  const scheduled = worker.slice(start, end);
  assert.match(scheduled, /codeChannelExecutionContext\("schedule"/);
  assert.match(scheduled, /type: "execution_started"/);
  assert.match(scheduled, /type: "intent_declared", intent: "run_scheduled_work"/);
  assert.match(scheduled, /type: "authorization_decided", decision: "allow"/);
  assert.match(scheduled, /const terminalType = scheduledFailed \? "execution_failed" : "execution_completed"/);
  assert.match(scheduled, /await finishScheduled\(\)/);
});

test('S2-SCHEDULE-AUDIT-FAIL-CLOSED-01: scheduled execution stops or fails when audit persistence is unavailable', () => {
  const start = worker.indexOf('async scheduled(event, env, ctx)');
  const end = worker.indexOf('// ================= v90：Dify', start);
  const scheduled = worker.slice(start, end);
  assert.match(scheduled, /const writeScheduledAudit = async/);
  assert.match(scheduled, /execution audit unavailable/);
  assert.match(scheduled, /if \(!scheduledExecution\)/);
  assert.match(scheduled, /if \(!\(await writeScheduledAudit\(\{ type: "execution_started"/);
  assert.match(scheduled, /const finishScheduled = async/);
  assert.match(scheduled, /throw new Error\("execution audit unavailable at terminal state"\)/);
  assert.doesNotMatch(scheduled, /scheduledExecution && !\(await writeScheduledAudit/);
});

test('S5-SCHEDULE-TASK-UEAP-01: due tasks inherit the cron parent and persist child lifecycle audit', () => {
  const start = worker.indexOf('async function runDueTasks(');
  const end = worker.indexOf('/* ===== EXP_CORE', start);
  assert.ok(start >= 0 && end > start);
  const due = worker.slice(start, end);
  assert.match(due, /runDueTasks\(env, parentExecution = null\)/);
  assert.match(due, /codeChannelExecutionContext\("schedule"/);
  assert.match(due, /parent_task_id: parentExecution && parentExecution\.task_id/);
  assert.match(due, /type: "task_execution_started"/);
  assert.match(due, /type: "intent_declared", intent: "run_scheduled_task"/);
  assert.match(due, /type: "authorization_decided", decision: "allow"/);
  assert.match(due, /type: status === "ok" \? "task_execution_completed" : "task_execution_failed"/);
  assert.match(due, /定时任务执行审计不可用，已拒绝执行/);
  assert.match(worker, /runDueTasks\(e2, scheduledExecution\)/);
  assert.match(worker, /async function codeChannelExecutionLedgerRead\(env, context, limit = 100\)/);
  assert.match(worker, /evidence:ledger:/);
});

test('S2-CHANNEL-AUDIT-FAIL-CLOSED-01: channel handlers do not ignore terminal audit failure', () => {
  assert.match(worker, /handler_completed[\s\S]*throw new Error\("execution audit unavailable"\)/);
  assert.match(worker, /reply_sent[\s\S]*throw new Error\("execution audit unavailable"\)/);
});

test('S2-CHANNEL-AUDIT-FAILURE-OBSERVABLE-01: handler failure audit storage errors are observable', () => {
  const feishuStart = worker.indexOf('if (type === "im.message.receive_v1" && body.event)');
  const slackStart = worker.indexOf('async function slackEvent', feishuStart);
  const webChatStart = worker.indexOf('if (path === "/api/chat" && request.method === "POST")');
  const openAiStart = worker.indexOf('if (path === "/v1/chat/completions" && request.method === "POST")');
  assert.ok(feishuStart >= 0 && slackStart > feishuStart && webChatStart >= 0 && openAiStart > webChatStart);
  for (const route of [worker.slice(feishuStart, slackStart), worker.slice(slackStart, webChatStart), worker.slice(webChatStart, openAiStart)]) {
    assert.match(route, /失败审计未持久化/);
    assert.doesNotMatch(route, /codeChannelExecutionRecord\([^\n]+\)\.catch\(\(\) => null\)/);
  }
});

test('S5-ISSUE-AGENT-ENVELOPE-01: Issue Agent forwards and logs backend correlation IDs', () => {
  assert.match(issueAgent, /"X-OpenManus-Task-Id": taskId/);
  assert.match(issueAgent, /"X-Request-Id": requestId/);
  assert.match(issueAgent, /task_id: taskId/);
  assert.match(issueAgent, /request_id: requestId/);
  assert.match(issueAgent, /log\("backend_execution"/);
  assert.match(issueAgent, /X-OpenManus-Trace-Id/);
});
