'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(
  path.join(__dirname, '..', '.github', 'workflows', 'workbench-cloudflare-e2e.yml'),
  'utf8'
);

test('generated Worker test credentials are masked before any environment or tool exposure', () => {
  const workerCreated = workflow.indexOf('WORKER_TEST_TOKEN="$(openssl rand -hex 32)"');
  const workerMasked = workflow.indexOf('echo "::add-mask::$WORKER_TEST_TOKEN"');
  const workerExported = workflow.indexOf('export WORKER_TEST_TOKEN');
  const workerPersisted = workflow.indexOf('echo "WORKER_TEST_TOKEN=$WORKER_TEST_TOKEN" >> "$GITHUB_ENV"');

  assert.ok(workerCreated >= 0, 'Worker test token must be generated');
  assert.ok(workerMasked > workerCreated, 'Worker test token must be masked immediately after generation');
  assert.ok(workerExported > workerMasked, 'Worker test token must not be exported before masking');
  assert.ok(workerPersisted > workerMasked, 'Worker test token must not be persisted to GITHUB_ENV before masking');
});

test('the E2E shared secret is masked and uploaded as a Wrangler secret, never a plaintext Worker var', () => {
  const secretCreated = workflow.indexOf('WORKBENCH_E2E_SECRET="$SECRET_CANARY"');
  const canaryMasked = workflow.indexOf('echo "::add-mask::$SECRET_CANARY"');
  const secretMasked = workflow.indexOf('echo "::add-mask::$WORKBENCH_E2E_SECRET"');
  const canaryExported = workflow.indexOf('export SECRET_CANARY');
  const secretUploaded = workflow.indexOf('put_secret wrangler.e2e.toml WORKBENCH_E2E_SECRET "$WORKBENCH_E2E_SECRET"');
  const secretHelperStart = workflow.indexOf('put_secret() {');
  const secretStdin = workflow.indexOf(`printf '%s' "$value" | ./node_modules/.bin/wrangler secret put "$key" --config "$config" > "$log_file" 2>&1`, secretHelperStart);
  const secretScan = workflow.indexOf('node scripts/secret-canary-scan.mjs --paths "$log_file"', secretHelperStart);
  const secretLogPublish = workflow.indexOf('cat "$log_file"', secretScan);
  const varsStart = workflow.indexOf('[vars]');
  const varsEnd = workflow.indexOf('[[kv_namespaces]]', varsStart);
  assert.ok(secretCreated >= 0, 'E2E shared secret must reuse the unique canary');
  assert.ok(canaryMasked >= 0 && secretCreated > canaryMasked, 'canary must be masked before becoming the Worker auth secret');
  assert.ok(canaryExported > canaryMasked && secretUploaded > canaryExported, 'canary must be exported only after masking so in-step scanners can read it');
  assert.ok(secretMasked > secretCreated, 'E2E shared secret must be masked before persistence');
  assert.ok(secretUploaded > secretMasked, 'E2E shared secret must be passed to Wrangler over stdin after masking');
  assert.ok(secretHelperStart >= 0 && secretStdin > secretHelperStart, 'Wrangler secret helper must send secret values over stdin');
  assert.ok(secretScan > secretStdin && secretLogPublish > secretScan, 'Wrangler output must be scanned before any log is printed');
  const initialDeploy = workflow.indexOf('./node_modules/.bin/wrangler deploy --config wrangler.e2e.toml');
  const deployCount = (workflow.match(/\.\/node_modules\/\.bin\/wrangler deploy --config wrangler\.e2e\.toml/g) || []).length;
  assert.ok(initialDeploy >= 0 && secretUploaded > initialDeploy, 'Worker must be created before secret injection');
  assert.equal(deployCount, 1, 'wrangler secret put already publishes each secret version; avoid a redundant deploy that races subdomain propagation');
  assert.ok(varsStart >= 0 && varsEnd > varsStart, 'Worker vars block must exist');
  assert.doesNotMatch(workflow.slice(varsStart, varsEnd), /WORKBENCH_E2E_SECRET\s*=/,
    'secret material must not be written into wrangler.e2e.toml vars');
  assert.match(workflow, /if: always\(\)/, 'cleanup must still run after a failed secret-safety check');
});

