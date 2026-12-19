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

# PROJECT HANDOFF — 2026-12-01（权威当前状态）
## Cloudflare Actions 权限：**已授权**
> # **仓库已授权 GitHub Actions 使用 Cloudflare API Token 与 Account ID Secrets，且 Cloudflare 构建权限已授权。** 凭据位于 GitHub → Settings → Secrets and variables → Actions，由指定工作流按步骤注入；Token 明文不得进入源码或日志。工作流位置、用途和作用范围统一见 [CLOUDFLARE-ACTIONS-AUTHORIZATION.md](./CLOUDFLARE-ACTIONS-AUTHORIZATION.md)。


## 2026-12-03 统一认知内核审计更新

- 新增权威架构说明：[AGENTOS-COGNITIVE-ARCHITECTURE.md](./AGENTOS-COGNITIVE-ARCHITECTURE.md)，记录入口审计、统一认知内核目标、上下文/记忆信任边界、权限分级和跨入口验收矩阵。
- 当前 main 审计基线：`84b68614f22fac57f03f40ef39d712d88e9e126f`。
- 审计结论：网页主聊天与飞书共用 `runWorkChat()`；Code Mode / Code Assist、OpenAI 兼容 API、Dify、定时任务各有独立路径，尚未形成全入口共享的认知链。
- PR #371 已关闭并由 PR #377 替代；PR #377 当前 head `af4b631a74f7ca8d8175a3f924dc85eef79dda61`，base 为 main `84b68614f22fac57f03f40ef39d712d88e9e126f`，mergeable=true，尚未合并。
- PR #377 已实现只读 `agentContextBuild()`，接入 `runWorkChat()`、`codeProject()`、`codeAssist()`；复用现有用户记忆、项目记忆和偏好，8,000 字符预算、敏感值脱敏、不可信历史边界；不新增 KV 写入。
- 网页聊天仅将已认证 user ID 作为记忆身份；飞书记忆暂时关闭，等待 open_id 到账户 user_id 的显式映射，避免群成员共享同一 AGENT_USER。
- 验证：最新 head Pages Preview 成功；Worker Builds 在 main 基线同样失败，属于既有红项且当前无可读构建日志。当前分支 JS 语法与共享上下文 helper 的动态隔离/预算/脱敏检查已通过；完整 test-project Node/Playwright workflow 尚未运行，不记为 PASS。真实模型跨入口验收未完成。
- 本轮工作分支：`feat/agentos-unified-cognitive-kernel-20261203`；后续先接入 OpenAI 兼容 API，再处理飞书身份绑定和 Schedule/Dify/Issue Agent 适配；保留现有工具授权、Code Mode 审批与检查点链。


> 本文为当前唯一权威交接快照。旧对话只作历史；所有状态以本文件中的 GitHub PR 状态、SHA、Actions run 和实际 main 文件为准。每次续作先刷新 main 与 PR API。已完成项只有在可复现回归或安全漏洞时重开。

## AgentOS 大脑升级路线（2026-12-03 当前快照）

> **产品定位：聚合体 AgentOS — 多模型智能协作与自主交付平台。** 本路线只跟踪 Agent 大脑五层能力；第二阶段 14 项工作台是独立产品验收路线，不能互相代替。

### 两条路线必须分开记账

1. AgentOS 大脑升级路线：理解与记忆、推理与规划、行动与协作、反思与恢复、持续学习与交付。
2. 第二阶段 14 项工作台路线：工程承载能力和工作台产品功能，状态以本文件第 3 节与 ACCEPTANCE.md 对应记录为准。

### 当前 main 与 PR 快照

- main 基线：ce241bed0fe19a09eae59665aef47efc9c77e6c5。
- PR #377 统一认知内核已合并：90e5113ef83fc1264dfae59f3e9ce7f21c60431a。
- PR #389 Feishu 身份绑定已合并：d9478757eb752efb511f172945d2da39bb0ae8fe。
- PR #385 Dify 工具身份/权限边界仍开放：当前 head 5cd0a98475256ce9eac620f7fb415af3f8c57ac5；完整验收 Run 46996760865 通过 818/818 tests、四设备、GitHub lifecycle、Workbench merge transaction 与 secret-canary；Pages Preview https://5aac705c.zhineng-et5.pages.dev HTTP 200。Cloudflare Worker Build 失败根因已由只读诊断 Run 46997369585 确认：npm build 成功，wrangler preview 在远程部署阶段因 Workers Free 每账户 100 个 Durable Object namespace 上限返回 10067；不是 KV 配额。诊断未创建远程资源。远程 Worker Preview 暂不可用；本地 Workerd runtime E2E 正在独立分支执行。PR 未合并，未生产部署。

### AgentOS 大脑五层能力模型与进度

| 层 | 能力目标 | 当前实现与证据 | 尚未闭环 |
|---|---|---|---|
| 1. 理解与记忆 | 理解真实意图，读取有边界上下文，接受纠正并更新记忆 | PR #377 ContextBuilder；PR #389 Feishu identity mapping；PR #353 隔离真实模型记忆/纠正验收 | KV 读失败静默降级；记忆 append 可能读失败后覆盖旧数据；跨入口真实模型等价性 |
| 2. 推理与规划 | 拆解复杂目标、保留约束、判断依赖和风险 | PR #353 三步只读规划；runWorkChat 多步工具循环；Code Mode task Manifest | 统一 Plan/依赖/风险/执行状态契约和复杂任务评测 |
| 3. 行动与协作 | 选择授权模型/工具，按身份与项目范围执行并协作 | Code Mode 权限/审批/checkpoint；PR #385 工具登记门禁、Dify Bearer 与 capability 表 | Worker runtime 反绕过、参数类型 schema、任务 scope、破坏性一次性审批 |
| 4. 反思与恢复 | 分类失败、有限重试、保留现场、修复后复验 | Code Mode checkpoint/rollback；模型 deadline/步数预算；Issue Agent 池耗尽/超时回队列 | Issue Agent 直接 HTTP 429 回队列；统一错误分类、恢复预算和跨入口 checkpoint |
| 5. 持续学习与交付 | 受控更新可编辑记忆，形成任务到验证交付证据链 | 用户/项目记忆、偏好、task_id、Verification Result、Delivery Evidence、Workbench 交付链 | KV 读写故障保护；Issue/Cron task_id/checkpoint/trace 生命周期；反馈记忆编辑闭环 |

### 五层与现有 UCK 对应关系

| 能力层 | 现有验收项 |
|---|---|
| 理解与记忆 | UCK-01～04、UCK-10 |
| 推理与规划 | UCK-05～06 |
| 行动与协作 | UCK-07、UCK-12 |
| 反思与恢复 | UCK-08～09、UCK-11 |
| 持续学习与交付 | UCK-09～11 |

这只是对既有 UCK-01～12 的能力归类，不增加第二阶段 14 项工作台目标，也不将其他独立审计十项纳入 AgentOS 进度。

### 当前下一步

1. 完成 PR #385 的参数契约兼容与请求体 fail-closed 修复，最新 head 重新验收；Worker Build failure 必须取得真实日志或明确外部阻塞，不能猜根因。
2. 修复用户记忆/项目记忆 KV 读取失败后的静默降级与覆盖风险，补故障注入测试。
3. 补 Issue Agent HTTP 429 回队列测试和处理。
4. 再统一 Issue/Cron 的 task_id、checkpoint、step trace、budget、恢复状态；复用现有代码和模型池，不新建重复框架。

**权威完成证据以 ACCEPTANCE.md 为准。** 本文件中的早期 PR #377 open/unmerged 条目是当时的历史快照；后续已由本节的 PR #377/#389 合并记录覆盖，不得再按当前状态引用。

## 1. 不可变执行规则与固定验收门槛## 1. 不可变执行规则与固定验收门槛

- 所有 PR、Draft、closed PR 和分支都可作为候选素材；状态不代表代码价值。先逐文件比较与 main 的差异，再提取唯一实现；不盲目合并整支。
- 每个真实缺口只保留一个权威实现和一套可执行回归。验收通过后及时整合独有成果；合并 main 按当轮用户指令与仓库门禁执行，生产部署另行授权。
- 不得把“提交已发生”说成“功能已实现”；不编造 run、测试结果、HTTP 200 或生产健康。
- 红叉必须读取 job 日志，记录失败测试名、文件、预期/实际、根因与修复后的 run。测试夹具无效时先追生产函数与真实依赖，不连续猜测性提交。
- 不引入新框架、不改无关 UI、不重复安装依赖、不重复造已有功能；优先复用现有代码和测试文件。
- 允许修改 worker.js 和任何 workflow，但仅限本轮真实缺口所需的最小差异。
- 合并门槛：Node 测试、Build、四设备 Playwright（Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9）、GitHub branch/PR lifecycle E2E、Workbench merge/CAS E2E、独立 Pages Preview HTTP 200。Worker Build/Preview 外部检查必须记录真实结论；预览不得复用生产 KV。真实设备人工验收另行标记，不从 Playwright 推断。
- PR 完整验收通过后及时整合独有成果；如获授权合并 main，再记录 merge SHA、main 后验收 run、Pages/Workers checks。若某外部非阻断检查因预览环境配置失败，必须查清根因并明确区分，不冒充通过。
- 生产 Cloudflare 资源只在明确授权后变更。诊断工作流仅允许 GET 查询；本轮未修改 Cloudflare 生产资源。

## 2. 当前仓库基线与已完成合并

- 当前 main ref：`4ea346762bb7dae231ca6c3dea5ab8bec2f5fcb8`。
- 当前 main 最近提交：`diag: refresh current project report`；其父提交为 PR #255 merge SHA `d71e282cdeff5e9f29dd0cdb87ddba74390099af`。该后续提交仅刷新 `diag/report.txt`，不是额外产品功能。
- PR #239 于 2026-12-01 12:41:19 UTC 合并，merge SHA `897139675a5917665a26a623826857ca903985e6`。它将第8项不可变任务检查点、文件原始 blob 基线、任务回滚保护等主实现并入 main。
- PR #255 于 2026-12-01 12:53:31 UTC 合并，merge SHA `d71e282cdeff5e9f29dd0cdb87ddba74390099af`。它修复 `codeTaskRecord` 将 KV 读取异常误当成任务不存在的 fail-open 缺口；KV 读取异常时返回 null，不写 KV、不替换检查点。
- PR #239 合并后 main test-project run `46648634538` success。
- PR #255 head test-project run `46649313532` success（22/22 steps，含四设备 Playwright、GitHub lifecycle、Workbench merge/CAS E2E）；独立 Pages branch preview run `46649391892` success。
- PR #255 合并后 main test-project run `46650685433` success，SHA `d71e282cdeff5e9f29dd0cdb87ddba74390099af`。Cloudflare Pages check success。Cloudflare Workers Builds check 在本快照时仍为 in_progress，必须继续核对其最终状态。
- main 当前 SHA `4ea346762bb7dae231ca6c3dea5ab8bec2f5fcb8` 相比 PR #255 merge SHA 仅多一个 `diag/report.txt` 报告刷新提交。

## 3. 14 项阶段目标进度

| 项 | 目标 | 当前状态 | 下一步 / 不重复边界 |
|---:|---|---|---|
| 01 | 项目全景 | 已实现；P2-CONTEXT-001～003、P2-OVERVIEW-008/009，真实 Worker E2E 有记录 | 不重做；仅回归/安全漏洞重开 |
| 02 | 自动调试 | 主链已实现，部分失败终态与检查点流程已由第8项补强 | 核验超时/取消/Preview/push失败的状态闭环，不另造调试器 |
| 03 | 聊天与干活打通 | 已实现；task_id、分支、变更关联已有 | 不重做；只修复复现的关联丢失/权限绕过 |
| 04 | 可工作的文件编辑器 | 自动化验收通过；真实 iPhone/iPad 实机检查未完成 | 不重写编辑器；保留人工设备验收 |
| 05 | 个人偏好记忆读取 | 已实现；P2-PREF-001～009、PR #215 | 不重做；仅回归/安全问题重开 |
| 06 | 编辑器代码补全 | 已合并 #224；P2-COMPLETE-001～006；PR head Node 663/663、四设备各13/13、Pages HTTP 200 | 不重做；仅回归/安全问题重开 |
| 07 | 手机端顺手操作 | 已合并 #219；移除 echo-only 假终端、保留真实日志 | 不重做；仅回归/安全问题重开 |
| 08 | 改动预览与撤销 | **已合并 #239 + #255**；immutable task checkpoint、文件原始 blob 基线、回滚安全、KV 读取失败关闭已入 main | 不再重复实现 #233/#240 的同类功能；只修复新复现回归/安全漏洞 |
| 09 | 执行前确认与权限边界 | **已合并 #259**；rollback owner gate 前置；P2-PERM-014/P2-PERM-019；PR head 完整 CI 与四设备/生命周期 E2E 通过 | 不重做；Cloudflare Worker Preview 独立 KV 配置为外部环境事项，不复用生产 KV |
| 10 | 任务状态与实时日志 | **实现与自动化验收已完成**；稳定 task_id、任务记录/查询、phase_history、Actions run/log lineage、刷新、取消、重试、并发锁；RUN-LIFECYCLE-01～22（含05B）及 RUN-ISOLATION-12 已在 main | 不重复实现；仅对真实线上运行新发现的状态/日志缺陷开修复 |
| 11 | 测试结果闭环 | 部分完成；失败摘要、request_id 关联、修复后重新验证、2 次上限和失败恢复已有测试；PR #267/#276 已合并，main 691/691 | 补齐失败测试/相关文件定位与精准重跑；verify-project 当前每次仍执行全量 npm test，不得标记精准重跑完成 |
| 12 | 项目与个人记忆可编辑 | 部分完成；个人偏好 GET/PUT、编辑 UI、API 清空、敏感值拒绝、用户/项目隔离和项目全景生成/脱敏已有 | 项目 PROJECT_CONTEXT.md 仍只有自动生成与 GET，缺少编辑/清空 API/UI；项目聊天记忆无用户 CRUD；补 UI 清空验收 |
| 13 | 上下文安全补全 | 部分实现；#224 已补上下文补全和撤销 | 核对光标/选区、并发编辑、过期建议拒绝、精准写入 |
| 14 | 手机上的安全编辑体验 | 部分实现；#219/#150 与现有编辑器/Playwright 有素材 | 核对自动保存/未保存提示、语法高亮、搜索、路径导航、运行中内容保留 |

