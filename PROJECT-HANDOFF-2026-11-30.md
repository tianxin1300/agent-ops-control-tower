# GitHub Connector 与受控 Workflow Relay（当前操作规则）

> 本节历史版本曾将 PR #77 评论描述为固定唯一入口；该描述已被当前 Relay YAML 和主支操作契约取代。当前唯一权威操作说明见 [GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md)（根目录文档引用路径按本文件位置解析）。

- 当前 Relay：`.github/workflows/controlled-workflow-dispatch-relay.yml`，main 中状态为 active。
- 当前主路径：直接触发 Relay 的 `workflow_dispatch`，workflow ref 通常为 `main`，inputs 为 `target_workflow`、`target_ref`、`target_inputs`；`target_inputs` 是 JSON 字符串。Relay 校验后再调用目标 workflow。
- PR #77 的 `issue_comment` 仍保留为 Legacy/fallback，仅限该 PR 的合格协作者评论，不是唯一入口或默认路径。
- 当前 ChatGPT 平台 `mcp__GitHub__...` 工具清单没有原生 workflow_dispatch 动作。仓库自建 MCP endpoint `https://my-github-mcp.tianxinyuan881.workers.dev/mcp` 是独立资产；历史 initialize/tools/list 与 get_file 读取曾成功，后续探测记录 HTTP 1010。其当前 schema、Server 源码、认证和 dispatch 能力仍未验证，不得猜测工具名或宣称可用。
- 仓库内 `.github/workflows/apply-v105.yml` 已有直接调用 Relay API 的代码证据。所有调度都必须检查 Relay Run/Job 日志中的校验结果和 HTTP 204，再核对目标 Run 的 event、ref 与完整 SHA。
- 生产部署及生产配置/资源变更仍须本次单独明确授权；Relay allowlist 不构成用户授权。不得读取或输出 `DISPATCH_TOKEN` 明文。

历史 Run/PR 记录仅证明当时的操作结果，不构成当前入口规则；跨对话执行一律以 main 上的 Relay YAML、当前会话工具 schema 和上述操作契约为准。

---

# PROJECT HANDOFF — 2026-11-30
## Cloudflare Actions 权限：**已授权**
> # **仓库已授权 GitHub Actions 使用 Cloudflare API Token 与 Account ID Secrets，且 Cloudflare 构建权限已授权。** 凭据位于 GitHub → Settings → Secrets and variables → Actions，由指定工作流按步骤注入；Token 明文不得进入源码或日志。工作流位置、用途和作用范围统一见 [CLOUDFLARE-ACTIONS-AUTHORIZATION.md](./CLOUDFLARE-ACTIONS-AUTHORIZATION.md)。


## 仓库与主线
- Repository: tianxin1300/openmanus-gateway
- Product: 聚合体（AI 驱动的多项目开发、管理、验证与交付工作台）
- Main code baseline verified in this handoff: bedc0f80504421f7316cd0594bd6a1cf92cc4971（随后 main ref 14cf55202387f433ab0e51397bd5debf76ce520f 为 diag-report 自动记录提交）
- Production deployment: 未执行。main 上代码提交触发的是 GitHub Actions 测试，不等于 Cloudflare 生产部署。

## 本轮实际整合
1. 将 task identity 与 workflow lineage 作为 main 的增量代码整合，而不是整体合并 #210/#175。
2. 任务 ID 使用 task- 前缀并做格式校验；聊天任务、编辑重试、pending、确认、临时分支、逐文件审核、提交历史、预览/丢弃审计、verify/deploy/both run index 与 durable task record 共享任务身份。
3. 共用 codeWorkflowContext 检查授权 repo、ref 与当前活动分支的 task_id；错配或 task_id 缺失时拒绝 task-bound workflow dispatch；旧分支可先补链。
4. Pages 与 Worker 并行任务的父/子 run 继承同一 task_id。
5. 修复 /api/code/both 路由丢失 repo/task_id 的参数截断；前端请求携带当前工作台 task ID。
6. 新增 GET /api/code/tasks，按认证用户、CODE_REPOS 授权项目和 task_id 隔离读取任务记录；查询时可刷新 Pages Preview 的运行元数据。
7. 保留生产安全边界：codeDeployStart 和 codeBothStart 仍只允许 ref === main。

