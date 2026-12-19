'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const frontend = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const relay = fs.readFileSync(path.join(root, '.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');

function extractIntentSource(source) {
  const startMatch = /const\s+CHAT_DISPATCH_PROTOCOL_VERSION\s*=/.exec(source);
  if (!startMatch) return '';
  const start = startMatch.index;
  const endMatch = /const\s+WRITING_ROUTE_PROMPT\s*=/.exec(source.slice(start));
  if (!endMatch) return '';
  return source.slice(start, start + endMatch.index);
}

function loadIntent() {
  const source = extractIntentSource(frontend);
  assert.ok(source, 'routing helpers are extracted from stable declaration anchors');
  const sandbox = { JSON, String, RegExp, Object, Array };
  vm.runInNewContext(source + '\nglobalThis.intent = {parseChatDispatch,agentCommandClarification,isStructuredCommand,isToolCommandIntent,isCommandModeExit,isCodeModificationRequest,isExplicitWritingRequest,hardClassify,resolveChatMode};', sandbox);
  return sandbox.intent;
}

test('CHAT-DISPATCH-LOAD-001: helper extraction ignores whitespace around declarations', () => {
  const fixture = 'const   CHAT_DISPATCH_PROTOCOL_VERSION = 1;\nfunction helper() {}\nconst WRITING_ROUTE_PROMPT = "end";';
  assert.match(extractIntentSource(fixture), /function helper/);
});

test('CHAT-CMD-001: dispatch JSON routes to Agent tools and never to long-writing mode', () => {
  const intent = loadIntent();
  const command = JSON.stringify({protocol_version:1,target_workflow:'verify-project.yml',target_ref:'main',target_inputs:{request_id:'cmd-12345678'}});
  assert.equal(intent.isStructuredCommand(command), true);
  assert.equal(intent.isToolCommandIntent(command), true);
  assert.equal(intent.hardClassify(command), false);
});