## 4. 全部 PR 真实状态（本轮 GitHub API 全量分页）

- 共读取并去重 **255 个 PR**：**22 Open、52 Merged、181 Closed + unmerged**。Closed 不等于 Merged。
- 已合并 PR 编号：`1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 53, 58, 59, 62, 63, 72, 76, 77, 78, 79, 80, 81, 82, 105, 208, 215, 219, 224, 239, 255`。
- 关闭未合并的一次性 E2E cleanup PR：167 个，编号：`33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 54, 55, 56, 64, 66, 68, 70, 71, 74, 75, 83, 84, 85, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 103, 104, 107, 108, 109, 110, 112, 113, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 127, 128, 129, 130, 134, 135, 137, 138, 139, 140, 142, 143, 145, 146, 147, 149, 151, 152, 154, 156, 158, 159, 160, 161, 162, 163, 164, 166, 168, 169, 171, 172, 173, 174, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 204, 205, 206, 207, 209, 211, 212, 216, 217, 218, 220, 222, 223, 225, 226, 227, 228, 229, 231, 232, 234, 235, 236, 237, 238, 241, 242, 243, 244, 246, 247, 248, 249, 250, 251, 252, 253, 254, 256`。它们是测试清理分支，不是待合并产品实现，不重新打开/合并。
- 关闭未合并的功能/文档 PR：14 个：
- #57 — [Temporary validation] renamed-file rejection recovery; branch `code/validate-rename-reject-20261127-2228`, base `main`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #60 — Add scoped long-lived Cron Issue Agent token; branch `code/cron-automation-token-20261128`, base `main`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #65 — [Draft] Phase 2: cap code-model requests at 60 seconds; branch `code/phase2-code-model-timeout-20261128`, base `code/workbench-acceptance-phase1-20261128`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #67 — [Draft] Phase 2 workbench capability gap matrix; branch `code/phase2-gap-matrix-20261128`, base `code/workbench-acceptance-phase1-20261128`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #73 — [Draft] Phase 2: dynamic CODE_REPOS project registry; branch `code/phase2-dynamic-project-registry-20261128`, base `code/workbench-acceptance-phase1-20261128`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #86 — [Draft] Integrate CODE_REPOS authorization into Phase 2 Workbench; branch `code/phase2-dynamic-project-registry-20261128`, base `code/dynamic-project-registry-preview-phase2-20261128`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #114 — feat(workbench): correlate development lifecycle with task_id; branch `code/task-id-lineage-phase2-20261129`, base `code/run-index-repo-isolation-20261129`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #126 — test: validate task-id lifecycle in isolated Cloudflare Worker runtime; branch `code/unified-task-id-lifecycle-phase2-20261129`, base `test/workbench-cloudflare-e2e-trigger-base-20261129`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #153 — [Draft] feat: persist user and project style preferences for Code Mode; branch `code/workbench-user-preferences-20261129`, base `code/mobile-workbench-edit-run-20261129`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #203 — feat: integrate scoped long-lived automation token; branch `integration/pr60-automation-token-20261130`, base `main`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #213 — [Draft] Enforce immutable atomic task manifests; branch `workbench/task-manifest-20261201`, base `main`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #214 — [Draft] docs: synchronize project acceptance and handoff status; branch `docs/project-handoff-20261201`, base `main`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #230 — Workbench: persist task checkpoints for safe rollback; branch `workbench/task-checkpoint-rollback-20261201`, base `main`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- #233 — feat(workbench): persist task checkpoints and rollback outcomes; branch `workbench/task-checkpoint-rollback-20261201`, base `main`。关闭未合并；只提取经 main 差异证明仍缺失的独有实现。
- 当前全部 Open PR（含 Draft、head SHA、base）：

| PR | head branch | head SHA（前12位） | base | 状态 | 标题 |
|---:|---|---|---|---|---|
| #61 | code/workbench-acceptance-phase1-20261128 | 215d2fbd6e58 | main | Draft | [Draft] Phase 1 workbench acceptance E2E verification |
| #69 | code/dynamic-project-registry-preview-phase2-20261128 | b7944cb87988 | code/workbench-acceptance-phase1-20261128 | Draft | [Draft] Phase 2: dynamic CODE_REPOS workbench registry |
| #102 | code/run-index-repo-isolation-20261129 | 74422984bff9 | code/dynamic-project-registry-preview-phase2-20261128 | Draft | [Draft] Fix repository-scoped run history and logs |
| #106 | code/phase2-acceptance-matrix-20261129 | a9c815195403 | code/run-index-repo-isolation-20261129 | Draft | [Draft] Phase 2 acceptance matrix and evidence boundaries |
| #111 | code/unified-task-id-lifecycle-phase2-20261129 | dd621f4f1461 | code/run-index-repo-isolation-20261129 | Draft | feat: correlate workbench lifecycle with durable task IDs |
| #132 | feat/searxng-web-search-evidence-20261129 | abe57e5505a3 | main | Draft | feat: share existing read-only web_search connectors with Code Mode |
| #133 | code/workbench-behavior-tests-20261129 | 64e5c7787d7b | code/run-index-repo-isolation-20261129 | Draft | [Draft] Add 39 workbench behavior tests and coverage map |
| #136 | code/workbench-541-expansion-20261129 | 19320c7cd4fe | code/workbench-behavior-tests-20261129 | Draft | [Draft] Expand workbench acceptance coverage toward 541 cases |
| #141 | code/project-overview-20261129 | 32887ca90a5a | code/run-index-repo-isolation-20261129 | Draft | feat: add automatic project overview context |
| #144 | code/auto-debug-item2-20261129 | f8794b3fd65d | code/project-overview-20261129 | Draft | [Draft] feat: bounded automatic repair after project verification failures |
| #148 | code/chat-work-integration-20261129 | 9a04b6c0c62d | code/auto-debug-item2-20261129 | Draft | [Draft] feat: connect homepage chat to project work mode |
| #150 | code/mobile-workbench-edit-run-20261129 | f78c02736c9d | code/chat-work-integration-20261129 | Draft | [Draft] feat: verify mobile workbench file editing and execution |
| #155 | code/editor-ai-completion-20261129 | 2783d9b14383 | code/workbench-user-preferences-20261129 | Draft | [Draft] feat: add contextual AI completion to mobile workbench editor |
| #157 | code/mobile-workbench-quick-actions-20261129 | ff6f4446f915 | code/editor-ai-completion-20261129 | Draft | [Draft] feat: add one-tap mobile workbench log shortcut |
| #165 | code/workbench-undo-safety-20261129 | ce691e50d727 | code/mobile-workbench-quick-actions-20261129 | Draft | [Draft] Workbench undo protects later user edits |
| #167 | code/workbench-permission-guards-20261129 | 08934f6c6340 | code/workbench-undo-safety-20261129 | Draft | [Draft] Enforce owner and confirmation gates for commands and production deploys |
| #170 | code/permission-boundaries-20261129 | 2f915d8484c0 | code/workbench-permission-guards-20261129 | Draft | [Draft] Enforce sensitive file read boundaries |
| #175 | code/task-lifecycle-20261130 | a2996734d732 | code/permission-boundaries-20261129 | Draft | [Draft] 第10项：任务生命周期阶段元数据 |
| #210 | integration/task-id-lineage-consolidation-20261130 | af065a30e5f6 | code/unified-task-id-lifecycle-phase2-20261129 | Draft | [Draft] Consolidate workflow task_id guards onto durable task lifecycle |
| #221 | docs/phase2-handoff-20261201 | a42f907368e3 | main | Draft | docs: add authoritative Phase 2 handoff and PR inventory |
| #240 | workbench/task-checkpoint-rollback-20261201-v2 | b9c6c2b4b774 | main | Draft | Workbench: persist immutable task checkpoints |
| #245 | docs/authoritative-phase2-handoff-20261201 | 32a1a21fa248 | main | Draft | docs: add authoritative Phase 2 execution handoff |

## 5. 分支合并与去重结论

- **已合并并入 main**：#239（第8项主实现）、#255（第8项 KV 读取 fail-closed 修复）、#224（第6项）、#219（第7项）、#215（第1～5项整合）、#208/#32 等历史 Workbench 基础。已合并功能不得重新实现。
- **第8项重复候选**：#233、#240。#239 已把主实现合并；#233/#240 仅作为差异素材，不整支合并。只在对比 main 后证明存在未覆盖的独有安全行为时才提取。
- **旧交接文档**：#221 由当前权威交接文档替代；#245 的分支因落后 main 66 commits、与已合并 ACCEPTANCE 内容冲突而 dirty，不可合并。当前文件将从最新 main 重新建干净文档 PR，避免带入旧分支历史。
- **搜索供应商**：#132 SearXNG 是用户明确淘汰的供应商专属方案，不移植。
- **分层功能候选**：#61/#69/#102/#106/#111/#133/#136/#141/#144/#148/#150/#155/#157/#165/#167/#170/#175/#210 等分支均作为素材。逐个按功能对 main 比较，按 14 项路线提取独有缺口，禁止将堆叠分支盲目合并。
- 关闭未合并 PR（包括历史 E2E cleanup）不可被误记为已合并；不得重复提交 main 已有代码。

## 6. 测试与失败记录

| Run | 对象 | 结果 | 事实 / 根因 |
|---|---|---|---|
| `46647508242` | #239 test-project | success | 682/682 Node tests、Build、四设备 Playwright、GitHub lifecycle、Workbench merge/CAS 均通过；Pages Preview `46647536920` success |
| `46648634538` | #239 合并后 main | success | main post-merge test-project |
| `46649313532` | #255 test-project | success | 22/22 steps；Node/Build、四设备 Playwright、GitHub lifecycle、Workbench merge/CAS 全通过 |
| `46649391892` | #255 Pages branch preview | success | 独立 Pages Preview 部署验证成功 |
| `46650685433` | #255 合并后 main | success | main post-merge test-project；SHA 为 PR #255 merge commit |
| `46650630389` | Cloudflare Build 只读诊断 | success | 诊断目标 Build `9477eb07-8b83-4b7b-8a88-f590560cd033`；`npm run build` 成功，`npx wrangler preview` 失败，根因是 Wrangler 配置缺少 `previews.kv_namespaces`；不是 Worker 源码构建错误。诊断只执行 Cloudflare GET，无资源变更 |
| `46649244062` | 手动 Cloudflare runtime E2E | failure | 隔离 E2E KV namespace 写入 HTTP 404 `namespace not found`；属测试资源可见性/配置问题，不是 Worker 业务测试失败；未改生产 KV/DO |
| `46647415441` | #239 早期 test-project | failure | 681/682；静态验收测试把 ACCEPTANCE 文档的人工设备说明误命中禁词正则；修正文案后 `46647508242` 全通过 |
| `46641307263` / `46642171948` | #239 早期测试 | failure | 新增断言正则语法/转义错误；已修复，后续完整 run 通过 |
| `46640953090` | #239 Pages Preview | failure | Cloudflare edge 初次探测 404；增加有界 readiness 重试后后续 Preview 成功 |
- #255 PR head 的 Cloudflare Workers Builds 外部检查曾失败，Build ID `9477eb07-8b83-4b7b-8a88-f590560cd033`。只读诊断确认：`npm run build` success；`npx wrangler preview` 因缺少 `previews.kv_namespaces` 失败。Cloudflare Preview 需要独立 KV namespace；不能复制生产 KV ID。PR #255 仍已通过完整 GitHub test-project + Pages Preview 并合并，合并后的 main test-project success；合并 SHA 的 Workers Builds 最终状态须继续跟踪并记录。
- Cloudflare runtime E2E 的 namespace 404 与 Wrangler preview 缺失 previews block 是两个不同问题，不得混为一谈。

## 7. 历史执行计划（2026-12-01；不构成当前自动授权，执行前须按最新 main/PR/分支复核）

1. 核对 PR #255 merge SHA `d71e282cdeff5e9f29dd0cdb87ddba74390099af` 的 Cloudflare Workers Builds 最终状态；若失败，读取该 Build 日志，确认是否仍是 Preview 配置问题。
2. 当时计划从 main SHA `4ea346762bb7dae231ca6c3dea5ab8bec2f5fcb8` 建立干净文档分支并验证。本计划仅是 2026-12-01 的历史快照，不授权当前创建分支或合并；如相关工作仍有缺口，先复核最新 main/PR/分支并复用已有成果。验证通过后及时整合到指定工作主线；合并 main 按当轮授权执行，生产部署另行授权。
3. 第9项：对 #167/#170 与 main 做逐入口差异审查，定位实际权限漏洞；只提取缺失实现并用既有测试覆盖。不要盲合并整支。
4. 然后依次推进第10、11、12、13、14项；每项完成验收后及时整合独有成果并更新本文和 ACCEPTANCE。是否合并 main 按当轮用户指令与仓库门禁执行，生产部署另行授权。

## 8. 历史去重记录（2026-12-01；当前执行前须按最新 main/PR/分支复核）

