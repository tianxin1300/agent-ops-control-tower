'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const githubApp = fs.readFileSync(path.join(__dirname, '..', 'github-app.js'), 'utf8');
function between(startToken, endToken) {
  const start = worker.indexOf(startToken), end = worker.indexOf(endToken, start);
  assert.ok(start >= 0 && end > start, 'expected Worker source boundary: ' + startToken);
  return worker.slice(start, end);
}

test('CEGRESS-001: credential-bearing provider, maps, connectors and task-monitor requests cannot follow redirects', () => {
  const checks = [
    ['model provider transport', between('async function modelProviderFetch(', '\nasync function getGroqModel(')],
    ['Amap REST key', between('function cAmapKit(env)', '\nasync function md5Hex(')],
    ['Tencent signed map URL', between('function cTencentKit(env)', '\nasync function cMapKit(env)')],
    ['Baidu MCP key query', between('async function bdMcpSession(ak)', '\nasync function bdMcpSearch(')],
    ['Baidu diagnostics key query', between('async function baiduDiag(env', '\n// v60：百度')],
    ['static map API keys', between('async function placeStaticMap(', '\n// ---------- v65')],
    ['walking route Amap key', between('async function walkRealOne(', '\nasync function walkRealAll(')],
    ['Amap bus route key', between('async function amapLineFind(', '\nasync function placeLine(')],
    ['Amap bus-line key', between('async function amapBusLines(', '\nfunction pickLineTimes(')],
    ['Amap traffic key', between('async function exTraffic(', '\nasync function exNearby(')],
    ['Shanghai bus token', between('async function placeBusRealtime(', '\nasync function agTodoLoad(')],
    ['TGMENG hot-list key', between('async function refreshHotList(', '\n// ===== v87')],
    ['TGMENG API key', between('async function tangPost(', '\n// ---- 糖果指数')],
    ['Dify application key', between('async function difyChat0(', '\nasync function')],
    ['Coze bot token', between('const probeCoze = async', '\n  const probeSource = async')],
    ['Figma token', between('if (path === "/api/connectors/figma/execute"', '\n    // Screenshot proxy')],
    ['GitHub App connector authorization', between('async function cGithub(', '\nasync function cArxiv')],
    ['Worker Actions monitor PAT', between('const listed = await fetch(base + "/actions/workflows/"', '\n      } catch (error)')]
  ];
  for (const [name, source] of checks) {
    if (name === 'Coze bot token') {
      assert.match(source, /modelProviderFetch\(/, 'Coze must use the shared provider transport, which enforces redirect:error');
    } else {
      if (name === 'GitHub App connector authorization') {
        assert.match(source, /githubAppAccess\(env, x && x\.user\)/, "GitHub connector must use the current user's Installation");
        assert.doesNotMatch(source, /GH_PAT|fetch\(/, 'GitHub connector must not use a PAT or direct unauthenticated search');
      } else assert.match(source, /redirect:\s*"error"/, name + ' must reject redirects');
    }
  }
  assert.match(between('async function modelProviderFetch(', '\nasync function getGroqModel('), /redirect:\s*"error"/, 'shared provider transport must reject redirects');
  const appRequest = githubApp.slice(githubApp.indexOf('async function githubRequest('), githubApp.indexOf('\nasync function appJwt', githubApp.indexOf('async function githubRequest(')));
  assert.match(appRequest, /redirect:\s*"error"/, 'GitHub App token and repository requests must reject redirects');
  assert.match(worker, /codeGhHeaders\(access\.token\)/, 'Workbench API calls must use Installation Tokens');
  assert.match(worker, /TrustedClientToken=.*redirect:\s*"error"/s, 'Bing speech token requests must reject redirects');
});

test('CEGRESS-002: configured provider bases are validated against fixed official Coze/Dify origins and paths', () => {
  assert.match(worker, /configuredProvider = \["Tgmeng", "ShanghaiBus", "GitHubModels"\]/);
  assert.match(worker, /LOCKED_PROVIDER_ENDPOINTS = Object\.freeze/);
  assert.match(worker, /Coze: Object\.freeze\(\{ origin: "https:\/\/api\.coze\.cn", paths: new Set\(\["\/v3\/chat"\]\) \}\)/);
  assert.match(worker, /Dify: Object\.freeze\(\{ origin: "https:\/\/api\.dify\.ai", paths: new Set\(\["\/v1\/chat-messages", "\/v1\/info"\]\) \}\)/);
  assert.match(worker, /modelProviderUrl\(tangBase\(env\) \+ "\/v1\/hot\/search", "Tgmeng"\)/);
  assert.match(worker, /modelProviderUrl\(String\(env\.SH_BUS_URL \|\| SH_BUS_DEFAULT_URL\), "ShanghaiBus"\)/);
  assert.doesNotMatch(worker, /modelProviderUrl\(AGG \+ "\/api\/tags", "Kaggle"\)/);
  assert.match(worker, /modelProviderUrl\(base \+ "\/chat-messages", "Dify"\)/);
});
