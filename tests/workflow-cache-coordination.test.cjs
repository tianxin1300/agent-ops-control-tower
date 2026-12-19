'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('diagnostic report labels its single-file smoke test accurately', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'diag_v110.py'), 'utf8');
  assert.match(script, /聚焦冒烟测试（仅 tests\/code-mode-providers\.test\.cjs；不是完整 npm test）/);
  assert.match(script, /"tests\/code-mode-providers\.test\.cjs"/);
  assert.doesNotMatch(script, /sec\("npm test（node --test tests\/\*\.cjs）"\)/);
});

test('layered validation runs L1/L2 independently and uses the local browser matrix without Wrangler', () => {
  const root = path.join(__dirname, '..');
  const testProject = fs.readFileSync(path.join(root, '.github/workflows/test-project.yml'), 'utf8');
  const branchPreview = fs.readFileSync(path.join(root, '.github/workflows/deploy-branch-preview.yml'), 'utf8');
  const codeAutoDebug = fs.readFileSync(path.join(root, '.github/workflows/code-auto-debug-cloudflare-e2e.yml'), 'utf8');
  const prepare = fs.readFileSync(path.join(root, '.github/workflows/installation-environment-prepare.yml'), 'utf8');
  const verifyProject = fs.readFileSync(path.join(root, '.github/workflows/verify-project.yml'), 'utf8');
  const diagReport = fs.readFileSync(path.join(root, '.github/workflows/diag-report.yml'), 'utf8');
  const cronAgent = fs.readFileSync(path.join(root, '.github/workflows/cron-issue-agent.yml'), 'utf8');
  const action = fs.readFileSync(path.join(root, '.github/actions/installation-cache/action.yml'), 'utf8');
  const wrangler = fs.readFileSync(path.join(root, 'wrangler.toml'), 'utf8');

  for (const [label, source] of [['test-project', testProject], ['branch-preview', branchPreview], ['code-auto-debug', codeAutoDebug]]) {
    assert.ok(source.includes('uses: ./.github/actions/installation-cache'), label + ' must restore prepared tools');
    assert.doesNotMatch(source, /npx --yes|playwright install(-deps)?|npm install/, label + ' must not install tools');
  }

  const fastJob = testProject.split('  fast-validation:')[1]?.split('  l3-e2e:')[0] || '';
  const l3Job = testProject.split('  l3-e2e:')[1]?.split('  l4-device-matrix:')[0] || '';
  const l4Job = testProject.split('  l4-device-matrix:')[1] || '';
  assert.ok(fastJob.includes('Build L1/L2 test plan from changed files'));
  assert.ok(fastJob.includes('Run planned L1/L2 tests without task-bound streaming'));
  const validationScript = fs.readFileSync(path.join(root, 'scripts/run-test-project-validation.sh'), 'utf8');
  assert.ok(validationScript.includes('run_tests "L1 unit tests"'));
  assert.ok(validationScript.includes('run_tests "L2 affected module integration tests"'));
  assert.ok(validationScript.includes('L1_STATUS=$?'));
  assert.ok(validationScript.includes('L2_STATUS=$?'));
  assert.ok(fastJob.includes('REUSED_PASS_EVIDENCE'));
  assert.ok(fastJob.includes('layered-validation-v1-${{ runner.os }}-${{ runner.arch }}-node22-${{ github.sha }}'));
  assert.doesNotMatch(fastJob, /npm run build|npm test/);
  assert.ok(l3Job.includes("needs.fast-validation.outputs.l3_required == 'true'"));
  assert.doesNotMatch(l3Job, /GLOBAL_INSTALLATION_FREEZE/);
  assert.ok(l3Job.includes('GitHub branch and pull-request lifecycle E2E'));
  assert.ok(l3Job.includes('Workbench PR creation and owner approval authorization GitHub API E2E'));
  assert.ok(l4Job.includes("needs.fast-validation.outputs.l4_required == 'true'"));
  assert.doesNotMatch(l4Job, /GLOBAL_INSTALLATION_FREEZE/);
  assert.ok(l4Job.includes('uses: ./.github/actions/installation-cache'));
  assert.ok(l4Job.includes('wrangler: false'), 'local browser matrix must not require Wrangler');
  assert.ok(l4Job.includes('playwright: true'));
  assert.ok(l4Job.includes('container_runtime: true'));
  assert.ok(l4Job.includes('steps.output-canary.outcome == \'success\''));
  assert.ok(l4Job.includes('DIAGNOSTICS_SKIPPED'));
  assert.ok(l4Job.includes('Record bounded L4 diagnostic status'));
  assert.ok(testProject.includes('authorize_l4'));
  assert.ok(testProject.includes("inputs.ref != ''"));
  assert.ok(testProject.includes("github.ref == format('refs/heads/{0}', inputs.ref)"));
  assert.doesNotMatch(fastJob, /Force L4 for explicitly authorized P0 dispatch/, 'manual L4 authorization must not override impact-based L4 selection');
  assert.ok(fastJob.includes('steps.plan.outputs.l4_required'));
  assert.ok(l4Job.includes('Start local Gateway and frontend server'));
  assert.ok(l4Job.includes('PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000'));
  assert.ok(l4Job.includes('Verify local application in Chromium before device E2E'));
  assert.doesNotMatch(l4Job, /wrangler pages deploy|Deploy isolated Cloudflare Pages PR preview|pages-preview-deploy\.log/);
  assert.ok(l4Job.includes('Playwright UI E2E · WebKit · iPad 9th generation'));
  assert.doesNotMatch(testProject, /^  push:/m);
  assert.doesNotMatch(testProject, /npm run build/);
  assert.doesNotMatch(testProject, /npm install|npx --yes|playwright install/);

  assert.doesNotMatch(verifyProject, /npm install|npx --yes|playwright install/);
  assert.match(verifyProject, /No package installation is required; tests use Node built-ins/);
  assert.doesNotMatch(diagReport, /^  push:/m);
  assert.match(diagReport, /workflow_run:/);
  assert.match(diagReport, /cancel-in-progress: true/);
  assert.doesNotMatch(cronAgent, /GLOBAL_INSTALLATION_FREEZE/);

  assert.match(action, /ENVIRONMENT_BLOCKED: prepared Wrangler cache is missing/);
  assert.match(action, /ENVIRONMENT_BLOCKED: prepared Playwright browser executable is missing/);
  assert.match(action, /container_runtime/);
  assert.match(action, /PLAYWRIGHT_BROWSERS_PATH/);
  assert.match(action, /ENVIRONMENT_BLOCKED: runner image lacks browser libraries/);
  assert.match(action, /minibrowser-wpe/);
  assert.match(action, /LD_LIBRARY_PATH=.*ldd/);
  assert.match(prepare, /prepare-l4-container/);
  assert.match(prepare, /container-v1/);
  assert.match(prepare, /playwright install chromium webkit/);
  assert.match(prepare, /L4_CONTAINER_ENVIRONMENT_PREPARED/);
  assert.match(prepare, /npm install --no-save/);
  assert.match(prepare, /if: steps\.browser-cache\.outputs\.cache-hit != 'true'/);
  assert.match(prepare, /if: steps\.node-cache\.outputs\.cache-hit != 'true'/);
  assert.ok(prepare.includes('-tooling-v2'), 'prepare cache key must invalidate stale tooling archives');
  assert.ok(prepare.includes('wrangler@4.169.1'), 'prepare must install the current Wrangler pin');
  assert.ok(prepare.includes('uses: actions/upload-artifact@v4'), 'prepare must publish the prepared tooling Artifact');
  assert.ok(prepare.includes('pr978-node-tooling-'), 'prepare Artifact must use the shared tooling name prefix');
  assert.equal(
    fs.existsSync(path.join(root, '.github/workflows/deploy-worker.yml')),
    false,
    'Worker production deployment is owned by Cloudflare Workers Builds, not a GitHub Actions Wrangler workflow'
  );
  assert.match(wrangler, /^name = "agent-ops-control-tower"$/m, 'main Worker deployment must target agent-ops-control-tower, not a temporary PR preview');
});
