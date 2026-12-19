import path from 'node:path';
import { ERROR_CODES, SliceError } from '../contracts/ueap.js';

const FORBIDDEN_SEGMENTS = new Set(['.git', 'node_modules', '.slice-runtime']);
const FORBIDDEN_BASENAMES = [/^\.env($|\.)/i, /\.pem$/i, /\.key$/i, /^id_rsa/i];

/**
 * Strict path guard ensuring every AI edit or read stays strictly inside the sandbox root.
 */
export function normalizeAndValidateRelPath(rawPath) {
  const input = String(rawPath || '').replace(/\\/g, '/').trim();
  if (!input || input.includes('\0')) {
    throw new SliceError(ERROR_CODES.POLICY_PATH_DENIED, `Invalid file path: "${rawPath}"`, { status: 403 });
  }
  if (input.startsWith('/') || /^[A-Za-z]:/.test(input)) {
    throw new SliceError(ERROR_CODES.POLICY_PATH_DENIED, `Absolute paths are denied: "${input}"`, { status: 403 });
  }
  const normalized = path.posix.normalize(input).replace(/^\.\//, '');
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    throw new SliceError(ERROR_CODES.POLICY_PATH_DENIED, `Path traversal denied: "${input}"`, { status: 403 });
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '..' || FORBIDDEN_SEGMENTS.has(seg)) {
      throw new SliceError(ERROR_CODES.POLICY_PATH_DENIED, `Protected directory denied: "${normalized}"`, { status: 403 });
    }
  }
  const base = segments.at(-1);
  if (FORBIDDEN_BASENAMES.some((re) => re.test(base))) {
    throw new SliceError(ERROR_CODES.POLICY_PATH_DENIED, `Sensitive file denied: "${normalized}"`, { status: 403 });
  }
  return normalized;
}

export function resolveSafeWorkspacePath(rootDir, relPath) {
  const cleanRel = normalizeAndValidateRelPath(relPath);
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(absRoot, cleanRel);
  if (absTarget !== absRoot && !absTarget.startsWith(absRoot + path.sep)) {
    throw new SliceError(ERROR_CODES.POLICY_PATH_DENIED, `Resolved path escaped sandbox: "${relPath}"`, { status: 403 });
  }
  return { cleanRel, absTarget };
}

/**
 * Strict allowlist of executor verification commands (shell: false).
 * Prevents arbitrary shell command execution from model output.
 */
export const ALLOWED_VERIFY_COMMANDS = Object.freeze({
  'node --test': { command: process.execPath, args: ['--test'] },
  'npm test': { command: 'npm', args: ['test'] },
});

export function resolveVerifyCommand(requested) {
  const key = String(requested || 'node --test').trim();
  const entry = ALLOWED_VERIFY_COMMANDS[key];
  if (!entry) {
    throw new SliceError(
      ERROR_CODES.POLICY_COMMAND_DENIED,
      `Verification command not in allowlist: "${key}". Allowed: ${Object.keys(ALLOWED_VERIFY_COMMANDS).join(', ')}`,
      { status: 403, details: { requested: key, allowed: Object.keys(ALLOWED_VERIFY_COMMANDS) } }
    );
  }
  return { id: key, ...entry };
}
