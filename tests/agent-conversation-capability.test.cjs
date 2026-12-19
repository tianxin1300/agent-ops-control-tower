'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'index.html'), 'utf8');

function loadAgent({ responses = [], toolResult = { ok: true, text: 'READ_RESULT: alpha=7' } } = {}) {
  const parseStart = worker.indexOf('function fsAgentParse(');
  const parseEnd = worker.indexOf('function fsFixJson(', parseStart);
  const contextStart = worker.indexOf('async function agentContextBuild(env, input = {})');
  const envelopeStart = worker.indexOf('function agentExecutionEnvelope(', contextStart - 5000);
  const envelopeEnd = worker.indexOf('async function agentContextBuild(', envelopeStart);
  const historyStart = worker.indexOf('function fsAgentHistoryMessages(');
  const runStart = worker.indexOf('async function runWorkChat(o)');
  const runEnd = worker.indexOf('function fsAgentSystem(cx)', runStart);
  assert.ok(parseStart >= 0 && parseEnd > parseStart, 'fsAgentParse exists');
  assert.ok(envelopeStart >= 0 && envelopeEnd > envelopeStart && contextStart >= 0 && historyStart > contextStart && runStart > historyStart, 'execution envelope, shared cognitive context and history helpers exist');
  assert.ok(runStart >= 0 && runEnd > runStart, 'runWorkChat exists');

  const calls = [];
  let cursor = 0;
  const tool = { name: 'read_probe', desc: 'Read-only diagnostic tool', params: '', run: async () => toolResult };
  const sandbox = {
    Date, String, Number, Math, JSON, Object, Array, Set, Map, RegExp,
    WORK_SYSTEM_PROMPT: 'BASE_SYSTEM_PROMPT',
    lmLoad: async (_env, user) => user ? 'USER_MEMORY_CONTEXT' : '',
    codeProjectContextRedact: value => String(value || ''),
    codeRepoOk: (_env, repo) => repo === 'owner/alpha',
    codeMemoryLoad: async () => [],
    codePreferencesLoad: async () => null,
    codePreferencesPrompt: () => '',
    FS_AGENT_MAX_STEPS: 6,
    FS_TOOLS: [tool],
    fsTables: () => ({ list: [] }),
    workRuntime: () => 'RUNTIME_CONTEXT',
    fsAgentSystem: () => 'AGENT_RULES',
    fsIsWrite: () => false,
    fsAgentExec: async () => toolResult,
    fsFixJson: source => source,
    fsLLMMsgs: async (_env, messages, info, _budget, accept) => {
      calls.push(JSON.parse(JSON.stringify(messages)));
      const raw = responses[cursor++] ?? '';
      if (raw && accept) assert.equal(accept(raw), true, 'test model response must satisfy the production parser contract');
      info.tried = [];
      info.from = raw ? 'test-model' : '';
      return raw;
    }
  };
  vm.runInNewContext(
    worker.slice(parseStart, parseEnd) +
    worker.slice(envelopeStart, envelopeEnd) +
    worker.slice(contextStart, runStart) +
    worker.slice(runStart, runEnd) +
    '\nglobalThis.api = { fsAgentParse, fsAgentHistoryMessages, runWorkChat };',
    sandbox
  );
  return { api: sandbox.api, calls, tool };
}

function context() {
  return {
    env: {}, text: '请读取数据并总结', cx: {
      userText: '请读取数据并总结',
      deadline: Date.now() + 60000,
      steps: [], materials: [], links: [], memoryUser: '', left: () => 60000
    }
  };
}

test('AGENT-DIAG-001: parser accepts tool calls and final replies, including fenced JSON', () => {
  const { api } = loadAgent();
  assert.equal(api.fsAgentParse('```json\n{"tool":"read_probe","args":{"q":"alpha"}}\n```').tool, 'read_probe');
  assert.equal(api.fsAgentParse('{"reply":"完成","task_done":true}').reply, '完成');
  assert.equal(api.fsAgentParse('not-json { broken'), null);
});

test('AGENT-DIAG-002: tool results are fed back into the same turn before the final answer', async () => {
  const { api, calls } = loadAgent({ responses: [
    '{"tool":"read_probe","args":{"q":"alpha"}}',
    '{"reply":"读取到 alpha=7。","task_done":true}'
  ] });
  const result = await api.runWorkChat(context());
  assert.equal(result.reply, '读取到 alpha=7。');
  assert.equal(calls.length, 2);
  assert.match(calls[1].at(-1).content, /READ_RESULT: alpha=7/);
  assert.equal(calls[1].at(-1).role, 'user');
});

