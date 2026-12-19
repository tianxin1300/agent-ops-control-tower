'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const sharedStart = worker.indexOf('function workbenchPolicyScopeResolve(');
const sharedEnd = worker.indexOf('\nfunction codeTaskManifestAllowsPath', sharedStart);
const start = worker.indexOf('function fsToolPolicyCheck(');
const end = worker.indexOf('const fsIsWrite =', start);
assert.ok(sharedStart >= 0 && sharedEnd > sharedStart && start >= 0 && end > start, 'shared and FS_TOOLS policy helpers exist');
const sharedSource = worker.slice(sharedStart, sharedEnd);
const schemaStart = worker.indexOf('const FS_TOOL_ARGUMENT_SCHEMAS =');
const schemaEnd = worker.indexOf('function fsToolPolicyCheck(', schemaStart);
assert.ok(schemaStart >= 0 && schemaEnd > schemaStart, 'executable FS tool schemas exist');
const schemaSource = worker.slice(schemaStart, schemaEnd);
const resourceHelperStart = worker.indexOf('function fsResourceUserSelected(');
const resourceHelperEnd = worker.indexOf('\nasync function fsResourceGet', resourceHelperStart);
assert.ok(resourceHelperStart >= 0 && resourceHelperEnd > resourceHelperStart, 'explicit resource selection helper exists');
const resourceHelperSource = worker.slice(resourceHelperStart, resourceHelperEnd);
const source = sharedSource + '\n' + schemaSource + '\n' + resourceHelperSource + '\n' + worker.slice(start, end);

function policyFor(tool, args, registry = [tool], resourceRefs, sessionOverride) {
  if (typeof tool.run !== 'function') tool.run = async () => ({ ok: true, text: 'ok' });
  const chat = sessionOverride || 'web:test-user', principal = 'test-user';
  const scope = {
    chat, memoryUser: principal, openId: '', feishuIdentityBound: false,
    toolPolicy: { version: 1, mode: 'user_task', channel: 'web_chat', principal, session: chat, taskKey: 'fstask:' + chat + ':' + principal },
    taskKey: 'fstask:' + chat + ':' + principal,
    pkey: 'fspend:' + chat + ':' + principal,
    tkey: 'fsturn:' + chat + ':' + principal,
    userText: 'test user request',
    resourceRefs: resourceRefs || [
      ...(tool.name === 'create_wiki_page' && args.space_id ? [{ kind: 'wiki_space', token: String(args.space_id), type: '', selected: true }] : []),
      ...(['create_group', 'add_to_group'].includes(tool.name) && Array.isArray(args.members) ? args.members.filter(value => /^ou_[A-Za-z0-9_-]{6,128}$/.test(String(value))).map(value => ({ kind: 'feishu_user', token: String(value), type: 'open_id', selected: true })) : []),
      ...(['search_messages', 'add_to_group'].includes(tool.name) && args.chat_id ? [{ kind: 'feishu_chat', token: String(args.chat_id), type: 'chat_id', selected: true }] : []),
    ]
  };
  const sandbox = {
    FS_TOOLS: registry, Set, Array, Object, String, Number, RegExp,
    fsTaskKey: (session, user) => 'fstask:' + session + ':' + user,
    fsPendKey: (session, user) => 'fspend:' + session + ':' + user,
    fsTurnKey: (session, user) => 'fsturn:' + session + ':' + user,
    fsIsWrite: (item, values) => typeof item.write === 'function' ? !!item.write(values) : !!item.write
  };
  vm.runInNewContext(source + '\nglobalThis.check = fsToolPolicyCheck;', sandbox);
  return sandbox.check(tool, args, scope);
}

test('TOOL-POLICY-001: only the exact registered tool object is accepted', () => {
  const registered = { name: 'search', params: 'query: search text' };
  assert.equal(policyFor(registered, { query: 'x' }).ok, true);
  const foreign = { name: 'search', params: 'query: search text' };
  assert.equal(policyFor(foreign, { query: 'x' }, [registered]).reason, 'tool_not_registered');
});

test('TOOL-POLICY-002: malformed argument containers fail closed', () => {
  const tool = { name: 'search', params: 'query: search text' };
  assert.equal(policyFor(tool, null).reason, 'args_not_object');
  assert.equal(policyFor(tool, ['x']).reason, 'args_not_object');
});

test('TOOL-POLICY-003: undeclared top-level arguments are rejected', () => {
  const tool = { name: 'search_messages', params: 'keyword: search; from / to: dates' };
  const valid = { keyword: 'x', from: '2026-01-01', to: '2026-01-02' };
  assert.equal(policyFor(tool, valid, [tool], undefined, 'oc_current123').ok, true);
  const result = policyFor(tool, { ...valid, bypass: true });
  assert.equal(result.reason, 'unknown_args');
  assert.deepEqual(Array.from(result.fields), ['bypass']);
});

test('FSP-034: typed resource claims fail closed when the persisted resource type is missing or mismatched', () => {
  const tool = { name: 'add_to_group', params: 'chat_id: selected group id; members: ids', write: true };
  const args = { chat_id: 'oc_project123', members: ['ou_123456'] };
  const chatRef = { kind: 'feishu_chat', token: args.chat_id, type: 'chat_id', selected: true };
  assert.equal(policyFor(tool, args).ok, true);
  assert.equal(
    policyFor(tool, args, [tool], [chatRef, { kind: 'feishu_user', token: 'ou_123456', type: '' }]).reason,
    'group_member_not_selected_from_server_directory'
  );
  assert.equal(
    policyFor(tool, args, [tool], [chatRef, { kind: 'feishu_user', token: 'ou_123456', type: 'chat_id' }]).reason,
    'group_member_not_selected_from_server_directory'
  );
});

test('TOOL-POLICY-004: the policy gate runs before confirmation, ownership checks and tool side effects', () => {
  const execAt = worker.indexOf('async function fsAgentExec(');
  const gateAt = worker.indexOf('const policy = fsToolPolicyCheck(tool, effectiveArgs, cx, "user_task");', execAt);
  const dangerAt = worker.indexOf('const danger =', execAt);
  const runAt = worker.indexOf('return await fsToolRun(cx, tool, args)', execAt);
  assert.ok(execAt >= 0 && gateAt > execAt && dangerAt > gateAt && runAt > dangerAt);
});


test('TOOL-POLICY-005: slash-separated parameter aliases are all declared', () => {
  const tool = { name: 'search_messages', params: 'keyword: query; chat_id: selected group id; from / to: date range' };
  assert.equal(policyFor(tool, { keyword: 'x', chat_id: 'oc_team123', from: '2026-01-01', to: '2026-01-02' }).ok, true);
});

test('TOOL-POLICY-006: full-width separators and explicit aliases are parsed', () => {
  const wiki = { name: 'create_wiki_page', params: 'space_id: id；title: title；content: body；parent_node_token: parent' };
  assert.equal(policyFor(wiki, { space_id: '12345', title: 'T', content: 'C', space_name: 'Knowledge Base' }).ok, true);
  const group = { name: 'add_to_group', params: 'chat_id: selected group id; members: ids' };
  assert.equal(policyFor(group, { chat_id: 'oc_123', members: ['ou_123456'] }).ok, true);
});

test('TOOL-POLICY-007: runtime executor blocks side effects for malformed and undeclared arguments', async () => {
  const registered = { name: 'create_doc', params: 'title: text; content: body', write: false, run: async () => { calls++; return { ok: true }; } };
  let calls = 0;
  const execStart = worker.indexOf('async function fsAgentExec(');
  const execEnd = worker.indexOf('\nasync function fsAgentRun(', execStart);
  assert.ok(execStart >= 0 && execEnd > execStart);
  const fsWriteStart = worker.indexOf('const fsIsWrite =');
  assert.ok(fsWriteStart >= 0 && fsWriteStart < execStart, 'write policy helper precedes executor');
  const chat = 'web:test-user', principal = 'test-user';
  const sandbox = {
    FS_TOOLS: [registered], FS_MAX_WRITES: 5,
    fsPendSet: async () => {}, fsPendDel: async () => {},
    fsTaskKey: (session, user) => 'fstask:' + session + ':' + user,
    fsPendKey: (session, user) => 'fspend:' + session + ':' + user,
    fsTurnKey: (session, user) => 'fsturn:' + session + ':' + user,
    Date, String, Object, Array, Math, JSON, Number, RegExp, Set,
    fsOwns: async () => true,
    fsToolRun: async (cx, tool, args) => tool.run(cx, args)
  };
  vm.runInNewContext(sharedSource + '\n' + schemaSource + '\n' + worker.slice(start, execEnd) + '\nglobalThis.exec = fsAgentExec;', sandbox);
  const cx = {
    env: {}, msg: {}, writeN: 0,
    chat, memoryUser: principal, openId: '', feishuIdentityBound: false,
    toolPolicy: { version: 1, mode: 'user_task', channel: 'web_chat', principal, session: chat, taskKey: 'fstask:' + chat + ':' + principal },
    taskKey: 'fstask:' + chat + ':' + principal,
    pkey: 'fspend:' + chat + ':' + principal,
    tkey: 'fsturn:' + chat + ':' + principal
  };
  const extra = await sandbox.exec(cx, registered, { title: 'x', content: 'y', bypass: true }, false);
  assert.equal(extra.ok, false);
  assert.equal(calls, 0);
  const malformed = await sandbox.exec(cx, registered, ['x'], false);
  assert.equal(malformed.ok, false);
  assert.equal(calls, 0);
  const foreign = { ...registered };
  const cloned = await sandbox.exec(cx, foreign, { value: 'x' }, false);
  assert.equal(cloned.ok, false);
  assert.equal(calls, 0);
  const valid = await sandbox.exec(cx, registered, { title: 'x', content: 'y' }, false);
  assert.equal(valid.ok, true);
  assert.equal(calls, 1);
});


test('TOOL-POLICY-008: real search_messages contract preserves chat_id as a valid alias', () => {
  assert.match(worker, /name: "search_messages"[\s\S]{0,1200}params: "keyword:[^"]*chat_id:/);
  const tool = {
    name: 'search_messages',
    params: 'keyword: search term; chat_id: selected group id; from / to: date range'
  };
  assert.equal(policyFor(tool, { keyword: '报销', chat_id: 'oc_123' }).ok, true);
  assert.equal(policyFor(tool, { keyword: '报销', chat: '项目群' }).reason, 'unknown_args');
  assert.equal(policyFor(tool, { keyword: '报销' }, [tool], undefined, 'oc_current123').ok, true);
  assert.equal(policyFor(tool, { keyword: '报销' }).reason, 'current_chat_not_bound');
});

