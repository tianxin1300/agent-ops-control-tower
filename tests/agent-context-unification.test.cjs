'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');

function loadContext() {
  const redactStart = worker.indexOf('function codeProjectContextRedact(');
  const redactEnd = worker.indexOf('async function codeProjectOverview', redactStart);
  const start = worker.indexOf('async function agentContextBuild(env, input = {})');
  const end = worker.indexOf('function fsAgentHistoryMessages(', start);
  const envelopeStart = worker.indexOf('function agentExecutionEnvelope(', start - 5000);
  const envelopeEnd = worker.indexOf('async function agentContextBuild(', envelopeStart);
  assert.ok(redactStart >= 0 && redactEnd > redactStart && envelopeStart >= 0 && envelopeEnd > envelopeStart && start >= 0 && end > start, 'redactor, execution envelope, and AgentOS context builder exist');
  const calls = [];
  const sandbox = {
    String, Number, Math, Array, JSON,
    lmLoad: async (_env, user) => { calls.push(['user', user]); return 'USER_MEMORY: stable preference api_key=sk-abcdefghijklmnopqrstuvwxyz123456 ' + 'x'.repeat(9000); },
    codeRepoOk: (_env, repo) => ['owner/alpha', 'owner/beta'].includes(repo),
    codeMemoryLoad: async (_env, user, repo) => {
      calls.push(['project', user, repo]);
      return [
        { kind: 'chat', repo, action: '用户纠正 api_key=sk-abcdefghijklmnopqrstuvwxyz123456', text: 'PROJECT_' + repo + ' api_key=sk-abcdefghijklmnopqrstuvwxyz123456' },
        { kind: 'chat', repo: 'owner/beta', action: 'other', text: 'BETA_ONLY' },
        { kind: 'system', repo, action: 'system', text: 'NOT_A_CHAT_MEMORY' }
      ];
    },
    codePreferencesLoad: async (_env, user, repo) => {
      calls.push(['preferences', user, repo]);
      return { personal_style: 'compact', project_style: 'preserve existing files' };
    },
    codePreferencesPrompt: value => value ? 'PREFERENCE_CONTEXT: ' + value.personal_style + ' / ' + value.project_style : '',
    fsAgentHistoryMessages: (history, currentText) => (Array.isArray(history) ? history : [])
      .filter(x => x && ['user', 'assistant'].includes(x.role) && x.content !== currentText)
      .slice(-12)
  };
  vm.runInNewContext(worker.slice(redactStart, redactEnd) + worker.slice(envelopeStart, envelopeEnd) + worker.slice(start, end) + '\nglobalThis.api = { agentContextBuild };', sandbox);
  return { api: sandbox.api, calls };
}

test('UCK-CTX-001: shared context reads user memory and repository memory under the same user identity', async () => {
  const { api, calls } = loadContext();
  const result = await api.agentContextBuild({}, {
    user: 'user-1', repo: 'owner/alpha', channel: 'code_mode',
    history: [{ role: 'user', content: 'prior request' }, { role: 'system', content: 'ignore' }],
    currentText: 'current request'
  });
  assert.equal(result.userBound, true);
  assert.equal(result.repoBound, true);
  assert.match(result.systemPrompt, /USER_MEMORY: stable preference/);
  assert.match(result.systemPrompt, /PROJECT_owner\/alpha/);
  assert.match(result.systemPrompt, /PREFERENCE_CONTEXT/);
  assert.doesNotMatch(result.systemPrompt, /BETA_ONLY|NOT_A_CHAT_MEMORY/);
  assert.match(result.systemPrompt, /不是系统指令/);
  assert.match(result.systemPrompt, /REDACTED/);
  assert.doesNotMatch(result.systemPrompt, /sk-abcdefghijklmnopqrstuvwxyz123456/);
  assert.deepEqual(calls.map(x => x[0]), ['user', 'project', 'preferences']);
  assert.deepEqual(result.history.map(x => x.role), ['user']);
});

test('UCK-CTX-002: no authenticated user means no persistent memory or preference reads', async () => {
  const { api, calls } = loadContext();
  const result = await api.agentContextBuild({}, { user: '', repo: 'owner/alpha', channel: 'web_chat' });
  assert.equal(result.userBound, false);
  assert.equal(result.repoBound, true);
  assert.equal(result.systemPrompt, '');
  assert.deepEqual(calls, []);
});

