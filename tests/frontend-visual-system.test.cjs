const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const visualCss = fs.readFileSync(path.join(root, 'frontend/visual-system.css'), 'utf8');
const studioComponentsCss = fs.readFileSync(path.join(root, 'frontend/studio-components.css'), 'utf8');
const studioBarCss = fs.readFileSync(path.join(root, 'frontend/aggregator-studio.css'), 'utf8');
const studioJs = fs.readFileSync(path.join(root, 'frontend/studio.js'), 'utf8');
const tasksJs = fs.readFileSync(path.join(root, 'frontend/tasks.js'), 'utf8');
const devrunJs = fs.readFileSync(path.join(root, 'frontend/devrun.js'), 'utf8');

test('frontend/index.html loads unified visual-system.css and studio-components.css after aggregator-studio.css', () => {
  const studioCssIdx = html.indexOf('/aggregator-studio.css?v=');
  const visualIdx = html.indexOf('/visual-system.css');
  const compIdx = html.indexOf('/studio-components.css');
  assert.ok(studioCssIdx !== -1, 'aggregator-studio.css link must exist');
  assert.ok(visualIdx > studioCssIdx, 'visual-system.css must cascade after aggregator-studio.css');
  assert.ok(compIdx > visualIdx, 'studio-components.css must load after visual-system.css');
  assert.equal(html.includes('id="wb-mobile-runlogs-final"'), false, 'conflicting final mobile style block must be removed');
  assert.equal(html.includes('#wb-bar #wb-close{position:fixed'), false, 'wb-close must not be position:fixed overlapping wb-reload');
  assert.equal(html.includes('#om-code-toggle { background: #2563eb'), false, 'stale blue code-toggle override must be removed');
});

test('frontend/studio.js, tasks.js and devrun.js do not inject conflicting light-green styles', () => {
  assert.equal(studioJs.includes('om-studio-css'), false, 'studio.js style block should live in studio-components.css');
  assert.equal(tasksJs.includes('#f1f7ee'), false, 'tasks.js should use --om-* tokens instead of green hex');
  assert.equal(devrunJs.includes('#f1f7ee'), false, 'devrun.js should use --om-* tokens instead of green hex');
  assert.ok(tasksJs.includes('var(--om-surface'), 'tasks.js panel must use --om-surface');
  assert.ok(devrunJs.includes('var(--om-surface'), 'devrun.js panel must use --om-surface');
});