test('TOOL-POLICY-009: Workbench code workflows and FS_TOOLS use one operation-aware policy decision contract', () => {
  const codeStart = worker.indexOf('async function codeWorkflowContext(');
  const codeEnd = worker.indexOf('\nconst codeTaskKey', codeStart);
  const fsStart = worker.indexOf('function fsToolPolicyCheck(');
  const fsEnd = worker.indexOf('\nconst fsIsWrite', fsStart);
  assert.match(worker, /function workbenchPolicyDecision\(/);
  assert.match(worker.slice(codeStart, codeEnd), /workbenchPolicyDecision/);
  assert.match(worker.slice(codeStart, codeEnd), /workbench\.workflow\./);
  assert.match(worker.slice(fsStart, fsEnd), /workbenchPolicyDecision/);
  assert.match(worker.slice(fsStart, fsEnd), /requiredResources/);
});

test('TOOL-POLICY-010: shared policy decision rejects missing or mismatched typed resource claims', () => {
  const source = worker.slice(worker.indexOf('function workbenchPolicyScopeResolve('), worker.indexOf('function codeTaskManifestAllowsPath('));
  const sandbox = { String, Object, Array, Set };
  vm.runInNewContext(source + '\nglobalThis.decide = workbenchPolicyDecision;', sandbox);
  const scope = { operation: 'fs_tools.read_drive_file', mode: 'user_task', channel: 'feishu', principal: 'ou_user123456', session: 'chat-1', taskKey: 'fstask:chat-1:ou_user123456', expectedPrincipal: 'ou_user123456', expectedSession: 'chat-1', expectedTaskKey: 'fstask:chat-1:ou_user123456', access: 'read' };
  const requiredResources = [{ kind: 'drive_file', token: 'file-1', type: 'file' }];
  assert.equal(sandbox.decide({ ...scope, requiredResources, resourceClaims: [{ kind: 'drive_file', token: 'file-1', type: '' }] }).reason, 'policy_resource_not_selected');
  assert.equal(sandbox.decide({ ...scope, requiredResources, resourceClaims: [{ kind: 'drive_file', token: 'file-1', type: 'folder' }] }).reason, 'policy_resource_not_selected');
  assert.equal(sandbox.decide({ ...scope, requiredResources, resourceClaims: [{ kind: 'drive_file', token: 'file-1', type: 'file' }] }).reason, 'policy_resource_not_selected');
  assert.equal(sandbox.decide({ ...scope, requiredResources, resourceClaims: [{ kind: 'drive_file', token: 'file-1', type: 'file', selected: true }] }).ok, true);
  assert.equal(sandbox.decide({ ...scope, requiredResources, resourceClaims: [{ kind: 'drive_file', token: 'file-1', type: 'file', selected: false }] }).reason, 'policy_resource_not_selected');
});

test('TOOL-POLICY-011: shared policy decision rejects unsupported operations and unsafe workflow access modes', () => {
  const source = worker.slice(worker.indexOf('function workbenchPolicyScopeResolve('), worker.indexOf('function codeTaskManifestAllowsPath('));
  const sandbox = { String, Object, Array, Set };
  vm.runInNewContext(source + '\nglobalThis.decide = workbenchPolicyDecision;', sandbox);
  const base = { mode: 'user_task', channel: 'workbench_code', principal: 'user-1', session: 'code:owner/repo:main', taskKey: 'task-12345678', access: 'write' };
  assert.equal(sandbox.decide({ ...base, operation: 'workbench.workflow.unknown' }).reason, 'unsupported_policy_operation');
  assert.equal(sandbox.decide({ ...base, operation: 'workbench.workflow.deploy', access: 'read' }).reason, 'workbench_operation_scope_or_access_mismatch');
});

test('MODEL-PROVIDER-001: provider requests require HTTPS and an approved provider host', () => {
  const networkPolicy = worker.slice(worker.indexOf('function rpIpv6Groups('), worker.indexOf('\nasync function readPage(', worker.indexOf('function rpIpv6Groups(')));
  const providerPolicy = worker.slice(worker.indexOf('const MODEL_PROVIDER_HOSTS ='), worker.indexOf('\nasync function getGroqModel('));
  const source = networkPolicy + '\n' + providerPolicy;
  const sandbox = { URL, Set };
  vm.runInNewContext(source + '\nglobalThis.providerUrl = modelProviderUrl;', sandbox);
  assert.match(sandbox.providerUrl('https://api.groq.com/openai/v1/chat/completions'), /^https:/);
  assert.throws(() => sandbox.providerUrl('http://api.groq.com/openai/v1/chat/completions'), /未获允许/);
  assert.throws(() => sandbox.providerUrl('https://evil.example/v1/chat/completions'), /未获允许/);
  assert.throws(() => sandbox.providerUrl('https://127.0.0.1/v1/chat/completions'), /未获允许/);
  assert.throws(() => sandbox.providerUrl('https://user:secret@api.groq.com/v1/chat/completions'), /未获允许/);
});

test('MODEL-PROVIDER-002: Coze and Dify are pinned to their verified official API origins and paths', () => {
  const networkPolicy = worker.slice(worker.indexOf('function rpIpv6Groups('), worker.indexOf('\nasync function readPage(', worker.indexOf('function rpIpv6Groups(')));
  const providerPolicy = worker.slice(worker.indexOf('const MODEL_PROVIDER_HOSTS ='), worker.indexOf('\nasync function getGroqModel('));
  const source = networkPolicy + '\n' + providerPolicy;
  const sandbox = { URL, Set, Object };
  vm.runInNewContext(source + '\nglobalThis.providerUrl = modelProviderUrl;', sandbox);
  assert.equal(sandbox.providerUrl('https://api.coze.cn/v3/chat', 'Coze'), 'https://api.coze.cn/v3/chat');
  assert.equal(sandbox.providerUrl('https://api.dify.ai/v1/chat-messages', 'Dify'), 'https://api.dify.ai/v1/chat-messages');
  assert.equal(sandbox.providerUrl('https://api.dify.ai/v1/info', 'Dify'), 'https://api.dify.ai/v1/info');
  assert.throws(() => sandbox.providerUrl('https://custom-llm.example.net/v1/chat/completions', 'Coze'), /未获允许/);
  assert.throws(() => sandbox.providerUrl('https://custom-llm.example.net/v1/chat-messages', 'Dify'), /未获允许/);
  assert.throws(() => sandbox.providerUrl('https://api.coze.com/v3/chat', 'Coze'), /未获允许/);
  assert.throws(() => sandbox.providerUrl('https://api.dify.ai/v2/chat-messages', 'Dify'), /未获允许/);
  assert.throws(() => sandbox.providerUrl('https://localhost/v3/chat', 'Coze'), /未获允许/);
  assert.throws(() => sandbox.providerUrl('http://api.coze.cn/v3/chat', 'Coze'), /未获允许/);
});

test('DIFY-001: Dify app calls retain the fixed official API base and reject redirects', () => {
  const chat = worker.slice(worker.indexOf('async function difyChat0('), worker.indexOf('\nasync function ', worker.indexOf('async function difyChat0(') + 10));
  const probe = worker.slice(worker.indexOf('const dify = probe("dify"'), worker.indexOf('const feishu = probe("feishu"'));
  assert.match(chat, /modelProviderUrl\(base \+ "\/chat-messages", "Dify"\)/);
  assert.match(chat, /redirect: "error"/);
  assert.match(probe, /modelProviderUrl\(base \+ "\/info", "Dify"\)/);
  assert.match(probe, /redirect: "error"/);
  assert.match(worker, /DIFY_API_BASE \|\| "https:\/\/api\.dify\.ai\/v1"/);
});

test('MODEL-PROVIDER-003: all provider fetches disable redirects before sending credentials', async () => {
  const networkPolicy = worker.slice(worker.indexOf('function rpIpv6Groups('), worker.indexOf('\nasync function readPage(', worker.indexOf('function rpIpv6Groups(')));
  const providerPolicy = worker.slice(worker.indexOf('const MODEL_PROVIDER_HOSTS ='), worker.indexOf('\nasync function getGroqModel('));
  const source = networkPolicy + '\n' + providerPolicy;
  let seen = null;
  const sandbox = { URL, Set, fetch: async (url, init) => { seen = { url, init }; return { ok: true, status: 200 }; } };
  vm.runInNewContext(source + '\nglobalThis.providerFetch = modelProviderFetch;', sandbox);
  await sandbox.providerFetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer test-only' } }, 'Groq');
  assert.equal(seen.init.redirect, 'error');
  assert.equal(seen.init.headers.Authorization, 'Bearer test-only');
});

test('MODEL-PROVIDER-004: Workbench and shared FS model routing use the redirect-safe provider transport', () => {
  assert.match(worker, /async function chatOpenAI\([\s\S]*?modelProviderFetch/);
  assert.match(worker, /async function streamOpenAI\([\s\S]*?modelProviderFetch/);
  assert.match(worker, /async function cozeChat\([\s\S]*?modelProviderFetch/);
  assert.match(worker, /async function codeLLM\([\s\S]*?modelProviderFetch/);
  assert.match(worker, /async function fsZhipu\([\s\S]*?chatOpenAI/);
});

test('TOOL-POLICY-012: operation catalog covers task-bound Workbench branch and approval actions', () => {
  const source = worker.slice(worker.indexOf('function workbenchPolicyScopeResolve('), worker.indexOf('function codeTaskManifestAllowsPath('));
  const sandbox = { String, Object, Array, Set };
  vm.runInNewContext(source + '\nglobalThis.decide = workbenchPolicyDecision;', sandbox);
  const base = { mode: 'user_task', channel: 'workbench_code', principal: 'user-1', session: 'code:owner/repo:code/task-1', taskKey: 'task-12345678', expectedPrincipal: 'user-1', expectedSession: 'code:owner/repo:code/task-1', expectedTaskKey: 'task-12345678', repo: 'owner/repo', expectedRepo: 'owner/repo', ref: 'code/task-1', expectedRef: 'code/task-1' };
  assert.equal(sandbox.decide({ ...base, operation: 'workbench.branch.save_file', access: 'write' }).ok, true);
  assert.equal(sandbox.decide({ ...base, operation: 'workbench.branch.save_file', access: 'read' }).reason, 'workbench_operation_scope_or_access_mismatch');
  assert.equal(sandbox.decide({ ...base, operation: 'workbench.branch.diff', access: 'read' }).ok, true);
  assert.equal(sandbox.decide({ ...base, operation: 'workbench.branch.diff', access: 'write' }).reason, 'workbench_operation_scope_or_access_mismatch');
});

test('TOOL-POLICY-013: Workbench task evaluator binds principal, repo, ref, task and checkpointed paths', () => {
  const source = worker.slice(worker.indexOf('function workbenchPolicyScopeResolve('), worker.indexOf('\nfunction codeTaskMatches('));
  const sandbox = {
    String, Object, Array, Set,
    codeTaskId: value => String(value || '').trim() || null,
    codeTaskManifestNormalize: value => value && Array.isArray(value.allowed_paths) ? value : null,
    codePathOk: value => typeof value === 'string' && value.length > 0,
    codePathProtected: value => value === '.env'
  };
  vm.runInNewContext(source + '\nglobalThis.evaluateTask = codeWorkbenchPolicyEvaluate;', sandbox);
  const taskRecord = {
    owner_user: 'user-1', repo: 'owner/repo', task_id: 'task-12345678',
    task_manifest: { version: 1, base_ref: 'main', allowed_paths: ['worker.js', 'tests/a.test.cjs'] },
    checkpoint: { version: 1, branch: 'code/task-1', base_ref: 'main', base_sha: 'a'.repeat(40), files: { 'worker.js': { base_blob_sha: 'b'.repeat(40) } } }
  };
  const base = { operation: 'workbench.branch.save_file', user: 'user-1', repo: 'owner/repo', ref: 'code/task-1', taskId: 'task-12345678', taskRecord, manifest: taskRecord.task_manifest };
  assert.equal(sandbox.evaluateTask({ ...base, paths: ['worker.js'] }).ok, true);
  assert.equal(sandbox.evaluateTask({ ...base, paths: ['tests/a.test.cjs'] }).reason, 'workbench_path_not_selected_in_task');
  assert.equal(sandbox.evaluateTask({ ...base, user: 'other-user', paths: ['worker.js'] }).reason, 'workbench_task_record_binding_mismatch');
  assert.equal(sandbox.evaluateTask({ ...base, paths: ['.env'] }).reason, 'workbench_path_not_selected_in_task');
  assert.equal(sandbox.evaluateTask({ ...base, paths: ['tests/a.test.cjs'], requireCheckpointPaths: false }).ok, true);
  const create = sandbox.evaluateTask({ operation: 'workbench.branch.create', user: 'user-1', repo: 'owner/repo', ref: 'main', taskId: 'task-12345678', manifest: taskRecord.task_manifest, paths: ['worker.js'], allowUnpersistedTask: true });
  assert.equal(create.ok, true);
  assert.equal(sandbox.evaluateTask({ ...base, allowUnpersistedTask: true, paths: [] }).reason, 'uncheckpointed_task_not_allowed_for_operation');
});

test('TOOL-POLICY-014: destructive Workbench surfaces and completion call the shared evaluator before effects', () => {
  const body = name => worker.slice(worker.indexOf('async function ' + name + '('), worker.indexOf('\nasync function ', worker.indexOf('async function ' + name + '(') + 1));
  for (const name of ['codeWorkbenchBranchRejectFileUnlocked', 'codeWorkbenchBranchSaveFileUnlocked', 'codeWorkbenchBranchPreviewUnlocked', 'codeWorkbenchBranchDiscardUnlocked', 'codeWorkbenchBranchMergeUnlocked', 'codeAutoDebugRepair', 'codeCompleteSuggestion']) {
    assert.match(body(name), /codeWorkbenchPolicyEvaluate/ , name + ' must use the shared evaluator');
  }
  assert.match(worker.slice(worker.indexOf('async function codeConfirm('), worker.indexOf('\nfunction ', worker.indexOf('async function codeConfirm('))), /codeWorkbenchPolicyEvaluate/);
  assert.match(worker.slice(worker.indexOf('async function codeRollbackUnlocked('), worker.indexOf('\nasync function codeRollback(')), /workbenchPolicyDecision/);
});

test('TOOL-POLICY-015: persisted task manifest cannot be overridden by a caller-supplied manifest', () => {
  const source = worker.slice(worker.indexOf('function workbenchPolicyScopeResolve('), worker.indexOf('\nfunction codeTaskMatches('));
  const sandbox = {
    String, Object, Array, Set, JSON,
    codeTaskId: value => String(value || '').trim() || null,
    codeTaskManifestNormalize: value => value && Array.isArray(value.allowed_paths) ? value : null,
    codePathOk: value => typeof value === 'string' && value.length > 0,
    codePathProtected: value => value === '.env'
  };
  vm.runInNewContext(source + '\nglobalThis.evaluateTask = codeWorkbenchPolicyEvaluate;', sandbox);
  const taskRecord = {
    owner_user: 'user-1', repo: 'owner/repo', task_id: 'task-12345678',
    task_manifest: { version: 1, base_ref: 'main', allowed_paths: ['worker.js'] },
    checkpoint: { version: 1, branch: 'code/task-1', base_ref: 'main', base_sha: 'a'.repeat(40), files: { 'worker.js': { base_blob_sha: 'b'.repeat(40) } } }
  };
  const result = sandbox.evaluateTask({
    operation: 'workbench.branch.save_file', user: 'user-1', repo: 'owner/repo', ref: 'code/task-1',
    taskId: 'task-12345678', taskRecord,
    manifest: { version: 1, base_ref: 'main', allowed_paths: ['tests/escape.js'] },
    paths: ['tests/escape.js'], requireCheckpointPaths: false
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'workbench_task_manifest_binding_mismatch');
});

test('TOOL-SCHEMA-001: registered FS_TOOLS have executable typed schemas with required fields', () => {
  const start = worker.indexOf('const FS_TOOL_ARGUMENT_SCHEMAS =');
  const end = worker.indexOf('function fsToolPolicyCheck(', start);
  const sandbox = { Object, Array, Number, String };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.validate = fsToolArgsValidate; globalThis.schemas = FS_TOOL_ARGUMENT_SCHEMAS;', sandbox);
  const toolsStart = worker.indexOf('const FS_TOOLS =');
  const registeredNames = [...worker.slice(toolsStart, start).matchAll(/name:\s*"([^"]+)"/g)].map(match => match[1]);
  const schemaNames = Object.keys(sandbox.schemas).sort();
  assert.deepEqual(schemaNames, registeredNames.slice().sort(), 'every registered production tool must have exactly one typed schema');
  for (const name of registeredNames) assert.ok(sandbox.schemas[name], name + ' schema must exist');
  assert.equal(sandbox.validate({name:'search'}, {query: 12}).reason, 'arg_type_or_value_invalid');
  assert.equal(sandbox.validate({name:'search'}, {}).reason, 'required_args_missing');
  assert.equal(sandbox.validate({name:'search'}, {query:'weather', nested:{bypass:true}}).reason, 'unknown_args');
  assert.equal(sandbox.validate({name:'todo'}, {action:'execute'}).reason, 'arg_type_or_value_invalid');
  assert.equal(sandbox.validate({name:'read_drive_file'}, {file_token:'f-1', type:'admin'}).reason, 'arg_type_or_value_invalid');
  assert.equal(sandbox.validate({name:'read_drive_file'}, {file_token:'f-1', type:'wiki'}).ok, true);
  assert.equal(sandbox.validate({name:'my_drive'}, {file_token:'f-1', type:'secret'}).reason, 'arg_type_or_value_invalid');
  assert.equal(sandbox.validate({name:'my_drive'}, {file_token:'f-1', type:'docx'}).ok, true);
  assert.equal(sandbox.validate({name:'create_group'}, {name:'x',members:['ou_123', {id:'attacker'}]}).reason, 'arg_type_or_value_invalid');
  assert.equal(sandbox.validate({name:'search'}, {query:'weather'}).ok, true);
});

test('TOOL-SCHEMA-002: production policy applies schema validation before resource and task authorization', () => {
  const policy = worker.slice(worker.indexOf('function fsToolPolicyCheck('), worker.indexOf('const fsIsWrite ='));
  assert.match(policy, /fsToolArgsValidate\(tool, args\)/);
  assert.ok(policy.indexOf('fsToolArgsValidate(tool, args)') < policy.indexOf('const refs ='));
});

test('TOOL-SCHEMA-003: actual policy rejects wrong types and missing required fields before resource checks', () => {
  const search = { name: 'search', params: 'query: search text', run: async () => ({ ok: true }) };
  assert.equal(policyFor(search, { query: 42 }).reason, 'arg_type_or_value_invalid');
  assert.equal(policyFor(search, {}).reason, 'required_args_missing');
  const translate = { name: 'translate', params: 'text: source; to: language', run: async () => ({ ok: true }) };
  assert.equal(policyFor(translate, { text: 'hello', to: 'fr' }).reason, 'arg_type_or_value_invalid');
  assert.equal(policyFor(translate, { text: 'hello', to: 'en' }).ok, true);
});

test('TOOL-SCHEMA-004: conditional and resource-bearing arguments cannot omit their selector', () => {
  const todo = { name: 'todo', params: 'action: add | list | done | delete | clear; text: content; id: id' };
  assert.equal(policyFor(todo, { action: 'add' }).reason, 'required_args_missing');
  assert.equal(policyFor(todo, { action: 'delete' }).reason, 'required_arg_group_missing');
  const group = { name: 'add_to_group', params: 'chat_id: selected group id; members: ids' };
  assert.equal(policyFor(group, { members: ['ou_123456'] }).reason, 'required_args_missing');
  const drive = { name: 'read_drive_file', params: 'file_token: token; type: type; url: link' };
  assert.equal(policyFor(drive, { file_token: 'file-1' }).reason, 'required_args_missing');
});


test('TOOL-SCHEMA-005: a registered tool without a typed schema fails closed', () => {
  const futureTool = { name: 'future_untyped_tool', params: 'query: search text', run: async () => ({ ok: true }) };
  assert.equal(policyFor(futureTool, { query: 'x' }).reason, 'tool_schema_missing');
});


test('TOOL-POLICY-016: uncheckpointed branch creation requires a persisted owner/repo/task-bound manifest', () => {
  const source = worker.slice(worker.indexOf('function workbenchPolicyScopeResolve('), worker.indexOf('\nfunction codeTaskMatches('));
  const sandbox = {
    String, Object, Array, Set, JSON,
    codeTaskId: value => String(value || '').trim() || null,
    codeTaskManifestNormalize: value => value && Array.isArray(value.allowed_paths) ? value : null,
    codePathOk: value => typeof value === 'string' && value.length > 0,
    codePathProtected: value => value === '.env'
  };
  vm.runInNewContext(source + '\nglobalThis.evaluateTask = codeWorkbenchPolicyEvaluate;', sandbox);
  const manifest = { version: 1, base_ref: 'main', allowed_paths: ['worker.js'] };
  const taskRecord = { owner_user: 'user-1', repo: 'owner/repo', task_id: 'task-12345678', task_manifest: manifest };
  const base = { operation: 'workbench.branch.create', user: 'user-1', repo: 'owner/repo', ref: 'main', taskId: 'task-12345678', taskRecord, manifest, paths: ['worker.js'], allowUncheckpointedTask: true };
  assert.equal(sandbox.evaluateTask(base).ok, true);
  assert.equal(sandbox.evaluateTask({ ...base, taskRecord: null }).reason, 'workbench_task_record_binding_mismatch');
  assert.equal(sandbox.evaluateTask({ ...base, taskRecord: { ...taskRecord, owner_user: 'other-user' } }).reason, 'workbench_task_record_binding_mismatch');
  assert.equal(sandbox.evaluateTask({ ...base, taskRecord: { ...taskRecord, repo: 'owner/other' } }).reason, 'workbench_task_record_binding_mismatch');
  assert.equal(sandbox.evaluateTask({ ...base, taskRecord: { ...taskRecord, task_id: 'task-other-1234' } }).reason, 'workbench_task_record_binding_mismatch');
  assert.equal(sandbox.evaluateTask({ ...base, manifest: { ...manifest, allowed_paths: ['.env'] } }).reason, 'workbench_task_manifest_binding_mismatch');
  assert.equal(sandbox.evaluateTask({ ...base, operation: 'workbench.branch.save_file' }).reason, 'uncheckpointed_task_not_allowed_for_operation');
  assert.equal(sandbox.evaluateTask({ ...base, allowUnpersistedTask: true }).reason, 'workbench_task_initialization_mode_conflict');
  assert.equal(sandbox.evaluateTask({ ...base, allowUncheckpointedTask: false, allowUnpersistedTask: true }).reason, 'workbench_unpersisted_task_record_conflict');
});

test('FSP-035: group membership denies untyped identifiers and requires a selected directory identity', () => {
  const tool = { name: 'add_to_group', params: 'chat: group; members: ids', write: true };
  const chatId = 'oc_project123';
  const chatRef = { kind: 'feishu_chat', token: chatId, type: 'chat_id', selected: true };
  for (const member of ['alice@example.com', 'not-an-open-id', 'ou_short']) {
    assert.equal(
      policyFor(tool, { chat_id: chatId, members: [member] }).reason,
      'group_member_not_selected_from_server_directory',
      'unrecognized member identifier must fail closed: ' + member
    );
  }
  assert.equal(policyFor(tool, { chat_id: chatId, members: [''] }).reason, 'arg_type_or_value_invalid');
  const selectedId = 'ou_user-123';
  assert.equal(
    policyFor(tool, { chat_id: chatId, members: [selectedId] }, [tool], [chatRef]).reason,
    'group_member_not_selected_from_server_directory'
  );
  assert.equal(
    policyFor(tool, { chat_id: chatId, members: [selectedId] }, [tool], [
      chatRef, { kind: 'feishu_user', token: selectedId, type: 'open_id', selected: true }
    ]).ok,
    true
  );
  const start = worker.indexOf('const FS_MEMBER_RE = ') + 'const FS_MEMBER_RE = '.length;
  const end = worker.indexOf(';', start);
  const memberPattern = vm.runInNewContext(worker.slice(start, end));
  assert.equal(memberPattern.test(selectedId), true, 'valid Feishu open_id characters must be recognized as dangerous membership changes');
  const memberStart = worker.indexOf('function fsMemberIds(');
  const memberEnd = worker.indexOf('\nasync function fsTGroupCreate', memberStart);
  const memberSandbox = { String, Array };
  vm.runInNewContext(worker.slice(memberStart, memberEnd) + '\nglobalThis.parseMembers = fsMemberIds;', memberSandbox);
  const parsed = memberSandbox.parseMembers({ openId: 'ou_sender-1' }, [selectedId]);
  assert.equal(parsed.err, undefined);
  assert.deepEqual(Array.from(parsed.list), [selectedId]);

});

test('FSP-036: add_to_group requires a selected chat_id resource, never a caller-supplied group name', () => {
  const tool = { name: 'add_to_group', params: 'chat_id: selected group id; members: ids', write: true };
  const member = 'ou_123456';
  assert.equal(policyFor(tool, { chat: 'Project', members: [member] }).reason, 'unknown_args');
  assert.equal(policyFor(tool, { members: [member] }).reason, 'required_args_missing');
  const args = { chat_id: 'oc_project123', members: [member] };
  const userRef = { kind: 'feishu_user', token: member, type: 'open_id', selected: true };
  assert.equal(policyFor(tool, args, [tool], [userRef]).reason, 'chat_target_not_selected_from_current_session');
  assert.equal(policyFor(tool, args, [tool], [
    userRef, { kind: 'feishu_chat', token: args.chat_id, type: 'chat_id', selected: false }
  ]).reason, 'chat_target_not_selected_from_current_session');
  assert.equal(policyFor(tool, args, [tool], [
    userRef, { kind: 'feishu_chat', token: args.chat_id, type: 'chat_id', selected: true }
  ]).ok, true);
});

test('FSP-037: search_messages is restricted to the bound current chat or an explicitly selected chat_id', () => {
  const tool = { name: 'search_messages', params: 'keyword: search term; chat_id: selected group id' };
  assert.equal(policyFor(tool, { keyword: 'budget', chat: 'Project' }).reason, 'unknown_args');
  assert.equal(policyFor(tool, { keyword: 'budget' }, [tool], undefined, 'oc_current123').ok, true);
  const args = { keyword: 'budget', chat_id: 'oc_project123' };
  assert.equal(policyFor(tool, args, [tool], []).reason, 'chat_target_not_selected_from_current_session');
  assert.equal(policyFor(tool, args, [tool], [
    { kind: 'feishu_chat', token: args.chat_id, type: 'chat_id', selected: false }
  ]).reason, 'chat_target_not_selected_from_current_session');
  assert.equal(policyFor(tool, args, [tool], [
    { kind: 'feishu_chat', token: args.chat_id, type: 'chat_id', selected: true }
  ]).ok, true);
});

test('FSP-038: find_chat only authorizes unique exact user-named matches or explicit candidate IDs', async () => {
  const sourceStart = worker.indexOf('async function fsTFindChat(');
  const sourceEnd = worker.indexOf('\nfunction fsMsgNorm', sourceStart);
  assert.ok(sourceStart >= 0 && sourceEnd > sourceStart);
  const sandbox = {
    String, Array, RegExp,
    FS_NOFS: 'no Feishu',
    feishuHasEnv: () => true,
    fsFindChat: async (_env, query) => query === 'Project'
      ? { ok: true, has_more: false, items: [{ chat_id: 'oc_project123', name: 'Project' }, { chat_id: 'oc_project456', name: 'Project Archive' }] }
      : query === 'Truncated'
        ? { ok: true, has_more: true, items: [{ chat_id: 'oc_truncated123', name: 'Truncated' }] }
        : { ok: true, has_more: false, items: [{ chat_id: 'oc_team123', name: 'Team' }, { chat_id: 'oc_team456', name: 'Team' }] }
  };
  vm.runInNewContext(worker.slice(sourceStart, sourceEnd) + '\nglobalThis.findChat = fsTFindChat;', sandbox);
  const exact = await sandbox.findChat({ env: {}, userText: 'search Project messages' }, { query: 'Project' });
  assert.equal(exact.policyResources.length, 1);
  assert.equal(exact.policyResources[0].selected, true);
  const ambiguous = await sandbox.findChat({ env: {}, userText: 'search Team messages' }, { query: 'Team' });
  assert.equal(ambiguous.policyResources.length, 2);
  assert.equal(ambiguous.policyResources.every(x => x.selected === false), true);
  const selected = await sandbox.findChat({ env: {}, userText: 'oc_team456', resourceRefs: [{ kind: 'feishu_chat', token: 'oc_team456', type: 'chat_id', name: 'Team', selected: false }] }, { chat_id: 'oc_team456' });
  assert.equal(selected.policyResources[0].selected, true);
  const truncated = await sandbox.findChat({ env: {}, userText: 'search Truncated' }, { query: 'Truncated' });
  assert.equal(truncated.policyResources[0].selected, false);
  const invented = await sandbox.findChat({ env: {}, userText: 'search messages' }, { query: 'Project' });
  assert.equal(invented.ok, false);
});

test('FSP-039: add_to_group executor uses the selected chat_id and does not resolve a fresh group name', () => {
  const start = worker.indexOf('async function fsTGroupAdd(');
  const end = worker.indexOf('\nasync function fsTReadFile', start);
  const source = worker.slice(start, end);
  assert.match(source, /x\.selected === true/);
  assert.match(source, /encodeURIComponent\(cid\)/);
  assert.doesNotMatch(source, /fsFindChat\(/);
});

test('TOOL-SCHEMA-006: chat tools require explicit selected IDs for non-current chat access', () => {
  const start = worker.indexOf('const FS_TOOL_ARGUMENT_SCHEMAS =');
  const end = worker.indexOf('function fsToolPolicyCheck(', start);
  const sandbox = { Object, Array, Number, String };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.validate = fsToolArgsValidate; globalThis.schemas = FS_TOOL_ARGUMENT_SCHEMAS;', sandbox);
  assert.equal(sandbox.validate({ name: 'add_to_group' }, { chat: 'Project', members: ['ou_123456'] }).reason, 'unknown_args');
  assert.equal(sandbox.validate({ name: 'add_to_group' }, { members: ['ou_123456'] }).reason, 'required_args_missing');
  assert.equal(sandbox.validate({ name: 'add_to_group' }, { chat_id: 'oc_project123', members: ['ou_123456'] }).ok, true);
  assert.equal(sandbox.validate({ name: 'find_chat' }, { query: 'Project' }).ok, true);
  assert.equal(sandbox.validate({ name: 'find_chat' }, { chat_id: 'oc_project123' }).ok, true);
  assert.equal(sandbox.validate({ name: 'find_person' }, { query: 'Alice' }).ok, true);
  assert.equal(sandbox.validate({ name: 'find_person' }, { open_id: 'ou_person123' }).ok, true);
  assert.equal(sandbox.validate({ name: 'search_messages' }, { keyword: 'budget', chat: 'Project' }).reason, 'unknown_args');
});

test('FSP-040: find_person requires user-sourced exact identity selection before group use', async () => {
  const personStart = worker.indexOf('async function fsTFindPerson(');
  const personEnd = worker.indexOf('\nasync function fsFindChat', personStart);
  assert.ok(personStart >= 0 && personEnd > personStart);
  let directoryIncomplete = false;
  const personSandbox = {
    String, Array, Map, Set, Date, Promise, Math, encodeURIComponent,
    FS_NOFS: 'no Feishu',
    feishuHasEnv: () => true,
    fsKws: q => [String(q).toLowerCase()],
    fsApi: async (_env, _method, path) => {
      if (path.includes('/departments/0/children')) return { ok: true, data: { items: [], has_more: directoryIncomplete } };
      if (path.includes('/users/find_by_department')) return { ok: true, data: { items: [
        { open_id: 'ou_alice123', name: 'Alice' },
        { open_id: 'ou_alex123', name: 'Alex Chen' },
        { open_id: 'ou_alex456', name: 'Alex Lee' }
      ], has_more: false } };
      return { ok: false, err: 'unexpected path' };
    },
    fsApiErr: () => 'directory unavailable'
  };
  vm.runInNewContext(worker.slice(personStart, personEnd) + '\nglobalThis.findPerson = fsTFindPerson;', personSandbox);
  const unique = await personSandbox.findPerson({ env: {}, userText: 'Please add Alice', deadline: Date.now() + 60000, resourceRefs: [] }, { query: 'Alice' });
  assert.equal(unique.policyResources.length, 1);
  assert.equal(unique.policyResources[0].selected, true);
  assert.equal(unique.policyResources[0].name, 'Alice');
  const ambiguous = await personSandbox.findPerson({ env: {}, userText: 'Please add Alex', deadline: Date.now() + 60000, resourceRefs: [] }, { query: 'Alex' });
  assert.equal(ambiguous.policyResources.length, 2);
  assert.equal(ambiguous.policyResources.every(x => x.selected === false), true);
  const selected = await personSandbox.findPerson({ env: {}, userText: 'ou_alex456', resourceRefs: ambiguous.policyResources }, { open_id: 'ou_alex456' });
  assert.equal(selected.policyResources[0].selected, true);
  const invented = await personSandbox.findPerson({ env: {}, userText: 'Please add someone', deadline: Date.now() + 60000, resourceRefs: [] }, { query: 'Alice' });
  assert.equal(invented.ok, false);
  directoryIncomplete = true;
  const incomplete = await personSandbox.findPerson({ env: {}, userText: 'Please add Alice', deadline: Date.now() + 60000, resourceRefs: [] }, { query: 'Alice' });
  assert.equal(incomplete.policyResources[0].selected, false, 'incomplete directory scans must never auto-select an identity');

  const memberStart = worker.indexOf('function fsMemberIds(');
  const memberEnd = worker.indexOf('\nasync function fsTGroupCreate', memberStart);
  const memberSandbox = { String, Array };
  vm.runInNewContext(worker.slice(memberStart, memberEnd) + '\nglobalThis.parseMembers = fsMemberIds;', memberSandbox);
  const parsed = memberSandbox.parseMembers({ openId: 'ou_sender-1', resourceRefs: [{ kind: 'feishu_user', token: 'ou_alice123', type: 'open_id', name: 'Alice', selected: true }] }, ['ou_alice123']);
  assert.equal(parsed.err, undefined);
  assert.match(parsed.disp[0], /Alice.*123/);
});
