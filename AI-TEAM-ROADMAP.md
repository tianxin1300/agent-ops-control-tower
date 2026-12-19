# Universal Agent Platform — P0–P7 Roadmap

- Status: authoritative priority sequence; product direction confirmed, implementation status tracked separately
- Product: OpenManus Gateway ("聚合体")
- Last aligned: 2026-12-07
- Decision authority: `GLOBAL-PRODUCT-ARCHITECTURE.md`
- Capability/module authority: `CORE-CAPABILITY-ARCHITECTURE.md`
- Architecture-to-code crosswalk: `ARCHITECTURE-VERIFIED-GAP-REGISTER.md`
- Acceptance evidence: `ACCEPTANCE.md`

> **P0–P7 is the only global roadmap.** Historical P0.5/P0–P5 sequences and other legacy phase numbering are superseded. Do not add P8, renumber the roadmap, or create a competing phase track. This roadmap defines priorities, not implementation claims.

## 1. Product outcome

Build a globally reusable, local-first, BYOA Universal Agent Engine. Users connect provider accounts through supported official authorization flows and/or supply their own provider API keys. The user's Total Agent coordinates models, specialist Agents, tools, projects and workflows to deliver verifiable outcomes.

The product has three connected layers:

1. **Universal Agent Engine / Total Agent** — one product and orchestration system: the Total Agent is its single root Agent and governed control point, coordinating all Scenario Agents.
2. **Scenario Agents** — first-party and third-party domain packages running as bounded workloads on the shared engine.
3. **P7 Agent Developer Ecosystem / Agent Store** — standards, SDK/authoring, validation, provenance/signing, Registry/discovery, publishing and distribution. The initial Store release is developer distribution only; paid listings, seller onboarding, commissions, revenue share, split payouts and creator withdrawals are excluded and belong to a later separately accepted commercial phase.

These three product layers are not the eight capability modules and are not the P0–P7 priority sequence. Scenario Agents are P1 workloads; third-party publishing and distribution belong to P7. The Total Agent is a policy-enforcing control point, not an unrestricted super-agent.

## 2. The single P0–P7 priority sequence

| Priority | Name | Scope and outcome | Exit evidence |
|---|---|---|---|
| **P0** | Existing platform foundations and commitments | Close and secure existing AgentOS cognition, Gateway/Router, Worker/local Runtime, identity and account boundaries, task/context foundations, Workbench commitments, delivery and historical obligations. Preserve existing independent acceptance ledgers. | Existing acceptance items reconciled against main code, exact SHAs, targeted tests and real execution evidence; no historical PASS is generalized beyond its scope. |
| **P1** | Total Agent orchestration / Total Agent | Understand goals, plan, delegate, coordinate specialist Agents, manage shared scoped context, structured handoffs, independent review, stop/recovery and final delivery. Scenario Agents execute as bounded P1 workloads. | Both P1-A and P1-B: (A) real two-model/Agent read-only collaboration with independent review; (B) an authorized real Workbench task executed within server-enforced project/task/resource scope and independently verified. P1-A alone is insufficient. |
| **P2** | Model & Runtime Gateway | Provider-neutral capability discovery and invocation across supported official account authorization, user-supplied API keys, and permitted local/remote runtimes. Respect per-provider terms, scopes, quotas, revocation and regional availability. | Real provider capability matrix, account/key isolation, authorization lifecycle, routing, timeout/rate-limit/fallback and negative cross-user tests. A provider login is not automatically model/API authorization. |
| **P3** | Tool Hub | Discover, inspect, install/connect, authorize, invoke, upgrade, revoke and uninstall tools/connectors under typed contracts and least-privilege policy. | Server-side authorization, resource/task binding, default-deny, secret isolation, lifecycle and adversarial bypass tests across actual execution entry points. Tool Hub is not the Agent Store. |
| **P4** | Workflow Engine | Durable task graphs, scheduling, dependencies, checkpoints, cancellation, bounded retries, idempotency, recovery and compensation. | State-transition, concurrency, crash/restart, duplicate/replay, cancellation and recovery tests with durable evidence. |
| **P5** | Trust & Governance | Cross-cutting identity, tenant/resource/task authorization, policy enforcement, approvals, isolation, secret handling, publisher trust, revocation, abuse response and high-risk domain controls. | Real server/runtime enforcement, default-deny, bypass resistance, approval binding, revocation and audit evidence. Governance starts in P0; P5 consolidates the full system capability. |
| **P6** | Knowledge & Observability | Scoped memory/context, provenance, source-to-result evidence, audit queries, telemetry, evaluation, quality, cost and operational observability. | User/project/tenant isolation, correction/deletion lifecycle, provenance integrity, privacy controls and evidence query tests. |
| **P7** | Open infrastructure and Agent Developer Ecosystem | Versioned Agent Manifest/Capability contracts shared by first- and third-party Agents; interoperability, SDK/authoring, source import, isolated validation/build, publisher provenance, signing, Registry/discovery, publishing, developer distribution, installation, updates and revocation. Initial Store launch is non-commercial developer distribution only. | At least two independently implemented Agents/runtimes interoperate through the shared published contracts; package supply-chain, signature, install/run authorization, lifecycle and abuse/takedown gates pass. Seller onboarding, paid listings, commissions, split payouts and creator withdrawals are explicitly out of initial scope and require a later independent commercial acceptance. |

