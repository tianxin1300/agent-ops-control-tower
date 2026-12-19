
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "frontend/index.html"), "utf8");
const messageStyles = fs.readFileSync(path.join(root, "frontend/visual-system.css"), "utf8");
const composerStyles = fs.readFileSync(path.join(root, "frontend/studio-components.css"), "utf8");

test("restore the previous chat action row and remove emoji only from feedback/save", () => {
  for (const label of ['mk("📋 复制"', 'mk("🔊 朗读"', 'mk("🌐 翻译"', 'mk("🔁 重新生成"']) {
    assert.ok(html.includes(label), `missing restored historical action: ${label}`);
  }
  // 三个按钮分别使用对勾、叉号、书签 SVG；前两者共用 fbButtons 生成器。
  assert.ok(html.includes('"M2.5 8.2 6.1 11.5 13.5 4.5"'), "对：细线对勾");
  assert.ok(html.includes('"M3.5 3.5 12.5 12.5 M12.5 3.5 3.5 12.5"'), "错：细线叉号");
  assert.ok(html.includes('"M3.5 2.5h9v11l-4.5-3-4.5 3z"'), "存资料：细线书签");

  const fbGenerator = html.slice(html.indexOf("window.fbButtons ="), html.indexOf("window.kbSaveText ="));
  const kbGenerator = html.slice(html.indexOf("window.kbSaveBtn ="), html.indexOf("x.onclick = async () => {", html.indexOf("window.kbSaveBtn =")));
  for (const [name, source] of [["对/错", fbGenerator], ["存资料", kbGenerator]]) {
    assert.ok(source.includes('setProperty("color", "#fff", "important")'), `${name} 图标颜色应为白色`);
    assert.ok(source.includes('setAttribute("width", "14")'), `${name} 图标宽度应为 14px`);
    assert.ok(source.includes('setAttribute("height", "14")'), `${name} 图标高度应为 14px`);
    assert.ok(source.includes('setAttribute("stroke-width", "1.6")'), `${name} 图标线宽应为 1.6px`);
  }
  assert.ok(html.includes('const paint = () => { ok.className = "fb-btn"; bad.className = "fb-btn"; };'));
  assert.doesNotMatch(html, /mk\("👍 对"|mk\("👎 错"|textContent = "📚 存资料"/);
  assert.ok(html.includes('tg.textContent = "💾 导出"'));
  assert.ok(html.includes('speakBtn.textContent = "🔊 朗读"'));
  assert.ok(html.includes('btn.textContent = "🌐 翻译中…"'));
});

test("chat action row uses the pre-minimalist shared tools styling without a global override", () => {
  assert.match(messageStyles, /\.tools button\s*\{/);
  assert.doesNotMatch(messageStyles, /#msgs \.assistant \.tools button/);
  assert.doesNotMatch(messageStyles, /Minimalist assistant message action row/);
});

test("composer toolbar remains unchanged at its existing neutral dimensions", () => {
  assert.match(composerStyles, /\.composer-toolbar button,[\s\S]*?\.composer-toolbar select/);
  assert.match(composerStyles, /height: 30px !important/);
  assert.match(composerStyles, /border-radius: 9px !important/);
  assert.match(composerStyles, /background: #f3f4f6 !important/);
  assert.match(composerStyles, /#om-code-project\[hidden\]/);
  assert.match(composerStyles, /#intent-mode-switch > button\[aria-pressed="true"\]/);
  assert.match(html, /studio-components\.css\?v=[a-f0-9]{40}/);
});


test("iPad composer toolbar keeps Direct/Plan neutral and reflects the selected execution mode", () => {
  assert.ok(composerStyles.includes("#composer-toolbar.composer-toolbar {"));
  assert.ok(composerStyles.includes("overflow-x: auto !important;"));
  assert.ok(composerStyles.includes("background: var(--om-surface-2) !important;"));
  assert.ok(composerStyles.includes("background: var(--om-surface-3) !important;"));
  assert.ok(composerStyles.includes('button[aria-pressed="true"]'));
  assert.doesNotMatch(composerStyles, /#composer-toolbar #intent-mode-switch[\\s\\S]*?background: #000 !important/);
  assert.ok(html.includes("stores.SessionStore.setExecutionMode(btn.dataset.execMode)"));
  assert.ok(html.includes('btn.setAttribute("aria-pressed", btn.dataset.execMode === mode ? "true" : "false")'));
  assert.ok(composerStyles.includes("overflow-x: auto !important;"));
  assert.ok(composerStyles.includes("display: none !important;"));
});


test("Direct/Plan selected state uses theme surfaces and keeps the execution-mode handler", () => {
  assert.ok(composerStyles.includes("background: var(--om-surface-2) !important;"));
  assert.ok(composerStyles.includes("background: var(--om-surface-3) !important;"));
  assert.ok(composerStyles.includes("border: 1px solid var(--om-border-strong) !important;"));
  assert.doesNotMatch(composerStyles, /#composer-toolbar #intent-mode-switch[\\s\\S]*?background: #000 !important/);
  assert.ok(html.includes("stores.SessionStore.setExecutionMode(btn.dataset.execMode)"));
  assert.ok(html.includes('btn.setAttribute("aria-pressed", btn.dataset.execMode === mode ? "true" : "false")'));
});

test("iPad markdown preview can shrink within its flex layout and scroll", () => {
  assert.ok(html.includes(".art-md{flex:1;min-height:0;overflow:auto;"));
});