- 不重复实现第8项 immutable task checkpoint、first-write-wins 文件原始 blob 基线、rollback terminal state、后续用户编辑保护、KV 读取异常 fail-closed；除非出现新的可复现回归/漏洞。
- 不重复合并 #233/#240；不重复执行与同一 Worker blob 相同的 110 项真实 Worker E2E，除非 Worker blob 变化。
- 不重复测试已定位的 ACCEPTANCE 禁词正则失败；修复后的完整 run `46647508242` 是有效证据。
- 不把 Cloudflare Worker Preview 缺少独立 KV 绑定说成 npm build 失败；不复制生产 KV ID。
- 不把 Cloudflare runtime E2E 的 KV namespace 404 误报为 Worker 代码故障。
- 不重新打开/合并 167 个 E2E cleanup PR；不把 180 个 closed/unmerged PR 标记成 merged。
- 不移植用户已淘汰的 SearXNG 专属供应商功能。
- 不把 Playwright 设备模拟当成真实 iPhone/iPad 手工验收。


## 2026-12-01 13:02 UTC：本轮权威交接增量（覆盖前文旧快照）

### 当前 Git 状态
- PR #257 已合并，merge SHA `54e3f9c4b9c2b24ffc25b9d2e528bed00a84ab5e`；它把 `ACCEPTANCE.md` 与本交接文件确立为当前权威记录。
- 合并后 main 验证 run `46651677063`：completed / success，验证 SHA 为 `54e3f9c4b9c2b24ffc25b9d2e528bed00a84ab5e`。
- 随后 main HEAD 前进至 `afd045d9091ccdc0d01bee0a877d9c2f77b12b12`。之后的文档提交以最新 main 为基准；不要将 PR #257 merge SHA误写为当前 HEAD。
- PR #239 merge SHA `897139675a5917665a26a623826857ca903985e6`；PR #255 merge SHA `d71e282cdeff5e9f29dd0cdb87ddba74390099af`。第8项主实现与 KV fail-closed hardening 均已进入 main。

### 本轮 PR 状态去重
| PR | 本轮核验状态 | 处理/边界 |
|---:|---|---|
| #257 | merged | 当前权威交接文档来源 |
| #221 | closed, unmerged | 已评论说明由 #257 取代并关闭；旧文档分支的独有内容按差异核对并回收 |
| #245 | closed, unmerged | 旧文档分支，不重复维护 |
| #167 / #170 | closed, unmerged | 旧权限素材；不得整支重复合并 |
| #175 | closed, unmerged | 第10项旧素材，逐行为核验，不整支搬运 |
| #111 | open, Draft | head `dd621f4f14615ba99fc90c9924d01d431270f53a`，相对 main 有 21 个独有提交 |
| #210 | open, Draft | head `af065a30e5f6d6d39e172cf1a80177f526d121cc`，基于 #111 再增加 5 个提交 |

#111 与 #210 的分支文件差异涉及 `worker.js`、`frontend/index.html`、旧版 `.github/workflows/deploy-worker-preview.yml` 和测试。#210 的五个增量提交包括新增 `tests/task-id-workflow-context.test.cjs`、修改任务 lineage 测试及 `worker.js` 的 workflow task_id 绑定。由于这些分支来自旧基线，且旧 Preview workflow 与 main 当前配置可能冲突，禁止整支合并。下一步须逐入口比较 main 当前代码，确认真实缺失后只提取最小行为；对 worker 变更做单独审查和测试，不允许整文件覆盖。

### 第10项执行状态与下一步
- 第10项“任务状态与实时日志”仍标记为部分实现；已有 task_id、任务记录、阶段历史、刷新/取消/重试等代码素材，但不据此宣称端到端完成。
- 下一步先核对 main 当前任务创建/持久化入口、verify/deploy/both workflow dispatch、子运行 run-index 与 task record 更新、取消/重试锁和刷新重连行为。
- 重点验收：任务身份是否跨请求稳定；任务 ID 是否与用户/仓库/活动分支绑定；缺失/格式错误/跨分支 task_id 是否 fail-closed；verify/deploy/both 是否共享校验；子运行是否保留 parent task_id；重复派发、并发重试、取消和中断恢复是否有明确终态。
- 先运行现有相关测试并检查覆盖范围；只有真实缺口才补最小测试/代码。每个变更必须在临时分支验证 Node、Build、四设备 Playwright、GitHub lifecycle 与相关真实 E2E；通过后尽快合并，不积压已验收 PR。

### 不可重复执行 / 安全边界
- 不重复实现第8项 immutable checkpoint、first-write-wins 原始 blob 基线、rollback protection 和 KV read fail-closed。
- 不重新打开已关闭的 #221/#245 文档分支，不重复合并已关闭的 #167/#170/#175。
- 不整包合并 #111/#210；不复制旧 Preview workflow；不因任务生命周期审查而无差别改写 `worker.js`。
- 不把 Cloudflare Worker Preview 的 `previews.kv_namespaces` 配置失败误报成 Worker JS 编译失败；不得将生产 KV ID用于预览。
- 不把模拟 KV/GitHub 测试写成真实 Worker E2E；不把 Pages Preview 通过写成生产部署或线上 HTTP 200。

### 文档维护规则
本节为 2026-12-01 13:02 UTC 状态增量，优先于本文较早的快照。下一次推进后同步更新本文件与 `ACCEPTANCE.md`：记录准确 main SHA、PR 状态、workflow run ID/结论、失败根因和下一项未完成工作。历史段落保留作时间线，不删除历史失败证据。


## 2026-12-01 13:22 UTC — 第9项权限边界回滚入口修复（PR #259）

- 新发现：`codeRollback` wrapper 在进入 `codeRollbackUnlocked` 的底层 `codePushGuard` 前，会先读取回滚历史，并可能写入任务 `rolling_back` 状态。非主人虽然最终会被底层拒绝，但拒绝前已有 KV 读写副作用。
- 已在临时分支 `fix/permission-bound-confirmation-20261201` 修复：`codeOwnerGuard` 移至 `codeRollback` 第一项检查，拒绝优先于历史读取、任务状态写入、锁和 GitHub 请求。
- 已扩展 `P2-PERM-014`，新增 `P2-PERM-019`（七个执行/写入 HTTP 路由的认证身份传递测试）。另修复两个测试 harness 的 guard 依赖，未删除或放宽既有断言。
- PR #259：Open + Draft，base `main`，当前代码提交 `b6aaa7204f0da49e751c2622c118c3b15d11a2c9`，文档前验证 head `52ceac03b800097a0e34253471f05c9a3411243d`。
- `test-project` run `46655462197` 在该代码/测试 head 上 Node tests 与 Build checks success；独立 Pages Preview run `46655495995` success，curl HTTP 200 与 Playwright 打开检查 success。四设备 Playwright 和 GitHub/Workbench E2E 当时仍运行中；Workers Builds 外部 check 仍 pending。
- 不得将 PR #259 记为已合并或第9项全部完成；main 与生产环境未修改。
- 下一步：等待该 head 完成四设备 Playwright、GitHub lifecycle E2E、Workbench merge transaction E2E 和 Workers Builds；对失败项读日志修复。通过后更新最终验收记录，再评估合并。


## 2026-12-01 13:29 UTC — Cloudflare Worker Preview Build 根因已只读确认

- PR #259 head `1a462b0981ae748ba91f8b90506b15e388779413` 的 Workers Builds Build ID `393eea59-9010-42e5-946f-c9ef53e16aeb` 最终 `stopped / fail`。
- 已在独立诊断分支 `diagnostic/cloudflare-build-393eea59-readonly-20261201` 运行只读工作流，run [46656761233](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46656761233)，artifact `cloudflare-build-393eea59-readonly-diagnostic`。仅执行 Cloudflare Build metadata/logs GET 请求，未执行 Cloudflare 写操作。
- 日志证明 `npm run build` 成功；失败发生在 `npx wrangler preview`，错误为缺少 `previews.kv_namespaces`。
- Wrangler 提示的 KV ID `b7af651ce05a42049c6da51921ccbcd7` 与当前 `wrangler.toml` 的生产 `[[kv_namespaces]]` ID 相同。禁止把生产 KV ID 复制到 Preview；本次没有创建 KV namespace、改 Worker 配置或改生产资源。
- 当前 PR #259 的 Cloudflare Pages Preview 独立流程 `46656035428` success，curl HTTP 200 与 Playwright 打开 success。`test-project` run `46655954654` Node tests / Build checks success；PR 内部的 Pages 部署曾遇到 Cloudflare `Unknown internal error occurred`，已重跑失败 job，四设备 Playwright 尚未最终验收。
- 第9项回滚权限修复本身仍在 PR #259 Draft；Workers Preview Build 因缺少独立 Preview KV namespace 未通过，不能将该外部 check 标成成功，也不能用生产 KV ID 绕过。


## 2026-12-01 13:39 UTC — 第9项设备与生命周期验收完成，文档已同步

### 本轮最终验证（以本节覆盖前述仍在运行的历史快照）
- PR #259：Open + Draft，base `main`，head branch `fix/permission-bound-confirmation-20261201`。代码 head `27d9c969f700106a62bd08ff8e633a89e28ae961`；本节文档提交随后推进分支 head，需以最新 PR 元数据为准。
- `test-project` run `46657097581`，job `142676580228`：completed / success。Node tests、Build checks、Playwright 浏览器安装/缓存、独立 Pages PR Preview deploy 全部 success。
- Playwright 四组均 success：Chromium · iPhone 14；WebKit · iPhone 14；WebKit · iPhone 13 Pro；WebKit · iPad 9th generation。
- GitHub branch and pull-request lifecycle E2E success；Workbench merge transaction GitHub API E2E success。该 run 的全部步骤均 completed / success。
- Node TAP：684 tests / 684 passed / 0 failed。此数字不含 Playwright UI 场景，避免混算。
- 独立 Pages Preview workflow run `46657224281`：Node tests、Build、临时 Pages deploy、curl HTTP 200、Playwright 打开预览均 success；cleanup step 当时仍在结束阶段，但所有实质验证步骤已 success。

### 当前结论与未解除阻塞
- 第9项发现的 rollback owner guard 时序漏洞已在 PR #259 修复；回归测试覆盖非主人请求在历史读取、任务状态写入、锁及 GitHub 回滚之前被拒绝。
- PR #259 分支的 Node/Build、四设备 Playwright、GitHub lifecycle、Workbench merge transaction 和 Pages Preview 验证均通过。
- Cloudflare Workers Builds 外部 Preview 仍是独立环境阻塞：只读诊断 run `46656761233` 确认 `npm run build` 成功，`npx wrangler preview` 因缺少独立 `previews.kv_namespaces` 而失败。Wrangler 建议 ID 与生产 KV ID 相同，绝不可复制到 Preview；没有创建资源或修改生产配置。
- 因此不把 Cloudflare Worker Preview 外部 check 标成通过，也不宣称第9项整体生产交付完成。PR #259 在该记录时点保持 Draft；独立 Preview KV 配置当时仍待解决或明确接受该环境限制。此状态是历史验收结论，后续应按最新 head、环境和证据重新评估成果整合。

### 仓库与保护边界
- 本轮仅在 PR #259 临时分支提交代码/验收文档；main 未修改、未生产部署。
- 未改 PR #32、#175、#208，也未改 Cloudflare Worker/KV 生产资源。
- 已同步 `ACCEPTANCE.md` 与本交接文件；文档提交会触发新一轮 CI，必须继续核验最新 head 的 Node/Build/Pages Preview 结果，不得把旧 head 的绿色状态直接套用到新 head。

### 下一步执行顺序
1. Poll 文档提交触发的最新 `test-project` 与 branch Preview runs；如失败，读取失败 job 日志定位具体测试/步骤后最小修复。
2. 核对 PR #259 最新 head 与外部 Workers Builds check；如仍为同一 Preview KV 缺失，不重复诊断、不复用生产 KV、不自行创建资源。
3. 当时的处理要求是先明确 PR #259 的 Cloudflare Preview 环境阻塞；该要求仅描述当时的验收门槛，不构成长期冻结。后续按当前证据继续整合；生产发布仍走独立授权门禁。
4. 第9项完成合并评估后，继续按14项路线推进下一项；优先核对 #111/#210 的 task_id lineage 独有增量，不整包合并旧分支，不重复第8项实现。


## 2026-12-01 13:50 UTC — 第9项文档 head 最终验收与第10项旧分支去重审查

### PR #259 最新验证状态
- PR #259 仍 Open + Draft，base `main`；本节开始时 head 为 `5451e4cdab918ce3bf1d35929ead247da532cadd`，本次仅追加验收/交接文档，代码无变化。
- 最新文档 head `test-project` run `46659674384` completed / success，job `142685633263` 全部步骤 completed / success：Node tests、Build checks、隔离 Pages Preview、四设备 Playwright（Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9）、GitHub branch/PR lifecycle E2E、Workbench merge transaction E2E。
- Node TAP 684/684 pass、0 fail；Playwright artifact `workbench-playwright-46659674384-1`（ID `15492888996`）。
- 独立 branch Preview run `46659660203` completed / success，包含 curl HTTP 200 和 Playwright 打开检查。
- Cloudflare Pages check success；Cloudflare Workers Builds check Build ID `e8c272ba-9b01-4372-8895-7c18a0716c8c` failure。根因仍是缺少独立 `previews.kv_namespaces`；只读诊断 `46656761233` 已确认不能把生产 KV ID 复制给 Preview。未创建资源、未改生产配置。
- 结论：PR #259 的仓库 CI、四设备模拟、GitHub/Workbench E2E 和 Pages Preview 已全通过；独立 Worker Preview 外部配置仍未解决，因此 PR 在该记录时点保持 Draft；该状态不构成长期冻结，后续按最新证据评估整合，生产发布另走授权门禁。