## 来源 PR 的处理
- PR #175：当前 Open + Draft。Draft/冻结只描述 PR 流程状态，不排除其代码作为功能素材。main 已有 RUN-LIFECYCLE-01～22 的部分任务阶段/取消/刷新/持久化核心与对应测试标识；不能据此推断其全部 18 个改动文件均已覆盖。必须按当前 base/head 逐文件比较，提取 main 缺失且依赖完整的功能并验证。
- 历史记录：PR #210 当时处于 Draft；其 3 个改动文件对应的 task_id workflow binding/child lineage 已在 main，因此当时无需重复复制。Draft 状态不排除后续差异审计和独有成果回收。
- 历史记录：PR #32 当时为 closed + Draft；其 16 个文件已逐项对照，现有实现与测试已由当时 main 覆盖。其 16 个文件已逐项对照：501 个 Worker 函数名全部在 main；49 个 Workbench Node 测试、10 个 Playwright 场景均被 main 覆盖，main 分别扩展为 56 与 13 项。Cloudflare Runtime E2E workflow 保持 manual-only（commit 2b1aff9），这是为避免每个 PR 反复创建/清理 Cloudflare 资源的有意边界。\n- 冻结 PR 是功能素材，不是功能排除项；后续仍按功能差异逐个审计。

## 最新验证证据
- Actions test-project Run: 46490827960
- Tested code SHA: bedc0f80504421f7316cd0594bd6a1cf92cc4971
- Node TAP: 408 tests, 408 pass, 0 fail, 0 skipped
- Task lineage suites: `tests/task-id-lineage.test.cjs` 12/12; `tests/task-id-workflow-context.test.cjs` 11/11
- Build checks: success
- Pages Preview / Playwright iPhone 14 / iPhone 13 Pro / iPad 9th generation / GitHub lifecycle E2E / Workbench merge E2E: skipped on this main push. These are not passed.
- A prior intermediate run had 14 harness failures; these were traced to stale source markers, old task ID format assumptions and missing VM stubs. The harnesses were corrected without removing tests; the final run above is clean.

## 下一步
1. 继续扫描 #32 的完整差异，按功能单元与 main 对照；只提取 main 缺少且依赖完整的独有能力。
2. 继续检查 #111/#114/#210 的 task lineage 相关代码是否还有未覆盖边界，特别是 real Actions child run correlation and durable record refresh.
3. 对任务生命周期补真实 Cloudflare Worker Runtime E2E，验证 KV/DO 绑定、远端取消/刷新/重试；不得把 Node mocks 当真实线上验收。
4. 单独触发受控 Pages Preview 与 iPhone/iPad Playwright，核验 UI 和 task ID 贯通；使用独立 Pages Preview 与设备测试环境。
5. 每批代码后更新本文件、ACCEPTANCE.md、PROJECT-MEMORY.md，记录精确 commit/run 与 skipped 项。

## 当前限制
- 408/408 Node tests 只证明本地隔离模拟与源代码断言通过。
- 真实 Cloudflare Runtime、Pages Preview、移动端 Safari/WebKit、本地 iPad/iPhone 设备操作均尚未由本次 run 验证。
- 不要因为 main 测试通过而声称任务生命周期已完成生产级端到端验收。


## 2026-11-30 19:36 补记：Worker Preview task API 隔离验收

