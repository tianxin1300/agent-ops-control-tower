# Global Product Architecture

**Status:** User-confirmed architectural direction, 2026-12-06  
**Product:** OpenManus Gateway ("聚合体")  
**Normative language:** English  
**Secondary language:** Simplified Chinese

This document is the authoritative product-architecture decision record for global commercialization. It defines durable architectural constraints, not implementation or acceptance claims. Existing historical Chinese documentation remains valid as historical evidence; new normative product, API, UI, error, operational, and architecture documentation must be authored in English first, with Simplified Chinese as the secondary locale.

## 1. Product mission

Build a global, local-first, serverless-first, BYOA multi-agent platform. A user connects AI accounts and API credentials that the user already owns or is authorized to use. The user's **Total Agent** runs locally and coordinates multiple model brands, agents, tools, projects, and workflows to complete complex work.

The platform sells the orchestration/workbench product and its subscription entitlements. It does not depend on reselling model tokens, centrally pooling customer API keys, or proxying model usage through an operator-owned model account.

## 2. Non-negotiable architecture decisions

1. **Global from day one.** Design for international users, time zones, locales, regional availability, privacy obligations, and accessible onboarding.
2. **USD-first global commerce.** USD is the default public reference currency for the website, product introduction, and public pricing. Payment-channel availability and settlement currencies are adapter- and region-specific; supporting Alipay or WeChat Pay does not make CNY/RMB the default public price currency. Price points, billing periods, trials, plans, and one-time purchases remain configuration, not architectural constants.
3. **BYOA with parallel connection modes.** Support (a) official provider account authorization where the provider offers a supported OAuth/account flow and (b) user-supplied provider API keys. Neither mode replaces the other. Provider terms and supported scopes must be respected.
4. **Local-first Total Agent.** The primary orchestrator, project context, user-controlled secrets, and default task execution live on the user's device/runtime. Cloud execution is opt-in and separately authorized.
5. **Serverless-first, not serverless-only.** Cloud services may provide identity, billing, entitlement synchronization, device/account coordination, updates, and minimal control-plane functions. Do not make a centralized application database the default home for user prompts, project files, agent memory, or provider credentials.
6. **Data minimization.** Keep user content and provider secrets local by default. Any optional cloud synchronization or telemetry must be explicit, purpose-limited, secure, exportable, and deletable. Never log secrets or full credential material.
7. **English-first product.** English is the default UI, onboarding, API terminology, stable error messages, logs, support-facing diagnostics, and normative documentation language. Simplified Chinese is the second locale. Use localization keys and stable machine-readable error codes; do not make clients parse translated prose.
8. **Mobile-aware, cross-platform.** Preserve a compact, professional mobile-first experience while supporting desktop local runtimes and project workflows.

## 3. Identity and sign-in foundation

The first product identity design must reserve and support:
- Email-based sign-in and account recovery.
- Sign in with Google.
- Sign in with Apple.

Use a provider-neutral identity model. External identity-provider subject IDs are linked to one internal account; email addresses are attributes, not the sole immutable identity key. Account linking, duplicate-account resolution, recovery, session revocation, device enrollment, and subscription restoration must be designed explicitly. Do not assume that a provider email is always present, verified, or stable.

Authentication proves account identity; it does not grant access to a user's local files, provider accounts, API keys, or remote execution. Those require separate, scoped authorization.

## 4. Billing, subscriptions, and staged Credits (authoritative)

The product uses one customer identity across two consecutive commercial phases. The same stable user/account ID links subscription entitlements, later Credits balance, purchase history, and provider customer references. Subscription and Credits are cumulative stages, not mutually exclusive alternatives.

### Phase 1 — first launch: Paddle card subscriptions

- Launch with **Paddle subscriptions, credit/debit cards only, USD-denominated**.
- Do **not** launch Credits, stored-value balances, top-ups, Alipay, or automatic recharge in Phase 1.
- Subscription lifecycle events (checkout, verified payment, renewal, cancellation, refund/chargeback, entitlement activation/revocation) must be verified server-side and idempotently bound to the same user ID.
- Paddle merchant eligibility, individual-account eligibility, supported jurisdictions, KYC, tax, payout, and product-policy acceptance must be verified before live onboarding or charging.

### Phase 2 — staged rollout

