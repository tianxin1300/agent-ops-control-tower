import path from 'node:path';
import fs from 'node:fs/promises';
import { DEFERRED_LAYER_INTERFACES } from './contracts/interfaces.js';
import { ERROR_CODES, SliceError, TERMINAL_STATES } from './contracts/ueap.js';
import { DEFAULT_SLICE_MODEL, isAiConfigured } from './core/ai-editor.js';
import { SlicePipeline, sanitizeRunForClient } from './core/pipeline.js';
import { ALLOWED_VERIFY_COMMANDS, resolveSafeWorkspacePath } from './core/policy.js';
import { readWorkspaceMap, resetSandboxWorkspace, TRIAL_INSTRUCTION } from './core/sandbox.js';
import { getGithubConfigStatus } from './core/github-pr.js';
import { publishFullAppToMain } from './core/github-sync.js';

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new SliceError(ERROR_CODES.INVALID_REQUEST, 'Request body too large', { status: 413 });
    chunks.push(chunk);
  }
  if (total === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new SliceError(ERROR_CODES.INVALID_REQUEST, 'Invalid JSON body', { status: 400 });
  }
}

export function createSliceHandler({ rootDir }) {
  const workspaceDir = path.join(rootDir, '.slice-workspace');
  const runtimeDir = path.join(rootDir, '.slice-runtime');
  const pipeline = new SlicePipeline({ workspaceDir, runtimeDir });

  return async function handleSliceRequest(req, res, url) {
    if (!url.pathname.startsWith('/api/slice')) return false;

    try {
      await pipeline.init();
      const method = (req.method || 'GET').toUpperCase();
      const p = url.pathname;

      if (method === 'GET' && p === '/api/slice/status') {
        const filesMap = await readWorkspaceMap(workspaceDir);
        sendJson(res, 200, {
          ok: true,
          runtime: 'node-local-first',
          ai_configured: isAiConfigured(),
          ai_model: DEFAULT_SLICE_MODEL,
          executor_kind: pipeline.executor.kind,
          github: getGithubConfigStatus(),
          allowed_verify_commands: Object.keys(ALLOWED_VERIFY_COMMANDS),
          trial_instruction: TRIAL_INSTRUCTION,
          workspace_files: [...filesMap.keys()].sort(),
          deferred_interfaces: DEFERRED_LAYER_INTERFACES,
        });
        return true;
      }

      if (method === 'GET' && p === '/api/slice/workspace/files') {
        const filesMap = await readWorkspaceMap(workspaceDir);
        sendJson(res, 200, {
          ok: true,
          files: [...filesMap.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([relPath, content]) => ({ path: relPath, bytes: Buffer.byteLength(content, 'utf8') })),
        });
        return true;
      }

      if (method === 'GET' && p === '/api/slice/workspace/file') {
        const reqPath = url.searchParams.get('path') || '';
        const { cleanRel, absTarget } = resolveSafeWorkspacePath(workspaceDir, reqPath);
        const content = await fs.readFile(absTarget, 'utf8');
        sendJson(res, 200, { ok: true, path: cleanRel, content });
        return true;
      }

      if (method === 'POST' && p === '/api/slice/workspace/reset') {
        await resetSandboxWorkspace(workspaceDir);
        await pipeline.audit.append({
          agModule: 'AG-06',
          action: 'workspace.reset',
          summary: 'Sandbox workspace reset to baseline files',
        });
        sendJson(res, 200, { ok: true });
        return true;
      }

      if (method === 'GET' && p === '/api/slice/audit') {
        const taskId = url.searchParams.get('task_id') || null;
        const events = await pipeline.audit.list({ limit: 80, taskId });
        sendJson(res, 200, { ok: true, events });
        return true;
      }

      if (method === 'GET' && p === '/api/slice/runs') {
        sendJson(res, 200, { ok: true, runs: pipeline.listRuns().map(sanitizeRunForClient) });
        return true;
      }

      if (method === 'POST' && p === '/api/slice/github/sync-main') {
        const body = await readJsonBody(req);
        if (body.confirm_main_sync !== true) {
          throw new SliceError(
            ERROR_CODES.INVALID_REQUEST,
            'Explicit confirm_main_sync: true is required to push full app code to main.',
            { status: 400 }
          );
        }
        const commitMessage = String(body.commit_message || '').trim() || 'feat: publish full openmanus-v2 application code and handoff ledger';
        const result = await publishFullAppToMain({
          rootDir,
          includeWorkflows: body.include_workflows === true,
          commitMessage,
        });
        await pipeline.audit.append({
          agModule: 'AG-06',
          action: 'github.main_synced',
          actor: { type: 'user', id: 'local-owner', role: 'owner' },
          result: 'success',
          riskLevel: 'R2',
          summary: `Synced full app (${result.file_count} files) to ${result.repo}@${result.branch} (${result.commit_sha.slice(0, 12)}); sha_match=${result.sha_match}`,
          details: {
            repo: result.repo,
            branch: result.branch,
            parent_sha: result.parent_sha,
            commit_sha: result.commit_sha,
            remote_sha: result.remote_sha,
            sha_match: result.sha_match,
            file_count: result.file_count,
            skipped_workflows: result.skipped_workflows,
            changed: result.changed,
          },
        });
        sendJson(res, 200, { ok: true, sync: result });
        return true;
      }

      if (method === 'POST' && p === '/api/slice/runs') {
        const body = await readJsonBody(req);
        const run = await pipeline.startRun({
          instruction: body.instruction,
          verifyCommand: body.verify_command || 'node --test',
        });
        sendJson(res, 202, { ok: true, run: sanitizeRunForClient(run) });
        return true;
      }

      const runMatch = p.match(/^\/api\/slice\/runs\/([A-Za-z0-9_-]+)(?:\/(events|approve|reject|cancel|github-pr))?$/);
      if (runMatch) {
        const [, runId, action] = runMatch;

        if (!action && method === 'GET') {
          sendJson(res, 200, { ok: true, run: sanitizeRunForClient(pipeline.getRun(runId)) });
          return true;
        }

        if (action === 'events' && method === 'GET') {
          const run = pipeline.getRun(runId); // 404 if missing
          res.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            connection: 'keep-alive',
            'x-accel-buffering': 'no',
          });
          const writeEvent = (ev) => {
            if (res.writableEnded) return;
            res.write(`id: ${ev.seq}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
          };
          const replayed = pipeline.getEvents(runId);
          let maxReplayedSeq = 0;
          for (const ev of replayed) {
            if (ev.seq > maxReplayedSeq) maxReplayedSeq = ev.seq;
            writeEvent(ev);
          }
          if (TERMINAL_STATES.has(run.state)) {
            res.write(`event: done\ndata: ${JSON.stringify({ run_id: runId, state: run.state })}\n\n`);
            res.end();
            return true;
          }
          let unsub = () => {};
          let keepAlive = null;
          const finish = () => {
            if (keepAlive) clearInterval(keepAlive);
            keepAlive = null;
            unsub();
          };
          unsub = pipeline.subscribe(runId, (ev) => {
            if (ev.seq <= maxReplayedSeq) return;
            maxReplayedSeq = ev.seq;
            writeEvent(ev);
            if (ev.type === 'state' && TERMINAL_STATES.has(ev.to)) {
              if (!res.writableEnded) {
                res.write(`event: done\ndata: ${JSON.stringify({ run_id: runId, state: ev.to })}\n\n`);
                res.end();
              }
              finish();
            }
          });
          keepAlive = setInterval(() => {
            try {
              if (!res.writableEnded) res.write(': keep-alive\n\n');
            } catch {}
          }, 15_000);
          req.on('close', finish);
          return true;
        }

        if (action === 'approve' && method === 'POST') {
          const body = await readJsonBody(req);
          const updated = await pipeline.approveRun(runId, {
            operationFingerprint: body.operation_fingerprint,
          });
          sendJson(res, 200, { ok: true, run: sanitizeRunForClient(updated) });
          return true;
        }

        if (action === 'reject' && method === 'POST') {
          const body = await readJsonBody(req);
          const updated = await pipeline.rejectRun(runId, { reason: body.reason });
          sendJson(res, 200, { ok: true, run: sanitizeRunForClient(updated) });
          return true;
        }

        if (action === 'github-pr' && method === 'POST') {
          const body = await readJsonBody(req);
          const updated = await pipeline.publishRunToGithubPr(runId, {
            codeBranch: body.code_branch || null,
          });
          sendJson(res, 200, { ok: true, run: sanitizeRunForClient(updated) });
          return true;
        }

        if (action === 'cancel' && method === 'POST') {
          const result = await pipeline.cancelRun(runId);
          sendJson(res, 200, { ok: true, result });
          return true;
        }
      }

      sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: `Route not found: ${method} ${p}` } });
      return true;
    } catch (error) {
      const status = error instanceof SliceError ? error.status : 500;
      const code = error instanceof SliceError ? error.code : 'INTERNAL_ERROR';
      sendJson(res, status, { ok: false, error: { code, message: error.message || 'Internal Server Error', details: error.details } });
      return true;
    }
  };
}
