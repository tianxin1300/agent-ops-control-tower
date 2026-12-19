import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const ROOT_FILES = [
  'server.js',
  'worker.js',
  'github-app.js',
  'package.json',
  '.env.example',
];

const COPY_DIRS = ['src', 'frontend'];
const OPTIONAL_FILES = ['package-lock.json', 'docs/HANDOFF.md'];

const CHECK_FILES = [
  'server.js',
  'worker.js',
  'github-app.js',
  'frontend/gateway-client.js',
  'frontend/workspace-home.js',
  'frontend/studio.js',
  'frontend/slice/app.js',
];

async function listJsFiles(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listJsFiles(full)));
    else if (entry.isFile() && /\.(mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function shouldSkipFrontendAsset(relPath) {
  const name = path.basename(relPath);
  if (/\.(zip|tar|gz|bak)$/i.test(name)) return true;
  if (name.startsWith('.env')) return true;
  if (/\.(pem|key)$/i.test(name)) return true;
  if (name === '.DS_Store') return true;
  return false;
}

async function copyTree(srcDir, dstDir, relBase = '') {
  let count = 0;
  let bytes = 0;
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (shouldSkipFrontendAsset(rel)) continue;
    const src = path.join(srcDir, entry.name);
    const dst = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      await fs.mkdir(dst, { recursive: true });
      const sub = await copyTree(src, dst, rel);
      count += sub.count;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      await fs.mkdir(path.dirname(dst), { recursive: true });
      await fs.copyFile(src, dst);
      const stat = await fs.stat(dst);
      count += 1;
      bytes += stat.size;
    }
  }
  return { count, bytes };
}

async function sha256File(filePath) {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function main() {
  const startedAt = Date.now();

  // 1. Full syntax validation across server, worker, src/, and frontend scripts.
  const srcJs = await listJsFiles(path.join(ROOT, 'src'));
  const filesToCheck = [
    ...CHECK_FILES.map((f) => path.join(ROOT, f)),
    ...srcJs,
  ];
  for (const file of filesToCheck) {
    execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  }

  // 2. Build clean self-contained dist/ directory.
  await fs.rm(DIST, { recursive: true, force: true });
  await fs.mkdir(DIST, { recursive: true });

  let fileCount = 0;
  let totalBytes = 0;

  for (const rel of ROOT_FILES) {
    const src = path.join(ROOT, rel);
    const dst = path.join(DIST, rel);
    await fs.mkdir(path.dirname(dst), { recursive: true });
    await fs.copyFile(src, dst);
    const stat = await fs.stat(dst);
    fileCount += 1;
    totalBytes += stat.size;
  }

  for (const rel of OPTIONAL_FILES) {
    const src = path.join(ROOT, rel);
    try {
      await fs.access(src);
      const dst = path.join(DIST, rel);
      await fs.mkdir(path.dirname(dst), { recursive: true });
      await fs.copyFile(src, dst);
      const stat = await fs.stat(dst);
      fileCount += 1;
      totalBytes += stat.size;
    } catch {
      // Optional file absent
    }
  }

  for (const dir of COPY_DIRS) {
    const sub = await copyTree(path.join(ROOT, dir), path.join(DIST, dir), dir);
    fileCount += sub.count;
    totalBytes += sub.bytes;
  }

  const pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
  const keyFiles = [
    'server.js',
    'worker.js',
    'github-app.js',
    'src/slice-routes.js',
    'src/core/pipeline.js',
    'src/core/executor.js',
    'src/core/ai-editor.js',
    'src/core/github-pr.js',
    'frontend/index.html',
    'frontend/slice.html',
    'frontend/slice/app.js',
    'frontend/slice/styles.css',
  ];
  const checksums = {};
  for (const rel of keyFiles) {
    checksums[rel] = await sha256File(path.join(DIST, rel));
  }

  const manifest = {
    name: pkg.name,
    version: pkg.version,
    built_at: new Date().toISOString(),
    node_version: process.version,
    node_engine: pkg.engines?.node || '>=22',
    runtime_dependencies: pkg.dependencies || {},
    system_binaries: ['node (>=22)', 'git (>=2.30)'],
    required_env_vars: ['GEMINI_API_KEY'],
    optional_env_vars: [
      'PORT',
      'HOST',
      'SLICE_GEMINI_MODEL',
      'SLICE_GITHUB_TOKEN',
      'SLICE_GITHUB_REPO',
      'SLICE_GITHUB_BASE_BRANCH',
    ],
    persistent_dirs: ['.slice-runtime', '.slice-workspace'],
    artifact_files: fileCount,
    artifact_bytes: totalBytes,
    build_ms: Date.now() - startedAt,
    checksums,
  };

  await fs.writeFile(path.join(DIST, 'build-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  console.log(
    `[build-prod] Built dist/ cleanly: ${fileCount} files (${(totalBytes / 1024 / 1024).toFixed(2)} MB), checked ${filesToCheck.length} JS files in ${manifest.build_ms}ms`
  );
}

main().catch((err) => {
  console.error('[build-prod] FAILED:', err?.message || err);
  process.exit(1);
});