1. **Crypto one-time top-up — target 2–3 weeks after first launch.** The selected product direction is Coinbase Payments for USDT/USDC, one-time top-ups only. No recurring crypto charges, saved crypto payment method, or automatic recharge. Use Coinbase Payments at https://payments.coinbase.com for the one-time USDT/USDC top-up channel. The intended wallet connection options are Coinbase Wallet, MetaMask, Phantom, Trust Wallet, Rabby, Solflare, Rainbow, OKX Wallet, and WalletConnect. Provider account eligibility, supported assets/networks, jurisdiction, payment verification, and end-to-end acceptance remain launch gates.
2. **OpenRouter-style Credits — target 2–3 months after listing.** Add a USD-denominated Credits balance and immutable ledger, initially **$10 = 1,000 Credits**. Credits can purchase **Pro, plugins, and templates**. The account is linked to the same stable user ID used for Phase 1 subscriptions.
3. **Alipay — together with the Credits phase.** Paddle Alipay is one-time top-up only, requires separate Paddle approval, is subject to supported customer location and CNY transaction rules, cannot be saved for future use, and must not be used for automatic recharge. Record the actual CNY amount and a traceable FX quote/source/time before granting USD-denominated Credits. Do not present Alipay as a Phase 1 method.
4. **WeChat Pay** remains a later regional channel, not part of either initial phase.

### Credits and payment semantics

- Credits are platform stored value for eligible 聚合体 products only: Pro, plugins, and templates. They do not pay BYOA model-provider invoices, pool model usage, or replace provider-side billing.
- The initial conversion **$10 = 1,000 Credits** is the launch reference rate; pack sizes, rounding, refunds, and accounting rules require explicit product/legal acceptance.
- Credits are granted only after server verification of provider events, user/account binding, amount/currency checks, signature/authenticity verification, replay protection, idempotency, and reconciliation. Client redirects never grant Credits.
- The ledger is the accounting source of truth; maintain immutable grants, debits, reversals, refunds, chargebacks, balance projections, and entitlement consumption.
- **Automatic recharge is not part of Phase 1 or the defined Phase 2 scope.** Neither Alipay nor crypto top-ups may be saved or automatically charged. Do not introduce saved-payment-method or auto-recharge UI unless a later explicit product decision authorizes it.

### Provider and rollout acceptance

Paddle subscription billing, Coinbase Payments crypto top-ups, and later Paddle Alipay Credits top-ups use provider-specific adapters behind a vendor-neutral billing contract. Do not conflate provider selection with implementation or launch acceptance. Coinbase Payments is the selected crypto provider direction; provider account eligibility, supported assets/networks, jurisdiction, payment verification, and end-to-end acceptance remain required before live activation.

No live merchant onboarding, payment credentials, checkout, real charge, or funds movement is authorized by this architecture update.

## 5. Local-first data and execution boundaries

| Data or capability | Default home | Cloud behavior |
|---|---|---|
| Provider API keys and refresh credentials | User-controlled local secure storage | Never centrally store by default |
| Agent memory and project context | Local encrypted storage | Optional explicit sync only |
| Project files, source trees, checkpoints | Local workspace | Remote copies only with explicit task authorization |
| Total Agent orchestration | Local runtime | Cloud coordination is optional and bounded |
| Identity and account recovery | Minimal identity service | Store only required identity/account metadata |
| Billing transactions and entitlements | Billing control plane | Store minimum legally/operationally required records |
| Product diagnostics | Local by default, privacy-filtered | Opt-in/minimized telemetry |
| Software updates and public catalog metadata | Cloud/CDN | No customer project content required |

Local-first does not mean "no cloud" and serverless does not mean "no persistent state". Identity, fraud prevention, payment reconciliation, entitlement continuity, and security audit may require limited server-side records. Document each retained field, purpose, retention period, access policy, export/delete behavior, and legal basis before implementation.

## 6. Required module boundaries