test('the workflow does not dump process environments or print generated credentials', () => {
  assert.doesNotMatch(workflow, /^\s*(?:env|printenv)\s*$/m);
  assert.doesNotMatch(workflow, /echo\s+["']?\$WORKER_TEST_TOKEN/);
  assert.doesNotMatch(workflow, /echo\s+["']?\$WORKBENCH_E2E_SECRET/);
  assert.doesNotMatch(workflow, /cat\s+wrangler\.e2e\.toml/);
});


test('deploy-worker-preview masks both fixture bearer tokens before KV or GITHUB_ENV exposure', () => {
  const previewWorkflow = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'deploy-worker-preview.yml'),
    'utf8'
  );
  const goodCreated = previewWorkflow.indexOf("const goodToken = crypto.randomBytes(32).toString('hex')");
  const otherCreated = previewWorkflow.indexOf("const otherToken = crypto.randomBytes(32).toString('hex')");
  const masked = previewWorkflow.indexOf('for (const value of [goodToken, otherToken]) console.log(`::add-mask::${value}`)');
  const firstKvWrite = previewWorkflow.indexOf('await put(`token:${goodToken}`');
  const envPersist = previewWorkflow.indexOf('process.env.GITHUB_ENV, `${key}=${value}\\n`');
  assert.ok(goodCreated >= 0 && otherCreated > goodCreated, 'both fixture tokens must be generated');
  assert.ok(masked > otherCreated, 'both tokens must be masked immediately after generation');
  assert.ok(firstKvWrite > masked, 'tokens must be masked before they are written to preview KV');
  assert.ok(envPersist > masked, 'tokens must be masked before they are persisted to GITHUB_ENV');
});

test('code-auto-debug masks generated credentials before persistence and never places them in plaintext vars', () => {
  const autoDebugWorkflow = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'code-auto-debug-cloudflare-e2e.yml'),
    'utf8'
  );
  const canaryMaskedAt = autoDebugWorkflow.indexOf('echo "::add-mask::$SECRET_CANARY"');
  const canaryExportedAt = autoDebugWorkflow.indexOf('export SECRET_CANARY');
  const canaryScanAt = autoDebugWorkflow.indexOf('node scripts/secret-canary-scan.mjs --paths "$log_file"');
  assert.ok(canaryMaskedAt >= 0 && canaryExportedAt > canaryMaskedAt && canaryScanAt > canaryExportedAt, 'Code Auto Debug must export the masked canary before in-step output scanning');
  for (const [name, variable] of [
    ['Worker bearer token', 'WORKER_TEST_TOKEN'],
    ['bootstrap secret', 'BOOTSTRAP_SECRET']
  ]) {
    const created = variable === 'BOOTSTRAP_SECRET'
      ? autoDebugWorkflow.indexOf('BOOTSTRAP_SECRET="$SECRET_CANARY"')
      : autoDebugWorkflow.indexOf(`${variable}="$(openssl rand -hex 32)"`);
    const masked = autoDebugWorkflow.indexOf(`echo "::add-mask::$${variable}"`);
    const persisted = autoDebugWorkflow.indexOf(`echo "${variable}=$${variable}" >> "$GITHUB_ENV"`);
    assert.ok(created >= 0, `${name} must be generated`);
    assert.ok(masked > created, `${name} must be masked after generation`);
    assert.ok(persisted > masked, `${name} must be masked before GITHUB_ENV persistence`);
  }
  assert.doesNotMatch(autoDebugWorkflow, /^\s*(?:env|printenv)\s*$/m);
  assert.ok(autoDebugWorkflow.indexOf('export SECRET_CANARY') > autoDebugWorkflow.indexOf('echo "::add-mask::$SECRET_CANARY"'), 'auto-debug canary must be exported only after masking for in-step scanners');
  const workerTokenMaskedAt = autoDebugWorkflow.indexOf('echo "::add-mask::$WORKER_TEST_TOKEN"');
  const workerTokenExportedAt = autoDebugWorkflow.indexOf('export WORKER_TEST_TOKEN BOOTSTRAP_SECRET');
  const firstSecretUploadAt = autoDebugWorkflow.indexOf('put_secret wrangler.code-auto-debug-e2e.toml GH_PAT');
  assert.ok(workerTokenExportedAt > workerTokenMaskedAt && workerTokenExportedAt < firstSecretUploadAt,
    'auto-debug scanner subprocesses must inherit generated credentials only after masking');
  assert.ok(autoDebugWorkflow.includes('put_secret wrangler.code-auto-debug-e2e.toml E2E_BOOTSTRAP_SECRET "$BOOTSTRAP_SECRET"'), 'bootstrap secret must be injected through Wrangler stdin');
  assert.ok(autoDebugWorkflow.includes('put_secret wrangler.code-auto-debug-e2e.toml OPENROUTER_KEYS "$OPENROUTER_KEYS"'), 'OpenRouter keys must be injected through Wrangler stdin');
  assert.ok(autoDebugWorkflow.includes('printf \'%s\' "$value" | ./node_modules/.bin/wrangler secret put "$key" --config "$config"'), 'secret helper must stream values through stdin');
  assert.ok(autoDebugWorkflow.indexOf('node scripts/secret-canary-scan.mjs --paths "$log_file"') < autoDebugWorkflow.indexOf('cat "$log_file"'), 'auto-debug Wrangler output must be scanned before printing');
  assert.match(autoDebugWorkflow, /if: always\(\)/, 'resource cleanup must run after failure');
});


