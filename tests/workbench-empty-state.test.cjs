const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "frontend/index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "frontend/aggregator-studio.css"), "utf8");
const visual = fs.readFileSync(path.join(root, "frontend/visual-system.css"), "utf8");

test("Workbench initialization keeps the UI available when repository authorization is unavailable", () => {
  const start = html.indexOf("async function openWb()");
  const end = html.indexOf("\nfunction closeWb()", start);
  assert.ok(start >= 0 && end > start);
  const source = html.slice(start, end);
  assert.match(source, /let projectError = null/);
  assert.match(source, /await initEditor\(\)/);
  assert.match(source, /mountWorkbenchChat\(\); setWorkbenchPanel\("chat"\)/);
  assert.match(source, /githubAppWorkbenchStatus && githubAppWorkbenchStatus\.connected/);
  assert.match(source, /GitHub 已连接；授权仓库列表已恢复/);
  assert.match(source, /GitHub 尚未连接；工作台仍可浏览/);
  assert.doesNotMatch(source, /仓库暂未连接；工作台仍可浏览/);
  assert.doesNotMatch(source, /开发台初始化失败：/);
});

test("Workbench file tree shows a deliberate empty state instead of a blank panel", () => {
  assert.match(html, /query \? "没有匹配文件" : "暂无文件"/);
  assert.match(html, /list\.textContent = "暂无文件"/);
  assert.match(css, /#wb-file-list:empty::before[\s\S]*content:"暂无文件"/);
});

test("Workbench preview shows a deliberate empty state when no source is loaded", () => {
  assert.match(html, /if \(!code\.trim\(\)\)[\s\S]*暂无预览/);
});

test("Workbench delivery error strips are hidden and status stays compact", () => {
  assert.match(css, /#wb-chain\s*\{\s*display:none!important;\s*\}/);
  assert.match(css, /#wb-state[\s\S]*max-width:none/);
  assert.match(visual, /#wb-bar #wb-branch,[\s\S]*#wb-bar #wb-github-state,[\s\S]*#wb-bar #wb-state/);
  assert.match(visual, /text-overflow:\s*clip\s*!important/);
});
