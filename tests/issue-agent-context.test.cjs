'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const agent = fs.readFileSync(path.join(__dirname, '../.github/scripts/issue-agent.mjs'), 'utf8');

test('Issue Agent reads large source files through exact Git blob SHA', () => {
  assert.match(agent, /\/git\/blobs\//);
  assert.match(agent, /blob\.encoding !== "base64"/);
  assert.match(agent, /sha: String\(item\.sha/);
  assert.doesNotMatch(agent, /\/contents\/[" ]?\s*\+ encoded/);
});

test('Issue Agent makes explicitly named repository files mandatory evidence', () => {
  assert.match(agent, /const requiredEntries = snapshot\.entries\.filter\(entry => issueText\.includes\(entry\.path\)\)/);
  assert.match(agent, /requiredEntries\.map\(entry => entry\.path\)/);
  assert.match(agent, /const missingRequired = requiredEntries\.filter/);
  assert.match(agent, /不允许使用不完整上下文标记为完成/);
});

test('Issue Agent does not silently mark work complete when required context is unreadable', () => {
  const requiredCheck = agent.indexOf('const missingRequired = requiredEntries.filter');
  const completeLabel = agent.indexOf('await labels(issue.number, ["bot:done"]');
  assert.ok(requiredCheck >= 0 && completeLabel > requiredCheck);
  assert.match(agent.slice(requiredCheck, completeLabel), /throw new Error/);
});


test('Cron Issue Agent polls every 30 minutes on the default branch and keeps one-issue-per-run behavior', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/cron-issue-agent.yml'), 'utf8');
  assert.match(workflow, /schedule:\s*\n\s*- cron: ["']\*\/30 \* \* \* \*["']/);
  assert.match(workflow, /poll-and-process:\s*\n\s+if: \$\{\{ github\.event_name == 'workflow_dispatch' \|\| github\.event_name == 'schedule' \}\}/);
  assert.match(agent, /const issue = selectQueueIssue\(found\)/);
  assert.match(agent, /function selectQueueIssue\(found\)[\s\S]*?found\.find\(item => item && !item\.pull_request\)/);
  assert.doesNotMatch(agent, /for \(const issue of found\)/);
});
