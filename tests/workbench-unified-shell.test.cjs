const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("chat and Workbench expose the same Agent registry dialog", () => {
  const html = read("frontend/index.html");
  const home = read("frontend/workspace-home.js");
  assert.match(html, /id="chat-agent-registry-open"/);
  assert.match(html, /id="wb-agent-registry-open"/);
  assert.match(home, /querySelectorAll\("#wb-agent-registry-open, #chat-agent-registry-open"\)/);
  assert.match(home, /\/api\/agents\/registry/);
  assert.match(home, /未验证 · 不可调度/);
});

test("developer API calls use the chat authentication entry point", () => {
  const studio = read("frontend/studio.js");
  const devrun = read("frontend/devrun.js");
  const tasks = read("frontend/tasks.js");
  assert.match(studio, /typeof authFetch === "function"\) return authFetch\(gw\(\) \+ path/);
  for (const source of [devrun, tasks]) {
    assert.match(source, /typeof authFetch === "function"\) return authFetch\(gw\(\) \+ path/);
    assert.doesNotMatch(source, /ls\("openmanus_token"\)/);
  }
  assert.doesNotMatch(studio, /ls\("openmanus_token"\)/);
});

test("concurrent unauthorized responses do not reopen the chat login overlay", () => {
  const html = read("frontend/index.html");
  assert.match(html, /function logout\(message = ""\) \{[^}]*alreadyVisible[^}]*return;/s);
  assert.match(html, /const wasHidden = mask\.classList\.contains\("hidden"\)/);
});

test("chat history and code history remain separate APIs", () => {
  const html = read("frontend/index.html");
  const studio = read("frontend/studio.js");
  assert.match(html, /\/api\/history/);
  assert.match(studio, /\/api\/code\/history\?repo=/);
  assert.match(html, /\/v1\/chat\/completions/);
});

test("pending changes expose one canonical same-origin preview instead of stale branch aliases", () => {
  const studio = read("frontend/studio.js");
  const worker = read("worker.js");
  assert.match(studio, /当前线上预览 · 共用登录/);
  assert.doesNotMatch(studio, /临时预览 · 当前分支/);
  assert.doesNotMatch(studio, /正式预览 · main/);
  assert.match(worker, /p\.preview_mode === "pages" \? codeTempPreview\(p\.branch, p\.repo\) : ""/);
  assert.match(worker, /preview_url: sameOriginPreview \|\| p\.preview_url \|\| ""/);
});

test("shared interface styles are forced to black, white and gray regardless of device theme", () => {
  const css = read("frontend/studio-components.css");
  assert.match(css, /color-scheme: dark !important/);
  assert.match(css, /#composer-toolbar button, #composer-toolbar select/);
  assert.match(css, /#om-dev-panel/);
  assert.match(css, /#om-task-panel/);
  assert.match(css, /#workspace-agent-dialog/);
});
