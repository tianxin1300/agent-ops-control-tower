import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ERROR_CODES, SliceError } from '../contracts/ueap.js';
import { redactText } from './audit.js';

const execFileAsync = promisify(execFile);

const GITHUB_API_ORIGIN = 'https://api.github.com';
const GITHUB_WEB_ORIGIN = 'https://github.com';
const REPO_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const BRANCH_PATTERN = /^[A-Za-z0-9._/-]+$/;
const SHA_PATTERN = /^[0-9a-f]{40}$/i;

function scrubSecret(text, token, basicB64) {
  let out = String(text ?? '');
  if (token) out = out.split(token).join('[REDACTED_SECRET]');
  if (basicB64) out = out.split(basicB64).join('[REDACTED_SECRET]');
  return redactText(out);
}

export function parseAndValidateRepo(rawRepo) {
  const cleaned = String(rawRepo || '').trim();
  if (!REPO_PATTERN.test(cleaned) || cleaned.includes('..')) {
    throw new SliceError(
      ERROR_CODES.INVALID_REQUEST,
      'SLICE_GITHUB_REPO must be formatted as "owner/repo".',
      { status: 400 }
    );
  }
  const [owner, repo] = cleaned.split('/');
  if (!owner || !repo || owner.startsWith('.') || repo.startsWith('.') || repo.endsWith('.git')) {
    throw new SliceError(
      ERROR_CODES.INVALID_REQUEST,
      'Invalid owner/repo name in SLICE_GITHUB_REPO.',
      { status: 400 }
    );
  }
  return { owner, repo, fullName: `${owner}/${repo}` };
}

export function validateBranchName(branchName) {
  const cleaned = String(branchName || '').trim();
  if (
    !cleaned ||
    !BRANCH_PATTERN.test(cleaned) ||
    cleaned.includes('..') ||
    cleaned.includes('//') ||
    cleaned.startsWith('/') ||
    cleaned.endsWith('/') ||
    cleaned.endsWith('.lock')
  ) {
    throw new SliceError(ERROR_CODES.INVALID_REQUEST, `Invalid git branch name: "${cleaned}"`, { status: 400 });
  }
  return cleaned;
}

export function getGithubConfigStatus() {
  const token = String(process.env.SLICE_GITHUB_TOKEN || '').trim();
  const repoRaw = String(process.env.SLICE_GITHUB_REPO || '').trim();
  const baseBranch = String(process.env.SLICE_GITHUB_BASE_BRANCH || 'main').trim() || 'main';
  const missing = [];
  if (!token) missing.push('SLICE_GITHUB_TOKEN');
  if (!repoRaw) missing.push('SLICE_GITHUB_REPO');

  let repoValid = null;
  if (repoRaw) {
    try {
      repoValid = parseAndValidateRepo(repoRaw).fullName;
    } catch {
      repoValid = null;
      missing.push('SLICE_GITHUB_REPO(invalid_format)');
    }
  }

  return {
    configured: missing.length === 0,
    repo: repoValid,
    base_branch: baseBranch,
    missing,
  };
}

function readRequiredGithubConfig() {
  const token = String(process.env.SLICE_GITHUB_TOKEN || '').trim();
  const repoRaw = String(process.env.SLICE_GITHUB_REPO || '').trim();
  const baseBranchRaw = String(process.env.SLICE_GITHUB_BASE_BRANCH || 'main').trim() || 'main';
  const missing = [];
  if (!token) missing.push('SLICE_GITHUB_TOKEN');
  if (!repoRaw) missing.push('SLICE_GITHUB_REPO');
  if (missing.length > 0) {
    throw new SliceError(
      ERROR_CODES.GITHUB_CONFIG_MISSING,
      `Missing server-side GitHub config: ${missing.join(', ')}. Configure them in Settings > Secrets.`,
      { status: 503, details: { missing } }
    );
  }
  const repo = parseAndValidateRepo(repoRaw);
  const baseBranch = validateBranchName(baseBranchRaw);
  return { token, repo, baseBranch };
}

