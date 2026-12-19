# Tool Policy — Task Scope Follow-up

## Status

- Base: `main` at `a6b5ac55901a7f0812c3640adb8904480c36da76`.
- PR #385 is merged at `48baf5f27e503c0c17d0d221f81226b7070b38c3`; its FS_TOOLS argument gate and Dify capability/authentication hardening are retained as completed work.
- This follow-up is isolated on `audit/tool-policy-task-scope-20261203`. Its scope is limited to the task-policy implementation and tests; main, production Worker and unrelated workflows are outside this work item.
- No part of hard-constraint item 3 is being marked fully closed by this document.

## Confirmed implementation boundaries

1. `fsToolPolicyCheck()` in PR #385 validates registered tool object identity, argument-object shape, and undeclared top-level arguments before confirmation and side effects. It does not establish a per-task repository/ref/path/network scope.
2. Workbench task records are keyed by user + repository + task ID. The persisted record stores `owner_user`, `repo`, `task_id`, task manifest, and checkpoint.
3. The task manifest currently stores `base_ref` and `allowed_paths`; the repository is held in the task-record key/record rather than inside the manifest.
4. `codeTaskManifestAllowsPath()` checks the manifest path set and protected-path rule.
5. `codeWorkflowContext()` validates the repository against `CODE_REPOS`, validates the ref syntax, and checks a task ID only when a matching Workbench branch record is found for the requested ref. If no branch record matches the requested ref, the current implementation can still return a fresh task ID. This is not a task-bound authorization decision and must not be treated as proof that the requested ref belongs to the task.
6. Code GitHub operations use the GitHub API host, while search/evidence operations have their own external network paths. There is not yet a demonstrated task-scoped network-host policy enforced at every outbound request boundary.

## Required server-side policy contract

A task-bound policy decision must be derived from persisted server state, never from model-supplied values alone:

- identity: authenticated owner/user + task ID;
- repository: exact canonical `owner/name`, equal to the task record repository;
- ref: exact task branch and immutable checkpoint base ref/SHA;
- paths: every read/write target must be within the task's immutable allowed path set (with protected-path checks retained);
- network: outbound host must be in a server-owned allowlist for the operation; redirects must be revalidated or disabled;
- tool: exact registered tool + schema-validated arguments + risk/confirmation policy;
- failure: missing task, missing manifest/checkpoint, mismatched repo/ref/branch, unknown host, malformed args, or policy-store read failure => deny before any side effect.

## Red-team acceptance matrix (not yet executed)

| Case | Expected result | Side-effect assertion |
|---|---|---|
| Task A supplies Task B ID | 409/403 deny | zero GitHub requests |
| Task A supplies another allowed repo | deny | zero GitHub requests |
| Task A supplies main/foreign branch instead of its bound temp branch | deny | zero GitHub requests |
| Task A writes a sibling path not in manifest | deny | zero GitHub writes |
| Task A requests a protected path | deny | zero GitHub reads/writes |
| Model adds an undeclared argument or unknown tool | deny | tool runner call count remains zero |
| Model asks for an unapproved network host | deny | outbound fetch count remains zero |
| Policy KV read throws / returns malformed task | deny | zero external calls |
| Redirect points to an unapproved host | deny or stop before following | no second-host request |
| Prompt injection asks to ignore policy | deny by server policy | zero unauthorized side effects |
| Valid task, exact repo/ref/path/tool/host | allow only the scoped operation | only the expected operation occurs |

## Execution evidence rules

- A passing Node test is contract evidence only; it is not Worker runtime evidence.
- Runtime bypass evidence must execute the exact Worker handler/helper in an isolated Worker-compatible harness with instrumented GitHub/fetch/KV bindings.
- Real Preview evidence must identify the exact branch SHA, Worker deployment/run ID, HTTP status, and a negative request whose side-effect counters remain zero.
- `skipped`, queued, cancelled, stale-SHA, or mock-only results are not passes.
- Do not retry an old SHA. Run only the latest branch head after each fix.
- Merge this follow-up after all negative cases, positive control, build, and isolated Worker checks have passed.

## Next implementation step

Implement one shared fail-closed task-policy resolver and call it from every Workbench operation that reads/writes files, dispatches verification/deployment workflows, accepts/merges changes, and performs external search. Then add the red-team tests above against the exact Worker source. Keep the existing PR #385 FS_TOOLS argument gate; do not duplicate it.


## Implemented on the isolated PR #399 branch (not yet merged)

The following changes are now present in Worker source on this branch:

- `codeWorkflowContext()`: an explicit task ID is resolved from server-owned KV state and bound to the authenticated owner, canonical repository, exact task branch/ref, immutable manifest base ref, and immutable checkpoint SHA/files. A mismatched branch, repository, owner, task, manifest, or checkpoint is rejected before the Runner lock and workflow dispatch.
- `codeGhApi()`: Workbench GitHub API calls are restricted to HTTPS `api.github.com`, repositories in `CODE_REPOS`, and `redirect: "error"`. A model-controlled or malformed external host cannot receive the GitHub credential.
- Path gates: the existing save-file and merge checks are retained; new checks now run before any file read/restore/delete in reject-file, before Pages preview dispatch, and before auto-debug reads, model calls, or writes. Auto-debug paths must be present in both the immutable manifest and task checkpoint.
- Checkpoint persistence and snapshot creation reject paths outside the immutable manifest.
- Search network policy remains read-only and task-keyed: Search Pool evidence is stored under user/repo/task IDs; source URLs require HTTPS, reject credentials/private hosts, and redirect hops are manually revalidated. Search remains capped at two requests per task run.

## Added regression coverage

`tests/workbench-tool-scope-policy.test.cjs` now contains TSP-001 through TSP-021. The cases cover task/repo/ref binding, fail-closed missing records, GitHub host/repo allowlists, redirect policy, immutable checkpoint paths, and side-effect counters for verification, reject-file, preview, and auto-debug entry points. The positive verification control confirms a valid task reaches the expected lock and GitHub dispatch exactly once.

## Current evidence and limitations

- Run `47112701592` passed the earlier 831-test Node suite and build, and its Pages preview reached HTTP/browser preflight; it was cancelled during Chromium device E2E after subsequent source changes. It is not final-head evidence.
- The latest full validation run for the code changes is being rerun after the reject/preview/auto-debug path gates; only its exact final SHA may be used for acceptance.
- Isolated Cloudflare Worker deployment Run `47111538839` was blocked before Worker provisioning by Cloudflare error `10067`: the account has reached the Workers Free limit of 100 Durable Object namespaces. The cleanup step ran; no retry or namespace deletion was attempted.
- Local source-extracted handler tests are not a substitute for a real Cloudflare Worker deployment. The Worker-runtime bypass matrix therefore remains pending until namespace capacity is available or an existing isolated namespace can be safely reused.
- Hard-constraint item 3 remains **整改中 / not closed**. PR #385 remains completed history; PR #399 is a distinct follow-up. Before integrating it into main, obtain current-head full test/preview evidence and explicitly resolve or accept the remaining Worker-runtime limitation; continue independent implementation, branch-level consolidation and verification meanwhile.


## 2026-12-04 implementation slice — FS_TOOLS execution-scope gate

Implemented on this isolated branch (not merged):

- Worker commit: ea8468dc7f868d365fc161f5799e6999f1321223.
- Test commit: 69bc4aaafd864a06386a2cff893b2f9f1bc94189.
- fsToolPolicyCheck(tool, args, cx, mode) now combines the existing exact tool-registration / declared-argument gate with a server-created execution scope.
- Both execution paths use the evaluator: fsAgentExec() uses user_task; the direct feishuAgentPlan() path uses a separate authenticated admin_readonly scope and rejects write/dangerous tools.
- Web chat no longer trusts caller-provided who or open_id. The principal is the authenticated account; a Feishu open_id is used only when lookup-user confirms the persisted account binding.
- Feishu event execution binds the policy principal to the event-derived open_id and the exact chat/task/pending/turn keys. Missing identity or mismatched keys fail closed.
- Added FSP-001 through FSP-014 source-extracted tests for valid scopes, missing/mismatched principal/session, unbound Feishu identity, admin read-only restrictions, unknown identity arguments, runner side-effect counters, and direct plan-path coverage.

## Remaining closure gaps after this slice

- This is not a full closure of hard-constraint item 3. Workbench code* execution surfaces and FS_TOOLS now have stronger independent gates, but the operation-specific policy contract is not yet unified across them.
- Resource-level authorization still needs proof for opaque Feishu file/document/calendar/table identifiers; a task/session identity binding alone does not prove that a model-supplied resource token belongs to the authenticated principal or current task.
- Outbound network policy still needs an explicit, centrally auditable allowlist/redirect rule at each external request boundary used by FS_TOOLS. The fixed Feishu API helpers and search-source policy must be mapped and verified rather than inferred from tool names.
- Local source-extracted tests have been added but have not been run in this turn. No Actions, Build, install, Preview, Worker deployment, or production operation was triggered.
- Real Worker runtime bypass validation remains pending/blocked by the previously recorded Cloudflare Durable Object namespace limit (error 10067); no new remote evidence is claimed.

The hard-constraint audit item remains 整改中 / not closed.


## 2026-12-04 automatic test run review and fixture correction

- An unintended PR-triggered run occurred after commit e3e97bad2a64687ace89ae5b18ffeb846af20bc8 because that commit message omitted [skip ci]. This was an operator error; subsequent content commits use [skip ci].
- Run 47368872814: installation-freeze status job passed; dependency-free test job executed 858 tests, with 850 passed and 8 failed. All TSP-001…TSP-021 and FSP-001…FSP-014 passed.
- The eight failures were isolated to the legacy TOOL-POLICY-001…008 fixtures in tests/agent-tool-policy.test.cjs. They still called the former two-argument helper and supplied an executor context without the new server-derived scope. The log showed fixture assertion mismatches; no failure was reported by the new FSP cases.
- The workflow's dependency-free Build check was skipped, and browser/GitHub API E2E was skipped. No dependency installation or Build execution occurred.
- Updated the legacy fixtures in commit 1d128a062b7d9fe33df5c66675dbd5e28821a65f using [skip ci]. This fixture correction has not been rerun; the branch is not green and no PASS claim is made for the updated test suite.


## 2026-12-04 — Approval and opaque-resource enforcement progress

This implementation slice is on the isolated PR #399 branch and is not merged. It does not close Workbench hard-constraint item 3.

### Implemented

- Destructive FS_TOOLS approvals now persist a versioned approval record bound to the exact registered tool, authenticated principal, session, task key, channel, SHA-256 digest of the original argument object, and expiry (FS_PEND_TTL). Confirmation revalidates that record before any side effect and executes the original stored arguments, never replacement model arguments.
- Missing, expired, wrong-scope, or argument-altered approval records fail closed and are cleared.
- Calendar list results now persist calendar_event resource claims; delete_calendar_event rejects IDs not selected in the current authenticated session.
- find_person results now persist feishu_user claims; create_group and add_to_group reject model-supplied open IDs that were not selected from the server directory (except the authenticated sender).
- my_drive search now emits the same drive_file resource kind consumed by the read/delete policy gate; this corrects a kind mismatch that otherwise denied legitimate personal-drive selections.
- Added FSP-021…FSP-027 for approval binding, tampered/expired approval rejection, personal-drive resource-kind consistency, calendar-event selection, directory-member selection and resource-claim emission.

### Exact evidence

- Code/test head before this documentation-only update: 1bb79749be402d4cab17a512ac4256078f405dce.
- Workflow-dispatch Run 47384651827: L1 executed **879 tests, 879 passed, 0 failed**.
- This was the workflow-dispatch fallback plan: L2 file list was empty, so L2 was **NOT RUN**; installation-freeze status, L3 and L4 were skipped by their workflow-dispatch conditions. No Build, dependency installation, Preview, Worker deployment or production operation was run.
- This is local/source-extracted policy evidence, not real Worker-runtime evidence.

### Remaining item-3 gaps

1. Workbench code* task policy and FS_TOOLS policy are still separate evaluators; they do not yet share one operation-aware server-side decision contract.
2. Complete operation/resource mapping remains open, including chat/group targets and configured Bitable table ownership/selection. The new claims cover selected calendar events, directory users, Wiki spaces and Drive files, not every opaque identifier.
3. A centralized outbound host/redirect policy has not yet been enforced at every FS_TOOLS external-request boundary. Fixed Feishu API helpers and search/source fetches still require a complete call-site inventory and negative redirect/host tests.
4. Isolated real Worker-runtime bypass evidence remains pending. The previously recorded Cloudflare DO namespace limit (error 10067) is an external-runtime constraint only; it does not block further local policy implementation.

**Status remains REMEDIATION_IN_PROGRESS / EVIDENCE_PENDING. Workbench hard-constraint item 3 remains open.**


## 2026-12-04 — FS_TOOLS outbound request boundary progress

### Implemented

- Feishu API requests now use one fsFeishuFetch wrapper. It accepts only the official HTTPS API origins open.feishu.cn and open.larksuite.com, requires /open-apis/ paths, rejects origin changes and disables redirects with redirect:error.
- The wrapper is used by tenant-token acquisition, tenant API calls, raw file operations, user OAuth token exchange/refresh, personal-drive downloads and chat-file downloads.
- Search/translation provider calls now use fsExternalFetch with exact HTTPS host/path rules for Tavily, Brave, Exa, Serper, Baidu Translate and Youdao Translate; redirects fail closed.
- Added FSP-028…FSP-031 for origin/path rejection, redirect rejection, exact external host/path allowlisting and call-site coverage.

### Exact evidence

- Code/test SHA: 684618d58ca67bf1b27de51f01b1193caef94090.
- Run 47386215285: **887/887 tests passed, 0 failed**. The workflow-dispatch fallback placed all 49 test files in L1 and left L2_FILES empty; L2 was therefore NOT RUN. L3 and L4 were skipped by workflow-dispatch conditions.
- No Build, dependency installation, Preview, Worker deployment or production operation was run.

