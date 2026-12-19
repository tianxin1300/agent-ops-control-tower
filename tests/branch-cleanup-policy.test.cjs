'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  hasRunOwnershipEvidence,
  hasRuntimeRecoveryOwnershipEvidence,
  parseRuntimeRecoveryRef,
  isEligibleMergedPR,
  isIntegratedBranch,
  parseE2ERef,
  referencesOpenPullRequest
} = require('../scripts/branch-cleanup-policy.cjs');
const cleanupWorkflow = fs.readFileSync(path.resolve(__dirname, '../.github/workflows/cleanup-merged-branches.yml'), 'utf8');

const cutoff = Date.parse('2026-12-01T00:00:00Z');
const repository = 'tianxin1300/openmanus-gateway';
const testRun = {
  id: 45990400693,
  run_attempt: 1,
  path: '.github/workflows/test-project.yml',
  status: 'completed',
  conclusion: 'cancelled',
  head_sha: 'source-sha',
  updated_at: '2026-11-27T11:26:09Z'
};

test('only exact run-owned E2E ref shapes are recognized', () => {
  assert.deepEqual(parseE2ERef('code/e2e-workbench-merge-45990400693-1-head'), {
    runId: '45990400693',
    attempt: '1',
    workflowPath: '.github/workflows/test-project.yml',
    role: 'test',
    expectedCommitMessage: 'test: real Worker merge E2E 45990400693-1',
    markerPath: 'e2e-workbench-45990400693-1.owner'
  });
  assert.equal(parseE2ERef('code/e2e-workbench-merge-47582616993-1-head').expectedCommitMessage,
    'test: real Worker merge E2E 47582616993-1');
  assert.equal(parseE2ERef('code/e2e-workbench-merge-45994438862-1-head').expectedCommitMessage,
    'test: real Worker merge E2E 45994438862-1');
  assert.equal(parseE2ERef('code/project-mwx0tjw5-fe2f23b6eb58da7c'), null);
  assert.equal(parseE2ERef('code/e2e-workbench-merge-45990400693-1-base'), null);
  assert.equal(parseE2ERef('e2e/workbench-merge-45990400693-1-base').markerPath,
    'e2e-workbench-45990400693-1.owner');
  assert.equal(parseE2ERef('e2e/workbench-cas-45990400693-1-head').runId, '45990400693');
});

test('a cancelled test-project ref is eligible only with exact run, commit, age, and mainline provenance', () => {
  const name = 'code/e2e-workbench-merge-45990400693-1-head';
  const valid = {
    name,
    commitMessage: 'test: real Worker merge E2E 45990400693-1',
    markerContent: 'workbench-e2e-owner:tianxin1300/openmanus-gateway:45990400693-1\n',
    tipParents: [{ sha: 'owner-sha' }],
    ownerCommit: {
      sha: 'owner-sha',
      message: 'test: E2E branch owner 45990400693-1',
      parents: [{ sha: 'source-sha' }]
    },
    repository,
    run: testRun,
    sourceInMain: true,
    cutoff
  };
  assert.equal(hasRunOwnershipEvidence(valid), true);
  assert.equal(hasRunOwnershipEvidence({ ...valid, sourceInMain: false }), false);
  assert.equal(hasRunOwnershipEvidence({ ...valid, commitMessage: 'test(workbench): unrelated change' }), false);
  assert.equal(hasRunOwnershipEvidence({ ...valid, tipParents: [{ sha: 'unrelated-sha' }] }), false);
  assert.equal(hasRunOwnershipEvidence({
    ...valid,
    ownerCommit: { ...valid.ownerCommit, parents: [{ sha: 'unrelated-sha' }] }
  }), false);
  assert.equal(hasRunOwnershipEvidence({ ...valid, run: { ...testRun, id: 45990609580 } }), false);
  assert.equal(hasRunOwnershipEvidence({ ...valid, run: { ...testRun, run_attempt: 2 } }), false);
  assert.equal(hasRunOwnershipEvidence({ ...valid, run: { ...testRun, path: '.github/workflows/other.yml' } }), false);
  assert.equal(hasRunOwnershipEvidence({
    ...valid,
    run: { ...testRun, updated_at: '2026-12-02T00:00:00Z' }
  }), false);
});

test('marker-owned base/head refs require the exact workflow and run marker', () => {
  const name = 'e2e-workbench-cas-45990400693-1-base';
  const valid = {
    name,
    markerContent: 'workbench-e2e-owner:tianxin1300/openmanus-gateway:45990400693-1\n',
    commitMessage: 'test: E2E branch owner 45990400693-1',
    tipParents: [{ sha: 'source-sha' }],
    repository,
    run: testRun,
    sourceInMain: true,
    cutoff
  };
  assert.equal(hasRunOwnershipEvidence(valid), true);
  assert.equal(hasRunOwnershipEvidence({ ...valid, markerContent: 'wrong\n' }), false);
  assert.equal(hasRunOwnershipEvidence({ ...valid, tipParents: [{ sha: 'unexpected-sha' }] }), false);
  assert.equal(hasRunOwnershipEvidence({
    ...valid,
    commitMessage: 'test: E2E branch owner 45990400693-1\n\nsecond parent',
    tipParents: [{ sha: 'source-sha' }, { sha: 'other-sha' }]
  }), false);
  assert.equal(hasRunOwnershipEvidence({
    ...valid,
    run: { ...testRun, path: '.github/workflows/workbench-cloudflare-e2e.yml' }
  }), false);
});