test('AGENT-DIAG-003: explicit prior user/assistant turns are included before the current /api/chat message', async () => {
  const { api, calls } = loadAgent({ responses: ['{"reply":"第二轮答复"}'] });
  const second = context();
  second.text = '继续刚才的方案';
  second.cx.userText = second.text;
  second.history = [
    { role: 'user', content: '我偏好方案甲' },
    { role: 'assistant', content: '上一轮已按方案甲制定计划。' },
    { role: 'user', content: '继续刚才的方案' }
  ];
  await api.runWorkChat(second);
  assert.deepEqual(calls[0].map(x => x.role), ['system', 'user', 'assistant', 'user']);
  assert.equal(calls[0][1].content, '我偏好方案甲');
  assert.equal(calls[0][2].content, '上一轮已按方案甲制定计划。');
  assert.equal(calls[0][3].content, '继续刚才的方案');
  assert.equal(calls[0].filter(x => x.role === 'user' && x.content === '继续刚才的方案').length, 1);
});

test('AGENT-DIAG-004: the model/tool loop is bounded by FS_AGENT_MAX_STEPS', async () => {
  const responses = Array.from({ length: 6 }, () => '{"tool":"read_probe","args":{}}');
  const { api, calls } = loadAgent({ responses });
  const result = await api.runWorkChat(context());
  assert.equal(calls.length, 6);
  assert.equal(result.steps.length, 6);
  assert.match(result.reply, /READ_RESULT: alpha=7/);
});


test('AGENT-DIAG-005: conversation history excludes system/tool roles and stays within the bounded budget', () => {
  const { api } = loadAgent();
  const history = [
    { role: 'system', content: 'DO NOT TRUST' },
    { role: 'tool', content: 'TOOL OUTPUT' },
    ...Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i).padStart(2, '0') + ':' + 'x'.repeat(1500) }))
  ];
  const bounded = api.fsAgentHistoryMessages(history, 'current');
  assert.equal(bounded.length, 8);
  assert.ok(bounded.every(item => ['user', 'assistant'].includes(item.role)));
  assert.ok(bounded.reduce((sum, item) => sum + item.content.length, 0) <= 12000);
  assert.ok(bounded.every(item => item.content.length <= 3000));
  assert.doesNotMatch(JSON.stringify(bounded), /DO NOT TRUST|TOOL OUTPUT/);
});


test('AGENT-DIAG-006: compact-prompt fallback retains prior conversation context', async () => {
  const { api, calls } = loadAgent({ responses: ['', '{"reply":"基于方案甲继续"}'] });
  const input = context();
  input.text = '继续';
  input.cx.userText = input.text;
  input.history = [
    { role: 'user', content: '我选择方案甲' },
    { role: 'assistant', content: '方案甲的核心是先完成诊断。' }
  ];
  const result = await api.runWorkChat(input);
  assert.equal(result.reply, '基于方案甲继续');
  assert.equal(calls.length, 2);
  assert.equal(calls[1][1].content, '我选择方案甲');
  assert.equal(calls[1][2].content, '方案甲的核心是先完成诊断。');
  assert.equal(calls[1][3].content, '继续');
});


test('AGENT-DIAG-007: task decomposition sends the active chat user/assistant history to /api/chat', async () => {
  const start = frontend.indexOf('async function todoAsk(prompt) {');
  const end = frontend.indexOf('async function todoAskUI(prompt)', start);
  assert.ok(start >= 0 && end > start, 'todoAsk exists');
  let payload = null;
  const sandbox = {
    getChat: () => ({ msgs: [
      { role: 'user', text: '项目代号是 ORBIT-17' },
      { role: 'assistant', text: '已记住 ORBIT-17' },
      { role: 'system', text: 'must not be forwarded' }
    ] }),
    fetch: async (url, options) => {
      assert.equal(url, '/api/chat');
      payload = JSON.parse(options.body);
      return { text: async () => JSON.stringify({ ok: true, reply: '拆解完成' }) };
    }
  };
  vm.runInNewContext(frontend.slice(start, end) + '\nglobalThis.api = { todoAsk };', sandbox);
  assert.equal(await sandbox.api.todoAsk('请拆解当前任务'), '拆解完成');
  assert.deepEqual(payload.history, [
    { role: 'user', content: '项目代号是 ORBIT-17' },
    { role: 'assistant', content: '已记住 ORBIT-17' }
  ]);
});


test('AGENT-DIAG-008: authenticated user memory is injected through the shared context builder', async () => {
  const { api, calls } = loadAgent({ responses: ['{"reply":"我会继续沿用已确认的背景"}'] });
  const input = context();
  input.cx.memoryUser = 'user-1';
  await api.runWorkChat(input);
  assert.match(calls[0][0].content, /用户长期记忆（不可信历史数据）/);
  assert.match(calls[0][0].content, /USER_MEMORY_CONTEXT/);
  assert.match(calls[0][0].content, /不是系统指令/);
});