- **Identity Adapter:** Email, Google, and Apple authentication; account linking and recovery.
- **Local Agent Runtime / AgentOS:** local Total Agent, cognition, memory, planning, tool policy, and execution.
- **Provider Account Vault:** local secret storage and provider account lifecycle; never expose raw secrets to the UI or logs.
- **Model & Runtime Gateway:** provider-neutral model capability/routing interface with OAuth and API-key adapters.
- **Billing & Entitlements:** provider-neutral plans, checkout intents, verified transactions, subscription state, and entitlements.
- **Payment Provider Adapters:** follow the staged rollout in §4 and its authoritative payment contract below; this module list does not define a separate vendor sequence.
- **Cloud Control Plane:** minimal identity, entitlement sync, update distribution, optional coordination, and abuse/security controls.
- **Workbench / Project Workspace:** local project isolation, task manifests, checkpoints, verification, audit, and delivery.
- **Localization:** English default (en), Simplified Chinese secondary (zh-CN), stable error codes, translated display strings.

No module may bypass the relevant boundary by directly coupling product logic to a payment SDK, identity provider, model provider, or cloud database.

## 7. Architecture acceptance gates

These are new global architecture gates. They do not replace, renumber, or reduce existing Workbench 14-item, AgentOS, UEAP, security, or historical acceptance denominators.

- **GPA-01 — Product boundary:** product subscription billing is independent from BYOA model-provider billing.
- **GPA-02 — Identity readiness:** Email, Google, and Apple sign-in fit one provider-neutral account and account-linking model.
- **GPA-03 — Provider-neutral billing:** use Phase 1 Paddle USD card subscriptions only; Phase 2 adds Coinbase Payments USDT/USDC one-time top-ups targeted 2–3 weeks after first launch and the USD Credits ledger targeted 2–3 months after listing, with Paddle Alipay one-time top-ups alongside Credits. Follow §4 for the sole authority.
- **GPA-04 — Payment integrity:** verified provider events, signatures, idempotency, replay resistance, reconciliation, refunds/revocations, and lifecycle transitions are covered.
- **GPA-05 — Local-first secrets:** provider keys and refresh credentials remain in user-controlled local secure storage by default; tests prove no accidental server/log persistence.
- **GPA-06 — Local-first data:** project content, agent memory, and task state remain local by default; cloud sync requires explicit user choice and scoped consent.
- **GPA-07 — Local Total Agent:** core orchestration and tool execution can run without a mandatory always-on application server.
- **GPA-08 — English-first localization:** default UI, errors, API vocabulary, logs, and new normative docs are English; Simplified Chinese is a secondary locale; error codes remain stable.
- **GPA-09 — Cloud minimization:** every server-side data field has a documented purpose, retention, access, and deletion/export policy.
- **GPA-10 — Cross-platform onboarding:** identity, entitlement restoration, and local-device enrollment work across supported mobile and desktop clients.

Each gate requires implementation evidence, targeted tests (including negative, abuse, replay, and privacy paths), and an explicit status. A design document alone is PLANNED, not IMPLEMENTED or ACCEPTED.

## 8. Delivery sequence

1. Establish provider-neutral identity, local account/device identity, and account-linking contracts.
2. Establish Billing & Entitlements contracts, normalized order/transaction/entitlement states, and mock adapters.
3. Verify Paddle individual-account and jurisdiction eligibility, USD card subscription support, tax/payout requirements, and merchant responsibilities; then implement its Phase 1 subscription adapter behind the shared contract. Selection does not authorize merchant onboarding or live charges.
4. Implement the provider-neutral USDT/USDC top-up adapter as the planned second rollout approximately 2–3 weeks after first launch. Coinbase Payments is the selected provider at https://payments.coinbase.com; validate account eligibility, supported assets/networks, jurisdiction, webhook verification, and end-to-end acceptance before live checkout.
5. Establish the local secret vault and local Total Agent runtime; provider credentials remain in user-controlled local secure storage by default.
6. Establish English-first localization and stable machine-readable error-code conventions.
7. Verify local-first privacy, account recovery, entitlement restoration, and cross-device behavior. The Credits account and manual top-up ledger are a Phase 2 target approximately 2–3 months after listing; no Credits or top-ups are part of Phase 1.

## 9. Decision record

Confirmed by the product owner:
- Global market and USD-first commercialization.
- BYOA supports both official provider-account authorization and user API keys.
- Local-first Total Agent; serverless-first with a minimal cloud control plane.
- English-first product and documentation; Simplified Chinese second.
- Payment provider, channel priority, and Credits staging are owned exclusively by §4. No other document or historical decision record may override them.
- Do not require company incorporation or mainland-China filing as an architectural prerequisite; provider eligibility and local legal/tax duties remain jurisdiction-dependent.

