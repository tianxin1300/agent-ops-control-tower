import { spawn } from 'node:child_process';
import { ExecutorAdapter } from '../contracts/interfaces.js';
import { redactText } from './audit.js';

/**
 * Default Local-First Node.js Executor.
 * Executes allowlisted commands directly with shell:false, streaming stdout/stderr
 * line-by-line to the caller with hard timeout and AbortSignal cancellation.
 */
export class LocalNodeExecutor extends ExecutorAdapter {
  get kind() {
    return 'local-node-process';
  }

  async runVerification({
    cwd,
    command,
    args = [],
    timeoutMs = 30_000,
    signal,
    onLog = () => {},
    displayCommand,
  }) {
    const commandDisplay = displayCommand || [command, ...args].join(' ');
    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let cancelled = false;
    let killed = false;

    const child = spawn(command, args, {
      cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH || '',
        HOME: process.env.HOME || '',
        NODE_ENV: 'test',
        NO_COLOR: '1',
      },
    });

    const killChild = (reason) => {
      if (killed) return;
      killed = true;
      if (reason === 'timeout') timedOut = true;
      if (reason === 'cancel') cancelled = true;
      try { child.kill('SIGTERM'); } catch {}
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
      }, 1500).unref();
    };

    const timer = setTimeout(() => {
      onLog({ stream: 'system', text: `[executor] Timeout reached (${timeoutMs}ms), terminating process...` });
      killChild('timeout');
    }, timeoutMs);

    const onAbort = () => {
      onLog({ stream: 'system', text: '[executor] Cancellation received, terminating process...' });
      killChild('cancel');
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    const emitStream = (streamName, chunk) => {
      const safe = redactText(chunk.toString('utf8'));
      if (streamName === 'stdout') stdout += safe;
      else stderr += safe;
      const lines = safe.split(/\r?\n/);
      for (const line of lines) {
        if (line.length > 0) onLog({ stream: streamName, text: line });
      }
    };

    onLog({ stream: 'system', text: `[executor] Spawning "${commandDisplay}" (cwd=${cwd})` });

    child.stdout.on('data', (chunk) => emitStream('stdout', chunk));
    child.stderr.on('data', (chunk) => emitStream('stderr', chunk));

    const result = await new Promise((resolve) => {
      child.on('error', (error) => {
        const msg = redactText(error.message);
        stderr += msg + '\n';
        onLog({ stream: 'stderr', text: `[executor-error] ${msg}` });
        resolve({ exitCode: -1, exitSignal: null });
      });
      child.on('close', (code, exitSignal) => {
        resolve({ exitCode: code, exitSignal });
      });
    });

    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);

    const durationMs = Date.now() - startedAt;
    onLog({
      stream: 'system',
      text: `[executor] Exited with code=${result.exitCode} signal=${result.exitSignal || 'none'} in ${durationMs}ms`,
    });

    return {
      executorKind: this.kind,
      commandDisplay,
      exitCode: result.exitCode,
      signal: result.exitSignal,
      durationMs,
      stdout: stdout.slice(0, 64_000),
      stderr: stderr.slice(0, 64_000),
      timedOut,
      cancelled,
    };
  }
}
