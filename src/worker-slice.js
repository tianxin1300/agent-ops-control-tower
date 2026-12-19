/**
 * Cloudflare Worker-native backend for /api/slice/*.
 * Zero node:* imports, zero process.env, zero child_process/fs.
 * Persistence: Cloudflare env.KV
 * AI Edit: Gemini REST API via fetch (env.GEMINI_API_KEY, no mock fallback)
 * Remote Verification Executor: GitHub Git Data API + GitHub Actions workflow_dispatch (env.SLICE_GITHUB_*)
 */

const GITHUB_API_ORIGIN = 'https://api.github.com';
const GITHUB_WEB_ORIGIN = 'https://github.com';
const GEMINI_API_ORIGIN = 'https://generativelanguage.googleapis.com';
const DEFAULT_VERIFY_WORKFLOW = 'slice-verify.yml';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

function resolveSliceGeminiModel(env) {
  const raw = String(env?.SLICE_GEMINI_MODEL ?? '').trim().replace(/^models\//i, '');
  return raw || DEFAULT_GEMINI_MODEL;
}
const MAX_RUN_INDEX = 40;
const MAX_EVENTS_PER_RUN = 120;
const MAX_AUDIT_EVENTS = 120;
const KV_RUN_TTL_SECONDS = 14 * 24 * 3600;

const RUN_STATES = Object.freeze({
  RECEIVED: 'RECEIVED',
  CONTEXT_BOUND: 'CONTEXT_BOUND',
  PLANNED: 'PLANNED',
  EDITING: 'EDITING',
  VERIFYING: 'VERIFYING',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  TIMED_OUT: 'TIMED_OUT',
});

const TERMINAL_STATES = new Set([
  RUN_STATES.APPROVED,
  RUN_STATES.REJECTED,
  RUN_STATES.FAILED,
  RUN_STATES.CANCELLED,
  RUN_STATES.TIMED_OUT,
]);

const ERROR_CODES = Object.freeze({
  INVALID_REQUEST: 'INVALID_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  KV_UNAVAILABLE: 'KV_UNAVAILABLE',
  AI_KEY_MISSING: 'AI_KEY_MISSING',
  AI_PROVIDER_ERROR: 'AI_PROVIDER_ERROR',
  AI_SCHEMA_INVALID: 'AI_SCHEMA_INVALID',
  POLICY_PATH_DENIED: 'POLICY_PATH_DENIED',
  POLICY_COMMAND_DENIED: 'POLICY_COMMAND_DENIED',
  POLICY_APPROVAL_MISMATCH: 'POLICY_APPROVAL_MISMATCH',
  EXECUTOR_REMOTE_NOT_CONFIGURED: 'EXECUTOR_REMOTE_NOT_CONFIGURED',
  EXECUTOR_FAILED: 'EXECUTOR_FAILED',
  RUN_NOT_FOUND: 'RUN_NOT_FOUND',
  RUN_INVALID_STATE: 'RUN_INVALID_STATE',
  BASELINE_DRIFT: 'BASELINE_DRIFT',
  GITHUB_CONFIG_MISSING: 'GITHUB_CONFIG_MISSING',
  GITHUB_API_ERROR: 'GITHUB_API_ERROR',
  GITHUB_SHA_MISMATCH: 'GITHUB_SHA_MISMATCH',
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
});

const ALLOWED_VERIFY_COMMANDS = Object.freeze(['node --test', 'npm test']);

const DEFERRED_LAYER_INTERFACES = Object.freeze([
  { layer: 'P0', name: 'IdentityProvider', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P1', name: 'TeamOrchestrator', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P2', name: 'ProviderAccountRegistry', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P2', name: 'ModelGateway', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P3', name: 'ToolRegistry', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P4', name: 'WorkflowScheduler', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P5', name: 'PolicyEngine', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P6', name: 'MemoryStore', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P6', name: 'ObservabilityQuery', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'P7', name: 'AgentPackageRegistry', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
  { layer: 'BILLING', name: 'BillingAdapter', status: 'interface_only', error_code: 'NOT_IMPLEMENTED' },
]);

export const TRIAL_INSTRUCTION =
  '在 src/math.js 中新增 multiply(a, b) 和 clamp(value, min, max)（min > max 时抛出 RangeError），并在 test/math.test.js 中补齐对应单元测试，确保 node --test 全部通过。';

const BASELINE_FILES = Object.freeze({
  'package.json':
    JSON.stringify(
      {
        name: 'slice-sandbox-app',
        private: true,
        version: '0.1.0',
        type: 'module',
        scripts: { test: 'node --test' },
      },
      null,
      2
    ) + '\n',
  'README.md': [
    '# Slice 1 Remote Sandbox Workspace',
    '',
    'Cloudflare Worker control plane + GitHub Actions remote verification executor.',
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

const FORBIDDEN_SEGMENTS = new Set(['.git', 'node_modules', '.slice-runtime']);
const FORBIDDEN_BASENAMES = [/^\.env($|\.)/i, /\.pem$/i, /\.key$/i, /^id_rsa/i];
const REPO_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const BRANCH_PATTERN = /^[A-Za-z0-9._/-]+$/;
const WORKFLOW_PATTERN = /^[A-Za-z0-9._-]+\.(yml|yaml)$/;
const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{4,80}$/;

const SECRET_PATTERNS = [
  /(?:AIza[0-9A-Za-z\-_]{20,})/g,
  /(?:sk-[0-9A-Za-z\-_]{16,})/g,
  /(?:gh[pousr]_[0-9A-Za-z]{20,})/g,
  /(?:github_pat_[0-9A-Za-z_]{20,})/g,
  /(?:Bearer\s+)[0-9A-Za-z._\-]{12,}/gi,
  /(?:Basic\s+)[0-9A-Za-z+/=]{12,}/gi,
];

class WorkerSliceError extends Error {
  constructor(code, message, { status = 400, details = undefined } = {}) {
    super(message);
    this.name = 'WorkerSliceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function redactText(value, extraSecret = '') {
  let out = String(value ?? '');
  if (extraSecret) out = out.split(extraSecret).join('[REDACTED_SECRET]');
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (match) => (/^bearer\s+/i.test(match) ? 'Bearer [REDACTED]' : '[REDACTED_SECRET]'));
  }
  return out;
}

function redactObject(value, depth = 0) {
  if (depth > 5) return '[TRUNCATED]';
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redactObject(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = /key|token|secret|password|cookie|authorization/i.test(k) ? '[REDACTED]' : redactObject(v, depth + 1);
    }
    return out;
  }
  return value;
}

function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input ?? ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualString(a, b) {
  const enc = new TextEncoder();
  const ba = enc.encode(String(a || ''));
  const bb = enc.encode(String(b || ''));
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i += 1) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

export function normalizeAndValidateRelPath(rawPath) {
  const input = String(rawPath || '').trim();
  if (!input || input.includes('\0') || input.includes('\\')) {
    throw new WorkerSliceError(ERROR_CODES.POLICY_PATH_DENIED, `Invalid file path: "${rawPath}"`, { status: 403 });
  }
  if (input.startsWith('/') || /^[A-Za-z]:/.test(input)) {
    throw new WorkerSliceError(ERROR_CODES.POLICY_PATH_DENIED, `Absolute paths are denied: "${input}"`, { status: 403 });
  }
  const parts = [];
  for (const seg of input.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      throw new WorkerSliceError(ERROR_CODES.POLICY_PATH_DENIED, `Path traversal denied: "${input}"`, { status: 403 });
    }
    if (FORBIDDEN_SEGMENTS.has(seg)) {
      throw new WorkerSliceError(ERROR_CODES.POLICY_PATH_DENIED, `Protected directory denied: "${input}"`, { status: 403 });
    }
    parts.push(seg);
  }
  if (parts.length === 0) {
    throw new WorkerSliceError(ERROR_CODES.POLICY_PATH_DENIED, `Empty path denied: "${rawPath}"`, { status: 403 });
  }
  const base = parts[parts.length - 1];
  if (FORBIDDEN_BASENAMES.some((re) => re.test(base))) {
    throw new WorkerSliceError(ERROR_CODES.POLICY_PATH_DENIED, `Sensitive file denied: "${input}"`, { status: 403 });
  }
  return parts.join('/');
}

function validateVerifyCommand(requested) {
  const cmd = String(requested || 'node --test').trim();
  if (!ALLOWED_VERIFY_COMMANDS.includes(cmd)) {
    throw new WorkerSliceError(
      ERROR_CODES.POLICY_COMMAND_DENIED,
      `Verification command not in allowlist: "${cmd}". Allowed: ${ALLOWED_VERIFY_COMMANDS.join(', ')}`,
      { status: 403 }
    );
  }
  return cmd;
}

function parseAndValidateRepo(rawRepo) {
  const cleaned = String(rawRepo || '').trim();
  if (!REPO_PATTERN.test(cleaned) || cleaned.includes('..')) {
    throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, 'SLICE_GITHUB_REPO must be formatted as "owner/repo".', { status: 400 });
  }
  const [owner, repo] = cleaned.split('/');
  if (!owner || !repo || owner.startsWith('.') || repo.startsWith('.') || repo.endsWith('.git')) {
    throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, 'Invalid owner/repo in SLICE_GITHUB_REPO.', { status: 400 });
  }
  return { owner, repo, fullName: `${owner}/${repo}` };
}

