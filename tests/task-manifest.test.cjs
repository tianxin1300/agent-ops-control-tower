'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const manifest = { version: 1, objective: '修复任务范围', base_ref: 'main', allowed_paths: ['worker.js', 'tests/a.test.cjs'], expected_outputs: ['仅修改范围内文件'], exit_checks: ['测试通过', '路径不越界'] };
function functionSource(name, endMarker) {
  const start = Math.max(0, worker.lastIndexOf('\nasync ', worker.indexOf('function ' + name + '('))) || worker.indexOf('function ' + name + '(');
  assert.ok(start >= 0, 'function exists: ' + name);
  const end = worker.indexOf(endMarker, start);
  assert.ok(end > start, 'end marker exists: ' + endMarker);
  return worker.slice(start, end);
}
function run(source, globals) { const box = { Date, Set, JSON, Object, Array, String, Number, RegExp, ...globals }; vm.runInNewContext(source, box); return box; }

test('TASK-MANIFEST-01: schema rejects empty, protected, duplicate and malformed scope', () => {
  const decl = worker.match(/^const codePathOk = .*;$/m)[0];
  const helpers = functionSource('codeTaskManifestNormalize', 'function codeTaskMatches(');
  const box = run(decl + '\n' + helpers + '\nglobalThis.norm=codeTaskManifestNormalize; globalThis.allow=codeTaskManifestAllowsPath;', {
    codeVerifyRef: v => v === 'main' ? 'main' : '', codePathProtected: p => p === '.env'
  });
  assert.equal(box.norm(manifest).allowed_paths.length, 2);
  assert.equal(box.norm({ ...manifest, allowed_paths: [] }), null);
  assert.equal(box.norm({ ...manifest, allowed_paths: ['worker.js', 'worker.js'] }), null);
  assert.equal(box.norm({ ...manifest, allowed_paths: ['.env'] }), null);
  assert.equal(box.allow(manifest, 'worker.js'), true);
  assert.equal(box.allow(manifest, 'secrets.txt'), false);
});

test('TASK-MANIFEST-05: manifest schema rejects missing version, unknown fields and wrong field types', () => {
  const decl = worker.match(/^const codePathOk = .*;$/m)[0];
  const helpers = functionSource('codeTaskManifestNormalize', 'function codeTaskMatches(');
  const box = run(decl + '\n' + helpers + '\nglobalThis.norm=codeTaskManifestNormalize;', {
    codeVerifyRef: v => v === 'main' ? 'main' : '', codePathProtected: p => p === '.env'
  });
  assert.equal(box.norm({ ...manifest, version: undefined }), null);
  assert.equal(box.norm({ ...manifest, version: '1' }), null);
  assert.equal(box.norm({ ...manifest, allowed_paths: [] }), null);
  assert.equal(box.norm({ ...manifest, exit_checks: [] }), null);
  assert.equal(box.norm({ ...manifest, extra_field: true }), null);
  assert.equal(box.norm({ ...manifest, objective: 42 }), null);
  assert.equal(box.norm({ ...manifest, allowed_paths: ['worker.js', 7] }), null);
  assert.equal(box.norm({ ...manifest, expected_outputs: ['ok', 7] }), null);
  assert.equal(box.norm({ ...manifest, exit_checks: ['ok', false] }), null);
  assert.equal(box.norm({ ...manifest, created_at: 'not-a-date' }), null);
  assert.ok(box.norm({ ...manifest, created_at: '2026-12-02T00:00:00.000Z' }));
});

