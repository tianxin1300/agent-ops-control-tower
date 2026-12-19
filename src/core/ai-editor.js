import { GoogleGenAI } from '@google/genai';
import { ERROR_CODES, SliceError } from '../contracts/ueap.js';
import { ALLOWED_VERIFY_COMMANDS, normalizeAndValidateRelPath } from './policy.js';

export const DEFAULT_SLICE_MODEL = 'gemini-3.5-flash-lite';

export function getSliceModel() {
  const raw = String(process.env.SLICE_GEMINI_MODEL ?? '').trim().replace(/^models\//i, '');
  return raw || DEFAULT_SLICE_MODEL;
}

const EDIT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Concise summary of what was changed.' },
    plan: {
      type: 'array',
      items: { type: 'string' },
      description: 'Ordered short execution steps.',
    },
    verify_command: {
      type: 'string',
      enum: Object.keys(ALLOWED_VERIFY_COMMANDS),
      description: 'Verification command from the allowlist.',
    },
    edits: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path inside the workspace.' },
          action: { type: 'string', enum: ['write', 'delete'] },
          rationale: { type: 'string', description: 'Why this file is edited.' },
          content: { type: 'string', description: 'Full new UTF-8 file content for action=write (preserve proper multi-line indentation using \\n newlines and a trailing newline; never minify onto one line); empty string for delete.' },
        },
        required: ['path', 'action', 'rationale', 'content'],
      },
      description: 'Complete file edits to apply to the isolated staging workspace.',
    },
  },
  required: ['summary', 'plan', 'verify_command', 'edits'],
};

let cachedClient = null;
let cachedKey = null;

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!apiKey) {
    throw new SliceError(
      ERROR_CODES.AI_KEY_MISSING,
      'GEMINI_API_KEY is not configured in the server environment. Real AI execution failed closed (no mock fallback).',
      { status: 503 }
    );
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export function isAiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

/**
 * Invokes the real Gemini Interactions API server-side to plan and produce structured file edits.
 * Strictly NO mock fallback: missing key, upstream errors, or invalid edit schemas fail closed.
 */
export async function generateFileEdits({ instruction, filesMap, taskContext = null, signal }) {
  const ai = getGeminiClient();

  if (signal?.aborted) {
    throw new SliceError(ERROR_CODES.RUN_CANCELLED, 'Run cancelled before AI invocation.', { status: 499 });
  }

  const fileBlocks = [...filesMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([relPath, content]) => `--- FILE: ${relPath} ---\n${content}\n--- END FILE: ${relPath} ---`)
    .join('\n\n');

  const systemInstruction = [
    'You are a precise local-first software engineering agent running inside a sandboxed Node.js 22 workspace.',
    'Given the user instruction and the complete current workspace files, produce the minimal, correct file edits needed to satisfy the instruction AND keep all tests passing.',
    'Rules:',
    '1. Return ONLY valid JSON matching the required schema.',
    '2. For action="write", include the COMPLETE updated file content (never truncate or use placeholders like "...").',
    '3. Keep paths relative to the workspace root. Never touch .env, .git, or node_modules.',
    '4. Always choose verify_command from the provided enum (prefer "node --test").',
    '5. When adding functionality, also add or update unit tests in the test/ directory so verification proves the change.',
    '6. Respond in Simplified Chinese for summary, plan, and rationale if the user instruction is in Chinese.',
    '7. Preserve clean multi-line formatting and original indentation using real \\n newline characters (do NOT collapse code onto a single line). End every non-empty file with a trailing newline.',
  ].join('\n');

  const taskBlock = taskContext
    ? [
        'TASK EXECUTION CONTEXT (use these exact real identifiers when requested):',
        `- task_id: ${taskContext.task_id || ''}`,
        `- agent_run_id: ${taskContext.agent_run_id || ''}`,
        `- correlation_id: ${taskContext.correlation_id || ''}`,
        `- base_commit_sha: ${taskContext.base_commit_sha || ''}`,
        `- branch: ${taskContext.branch || ''}`,
        '',
      ].join('\n')
    : '';

  const prompt = [
    taskBlock,
    `USER INSTRUCTION:\n${instruction}`,
    '',
    'CURRENT WORKSPACE FILES:',
    fileBlocks || '(empty workspace)',
  ].filter(Boolean).join('\n');

  const model = getSliceModel();
  let interaction;
  try {
    interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input: prompt,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: EDIT_RESPONSE_SCHEMA,
      },
    });
  } catch (error) {
    if (signal?.aborted) {
      throw new SliceError(ERROR_CODES.RUN_CANCELLED, 'Run cancelled during AI invocation.', { status: 499 });
    }
    throw new SliceError(
      ERROR_CODES.AI_PROVIDER_ERROR,
      `Gemini API call failed: ${error?.message || String(error)}`,
      { status: 502 }
    );
  }

  const rawText = interaction?.output_text?.trim();
  if (!rawText) {
    throw new SliceError(
      ERROR_CODES.AI_SCHEMA_INVALID,
      'Model returned empty output_text.',
      { status: 502 }
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (error) {
    throw new SliceError(
      ERROR_CODES.AI_SCHEMA_INVALID,
      `Model returned invalid JSON: ${error.message}`,
      { status: 502, details: { rawPreview: rawText.slice(0, 400) } }
    );
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.edits) || parsed.edits.length === 0) {
    throw new SliceError(
      ERROR_CODES.AI_SCHEMA_INVALID,
      'Model output must include a non-empty edits array.',
      { status: 422, details: { parsedSummary: parsed?.summary || '' } }
    );
  }

  const seenPaths = new Set();
  const normalizedEdits = parsed.edits.map((edit) => {
    const cleanPath = normalizeAndValidateRelPath(edit?.path);
    if (seenPaths.has(cleanPath)) {
      throw new SliceError(
        ERROR_CODES.AI_SCHEMA_INVALID,
        `Duplicate edit path returned by model: "${cleanPath}"`,
        { status: 422 }
      );
    }
    seenPaths.add(cleanPath);
    const action = edit?.action === 'delete' ? 'delete' : 'write';
    if (action === 'write' && typeof edit?.content !== 'string') {
      throw new SliceError(
        ERROR_CODES.AI_SCHEMA_INVALID,
        `Missing string content for write edit: "${cleanPath}"`,
        { status: 422 }
      );
    }
    return {
      path: cleanPath,
      action,
      rationale: String(edit?.rationale || '').trim(),
      content: action === 'write' ? edit.content : '',
    };
  });

  const verifyCommand = ALLOWED_VERIFY_COMMANDS[parsed.verify_command]
    ? parsed.verify_command
    : 'node --test';

  return {
    provider: 'google-gemini',
    model,
    summary: String(parsed.summary || '').trim(),
    plan: Array.isArray(parsed.plan) ? parsed.plan.map((s) => String(s)) : [],
    verifyCommand,
    edits: normalizedEdits,
  };
}