### #111 / #210 第10项素材逐项核对（与 main 当前实现比较）
- 当前 main SHA：`1c229899977692dfaba71d65b79fabb64209d8ee`。#111 head `dd621f4f14615ba99fc90c9924d01d431270f53a`，相对 main ahead 21 / behind 519；#210 head `af065a30e5f6d6d39e172cf1a80177f526d121cc`，ahead 26 / behind 519。两者均为旧基线栈，禁止整支合并。
- #111 的核心行为（生成 task_id、聊天/父任务身份、WorkBench 分支与任务绑定、持久化任务记录、按用户/仓库/任务读取、任务详情、Pages Preview 状态刷新）在 main 已有对应实现；当前主线将工作台前端模块拆入 `frontend/studio.js`，不是旧分支 `frontend/index.html` 的旧布局。
- main 的专属测试证据：`tests/task-id-lineage.test.cjs` 当前 14 项，覆盖任务身份生成、pending/commit、分支归属、verify/deploy/parallel run lineage、前端任务 ID、父子任务、preview/discard、编辑生成新 task、workflow 绑定、用户/仓库隔离任务读取及任务详情路由；`tests/code-run-index-isolation.test.cjs` 当前覆盖 RUN-LIFECYCLE-01～22；`tests/task-id-workflow-context.test.cjs` 当前 11 项。
- #210 的共享 `codeWorkflowContext`、verify/deploy/both 的 task_id 校验、错配拒绝、legacy branch 补链和 child-run lineage 已在 main 实现；main 的 `TASK-WORKFLOW-01～11` 比 #210 分支中的 7 项测试更完整，另验证生产 deploy 固定 main、both route 转发 task_id、both 错配时不 dispatch、前端携带当前 task identity。
- #111 引入的 `.github/workflows/deploy-worker-preview.yml` 同路径已在 main 存在更新版本（main blob `c937807a4f9552099b7c2d54c3cc13b12f52c2fd`；#111 blob `6954126b1d1a7fbb9065b7f427795f4316000523`）。main 版本用 `task- + crypto.randomUUID()` 生成预览任务 ID；旧 #111 版本把输入 `REQUEST_ID` 直接当 task ID。main 另有 `tests/deploy-worker-preview-task-api.test.cjs` 的 4 项验证，覆盖仅注入授权 repo、独立 KV fixture、200/404/403/401 用户/仓库隔离以及 shell 环境换行边界。旧工作流不可覆盖 main。
- 当前未发现需要从 #111/#210 整包提取的独有产品功能；两者的主功能已被 main 的更完整实现取代。
- 仍保留一个值得补强的测试差异：#111 的 `RUN-ISOLATION-12` 专门断言 durable task record 中 Actions `run_id`、`log_key`、`run_url` 与 `request_id` 分别保留。main 已有 task record/child-run task_id 测试，但目前 `code-run-index-isolation.test.cjs` 没有这一条完全等价的显式 log-key assertion。它是一个可独立提取的测试覆盖点，不构成把 #111 整支合并的理由；如后续补强，只增加针对现有 main 实现的最小测试。
- #111 / #210 当前仍 Open + Draft；本次只读核对，没有关闭、改动或合并它们。下一步先在独立测试分支补强/验证上述 run-log lineage 断言，再根据结果关闭已被 main 完全取代的旧 PR；不复制旧 Worker Preview workflow，不整文件覆盖 `worker.js`。

### 下一步执行顺序
1. PR #259 在该记录时点为 Draft。解除 Workers Builds 阻塞时应使用独立 Preview KV namespace 或明确接受该外部 check 限制，绝不复用生产 KV ID；后续按最新证据重新评估整合。
2. 第10项：不重复实现已有 task_id、workflow context、任务查询、阶段历史、取消/重试锁；只补查缺的 run_id/log_key/run_url durable linkage 测试，并核实实际 run/log 读取链。
3. 随后按14项路线推进下一项；每次先扫 main 和所有候选分支，按行为去重，不按 PR 数量盲合并。

### 保护边界
- main 未修改；没有生产部署；没有 Cloudflare 资源/配置写操作。
- PR #32、#175、#208 未改动；PR #259 仍 Draft。


## 2026-12-01 14:04 UTC — 本轮收口：第9项复验、第10项去重补测与 PR 清理

### PR #259（权限边界，第9项）
- 最新 head 在本次交接更新前为 `136575e1e05e3830b7f6f9f0b2fd4ade716a4e50`；PR 仍 Open + Draft，base main。当前分支随后只增加本节文档提交。
- test-project run `46661172002` completed / success：Node 684/684 pass、Build pass、四设备 Playwright pass、GitHub lifecycle E2E pass、Workbench merge transaction E2E pass。
- 独立 branch preview run `46661211793` completed / success：测试、Build、临时 Pages deploy、curl HTTP 200、Playwright open 全部通过。
- 0de762b 文档 head 曾因新加的验收措辞触发 ACCEPTANCE.md guard test 132；只修正文案到 `136575e`，最新完整 test-project 已 684/684 通过。不要重复引入触发 guard 的措辞。
- Cloudflare Workers Builds 最新外部 check Build ID `0f6bca4f-d6f6-44c5-a2a8-2b1e8cdd74b3` 仍 failure。根因是 Wrangler Preview 缺少独立 `previews.kv_namespaces`；只读诊断 `46656761233` 已确认建议 ID 是生产 KV ID，禁止复制。没有创建资源或改生产配置。
- 因外部 Worker Preview 环境阻塞仍未解决，PR #259 在该记录时点保持 Draft；Worker Preview 隔离环境问题解决后，应重新核对当前 head 的验收证据并回收可用成果。该历史状态不构成长期冻结。

### PR #262（第10项测试覆盖提取）
- 从旧 #111 只提取 RUN-ISOLATION-12 一条测试，未搬运 Worker、前端或 workflow 代码。
- PR #262 已 squash merge，merge commit `d09bccbea014d00969d81a07692f846eac5e157d`；唯一变更文件 `tests/code-run-index-isolation.test.cjs`。
- 新测试验证 durable task history 将 `request_id`、Actions `run_id`、用户/仓库 scope 下的 `log_key`、`run_url` 分别保留，不把 request_id 误当 run id 或 log key。
- PR #262 最终 test-project run `46661680016` completed / success：Node tests 684/684、Build、四设备 Playwright、GitHub lifecycle E2E、Workbench merge transaction E2E 全部 passed。
- 独立 branch preview run `46661752182` completed / success，含 curl HTTP 200 与 Playwright open。
- main post-merge test-project run `46663063558` completed / success：684/684 tests、Build pass。该 main push run 的四设备 UI、GitHub lifecycle 和 Workbench E2E 按 workflow 触发条件 skipped；不要把 skipped 误记成 main push run 通过，但它们已在 PR #262 完整 run 通过。
- Cloudflare Pages check success；Workers Builds 外部 Preview 仍有同一已知 KV 配置失败。PR #262 只改测试，不改 Worker/生产配置。

### #111 / #210 去重处理
- #111 和 #210 均已评论审查结论并关闭，均未合并。
- #111 的 task id、task-bound branch、持久化任务记录/查询、任务详情 UI、workflow task identity、Worker Preview workflow 已在 main 由更新实现覆盖；main 的任务 lineage/workflow tests 更完整。
- #210 的 `codeWorkflowContext` 和 verify/deploy/both task_id 绑定/错配拒绝已在 main；main `tests/task-id-workflow-context.test.cjs` 有 11 项覆盖，比旧分支 7 项更完整。
- #111 唯一确认缺口 RUN-ISOLATION-12 已经由 PR #262 提取并合入。不得重新打开或整支合并 #111/#210。

### main 自动诊断报告
- main 在 PR #262 merge 后先到 `d09bccb`，随后 diag-report run `46663063677` 自动提交 `a4ba4554ba47aed0a6ad7f1c7ae1cba1aa36a7c1`，只改 `diag/report.txt`（164 additions / 164 deletions）。
- 该 diag-report run success；当前没有观察到 bot 自动提交继续触发 diag-report 自循环。该报告提交不算产品功能提交。

### 第10项当前状态与下一步
- 不再重做已经在 main 的 task_id 生成/校验、任务记录/读取、workflow context、child-run lineage、phase history、cancel/retry lock。
- RUN-ISOLATION-12 已补足 durable Actions run/log 元数据写入断言，PR #262 已合入并经 PR 完整验收及 main post-merge Node/Build 验证。
- 第10项的自动化回归覆盖已补齐；如继续查缺，只针对实际缺少的 run/log 读取链或 live runtime 行为做证据化验证，不再重复构建 task identity 或任务 API。
- 下一步回到14项路线中尚未完成的下一项；先扫当前 main 与所有仍 Open 的 PR，按实际功能差异去重。PR #259 的 Worker Preview 环境阻塞单独跟踪，不阻塞测试-only lineage 覆盖的合入。

### 仓库边界
- main 当前 head（本节写入前）：`a4ba4554ba47aed0a6ad7f1c7ae1cba1aa36a7c1`。
- PR #259 仍 Draft；PR #262 merged；PR #111/#210 closed superseded。
- PR #32、#175、#208 未改动；未创建 Cloudflare KV；未修改 Worker 生产配置；未生产部署。


## 2026-12-01 14:36 UTC — PR #259 合并与第9/10项状态纠正

### main 与 PR #259
- PR #259 已于本轮 squash merge，merge SHA：`ae657f02d034682998bda62c3b93ede488691ce4`。
- 当前 main ref：`f87b8b38a5e7f5478b338186a64102338962a40e`；与 #259 merge SHA 比较，main 仅领先 1 个 `diag/report.txt` 自动报告提交，产品文件无额外差异。
- 合并前 PR head `961b0ffd0fcc33c8bc7b7e6134d4382e4801e3ba` 的 test-project run `46665841572` 最终 completed / success：Node tests、Build、独立 Pages Preview、Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9、GitHub branch/PR lifecycle E2E、Workbench merge transaction E2E 全部 success。
- 同一 head 的独立 Pages Preview run `46665886877` 已 success（临时 Pages deploy、curl HTTP 200、Playwright open）。Cloudflare Workers Builds 对应 Preview 仍因缺少独立 `previews.kv_namespaces` 配置失败；这是外部 Preview 配置问题，不是 npm build 失败。未复制生产 KV ID、未创建 KV、未修改生产 Cloudflare 配置。
- 本次没有生产部署声明；真实 iPhone/iPad 人工验收仍与 Playwright 模拟分开记录。

### 第9项
- 第9项已通过 PR #259 合并进入 main；不再列为待开发。修复点为 `codeRollback` 在历史读取、任务状态写入、锁和 GitHub 操作之前先执行 `codeOwnerGuard`。
- P2-PERM-014 补足副作用前拒绝断言；P2-PERM-019 覆盖 verify/deploy/both/retry/branch merge/branch discard/rollback 七个入口的身份传递。
- Cloudflare Worker Preview KV 配置问题单独跟踪，不倒退第9项代码完成状态。

### 第10项
- 复核 main 的 `tests/code-run-index-isolation.test.cjs`：已有 RUN-LIFECYCLE-01～22（另含 RUN-LIFECYCLE-05B 幂等取消用例），覆盖稳定 task identity/phase、终态覆盖、phase history 有界保留、取消确认、刷新远端 Actions 结果、parallel child 取消/重试、失败 child 单独重试、并发重试/取消锁与锁释放。
- RUN-ISOLATION-12 已由 PR #262 合并，验证 durable task history 分别保留 `request_id`、Actions `run_id`、scope-bound `log_key` 和 `run_url`。
- `tests/task-id-workflow-context.test.cjs` 的 TASK-WORKFLOW-01～11 覆盖 task_id 与活动分支绑定、缺失/错配拒绝、legacy branch 补链、child-run lineage、verify/deploy/both 共用上下文及 both mismatch 不派发。
- 据此将第10项从“部分实现”纠正为“实现与自动化验收已完成”；只在真实线上运行发现新缺陷时重开，不再重做 task_id、任务 API、phase history、取消/重试基础设施。

### PR 边界纠正
- #32 已合并，不是冻结中的待处理 PR。
- #175 是已被 main 覆盖的旧第10项分支素材；与 main compare 为 ahead 0、无独有文件差异，不应整支重复合并。
- #208 是 Draft 整合 PR；此前对它的限制是针对当时用户授权的只读诊断范围，不应写成永久冻结规则。仍按逐文件差异和验收证据决定是否提取。


## 2026-12-01 — PR #270 文档合并与第11项测试结果闭环核对

### 第9/10项文档状态

- PR #270 已合并：merge SHA `48ee8fec1b24d48b8a7f805dfdb91fb69043ee76`。
- CI run `46669481568` completed/success；Node tests、Build、浏览器缓存/安装、独立 Pages Preview、四设备 Playwright、GitHub lifecycle E2E、Workbench merge transaction E2E 全部成功。
- 第9项 PR #259（`ae657f02`）与第10项 PR #262（`d09bccbe`）均已在 main；不重做、不再列为待合并。

### 第11项证据与补强