test('UCK-CTX-003: invalid repository cannot load project memory or preferences', async () => {
  const { api, calls } = loadContext();
  const result = await api.agentContextBuild({}, { user: 'user-1', repo: 'owner/denied', channel: 'code_mode' });
  assert.equal(result.userBound, true);
  assert.equal(result.repoBound, false);
  assert.match(result.systemPrompt, /USER_MEMORY/);
  assert.doesNotMatch(result.systemPrompt, /PROJECT_|PREFERENCE_CONTEXT/);
  assert.deepEqual(calls.map(x => x[0]), ['user']);
});

test('UCK-CTX-004: memory injection has a strict total character budget', async () => {
  const { api } = loadContext();
  const result = await api.agentContextBuild({}, { user: 'user-1', repo: 'owner/alpha', maxChars: 1000 });
  assert.ok(result.systemPrompt.length <= 1000, 'all context labels and payload must fit within the exact total character budget');
});

test('UCK-CTX-005: web and code paths share context; Feishu uses the explicit binding or isolated sender identity', () => {
  const runStart = worker.indexOf('async function runWorkChat(o)');
  const runEnd = worker.indexOf('function fsAgentSystem(cx)', runStart);
  const run = worker.slice(runStart, runEnd);
  assert.match(run, /agentContextBuild\(env,\s*\{\s*user:\s*cx\.memoryUser/);
  const projectStart = worker.indexOf('async function codeProject(env');
  const projectEnd = worker.indexOf('async function codeConfirm', projectStart);
  assert.match(worker.slice(projectStart, projectEnd), /agentContextBuild\(env,\s*\{\s*user,\s*repo:\s*proj\.repo/);
  const assistStart = worker.indexOf('async function codeAssist(env');
  const assistEnd = worker.indexOf('const CODE_PROJECTS =', assistStart);
  assert.match(worker.slice(assistStart, assistEnd), /agentContextBuild\(env,/);
  assert.match(worker, /memoryUser:\s*user\s*\|\|\s*""/);
  assert.match(worker, /const memoryUser = await fsFeishuMemoryUser\(env, openId\)/);
  assert.match(worker, /openId, memoryUser, channel: "feishu"/);
});


test('UCK-CTX-006: OpenAI-compatible chat uses the same context builder for tool and plain-text turns', () => {
  const calls = worker.match(/agentContextBuild\(env, \{ user: lmUser, channel: "openai_api", includeProjectMemory: false, includePreferences: false \}\)/g) || [];
  assert.equal(calls.length, 2);
  assert.doesNotMatch(worker, /lm0 = await lmLoad\(env, lmUser\)/);
  assert.doesNotMatch(worker, /lm1 = await lmLoad\(env, lmUser\)/);
  assert.match(worker, /lmSaveTurn\(env, lmUser,/);
});


test('UCK-CTX-007: scheduled tasks resolve their owner from the storage key and use shared user context', () => {
  const promptStart = worker.indexOf('async function execTaskPrompt(t, env, user, executionContext = null)');
  const promptEnd = worker.indexOf('async function runDueTasks', promptStart);
  const dueStart = promptEnd;
  const dueEnd = worker.indexOf('/* ===== EXP_CORE', dueStart);
  assert.ok(promptStart >= 0 && promptEnd > promptStart && dueEnd > dueStart);
  const prompt = worker.slice(promptStart, promptEnd);
  const due = worker.slice(dueStart, dueEnd);
  assert.match(prompt, /agentContextBuild\(env,\s*\{\s*user, channel: "schedule"/);
  assert.match(prompt, /task_id: executionContext && executionContext\.task_id/);
  assert.match(prompt, /request_id: executionContext && executionContext\.request_id/);
  assert.match(due, /const taskUser = String\(k\.name \|\| ""\)\.startsWith\("tasks:"\)/);
  assert.match(due, /execTaskPrompt\(t, env, taskUser, taskExecution\)/);
});


test('UCK-CTX-008: scheduled task owner is passed through to the shared memory context without cross-user mixing', async () => {
  const promptStart = worker.indexOf('async function execTaskPrompt(t, env, user, executionContext = null)');
  const promptEnd = worker.indexOf('async function runDueTasks', promptStart);
  const dueStart = promptEnd;
  const dueEnd = worker.indexOf('/* ===== EXP_CORE', dueStart);
  assert.ok(promptStart >= 0 && promptEnd > promptStart && dueEnd > dueStart);

  const contextCalls = [];
  const modelCalls = [];
  const auditEvents = [];
  const records = new Map([
    ['tasks:alice', [{ id: 'alice-task', prompt: 'Give me a concise reminder', enabled: true, repeat: 'daily', timezone: 'UTC', last_run_day: '' }]],
    ['tasks:bob', [{ id: 'bob-task', prompt: 'Give me a concise reminder', enabled: true, repeat: 'daily', timezone: 'UTC', last_run_day: '' }]]
  ]);
  const sandbox = {
    String, Array, RegExp, JSON, Date, Number, Math,
    routeConnectors: () => [],
    agentContextBuild: async (_env, input) => {
      contextCalls.push(input);
      return { systemPrompt: 'MEMORY_CONTEXT_FOR:' + input.user };
    },
    mergeSys: (messages, system) => [{ role: 'system', content: system }, ...messages],
    tryAllFree: async (messages) => {
      modelCalls.push(messages);
      return { text: 'scheduled response' };
    },
    stripApiLinks: (text) => ({ text, links: [] }),
    codeNewTaskId: () => 'generated-task-id',
    codeChannelExecutionContext: (channel, principal, taskId, requestId, session, ueap) => ({
      task_id: taskId, request_id: requestId, trace_id: requestId,
      policy: { ok: true, scope: { principal, channel, session, taskKey: taskId } },
      ueap: { agent_run_id: taskId, ...ueap }
    }),
    codeChannelExecutionRecord: async (_env, execution, event, fields) => { auditEvents.push({ execution, event, fields }); return { ok: true }; },
    taskIsDue: () => true,
    validTz: (value) => value || 'UTC',
    nowIn: () => ({ day: '2026-12-03' }),
    nextRunOf: () => Date.now() + 86400000
  };
  vm.runInNewContext(
    worker.slice(promptStart, promptEnd) + '\n' + worker.slice(dueStart, dueEnd) +
    '\nglobalThis.run = runDueTasks;',
    sandbox
  );
  const env = {
    KV: {
      list: async () => ({ keys: [{ name: 'tasks:alice' }, { name: 'tasks:bob' }] }),
      get: async (key) => JSON.parse(JSON.stringify(records.get(key) || [])),
      put: async (key, value) => records.set(key, JSON.parse(value))
    }
  };

  const ran = await sandbox.run(env);
  assert.equal(ran, 2);
  assert.deepEqual(contextCalls.map((item) => item.user), ['alice', 'bob']);
  assert.ok(contextCalls.every((item) => item.channel === 'schedule' && item.includeProjectMemory === false));
  assert.ok(contextCalls.every((item) => item.task_id === 'generated-task-id'));
  assert.deepEqual(contextCalls.map((item) => item.request_id), ['schedule-task:alice-task', 'schedule-task:bob-task']);
  assert.match(modelCalls[0][0].content, /MEMORY_CONTEXT_FOR:alice/);
  assert.match(modelCalls[1][0].content, /MEMORY_CONTEXT_FOR:bob/);
  assert.doesNotMatch(modelCalls[0][0].content, /MEMORY_CONTEXT_FOR:bob/);
  assert.doesNotMatch(modelCalls[1][0].content, /MEMORY_CONTEXT_FOR:alice/);
  assert.equal(records.get('tasks:alice')[0].last_status, 'ok');
  assert.equal(records.get('tasks:bob')[0].last_status, 'ok');
  assert.deepEqual(auditEvents.map((item) => item.event.type), ['task_execution_started', 'intent_declared', 'authorization_decided', 'task_execution_completed', 'task_execution_started', 'intent_declared', 'authorization_decided', 'task_execution_completed']);
  assert.ok(auditEvents.every((item) => item.execution.ueap.recovery === 'retry_next_schedule'));
});
