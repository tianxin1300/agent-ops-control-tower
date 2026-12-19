'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');
const studio = fs.readFileSync(path.join(root, 'frontend/studio.js'), 'utf8');

test('Workbench srcdoc preview removes production login UI without CSS-based authorization bypass', () => {
  const start = html.indexOf('function srcdocOf(code)');
  const end = html.indexOf('function updateWorkbenchPreviewSource()', start);
  assert.ok(start >= 0 && end > start);
  const source = html.slice(start, end);
  assert.match(source, /__OM_WORKBENCH_PREVIEW__=true/);
  assert.match(source, /doc\.createElement\("script"\)/, 'preview bootstrap must execute before application scripts');
  assert.match(source, /doc\.querySelector\("#auth-mask"\)[\s\S]*?authMask\.remove\(\)/);
  assert.doesNotMatch(source, /#auth-mask\{display:none!important\}/);
  const iframe = html.match(/<iframe[^>]*id="wb-preview"[^>]*>/)?.[0] || '';
  assert.match(iframe, /sandbox=/);
  assert.doesNotMatch(iframe, /allow-same-origin/);
});

test('Workbench preview mode never reads the production Gateway base or sends authenticated API calls', () => {
  assert.match(html, /window\.__OM_WORKBENCH_PREVIEW__ !== true && window\.GatewayClient/);
  assert.match(html, /window\.__OM_WORKBENCH_PREVIEW__ === true\) return ""/);
  const authStart = html.indexOf('async function authFetch(url, options = {})');
  const authEnd = html.indexOf('\nasync function loadCloudHistory()', authStart);
  assert.ok(authStart >= 0 && authEnd > authStart);
  assert.match(html.slice(authStart, authEnd), /__OM_WORKBENCH_PREVIEW__[\s\S]*?new Response[\s\S]*?status: 503/);
});

test('removing the preview login overlay does not abort application initialization', () => {
  assert.ok(html.includes('const previewAuthForm = $("auth-form");'));
  assert.ok(html.includes('if (previewAuthForm) previewAuthForm.onsubmit'));
  assert.ok(html.includes('const previewAuthRegister = $("auth-register");'));
  assert.ok(html.includes('if (previewAuthRegister) previewAuthRegister.onclick'));
});

test('Workbench preview mode cannot show the unauthenticated login overlay', () => {
  const start = html.indexOf('function showAuth(message = "")');
  const end = html.indexOf('\nfunction hideAuth()', start);
  assert.ok(start >= 0 && end > start);
  assert.match(html.slice(start, end), /__OM_WORKBENCH_PREVIEW__[\s\S]*?return;/);
  assert.doesNotMatch(html.slice(start, end), /hideAuth\(\)/);
});

test('stale pending Pages preview URLs are normalized to the authenticated same-origin site', () => {
  const start = worker.indexOf('function codePendingView(p)');
  const end = worker.indexOf('\nconst codeBalanceWarn', start);
  assert.ok(start >= 0 && end > start);
  const source = worker.slice(start, end);
  assert.match(source, /p\.preview_mode === "pages" \? codeTempPreview\(p\.branch, p\.repo\) : ""/);
  assert.match(source, /preview_url: sameOriginPreview \|\| p\.preview_url \|\| ""/);
});

test('Build Studio labels the canonical preview accurately and does not expose a stale temporary alias', () => {
  assert.match(studio, /当前线上预览 · 共用登录/);
  assert.doesNotMatch(studio, /临时预览 · 当前分支/);
  assert.doesNotMatch(studio, /正式预览 · main/);
});

test('Workbench srcdoc pins relative assets to the selected Git commit and blocks production egress', () => {
  const start = html.indexOf('function srcdocOf(code)');
  const end = html.indexOf('function updateWorkbenchPreviewSource()', start);
  assert.ok(start >= 0 && end > start);
  const source = html.slice(start, end);
  assert.doesNotMatch(source, /base\.href\s*=/, 'preview must not allow unresolved relative URLs to escape the verified asset loader');
  assert.match(source, /workbenchPreviewVerifiedAsset/);
  assert.match(source, /Content-Security-Policy/);
  assert.match(source, /connect-src 'none'/);
  assert.match(source, /base-uri 'none'/);
  assert.match(source, /snapshot\.commitSha/);
  assert.match(source, /openmanus-gateway/);
  assert.match(source, /my-github-mcp/);
  assert.ok(source.includes("zhineng-et5"), "preview blocks production Pages host");
  assert.match(source, /preview_api_unavailable/);
  assert.match(source, /status:503/);
  assert.doesNotMatch(source, /allow-same-origin/);
  assert.match(html, /async function workbenchPreviewVerifiedAsset[\s\S]*?workbenchPreviewGitBlobSha[\s\S]*?snapshot\.commitSha/);
  assert.match(html, /credentials:\s*"omit"/);
});
