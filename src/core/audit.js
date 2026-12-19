import fs from 'node:fs/promises';
import path from 'node:path';
import { ERROR_CODES, newId, SliceError } from '../contracts/ueap.js';

const SECRET_PATTERNS = [
  /(?:AIza[0-9A-Za-z\-_]{20,})/g,
  /(?:sk-[0-9A-Za-z\-_]{16,})/g,
  /(?:gh[pousr]_[0-9A-Za-z]{20,})/g,
  /(?:github_pat_[0-9A-Za-z_]{20,})/g,
  /(?:Bearer\s+)[0-9A-Za-z._\-]{12,}/gi,
  /(?:Basic\s+)[0-9A-Za-z+/=]{12,}/gi,
];

export function redactText(value) {
  let out = String(value ?? '');
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (match) => {
      if (/^bearer\s+/i.test(match)) return 'Bearer [REDACTED]';
      return '[REDACTED_SECRET]';
    });
  }
  return out;
}

function redactValue(value, depth = 0) {
  if (depth > 5) return '[TRUNCATED]';
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redactValue(item, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (/key|token|secret|password|cookie|authorization/i.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactValue(val, depth + 1);
      }
    }
    return out;
  }
  return value;
}

/**
 * Minimal append-only Audit Core for Slice 1 (JSONL).
 * Persists redacted events to disk before high-impact transitions; fails closed on write error.
 */
export class AuditLogger {
  constructor(runtimeDir) {
    this.runtimeDir = runtimeDir;
    this.auditFile = path.join(runtimeDir, 'audit.jsonl');
  }

  async append({
    agModule = 'AG-02',
    action,
    taskId = null,
    correlationId = null,
    agentRunId = null,
    actor = { type: 'system', id: 'slice1-local', role: 'runtime' },
    result = 'success',
    riskLevel = 'R0',
    summary = '',
    operationFingerprint = null,
    details = {},
  }) {
    const record = {
      schema_version: '1.0',
      event_id: newId('evt'),
      timestamp: new Date().toISOString(),
      ag_module: agModule,
      action,
      task_id: taskId,
      correlation_id: correlationId,
      agent_run_id: agentRunId,
      actor: redactValue(actor),
      result,
      risk_level: riskLevel,
      summary: redactText(summary).slice(0, 600),
      operation_fingerprint: operationFingerprint,
      details: redactValue(details),
    };

    try {
      await fs.mkdir(this.runtimeDir, { recursive: true });
      await fs.appendFile(this.auditFile, JSON.stringify(record) + '\n', 'utf8');
      return record;
    } catch (error) {
      throw new SliceError(
        ERROR_CODES.AUDIT_WRITE_FAILED,
        `Failed to persist audit event (${action}): ${error.message}`,
        { status: 500 }
      );
    }
  }

  async list({ limit = 80, taskId = null } = {}) {
    try {
      const content = await fs.readFile(this.auditFile, 'utf8');
      const lines = content.split('\n').filter(Boolean);
      const parsed = [];
      for (let i = lines.length - 1; i >= 0 && parsed.length < limit; i -= 1) {
        try {
          const item = JSON.parse(lines[i]);
          if (taskId && item.task_id !== taskId) continue;
          parsed.push(item);
        } catch {
          // Ignore malformed trailing line
        }
      }
      return parsed;
    } catch (error) {
      if (error && error.code === 'ENOENT') return [];
      throw error;
    }
  }
}