- main 当前整合已包含 #175/#210 的任务身份链；#175（HEAD `a2996734`）相对 main behind 107 / ahead 0，#210（HEAD `af065a30`）的 task lineage 核心差异已在 main，不整支合并、不改 Draft 状态。
- 从 #210 的独立 Worker Preview 测试素材提取出 main 尚缺的真实 API 隔离验收：显式限定 Preview `CODE_REPOS`，使用独立 KV fixture 测试任务 API 的 200/404/403/401。
- 已更新 `.github/workflows/deploy-worker-preview.yml` 并新增 `tests/deploy-worker-preview-task-api.test.cjs`。提交：`7f874f0a`、`32d98cde`、`3b050c73`。
- 最新验证 Run `46497023573` / SHA `3b050c730ee7e636211a3f416f828a7cfbaa38e5`：616/616 Node tests、0 skipped、Build success。
- Preview、Playwright、GitHub lifecycle E2E、Workbench merge E2E 在该 main push 上 skipped；Worker Preview 新增真实 API smoke test 尚未手动 dispatch；没有生产部署。
- 下一步：受控执行 Worker Preview create → 四种 task API 身份隔离检查 → Preview/KV delete → 删除后 HTTP/API 资源不存在验证；然后继续下一个未覆盖的 PR 功能素材。


## 2026-11-30 19:45 补记：110 项 Cloudflare Runtime 矩阵

- main 现在将真实 Runtime E2E task ID 与工作台 live matrix 对齐：Worker branch/create 返回自动生成 task ID；E2E helper 在同一活动分支的 duplicate create、merge、discard 请求中继承该 ID；运行脚本读取 task API，断言 committed stage/event。
- 新增 110 项真实场景矩阵：Online 30、Race 20、Recovery 15、Project 25、Security 20。场景经隔离 Worker HTTP、SQLite-backed DO、专用 KV 和 GitHub API 执行；Workflow 保持手动触发。
- 静态契约失败的 5 项已按真实脚本/工作流修正，没有删除 live cases。
- 最新验证 Run `46498528673` / SHA `f95ac6939e033280c3da1953dcd1acf985d7951a`：624/624 Node tests pass、0 skipped、Build success。
- Pages Preview、Playwright、GitHub lifecycle E2E、Workbench merge E2E skipped；110 项 Cloudflare Runtime 场景尚未手动执行。无生产部署。
- 下一步：手动运行隔离 Cloudflare Runtime workflow，验收 110 项逐项结果与资源清理，再继续其他 PR 独有功能审计。

## 2026-11-30 20:25 补记：真实 Cloudflare Runtime 110/110 通过

- 当前 main：`01b0f83084d8f0dc696e647b26478e0146433ade`。
- 最新 Node/Build：run `46504828410`，代码 SHA `c037910c6dcd2000ea9f704cc1e90fb9a9d7f21a`，664/664 tests pass，0 fail，0 skipped，Build success。该 push run 的 Pages Preview、Playwright、GitHub lifecycle E2E 和 Workbench merge E2E skipped。
- 真实 Cloudflare Runtime：run `46505108217` success，110/110 L4 live cases pass；真实 Worker HTTP、SQLite DO、KV、GitHub 临时分支创建/合并/清理均通过。
- Runtime 运行前后 main SHA 保持 `01b0f83084d8f0dc696e647b26478e0146433ade`；一次性合并提交 `0600f8f5621e7986d20811031a14f1a67ba82a60` 不在 main；临时 Worker、DO、KV 与本次 refs 清理成功。
- 修复了运行脚本漏传 `confirm_delete`/`task_id` 导致的 46 项级联失败，并将 `README.md` 测试样本替换为实际存在的 `package.json`。未放宽业务权限和 task_id 校验。
- 中间 Cloudflare retry `46504967709` 在创建 KV namespace 时收到 HTTP 404，未部署 Worker、未创建持久资源；后续 `46505108217` 成功。
- 从 PR #144 提取 workflow trigger contract test；PR #175 在该阶段为 Draft 且未修改。该流程状态不排除后续重新审计其独有差异。#148/#153/#157/#165/#167/#170 无 main 缺失的独有提交；#132 的 SearXNG UI 不移植，main 保持 Search Pool。
- 仍有一个历史取消运行留下的临时分支 `e2e-workbench-runtime-46208325955`（来源 run `46208325955`，无 PR 引用）；当前 connector 没有删除 ref 操作，需单独清理。当前运行没有留下新的 refs。
- 下一步：清理历史孤儿 ref；之后继续对有独有提交的 PR 做文件树/依赖审计。Pages Preview、移动端 Playwright 与实体设备验收仍未完成；这些验证完成后继续推进成果整合与发布评估。