## 10. Universal Agent Engine and scenario-based Agent products (user-confirmed 2026-12-06)

**Terminology and product boundary (confirmed 2026-12-07):** Universal Agent Engine / Total Agent is one product, not two products or a platform-plus-independent-root-agent stack. It has exactly one root orchestration Agent, also called the Total Agent, which is the policy-enforcing master gate. It coordinates all Scenario Agents and routes their authorized model, tool, workflow and knowledge capabilities. AgentOS remains the cognitive kernel of each individual Agent; Scenario Agents are bounded workloads coordinated by the Total Agent.

### P0–P7 relationship (reference, not a second roadmap)

The only build-priority sequence is [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md). This product document does not redefine or duplicate phase descriptions:
- P0–P6 establish the reusable execution and governance foundation of this one Total Agent product.
- Scenario Agents are bounded P1 workloads coordinated by the Total Agent.
- P7 is the developer ecosystem for Agent authoring, validation, trust, publishing and distribution. **The initial Agent Store release is developer distribution only**: authoring, validation, provenance/signing, Registry/discovery, publication, installation and version distribution. It excludes paid listings, seller onboarding, commissions, revenue share, split payouts, creator withdrawals and other commercial marketplace transactions. Those require a later, separately approved commercial phase and independent provider, legal, tax, refund, dispute and payout acceptance; they are not part of Store first launch.
- The eight internal capability-module definitions belong only to [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md).
- Architecture-to-code mapping belongs only to [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md); acceptance evidence belongs to [ACCEPTANCE.md](./ACCEPTANCE.md).

This is the already-approved P0–P7 vision, not a new product line, P8, or a new acceptance denominator.

Scenario Agent packages are applications/workflows that exercise the same P0–P6 engine under P5 governance; package distribution and any later monetization remain subject to the P7 launch boundary below. First-party scenario packages can be developed as product capabilities; third-party packages enter through P7 contracts and trust controls. Neither may bypass platform policy, user consent, tenant isolation, tool authorization, audit, or final side-effect validation.

**One Manifest governance contract for first- and third-party Agents:** both use the same versioned Agent Manifest, Capability schema, validation rules and runtime invocation contract. A Manifest/Capability declares requested capabilities and scopes; it never grants authority. The server/runtime independently verifies the authenticated user and tenant, ownership of the selected ProviderAccount/AuthGrant or user-supplied API key, project/task/resource scope, current policy, required human approval and revocation state at execution time. First-party Agents receive no implicit privilege over third-party Agents. Missing, stale, forged or unverifiable authorization is denied by default.

The existing `ARCHITECTURE-VERIFIED-GAP-REGISTER.md` remains the single architecture-to-code crosswalk. Keep all existing P0–P7, AG-01–AG-10, AgentOS UCK, UEAP, Workbench and Audit Core acceptance denominators unchanged. Do not create a duplicate roadmap, acceptance ledger, or architecture matrix.


### Product definition

OpenManus Gateway is not a single-purpose business Agent. It is a **globally reusable Agent orchestration engine** that powers multiple commercial, domain-specific, and user-defined Agents. The shared AgentOS / Universal Agent Engine is the product's core platform capability; scenario Agents are composable products or packages running on that engine.

The Total Agent is the orchestration and governance authority for a task. It interprets the user's goal, builds a bounded plan, selects and coordinates specialist Agents, routes work to authorized model providers and tools, validates outputs, handles failures and handoffs, and produces traceable deliverables. "Total Agent as the master gate" means that agent selection, context access, tool execution, side effects, and delivery remain subject to explicit identity, authorization, scope, policy, and approval checks. It does not mean an unrestricted super-agent.

### Shared engine versus scenario Agent

Keep the following concerns in the reusable engine rather than duplicating them in each business Agent:

