# Agent Continuity & Project Handoff

## Current integration and authorization policy (2026-12-19; supersedes historical task snapshots)

- Restrictions attached to a historical task apply only to that task and expire when it ends unless the user explicitly renews them.
- Completed, verified branch/PR work must be recovered and consolidated into the designated working line. Draft/closed/unmerged status does not mean the underlying implementation is absent.
- PR CI runs only base-to-head change-relevant tests; pure Markdown changes are DOCS_ONLY. Unknown code changes fail safe to the relevant full suite. Full-suite verification runs after merge on main and does not block PR merge.
- L4 runs only for frontend/UI changes. OIDC validation runs only for Runner-chain changes. Other inapplicable checks are SKIPPED/NOT_REQUIRED and are not outstanding work. Task-bound Runner log delivery remains a runtime behavior, not a blanket PR OIDC validation.
- For ordinary code PRs, passing all change-relevant tests and applicable negative gates is standing authorization for merge and corresponding deployment; do not ask each iteration. Re-check exact PR head/base and main before acting. Pause only for HEAD drift or a failed applicable negative gate; ordinary test success cannot override a negative-gate failure.
- Reports contain outcomes, exact SHAs, applicable test/Actions evidence and actual blockers only; do not narrate retrieval or investigation steps.
- Secret/credential changes, destructive resource operations, live payment/funds movement and irreversible core-architecture changes remain subject to their dedicated safety gates.


**Snapshot:** 2026-12-16  
**Repository:** tianxin1300/openmanus-gateway  
**Main implementation SHA checked:** e24879c9612b1fc1018059827b8a2bfec113fec6

## Product mission

Build a global, USD-first, English-first, BYOA multi-agent platform whose local-first Total Agent coordinates user-owned AI provider accounts, tools, projects, and workflows. The authoritative decision record is [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md).

## Non-negotiable direction

- BYOA supports both official provider account authorization and user-supplied API keys.
- The Total Agent, project context, memories, and provider secrets are local-first; cloud services are a minimal, serverless-first control plane, not the default user-data host.
- First- and third-party Scenario Agents share the same versioned Manifest/Capability, validation and runtime authorization contract. A Manifest requests capabilities; it never grants them. Every invocation is re-authorized server-side against user/account ownership, task/project/resource scope, policy, approval and revocation.
- The initial P7 Agent Store release is developer distribution only (authoring, validation, signing/provenance, discovery, publication and package distribution). Paid listings, seller onboarding, commissions, revenue share, split payouts and creator withdrawals are deferred to a later separately accepted commercial phase.
- Email, Google, and Apple sign-in are first-version requirements.
- Payment authority: [GLOBAL-PRODUCT-ARCHITECTURE.md §4](./GLOBAL-PRODUCT-ARCHITECTURE.md). Phase 1: Paddle USD card subscriptions only; no Credits, top-ups, Alipay, or automatic recharge. Phase 2: Coinbase Payments USDT/USDC one-time top-ups targeted 2–3 weeks after first launch; OpenRouter-style Credits targeted 2–3 months after listing ($10 = 1,000 Credits) for Pro/plugins/templates; Paddle Alipay one-time top-ups launch with Credits, subject to separate approval and CNY/location restrictions. Same stable user ID links subscription and Credits. WeChat Pay later. No saved methods or automatic recharge. Credits never pay BYOA model-provider usage.
- No live payment integration, merchant onboarding, credentials, or real funds movement is authorized by this architecture decision.

## Current execution boundaries

- PR #407 (docs/dependency-isolation-policy-20261204) is an existing documentation workstream, but it is 24 commits behind current main and diverged (126 ahead / 24 behind at the 2026-12-06 check). Do not append new work to that stale branch without first reconciling its history and conflicts.
- The current product-architecture documentation work is isolated on docs/global-product-architecture-20261206, based on main SHA 3cd5adc96314b7090d05c47539213338ee278361.
- The Workbench automatic-repair Manifest reverse-authorization test work was explicitly paused on 2026-12-06. It is not accepted or complete.
- This architecture decision covers architecture only. Ordinary code PR deployment follows the standing preauthorization above; production configuration changes, Secrets changes and live payment integration remain subject to dedicated safety gates.
- Do not trigger installation-dependent CI while the repository-wide installation freeze remains in force. Documentation checks and independent local/static work may continue.

## Required acceptance discipline

The new GPA-01–GPA-10 gates are separate from existing Workbench, AgentOS, UEAP, and security acceptance namespaces. They begin as PLANNED / NOT YET ACCEPTED. A document update is not implementation; local/mock tests are not live vendor acceptance; live payment acceptance must never charge real users without explicit authorization.

Before the next implementation slice: refresh main and open PR state, inspect the relevant code and existing tests, select one genuine gap, implement on an isolated branch, add positive/negative/security tests, inspect failures, record exact SHA and evidence, and update this handoff. Ordinary code PR merge and corresponding deployment follow the standing preauthorization above; validated branch work and recovery of completed成果 should continue without unnecessary approval loops.


## Payment and Credits decision pointer

[GLOBAL-PRODUCT-ARCHITECTURE.md §4](./GLOBAL-PRODUCT-ARCHITECTURE.md) is the sole authority; this handoff must not define an alternative payment sequence.

- Phase 1: Paddle USD card subscriptions only. No Credits, top-ups, Alipay, or automatic recharge.
- Phase 2: Coinbase Payments USDT/USDC one-time top-ups targeted 2–3 weeks after first launch, subject to provider account, network, jurisdiction, payment verification, and end-to-end acceptance. OpenRouter-style Credits targeted 2–3 months after listing ($10 = 1,000 Credits) for Pro, plugins and templates. Paddle Alipay one-time top-ups launch alongside Credits, subject to separate approval and CNY/location restrictions.
- The same stable user ID links Phase 1 subscription and Phase 2 Credits. WeChat Pay is a later regional channel.
- No saved payment methods or automatic recharge. Credits never pay BYOA model-provider usage.
- These are product decisions, not evidence of provider approval, implementation, live charging or launch acceptance.


## GPT handoff — architecture mapping and implementation backlog (2026-12-06)

**Handoff status:** Architecture decisions are synchronized; the complete implementation-to-architecture mapping is NOT DONE. This section is the current execution queue. It must be refreshed against live repository state before each new work session.

### 1. Verified repository / PR snapshot

