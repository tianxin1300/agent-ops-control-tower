# Repository-wide Copilot instructions

Before any repository task, read root `AGENTS.md` and follow it as the shared agent contract. It requires `BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md` to be read and applied before project state or code is inspected.

Do not create duplicate work. At task start, refresh main, complete branch/PR pagination, compare relevant ancestry and actual diffs, and reuse the owning work item and exact-SHA evidence. At task end, recover unique value and update the existing acceptance, memory, and handoff ledgers and PR body. A new conversation is not a reason to repeat implementation or tests. Historical task restrictions expire with their task unless explicitly renewed. Mainline merge and production release each require separate explicit authorization, without blocking branch-level integration, tests or PR preparation. Continue independent work when L2/L3 external dependencies are blocked; follow `ENGINEERING-DEPENDENCY-ISOLATION.md`. Preserve authorization, approval, persistence, lock, recovery, audit, privacy and secret-handling semantics. Distinguish design from implementation and local/mock evidence from remote/production evidence. Every handoff must include exact SHAs, changed paths, tests/run IDs, blockers, authorization boundary and one next action.

---
