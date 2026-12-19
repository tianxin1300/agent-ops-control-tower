'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
function sourceBetween(startToken, endToken) {
  const start = worker.indexOf(startToken), end = worker.indexOf(endToken, start);
  assert.ok(start >= 0 && end > start, 'expected Worker source boundary: ' + startToken);
  return worker.slice(start, end);
}

test('MPE-001: verified model-provider APIs use fixed official hosts and exact Coze/Dify targets', () => {
  const ipPolicy = sourceBetween('function rpIpv6Groups(', 'async function readPage(');
  const providerPolicy = sourceBetween('const MODEL_PROVIDER_HOSTS = new Set([', 'async function modelProviderFetch(');
  const sandbox = { URL, String, Number, Array, Set, RegExp, Object };
  vm.runInNewContext(ipPolicy + '\n' + providerPolicy + '\nglobalThis.validate = modelProviderUrl;', sandbox);
  const official = [
    ['https://api.groq.com/openai/v1/chat/completions', 'Groq'],
    ['https://generativelanguage.googleapis.com/v1beta/models', 'Gemini'],
    ['https://openrouter.ai/api/v1/chat/completions', 'OpenRouter'],
    ['https://integrate.api.nvidia.com/v1/chat/completions', 'NVIDIA'],
    ['https://open.bigmodel.cn/api/paas/v4/chat/completions', 'Zhipu'],
    ['https://ark.cn-beijing.volces.com/api/v3/chat/completions', 'Volcano'],
    ['https://api.coze.cn/v3/chat', 'Coze'],
    ['https://api.dify.ai/v1/chat-messages', 'Dify'],
    ['https://api.dify.ai/v1/info', 'Dify']
  ];
  for (const [url, provider] of official) assert.equal(sandbox.validate(url, provider), url);
  assert.throws(() => sandbox.validate('https://coze.example.net/v3/chat', 'Coze'), /未获允许/);
  assert.throws(() => sandbox.validate('https://api.coze.com/v3/chat', 'Coze'), /未获允许/);
  assert.throws(() => sandbox.validate('https://dify.example.net/v1/chat-messages', 'Dify'), /未获允许/);
  assert.throws(() => sandbox.validate('https://api.dify.ai/v2/chat-messages', 'Dify'), /未获允许/);
  assert.throws(() => sandbox.validate('https://api.dify.ai/v1/chat-messages?target=evil.example', 'Dify'), /未获允许/);
  assert.throws(() => sandbox.validate('https://tunnel.trycloudflare.com/api/tags', 'Kaggle'), /未获允许/);
});

test('MPE-002: configured Tgmeng and ShanghaiBus bases retain their separate compatibility policy', () => {
  const ipPolicy = sourceBetween('function rpIpv6Groups(', 'async function readPage(');
  const providerPolicy = sourceBetween('const MODEL_PROVIDER_HOSTS = new Set([', 'async function modelProviderFetch(');
  const sandbox = { URL, String, Number, Array, Set, RegExp, Object };
  vm.runInNewContext(ipPolicy + '\n' + providerPolicy + '\nglobalThis.validate = modelProviderUrl;', sandbox);
  assert.equal(sandbox.validate('https://gateway.tgmeng.example.net/v1/hot/search', 'Tgmeng'), 'https://gateway.tgmeng.example.net/v1/hot/search');
  assert.equal(sandbox.validate('https://bus-gateway.example.net/api', 'ShanghaiBus'), 'https://bus-gateway.example.net/api');
});

test('MPE-003: Exa is pinned to its official HTTPS search endpoint and rejects other paths/hosts', () => {
  const externalPolicy = sourceBetween('const FS_EXTERNAL_API_RULES = [', 'function fsExternalFetch(');
  const sandbox = { URL, String };
  vm.runInNewContext(externalPolicy + '\nglobalThis.validateExa = fsExternalUrl;', sandbox);
  assert.equal(sandbox.validateExa('https://api.exa.ai/search'), 'https://api.exa.ai/search');
  assert.throws(() => sandbox.validateExa('https://api.exa.ai/admin'), /blocked/);
  assert.throws(() => sandbox.validateExa('https://evil.example/search'), /blocked/);
  assert.throws(() => sandbox.validateExa('http://api.exa.ai/search'), /blocked/);
});

test('MPE-004: verified API endpoint inventory stays fixed and operator portals are not API egress targets', () => {
  for (const endpoint of [
    'https://api.groq.com/openai/v1/chat/completions',
    'https://generativelanguage.googleapis.com/v1beta/models/',
    'https://openrouter.ai/api/v1/chat/completions',
    'https://integrate.api.nvidia.com/v1/chat/completions',
    'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    'https://api.coze.cn',
    'https://api.dify.ai/v1',
    'https://api.exa.ai/search'
  ]) assert.ok(worker.includes(endpoint), 'missing verified API endpoint ' + endpoint);
  assert.match(worker, /TRAE Lite 入口为 https:\/\/lite\.trae\.cn/);
  assert.match(worker, /docs portal is https:\/\/docs\.exa\.ai/);
});