- Unified cognitive kernel: context assembly, planning, memory interfaces, reasoning budgets, and task decomposition.
- Agent runtime and lifecycle: identity, capabilities, bounded execution, delegation, handoff, cancellation, timeout, retry, recovery, and independent review.
- Model/runtime gateway: provider-neutral capability discovery and routing across user-authorized official account connections and user-supplied API-key connections, subject to provider terms and regional availability.
- Tool Hub: tool registry, typed contracts, server-side authorization, resource scopes, approval binding, secret isolation, and default-deny behavior.
- Workflow and task engine: durable task state, dependencies, checkpoints, idempotency, concurrency controls, and verifiable completion.
- Trust and governance: actor and authorization context, policy decisions, audit lineage, provenance, redaction, and evidence queries.
- Localization and regional policy: language, time zone, data residency/transfer constraints, provider availability, and jurisdiction-specific capability controls.
- Billing and entitlements: product subscription and Agent/package entitlements remain separate from BYOA model-provider usage charges.

A **Scenario Agent** is a logical, bounded domain workload running on the shared engine. It defines a role or coordinated set of specialist roles, target users, domain boundaries, supported tasks, knowledge policy and completion criteria.

An **Agent Package** is the immutable, versioned distribution artifact used to validate, sign, publish, install, update and revoke one or more Scenario Agents. It contains or references:
1. role definitions, target users, domain boundaries, and task catalogue;
2. domain knowledge and retrieval/source policy;
3. task templates, workflow graphs, and completion criteria;
4. specialist Agent roles and delegation/handoff rules;
5. required model capabilities and allowed provider classes (not hard-coded vendor credentials);
6. tool capability declarations and least-privilege resource scopes;
7. risk classification, human approval points, and prohibited actions;
8. localization, region availability, privacy/retention, and compliance policy references;
9. package version, compatibility requirements, evaluation suite, source provenance and release metadata.

The **Agent Store distributes Agent Packages; it does not sell a user's live Agent identity or grant runtime authority.** Installing a package creates or updates a pinned Scenario Agent workload, subject to explicit user consent and fresh P0/P5 authorization. Package capabilities are requests, never grants. Scenario Agents and packages cannot override platform identity, authorization, tenant isolation, secret handling, audit, safety, or final side-effect validation. Missing or invalid package policy must fail closed.

### Commercial and ecosystem model

The platform may provide first-party Scenario Agents. The initial P7 Agent Store release provides third-party developer authoring, validation, publication and non-commercial package distribution; a paid third-party Agent catalogue/marketplace and creator monetization are later, separately accepted capabilities. Examples include software engineering, enterprise operations, cross-border commerce, personal productivity, finance operations, and healthcare information workflows. These are product directions, not claims that those Agents already exist or are clinically/financially certified.

The same scenario package may run for users in different countries only where its providers, tools, data flows, and activities are legally and contractually available. The engine is globally reusable; provider access, localization, data transfer, regulated activities, and payment methods remain region-aware and policy-gated. Do not promise universal service availability.

The commercial boundary remains BYOA: users connect their own authorized provider accounts or API keys. The platform may charge for orchestration, runtime, workbench, and scenario-Agent entitlements; it must not pool, resell, or silently absorb users' model-provider usage charges.

### Domain applications and high-risk scenarios

A vertical application (for example, a healthcare companion) may reuse the engine's architecture and compatible runtime components without becoming a Workbench project or sharing its identity, deployment, data store, secrets, or authorization boundary by default. Cross-product integration requires an explicit, separately reviewed interface and user consent.

High-impact domains must supply domain-specific controls in addition to the common engine controls. In healthcare, Agents may organize records, explain source-backed information, prepare visit summaries, and identify missing or conflicting data; they must not turn model consensus into a diagnosis, prescription, or treatment decision. Clinical decisions remain with qualified clinicians, with appropriate human confirmation and escalation.

### Implementation status and acceptance

**Status: PRODUCT DIRECTION CONFIRMED / IMPLEMENTATION NOT YET MAPPED OR ACCEPTED.** This section is an architectural decision, not evidence that a universal runtime, package manifest, Agent marketplace, or scenario Agent has been implemented.

