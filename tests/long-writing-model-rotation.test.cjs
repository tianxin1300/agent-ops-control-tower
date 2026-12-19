'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const frontend = fs.readFileSync(path.join(root, 'frontend/index.html'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'worker.js'), 'utf8');

test('long-writing llmCall reads finish_reason and rotates in the requested provider order', () => {
  assert.match(frontend, /extra\.finish_reason = j\.meta\.finish_reason/);
  assert.match(frontend, /result\.finish_reason !== "length"/);
  const slots = frontend.match(/const slots = \[([\s\S]*?)\n  \];/);
  assert.ok(slots, 'long-writing provider slots exist');
  assert.deepEqual([...slots[1].matchAll(/provider: "([^"]+)", model: "([^"]+)"/g)].map(m => [m[1], m[2]]), [
    ['OpenRouter', 'z-ai/glm-5.3:free'],
    ['OpenRouter', 'meta/muse-ember-1.1:free'],
    ['OpenRouter', 'google/gemma-4-31b:free'],
    ['Groq', 'openai/gpt-oss-120b'],
    ['Groq', 'openai/gpt-oss-20b'],
    ['Gemini', 'gemini-3.8-flash'],
    ['Gemini', 'gemini-3.5-flash-lite'],
    ['英伟达', 'nvidia/nemotron-3-ultra-550b-a55b'],
    ['英伟达', 'NVIDIA-Nemotron-3.5-Super-VL-120B-A12B-NVFP4'],
    ['智谱', 'glm-5.4'],
    ['智谱', 'glm-4.7-flash']
  ]);
  assert.match(frontend, /writing_rotation: true, max_tokens: 4096/);
  assert.match(frontend, /CHAPTER_COMPLETE/);
});

