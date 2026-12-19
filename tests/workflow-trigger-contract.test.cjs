'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Guard the trigger map: duplicate YAML keys can leave an Actions run with zero jobs.
test('test-project validates on PR/manual entry and does not rerun on main merge push', () => {
  const source = fs.readFileSync(path.join(__dirname, '../.github/workflows/test-project.yml'), 'utf8');
  const declarations = source.match(/^  workflow_dispatch:\s*$/gm) || [];
  assert.equal(declarations.length, 1, 'duplicate workflow_dispatch YAML keys can invalidate workflow loading');
  assert.match(source, /^  pull_request:\s*$/m);
  assert.doesNotMatch(source, /^  push:\s*$/m, 'main merge must not repeat validation already completed on the PR merge tree');
});

test('Cloudflare Git integration exclusively owns Worker production deployments', () => {
  const workerWorkflow = path.join(__dirname, "../.github/workflows/deploy-worker.yml");
  assert.equal(fs.existsSync(workerWorkflow), false, "manual Worker production deployment workflow must be retired");
  const pages = fs.readFileSync(path.join(__dirname, "../.github/workflows/deploy-project.yml"), "utf8");
  assert.match(pages, /^  workflow_dispatch:\s*$/m, "Pages keeps its separately authorized deployment path");
  assert.doesNotMatch(pages, /^  push:\s*$/m, "Pages must not race Cloudflare Git integration on main pushes");
});

test('inline run scalars do not contain YAML mapping indicators', () => {
  const workflowDir = path.join(__dirname, '../.github/workflows');
  const files = fs.readdirSync(workflowDir).filter(name => name.endsWith('.yml') || name.endsWith('.yaml'));
  for (const name of files) {
    const source = fs.readFileSync(path.join(workflowDir, name), 'utf8');
    for (const [index, line] of source.split(/\r?\n/).entries()) {
      const match = line.match(/^\s*run:\s+(?![|>])(.+)$/);
      if (!match) continue;
      assert.doesNotMatch(match[1], /:\\s/, `${name}:${index + 1} has a colon-space in an inline YAML run scalar; use run: | instead`);
    }
  }
});


test('production deployment dispatch is restricted to the remaining Pages-only workflow', () => {
  const relay = fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');
  assert.match(relay, /production_deploys = \{"deploy-project\.yml"\}/);
  assert.match(relay, /if ref != "main" or set\(inputs\) != \{"ref", "request_id", "authorize_deploy"\} or inputs\.get\("ref"\) != "main":/);
  assert.match(relay, /inputs\.get\("authorize_deploy"\) != "yes"/);
  assert.match(relay, /agentos-main-\[a-z0-9-\]\{8,120\}/);
  assert.match(relay, /blocked = \{"apply-v105\.yml"\}/);
  assert.match(relay, /not explicit_cleanup and not explicit_installation and not explicit_workbench_write and lower not in production_deploys and not any\(re\.fullmatch\(p, lower\) for p in category_patterns\)/);
  for (const file of ["deploy-project.yml"]) {
    const workflow = fs.readFileSync(path.join(__dirname, "../.github/workflows", file), "utf8");
    assert.match(workflow, /authorize_deploy:/);
    assert.match(workflow, /inputs\.authorize_deploy == 'yes'/);
  }
});

test('merged-branch cleanup dispatch is exact-name, main-only, and requires deletion confirmation', () => {
  const relay = fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');
  assert.match(relay, /explicit_cleanup = lower == "cleanup-merged-branches\.yml"/);
  assert.match(relay, /if ref != "main" or not required\.issubset\(inputs\) or set\(inputs\) - allowed:/);
  assert.match(relay, /mode not in \{"preview", "delete"\}/);
  assert.match(relay, /0 <= int\(age_text\) <= 3650/);
  assert.match(relay, /mode == "delete" and confirmation != "DELETE"/);
  assert.match(relay, /mode == "preview" and confirmation/);
});