### 文档同步说明
- 后续 docs-only commit `bfae4ce719cf02ef8f1302d3d79d22d9a24e7dd6` 是当前 main HEAD，仅更新三份项目记录；不改变 Runtime 验收代码。
- Runtime 验收代码 SHA 为 `01b0f83084d8f0dc696e647b26478e0146433ade`；Node/Build 验收代码 SHA 为 `c037910c6dcd2000ea9f704cc1e90fb9a9d7f21a`。


## 2026-12-01 校准补记：Draft / 冻结 PR 的功能整合规则

本补记明确：PR 的冻结状态只描述流程状态，不排除其独有代码、测试和文档成果被审计、回收与整合。

- 用户明确要求所有分支和 PR（包括 Draft、关闭、冻结项）都作为功能素材参与整体查重与整合。冻结状态不是功能排除条件；Draft 也不是拒绝审计的理由。
- 正确区分：不把未经核验的 PR 历史整包覆盖到 main；但必须逐文件审查其功能增量，main 已有则去重，main 缺失且依赖、安全边界、测试条件满足则提取进 main 并验证。
- main ref（本次读取）：`ea9f4f267e630bfde088df7a527c8076875c49a8`。当前 21 个 Open PR 全部为 Draft，清单与 PR #175 的精确状态见 ACCEPTANCE.md 第30节。
- PR #175 当前 head `a2996734d732ea1fb00b74645274ae0741444d7f`，base `code/permission-boundaries-20261129`，18 个改动文件均需参与素材审计。main 当前可见任务阶段、取消、刷新、持久化函数和 RUN-LIFECYCLE-01～22 测试标识，仅能证明部分核心已覆盖，不能据此宣布整支 PR 无独有价值。
- 本次只校准三份项目记录，没有提交功能代码，没有把 PR #175 解冻/合并，也没有生产部署。下一步继续对所有开放 PR 按 base/head SHA、changed files、patch、main 实际实现做功能级去重和提取。


## 2026-12-01 补记：PR #203 功能已在 main，按重复项关闭

- 对照 PR #203 的 5 个文件与当前 main：Worker 自动化令牌管理路由、omcron_ 专用认证限制、前端个人中心管理 UI 均已存在；`tests/automation-token.test.cjs` 与 main blob 完全相同；main 的测试脚本已覆盖全部 `tests/*.test.cjs`。
- PR #203 没有 main 缺失的独有功能；分支落后 main 776 commits，无独有功能；其项目记忆改动带有过期状态。已关闭 PR #203（未合并），功能继续保留在 main。
- 当前开放 PR 数量 20；其余所有 Draft/冻结 PR 继续参加素材审计。
- 文档提交 `6d56b68707926e2dc84cf893b17e7892234ccfa1` 的 test-project Run `46520220977`：664/664 Node pass、0 skipped，Build success；Preview/Playwright/GitHub lifecycle/Workbench E2E skipped。
- 无生产部署。


## 2026-12-01 重启分支最新进度（真实 Actions 证据）

- main 基线仍为 `8cc5c063f2955a1d74b5a24dc486deaed86c18fb`；工作分支 `restart/phase2-roadmap-20261201` 当前包含阶段章程、十项硬约束审计，以及 E2E task_id 契约修复。
- 14 项顺序中的第 1 项项目全景、第 2 项自动调试、第 3 项聊天到项目 Agent 交接，已由真实隔离 Worker E2E run `46544682773` 验证通过；Node/Build run `46521259563` 为 664/664 pass、0 fail。
- 第 4 项仅后端文件读写/验证/清理通过，移动端 UI 与 iPhone/iPad Playwright 仍待验收。
- E2E 期间发现测试脚本漏传 task_id，已修测试脚本而非放宽 Worker 任务身份校验。隔离 Worker、DO、临时分支清理成功；main 未变，无生产部署。
- 下一步：按顺序盘点第 4 项现有 UI/文件树/编辑器与 Playwright 测试，确认差异后再实施最小补充。