test('CHAT-CMD-002: explicit command mode is sticky until explicit exit or writing request', () => {
  const intent = loadIntent();
  assert.equal(intent.isToolCommandIntent('直接执行命令'), false);
  assert.equal(intent.isToolCommandIntent('执行这个任务'), false);
  assert.equal(intent.isToolCommandIntent('执行这个命令'), false);
  assert.equal(intent.isToolCommandIntent('开始执行这个任务'), false);
  assert.equal(intent.isToolCommandIntent('查一下 PR 状态'), true);
  assert.equal(intent.isToolCommandIntent('看一下这个 PR 的检查结果'), true);
  assert.equal(intent.isToolCommandIntent('跑一下 workflow'), true);
  assert.equal(intent.isToolCommandIntent('帮我查一下 Actions 最近一次运行'), true);
  assert.equal(intent.isToolCommandIntent('把这个分支的提交记录拉出来'), true);
  assert.equal(intent.isToolCommandIntent('解释一下这个 PR 状态是什么意思'), false);
  assert.equal(intent.isToolCommandIntent('为什么这个 workflow 会失败？'), false);
  assert.equal(intent.isToolCommandIntent('我想了解 GitHub 工具调用原理'), false);
  assert.equal(intent.isCommandModeExit('退出命令模式'), true);
  assert.equal(intent.isExplicitWritingRequest('请帮我写一篇长文报告'), true);
  assert.equal(intent.hardClassify('请帮我写一篇长文报告'), true);
  assert.equal(intent.hardClassify('这个任务很复杂，请直接执行命令'), false);
  assert.equal(intent.isExplicitWritingRequest('不要写长文，简要回答核心原因'), false);
  assert.equal(intent.isExplicitWritingRequest('不要写个长文，简要回答核心原因'), false);
  assert.equal(intent.isExplicitWritingRequest('别给我写一篇报告'), false);
  assert.equal(intent.hardClassify('不要写长文，简要回答核心原因'), false);
  assert.equal(intent.hardClassify('这个任务很复杂，帮我解释一下'), false);
  assert.equal(intent.hardClassify('做个方案'), false);
  assert.equal(intent.isToolCommandIntent('请执行这个分析'), false);
  assert.equal(intent.isToolCommandIntent('不要执行这个命令'), false);
  assert.equal(intent.isToolCommandIntent('我不想执行这个命令'), false);
  assert.equal(intent.isToolCommandIntent('请运行一下测试'), true);
  assert.equal(intent.isToolCommandIntent('target_workflow 是什么意思？'), false);
  assert.equal(intent.isToolCommandIntent('请运行测试'), true);
  assert.equal(intent.isToolCommandIntent('不要切换到 Agent 模式'), false);
  assert.equal(intent.isCodeModificationRequest('这段代码有什么问题'), false);
  assert.equal(intent.isCodeModificationRequest('不要修改 worker.js'), false);
  assert.equal(intent.isCodeModificationRequest('我不想修改 worker.js'), false);
  assert.equal(intent.isExplicitWritingRequest('我不想写长文，简要回答'), false);
  const fencedDispatch = ['请执行以下 JSON：', '```json', JSON.stringify({protocol_version:1,target_workflow:'verify-project.yml',target_ref:'main',target_inputs:{}}), '```'].join(String.fromCharCode(10));
  assert.equal(intent.isStructuredCommand(fencedDispatch), true);
  assert.equal(intent.isStructuredCommand('{"request_id":"only-a-correlation-id"}'), false);
  assert.equal(intent.isStructuredCommand('{"target_workflow":"verify-project.yml","target_ref":"main","target_inputs":{}}'), true, 'legacy dispatch without protocol_version remains valid');
  assert.equal(intent.isCommandModeExit('切回普通聊天'), true);
  assert.match(frontend, /const\s+resolveChatMode\s*=\s*\(text,\s*currentCommandMode\s*=\s*false,\s*explicitCodeMode\s*=\s*false\)/);
  assert.match(frontend, /const resolvedMode = resolveChatMode\(text, c\.commandMode === true, codeModeOn\(\)\)/);
  assert.match(frontend, /const commandMode = resolvedMode\.commandMode/);
  assert.match(frontend, /const editedMode = resolveChatMode\(t,/);
  assert.match(frontend, /if \(commandMode\) um\.command_mode = true/);
});

test('CHAT-CMD-003: command mode invokes the existing Agent tool API with an empty history', () => {
  assert.match(frontend, /const storedTaskMode = \["agent", "code", "writing", "chat"\]/);
  assert.match(frontend, /storedTaskMode \? storedTaskMode === "agent" : taskMessage\.command_mode === true && !codeMode/);
  assert.match(frontend, /authFetch\(GATEWAY \+ \"\/api\/chat\"/);
  assert.match(frontend, /message: taskMessage\.text \|\| "", history: \[\]/);
  assert.doesNotMatch(frontend, /message: taskMessage\.ctx \|\| taskMessage\.text/);
  assert.match(frontend, /command_mode: true/);
  assert.match(frontend, /budget_ms: 60000/);
  assert.match(worker, /const commandMode = b\.command_mode === true/);
  assert.match(worker, /const baseSystem = commandMode \? \(fsAgentSystem\(cx\) \+ cognitive\.systemPrompt\)/);
  assert.match(worker, /includeUserMemory: !commandMode, includeProjectMemory: !commandMode, includePreferences: !commandMode/);
});

test('CHAT-CMD-004: command-mode request timeout is bounded and does not inherit long-writing timeout', () => {
  assert.match(frontend, /const requestTimeoutMs = commandMode \? 65000/);
  assert.match(frontend, /rotationBudgetMs = 90000/);
  assert.match(frontend, /content: full\.slice\(-1500\)/);
});

test('CHAT-DISPATCH-001: dispatch JSON is a versioned hard protocol with explicit failure classes', () => {
  const intent = loadIntent();
  const valid = {protocol_version:1,target_workflow:'verify-project.yml',target_ref:'main',target_inputs:{}};
  assert.equal(intent.parseChatDispatch(JSON.stringify(valid)).kind, 'valid');
  assert.equal(intent.resolveChatMode(JSON.stringify(valid), false, true).taskMode, 'agent');
  const legacy = {target_workflow:'verify-project.yml',target_ref:'main',target_inputs:{}};
  assert.equal(intent.parseChatDispatch(JSON.stringify(legacy)).kind, 'valid');
  assert.equal(intent.isStructuredCommand(JSON.stringify(legacy)), true);
  assert.equal(intent.resolveChatMode(JSON.stringify(legacy)).taskMode, 'agent');
  const malformed = '{"protocol_version":1,"target_workflow":"verify-project.yml","target_ref":,"target_inputs":{}}';
  assert.equal(intent.parseChatDispatch(malformed).errorCode, 'json_syntax_error');
  assert.equal(intent.resolveChatMode(malformed).taskMode, 'dispatch_error');
  const missing = {protocol_version:1,target_workflow:'verify-project.yml',target_ref:'main'};
  assert.equal(intent.parseChatDispatch(JSON.stringify(missing)).errorCode, 'missing_dispatch_fields');
  const unsupported = {...valid, protocol_version:2};
  assert.equal(intent.parseChatDispatch(JSON.stringify(unsupported)).errorCode, 'unsupported_dispatch_version');
  assert.equal(intent.parseChatDispatch('{"ordinary":"JSON"}').kind, 'none');
  const fragment = JSON.stringify({ref:'main',request_id:'chat-json-fragment-20261218-070001'});
  const fragmentResult = intent.parseChatDispatch(fragment);
  assert.equal(fragmentResult.kind, 'invalid');
  assert.equal(fragmentResult.errorCode, 'missing_dispatch_fields');
  assert.deepEqual(Array.from(fragmentResult.missingFields), ['target_workflow']);
  assert.match(fragmentResult.message, /缺少|缺失.*target_workflow/);
  assert.equal(intent.resolveChatMode(fragment).taskMode, 'dispatch_error');
  assert.match(frontend, /if \(dispatchError \|\| routeClarification\) \{[\s\S]*?save\(\); render\(\); return;\s*\}\s*const live = bubble\(am\)/, 'invalid dispatch fragments stop before the model request path');
  assert.equal(intent.isStructuredCommand(fragment), false);
  assert.equal(intent.parseChatDispatch('{"request_id":"only-a-correlation-id"}').kind, 'none');
  assert.equal(intent.parseChatDispatch('{"ref":"main"}').kind, 'none');
  assert.equal(intent.parseChatDispatch('{"target_workflow":"verify-project.yml","target_ref":"main","target_inputs":{},"protocol_version":null}').errorCode, 'unsupported_dispatch_version');
  assert.equal(intent.resolveChatMode('{"ordinary":"JSON"}').taskMode, 'chat');
  assert.equal(intent.parseChatDispatch('{"target_workflow" "verify-project.yml"}').errorCode, 'json_syntax_error');
});

test('CHAT-INTENT-001: action plus object routes Agent; missing target asks before any tool call', () => {
  const intent = loadIntent(), emptyChat = {msgs:[]};
  assert.match(intent.agentCommandClarification('查一下 PR 状态', emptyChat), /PR 编号/);
  assert.match(intent.agentCommandClarification('跑一下 workflow', emptyChat), /workflow 文件名/);
  assert.match(intent.agentCommandClarification('把这个分支的提交记录拉出来', emptyChat), /分支名称/);
  assert.equal(intent.agentCommandClarification('查一下 PR #1880 状态', emptyChat), '');
  assert.equal(intent.agentCommandClarification('跑一下 workflow verify-project.yml', emptyChat), '');
  assert.equal(intent.agentCommandClarification('查看这个 PR 的检查结果', {msgs:[{role:'user',text:'当前处理 PR #1880'}]}), '');
  assert.match(intent.agentCommandClarification('创建 PR', emptyChat), /源分支名称/);
  assert.match(intent.agentCommandClarification('部署生产', emptyChat), /部署目标/);
  assert.match(intent.agentCommandClarification('部署 Gateway', emptyChat), /部署环境/);
});

test('CHAT-COMPOSITE-001: combined work starts with Agent evidence, then explicit Code handoff; PR, merge and deploy gates stay separate', () => {
  const intent = loadIntent(), emptyChat = {msgs:[]};
  const combined = '先检查 PR #1880 的代码和 CI 结果，定位问题，再修复 worker.js 并补测试，最后创建 PR。';
  assert.equal(intent.resolveChatMode(combined, false, true).taskMode, 'agent');
  assert.equal(intent.agentCommandClarification(combined, emptyChat), '', 'later Code/PR stages must not block the first Agent evidence stage');
  assert.equal(intent.resolveChatMode('请修复 worker.js 并补测试', true, false).taskMode, 'code');
  assert.match(frontend, /storedTaskMode \? storedTaskMode === "agent"/);
  assert.match(worker, /function codeMergeConfirmation\(body\)[\s\S]*confirm_merge === true/);
  assert.match(worker, /if \(!codeMergeConfirmation\(body\)\)/);
  assert.match(worker, /if \(body\.confirm_pr_merge !== true\)/);
  assert.match(worker, /codeOwnerGuard\(env, user, "批准并合并 Workbench PR"\)/);
  assert.match(relay, /inputs\.get\("authorize_deploy"\) != "yes"/);
  assert.match(relay, /if ref != "main"/);
});

test('CHAT-MODEL-001: 413 shrinks context and output budget before one changed retry', async () => {
  const start = worker.indexOf('function compactModelMessages(messages) {');
  const end = worker.indexOf('// ================= 信息查询', start);
  assert.ok(start >= 0 && end > start, 'compact helper and callOAI source exist');
  const source = worker.slice(start, end);
  const calls = [];
  const sandbox = {
    TOKEN_ERR: /max_tokens|max_completion_tokens|tokens|limit/i,
    Date, Number, String, JSON, Object, Array,
    streamWithContinue: async () => { throw new Error('unexpected stream'); },
    chatOpenAI: async (_url, _key, body) => {
      calls.push(JSON.parse(JSON.stringify(body)));
      if (calls.length === 1) return {ok:false,status:413,text:async()=>'payload too large'};
      return {ok:true,json:async()=>({choices:[{message:{content:'ok'},finish_reason:'stop'}]})};
    }
  };
  vm.runInNewContext(source + '\nglobalThis.testCallOAI = callOAI;', sandbox);
  const messages = [
    {role:'system',content:'tool contract'},
    {role:'user',content:'very old conversation'.repeat(100)},
    {role:'assistant',content:'previous assistant answer'},
    {role:'user',content:'{"target_workflow":"verify-project.yml"}'}
  ];
  const result = await sandbox.testCallOAI({url:'https://example.invalid',ms:5000,body:(model,rows)=>({model,messages:rows,max_tokens:8192})},'test-key','test-model',messages,false,async()=>{});
  assert.equal(result.text,'ok');
  assert.equal(calls.length,2);
  assert.notDeepEqual(calls[0],calls[1],'the retry must not resend the identical request');
  assert.equal(calls[1].messages.length,3,'old conversation history is removed');
  assert.equal(calls[1].max_tokens,2048);
});

test('CHAT-MODEL-002: token-related 400 uses one compact changed request; generic 400 immediately falls through', async () => {
  const start = worker.indexOf('function compactModelMessages(messages) {');
  const end = worker.indexOf('// ================= 信息查询', start);
  const source = worker.slice(start, end);
  const messages = [{role:'system',content:'tool contract'},{role:'user',content:'old'.repeat(100)},{role:'user',content:'current command'}];
  const tokenCalls = [];
  const tokenSandbox = {
    TOKEN_ERR: /max_tokens|max_completion_tokens|tokens|limit/i,
    Date, Number, String, JSON, Object, Array,
    streamWithContinue: async () => { throw new Error('unexpected stream'); },
    chatOpenAI: async (_url,_key,body) => {
      tokenCalls.push(JSON.parse(JSON.stringify(body)));
      if (tokenCalls.length===1) return {ok:false,status:400,text:async()=>'max_tokens exceeds limit'};
      return {ok:true,json:async()=>({choices:[{message:{content:'ok'}}]})};
    }
  };
  vm.runInNewContext(source+'\nglobalThis.testCallOAI = callOAI;',tokenSandbox);
  const tokenResult=await tokenSandbox.testCallOAI({url:'https://example.invalid',ms:5000,body:(model,rows)=>({model,messages:rows,max_tokens:8192})},'k','m',messages,false,async()=>{});
  assert.equal(tokenResult.text,'ok');
  assert.equal(tokenCalls.length,2);
  assert.notDeepEqual(tokenCalls[0],tokenCalls[1]);

  const genericCalls=[];
  const genericSandbox={
    TOKEN_ERR:/max_tokens|max_completion_tokens|tokens|limit/i,
    Date,Number,String,JSON,Object,Array,
    streamWithContinue:async()=>{throw new Error('unexpected stream');},
    chatOpenAI:async()=>{genericCalls.push(true);return {ok:false,status:400,text:async()=>'invalid request body'};}
  };
  vm.runInNewContext(source+'\nglobalThis.testCallOAI = callOAI;',genericSandbox);
  const genericResult=await genericSandbox.testCallOAI({url:'https://example.invalid',ms:5000,body:(model,rows)=>({model,messages:rows,max_tokens:8192})},'k','m',messages,false,async()=>{});
  assert.equal(genericResult,null);
  assert.equal(genericCalls.length,1,'generic 400 is not retried on the same model');
});

test('CHAT-MODEL-003: Agent tool failure reports the actual provider HTTP/timeout code', () => {
  assert.match(worker, /failures\.push\(String\(event\.provider \|\| name\).*event\.error_code/);
  assert.match(worker, /why = failures\.length \? failures\.slice\(-2\)\.join\("；"\)/);
  assert.match(worker, /modelFail = "模型没接上（" \+ \(info\.tried \|\| \[\]\)\.join/);
  assert.match(worker, /if \(!raw && !commandMode && !cx\.steps\.length/);
  assert.match(worker, /else if \(modelFail\) reply = "❌ 这次没处理成：" \+ String\(modelFail\)\.slice\(0, 320\)/);
});
test('CHAT-MODEL-004: Gemini 413 retries only with compacted content and a lower output budget', async () => {
  const geminiStart = worker.indexOf('async function tryGemini(messages, key, preferred, options = {}) {');
  const geminiEnd = worker.indexOf('// v32：Claude 模型', geminiStart);
  const helperStart = worker.indexOf('function compactModelMessages(messages) {');
  const helperEnd = worker.indexOf('// ---- v33：自动续写', helperStart);
  assert.ok(geminiStart >= 0 && geminiEnd > geminiStart && helperStart > geminiEnd && helperEnd > helperStart);
  const source = worker.slice(geminiStart, geminiEnd) + worker.slice(helperStart, helperEnd);
  const calls = [];
  const sandbox = {
    WORK_MODELS: {gemini:['gemini-test']},
    TOKEN_ERR: /max_tokens|max_completion_tokens|tokens|limit/i,
    Date, Number, String, JSON, Object, Array, Math, Set,
    getGeminiModel: async () => ({ver:'v1beta',model:'gemini-test'}),
    toGemini: rows => rows.filter(x=>x.role!=='system').map(x=>({role:x.role,parts:[{text:x.content}]})),
    T: ms => ({timeoutMs:ms}),
    modelProviderFetch: async (_url,options) => {
      const body=JSON.parse(options.body); calls.push(body);
      if(calls.length===1) return {ok:false,status:413,text:async()=>'payload too large'};
      return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'Gemini recovered'}]},finishReason:'STOP'}]})};
    }
  };
  vm.runInNewContext(source+'\nglobalThis.testTryGemini = tryGemini;',sandbox);
  const messages=[{role:'system',content:'tool contract'},{role:'user',content:'old'.repeat(100)},{role:'user',content:'current command'}];
  const result=await sandbox.testTryGemini(messages,'test-key','gemini-test',{details:true,modelOnly:true,maxTokens:8192,timeoutMs:5000});
  assert.equal(result.text,'Gemini recovered');
  assert.equal(calls.length,2);
  assert.notDeepEqual(calls[0],calls[1]);
  assert.equal(calls[1].generationConfig.maxOutputTokens,2048);
});