function validateBranchName(branchName) {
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
    throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, `Invalid git branch name: "${cleaned}"`, { status: 400 });
  }
  return cleaned;
}

function validateWorkflowFile(raw) {
  const cleaned = String(raw || DEFAULT_VERIFY_WORKFLOW).trim() || DEFAULT_VERIFY_WORKFLOW;
  if (!WORKFLOW_PATTERN.test(cleaned) || cleaned.includes('..')) {
    throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, `Invalid workflow filename: "${cleaned}"`, { status: 400 });
  }
  return cleaned;
}

function buildUnifiedDiff(relPath, beforeText, afterText, { context = 3, maxLines = 300 } = {}) {
  if (beforeText === afterText) return { lines: [], additions: 0, deletions: 0, truncated: false };
  const before = beforeText == null ? [] : String(beforeText).replace(/\r\n/g, '\n').split('\n');
  const after = afterText == null ? [] : String(afterText).replace(/\r\n/g, '\n').split('\n');
  if (before.length * after.length > 160_000) {
    return {
      lines: [
        ...before.slice(0, 60).map((text, idx) => ({ type: 'del', oldLine: idx + 1, newLine: null, text })),
        ...after.slice(0, 60).map((text, idx) => ({ type: 'add', oldLine: null, newLine: idx + 1, text })),
      ],
      additions: after.length,
      deletions: before.length,
      truncated: before.length > 60 || after.length > 60,
    };
  }
  const n = before.length;
  const m = after.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = before[i] === after[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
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
      for (let k = Math.max(0, idx - context); k <= Math.min(ops.length - 1, idx + context); k += 1) keep[k] = 1;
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
    if (skipping && lines.length > 0) lines.push({ type: 'hunk', oldLine: null, newLine: null, text: '@@ ... @@' });
    skipping = false;
    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }
    lines.push(ops[idx]);
  }
  return { lines, additions, deletions, truncated };
}

function formatUnifiedDiffText(diffs) {
  return diffs
    .map((d) => {
      const header = [`--- a/${d.path}`, `+++ b/${d.path}`, `@@ ${d.action} +${d.additions} -${d.deletions} @@`];
      const body = (d.lines || []).map((ln) => {
        if (ln.type === 'add') return `+${ln.text}`;
        if (ln.type === 'del') return `-${ln.text}`;
        if (ln.type === 'hunk') return ln.text;
        return ` ${ln.text}`;
      });
      return [...header, ...body].join('\n');
    })
    .join('\n\n');
}

async function computeSnapshotHash(filesObj) {
  const entries = await Promise.all(
    Object.keys(filesObj)
      .sort()
      .map(async (rel) => `${rel}:${await sha256Hex(filesObj[rel])}`)
  );
  return sha256Hex(entries.join('\n'));
}

async function computeOperationFingerprint({ taskId, correlationId, baseSnapshotHash, gitCommitSha, edits, verifyCommand, verifyExitCode }) {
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
  return `fp_${(await sha256Hex(JSON.stringify(canonical))).slice(0, 32)}`;
}

function buildCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowListRaw = String(env?.SLICE_ALLOWED_ORIGINS || '').trim();
  const base = {
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,Last-Event-ID',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (!origin) return base;
  let allowed = false;
  if (allowListRaw) {
    const list = allowListRaw.split(',').map((s) => s.trim()).filter(Boolean);
    allowed = list.includes(origin);
  } else {
    try {
      const u = new URL(origin);
      const h = u.hostname.toLowerCase();
      allowed =
        h.endsWith('.pages.dev') ||
        h.endsWith('.run.app') ||
        h === 'localhost' ||
        h === '127.0.0.1';
    } catch {
      allowed = false;
    }
  }
  if (allowed) {
    return { ...base, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }
  return base;
}

function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
  });
}

function requireKv(env) {
  if (!env?.KV || typeof env.KV.get !== 'function' || typeof env.KV.put !== 'function') {
    throw new WorkerSliceError(
      ERROR_CODES.KV_UNAVAILABLE,
      'Cloudflare KV binding "KV" is unavailable. Bind a KV namespace in wrangler.toml / Dashboard.',
      { status: 503 }
    );
  }
  return env.KV;
}

async function kvGetJson(kv, key, fallback = null) {
  const raw = await kv.get(key, { type: 'json' });
  return raw == null ? fallback : raw;
}

async function kvPutJson(kv, key, value, ttlSeconds = 0) {
  const opts = ttlSeconds > 0 ? { expirationTtl: ttlSeconds } : undefined;
  await kv.put(key, JSON.stringify(value), opts);
}

async function loadWorkspaceFiles(kv, { seedIfMissing = false } = {}) {
  const saved = await kvGetJson(kv, 'slice:workspace:files', null);
  if (saved && typeof saved === 'object' && Object.keys(saved).length > 0) return saved;
  const fresh = { ...BASELINE_FILES };
  if (seedIfMissing) {
    await kvPutJson(kv, 'slice:workspace:files', fresh);
  }
  return fresh;
}

