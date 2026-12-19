'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const mcpRoot = path.join(root, 'integrations', 'my-github-mcp');
const mcpWrangler = fs.readFileSync(path.join(mcpRoot, 'wrangler.toml'), 'utf8');
const mcpWorker = path.join(mcpRoot, 'worker.js');
const gatewayWrangler = fs.readFileSync(path.join(root, 'wrangler.toml'), 'utf8');

test('my-github-mcp has a dedicated Wrangler entrypoint, not the Gateway root config', () => {
  assert.match(mcpWrangler, /^name = "my-github-mcp"$/m);
  assert.match(mcpWrangler, /^main = "worker\.js"$/m);
  assert.ok(fs.statSync(mcpWorker).isFile(), 'dedicated entrypoint must exist');
  assert.doesNotMatch(mcpWrangler, /^name = "openmanus-gateway"$/m);
  assert.doesNotMatch(mcpWrangler, /(?:^|\/)wrangler\.toml|openmanus-gateway/);
  assert.match(gatewayWrangler, /^name = "agent-ops-control-tower"$/m);
  assert.match(gatewayWrangler, /^main = "worker\.js"$/m);
});

test('my-github-mcp Wrangler config preserves production secret binding out-of-band', () => {
  assert.match(mcpWrangler, /^keep_vars = true$/m);
  assert.match(mcpWrangler, /Production has exactly one runtime binding: MCP_DISPATCH_TOKEN \(secret_text\)\./);
  assert.match(mcpWrangler, /secret values in this file/);
  assert.doesNotMatch(mcpWrangler, /^\[vars\]$/m);
  assert.doesNotMatch(mcpWrangler, /^MCP_DISPATCH_TOKEN\s*=/m);
  assert.doesNotMatch(mcpWrangler, /^\[\[(?:services|durable_objects|kv_namespaces)\]\]$/m);
});