test('real E2E workflows scan captured output before publishing logs and preserve always-run cleanup', () => {
  for (const [file, runMarker] of [
    ['workbench-cloudflare-e2e.yml', 'Run real Cloudflare Worker route, KV, and Durable Object E2E'],
    ['code-auto-debug-cloudflare-e2e.yml', 'Run real Worker failure injection, model repair and verification rerun']
  ]) {
    const source = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', file), 'utf8');
    assert.match(source, /SECRET_CANARY="\$\(openssl rand -hex 32\)"/, file + ' must generate a unique canary');
    assert.match(source, /echo "::add-mask::\$SECRET_CANARY"/, file + ' must mask the canary immediately');
    assert.match(source, /echo "SECRET_CANARY=\$SECRET_CANARY" >> "\$GITHUB_ENV"/, file + ' must pass canary to the scanner');
    const deployCapture = source.indexOf('> ' + (file === 'workbench-cloudflare-e2e.yml' ? '/tmp/wrangler-e2e-deploy.log' : '/tmp/code-auto-debug-worker-deploy.log') + ' 2>&1');
    const deployLog = file === 'workbench-cloudflare-e2e.yml' ? '/tmp/wrangler-e2e-deploy.log' : '/tmp/code-auto-debug-worker-deploy.log';
    const deployScan = source.indexOf('node scripts/secret-canary-scan.mjs --paths ' + deployLog);
    const deployPrint = source.indexOf('cat ' + deployLog, deployScan);
    assert.ok(deployCapture >= 0 && deployScan > deployCapture && deployPrint > deployScan, file + ' must scan initial Worker deploy output before printing it');
    const provisionFlag = source.indexOf('echo "DO_PROVISIONED=true" >> "$GITHUB_ENV"');
    assert.ok(provisionFlag > deployCapture && provisionFlag < deployScan,
      file + ' must record successful provisioning before a scan failure can trigger cleanup');
    const run = source.indexOf('- name: ' + runMarker);
    const scan = source.indexOf('node scripts/secret-canary-scan.mjs --paths "$E2E_OUTPUT"', run);
    const publish = source.indexOf('cat "$E2E_OUTPUT"', scan);
    assert.ok(run >= 0 && scan > run && publish > scan, file + ' must scan captured output before printing it');
    const cleanupLog = file === 'workbench-cloudflare-e2e.yml' ? '/tmp/wrangler-e2e-cleanup.log' : '/tmp/code-auto-debug-cleanup.log';
    const cleanupScan = source.indexOf('node scripts/secret-canary-scan.mjs --paths ' + cleanupLog);
    const cleanupPrint = source.indexOf('cat ' + cleanupLog, cleanupScan);
    assert.ok(cleanupScan >= 0 && cleanupPrint > cleanupScan, file + ' must scan cleanup deploy output before printing it');
    assert.match(source, /CLEANUP_OUTPUT_UNSAFE=1/, file + ' must record unsafe cleanup output without skipping resource deletion');
    const resourceDelete = source.indexOf('SCRIPT_STATUS=', cleanupScan);
    assert.ok(resourceDelete > cleanupScan, file + ' must continue resource cleanup after withholding unsafe output');
    assert.match(source, /if: always\(\)/, file + ' must retain cleanup after scan failure');
  }
});

