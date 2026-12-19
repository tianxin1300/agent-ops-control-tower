const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const home = fs.readFileSync(path.join(__dirname, '../frontend/workspace-home.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../frontend/index.html'), 'utf8');

test('Agent Registry is not rendered into the main chat empty state', () => {
  assert.match(home, /function workspaceHomeHTML\(\)\s*\{\s*return '<div id="empty" class="workspace-home workspace-minimal-empty"><\/div>';/);
  const homeRenderer = home.match(/function workspaceHomeHTML\(\)\s*\{[\s\S]*?\n\}/)?.[0] || "";
  assert.doesNotMatch(homeRenderer, /workspace-agent-form|workspace-agent-dialog/);
});

test('Chat and Workbench entry points open the same Agent Registry dialog', () => {
  assert.match(html, /id="chat-agent-registry-open"/);
  assert.match(html, /<section id="wb-chat"[^>]*>[\s\S]*?id="wb-agent-registry-open"[^>]*>Agent 登记簿<\/button>/);
  assert.match(home, /id="workspace-agent-dialog"/);
  assert.match(home, /aria-labelledby="workspace-agent-dialog-title"/);
  assert.match(home, /querySelectorAll\("#wb-agent-registry-open, #chat-agent-registry-open"\)/);
  assert.match(home, /openButton\.addEventListener\("click"/);
});

test('Agent Registry events are scoped to its dialog and do not intercept chat or new-chat events', () => {
  assert.match(home, /dialog\.addEventListener\("click"/);
  assert.match(home, /dialog\.addEventListener\("submit"/);
  assert.match(home, /dialog\.contains\(target\)/);
  assert.doesNotMatch(home, /document\.addEventListener\(["']click/);
  assert.doesNotMatch(home, /document\.addEventListener\(["']submit/);
  assert.match(html, /id="new" class="om-new-chat"/);
  assert.match(html, /id="header-new" class="sec header-action"/);
  assert.match(html, /\$\("new"\)\.onclick = newChat;/);
  assert.match(html, /\$\("header-new"\)\.onclick = \(\) => newChat\(\);/);
});

test('Registry records remain explicitly unverified and non-dispatchable in the shared UI', () => {
  assert.match(home, /未验证 · 不可调度/);
  assert.match(home, /workspaceRegistryRequest\("POST", body\)/);
  assert.match(home, /workspaceRegistryRequest\("DELETE", \{ id: remove\.dataset\.agentRemove \}\)/);
  assert.match(home, /\/api\/agents\/registry/);
});

test('Registry initializer retries after the document load event and uses a cache-busted shared script URL', () => {
  assert.match(home, /window\.addEventListener\("load", workspaceInitAgentRegistry, \{ once: true \}\)/);
  assert.match(html, /workspace-home\.js\?v=[a-f0-9]{40}/);
});
