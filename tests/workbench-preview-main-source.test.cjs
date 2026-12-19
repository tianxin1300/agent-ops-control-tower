'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/deploy-branch-preview.yml'), 'utf8');

test('Workbench Pages preview always checks out latest main source, never the temporary code branch', () => {
  assert.match(workflow, /DEPLOY_REF: main/);
  assert.match(workflow, /name: Checkout latest main source[\s\S]*?ref: main/);
  assert.match(worker, /actions\/runs\?branch=main&event=workflow_dispatch/);
  assert.match(worker, /ref: "main", inputs: \{ request_id: requestId, ref: "main", preview_branch: codeTempPreviewBranch\(current\.branch\) \}/);
  assert.match(worker, /ref: "main", inputs: \{ request_id: previewRequestId, ref: "main", preview_branch: codeTempPreviewBranch\(pending\.branch\) \}/);
  assert.ok(worker.includes('function codeTempPreview(branch, repo) {'));
  assert.ok(worker.includes('return "https://zhineng-et5.pages.dev";'));
  assert.ok(worker.includes('candidate !== "https://zhineng-et5.pages.dev"'));
  const currentStart = worker.indexOf("async function codeWorkbenchBranchCurrent(");
  const currentEnd = worker.indexOf("async function codeWorkbenchBranchCreateUnlocked(", currentStart);
  const current = worker.slice(currentStart, currentEnd);
  assert.match(current, /record\.preview_status === "ready"[\s\S]*?record\.preview_url = sameOriginPreview/);
  assert.match(current, /record\.preview_status === "pending"[\s\S]*?codeWorkbenchPagesPreviewRefresh\(env, record\)/);
  assert.doesNotMatch(current, /!options\.readOnly && record\.preview_request_id/);
});


test('Workbench labels the main-only Pages check as production preview, not active-branch preview', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'index.html'), 'utf8');
  assert.match(html, /id="wb-branch-preview"[^>]*>生产预览/);
  assert.match(html, /检查 main 正式来源并打开生产站点；不代表活动分支部署/);
});