test('real Worker canary rejection failure still executes and verifies cleanup', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'workbench-cloudflare-e2e.yml'),
    'utf8'
  );
  assert.match(source, /id: canary-failure-probe[\s\S]*?continue-on-error: true/);
  assert.match(source, /node scripts\/secret-canary-scan\.mjs --paths "\$PROBE_DIR"/);
  assert.match(source, /# Deliberately fail this step[\s\S]*?exit 1/);
  assert.match(source, /id: cleanup[\s\S]*?if: always\(\)/);
  assert.match(source, /rm -rf "\$RUNNER_TEMP\/secret-canary-failure-probe"/);
  assert.match(source, /CANARY_PROBE_OUTCOME: \$\{\{ steps\.canary-failure-probe\.outcome \}\}/);
  assert.match(source, /CLEANUP_OUTCOME: \$\{\{ steps\.cleanup\.outcome \}\}/);
  assert.match(source, /test "\$CANARY_PROBE_OUTCOME" = "failure"/);
  assert.match(source, /test "\$CLEANUP_OUTCOME" = "success"/);
});

test('test-project gates artifact upload and generated PR content on the local canary scan', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'test-project.yml'), 'utf8');
  const artifactScan = source.indexOf('Scan summaries, Playwright outputs and local Gateway logs before artifact publication');
  const upload = source.indexOf('- name: Upload Playwright reports and screenshots');
  assert.ok(artifactScan >= 0 && upload > artifactScan, 'artifact scan must precede upload');
  const scanBlock = source.slice(artifactScan, upload);
  assert.ok(scanBlock.includes("github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository") &&
    scanBlock.includes("github.event_name == 'workflow_dispatch' && inputs.ref != '' && github.ref == format('refs/heads/{0}', inputs.ref)") &&
    scanBlock.includes("inputs.authorize_l4 == 'yes'") &&
    scanBlock.includes("needs.fast-validation.outputs.l4_required == 'true'"),
    'artifact scan must run only for same-repository PR or explicitly authorized P0 workflow-dispatch E2E outputs');
  assert.match(source.slice(upload, upload + 500), /steps\.scan-artifacts\.outputs\.safe == 'true'/);
  assert.match(scanBlock, /CANDIDATE_PATHS=\(test-results playwright-report \/tmp\/local-gateway-server\.log\)/);
  assert.match(scanBlock, /if \[ -e "\$candidate" \]; then[\s\S]*SCAN_PATHS\+=\("\$candidate"\)/);
  assert.match(scanBlock, /-f "\$GITHUB_STEP_SUMMARY"/);
  assert.match(scanBlock, /steps\.output-canary\.outcome == 'success'/);
  assert.match(scanBlock, /DIAGNOSTICS_SKIPPED: no output surface was produced/);
  assert.match(scanBlock, /Record bounded L4 diagnostic status/);
  assert.ok(scanBlock.includes('/tmp/local-gateway-server.log'), 'local Gateway logs must remain in the secret-canary scan');
  assert.match(scanBlock, /node scripts\/secret-canary-scan\.mjs --paths "\$\{SCAN_PATHS\[@\]\}"/);
  assert.doesNotMatch(source, /pages-preview-deploy\.log|wrangler pages deploy/);
  const prCheck = source.indexOf('prTitle.includes(canary) || prBody.includes(canary)');
  const prCreate = source.indexOf('github.rest.pulls.create', prCheck);
  assert.ok(prCheck >= 0 && prCreate > prCheck, 'generated PR title/body must be scanned before API publication');
  const validationScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'run-test-project-validation.sh'), 'utf8');
  const streamScript = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'runner-log-stream.py'), 'utf8');
  const testScan = validationScript.indexOf('node scripts/secret-canary-scan.mjs --paths "$TEST_LOG"');
  const testPrint = validationScript.indexOf('cat "$TEST_LOG"', testScan);
  const testArtifact = validationScript.indexOf('cp "$TEST_LOG" .ci-evidence/runner-log/validation.log', testScan);
  assert.ok(testScan >= 0 && testPrint > testScan && testArtifact > testScan,
    'test stdout/stderr must be secret-scanned before printing or artifact publication');
  assert.ok(validationScript.includes('tee -a "$TEST_LOG" >/dev/null'));
  assert.ok(validationScript.includes('if [[ "$SCAN_STATUS" -eq 0 ]]; then\n  cat "$TEST_LOG"'));
  assert.ok(validationScript.includes('python3 scripts/runner-log-stream.py --file "$TEST_LOG" --done-file "$DONE_FILE"'));
  const redactAt = streamScript.indexOf('line = redact_line(raw_line, secrets');
  const payloadAt = streamScript.indexOf('payload = {', redactAt);
  assert.ok(redactAt >= 0 && payloadAt > redactAt,
    'OIDC uploader must redact each real Runner line before creating the Gateway request payload');
});