async function appendAudit(kv, payload) {
  const record = {
    schema_version: '1.0',
    event_id: newId('evt'),
    timestamp: new Date().toISOString(),
    ag_module: payload.agModule || 'AG-02',
    action: payload.action,
    task_id: payload.taskId || null,
    correlation_id: payload.correlationId || null,
    agent_run_id: payload.agentRunId || null,
    actor: redactObject(payload.actor || { type: 'system', id: 'slice-worker', role: 'runtime' }),
    result: payload.result || 'success',
    risk_level: payload.riskLevel || 'R0',
    summary: redactText(payload.summary || '').slice(0, 600),
    operation_fingerprint: payload.operationFingerprint || null,
    details: redactObject(payload.details || {}),
  };
  const existing = (await kvGetJson(kv, 'slice:audit', [])) || [];
  const next = [record, ...existing].slice(0, MAX_AUDIT_EVENTS);
  await kvPutJson(kv, 'slice:audit', next, KV_RUN_TTL_SECONDS);
  return record;
}

async function saveRun(kv, run, events, { updateIndex = true } = {}) {
  const persistedRun = Array.isArray(events)
    ? { ...run, _events: events.slice(-MAX_EVENTS_PER_RUN) }
    : run;
  await kvPutJson(kv, `slice:run:${run.id}`, persistedRun, KV_RUN_TTL_SECONDS);
  if (!updateIndex) return;
  const index = (await kvGetJson(kv, 'slice:index', [])) || [];
  const existingEntry = index.find((item) => item.id === run.id);
  if (existingEntry && existingEntry.state === run.state) {
    return;
  }
  const summary = {
    id: run.id,
    task_id: run.task_id,
    state: run.state,
    instruction: run.instruction,
    created_at: run.created_at,
    updated_at: run.updated_at,
  };
  const nextIndex = [summary, ...index.filter((item) => item.id !== run.id)].slice(0, MAX_RUN_INDEX);
  await kvPutJson(kv, 'slice:index', nextIndex, KV_RUN_TTL_SECONDS);
}

function getGithubStatus(env) {
  const token = String(env?.SLICE_GITHUB_TOKEN || '').trim();
  const repoRaw = String(env?.SLICE_GITHUB_REPO || '').trim();
  const baseBranch = String(env?.SLICE_GITHUB_BASE_BRANCH || 'main').trim() || 'main';
  const workflowFile = String(env?.SLICE_VERIFY_WORKFLOW || DEFAULT_VERIFY_WORKFLOW).trim() || DEFAULT_VERIFY_WORKFLOW;
  const missing = [];
  if (!token) missing.push('SLICE_GITHUB_TOKEN');
  if (!repoRaw) missing.push('SLICE_GITHUB_REPO');
  let repoValid = null;
  if (repoRaw) {
    try {
      repoValid = parseAndValidateRepo(repoRaw).fullName;
    } catch {
      missing.push('SLICE_GITHUB_REPO(invalid_format)');
    }
  }
  return {
    configured: missing.length === 0,
    repo: repoValid,
    base_branch: baseBranch,
    verify_workflow: workflowFile,
    missing,
  };
}

function requireGithubConfig(env) {
  const token = String(env?.SLICE_GITHUB_TOKEN || '').trim();
  const repoRaw = String(env?.SLICE_GITHUB_REPO || '').trim();
  const baseBranchRaw = String(env?.SLICE_GITHUB_BASE_BRANCH || 'main').trim() || 'main';
  const workflowRaw = String(env?.SLICE_VERIFY_WORKFLOW || DEFAULT_VERIFY_WORKFLOW).trim() || DEFAULT_VERIFY_WORKFLOW;
  const missing = [];
  if (!token) missing.push('SLICE_GITHUB_TOKEN');
  if (!repoRaw) missing.push('SLICE_GITHUB_REPO');
  if (missing.length > 0) {
    throw new WorkerSliceError(
      ERROR_CODES.GITHUB_CONFIG_MISSING,
      `Missing Cloudflare Worker secret(s): ${missing.join(', ')}.`,
      { status: 503, details: { missing } }
    );
  }
  return {
    token,
    repo: parseAndValidateRepo(repoRaw),
    baseBranch: validateBranchName(baseBranchRaw),
    workflowFile: validateWorkflowFile(workflowRaw),
  };
}

