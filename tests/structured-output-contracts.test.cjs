'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const worker = fs.readFileSync(path.join(__dirname, '..', 'worker.js'), 'utf8');
const start = worker.indexOf('function codeVerificationResultNormalize(');
const end = worker.indexOf('function codeTaskManifestAllowsPath(', start);
assert.ok(start >= 0 && end > start, 'structured contract helpers exist');
const source = worker.slice(start, end) + [
  'globalThis.verification = codeVerificationResultNormalize;',
  'globalThis.delivery = codeDeliveryEvidenceNormalize;',
  'globalThis.toolCall = agToolCallNormalize;',
  'globalThis.toolCalls = agToolCallsNormalize;',
  'globalThis.toolDefinitions = agToolDefinitionsNormalize;',
  'globalThis.toolChoice = agToolChoiceNormalize;'
].join('\n');
const box = {
  Date, Set, JSON, Object, Array, String, Number, RegExp,
  codeTaskId: value => /^task-[a-z0-9-]{8,}$/i.test(String(value || '')) ? String(value) : ''
};
vm.runInNewContext(source, box);

test('P2-STRUCTURED-VERIFICATION-01: verification result has a bounded, versioned schema', () => {
  const valid = {
    version: 1, run_id: '123456789', workflow: 'verify-project.yml', ref: 'fix/branch',
    head_sha: 'a'.repeat(40), status: 'completed', conclusion: 'success',
    run_url: 'https://github.com/owner/repo/actions/runs/123456789',
    updated_at: '2026-12-03T00:00:00.000Z',
    jobs: [{ id: '987', name: 'Execute tests', status: 'completed', conclusion: 'success' }]
  };
  const result = box.verification(valid);
  assert.equal(result.version, 1);
  assert.equal(result.run_id, valid.run_id);
  assert.equal(result.jobs[0].name, 'Execute tests');
  assert.equal(box.verification({ ...valid, conclusion: 'maybe' }), null);
  assert.equal(box.verification({ ...valid, extra: true }), null);
  assert.equal(box.verification({ ...valid, head_sha: 'short' }), null);
  assert.equal(box.verification({ ...valid, jobs: Array(51).fill(valid.jobs[0]) }), null);
});

test('P2-STRUCTURED-DELIVERY-01: delivery evidence binds task, repository, branch and commit', () => {
  const valid = {
    version: 1, task_id: 'task-12345678', repo: 'owner/repo', branch: 'code/demo-branch',
    commit_sha: 'b'.repeat(40), preview: { status: 'ready', url: 'https://code-demo.pages.dev', run_id: '123' },
    verification_run_ids: ['456', '456'], recorded_at: '2026-12-03T00:00:00.000Z'
  };
  const result = box.delivery(valid);
  assert.equal(result.task_id, valid.task_id);
  assert.deepEqual(Array.from(result.verification_run_ids), ['456']);
  assert.equal(box.delivery({ ...valid, commit_sha: 'not-a-sha' }), null);
  assert.equal(box.delivery({ ...valid, branch: 'main' }), null);
  assert.equal(box.delivery({ ...valid, preview: { status: 'ready', url: 'javascript:alert(1)' } }), null);
  assert.equal(box.delivery({ ...valid, unknown: 'field' }), null);
  assert.equal(box.delivery({ ...valid, pull_request: { number: 12, url: 'https://github.com/owner/repo/pull/12', extra: true } }), null);
});

test('P2-STRUCTURED-TOOL-01: agent tool calls require valid names and JSON object arguments', () => {
  const valid = { id: 'call_123', type: 'function', function: { name: 'search_repo', arguments: '{"query":"worker"}' } };
  const result = box.toolCall(valid);
  assert.equal(result.function.name, 'search_repo');
  assert.equal(JSON.parse(result.function.arguments).query, 'worker');
  assert.equal(box.toolCall({ ...valid, function: { ...valid.function, arguments: 'not-json' } }), null);
  assert.equal(box.toolCall({ ...valid, function: { ...valid.function, name: '../write' } }), null);
  assert.equal(box.toolCall({ ...valid, function: { ...valid.function, arguments: '[]' } }), null);
  assert.equal(box.toolCalls([valid, { ...valid, id: '' }]), null);
  assert.equal(box.toolCalls([valid, { ...valid, id: 'call_123' }]), null);
  assert.equal(box.toolCalls(Array(17).fill(valid)), null);
});

test('P2-STRUCTURED-TOOL-02: tool definitions and forced tool choice must refer to declared functions', () => {
  const tools = [{ type: 'function', function: {
    name: 'search_repo', description: 'Search repository files',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false }
  }}];
  const normalized = box.toolDefinitions(tools);
  assert.equal(normalized.length, 1);
  assert.equal(box.toolChoice('auto', normalized), 'auto');
  assert.equal(box.toolChoice({ type: 'function', function: { name: 'search_repo' } }, normalized).function.name, 'search_repo');
  assert.equal(box.toolDefinitions([{ ...tools[0], function: { ...tools[0].function, parameters: { type: 'array' } } }]), null);
  assert.equal(box.toolDefinitions([{ ...tools[0], function: { ...tools[0].function, name: 'search_repo' } }, tools[0]]), null);
  assert.equal(box.toolChoice({ type: 'function', function: { name: 'delete_everything' } }, normalized), null);
});