test('both Cloudflare E2E workflows wait/retry transient secret registration and avoid a redundant deploy', () => {
  const autoDebugWorkflow = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'code-auto-debug-cloudflare-e2e.yml'),
    'utf8'
  );
  for (const [source, config] of [
    [workflow, 'wrangler.e2e.toml'],
    [autoDebugWorkflow, 'wrangler.code-auto-debug-e2e.toml']
  ]) {
    const deployCommand = './node_modules/.bin/wrangler deploy --config ' + config;
    const secretCommand = './node_modules/.bin/wrangler secret put';
    const deployAt = source.indexOf(deployCommand);
    const secretAt = source.indexOf(secretCommand);
    const deployCount = source.split(deployCommand).length - 1;
    assert.ok(deployAt >= 0 && secretAt > deployAt, config + ' must create the Worker before secret injection');
    assert.equal(deployCount, 1, config + ' must not perform a redundant deploy after secret put');
    assert.ok(source.includes('for attempt in {1..30}; do'), config + ' must use bounded retries');
    assert.ok(source.includes('10007|This Worker does not exist on your account'), config + ' must retry only the transient missing-Worker error');
    const scanAt = source.indexOf('node scripts/secret-canary-scan.mjs --paths "$log_file"');
    const catAt = source.indexOf('cat "$log_file"', scanAt);
    assert.ok(scanAt >= 0 && catAt > scanAt, config + ' secret command output must be scanned before printing');
  }
  assert.match(workflow, /CANARY_PROBE_OUTCOME:-skipped/);
});

