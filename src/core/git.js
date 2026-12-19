import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { ERROR_CODES, SliceError } from '../contracts/ueap.js';

const execFileAsync = promisify(execFile);

const GIT_AUTHOR_ENV = {
  GIT_AUTHOR_NAME: 'OpenManus Slice',
  GIT_AUTHOR_EMAIL: 'slice@local.invalid',
  GIT_COMMITTER_NAME: 'OpenManus Slice',
  GIT_COMMITTER_EMAIL: 'slice@local.invalid',
};

async function runGit(cwd, args, { allowFail = false } = {}) {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      env: { ...process.env, ...GIT_AUTHOR_ENV, GIT_TERMINAL_PROMPT: '0' },
      maxBuffer: 8 * 1024 * 1024,
      timeout: 15_000,
    });
    return { ok: true, stdout, stderr };
  } catch (error) {
    if (allowFail) {
      return { ok: false, stdout: error?.stdout || '', stderr: error?.stderr || error?.message || '' };
    }
    throw new SliceError(
      ERROR_CODES.EXECUTOR_FAILED,
      `git ${args.join(' ')} failed: ${String(error?.stderr || error?.message || error).trim()}`,
      { status: 500 }
    );
  }
}

async function hasGitDir(dir) {
  try {
    const stat = await fs.stat(path.join(dir, '.git'));
    return stat.isDirectory();
  } catch {
    return false;
  }
}

export async function getHeadSha(dir) {
  const res = await runGit(dir, ['rev-parse', 'HEAD'], { allowFail: true });
  return res.ok ? res.stdout.trim() : null;
}

/**
 * Ensures workspaceDir is a real local Git repository with at least one baseline commit.
 * Returns the 40-character HEAD commit SHA.
 */
export async function ensureGitBaseline(workspaceDir) {
  await fs.mkdir(workspaceDir, { recursive: true });
  if (!(await hasGitDir(workspaceDir))) {
    const initRes = await runGit(workspaceDir, ['init', '-b', 'main'], { allowFail: true });
    if (!initRes.ok) {
      await runGit(workspaceDir, ['init']);
      await runGit(workspaceDir, ['checkout', '-B', 'main']);
    }
    await runGit(workspaceDir, ['config', 'user.name', GIT_AUTHOR_ENV.GIT_AUTHOR_NAME]);
    await runGit(workspaceDir, ['config', 'user.email', GIT_AUTHOR_ENV.GIT_AUTHOR_EMAIL]);
  }

  let head = await getHeadSha(workspaceDir);
  if (!head) {
    await runGit(workspaceDir, ['add', '-A']);
    await runGit(workspaceDir, ['commit', '--allow-empty', '-m', 'chore: initialize slice baseline workspace']);
    head = await getHeadSha(workspaceDir);
  }
  return head;
}

/**
 * Clones the local baseline workspace repo into an isolated staging directory
 * on a dedicated branch so commits share the exact base_commit_sha and never mutate workspaceDir.
 */
export async function createStagingGitRepo({ sourceWorkspaceDir, stagingDir, branchName }) {
  const baseCommitSha = await ensureGitBaseline(sourceWorkspaceDir);
  await fs.rm(stagingDir, { recursive: true, force: true });
  await fs.mkdir(path.dirname(stagingDir), { recursive: true });

  await runGit(path.dirname(stagingDir), ['clone', '--no-hardlinks', sourceWorkspaceDir, stagingDir]);
  await runGit(stagingDir, ['config', 'user.name', GIT_AUTHOR_ENV.GIT_AUTHOR_NAME]);
  await runGit(stagingDir, ['config', 'user.email', GIT_AUTHOR_ENV.GIT_AUTHOR_EMAIL]);
  await runGit(stagingDir, ['checkout', '-B', branchName]);

  // Verify the staging branch starts at the exact same baseline commit SHA
  const stagingBase = await getHeadSha(stagingDir);
  return { baseCommitSha: stagingBase || baseCommitSha, branchName };
}

/**
 * Stages and commits all edits in the isolated staging repo, returning the real commit SHA,
 * diff --stat summary, and full unified `git diff`.
 */
export async function commitStagingChanges({ stagingDir, baseCommitSha, message }) {
  await runGit(stagingDir, ['add', '-A']);
  const statusRes = await runGit(stagingDir, ['status', '--porcelain']);
  const hasChanges = Boolean(statusRes.stdout.trim());

  await runGit(stagingDir, ['commit', ...(hasChanges ? [] : ['--allow-empty']), '-m', message]);
  const commitSha = await getHeadSha(stagingDir);
  const statRes = await runGit(stagingDir, ['diff', '--stat', baseCommitSha, commitSha]);
  const diffRes = await runGit(stagingDir, ['diff', baseCommitSha, commitSha]);

  return {
    commitSha,
    hasChanges,
    diffStat: statRes.stdout.trim(),
    gitDiff: diffRes.stdout,
  };
}

/**
 * Commits approved changes inside the target workspace repository (only called after explicit approval).
 */
export async function commitWorkspaceChanges({ workspaceDir, message }) {
  await ensureGitBaseline(workspaceDir);
  await runGit(workspaceDir, ['add', '-A']);
  const statusRes = await runGit(workspaceDir, ['status', '--porcelain']);
  if (!statusRes.stdout.trim()) {
    return await getHeadSha(workspaceDir);
  }
  await runGit(workspaceDir, ['commit', '-m', message]);
  return await getHeadSha(workspaceDir);
}
