# P0 Code Handoff — Task Correlation and Event Envelope

Updated: 2026-12-14

## Scope and ownership

- Workstream: P0 / UEAP task lineage and audit-event envelope.
- Base main SHA: `18a8c2b889e6a16610806d147be2de30607adf8d`.
- Branch: `p0/task-correlation-event-envelope-20261214`.
- This work is isolated from the active governance/document recovery PR #1436 and does not modify any existing PR branch.
- No AgentOS state machine rewrite, no new dependency, no Build-policy change, no Cloudflare resource/secret mutation, and no production deployment.

## Verified baseline

- `worker.js` already persists Workbench task records, parent_task_id, bounded event history, checkpoints, manifests, verification results, delivery evidence and Actions run links.
- Task identity and durable task ownership are already covered by `tests/task-id-lineage.test.cjs` and `tests/task-id-workflow-context.test.cjs`.
- The existing event append path accepted caller-supplied `schema_version`, `event_id`, `task_id`, `correlation_id` and `at` because event properties were spread after server-authored fields.
- Existing task records had no stable `correlation_id`; child task lineage did not expose a shared correlation value.

## Change in this branch

1. Persist a deterministic task correlation ID: top-level tasks use `corr-task-...`; children inherit `corr-parent task id`. Task IDs remain distinct.
2. Version each appended task event with `schema_version: 1`.
3. Resolve a child task's correlation ID from its persisted parent record, so nested descendants retain the root correlation ID; retain a deterministic fallback when the parent record is unavailable.
4. Extend the lineage test to cover parent → child → grandchild correlation continuity.
5. Keep `parent_task_id` immutable after creation while accepting the parent ID only when the child record is first created.
6. Generate an event ID and bind event `task_id`, `correlation_id`, `parent_task_id`, type and timestamp from the server-side task record.
7. Prevent a patch-provided `correlation_id` from overriding the server-derived value.
8. Preserve event-specific payload fields and existing bounded 100-event history / 50-run history.

## Validation boundary

- New tests: `tests/task-correlation-envelope.test.cjs`, cases P0-UEAP-001..005 (event integrity, nested lineage, immutable parent binding, user/repository isolation, correlation override rejection).
- Exact-head run `49272948089` on `397b2583c9dbb37a94f4f5be913aff375333bbb3`: L1 PASS (1,069 tests), L2 PASS, L3 PASS (GitHub lifecycle and Workbench merge/CAS E2E); L4 SKIPPED.
- Regression run `49273770242` on `4cdbece4bb90c1d8078a7a27f978b521bd8e1897`: L1 FAIL (two new parent-lineage tests exposed the initial-parent-ID regression), L2 PASS. Fixed by preferring the already-persisted parent ID and accepting the supplied parent ID only on initial record creation.
- Exact-head run `49273954015` on `009dd2ce08191329949993e29a163f81b09c2e3b`: L1 PASS, L2 PASS, L3 PASS; L4 SKIPPED. L1 passed all 1,069 tests, including the five new P0-UEAP tests.
- Cloudflare Pages PR preview deployed successfully. Cloudflare Workers Build preview was SKIPPED / not deployed. Neither check represents a production deployment.
- No separate Build workflow was run; no Build-policy change. L4 browser/device/isolated preview matrix and real production runtime are not claimed.
- This is a focused task-record/event-envelope increment, not a claim that cross-entry UEAP, Audit Core, durable state machine or Evidence Ledger is complete.

## Next steps

- Before merge, recheck current main SHA, latest PR Head/diff, PR #1436 isolation and all current check runs.
- Merge only after all applicable merge gates pass. Do not modify PR #1436 or its files.


---