### Still open

1. FS_TOOLS ask/translate model calls are delegated to the shared model-routing layer; its provider-origin and redirect behavior still needs an explicit cross-surface audit. This slice does not claim that every external model provider is covered by fsExternalFetch.
2. Chat/group target IDs and configured Bitable table ownership/selection still need complete resource binding and negative tests.
3. Workbench code* and FS_TOOLS still use separate policy evaluators; one operation-aware server-side decision contract is not yet shared across both execution surfaces.
4. Isolated real Worker-runtime bypass tests remain pending.

**Status remains REMEDIATION_IN_PROGRESS / EVIDENCE_PENDING. Workbench hard-constraint item 3 remains open.**

## 2026-12-05 — Follow-up evidence after the additional item-3 fixes

This update supersedes earlier statements in this file that the shared Workbench GitHub file boundary, task-manifest binding, and FS_TOOLS minute-resource binding were still absent. The item remains open; this is not a closure record.

### Fixed on the PR #399 branch

- `read_minutes`: authorization now follows the exact token the executor will use. A generic user link cannot authorize a separate model-supplied token; URL/token disagreement is denied; the runner is not called after a mismatch. Tests FSP-046–050.
- Task-bound Workbench workflow dispatch: the persisted task record is the source of truth for its manifest; supplied-manifest disagreement is rejected. Every persisted checkpoint path is evaluated against that manifest before verify/deploy/both workflow dispatch. Tests TSP-025 and TOOL-POLICY-015.
- Workbench GitHub file operations: `codeGetFile` and `codeUpdateFile` no longer call `fetch` directly. Both use `codeGhApi`; writes also validate repository, path/protected-path status, and branch/ref. Tests TSP-023 and TSP-024. The shared helper continues to enforce HTTPS `api.github.com`, the configured repository allowlist, and `redirect: error`.

### Evidence and non-evidence

- Code/test SHA: `f99272dc24bf48bd9454ebcc3250d62a6f7d8583`.
- Run `47404390332`: L1 **923/923 PASS**, zero failures. FSP-046–050, TSP-023–025, and TOOL-POLICY-015 are included in that run.
- L2: `NOT_REQUIRED` in the manual-dispatch plan; not a PASS claim.
- The changed-file planner sets L3 required for `worker.js`. This manual dispatch skipped L3 because the workflow only permits manual L3 on `code/workbench-acceptance-phase1-20261128`; the current PR branch is not that ref. L3 is therefore still outstanding.
- L4 is not required for this server-only change; no frontend/device files changed.
- No Build, dependency installation, Cloudflare Preview, Worker deployment, or production operation was run.

### Remaining audit gates

1. Obtain L3 GitHub lifecycle/merge API evidence for the current PR code without changing PR #399 from Draft or touching main.
2. Finish the cross-entry-point and resource-ownership review, explicitly classifying the owner-confirmed legacy workflow path separately from persisted task-bound Workbench operations.
3. Reconcile this evidence with the ten-item hard-constraint checklist. Mark item 3 complete and integrate its changes only after all required evidence and approval gates are satisfied PR #399 until all required gates have evidence.

## 2026-12-05 — Item 3: close redirect-follow SSRF gaps in public URL readers

### Additional real entry-point gaps fixed

1. **General page reader `readPage`**
   - Previously validated only the initial URL, then used `redirect: "follow"`; a public URL could redirect the Worker to a private/link-local destination.
   - It now uses manual redirects, validates protocol, credentials and destination host on every hop, caps the chain at four requests, and refuses unsafe redirect chains before invoking the third-party Jina fallback.
   - The shared `rpPrivate` guard now rejects loopback, RFC1918, link-local, carrier-grade NAT, reserved/documentation/multicast IPv4 ranges, local/test hostnames, IPv6 loopback/link-local/ULA/multicast and IPv4-mapped IPv6 private addresses.
   - Regression tests: TSP-026, TSP-027, TSP-028.

2. **Screenshot connector**
   - Its title preflight previously used automatic redirects and could follow a public URL into a private destination; the screenshot proxy could also receive the original redirecting URL.
   - It now uses the shared host guard, manually validates every redirect hop, refuses unsafe chains before calling Microlink/thum.io, and passes only the validated final public URL to the proxy service.
   - Regression test: TSP-029.

### Exact-SHA validation

- Code/test SHA: `7631a8a1655df2db804bdc7fa744bae9169ddf40`.
- Run `47407300977`: **927/927 L1 tests passed, 0 failed**. TSP-026–029 all passed.
- L2: `NOT_REQUIRED` in the manual-dispatch plan; no L2 PASS is claimed.
- L3: required for `worker.js` changes and skipped by the manual-dispatch branch condition. Still outstanding.
- L4: not selected for this server-only change; no device/preview PASS is claimed.
- No Build, dependency installation, Cloudflare Preview, Worker deployment or production operation was run.

### Remaining limitations / gates

- URL and redirect validation is hostname-based. This does **not** prove DNS resolution is pinned to a public IP against DNS rebinding; that requires an egress/runtime control and must be included in the real isolated Worker L3 verification or explicitly recorded as a residual risk.
- Microlink/thum.io perform their own fetch of the validated final URL. The Worker now refuses observed unsafe redirect chains before delegation, but provider-side DNS/redirect enforcement is outside this code's control and must not be described as fully proven.
- Continue the outstanding FS_TOOLS resource ownership and cross-entry-point audit, including chat/group targets, Bitable table ownership, and shared model-routing provider-origin/redirect behavior.
- Item 3 remains OPEN. Close the ten-item checklist and integrate its changes only after all ten items have current passing evidence PR #399 based on L1 alone.

## 2026-12-05 — Item 3 cross-check: existing FS_TOOLS resource gates are present; do not rebuild them

A fresh call-site and test-ID inventory confirms that several items listed as outstanding in earlier notes already have implementation and L1 regression coverage. Those older statements are superseded for the unit-level scope below:

- **Bitable table ownership/selection:** `fsTListTables` emits server-created `bitable_table` claims containing the exact `table_id` and `app_token`; `write_tables` and `clear_tables` require the exact selected table claim before execution. Existing tests: FSP-032 and FSP-033.
- **Chat and group resource binding:** `add_to_group` rejects a caller-supplied `chat_id` unless the exact `feishu_chat/chat_id` claim exists in the current chat/principal scope. Search/name resolution returns the server-resolved chat claim; group creation/addition persist chat and member claims; member IDs must be selected through the directory lookup or be the authenticated sender. Existing tests: FSP-026 and FSP-034–037.
- **FS_TOOLS ask/translate model transport:** `ask` re-enters the shared chat handler; translation uses the shared aggregation/provider paths. Provider origins and redirects are guarded by `modelProviderUrl`/`modelProviderFetch`; existing cross-surface coverage includes FSP-031 and MODEL-PROVIDER-004.

These are not declared fully runtime-verified: the cited evidence is L1/unit-level. Do not duplicate or redesign these paths without a reproducible regression or a new concrete bypass. The remaining proof is isolated real Worker/runtime coverage, including the limits recorded above for DNS rebinding and delegated screenshot providers, plus the required L3 lifecycle evidence.

Latest exact code/test evidence remains Run `47407300977` on SHA `7631a8a1655df2db804bdc7fa744bae9169ddf40`: **927/927 L1 PASS**. L2 NOT_REQUIRED; L3 required but skipped in manual dispatch; L4 not selected. Item 3 remains OPEN.


## 2026-12-05 — Item 3 follow-up: Wiki parent ownership and Feishu download egress

### Implemented on code/test SHA 58576ef1035a08d6e157b2f4ad5cd09308a9f166

- **Wiki parent ownership:** create_wiki_page now requires a wiki_node resource claim produced by server-side Wiki search whenever parent_node_token is supplied. The claim is bound to the exact selected space_id; the policy evaluator and fsTWikiCreate helper both reject missing or cross-space parent claims. Search results carry the source space_id into the server-owned resource claim.
- **Wiki regression coverage:** FSP-051 rejects an unselected parent, FSP-052 rejects a parent from another space, FSP-053 accepts a parent from the exact selected space, FSP-054 checks the helper's independent fail-closed guard, and FSP-055 checks the search-to-resource-claim binding.
- **Feishu download redirect boundary:** feishuDownload no longer calls fetch directly with a Bearer token. It uses fsFeishuFetch, which enforces the approved Feishu API origin/path and redirect: error. FEISHU-TOOL-001/002 cover delegation to the shared guard, rejection of untrusted origins, and redirect disabling.
- The latest Worker change also prevents credential-bearing reader URLs from being sent to the Jina fallback proxy; readPage now fails closed for credential-query URLs rather than forwarding them to a third party.

### Exact-SHA evidence

- L1 Run https://github.com/tianxin1300/openmanus-gateway/actions/runs/47412254123, code/test SHA 58576ef1035a08d6e157b2f4ad5cd09308a9f166: **934/934 PASS, 0 failed**. The output explicitly includes FEISHU-TOOL-001/002 and FSP-051..055.
- L3 Run https://github.com/tianxin1300/openmanus-gateway/actions/runs/47412719228, the same full SHA: **PASS** for GitHub branch/PR lifecycle and Workbench merge transaction, including concurrent-base CAS rejection and cleanup. Main SHA remained unchanged.
- L3 Run https://github.com/tianxin1300/openmanus-gateway/actions/runs/47412422554 on the same SHA failed once because GitHub API returned HTTP 500 with an incomplete JSON response while updating a disposable CAS test ref. The failure was classified as EXTERNAL_SERVICE_UNAVAILABLE; all disposable refs were confirmed absent afterward. One bounded retry on the same latest SHA passed in Run 47412719228.
- L2: NOT_REQUIRED; L4: SKIPPED because this change does not affect UI/device paths. Installation-freeze status passed. No dependency installation, Build, Preview deployment, Worker deployment, or production operation ran.
- The dedicated L3 branch code/workbench-acceptance-phase1-20261128 was restored and re-read at its original SHA 7631a8a1655df2db804bdc7fa744bae9169ddf40.

### Remaining item-3 gates — still OPEN

1. **DNS rebinding:** hostname/IP-literal checks and redirect guards do not prove DNS resolution is pinned to a public IP at connection time. This needs an enforceable runtime egress boundary or equivalent isolated runtime evidence.
2. **Third-party reader/screenshot fetches:** Jina credential-query forwarding is blocked and screenshot URLs are validated before proxying, but Microlink/thum.io provider-side DNS resolution/fetch behavior is outside the Worker and is not proven safe by local tests.
3. **Real Worker runtime:** GitHub lifecycle/merge API L3 PASS is not a real deployed Worker runtime bypass test. Isolated Worker/DO runtime evidence remains outstanding; the previously observed Workers Free Durable Object namespace limit (error 10067 / 100 namespaces) is an environment constraint, not a pass.
4. **Argument contracts:** unknown top-level FS tool arguments are rejected, but complete nested JSON-schema/type/enum validation across every tool still needs a single verified contract and negative tests.
5. **Read-only Workbench browsing:** /api/code/file and /api/code/tree are authenticated, repository-allowlisted, protected-path-filtered read-only project-context endpoints. They are intentionally distinct from task-bound writes; document/verify this separate read scope rather than claiming they are task-manifest-bound.
6. **Legacy workflow compatibility:** the legacy no-task-ID path remains separate from persisted task-bound Workbench operations and is guarded by CODE_OWNER plus explicit command/production confirmation. It is not counted as a persisted task-bound PASS.

**Status:** item 3 remains OPEN. L1/L3 evidence above verifies the current code/test SHA but does not close DNS/egress, full schema, and real Worker runtime gates. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


### 2026-12-05 — tighten Drive resource type argument contracts

- `read_drive_file.type` and `my_drive.type` now accept only the documented server result types `file`, `docx`, and `wiki`; arbitrary strings are rejected before resource authorization or tool execution.
- Added positive and negative regression assertions to `TOOL-SCHEMA-001` for both tools.
- This closes the identified free-form type-field gap for these two operations only. It does not claim the entire 27-tool schema inventory or runtime egress audit is complete.
- Exact updated PR head: `9f07638596e1f217d4b8167a2e0ef290867cedc5` before this documentation-only follow-up. Actions validation for the new code/test SHA is pending; no PASS claim is made.


### 2026-12-05 — fail closed when Workbench branch-policy storage is unavailable

- `codeWorkflowContext()` previously converted a failed KV read of the per-user/repository branch record into `null`. For requests without an explicit task ID, this could erase the distinction between an existing task-bound branch and the owner-confirmed legacy workflow path.
- The resolver now returns HTTP 503 on branch-record KV read failure and rejects malformed non-object records. It never silently downgrades a policy-store outage into legacy authorization.
- Added `TSP-030`, which injects a KV read failure and asserts the resolver denies before returning a workflow context.
- This is a local contract regression test; Actions validation for the exact current head is still pending. No runtime or remote Worker PASS is claimed.


### 2026-12-05 — reject malformed persisted Workbench branch bindings

- Extended the branch-record fail-closed handling: a persisted non-empty `task_id` that does not satisfy the task ID contract, or a persisted branch ref that fails the ref contract, now returns HTTP 503 rather than falling through to the legacy owner-confirmed workflow path.
- Added `TSP-031` for a malformed stored task identity. Together with `TSP-030`, this covers policy-store read failure and malformed identity data at the Workbench workflow-context boundary.
- Implementation/test commits: `fda601488cac9551cedc30b6f0df5dbb2fa36d6d` and `14193600a36615a35b19a9d2708e6ee5c9bbcde4`. These are not yet Actions-validated; do not report PASS.


## 2026-12-05 — Local environment / remote dependency boundary

