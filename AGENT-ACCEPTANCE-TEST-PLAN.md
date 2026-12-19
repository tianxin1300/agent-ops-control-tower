# Agent Acceptance Test Plan — 15-category historical baseline

> **Status: PARTIALLY RECOVERED / NEEDS_RECOVERY.** This file restores the missing canonical link and the verifiable acceptance taxonomy. It does not claim that all 300 original case definitions have been recovered. No original case IDs, inputs, operations, expected results, or failure criteria are invented here.

## 1. Historical baseline and separation rules

`PHASE-2-WORKBENCH-CHARTER.md` records a formal historical baseline of **15 categories × 20 independent cases = 300 cases**. The baseline remains valid and is not replaced by the Workbench 14-item charter, the repository-wide Node TAP count, or the separate, unmerged 541-case proposal in PR #136.

- Preserve original case IDs and historical evidence whenever they can be located.
- Recovered test evidence may be cross-referenced by multiple architecture modules, but each case has exactly one primary category and is counted once.
- Workbench 14 items and the 300-case historical baseline are separate acceptance systems. Evidence may be cross-linked; denominators and completion claims must not be combined.
- The later `docs/WORKBENCH-541-TEST-PLAN.md` is a distinct expansion plan (221 baseline + 320 additions = 541 target). It is not proof that the original 300 case-by-case definitions were recovered.
- A case is not PASS merely because a test file or identifier exists. Execution evidence must match the exact SHA, scope, environment and run. Skipped, blocked, unexecuted or mock-only evidence must retain its actual evidence tier.

## 2. Fifteen-category inventory

| # | Historical category | Quota | Default primary P0–P7/module mapping | Known source/evidence anchors | Recovery status |
|---:|---|---:|---|---|---|
| 1 | Permission boundaries | 20 | P0 / Workbench (Trust & Governance is cross-cutting) | `tests/workbench-acceptance.test.cjs` (`ACCEPTANCE PERMISSION-01`); `tests/workbench-behavior.test.cjs` (`WB-PERM-01..06`) | PARTIAL_RECOVERED |
| 2 | Idempotency | 20 | P0 / Workbench (P4 Workflow Engine secondary) | `ACCEPTANCE IDEMPOTENCY-01`, `ACCEPTANCE IDEMPOTENCY-CONCURRENT-CREATE-01`; `WB-DISCARD-03` | PARTIAL_RECOVERED |
| 3 | Multi-file review | 20 | P0 / Workbench | `ACCEPTANCE MULTI-REVIEW-01`, `ACCEPTANCE MULTI-REVIEW-RECOVERY-01`; `WB-REVIEW-01..07` | PARTIAL_RECOVERED |
| 4 | Failure cleanup | 20 | P0 / Workbench (P4 Workflow Engine secondary) | `ACCEPTANCE CLEANUP-01`, `CREATE-CLEANUP-01`, `LOCK-CLEANUP-01`, `DISCARD-AUDIT-RECOVERY-01` | PARTIAL_RECOVERED |
| 5 | Branch isolation | 20 | P0 / Workbench | `ACCEPTANCE BRANCH-01`; `WB-ISO-01..04`; project registry/read tests | PARTIAL_RECOVERED |
| 6 | Conflict protection | 20 | P0 / Workbench (P4 Workflow Engine secondary) | `ACCEPTANCE CONFLICT-01`, `MERGE-CAS-01..07`, `WORKBENCH-CAS-CONFLICT-01`; `WB-MERGE-01` | PARTIAL_RECOVERED |
| 7 | History and rollback | 20 | P0 / Workbench (P4 Workflow Engine secondary) | `ACCEPTANCE RETRY-ROLLBACK-01`, `WORKBENCH-ROLLBACK-LOCK-01`, `WB-ROLLBACK-01..03` | PARTIAL_RECOVERED |
| 8 | Preview isolation | 20 | P0 / Workbench (P4 Workflow Engine secondary) | `WORKBENCH-PAGES-PREVIEW-01..04`, `WORKBENCH-PREVIEW-SCOPE-01`; `WB-PREVIEW-01..04` | PARTIAL_RECOVERED |
| 9 | File review and push consistency | 20 | P0 / Workbench | `ACCEPTANCE REVIEW-01`, `WORKBENCH-RENAME-DIFF-01`, `RENAME-REJECT-MERGE-01`; multi-file review tests | PARTIAL_RECOVERED |
| 10 | Task recovery | 20 | P4 / Workflow Engine (P0 Workbench origin) | `P2-CHECKPOINT-005..010`; `WB3-RECOVER-001..015` | PARTIAL_RECOVERED |
| 11 | Agent command permissions | 20 | P5 / Trust & Governance (P0 Workbench entry) | Workbench permission/confirmation guards and command-route authorization tests; exact historical 20-case set not located | NEEDS_RECOVERY |
| 12 | Concurrent editing | 20 | P4 / Workflow Engine (P0 Workbench entry) | `WORKBENCH-SAVE-CAS-01`, `WORKBENCH-CONCURRENCY-01`, lock/heartbeat tests, `WB3-RACE-001..020` | PARTIAL_RECOVERED |
| 13 | Automatic repair | 20 | P0 / Workbench (P1 AI Team integration is a later reuse path) | `tests/code-auto-debug.test.cjs` and retry/rollback acceptance references; exact original 20-case set not located | PARTIAL_RECOVERED |
| 14 | Project and personal memory | 20 | P6 / Knowledge & Observability (AgentOS cognitive core) | `tests/code-project-memory-crud.test.cjs`, project context and preference acceptance references | PARTIAL_RECOVERED |
| 15 | Mobile editor | 20 | P0 / Workbench | `tests/workbench-mobile-preview.spec.cjs` (`WB3-MOBILE-003..020`); mobile UI acceptance history | PARTIAL_RECOVERED |