test('TASK-MANIFEST-02: manifest is immutable after durable creation', async () => {
  const decl = worker.match(/^const CODE_TASK_ID_RE = .*;$/m)[0];
  const code = functionSource('codeTaskRecord', 'async function codeTaskCheckpointSnapshot(');
  const box = run(decl + '\n' + code, {
    codeTaskId: v => /^task-[a-z0-9-]{8,}$/i.test(String(v || '')) ? String(v) : '',
    codeTaskKey: (u,r,id) => 'task:'+u+':'+r+':'+id, codeRepoOk: () => true,
    codeTaskManifestNormalize: v => v && v.objective && Array.isArray(v.allowed_paths) && v.allowed_paths.length ? { version:1, objective:v.objective, base_ref:'main', allowed_paths:[...v.allowed_paths].sort(), expected_outputs:v.expected_outputs, exit_checks:v.exit_checks } : null,
    codeVerifyRef: () => 'main', codePathOk: () => true, codePathProtected: () => false
  });
  const values = new Map(), KV = { async get(k) { return values.get(k) || null; }, async put(k,v) { values.set(k, JSON.parse(v)); } };
  const env = { KV }, first = await box.codeTaskRecord(env,'u','owner/repo','task-12345678',{task_manifest:manifest,execution_mode:'ai_code'});
  assert.ok(first.task_manifest);
  const diagnostic = {};
  const changed = await box.codeTaskRecord(env,'u','owner/repo','task-12345678',{task_manifest:{...manifest,objective:'篡改目标'}}, diagnostic);
  assert.equal(changed, null);
  assert.equal(diagnostic.reason, 'manifest_conflict');
  assert.equal(values.get('task:u:owner/repo:task-12345678').task_manifest.objective, '修复任务范围');
});

test('TASK-MANIFEST-03: AI manifest is locked before the first model call', () => {
  const a = worker.indexOf('async function codeProject('), b = worker.indexOf('function codeSearchEvidenceKey', a), body = worker.slice(a,b);
  assert.ok(body.indexOf('task_manifest: taskManifest') < body.indexOf('const r = await codeLLM'), 'manifest persisted before model');
  assert.ok(body.includes('execution_mode: "ai_code"'));
});

test('TASK-MANIFEST-04: out-of-scope Workbench save is denied before GitHub file access', () => {
  const a = worker.indexOf('async function codeWorkbenchBranchSaveFileUnlocked('), b = worker.indexOf('async function codeWorkbenchBranchSaveFile(',a), body = worker.slice(a,b);
  const check = body.indexOf('codeTaskManifestAllowsPath(taskRecord.task_manifest, path)');
  assert.ok(check >= 0);
  assert.ok(check < body.indexOf('codeGetFile(env, repo, path, branch, user)'));
  assert.ok(check < body.indexOf('codeMcpCall(env, user, repo, taskId, "update_file"'));
});


test('TASK-MANIFEST-06: AI code branch creation and each staged file write pass the unified server policy first', () => {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('\nasync function codeChatEntry', start);
  assert.ok(start >= 0 && end > start, 'codeProject source boundary exists');
  const body = worker.slice(start, end);
  const createPolicy = body.indexOf('operation: "workbench.branch.create"');
  const branchCreate = body.indexOf('codeCreateTempBranch(');
  assert.ok(createPolicy >= 0 && createPolicy < branchCreate, 'branch-create policy must run before GitHub branch creation');
  const checkpoint = body.indexOf('checkpointRecord = await codeTaskRecord');
  const writePolicy = body.indexOf('operation: "workbench.branch.save_file"');
  const relayWrite = body.indexOf('codeMcpCall(env, user, proj.repo, taskId, "dispatch_workflow"');
  const fallbackWrite = body.indexOf('codeUpdateFile(env, proj.repo, path, final.out[path]');
  assert.ok(checkpoint >= 0 && checkpoint < writePolicy && writePolicy < relayWrite, 'persisted checkpoint and per-file policy must precede patch_file Relay writes');
  assert.ok(fallbackWrite > writePolicy, 'new-file/CRLF update_file fallback must also remain behind the same server policy');
  assert.match(body, /taskRecord: checkpointRecord, manifest: taskManifest, paths: \[path\]/);
});


