'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash, webcrypto } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');

function previewHelpers() {
  const start = html.indexOf('function workbenchPreviewAssetUrl(value, baseHref, snapshot)');
  const end = html.indexOf('function updateWorkbenchPreviewSource()', start);
  assert.ok(start >= 0 && end > start);
  const context = { URL, Blob, TextEncoder, TextDecoder, crypto: webcrypto, btoa: value => Buffer.from(value, "binary").toString("base64") };
  vm.runInNewContext(html.slice(start, end) + '\nglobalThis.resolvePreviewAsset=workbenchPreviewAssetUrl;globalThis.verifiedPreviewAsset=workbenchPreviewVerifiedAsset;', context);
  return context;
}

test('Workbench preview snapshots one branch commit and receives its Git Blob SHA manifest', () => {
  const start = worker.indexOf('async function codeFileTree(');
  const end = worker.indexOf('const CODE_PROJECT_CONTEXT_PATH', start);
  assert.ok(start >= 0 && end > start);
  const source = worker.slice(start, end);
  assert.match(source, /commit_sha:\s*sha/);
  assert.match(source, /file_shas/);
  assert.match(source, /Object\.fromEntries/);
  assert.match(source, /truncated/);
});

test('Workbench preview has one renderer and checks the selected HTML against the actual Git Blob SHA', () => {
  assert.equal(html.split('async function renderPreview() {').length - 1, 1);
  assert.ok(html.includes('if (/\\.html?$/i.test(FILE))'));
  assert.match(html, /crypto\.subtle\.digest\("SHA-1"/);
  assert.match(html, /当前编辑 HTML 响应体的 Git Blob SHA 校验失败/);
});

test('Workbench editor preview rejects incomplete snapshots, floating refs, foreign repositories, and production URLs', () => {
  assert.match(html, /tree\.truncated/);
  const context = previewHelpers();
  const commitSha = 'a'.repeat(40);
  const blobSha = 'b'.repeat(40);
  const snapshot = { repo: 'tianxin1300/openmanus-gateway', commitSha, fileShas: { 'frontend/visual-system.css': blobSha } };
  const base = `https://raw.githubusercontent.com/${snapshot.repo}/${commitSha}/frontend/`;
  assert.equal(context.resolvePreviewAsset('/visual-system.css?v=' + blobSha, base, snapshot), base + 'visual-system.css?v=' + blobSha);
  assert.throws(() => context.resolvePreviewAsset('/visual-system.css?v=' + 'c'.repeat(40), base, snapshot), /预览资源版本不匹配/);
  assert.throws(() => context.resolvePreviewAsset('https://raw.githubusercontent.com/' + snapshot.repo + '/main/frontend/visual-system.css', base, snapshot), /只允许同一仓库/);
  assert.throws(() => context.resolvePreviewAsset('https://evil.example/a.css', base, snapshot), /只允许同一仓库/);
  assert.throws(() => context.resolvePreviewAsset('https://zhineng-et5.pages.dev/visual-system.css', base, snapshot), /预览禁止加载生产/);
});

test('verified assets use iframe-compatible data URLs rather than parent-origin Blob URLs', () => {
  assert.ok(html.includes('workbenchPreviewDataUrl(body, mime)'));
  assert.doesNotMatch(html, /URL\.createObjectURL\(new Blob\(\[body\]/);
  assert.match(html, /script-src 'unsafe-inline' data:/);
  assert.match(html, /style-src 'unsafe-inline' data:/);
});

test('Workbench iframe remains opaque, script-only sandboxed, and preview CSP denies network egress', () => {
  const iframe = html.match(/<iframe[^>]*id="wb-preview"[^>]*>/)?.[0] || '';
  assert.match(iframe, /sandbox="allow-scripts"/);
  assert.doesNotMatch(iframe, /allow-same-origin|allow-forms|allow-popups|allow-downloads/);
  const start = html.indexOf('async function srcdocOf(code)');
  const end = html.indexOf('function updateWorkbenchPreviewSource()', start);
  assert.ok(start >= 0 && end > start);
  const source = html.slice(start, end);
  assert.match(source, /__OM_WORKBENCH_PREVIEW__=true/);
  assert.match(source, /connect-src 'none'/);
  assert.match(source, /script-src 'unsafe-inline' data:/);
  assert.match(source, /style-src 'unsafe-inline' data:/);
  assert.match(source, /workbenchPreviewVerifiedAsset/);
  assert.doesNotMatch(source, /openmanus_token|Authorization/);
});

test('Workbench preview hashes actual response bytes and recursively verifies CSS imports, URLs, and static JS modules', async () => {
  const responses = new Map([
    ['frontend/main.css', '@import "./nested.css" screen;\n.hero{background:url("./image.svg")}'],
    ['frontend/nested.css', '@font-face{font-family:test;src:url("./font.woff2")}'],
    ['frontend/image.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>'],
    ['frontend/font.woff2', 'font-bytes'],
    ['frontend/main.js', 'import { value } from "./module.js"; window.result=value;'],
    ['frontend/module.js', 'export const value = 42;'],
    ['frontend/dynamic.js', 'import("./module.js");']
  ]);
  const sha = value => createHash('sha1').update(`blob ${Buffer.byteLength(value)}\0`).update(value).digest('hex');
  const fileShas = Object.fromEntries([...responses].map(([file, body]) => [file, sha(body)]));
  const fetched = [];
  const context = previewHelpers();
  context.fetch = async input => {
    const url = new URL(String(input));
    const file = url.pathname.split('/').slice(4).join('/');
    fetched.push(file);
    const body = responses.get(file);
    return body === undefined ? new Response('missing', { status: 404 }) : new Response(body, { status: 200 });
  };
  const snapshot = { repo: 'tianxin1300/openmanus-gateway', commitSha: 'a'.repeat(40), fileShas };
  const cssUrl = await context.verifiedPreviewAsset('./main.css', 'frontend/index.html', snapshot, { urls: new Map() });
  assert.ok(cssUrl.startsWith("data:text/css;base64,"));
  assert.deepEqual([...new Set(fetched)].sort(), ['frontend/font.woff2', 'frontend/image.svg', 'frontend/main.css', 'frontend/nested.css'].sort());
  const moduleUrl = await context.verifiedPreviewAsset('./main.js', 'frontend/index.html', snapshot, { urls: new Map() });
  assert.ok(moduleUrl.startsWith("data:text/javascript;base64,"));
  assert.ok(fetched.includes('frontend/module.js'));
  const wrongShaSnapshot = { ...snapshot, fileShas: { ...fileShas, 'frontend/main.css': 'c'.repeat(40) } };
  await assert.rejects(context.verifiedPreviewAsset('./main.css', 'frontend/index.html', wrongShaSnapshot, { urls: new Map() }), /Git Blob SHA 不匹配/);
  await assert.rejects(context.verifiedPreviewAsset('./dynamic.js', 'frontend/index.html', snapshot, { urls: new Map() }), /动态 JS import/);
});