test('Cron Issue Agent scans canary and real credentials before artifact publication', () => {
  const cron = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'cron-issue-agent.yml'), 'utf8');
  const agent = fs.readFileSync(path.join(__dirname, '..', '.github', 'scripts', 'issue-agent.mjs'), 'utf8');
  const scanner = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'secret-canary-scan.mjs'), 'utf8');
  for (const credential of [
    'process.env.SECRET_CANARY',
    'process.env.OPENMANUS_USER_TOKEN',
    'process.env.GH_TOKEN',
    'process.env.GITHUB_TOKEN',
    'process.env.CLOUDFLARE_API_TOKEN',
    'process.env.OPENROUTER_KEYS',
    'process.env.WORKBENCH_E2E_SECRET',
    'process.env.WORKER_TEST_TOKEN',
    'process.env.BOOTSTRAP_SECRET'
  ]) assert.ok(scanner.includes(credential), 'scanner must inspect ' + credential);
  const canaryCreate = cron.indexOf('SECRET_CANARY="$(openssl rand -hex 32)"');
  const canaryMask = cron.indexOf('echo "::add-mask::$SECRET_CANARY"');
  const agentRun = cron.indexOf('run: node .github/scripts/issue-agent.mjs');
  const scan = cron.indexOf('Scan Issue Agent logs before artifact publication');
  const upload = cron.indexOf('- name: Upload execution log');
  assert.ok(canaryCreate >= 0 && canaryMask > canaryCreate && agentRun > canaryMask, 'Cron canary must be masked before the agent runs');
  assert.ok(scan > agentRun && upload > scan, 'agent artifact scan must precede upload');
  assert.match(cron.slice(upload, upload + 350), /steps\.scan-agent-artifact\.outputs\.safe == 'true'/);
  assert.match(agent, /if \(containsCredential\(record\)\)/, 'credential-bearing log records must be blocked before stdout');
  assert.match(agent, /credentialOutputBlocked = true/);
  assert.match(agent, /if \(credentialOutputBlocked\) throw new Error/, 'any credential-bearing log must prevent later Issue publication');
  assert.match(agent, /if \(containsCredential\(body\)\) throw new Error/, 'credential-bearing Issue comments must be blocked before publication');
});

test('branch preview workflow scans deployment output before publishing it', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'deploy-branch-preview.yml'), 'utf8');
  assert.match(source, /SECRET_CANARY="\$\(openssl rand -hex 32\)"/);
  assert.match(source, /echo "::add-mask::\$SECRET_CANARY"/);
  const capture = source.indexOf('> /tmp/branch-preview-deploy.log 2>&1');
  const scan = source.indexOf('node ../scripts/secret-canary-scan.mjs --paths /tmp/branch-preview-deploy.log');
  const publish = source.indexOf('cat /tmp/branch-preview-deploy.log', scan);
  assert.ok(capture >= 0 && scan > capture && publish > scan, 'branch preview deploy output must be scanned before printing');
});


test('Cron preview smoke never publishes raw backend response or model content to Actions logs', () => {
  const cron = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'cron-issue-agent.yml'), 'utf8');
  const start = cron.indexOf('- name: Verify Cron token can call code-mode endpoint');
  const end = cron.indexOf('  poll-and-process:', start);
  assert.ok(start >= 0 && end > start, 'Cron preview smoke step must exist');
  const smoke = cron.slice(start, end);
  assert.doesNotMatch(smoke, /jq -r '\.error \/\/ \.choices\[0\]\.message\.content/,
    'HTTP error response bodies must not be printed to Actions logs');
  assert.doesNotMatch(smoke, /head -c 1000 \/tmp\/cron-agent-preview\.json/,
    'successful raw JSON response must not be printed to Actions logs');
  assert.doesNotMatch(smoke, /printf '%s' "\$ANSWER"/,
    'unexpected model response content must not be printed to Actions logs');
  assert.match(smoke, /Preview response bytes:/, 'diagnostics may report response size');
  assert.match(smoke, /Response characters:/, 'diagnostics may report answer length only');
});