- PR #267 仅修改 `tests/code-auto-debug-runtime.test.cjs`，新增 P2-AUTO-RUNTIME-013～015；已 squash merge，merge SHA `f9a0508c59262b6b66e9472aad88c79421dd0bb7`。
- PR #267 合并前 test-project run `46666935232` completed/success：687/687 Node tests、0 failed、0 skipped；Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9 各 13/13；GitHub branch/PR lifecycle E2E 与 Workbench merge transaction E2E success。日志中浏览器缓存命中，未重新下载 Chromium/WebKit。
- `verify-project.yml` 的失败 Check Run 使用 request_id 关联、敏感值脱敏和有界摘要；修复后派发新的验证请求；既有测试覆盖 2 次修复上限、取消/超时回滚、用户后续编辑冲突保护、清理失败和锁失败恢复。
- 诊断脚本口径问题：`diag_v110.py` 的报告标题曾写“npm test”，实际只执行 `tests/code-mode-providers.test.cjs`。因此 diag/report.txt 中的 91/91 是单文件冒烟结果，不是全量测试。当前分支将修正标题并新增静态回归测试，禁止将其计作完整 npm test。
- 第11项目前标记为“主链与自动化覆盖已具备，主支后验收待核”；在取得 PR #267 合并后 main 的完整 test-project run 前，不标记最终完成。

### 本轮 main 与边界

- PR #267 merge commit：`f9a0508c59262b6b66e9472aad88c79421dd0bb7`。
- 随后的 main 自动诊断报告提交：`82df80d989aa638f76825a6797bf03763666674a`，仅更新 `diag/report.txt`；其 91/91 是单文件冒烟测试，不能替代完整测试。
- 本轮未修改 `worker.js`、生产 Cloudflare 资源或生产配置；未执行生产部署。
- 下一步：完成本分支的诊断标签修正和静态回归测试，CI 通过后合并；随后核实 main post-merge 完整 test-project 结果，再决定第11项是否关闭并进入第12项。


### Playwright 浏览器缓存作用域核实

- PR #276 首次 run 的独立 branch-preview run `46673345437` 日志明确记录：`Linux-X64-playwright-1.56.1-browsers-v2` cache miss，下载 Chromium、Chromium Headless Shell、FFMPEG 和 WebKit；Pages HTTP 200 与 Playwright open 仍成功。
- 同一 key 在不同 GitHub Actions event/ref scope 之间不自动共享：`pull_request` 与功能分支 `workflow_dispatch` 不能把彼此写入的分支缓存视为共同缓存。
- PR #276 因此让 `test-project` 的 main push 也恢复/安装并保存 Playwright 浏览器缓存，作为默认分支共享缓存来源。PR 与 branch-preview 两条 workflow 使用相同 key。
- 新增 `tests/workflow-cache-coordination.test.cjs`，断言 main push 会启用 Playwright 安装/缓存步骤，且两条 workflow 使用相同缓存 key。
- PR #276 当前 CI 将验证工作流变更；首次 main push 建立默认分支缓存可能需要一次安装。只有在后续 PR/Preview 日志确认 cache hit、browser downloads skipped 后，才能宣称重复下载问题已解决。


## 2026-12-01 — 第11项主支复核与第12项缺口盘点

### 第11项：测试结果闭环（仍为部分完成）

- PR #267 已合并，merge SHA `f9a0508c59262b6b66e9472aad88c79421dd0bb7`；补充 P2-AUTO-RUNTIME-013～015 三种写入/派发失败回归。
- PR #276 已合并，merge SHA `d00f81cce70820014131192530570fcd04e1aa4f`；修正诊断报告将单文件 smoke test 误标为 npm test，并在 main push 建立默认分支 Playwright 浏览器缓存。
- PR #276 head test-project run `46674632176` success：691/691 Node tests、0 failed、0 skipped；Build success；Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9 全部成功；GitHub branch/PR lifecycle E2E 与 Workbench merge transaction GitHub API E2E 均 success。
- 同一 PR head 的独立 branch preview run `46674727833` success：缓存 hit，明确输出 `Playwright Chromium and WebKit cache hit; browser downloads skipped.`；Pages preview curl HTTP 200，Playwright 打开预览 HTTP 200。
- 合并后 main push test-project run `46676060710` success：691/691 Node tests、0 failed、0 skipped，Build success；push 事件下 PR 专属预览和四设备 E2E 按条件 skipped，不冒充主支实机验收。
- main push 首次建立默认分支浏览器缓存：`Cache saved with key: Linux-X64-playwright-1.56.1-browsers-v2`。之后 PR 与 branch-preview 可从 default branch 恢复共同缓存。
- 诊断报告修正已由 main commit `39b028135a95f59095bdc699d1b2757561b136f1` 更新；标题明确为“聚焦冒烟测试（仅 tests/code-mode-providers.test.cjs；不是完整 npm test）”。
- **尚缺精准重跑：** `.github/workflows/verify-project.yml` 目前仅接受 `request_id` 与 `ref`，失败后仍执行完整 `npm test` 与 `npm run build`；没有 `test_file`、`test_name_pattern` 或失败测试定位输入。当前实现完成的是重新派发全量验证，不等同于“只重跑相关测试”。第11项保持部分完成。

### 第12项：项目与个人记忆可编辑（已有实现与缺口）

- **个人偏好：** `/api/code/preferences` 有授权 GET/PUT；`tests/code-user-preferences.test.cjs` 的 P2-PREF-001～009 覆盖用户/项目作用域、白名单、secret-like 内容拒绝、长度限制、style-only prompt、个人偏好跨授权项目共享、项目风格按 repo 隔离、清空个人偏好 API 和旧键迁移。
- **UI：** `tests/workbench-ui.spec.cjs` 已有个人偏好与当前项目风格的读取、编辑、保存用例；当前没有独立的 UI 清空/删除行为用例，不能把 API 清空测试说成 UI 清空验收。
- **项目聊天记忆：** `tests/code-memory-isolation.test.cjs` 的 P2-MEM-001～007 覆盖 user + normalized repo key、跨项目/跨用户隔离、CODE_REPOS 授权、最近 20 条保留、按目标 repo 读写和与 Workbench history key 隔离。该层仍是 Agent 自动追加记忆，没有用户 CRUD API/UI。
- **项目说明/全景：** `codeProjectOverview` 生成 `PROJECT_CONTEXT.md` 并写入 `code:project-context:<repo>` KV；`/api/code/project-context` 当前仅有 GET。P2-OVERVIEW-001～009 覆盖安全路径、敏感值脱敏、树完整性、授权、先持久化再调用模型和 KV 失败关闭；没有项目说明的 PUT/DELETE，也没有编辑/清空 UI。
- **因此第12项不能关闭：** 真实缺口是项目说明编辑/清空 API/UI、项目记忆用户 CRUD，以及个人偏好 UI 清空验收。现有个人偏好、隔离和项目全景生成能力不得重复开发。
- 最小补充若要支持项目说明编辑/清空，需要扩展 `worker.js` 的 `/api/code/project-context` 路由并增加对应 UI/测试。本轮未修改 `worker.js`；执行前需遵守用户此前关于 Worker 文件的修改边界。

### 下一步

1. 第11项：设计失败测试名/文件的安全提取与精准重跑契约，区分 targeted rerun 和最终 full verification；不把全量 npm test 误记成精准重跑。
2. 第12项：先补 UI 清空用例与项目说明 CRUD 方案；在未获得 Worker 修改授权前不改 `worker.js`。


## 2026-12-01 — 前后端修改授权与路线范围规则

- 用户明确授权：现在及以后，助手均可修改前端和后端代码；只要改动属于聚合体已经约定的项目路线规划/14项阶段目标及其必要的修复、测试、验收、文档，就不需要再逐次单独询问前后端文件修改许可。
- 授权覆盖 `worker.js`、前端文件、API/路由、工作流、测试及配套文档；仍必须先检查 main 与现有分支，优先最小差异，避免重复实现，不引入路线外功能或新框架。
- 执行规则：在临时分支实施；补充针对性回归测试；运行相关测试及项目要求的完整验证；检查失败日志并修复；CI/预览验收通过后再按既定流程合并 main。未经明确要求，不直接改 main、不做生产部署、不写入生产密钥或资源。
- 该授权不等于允许扩大功能范围；每项改动必须能对应路线目标、已确认缺口或修复测试所需的最小变更。若遇到不可逆外部操作、生产资源变更或超出路线范围的功能，仍需另行确认。



## 2026-12-01 22:30 UTC — Cron Issue Agent 大文件上下文修复（PR #314，验证进行中）

### 根因与最小修复

- 隔离诊断发现：Issue Agent 对仓库文件的读取依赖 GitHub Contents API 的 inline `content`；当大文件响应不包含可用正文时，文件可能被跳过，导致模型上下文缺失。
- 修复改为先从 Git Tree 获取文件路径与 blob SHA，再通过 Git Blob API 读取文件内容并按 base64 解码。
- Issue 正文明确点名的文件现在属于必需上下文；任何必需文件缺失或读取失败都会阻止任务进入完成态，不允许用不完整上下文标记 `bot:done`。
- 更新 `tests/code-mode-providers.test.cjs` 的 GitHub API Mock，使测试覆盖 Git Blob 读取路径；新增 `tests/issue-agent-context.test.cjs`，覆盖 blob 读取契约、必需文件识别和读取失败时禁止完成的保护。
- 本次不改 `worker.js` 业务逻辑、不改正式 `cron-issue-agent.yml` 调度/领取逻辑，不引入框架。

### 已有验证证据（隔离诊断分支）

- 诊断 run [46759130238](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46759130238) completed / success。
- 同一 run 的聚焦上下文测试：3/3 passed、0 failed；完整 `tests/code-mode-providers.test.cjs`：94/94 passed、0 failed。
- 真实 Cron Issue Agent 使用临时 Issue #313 执行；日志确认 `repo_context_loaded` 包含 `worker.js` 与 `tests/code-mode-providers.test.cjs`，模型回复引用 `worker.js` / `codeLLM`，Issue 成功标记 `bot:done` 并由诊断工作流自动关闭。
- 该诊断 run 仅为临时隔离 Issue 的真实流程验证；不等同于 PR #314 的全部 CI，也不等同于生产部署或真实用户任务长期运行。

### PR #314 状态与范围