test('TASK-MANIFEST-07: failed manifest persistence has a stable rejection reason and terminalizes the attempt', async () => {
  const decl = worker.match(/^const CODE_TASK_ID_RE = .*;$/m)[0];
  const code = functionSource('codeTaskRecord', 'async function codeTaskCheckpointSnapshot(');
  const box = run(decl + '\n' + code, {
    codeTaskId: v => /^task-[a-z0-9-]{8,}$/i.test(String(v || '')) ? String(v) : '',
    codeTaskKey: (u,r,id) => 'task:'+u+':'+r+':'+id, codeRepoOk: () => true,
    codeTaskManifestNormalize: v => v && v.objective && Array.isArray(v.allowed_paths) && v.allowed_paths.length ? { version:1, objective:v.objective, base_ref:'main', allowed_paths:[...v.allowed_paths].sort(), expected_outputs:v.expected_outputs, exit_checks:v.exit_checks } : null,
    codeVerifyRef: () => 'main', codePathOk: () => true, codePathProtected: () => false,
    codeTaskId: v => /^task-[a-z0-9-]{8,}$/i.test(String(v || '')) ? String(v) : '',
    rand: () => 'test'
  });
  const values = new Map(), key = 'task:u:owner/repo:task-12345678';
  const existing = { task_id:'task-12345678', owner_user:'u', repo:'owner/repo', status:'running', stage:'ai_generating',
    task_manifest:{...manifest, objective:'旧任务范围'} };
  values.set(key, existing);
  const KV = { async get(k) { return values.get(k) || null; }, async put(k,v) { values.set(k, JSON.parse(v)); } };
  const diagnostic = {};
  const rejected = await box.codeTaskRecord({KV},'u','owner/repo','task-12345678',{task_manifest:manifest},diagnostic);
  assert.equal(rejected, null);
  assert.equal(diagnostic.reason, 'manifest_conflict');
  const terminal = await box.codeTaskRecord({KV},'u','owner/repo','task-12345678',{
    status:'failed', stage:'manifest_persist_failed', error_code:diagnostic.reason,
    event:{type:'task_manifest_persist_failed',reason:diagnostic.reason}
  });
  assert.equal(terminal.status,'failed');
  assert.equal(terminal.stage,'manifest_persist_failed');
  assert.equal(terminal.error_code,'manifest_conflict');
  assert.equal(terminal.task_manifest.objective,'旧任务范围');
});