test('CHAT-CMD-005: command mode never enters the outer Agent fallback with duplicated tool context', () => {
  const start = worker.indexOf('async function runWorkChat(o) {');
  const end = worker.indexOf('\nfunction fsAgentSystem(cx)', start);
  assert.ok(start >= 0 && end > start, 'the shared outer Agent loop exists');
  const body = worker.slice(start, end);
  assert.match(body, /const commandMode = cx\.commandMode === true/);
  assert.match(body, /if \(!raw && !commandMode && !cx\.steps\.length/);
  assert.match(body, /fallbackMsgs = \[\{ role: "system", content: fsAgentSystem\(cx\) \+ cognitive\.systemPrompt \}, \.\.\.cognitive\.history, \{ role: "user", content: text \}\]/);
  assert.match(body, /const msgs = \[\{ role: "system", content: baseSystem \}, \.\.\.\(commandMode \? \[\] : cognitive\.history\), \{ role: "user", content: text \}\]/);
});

test('CHAT-MODEL-006: Gemini timeout retries the same request exactly once', async () => {
  const geminiStart = worker.indexOf('async function tryGemini(messages, key, preferred, options = {}) {');
  const geminiEnd = worker.indexOf('// v32：Claude 模型', geminiStart);
  const helperStart = worker.indexOf('function compactModelMessages(messages) {');
  const helperEnd = worker.indexOf('// ---- v33：自动续写', helperStart);
  assert.ok(geminiStart >= 0 && geminiEnd > geminiStart && helperStart > geminiEnd && helperEnd > helperStart);
  const source = worker.slice(geminiStart, geminiEnd) + worker.slice(helperStart, helperEnd);
  const calls = [];
  const sandbox = {
    WORK_MODELS: {gemini:['gemini-test']},
    TOKEN_ERR: /max_tokens|max_completion_tokens|tokens|limit/i,
    getGeminiModel: async () => ({ver:'v1beta',model:'gemini-test'}),
    toGemini: rows => rows.filter(x=>x.role!=='system').map(x=>({role:x.role,parts:[{text:x.content}]})),
    T: () => undefined,
    modelProviderFetch: async (_url,options) => {
      calls.push(JSON.parse(options.body));
      throw Object.assign(new Error('request timed out'),{name:'TimeoutError'});
    }
  };
  vm.runInNewContext(source+'\nglobalThis.testTryGemini = tryGemini;',sandbox);
  const messages=[{role:'system',content:'tool contract'},{role:'user',content:'current command'}];
  const result=await sandbox.testTryGemini(messages,'test-key','gemini-test',{details:true,modelOnly:true,maxTokens:8192,timeoutMs:5000});
  assert.equal(result.text,'');
  assert.equal(result.error,'Gemini 请求超时');
  assert.equal(calls.length,2,'Gemini retries a timeout exactly once');
  assert.deepEqual(calls[0],calls[1],'timeout retry preserves the same request');
});

test('CHAT-MODEL-005: timeout retries the same model exactly once', async () => {
  const start = worker.indexOf('function compactModelMessages(messages) {');
  const end = worker.indexOf('// ================= 信息查询', start);
  const source = worker.slice(start, end);
  const calls=[];
  const sandbox={
    TOKEN_ERR:/max_tokens|max_completion_tokens|tokens|limit/i,
    Date,Number,String,JSON,Object,Array,
    streamWithContinue:async()=>{throw new Error('unexpected stream');},
    chatOpenAI:async(_url,_key,body)=>{
      calls.push(body);
      if(calls.length===1) throw Object.assign(new Error('request timed out'),{name:'TimeoutError'});
      return {ok:true,json:async()=>({choices:[{message:{content:'timeout recovered'}}]})};
    }
  };
  vm.runInNewContext(source+'\nglobalThis.testCallOAI = callOAI;',sandbox);
  const result=await sandbox.testCallOAI({url:'https://example.invalid',ms:5000,body:(model,rows)=>({model,messages:rows,max_tokens:2048})},'k','m',[{role:'user',content:'command'}],false,async()=>{});
  assert.equal(result.text,'timeout recovered');
  assert.equal(calls.length,2);
});



test('CHAT-ROUTE-001: the full input matrix selects chat, Agent, code, or writing explicitly', () => {
  const intent = loadIntent();
  const classify = (text, initialCommandMode = false, explicitCodeMode = false) => {
    const resolved = intent.resolveChatMode(text, initialCommandMode, explicitCodeMode);
    return { task_mode: resolved.taskMode, commandMode: resolved.commandMode };
  };
  const dispatch = JSON.stringify({protocol_version:1,target_workflow:'verify-project.yml',target_ref:'main',target_inputs:{request_id:'cmd-12345678'}});
  const cases = [
    ['ordinary chat','你好，今天过得怎么样？','chat'],
    ['question','什么是 Durable Objects？','chat'],
    ['command','查一下 PR #1880 状态','agent'],
    ['run tests command','请运行测试','agent'],
    ['JSON dispatch',dispatch,'agent'],
    ['code modification','请修改 worker.js 中的路由判断并补测试','code'],
    ['explicit writing','请写一篇长文，介绍 AgentOS 架构','writing'],
    ['explicitly no long writing','不要写长文，简要回答核心原因','chat'],
    ['ordinary complex request','这个任务很复杂，帮我解释一下','chat']
  ];
  for (const [name,text,expected] of cases) assert.equal(classify(text).task_mode, expected, name);
  const afterCommand = classify('查一下 PR #1880 状态');
  const nextOrdinary = classify('顺便解释一下刚才的结果', afterCommand.commandMode);
  assert.equal(afterCommand.task_mode, 'agent');
  assert.equal(nextOrdinary.task_mode, 'agent', 'ordinary follow-up preserves Agent mode');
  const negativeInAgent = classify('不要写长文，简要解释结果', true);
  assert.equal(negativeInAgent.task_mode, 'agent', 'negative writing request must not clear Agent mode');
  const explicitWriteInAgent = classify('请写一篇长文总结这个结果', true);
  assert.equal(explicitWriteInAgent.task_mode, 'writing', 'explicit writing request exits Agent mode');
  const manualCodeMode = classify('你好，先检查一下', false, true);
  assert.equal(manualCodeMode.task_mode, 'code', 'persisted Studio Code Mode is an explicit route override');
  const codeWhileAgent = classify('请修复这个文件', true, true);
  assert.equal(codeWhileAgent.task_mode, 'code', 'an explicit Code task hands off from sticky Agent mode');
  assert.equal(codeWhileAgent.commandMode, false, 'Code handoff exits Agent mode for this message');
  const agentWhileCodeMode = classify('查一下 PR #1880 状态', false, true);
  assert.equal(agentWhileCodeMode.task_mode, 'agent', 'an explicit Agent command outranks the Studio Code Mode toggle');
});

test('CHAT-ROUTE-002: visible Agent toggle persists per chat and Direct/Plan exits Agent mode', () => {
  assert.match(frontend, /id="agent-mode-toggle"/);
  assert.match(frontend, /chat\.commandMode = chat\.commandMode !== true/);
  assert.match(frontend, /chat\.commandMode = false; save\(\)/);
  assert.match(frontend, /localStorage\.setItem\(KEY, JSON\.stringify\(chats, stripThumb\)\)/);
  assert.match(frontend, /const storedTaskMode = \["agent", "code", "writing", "chat"\]/);
  assert.match(frontend, /const commandMode = storedTaskMode \? storedTaskMode === "agent"/);
  assert.match(frontend, /um\.task_mode = resolvedMode\.taskMode/);
});

test('CHAT-ROUTE-003: explicit code edits enter the existing code assistant path', () => {
  const intent = loadIntent();
  assert.equal(intent.isCodeModificationRequest('请修改 worker.js 中的路由判断并补测试'), true);
  assert.equal(intent.isCodeModificationRequest('请解释一下 worker.js 的路由逻辑'), false);
  assert.match(frontend, /if \(codeMode\) um\.code_mode = true/);
  assert.match(frontend, /code_mode: codeMode/);
  assert.match(worker, /const codeForced = b\.code_mode === true/);
});

test('CHAT-ROUTE-004: task labels distinguish chat, Agent, code and explicit writing', () => {
  assert.match(frontend, /taskMode === "writing"/);
  assert.match(frontend, /const targetMatch = taskMode === "writing"/);
  assert.match(frontend, /taskMode === "code"/);
  assert.match(frontend, /taskMode === "agent"/);
  assert.match(frontend, /正在生成回复/);
  assert.doesNotMatch(frontend, /正在用 " \+ provider \+ " " \+ model \+ " 写长文/);
  assert.doesNotMatch(frontend, /正在写长文，/);
});

test('CHAT-ROUTE-005: route and actual model attempts are logged with task_id but without prompt content', () => {
  assert.match(worker, /console\.info\("\[chat_route\]"/);
  assert.match(worker, /console\.info\("\[chat_model_event\]"/);
  assert.match(worker, /console\.info\("\[chat_model_start\]"/);
  assert.match(worker, /task_id: apiTaskId/);
  assert.match(worker, /provider: String\(detail\.provider \|\| ""\)/);
  assert.match(worker, /model: String\(detail\.model \|\| ""\)/);
  assert.match(worker, /task_id: String\(info\.task_id \|\| ""\)/);
  assert.doesNotMatch(worker, /console\.info\("\[chat_route\]", JSON\.stringify\(\{[^}]*text:/);
});

test('CHAT-ROUTE-007: code-mode emits terminal failure and awaiting-approval outcomes before closing its stream', () => {
  const routeStart = worker.indexOf('codeResult = await codeChatEntry');
  const routeEnd = worker.indexOf('// v94', routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, 'code-mode route exists');
  const route = worker.slice(routeStart, routeEnd);
  assert.ok(route.includes('task_id: apiTaskId'), 'outer chat task id is passed into codeChatEntry');
  assert.ok(route.includes('apiOutcome = codeResult.ok === true ? "completed" : "failed"'));
  assert.ok(route.includes('emitTaskEvent("task_failed"'));
  assert.ok(route.includes('conclusion: "failure"'));
  assert.ok(route.includes('delivery_conclusion: "not_delivered"'));
  assert.ok(route.includes('emitTaskEvent("task_awaiting_approval"'));
  assert.ok(route.indexOf('emitTaskEvent("task_failed"') < route.indexOf('data: [DONE]'),
    'failed code task terminal event is emitted before SSE closes');
  const entryStart = worker.indexOf('async function codeChatEntry(');
  const entryEnd = worker.indexOf('// 前端带 stream:true', entryStart);
  const entry = worker.slice(entryStart, entryEnd);
  assert.ok(entry.includes('const result = await codeProject('));
  assert.ok(entry.includes('status: "failed", stage: reason, error_code: reason'));
  assert.ok(entry.includes('event: { type: "task_failed", reason }'));
  assert.ok(frontend.includes('type === "task_awaiting_approval"'));
  assert.ok(frontend.includes('taskState = "awaiting_approval"'));
  assert.ok(frontend.includes('taskStatus.delivery_conclusion = "awaiting_approval"'));
});

test('CHAT-ROUTE-006: provider diagnostics correlate request IDs, retain safe error detail, and use bodyless CORS 204', () => {
  assert.match(worker, /const safeModelLogText = value =>/);
  assert.match(worker, /request_id: apiRequestId/);
  assert.match(worker, /error: safeModelLogText\(detail\.error \|\| detail\.message \|\| ""\)/);
  assert.match(worker, /request_id: String\(info\.request_id \|\| ""\)/);
  assert.match(worker, /error: safeModelLogText\(event\.error \|\| ""\)/);
  assert.match(worker, /return new Response\(null, \{ status: 204, headers: CORS \}\)/);
  assert.doesNotMatch(worker, /return new Response\("", \{ status: 204, headers: CORS \}\)/);
  const start = worker.indexOf('const safeModelLogText =');
  const end = worker.indexOf('async function fsLLMMsgs', start);
  assert.ok(start >= 0 && end > start, 'safe model error formatter is defined');
  const sandbox = { String };
  vm.runInNewContext(worker.slice(start, end) + String.fromCharCode(10) + 'globalThis.safeModelLogText = safeModelLogText;', sandbox);
  assert.equal(sandbox.safeModelLogText('Bearer abc123 sk-or-v1-abcdefghijklmnop AIza12345678901234567890'), 'Bearer [redacted] [redacted] [redacted]');
});