- PR：[ #314 — fix: preserve required repository context in Cron Issue Agent ](https://github.com/tianxin1300/openmanus-gateway/pull/314)，分支 `fix/issue-agent-large-file-context-20261202`，head `eea335d7a2a55ed3b53cf24c60cf9a5312e886d5`。
- 仅包含三个文件：`.github/scripts/issue-agent.mjs`、`tests/code-mode-providers.test.cjs`、`tests/issue-agent-context.test.cjs`；未把只读生产诊断或临时 E2E 工作流带入 PR。
- 截至本记录：PR 保持 Open + Draft；PR test-project run [46759702885](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46759702885) 仍 in_progress。Node Execute tests 与 Build checks 已 success；Playwright/后续 GitHub 与 Workbench E2E 尚未完成。
- 同一 PR head 的 Cloudflare Pages Preview 与 Cloudflare Workers Preview checks 均已报告 success；这是隔离 PR Preview，不是 production 部署。
- main 未修改，PR 未合并，未执行生产部署。PR 全部必需检查通过前不得将此修复记为合并或交付完成。



### 2026-12-01 22:41 UTC — PR #314 全量 CI 复核补记

- 最新完整 test-project run [46760610394](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46760610394)：**709 tests / 709 pass / 0 fail**。
- Node 执行、Build checks、Playwright Chromium iPhone 14、WebKit iPhone 14 / iPhone 13 Pro / iPad 9th generation、GitHub PR 生命周期 E2E、Workbench merge transaction E2E 全部 success。
- Pages 临时预览 HTTP 200、Playwright readiness probe success；对应独立 branch preview run [46760701152](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46760701152) success。
- 同一 PR head 的 Cloudflare Pages check success，但 **Cloudflare Workers Builds check failure**，构建 UUID 为 `4f7e645b-eb24-4506-98f1-e666d8bf5c23`。此项尚未取得构建日志并查明原因，不能记为通过；需要只读查询该 build 的状态/日志后再判断是否为 PR Preview 构建配置问题或外部构建失败。
- 当前 PR #314 仍 Open + Draft，mergeable=true；main 未变更。GitHub test-project 与 branch preview 通过不覆盖 Cloudflare Workers Builds 红叉。
- 下一步：只读获取 Cloudflare build UUID 对应的构建详情和日志；确认失败原因后，若属 PR preview 配置则最小修复并复测。不得触发生产部署。


## 2026-12-01 22:44 UTC — PR #314 Cloudflare Workers Build 红叉根因核查

- Cloudflare API GET 已成功读取 build UUID `4f7e645b-eb24-4506-98f1-e666d8bf5c23` 的详情和 logs。结果是 `cancelled / stopped`，不是 `failed`；`npm run build` 成功，随后执行 `npx wrangler preview`，日志停在安装临时 `wrangler@4.170.0`。
- 该 build 的 branch/SHA 为 `e2e-workbench-merge-46760610394-1-base` / `6e1321c9fd165b937df1d0d7175672a1d989646e`，不属于 PR #314 head。
- test-project run [46760610394](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46760610394) 的 Workbench merge transaction E2E 创建并验证 disposable refs，日志显示 22:40:19 清理临时分支；对应 Cloudflare build 22:39:52 开始、22:40:22 被取消。证据与“临时分支在 Cloudflare preview build 完成前被删除，Cloudflare 自动取消对应 build”一致。
- 因此这条 Workers Builds 红叉是 E2E 临时分支的取消记录，不是 PR #314 代码构建错误；不应改业务代码或生产配置来处理它。
- PR #314 当前 head `9391e067911ed1d627fb9c6e0f597fe19c84b7e0`，Open + Draft、mergeable=true。该 head 的 test-project run [46762444774](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46762444774) 当时 Node/Build/Pages preview/readiness 已成功，四设备 Playwright 仍运行中；待最终状态确认。
- 未改 main、未合并、未触发生产部署。若要减少此类噪音，后续需单独协调 Workbench E2E 临时 refs 清理与 Cloudflare Builds 自动触发，不属于本次 Issue Agent 修复范围。


## 2026-12-02 — 重要执行纠错：禁止逐文件提交

- 本轮 PR #333 的修复批次被错误地拆成多次逐文件提交，导致每个 commit 重复触发 `pull_request synchronize`、test-project 和 branch-preview；中间 SHA 的运行连续 cancelled，造成不必要的 Actions/Preview 资源消耗。
- 这是执行方法错误，已明确禁止：同一批次先读取所有目标文件、集中完成修改和差异审查，再用单个 Git tree + 单个 commit 原子提交；不得逐文件调用 Contents API 制造多个 commit。
- 提交后等待该 SHA 的必需 checks 到达终态；失败先读日志定位根因，再把同根因代码、测试和文档修复合成一个批次。不得在运行中持续追加小 commit，不得重复 dispatch、重跑成功 job 或重复创建 PR/Issue/Preview。
- 提交前必须检查净差异；无变化不提交。取消的中间 SHA run 不算通过或失败，只记录为重复触发造成的取消。
- PR #333 当前分支 `integration/secret-isolation-mainline-20261202`，最终 head `79f9af81a45ce78b9443c11e47badbe9a7e0fe02`；test-project run [46799786446](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46799786446) success，branch-preview run [46799820755](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46799820755) success。PR 仍 Draft/Open，未合并；main 和生产环境未修改。
- 后续工作必须以有效差异、唯一提交和可复核验收证据衡量，不以提交数量或重复 workflow 数量衡量。


## 2026-12-02 — Cron preview-smoke 输出面最小修复

- PR #333 基线 head `086390f` 的 test-project 25 步全部成功（run [46801480485](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46801480485)），Branch Preview success（run [46801509853](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46801509853)）。
- 进一步审计发现 Cron preview-smoke 会把远端 Worker 的错误正文、原始 JSON 和模型回复片段打印到 Actions 日志。未确认实际凭据泄露；该输出面仍应关闭。
- 本批次移除响应正文输出，只保留状态码/字节数/字符数，并增加回归测试；工作流、测试、审计/验收/交接文档必须一个原子 commit 提交。
- 该修复不改变模型调用、认证、Issue 状态或生产资源；不代表第 7 项整体完成，Cloudflare runtime 仍需恢复后验证。


## 2026-12-02 — Chromium iPhone 未保存状态失败修复

- PR #333 的提交 `06eb99a` 完整 CI 失败于 Chromium iPhone UI E2E（run [46803050713](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46803050713)）；独立 Branch Preview [46803072865](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46803072865) success。
- 根因：Monaco 失败后的 textarea 降级提示会保留在 `#wb-state`，编辑事件回调因此不更新“有未保存的修改”状态，导致用户无法从状态栏判断内容是否已变更。
- 已做最小修复计划：状态栏保留 Monaco 降级诊断并追加 dirty 状态；修正测试输入换行；在验证测试中显式等待 dirty 状态。
- 前端、测试和文档必须一个原子提交。重新跑完整四设备 CI；通过后按授权推进 main 整合。


## 2026-12-02 — PR #333 合并完成与后续边界

- PR #333（秘密隔离集成验证）head `b67074b` 的 test-project [46852361800](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46852361800) 完整 success；四设备 UI、秘密输出扫描、GitHub 生命周期 E2E、Workbench merge transaction E2E 全部通过。
- Branch Preview [46852400248](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46852400248) success，临时 Pages 预览 HTTP 200 / readiness 通过。
- 按用户要求在上述验证通过后合并 PR #333；squash merge commit：`5c19f6d7279f2dd24d062d6c6fd6b24e98801923`。GitHub 已确认 PR merged，main HEAD 已核实为同一 SHA。
- 这次只合并秘密隔离集成批次；没有生产部署，也没有修改 `worker.js` 或 PR #69。
- Cloudflare 真实 Workbench/Code Auto Debug runtime 验证仍受外部 KV 配额与 Preview 服务阻断，需恢复后单独补证；不得将第 7 项标为整体完成。
- 后续按批次集中修改、单 commit、单轮完整验证；禁止逐文件连续提交和无差异重复触发 Actions。


## 2026-12-02 10:42 UTC — 当前执行授权与第 8 项并发整改接手点

### 长期修改权限（覆盖旧交接冲突）
- 用户已明确授权：在聚合体既定项目路线/阶段目标内，助手可按任务需要修改前端、后端（包括 `worker.js`）、API、工作流、测试和配套文档；不需要逐次询问文件层面许可。
- 只允许为既定路线目标、已确认缺口和必要修复实施，不得引入路线外功能。
- 所有修改先在临时分支；先扫描已有实现和所有相关入口；最小差异；补回归测试；完整验证；失败读日志修复；同步权威 MD。
- 不直接改 main、不做生产部署、不写入生产资源，除非用户另行明确授权。
- 这条规则优先于历史对话中对 worker.js 的旧冻结要求。旧冻结记录仅作历史背景，不再是当前权限限制。

### 当前工作分支与第 8 项进度
- main 基线：`f88a2df7662fe462d890ba95158376407ffc4430`。
- 临时分支：`fix/concurrency-fifo-and-charter-20261202`。
- 第一批实现目标：Runner lock 从 user-wide 改为 repo/ref scope；加入 50 分钟 lease、touch 续租和过期 alarm 清理；verify/deploy/both 入口共享该锁。
- 新增回归：`CONCURRENCY-DO-01/02`。
- 尚未完成：持久化 FIFO 队列；Workbench branch lock 与 Runner lock 统一；Preview workflow 全生命周期锁；auto-debug repair 写入锁；Actions concurrency 的 scope/backstop；真实 Durable Object 并发 E2E。
- 第 8 项仍判定为部分实现，不得因第一批代码提交而标记完成。
- PR #338 Workers Builds check 的 failure 是 Cloudflare 外部构建检查；Pages check 与独立 branch preview 成功。先核对外部失败原因是否为既有 Preview KV 环境配置限制，不能冒充通过或把与本 PR 无关的外部失败误归因于本次扫描修复。

- 后台 watchdog 释放路径已同步到 repo/ref 锁键，并在 `persistent runner watchdog polls GitHub and persists terminal state without browser polling` 增加 DO ID 断言；必须以本次完整 CI 结果确认。

- 第二批跨入口锁已加入临时分支：Workbench 写操作与 verify/deploy 共用 repo/ref Runner 锁；Heartbeat 同时续租 Runner 与原 CODE_CLAIMS 锁，任一失败 abort；auto-debug repair 全流程纳入 Workbench lock。新增 WORKBENCH-RUNNER-LOCK-01/02。
- 仍未完成 FIFO 持久化队列与 Preview 全生命周期锁；冲突请求仍 409。不可将第 8 项标记通过。


## 2026-12-02 17:05 UTC — AgentOS 统一上下文垂直切片（PR #377）

- 当前工作分支：`feat/agentos-unified-cognitive-kernel-20261203`；最新 head（本记录提交前）：`800c23f240dfe7fbc69d36d4af2dc2c3abd26ad0`；PR #377 open，未合并。
- 架构与入口盘点已同步至 `AGENTOS-COGNITIVE-ARCHITECTURE.md`；验收状态同步至 `ACCEPTANCE.md`。
- 共享 builder `agentContextBuild()` 已接入：Web Chat 的 `runWorkChat()`、Code Mode、Code Assist、OpenAI 兼容 API（tool/plain-text 两条路径）、定时任务（仅用户记忆）。Feishu 与 Web Chat 共用 `runWorkChat()`，但 Feishu 长期记忆仍关闭，等待可靠的外部身份映射。
- Dify 与 Issue/Cron Agent 尚未接入。当前只统一了上下文读取层，不宣称统一了所有入口的工具策略、模型预算、任务状态/恢复和 trace。
- 初次完整 test-project run `46930518452` 在 `0613b1c` 失败：新增上下文测试通过；失败项为旧测试 harness 未注入新 builder（`P2-OVERVIEW-008`）及旧断言仍要求 Code Mode 直接调用偏好读取（`P2-PREF-005`）。已修正两个测试 harness/断言，后续必须在最新 head 重跑完整 Node tests。
- Pages Preview 对先前 head `70be3d4` 已成功；该结果不替代最新 head 的构建和端到端验收。
- 真实模型跨入口记忆验收未完成；Cloudflare Worker Preview 真实记忆 fixture 曾遇 HTTP 429，不继续写生产 KV 或重复创建 Preview 资源。
- 当前继续处理已验证缺口并回收历史成果；PR #32/#175 的流程状态不构成项目整体冻结规则。


- 17:06 UTC 后续复核：确认 OpenAI 兼容 API（tool calling / plain text）和定时任务在该分支也已接入 `agentContextBuild()`；已修正架构文档/ACCEPTANCE 对入口覆盖的描述，避免误报为未接入。
- 进一步收紧上下文预算：现在标题/信任边界 wrapper 也计入总字符上限；项目记忆 action 元数据和偏好提示同样脱敏。新增精确预算断言。
- 因 PR 分支提交由 GitHub App 写入，当前可见最新 test-project 仍是旧 head `0613b1c` 的失败结果；失败项已定位并修正（测试 harness 缺少共享 builder stub、偏好测试仍要求旧的直接读取调用）。新 head 尚无 Node test run，不能声称修复后通过。
- 当前最新代码 head：`0ca3cb2c3b967303868ecda9b25db02e3722aa86`。PR #377 mergeable 状态需以最新 GitHub 检查为准；待当前 head 的验收证据完成后，按对应授权门禁推进整合与发布。


## 2026-12-03 PR #377 Worker Build 阻塞复核

- 复核对象：PR #377 head `58b98ac9ee7ac327375d6a25f6972dc9a3974fbc`，Cloudflare Workers check `143643187491`。
- 已确认该 ID 是 GitHub **Check Run ID**，不是 GitHub Actions Workflow Run ID。此前对 `/actions/runs/143643187491` 和 workflow jobs 接口的 404，是对象类型用错，不能据此判断日志不存在。
- Check Run 元数据确认：Cloudflare Workers and Pages App 创建，状态 `completed/failure`，起止时间均为 `2026-12-02T17:09:56Z`，持续时间显示为 0 秒；`output.text=null`、`annotations_count=0`。失败详情链接指向 Cloudflare Dashboard build：`https://dash.cloudflare.com/09ed899db903b3657d82a62425f6afec/workers/services/view/openmanus-gateway/production/builds/63fbd2bd-8a85-4574-932b-0a22b637fe42`。
- Pages Check Run `143642480449` 对同一 SHA 成功，Preview URL 为 `https://430d0f8f.zhineng-et5.pages.dev`。
- 仓库连接器的 GitHub Actions Workflow Runs 查询对该 SHA 返回 0 条；将 Check Run ID 传入 Actions workflow run/jobs 接口会返回 404，这是预期的资源类型不匹配。Cloudflare Dashboard build 详情不属于 GitHub Actions 日志，当前 GitHub 连接器未返回其编译日志。
- 已核对 PR 分支的 `package.json`：`build` 脚本执行 Worker、studio.js、studio.js 的 Node 语法检查；`test` 脚本为 `node --test tests/*.test.cjs`。已核对 `wrangler.toml` 指向 `worker.js`，配置含 KV/Preview KV 与两个 Durable Object 类。
- 当前不能据此推断是 JS 语法错误、Wrangler 配置错误或 Cloudflare 账户配置错误；未拿到失败日志前不做猜测性代码修改，也不重跑真实模型验收。
- 下一步：取得上述 Cloudflare Build ID 的构建日志（Cloudflare Dashboard/Cloudflare API 授权路径），按真实错误定位；随后在 PR 分支执行 `npm test` 与 `npm run build`，记录结果。PR #377 仍未合并，未触发生产部署。


### 复核提交 `5d3ea81` 的自动检查结果

- 仅追加本交接记录后的新 head：`5d3ea81ef40a510946f2c7d0de890a502433bbba`。
- Cloudflare Pages：`success`，预览 `https://073d8938.zhineng-et5.pages.dev`。
- Workers Builds：仍为 `failure`，新 Build ID `4b8e5288-90da-4e08-a7d1-39c00aee38ea`；GitHub Check Run 元数据仍无错误文本、无 annotations，失败详情只能定位到 Cloudflare Dashboard。
- GitHub Actions `pull_request` workflow runs 查询仍返回 0 条；因此目前没有由该 PR 自动执行的 Node 测试结果，不能把 Pages Preview 成功等同于 Node 测试通过。
- PR #377 仍 open、非 Draft、未合并；本次读取时 `mergeable=true`。没有合并或生产部署。
- 结论：Worker 红叉在追加纯文档提交后仍复现，不能用这次结果判断是 Worker 代码还是 Cloudflare Build 配置导致。必须先拿到 Build ID 对应的 Cloudflare 构建日志；目前 GitHub 连接器接口没有返回该日志，Cloudflare Dashboard 页面也无法通过当前可用读取通道访问。不要为消红叉盲目改业务代码。


## 2026-12-03 — PR #377 Cloudflare Worker Build 诊断校正

- 当前复核 head：`5ec88de9e701264a4711433c65d37f28bb94aa1d`；PR #377 仍 Open、非 Draft、未合并。
- 同一 SHA 的 Cloudflare Pages Preview check `143654787139` 为 success；Cloudflare Workers Builds check `143654875906` 为 failure，对应 Cloudflare Build UUID `11b35f41-c50d-4f4f-8900-4fc33c023b07`。
- 已取回旧 Build UUID `63fbd2bd-8a85-4574-932b-0a22b637fe42` 的真实日志：`npm run build` 明确成功；失败发生在 `npx wrangler preview`，Cloudflare API 返回错误码 `10067`，账户达到 Workers Free 的 100 个 Durable Object namespace 上限。该证据只解释旧 build，不可直接当作当前 UUID 的最终根因。
- 诊断工作流 run [46935169445](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46935169445) 虽 success，但其脚本固定查询旧 UUID，因此没有诊断当前 SHA 的失败构建。已将唯一只读诊断工作流目标更新为当前 UUID，并从 `test-project.yml` 删除重复的旧诊断步骤，避免双重入口与过期目标。
- 当前 Build UUID `11b35f41-c50d-4f4f-8900-4fc33c023b07` 的日志仍待最新诊断 run 实际读取；在此之前根因状态为 **待确认**。不因 Pages Preview 成功或旧 build 的额度错误推断当前 Worker check 已通过。
- 本次变更只修正只读诊断工作流与验收记录，不改 Worker 业务逻辑、不创建/删除 Cloudflare 资源、不触发生产 Worker 变更，也不写入生产 KV。


## 2026-12-03 — AgentOS 分支 CI 触发补强

- 复核 PR #377 的提交 `49947dd9b8cf8c20cab3533e6f2ee920f726176c`：GitHub Actions 查询该 SHA 的 workflow runs 返回 0；该 SHA 只看到只读 Cloudflare 日志诊断 job，未看到 `test-project` 的 Node/Build/设备验收运行。
- 为避免通过 GitHub App 更新临时分支时缺少可追踪的主 CI 证据，`test-project.yml` 的 push 触发范围增加 AgentOS 临时分支 `feat/agentos-unified-cognitive-kernel-20261203`。后续该分支每次 push 将直接触发 Node tests、Build 与既有验收步骤；不依赖 PR synchronize 事件是否被触发。
- 当前只提交这一项触发补强，等待本次新 SHA 的完整 workflow 终态；不能把触发已发生写成测试通过。
- 同时确认当前 Worker Build 的真实失败为 `10067`：账户 Workers Free 的 Durable Object namespace 数量已达 100。`npm run build` 成功，失败发生在 `npx wrangler preview` 资源创建阶段；当前 PR 的 Worker Preview 仍受账户额度阻塞，不得改成生产部署来绕过。


## 2026-12-03 — PR #377 当前状态交接（head 49947dd）

- PR #377：Open、非 Draft、未合并；当前 head `49947dd9b8cf8c20cab3533e6f2ee920f726176c`，分支 `feat/agentos-unified-cognitive-kernel-20261203`。
- 当前 head 的 Pages check `143655948555` success，预览 `https://b618d7ce.zhineng-et5.pages.dev`；只读诊断 Actions job `143655918126` success。该诊断 job run [46935491446](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46935491446) 并非测试 job。
- 诊断 job 读取的 Cloudflare Build UUID `11b35f41-c50d-4f4f-8900-4fc33c023b07` 对应 commit `5ec88de9e701264a4711433c65d37f28bb94aa1d`，不是当前 PR head。该 build 日志显示 `npm run build` 成功，`npx wrangler preview` 失败，Cloudflare API code `10067`：Workers Free 账户达到 100 个 Durable Object namespaces 上限。
- 不可混淆：旧 build 的语法构建成功和资源额度错误，不代表当前 head 的 Worker build 结果；当前 head 尚无可核验的 Node/Playwright 运行结果，也未看到独立 Worker Build check。保留为待验证。
- 当时的下一步：只读定位该 head 对应的 Cloudflare Worker Build（若存在），并获取该 SHA 的 Node/Build workflow 终态；该轮诊断不创建 Worker Preview/DO/KV 资源，也不修改生产环境。若账户额度限制持续存在，记录为外部环境阻塞，不能盲改业务代码。
- 历史状态：当时未执行生产部署，PR 尚未合并；PR #32/#175 的历史冻结标记仅记录当时流程状态，不限制后续按差异审计和回收成果。

## 2026-12-03 — PR #377 完整验收与后续阻塞

- 最新已验收代码 head `db27dce835c2f8e672485eddf9c597dec3a5d9c1`。PR #377 Open、非 Draft、未合并。
- 完整 PR workflow [46936760925](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46936760925) conclusion=success；Node tests、build、Pages Preview、Chromium + WebKit 的 iPhone 14 / iPhone 13 Pro / iPad 9 E2E、GitHub lifecycle E2E、Workbench real GitHub API merge transaction E2E 均通过。
- Workbench E2E 日志验证真实 Worker merge helper 的成功合并路径、CAS 并发冲突保护、main SHA 不变及临时分支清理。
- 同一 SHA 的 Cloudflare Workers Build check 仍 failure，Build UUID `9ac9ea2e-2d03-4b0e-b9cb-3fc5723f8283`；当前 UUID 原始日志待读取。旧 build 的 100 Durable Object namespace 错误不可直接推定为当前失败原因。
- 已修复只读日志诊断 workflow 的证据绑定：按当前 `github.sha` 查询 Workers Builds check，校验 SHA 后解析 Build UUID 并读日志，不再硬编码旧 build。该修改提交后需再检查一次诊断 job 输出。
- 当前阻塞是 Cloudflare Worker Build check，不是 Node/Pages/E2E。当时 PR 处于 Draft，原因是 Worker Build 原始日志和部署策略尚待明确。后续按最新证据回收成果并评估整合；生产发布单独走授权门禁。该记录未授权删除 DO/KV 或变更付费计划；PR #32/#175 仍应参与差异审计。

## 2026-12-03 — AgentOS 入口接入进展与测试计数

- `agentContextBuild()` 当前已用于 Web Chat、Code Mode、Code Assist、OpenAI-compatible `/v1/chat/completions`（tool_calls + plain-text）、Scheduled Tasks。
- Scheduled Tasks 通过 KV key `tasks:<user>` 解析 task owner，并传入 `execTaskPrompt(t, env, taskUser)`；新增 UCK-CTX-008 动态 VM 测试，验证 alice/bob 两个任务只读取各自用户上下文，不交叉注入。
- 入口剩余工作：Feishu 身份显式映射；Dify 外部 Agent adapter 的 trust/capability contract；Issue/Cron Agent 的共享 task/context/budget/checkpoint/trace 接入。
- 代码验收基线 `db27dce835c2f8e672485eddf9c597dec3a5d9c1` 的完整 PR workflow [46936760925](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46936760925)：Node 766/766、Playwright 131/131，Pages Preview、GitHub lifecycle、Workbench real GitHub API E2E 全通过。
- 后续 head `8df01e74a7690639eb356dd79622c0ad86abf5da` 仅包含诊断 workflow/文档变更，尚无该 head 的 CI 运行记录；本次 UCK-CTX-008 加入后需要重新执行 Node/PR workflow。
- Cloudflare Worker Build 对代码基线 `db27dce` 失败，UUID `9ac9ea2e-2d03-4b0e-b9cb-3fc5723f8283` 的当前构建日志待取证。诊断 workflow 已改为按当前 SHA 动态解析 check/run，不再硬编码旧 Build UUID；必须以实际运行结果确认修复。


## 2026-12-03 — Cron Issue Agent 30 分钟调度接入

- Issue Agent 现状审计：`.github/scripts/issue-agent.mjs` 通过 automation/login token 调用 Worker `/v1/chat/completions`，因 OpenAI-compatible 入口已接入 `agentContextBuild()`，可复用同一用户长期记忆；仓库 tree/blob 快照由脚本只读读取，模型只分析，不直接写代码。
- 每轮只 claim 一个最早的 `bot:ready` Issue；限流/超时会回到 `bot:ready`，仓库上下文不完整时不会标记 done。
- PR 分支已增加 `schedule: */30 * * * *`，并将 schedule 事件路由到同一单 Issue job。Schedule 仅在默认分支执行，因此 PR 合并前不会自动触碰真实 Issue；保留 concurrency 防止并发轮次。
- 新增 workflow contract test，需在最新 PR CI 中验证；Issue Agent 仍待补统一 task_id/checkpoint/trace/预算元数据，不能宣称完整 AgentOS 生命周期已完成。


## 2026-12-03 — PR #377 当前 head `cb4dd256` 测试与 Preview 验收
- 用户同意通过已合并启用的 PR #77 controlled relay 调度当前 PR #377 head `cb4dd25618d927515f7dd1224d11199849c7c750`；评论 ID `7356467098`，只触发测试工作流，不含生产部署。
- Relay dispatch run [46954087093](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46954087093) success：768/768 Node tests、0 fail、0 skipped；`npm run build` success。UCK-CTX-008 动态 owner 隔离与 Cron schedule/单 Issue/失败回队列回归均 PASS。
- 同一 head 的 PR workflow [46947503644](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46947503644) success：四设备 Playwright 132/132，Pages Preview HTTP 200 + 连续两次 ready，GitHub lifecycle E2E 与真实 GitHub API Workbench merge transaction E2E 均通过。Branch Preview run [46947607812](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46947607812) success。
- Pages preview `https://d9bd1f31.zhineng-et5.pages.dev` success。Worker Build 当前 UUID `3ce77e10-c27d-4682-b14f-94a5b52c9306` 尚在 in_progress；前一 Build `60d34552-9781-4fa3-8a97-84f30880ccce` 已取到日志，`npm run build` 成功但 `npx wrangler preview` 因 Cloudflare Free 100 Durable Object namespace 限额（10067）失败。不得把前一 Build 的结果套用到当前 Build。
- PR #377 仍 Open/非 Draft/未合并；无生产部署；真实模型跨入口验收未重复执行；冻结 PR #32/#175 未修改。


## 仓库统一工作规则（当前有效）

所有功能项固定按以下顺序执行，禁止重复造轮子、重复验收或长期停留在已通过事项：
1. 检查历史验收记录：先查 `ACCEPTANCE.md`、交接文档、历史 PR/Actions 结果，提取已有实现、测试证据、失败原因和未完成边界。
2. 检查 main 实现：确认主支已有代码、入口、测试和文档，避免重复实现。
3. 检查所有相关 PR/分支：比较文件差异与提交关系，识别可复用实现、重复实现、冲突和仍有效的任务级限制；不重复整合同一改动。
4. 只补真实缺口：仅对证据证明缺失或不符合验收条件的部分做最小修改，不为了“推进”而增加重复功能。
5. 验证通过后及时整合：在目标 PR 最新 head 上完成适用的测试、构建、预览和端到端验收；失败则读日志、修复后复验。验证通过的独有成果应及时整合到指定工作主线，不因历史 Draft/冻结标签而搁置；合并 main 按当轮用户指令与仓库门禁执行，生产部署另行授权。
6. 更新交接文档：工作分支整合后记录目标工作主线和整合 SHA；如合并 main，再核对 main 合并提交和状态；如生产发布，再记录独立发布证据。将完成清单、证据链接、未完成项及下一项同步到权威文档。

**记录原则：** `ACCEPTANCE.md` 是逐项完成状态与验收证据的唯一权威清单；其他 Markdown 保留本规则，并链接/引用权威清单，不另造互相冲突的进度表。历史记录不删除，但必须用最新带 SHA 的验收记录明确覆盖旧的“待验收/未整合”状态。Draft/冻结状态不排除 PR 内容参与查重和成果回收，也不自动改变 PR 状态；应按最新 base/head 逐项核对，已覆盖内容去重，独有且验证通过的成果及时整合。合并 main 和生产部署分别遵循当轮用户指令及各自授权门禁。


## 2026-12-03 — 第 2 项结构化输出契约已合并 main

- **状态：完成并已合并。** PR #376 已于 2026-12-02T19:57:08Z squash merge；main merge SHA：`5d75fcc4965e00cfc5814788b4e8a812edd3ae3c`；PR head：`ba5311cfa6488559b7137dfd1e31e21474a19be3`。
- 代码验收 head `d8f6b80d5d6628e3c70f151e66e72505f39a6d76` 的 PR 事件 Run [46941760724](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941760724) success：21 个主要步骤全部通过，包括 Node tests、Build、Pages Preview、Chromium readiness、iPhone 14 Chromium/WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit、secret canary、GitHub branch/PR lifecycle E2E 和 Workbench merge transaction E2E。
- 合并前最后一个提交 `ba5311c` 仅改动 9 个 Markdown 文件，没有改动源码或测试实现。该 head 的分支预览 Run [46956344429](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46956344429) success：763/763 Node tests、Build、独立 Pages Preview HTTP 200、Playwright readiness 连续两次通过；预览：`https://82a0f70c.zhineng-et5.pages.dev/`。
- 因 `ba5311c` 相对完整 E2E 验收 head `d8f6b80` 的差异严格限于 Markdown 文档，四设备、GitHub lifecycle 与 Workbench merge transaction 证据仍适用于相同源码。针对文档提交自动启动的重复 PR E2E Run [46956306843](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46956306843) 在合并时仍处于 in_progress；不把它记为通过，也不让这次重复运行阻止已完成源码项进入 main。
- **已整合的结构化契约范围：** Task Manifest（Stage 1，PR #367）已在 main；本次 PR #376 完成 Edit Proposal、Versioned Verification Result、Delivery Evidence、Agent Tool Definition / tool_choice / Tool Call schema 及其持久化/调用路径约束。没有另建模型列表或引入新框架。
- **外部检查说明：** Cloudflare Workers Builds check 在 `d8f6b80` 和文档提交 `ba5311c` 上均显示 failure，Cloudflare GitHub App 摘要只给出 Build ID、无 annotations/失败原因；它不是仓库 test-project 的 Build 步骤，也不在当前读取到的 main ruleset 必需检查列表中。未把它伪报为通过；仓库自身 Build、Pages Preview 与完整 PR E2E 均有独立成功证据。
- 本次合并只表示代码进入 main；不记录为已手动执行 Worker 生产部署。合并后的主支 Actions/Cloudflare 自动部署状态需按实际结果另行记录。

**防重复规则：** 本项已销项。后续只在发现新的、可复现的真实缺口时重开，不重复实现、不重复跑已完成验收；下一项开始前先检查本清单、main 和相关 PR。


### 合并后主支验证补充（2026-12-03）

- 合并 SHA `5d75fcc4965e00cfc5814788b4e8a812edd3ae3c`：Cloudflare Pages check success（预览 `https://1fe18201.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `cfb351f1-5d51-4077-a1f7-b344427cd762`，Version ID `f77f5abc-879a-4f4b-ba0d-99d4433215f5`。
- 合并后交接文档提交 `1c5a2a8df7b9bb54de1dffdcd69dbc1bbc271343` 的 main push test-project Run [46958170058](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46958170058) success：763/763 Node tests、0 fail、0 skipped；Build checks success；secret canary 扫描 11 个输出文件通过。该 push 事件不执行 PR-only 四设备与 GitHub lifecycle/Workbench transaction E2E；这些 E2E 已由 PR head `d8f6b80` 的 Run [46941760724](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941760724) 完整通过。
- 同一交接文档提交 `1c5a2a8`：Cloudflare Pages check success（`https://addda698.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `b1f116f5-805a-4db9-8c04-344c1b6cf9ea`，Version ID `73083b41-a570-423f-ae46-03283d8905b1`。
- 以上记录区分 PR 完整 E2E、main push Node/Build 与 Cloudflare 构建检查；不把 push 事件下 skipped 的设备测试写成 passed，也不把 Pages 预览 URL 当作生产健康探测。


### 合并后主支验证补充（2026-12-03）

- 合并 SHA `5d75fcc4965e00cfc5814788b4e8a812edd3ae3c`：Cloudflare Pages check success（预览 `https://1fe18201.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `cfb351f1-5d51-4077-a1f7-b344427cd762`，Version ID `f77f5abc-879a-4f4b-ba0d-99d4433215f5`。
- 合并后交接文档提交 `1c5a2a8df7b9bb54de1dffdcd69dbc1bbc271343` 的 main push test-project Run [46958170058](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46958170058) success：763/763 Node tests、0 fail、0 skipped；Build checks success；secret canary 扫描 11 个输出文件通过。该 push 事件不执行 PR-only 四设备与 GitHub lifecycle/Workbench transaction E2E；这些 E2E 已由 PR head `d8f6b80` 的 Run [46941760724](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941760724) 完整通过。
- 同一交接文档提交 `1c5a2a8`：Cloudflare Pages check success（`https://addda698.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `b1f116f5-805a-4db9-8c04-344c1b6cf9ea`，Version ID `73083b41-a570-423f-ae46-03283d8905b1`。
- 以上记录区分 PR 完整 E2E、main push Node/Build 与 Cloudflare 构建检查；不把 push 事件下 skipped 的设备测试写成 passed，也不把 Pages 预览 URL 当作生产健康探测。


## 2026-12-03 — AgentOS PR #377 合并交接（最新状态）

- PR #377 已合并至 main：最终验收 head `4119319d1366baf58164052f544c731561c679f3`，merge commit `90e5113ef83fc1264dfae59f3e9ce7f21c60431a`。不再将 #377 作为待合并 PR，也不另开重复分支。
- 完整 PR 验收 run [46976555366](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46976555366) success：776/776 Node tests、Build success、四组设备每组 33/33、secret/output scan 22 个文件、GitHub lifecycle E2E、Workbench merge transaction E2E 全通过。
- 独立 Pages Preview run [46976594896](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46976594896) success，HTTP 200 与 Playwright readiness probe 通过。
- 合并后 main push run [46979098198](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46979098198) success：Node tests、Build checks、浏览器真实启动 smoke 通过；push 事件跳过 PR-only 四设备和 GitHub API E2E，这些以完整 PR run 为证据。
- 合并后 main Workers Builds check success：Build ID `b8eb45ca-8e5f-4533-94f4-503b0f70c8ec`，Version ID `0353c54d-faaf-426b-a78c-3db1d085470b`。Cloudflare Pages 对 merge commit 的构建检查当时仍 in_progress；未取得独立 HTTP 200 探测，不把 Build success 写成线上健康。
- PR head Workers Builds check failure（Build UUID `aaedd5cc-6af3-465a-8ca1-a49772e98fde`）；早期诊断曾发现 Free 账户 100 DO namespaces 错误码 `10067`，但本次失败 build 的完整日志未重新取得。主支 Worker Build success 与 PR Preview 失败分开记录，不因 preview 配额问题修改业务逻辑或重复创建 DO/KV。
- 下一阶段不是重做共享 ContextBuilder：先补 Feishu open_id→稳定账号 user_id 显式映射和跨入口纠正验收；随后处理 Dify external-agent trust/capability/user mapping；最后补 Issue/Cron Agent 的结构化 task_id/checkpoint/budget/trace 生命周期。每项先查历史验收、main、相关 PR，再补真实缺口；验证通过后及时整合独有成果并更新文档；合并 main 按当轮授权执行，生产部署另行授权。
- PR #346 已销项；不重跑其 PR-only E2E，除非出现新的可复现缺口或相关代码变化。



## 2026-12-03 — AgentOS 交接：PR #389 Feishu 身份绑定完成

### 已完成
- PR #389 `feat/feishu-identity-binding-20261203` 已 squash merge，main commit `d9478757eb752efb511f172945d2da39bb0ae8fe`。
- 验收 head `44d562ca7a29029e9e47482eaf4f30efc4704b0c`；完整 test-project Run [46986315583](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46986315583) success：793/793 Node tests、Build、secret canary、Pages Preview readiness、iPhone 14 Chromium/WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit、GitHub lifecycle E2E、Workbench merge transaction E2E 全部成功。
- 独立 Pages Preview Run [46986352825](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46986352825) success，`https://876d6af4.zhineng-et5.pages.dev` HTTP 200。
- Feishu binding 复用现有 `CODE_CLAIMS` DO，不新增 namespace/KV；单次哈希绑定码、DO transaction 双向唯一、私聊 redeem、解绑、过期/重放/冲突 fail-closed、未绑定时长期记忆隔离、Bearer-only API 和日志脱敏均已实现。

### 未完成/需如实保留
- PR head Workers Builds check failure，Build UUID `69633f93-1260-48f9-86eb-b43eb327e465`；GitHub 摘要无具体错误日志，根因未确认。不可直接归因为历史 DO namespace 限额。
- PR head Pages check 在当时仍 in_progress，但独立 Pages Preview 已通过；main push test-project Run [46988519519](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46988519519) 在记录时仍运行，Node/Build 已过，后续状态需再查。
- 未取得 Worker/Pages 生产独立 HTTP 健康探测；合并不等于生产健康验收通过。

### 下一项
- 聚焦 Dify external-agent adapter：先查 main 实现和相关 PR，再确定 trust boundary、capability declaration、用户身份映射、工具授权与失败隔离的真实缺口；沿用 Worker 现有工具策略，不新增平行工具系统。
- Dify 完成后再推进 Issue/Cron Agent 的统一 task_id、checkpoint、budget、trace 与幂等恢复契约。
- 遵守固定闭环：历史验收 → main → 相关 PR → 最小修复 → 测试/预览/真实验证 → 通过即合并 → 文档同步。失败先查原始日志；同一批次原子提交，禁止逐文件制造重复 Actions。


## 2026-12-03 — 下一项：Dify adapter trust boundary（PR #385）

### 已审计的真实缺口
- main 旧代码在 `/api/agent/tool/*` 使用 `AGENT_OPEN` 默认开放回退：只要 `AGENT_USER` 存在且 `AGENT_OPEN !== "0"`，无 Authorization 请求就能以固定账号调用待办/笔记工具。
- `/api/translate` 同样允许无 Authorization 匿名翻译（限制 2000 字），存在被滥用的上游模型/翻译额度风险。
- 旧 `/api/agent/cron/run` 接受 GET；Dify 工具服务身份固定映射到 `AGENT_USER`，不等于 Dify 终端用户身份。

### PR #385 当前整改内容（待当前 head 测试）
- 延续 `fsToolPolicyCheck()`：精确 FS_TOOLS 对象、args object、拒绝未声明顶层参数，门禁位于确认和 side effect 之前。
- 新增 Dify capability table；Agent API 只接受 POST + Authorization Bearer；移除匿名 fallback；服务主体映射固定 `AGENT_USER`；todo/note destructive 操作与 Agent Chat 需要账号级身份；翻译不再接受匿名或 body token。
- OpenAPI `/openmanus_tools.yaml` 声明 HTTP Bearer security；Dify user ID 不作为认证身份，body.user_id 不得切换账号。
- 新增 Dify trust boundary 11 个测试；当前 head 的完整 Node/Build/Preview/真实 Worker 验证尚未完成，不得宣称 PASS。

### 继续执行
- 当前 PR #385 分支需与最新 main 衔接后执行完整测试；失败必须读取对应 job 日志修复，禁止重复派发相同 SHA 的失败 workflow。
- 通过后合并并在 ACCEPTANCE / AgentOS 架构 / 本交接文档记录最终 SHA、测试数量、Preview 和 Worker 实际状态。第 3 项只有任务级 repo/ref/path/network policy 与反绕过证据齐备才可核消；当前仍为整改中。


### PR #385 — CI 失败根因已定位

- Run `46989977493` job `143853994331`：810/811 通过，唯一失败 `TOOL-POLICY-007`，错误 `fsAgentExec is not defined`。
- 原因：测试 harness 定位 `const fsIsWrite` 时从 executor 函数内部搜索，实际 helper 在函数之前，切片范围错误导致 VM 未定义 fsAgentExec。
- 已仅修测试 harness，改为从 helper 的文件级位置截取至 `fsAgentRun` 前，并注入 pending storage stub。不要重跑旧 SHA；以修复后的新 head 执行测试。

- 第二轮新 head CI 暴露出修复提交本身的转义错误：VM 拼接字符串写成双反斜线 `'\\n'`，导致 `Invalid or unexpected token`。已定位为测试源码转义问题，继续只修测试夹具，不动 Worker 业务逻辑。


## 2026-12-03 — PR #385 身份字段补强与中间 CI 证据

- `6127278d659a3e292eb20f50c048db8c5b273dcf` 的 Node 测试 811/811、0 fail、0 skipped，Build checks success；Run [46990919167](https://github.com/tianxinyuan881/openmanus-gateway/actions/runs/46990919167)。该完整 PR workflow 后因 PR 更新被取消，设备/lifecycle E2E skipped，不可标记完整通过。
- 并行 Pages Preview Run [46990991333](https://github.com/tianxinyuan881/openmanus-gateway/actions/runs/46990991333) 已 deploy success 且 curl HTTP 200，Playwright readiness probe 尚未完成。
- 随后发现测试 DIFY-BOUNDARY-003 允许把 user_id 放在请求体中但仅验证业务函数接收的 owner 参数。已在 PR 分支加强：Agent tool 与 translate 对 user_id/account_id/owner_id 一律 400；测试确保拒绝先于副作用。该新 head 的测试与预览必须重新执行。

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

本文件继续记录 AgentOS 当前真实进度和 P0 阻塞；新路线不覆盖或跳过当前验收。PR #385 的文档 head a3076e351049111d1a5bb44c6fc253dfab7c4fae 对应 Run 46999065895 已成功；独立 Workerd Runtime Run 46998530838 为 cancelled，不能记为通过。Cloudflare 远程 Worker Preview 仍受 Workers Free Durable Object namespace 100 个上限（错误 10067）阻塞。先完成现有 AgentOS/Runtime 验收，再进入 ACP 设计。


---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md 2026-12-06): prior AI Team / Agent Infrastructure terminology

> The following dated text records an earlier framing only. Current product terminology is: Total Agent is the single product master gate; AgentOS is one Agent's cognitive kernel; the eight modules are technical capabilities; P0–P7 are build priorities. Do not use this historical snapshot to redefine current product layers or roadmap.

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and the P0–P7 roadmap)

本节明确覆盖本文件此前追加的“Agent Infrastructure 是产品主线/近期首要战略工作”表述；此前内容保留为历史讨论记录，不再作为当前执行优先级。

**聚合体当前主产品是 Total Agent orchestration：让用户合法连接自己拥有或获授权使用的多个 AI、Agent 与 Runtime，并让它们围绕同一任务完成规划、分工、上下文交接、协作、互审、验证和交付。** 不是先建设通用 Agent Registry、开放网络或 Marketplace。

Historical statement from 2026-12-03: the former AI Team / Agent Infrastructure product hierarchy is superseded. Current product layers and terminology are owned by GLOBAL-PRODUCT-ARCHITECTURE.md; this text is retained only as a dated decision record.

当前路线：P0 收尾现有 AgentOS/Workbench 与既有承诺；P1 盘点现有连接器并验证官方 OAuth/API Key/本地 CLI 或 Runtime 接入；P2 做至少两个不同模型或 Agent/Runtime 的真实协作闭环；P3 补团队记忆、权限、审计、取消、恢复、成本和人工审批；P4 抽象 Manifest/Capability/互操作协议；P5 再评估 Registry、开放网络和 Marketplace。

连接边界：网页订阅（如 Plus/Pro）不自动等于第三方 API 权限。必须区分官方 OAuth、官方 API、CLI 订阅认证和本地 Runtime；逐供应商验证支持方式、计费、权限与条款。不得把浏览器 Cookie、网页会话或密码当通用 API。

本文件保留 12 月 1 日历史快照；本节为 12 月 3 日之后的新交接方向，历史验收状态以带 SHA 的原记录为准。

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
