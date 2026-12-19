'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'verify-project.yml'), 'utf8');

function loadTargets() {
  const start = worker.indexOf('function codeVerifyFailureTargets(');
  const end = worker.indexOf('async function codeVerifyStatus(', start);
  assert.ok(start >= 0 && end > start, 'failure-target parser exists');
  const sandbox = {};
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.parse = codeVerifyFailureTargets;', sandbox);
  return sandbox.parse;
}

test('P2-VERIFY-TARGET-001: one failing TAP test resolves to its exact test file and name', () => {
  const parse = loadTargets();
  const result = parse([
    'not ok 2 - rejects invalid project context',
    '  ---',
    '  duration_ms: 2',
    "  location: '/home/runner/work/repo/repo/tests/code-project-overview.test.cjs:42:1'",
    '  failureType: testCodeFailure'
  ].join('\n'));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    files: ['tests/code-project-overview.test.cjs'],
    names: ['rejects invalid project context']
  });
});

test('P2-VERIFY-TARGET-002: multiple failing tests are grouped without losing distinct files or names', () => {
  const parse = loadTargets();
  const result = parse([
    'not ok 1 - first failure',
    "  location: '/home/runner/repo/tests/alpha.test.cjs:4:1'",
    'not ok 2 - second failure',
    "  location: '/home/runner/repo/tests/beta.test.cjs:8:1'"
  ].join('\n'));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    files: ['tests/alpha.test.cjs', 'tests/beta.test.cjs'],
    names: ['first failure', 'second failure']
  });
});

test('P2-VERIFY-TARGET-003: ambiguous, missing-location, unsafe-path and excessive failures fall back to full verification', () => {
  const parse = loadTargets();
  assert.equal(parse('not ok 1 - missing location'), null);
  assert.equal(parse("not ok 1 - unsafe\n  location: '/tmp/secret.test.cjs:1:1'"), null);
  const many = Array.from({ length: 11 }, (_, i) => 'not ok ' + (i + 1) + ' - fail ' + i + '\n  location: \'/repo/tests/a.test.cjs:1:1\'').join('\n');
  assert.equal(parse(many), null);
});

test('P2-VERIFY-TARGET-004: repair dispatch carries the exact targets and workflow runs them before full npm test/build', () => {
  const repairStart = worker.indexOf('async function codeAutoDebugRepair(');
  const repairEnd = worker.indexOf('async function codeAutoDebugTick(', repairStart);
  const repair = worker.slice(repairStart, repairEnd);
  assert.match(repair, /codeVerifyFailureTargets\(\(auto\.error_lines \|\| \[\]\)\.join/);
  assert.match(repair, /test_files: targets \? targets\.files\.join/);
  assert.match(repair, /test_names: targets \? targets\.names\.join/);
  assert.match(repair, /targeted_rerun: !!targets/);
  const targeted = workflow.indexOf('- name: Targeted test rerun');
  const full = workflow.indexOf('- name: npm test');
  const build = workflow.indexOf('- name: npm run build');
  assert.ok(targeted >= 0 && targeted < full && full < build);
  assert.match(workflow, /--test-name-pattern=/);
  assert.match(workflow, /Targeted rerun requires both test_files and test_names/);
  assert.match(workflow, /verify-targeted\.log/);
  assert.match(worker, /not ok \\d\+ -/);
  assert.match(worker, /test_files: targets \? targets\.files\.join/);
});
