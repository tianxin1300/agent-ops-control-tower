import crypto from 'node:crypto';

export const UEAP_PROTOCOL_VERSION = '1.0.0-slice1';

export const RUN_STATES = Object.freeze({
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

export const TERMINAL_STATES = new Set([
  RUN_STATES.APPROVED,
  RUN_STATES.REJECTED,
  RUN_STATES.FAILED,
  RUN_STATES.CANCELLED,
  RUN_STATES.TIMED_OUT,
]);

export const ALLOWED_TRANSITIONS = Object.freeze({
  [RUN_STATES.RECEIVED]: new Set([RUN_STATES.CONTEXT_BOUND, RUN_STATES.FAILED, RUN_STATES.CANCELLED, RUN_STATES.TIMED_OUT]),
  [RUN_STATES.CONTEXT_BOUND]: new Set([RUN_STATES.PLANNED, RUN_STATES.FAILED, RUN_STATES.CANCELLED, RUN_STATES.TIMED_OUT]),
  [RUN_STATES.PLANNED]: new Set([RUN_STATES.EDITING, RUN_STATES.FAILED, RUN_STATES.CANCELLED, RUN_STATES.TIMED_OUT]),
  [RUN_STATES.EDITING]: new Set([RUN_STATES.VERIFYING, RUN_STATES.FAILED, RUN_STATES.CANCELLED, RUN_STATES.TIMED_OUT]),
  [RUN_STATES.VERIFYING]: new Set([RUN_STATES.AWAITING_APPROVAL, RUN_STATES.FAILED, RUN_STATES.CANCELLED, RUN_STATES.TIMED_OUT]),
  [RUN_STATES.AWAITING_APPROVAL]: new Set([RUN_STATES.APPROVED, RUN_STATES.REJECTED, RUN_STATES.CANCELLED]),
  [RUN_STATES.APPROVED]: new Set(),
  [RUN_STATES.REJECTED]: new Set(),
  [RUN_STATES.FAILED]: new Set(),
  [RUN_STATES.CANCELLED]: new Set(),
  [RUN_STATES.TIMED_OUT]: new Set(),
});

export const ERROR_CODES = Object.freeze({
  INVALID_REQUEST: 'INVALID_REQUEST',
  AI_KEY_MISSING: 'AI_KEY_MISSING',
  AI_PROVIDER_ERROR: 'AI_PROVIDER_ERROR',
  AI_SCHEMA_INVALID: 'AI_SCHEMA_INVALID',
  POLICY_PATH_DENIED: 'POLICY_PATH_DENIED',
  POLICY_COMMAND_DENIED: 'POLICY_COMMAND_DENIED',
  POLICY_APPROVAL_MISMATCH: 'POLICY_APPROVAL_MISMATCH',
  EXECUTOR_TIMEOUT: 'EXECUTOR_TIMEOUT',
  EXECUTOR_FAILED: 'EXECUTOR_FAILED',
  RUN_CANCELLED: 'RUN_CANCELLED',
  RUN_NOT_FOUND: 'RUN_NOT_FOUND',
  RUN_INVALID_STATE: 'RUN_INVALID_STATE',
  BASELINE_DRIFT: 'BASELINE_DRIFT',
  AUDIT_WRITE_FAILED: 'AUDIT_WRITE_FAILED',
  GITHUB_CONFIG_MISSING: 'GITHUB_CONFIG_MISSING',
  GITHUB_API_ERROR: 'GITHUB_API_ERROR',
  GITHUB_SHA_MISMATCH: 'GITHUB_SHA_MISMATCH',
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
});

export class SliceError extends Error {
  constructor(code, message, { status = 400, details = undefined } = {}) {
    super(message);
    this.name = 'SliceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function assertValidTransition(fromState, toState) {
  const allowed = ALLOWED_TRANSITIONS[fromState];
  if (!allowed || !allowed.has(toState)) {
    throw new SliceError(
      ERROR_CODES.RUN_INVALID_STATE,
      `Illegal state transition: ${fromState} -> ${toState}`,
      { status: 409, details: { fromState, toState } }
    );
  }
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function createTaskEnvelope({
  instruction,
  workspaceRoot,
  verifyCommand,
  actor = { type: 'user', id: 'local-owner', role: 'owner' },
  entrypoint = 'web_chat_slice1',
  deadlineMs = 120_000,
  parentTaskId = null,
}) {
  const now = new Date().toISOString();
  return {
    protocol_version: UEAP_PROTOCOL_VERSION,
    task_id: newId('task'),
    parent_task_id: parentTaskId,
    correlation_id: newId('corr'),
    agent_run_id: newId('run'),
    actor: Object.freeze({ ...actor }),
    entrypoint,
    instruction: String(instruction || '').trim(),
    resource_scope: {
      workspace_root: workspaceRoot,
      verify_command: verifyCommand,
    },
    deadline_ms: deadlineMs,
    created_at: now,
  };
}