## 2026-12-01 第 4–5 项交接

- 第 4 项：main 现有编辑器没有必要重写。PR #150 的 run `46260367607` 曾通过 296/296 Node tests、Build 和四配置 Playwright 44/44；main 当前 run `46541665667` 的 Chromium iPhone 14 编辑器用例通过，失败项是第 5 项偏好 UI 用例。真实 Worker run `46544682773` 的编辑/保存/回读/验证/丢弃后端链路通过。实体 iPhone/iPad 验收仍未完成。
- 第 5 项：偏好 API/隔离/脱敏/提示注入的 `P2-PREF-001～009` 已通过，main run `46521259563` 664/664。PR #153 与 main 无独有差异，已关闭未合并。
- 偏好 UI Playwright 失败根因已定位为 fixture 漏 mock `/api/automation-token` 与 `/api/location`；假 token 请求真实 Worker 得到 401，导致登录遮罩重开。已在 restart 分支补 fixture；尚待完整 CI 复验。
- 当前 restart 分支已从 main 基线带入阶段章程、硬约束审计、E2E task_id 修复和 P2-OVERVIEW-008/009 行为测试。下一步创建一个完整验证 PR，集中跑一次全量 CI；通过后再合并，不要逐个文件触发 Actions。


## 2026-12-01 PR #215 验证结果与后续

- PR #215 head `9c8dc0e2d303bc6bcf13e271a578a7ba8c1ec357` 的 test-project run `46548623753` 成功：666/666 Node tests、0 fail、Build 成功；四组手机/平板 Playwright 全部通过。
- 真实 Worker GitHub API 合并事务与 CAS 冲突 E2E 通过；日志确认 main SHA 未变化、所有 disposable refs 清理。
- 同 head preview workflow_dispatch run `46548647124` 成功。
- 前一 run `46547594372` 失败是 E2E 沙箱漏注入 `codeTaskMatches`，不是产品合并代码故障；已修复并在后续 run 通过。
- PR #215 的改动边界是测试、工作流和文档，未改 worker.js。该 PR 尚未合并，生产未部署；合并前仍需确认 PR 状态及保护规则。

## 2026-12-01 PR #215 合并与 1–5 项状态更新

- PR #215 已合并：4ffafc3bef1646d972048190d4a9bda13f3bb8b0；PR head 6586bdd0a14a07d24c440566470e8056adc4adf6。
- 最新 PR head test-project run 46553352775 全部成功：666/666 Node tests、Build、iPhone 14 Chromium、iPhone 14 WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit、GitHub lifecycle E2E、Workbench merge transaction E2E。
- 同 SHA preview dispatch run 46553409949 成功。合并后 main test-project run 46557515508 的 Node tests 与 Build 成功；移动端及 GitHub E2E 因 push 触发条件 skipped，不算合并后 E2E 通过。合并后的 Pages Preview check 成功；没有生产部署。
- 第 1 项项目全景：P2-CONTEXT-001～003、P2-OVERVIEW-008/009 通过；真实 Worker E2E 46544682773 证明任务前上下文读取。工件以 KV 持久化的 PROJECT_CONTEXT.md 注入，不写入用户代码树。
- 第 2 项自动调试：真实失败注入、定位、修复、重跑在隔离 Worker E2E 46544682773 通过。
- 第 3 项聊天与干活打通：Code Mode 到项目 Agent 的真实 Worker E2E 46544682773 通过。
- 第 4 项文件编辑器：真实 Worker 保存/回读/验证/丢弃通过；四组移动端 Playwright 通过。真实物理 iPhone/iPad 人工检查仍待进行。
- 第 5 项偏好读取：P2-PREF-001～009 与修正后的偏好 UI fixture 在四组 Playwright 中通过。
- 第 6 项代码补全：已有实现和专属测试，当前只做差距验收，不重新实现。
- diag-report run 46557515334 自动推送诊断报告提交 86b337b，仅更新 diag/report.txt。
- Cloudflare Workers Build 外部检查在 PR head 长时间 pending；未宣称通过。当前可见 ruleset 仅为默认分支 Copilot review；branch protection API 读取 403。PR 在项目自有验证和预览成功后合并。