test('frontend/aggregator-studio.css avoids forced light mode and duplicate dark media query while keeping layout rules', () => {
  assert.equal(studioBarCss.includes('color-scheme:light!important'), false, 'studio CSS must not force light color-scheme');
  assert.equal(/@media\s*\(prefers-color-scheme:\s*dark\)/.test(studioBarCss), false, 'dark mode rules should live centrally in visual-system.css');
  assert.match(studioBarCss, /grid-template-columns:\s*minmax\(270px,\s*30fr\) minmax\(390px,\s*40fr\) minmax\(300px,\s*30fr\)/);
  assert.match(studioBarCss, /#wb-main\[data-panel="chat"\] #wb-chat/);
  assert.match(studioBarCss, /#wb-studio-tabs button\[aria-pressed="true"\]/);
  assert.match(studioBarCss, /@media\s*\(max-width:\s*900px\)/);
});

test('visual-system.css defines global light/dark tokens matching Settings and unifies chat, sheets, header menus and workbench', () => {
  assert.match(visualCss, /color-scheme:\s*light dark/);
  assert.match(visualCss, /html, body \{[\s\S]*?color-scheme:\s*dark\s*!important/);
  assert.match(visualCss, /#wb \{[\s\S]*?color-scheme:\s*dark\s*!important/);
  assert.match(html, /--agg-canvas:#09090b!important/);
  assert.match(html, /--agg-ink:#f4f4f5!important/);
  assert.match(html, /--agg-user-bub:#27272a!important/);
  assert.match(html, /--agg-shadow:0 8px 28px rgba\(0,0,0,.4\)!important/);
  assert.match(studioComponentsCss, /#auth-mask \{ background:#09090b !important; \}/);
  assert.match(studioComponentsCss, /#auth-card \.auth-field[\s\S]*?background:#242428 !important/);
  assert.match(visualCss, /@media\s*\(prefers-color-scheme:\s*dark\)/);
  for (const token of ['--om-bg:', '--om-surface:', '--om-surface-2:', '--om-ink:', '--om-muted:', '--om-link:', '--om-warn-bg:', '--om-err-bg:', '--om-ok-bg:']) {
    assert.ok(visualCss.includes(token), 'Missing CSS token ' + token);
  }
  assert.match(visualCss, /#msgs \.assistant \.bub\s*\{[\s\S]*?background:\s*transparent\s*!important/);
  assert.match(visualCss, /#msgs \.user \.bub\s*\{[\s\S]*?background:\s*var\(--om-surface-2\)\s*!important/);
  assert.match(visualCss, /#box,\s*#box\.composer-box,\s*#comp-pill\s*\{[\s\S]*?background:\s*var\(--om-surface-2\)\s*!important/);
  assert.match(visualCss, /#attach-sheet,[\s\S]*?background:\s*var\(--om-surface\)\s*!important/);
  assert.match(visualCss, /#more-menu,[\s\S]*?#cx-menu\s*\{[\s\S]*?background:\s*var\(--om-surface\)\s*!important/);
  assert.match(visualCss, /#user-settings,\s*\.om-user-settings\s*\{[\s\S]*?color:\s*var\(--om-ink\)\s*!important/);
  assert.match(visualCss, /#wb-bar button\s*\{[\s\S]*?height:\s*32px\s*!important/);
  assert.match(visualCss, /#wb-bar #wb-close\s*\{[\s\S]*?position:\s*static\s*!important/);
  assert.match(visualCss, /\.om-chip\.om-on,[\s\S]*?background:\s*var\(--om-ok-bg\)\s*!important/);
});

test('studio-components.css preserves code diff, warning and link semantic accents and mobile responsive layout', () => {
  for (const selector of ['.om-diff', '.om-del', '.om-add', '.om-warn', '.om-preview-link', '#om-code-panel', '.om-chip.om-on']) {
    assert.ok(studioComponentsCss.includes(selector), 'Missing studio component selector ' + selector);
  }
  assert.match(studioComponentsCss, /@media\s*\(max-width:\s*640px\)[\s\S]*?\.om-layout\s*\{\s*flex-direction:\s*column/);
});


test('add-to-conversation sheet uses scoped modern styles without leaking into other components', () => {
  const start = visualCss.indexOf('/* 「添加到对话」内容区：只作用于此弹窗');
  const end = visualCss.indexOf('/* 设置面板内部细节 */', start);
  assert.ok(start !== -1 && end > start, 'the dedicated add-to-conversation style section must exist');
  const attachCss = visualCss.slice(start, end);
  assert.ok(attachCss.includes('#attach-sheet .media-tile'), 'media actions must be scoped to the attach sheet');
  assert.ok(attachCss.includes('#attach-sheet .sheet-list button'), 'menu rows must be scoped to the attach sheet');
  assert.ok(attachCss.includes('#attach-sheet .create-grid button'), 'creation actions must be scoped to the attach sheet');
  assert.ok(attachCss.includes('@media (max-width: 560px)') && attachCss.includes('#attach-sheet .create-grid {'), 'mobile layout must remain scoped');
  assert.equal(attachCss.split('\n').some(line => line.trim() === '.media-tile {'), false, 'no unscoped media-tile override');
  assert.equal(attachCss.split('\n').some(line => line.trim() === '.sheet-list button {'), false, 'no unscoped sheet-list override');
});
