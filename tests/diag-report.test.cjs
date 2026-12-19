'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('diagnostic report labels its single-file smoke test accurately', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'diag_v110.py'), 'utf8');
  assert.match(script, /聚焦冒烟测试（仅 tests\/code-mode-providers\.test\.cjs；不是完整 npm test）/);
  assert.match(script, /"tests\/code-mode-providers\.test\.cjs"/);
  assert.doesNotMatch(script, /sec\("npm test（node --test tests\/\*\.cjs）"\)/);
});