async function githubApiRequest({ token, method = 'GET', apiPath, body = null }) {
  if (!apiPath.startsWith('/repos/')) {
    throw new SliceError(ERROR_CODES.INVALID_REQUEST, 'Disallowed GitHub API path.', { status: 400 });
  }
  const url = `${GITHUB_API_ORIGIN}${apiPath}`;
  const basicB64 = '';
  try {
    const res = await fetch(url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'openmanus-slice1-local',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text: scrubSecret(text, token, basicB64) };
  } catch (error) {
    throw new SliceError(
      ERROR_CODES.GITHUB_API_ERROR,
      `GitHub API request failed: ${scrubSecret(error?.message || String(error), token, basicB64)}`,
      { status: 502 }
    );
  }
}

async function gitPushWithEnvAuth({ stagingDir, remoteUrl, refspec, token }) {
  const basicB64 = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  const authHeader = `AUTHORIZATION: basic ${basicB64}`;
  try {
    await execFileAsync('git', ['push', '--no-follow-tags', remoteUrl, refspec], {
      cwd: stagingDir,
      timeout: 30_000,
      maxBuffer: 2 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_COUNT: '1',
        GIT_CONFIG_KEY_0: `http.${GITHUB_WEB_ORIGIN}/.extraheader`,
        GIT_CONFIG_VALUE_0: authHeader,
      },
    });
  } catch (error) {
    const cleanErr = scrubSecret(error?.stderr || error?.message || String(error), token, basicB64);
    throw new SliceError(
      ERROR_CODES.GITHUB_API_ERROR,
      `git push failed for ${refspec}: ${cleanErr.trim()}`,
      { status: 502 }
    );
  }
}

/**
 * Pushes the isolated staging commit to a dedicated `code/*` branch on GitHub,
 * initializes the base branch ONLY if the repository is currently empty,
 * opens a Pull Request, verifies `pr.head.sha === localCommitSha`,
 * and NEVER merges the PR.
 */
