'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const studio = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'studio.js'), 'utf8');

function loadProjectOverview() {
  const start = worker.indexOf('function codeProjectContextSafePath(');
  const end = worker.indexOf('async function codeUpdateFile(', start);
  assert.ok(start >= 0 && end > start, 'project overview helpers must exist');
  const sandbox = {
    CODE_PROJECT_CONTEXT_PATH: 'PROJECT_CONTEXT.md',
    codeRepoOk: (_env, repo) => repo === 'owner/app',
    codeRepoReadAccess: async (_env, user, repo) => user === 'owner' && repo === 'owner/app' ? { ok: true } : { ok: false, status: 403 },
    codePathOk: value => typeof value === 'string' && !!value && !value.startsWith('/') && !value.split('/').includes('..'),
    codePathProtected: value => /(^|\/)\.env(?:$|[.\/])/.test(String(value || ''))
  };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.__overview = codeProjectOverview;', sandbox);
  return sandbox.__overview;
}

test('P2-CONTEXT-001: project overview records the full safe tree, purpose, scripts and redacted documentation', async () => {
  const overview = loadProjectOverview();
  const docs = {
    'README.md': '# Demo\n\n这是项目用途说明。\n\nExample token: ghp_123456789012345678901234567890',
    'package.json': JSON.stringify({ name: 'demo-app', description: 'Demo app API_KEY=private-value', scripts: { test: 'node --test', build: 'node build.js' }, dependencies: { tiny: '1.0.0' } }),
    'docs/ARCHITECTURE.md': '# Architecture\n\nAPI_KEY=private-value'
  };
  const readCalls = [];
  const tree = {
    ok: true, truncated: false, totalFiles: 8,
    files: ['README.md', 'package.json', 'docs/ARCHITECTURE.md', 'src/index.js', '.env', 'secrets/token.txt', 'keys/deploy.pem', 'tests/app.test.js']
  };
  const result = await overview({ CODE_REPOS: 'owner/app' }, 'owner/app', 'feature/context', tree, async (_env, _repo, file, ref) => {
    readCalls.push({ file, ref });
    return { ok: true, exists: true, text: docs[file] || '' };
  }, 'owner');
  assert.equal(result.ok, true);
  assert.equal(result.path, 'PROJECT_CONTEXT.md');
  assert.equal(result.ref, 'feature/context');
  assert.equal(result.fileCount, 5);
  assert.equal(result.purpose, 'Demo app API_KEY=[REDACTED]');
  assert.match(result.content, /src\/index\.js/);
  assert.match(result.content, /tests\/app\.test\.js/);
  assert.match(result.content, /package scripts: build, test/);
  assert.match(result.content, /\[REDACTED\]/);
  assert.doesNotMatch(result.content, /ghp_123456789012345678901234567890|private-value|secrets\/token\.txt|keys\/deploy\.pem/);
  assert.deepEqual(readCalls.map(item => item.file), ['README.md', 'package.json', 'docs/ARCHITECTURE.md']);
  assert.ok(readCalls.every(item => item.ref === 'feature/context'));
});

test('P2-CONTEXT-002: incomplete or oversized project trees fail closed instead of giving Agent a partial overview', async () => {
  const overview = loadProjectOverview();
  const read = async () => { throw new Error('reader must not run for incomplete trees'); };
  const truncated = await overview({}, 'owner/app', 'main', { ok: true, truncated: true, files: ['README.md'] }, read, 'owner');
  assert.equal(truncated.ok, false);
  assert.match(truncated.msg, /文件树不完整/);
  const oversizedFiles = Array.from({ length: 1800 }, (_, index) => 'src/' + 'x'.repeat(28) + index + '.js');
  const oversized = await overview({}, 'owner/app', 'main', { ok: true, truncated: false, totalFiles: oversizedFiles.length, files: oversizedFiles }, read, 'owner');
  assert.equal(oversized.ok, false);
  assert.match(oversized.msg, /安全上下文上限/);
});

