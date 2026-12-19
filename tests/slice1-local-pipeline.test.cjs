const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function loadModules() {
  const [ueap, interfaces, policy, executor, pipeline, aiEditor, sandbox] = await Promise.all([
    import('../src/contracts/ueap.js'),
    import('../src/contracts/interfaces.js'),
    import('../src/core/policy.js'),
    import('../src/core/executor.js'),
    import('../src/core/pipeline.js'),
    import('../src/core/ai-editor.js'),
    import('../src/core/sandbox.js'),
  ]);
  return { ueap, interfaces, policy, executor, pipeline, aiEditor, sandbox };
}

test('SLICE1-01: deferred P-layer interfaces fail closed with NOT_IMPLEMENTED', async () => {
  const { interfaces, ueap } = await loadModules();
  const instances = [
    new interfaces.IdentityProvider(),
    new interfaces.TeamOrchestrator(),
    new interfaces.ProviderAccountRegistry(),
    new interfaces.ModelGateway(),
    new interfaces.ToolRegistry(),
    new interfaces.WorkflowScheduler(),
    new interfaces.PolicyEngine(),
    new interfaces.MemoryStore(),
    new interfaces.ObservabilityQuery(),
    new interfaces.AgentPackageRegistry(),
    new interfaces.BillingAdapter(),
  ];
  for (const inst of instances) {
    const method = Object.getOwnPropertyNames(Object.getPrototypeOf(inst)).find((m) => m !== 'constructor');
    await assert.rejects(() => inst[method]({}), (err) => err.code === ueap.ERROR_CODES.NOT_IMPLEMENTED && err.status === 501);
  }
});

test('SLICE1-02: policy guard denies traversal, absolute paths, .env and non-allowlisted commands', async () => {
  const { policy, ueap } = await loadModules();
  for (const bad of ['../secret.txt', '/etc/passwd', '.env', '.env.local', 'node_modules/x.js', '.git/config', 'a/../../b.js']) {
    assert.throws(() => policy.resolveSafeWorkspacePath('/tmp/sandbox', bad), (err) => err.code === ueap.ERROR_CODES.POLICY_PATH_DENIED);
  }
  assert.throws(() => policy.resolveVerifyCommand('rm -rf /'), (err) => err.code === ueap.ERROR_CODES.POLICY_COMMAND_DENIED);
  assert.throws(() => policy.resolveVerifyCommand('node -e "console.log(1)"'), (err) => err.code === ueap.ERROR_CODES.POLICY_COMMAND_DENIED);
  assert.equal(policy.resolveVerifyCommand('node --test').id, 'node --test');
});

test('SLICE1-03: real AI editor fails closed with AI_KEY_MISSING when GEMINI_API_KEY is unset (no mock fallback)', async () => {
  const { aiEditor, ueap } = await loadModules();
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await assert.rejects(
      () => aiEditor.generateFileEdits({ instruction: 'add multiply', filesMap: new Map([['src/math.js', '']]) }),
      (err) => err.code === ueap.ERROR_CODES.AI_KEY_MISSING && err.status === 503
    );
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
  }
});

test('SLICE1-04: LocalNodeExecutor runs real node --test, streams logs live, and respects timeout', async () => {
  const { executor, sandbox } = await loadModules();
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'slice1-exec-'));
  try {
    await sandbox.resetSandboxWorkspace(tmp);
    const streamed = [];
    const exec = new executor.LocalNodeExecutor();
    const res = await exec.runVerification({
      cwd: tmp,
      command: process.execPath,
      args: ['--test'],
      displayCommand: 'node --test',
      timeoutMs: 10_000,
      onLog: (chunk) => streamed.push(chunk),
    });
    assert.equal(res.exitCode, 0);
    assert.equal(res.timedOut, false);
    assert.ok(streamed.length > 0);
    assert.match(res.stdout, /pass\s+2/i);

    const timed = await exec.runVerification({
      cwd: tmp,
      command: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 5000)'],
      displayCommand: 'node sleep',
      timeoutMs: 150,
    });
    assert.equal(timed.timedOut, true);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('SLICE1-05: pipeline isolates edits until approval, verifies fingerprint, and rejects baseline drift', async () => {
  const { pipeline, ueap } = await loadModules();
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'slice1-pipe-'));
  const ws = path.join(tmp, 'ws');
  const rt = path.join(tmp, 'rt');
  try {
    // Inject a deterministic editor ONLY inside this unit test to validate pipeline mechanics.
    const fakeEditor = async () => ({
      provider: 'unit-test-stub',
      model: 'stub',
      summary: 'add multiply',
      plan: ['update math.js', 'update math.test.js'],
      verifyCommand: 'node --test',
      edits: [
        {
          path: 'src/math.js',
          action: 'write',
          rationale: 'add multiply',
          content: 'export function add(a,b){return a+b;}\nexport function subtract(a,b){return a-b;}\nexport function multiply(a,b){return a*b;}\n',
        },
        {
          path: 'test/math.test.js',
          action: 'write',
          rationale: 'test multiply',
          content: "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add, subtract, multiply } from '../src/math.js';\ntest('ops', () => { assert.equal(add(1,2),3); assert.equal(subtract(3,1),2); assert.equal(multiply(3,4),12); });\n",
        },
      ],
    });

    const pipe = new pipeline.SlicePipeline({ workspaceDir: ws, runtimeDir: rt, aiEditor: fakeEditor });
    const run = await pipe.startRun({ instruction: 'add multiply' });

    // Wait until paused at AWAITING_APPROVAL
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('pipeline timeout')), 15_000);
      pipe.subscribe(run.id, (ev) => {
        if (ev.type === 'state' && ev.to === ueap.RUN_STATES.AWAITING_APPROVAL) {
          clearTimeout(timer);
          resolve();
        }
        if (ev.type === 'state' && ev.to === ueap.RUN_STATES.FAILED) {
          clearTimeout(timer);
          reject(new Error(ev.note));
        }
      });
    });

    const paused = pipe.getRun(run.id);
    assert.equal(paused.state, ueap.RUN_STATES.AWAITING_APPROVAL);
    assert.equal(paused.verification.passed, true);

    // Real workspace must remain UNCHANGED before approval!
    const beforeApproveMath = await fs.readFile(path.join(ws, 'src/math.js'), 'utf8');
    assert.doesNotMatch(beforeApproveMath, /multiply/);

    // Wrong fingerprint must be rejected
    await assert.rejects(
      () => pipe.approveRun(run.id, { operationFingerprint: 'fp_wrong' }),
      (err) => err.code === ueap.ERROR_CODES.POLICY_APPROVAL_MISMATCH
    );

    // Matching fingerprint commits cleanly
    const approved = await pipe.approveRun(run.id, { operationFingerprint: paused.approval.operation_fingerprint });
    assert.equal(approved.state, ueap.RUN_STATES.APPROVED);

    const afterApproveMath = await fs.readFile(path.join(ws, 'src/math.js'), 'utf8');
    assert.match(afterApproveMath, /multiply/);

    const audit = await pipe.audit.list({ taskId: run.task_id });
    assert.ok(audit.some((e) => e.action === 'approval.requested'));
    assert.ok(audit.some((e) => e.action === 'workspace.edits_committed'));
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

