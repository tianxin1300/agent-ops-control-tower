import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ERROR_CODES, SliceError } from '../contracts/ueap.js';
import { redactText } from './audit.js';
import { parseAndValidateRepo, validateBranchName } from './github-pr.js';

const execFileAsync = promisify(execFile);

const GITHUB_API_ORIGIN = 'https://api.github.com';
const GITHUB_WEB_ORIGIN = 'https://github.com';

const SKIP_NAMES = new Set([
  'node_modules',
  '.git',
  '.slice-runtime',
  '.slice-workspace',
  '.DS_Store',
]);

const GIT_AUTHOR_ENV = {
  GIT_AUTHOR_NAME: 'OpenManus Slice',
  GIT_AUTHOR_EMAIL: 'slice@local.invalid',
  GIT_COMMITTER_NAME: 'OpenManus Slice',
  GIT_COMMITTER_EMAIL: 'slice@local.invalid',
};

function scrubSecret(text, token, basicB64) {
  let out = String(text ?? '');
  if (token) out = out.split(token).join('[REDACTED_SECRET]');
  if (basicB64) out = out.split(basicB64).join('[REDACTED_SECRET]');
  return redactText(out);
}

function shouldSkipEntry(entryName) {
  if (SKIP_NAMES.has(entryName)) return true;
  if (entryName.startsWith('.env') && entryName !== '.env.example') return true;
  if (/\.(pem|key)$/i.test(entryName)) return true;
  if (/^id_rsa/i.test(entryName)) return true;
  return false;
}

function readRequiredConfig() {
  const token = String(process.env.SLICE_GITHUB_TOKEN || '').trim();
  const repoRaw = String(process.env.SLICE_GITHUB_REPO || '').trim();
  const baseBranchRaw = String(process.env.SLICE_GITHUB_BASE_BRANCH || 'main').trim() || 'main';
  const missing = [];
  if (!token) missing.push('SLICE_GITHUB_TOKEN');
  if (!repoRaw) missing.push('SLICE_GITHUB_REPO');
  if (missing.length > 0) {
    throw new SliceError(
      ERROR_CODES.GITHUB_CONFIG_MISSING,
      `Missing server-side GitHub config: ${missing.join(', ')}.`,
      { status: 503, details: { missing } }
    );
  }
  const repo = parseAndValidateRepo(repoRaw);
  const baseBranch = validateBranchName(baseBranchRaw);
  return { token, repo, baseBranch };
}

async function runAuthedGit(cwd, args, token, { timeout = 120_000 } = {}) {
  const basicB64 = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  const authHeader = `AUTHORIZATION: basic ${basicB64}`;
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        ...process.env,
        ...GIT_AUTHOR_ENV,
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: `http.${GITHUB_WEB_ORIGIN}/.extraheader`,
        GIT_CONFIG_VALUE_0: authHeader,
      },
    });
    return { stdout, stderr };
  } catch (error) {
    const cleanErr = scrubSecret(error?.stderr || error?.message || String(error), token, basicB64);
    throw new SliceError(
      ERROR_CODES.GITHUB_API_ERROR,
      `git ${args[0]} failed: ${cleanErr.trim()}`,
      { status: 502 }
    );
  }
}

async function copyAppFiles(srcRoot, dstRoot, { includeWorkflows = false } = {}) {
  const resolvedSrc = path.resolve(srcRoot);
  let fileCount = 0;
  const skippedWorkflows = [];

  async function walk(curSrc, curDst, relPrefix) {
    const entries = await fs.readdir(curSrc, { withFileTypes: true });
    for (const entry of entries) {
      if (shouldSkipEntry(entry.name)) continue;
      if (entry.isSymbolicLink()) continue;
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (!includeWorkflows && (relPath === '.github/workflows' || relPath.startsWith('.github/workflows/'))) {
        skippedWorkflows.push(relPath);
        continue;
      }
      const srcPath = path.join(curSrc, entry.name);
      const dstPath = path.join(curDst, entry.name);
      if (srcPath !== resolvedSrc && !srcPath.startsWith(resolvedSrc + path.sep)) continue;
      if (entry.isDirectory()) {
        await fs.mkdir(dstPath, { recursive: true });
        await walk(srcPath, dstPath, relPath);
      } else if (entry.isFile()) {
        await fs.mkdir(path.dirname(dstPath), { recursive: true });
        await fs.copyFile(srcPath, dstPath);
        fileCount += 1;
      }
    }
  }

  await walk(resolvedSrc, dstRoot, '');
  return { fileCount, skippedWorkflows };
}

