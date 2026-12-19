import fs from 'node:fs/promises';
import path from 'node:path';
import {
  assertValidTransition,
  createTaskEnvelope,
  ERROR_CODES,
  newId,
  RUN_STATES,
  sha256Hex,
  SliceError,
} from '../contracts/ueap.js';
import { AuditLogger, redactText } from './audit.js';
import { buildUnifiedDiff, computeOperationFingerprint, computeSnapshotHash } from './diff.js';
import { LocalNodeExecutor } from './executor.js';
import { generateFileEdits } from './ai-editor.js';
import { resolveSafeWorkspacePath, resolveVerifyCommand } from './policy.js';
import { ensureSandboxWorkspace, readWorkspaceMap } from './sandbox.js';
import {
  commitStagingChanges,
  commitWorkspaceChanges,
  createStagingGitRepo,
  ensureGitBaseline,
} from './git.js';
import { pushBranchAndOpenPr } from './github-pr.js';

/**
 * Single vertical-slice pipeline:
 *   RECEIVED -> CONTEXT_BOUND -> PLANNED -> EDITING -> VERIFYING -> AWAITING_APPROVAL
 * Human gate:
 *   AWAITING_APPROVAL -> APPROVED (applies verified diff to workspace) | REJECTED
 *
 * Uses an isolated per-run staging workdir so the real sandbox workspace is NEVER
 * mutated until explicit human approval matching the exact operation_fingerprint.
 */
export class SlicePipeline {
  constructor({
    workspaceDir,
    runtimeDir,
    executor = new LocalNodeExecutor(),
    aiEditor = generateFileEdits,
  }) {
    this.workspaceDir = path.resolve(workspaceDir);
    this.runtimeDir = path.resolve(runtimeDir);
    this.runsDir = path.join(this.runtimeDir, 'runs');
    this.audit = new AuditLogger(this.runtimeDir);
    this.executor = executor;
    this.aiEditor = aiEditor;

    this.runs = new Map();
    this.eventsByRun = new Map();
    this.subscribers = new Map();
    this.abortControllers = new Map();
    this.initialized = false;
  }

  async init() {
    if (this.initialized) return;
    await ensureSandboxWorkspace(this.workspaceDir);
    await fs.mkdir(this.runsDir, { recursive: true });
    await this.#loadExistingRuns();
    this.initialized = true;
  }

  async #loadExistingRuns() {
    let dirs = [];
    try {
      dirs = await fs.readdir(this.runsDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of dirs) {
      if (!entry.isDirectory()) continue;
      const runDir = path.join(this.runsDir, entry.name);
      try {
        const rawState = await fs.readFile(path.join(runDir, 'state.json'), 'utf8');
        const state = JSON.parse(rawState);
        this.runs.set(state.id, state);
        try {
          const rawEvents = await fs.readFile(path.join(runDir, 'events.jsonl'), 'utf8');
          const events = rawEvents.split('\n').filter(Boolean).map((line) => JSON.parse(line));
          this.eventsByRun.set(state.id, events);
        } catch {
          this.eventsByRun.set(state.id, []);
        }
      } catch {
        // Ignore incomplete run directories
      }
    }
  }