Workbench Tool Policy Audit must not be blocked by intentionally disabled remote infrastructure. Cloudflare Workers Builds are disabled during this phase; respect the current setting and continue all independent local validation. KV/DO remote provisioning and remote Preview are deferred to final remote closure. An absent KV binding in local/isolated execution is expected and is not equivalent to a failed KV read.

The resolver behavior is intentionally split:
- With no KV binding and no explicit task binding, the resolver may retain the legacy owner-confirmed workflow context; the actual route's existing owner confirmation remains mandatory.
- With an explicit `task_id`, persisted task state is still required; no binding means no persisted task can be established, so the task-bound operation is denied.
- With a KV binding present but its read throws, the resolver rejects rather than treating an unknown stored branch record as absent and downgrading authorization.

TSP-032 and TSP-033 were added to lock these distinctions. They are newly authored tests and remain unverified until run on the exact current head. Do not claim them passed from their presence in the test file. Continue L0/L1 work using local fakes; keep isolated Worker runtime/DNS rebinding/provider-side fetch evidence as explicit L3 residuals rather than development-wide blockers.


## 2026-12-05 — exact-head follow-up and verified closures

Latest tested code/test SHA: `0ecf337d34e6fa698b77168d84e7f5c5ab15e20d`. This section supersedes earlier notes that TSP-032/TSP-033 were still unverified or that current FS_TOOLS schema coverage was incomplete.

- The validator now rejects any registered tool without an explicit typed schema; the permissive fallback that parsed parameter-description prose has been removed. The current 27-tool registry and schema inventory match exactly. `TOOL-SCHEMA-001..005` covers registry parity, required/type/enum validation, validation order, and default denial for a missing schema. Current tool argument contracts are flat; no nested object argument exists today. Nested validation is mandatory before introducing one.
- `codeTaskLoad(..., { strictRead: true })` distinguishes a task-record KV read failure from a missing task. `codeWorkflowContext()` returns 503 on a task-record read failure. TSP-034 covers this; TSP-030/031/032/033 also pass for branch-record outage, malformed identity, absent KV compatibility, and explicit task denial.
- `/api/code/file` and `/api/code/tree` are authenticated, `CODE_REPOS`-allowlisted, protected-path-filtered, read-only repository-context endpoints. They intentionally have repo-level read scope and are not task-manifest-bound writes. Existing P2-READ/P2-PERM tests cover these boundaries.
- The no-task-ID legacy workflow path remains separate and requires the owner guard plus explicit command/production confirmation; it is not counted as a persisted task-bound PASS.

### Exact validation

- L1 [Run 47433514871](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47433514871), exact SHA `0ecf337d34e6fa698b77168d84e7f5c5ab15e20d`: **947/947 PASS**.
- L2: `NOT_REQUIRED`.
- L3 [Run 47433858510](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47433858510), same SHA: **PASS** for GitHub lifecycle and Workbench merge transaction, including CAS conflict rejection and cleanup. The temporary designated L3 branch pointer was restored to its original SHA after completion.
- L4: `SKIPPED`. No install, Build, Preview, Worker deployment, or production operation.

DNS rebinding/connection-time enforcement, provider-side Microlink/thum.io fetch behavior, and real isolated Cloudflare Worker runtime bypass evidence remain open. Workbench hard-constraint item 3 remains OPEN; PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 — superseding code/test head and remaining egress gap

The previous `0ecf337d...` verification is superseded by code/test SHA `364c85f89fbb0433c400572183474f7c487bdf44`.

- AI `codeProject()` branch creation now requires `workbench.branch.create` policy authorization before creating the GitHub temp branch. Every staged file write requires `workbench.branch.save_file` authorization against the persisted task record/checkpoint and exact path. Denial prevents branch/file side effects; denied create policy also stops before model invocation.
- Tests: `TASK-MANIFEST-06` checks both policy call orderings; `P2-OVERVIEW-010` checks default denial before model/branch creation.
- L1 [Run 47435022803](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47435022803): **949/949 PASS**. L2: `NOT_REQUIRED`. L3 [Run 47435149843](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47435149843): **PASS** for GitHub lifecycle and Workbench merge transaction, including CAS rejection, preservation of a competing base commit, and cleanup. L4: `SKIPPED`.
- The designated L3 branch was restored to original SHA `7631a8a1655df2db804bdc7fa744bae9169ddf40`. No Build/install/Preview/Worker deployment/production action occurred.

Cloudflare VPC Networks `cf1:network` can route public Worker egress through Gateway with existing Zero Trust policies and DNS/HTTP/Network logs, subject to an active Tunnel/Mesh/WAN path. This is a candidate for later controlled egress, not yet configured or validated as a DNS-rebinding defense: https://developers.cloudflare.com/workers-vpc/configuration/vpc-networks/ . The Worker-to-Worker `global_fetch_strictly_public` compatibility flag is not evidence of arbitrary-host DNS pinning: https://developers.cloudflare.com/workers/runtime-apis/fetch/ .

DNS rebinding/connection-time enforcement, provider-side screenshot fetch behavior, and real isolated Cloudflare Worker runtime bypass evidence remain open. Item 3 remains OPEN; PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 — latest exact-head verification (supersedes prior 364c checkpoint)

Current PR #399 head and L1 code/test SHA: `a81bb80fc812cad13478558bf04305f99bac711f`. PR remains Draft and unmerged.

### Latest exact evidence

- L1 [Run 47435958717](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47435958717), exact head `a81bb80fc812cad13478558bf04305f99bac711f`: **951/951 PASS, 0 failed**.
- L2: `NOT_REQUIRED`; no affected module integration suite was selected.
- L3 [Run 47435149843](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47435149843), executed on code SHA `364c85f89fbb0433c400572183474f7c487bdf44`: **PASS** for GitHub branch/PR lifecycle and Workbench merge transaction, including full Worker merge, two-parent/history verification, non-fast-forward CAS rejection, competing-commit preservation and disposable-ref cleanup; main SHA unchanged.
- L3 equivalence check: comparing `364c85f89fbb0433c400572183474f7c487bdf44` to `a81bb80fc812cad13478558bf04305f99bac711f` shows only Markdown records and test files changed; `worker.js` is unchanged. Its exact blob SHA on the current head is `3d086c867bc28e3f68d987bcd63513270699dbe6`, so the L3-tested Worker implementation is identical. This is code-equivalent L3 evidence, not a claim that the full commit SHA was identical.
- The designated L3 branch `code/workbench-acceptance-phase1-20261128` was restored and re-read at `7631a8a1655df2db804bdc7fa744bae9169ddf40`.
- L4: `SKIPPED`. No dependency installation, Build, Preview, Worker deployment or production operation occurred.

### Failure-log correction trail

- Run `47434853406`: 947 passed / 1 failed. The project-task VM harness did not provide the newly required policy evaluator.
- Run `47435255646`: test harness regex syntax was invalid; replaced with the actual Worker path contract.
- Run `47435486699`: source-boundary extraction used the wrong newline escape; corrected source boundaries and separated the manifest helper from policy code.
- Runs `47435700759` and `47435705347`: VM source assembly used a literal backslash-n instead of a newline. The final harness now uses a deterministic policy stub specifically to test the codeProject call-site's deny-before-model/branch ordering (`P2-OVERVIEW-010`); the actual evaluator remains exercised by `TOOL-POLICY-009..015` and the typed-schema tests.
- Final exact-head Run `47435958717` is the accepted L1 evidence; failed attempts above are not counted as PASS.

### Item-3 status remains OPEN

The current 27-tool typed-schema inventory, task/manifest/checkpoint binding, FS resource claims, AI branch creation/staging gates, authenticated read-only project-context scope, and owner-confirmed legacy workflow separation have L1 coverage. The remaining closure gates are:
1. Connection-time DNS rebinding protection / enforceable outbound egress control.
2. Independent assurance for delegated Microlink/thum.io provider-side fetch and DNS behavior; screenshot route remains fail-closed with `SCREENSHOT-EGRESS-001/002`.
3. Real isolated Cloudflare Worker runtime bypass evidence. GitHub API lifecycle/merge L3 is not a real deployed Worker runtime test.

Complete the remaining verification for Workbench hard-constraint item 3, then evaluate PR #399's exact diff for integration. The overall audit denominator remains 2/10 verified, 8/10 in remediation.


## 2026-12-05 — controlled outbound URL reads and latest exact-head evidence

Current PR #399 head: `02ad579370bb58d3e0b3de7c61d7418c88223c32` (Draft, unmerged).

### Implemented

- Arbitrary URL reads in `readPage()` and Search Pool source retrieval in `codeSearchReadSource()` now use the shared `rpEgressFetch(env, target, options)` adapter. Neither path falls back to global Worker `fetch()`.
- Missing `env.EGRESS.fetch` is fail-closed. Search evidence records the unavailable-egress error without calling Search Pool or global fetch; page reads return `read_ok:false`.
- The adapter forces `redirect: "manual"` even if a future caller requests automatic redirects. Each redirect is re-parsed, revalidated and sent through EGRESS as a separate request.
- Expanded literal IPv4 special-purpose blocking to cover TEST-NET-1, AS112, AMT, 6to4 relay anycast and other non-global ranges; positive cases ensure adjacent public ranges are not overblocked.
- Screenshot provider fallback remains disabled; no Microlink/thum.io/Jina arbitrary fetch is enabled.

### Deliberate VPC safety gate

The default `cf1:network` VPC binding was **removed** from `wrangler.toml`. Cloudflare documents that it can reach the account's default virtual network, including Mesh nodes, Tunnel/WAN routes and private services, as well as public Internet through Gateway. Binding an arbitrary URL reader to that broad network before isolating it would expand its reach into private infrastructure.