## 仓库统一工作规则（当前有效）

所有功能项固定按以下顺序执行，禁止重复造轮子、重复验收或长期停留在已通过事项：
1. 检查历史验收记录：先查 `ACCEPTANCE.md`、交接文档、历史 PR/Actions 结果，提取已有实现、测试证据、失败原因和未完成边界。
2. 检查 main 实现：确认主支已有代码、入口、测试和文档，避免重复实现。
3. 检查所有相关 PR/分支：比较文件差异与提交关系，识别可复用实现、重复实现、冲突和仍有效的任务级限制；不重复整合同一改动。
4. 只补真实缺口：仅对证据证明缺失或不符合验收条件的部分做最小修改，不为了“推进”而增加重复功能。
5. 验证通过后及时整合：在目标 PR 最新 head 上完成适用的测试、构建、预览和端到端验收；失败则读日志、修复后复验。验证通过的独有成果应及时整合到指定工作主线，不因历史 Draft/冻结标签而搁置；合并 main 按当轮用户指令与仓库门禁执行，生产部署另行授权。
6. 更新交接文档：工作分支整合后记录目标工作主线和整合 SHA；如合并 main，再核对 main 合并提交和状态；如生产发布，再记录独立发布证据。将完成清单、证据链接、未完成项及下一项同步到权威文档。

**记录原则：** `ACCEPTANCE.md` 是逐项完成状态与验收证据的唯一权威清单；其他 Markdown 保留本规则，并链接/引用权威清单，不另造互相冲突的进度表。历史记录不删除，但必须用最新带 SHA 的验收记录明确覆盖旧的“待验收/未整合”状态。Draft/冻结状态不排除 PR 内容参与查重和成果回收，也不自动改变 PR 状态；应按最新 base/head 逐项核对，已覆盖内容去重，独有且验证通过的成果及时整合。合并 main 和生产部署分别遵循当轮用户指令及各自授权门禁。

---



---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and P0–P7)

聚合体长期定位调整为 **Agent 世界的 Git + GitHub Protocol Layer**：让不同开发者、模型和 Runtime 的 Agent 能被描述、发现、授权、调用、协作与验证。执行原则是 **短期做标准、中期做协作、长期形成开放 Agent Network**，而不是先建 Agent 商店。

Historical five-stage reference (2026-12-03; superseded): the following sequence is retained only as a dated technical discussion. It is not an active product strategy, priority sequence or acceptance plan. The only current priority sequence is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); product decisions are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md):
1. Agent Manifest 与 Capability Schema：统一身份、版本、能力、权限、输入输出和 Runtime 描述。
2. Agent Registry：先做注册、版本与能力发现，不做 Marketplace。
3. Agent-to-Agent：打通跨实现身份识别、授权、任务调用、生命周期、交接和结构化结果。
4. Agent Scheduler：在真实 A2A 交接成立后再做依赖规划、资源分配、并发与恢复。
5. Agent Network 生态：最后再评估发布市场、信誉、跨组织和商业化。

**ACP（Agent Collaboration Protocol）暂定为聚合体协作协议工作名称，不视为已发布标准。** 先调研并兼容现有协议与数据模型，再决定哪些跨 Agent 身份、能力、授权、任务生命周期和信任治理缺口值得由 ACP 定义；不得仅定义消息 JSON 就宣称互操作完成。