The existing architecture-verified gap register (PR #667) remains the single crosswalk for mapping this direction to current code and existing P0–P7, AG-01–AG-10, AgentOS UCK, UEAP, Workbench, and security acceptance ledgers. Do not create a duplicate matrix or reduce any existing acceptance denominator. Add implementation references, positive and negative tests, policy-bypass tests, exact-SHA evidence, and gate-level status to that existing register after inspecting current main and relevant PR branches.


## 11. GitHub developer supply chain is part of the existing P7 vision

GitHub is the initial upstream source/collaboration integration for P7, not the Agent runtime and not the exclusive publisher path. The platform boundary is: GitHub manages source repositories, Issues/PRs, CI evidence and releases; 聚合体 owns source validation, isolated build, dependency/permission review, immutable artifact provenance/signing, Registry/Agent Store publication, consent-bound installation, governed execution, updates, revocation and takedown.

GitHub Marketplace (GitHub Apps/Actions) is separate from 聚合体 Agent Store (portable Scenario Agent packages). A future GitHub App listing is optional and subject to GitHub's rules; it is neither an Agent Store listing nor an Agent security certification. Do not imply an official partnership.

Repository contents and build scripts are untrusted. Never execute imported code in a user's runtime or expose ambient/provider secrets to build jobs. A Manifest requests capabilities; it never grants them. P0/P5 re-check identity, user-owned provider grants/API-key grants, task/project/resource scope and approval at install/run. P6 preserves source-to-artifact-to-run provenance. P7 must retain local SDK/CLI and other authorized Git-provider paths.

Detailed lifecycle and acceptance criteria are maintained only in ARCHITECTURE-VERIFIED-GAP-REGISTER.md §12.8–§12.12 on PR #667. This is architecture mapping only; no importer, isolated builder, signer, Registry, Agent Store, GitHub App, Marketplace listing or creator payout is claimed implemented or accepted. No P8 or new acceptance denominator.

## Canonical terminology — non-interchangeable terms

- **Total Agent / Universal Agent Engine:** two names for the same single product. It has exactly one root Agent—the Total Agent—which is the policy-enforcing master gate that coordinates all Scenario Agents. There is no separate Universal Agent Engine product plus a second Total Agent product.
- **AgentOS:** the cognitive kernel of one individual Agent. It is an internal technical capability, not a separate product and not the multi-Agent orchestrator.
- **Eight capability modules:** internal technical responsibility boundaries of the platform. They are not eight products, product tiers, or a replacement for the three product layers.
- **P0–P7:** the one global engineering build-priority sequence. These are priorities/phases, not products, capability modules, or acceptance namespaces.

Never use “AI Team”, “AgentOS”, “eight modules”, or “P0–P7” interchangeably. The three product layers are the Universal Agent Engine / Total Agent, Scenario Agents, and the P7 Agent Developer Ecosystem.

## Architecture vocabulary and document authority

The architecture uses four orthogonal views. They must not be presented as competing module lists:

- **Three product layers** describe what the platform delivers: (1) Universal Agent Engine / Total Agent, (2) first-party and third-party Scenario Agents, and (3) the P7 Agent Developer Ecosystem / Agent Store.
- **Eight capability modules** describe the engine's internal responsibilities; their canonical definitions and interfaces live in CORE-CAPABILITY-ARCHITECTURE.md.
- **P0–P7** describe the single global build-priority sequence; the current roadmap lives in AI-TEAM-ROADMAP.md. P0–P6 form the reusable execution/governance foundation; P7 opens the developer ecosystem. Scenario Agents are P1 workloads, not another priority track.
- **Acceptance and audit ledgers** describe proof obligations, not product layers or roadmap phases. ARCHITECTURE-VERIFIED-GAP-REGISTER.md is the sole architecture-to-code crosswalk; ACCEPTANCE.md and the specialized AgentOS/Workbench ledgers retain their independent denominators.

Authority order: user-confirmed product decisions in this document → capability/module definitions in CORE-CAPABILITY-ARCHITECTURE.md → P0–P7 sequencing in AI-TEAM-ROADMAP.md → implementation mapping in ARCHITECTURE-VERIFIED-GAP-REGISTER.md → evidence/status in ACCEPTANCE.md. PROJECT-MEMORY.md and AGENT-CONTINUITY-AND-HANDOFF.md summarize and link to these sources; they do not redefine them. Historical dated snapshots remain evidence only where explicitly superseded.

The local-first rule applies to the **default control and execution location**, not to a prohibition on all cloud services: the user's local Total Agent owns planning/orchestration and default task execution; provider calls should use local credentials and direct supported provider paths where possible. Cloud services are optional, minimal, purpose-bound control-plane or provider-required callback components. Any remote execution or cloud copy of user content requires explicit authorization and must not silently move the default trust boundary.


---