test('P2-CONTEXT-003: every code project task persists and injects PROJECT_CONTEXT.md before model edits', () => {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('async function codeConfirm(', start);
  const project = worker.slice(start, end);
  assert.match(project, /codeProjectOverview\(env, proj\.repo, branch, tree, codeGetFile, user\)/);
  assert.match(project, /env\.KV\.put\("code:project-context:"/);
  assert.match(project, /【项目全景文件：" \+ overview\.path \+ "】/);
  assert.match(project, /overview\.content/);
});

test('P2-AUTO-001: project tasks dispatch a real verification workflow before exposing approval', () => {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('async function codeConfirm(', start);
  const project = worker.slice(start, end);
  assert.ok(project.includes('const autoDebugEnabled = proj.repo === "tianxin1300/openmanus-gateway"'));
  assert.ok(project.indexOf('actions/workflows/" + CODE_VERIFY_WORKFLOW + "/dispatches') < project.indexOf('codePendingCreate(env, user, scopeRepo, pending)'));
  assert.match(project, /status: "verifying"/);
  assert.match(project, /max_attempts: 2/);
  assert.doesNotMatch(project, /actions\/workflows\/deploy-branch-preview\.yml\/dispatches/);
});

test('P2-AUTO-002: failed verification logs are redacted and sent to a bounded repair call', () => {
  assert.ok(worker.includes('codeVerifyErrorLines(log.text || log.msg'));
  assert.ok(worker.includes('await codeAutoDebugRepair(env, user, locked.pending)'));
  assert.ok(worker.includes('codeLLM(env, [{ role: "system", content: system }, { role: "user", content: userMessage }], 60000)'));
  assert.ok(worker.includes('codeApply(files, edits)'));
});

test('P2-AUTO-003: repairs are capped at two attempts and failure rolls back only the task branch', () => {
  assert.ok(worker.includes('Number(auto.attempts || 0) >= Number(auto.max_attempts || 2)'));
  assert.ok(worker.includes('codePendingDiscard(env, user, repo, rolling.pending, true)'));
  assert.ok(worker.includes('本次临时分支已回滚清理；原基线和用户已有改动未覆盖'));
});

test('P2-AUTO-004: approval is blocked until verification succeeds and preview dispatch follows success', () => {
  const confirmStart = worker.indexOf('async function codeConfirm(');
  const confirmEnd = worker.indexOf('async function codeChatEntry(', confirmStart);
  const confirm = worker.slice(confirmStart, confirmEnd);
  assert.ok(confirm.includes('["verifying", "repairing", "rolling_back"].includes(pending.status)'));
  const tickStart = worker.indexOf('async function codeAutoDebugTick(');
  const tickEnd = worker.indexOf('function codePendingView(', tickStart);
  const tick = worker.slice(tickStart, tickEnd);
  assert.ok(tick.indexOf('if (conclusion === "success")') < tick.indexOf('deploy-branch-preview.yml/dispatches'));
});

test('P2-AUTO-005: pending status exposes verification progress and the UI polls automatically', () => {
  assert.ok(worker.includes('"verifying", "repairing", "rolling_back"].includes(p.status'));
  assert.ok(worker.includes('const tick = await codeAutoDebugTick(env, user, repo, pend)'));
  assert.ok(studio.includes('autoDebugTimer = setTimeout(check, 2500)'));
  assert.ok(studio.includes('yesBtn.disabled = true; noBtn.disabled = true;'));
  assert.ok(studio.includes('j.auto_debug_result.message'));
});

test('P2-AUTO-006: non-gateway repositories are not sent to a workflow they do not own', () => {
  assert.ok(worker.includes('const autoDebugEnabled = proj.repo === "tianxin1300/openmanus-gateway"'));
  assert.ok(worker.includes('该仓库尚未配置自动测试/自动修复工作流'));
});

test('P2-AUTO-007: auto-repair only applies edits against files already changed by this task', () => {
  const start = worker.indexOf('async function codeAutoDebugRepair(');
  const end = worker.indexOf('async function codeAutoDebugTick(', start);
  const repair = worker.slice(start, end);
  assert.ok(repair.includes('const paths = [...new Set((pending.edits || []).map'));
  assert.ok(repair.includes('const applied = codeApply(files, edits)'));
  assert.ok(repair.includes('const changedPaths = [...new Set(applied.done.map'));
});


test('P2-AUTO-008: failed verification reads the request-matched structured Check Run, not the ZIP logs endpoint', () => {
  const start = worker.indexOf('async function codeAutoDebugTick(');
  const end = worker.indexOf('function codePendingView(', start);
  const tick = worker.slice(start, end);
  assert.ok(tick.includes('/check-runs?check_name='));
  assert.ok(tick.includes('String(item.external_id || "") === String(auto.request_id || "")'));
  assert.ok(tick.includes('diagnostic.output.summary'));
  assert.doesNotMatch(tick, /actions\/jobs\/.*\/logs/);
});

test('P2-AUTO-009: verification workflow captures and redacts command output into a failure Check Run', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'verify-project.yml'), 'utf8');
  assert.match(workflow, /checks: write/);
  assert.match(workflow, /tee \/tmp\/verify-test\.log/);
  assert.match(workflow, /Publish bounded failure diagnostics/);
  assert.match(workflow, /external_id: process\.env\.VERIFY_REQUEST_ID/);
  assert.match(workflow, /OpenManus verification diagnostics/);
  assert.match(workflow, /redact\(fs\.readFileSync/);
});


