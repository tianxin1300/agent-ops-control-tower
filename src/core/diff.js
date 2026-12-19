import { sha256Hex } from '../contracts/ueap.js';

/**
 * Computes a deterministic line-level unified diff between two UTF-8 strings.
 * Uses bounded LCS so large files never blow up memory.
 */
export function buildUnifiedDiff(relPath, beforeText, afterText, { context = 3, maxLines = 400 } = {}) {
  const before = beforeText == null ? [] : beforeText.replace(/\r\n/g, '\n').split('\n');
  const after = afterText == null ? [] : afterText.replace(/\r\n/g, '\n').split('\n');

  if (beforeText === afterText) {
    return { lines: [], additions: 0, deletions: 0, truncated: false };
  }

  // Fallback for very large files: show concise replace hunk without O(n*m) table.
  if (before.length * after.length > 250_000) {
    const lines = [];
    for (let i = 0; i < Math.min(before.length, 80); i += 1) {
      lines.push({ type: 'del', oldLine: i + 1, newLine: null, text: before[i] });
    }
    for (let i = 0; i < Math.min(after.length, 80); i += 1) {
      lines.push({ type: 'add', oldLine: null, newLine: i + 1, text: after[i] });
    }
    return {
      lines,
      additions: after.length,
      deletions: before.length,
      truncated: before.length > 80 || after.length > 80,
      header: `@@ -1,${before.length} +1,${after.length} @@ (${relPath})`,
    };
  }

  const n = before.length;
  const m = after.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (before[i] === after[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  let additions = 0;
  let deletions = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      ops.push({ type: 'ctx', oldLine: i + 1, newLine: j + 1, text: before[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'del', oldLine: i + 1, newLine: null, text: before[i] });
      deletions += 1;
      i += 1;
    } else {
      ops.push({ type: 'add', oldLine: null, newLine: j + 1, text: after[j] });
      additions += 1;
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ type: 'del', oldLine: i + 1, newLine: null, text: before[i] });
    deletions += 1;
    i += 1;
  }
  while (j < m) {
    ops.push({ type: 'add', oldLine: null, newLine: j + 1, text: after[j] });
    additions += 1;
    j += 1;
  }

  const keep = new Uint8Array(ops.length);
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (ops[idx].type !== 'ctx') {
      const start = Math.max(0, idx - context);
      const end = Math.min(ops.length - 1, idx + context);
      for (let k = start; k <= end; k += 1) keep[k] = 1;
    }
  }

  const lines = [];
  let truncated = false;
  let skipping = false;
  for (let idx = 0; idx < ops.length; idx += 1) {
    if (!keep[idx]) {
      skipping = true;
      continue;
    }
    if (skipping && lines.length > 0) {
      lines.push({ type: 'hunk', oldLine: null, newLine: null, text: '@@ ... @@' });
    }
    skipping = false;
    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }
    lines.push(ops[idx]);
  }

  return { lines, additions, deletions, truncated };
}

export function computeSnapshotHash(fileMap) {
  const entries = [...fileMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([rel, content]) => `${rel}:${sha256Hex(content)}`);
  return sha256Hex(entries.join('\n'));
}

export function computeOperationFingerprint({
  taskId,
  correlationId,
  baseSnapshotHash,
  gitCommitSha = null,
  edits,
  verifyCommand,
  verifyExitCode,
}) {
  const canonical = {
    task_id: taskId,
    correlation_id: correlationId,
    base_snapshot_hash: baseSnapshotHash,
    ...(gitCommitSha ? { git_commit_sha: gitCommitSha } : {}),
    verify_command: verifyCommand,
    verify_exit_code: verifyExitCode,
    edits: [...edits]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((e) => ({
        path: e.path,
        action: e.action,
        before_sha256: e.beforeSha256,
        after_sha256: e.afterSha256,
      })),
  };
  return `fp_${sha256Hex(JSON.stringify(canonical)).slice(0, 32)}`;
}