**Baseline denominator: 300.** This table recovers the 15 category names and source anchors, not 300 individual test definitions. The primary P0–P7/module mapping is a category-level default for recovery triage; when an original case is recovered, record its explicit primary mapping and any secondary module mapping on that individual case. Do not treat the default as evidence that the underlying feature is implemented or accepted. The number of original cases recovered with complete original ID + input + operation + expected result + failure criterion is **not yet established**; do not infer it from test counts or the number of source assertions.

## 3. Evidence files already found

- `tests/workbench-acceptance.test.cjs`: current main contains named acceptance tests for permissions, branch/main protection, review, conflicts, idempotency, cleanup, locking, merge CAS, rollback, preview and project switching.
- `tests/workbench-behavior.test.cjs`: current main contains named Workbench behavior tests for permissions, isolation, review, Manifest, merge, discard, rollback, locking and preview.
- `tests/workbench-acceptance-phase1.test.cjs`: current main contains the P1 phase acceptance definitions and WB2 expansion cases.
- `tests/workbench-mobile-preview.spec.cjs`: current main contains mobile preview/editor layout cases.
- `tests/workbench-project-read.test.cjs` and `tests/workbench-project-registry.test.cjs`: project authorization and repository isolation cases.
- `tests/workbench-secret-isolation.test.cjs`: secret isolation and workflow output safety cases.
- `tests/workbench-live-unique-cases.mjs`: unique L3/L4 live scenario families, including online, race, recovery and project management.
- Historical PR #136 proposed a separate 541-case expansion, but it is closed and unmerged; its plan file is not present in current main and is not an accepted replacement for this 300-case baseline.

## 4. Recovery ledger rules

For each original case, the recovered ledger must eventually include: original case ID (do not renumber); original category and one primary P0–P7/module mapping; concrete input/preconditions; exact operation/test entry point; expected result and explicit failure criterion; evidence tier (L1 unit/isolated logic, L2 affected-module integration, L3 GitHub lifecycle and Workbench merge/CAS E2E, L4 browser/device/isolated-preview matrix); exact source SHA, Actions run ID/log or manual evidence, and result; cleanup/postcondition for disposable resources.

Use `NEEDS_RECOVERY` when an original detail cannot be established. Do not generate substitute IDs or write plausible test cases as if they were historical originals. New tests, if later authorized, must be separately labeled as new coverage and must not silently fill historical slots. Branch/PR reconciliation and exact-SHA evidence reuse follow the [single repository-wide policy](./BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md).

## 5. Current recovery conclusion

- The historical 15-category taxonomy and 300-case denominator are preserved.
- Current main contains substantial related tests and later expansions; those are evidence candidates, not automatic one-to-one replacements for the original cases.
- The original case-by-case definitions have not been recovered. This file is an evidence-led reconstruction of the 15-category taxonomy from the charter and current test anchors, not a claim that the original plan or all 300 cases were recovered.
- Individual original case definitions and exact historical IDs remain `NEEDS_RECOVERY` until traceable source material is found.