  #runDir(runId) {
    return path.join(this.runsDir, runId);
  }

  async #persistState(run) {
    const dir = this.#runDir(run.id);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'state.json'), JSON.stringify(run, null, 2), 'utf8');
  }

  async #emit(runId, type, payload = {}) {
    const event = {
      event_id: newId('ev'),
      seq: (this.eventsByRun.get(runId)?.length || 0) + 1,
      timestamp: new Date().toISOString(),
      run_id: runId,
      type,
      ...payload,
    };
    let list = this.eventsByRun.get(runId);
    if (!list) {
      list = [];
      this.eventsByRun.set(runId, list);
    }
    list.push(event);

    const dir = this.#runDir(runId);
    await fs.mkdir(dir, { recursive: true });
    await fs.appendFile(path.join(dir, 'events.jsonl'), JSON.stringify(event) + '\n', 'utf8');

    const subs = this.subscribers.get(runId);
    if (subs) {
      for (const listener of subs) {
        try { listener(event); } catch {}
      }
    }
    return event;
  }

  async #transition(run, toState, note = '') {
    assertValidTransition(run.state, toState);
    const fromState = run.state;
    run.state = toState;
    run.updated_at = new Date().toISOString();
    run.state_history.push({ from: fromState, to: toState, at: run.updated_at, note });
    await this.#persistState(run);
    await this.#emit(run.id, 'state', { from: fromState, to: toState, note });
  }

  subscribe(runId, listener) {
    let subs = this.subscribers.get(runId);
    if (!subs) {
      subs = new Set();
      this.subscribers.set(runId, subs);
    }
    subs.add(listener);
    return () => {
      subs.delete(listener);
      if (subs.size === 0) this.subscribers.delete(runId);
    };
  }

  getEvents(runId) {
    return this.eventsByRun.get(runId) || [];
  }

  listRuns() {
    return [...this.runs.values()].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }

  getRun(runId) {
    const run = this.runs.get(runId);
    if (!run) throw new SliceError(ERROR_CODES.RUN_NOT_FOUND, `Run not found: ${runId}`, { status: 404 });
    return run;
  }

  async startRun({ instruction, verifyCommand = 'node --test', actor }) {
    await this.init();
    const cleanInstruction = String(instruction || '').trim();
    if (!cleanInstruction) {
      throw new SliceError(ERROR_CODES.INVALID_REQUEST, 'Instruction cannot be empty.', { status: 400 });
    }
    const verifiedCmd = resolveVerifyCommand(verifyCommand);

    const envelope = createTaskEnvelope({
      instruction: cleanInstruction,
      workspaceRoot: this.workspaceDir,
      verifyCommand: verifiedCmd.id,
      actor,
    });

    const run = {
      id: envelope.agent_run_id,
      task_id: envelope.task_id,
      correlation_id: envelope.correlation_id,
      protocol_version: envelope.protocol_version,
      instruction: cleanInstruction,
      state: RUN_STATES.RECEIVED,
      state_history: [{ from: null, to: RUN_STATES.RECEIVED, at: envelope.created_at, note: '指令已接收' }],
      executor_kind: this.executor.kind,
      verify_command: verifiedCmd.id,
      ai: null,
      base_snapshot_hash: null,
      staging_dir: path.join(this.#runDir(envelope.agent_run_id), 'workdir'),
      git: null,
      github_pr: null,
      edits: [],
      verification: null,
      approval: null,
      error: null,
      created_at: envelope.created_at,
      updated_at: envelope.created_at,
    };

    this.runs.set(run.id, run);
    this.eventsByRun.set(run.id, []);
    await this.#persistState(run);
    await this.#emit(run.id, 'state', { from: null, to: RUN_STATES.RECEIVED, note: '指令已接收，正在创建执行任务' });
    await this.#emit(run.id, 'log', {
      stream: 'system',
      text: `[task] ${run.task_id} | corr=${run.correlation_id} | executor=${this.executor.kind}`,
    });

    await this.audit.append({
      agModule: 'AG-02',
      action: 'task.received',
      taskId: run.task_id,
      correlationId: run.correlation_id,
      agentRunId: run.id,
      actor: envelope.actor,
      result: 'success',
      riskLevel: 'R0',
      summary: cleanInstruction,
      details: { verify_command: verifiedCmd.id },
    });

    const controller = new AbortController();
    this.abortControllers.set(run.id, controller);

    // Execute asynchronously so HTTP POST returns immediately and client streams SSE live.
    void this.#executeChain(run, verifiedCmd, envelope.actor, controller.signal).finally(() => {
      this.abortControllers.delete(run.id);
    });

    return run;
  }

  async #executeChain(run, verifiedCmd, actor, signal) {
    try {
      // 1) CONTEXT_BOUND: read clean baseline snapshot
      await this.#transition(run, RUN_STATES.CONTEXT_BOUND, '正在读取工作区文件快照');
      const baselineMap = await readWorkspaceMap(this.workspaceDir);
      const baseCommitSha = await ensureGitBaseline(this.workspaceDir);
      const branchName = `trial/${run.id}`;
      run.base_snapshot_hash = computeSnapshotHash(baselineMap);
      run.git = {
        branch: branchName,
        base_commit_sha: baseCommitSha,
        commit_sha: null,
        diff_stat: '',
        git_diff: '',
      };
      await this.#persistState(run);
      await this.#emit(run.id, 'git', { git: run.git });
      await this.#emit(run.id, 'log', {
        stream: 'system',
        text: `[context] 已读取 ${baselineMap.size} 个工作区文件 (snapshot=${run.base_snapshot_hash.slice(0, 12)}, base_sha=${baseCommitSha.slice(0, 12)}, branch=${branchName})`,
      });

      if (signal.aborted) throw new SliceError(ERROR_CODES.RUN_CANCELLED, 'Run cancelled by user.', { status: 499 });

      // 2) PLANNED -> real AI generation
      await this.#transition(run, RUN_STATES.PLANNED, '正在调用真实 AI 模型规划并生成文件修改');
      await this.#emit(run.id, 'log', { stream: 'ai', text: '[ai] 正在向服务端 Gemini API 发送指令与工作区上下文...' });

      const aiStart = Date.now();
      const aiResult = await this.aiEditor({
        instruction: run.instruction,
        filesMap: baselineMap,
        taskContext: {
          task_id: run.task_id,
          agent_run_id: run.id,
          correlation_id: run.correlation_id,
          base_commit_sha: baseCommitSha,
          branch: branchName,
        },
        signal,
      });
      const aiDurationMs = Date.now() - aiStart;

      run.ai = {
        provider: aiResult.provider,
        model: aiResult.model,
        summary: aiResult.summary,
        plan: aiResult.plan,
        duration_ms: aiDurationMs,
      };
      await this.#persistState(run);

      await this.audit.append({
        agModule: 'AG-03',
        action: 'model.edit_generated',
        taskId: run.task_id,
        correlationId: run.correlation_id,
        agentRunId: run.id,
        actor: { type: 'agent', id: aiResult.model, role: 'code_editor' },
        result: 'success',
        riskLevel: 'R1',
        summary: aiResult.summary,
        details: {
          provider: aiResult.provider,
          model: aiResult.model,
          duration_ms: aiDurationMs,
          edited_paths: aiResult.edits.map((e) => e.path),
        },
      });

      await this.#emit(run.id, 'log', {
        stream: 'ai',
        text: `[ai] ${aiResult.provider}/${aiResult.model} 完成规划 (${aiDurationMs}ms)：${aiResult.summary}`,
      });
      for (const step of aiResult.plan) {
        await this.#emit(run.id, 'log', { stream: 'ai', text: `[plan] ${step}` });
      }
      await this.#emit(run.id, 'ai', { ai: run.ai });

      if (signal.aborted) throw new SliceError(ERROR_CODES.RUN_CANCELLED, 'Run cancelled by user.', { status: 499 });

      // 3) EDITING: clone baseline repo into isolated staging dir on trial branch and apply AI edits
      await this.#transition(run, RUN_STATES.EDITING, '正在隔离 Git 分支应用 AI 修改并计算 commit SHA / git diff');
      const stagingRepo = await createStagingGitRepo({
        sourceWorkspaceDir: this.workspaceDir,
        stagingDir: run.staging_dir,
        branchName: run.git.branch,
      });

      const editRecords = [];
      for (const edit of aiResult.edits) {
        const { cleanRel, absTarget } = resolveSafeWorkspacePath(run.staging_dir, edit.path);
        const beforeContent = baselineMap.has(cleanRel) ? baselineMap.get(cleanRel) : null;
        const beforeSha = beforeContent == null ? null : sha256Hex(beforeContent);

        if (edit.action === 'delete') {
          await fs.rm(absTarget, { force: true });
          const diff = buildUnifiedDiff(cleanRel, beforeContent ?? '', '');
          editRecords.push({
            path: cleanRel,
            action: 'delete',
            rationale: edit.rationale,
            beforeSha256: beforeSha,
            afterSha256: null,
            afterContent: null,
            diff,
          });
          await this.#emit(run.id, 'log', { stream: 'system', text: `[edit] DELETE ${cleanRel}` });
        } else {
          await fs.mkdir(path.dirname(absTarget), { recursive: true });
          await fs.writeFile(absTarget, edit.content, 'utf8');
          const afterSha = sha256Hex(edit.content);
          const diff = buildUnifiedDiff(cleanRel, beforeContent, edit.content);
          editRecords.push({
            path: cleanRel,
            action: beforeContent == null ? 'create' : 'modify',
            rationale: edit.rationale,
            beforeSha256: beforeSha,
            afterSha256: afterSha,
            afterContent: edit.content,
            diff,
          });
          await this.#emit(run.id, 'log', {
            stream: 'system',
            text: `[edit] ${beforeContent == null ? 'CREATE' : 'MODIFY'} ${cleanRel} (+${diff.additions} / -${diff.deletions})`,
          });
        }
      }

      const commitMessage = `[${run.task_id}] ${aiResult.summary || run.instruction.slice(0, 72)}`;
      const committed = await commitStagingChanges({
        stagingDir: run.staging_dir,
        baseCommitSha: stagingRepo.baseCommitSha,
        message: commitMessage,
      });

      run.git = {
        branch: stagingRepo.branchName,
        base_commit_sha: stagingRepo.baseCommitSha,
        commit_sha: committed.commitSha,
        diff_stat: committed.diffStat,
        git_diff: committed.gitDiff,
      };
      run.edits = editRecords;
      await this.#persistState(run);
      await this.#emit(run.id, 'git', { git: run.git });
      await this.#emit(run.id, 'log', {
        stream: 'system',
        text: `[git] branch=${run.git.branch} | base=${run.git.base_commit_sha.slice(0, 12)} | commit=${run.git.commit_sha.slice(0, 12)}`,
      });
      await this.#emit(run.id, 'edits', {
        edits: editRecords.map((e) => ({
          path: e.path,
          action: e.action,
          rationale: e.rationale,
          beforeSha256: e.beforeSha256,
          afterSha256: e.afterSha256,
          diff: e.diff,
        })),
      });

      await this.audit.append({
        agModule: 'AG-06',
        action: 'staging.edits_applied',
        taskId: run.task_id,
        correlationId: run.correlation_id,
        agentRunId: run.id,
        actor,
        result: 'success',
        riskLevel: 'R1',
        summary: `Applied ${editRecords.length} staged edits on ${run.git.branch} (commit=${run.git.commit_sha.slice(0, 12)})`,
        details: {
          branch: run.git.branch,
          base_commit_sha: run.git.base_commit_sha,
          commit_sha: run.git.commit_sha,
          paths: editRecords.map((e) => ({ path: e.path, action: e.action, sha: e.afterSha256 })),
        },
      });

      // 4) VERIFYING: execute allowlisted command via ExecutorAdapter with live streaming logs
      const finalCmd = resolveVerifyCommand(aiResult.verifyCommand || verifiedCmd.id);
      run.verify_command = finalCmd.id;
      await this.#transition(run, RUN_STATES.VERIFYING, `执行器正在运行验证：${finalCmd.id}`);

      const execResult = await this.executor.runVerification({
        cwd: run.staging_dir,
        command: finalCmd.command,
        args: finalCmd.args,
        displayCommand: finalCmd.id,
        timeoutMs: 30_000,
        signal,
        onLog: ({ stream, text }) => {
          void this.#emit(run.id, 'log', { stream, text });
        },
      });

      run.verification = {
        executor_kind: execResult.executorKind,
        command: execResult.commandDisplay,
        exit_code: execResult.exitCode,
        signal: execResult.signal,
        duration_ms: execResult.durationMs,
        timed_out: execResult.timedOut,
        cancelled: execResult.cancelled,
        passed: execResult.exitCode === 0 && !execResult.timedOut && !execResult.cancelled,
        stdout: execResult.stdout,
        stderr: execResult.stderr,
      };
      await this.#persistState(run);
      await this.#emit(run.id, 'verification', { verification: run.verification });

      await this.audit.append({
        agModule: 'AG-07',
        action: 'executor.verification_completed',
        taskId: run.task_id,
        correlationId: run.correlation_id,
        agentRunId: run.id,
        actor: { type: 'system', id: this.executor.kind, role: 'executor' },
        result: run.verification.passed ? 'success' : 'failure',
        riskLevel: 'R1',
        summary: `${execResult.commandDisplay} exited ${execResult.exitCode} in ${execResult.durationMs}ms`,
        details: {
          exit_code: execResult.exitCode,
          duration_ms: execResult.durationMs,
          timed_out: execResult.timedOut,
          cancelled: execResult.cancelled,
        },
      });

      if (execResult.cancelled) {
        throw new SliceError(ERROR_CODES.RUN_CANCELLED, 'Verification cancelled by user.', { status: 499 });
      }
      if (execResult.timedOut) {
        run.error = { code: ERROR_CODES.EXECUTOR_TIMEOUT, message: `Verification timed out after ${execResult.durationMs}ms` };
        await this.#transition(run, RUN_STATES.TIMED_OUT, run.error.message);
        return;
      }

      // 5) STOP AT AWAITING_APPROVAL (human gate — never auto-applies!)
      const fingerprint = computeOperationFingerprint({
        taskId: run.task_id,
        correlationId: run.correlation_id,
        baseSnapshotHash: run.base_snapshot_hash,
        gitCommitSha: run.git?.commit_sha || null,
        edits: editRecords,
        verifyCommand: finalCmd.id,
        verifyExitCode: execResult.exitCode,
      });

      run.approval = {
        status: 'pending',
        operation_fingerprint: fingerprint,
        can_approve: run.verification.passed,
        blocked_reason: run.verification.passed ? null : `验证未通过 (exit_code=${execResult.exitCode})，禁止批准合入`,
        requested_at: new Date().toISOString(),
        decided_at: null,
        decided_by: null,
        reason: null,
      };
      await this.#persistState(run);

      await this.audit.append({
        agModule: 'AG-05',
        action: 'approval.requested',
        taskId: run.task_id,
        correlationId: run.correlation_id,
        agentRunId: run.id,
        actor,
        result: 'pending',
        riskLevel: 'R2',
        operationFingerprint: fingerprint,
        summary: run.verification.passed
          ? 'Verification passed; paused at AWAITING_APPROVAL'
          : `Verification failed (exit=${execResult.exitCode}); paused at AWAITING_APPROVAL (approve locked)`,
        details: { can_approve: run.verification.passed },
      });

      await this.#transition(
        run,
        RUN_STATES.AWAITING_APPROVAL,
        run.verification.passed
          ? '验证通过，已暂停在待审批状态，等待人工确认应用到工作区'
          : `验证未通过 (exit=${execResult.exitCode})，已暂停在待审批状态（仅允许拒绝）`
      );
      await this.#emit(run.id, 'approval', { approval: run.approval });
    } catch (error) {
      const code = error instanceof SliceError ? error.code : 'INTERNAL_ERROR';
      const message = redactText(error?.message || String(error));
      run.error = { code, message };
      const targetState = code === ERROR_CODES.RUN_CANCELLED ? RUN_STATES.CANCELLED : RUN_STATES.FAILED;

      await this.audit.append({
        agModule: 'AG-02',
        action: targetState === RUN_STATES.CANCELLED ? 'task.cancelled' : 'task.failed',
        taskId: run.task_id,
        correlationId: run.correlation_id,
        agentRunId: run.id,
        actor,
        result: targetState === RUN_STATES.CANCELLED ? 'cancelled' : 'failure',
        riskLevel: 'R1',
        summary: `${code}: ${message}`,
      }).catch(() => {});

      await this.#emit(run.id, 'log', { stream: 'stderr', text: `[${code}] ${message}` });
      try {
        await this.#transition(run, targetState, message);
      } catch {
        await this.#persistState(run);
      }
    }
  }

  async approveRun(runId, { operationFingerprint, actor = { type: 'user', id: 'local-owner', role: 'owner' } }) {
    await this.init();
    const run = this.getRun(runId);
    if (run.state !== RUN_STATES.AWAITING_APPROVAL) {
      throw new SliceError(
        ERROR_CODES.RUN_INVALID_STATE,
        `Run ${runId} is in state ${run.state}, expected AWAITING_APPROVAL.`,
        { status: 409 }
      );
    }
    if (!run.approval || operationFingerprint !== run.approval.operation_fingerprint) {
      await this.audit.append({
        agModule: 'AG-05',
        action: 'approval.denied_mismatch',
        taskId: run.task_id,
        correlationId: run.correlation_id,
        agentRunId: run.id,
        actor,
        result: 'denied',
        riskLevel: 'R2',
        operationFingerprint: String(operationFingerprint || ''),
        summary: 'Approval fingerprint mismatch rejected',
      });
      throw new SliceError(
        ERROR_CODES.POLICY_APPROVAL_MISMATCH,
        'Approval fingerprint mismatch; refusing to apply edits.',
        { status: 403 }
      );
    }
    if (!run.verification?.passed) {
      throw new SliceError(
        ERROR_CODES.RUN_INVALID_STATE,
        'Cannot approve a run whose verification failed.',
        { status: 409 }
      );
    }

    // Check baseline drift (CAS guard)
    const currentMap = await readWorkspaceMap(this.workspaceDir);
    const currentHash = computeSnapshotHash(currentMap);
    if (currentHash !== run.base_snapshot_hash) {
      throw new SliceError(
        ERROR_CODES.BASELINE_DRIFT,
        'Workspace files changed after this run started. Refusing to overwrite; reject and re-run.',
        { status: 409, details: { expected: run.base_snapshot_hash, actual: currentHash } }
      );
    }

    // Audit BEFORE side effect (先审计后执行)
    await this.audit.append({
      agModule: 'AG-05',
      action: 'approval.granted_intent',
      taskId: run.task_id,
      correlationId: run.correlation_id,
      agentRunId: run.id,
      actor,
      result: 'success',
      riskLevel: 'R2',
      operationFingerprint,
      summary: `Applying ${run.edits.length} verified edits to workspace`,
    });

    for (const edit of run.edits) {
      const { absTarget } = resolveSafeWorkspacePath(this.workspaceDir, edit.path);
      if (edit.action === 'delete') {
        await fs.rm(absTarget, { force: true });
      } else {
        await fs.mkdir(path.dirname(absTarget), { recursive: true });
        await fs.writeFile(absTarget, edit.afterContent, 'utf8');
      }
    }

    const mergedCommitSha = await commitWorkspaceChanges({
      workspaceDir: this.workspaceDir,
      message: `[approved:${run.task_id}] apply ${run.git?.commit_sha ? run.git.commit_sha.slice(0, 12) : run.id}`,
    });

    run.approval = {
      ...run.approval,
      status: 'approved',
      decided_at: new Date().toISOString(),
      decided_by: actor.id,
      merged_commit_sha: mergedCommitSha,
    };
    await this.#emit(run.id, 'log', {
      stream: 'system',
      text: `[approval] 已批准 (fingerprint=${operationFingerprint})，已将 ${run.edits.length} 个文件变更应用到工作区 (sha=${mergedCommitSha?.slice(0, 12) || 'n/a'})`,
    });
    await this.#emit(run.id, 'approval', { approval: run.approval });
    await this.#transition(run, RUN_STATES.APPROVED, '人工已批准并应用变更');

    await this.audit.append({
      agModule: 'AG-06',
      action: 'workspace.edits_committed',
      taskId: run.task_id,
      correlationId: run.correlation_id,
      agentRunId: run.id,
      actor,
      result: 'success',
      riskLevel: 'R2',
      operationFingerprint,
      summary: `Committed ${run.edits.length} verified files into .slice-workspace`,
      details: { paths: run.edits.map((e) => e.path) },
    });

    return run;
  }

  async rejectRun(runId, { reason = '', actor = { type: 'user', id: 'local-owner', role: 'owner' } }) {
    await this.init();
    const run = this.getRun(runId);
    if (run.state !== RUN_STATES.AWAITING_APPROVAL) {
      throw new SliceError(
        ERROR_CODES.RUN_INVALID_STATE,
        `Run ${runId} is in state ${run.state}, expected AWAITING_APPROVAL.`,
        { status: 409 }
      );
    }

    run.approval = {
      ...run.approval,
      status: 'rejected',
      decided_at: new Date().toISOString(),
      decided_by: actor.id,
      reason: String(reason || '').trim() || 'Rejected by user',
    };
    await this.#emit(run.id, 'log', {
      stream: 'system',
      text: `[approval] 已拒绝变更，工作区保持原样（未做任何修改）。`,
    });
    await this.#emit(run.id, 'approval', { approval: run.approval });
    await this.#transition(run, RUN_STATES.REJECTED, run.approval.reason);

    await this.audit.append({
      agModule: 'AG-05',
      action: 'approval.rejected',
      taskId: run.task_id,
      correlationId: run.correlation_id,
      agentRunId: run.id,
      actor,
      result: 'denied',
      riskLevel: 'R2',
      operationFingerprint: run.approval.operation_fingerprint,
      summary: run.approval.reason,
    });

    return run;
  }

  async publishRunToGithubPr(runId, { codeBranch = null, actor = { type: 'user', id: 'local-owner', role: 'owner' } } = {}) {
    await this.init();
    const run = this.getRun(runId);
    if (run.state !== RUN_STATES.AWAITING_APPROVAL) {
      throw new SliceError(
        ERROR_CODES.RUN_INVALID_STATE,
        `Run ${runId} must be in AWAITING_APPROVAL to open a GitHub PR (current: ${run.state}).`,
        { status: 409 }
      );
    }
    if (!run.git?.base_commit_sha || !run.git?.commit_sha) {
      throw new SliceError(
        ERROR_CODES.RUN_INVALID_STATE,
        `Run ${runId} does not have a local Git commit yet.`,
        { status: 409 }
      );
    }
    if (!run.verification?.passed) {
      throw new SliceError(
        ERROR_CODES.RUN_INVALID_STATE,
        'Cannot open PR for a run whose executor verification did not pass.',
        { status: 409 }
      );
    }

    const branchToPush = codeBranch || `code/${run.id}`;
    await this.#emit(run.id, 'log', {
      stream: 'system',
      text: `[github] 正在推送分支 ${branchToPush} (commit=${run.git.commit_sha.slice(0, 12)}) 并创建 PR（不合并）...`,
    });

    try {
      const prInfo = await pushBranchAndOpenPr({
        stagingDir: run.staging_dir,
        baseCommitSha: run.git.base_commit_sha,
        localCommitSha: run.git.commit_sha,
        codeBranch: branchToPush,
        taskId: run.task_id,
        runId: run.id,
        correlationId: run.correlation_id,
        title: `[${run.task_id}] ${run.ai?.summary || run.instruction.slice(0, 72)}`,
      });

      run.github_pr = prInfo;
      run.updated_at = new Date().toISOString();
      await this.#persistState(run);
      await this.#emit(run.id, 'github_pr', { github_pr: prInfo });
      await this.#emit(run.id, 'log', {
        stream: 'system',
        text: `[github] PR #${prInfo.pr_number} 已打开，HEAD SHA 核对${prInfo.sha_match ? '一致' : '不一致'} (${prInfo.pr_head_sha.slice(0, 12)})，保持待审批未合并。`,
      });

      await this.audit.append({
        agModule: 'AG-06',
        action: 'github.pr_opened',
        taskId: run.task_id,
        correlationId: run.correlation_id,
        agentRunId: run.id,
        actor,
        result: 'success',
        riskLevel: 'R2',
        operationFingerprint: run.approval?.operation_fingerprint || null,
        summary: `Opened PR #${prInfo.pr_number} on ${prInfo.repo} (${prInfo.code_branch}); sha_match=${prInfo.sha_match}; merged=false`,
        details: {
          repo: prInfo.repo,
          base_branch: prInfo.base_branch,
          code_branch: prInfo.code_branch,
          base_initialized: prInfo.base_initialized,
          pr_number: prInfo.pr_number,
          pr_url: prInfo.pr_url,
          pr_head_sha: prInfo.pr_head_sha,
          local_commit_sha: prInfo.local_commit_sha,
          sha_match: prInfo.sha_match,
          merged: false,
        },
      });

      return run;
    } catch (error) {
      const code = error instanceof SliceError ? error.code : ERROR_CODES.GITHUB_API_ERROR;
      const msg = redactText(error?.message || String(error));
      await this.audit.append({
        agModule: 'AG-06',
        action: 'github.pr_failed',
        taskId: run.task_id,
        correlationId: run.correlation_id,
        agentRunId: run.id,
        actor,
        result: 'failure',
        riskLevel: 'R2',
        summary: `${code}: ${msg}`,
      }).catch(() => {});
      await this.#emit(run.id, 'log', { stream: 'stderr', text: `[github:${code}] ${msg}` });
      throw error;
    }
  }

  async cancelRun(runId) {
    await this.init();
    const run = this.getRun(runId);
    const controller = this.abortControllers.get(runId);
    if (controller) {
      controller.abort();
      return { ok: true, cancelling: true };
    }
    if (run.state === RUN_STATES.AWAITING_APPROVAL) {
      return this.rejectRun(runId, { reason: 'Cancelled while awaiting approval' });
    }
    throw new SliceError(ERROR_CODES.RUN_INVALID_STATE, `Run ${runId} is not active (${run.state}).`, { status: 409 });
  }
}

export function sanitizeRunForClient(run) {
  return {
    ...run,
    staging_dir: undefined,
    edits: (run.edits || []).map((e) => ({
      path: e.path,
      action: e.action,
      rationale: e.rationale,
      beforeSha256: e.beforeSha256,
      afterSha256: e.afterSha256,
      diff: e.diff,
    })),
  };
}