验收必须包含至少两个独立实现、不同模型或不同 Runtime 的 Agent，通过公开协议完成授权后的真实任务交接。聚合体内部两个自有 Agent 互调只能算内部集成测试。Marketplace、10,000 注册 Agent 和高并发规模化均为长期目标，不是当前阶段的功能承诺。

本文件为历史日期交接快照；本补充仅记录 2026-12-03 之后的战略方向，不追溯改写当日状态。后续执行以最新 PROJECT-HANDOFF-2026-12-01.md 和 AGENT-INFRASTRUCTURE-ROADMAP.md 为准。


---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md 2026-12-06): prior AI Team / Agent Infrastructure terminology

> The following dated text records an earlier framing only. Current product terminology is: Total Agent is the single product master gate; AgentOS is one Agent's cognitive kernel; the eight modules are technical capabilities; P0–P7 are build priorities. Do not use this historical snapshot to redefine current product layers or roadmap.

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and the P0–P7 roadmap)

本节明确覆盖本文件此前追加的“Agent Infrastructure 是产品主线/近期首要战略工作”表述；此前内容保留为历史讨论记录，不再作为当前执行优先级。

**聚合体当前主产品是 Total Agent orchestration：让用户合法连接自己拥有或获授权使用的多个 AI、Agent 与 Runtime，并让它们围绕同一任务完成规划、分工、上下文交接、协作、互审、验证和交付。** 不是先建设通用 Agent Registry、开放网络或 Marketplace。

Historical statement from 2026-12-03: the former AI Team / Agent Infrastructure product hierarchy is superseded. Current product layers and terminology are owned by GLOBAL-PRODUCT-ARCHITECTURE.md; this text is retained only as a dated decision record.

当前路线：P0 收尾现有 AgentOS/Workbench 与既有承诺；P1 盘点现有连接器并验证官方 OAuth/API Key/本地 CLI 或 Runtime 接入；P2 做至少两个不同模型或 Agent/Runtime 的真实协作闭环；P3 补团队记忆、权限、审计、取消、恢复、成本和人工审批；P4 抽象 Manifest/Capability/互操作协议；P5 再评估 Registry、开放网络和 Marketplace。

连接边界：网页订阅（如 Plus/Pro）不自动等于第三方 API 权限。必须区分官方 OAuth、官方 API、CLI 订阅认证和本地 Runtime；逐供应商验证支持方式、计费、权限与条款。不得把浏览器 Cookie、网页会话或密码当通用 API。

本文件是历史日期快照；本节仅声明后续有效战略，不追溯改写 11 月 30 日当时状态。

当前产品决策与三层产品结构以 [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md) 为准；唯一建设优先级以 [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md) 的 P0–P7 为准。旧 Agent Infrastructure 五阶段与 AI Team 主线表述仅为历史记录，不构成当前路线。规划、实现、测试、真实运行、合并和生产部署状态继续分开记录；既有历史验收不因战略调整而被改写。


---

## Historical module index (2026-12-03; terminology superseded)

> The following dated module index is historical. Current product and module terminology is defined by GLOBAL-PRODUCT-ARCHITECTURE.md and CORE-CAPABILITY-ARCHITECTURE.md.

## 2026-12-03 — 聚合体核心能力架构统一索引

统一目标架构见 [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md)。八大模块是平台内部技术能力；Total Agent 是唯一根 Agent 与产品主闸；AgentOS 是单个 Agent 的认知内核；P0–P7 是唯一建设优先级，分别由 [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md) 定义。产品层次与决策以 GLOBAL-PRODUCT-ARCHITECTURE.md 为准。该路线属于规划，不改变本文件记录的历史事实、验收分母或既有硬约束；安全治理从 P0 起横切所有模块。先查 main/PR/分支现有实现和验收证据，再补真实缺口，不重复开发。



## 2026-12-05 统一开发执行基线（高于本文旧快照）