export async function pushBranchAndOpenPr({
  stagingDir,
  baseCommitSha,
  localCommitSha,
  codeBranch,
  taskId,
  runId,
  correlationId,
  title,
  body,
}) {
  const { token, repo, baseBranch } = readRequiredGithubConfig();
  const safeCodeBranch = validateBranchName(codeBranch);

  if (!SHA_PATTERN.test(String(baseCommitSha || '')) || !SHA_PATTERN.test(String(localCommitSha || ''))) {
    throw new SliceError(ERROR_CODES.INVALID_REQUEST, 'Valid 40-char base and local commit SHAs are required.', { status: 400 });
  }
  if (safeCodeBranch === baseBranch) {
    throw new SliceError(ERROR_CODES.INVALID_REQUEST, 'Code branch cannot equal base branch.', { status: 400 });
  }

  // 1. Verify repository access
  const repoCheck = await githubApiRequest({
    token,
    apiPath: `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}`,
  });
  if (!repoCheck.ok) {
    throw new SliceError(
      ERROR_CODES.GITHUB_API_ERROR,
      `Cannot access GitHub repository ${repo.fullName} (HTTP ${repoCheck.status}): ${repoCheck.json?.message || repoCheck.text.slice(0, 200)}`,
      { status: repoCheck.status === 404 ? 404 : 502 }
    );
  }

  const remoteUrl = `${GITHUB_WEB_ORIGIN}/${repo.owner}/${repo.repo}.git`;

  // 2. Check if base branch exists (if empty repo, push exact baseline commit first so PR diff matches local 1:1)
  const baseRefPath = `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/git/ref/heads/${baseBranch.split('/').map(encodeURIComponent).join('/')}`;
  const baseRefCheck = await githubApiRequest({ token, apiPath: baseRefPath });
  let baseInitialized = false;
  let remoteBaseSha = null;

  if (baseRefCheck.ok && baseRefCheck.json?.object?.sha) {
    remoteBaseSha = String(baseRefCheck.json.object.sha);
  } else if (baseRefCheck.status === 404 || baseRefCheck.status === 409) {
    // 409 = Git Repository is empty on GitHub API
    await gitPushWithEnvAuth({
      stagingDir,
      remoteUrl,
      refspec: `${baseCommitSha}:refs/heads/${baseBranch}`,
      token,
    });
    baseInitialized = true;
    remoteBaseSha = baseCommitSha;
  } else {
    throw new SliceError(
      ERROR_CODES.GITHUB_API_ERROR,
      `Failed checking base branch "${baseBranch}" (HTTP ${baseRefCheck.status}): ${baseRefCheck.json?.message || baseRefCheck.text.slice(0, 200)}`,
      { status: 502 }
    );
  }

  // 3. Push the isolated staging commit to the code branch (never --force)
  await gitPushWithEnvAuth({
    stagingDir,
    remoteUrl,
    refspec: `${localCommitSha}:refs/heads/${safeCodeBranch}`,
    token,
  });

  // 4. Open Pull Request (or reuse existing open PR for this exact head branch)
  const pullsBase = `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/pulls`;
  const prCreate = await githubApiRequest({
    token,
    method: 'POST',
    apiPath: pullsBase,
    body: {
      title: String(title || `[${taskId}] Slice 1 live trial`).slice(0, 180),
      head: safeCodeBranch,
      base: baseBranch,
      body: String(body || [
        'Automated Slice 1 PR (stopped at AWAITING_APPROVAL — NOT merged).',
        '',
        `- task_id: \`${taskId}\``,
        `- agent_run_id: \`${runId}\``,
        `- correlation_id: \`${correlationId}\``,
        `- base_commit_sha: \`${baseCommitSha}\``,
        `- local_commit_sha: \`${localCommitSha}\``,
        `- code_branch: \`${safeCodeBranch}\``,
      ].join('\n')),
      draft: false,
    },
  });

  let pr = prCreate.json;
  if (!prCreate.ok) {
    // Check if an open PR already exists for head -> base
    const existingList = await githubApiRequest({
      token,
      apiPath: `${pullsBase}?state=open&head=${encodeURIComponent(`${repo.owner}:${safeCodeBranch}`)}&base=${encodeURIComponent(baseBranch)}`,
    });
    if (existingList.ok && Array.isArray(existingList.json) && existingList.json[0]) {
      pr = existingList.json[0];
    } else {
      throw new SliceError(
        ERROR_CODES.GITHUB_API_ERROR,
        `Failed opening Pull Request (HTTP ${prCreate.status}): ${prCreate.json?.message || prCreate.text.slice(0, 240)}`,
        { status: 502 }
      );
    }
  }

  // 5. Re-fetch PR from GitHub API and strictly verify PR HEAD SHA === local commit SHA
  const prVerify = await githubApiRequest({
    token,
    apiPath: `${pullsBase}/${encodeURIComponent(String(pr.number))}`,
  });
  if (!prVerify.ok || !prVerify.json?.head?.sha) {
    throw new SliceError(
      ERROR_CODES.GITHUB_API_ERROR,
      `Failed verifying PR #${pr.number} HEAD SHA (HTTP ${prVerify.status}).`,
      { status: 502 }
    );
  }

  const verifiedPr = prVerify.json;
  const prHeadSha = String(verifiedPr.head.sha);
  const shaMatch = prHeadSha.toLowerCase() === localCommitSha.toLowerCase();
  if (!shaMatch) {
    throw new SliceError(
      ERROR_CODES.GITHUB_SHA_MISMATCH,
      `PR #${verifiedPr.number} HEAD SHA (${prHeadSha}) does not match local commit SHA (${localCommitSha}).`,
      { status: 409, details: { pr_head_sha: prHeadSha, local_commit_sha: localCommitSha } }
    );
  }

  const prUrl = String(verifiedPr.html_url || '');
  if (!prUrl.startsWith(`${GITHUB_WEB_ORIGIN}/`)) {
    throw new SliceError(ERROR_CODES.GITHUB_API_ERROR, 'Unexpected PR URL origin returned by GitHub.', { status: 502 });
  }

  return {
    repo: repo.fullName,
    base_branch: baseBranch,
    remote_base_sha: remoteBaseSha,
    base_initialized: baseInitialized,
    code_branch: safeCodeBranch,
    pr_number: verifiedPr.number,
    pr_url: prUrl,
    pr_state: verifiedPr.state,
    merged: Boolean(verifiedPr.merged),
    pr_head_sha: prHeadSha,
    local_commit_sha: localCommitSha,
    sha_match: shaMatch,
    pushed_at: new Date().toISOString(),
  };
}