test('relay skips only overlapping test-project dispatches for the same source commit', () => {
  const relay = fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');
  assert.match(relay, /request\["workflow"\] == "test-project\.yml"/);
  assert.match(relay, /run\.get\("head_sha"\) == target_sha/);
  assert.match(relay, /run\.get\("status"\) in \{"queued", "in_progress"\}/);
  assert.match(relay, /SKIP_DUPLICATE_ACTIVE_DISPATCH/);
  assert.match(relay, /Completed runs remain retryable/);
});

test('relay permits only the exact authorized P0 test-project input schema and matching ref', () => {
  const relay = fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/test-project.yml'), 'utf8');
  assert.match(relay, /not \{"ref", "authorize_l4"\}\.issubset\(inputs\) or set\(inputs\) - \{"ref", "authorize_l4", "request_id", "task_id"\}/);
  assert.match(relay, /request_id\.startswith\("mcp-"\) and "task_id" not in inputs/);
  assert.match(relay, /task_bound_workbench_ref = bool\(inputs\.get\("task_id"\)\)/);
  assert.match(relay, /ref\.startswith\("fix\/p0-"\) or ref\.startswith\("ci\/"\) or task_bound_workbench_ref/);
  assert.match(relay, /inputs\.get\("authorize_l4"\) not in \{"no", "yes"\}/);
  assert.match(workflow, /inputs\.ref != ''.*github\.ref == format\('refs\/heads\/\{0\}', inputs\.ref\).*inputs\.authorize_l4 == 'yes'/);
  assert.match(workflow, /github\.ref == format\('refs\/heads\/\{0\}', inputs\.ref\)/);
});

test('installation preparation dispatch is main-only and requires exact one-run authorization', () => {
  const relay = fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');
  assert.match(relay, /explicit_installation = lower == "installation-environment-prepare\.yml"/);
  assert.match(relay, /not explicit_installation and not explicit_workbench_write and lower not in production_deploys/);
  assert.match(relay, /if ref != "main" or set\(inputs\) != required or inputs\.get\("ref"\) != "main":/);
  assert.match(relay, /inputs\.get\("authorize_installation"\) != "yes"/);
  assert.match(relay, /agentos-install-main-\[a-z0-9-\]\{8,80\}/);
});


test('Workbench Git writes are admitted only through the existing Relay with a request-scoped idempotency key', () => {
  const relay = fs.readFileSync(path.join(__dirname, '../.github/workflows/controlled-workflow-dispatch-relay.yml'), 'utf8');
  const target = fs.readFileSync(path.join(__dirname, '../.github/workflows/workbench-github-write.yml'), 'utf8');
  assert.ok(relay.includes('description: Server-generated idempotency key'));
  assert.ok(relay.includes('explicit_workbench_write = lower == "workbench-github-write.yml"'));
  assert.ok(relay.includes('SKIP_DUPLICATE_REQUEST_ID'));
  assert.ok(relay.includes('inputs.get("operation") not in {"create_branch", "update_file", "patch_file", "delete_file", "delete_branch", "merge_branch", "rollback"}'));
  assert.ok(relay.includes('inputs.get("request_id") != request_id'));
  assert.ok(relay.includes('inputs["request_id"] = request_id'), "Relay must forward its authenticated request id to the target workflow");
  assert.match(relay, /common = \{"request_id", "task_id",/);
  assert.match(relay, /Workbench writes require the Gateway-bound task_id/);
  assert.match(target, /task_id:\s*\n\s+description: Gateway-bound immutable Workbench task id/);
  assert.match(target, /TASK_ID: \$\{\{ inputs\.task_id \}\}/);
  assert.ok(target.includes('run-name: Workbench Git write'));
  assert.ok(target.includes('contents: write'));
  assert.ok(target.includes('allowed_paths_json'));
  assert.ok(target.includes('expected_head_sha'));
  assert.ok(target.includes('expected_blob_sha'));
  assert.ok(target.includes('confirm_main_write'));
  assert.ok(target.includes('actions/upload-artifact@v4'));
});
