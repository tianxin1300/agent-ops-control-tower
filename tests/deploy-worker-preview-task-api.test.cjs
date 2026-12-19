'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/deploy-worker-preview.yml'), 'utf8');

test('WORKER-PREVIEW-TASK-01: preview Worker receives only its authorized repository scope', () => {
  assert.ok(workflow.includes('CODE_REPOS = "$TARGET_REPOSITORY"'));
  assert.ok(workflow.includes('TARGET_REPOSITORY: ${{ inputs.repository }}'));
});

test('WORKER-PREVIEW-TASK-02: isolated preview KV seeds task and distinct user tokens before deployment', () => {
  const seed = workflow.indexOf('name: Seed isolated preview-only task API fixtures');
  const config = workflow.indexOf('name: Generate preview-only Wrangler configuration');
  assert.ok(seed >= 0 && config > seed, 'fixture seeding must happen before preview deployment');
  const section = workflow.slice(seed, config);
  assert.ok(section.includes("const taskId = 'task-' + crypto.randomUUID()"));
  assert.ok(section.includes('token:${goodToken}'));
  assert.ok(section.includes('token:${otherToken}'));
  assert.ok(section.includes('code:task:${user}:${repo.toLowerCase()}:${taskId}'));
  assert.ok(section.includes('steps.kv.outputs.namespace_id'));
  assert.ok(section.includes('::add-mask::'));
});

test('WORKER-PREVIEW-TASK-03: live preview verifies authorized, cross-user, unauthorized-repo and anonymous task lookups', () => {
  const verify = workflow.indexOf('name: Verify authenticated task API and ownership isolation');
  const ready = workflow.indexOf('name: Mark GitHub deployment ready', verify);
  assert.ok(verify >= 0 && ready > verify, 'task API checks must gate deployment-ready status');
  const section = workflow.slice(verify, ready);
  for (const [status, code] of [['VALID_STATUS', '200'], ['WRONG_USER_STATUS', '404'], ['WRONG_REPO_STATUS', '403'], ['ANONYMOUS_STATUS', '401']]) {
    assert.ok(section.includes('test "$' + status + '" = "' + code + '"'), status + ' must assert HTTP ' + code);
  }
  assert.ok(section.includes('/api/code/tasks'));
});

test('WORKER-PREVIEW-TASK-04: generated shell and GitHub environment values use real line boundaries', () => {
  const seed = workflow.slice(workflow.indexOf('name: Seed isolated preview-only task API fixtures'), workflow.indexOf('name: Generate preview-only Wrangler configuration'));
  const envLine = seed.split('\n').find(line => line.includes('fs.appendFileSync(process.env.GITHUB_ENV,'));
  assert.ok(envLine);
  assert.ok(envLine.includes(String.fromCharCode(92) + 'n'), 'GITHUB_ENV writer must append an actual newline escape');
  assert.ok(!envLine.includes(String.fromCharCode(92).repeat(2) + 'n'), 'GITHUB_ENV writer must not append a literal backslash-n');
  const verify = workflow.slice(workflow.indexOf('name: Verify authenticated task API and ownership isolation'), workflow.indexOf('name: Mark GitHub deployment ready'));
  const continuations = verify.split('\n').filter(line => /curl -sS|Authorization: Bearer|--data-urlencode/.test(line) && line.trimEnd().endsWith(String.fromCharCode(92)));
  assert.ok(continuations.length >= 10, 'curl argument lines must use single-shell backslash continuations');
  for (const line of continuations) assert.ok(!line.trimEnd().endsWith(String.fromCharCode(92).repeat(2)), 'double backslash must not break shell continuation');
});
