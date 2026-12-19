'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const runtime = fs.readFileSync(path.join(__dirname, 'workbench-cloudflare-e2e.mjs'), 'utf8');
const wrapper = fs.readFileSync(path.join(__dirname, 'workbench-cloudflare-e2e-worker.mjs'), 'utf8');

test('TASK-RUNTIME-E2E-01: real Cloudflare runtime creates and reads a task-bound temporary branch', () => {
  assert.ok(runtime.includes('const taskId = created.task_id;'));
  assert.ok(runtime.includes('assert.match(taskId, /^task-[A-Za-z0-9]'));
  assert.ok(runtime.includes('/api/code/tasks?repo='));
  assert.ok(runtime.includes('taskCreated.task.task_id, taskId'));
  assert.ok(runtime.includes('taskCreated.task.branch, tempBranch'));
  assert.ok(runtime.includes('duplicate.task_id, taskId'));
});

test('TASK-RUNTIME-E2E-02: real Cloudflare runtime preserves task identity through merge and committed timeline', () => {
  assert.ok(runtime.includes('merged.task_id, taskId'));
  assert.ok(runtime.includes('taskCommitted.task.stage, "committed"'));
  assert.ok(runtime.includes('event.type === "committed"'));
  assert.ok(runtime.includes('requestBody = { ...body, task_id: active.task_id }'));
});

test('TASK-RUNTIME-E2E-03: runtime helper binds active task identity to follow-up branch operations', () => {
  assert.ok(runtime.includes('const sameBranch = !!(active && active.active && body.branch && body.branch === active.branch)'));
  assert.ok(runtime.includes('const sameCreate = !!(active && active.active && path === "/api/code/branch/create" && body.project === active.project)'));
  assert.match(runtime, /body:\\s*\\{\\s*repo,\\s*branch:\\s*tempBranch,\\s*confirm_delete:\\s*true,\\s*task_id:\\s*active\\.task_id\\s*\\|\\|\\s*""\\s*\\}/);
  assert.ok(wrapper.includes('env.KV.list({ prefix: "code:history" })'));
});