test('P2-AUTO-010: isolated Worker preview can use its own verified base branch while production defaults to main', () => {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('async function codeConfirm(', start);
  const project = worker.slice(start, end);
  assert.match(project, /const branch = String\(env\.CODE_BASE_BRANCH \|\| "main"\)/);
  assert.ok(project.includes('codeFileTree(env, proj.repo, branch, user)'));
  assert.ok(project.includes('codeProjectOverview(env, proj.repo, branch, tree, codeGetFile, user)'));
  assert.ok(project.includes('codeCreateTempBranch(env, proj.repo, proj.repo.split("/").pop(), branch, {'));
});

test('P2-AUTO-011: isolated real Worker E2E provisions and deletes CodeRunnerDO', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'code-auto-debug-cloudflare-e2e.yml'), 'utf8');
  const wrapper = fs.readFileSync(path.join(__dirname, 'code-auto-debug-e2e-wrapper.mjs'), 'utf8');
  assert.match(wrapper, /import worker, \{ CodeClaimDO, CodeRunnerDO \} from/);
  assert.match(wrapper, /export \{ CodeClaimDO, CodeRunnerDO \}/);
  assert.match(workflow, /name = "CODE_RUNNER"\s+class_name = "CodeRunnerDO"/);
  assert.match(workflow, /new_sqlite_classes = \["CodeClaimDO", "CodeRunnerDO", "E2EKV"\]/);
  assert.match(workflow, /deleted_classes = \["CodeClaimDO", "CodeRunnerDO", "E2EKV"\]/);
});

test('P2-AUTO-E2E-001: devrun bootstrap remains idempotent', () => {
  const devrun = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'devrun.js'), 'utf8');
  assert.match(devrun, /if\s*\(window\.__omDev\)\s*return;/);
});


test('P2-AUTO-012: exhausted auto-repair records rollback_failed when cleanup fails and persists rolled_back only after terminal task state', () => {
  const start = worker.indexOf('async function codeAutoDebugTick(');
  const end = worker.indexOf('function codePendingView(', start);
  const tick = worker.slice(start, end);
  assert.ok(tick.includes('status: "rollback_failed", stage: "rollback_lock_failed"'));
  assert.ok(tick.includes('status: rolledBack ? "rolled_back" : "rollback_failed"'));
  assert.ok(tick.includes('terminalSaved = !!terminal'));
  assert.ok(tick.includes('rollback_state_pending: !terminalSaved'));
  assert.ok(tick.includes('pending: rolledBack && terminalSaved ? null : rolling.pending'));
  assert.ok(tick.includes('status: "rollback_failed",\n        auto_debug: { ...auto, status: "rollback_failed"'));
  const pendingViewStart = worker.indexOf('function codePendingView(');
  const pendingViewEnd = worker.indexOf('const codeBalanceWarn', pendingViewStart);
  const pendingView = worker.slice(pendingViewStart, pendingViewEnd);
  assert.ok(pendingView.includes('"rollback_failed"'));
});