test('TASK-MANIFEST-08: same task retry forks a new attempt after a failed attempt', () => {
  const start = worker.indexOf('async function codeChatEntry(');
  const end = worker.indexOf('\n// 前端带 stream:true', start);
  const body = worker.slice(start,end);
  assert.match(body, /priorStatus.*failed.*failure.*completed.*discarded.*cancelled/s);
  assert.match(body, /parentTaskId = taskId/);
  assert.match(body, /Number\(priorTask\.attempt\)/);
  assert.match(body, /attempt = Math\.min\(100000/);
  assert.match(body, /taskId = codeNewTaskId\(\)/);
  assert.match(body, /task_id_active_conflict/);
});

test('TASK-MANIFEST-10: every failed Code Mode attempt is persisted as terminal before returning', () => {
  const start = worker.indexOf('async function codeChatEntry(');
  const end = worker.indexOf('\n// 前端带 stream:true', start);
  const body = worker.slice(start, end);
  assert.match(body, /const result = await codeProject/);
  assert.match(body, /if \(!result \|\| result\.ok !== true\)/);
  assert.match(body, /status: "failed", stage: reason, error_code: reason/);
  assert.match(body, /type: "task_failed"/);
  assert.match(body, /task_id: codeTaskId\(result\.task_id\) \|\| taskId/);
});
test('TASK-MANIFEST-09: streaming Code Mode failure emits a failed terminal instead of task_done', () => {
  const start = worker.indexOf('if (codeForced || codeIn || codeKind) {');
  const end = worker.indexOf('// v94：口令', start);
  const body = worker.slice(start,end);
  assert.match(body, /task_id: apiTaskId/);
  assert.match(body, /if \(codeResult\.ok !== true\) apiFailureCode = String\(codeResult\.error_code/);
  assert.match(body, /emitTaskEvent\("task_failed"/);
  assert.ok(body.indexOf('emitTaskEvent("task_failed"') < body.indexOf('data: [DONE]'));
  const terminal = worker.slice(worker.indexOf('const terminalType = apiOutcome'), worker.indexOf('await writer.close()', worker.indexOf('const terminalType = apiOutcome')));
  assert.match(terminal, /apiOutcome === "completed".*task_done/s);
  assert.match(terminal, /task_failed/);
});


test('TASK-MANIFEST-11: exact unescaped live Workbench request builds a field-valid manifest', () => {
  const livePrompt = `执行一次真实 Workbench 端到端验收。

1. 创建本次任务唯一 task_id，并在 AI 修改文件、Workbench dispatch、Runner 执行、终端日志、Diff、SHA 校验和任务详情中保持同一个 task_id。
2. 在独立 code/* 任务分支中新增文件：
   docs/acceptance/task-sha-live-trial.md
   文件内容写明本次真实验收目标、task_id 和各阶段证据字段。
3. 使用正式 Workbench dispatch 流程执行仓库验证，不使用模拟日志或伪造 Runner 结果。
4. 终端必须展示真实 Runner 日志和执行结果。
5. 生成真实 Diff，核对 Diff HEAD SHA 与 Runner execution SHA 完全一致。
6. 展示任务详情恢复结果、分支、commit SHA、Diff base/head SHA、execution SHA、PR HEAD SHA。
7. 创建或进入待审批状态，最终停在 awaiting_approval。

禁止批准、禁止合并 PR、禁止部署、禁止自行清理本次任务证据。
任何 task_id 或 SHA 不一致，立即停止并报告具体断点。`;
  const decl = worker.match(/^const codePathOk = .*;$/m)[0];
  const helpers = functionSource('codeTaskManifestNormalize', 'function codeTaskMatches(');
  const box = run(decl + '\n' + helpers + '\nglobalThis.norm=codeTaskManifestNormalize; globalThis.resolve=codeTaskManifestResolvePaths; globalThis.build=codeTaskManifestBuild;', {
    codeVerifyRef: value => value === 'main' ? 'main' : '',
    codePathProtected: value => value === '.env'
  });
  const normalizedObjective = livePrompt.replace(/\s+/g, ' ').trim();
  assert.equal(livePrompt.length, 548, 'fixture preserves the exact original unescaped prompt including indentation and line breaks');
  assert.equal(normalizedObjective.length, 540, 'objective length uses the same whitespace-normalized JavaScript string as Manifest normalization');

  const mentioned = [...new Set(livePrompt.match(/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.[A-Za-z0-9_.-]+/g) || [])];
  assert.deepEqual(mentioned, ['docs/acceptance/task-sha-live-trial.md'], 'code/* branch notation must not be misclassified as a file target');
  const scope = box.resolve(livePrompt, []);
  assert.equal(scope.ok, true, scope.reply || 'new docs path should be accepted while absent from the repository tree');
  assert.deepEqual(Array.from(scope.allowed_paths), ['docs/acceptance/task-sha-live-trial.md']);
  assert.deepEqual(Array.from(scope.new_paths), ['docs/acceptance/task-sha-live-trial.md']);

  const result = box.build(livePrompt, 'main', scope.allowed_paths);
  assert.ok(result, 'exact complete live request must produce a valid manifest');
  assert.equal(result.version, 1, 'version field');
  assert.equal(typeof result.objective, 'string', 'objective field type');
  assert.equal(result.objective, normalizedObjective, 'objective field value');
  assert.equal(result.base_ref, 'main', 'base_ref field');
  assert.deepEqual(Array.from(result.allowed_paths), ['docs/acceptance/task-sha-live-trial.md'], 'allowed_paths field');
  assert.ok(result.expected_outputs.length > 0 && result.expected_outputs.every(item => typeof item === 'string' && item.trim()), 'expected_outputs field');
  assert.ok(result.exit_checks.length > 0 && result.exit_checks.every(item => typeof item === 'string' && item.trim()), 'exit_checks field');
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'task_id'), false, 'task_id is bound separately and is not a Manifest field');

  const validTaskId = 'task-8d51c3f4-4e19-4a27-8e12-3f4f9c9c2210';
  assert.match(validTaskId, /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/, 'task_id is validated separately');
  for (const [field, invalid] of [
    ['version', { ...result, version: 2 }],
    ['objective', { ...result, objective: '' }],
    ['base_ref', { ...result, base_ref: '' }],
    ['allowed_paths', { ...result, allowed_paths: [] }],
    ['expected_outputs', { ...result, expected_outputs: [] }],
    ['exit_checks', { ...result, exit_checks: [] }]
  ]) assert.equal(box.norm(invalid), null, field + ' must independently fail when invalid');
});
test('TASK-MANIFEST-12: Workbench and Code Mode reuse one persisted manifest for the same task_id', () => {
  const frontend = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'index.html'), 'utf8');
  const ensureStart = frontend.indexOf('async function ensureWorkbenchBranch()');
  const ensureEnd = frontend.indexOf('function workbenchLanguage(', ensureStart);
  assert.ok(ensureStart >= 0 && ensureEnd > ensureStart, 'Workbench branch helper exists');
  const ensure = frontend.slice(ensureStart, ensureEnd);
  assert.doesNotMatch(ensure, /allowed_paths:\s*\[FILE\]/, 'editor FILE must never define the task scope');
  assert.match(ensure, /const taskId = currentChatTaskId\(\)/);
  assert.match(ensure, /const objective = currentChatTaskObjective\(\)/);
  assert.match(ensure, /task_id: taskId/);
  assert.match(ensure, /task_objective: objective/);
  assert.doesNotMatch(ensure, /currentChatTaskId\(\)\s*\|\|\s*newTaskId/);

  const branchStart = worker.indexOf('async function codeWorkbenchBranchCreateUnlocked(');
  const branchEnd = worker.indexOf('async function codeWorkbenchBranchCreate(', branchStart);
  const branchCreate = worker.slice(branchStart, branchEnd);
  assert.match(branchCreate, /codeTaskManifestResolvePaths\(objective, tree\.files, \[\]\)/);
  assert.match(branchCreate, /codeTaskManifestBuild\(objective, base, allowedPaths\)/);
  assert.match(branchCreate, /task_manifest: taskManifest/);
  assert.match(branchCreate, /codeTaskRecord\(env, user, repo, taskId,/);

  const projectStart = worker.indexOf('async function codeProject(');
  const projectEnd = worker.indexOf('\nasync function codeChatEntry', projectStart);
  const project = worker.slice(projectStart, projectEnd);
  assert.match(project, /const lockedManifest = codeTaskManifestNormalize\(createdTaskRecord\.task_manifest\)/);
  assert.match(project, /const manifestObjective = lockedManifest \? lockedManifest\.objective : req/);
  assert.match(project, /const targets = lockedManifest \? \[\.\.\.lockedManifest\.allowed_paths\] : resolvedScope\.targets/);
  assert.match(project, /const taskManifest = lockedManifest \|\| codeTaskManifestBuild\(req, branch, Object\.keys\(files\)\.sort\(\)\)/);
  assert.match(project, /manifest_conflict/);
  assert.match(project, /codeTaskRecord\(env, user, scopeRepo, taskId, \{ execution_mode: "ai_code", task_manifest: taskManifest/);
  assert.match(project, /if \(lockedManifest && \(lockedManifest\.base_ref !== branch/);
  assert.match(project, /const targets = lockedManifest \? \[\.\.\.lockedManifest\.allowed_paths\] : resolvedScope\.targets/);
});