## 3. Cross-cutting architecture rules

- **Local-first:** the user's local Total Agent owns default planning/orchestration and task execution. Cloud services are a minimal, purpose-bound control plane; remote execution or cloud copies of user content require explicit authorization.
- **BYOA dual mode:** supported official provider account authorization and user-supplied API keys are parallel connection modes. Neither implies the other. Provider-specific OAuth, consumer subscriptions, developer APIs, CLI entitlements and local runtimes must remain distinct.
- **One Manifest governance contract:** first-party and third-party Scenario Agents use the same versioned Manifest/Capability schema, validation and invocation contract. The Manifest declares requested capabilities; it never grants them. Server/runtime re-checks user/tenant identity, ProviderAccount/AuthGrant or API-key ownership, project/task/resource scope, current policy, approval and revocation at execution; first-party Agents have no implicit privilege.
- **No credential or permission inheritance:** a Scenario Agent Manifest declares requested capabilities; it does not grant them. The server/runtime re-checks the user's identity, provider grant/API-key ownership, project/task/resource scope, policy and approvals at execution.
- **Security from P0:** default-deny, least privilege, secret isolation, audit, stop conditions, bounded retries and independent verification are mandatory in every phase, not deferred until P5.
- **Tool Hub ≠ Agent Store:** P3 supplies tools to the engine; P7 distributes versioned Agent packages/workloads.
- **AgentOS ≠ Total Agent:** AgentOS is the cognitive kernel of an individual Agent; Total Agent is the single root orchestrator and coordinates Scenario Agents and governs task-level execution.
- **Workbench ≠ whole product:** Workbench is a controlled project execution and delivery environment and remains independently accepted against its existing denominators.
- **UEAP ≠ Audit Core:** UEAP defines execution/handoff contracts and lifecycle; Audit Core records attributable facts and evidence. Neither substitutes for the other.
- **Commerce separation:** Phase 1 first launch is Paddle USD card subscriptions only, with no Credits or top-ups. Phase 2 adds Coinbase Payments USDT/USDC one-time top-ups approximately 2–3 weeks after first launch, then USD Credits approximately 2–3 months after listing ($10 = 1,000 Credits) for Pro/plugins/templates with Paddle Alipay one-time top-ups subject to approval and China/CNY/location restrictions. Both phases use the same stable user ID; no saved methods or automatic recharge. WeChat Pay is later. Credits buy eligible platform products and never BYOA model-provider usage. See GLOBAL-PRODUCT-ARCHITECTURE.md §4 for the sole payment authority.

## 4. Dependency and sequencing rules

P0 is the foundation and must be reconciled continuously. P1–P6 close the reusable execution and governance loop. P7 is the final open ecosystem destination; P7 contracts and interoperability work may proceed incrementally where a real integration requires them, but broad third-party runtime and public Agent Store commerce depend on the relevant P0–P6 controls.

The sequence is not a waterfall that blocks all parallel work. Independent architecture, contract, local implementation and mock testing may proceed where dependencies are explicit. A missing remote provider, cloud binding or heavyweight test environment blocks only the evidence layer that requires it; it does not stop independent engineering work.

For P7, the initial Agent Store launch is limited to developer-facing authoring, validation, provenance/signing, Registry/discovery, publishing and package distribution. No commercial seller marketplace or payout capability is implied by a successful distribution release.

## 5. Acceptance and status discipline

Every capability is tracked independently as: DECIDED, PLANNED, IMPLEMENTED, UNIT-TESTED, INTEGRATION-TESTED, REAL-RUN-VERIFIED, MERGED, DEPLOYED and PRODUCTION-HEALTHY. These states are not interchangeable.

- The roadmap does not replace P0–P7 acceptance mapping in the architecture register.
- Existing AG-01–AG-10, GPA-01–GPA-10, AgentOS UCK, UEAP, Workbench 14-item/10-hard-constraint and Audit Core denominators remain independent and unchanged.
- A document, schema, mock, single test, skipped workflow or historical SHA cannot prove an entire capability accepted.
- The architecture register is the sole architecture-to-code crosswalk. `ACCEPTANCE.md` and specialized ledgers retain test and acceptance evidence.
- Do not claim a GitHub importer, isolated builder, signer, Registry, Agent Store, third-party Agent runtime or creator payout flow is implemented without exact code and test evidence.

## 6. Related authoritative documents

- Product decisions and global constraints: [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md)
- Eight capability modules and their boundaries: [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md)
- Architecture-to-code crosswalk: [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)
- Cognitive kernel: [AGENTOS-COGNITIVE-ARCHITECTURE.md](./AGENTOS-COGNITIVE-ARCHITECTURE.md)
- Governance and audit: [AGENTOS-AUDIT-GOVERNANCE.md](./AGENTOS-AUDIT-GOVERNANCE.md)
- Implementation/test evidence: [ACCEPTANCE.md](./ACCEPTANCE.md)

Historical roadmap snapshots remain useful only as records of decisions and evidence at their date. They must not be used to override this P0–P7 sequence.


---
