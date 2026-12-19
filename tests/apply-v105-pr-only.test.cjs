const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/apply-v105.yml'), 'utf8');
const diagnostic = fs.readFileSync(path.join(root, 'diag_v110.py'), 'utf8');
const entrypoint = fs.readFileSync(path.join(root, 'apply_v106.py'), 'utf8');

test('apply-v105 is manual-only and refuses workflow definitions outside main', () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s*push:/m);
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /github\.ref != 'refs\/heads\/main'/);
});

test('apply-v105 publishes only an isolated proposal branch and opens a PR', () => {
  assert.match(workflow, /git switch -c "\$branch"/);
  assert.match(workflow, /git push --set-upstream origin "\$PROPOSAL_BRANCH"/);
  assert.match(workflow, /github\.rest\.pulls\.create/);
  assert.match(workflow, /controlled-workflow-dispatch-relay\.yml/);
  assert.match(workflow, /target_workflow: 'test-project\.yml'/);
  assert.match(workflow, /target_ref: branch/);
  assert.match(workflow, /No automatic merge or production deployment/);
  assert.doesNotMatch(workflow, /git push origin HEAD:main/);
  assert.doesNotMatch(workflow, /github\.rest\.pulls\.merge/);
});

test('diagnostic entrypoint cannot commit or push and does not run install-dependent builds', () => {
  assert.match(entrypoint, /diag_v110\.py/);
  assert.doesNotMatch(diagnostic, /git", "push/);
  assert.doesNotMatch(diagnostic, /git", "commit/);
  assert.doesNotMatch(diagnostic, /npm", "run", "build/);
  assert.match(diagnostic, /只生成 diag\/report\.txt/);
});
