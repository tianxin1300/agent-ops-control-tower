'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const frontend = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');

test('TASK-LINEAGE-01: task_id is generated/validated before AI code execution', () => {
  const start = worker.indexOf('const CODE_TASK_ID_RE');
  const end = worker.indexOf('function codePendingView', start);
  assert.ok(start >= 0 && end > start, 'task id helpers exist');
  const sandbox = { crypto: { randomUUID: () => '12345678-1234-4234-9234-123456789abc' }, Date, rand: () => 'fallback' };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.__task = { codeTaskId, codeNewTaskId };', sandbox);
  assert.equal(sandbox.__task.codeTaskId('task-12345678-1234-4234-9234-123456789abc'), 'task-12345678-1234-4234-9234-123456789abc');
  assert.equal(sandbox.__task.codeTaskId('request-12345678'), '');
  assert.equal(sandbox.__task.codeNewTaskId(), 'task-12345678-1234-4234-9234-123456789abc');
  const entry = worker.slice(worker.indexOf('async function codeChatEntry'), worker.indexOf('// 前端带 stream:true'));
  assert.ok(entry.indexOf('const taskId = codeTaskId(o.task_id) || codeNewTaskId()') < entry.indexOf('const result = await codeProject('), 'task id exists before codeProject/model calls');
});