本节同步到仓库全部 Markdown 文档，作为跨对话、跨工作流的统一执行认知。若本文旧段落、历史交接或旧阻塞快照与本节冲突，以本节和仓库当前独立开关为准；历史记录保留其发生时事实，不得继续作为当前阻塞依据。

### A. 产品开发主线持续推进
- 基础设施配额、安装环境、浏览器环境、测试环境、远程服务可用性，均不得作为产品开发总开关。
- 能独立完成的代码实现、架构整改、静态分析、代码审查、本地逻辑、无需外部环境的验证必须继续推进；某个环境受阻只限制依赖该环境的验收项。
- KV/DO 的真实 Cloudflare 资源启用和远程验收按既定阶段统一安排到整体架构接近闭环时；开发期通过本地持久化、模拟 Runtime、可替换 Adapter 实现并验证真实锁、幂等、权限、Checkpoint、恢复和审计语义，不得因此跳过核心语义。

### B. 测试按层推进，阻塞不得向上游传播
- 当前可执行的 L1 单元测试、L2 模块集成测试和静态检查优先执行；不依赖外部环境的验证不能因 L3/L4 缺少浏览器、配额或远程服务而停止。
- L3 E2E、L4 设备矩阵/隔离 Preview 按实际依赖和里程碑执行；缺少环境时只将对应层级标记为 BLOCKED/NOT RUN，并记录缺少的具体条件、证据和补验时机，不得将其记为 PASS，也不得反向阻断其他开发。
- 每层分别记录完整 commit SHA、测试范围、清单、Run/Job 和状态。Run 创建但 Jobs 为空不是测试失败或通过；先查 YAML 解析、触发条件、workflow 启用状态和 job 创建情况。

### C. 安装冻结、Build 禁用、Actions、Preview 四者独立
- 安装冻结只禁止安装命令、新增依赖/lockfile、安装浏览器/系统组件，以及会隐式执行这些安装的步骤；不禁止正常编码、提交、推送、PR、静态检查或无需安装的测试。
- Build 是独立开关。当前项目明确禁用 Build：不得运行 npm run build，不得擅自恢复 Build 或触发会执行 Build 的流程。不能从安装冻结推导 Build 允许，也不能从 Build 禁用推导所有 Actions 禁止。
- GitHub Actions 按影响范围执行必要验证；避免的是同一完整 SHA、同一测试范围的重复提交和重复 Run，不是取消必要验证。实质改动正常集中提交；失败先读完整 Job/Step 日志，定位根因后集中修复，再做必要复验；有效证据可追溯且条件未变时复用。
- 隔离 Pages/Worker Preview 是正常开发验收，不等于生产部署。已有 Runner、Wrangler、Playwright、浏览器缓存和凭据时，应正常部署/验证隔离 Preview；只有实际缺少必要工具、凭据或服务时才记录对应环境阻塞。生产部署仍需独立授权。

### D. 资源与交付规则
- 真实 KV/DO 资源验收统一延后不代表推迟其适配层、接口契约、错误语义、并发锁、幂等、恢复、审批、停止条件和审计事件的开发与本地验证。
- 固定节奏：检查历史验收记录和当前 main/PR → 核对真实未完成项 → 持续推进可独立完成的实现 → 集中针对性验证 → 失败读取完整日志并准确归因 → 达标后及时合并 → 更新权威记录和 GPT 对话交接。
- 环境阻塞、依赖冻结、外部服务不可用、workflow 解析失败、代码测试失败必须分开记录。不得将 BLOCKED/SKIPPED/NOT RUN 伪装成 PASS，也不得将某个层级的阻塞扩大成全项目停工。

**对 GPT 对话的交接要求：** 新对话开始项目工作时，先读取 PROJECT-MEMORY.md 与 DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md，再核对当前 main、相关 PR、最近完整 SHA 和真实 Actions 证据；不得只依赖旧对话摘要或历史快照。执行中持续维护这两份权威文件及本文件所属专题文档中的状态。


---