async function githubFetch(fetchImpl, token, apiPath, { method = 'GET', body = null, allowStatuses = [] } = {}) {
  if (!apiPath.startsWith('/repos/')) {
    throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, 'Disallowed GitHub API path.', { status: 400 });
  }
  const res = await fetchImpl(`${GITHUB_API_ORIGIN}${apiPath}`, {
    method,
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'agent-ops-control-tower-worker',
      ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  if (allowStatuses.includes(res.status)) {
    const text = await res.text();
    return { status: res.status, ok: res.ok, text, json: null };
  }
  const text = await res.text();
  if (!res.ok) {
    throw new WorkerSliceError(
      ERROR_CODES.GITHUB_API_ERROR,
      `GitHub API ${method} ${apiPath} failed (HTTP ${res.status}): ${redactText(text.slice(0, 240), token)}`,
      { status: 502, details: { github_status: res.status } }
    );
  }
  return { status: res.status, ok: true, text, json: text ? JSON.parse(text) : {} };
}

async function callGeminiEditor(env, fetchImpl, { instruction, filesObj, taskContext }) {
  const apiKey = String(env?.GEMINI_API_KEY || '').trim();
  const model = resolveSliceGeminiModel(env);
  if (!apiKey) {
    throw new WorkerSliceError(
      ERROR_CODES.AI_KEY_MISSING,
      'GEMINI_API_KEY is not configured in Cloudflare Worker secrets. Real AI execution failed closed (no mock fallback).',
      { status: 503 }
    );
  }

  const fileBlocks = Object.keys(filesObj)
    .sort()
    .map((rel) => `--- FILE: ${rel} ---\n${filesObj[rel]}\n--- END FILE: ${rel} ---`)
    .join('\n\n');

  const prompt = [
    'TASK EXECUTION CONTEXT:',
    `- task_id: ${taskContext.task_id}`,
    `- agent_run_id: ${taskContext.agent_run_id}`,
    `- correlation_id: ${taskContext.correlation_id}`,
    '',
    `USER INSTRUCTION:\n${instruction}`,
    '',
    'CURRENT WORKSPACE FILES:',
    fileBlocks || '(empty workspace)',
  ].join('\n');

  const endpoint = `${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [
          {
            text: [
              'You are a precise software engineering agent running on a Cloudflare Worker control plane.',
              'Return ONLY valid JSON matching the schema with minimal, complete file edits and unit tests.',
              'Use real \\n newlines and trailing newline. Never touch .env, .git, or node_modules.',
              'Use Simplified Chinese for summary, plan, and rationale if the instruction is in Chinese.',
            ].join('\n'),
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            summary: { type: 'STRING' },
            plan: { type: 'ARRAY', items: { type: 'STRING' } },
            verify_command: { type: 'STRING', enum: [...ALLOWED_VERIFY_COMMANDS] },
            edits: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  path: { type: 'STRING' },
                  action: { type: 'STRING', enum: ['write', 'delete'] },
                  rationale: { type: 'STRING' },
                  content: { type: 'STRING' },
                },
                required: ['path', 'action', 'rationale', 'content'],
              },
            },
          },
          required: ['summary', 'plan', 'verify_command', 'edits'],
        },
      },
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new WorkerSliceError(
      ERROR_CODES.AI_PROVIDER_ERROR,
      `Gemini REST API (${model}) failed (HTTP ${res.status}): ${redactText(text.slice(0, 240), apiKey)}`,
      { status: 502 }
    );
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new WorkerSliceError(ERROR_CODES.AI_SCHEMA_INVALID, `Invalid Gemini envelope JSON: ${err.message}`, { status: 502 });
  }
  const rawOutput = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!rawOutput.trim()) {
    throw new WorkerSliceError(ERROR_CODES.AI_SCHEMA_INVALID, 'Gemini returned empty output text.', { status: 502 });
  }
  let parsed;
  try {
    parsed = JSON.parse(rawOutput);
  } catch (err) {
    throw new WorkerSliceError(ERROR_CODES.AI_SCHEMA_INVALID, `Gemini returned invalid JSON payload: ${err.message}`, { status: 502 });
  }
  if (!parsed || !Array.isArray(parsed.edits) || parsed.edits.length === 0) {
    throw new WorkerSliceError(ERROR_CODES.AI_SCHEMA_INVALID, 'Model output must contain non-empty edits array.', { status: 422 });
  }
  const seen = new Set();
  const edits = parsed.edits.map((edit) => {
    const cleanPath = normalizeAndValidateRelPath(edit?.path);
    if (seen.has(cleanPath)) {
      throw new WorkerSliceError(ERROR_CODES.AI_SCHEMA_INVALID, `Duplicate edit path: ${cleanPath}`, { status: 422 });
    }
    seen.add(cleanPath);
    const action = edit?.action === 'delete' ? 'delete' : 'write';
    if (action === 'write' && typeof edit?.content !== 'string') {
      throw new WorkerSliceError(ERROR_CODES.AI_SCHEMA_INVALID, `Missing content for ${cleanPath}`, { status: 422 });
    }
    return {
      path: cleanPath,
      action,
      rationale: String(edit?.rationale || '').trim(),
      content: action === 'write' ? edit.content : '',
    };
  });
  return {
    provider: 'google-gemini-rest',
    model,
    summary: String(parsed.summary || '').trim(),
    plan: Array.isArray(parsed.plan) ? parsed.plan.map(String) : [],
    verifyCommand: ALLOWED_VERIFY_COMMANDS.includes(parsed.verify_command) ? parsed.verify_command : 'node --test',
    edits,
  };
}

async function stageBranchCommitViaGitHubApi(fetchImpl, gh, { branchName, edits, message }) {
  const basePath = `/repos/${encodeURIComponent(gh.repo.owner)}/${encodeURIComponent(gh.repo.repo)}`;
  const refPath = `${basePath}/git/ref/heads/${gh.baseBranch.split('/').map(encodeURIComponent).join('/')}`;
  const refRes = await githubFetch(fetchImpl, gh.token, refPath, { allowStatuses: [404, 409] });
  if (!refRes.ok || !refRes.json?.object?.sha) {
    throw new WorkerSliceError(
      ERROR_CODES.EXECUTOR_REMOTE_NOT_CONFIGURED,
      `Base branch "${gh.baseBranch}" not found on ${gh.repo.fullName}. Remote trial repo needs an initial commit before Worker staging.`,
      { status: 409 }
    );
  }
  const baseCommitSha = String(refRes.json.object.sha);
  const baseCommit = (await githubFetch(fetchImpl, gh.token, `${basePath}/git/commits/${baseCommitSha}`)).json;
  const baseTreeSha = baseCommit?.tree?.sha;
  if (!baseTreeSha) {
    throw new WorkerSliceError(ERROR_CODES.GITHUB_API_ERROR, 'Missing base tree SHA from GitHub commit.', { status: 502 });
  }

  const treeEntries = [];
  for (const edit of edits) {
    if (edit.action === 'delete') {
      treeEntries.push({ path: edit.path, mode: '100644', type: 'blob', sha: null });
    } else {
      const blob = (
        await githubFetch(fetchImpl, gh.token, `${basePath}/git/blobs`, {
          method: 'POST',
          body: { content: edit.content, encoding: 'utf-8' },
        })
      ).json;
      treeEntries.push({ path: edit.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
  }

  const newTree = (
    await githubFetch(fetchImpl, gh.token, `${basePath}/git/trees`, {
      method: 'POST',
      body: { base_tree: baseTreeSha, tree: treeEntries },
    })
  ).json;

  const newCommit = (
    await githubFetch(fetchImpl, gh.token, `${basePath}/git/commits`, {
      method: 'POST',
      body: { message, tree: newTree.sha, parents: [baseCommitSha] },
    })
  ).json;
  const commitSha = String(newCommit.sha);

  await githubFetch(fetchImpl, gh.token, `${basePath}/git/refs`, {
    method: 'POST',
    body: { ref: `refs/heads/${branchName}`, sha: commitSha },
  });

  // Confirm remote ref HEAD matches commitSha
  const verifyRef = (await githubFetch(fetchImpl, gh.token, `${basePath}/git/ref/heads/${branchName.split('/').map(encodeURIComponent).join('/')}`)).json;
  if (verifyRef?.object?.sha !== commitSha) {
    throw new WorkerSliceError(
      ERROR_CODES.GITHUB_SHA_MISMATCH,
      `Staged branch ${branchName} SHA mismatch: expected ${commitSha}, got ${verifyRef?.object?.sha}`,
      { status: 409 }
    );
  }
  return { baseCommitSha, commitSha, branchName };
}

async function dispatchRemoteVerification(fetchImpl, gh, { branchName, taskId, runId, verifyCommand }) {
  const basePath = `/repos/${encodeURIComponent(gh.repo.owner)}/${encodeURIComponent(gh.repo.repo)}`;
  const wfRes = await githubFetch(fetchImpl, gh.token, `${basePath}/actions/workflows/${encodeURIComponent(gh.workflowFile)}`, {
    allowStatuses: [404],
  });
  if (!wfRes.ok) {
    throw new WorkerSliceError(
      ERROR_CODES.EXECUTOR_REMOTE_NOT_CONFIGURED,
      `Workflow "${gh.workflowFile}" not found on ${gh.repo.fullName}. Add docs/templates/slice-verify.yml to .github/workflows/${gh.workflowFile} on ${gh.repo.fullName}@${gh.baseBranch}.`,
      { status: 503, details: { repo: gh.repo.fullName, workflow_file: gh.workflowFile } }
    );
  }
  await githubFetch(fetchImpl, gh.token, `${basePath}/actions/workflows/${encodeURIComponent(gh.workflowFile)}/dispatches`, {
    method: 'POST',
    body: {
      ref: branchName,
      inputs: {
        task_id: taskId,
        run_id: runId,
        verify_command: verifyCommand,
      },
    },
  });
  return { workflowFile: gh.workflowFile, dispatchedAt: new Date().toISOString() };
}

async function syncRemoteVerificationStatus(fetchImpl, kv, env, run, events) {
  if (run.state !== RUN_STATES.VERIFYING || !run.git?.commit_sha || !run.git?.branch) return { run, events, updated: false };
  const gh = requireGithubConfig(env);
  const basePath = `/repos/${encodeURIComponent(gh.repo.owner)}/${encodeURIComponent(gh.repo.repo)}`;
  const listUrl = `${basePath}/actions/runs?branch=${encodeURIComponent(run.git.branch)}&event=workflow_dispatch&per_page=5`;
  const runsResp = (await githubFetch(fetchImpl, gh.token, listUrl)).json;
  const matched = (runsResp?.workflow_runs || []).find(
    (r) => String(r.head_sha || '').toLowerCase() === String(run.git.commit_sha).toLowerCase()
  );
  if (!matched) return { run, events, updated: false };

  const pushEvent = (type, extra) => {
    const seq = events.length > 0 ? events[events.length - 1].seq + 1 : 1;
    events.push({ seq, type, timestamp: new Date().toISOString(), ...extra });
  };

  const prevVerification = run.verification || {};
  const prevRunId = prevVerification.actions_run_id || null;
  const nextVerification = {
    ...prevVerification,
    executor: 'github-actions-remote',
    executor_kind: 'github-actions-remote',
    command: run.verify_command,
    actions_run_id: matched.id,
    actions_run_url: matched.html_url,
    actions_status: matched.status,
    actions_conclusion: matched.conclusion || null,
  };

  if (matched.status !== 'completed') {
    const liveRun = { ...run, verification: nextVerification };
    if (prevRunId !== matched.id) {
      liveRun.updated_at = new Date().toISOString();
      await saveRun(kv, liveRun, events, { updateIndex: false });
      return { run: liveRun, events, updated: true };
    }
    return { run: liveRun, events, updated: false };
  }

  run.verification = nextVerification;
  run.updated_at = new Date().toISOString();

  let jobSummaryLines = [];
  const failedSteps = [];
  const failedJobIds = [];
  try {
    const jobsResp = (await githubFetch(fetchImpl, gh.token, `${basePath}/actions/runs/${matched.id}/jobs`)).json;
    for (const job of jobsResp?.jobs || []) {
      jobSummaryLines.push(`[actions] Job "${job.name}": ${job.conclusion || job.status}`);
      if (job.conclusion && job.conclusion !== 'success' && job.conclusion !== 'skipped') {
        failedJobIds.push(job.id);
      }
      for (const step of job.steps || []) {
        jobSummaryLines.push(`  - ${step.name}: ${step.conclusion || step.status}`);
        if (step.conclusion && step.conclusion !== 'success' && step.conclusion !== 'skipped') {
          failedSteps.push(`${job.name} / ${step.name} (${step.conclusion})`);
        }
      }
    }
    if (matched.conclusion !== 'success' && failedJobIds.length > 0) {
      try {
        const logRes = await fetchImpl(`${GITHUB_API_ORIGIN}${basePath}/actions/jobs/${failedJobIds[0]}/logs`, {
          headers: {
            Authorization: `Bearer ${gh.token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'agent-ops-control-tower-worker',
          },
          redirect: 'follow',
        });
        if (logRes.ok) {
          const rawLog = await logRes.text();
          const lines = rawLog.split(/\r?\n/).filter((l) => l.trim());
          const tail = lines.slice(-18);
          if (tail.length > 0) {
            jobSummaryLines.push('[actions] 失败日志摘录:');
            for (const l of tail) {
              jobSummaryLines.push(`  ${l.slice(0, 320)}`);
            }
          }
        }
      } catch {
        // Non-fatal: step summary already captured above
      }
    }
  } catch {
    jobSummaryLines.push(`[actions] Run #${matched.id} finished with conclusion=${matched.conclusion}`);
  }

  for (const line of jobSummaryLines) {
    pushEvent('log', { stream: matched.conclusion === 'success' ? 'stdout' : 'stderr', text: redactText(line, gh.token) });
  }

  if (matched.conclusion === 'success') {
    run.verification.passed = true;
    run.verification.exit_code = 0;
    const fp = await computeOperationFingerprint({
      taskId: run.task_id,
      correlationId: run.correlation_id,
      baseSnapshotHash: run.base_snapshot_hash,
      gitCommitSha: run.git.commit_sha,
      edits: run.diffs.map((d) => ({
        path: d.path,
        action: d.action,
        beforeSha256: d.before_sha256,
        afterSha256: d.after_sha256,
      })),
      verifyCommand: run.verify_command,
      verifyExitCode: 0,
    });
    run.approval = {
      status: 'pending',
      can_approve: true,
      operation_fingerprint: fp,
      requested_at: new Date().toISOString(),
      note: '远程 GitHub Actions 验证通过，已停在待审批（不自动合并）。',
    };
    run.state = RUN_STATES.AWAITING_APPROVAL;
    run.state_history.push({ from: RUN_STATES.VERIFYING, to: RUN_STATES.AWAITING_APPROVAL, at: run.updated_at, note: `Actions #${matched.id} success` });
    pushEvent('state', { from: RUN_STATES.VERIFYING, to: RUN_STATES.AWAITING_APPROVAL, note: `Actions #${matched.id} 验证通过，等待人工审批` });
    await appendAudit(kv, {
      agModule: 'AG-04',
      action: 'approval.requested',
      taskId: run.task_id,
      correlationId: run.correlation_id,
      agentRunId: run.id,
      operationFingerprint: fp,
      riskLevel: 'R1',
      summary: `Remote Actions #${matched.id} succeeded for ${run.git.commit_sha.slice(0, 12)}`,
    });
  } else {
    run.approval = null;
    run.verification.passed = false;
    run.verification.exit_code = 1;
    if (failedSteps.length > 0) run.verification.failed_steps = failedSteps;
    const stepDetail = failedSteps.length > 0 ? `；失败步骤：${failedSteps.join(', ')}` : '';
    run.error = {
      code: ERROR_CODES.EXECUTOR_FAILED,
      message: `GitHub Actions run #${matched.id} 失败（conclusion="${matched.conclusion}"${stepDetail}）`,
    };
    run.state = RUN_STATES.FAILED;
    run.state_history.push({ from: RUN_STATES.VERIFYING, to: RUN_STATES.FAILED, at: run.updated_at, note: run.error.message });
    pushEvent('state', { from: RUN_STATES.VERIFYING, to: RUN_STATES.FAILED, note: run.error.message });
    await appendAudit(kv, {
      agModule: 'AG-02',
      action: 'verify.failed',
      result: 'failure',
      taskId: run.task_id,
      correlationId: run.correlation_id,
      agentRunId: run.id,
      summary: run.error.message,
    });
  }

  await saveRun(kv, run, events);
  return { run, events, updated: true };
}