test('TASK-LINEAGE-02: AI pending, confirmation and commit history preserve one task_id', () => {
  assert.match(worker, /const pending = \{ id: pendingId, task_id: taskId,/);
  assert.match(worker, /task_id: pending\.task_id \|\| ""/);
  assert.match(worker, /task_id: pend\.task_id \|\| ""/);
  assert.match(worker, /task_id: codeTaskId\(p\.task_id\)/);
  assert.match(worker, /task_id 与待审核任务不匹配/);
});

test('TASK-LINEAGE-03: Workbench branch ownership is bound to task_id', () => {
  assert.match(worker, /const record = \{ task_id: taskId, project, repo, branch:/);
  assert.match(worker, /task_id 与当前临时分支不匹配，已拒绝保存/);
  assert.match(worker, /task_id 与当前临时分支不匹配，已拒绝审核操作/);
  assert.match(worker, /task_id 与当前临时分支不匹配，已拒绝合并/);
  assert.match(worker, /task_id: taskId, kind: "commit"/);
});

test('TASK-LINEAGE-04: verify/deploy/parallel runs and run index keep task_id distinct from request_id', () => {
  assert.match(worker, /kind: "verify", workflow: CODE_VERIFY_WORKFLOW/);
  assert.match(worker, /kind: "deploy", workflow: CODE_DEPLOY_WORKFLOW/);
  assert.match(worker, /request_id: requestId, task_id: taskId/);
  assert.ok(worker.includes('task_id: String(record.task_id || "")'), "run summary exposes task_id");
  assert.doesNotMatch(worker, /task_id: record\.task_id \|\| record\.request_id/);
});

test('TASK-LINEAGE-05: browser creates task_id before chat request and forwards it to Workbench mutations', () => {
  assert.match(frontend, /let chatTaskId = taskMessage\.task_id \|\| \(taskMessage\.task_id = newTaskId\(\)\)/);
  assert.match(frontend, /location_context: requestLocation, task_id: chatTaskId/);
  assert.match(frontend, /task_id: activeBranchRecord\.task_id \|\| ""/);
  const ensureStart = frontend.indexOf('async function ensureWorkbenchBranch()');
  const ensureEnd = frontend.indexOf('function workbenchLanguage(', ensureStart);
  const ensure = frontend.slice(ensureStart, ensureEnd);
  assert.match(ensure, /const taskId = currentChatTaskId\(\)/);
  assert.match(ensure, /task_id: taskId/);
  assert.match(ensure, /current\.active && String\(current\.task_id \|\| ""\) !== taskId/);
  assert.doesNotMatch(ensure, /currentChatTaskId\(\)\s*\|\|\s*newTaskId/);
  assert.match(ensure, /缺少原始 task_id 或任务指令/);
  assert.match(frontend, /function workbenchTaskId\(\)/);
  assert.match(frontend, /任务 ID · /);
});

test('TASK-LINEAGE-06: parallel parent and child runs retain the same task_id', () => {
  assert.match(worker, /const partial = \{ request_id: requestId, task_id: taskId, repo, ref, kind: "both"/);
  assert.match(worker, /const job = \{ request_id: requestId, task_id: taskId, repo, ref, kind: "both"/);
  assert.match(worker, /runs\.push\(\{ kind, task_id: taskId, workflow/);
  assert.match(worker, /task_id: String\(run\.task_id \|\| record\.task_id \|\| ""\), kind:/);
});

test('TASK-LINEAGE-07: preview and discard audit are bound to the Workbench task', () => {
  assert.match(worker, /task_id 与当前预览分支不匹配/);
  assert.match(worker, /task_id 与当前临时分支不匹配，已拒绝丢弃/);
  assert.match(worker, /id: auditId, task_id: record\.task_id \|\| "", kind: "workbench_discard"/);
  assert.match(frontend, /branch\/preview[\s\S]{0,180}task_id: activeBranchRecord\.task_id/);
  assert.match(frontend, /branch\/discard[\s\S]{0,180}task_id: activeBranchRecord\.task_id/);
});

test('TASK-LINEAGE-08: user messages own stable task ids and edits create a new task identity', () => {
  assert.ok(frontend.includes('role: "user", task_id: newTaskId()'), "new user messages get a fresh task_id");
  assert.ok(frontend.includes('parent_task_id: priorTask ? priorTask.task_id : ""'), "new messages retain parent_task_id independent of object field order");
  assert.match(frontend, /um\.task_id = newTaskId\(\)/);
  assert.match(frontend, /let chatTaskId = taskMessage\.task_id \|\| \(taskMessage\.task_id = newTaskId\(\)\)/);
  assert.match(frontend, /function currentChatTaskId\(\)/);
});

function loadIsolatedFunction(start, end, name, globals = {}) {
  const a = worker.indexOf(start), b = worker.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'function source markers exist: ' + start);
  const sandbox = {
    URL, Date, Math, JSON, Set, Map, Promise, AbortController, AbortSignal, console,
    crypto: require('node:crypto').webcrypto,
    codeTaskId: value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '',
    codeTaskMatches: (stored, supplied) => !String(stored || '').trim() || (/^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(stored)) && String(stored) === String(supplied)),
    codeNewTaskId: () => 'task-' + require('node:crypto').randomUUID(),
    ...globals
  };
  const sharedStart = worker.indexOf('function workbenchPolicyScopeResolve(');
  const sharedEnd = worker.indexOf('\nfunction codeTaskManifestAllowsPath', sharedStart);
  const prefix = start.includes('codeWorkflowContext') ? worker.slice(sharedStart, sharedEnd) + '\n' : '';
  vm.runInNewContext(prefix + worker.slice(a, b) + '\nglobalThis.__tested = ' + name + ';', sandbox);
  return sandbox.__tested;
}

test('TASK-LINEAGE-09: mismatched Workbench task cannot dispatch a preview', async () => {
  let dispatches = 0;
  const preview = loadIsolatedFunction(
    'async function codeWorkbenchBranchPreviewUnlocked(',
    'async function codeWorkbenchBranchPreview(',
    'codeWorkbenchBranchPreviewUnlocked',
    {
      codePushGuard: () => '',
      codePreviewConfig: () => ({ mode: 'pages' }),
      codeWorkbenchBranchCurrent: async () => ({ ok: true, active: true, task_id: 'task-expected', branch: 'code/task' }),
      codeGhApi: async () => { dispatches++; return { ok: true }; }
    }
  );
  const result = await preview({ KV: { put: async () => { dispatches++; } } }, 'owner', 'owner/repo', 'task-other');
  assert.equal(result.status, 409);
  assert.match(result.msg, /task_id/);
  assert.equal(dispatches, 0);
});

test('TASK-LINEAGE-10: workflow dispatch binds task_id to the authenticated project branch', async () => {
  const context = loadIsolatedFunction(
    'async function codeWorkflowContext(',
    'const codeTaskKey =',
    'codeWorkflowContext',
    {
      codeVerifyRepo: () => 'owner/default',
      codeVerifyRef: value => value || 'main',
      codeRepoOk: (_env, repo) => repo === 'owner/project',
      codeWorkbenchBranchKey: () => 'branch-key',
      codeNewTaskId: () => 'task-generated',
      codeTaskManifestNormalize: value => value && value.version === 1 ? value : null,
      codeWorkbenchPolicyEvaluate: ({ user, repo, ref, taskId, taskRecord }) => {
        const ok = !!taskRecord && taskRecord.owner_user === user && taskRecord.repo === repo &&
          taskRecord.task_id === taskId && taskRecord.checkpoint && taskRecord.checkpoint.branch === ref;
        return { ok, reason: ok ? '' : 'workbench_task_scope_incomplete', scope: { repo, ref, taskKey: taskId } };
      },
      codeTaskLoad: async (_env, user, repo, taskId) => taskRecord.owner_user === user && taskRecord.repo === repo && taskRecord.task_id === taskId ? taskRecord : null
    }
  );
  const record = { branch: 'code/feature', task_id: 'task-expected' };
  const taskRecord = {"owner_user":"user","repo":"owner/project","task_id":"task-expected","task_manifest":{"version":1,"objective":"test","base_ref":"main","allowed_paths":["worker.js"],"expected_outputs":["output"],"exit_checks":["pass"]},"checkpoint":{"version":1,"branch":"code/feature","base_ref":"main","base_sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","files":{"worker.js":{"base_blob_sha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}}};
  const env = { KV: { get: async () => record, put: async () => {} } };
  const mismatch = await context(env, 'user', { repo: 'owner/project', ref: 'code/feature', task_id: 'task-other-123' });
  assert.equal(mismatch.status, 409);
  assert.match(mismatch.msg, /task_id/);
  const matched = await context(env, 'user', { repo: 'owner/project', ref: 'code/feature', task_id: 'task-expected' });
  assert.equal(matched.ok, true);
  assert.equal(matched.task_id, 'task-expected');
  const denied = await context(env, 'user', { repo: 'owner/not-allowlisted', ref: 'code/feature', task_id: 'task-expected' });
  assert.equal(denied.ok, false);
});

test('TASK-LINEAGE-11: durable task lookup is isolated by authenticated user, authorized repo and task_id',async()=>{const load=loadIsolatedFunction('async function codeTaskLoad(','async function codeVerifyStart(','codeTaskLoad',{codeTaskKey:(user,repo,id)=>'task:'+user+':'+repo.toLowerCase()+':'+id,codeRepoOk:(_env,repo)=>repo==='owner/project'});const id='task-12345678-1234-4234-9234-123456789abc',row={owner_user:'user-a',repo:'owner/project',task_id:id,stage:'preview_pending'};const env={KV:{get:async key=>key==='task:user-a:owner/project:'+id?row:null}};assert.equal((await load(env,'user-a','owner/project',id)).stage,'preview_pending');assert.equal(await load(env,'user-b','owner/project',id),null);assert.equal(await load(env,'user-a','owner/other',id),null);assert.equal(await load(env,'user-a','owner/project','bad-id'),null);});
test('TASK-LINEAGE-12: task detail route authenticates and refreshes pending Pages preview into durable task history',()=>{const a=worker.indexOf('if (path === "/api/code/tasks" && request.method === "GET")'),b=worker.indexOf('if (path === "/api/code/history" && request.method === "GET")',a);assert.ok(a>=0&&b>a);const route=worker.slice(a,b);for(const token of ['userFromReq','codeRepoReadAccess','codeTaskLoad','codeWorkbenchPagesPreviewRefresh','codeTaskRecord','event: { type: previewStage'])assert.ok(route.includes(token),'task detail route must include '+token);});


test('TASK-LINEAGE-13: terminal retry persists a new attempt and dispatches with a fresh MCP request_id', async () => {
  const oldTaskId = 'task-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const newTaskId = 'task-12345678-1234-4234-9234-123456789abc';
  const oldRequestId = 'mcp-' + 'a'.repeat(48);
  const newRequestId = 'mcp-' + 'b'.repeat(48);
  const sha = 'c'.repeat(40);
  const repo = 'tianxin1300/openmanus-gateway';
  const tasks = new Map([[oldTaskId, { task_id: oldTaskId, status: 'failed', attempt: 1, mcp_request: {
    request_id: oldRequestId, attempt: 1, task_id: oldTaskId, repo, tool: 'dispatch_workflow',
    target_workflow: 'workbench-github-write.yml', target_ref: 'main', status: 'failed'
  } }]]);
  const dispatches = [];
  let attemptEvent = null;
  const validTaskId = value => /^task-[A-Za-z0-9][A-Za-z0-9._:-]{7,100}$/.test(String(value || '')) ? String(value) : '';
  const createTempBranch = loadIsolatedFunction(
    'async function codeCreateTempBranch(',
    '\nasync function codeDeleteBranch(',
    'codeCreateTempBranch',
    {
      codeTaskId: validTaskId,
      codeVerifyRef: value => value,
      codeTempBranch: () => 'code/retry-12345678',
      codeGitRefUrl: (_repo, ref) => 'https://github.test/' + ref,
      codeGhApi: async () => ({ ok: true, data: { object: { sha } } }),
      codeTaskManifestNormalize: value => value,
      codeTaskLoad: async (_env, _user, _repo, id) => tasks.get(id) || null,
      codeTaskRecord: async (_env, _user, _repo, id, patch) => {
        const row = { ...(tasks.get(id) || {}), ...patch, task_id: id };
        tasks.set(id, row);
        return row;
      },
      codeWorkbenchPolicyEvaluate: () => ({ ok: true }),
      codeMcpRequestId: async (_user, id) => id === newTaskId ? newRequestId : oldRequestId,
      codeMcpCall: async (_env, _user, _repo, id, _name, args, options) => {
        const saved = tasks.get(id);
        assert.equal(id, newTaskId, 'dispatch must bind to the new attempt task_id');
        assert.equal(saved.attempt, 2);
        assert.equal(saved.mcp_request.attempt, 2);
        assert.equal(saved.mcp_request.request_id, newRequestId, 'request_id must be durable before dispatch');
        assert.equal(options.requestId, newRequestId);
        assert.equal(saved.mcp_request.target_inputs.task_id, newTaskId, 'the persisted Relay inputs must bind the new attempt task_id');
        assert.equal(args.target_inputs.task_id, newTaskId, 'the actual Relay dispatch must carry the new attempt task_id');
        assert.equal(args.target_inputs.request_id, newRequestId);
        assert.notEqual(options.requestId, oldRequestId);
        dispatches.push({ task_id: id, request_id: options.requestId });
        return { ok: true, status: 200, request_id: options.requestId,
          text: JSON.stringify({ status: 'completed', conclusion: 'success', commit_sha: sha }) };
      }
    }
  );
  const entry = loadIsolatedFunction(
    'async function codeChatEntry(',
    '\n// 前端带 stream:true',
    'codeChatEntry',
    {
      codeTaskId: validTaskId,
      codeNewTaskId: () => newTaskId,
      codeRepoReadableList: async () => ({ ok: true, repos: [repo] }),
      codeShortcutKind: () => 'edit',
      CODE_EDIT_RE: /^edit\s+([^\s]+)/,
      CODE_TRIGGER_RE: /^edit\s+/,
      codeProjectRegistry: () => [{ names: ['app'], repo }],
      codeTaskLoad: async (_env, _user, _repo, id) => tasks.get(id) || null,
      codeProject: async (_env, user, proj, _req, _history, _ui, id, parentId, attempt, onTaskAttempt) => {
        tasks.set(id, { task_id: id, owner_user: user, repo: proj.repo, status: 'running', attempt, parent_task_id: parentId });
        if (typeof onTaskAttempt === 'function') {
          attemptEvent = { task_id: id, parent_task_id: parentId, attempt };
          await onTaskAttempt(attemptEvent);
        }
        const branchResult = await createTempBranch({ KV: {} }, proj.repo, 'app', 'main', {
          user, taskId: id,
          manifest: { version: 1, objective: 'retry dispatch', base_ref: 'main', allowed_paths: ['worker.js'], expected_outputs: ['dispatch'], exit_checks: ['success'] },
          checkpointFiles: { 'worker.js': { base_blob_sha: null } }
        });
        return { ...branchResult, task_id: id, reply: 'dispatch completed' };
      }
    }
  );
  const result = await entry({ KV: {} }, 'user', 'edit app retry the failed task', [], {
    forced: true, task_id: oldTaskId, project: 'app',
    onTaskAttempt: async event => { attemptEvent = event; }
  });
  assert.equal(result.ok, true);
  assert.equal(result.task_id, newTaskId);
  assert.equal(result.task_attempt, 2);
  assert.deepEqual(attemptEvent, { task_id: newTaskId, parent_task_id: oldTaskId, attempt: 2 });
  assert.deepEqual(dispatches, [{ task_id: newTaskId, request_id: newRequestId }]);
});