test('P2-TEST-CLOSURE-001: verification diagnostics publish the failing TAP test and redact secrets in a bounded Check Run', async () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'verify-project.yml'), 'utf8');
  const stepStart = workflow.indexOf('- name: Publish bounded failure diagnostics');
  const scriptMarker = workflow.indexOf('script: |', stepStart);
  const scriptStart = workflow.indexOf('\n', scriptMarker) + 1;
  const scriptEnd = workflow.indexOf('\n      - name: Write verification summary', scriptStart);
  assert.ok(stepStart >= 0 && scriptMarker > stepStart && scriptEnd > scriptStart, 'diagnostic script block must exist');
  const script = workflow.slice(scriptStart, scriptEnd)
    .split(/\r?\n/)
    .map(line => line.startsWith('            ') ? line.slice(12) : line)
    .join('\n');
  const commandLogs = {
    '/tmp/verify-install.log': '',
    '/tmp/verify-test.log': [
      'TAP version 13',
      'ok 1 - existing test passes',
      'not ok 2 - P2-AUTO-RUNTIME-004: named failing test',
      '  location: tests/example.test.cjs:42:1',
      '  error: Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456',
      '  expected: 2',
      '  actual: 3'
    ].join('\n'),
    '/tmp/verify-build.log': ''
  };
  const created = [];
  await vm.runInNewContext('(async () => {\n' + script + '\n})()', {
    require: name => {
      assert.equal(name, 'node:fs');
      return {
        existsSync: file => Object.prototype.hasOwnProperty.call(commandLogs, file),
        readFileSync: file => commandLogs[file] || ''
      };
    },
    process: { env: { VERIFY_REQUEST_ID: 'verify-req-001', VERIFY_REF: 'code/test-branch' } },
    github: { rest: { checks: { create: async payload => { created.push(payload); return { data: { id: 1 } }; } } } },
    context: { repo: { owner: 'tianxin1300', repo: 'openmanus-gateway' }, sha: 'a'.repeat(40) },
    core: { info: () => {} }
  });
  assert.equal(created.length, 1);
  assert.equal(created[0].name, 'OpenManus verification diagnostics');
  assert.equal(created[0].external_id, 'verify-req-001');
  assert.equal(created[0].conclusion, 'failure');
  assert.match(created[0].output.summary, /not ok 2 - P2-AUTO-RUNTIME-004: named failing test/);
  assert.match(created[0].output.summary, /tests\/example\.test\.cjs:42:1/);
  assert.match(created[0].output.summary, /Bearer \[REDACTED\]/);
  assert.doesNotMatch(created[0].output.summary, /abcdefghijklmnopqrstuvwxyz123456/);
  assert.ok(created[0].output.summary.length <= 50000);
});

test('P2-STRUCTURED-002: code tasks reject the entire edit set when any block remains unmatched after bounded retries', () => {
  const start = worker.indexOf('async function codeProject(');
  const end = worker.indexOf('async function codeConfirm(', start);
  const project = worker.slice(start, end);
  assert.ok(project.includes('codeEditProposalNormalize(r.text)'));
  assert.match(project, /if \(res\.errs\.length\) return \{ ok: false, task_id: taskId, partial: false/);
  assert.ok(project.indexOf('if (res.errs.length) return') < project.indexOf('codeCreateTempBranch('));
  const repairStart = worker.indexOf('async function codeAutoDebugRepair(');
  const repairEnd = worker.indexOf('async function codeAutoDebugTick(', repairStart);
  assert.ok(worker.slice(repairStart, repairEnd).includes('codeEditProposalNormalize(response.text)'));
});