async function readJsonBody(request, maxBytes = 256 * 1024) {
  const raw = await request.text();
  if (raw.length > maxBytes) throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, 'Request body too large.', { status: 413 });
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, 'Invalid JSON body.', { status: 400 });
  }
}

function checkAccessAuth(request, env) {
  const required = String(env?.SLICE_ACCESS_TOKEN || '').trim();
  if (!required) return { enforced: false };
  const authHeader = String(request.headers.get('Authorization') || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const supplied = match ? match[1].trim() : '';
  if (!supplied || !timingSafeEqualString(supplied, required)) {
    throw new WorkerSliceError(
      ERROR_CODES.UNAUTHORIZED,
      'Unauthorized: valid Authorization: Bearer token required for /api/slice/*.',
      { status: 401 }
    );
  }
  return { enforced: true };
}

export async function handleSliceWorkerRequest(request, env, ctx, { fetchImpl = globalThis.fetch } = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/slice')) return null;

  const cors = buildCorsHeaders(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  try {
    const p = url.pathname;
    const method = (request.method || 'GET').toUpperCase();

    if (method === 'GET' && p === '/api/slice/status') {
      const hasKv = Boolean(env?.KV && typeof env.KV.get === 'function');
      const filesObj = hasKv ? await loadWorkspaceFiles(env.KV) : BASELINE_FILES;
      const ghStatus = getGithubStatus(env);
      const authRequired = Boolean(String(env?.SLICE_ACCESS_TOKEN || '').trim());
      return jsonResponse(
        {
          ok: true,
          runtime: 'cloudflare-worker',
          transport: 'polling',
          kv_configured: hasKv,
          auth_required: authRequired,
          ai_configured: Boolean(String(env?.GEMINI_API_KEY || '').trim()),
          ai_model: resolveSliceGeminiModel(env),
          executor_kind: 'github-actions-remote',
          github: ghStatus,
          allowed_verify_commands: [...ALLOWED_VERIFY_COMMANDS],
          trial_instruction: TRIAL_INSTRUCTION,
          workspace_files: Object.keys(filesObj).sort(),
          deferred_interfaces: DEFERRED_LAYER_INTERFACES,
        },
        200,
        cors
      );
    }

    checkAccessAuth(request, env);
    const kv = requireKv(env);

    if (method === 'GET' && p === '/api/slice/workspace/files') {
      const filesObj = await loadWorkspaceFiles(kv);
      const enc = new TextEncoder();
      return jsonResponse(
        {
          ok: true,
          files: Object.keys(filesObj)
            .sort()
            .map((relPath) => ({ path: relPath, bytes: enc.encode(filesObj[relPath]).byteLength })),
        },
        200,
        cors
      );
    }

    if (method === 'GET' && p === '/api/slice/workspace/file') {
      const cleanRel = normalizeAndValidateRelPath(url.searchParams.get('path') || '');
      const filesObj = await loadWorkspaceFiles(kv);
      if (!(cleanRel in filesObj)) {
        throw new WorkerSliceError(ERROR_CODES.RUN_NOT_FOUND, `File not found: ${cleanRel}`, { status: 404 });
      }
      return jsonResponse({ ok: true, path: cleanRel, content: filesObj[cleanRel] }, 200, cors);
    }

    if (method === 'POST' && p === '/api/slice/workspace/reset') {
      await kvPutJson(kv, 'slice:workspace:files', { ...BASELINE_FILES });
      await appendAudit(kv, { agModule: 'AG-06', action: 'workspace.reset', summary: 'KV sandbox workspace reset to baseline' });
      return jsonResponse({ ok: true }, 200, cors);
    }

    if (method === 'GET' && p === '/api/slice/audit') {
      const taskId = url.searchParams.get('task_id') || null;
      const events = (await kvGetJson(kv, 'slice:audit', [])) || [];
      const filtered = taskId ? events.filter((e) => e.task_id === taskId) : events;
      return jsonResponse({ ok: true, events: filtered.slice(0, 80) }, 200, cors);
    }

    if (method === 'GET' && p === '/api/slice/runs') {
      const index = (await kvGetJson(kv, 'slice:index', [])) || [];
      const runs = [];
      for (const item of index.slice(0, 20)) {
        const r = await kvGetJson(kv, `slice:run:${item.id}`, null);
        if (r) runs.push(sanitizeRun(r));
      }
      return jsonResponse({ ok: true, runs }, 200, cors);
    }

    if (method === 'POST' && p === '/api/slice/runs') {
      const body = await readJsonBody(request);
      const instruction = String(body.instruction || '').trim();
      if (!instruction) {
        throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, 'Instruction is required.', { status: 400 });
      }
      const verifyCommand = validateVerifyCommand(body.verify_command || 'node --test');
      const gh = requireGithubConfig(env);
      const filesObj = await loadWorkspaceFiles(kv);
      const baseSnapshotHash = await computeSnapshotHash(filesObj);

      const now = new Date().toISOString();
      const runId = newId('run');
      const taskId = newId('task');
      const correlationId = newId('corr');
      const branchName = `code/${taskId}`;

      const events = [];
      const pushEvent = (type, extra) => {
        events.push({ seq: events.length + 1, type, timestamp: new Date().toISOString(), ...extra });
      };

      const run = {
        id: runId,
        task_id: taskId,
        correlation_id: correlationId,
        runtime: 'cloudflare-worker',
        instruction,
        verify_command: verifyCommand,
        base_snapshot_hash: baseSnapshotHash,
        state: RUN_STATES.RECEIVED,
        state_history: [{ from: null, to: RUN_STATES.RECEIVED, at: now, note: 'Accepted by Worker' }],
        plan: [],
        summary: '',
        edits_meta: [],
        diffs: [],
        git: null,
        verification: null,
        approval: null,
        github_pr: null,
        error: null,
        created_at: now,
        updated_at: now,
      };
      pushEvent('state', { from: null, to: RUN_STATES.RECEIVED, note: 'Worker received instruction' });
      pushEvent('log', { stream: 'system', text: `[worker] task_id=${taskId} base_snapshot=${baseSnapshotHash.slice(0, 12)}` });

      try {
        // CONTEXT_BOUND -> PLANNED
        run.state = RUN_STATES.CONTEXT_BOUND;
        run.state_history.push({ from: RUN_STATES.RECEIVED, to: RUN_STATES.CONTEXT_BOUND, at: new Date().toISOString(), note: 'Bound KV workspace' });
        pushEvent('state', { from: RUN_STATES.RECEIVED, to: RUN_STATES.CONTEXT_BOUND, note: `Loaded ${Object.keys(filesObj).length} files from KV` });

        run.ai_model = resolveSliceGeminiModel(env);
        const aiResult = await callGeminiEditor(env, fetchImpl, {
          instruction,
          filesObj,
          taskContext: { task_id: taskId, agent_run_id: runId, correlation_id: correlationId },
        });
        run.plan = aiResult.plan;
        run.summary = aiResult.summary;
        run.verify_command = verifyCommand || aiResult.verifyCommand;
        run.ai_provider = aiResult.provider;
        run.ai_model = aiResult.model;
        run.state = RUN_STATES.PLANNED;
        run.state_history.push({ from: RUN_STATES.CONTEXT_BOUND, to: RUN_STATES.PLANNED, at: new Date().toISOString(), note: aiResult.summary });
        pushEvent('state', { from: RUN_STATES.CONTEXT_BOUND, to: RUN_STATES.PLANNED, note: aiResult.summary });
        pushEvent('log', { stream: 'system', text: `[ai] ${aiResult.provider}/${aiResult.model} planned ${aiResult.edits.length} file edit(s)` });

        // Compute diffs & store staged content
        const stagedFiles = {};
        const diffs = [];
        for (const edit of aiResult.edits) {
          const beforeText = edit.path in filesObj ? filesObj[edit.path] : null;
          const afterText = edit.action === 'delete' ? null : edit.content;
          const diff = buildUnifiedDiff(edit.path, beforeText, afterText);
          diffs.push({
            path: edit.path,
            action: edit.action,
            rationale: edit.rationale,
            before_sha256: beforeText === null ? null : await sha256Hex(beforeText),
            after_sha256: afterText === null ? null : await sha256Hex(afterText),
            additions: diff.additions,
            deletions: diff.deletions,
            truncated: diff.truncated,
            lines: diff.lines,
          });
          stagedFiles[edit.path] = { action: edit.action, content: edit.content };
        }
        run.diffs = diffs;
        run.staged_files = stagedFiles;
        run.state = RUN_STATES.EDITING;
        run.state_history.push({ from: RUN_STATES.PLANNED, to: RUN_STATES.EDITING, at: new Date().toISOString(), note: `Staging ${diffs.length} edits to ${branchName}` });
        pushEvent('state', { from: RUN_STATES.PLANNED, to: RUN_STATES.EDITING, note: `Staging to GitHub branch ${branchName}` });

        const gitRes = await stageBranchCommitViaGitHubApi(fetchImpl, gh, {
          branchName,
          edits: aiResult.edits,
          message: `feat(${taskId}): ${aiResult.summary || instruction.slice(0, 60)}`,
        });
        run.git = {
          branch: gitRes.branchName,
          base_sha: gitRes.baseCommitSha,
          base_commit_sha: gitRes.baseCommitSha,
          commit_sha: gitRes.commitSha,
          task_id: taskId,
          diff_text: formatUnifiedDiffText(diffs),
          git_diff: formatUnifiedDiffText(diffs),
        };
        pushEvent('log', { stream: 'system', text: `[git-api] Committed ${gitRes.commitSha.slice(0, 12)} on ${gitRes.branchName}` });

        // Dispatch GitHub Actions remote verification
        const dispatch = await dispatchRemoteVerification(fetchImpl, gh, {
          branchName: gitRes.branchName,
          taskId,
          runId,
          verifyCommand: run.verify_command,
        });
        run.verification = {
          executor: 'github-actions-remote',
          executor_kind: 'github-actions-remote',
          command: run.verify_command,
          workflow_file: dispatch.workflowFile,
          dispatched_at: dispatch.dispatchedAt,
          actions_status: 'queued',
          passed: null,
        };
        run.state = RUN_STATES.VERIFYING;
        run.state_history.push({ from: RUN_STATES.EDITING, to: RUN_STATES.VERIFYING, at: new Date().toISOString(), note: `Dispatched ${dispatch.workflowFile}` });
        pushEvent('state', { from: RUN_STATES.EDITING, to: RUN_STATES.VERIFYING, note: `已派发远程 GitHub Actions (${dispatch.workflowFile})，轮询等待结果...` });
        pushEvent('log', { stream: 'system', text: `[actions] Dispatched ${gh.repo.fullName}/${dispatch.workflowFile} on ${gitRes.branchName}` });
        run.updated_at = new Date().toISOString();

        await saveRun(kv, run, events);
        await appendAudit(kv, {
          agModule: 'AG-02',
          action: 'verify.dispatched',
          taskId,
          correlationId,
          agentRunId: runId,
          summary: `Staged ${gitRes.commitSha.slice(0, 12)} on ${gitRes.branchName} and dispatched ${dispatch.workflowFile}`,
        });

        return jsonResponse({ ok: true, run: sanitizeRun(run) }, 202, cors);
      } catch (err) {
        const code = err instanceof WorkerSliceError ? err.code : ERROR_CODES.EXECUTOR_FAILED;
        const msg = redactText(err?.message || String(err));
        const fromState = run.state;
        run.approval = null;
        run.state = RUN_STATES.FAILED;
        run.error = { code, message: msg };
        run.updated_at = new Date().toISOString();
        run.state_history.push({ from: fromState, to: RUN_STATES.FAILED, at: run.updated_at, note: msg });
        pushEvent('log', { stream: 'stderr', text: `[error:${code}] ${msg}` });
        pushEvent('state', { from: fromState, to: RUN_STATES.FAILED, note: msg });
        await saveRun(kv, run, events);
        await appendAudit(kv, {
          agModule: 'AG-02',
          action: 'run.failed',
          result: 'failure',
          taskId,
          correlationId,
          agentRunId: runId,
          summary: `${code}: ${msg}`,
        });
        const status = err instanceof WorkerSliceError ? err.status : 500;
        return jsonResponse({ ok: false, error: { code, message: msg }, run: sanitizeRun(run) }, status, cors);
      }
    }

    const match = p.match(/^\/api\/slice\/runs\/([^/]+)(?:\/(events|approve|reject|cancel|github-pr|sync-verify))?$/);
    if (match) {
      const [, rawRunId, action] = match;
      if (!RUN_ID_PATTERN.test(rawRunId)) {
        throw new WorkerSliceError(ERROR_CODES.INVALID_REQUEST, 'Invalid run id.', { status: 400 });
      }
      let run = await kvGetJson(kv, `slice:run:${rawRunId}`, null);
      if (!run) throw new WorkerSliceError(ERROR_CODES.RUN_NOT_FOUND, `Run not found: ${rawRunId}`, { status: 404 });
      let events = Array.isArray(run._events)
        ? run._events
        : (await kvGetJson(kv, `slice:events:${rawRunId}`, [])) || [];

      if ((!action && method === 'GET') || (action === 'sync-verify' && method === 'POST')) {
        if (run.state === RUN_STATES.VERIFYING) {
          ({ run, events } = await syncRemoteVerificationStatus(fetchImpl, kv, env, run, events));
        }
        return jsonResponse({ ok: true, run: sanitizeRun(run) }, 200, cors);
      }

      if (action === 'events' && method === 'GET') {
        if (run.state === RUN_STATES.VERIFYING) {
          ({ run, events } = await syncRemoteVerificationStatus(fetchImpl, kv, env, run, events));
        }
        const afterSeq = Math.max(0, Number(url.searchParams.get('after') || 0) || 0);
        const accept = String(request.headers.get('Accept') || '');
        const fresh = events.filter((ev) => ev.seq > afterSeq);

        if (accept.includes('text/event-stream') && url.searchParams.get('mode') !== 'poll') {
          const lines = fresh.map((ev) => `id: ${ev.seq}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
          if (TERMINAL_STATES.has(run.state) || run.state === RUN_STATES.AWAITING_APPROVAL) {
            lines.push(`event: done\ndata: ${JSON.stringify({ run_id: run.id, state: run.state })}\n\n`);
          }
          return new Response(lines.join(''), {
            status: 200,
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              ...cors,
            },
          });
        }
        return jsonResponse(
          {
            ok: true,
            mode: 'polling',
            run_id: run.id,
            state: run.state,
            terminal: TERMINAL_STATES.has(run.state),
            events: fresh,
            run: sanitizeRun(run),
          },
          200,
          cors
        );
      }

      if (action === 'approve' && method === 'POST') {
        if (run.state !== RUN_STATES.AWAITING_APPROVAL) {
          throw new WorkerSliceError(ERROR_CODES.RUN_INVALID_STATE, `Run is not awaiting approval (state=${run.state}).`, { status: 409 });
        }
        const body = await readJsonBody(request);
        const expected = run.approval?.operation_fingerprint;
        if (!expected || body.operation_fingerprint !== expected) {
          throw new WorkerSliceError(ERROR_CODES.POLICY_APPROVAL_MISMATCH, 'Operation fingerprint mismatch.', { status: 403 });
        }
        const currentFiles = await loadWorkspaceFiles(kv);
        const currentHash = await computeSnapshotHash(currentFiles);
        if (currentHash !== run.base_snapshot_hash) {
          throw new WorkerSliceError(ERROR_CODES.BASELINE_DRIFT, 'KV workspace baseline drifted since run started.', { status: 409 });
        }
        const updatedFiles = { ...currentFiles };
        for (const [rel, edit] of Object.entries(run.staged_files || {})) {
          if (edit.action === 'delete') delete updatedFiles[rel];
          else updatedFiles[rel] = edit.content;
        }
        await kvPutJson(kv, 'slice:workspace:files', updatedFiles);
        run.approval = { ...run.approval, status: 'approved', decided_at: new Date().toISOString() };
        run.state = RUN_STATES.APPROVED;
        run.updated_at = new Date().toISOString();
        run.state_history.push({ from: RUN_STATES.AWAITING_APPROVAL, to: RUN_STATES.APPROVED, at: run.updated_at, note: 'Approved and committed to KV workspace' });
        events.push({ seq: (events.at(-1)?.seq || 0) + 1, type: 'state', timestamp: run.updated_at, from: RUN_STATES.AWAITING_APPROVAL, to: RUN_STATES.APPROVED, note: '已批准并写入 KV 基线工作区' });
        await saveRun(kv, run, events);
        await appendAudit(kv, {
          agModule: 'AG-04',
          action: 'workspace.edits_committed',
          taskId: run.task_id,
          correlationId: run.correlation_id,
          agentRunId: run.id,
          operationFingerprint: expected,
          summary: `Committed ${Object.keys(run.staged_files || {}).length} staged edits to KV workspace`,
        });
        return jsonResponse({ ok: true, run: sanitizeRun(run) }, 200, cors);
      }

      if (action === 'reject' && method === 'POST') {
        if (run.state !== RUN_STATES.AWAITING_APPROVAL) {
          throw new WorkerSliceError(ERROR_CODES.RUN_INVALID_STATE, `Run is not awaiting approval (state=${run.state}).`, { status: 409 });
        }
        const body = await readJsonBody(request);
        const reason = String(body.reason || 'Rejected by user').trim();
        run.approval = { ...(run.approval || {}), status: 'rejected', reason, decided_at: new Date().toISOString() };
        run.state = RUN_STATES.REJECTED;
        run.updated_at = new Date().toISOString();
        run.state_history.push({ from: RUN_STATES.AWAITING_APPROVAL, to: RUN_STATES.REJECTED, at: run.updated_at, note: reason });
        events.push({ seq: (events.at(-1)?.seq || 0) + 1, type: 'state', timestamp: run.updated_at, from: RUN_STATES.AWAITING_APPROVAL, to: RUN_STATES.REJECTED, note: reason });
        await saveRun(kv, run, events);
        await appendAudit(kv, { agModule: 'AG-04', action: 'approval.rejected', taskId: run.task_id, agentRunId: run.id, summary: reason });
        return jsonResponse({ ok: true, run: sanitizeRun(run) }, 200, cors);
      }

      if (action === 'cancel' && method === 'POST') {
        if (TERMINAL_STATES.has(run.state)) {
          return jsonResponse({ ok: true, result: { cancelled: false, state: run.state } }, 200, cors);
        }
        const prev = run.state;
        run.state = RUN_STATES.CANCELLED;
        run.updated_at = new Date().toISOString();
        run.state_history.push({ from: prev, to: RUN_STATES.CANCELLED, at: run.updated_at, note: 'Cancelled by user' });
        events.push({ seq: (events.at(-1)?.seq || 0) + 1, type: 'state', timestamp: run.updated_at, from: prev, to: RUN_STATES.CANCELLED, note: '用户取消运行' });
        await saveRun(kv, run, events);
        return jsonResponse({ ok: true, result: { cancelled: true, state: run.state } }, 200, cors);
      }

      if (action === 'github-pr' && method === 'POST') {
        if (!run.git?.branch || !run.git?.commit_sha) {
          throw new WorkerSliceError(ERROR_CODES.RUN_INVALID_STATE, 'Run has no staged Git commit yet.', { status: 409 });
        }
        const gh = requireGithubConfig(env);
        const basePath = `/repos/${encodeURIComponent(gh.repo.owner)}/${encodeURIComponent(gh.repo.repo)}`;
        const branch = run.git.branch;
        if (!branch.startsWith('code/')) {
          throw new WorkerSliceError(ERROR_CODES.POLICY_PATH_DENIED, 'Only code/* branches may open PRs.', { status: 403 });
        }
        const created = (
          await githubFetch(fetchImpl, gh.token, `${basePath}/pulls`, {
            method: 'POST',
            body: {
              title: `[Slice] ${run.task_id}: ${String(run.summary || run.instruction).slice(0, 80)}`,
              head: branch,
              base: gh.baseBranch,
              body: `task_id: \`${run.task_id}\`\ncommit_sha: \`${run.git.commit_sha}\`\n\nAuto-created by Cloudflare Worker control plane. **Never auto-merged.**`,
            },
          })
        ).json;
        const fetched = (await githubFetch(fetchImpl, gh.token, `${basePath}/pulls/${created.number}`)).json;
        const prHeadSha = String(fetched?.head?.sha || '');
        const shaMatch = prHeadSha.toLowerCase() === run.git.commit_sha.toLowerCase();
        run.github_pr = {
          repo: gh.repo.fullName,
          branch,
          code_branch: branch,
          base_branch: gh.baseBranch,
          pr_number: fetched.number,
          pr_url: fetched.html_url || `${GITHUB_WEB_ORIGIN}/${gh.repo.fullName}/pull/${fetched.number}`,
          local_commit_sha: run.git.commit_sha,
          pr_head_sha: prHeadSha,
          sha_match: shaMatch,
          merged: Boolean(fetched.merged),
        };
        run.updated_at = new Date().toISOString();
        await saveRun(kv, run, events);
        await appendAudit(kv, {
          agModule: 'AG-06',
          action: 'github.pr_opened',
          taskId: run.task_id,
          agentRunId: run.id,
          summary: `Opened PR #${fetched.number} on ${gh.repo.fullName}; sha_match=${shaMatch}; merged=${Boolean(fetched.merged)}`,
        });
        return jsonResponse({ ok: true, run: sanitizeRun(run) }, 200, cors);
      }
    }

    return jsonResponse({ ok: false, error: { code: 'NOT_FOUND', message: `Route not found: ${method} ${p}` } }, 404, cors);
  } catch (error) {
    const status = error instanceof WorkerSliceError ? error.status : 500;
    const code = error instanceof WorkerSliceError ? error.code : 'INTERNAL_ERROR';
    const message = redactText(error?.message || 'Internal Server Error');
    return jsonResponse({ ok: false, error: { code, message, details: error?.details } }, status, cors);
  }
}

function sanitizeRun(run) {
  if (!run) return null;
  const { staged_files: _staged, _events: _ev, ...publicRun } = run;
  const edits = Array.isArray(publicRun.edits)
    ? publicRun.edits
    : (publicRun.diffs || []).map((d) => ({
        path: d.path,
        action: d.action,
        rationale: d.rationale,
        afterSha256: d.after_sha256,
        diff: {
          lines: d.lines || [],
          additions: d.additions || 0,
          deletions: d.deletions || 0,
          truncated: Boolean(d.truncated),
        },
      }));
  return { ...publicRun, edits };
}
