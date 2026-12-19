'use strict';

const TEST_PROJECT_PATH = '.github/workflows/test-project.yml';
const RUNTIME_E2E_PATH = '.github/workflows/workbench-cloudflare-e2e.yml';

function e2eRef(runId, attempt, workflowPath, role, kind = 'workbench') {
  const runKey = `${runId}-${attempt}`;
  const expectedCommitMessage = role === 'owner'
    ? `test: E2E branch owner ${runKey}`
    : ({
        workbench: `test: disposable workbench E2E ${runKey}`,
        merge: `test: real Worker merge E2E ${runKey}`,
        cas: `test: Worker CAS head ${runKey}`
      })[kind];
  return {
    runId,
    attempt,
    workflowPath,
    role,
    expectedCommitMessage,
    markerPath: `e2e-workbench-${runKey}.owner`
  };
}

function parseE2ERef(name) {
  let match = /^code\/e2e-workbench-(cas|merge)-(\d+)-(\d+)-head$/.exec(name);
  if (match) {
    const [, kind, runId, attempt] = match;
    return e2eRef(runId, attempt, TEST_PROJECT_PATH, 'test', kind);
  }

  match = /^e2e\/workbench-(\d+)-(\d+)-(base|head)$/.exec(name);
  if (match) {
    const [, runId, attempt, refType] = match;
    return e2eRef(runId, attempt, TEST_PROJECT_PATH, refType === 'base' ? 'owner' : 'test');
  }

  match = /^e2e\/workbench-(cas|merge)-(\d+)-(\d+)-(base|head)$/.exec(name);
  if (match) {
    const [, kind, runId, attempt, refType] = match;
    return e2eRef(runId, attempt, TEST_PROJECT_PATH, refType === 'base' ? 'owner' : 'test', kind);
  }

  match = /^e2e-workbench-(cas|merge)-(\d+)-(\d+)-(base|head)$/.exec(name);
  if (match) {
    const [, kind, runId, attempt, refType] = match;
    return e2eRef(runId, attempt, TEST_PROJECT_PATH, refType === 'base' ? 'owner' : 'test', kind);
  }

  match = /^e2e-workbench-runtime-(\d+)-(\d+)$/.exec(name);
  if (match) {
    const [, runId, attempt] = match;
    return e2eRef(runId, attempt, RUNTIME_E2E_PATH, 'owner');
  }

  return null;
}

function hasRunOwnershipEvidence({
  name,
  commitMessage,
  markerContent,
  tipParents,
  ownerCommit,
  repository,
  run,
  sourceInMain,
  cutoff
}) {
  const ref = parseE2ERef(name);
  if (!ref || !sourceInMain || !run) return false;
  if (
    String(run.id) !== ref.runId ||
    String(run.run_attempt) !== ref.attempt ||
    run.status !== 'completed' ||
    run.path !== ref.workflowPath
  ) return false;

  const completedAt = run.completed_at || run.updated_at;
  if (!completedAt || Date.parse(completedAt) > cutoff) return false;

  if (
    String(commitMessage || '').split('\n', 1)[0] !== ref.expectedCommitMessage ||
    markerContent !== `workbench-e2e-owner:${repository}:${ref.runId}-${ref.attempt}\n` ||
    !Array.isArray(tipParents) ||
    tipParents.length !== 1
  ) return false;

  if (ref.role === 'owner') {
    return tipParents[0].sha === run.head_sha;
  }

  return !!ownerCommit &&
    tipParents[0].sha === ownerCommit.sha &&
    String(ownerCommit.message || '').split('\n', 1)[0] === `test: E2E branch owner ${ref.runId}-${ref.attempt}` &&
    Array.isArray(ownerCommit.parents) &&
    ownerCommit.parents.length === 1 &&
    ownerCommit.parents[0].sha === run.head_sha;
}


function parseRuntimeRecoveryRef(name) {
  const match = /^code\/recover-stale-(current|discard|old|merge)-(\d+)-(\d+)-([0-9a-f]{16})$/.exec(String(name || ''));
  if (!match) return null;
  const [, scenario, runId, timestamp, suffix] = match;
  return { scenario, runId, timestamp, suffix, workflowPath: RUNTIME_E2E_PATH };
}

function hasRuntimeRecoveryOwnershipEvidence({
  name,
  repository,
  run,
  tipCommit,
  mergeCommit,
  testCommit,
  baseCommit,
  baseInMain,
  cutoff
}) {
  const ref = parseRuntimeRecoveryRef(name);
  if (!ref || !run || !tipCommit || !mergeCommit || !testCommit || !baseCommit) return false;
  if (
    String(run.id) !== ref.runId ||
    run.status !== 'completed' ||
    run.path !== ref.workflowPath ||
    run.head_repository?.full_name !== repository
  ) return false;

  const completedAt = run.completed_at || run.updated_at;
  if (!completedAt || !Number.isFinite(Date.parse(completedAt)) || Date.parse(completedAt) > cutoff) return false;

  const firstLine = value => String(value || '').split('\n', 1)[0];
  const runId = ref.runId;
  if (
    firstLine(tipCommit.message) !== `Rollback: Cloudflare Worker runtime E2E ${runId}` ||
    !Array.isArray(tipCommit.parents) ||
    tipCommit.parents.length !== 1 ||
    tipCommit.parents[0].sha !== mergeCommit.sha ||
    firstLine(mergeCommit.message) !== `Cloudflare Worker runtime E2E ${runId}` ||
    !Array.isArray(mergeCommit.parents) ||
    mergeCommit.parents.length !== 2 ||
    mergeCommit.parents[0].sha !== baseCommit.sha ||
    mergeCommit.parents[1].sha !== testCommit.sha ||
    firstLine(testCommit.message) !== `test: Cloudflare Worker runtime E2E ${runId}` ||
    !Array.isArray(testCommit.parents) ||
    testCommit.parents.length !== 1 ||
    testCommit.parents[0].sha !== baseCommit.sha ||
    tipCommit.tree?.sha !== baseCommit.tree?.sha ||
    baseInMain !== true
  ) return false;

  return true;
}

function isEligibleMergedPR({ mergedAt, cutoff, prNumber, prHeadSha, immediatePRNumber, immediateHeadSha }) {
  if (!mergedAt || !Number.isFinite(Date.parse(mergedAt))) return false;
  if (Date.parse(mergedAt) <= cutoff) return true;
  return immediatePRNumber != null &&
    Number(prNumber) === Number(immediatePRNumber) &&
    !!immediateHeadSha &&
    prHeadSha === immediateHeadSha;
}

function isIntegratedBranch({ comparisonStatus, aheadBy, behindBy, branchTreeSha, mainTreeSha }) {
  const status = String(comparisonStatus || '').toLowerCase();
  const ahead = Number(aheadBy);
  const behind = Number(behindBy);
  if (status === 'identical') return true;
  if (status === 'ahead' && Number.isFinite(ahead) && ahead >= 0 && behind === 0) return true;
  return !!branchTreeSha && !!mainTreeSha && branchTreeSha === mainTreeSha;
}

function referencesOpenPullRequest(pullRequests, repository, branchName) {
  return pullRequests.some(pr =>
    (pr.head?.repo?.full_name === repository && pr.head.ref === branchName) ||
    (pr.base?.repo?.full_name === repository && pr.base.ref === branchName)
  );
}

module.exports = {
  hasRunOwnershipEvidence,
  isEligibleMergedPR,
  parseRuntimeRecoveryRef,
  hasRuntimeRecoveryOwnershipEvidence,
  isIntegratedBranch,
  parseE2ERef,
  referencesOpenPullRequest
};