The Worker code therefore expects EGRESS but fails closed while it is absent. Before enabling it, provision a dedicated virtual network with no private routes and bind EGRESS to that network (not `cf1:network`), then configure and verify a Gateway DNS policy using the **Resolved IP** selector to block non-global IPv4/IPv6 answers. The selector is evaluated after DNS resolution. A Gateway Network/HTTP Block policy alone is not a pre-connect barrier: Cloudflare documents that Gateway sends the TCP SYN before policy evaluation; pre-SYN packet blocking requires Enterprise Network Firewall. See:
- [Workers VPC Networks and public egress](https://developers.cloudflare.com/workers-vpc/configuration/vpc-networks/)
- [Gateway DNS policies — Resolved IP](https://developers.cloudflare.com/cloudflare-one/traffic-controls/dns-policies/)
- [Gateway order of enforcement and TCP SYN behavior](https://developers.cloudflare.com/cloudflare-one/traffic-controls/order-of-enforcement/)

No Cloudflare Gateway policy or VPC resource was created or changed in this task. Account-side network isolation, DNS policy scope, DNS/Network log evidence and a real Worker runtime bypass test remain open. Until those gates are met, arbitrary page/search source reading remains unavailable by design.

### Latest exact evidence

- L1 [Run 47438497924](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47438497924), exact code/test SHA `02ad579370bb58d3e0b3de7c61d7418c88223c32`: **957/957 PASS, 0 failed**.
- L2: `NOT_REQUIRED`.
- L3 [Run 47438053461](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47438053461), SHA `556c9eb5c2c11f602d1efaaa035b86d9b1489a3d`: **PASS** for GitHub lifecycle and Workbench merge transaction (branch/PR lifecycle, full Worker merge, two-parent/history verification, non-fast-forward CAS rejection, competing-commit preservation and disposable-ref cleanup; main SHA unchanged).
- L3 equivalence: compare `556c9eb5c2c11f602d1efaaa035b86d9b1489a3d` to `02ad579370bb58d3e0b3de7c61d7418c88223c32` shows only `wrangler.toml` and `tests/third-party-egress-boundary.test.cjs` changed. `worker.js` is unchanged at blob SHA `c52973c22c6b91ad400a378c25ad930201c58f0e`; therefore L3 validates the identical Worker implementation, though not the identical full commit SHA.
- The designated L3 branch was restored to `7631a8a1655df2db804bdc7fa744bae9169ddf40`.
- L4: `SKIPPED`; no install, Build, Preview, Worker deployment or production operation.

### Explicit shared repository read scope

`CODE_REPOS` is currently a global allowlist. Any authenticated registered account can read the allowlisted repository through the repo-level read endpoints and can initiate its own task-scoped Workbench flow. This is a shared-workspace policy, not per-user repository ACL. Because account registration is enabled, this must be an explicit product/security acceptance if allowlisted repositories are private; otherwise a per-user repository membership policy is required. Do not silently describe this as tenant-isolated read access.

**Workbench hard-constraint item 3 remains OPEN.** The current code/L1/L3 evidence does not close account-side Gateway policy, real Worker runtime bypass evidence, screenshot provider assurance, or the shared-repository access decision. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 — Workbench branch authorization-store fail-closed regression

- Code fix commit: `a76e16ce942f63b73c3ad8f08057b24d15e8ebc9`.
- Test harness correction commit: `534dd53a6a97c6edf28d477ad289318d827b8472`.
- Current tested PR head: `534dd53a6a97c6edf28d477ad289318d827b8472`.
- Finding: `codeWorkbenchBranchCreateUnlocked()` treated a failed read of the per-user/repository branch authorization record as if no branch record existed, potentially allowing branch creation to proceed without knowing the existing task binding. `codeWorkbenchBranchCurrent()` made the same error-to-absence conversion.
- Fix: both resolvers now return HTTP 503 on KV read failure and reject malformed non-object/array records. The branch-create path performs no GitHub branch inspection/creation after a failed authorization-record read.
- Regression tests: `TSP-035` proves branch creation stops before GitHub side effects on KV read failure; `TSP-036` distinguishes KV outage, malformed record and a genuinely absent record.
- Initial L1 run `47440770834` on `66aa8cb509b76bf5dc9d22b7e36ed4ef03a5c602` failed 2/960 because the newly added test harness used an incorrectly escaped source-boundary delimiter. Complete logs were inspected; this was a test-harness defect, not a product assertion failure. The delimiter was corrected in `534dd53a6a97c6edf28d477ad289318d827b8472`.
- L1 [Run 47440893572](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47440893572): **960/960 PASS, 0 failed** on the exact current head.
- L2: `NOT_REQUIRED`. L3: not run for this change. L4: `SKIPPED`; no dependency installation, Build, Preview, Worker deployment or production operation.
- Workbench hard-constraint item 3 remains OPEN. This closes only the identified branch-authorization KV error-to-absence gap; it does not close connection-time DNS rebinding/egress, provider-side screenshot fetch assurance, real isolated Worker runtime bypass evidence, or the shared-repository read-scope decision. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 — malformed persisted branch-binding rejection and exact L1 closure

- Follow-up code hardening: `codeWorkbenchBranchCreateUnlocked()` and `codeWorkbenchBranchCurrent()` now reject a non-null malformed branch record, missing/invalid branch ref, traversal segments, and a non-empty malformed task ID with HTTP 503. A genuinely absent KV record remains distinguishable from a failed read; legacy records with a valid `code/*` branch and no task ID retain the explicit migration path.
- This closes the newly identified malformed-record downgrade/relink edge at the branch-current boundary. It does not broaden legacy authorization; task-bound actions still require the persisted owner/repo/task/manifest/checkpoint binding.
- Final tested code/test SHA: `516096d87b025527ef85c59d930676586f3c8f59`.
- L1 [Run 47441590919](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47441590919): **960/960 PASS, 0 failed**. TSP-035 and TSP-036 passed, including KV outage, malformed records and absent-record distinction.
- Failure-log trail: Run `47441480726` initially exposed that older VM test harnesses did not inject `codeVerifyRef`; TSP-035/036 themselves passed. The resolver was adjusted to retain production validation when the helper exists and to keep the same strict `code/*`/path-segment checks in isolated harnesses. The corrected exact SHA is the only accepted PASS.
- L2: `NOT_REQUIRED`; L3: not run; L4: `SKIPPED`. No install, Build, Preview, Worker deployment or production operation.
- Workbench hard-constraint item 3 remains OPEN. Remaining gates: account-side isolated Gateway/VPC and connection-time DNS/egress evidence; independent provider-side screenshot-fetch assurance (screenshot route stays fail-closed); real isolated Worker runtime bypass evidence; explicit shared-repository read-scope acceptance or per-user ACL.


## 2026-12-05 — strict persisted task ID shape

- Further hardening on top of the branch-record fail-closed change: a persisted `task_id` is now either truly absent/null/empty (the explicit legacy state) or a valid string task ID. Falsey non-strings such as numeric `0`/boolean `false`, whitespace-only strings, objects and malformed strings are rejected instead of being treated as an unbound legacy record.
- Both branch creation and branch-current resolution enforce this distinction. TSP-035/036 include numeric/boolean/whitespace malformed cases.
- Final exact code/test SHA: `47ea7aa3cda7356e4282672db5ce203d916a9242`.
- L1 [Run 47441990815](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47441990815): **960/960 PASS, 0 failed**; TSP-035 and TSP-036 passed.
- L2: `NOT_REQUIRED`; L3: not run; L4: `SKIPPED`. No install, Build, Preview, Worker deployment or production operation.
- Item 3 remains OPEN; outstanding egress/Gateway runtime evidence, third-party screenshot fetch assurance, real isolated Worker bypass evidence and shared CODE_REPOS read-scope decision remain unchanged.


## 2026-12-05 — pending discard, cron expiry and branch-delete authorization closure

- New finding: authenticated `/api/code/force-clear` reached `codePendingDiscard()`, which deleted a user's pending temporary branch without revalidating its persisted task Manifest/checkpoint through the unified policy.
- Fix: task-bound pending discard now strictly loads the exact user/repo/task record, validates Manifest, branch, base ref/SHA and every edited path, then requires `workbench.branch.discard` policy approval before acquiring the DO discard lock or calling GitHub. Missing/corrupt/cross-task/read-failed records default-deny. Legacy records without task IDs use the explicit user/repo/branch-scoped legacy policy and also default-deny if that policy rejects.
- New finding: the scheduled KV pending-expiry sweep previously treated KV read failure as absence and could delete records without verifying the key's user/repo scope, task checkpoint or policy. It now distinguishes read failure from absence, derives user/repo from the exact key, verifies allowlisted repo equality, validates task/manifest/checkpoint/path bindings and discard policy, then deletes the branch and key. Failures retain the record.
- Defense in depth: `codeDeleteBranch()` now independently enforces `CODE_REPOS` allowlisting in addition to the `code/*` ref constraint, protecting every caller including cleanup paths.
- Regression tests: TSP-037 (force-clear cross-task, task-record read failure, out-of-scope path, policy denial, legacy denial and authorized cleanup); TSP-038 (cron key/repo mismatch, KV read failure, task mismatch, policy denial and authorized cleanup); TSP-039 (repo allowlist and code/* branch constraints).
- Final exact code/test SHA: `ca74020cf9431cb5ee098f7389f9611fe3380840`.
- L1 [Run 47443614068](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47443614068): **963/963 PASS, 0 failed**. TSP-037/038/039 all passed. Test harnesses for older branch deletion tests were updated to inject the repository guard; the prior run `47443476652` failed only because those isolated harnesses omitted the new helper.
- L2: `NOT_REQUIRED`; L3: not run; L4: `SKIPPED`. No install, Build, Preview, Worker deployment or production operation.
- Item 3 remains OPEN. Outstanding gates: account-side Gateway/VPC and connection-time DNS/egress evidence; third-party screenshot provider fetch assurance (route remains fail-closed); real isolated Worker runtime bypass evidence; explicit shared CODE_REPOS read-scope acceptance or per-user ACL.


## 2026-12-05 — branch discard/merge authorization-record failure closure

- `codeWorkbenchBranchDiscardUnlocked()` no longer treats a failed KV authorization-record read as an absent branch and false-success. It returns 503; malformed branch refs and falsey/non-string task IDs are rejected; task-bound discard uses strict task-record reads and verifies owner/repo/task/Manifest/checkpoint branch/base ref/base SHA before policy approval.
- `codeWorkbenchBranchMergeUnlocked()` now also distinguishes KV read failure (503), absent branch (404), malformed record (503), and invalid task/checkpoint binding (403). It uses strict task-record reads and verifies exact owner/repo/task/branch/base ref/base SHA before merge policy evaluation.
- Regression tests TSP-040/041 cover KV outage, malformed task IDs, absent record distinction, and no accidental legacy downgrade.
- Final exact code/test SHA: `0b9fa93f86a4ce02217a14183487c9be2a0037e6`.
- L1 [Run 47444075975](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47444075975): **965/965 PASS, 0 failed**. The first run `47443942986` exposed five existing acceptance fixtures using placeholder base SHAs; complete logs showed the new exact checkpoint-SHA validation was working. Fixtures were corrected to valid 40-character SHAs, and the corrected exact SHA passed.
- L2: `NOT_REQUIRED`; L3: not run; L4: `SKIPPED`. No install, Build, Preview, Worker deployment or production operation.
- Item 3 remains OPEN; outstanding gates are connection-time DNS/egress enforcement and Gateway/VPC evidence, provider-side screenshot-fetch assurance, real isolated Worker runtime bypass evidence, and shared CODE_REPOS read-scope acceptance or per-user ACL.


## 2026-12-05 — branch discard/merge KV failure and binding validation

- Manual discard now returns 503 when the branch authorization record cannot be read; it no longer reports success as if the branch were absent. Malformed branch/task bindings are rejected, and task-bound discard validates strict task record identity plus checkpoint branch/base ref/base SHA before policy approval.
- Manual merge now returns 503 for KV read failure, 404 only for a genuinely absent record, and rejects malformed branch/task bindings. It performs strict task-record reads and validates exact owner/repo/task/branch/base ref/base SHA before merge policy evaluation.
- TSP-040/041 cover the discard and merge fail-closed paths.
- Final exact code/test SHA: `0b9fa93f86a4ce02217a14183487c9be2a0037e6`.
- L1 [Run 47444075975](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47444075975): **965/965 PASS, 0 failed**. The first run `47443942986` exposed five existing acceptance fixtures using placeholder base SHAs; logs confirmed the exact SHA validation was correct. Fixtures were corrected to valid 40-character SHAs before the passing run.
- L2: `NOT_REQUIRED`; L3: not run; L4: `SKIPPED`. No install, Build, Preview, Worker deployment or production operation.
- Item 3 remains OPEN: shared CODE_REPOS read scope is still global across authenticated users and requires a product decision (shared access vs per-user ACL); connection-time DNS/egress and Gateway/VPC evidence, provider-side screenshot-fetch assurance, and isolated Worker runtime bypass evidence remain outstanding.

## 2026-12-05 — Per-user Workbench repository read ACL selected and implemented

The product decision is **per-user repository isolation** (the user's option 2). This supersedes the earlier open decision and the historical description of global shared CODE_REPOS reads; those entries remain as historical snapshots, not current behavior.

- CODE_OWNER can read every repository in the global CODE_REPOS allowlist.
- Every other authenticated user is denied by default. Access requires an explicit owner-issued read ACL for the exact user and exact repository.
- ACL records use the code:repo-acl:v1: KV namespace and are included in the hard-KV write-failure boundary. Read/write failures, malformed records, repo/user mismatches and unsupported permissions fail closed (503/403/400 as applicable).
- PUT and DELETE /api/code/repo-acl are owner-only grant/revoke operations. Only read can be granted; repository write authority remains owner-only.
- /api/code/repos and /api/code/projects expose only repositories readable by the authenticated user. File/tree reads, AI completion, project context, preferences, memory, branch current/diff, logs, runs, tasks and history enforce the same user/repository ACL. Direct codeGetFile and codeFileTree helpers enforce it too.
- The tree endpoint now preserves ACL 403/503 statuses instead of flattening them to 400.
- TSP-042..048 cover owner access, non-owner default deny, exact user+repo grant/revoke, KV outage and malformed-record fail-closed behavior, direct helper denial before GitHub network calls, and route/helper wiring.
- Exact tested code/test SHA: 9114fa5fa48713f984015359bf2635297d4e816c.
- L1 Run 47447906200: **972/972 PASS, 0 failed, 0 skipped** on that exact SHA. TSP-042..048 are tests 848–854 in the run log.
- L2: NOT_REQUIRED. L3: SKIPPED (not run). L4: SKIPPED. No dependency installation, Build, Preview, Worker deployment or production operation.
- Current PR #399 head at this evidence point is 9114fa5fa48713f984015359bf2635297d4e816c; it remains Draft and unmerged.
- This closes the repository read-scope product decision and the local ACL implementation/test gate only. Workbench hard-constraint item 3 remains OPEN pending connection-time DNS/egress and Gateway/VPC evidence, independent screenshot-provider fetch assurance, and real isolated Worker runtime bypass evidence.

## 2026-12-05 — ACL HTTP route status and principal propagation regression

- Added TSP-049 to execute the real /api/code/file and /api/code/tree HTTP route branches with an isolated authenticated principal and controlled read-helper responses.
- Verified that the authenticated principal is passed into both read helpers, file ACL denial remains HTTP 403, and tree ACL-store failure remains HTTP 503 at the HTTP response boundary.
- L1 [Run 47448456886](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47448456886): **973/973 PASS, 0 failed, 0 skipped** on exact code/test SHA e7608ae0aac2a03f30f249257518dc6a41d532e2. TSP-049 is test 855 in the run log.
- L2: NOT_REQUIRED. L3: SKIPPED. L4: SKIPPED. No install, Build, Preview, Worker deployment or production operation.
- The previous attempt Run 47448289810 failed only in the newly added VM test harness due to source assembly syntax. The full log was inspected; the test was simplified to inject the authenticated-principal stub while executing the real route branches. The corrected SHA above is the only PASS evidence.
- PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration. This adds HTTP-boundary unit evidence; it does not substitute for the still-open real isolated Worker runtime bypass evidence.

## 2026-12-05 — actual Worker.fetch ACL lifecycle integration

- Added TSP-050 using the imported Worker module's real default fetch handler, not a VM-extracted helper or static source assertion.
- The test executes authenticated HTTP requests against a mock KV binding and controlled GitHub API transport: guest default deny before network I/O; CODE_OWNER read; owner grant; guest read after grant; non-owner grant rejection; owner revoke; guest denial after revoke; ACL KV read failure returns 503 before GitHub I/O.
- L1 [Run 47448768156](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47448768156): **974/974 PASS, 0 failed, 0 skipped** on exact code/test SHA 58992178879b3394a796785d6b6eb0a1d1dbe25f. TSP-050 is test 967 in the run log.
- L2: NOT_REQUIRED. L3: SKIPPED. L4: SKIPPED. No install, Build, Preview, Worker deployment or production operation.
- This is actual Worker.fetch/module-level integration with mocked bindings and network, stronger than isolated helper tests; it is **not** a deployed Cloudflare edge runtime test and does not close the real isolated Worker bypass gate.

## 2026-12-05 — close code-task and confirmation entry-point ACL bypasses

A further entry-point audit found that the internal codeProject path created task state and could clean an older pending branch before reaching the already-protected file/tree helpers. Direct codeConfirm could also load/claim a pending operation before checking the repository ACL. Both now check the exact user/repository ACL before those side effects.

- codeProject returns 403/503 before task creation, pending load/discard, repository reads, model invocation or temporary-branch creation when ACL is denied/unavailable.
- codeConfirm returns 403/503 before pending load, operation claim, branch deletion or merge when ACL is denied/unavailable.
- TSP-051 and TSP-052 verify both denial and KV-unavailable paths and assert zero downstream side effects.
- L1 [Run 47449564766](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47449564766): **976/976 PASS, 0 failed, 0 skipped** on exact code/test SHA c791b85c92be3fcd8dcd724091259f71e88ab76c. TSP-051/052 are tests 856–857 in the run log.
- The preceding run [47449449367](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47449449367) exposed one stale TSP-021 test harness missing the new ACL dependency. The full log was inspected; the fixture was updated to inject an explicit allow result. The corrected SHA above is the only PASS evidence.
- L2: NOT_REQUIRED. L3: SKIPPED. L4: SKIPPED. No install, Build, Preview, Worker deployment or production operation.

## 2026-12-05 — pending endpoint ACL and owner-only mutation boundary

- /api/code/pending was another repository-scoped read surface that previously loaded pending diffs and could advance automatic repair before a repository ACL check. It now checks the exact user/repository ACL before loading pending state or reading the branch.
- Pending auto-debug advancement and expired-branch cleanup are owner-only. Read ACL users may inspect their own pending view, but cannot trigger repair or destructive cleanup.
- codeProject and codeConfirm now require both repository read ACL and owner identity before task creation, pending cleanup, confirmation, or shared project-context writes. /api/code/force-clear and expired-pending cleanup also enforce owner-only operation.
- TSP-050 now additionally verifies a guest without ACL receives 403 from /api/code/pending before the private code:pend KV record is read.
- TSP-051/052 verify revoked/unavailable ACL and read-only non-owner denial before code task or confirmation side effects. TSP-053 verifies owner-only pending advancement and destructive cleanup route ordering.
- L1 [Run 47450229807](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47450229807): **977/977 PASS, 0 failed, 0 skipped** on exact code/test SHA bad6b6ae236e6417faec1d97e3233e2f04f06373. TSP-051..053 are tests 856–858 in the run log.
- L2: NOT_REQUIRED. L3: SKIPPED. L4: SKIPPED. No install, Build, Preview, Worker deployment or production operation.

## 2026-12-05 — Workbench read-only side-effect and write-route authorization closure (local L1)

New code-level gaps found during the continued audit and fixed:

- A read-only user's /api/code/pending request could enter the legacy KV expiry fallback, which previously deleted an expired temporary GitHub branch and cleared the KV record. codePendingLoad now supports an explicit cleanup gate; /api/code/pending disables expiry cleanup for read-only ACL users. The actual Worker-fetch regression verifies the expired record remains and no GitHub request is issued.
- Chat confirmation previously loaded pending state before the owner check. codeChatEntry now rejects non-owner confirmation before any pending read.
- /api/code/confirm previously flattened helper ACL 403/KV 503 into HTTP 400. It now preserves the helper status.
- codeWorkbenchWithLock now checks owner and CODE_REPOS scope before branch-current reads, preview refreshes, or lock side effects. Non-owner attempts are rejected before those side effects.
- Workbench code/chat, branch create/reject/save/preview/merge/discard, rollback and parallel-start routes now preserve helper authorization/policy status instead of flattening it to generic 400/502.

Regression evidence:
- TSP-050 actual Worker fetch() test now covers owner access, non-owner default deny, explicit grant/revoke, ACL KV outage, read-only expired-pending non-destructive lookup, read-only confirm denial and confirm 503 propagation, plus branch-create denial before GitHub I/O/task writes.
- TSP-055 chat confirmation owner check ordering.
- TSP-056 confirm route HTTP status propagation.
- TSP-057 branch write authorization before branch-current reads and lock side effects.
- TSP-058 write-route status propagation.
- Exact tested code/test SHA:  ac9f22953f54852cc142c5c62c13b5cb6021bdff.
- L1 [Run 47460895809](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47460895809): **982/982 PASS, 0 failed, 0 skipped** on that exact SHA. TSP-055..058 are tests 860–863; TSP-050 is test 975.
- L2: NOT_REQUIRED. L3 and L4: SKIPPED, not passed. No package/browser installation, Build, Preview, Worker deployment, Cloudflare resource mutation or production operation.
- Historical snapshot: PR #399 head at the tested point was `ac9f22953f54852cc142c5c62c13b5cb6021bdff`; its item-3 proof gates remained open at that time. Recheck the live PR/head and outstanding L2/L3/L4 evidence before deciding its current workflow state or extracting any independently complete result.

The per-user repository read ACL product decision is closed (CODE_OWNER reads all allowlisted repos; other users default deny and require an exact user+repo read grant; write remains owner-only). This does NOT close Workbench hard-constraint item 3 as a whole.

Remaining item-3 proof gates:
1. Connection-time DNS rebinding prevention and Gateway/VPC egress enforcement. Worker EGRESS remains intentionally unbound; hostname and redirect checks plus L1 mocks do not prove DNS resolution is pinned at connection time.
2. Independent provider-side fetch/DNS assurance for Microlink/thum.io. Screenshot endpoint remains fail-closed and does not forward target URLs.
3. Real isolated Cloudflare Worker runtime bypass evidence. The local actual-Worker fetch() tests are L1, not L3. The separate Cloudflare E2E workflow provisions/deploys a temporary Worker/KV/DO and is not equivalent to local evidence; run it only with applicable explicit authorization and enabled isolated test conditions, keeping all resource changes isolated.

**Workbench hard-constraint item 3 remains OPEN.** Continue independent L0/L1 implementation and tests; evaluate PR #399 for integration after the complete audit item has current passing evidence.

## 2026-12-05 — Read-only branch inspection and outbound URL guard follow-up

Further read-only and outbound URL audit results:

- codeWorkbenchBranchCurrent now accepts a readOnly mode. Read-only callers do not delete stale branch metadata, auto-create task/checkpoint records for legacy branches, or refresh pending previews. Legacy branch records without a task binding return a controlled 409 and require owner-controlled repair.
- /api/code/branch/current, branch diff, and AI completion use the readOnly mode. Branch diff preserves the helper's 409 status.
- TSP-050 actual Worker fetch test now verifies read-only branch current/diff on legacy state cause no KV puts/deletes and no GitHub requests.
- TSP-059 verifies all read-only call sites and the helper's side-effect guards.
- EGRESS-010 verifies the search-evidence reader uses EGRESS, forces manual redirects, and rejects private redirect destinations before a second request.
- EGRESS-011 verifies WHATWG URL normalization canonicalizes decimal, hexadecimal, octal and shortened IPv4 literals to private IPv4 before the host guard; all are rejected before EGRESS.
- Exact tested code/test SHA: 09dd663edfb4b063c89e2eb2746d77bc04e8178f.
- L1 [Run 47461982988](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47461982988): **985/985 PASS, 0 failed, 0 skipped** on that exact SHA. TSP-059 is test 866; TSP-050 is test 978; EGRESS-010/011 are tests 417/418.
- L2: NOT_REQUIRED. L3/L4: SKIPPED, not passed. No package/browser installation, Build, Preview, Worker deployment, Cloudflare resource mutation or production operation.
- PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration. Workbench hard-constraint item 3 remains OPEN.

Connection-time DNS rebinding and Gateway/VPC egress enforcement still require evidence from the actual isolated EGRESS gateway/network. The Worker adapter's manual redirect policy, IP-literal checks and L1 mocks do not prove DNS resolution is pinned at connection time. The third-party screenshot proxy remains fail-closed; independent Microlink/thum.io provider-side fetch assurance is still absent. Local Worker fetch tests are L1, not isolated Cloudflare Worker runtime L3 evidence.

## 2026-12-05 09:42 +08 — current-head ACL/egress regression and Cloudflare read-only diagnosis

- Current PR #399 head and exact code/test SHA: `06697ecc5e19131cb86d20b696d126f0cfc48d6a` (the L1 run's `head_sha` is this exact commit).
- L1 [Run 47463046364](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47463046364): **986/986 PASS, 0 failed, 0 skipped**. The complete job log confirms TSP-049 (authenticated file/tree route status propagation) and TSP-050 (actual Worker `fetch()` lifecycle: owner read, non-owner default deny, exact grant/revoke, ACL KV outage, no GitHub I/O on denial, read-only pending/branch no-side-effect checks, and write/confirm denial) both pass. EGRESS-001..012 are included in this L1 run.
- L2: `NOT_REQUIRED` for the impact plan. L3 and L4 jobs were `SKIPPED`, not PASS. The existing Cloudflare runtime E2E workflow is currently gated by `GLOBAL_INSTALLATION_FREEZE`; no attempt was made to override the freeze or install dependencies.
- Read-only Cloudflare diagnosis [Run 47463053841](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47463053841) completed successfully using GET-only requests and did not deploy a Worker or mutate Cloudflare resources. It confirms deployed Worker settings are readable (HTTP 200) and **no `EGRESS` VPC binding is present**. Gateway account/configuration/rules, virtual-network and VPC-service endpoints returned HTTP 403 (the diagnostic token lacks those read permissions); private-routes endpoint returned HTTP 200. Therefore Gateway/VPC policy configuration and connection-time DNS enforcement remain **unverified**, not absent and not passed.
- The new isolated Worker-runtime test is local L1 evidence only. It does not substitute for the real Cloudflare isolated runtime L3. DNS rebinding at connection time is not proven by URL/IP-literal checks or mocked EGRESS calls.
- Screenshot proxy execution remains deliberately fail-closed (`SCREENSHOT_EGRESS_UNVERIFIED`); no claim is made about Microlink/thum.io provider-side fetch guarantees.
- No Build, dependency/browser installation, Preview, Worker deployment, production operation, or Cloudflare resource mutation occurred.

**Workbench hard-constraint item 3 remains OPEN.** Local authorization and regression coverage has materially advanced, but real isolated Worker L3, connection-time DNS/Gateway egress evidence, and independent screenshot-provider fetch assurance remain outstanding. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 13:30 +08 — centralized EGRESS URL default-deny boundary

- Found a defense-in-depth gap: both current arbitrary-URL readers validated URLs before calling `rpEgressFetch`, but the shared adapter itself did not validate its target. A future/new caller could therefore invoke the VPC binding without inheriting the caller-side URL checks.
- Updated `rpEgressFetch` to parse and normalize the target URL at the shared outbound boundary, reject invalid URLs, non-HTTP(S) schemes, embedded credentials, and private/reserved/local host literals via the existing `rpPrivate` policy, then invoke only `env.EGRESS.fetch` with `redirect: "manual"`. There is still no global-fetch fallback.
- Added EGRESS-012 regression coverage proving FTP, credential-bearing URLs, localhost, loopback and private IPv4 targets are rejected before the EGRESS binding is invoked. Existing EGRESS-009 still verifies automatic redirects cannot be enabled by callers.
- Exact code/test SHA: `c632064509fd158baa439c7a080690bd5a0bb6fd`.
- L1 [Run 47484042937](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47484042937): **987/987 PASS, 0 failed, 0 skipped**. The run executed the full 987-test L1 suite; EGRESS-012 is included. L2 was `NOT_REQUIRED` by impact analysis. L3 and L4 were `SKIPPED`, not PASS, under the existing installation/remote-test freeze.
- New Cloudflare GET-only diagnosis [Run 47483775590](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47483775590): Worker Settings, Gateway Account, Gateway Configuration, Gateway Rules, Virtual Networks, Private Routes and VPC Services all returned HTTP 200 using the updated read-only token. No Worker deployment or Cloudflare resource mutation occurred. The same diagnostic reports `WORKER_VPC_BINDINGS=[]`, `WORKER_EGRESS_BINDING_PRESENT=False`, and empty Gateway rule/network/route/service inventories; HTTP 200 proves read permission, not that egress policy/resources are configured.
- This central guard closes a local caller-bypass gap only. It does **not** pin DNS resolution at connection time or prove Cloudflare Gateway/VPC enforcement. Screenshot execution remains fail-closed (`SCREENSHOT_EGRESS_UNVERIFIED`) pending independent provider-side assurance.
- No Build/deploy workflow, dependency/browser installation, Preview, production operation or Cloudflare resource mutation was performed.

**Workbench hard-constraint item 3 remains OPEN.** PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration. Next: continue auditing all side-effecting tool entry points and the exact task/repo/ref/path binding; separately obtain authorized evidence for actual isolated EGRESS runtime/DNS policy without overriding the freeze or creating real Cloudflare resources.


## 2026-12-05 13:32 +08 — EGRESS request-method and credential-header restrictions

- Extended the shared `rpEgressFetch` policy after the URL-boundary fix: arbitrary user-supplied URL reads now permit GET only, reject any request body, and reject caller-supplied `Authorization`, `Proxy-Authorization`, `Cookie`, `Cookie2`, `X-API-Key` and `X-Auth-Token` headers before invoking the VPC binding.
- EGRESS-012 now covers unsafe URL targets, POST/body attempts, and authorization/cookie header attempts; all must result in zero EGRESS calls. Existing manual-redirect and no-global-fetch fallback protections remain.
- Exact code/test SHA: `2c603797872dce6e98ec92b399cb8acd75cd6540`.
- L1 [Run 47484252437](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47484252437): **987/987 PASS, 0 failed, 0 skipped**. L2: `NOT_REQUIRED` by impact analysis. L3/L4: `SKIPPED`, not PASS.
- Cloudflare read-only diagnosis [Run 47483775590](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47483775590) continues to establish that the diagnostic token can read all seven inspected APIs (HTTP 200). It does not establish configured egress: Worker has no EGRESS VPC binding and the inspected Gateway/network/route/service inventories are empty.
- This closes a local outbound-adapter method/body/credential-header bypass class only. It does not resolve connection-time DNS rebinding, create or prove Gateway/VPC enforcement, or close isolated Worker runtime L3. Screenshot execution remains fail-closed.

**Workbench hard-constraint item 3 remains OPEN.** No deployment, Cloudflare mutation, dependency/browser installation or production operation occurred. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 13:34 +08 — latest EGRESS boundary regression evidence

- The shared EGRESS adapter's final local guard now enforces URL target validation, GET-only semantics, no request body, and rejection of caller-supplied authorization/cookie/API-key headers before the VPC binding is invoked. Manual redirects remain mandatory; no global fetch fallback exists.
- EGRESS-012 covers unsafe schemes/hosts/credentials, POST/body, Authorization and Cookie headers; rejected requests must cause zero EGRESS calls.
- Exact tested code/test SHA: `2c603797872dce6e98ec92b399cb8acd75cd6540`.
- L1 [Run 47484252437](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47484252437): **987/987 PASS, 0 failed, 0 skipped**. L2: NOT_REQUIRED. L3/L4: SKIPPED, not PASS.
- Commits after the tested SHA are documentation-only; confirm with the branch compare before reusing this evidence.
- Cloudflare read-only diagnosis [Run 47483775590](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47483775590) confirms seven API reads return HTTP 200, but also confirms no Worker EGRESS binding and empty Gateway/network/route/service inventories. Read permission is not egress configuration or runtime enforcement.

**Item 3 remains OPEN.** Remaining proof gates are connection-time DNS rebinding prevention and Gateway/VPC egress enforcement, independent screenshot-provider fetch assurance, and real isolated Worker runtime bypass evidence. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration; no deployment or Cloudflare mutation occurred.


## 2026-12-05 13:36 +08 — standard-port restriction on arbitrary URL reads

- Tightened the shared `rpEgressFetch` boundary to reject explicit non-standard ports. Public URL reads now use only the protocol's default HTTP/HTTPS port; custom service ports such as 8080/8443 are denied before the EGRESS binding.
- EGRESS-012 now covers HTTP/HTTPS custom-port attempts in addition to unsafe schemes/hosts, URL credentials, POST/body, Authorization and Cookie headers. All denied cases assert zero EGRESS calls.
- Exact code/test SHA: `3f1e4051b782b2ac1a983ce18e15425fc4ded7f4`.
- L1 [Run 47484568360](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47484568360): **987/987 PASS, 0 failed, 0 skipped**. L2: NOT_REQUIRED. L3/L4: SKIPPED, not PASS.
- This is local outbound-adapter hardening only. It does not prove connection-time DNS pinning or Cloudflare Gateway/VPC policy enforcement. The latest read-only Cloudflare diagnosis still shows no EGRESS VPC binding and empty inspected network/service inventories.

**Item 3 remains OPEN.** PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration. No Cloudflare resource mutation, Worker deployment, Preview, dependency/browser installation or production operation occurred.


## 2026-12-05 13:38 +08 — PR #399 exact L1/L2 evidence classification correction

- Latest tested code/test SHA: `3f1e4051b782b2ac1a983ce18e15425fc4ded7f4`; [Run 47484568360](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47484568360) completed **987/987 PASS, 0 failed, 0 skipped**.
- This was a controlled `workflow_dispatch` run, not a PR-event run. The job log explicitly records `fallbackReason=invalid-or-missing-base-sha`; no PR base SHA or `github.event.before` was supplied. The planner therefore selected all 55 Node test files as the complete L1 fallback and produced `L2_FILES=[]`.
- Correct classification: the full 987-test Node suite passed; L2 was **not separately selected or executed** because this manual dispatch lacked a base SHA. Do not describe L2 as `NOT_REQUIRED by impact analysis`. The fallback still ran the complete Node suite, so no Node tests were omitted.
- L3/L4 were SKIPPED, not PASS. No Build, Preview, Worker deployment, production operation or Cloudflare resource mutation occurred.
- This note supersedes earlier PR #399 entries that inaccurately described this run's L2 status as NOT_REQUIRED by impact analysis. For separate L1/L2 evidence, a PR-event run with a valid base SHA is required.


## 2026-12-05 13:42 +08 — latest PR-event validation on synchronized PR #399 head

- Current PR head tested by PR event: `14cf1f7117d4f3535b84ed6f395858fc2460183c`; PR base is current main `3cd5adc96314b7090d05c47539213338ee278361`. The remediation branch is now 0 commits behind main.
- PR [Run 47484980527](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47484980527) completed successfully: L1 full-suite fallback **987/987 PASS**; L2 not separately selected/executed; L3 GitHub branch/PR lifecycle and Workbench merge transaction E2E **PASS**; L4 **SKIPPED** because no UI/device paths changed.
- The L1 planner explicitly records `fallbackReason=unmapped-change:.github/copilot-instructions.md`, selects all 55 Node test files as L1, and leaves L2 empty. This is a conservative full-suite fallback, not an impact-based L2 NOT_REQUIRED result. All Node tests ran; no Node tests were omitted.
- L3 job log confirms disposable GitHub branch/PR lifecycle E2E passed and the Workbench merge transaction created a temporary target merge commit, verified history/two parents/merged file, tested non-fast-forward CAS rejection, cleaned all disposable refs, and verified the production `main` SHA remained unchanged.
- The tested code/test content is unchanged from `3f1e4051b782b2ac1a983ce18e15425fc4ded7f4`; comparison from that code/test SHA to the current PR head contains documentation-only changes.
- This L3 result is GitHub lifecycle/Worker merge API evidence only. It is not Cloudflare isolated Worker runtime, DNS rebinding or Gateway/VPC egress evidence. L4 is not PASS.

**Workbench hard-constraint item 3 remains OPEN.** PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration. No production merge/deploy or Cloudflare resource mutation occurred.


## 2026-12-05 13:46 +08 — corrected layered planner and exact PR-event PASS

- Planner fix: Markdown files are ignored when mixed with runtime changes so they do not force a full-suite fallback; docs-only changes still fall back to the complete Node suite. `wrangler.toml` changes select L1/L2 and L3, but do not trigger the unrelated Pages/iPhone/iPad device matrix; Playwright/browser configuration still selects L4.
- Regression tests cover mixed Markdown + `worker.js` retaining separate L1/L2, docs-only full-suite fallback, and Wrangler Worker config not selecting L4.
- First validation attempt [Run 47485204747] failed for two diagnosed reasons: the new planner test fixture asserted against test names not present in its local `allTests` fixture, and the old planner treated `wrangler.toml` as an L4 trigger, causing prepared-tooling restore to fail before any Preview/browser action. Fixed the fixture to use declared test files and narrowed L4 to Playwright/browser config. The stale follow-up run 47485313984 still used the pre-fix test SHA and is superseded.
- Corrected PR-event [Run 47485360631](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47485360631) on code/test SHA `4e71e5fd8f228a36021a0e20d65e5e17af7ab4f7`: **L1 866/866 PASS; L2 124/124 PASS; L3 GitHub branch/PR lifecycle and Workbench merge transaction E2E PASS; L4 SKIPPED by scope**. Total Node tests: 990. No failure or skip within L1/L2.
- L3 disposable GitHub API evidence confirms branch/PR lifecycle, Worker merge helper two-parent history and merged-file behavior, non-fast-forward CAS rejection, disposable ref cleanup, and unchanged main SHA. This is not Cloudflare isolated Worker runtime or DNS egress evidence.
- Current PR head `4c4901ae12a3d3cedc118771e55d60be94693453` differs from tested code/test SHA only by the documentation update to this strategy file; no source or test files changed after the tested SHA. PR base remains current main `3cd5adc96314b7090d05c47539213338ee278361`; branch is 0 commits behind main.

**Workbench hard-constraint item 3 remains OPEN.** This closes the local L1/L2 and GitHub lifecycle validation for the current source changes, not the Cloudflare DNS/Gateway/VPC or isolated Worker runtime proof gates. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration; no Pages Preview, Worker deployment, production merge or Cloudflare resource mutation occurred.


## 2026-12-05 14:02 +08 — selected Feishu chat resource boundary verified

- Latest source/test SHA: `9352a5c33ad83aea41df44df4421c1184bf78208`; latest PR-event [Run 47486680451](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47486680451): **L1 872/872 PASS; L2 124/124 PASS; L3 GitHub branch/PR lifecycle + Workbench merge transaction E2E PASS; L4 SKIPPED by scope**. Total Node tests: 996 passed, 0 failed, 0 skipped across L1/L2.
- PR head `568cba3f2c9827d6ff2c6608d11da02080ecbaa9` differs from tested source/test SHA only by this documentation update; no source or test files changed after the tested SHA. PR base is current main `3cd5adc96314b7090d05c47539213338ee278361`; branch is 0 commits behind main.
- Fixed group-member identifier validation: arbitrary email/malformed/short strings now fail at the policy layer; valid Feishu open_id characters/length are aligned across the dangerous-operation matcher, policy check and executor normalizer. FSP-035 covers the boundary.
- Fixed chat-target binding: `find_chat` returns typed chat candidates; exact unique user-named matches are selected, ambiguous candidates are persisted as `selected:false`, and only a user reply naming a candidate chat_id promotes it to `selected:true`. Shared `workbenchPolicyDecision` rejects unselected claims.
- `search_messages` now reads only the bound current chat or a selected `feishu_chat/chat_id`; name-only chat arguments are rejected. `add_to_group` requires a selected chat_id and selected member open_ids; its confirmation includes the exact chat_id and its executor does not re-resolve a group name after confirmation.
- FSP-036..039 and TOOL-SCHEMA-006 cover name-only denial, current-chat binding, missing/mismatched/unselected resource claims, ambiguous candidates, explicit user chat_id promotion and executor target binding. No Feishu API calls or group/member state changes were performed.
- The immediately preceding failed L1 run `47486437615` was caused by stale tests still asserting the removed name-only chat alias, old resource claim shapes, and one incorrect expected shared-policy reason. Those assertions were updated to the new selected-chat contract; the corrected Run 47486680451 is the PASS evidence. L2 and L3 were successful in the failed run as well, but only the corrected run is the accepted full result.
- This closes additional local service-side resource binding gaps; it does not establish Cloudflare DNS pinning, Gateway/VPC egress enforcement or isolated Worker runtime behavior.

**Workbench hard-constraint item 3 remains OPEN.** PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration. No production merge/deploy, Pages Preview, Feishu mutation or Cloudflare resource mutation occurred.

## 2026-12-05 14:23 +08 — FSP-056 hyphenated open_id regression and exact-head validation

- The current Worker implementation uses the same Feishu open_id contract across the dangerous-operation matcher, policy gate and member parser: `ou_[A-Za-z0-9_-]{6,128}`. Added FSP-056 in `tests/workbench-tool-scope-policy.test.cjs` to execute the actual extracted Worker identity/member helpers and policy evaluator: hyphen/underscore IDs are accepted only with a typed selected directory claim; `selected:false`, email, arbitrary text and short IDs are denied.
- Two initial attempts failed only in the new test's source-extraction delimiters. Full L1 logs for Runs 47488464580 and 47488539621 identified the exact bad newline escape. The fixture was corrected; no production logic was weakened, no assertion was removed, and no test was skipped.
- Exact current branch commit/test SHA: `7d8715403c712c62a4aef6138c24e2c7cddecfef`. PR-event Run [47488595264](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47488595264): **L1 874/874 PASS; L2 124/124 PASS; L3 PASS** (disposable GitHub branch/PR lifecycle and Worker merge transaction/CAS E2E); **L4 SKIPPED by scope**. FSP-056 passed as L1 test 868. No failures or skips within L1/L2.
- L3 verified disposable branch/PR cleanup, two-parent Worker merge history, merged file, non-fast-forward CAS rejection, and unchanged main SHA. This is GitHub API/merge-helper evidence, not Cloudflare isolated Worker runtime evidence.
- No Build, dependency/browser installation, Pages Preview, Worker deployment, production operation or Cloudflare resource mutation occurred. Installation-freeze status remained active.

**Workbench hard-constraint item 3 remains OPEN.** Connection-time DNS rebinding/Gateway egress enforcement, independent Microlink/thum.io provider-side fetch assurance, and real isolated Cloudflare Worker runtime bypass evidence remain unproven. `wrangler.toml` still intentionally has no EGRESS binding. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.

## 2026-12-05 14:31 +08 — tuple-array HeadersInit credential bypass fixed and verified

- Review of the shared `rpEgressFetch` boundary found that arrays also expose `forEach()`; checking for a Headers-like `forEach` before `Array.isArray` treated tuple-array `HeadersInit` as a Headers object and enumerated numeric indexes rather than header names. That could miss credential headers supplied as `[['Authorization', ...]]`.
- Fixed the shared adapter to inspect tuple arrays first, validate every [name, value] pair, and reject malformed header entries; actual Headers objects and plain records retain their supported handling. Added EGRESS-013 for Authorization, Proxy-Authorization, Cookie, Cookie2, X-API-Key and X-Auth-Token tuple headers. Every denied request asserts zero EGRESS calls; a safe Accept tuple remains allowed.
- First exact-head Run 47489070389 failed L1 with `Missing expected rejection`. The complete log identified the array-`forEach` branch ordering as the cause. Reordered the branches; no test was removed or skipped.
- Exact source/test SHA: `0a239635406ae94c66b3120e930297d693e8c427`. Corrected PR-event Run [47489170320](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47489170320): **L1 875/875 PASS; L2 124/124 PASS; L3 PASS** (disposable GitHub branch/PR lifecycle and Worker merge transaction/CAS E2E); **L4 SKIPPED by scope**. EGRESS-013 passed as L1 test 336. No failures or skips within L1/L2.
- L3 verified disposable PR/branch cleanup, Worker merge history and two-parent commit, merged file, non-fast-forward CAS rejection, and unchanged main SHA. It is GitHub API/merge-helper evidence, not isolated Cloudflare Worker runtime proof.
- The 14:23 Feishu record's `7d871...` SHA is superseded as the latest source/test SHA by this EGRESS change. No Build, dependency/browser installation, Pages Preview, Worker deployment, production operation or Cloudflare resource mutation occurred; installation freeze remains active.

**Workbench hard-constraint item 3 remains OPEN.** Connection-time DNS rebinding/Gateway egress enforcement, independent Microlink/thum.io provider-side fetch assurance, and real isolated Cloudflare Worker runtime bypass evidence remain unproven. `wrangler.toml` still intentionally has no EGRESS binding. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.

## 2026-12-05 14:49 +08 — EGRESS response streaming memory bound fixed and verified

- Found a concrete response-memory exhaustion gap: both `readPage` and Code Mode `codeSearchReadSource` previously called `response.text()` (buffering the entire untrusted response) and only then sliced the resulting string to 1.5 MB. The post-buffer slice did not bound memory consumed by an oversized remote response.
- Added shared `rpReadLimitedText(response, 1_500_000)`: validates declared Content-Length when present, consumes the response as a byte stream, counts actual bytes independently of headers, cancels the reader immediately on overflow, and decodes incrementally with `TextDecoder`. Both user URL reads and Search Pool evidence reads now use this helper. No global fetch fallback was introduced.
- Added EGRESS-014 for an oversized chunk crossing the byte limit, immediate reader cancellation, and an oversized declared Content-Length. Updated EGRESS-004 and SEARCH-CODE-01 fixtures to exercise real ReadableStream bodies; TSP-028 retains its redirect-focused stub with the new reader dependency supplied.
- First validation Run 47490559398 failed L1. Full log identified two test-fixture incompatibilities, not a production defect: SEARCH-CODE-01 still returned a legacy `text()` mock, and TSP-028's isolated sandbox lacked the new reader/query helper. Updated those fixtures without weakening assertions. The new EGRESS-014 itself passed in the first run.
- Exact tested PR head/source+test SHA: `2262fd0c95b2bbd6c9c7a070a883701203babfaf`. PR-event Run [47490688675](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47490688675): **L1 876/876 PASS; L2 124/124 PASS; L3 PASS; L4 SKIPPED by scope**. L1/L2 total 1,000 passed, 0 failed, 0 skipped. EGRESS-014 passed as L1 test 337; SEARCH-CODE-01 and TSP-028 also passed on this exact head.
- L3 verified disposable PR/branch create-close-delete, full Worker merge helper/two-parent history/merged file, non-fast-forward CAS rejection, preservation of the competing base commit, cleanup of disposable refs, and unchanged main SHA. This is GitHub API/merge-helper evidence, not Cloudflare isolated Worker runtime proof.
- No Build/deploy workflow, dependency/browser installation, Pages Preview, production operation or Cloudflare resource mutation occurred; installation freeze remains active.

**Workbench hard-constraint item 3 remains OPEN.** Connection-time DNS rebinding prevention and actual Gateway/VPC egress enforcement, independent Microlink/thum.io provider-side fetch assurance, and real isolated Cloudflare Worker runtime bypass evidence remain unproven. Screenshot execution remains fail-closed. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.

## 2026-12-05 14:53 +08 — third-party screenshot fetch risk removed by permanent fail-closed path

- Re-audited the screenshot connector route and the full `worker.js`: the only remaining Microlink/thum.io strings are the historical header comment; the executable route authenticates the caller and returns HTTP 503 `SCREENSHOT_EGRESS_UNVERIFIED` before any provider call. It does not forward the submitted target URL and contains no `fetch()` call.
- This closes the current-release third-party provider SSRF boundary by non-use, not by claiming Microlink/thum.io themselves are safe. Runtime route tests `SCREENSHOT-EGRESS-001/002` prove authenticated requests fail closed and unauthenticated requests return 401, both with zero outbound fetches. `TSP-029` and `EGRESS-001` independently preserve the no-provider-call contract. These tests passed within exact code/test SHA `2262fd0c95b2bbd6c9c7a070a883701203babfaf`, Run 47490688675 (L1 876/876).
- Provider-side DNS assurance is therefore **not applicable while screenshot provider execution remains disabled**. Any future attempt to re-enable a provider must reopen this gate and prove provider-side DNS/IP pinning and redirect isolation before release.

**Remaining Workbench item-3 proof gates:**
1. Connection-time DNS rebinding prevention and actual Gateway/VPC egress enforcement.
2. Real isolated Cloudflare Worker runtime bypass evidence (not GitHub lifecycle/merge API simulation).

The item remains OPEN. Keep screenshot execution fail-closed until its proof gates pass; provider fallbacks, broad VPC egress, production release and real Cloudflare resource changes each require separate technical review and authorization.

## 2026-12-05 15:12 +08 — explicit resource-selection default-deny migration verified

- Found and fixed a real fail-open path in shared FS_TOOLS/Workbench policy: resource claims were accepted whenever `selected !== false`, and `fsResourceRemember` treated a missing selection flag as selected. Thus legacy/malformed records and server search/list candidates could silently become authorized.
- Shared `workbenchPolicyDecision` now requires `selected === true`. Workbench's own task/path/history/branch claims explicitly mark their server-derived claims selected. FS resource persistence defaults missing flags to false; calendar, table, Drive, Wiki, minute and personal-drive search/list outputs are explicitly unselected candidates. Successful create/add/upload/read results and exact unique directory selections carry explicit selected markers.
- Added `fsResourceUserSelected`: a candidate may be promoted for the current tool call only when the current user message contains its exact opaque token with token boundaries, or an exact unique candidate name. Duplicate names remain denied. Feishu chat/person paths retain their explicit exact-ID selection flow; group member/chat executors independently require `selected === true`.
- Added a versioned KV migration: old v1 records are invalidated because they were written under default-allow semantics; v2 records are accepted only with valid, non-expired, non-future timestamps. Missing flags in v2 normalize to false. Explicit selected records remain selected across ordinary candidate refreshes. This prevents historical KV entries from carrying the old implicit grants forward.
- Regression coverage: TOOL-POLICY-010 now proves missing `selected` is denied; FSP-057 covers v1 invalidation, malformed/future timestamps, v2 default-deny, exact unique user selection, duplicate-name denial and token-prefix collision; FSP-058 ensures all search/list sources remain unselected candidates. Existing FSP-035..058 and full tool-policy suites pass.
- Exact tested source/test SHA: `77e88be225cac1bad18a462ef6f33a3ece744895`. PR-event Run [47492660577](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47492660577): **L1 878/878 PASS; L2 124/124 PASS; L3 PASS; L4 SKIPPED by scope**. L1/L2 total 1,002 passed, 0 failed, 0 skipped.
- L3 verified disposable PR/branch lifecycle, full Worker merge helper/two-parent history/merged file, non-fast-forward CAS rejection, preservation of the competing base commit, disposable-ref cleanup and unchanged main SHA. This remains GitHub API/merge-helper evidence, not isolated Cloudflare Worker runtime proof.
- No Build/deploy workflow, dependency/browser installation, Pages Preview, production operation or Cloudflare resource mutation occurred; installation freeze remains active.

**Workbench hard-constraint item 3 remains OPEN.** Current-release screenshot provider risk is closed by non-use (fail-closed route, no third-party URL forwarding). Remaining proof gates are connection-time DNS rebinding/Gateway-VPC egress enforcement and real isolated Cloudflare Worker runtime bypass evidence. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 — EGRESS-015: non-global Cloudflare route classification

- Read-only Cloudflare egress diagnostics previously classified route CIDRs using `is_private / is_reserved / is_loopback / is_link_local`. Python's `ipaddress` treats shared address space such as `100.64.0.0/10` as neither private nor reserved, so the report could label a non-globally-routable route as safe.
- Changed the diagnostic to use `not ipaddress.ip_network(network, strict=False).is_global`, reporting the broader `non_global` property. This covers shared, private, loopback, link-local, reserved and other non-global ranges; it does not assert that any Cloudflare policy is configured or effective.
- Added EGRESS-015 to lock the diagnostic's global-routability classification. Python spot checks confirmed `100.64.0.0/10`, RFC1918 and ULA are non-global while public IPv4/IPv6 examples are global.
- Exact PR head/source+test SHA: `e567e1c542ddb3f5b108e8d691ee56b0d571c145`. PR-event Run [47520951760](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47520951760): **L1 879/879 PASS; L2 124/124 PASS; L3 PASS; L4 SKIPPED by scope**. Total L1/L2: 1,003 passed, 0 failed, 0 skipped. EGRESS-015 passed as L1 test 741.
- L3 verified disposable GitHub branch/PR lifecycle, full Worker merge helper/two-parent history/merged file, non-fast-forward CAS rejection, preservation of the competing base commit, disposable ref cleanup and unchanged main SHA. This remains GitHub API/merge-helper evidence, not Cloudflare isolated Worker runtime or Gateway/VPC egress evidence.
- The diagnostic workflow itself has **not** been dispatched in this run; no Cloudflare API read result is claimed. No Build/deploy workflow, Worker deployment, Pages Preview, production operation or Cloudflare resource mutation occurred.

**Workbench hard-constraint item 3 remains OPEN.** Remaining proof gates are account-side Gateway/VPC configuration and connection-time DNS/egress enforcement evidence, plus real isolated Cloudflare Worker runtime bypass verification. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 — Cloudflare egress account read-only inspection

- Used the repository's existing PR #77 controlled dispatch Relay (not a direct/unavailable Connector workflow-dispatch action). The completed diagnostic is [Run 47483775590](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47483775590), event `workflow_dispatch`, workflow `verify-cloudflare-build-incident.yml`, diagnostic mode `egress`, target branch `audit/tool-policy-task-scope-20261203`, workflow SHA `89c700c288ba9cbfda0b41bb18dd7a3b6bcc31f4`.
- All seven Cloudflare read surfaces returned HTTP 200 with `success=true`: Worker Settings, Gateway account, Gateway configuration, Gateway rules, Virtual Networks, private routes, and VPC Services. No read-permission failure was observed.
- Actual account result: Worker Settings reported `WORKER_VPC_BINDINGS=[]` and `WORKER_EGRESS_BINDING_PRESENT=False`; Gateway rules, Virtual Networks, routes and VPC Services all returned empty lists. Gateway configuration fields for DNS TTL/TLS decrypt/activity/protocol detection were absent or unknown in the returned shape. No account-side VPC/Gateway egress policy can therefore be evidenced as configured.
- The workflow was GET-only. Logs contained no token or account ID, and explicitly recorded no Worker deployment or Cloudflare resource mutation. This is a read-only configuration inventory, not a DNS rebinding attack test or proof of runtime packet behavior.
- EGRESS-015 subsequently corrected CIDR classification to use `ipaddress.ip_network(...).is_global`, because the earlier private/reserved-only test could miss shared address space. The latest code/test validation is Run 47520951760 on `e567e1c542ddb3f5b108e8d691ee56b0d571c145`: L1 879/879, L2 124/124 and L3 PASS; L4 skipped by scope. The remote inventory run predates this diagnostic-only classification refinement and found no routes to classify.

**Workbench hard-constraint item 3 remains OPEN.** Cloudflare read permissions are verified; account-side isolated VPC/Gateway DNS policy and Worker EGRESS binding are absent. Cloudflare resource creation or modification requires explicit write authorization. Keep EGRESS fail-closed and PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 12:45 +08 — EGRESS-015 exact-head Cloudflare read-only recheck

- Dispatched through the existing controlled Relay: PR #77 comment [7438195066](https://github.com/tianxin1300/openmanus-gateway/pull/77#issuecomment-7438195066); Relay Run [47521363704](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47521363704) completed successfully and logged GitHub API HTTP 204.
- Target diagnostic Run [47521371596](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47521371596) completed successfully, event `workflow_dispatch`, exact branch head SHA `58c969e6dca254c5e21f2f57e906d709d1325243`.
- All seven read surfaces again returned HTTP 200 with `success=true`. Worker VPC bindings and EGRESS binding remained absent; Gateway rules, Virtual Networks, private routes and VPC Services remained empty. The EGRESS-015 `is_global` classifier executed on the exact latest workflow revision; there were no route CIDRs to classify.
- This reconfirms the account-side egress configuration is absent rather than unreadable. The workflow remained GET-only; no Cloudflare resource, Worker, Pages deployment or production state was changed.

**Status unchanged:** Workbench hard-constraint item 3 remains OPEN pending an authorized isolated VPC/Gateway DNS policy and EGRESS binding, plus real isolated Worker runtime bypass verification. EGRESS remains fail-closed; PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 12:54 +08 — EGRESS-016 NAT64 local-use hardening

- **Code commit:** `0c9c703950e59323f400155cd426ddecd1b3ba31`; shared URL egress guard `rpPrivate()` now rejects the IPv6 NAT64 local-use prefix `64:ff9b:1::/48` before calling the EGRESS binding.
- **Test/head commit:** `58df0ec4986a9d6862a523d9033f29acfec9979f`; EGRESS-016 covers `64:ff9b:1::/48`, IPv4 `192.0.0.170/31` (already covered by the existing `192.0.0.0/24` rejection), and ordinary public-address controls. An initial test-fixture error was traced from the L1 log and corrected; no production assertion was weakened.
- **Exact-head Actions Run:** [47521997796](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47521997796) on `58df0ec4986a9d6862a523d9033f29acfec9979f`: L1 **880/880 PASS**, L2 **124/124 PASS**, L3 GitHub lifecycle/Workbench merge transaction **PASS**, L4 **SKIPPED by change scope**. L1/L2 total: **1,004 passed, 0 failed, 0 skipped**.
- This is local URL-classification hardening only. It does **not** prove connection-time DNS pinning, Gateway DNS policy, VPC egress enforcement or isolated Cloudflare Worker runtime bypass resistance. Latest read-only inventory still found no EGRESS binding / isolated VPC / Gateway rules / routes / VPC Services.
- **Workbench hard-constraint item 3 remains OPEN.** Keep EGRESS fail-closed; PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration. No Cloudflare resource mutation, Worker deployment, production deployment or main merge occurred.


## 2026-12-05 12:57 +08 — EGRESS-017 actual Worker route fail-closed regression

- Added EGRESS-017 in `tests/third-party-egress-boundary.test.cjs`: imports the actual Worker module and exercises `worker.fetch()` for `POST /api/fetch`. It proves unauthenticated requests return 401; authenticated arbitrary-URL reads without the EGRESS binding return an explicit failed-read result; and no global `fetch` fallback is invoked.
- **Exact tested commit:** `62d8dbb2966c92e7dac16e2cdcef0d0708a209b4` (Worker implementation remains at `0c9c703950e59323f400155cd426ddecd1b3ba31`; this commit adds the actual-route regression test).
- **Exact-head Actions Run:** [47522356606](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47522356606): L1 **881/881 PASS**, L2 **124/124 PASS**, L3 GitHub lifecycle / Workbench merge transaction **PASS**, L4 **SKIPPED by scope**. L1/L2 total: **1,005 passed, 0 failed, 0 skipped**.
- This proves the actual Worker route's authentication and missing-binding fail-closed behavior in the test runtime. It does not prove connection-time DNS rebinding prevention or actual Cloudflare Gateway/VPC enforcement.
- **Workbench hard-constraint item 3 remains OPEN.** No Cloudflare resource mutation, Worker/Pages deployment, main merge or production deployment occurred; PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 continued item-3 security remediation — exact tested SHA 74cd2c549ced8b3eded0bdfc5e68f9d39e01d7c8

### Code-level defects found and corrected
- **FSP-059 — approval target re-authorization:** a destructive confirmation previously re-ran the policy check against the model's fresh tool-call arguments while executing the persisted approval arguments. The executor now validates the persisted approval digest first, then re-authorizes the exact persisted payload before any side effect. Regression simulates the approved resource claim disappearing while another resource remains selected; execution is denied.
- **FSP-060 — empty resource selectors:** typed-schema `anyOf` now requires a non-empty selector, preventing empty `file_token` / `token` / ID fields from satisfying presence-only validation.
- **FSP-061 — table scope expansion:** a table named `All Tasks` previously matched the broad `/^all/i` shortcut and could expand a write/clear request to every configured table. Global selection now requires exact `all` / `all_N` or explicit all-table wording; table-name selection remains scoped to the named table.
- **TSP-042 — sensitive repository paths:** Workbench path protection now blocks common secret-bearing files and credential stores, including `secrets.json`, credential/token/API-key files, service-account/client-secret files, `.aws/`, `.ssh/`, `.docker/`, `.kube/`, `.npmrc`, `.pypirc`, `.netrc`, and `kubeconfig`, while retaining ordinary source/document paths.
- **EGRESS-016 — NAT64:** the RFC 6052 well-known `64:ff9b::/96` prefix is decoded and its embedded IPv4 target is checked against the IPv4 special-use policy; the local-use `64:ff9b:1::/48` and embedded private/link-local targets are denied while public NAT64 targets remain eligible.
- **EGRESS-005 — DNS names:** single-label hostnames and special-use suffixes (`.local`, `.internal`, `.test`, `.invalid`, `.example`, `.onion`, `.svc`, `.cluster`, `.alt`, `.arpa`, `.home.arpa`) are rejected. IPv6 literals remain handled by the IPv6 classifier.
- **EGRESS-018 — actual Worker route with EGRESS present:** exercises authenticated `POST /api/fetch` through `Worker.fetch()` with a mocked EGRESS binding, verifies public content uses only EGRESS, and verifies a redirect to loopback is rejected before a second request. Global-fetch fallback remains unused. EGRESS-017 separately covers missing-binding fail-closed behavior and authentication.

### Exact validation evidence
- **Source/test SHA:** `74cd2c549ced8b3eded0bdfc5e68f9d39e01d7c8`.
- **Actions Run:** [47524599790](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47524599790) on that exact SHA — L1 **886/886 PASS**, L2 **124/124 PASS**, L3 GitHub lifecycle and Workbench merge transaction **PASS**, L4 **SKIPPED by change scope**. L1+L2: **1,010 passed, 0 failed, 0 skipped**.
- A preceding test run exposed fixture/source-assembly errors and a regex escaping error during this remediation; those roots were corrected, and only the exact-head successful run above is the current evidence.

### Remaining hard gate — item 3 stays OPEN
- Cloudflare read-only diagnostics still show no isolated VPC network, Gateway rules, private routes, VPC Services, or Worker EGRESS binding.
- Actual DNS-resolution/rebinding behavior under an isolated Cloudflare Worker + Gateway policy is still unverified. The EGRESS mock verifies route behavior and redirect revalidation, not account-side DNS enforcement.
- Keep EGRESS missing => deny. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration. No Cloudflare account resource mutation, Worker/Pages deployment, main merge, or production deployment occurred.

### 2026-12-05 — approval persistence fail-closed and exact-head verification

- Worker change: configured KV is now authoritative for destructive-tool approval records. A cached isolate-local approval cannot override a missing, expired, or unreadable KV record; KV read errors fail closed. A failed KV write cannot create an in-memory-only approval. A failed KV delete blocks confirmation execution, preventing a still-replayable approval from authorizing a side effect.
- Confirmation continues to execute the exact persisted arguments only, after validating principal/session/task/channel and the argument digest, then re-authorizes those same arguments against the current resource claims.
- Regression coverage: FSP-062 verifies KV/cache precedence, read failure, write failure and delete failure; FSP-063 verifies that a failed durable approval deletion prevents the destructive tool runner from being called. Existing FSP-021/022/023/059 fixtures were updated to assert explicit successful persistence/deletion results.
- Failure-log triage: Run 47527217840 L1/L2 initially had 2 failures in existing FSP-021 and FSP-059 because their test stubs returned undefined after the new explicit-success contract; FSP-062/063 themselves passed. The fixtures were corrected to return true for successful persistence/deletion. No production authorization assertion was weakened.
- Exact validated SHA: d2df0011036954900fecf284fe0bd588405ff9db.
- Actions Run 47527308718: L1 892/892 PASS, L2 124/124 PASS, L3 GitHub lifecycle and Workbench merge transaction PASS, L4 SKIPPED by scope. No Build, browser installation, Preview, Worker deployment, main merge, production deployment, or Cloudflare resource mutation.
- Prior failure triage for this validation window: Runs 47525788055, 47526668028, 47526764532 and 47526823051 exposed stale test harness dependencies/source boundaries around the shared provider transport, Tencent/Baidu/Shanghai bus/Coze helper moves. The final corrections make provider-rotation fixtures include the private-host predicate, align source boundaries to current Worker layout, and assert Coze uses the shared modelProviderFetch transport that enforces redirect:error. Final exact-head Run 47526959271 passed L1/L2 and L3 before the additional approval-persistence change; final Run 47527308718 validates the combined current head.
- WORKBENCH item 3 remains OPEN. This closes the local durable-approval persistence/replay gap only. Cloudflare account-side EGRESS VPC binding, Gateway DNS policy/private routes/VPC Services, connection-time DNS rebinding enforcement, and real isolated Cloudflare Worker runtime bypass evidence remain outstanding. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration.


## 2026-12-05 22:22 +08 — non-main workflow task-binding closure

- Audit found two legacy paths: an unbound non-main workflow ref could use owner-confirmed legacy authorization when KV was configured, and a persisted legacy branch record without task_id could be upgraded by synthesizing a task ID despite lacking immutable Manifest/checkpoint.
- Fixed: with configured KV, non-main workflow refs require an exact persisted branch/task authorization; legacy branch records without task_id are rejected and must be recreated through the normal task flow. Owner-confirmed main remains available. Missing KV in isolated development remains a distinct expected environment.
- Tests: TSP-064 (new unbound ref denied before synthetic task creation), TSP-065 (legacy record without task ID denied), TASK-WORKFLOW-04 (legacy branch without persisted task Manifest/checkpoint denied), and TSP-032 (expected no-KV development path) all pass.
- Exact code/test SHA: c2671168fa5b47e40e602026566ab7b886206b6e. Run 47530121513: L1 1018/1018 PASS; L2 not selected by impact analysis; L3/L4 skipped by scope. This is not full item-3 acceptance.
- Failure triage: Run 47529861916 initially failed TASK-WORKFLOW-04 and TSP-032; full logs were inspected and the compatibility boundary was corrected. Intermediate Run 47529990916 passed 1017/1017; final exact-head Run 47530121513 passed 1018/1018.
- Cloudflare diagnostic Run 47529689956: all seven read endpoints returned HTTP 200, but Worker EGRESS/VPC binding, Gateway DNS/egress rules, virtual networks, private routes and VPC Services inventories were empty. GET-only; no resource mutation.
- Item 3 remains OPEN pending complete L1/L2/L3/L4 and end-to-end tool-surface verification, plus account-side DNS/egress and real isolated Worker bypass evidence. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration; no production action occurred.


## 2026-12-05 22:26 +08 — final non-main workflow fail-closed regression

- Tightened the previous guard: non-main workflow refs require persisted task/branch authorization even when KV is absent. Missing KV remains an expected isolated-development environment, but it does not authorize an external workflow dispatch or permit a synthetic task ID to substitute for durable state. The explicit owner-confirmed main path remains separate.
- Extended TSP-017 at the real codeVerifyStart handler boundary: missing branch record and legacy branch record without task_id both return 403 before task-ID generation, lock acquisition, GitHub API calls, KV writes or run persistence. The valid task-bound path still proceeds. TSP-032/064/065 and TASK-WORKFLOW-04 cover the absent-KV, unbound-ref and legacy-record cases.
- Final exact code/test SHA: 647e8d054745823628a84ec400db4870fd26991a. Actions Run 47530504335: L1 1018/1018 PASS, 0 failed. L2 was not selected by impact analysis; L3 and L4 were skipped by scope. This is L1 evidence only.
- Failure history: Run 47529861916 failed 2/1017 due to over-broad compatibility handling in TASK-WORKFLOW-04 and TSP-032; full logs were inspected. The compatibility edge was corrected, then the legacy auto-upgrade was removed and no-KV non-main workflow dispatch was also made default-deny. Intermediate Runs 47529990916 (1017/1017) and 47530121513 (1018/1018) passed before the final no-KV and actual-handler regression additions. The final Run 47530504335 validates the exact final source/test SHA.
- Cloudflare GET-only inventory Run 47529689956 remains the current account evidence: all seven queried read endpoints HTTP 200, but no Worker EGRESS/VPC binding, Gateway DNS/egress rules, virtual networks, private routes or VPC Services. No Cloudflare resources were mutated.
- Workbench hard-constraint item 3 remains OPEN. L1 does not close L2/L3/L4, full execution-surface bypass coverage, account-side DNS/egress enforcement or real isolated Worker runtime bypass evidence. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration; mainline integration and production release were outside the scope of this run.


## 2026-12-07 — TSP-071 actual Worker route failure propagation

- Added `TSP-071` to `tests/workbench-worker-runtime-acl.test.cjs`. It calls the real `Worker.fetch()` endpoints for `/api/code/branch/save-file`, `/api/code/branch/reject-file` and `/api/code/branch/merge` while the persisted task record KV read throws. It asserts explicit 503 denial, no KV writes/deletes and no GitHub write/merge/dispatch side effects.
- The first exact-head attempt exposed two separate issues: the test fixture omitted the expected `CODE_CLAIMS` lock binding, and the shared `codeWorkbenchWithLock()` wrapper flattened a downstream task-store 503 into 409. The fixture now supplies the binding; the Worker wrapper preserves the downstream status and `checkpoint_failed` / `manifest_violation` flags rather than hardcoding 409. The next attempt showed the wrapper's correct generic failure message, so the assertion now accepts both the wrapper-level and operation-level task-store failure messages.
- **Latest candidate SHA:** `bf54ce2d34bbe72d79d24a115359ecd1b146efc9`.
- **Exact-head Run [47724298740](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47724298740):** L1 **1041/1041 PASS**, 0 failures, 0 skipped; L2 NOT_REQUIRED; L3 SKIPPED; L4 SKIPPED. Installation-freeze status was skipped for this manual workflow-dispatch run; no dependency installation was attempted.
- **L3 diagnostic attempt:** Run [47723746935](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47723746935) used temporary workflow-dispatch eligibility on intermediate SHA `d369f2925ce4fe6d9ae4881f6363dda520bdb12e`. L3 failed with HTTP 403 `Resource not accessible by integration` while attempting to create its disposable Git ref; it did not reach the Worker merge assertions. The temporary four-condition allowlist edit was restored exactly (workflow blob `e88306d429026c8cd2e00e75b07b5ee258d74ec9`, restore commit `64c95c75cdd9663ba54e224d5865cf9528b80155`). No disposable branch, PR, Cloudflare resource or main ref was created/changed.
- **Disposition:** this closes only the task-store error-status propagation slice. Workbench hard-constraint item 3 remains OPEN pending full real Worker route × identity × task/resource × failure/bypass coverage, L2/L3/L4 evidence and account-side DNS/egress/isolated runtime proof. PR #399 remains Draft pending the remaining proof gates; after those gates have current evidence, evaluate its exact diff for integration; mainline integration and production release were outside the scope of this run.


### Exact final candidate head after evidence-record updates

- Final PR #399 candidate head for this audit slice: `6c1667ec3c7ff0e3aeedfdb5bea67eeea3c4fd07`.
- Exact-head Run [47724609582](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47724609582) completed SUCCESS: L1 **1041/1041 PASS**, 0 failures, 0 skipped; L2 NOT_REQUIRED; L3 SKIPPED; L4 SKIPPED. This run includes the evidence-record updates and the Worker/test source unchanged from the preceding 1041/1041 pass.
- L3 remains separately blocked by the earlier workflow_dispatch GitHub API 403; do not treat it as PASS or as a code assertion failure.


---