test('long-writing requests keep task lineage and never fall back to Kaggle', () => {
  assert.match(frontend, /task_id: taskId, parent_task_id: parentTaskId, disable_kaggle_fallback: true/);
  assert.match(frontend, /task_id: h\.task_id, parent_task_id: h\.parent_task_id/);
  assert.match(worker, /const writingRotation = b\.writing_rotation === true/);
  assert.match(worker, /providerOnly: writingRotation, modelOnly: writingRotation/);
  assert.equal((worker.match(/kaggleStream\(/g) || []).length, 0, 'Kaggle streaming path is removed');
  const chatStart = worker.indexOf('const writingRotation = b.writing_rotation === true;');
  const chatEnd = worker.indexOf('if (!interrupted)', chatStart);
  assert.doesNotMatch(worker.slice(chatStart, chatEnd), /kaggleStream|AGG/);
});

test('long-writing model rotation gets one attempt per provider/model and exposes truncation metadata', () => {
  assert.match(worker, /noAutoContinue: options\.noAutoContinue === true/);
  assert.match(worker, /while \(!options\.noAutoContinue && text\.trim\(\).*r\.finish === "length"/);
  assert.match(worker, /finish_reason: r\.finish \|\| ""/);
  assert.match(worker, /finish_reason: freeFirst\.finish_reason \|\| ""/);
  assert.match(frontend, /finish_reason: extra\.finish_reason \|\| "", err: extra\.meta\?\.err \|\| ""/);
});

test('unfinished thesis sections are preserved and appended to one high_school_thesis.md artifact', () => {
  assert.match(frontend, /"high_school_thesis\.md"/);
  assert.match(frontend, /error\.partial = full\.trim\(\)/);
  assert.match(frontend, /h\.content \+= \(h\.content \? "\\n\\n" : ""\) \+ e\.partial/);
  assert.match(frontend, /artFence\(h\.file, "markdown", h\.content\)/);
  assert.match(frontend, /p\.status = "done"; p\.partial = false/);
});

test('Poe is not configured and neither Poe nor Kaggle can enter provider routing', () => {
  const rotation = worker.match(/const SRC_ORDER = \[([^\]]*)\]/);
  assert.ok(rotation, 'shared provider rotation exists');
  assert.doesNotMatch(rotation[1], /Poe|Kaggle/);
  assert.doesNotMatch(worker, /api\.poe\.com|poeModels\(env\)/);
  assert.doesNotMatch(worker, /kaggleStream\(|probe\("kaggle"/);
  assert.doesNotMatch(frontend, /data-model="Poe"/);
});

test('the diagnostic probe tests eight active providers serially and marks GitHub Models retired without a request', () => {
  const start = worker.indexOf('async function llmProbeReport(env, url, request) {');
  const end = worker.indexOf('// 热榜：只取缓存里的前 n 条', start);
  const probe = worker.slice(start, end);
  assert.match(probe, /const PROBE_SRCS = \["Groq", "Gemini", "OpenRouter", "NVIDIA", "Zhipu", "Coze", "Volcano", "Dify"\]/);
  assert.match(probe, /source: "GitHub Models", ok: false, status: "retired"/);
  assert.match(probe, /GitHub Models 已退役；未发起请求/);
  assert.match(probe, /url\.searchParams\.get\("meta"\) === "1"/);
  assert.doesNotMatch(probe, /models\.github\.ai|GH_PAT|POE_API_KEY|POE_KEYS|Kaggle|TOTER/);
  assert.match(probe, /for \(const name of PROBE_SRCS\)/);
  assert.doesNotMatch(probe, /Promise\.all/);
  assert.match(probe, /content: "你好"/);
  assert.match(probe, /error_raw/);
  assert.match(probe, /v\.split\(String\(key\)\)\.join\("\*\*\*"\)/);
});

test('Zhipu primary and free fallback are wired into chat, code, Feishu, and diagnostics', () => {
  assert.ok(worker.includes('const CODE_ZHIPU_MODELS = ["glm-5.4", "glm-4.7-flash"]'));
  assert.ok(worker.includes('models: ["glm-5.4", "glm-4.7-flash"]'));
  assert.ok(worker.includes('for (const model of ["glm-5.4", "glm-4.7-flash"])'));
  assert.ok(worker.includes('model: "glm-5.4"'));
  assert.ok(frontend.includes('provider: "智谱", model: "glm-5.4"'));
  assert.ok(frontend.includes('provider: "智谱", model: "glm-4.7-flash"'));
  assert.doesNotMatch(worker, /glm-4\.6v-flash/);
});

test('Gemini chat fallback tries gemini-3.5-flash-lite after gemini-3.8-flash is overloaded', async () => {
  const start = worker.indexOf('async function tryGemini(');
  const end = worker.indexOf('// v32：Claude 模型', start);
  assert.ok(start >= 0 && end > start, 'tryGemini implementation exists');
  const calls = [];
  const sandbox = {
    WORK_MODELS: { gemini: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'] },
    getGeminiModel: async () => ({ ver: 'v1beta', model: 'gemini-3.8-flash' }),
    toGemini: () => [{ role: 'user', parts: [{ text: '你好' }] }],
    T: ms => ({ timeout: ms }),
    modelProviderFetch: async url => {
      const model = url.match(/models\/([^:]+):generateContent/)[1];
      calls.push(model);
      if (model === 'gemini-3.8-flash') return { ok: false, status: 503 };
      return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Gemini fallback ok' }] }, finishReason: 'STOP' }] }) };
    }
  };
  vm.runInNewContext(worker.slice(start, end) + '\nglobalThis.testTryGemini = tryGemini;', sandbox);
  const result = await sandbox.testTryGemini([{ role: 'user', content: '你好' }], 'test-key', '', { details: true });
  assert.deepEqual(calls, ['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  assert.equal(result.text, 'Gemini fallback ok');
});

test('live provider probe rotates OpenRouter models, tries both Gemini text models, and streams Coze without saving history', () => {
  const start = worker.indexOf('async function llmProbeReport(env, url, request) {');
  const end = worker.indexOf('// 热榜：只取缓存里的前 n 条', start);
  const probe = worker.slice(start, end);
  assert.match(probe, /llmprobe-2026-12-15-provider-fallback-stream-zhipu-both-v3/);
  assert.match(probe, /const probeOpenRouter = async \(\) =>/);
  assert.match(probe, /const probeZhipu = async \(\) =>/);
  assert.ok(probe.includes('const models = ["glm-5.4", "glm-4.7-flash"]'));
  assert.match(probe, /name === \"Zhipu\"\) return await probeZhipu\(\)/);
  assert.match(probe, /for \(const model of models\)/);
  assert.match(probe, /models = WORK_MODELS\.gemini/);
  assert.match(probe, /stream: true, auto_save_history: false/);
  assert.match(probe, /conversation\.message\.delta/);
  assert.match(probe, /name === "OpenRouter"\) return await probeOpenRouter\(\)/);
  assert.match(probe, /r\.models_tried \? \{ models_tried: r\.models_tried \}/);
});
