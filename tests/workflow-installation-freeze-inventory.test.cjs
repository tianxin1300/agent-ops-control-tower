'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('dependency installation remains isolated and runtime setup is explicitly authorized', () => {
  const root = path.join(__dirname, '..');
  const workflowDir = path.join(root, '.github', 'workflows');
  const actionDir = path.join(root, '.github', 'actions');
  const allowedWorkflow = 'installation-environment-prepare.yml';
  const forbidden = [
    /\bnpm\s+(?:ci|install|add)\b/i,
    /\bnpx\b/i,
    /\bpnpm\s+(?:install|add)\b/i,
    /\byarn\s+(?:install|add)\b/i,
    /\bplaywright\s+install(?:-deps)?\b/i,
    /\bapt-get\s+install\b/i,
    /\bpip3?\s+install\b/i,
    /\buv\s+pip\s+install\b/i,
    /\bcorepack\s+prepare\b/i,
  ];

  const files = [];
  for (const name of fs.readdirSync(workflowDir)) {
    if (/\.ya?ml$/i.test(name)) files.push({ name, file: path.join(workflowDir, name), allowed: name === allowedWorkflow });
  }
  if (fs.existsSync(actionDir)) {
    const visit = dir => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) visit(file);
        else if (/^action\.ya?ml$/i.test(entry.name)) files.push({ name: path.relative(root, file), file, allowed: false });
      }
    };
    visit(actionDir);
  }

  assert.ok(files.some(file => file.name === allowedWorkflow), 'authorized preparation workflow must exist');
  for (const file of files) {
    if (file.allowed) continue;
    const source = fs.readFileSync(file.file, 'utf8');
    for (const pattern of forbidden) {
      assert.doesNotMatch(source, pattern,
        file.name + ' must not install dependencies or toolchains outside the authorized preparation workflow');
    }
  }

  const prepare = fs.readFileSync(path.join(workflowDir, allowedWorkflow), 'utf8');
  assert.match(prepare, /workflow_dispatch:/);
  assert.match(prepare, /authorize_installation/);
  assert.match(prepare, /actions\/setup-node@v4/);
});