- Repository: `tianxin1300/openmanus-gateway`.
- Current documentation workstream: PR [#1080](https://github.com/tianxin1300/openmanus-gateway/pull/1080), branch `docs/global-product-architecture-20261206`.
- PR #1080 was rechecked at handoff time: **OPEN + DRAFT + UNMERGED**.
- Exact branch HEAD at the recheck: `77ab5b3d40b1634a779cf6aee8eff4840d533e39`.
- PR base was reported as `main` at `3cd5adc96314b7090d05c47539213338ee278361`. Recheck current main before further changes; this is a snapshot, not a guarantee that main has not moved.
- Root `AGENTS.md` was not found at this branch/ref (GitHub contents API returned 404). Do not invent its contents; check whether repository instructions exist at another path or on the refreshed base branch.
- Core decision documents already synchronized on this branch: `GLOBAL-PRODUCT-ARCHITECTURE.md`, `PRODUCT-VISION.md`, `CORE-CAPABILITY-ARCHITECTURE.md`, `AGENTOS-COGNITIVE-ARCHITECTURE.md`, `PROJECT-MEMORY.md`, `ACCEPTANCE.md`, and this handoff file.
- Exact-HEAD Actions evidence was found for run `47667271307` on this SHA: L1 unit tests **PASS**; L3 GitHub lifecycle and Workbench merge API E2E **PASS**; L2 affected-module tests **SKIPPED / not required for this docs-only change**; L4 browser/device/isolated-preview matrix **SKIPPED**. This is not full product acceptance, not payment implementation evidence, and not an architecture-mapping result.
- Ordinary code PR merge and corresponding deployment follow the standing preauthorization above. Live payment integration, merchant onboarding, real charges, funds movement, Secrets/credential changes and destructive resource operations remain under their dedicated safety gates.

### 2. First priority — complete the architecture-to-implementation mapping

Do not start by adding another broad architecture narrative. Produce one evidence-backed capability matrix by inspecting current `main`, all relevant open/frozen/closed PR material, implementation files, tests, and existing acceptance records.

For each capability, record:
- Target architecture requirement and stable gate / capability ID.
- Current implementation location (real file paths, exported functions/classes/routes and relevant line ranges).
- Existing tests and their actual scope.
- Historical acceptance evidence (PR, full commit SHA, workflow run/job, runtime evidence where applicable).
- Status using distinct values: `IMPLEMENTED`, `PARTIAL`, `MISSING`, `RISK`, `PLANNED`, or `ACCEPTED`. Do not infer `ACCEPTED` from code presence or a single passing test.
- Concrete gap, dependency, remediation slice, negative/security test, and acceptance criteria.

Map at least these architecture domains and their cross-cutting dependencies:

1. AI Team Orchestrator — multi-agent task decomposition, delegation, handoff, coordination, independent review, stop/cancel/recovery.
2. AgentOS / Unified Cognitive Kernel — context assembly, memory, planning, reasoning, model selection, bounded tool use.
3. Model & Runtime Gateway / BYOA — official provider-account authorization AND user-supplied API-key modes; provider account ownership, lifecycle, scopes, revocation, capability grants, routing, usage boundary.
4. Workbench / Project Workspace — project admission, `CODE_REPOS` whitelist, task Manifest, repo/ref/path/network scope, task binding, checkpoints, verification, delivery evidence, authorization re-checks and bypass resistance.
5. Tool Hub — tool registry/capabilities, server-side authorization, resource scopes, approval binding, default-deny, audit and secret redaction.
6. Workflow Engine — task lifecycle, durable state, idempotency, concurrency, retries, cancellation, recovery, scheduling and event lineage.
7. Trust & Governance — stable Actor, authorization context, policy decisions, approvals, audit events, correlation IDs, replay resistance and evidence queries.
8. Knowledge & Observability — local-first memory/project context, provenance, retention, diagnostics, telemetry minimization and traceability.
9. Identity and account recovery — Email, Google, Apple, provider-neutral identity, account linking, session/device lifecycle.
10. Billing & Entitlements — product subscription separation from BYOA model-provider usage, provider-neutral orders/events/refunds/entitlements and payment adapters.
11. Localization and global readiness — English-first UI/errors/API/logs/docs, stable error codes/localization keys, time zones, regional availability and privacy obligations.
12. Local-first runtime and data custody — local Total Agent, local provider-secret vault, local project/memory defaults, minimal cloud control plane, explicit cloud sync/remote execution consent.
13. Cross-platform onboarding and distribution — mobile/desktop identity, entitlement restoration, Apple App Store and Google Play store adapters.

The matrix must map existing Workbench 14-item, Workbench hard-constraint, AgentOS UCK, UEAP, security and historical acceptance denominators without renumbering, shrinking, or silently replacing them. Reconcile already-accepted work into a frozen completed inventory so it is not rebuilt. Include relevant PRs regardless of Draft/closed/frozen state; compare current base/head and patches before classifying a feature as absent or duplicated.

### 3. Known unresolved work — do not mark complete

- **Workbench Manifest reverse-authorization / third-item audit:** remains unresolved and was explicitly paused. Prior discussion found test fixtures that do not consistently model real task Manifest constraints and tests that can simulate success without proving the real Worker authorization chain. Resume only after the architecture mapping identifies the exact current code path and acceptance scope. Tests must prove server-side authorization, project/repo/ref/path/network scope, task-to-Manifest binding, default-deny, revalidation at the final side-effect boundary, and resistance to direct-route/provider-gateway/legacy-entry bypasses. Mocked helper success alone is insufficient.
- **Unified Audit Core / UEAP cross-entry continuity:** documentation describes the target, but code coverage across all entry points, stable actor/authorization context, task/correlation/agent-run IDs, event continuity, queryability and failure/denial/cancel evidence still require code-level mapping and proof. Do not infer system-wide completion from Workbench or one provider adapter.
- **Global Product Architecture gates GPA-01–GPA-10:** all remain `PLANNED / NOT YET ACCEPTED` until each has implementation references, positive and negative/security tests, exact-SHA evidence, and explicit gate-level review. They do not replace existing acceptance denominators.
- Do not reopen already frozen work or rerun old failed workflows without first identifying a current, changed target SHA and a specific reason.

### 4. Payment implementation sequence — mandatory order

**Current state:** architecture and phase decisions only; no payment runtime implementation is claimed.

1. Establish and test provider-neutral order, payment-event, subscription, refund/revocation, reconciliation, idempotency and entitlement contracts with deterministic Mock Adapters.
2. Phase 1 first launch is Paddle USD card subscriptions only. Do not ship Credits, top-ups, Alipay, or automatic recharge in Phase 1.
3. Phase 2 crypto target: Coinbase Payments USDT/USDC one-time top-ups approximately 2–3 weeks after first launch, subject to provider account, supported assets/networks, jurisdiction, payment verification, and end-to-end acceptance. Wallet options intended in the product flow: Coinbase Wallet, MetaMask, Phantom, Trust Wallet, Rabby, Solflare, Rainbow, OKX Wallet, and WalletConnect.
4. Phase 2 Credits target: OpenRouter-style USD Credits balance approximately 2–3 months after listing, initially $10 = 1,000 Credits for Pro, plugins and templates. Use the same stable user ID as Phase 1 subscription entitlements.
5. Paddle Alipay one-time top-ups launch with Credits in Phase 2, require separate Paddle approval, are subject to China/CNY/location restrictions, cannot be saved, and cannot be automatically recharged. WeChat Pay remains a later regional channel.
6. No saved payment methods or automatic recharge are in scope. Credits never pay BYOA model-provider usage. Implement immutable ledger, verified purchase events, account binding, idempotency, refunds/chargebacks, reconciliation and entitlement consumption before Credits launch.

7. Continue to the payment contract + Mock Adapter only after confirming the existing billing implementation and documenting the actual gap. Then follow the payment sequence above.

### 6. Hard boundaries

- PR #1080 remains Draft in this snapshot; its current head and unique deliverables must be rechecked before any mainline integration decision.
- Each of the following actions requires separate explicit authorization: production deployment, production configuration change, secret change, real Cloudflare resource mutation, merchant onboarding, live payment, real charge, crypto custody or funds movement.
- Preserve the existing installation/dependency freeze and Build-disabled policy; do not run installation or Build steps in violation of repository policy.
- Missing remote credentials or live vendor access may limit only the corresponding external acceptance layer. Continue local contracts, Mock Adapter, static checks and deterministic tests.
- Distinguish architecture decision, code implementation, commit, test pass, acceptance, merge, deployment and production health. A document update or a passing subset is never whole-project acceptance.


---

## 2026-12-06 execution update — architecture crosswalk found and billing contract started

### Architecture mapping: reuse the existing register, do not create a duplicate

- A pre-existing architecture mapping workstream was discovered: PR #667, branch `docs/architecture-verified-gap-register-20261206`, file `ARCHITECTURE-VERIFIED-GAP-REGISTER.md`.
- That register already maps the original P0–P7, AG-01–AG-10, historical acceptance and ProviderAccount / Agent Team boundaries. A new GPA-01–GPA-10 crosswalk was appended there; do not create a second architecture matrix.
- PR #667 current head after the crosswalk append: `c109b269d2a0e152f1bd3b312b4e02000866bc85`. It remains OPEN / DRAFT / UNMERGED. Its earlier exact-head run `47589080533` belongs to the prior head `43275b6...`, not the new crosswalk head; new exact-SHA evidence is not yet available.
- The GPA crosswalk records main as password login/register only, no verified Google/Apple account linking or recovery, no product billing subsystem, no local Total Agent integration, and no established English-first localization framework. It distinguishes main evidence from implementation present only on open PR branches.
- PR #667 and PR #1080 both target main and overlap on normative architecture documents. Reconcile their document overlap into one canonical integration path, then proceed through current-head review and the explicit mainline authorization gate. Both Draft branches remain proposal branches until that process completes.

### Payment implementation: first contract + Mock Adapter slice

- PR #1095: https://github.com/tianxin1300/openmanus-gateway/pull/1095
- Branch: `feat/billing-contracts-mock-20261206`
- Current head at this update: `b9e64c584d4b83b52cadffc762f82bd987b7abf0`.
- Added provider-neutral contracts, billing service, test-only HMAC Mock Adapter, test-only transactional in-memory store, and 24 targeted contract/service tests (7 contract tests + 17 service tests).
- Coverage includes channel phase/currency rules, order idempotency, customer-bound checkout/refund, adapter signature verification, exact provider/order/session/amount/currency binding, replay conflict, atomic duplicate webhook delivery, legal state transitions, entitlement grant/revocation and refund idempotency.
- First exact-head run `47669500192` failed on a missing parenthesis in amount validation; fixed on the next SHA. Run `47669663064` then exposed one test-predicate bug (the rejection helper did not return true); all 853 L1 tests passed on subsequent old head `fd9f2b6...` in run `47669741271`.
- The current head `b9e64c5...` includes additional checkout/refund idempotency changes; exact-head run `47669925467` is in progress. Do not reuse the older L1 PASS as current-head evidence.
- L2 was skipped by the impact plan; L4 was skipped. L3 is independently scheduled by the workflow and must be checked on the current exact SHA.
- This is not a live payment implementation and does not complete GPA-01/03/04. No Worker routes, production persistence, vendor SDKs, merchant credentials, real charges or funds movement are included.

### Active branch topology warning

- PR #721 is based on an older ProviderAccount parent than the current #679 head. The comparison showed branch divergence, not a clean fast-forward.
- PR #953 / #951 / #952 are based on an older #721 base; PR #978 is stacked on #953. These branches must be reconciled and their unique code deduplicated before integration. Do not infer composability from separate PR test runs.
- The Workbench Manifest reverse-authorization / third-item audit remains explicitly paused and unaccepted. This general progress instruction does not silently lift that pause.

### Next execution steps

1. Inspect PR #1095 run `47669925467` to completion; if L1 fails, read the failing test/log and fix the root cause before another run. Confirm L3 separately.
2. Historical snapshot: at the time of this handoff PR #1095 was Draft. Recheck its live base/head, mergeability, exact-head test evidence and current owner decision before changing its state; this dated note is not a permanent Draft/unmerged rule. The current PR record still reports Draft and non-mergeable, so resolve its divergence and acceptance gaps before any integration decision.
3. Reconcile #667 / #1080 documentation overlap and branch dependencies before any merge decision.
4. Continue payment contract closure according to GLOBAL-PRODUCT-ARCHITECTURE.md §4; do not implement a vendor adapter until the provider-neutral contract and phase-specific acceptance gates are ready.
5. Keep Phase 1 Paddle USD card subscriptions only. Phase 2 adds Coinbase Payments USDT/USDC one-time top-ups after 2–3 weeks and Credits with Paddle Alipay one-time top-ups after 2–3 months, as defined in GLOBAL-PRODUCT-ARCHITECTURE.md §4. WeChat Pay is later; no auto-recharge.


---

## 2026-12-06 latest evidence correction — supersedes earlier handoff snapshots

This section supersedes earlier head/run values in this file where they conflict.

- **Architecture register PR #667:** current head `64190fbe9f3a607946a421fafa434c01ddbcf2ba`; GPA-01–GPA-10 crosswalk is appended to the existing P0–P7 / AG-01–AG-10 register. It remains Draft/unmerged. The earlier #667 exact-head runs do not apply to this newest mapping SHA; no exact-SHA Actions run was found for this mapping commit.
- **Global architecture PR #1080:** before this handoff append, head was `0de249fbd5c89f0327dc4d71eb9e71db6ffa96ed`; this new handoff append creates another docs-only head. It remains Draft/unmerged; do not infer CI pass from earlier docs commits.
- **Billing contract PR #1095:** current head `2ab2b66e9762e52ae75ff8fe9390efa85382055c`; exact-head Run `47670243159` completed SUCCESS.
  - L1 PASS: 24 targeted tests.
  - L2 PASS: 32 targeted integration/regression tests, including all 17 billing-service tests.
  - L3 PASS: GitHub branch/PR lifecycle and Workbench merge/CAS API E2E; disposable refs were cleaned and main SHA remained unchanged.
  - L4 SKIPPED by impact plan; no browser/device/preview acceptance was required for this server-side contract slice.
  - The earlier first-run syntax failure and later assertion-helper failure were fixed on subsequent SHAs. The L2 planner gap was then fixed and verified on this exact head.
- PR #1095 remains Draft/unmerged. This is exact-SHA mock/contract verification only. The in-memory store is not production persistence; no live payment vendor, Stripe SDK, crypto processor, merchant credential, Worker route, checkout, charge or funds movement exists.
- **Payment next gate:** follow GLOBAL-PRODUCT-ARCHITECTURE.md §4; Phase 1 Paddle USD card subscriptions only; Phase 2 Coinbase Payments USDT/USDC one-time top-ups approximately 2–3 weeks after first launch and Credits with Paddle Alipay one-time top-ups approximately 2–3 months after listing; WeChat Pay later; no saved methods or automatic recharge.
- The Workbench Manifest reverse-authorization / third-item audit remains paused and unaccepted. Do not silently resume it or count this billing work toward Workbench acceptance.
- Active ProviderAccount/Local Runtime PR branches remain non-linear/behind their current parent heads as recorded in the architecture register. Reconcile their dependency chain before integration; do not stack new work on stale parents.


## P0–P7 final vision clarification — scenario Agents and third-party publishing (2026-12-06)

The user's confirmation clarifies that the universal Agent orchestration engine, pluggable commercial scenario Agents, and third-party developer Agent publishing are **the existing P0–P7 final vision**, not a new product direction or additional roadmap.

Preserve the original priority boundaries:
- P0: complete existing AgentOS/Gateway/Runtime/Workbench and foundational commitments.
- P1: Total Agent orchestration — the single Total Agent plans, delegates, coordinates, reviews, recovers and delivers specialist Agent work. Scenario Agents are bounded workloads on this same orchestrator.
- P2: Model & Runtime Gateway.
- P3: Tool Hub.
- P4: Workflow Engine.
- P5: Trust & Governance.
- P6: Knowledge & Observability.
- P7: open infrastructure and ecosystem — Agent Manifest/Capability, lifecycle/interoperability, Registry/discovery, trust/signing, compatibility, third-party developer authoring/validation/publishing/distribution, and longer-term Agent Network.

The initial P7 Agent Store release is developer distribution only: authoring, validation, provenance/signing, Registry/discovery, publication, installation and version distribution. Paid listings, seller onboarding, commissions, revenue share, split payouts and creator withdrawals are later commercial capabilities requiring separate acceptance after P0–P6 governance and real interoperability gates; do not create P8. First-party scenario packages can exercise P0–P6; third-party packages are admitted through P7 contracts and P5 trust controls. Neither can override identity, tenant isolation, user consent, tool/resource scope, audit, safety or final side-effect validation.

The GLOBAL-PRODUCT-ARCHITECTURE.md section 'Universal Agent Engine and scenario-based Agent products' now includes this explicit P0–P7 crosswalk. The existing ARCHITECTURE-VERIFIED-GAP-REGISTER.md remains the single architecture-to-code crosswalk; do not create a duplicate matrix or alter any P0–P7, AG-01–AG-10, AgentOS UCK, UEAP, Workbench or Audit Core acceptance denominator.

Status remains PRODUCT DIRECTION CONFIRMED / IMPLEMENTATION MAPPING AND ACCEPTANCE REQUIRED. This documentation update does not claim that the universal runtime, scenario package contract, Agent Builder, marketplace, or third-party publishing is implemented or accepted.


---

## 2026-12-06 — Handoff: three-layer P0–P7 Agent platform mapping

The user's final vision is a platform, not only a multi-model chat product:
- **Universal Agent Engine / Total Agent (one product):** the Total Agent is the engine's single root orchestration Agent and master gate; P0–P6 provide its foundations and authorized model/runtime, tool, workflow, governance and knowledge/observability capabilities.
- **Scenario Agents:** first-party and third-party domain packages executed as bounded P1 workloads on the same engine.
- **P7 Agent Developer Ecosystem:** shared Manifest/Capability standards, interoperability, developer SDK/authoring, validation, provenance/signing, Registry/discovery, publishing and initial non-commercial package distribution; commercial marketplace and creator payouts are later separately accepted capabilities.

This clarifies the already-approved P0–P7 destination; do not add P8. Earlier 2026-12-03 statements in PRODUCT-VISION, AI-TEAM-ROADMAP, AgentOS Cognitive Architecture and PROJECT-MEMORY that deferred or excluded Marketplace are historical and superseded by the 2026-12-06 decision. P0–P6 execution/governance closure remains the engineering priority; P7 remains the final ecosystem destination.

Safety invariant: packages request capabilities but cannot grant themselves access. At runtime, resolve publisher/package identity, signature/version, user-owned ProviderAccount/AuthGrant or API-key grant, task/project scope, policy and human approval. Enforce least privilege, default deny, tenant isolation, audit, revocation, rollback and takedown. Paid certification or placement is not security approval.

Commercial pricing, commission, developer verification fees, user counts and revenue forecasts remain hypotheses. Payment and Credits decisions are owned by GLOBAL-PRODUCT-ARCHITECTURE.md §4; platform subscription/package entitlements and BYOA model-provider charges remain separate. Creator payouts need separate vendor, legal, tax, dispute and accounting acceptance. BYOA model charges remain distinct from platform subscription/package entitlements.

Authoritative crosswalk: ARCHITECTURE-VERIFIED-GAP-REGISTER.md §12 on PR #667 branch. No code implementation or acceptance is implied by these documentation updates.
## 2026-12-07 — GitHub-to-Agent Store architecture mapping handoff

The GitHub developer supply chain is now mapped into the existing P7 ecosystem in the architecture workstream:
- PR #667 owns the detailed P7 source/build/sign/Registry/install/run/revoke lifecycle and adversarial acceptance crosswalk in ARCHITECTURE-VERIFIED-GAP-REGISTER.md §12.8–§12.12.
- PR #667 AI-TEAM-ROADMAP adds the short P7 cross-reference.
- PR #1080 PRODUCT-VISION and CORE-CAPABILITY-ARCHITECTURE explain the GitHub / Universal Agent Engine / Agent Store responsibility boundary.
- GitHub Marketplace (GitHub Apps/Actions) is explicitly distinct from 聚合体 Agent Store (portable Scenario Agent packages).
- GitHub is the first source integration, not an exclusive publishing path; local SDK/CLI and other authorized Git providers remain in the P7 design.
- Source repositories and build scripts are untrusted. Import must pin immutable source, never execute in the user's runtime, isolate build jobs from secrets, sign immutable artifacts, and re-check user/task authorization at install and run.

**Status:** architecture mapping updated on the PR branches only. This does not complete the entire implementation-to-architecture matrix and does not claim GitHub import, isolated builder, artifact signing, Registry, Agent Store or creator payouts are implemented. This architecture mapping does not include production release, GitHub App registration, new OAuth scope, Marketplace listing or payment activation. PR #667 and #1080 remain Draft pending separate review; mainline integration follows the current exact-head evidence and explicit authorization.

## Current architecture source map (2026-12-07)

Use the following authority boundaries; do not copy the full architecture into this handoff:
- Product decisions: GLOBAL-PRODUCT-ARCHITECTURE.md.
- Eight capability modules: CORE-CAPABILITY-ARCHITECTURE.md.
- Single P0–P7 roadmap: AI-TEAM-ROADMAP.md.
- Architecture-to-code crosswalk: ARCHITECTURE-VERIFIED-GAP-REGISTER.md.
- Acceptance evidence: ACCEPTANCE.md and specialized ledgers.

Three product layers, eight capability modules, P0–P7 priorities, and audit/acceptance namespaces are different views. Scenario Agents are P1 workloads; third-party publishing/distribution is P7. AgentOS is the single-Agent cognitive kernel; Total Agent is the team-level orchestrator. GitHub is an initial P7 source integration, not the runtime or exclusive publisher source; GitHub Marketplace is not the Agent Store.

## 2026-12-07 — Architecture documentation cleanup: PR ownership and verification discipline

The architecture documentation work is split across two existing Draft PRs with disjoint changed-file sets:

- **PR #1080 — product/module architecture:** [current PR](https://github.com/tianxin1300/openmanus-gateway/pull/1080). Owns GLOBAL-PRODUCT-ARCHITECTURE, PRODUCT-VISION, CORE-CAPABILITY-ARCHITECTURE, AGENTOS-COGNITIVE-ARCHITECTURE, PROJECT-MEMORY and this continuity handoff.
- **PR #667 — roadmap/crosswalk/evidence:** [current PR](https://github.com/tianxin1300/openmanus-gateway/pull/667). Owns AI-TEAM-ROADMAP, ARCHITECTURE-VERIFIED-GAP-REGISTER, ACCEPTANCE additions, AGENTOS-AUDIT-GOVERNANCE and DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF. It also contains one targeted test-project merge-CAS fixture adjustment (accepted_paths/confirm_delete); no Worker runtime source changed.

**Last exact-head evidence snapshot before this handoff edit:**
- PR #667 head `d041fcaef227350e5b1e91c1d99c1237b67cdc0a`, Run [47679098721](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47679098721): L1 PASS; L2 NOT_REQUIRED; L3 PASS; L4 SKIPPED.
- PR #1080 head `2358c7f74b13fcbc88c6062212483f55debbb91c`, Run [47679474888](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47679474888): L1 PASS; L2 NOT_REQUIRED; L3 PASS; L4 SKIPPED.
- Both exact-head workflow runs completed successfully. L4 was skipped; these are documentation verification runs, not product acceptance.

Always refresh each PR's live head SHA and latest exact-SHA Actions run before relying on this snapshot. PR descriptions are the current evidence pointer and must be updated after any subsequent branch commit. Both PRs remain Open + Draft; their merge status is recorded as not merged at this snapshot. Main remains `3cd5adc96314b7090d05c47539213338ee278361`. As of this snapshot, production release, vendor onboarding, payment activation, GitHub App registration and Marketplace listing had not occurred.

The controlled Relay correctly detected that PR #1080's exact SHA already had an active automatic PR run and skipped the duplicate dispatch.


## Exact-head documentation validation — 2026-12-07

- **PR #1080:** exact head `14cc3eabbfcf0f54a1d96273c2b5e337a7ea9aae`; `test-project` Run [47690548424](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47690548424) completed SUCCESS. Installation-freeze check PASS; L1/L2 impact job SUCCESS with L2 skipped as documentation-only / not required; L3 GitHub lifecycle and Workbench merge/CAS E2E PASS; L4 SKIPPED by impact policy.
- **PR #667:** exact head `68d84654eafa38e8e3bab236fe0e93cbed720bf3`; `test-project` Run [47690148513](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47690148513) completed SUCCESS. Installation-freeze check PASS; L1/L2 impact job SUCCESS with L2 skipped as documentation-only / not required; L3 GitHub lifecycle and Workbench merge/CAS E2E PASS; L4 SKIPPED by impact policy.
- These are exact-head workflow checks, not full product acceptance, Agent Store implementation acceptance, provider-account acceptance or P0–P7 completion. At this snapshot, both PRs were Draft; main had not been updated by this workstream and production state was unchanged.

## 2026-12-09 handoff：local Node runtime 已迁入 main，待本地验收
- main 已新增 `server.js`、`.env.example`、`metadata.json`、`tests/local-runtime.test.cjs`；`package.json` 增加 ESM/Node >=22 与 dev/start/lint/build，`package-lock.json` 版本同步 1.1.0。
- 本地服务默认绑定 `127.0.0.1`。核心实现来自 `preview/validated-local-runtime-20261208`，未覆盖 main 的 Worker、前端或 GitHub Actions。
- 最新迁移提交：`fb42f213b958982b7174a87ea46b3cbba40b6324`（包含此前连续提交）。
- 当前证据仅为 GitHub main 文件写入及回读成功；本地 Node 测试、build、HTTP 冒烟及完整回归均未执行。下一步应在可用本地 Node >=22 环境运行 `npm test`、`npm run build`，修复真实失败后再记录验收；不得用 Actions 代跑。

## 2026-12-09 execution handoff — security slice integrated locally

The current integration branch contains the auditable Workbench security slice from `audit/workbench-item3-isolated-20261208`: repository ACL, default-deny task/Manifest and resource-scope checks, controlled provider egress, redirect/private-host rejection, and regression coverage. Main's Agent Registry, local Node runtime, frontend Workbench, and existing tests were preserved during conflict resolution.

Local verification on the integration tree is 1058/1058 Node tests passed with no failures or skips; lint and build passed. Local runtime health and unauthenticated registry denial were checked over HTTP. The Workbench Manifest reverse-authorization/third-item acceptance remains a separately tracked gate and is not closed by local tests alone.

All GitHub Actions workflow files are disabled for this repository. Cloudflare deployment remains pending because the sandbox has no Wrangler authentication or injected Cloudflare token/account variables. The repository's Actions Secret values are not exportable into this session.


## 2026-12-09 sandbox integration handoff

本轮目标是接手 `tianxin1300/openmanus-gateway`，审计指定历史分支，保留有效实现，恢复可运行主线并完成本地完整验证。当前基线为 `24d354db33ef3d8ca1dd439f232dd10f17e2c86e`；用户给出的 `7ad5e6487943bd6952abea0e6c97846dc878b9fe` 已为祖先。

已审计 `audit/workbench-item3-isolated-20261208`、`docs/unified-engineering-principles-20261208`、`preview/disable-github-actions-20261208`、`preview/google-ai-studio-build-workspace-20261208`、`preview/node-local-runtime-20261208` 和 `preview/validated-local-runtime-20261208`。当前 main 已保留 Workbench `CODE_REPOS`、Manifest、resource ACL、egress、Agent Registry、Total Agent 工作区和 Node local runtime。没有整支覆盖历史分支。

本轮代码变更只恢复 16 个 `.github/workflows/*.yml.disabled` 的标准 `.yml` 路径。workflow 内容未改，未 dispatch Actions。`npm test` 为 1058 passed / 0 failed / 0 skipped；`npm run build` 通过；本地 Node runtime `/healthz` 返回 HTTP 200；首页标题为 `聚合体 · AI 工作空间`；未登录 Agent Registry 返回 HTTP 401；路径穿越返回 HTTP 404。

Cloudflare/线上部署、线上 HTTP 健康、浏览器/设备矩阵、Workbench 第三项远程 runtime、provider-account 互操作、P0–P7 全量验收和真实多 Agent 外部端到端调度仍未验证。本次只读核查未读取或写入 Secret，也未触发远程 Actions；生产发布状态仍待独立核验。下一步是提交本轮 workflow 路径修复并按授权推送，再回读远程 main SHA；如需生产发布，须具备可用凭据、运行入口和明确授权。


## 2026-12-09：六分支有效成果实际整合
- 从本地完整镜像逐文件审计六个历史分支；未覆盖 main 中更完整的 Worker 安全实现。
- 从 `preview/google-ai-studio-build-workspace-20261208` 整合 Build Studio 三栏工作台、移动端面板切换、样式和 `tests/workbench-studio-layout.test.cjs`。
- 从 `preview/validated-local-runtime-20261208` 整合 Agent Registry 的 Bearer token 请求头，覆盖读取、创建和删除。
- Node local runtime、Workbench ACL、Manifest、资源范围和 egress 测试主体已经存在于 main，未重复覆盖。
- 首次整合测试发现前端样式误插入内嵌预览字符串，导致 4 个既有脚本解析测试失败；已改为仅在文档末尾挂载样式并复测通过。
- `npm test`：1060/1060 通过，0 失败，0 跳过。`npm run build`、`node --check frontend/workspace-home.js`、`node --check worker.js`、`node --check server.js` 均通过。


## 2026-12-10 — Actions 解冻、输入栏修复与精确 SHA 复验交接

接手基线为远程 `main=5241ed7e29afd7b500ad5e260b545538bf0944f7`。代码与工作流已提交为 `79f9056b9cb64d1e71950b9b705449c0d4c309c0` 并正常推送到 `main`。输入栏当前结构是 `#box` 只有 `#clip`、`#inp`、`#send`；定位与话筒在 `#box` 外的 `.composer-controls`；`#comp-pill` 无 `#pill-mic`。回归测试文件为 `tests/composer-structure.test.cjs`。

Actions 总开关已启用，允许所有 Actions，未要求 SHA pinning。运行 [48384445923](https://github.com/tianxin1300/openmanus-gateway/actions/runs/48384445923) 证明精确 SHA dispatch 链路可创建 run，head SHA 为 `5241ed7e29afd7b500ad5e260b545538bf0944f7`；失败原因是 runner Node 20 与旧 Node 22 门禁冲突，退出码 78，不是 YAML 或 Actions 总开关失败。用户已授权全面解除安装冻结，代码改为使用 `actions/setup-node@v4` 准备 Node 22；依赖安装仍要求安装准备工作流的显式 `authorize_installation=yes`。GitHub 集成无 Actions variables 写权限，设置 `GLOBAL_INSTALLATION_FREEZE=false` 的 API 请求返回 403，不能记录为已成功修改。

本地验证为 `npm test` 1080/1080 PASS、`npm run build` PASS、前端/Worker/Node runtime `--check` PASS、新增输入栏定向测试 3/3 PASS。未触发 `deploy-worker.yml`、`deploy-project.yml` 或任何 Cloudflare 生产部署；生产工作流继续保持 `workflow_dispatch` 与 `GLOBAL_INSTALLATION_FREEZE` 门控。线上、Cloudflare、浏览器/设备矩阵和 Workbench 第三项远程验收仍未完成。下一步是在最新 main 提交上手动 dispatch `verify-project.yml`，使用完整 SHA、空 `test_files`、空 `test_names`，并记录 Node 22、完整测试、构建和结论。


## 2026-12-10 — 精确 SHA Actions 复验完成

最终 main SHA `7dfb8e235052a53524494966ff2486a3e5ccbaeb` 的 [verify-project Run 48385729277](https://github.com/tianxin1300/openmanus-gateway/actions/runs/48385729277) 已 SUCCESS。该 run 由 `workflow_dispatch` 创建，精确匹配目标 head SHA；Node 22 setup/验证、`npm test` 和 `npm run build` 全部成功，空的 `test_files` 与 `test_names` 使 targeted rerun 正确跳过。远程 CI 的 Node 22 环境阻碍已解除。浏览器/设备、Cloudflare、生产部署和 Workbench 第三项远程验收仍保持未完成状态。

## 2026-12-14 — Active workstream handoff: PR #1464

- Owner: current repository engineering workstream. Objective: centralize branch/PR/deliverable reconciliation, route actual GPT/Agent entry points through it, and close the temporary E2E branch lifecycle gap without deleting historical refs.
- Repository: `tianxin1300/openmanus-gateway`; branch `docs/repository-wide-no-repeat-work-20261214`; PR [#1464](https://github.com/tianxin1300/openmanus-gateway/pull/1464); latest base `7753ea9017245a7a667f2c5b9b16068191a4327a`; pre-change head `a6428f52a54ba2720affb739529921f00bf0e778`. Main's only newer commit adds README navigation and does not overlap this diff.
- Task/correlation IDs: not implemented for this documentation/workflow workstream; do not fabricate them.
- Change areas: unique policy and GPT/Agent entry points; cleanup helper/tests; existing test-project, Workbench E2E, and Auto Debug E2E lifecycle; removal of duplicate policy appendices; current acceptance/branch ledger.
- Implementation commits on the existing branch: `201a2aa20165223e56d44252e958f674a1417e52` (governance, docs and lifecycle implementation) and `9ebe14e164b36f0344dbdaf3bd2a746c46f2fa6b` (formatting correction). This ledger-only update does not alter the tested workflow/code.
- Local verification: `node --test tests/*.test.cjs` — 1,097 passed, 0 failed, 0 skipped; `npm run lint`, changed-script `node --check`, four workflow YAML parses, and diff checks passed.
- Exact pushed-head Run `49314145083` on `9ebe14e`: L1 job `151739427049` PASS (1,097 tests); L2 NOT_REQUIRED; cleanup job `151739982720` PASS; L3 `151739985981` SKIPPED despite planner `l3Required=true`, because the existing workflow_dispatch guard permits L3 only on `code/workbench-acceptance-phase1-20261128`; L4 `151739984802` SKIPPED. Relay comment `7703054558` → Run `49314121039`, Job `151739331932`, SUCCESS/HTTP 204.
- Automatic PR Run `49313822877` on `9ebe14e` is `action_required`, has no jobs, and the GitHub UI states maintainer approval is required in #1464. The REST approval endpoint rejects this same-repository run (HTTP 403; the endpoint is fork-only). The browser session is signed out, so this approval cannot be completed here. Do not broaden the manual L3 dispatch ref guard to bypass it.
- Cloudflare Pages check `151738421606` PASS. Workers Builds `151739106574` FAIL (Build ID `510552a2-2bc7-4913-a94c-4ca77755d966`); the check has no failure reason and its dashboard detail was unavailable. Earlier exact-head Run `49305730306` also had Workers Builds failure `151710738466`; neither failure is treated as PASS.
- Final ledger baseline HEAD `85e08c66f0a506dc4d0ca95b99523ca017db41ab`: Relay Run `49315231335` SUCCESS; L1/L2 job `151743319420` PASS (1,097/1,097; L2 NOT_REQUIRED), L3 `151743781642` and L4 `151743784263` SKIPPED under existing gates, cleanup `151743785658` PASS. Pages check `151742745836` PASS; no Workers Builds check was present for this HEAD at the final check snapshot. PR-event Run `49315036415` is `action_required` with no jobs and still requires maintainer approval for L3.
- Latest checked HEAD `81d5561758908f2b175e00f7e1f1226032746990`: Relay Run `49316540923` SUCCESS; L1/L2 job `151748012115` PASS, L2 NOT_REQUIRED, L3 `151748509058` and L4 `151748509077` SKIPPED, cleanup `151748507383` PASS. Pages check `151747986304` PASS; Workers Builds `151748833182` FAIL (Build ID `2dbe35c5-5f38-4536-9038-3c18785df12c`) with no diagnostic in the check; dashboard DNS resolution failed in this environment. PR-event Run `49316503619` is `action_required`, with no jobs and maintainer approval still required.
- Full scan snapshot: 280 remote branches and 1,459 PRs; after closing superseded #1436, the latest accounted total is 22 open / 1,437 closed. Relevant historical reuse and exact old E2E run dispositions are recorded in `ACCEPTANCE.md`; no remote branch was deleted.
- PR #1436 was closed as superseded after its unique dependency-isolation and historical acceptance-plan documents were recovered into this workstream. Its remote branch and commits were retained; no historical branch was deleted.
- Authorization boundary: no `main` merge, production deployment, or historical branch deletion. Pending gate: a maintainer must approve PR Run `49316503619` so the pull_request L3 job can execute; after that, inspect the new run and resolve or accurately retain the Workers Builds failure. Its latest failure has no diagnostic available from the GitHub check, and Cloudflare's dashboard DNS is unavailable in this environment. All other changes stay on PR #1464.


---


## 2026-12-16 GitHub App 仓库选择保存失败：CORS PUT 修复

- **用户实测：** GitHub App 服务端状态为“已安装”，Installation 已同步 18 个仓库；在产品仓库面板只勾选 `tianxin1300/openmanus-gateway` 后点击“保存授权仓库”，页面报 `Load failed`，选择未保存。
- **真实保存接口：** `PUT https://openmanus-gateway.tianxinyuan881.workers.dev/api/github/app/repositories`，JSON body 为 `{ selected_repository_ids: string[] }`。不是 POST，也不是 GitHub API 直接保存；Worker 校验当前 Installation 授权范围后写入按产品用户隔离的 KV。
- **已确认根因：** Worker 全局 CORS `Access-Control-Allow-Methods` 原来为 `GET,POST,PATCH,DELETE,OPTIONS`，遗漏了前端实际发送的 `PUT`。Pages → Worker 的浏览器跨域预检因此不允许 PUT，导致浏览器 Fetch 报网络层 `Load failed`。此错误发生在保存业务逻辑和 GitHub API 校验之前；不能将其归因为 GitHub 返回 401/500。
- **原请求日志边界：** Cloudflare Workers Observability 对 2026-12-16 00:20–01:10 UTC 的该接口路径查询未返回匹配事件。故无法证明当时 Worker 收到 OPTIONS/PUT，也没有可引用的该次 HTTP 状态或 GitHub 原始错误；不能编造 401、500 或 GitHub 错误。代码层面的 CORS 方法遗漏已足以解释浏览器失败。修复后新增 OPTIONS 预检日志、PUT 收到/成功/失败日志和请求关联 ID。
- **修复内容：** `worker.js` 的 CORS 方法列表加入 PUT，针对仓库保存接口的 OPTIONS 返回 204 并记录请求的 Origin / requested method / requested headers；`github-app.js` 保留 GitHub API HTTP 状态、message、documentation_url 和 errors，保存失败时返回 `code`、`request_id`、`upstream` 并写结构化日志；`frontend/studio.js` 显示真实 HTTP 状态、后端错误和请求 ID，网络层失败则显示真实 PUT URL 与 CORS/网络诊断提示。
- **代码提交：** `worker.js` `127d79178b78e1751356b9df90b8450d047b9a32`；`github-app.js` `3689ba42c6481044c178742b38941f3f9599f4f8`；`frontend/studio.js` `3337133d892ab844459a3a6a2623ba00ba64aefe`；`tests/github-app-installation.test.cjs` `41e167e8fdc1736329487be045cbd8240f18b767`。均直接提交 main；无新分支、无 PR。最终运行时代码 SHA：`41e167e8fdc1736329487be045cbd8240f18b767`。
- **验证：** Actions Run [49686139416](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686139416) success；1198 tests passed / 0 failed / 0 skipped；`npm run build` success。
- **Worker 生产部署：** Relay Run [49686295878](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686295878) success；部署 Run [49686312253](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686312253) success；Worker Version ID `ef344465-32af-440d-9dd4-71febca32f51`（version 878）；Cloudflare Deployment ID `27d915a8-8b58-43ac-bf57-8035a1425b82`，100% traffic。
- **Pages 生产部署：** Relay Run [49686305457](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686305457) success；部署 Run [49686338291](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686338291) success；Pages Deployment ID `7580238f-8e77-46ac-b84f-54f6b735718c`，Production deploy stage success；部署预览 [7580238f.zhineng-et5.pages.dev](https://7580238f.zhineng-et5.pages.dev)，稳定地址仍为 [zhineng-et5.pages.dev](https://zhineng-et5.pages.dev)。
- **待用户一次性实机验收：** 在 iPad 当前生产页面刷新后，只勾选 `tianxin1300/openmanus-gateway`，点击一次“保存授权仓库”。成功应显示已保存 1 个，并刷新后仍只显示该仓库已选。若失败，页面现在会显示 HTTP 状态 / 后端错误 / request ID；提供该错误截图即可，不要重复点击。真实 Installation 和用户态选择是否成功仍以这次 iPad 验收为准。


## 2026-12-16 Workers Logs 持久化诊断已启用

- **历史日志结论：** 本次检查前，Cloudflare Worker Script Settings 的 `observability` 为 `null`，Workers Logs 未启用持久化；因此对用户先前保存失败时间窗的查询没有可用的历史 invocation/custom log，无法证明 OPTIONS/PUT 是否到达 Worker，也无法给出旧请求的 HTTP 状态或 GitHub upstream 错误。不要虚构历史日志。
- **当前日志配置：** 已对 `openmanus-gateway` 启用 Observability、Workers Logs、invocation logs、持久化和 100% sampling；Cloudflare Script Settings PATCH 后立即 GET 回读，确认 `enabled=true`、`logs.enabled=true`、`invocation_logs=true`、`persist=true`、`head_sampling_rate=1`。`wrangler.toml` 同步登记对应 observability 配置，后续部署保持配置一致。
- **最新 Worker 生产版本：** Version ID `4fa6ccc7-accf-430f-9e5b-8246e2b8f92b`；Cloudflare Deployment ID `78a4dc58-98d7-4235-ba24-b1156882bedb`；流量 100%。Worker 部署 workflow Run [49686775113](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686775113) success；该部署基于 observability 配置提交 `b38fb85c1d6b8227dcb97fcea14d48b839efbc66`。
- **最终主线验证：** Acceptance 文案的中间版本曾触发既有“自动验收项不得混入手工证据标记”测试，已修正文案；最新 main SHA `d1f9d4859c227454de7d72152ce6728f19780a7c` 的 Verify Run [49686852905](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686852905) success，1198 passed / 0 failed / 0 skipped，build success。
- **最新 Pages 生产部署：** Deployment ID `f228b9d4-c03a-4d6d-9c1e-c64153c8907f`，production deploy stage success，部署 commit `d1f9d4859c227454de7d72152ce6728f19780a7c`；稳定生产地址仍为 `https://zhineng-et5.pages.dev`。
- **下一次实机请求：** 修复后的 PUT 预检日志和请求处理日志现已持久化。用户在 iPad 只需进行一次保存尝试；若失败，使用页面显示的 request ID / HTTP 状态与 Cloudflare Observability 查询同一请求，区分 CORS OPTIONS、PUT 处理、KV 写入和 GitHub upstream 响应。



## 2026-12-16 GitHub App 仓库选择保存后自动收起（已部署，待 iPad 复验）

- **用户反馈：** 只勾选 `tianxin1300/openmanus-gateway` 后点击“保存授权仓库”，服务端保存成功但仓库面板仍保持展开，遮挡对话输入区。
- **根因：** 保存 PUT 成功回调随后调用 `ghAppRefresh(true)`；该刷新函数会主动把面板设为展开，因此覆盖了保存成功后的收起状态。
- **前端修复：** `frontend/studio.js` 保存成功后直接采用响应中的 `selected_repository_ids` 更新已选数量，不再调用会强制展开的刷新函数；将按钮文案更新为“GitHub 仓库 · 已选 N 个”，设置 `aria-expanded=false` 并收起面板；同一工具栏位置显示“已保存 N 个仓库”，2 秒后自动隐藏。点击仓库标签仍通过原有切换逻辑展开/收起。
- **回归测试：** `tests/github-app-touch-target.test.cjs` 新增保存后收起、两秒提示、标签双向切换断言。未改动保存接口、PUT/CORS、`github-app.js`、`worker.js`、GitHub App 绑定、Token 或 API_BASE。
- **实现提交：** `frontend/studio.js` 提交 `24ddf944803bfa58cdac3f835a018f6bf65ef139`；回归测试提交 `7f10a582fac0d27409710025091e6cd49495c2be)。均直接提交 `main`，无新分支、无 PR。
- **验证：** Verify Run [49691660283](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691660283) success；`npm test` 与 `npm run build` 均通过。
- **Worker 部署：** Relay Run [49691796869](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691796869) success；Deploy Run [49691817879](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691817879) success；Worker Version ID `65518128-ccdd-4fd2-8570-8a1c11fe4879`，Cloudflare Worker Deployment ID `b0994d0e-7f7d-4cb8-8978-e93df83217d3`，100% traffic。
- **Pages 部署：** Relay Run [49691849688](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691849688) success；Deploy Run [49691867158](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691867158) success；Pages Production Deployment ID `d46a9195-6b9f-4cdb-87f9-c095835c1215`，Production stage success；[部署预览](https://d46a9195.zhineng-et5.pages.dev)，稳定地址仍为 [zhineng-et5.pages.dev](https://zhineng-et5.pages.dev)。
- **待用户实测：** iPad 打开生产地址，检查已选 1 个时按钮折叠文案；保存成功后面板自动收起、提示显示约 2 秒后消失；再次点击“GitHub 仓库 · 已选 1 个”可展开，再点可收起。自动化测试通过不替代 iPad 实机验收。


## Historical handoff — iPad composer toolbar alignment deployed

- **Integration line:** `main`; deployed frontend code SHA `c0a912929883b014ace07c1109b99ad56942dc90`. No new branch or PR; branch inventory 132 and open PR inventory 20 were checked, with no title-level candidate for this toolbar slice.
- **Files:** `frontend/studio.js`, `frontend/studio-components.css`, `tests/github-app-touch-target.test.cjs`.
- **UI:** nine composer controls aligned to 30px visual height, common padding/radius/font and nowrap ellipsis. GitHub shows `GitHub 仓库` + numeric circular badge. The 44px touch target remains via an unclipped transparent pseudo-element; touchend/click de-duplication and selection suppression remain.
- **Unchanged:** save API, CORS PUT, GitHub App binding, Token, chat SSE/live status, Worker business logic, API_BASE.
- **Verification:** [49693810556](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693810556) success, 1202 passed / 0 failed, build success; Relay [49693849223](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693849223) and target [49693869134](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693869134) success.
- **Worker:** Run [49693971196](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693971196), Version `c5ef1e47-ab09-4f1f-8ee8-9aeffb1c6f00`, Deployment `bc7076a9-fa82-4da0-81ba-c1e63b8a0621`, 100% traffic.
- **Pages:** Run [49693975631](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693975631), Deployment `74cd8dac-3c4d-4280-b794-c84871e24cc4`, production stage success.
- **Pending:** user iPad confirmation of row alignment, ellipsis, badge, tap toggle and no blue text-selection handles. Do not mark physical-device acceptance complete before user confirms.


## 2026-12-16 latest handoff — minimalist chat and composer controls deployed

- **Integration line:** `main`; deployed code SHA `e24879c9612b1fc1018059827b8a2bfec113fec6`. No new branch or PR. Full tree reviewed; 132 remote branches and 20 open PRs listed; no task-specific toolbar/action PR title found.
- **Files:** `frontend/index.html`, `frontend/visual-system.css`, `frontend/studio-components.css`, `tests/minimalist-action-toolbar.test.cjs`.
- **Chat action controls:** text-only labels for copy/read/translate/feedback/save/regenerate/export; uniform neutral gray 30px buttons; selected feedback darkens to gray only; no shadow/gradient/color borders.
- **Composer toolbar:** all controls use 30px height, 9px radius, 12px type, gray background/text, one-line truncation. GitHub count badge gray. Retain 44px vertical hit target and touch handling.
- **Unchanged:** save API, CORS PUT, GitHub App binding, Token, chat SSE/live status, Worker business logic, API_BASE.
- **Verification:** [49695237328](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695237328) success, 1205 passed / 0 failed, build success; relay [49695247331](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695247331) and target verify [49695264692](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695264692) success.
- **Worker:** Relay [49695362472](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695362472), deploy [49695370243](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695370243), Version `e2e2a118-18cf-4a8b-aae0-ca590d92cdf6`, Deployment `20ffcc00-935e-43a3-9612-26dbfd8ef749`, 100% traffic.
- **Pages:** Relay [49695354987](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695354987), deploy [49695379617](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695379617), Production Deployment `46c29a13-6455-41d0-be05-54c7ac961f3b`.
- **Pending:** user iPad confirmation of both action rows' visual consistency, selected gray state, truncation, GitHub badge and touch behavior.