test('open PR heads and bases both protect the branch ref', () => {
  const prs = [
    { head: { ref: 'feature/head', repo: { full_name: repository } }, base: { ref: 'main', repo: { full_name: repository } } },
    { head: { ref: 'feature/fork', repo: { full_name: 'someone/fork' } }, base: { ref: 'e2e/base', repo: { full_name: repository } } }
  ];
  assert.equal(referencesOpenPullRequest(prs, repository, 'feature/head'), true);
  assert.equal(referencesOpenPullRequest(prs, repository, 'e2e/base'), true);
  assert.equal(referencesOpenPullRequest(prs, repository, 'feature/fork'), false);
  assert.equal(referencesOpenPullRequest(prs, repository, 'unrelated'), false);
});

test('cleanup checks out the policy helper and keeps preview/delete confirmation gates', () => {
  assert.match(cleanupWorkflow, /uses:\s*actions\/checkout@v4[\s\S]*?branch-cleanup-policy\.cjs/);
  assert.match(cleanupWorkflow, /mode === "delete" && confirmation !== "DELETE"/);
  assert.match(cleanupWorkflow, /state: "open", per_page: 100/);
  assert.match(cleanupWorkflow, /referencesOpenPullRequest\(stillOpen, repository, item\.name\)/);
});
test('integrated branches are safe cleanup candidates only when their history is in main or their tree is identical', () => {
  assert.equal(isIntegratedBranch({ comparisonStatus: 'ahead', aheadBy: 12, behindBy: 0 }), true);
  assert.equal(isIntegratedBranch({ comparisonStatus: 'identical', aheadBy: 0, behindBy: 0 }), true);
  assert.equal(isIntegratedBranch({ comparisonStatus: 'diverged', aheadBy: 3, behindBy: 2, branchTreeSha: 'same-tree', mainTreeSha: 'same-tree' }), true);
  assert.equal(isIntegratedBranch({ comparisonStatus: 'behind', aheadBy: 0, behindBy: 5, branchTreeSha: 'old-tree', mainTreeSha: 'main-tree' }), false);
  assert.equal(isIntegratedBranch({ comparisonStatus: 'diverged', aheadBy: 3, behindBy: 2, branchTreeSha: 'other-tree', mainTreeSha: 'main-tree' }), false);
});


