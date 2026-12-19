import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveSafeWorkspacePath } from './policy.js';
import { ensureGitBaseline } from './git.js';

export const TRIAL_INSTRUCTION =
  '在 src/math.js 中新增 multiply(a, b) 和 clamp(value, min, max)（min > max 时抛出 RangeError），并在 test/math.test.js 中补齐对应单元测试，确保 node --test 全部通过。';

export const BASELINE_FILES = Object.freeze({
  'package.json': JSON.stringify(
    {
      name: 'slice-sandbox-app',
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: {
        test: 'node --test',
      },
    },
    null,
    2
  ) + '\n',
  'README.md': [
    '# Slice 1 Sandbox Workspace',
    '',
    'A minimal local Node.js 22 project used to verify the Slice 1 pipeline:',
    'Chat Instruction -> Real AI File Edit -> Isolated Staging -> LocalNodeExecutor Verification -> AWAITING_APPROVAL.',
    '',
    'Run tests locally with `node --test`.',
    '',
  ].join('\n'),
  'src/math.js': [
    'export function add(a, b) {',
    '  return a + b;',
    '}',
    '',
    'export function subtract(a, b) {',
    '  return a - b;',
    '}',
    '',
  ].join('\n'),
  'test/math.test.js': [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { add, subtract } from '../src/math.js';",
    '',
    "test('add adds two numbers', () => {",
    '  assert.equal(add(2, 3), 5);',
    '  assert.equal(add(-4, 1), -3);',
    '});',
    '',
    "test('subtract subtracts two numbers', () => {",
    '  assert.equal(subtract(10, 4), 6);',
    '  assert.equal(subtract(0, 5), -5);',
    '});',
    '',
  ].join('\n'),
});

const SKIP_DIRS = new Set(['.git', 'node_modules', '.slice-runtime']);

export async function ensureSandboxWorkspace(workspaceDir) {
  let exists = false;
  try {
    const entries = await fs.readdir(workspaceDir);
    exists = entries.some((name) => name !== '.git');
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error;
  }
  if (!exists) {
    await resetSandboxWorkspace(workspaceDir);
    return true;
  }
  await ensureGitBaseline(workspaceDir);
  return false;
}

export async function resetSandboxWorkspace(workspaceDir) {
  await fs.rm(workspaceDir, { recursive: true, force: true });
  await fs.mkdir(workspaceDir, { recursive: true });
  for (const [relPath, content] of Object.entries(BASELINE_FILES)) {
    const { absTarget } = resolveSafeWorkspacePath(workspaceDir, relPath);
    await fs.mkdir(path.dirname(absTarget), { recursive: true });
    await fs.writeFile(absTarget, content, 'utf8');
  }
  await ensureGitBaseline(workspaceDir);
}

export async function readWorkspaceMap(workspaceDir, { maxFiles = 60, maxFileBytes = 128_000 } = {}) {
  const result = new Map();

  async function walk(currentDir, prefix) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (result.size >= maxFiles) return;
      if (SKIP_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith('.env')) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, rel);
      } else if (entry.isFile()) {
        const stat = await fs.stat(full);
        if (stat.size > maxFileBytes) continue;
        const content = await fs.readFile(full, 'utf8');
        result.set(rel.replace(/\\/g, '/'), content);
      }
    }
  }

  await walk(workspaceDir, '');
  return result;
}

export async function writeWorkspaceSnapshot(targetDir, filesMap) {
  await fs.rm(targetDir, { recursive: true, force: true });
  await fs.mkdir(targetDir, { recursive: true });
  for (const [relPath, content] of filesMap.entries()) {
    const { absTarget } = resolveSafeWorkspacePath(targetDir, relPath);
    await fs.mkdir(path.dirname(absTarget), { recursive: true });
    await fs.writeFile(absTarget, content, 'utf8');
  }
}