async function fetchRemoteBranchSha({ token, repo, baseBranch }) {
  const refPath = `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/git/ref/heads/${baseBranch.split('/').map(encodeURIComponent).join('/')}`;
  const res = await fetch(`${GITHUB_API_ORIGIN}${refPath}`, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'openmanus-slice1-local',
    },
  });
  if (res.status === 404 || res.status === 409) return null;
  const text = await res.text();
  if (!res.ok) {
    throw new SliceError(
      ERROR_CODES.GITHUB_API_ERROR,
      `Failed reading remote branch ${baseBranch} (HTTP ${res.status}): ${scrubSecret(text.slice(0, 200), token, '')}`,
      { status: 502 }
    );
  }
  const json = JSON.parse(text);
  return json?.object?.sha ? String(json.object.sha) : null;
}

/**
 * Publishes the complete application code (excluding secrets, node_modules, and runtime/sandbox state)
 * as a fast-forward commit onto the configured GitHub repository's base branch (`main`).
 * Never uses --force and never exposes credentials.
 */
export async function publishFullAppToMain({
  rootDir,
  includeWorkflows = false,
  commitMessage = 'feat: publish full openmanus-v2 application code and handoff ledger',
}) {
  const { token, repo, baseBranch } = readRequiredConfig();
  const remoteUrl = `${GITHUB_WEB_ORIGIN}/${repo.owner}/${repo.repo}.git`;
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'openmanus-sync-'));
  const cloneDir = path.join(tmpRoot, 'repo');

  try {
    const parentSha = await fetchRemoteBranchSha({ token, repo, baseBranch });

    if (parentSha) {
      await runAuthedGit(tmpRoot, ['clone', '--branch', baseBranch, '--single-branch', remoteUrl, cloneDir], token);
      // Clear previous tracked files except .git so main reflects the complete app cleanly.
      const existing = await fs.readdir(cloneDir);
      for (const name of existing) {
        if (name === '.git') continue;
        await fs.rm(path.join(cloneDir, name), { recursive: true, force: true });
      }
    } else {
      await fs.mkdir(cloneDir, { recursive: true });
      await runAuthedGit(cloneDir, ['init', '-b', baseBranch], token);
    }

    await runAuthedGit(cloneDir, ['config', 'user.name', GIT_AUTHOR_ENV.GIT_AUTHOR_NAME], token);
    await runAuthedGit(cloneDir, ['config', 'user.email', GIT_AUTHOR_ENV.GIT_AUTHOR_EMAIL], token);

    const { fileCount, skippedWorkflows } = await copyAppFiles(rootDir, cloneDir, { includeWorkflows });
    await runAuthedGit(cloneDir, ['add', '-A'], token);

    const statusOut = (await runAuthedGit(cloneDir, ['status', '--porcelain'], token)).stdout.trim();
    if (!statusOut) {
      const currentSha = (await runAuthedGit(cloneDir, ['rev-parse', 'HEAD'], token)).stdout.trim();
      return {
        repo: repo.fullName,
        branch: baseBranch,
        parent_sha: parentSha,
        commit_sha: currentSha,
        remote_sha: parentSha,
        sha_match: currentSha === parentSha,
        file_count: fileCount,
        skipped_workflows: skippedWorkflows,
        changed: false,
        repo_url: `${GITHUB_WEB_ORIGIN}/${repo.fullName}`,
      };
    }

    await runAuthedGit(cloneDir, ['commit', '-m', commitMessage], token);
    const commitSha = (await runAuthedGit(cloneDir, ['rev-parse', 'HEAD'], token)).stdout.trim();

    // Fast-forward push only (never --force)
    await runAuthedGit(cloneDir, ['push', remoteUrl, `${commitSha}:refs/heads/${baseBranch}`], token, { timeout: 180_000 });

    const remoteSha = await fetchRemoteBranchSha({ token, repo, baseBranch });
    const shaMatch = Boolean(remoteSha && remoteSha.toLowerCase() === commitSha.toLowerCase());
    if (!shaMatch) {
      throw new SliceError(
        ERROR_CODES.GITHUB_SHA_MISMATCH,
        `Remote ${baseBranch} SHA (${remoteSha}) does not match pushed commit SHA (${commitSha}).`,
        { status: 409 }
      );
    }

    return {
      repo: repo.fullName,
      branch: baseBranch,
      parent_sha: parentSha,
      commit_sha: commitSha,
      remote_sha: remoteSha,
      sha_match: true,
      file_count: fileCount,
      skipped_workflows: skippedWorkflows,
      changed: true,
      repo_url: `${GITHUB_WEB_ORIGIN}/${repo.fullName}`,
      synced_at: new Date().toISOString(),
    };
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
}