test('cleanup runs automatically after merged PRs and successful production deploys, plus a weekly sweep', () => {
  assert.match(cleanupWorkflow, /pull_request:[\s\S]*?branches: \[main\][\s\S]*?types: \[closed\]/);
  assert.match(cleanupWorkflow, /workflow_run:[\s\S]*?workflows: \["deploy-project", "deploy-worker"\][\s\S]*?types: \[completed\]/);
  assert.match(cleanupWorkflow, /schedule:[\s\S]*?cron: "23 4 \* \* 1"/);
  assert.match(cleanupWorkflow, /eventPayload\.pull_request\?\.merged === true/);
  assert.match(cleanupWorkflow, /eventPayload\.workflow_run\?\.conclusion === "success"/);
  assert.match(cleanupWorkflow, /allowedDeployWorkflows\.has\(eventPayload\.workflow_run\?\.name\)/);
  assert.match(cleanupWorkflow, /mode === "automatic"/);
  assert.match(cleanupWorkflow, /CLEANUP_MODE: \$\{\{ github\.event_name ===?[^\n]*automatic/);
});

test('automated cleanup keeps immediate merge cleanup separate from aged scheduled/deploy sweeps', () => {
  assert.match(cleanupWorkflow, /github\.event_name == 'workflow_dispatch' && format\('\{0\}', inputs\.min_age_days\) \|\| '30'/);
  assert.match(cleanupWorkflow, /branchCommitDate <= cutoff/);
  assert.match(cleanupWorkflow, /immediatePRNumber: automaticPR \? eventPayload\.pull_request\.number : null/);
  assert.match(cleanupWorkflow, /immediateHeadSha: automaticPR \? eventPayload\.pull_request\.head\.sha : null/);
  assert.match(cleanupWorkflow, /referencesOpenPullRequest\(openPRs, repository, name\)/);
  assert.match(cleanupWorkflow, /latest\.data\.commit\.sha !== item\.sha/);
});

test('immediate merged-PR cleanup remains eligible during the final pre-delete recheck', () => {
  const cutoff = Date.parse('2026-11-17T00:00:00Z');
  const recent = {
    mergedAt: '2026-12-17T01:17:26Z',
    cutoff,
    prNumber: 1534,
    prHeadSha: 'exact-head-sha',
    immediatePRNumber: 1534,
    immediateHeadSha: 'exact-head-sha'
  };
  assert.equal(isEligibleMergedPR(recent), true);
  assert.equal(isEligibleMergedPR({ ...recent, immediatePRNumber: 1533 }), false);
  assert.equal(isEligibleMergedPR({ ...recent, immediateHeadSha: 'different-sha' }), false);
  assert.equal(isEligibleMergedPR({ ...recent, immediatePRNumber: null, immediateHeadSha: null }), false);
  assert.equal(isEligibleMergedPR({ ...recent, mergedAt: '2026-11-16T23:59:59Z', immediatePRNumber: null, immediateHeadSha: null }), true);
  assert.equal(isEligibleMergedPR({ ...recent, mergedAt: 'invalid-date' }), false);
});

test('both candidate discovery and final deletion recheck use the same immediate-merge eligibility helper', () => {
  assert.match(cleanupWorkflow, /isEligibleMergedPR\(\{/);
  assert.equal((cleanupWorkflow.match(/isEligibleMergedPR\(\{/g) || []).length, 2);
});


test('only exact runtime recovery E2E ref shapes are recognized', () => {
  assert.deepEqual(parseRuntimeRecoveryRef('code/recover-stale-current-46792383660-1796177360360-9c9211829d37a17d'), {
    scenario: 'current',
    runId: '46792383660',
    timestamp: '1796177360360',
    suffix: '9c9211829d37a17d',
    workflowPath: '.github/workflows/workbench-cloudflare-e2e.yml'
  });
  assert.equal(parseRuntimeRecoveryRef('code/recover-stale-discard-46792383660-1796177377012-2de48b60562f5d4d').scenario, 'discard');
  assert.equal(parseRuntimeRecoveryRef('code/recover-stale-current-46792383660-1796177360360-not-a-sha'), null);
  assert.equal(parseRuntimeRecoveryRef('code/recover-stale-other-46792383660-1796177360360-9c9211829d37a17d'), null);
  assert.equal(parseRuntimeRecoveryRef('code/project-abc123'), null);
});

test('runtime recovery refs require exact completed-run, rollback-commit, and integrated-base provenance', () => {
  const run = {
    id: 46792383660,
    status: 'completed',
    path: '.github/workflows/workbench-cloudflare-e2e.yml',
    head_repository: { full_name: repository },
    updated_at: '2026-12-02T02:18:35Z'
  };
  const baseCommit = { sha: 'base-sha', tree: { sha: 'base-tree' } };
  const testCommit = {
    sha: 'test-sha',
    message: 'test: Cloudflare Worker runtime E2E 46792383660',
    parents: [{ sha: 'base-sha' }]
  };
  const mergeCommit = {
    sha: 'merge-sha',
    message: 'Cloudflare Worker runtime E2E 46792383660',
    parents: [{ sha: 'base-sha' }, { sha: 'test-sha' }]
  };
  const tipCommit = {
    sha: 'tip-sha',
    message: 'Rollback: Cloudflare Worker runtime E2E 46792383660',
    parents: [{ sha: 'merge-sha' }],
    tree: { sha: 'base-tree' }
  };
  const valid = {
    name: 'code/recover-stale-current-46792383660-1796177360360-9c9211829d37a17d',
    repository,
    run,
    tipCommit,
    mergeCommit,
    testCommit,
    baseCommit,
    baseInMain: true,
    cutoff: Date.parse('2026-12-03T00:00:00Z')
  };
  assert.equal(hasRuntimeRecoveryOwnershipEvidence(valid), true);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, baseInMain: false }), false);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, run: { ...run, id: 46792383661 } }), false);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, run: { ...run, path: '.github/workflows/test-project.yml' } }), false);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, run: { ...run, status: 'in_progress' } }), false);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, run: { ...run, updated_at: '2026-12-04T00:00:00Z' } }), false);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, tipCommit: { ...tipCommit, tree: { sha: 'different-tree' } } }), false);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, tipCommit: { ...tipCommit, message: 'unrelated rollback' } }), false);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, mergeCommit: { ...mergeCommit, parents: [{ sha: 'base-sha' }] } }), false);
  assert.equal(hasRuntimeRecoveryOwnershipEvidence({ ...valid, testCommit: { ...testCommit, parents: [{ sha: 'wrong-base' }] } }), false);
});

test('runtime E2E recovery artifact candidates are revalidated immediately before deletion', () => {
  assert.match(cleanupWorkflow, /async function runtimeRecoveryOwnership\(/);
  assert.match(cleanupWorkflow, /const runtimeRecovery = await runtimeRecoveryOwnership\(name, sha, mainSha\)/);
  assert.match(cleanupWorkflow, /item\.kind === "runtime E2E artifact"/);
  assert.match(cleanupWorkflow, /runtime E2E rollback\/base ancestry proof changed/);
});
