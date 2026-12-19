# 开发链路状态与跨对话交接基线

## 2026-12-19 当前 CI、合并部署与汇报规则（最高优先级）

1. **PR CI 只运行变更相关测试。** 使用 base-to-head 变更清单选择 L1/L2；纯 Markdown 文档变更标记为 DOCS_ONLY，不运行代码测试。未知/无法映射的代码变更仍 fail-safe 执行完整相关测试集，不得静默漏测。
2. **全量测试在合并后 main 验证。** main push 验证负责完整测试；全量测试不作为 PR 合并阻塞项。PR 的变更相关测试与必须适用的负向门禁必须通过。
3. **条件化验证。** L4 四设备矩阵只对前端/UI 变更运行；非前端变更不强制、不手动覆盖触发。OIDC 验证只针对 Runner 链路变更；普通任务的 task-bound Runner 日志投递仍按其运行时契约执行，不把它误称为 PR OIDC 验证。其他不适用项直接 SKIPPED/NOT_REQUIRED，不列为断点或待办。
4. **常规代码变更预授权。** 相关测试与适用负向门禁通过，即构成用户对该 PR 合并及相应生产部署的持续预授权，不逐轮请示。执行前必须核对 PR head、base 与当前 main 的精确 SHA；HEAD 漂移或负向门禁失败时暂停，重新核对/修复后再继续。普通测试通过不能覆盖负向门禁失败。
5. **汇报只报结果。** 只报告实现/提交/合并/部署结果、精确 SHA、适用测试与 Actions 证据、实际断点；不叙述检索、浏览或排查过程。SKIPPED/NOT_REQUIRED 只在确实影响验收判断时说明。

本规则覆盖此前“每次合并和生产部署分别逐次请示”的通用旧条款。涉及 Secret 明文、破坏性资源删除、账户/凭据安全边界或核心架构不可逆变更的操作，仍遵守各自专门安全门禁。


> **Document ownership (2026-12-07):** This file owns engineering execution, branch/PR workflow and cross-conversation handoff only. Product decisions belong to GLOBAL-PRODUCT-ARCHITECTURE.md; eight capability-module boundaries to CORE-CAPABILITY-ARCHITECTURE.md; the only P0–P7 priority sequence to AI-TEAM-ROADMAP.md; architecture-to-code mapping to ARCHITECTURE-VERIFIED-GAP-REGISTER.md; acceptance evidence to ACCEPTANCE.md; AgentOS cognition and AG audit/governance design to their respective specialist documents. This handoff must link to those authorities rather than redefine them.

> 更新时间：2026-12-04  
> 权威基线：main `998283bf28118d6bb8a95ea8d85b3e54d7331ea7`  
> 用途：新对话、分支 Agent、代码执行 Agent 接手时，先读取本文件，避免把“日常开发可继续”误判为“所有验收/部署门禁已解除”，也避免因重复诊断造成返工。  
> 本文件记录可复核的工程状态，不替代代码、workflow、Actions 和真实运行证据。

## 1. 当前总判定

**日常项目开发链路可继续；全量验收、Preview、真实 Runtime、Cron 和 Cloudflare 资源验证并未全部解锁。**

可直接继续：
- 读取仓库、分析需求、查历史验收与现有 PR/分支；
- 在独立临时分支编码、提交、推送、创建/更新 Draft PR；
- 运行不依赖新增工具安装的 Node tests、依赖无关测试和 Build；
- 使用本地 mock / simulator / 可替换适配层推进功能与契约测试；
- 对已有失败读取真实 Actions Job/Logs，最小修复并在同一隔离分支复验。

不能据此推断：
- Browser / GitHub API E2E 已执行或通过；
- Pages Preview 已部署、HTTP 200 或浏览器 ready；
- Local Worker Runtime、真实 Cloudflare DO/KV 已验证；
- Cron Issue Agent 已获准执行真实 Issue 外部副作用；
- 所有项目阻塞已清零，或生产部署已完成。

**不得把 SKIPPED、BLOCKED、NOT RUN 写成 PASS。** 每项必须标注适用 SHA、workflow/run、job 结果和验证类型。

## 2. 当前可复核基线

### main
- main SHA：`998283bf28118d6bb8a95ea8d85b3e54d7331ea7`（本次文档更新的起点）。
- 仓库默认分支为 `main`。
- 日常开发不需要等待 PR #403 合并，也不需要为普通 Node tests / Build 打开全局安装冻结。

### PR #403（UEAP Workbench pilot）
- PR：[#403](https://github.com/tianxin1300/openmanus-gateway/pull/403)，Draft，未合并，未生产部署。
- head SHA：`9a148b3dcebefac36cb08da79b35d0b1f63f044b`。
- 与本次核对时 main 比较：48 commits ahead、0 behind；mergeable，状态 clean。后续状态必须重新查询，不能永久沿用该数字。
- 对应 Actions Run [47351840402](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47351840402)：Node tests 834 passed / 0 failed / 0 skipped，Build 成功，installation-freeze status 成功。
- 同一 Run 中 Browser / GitHub API E2E 为 skipped；因此不能宣称浏览器 E2E、Pages Preview E2E 或真实 Worker Runtime E2E 通过。
- PR #403 的 Cloudflare E2E workflow 已在分支中保留 main 的全局安装冻结保护，同时保留该试点所需 CODE_RUNNER DO binding / migration 配置；相关配置测试已纳入 Node tests。
- PR #403 还增加 UEAP Workbench 持久化 fail-closed 测试：task received、model call intent、model call result 任一持久化失败，必须在下一步之前停止。
- PR #403 包含 `worker.js` 的既有授权试点改动；这不构成后续对话修改冻结范围的通用授权。未经明确授权，不继续改动冻结文件或冻结 workflow。

## 3. 全局安装冻结：具体影响与非影响

全局安装冻结是对**安装新工具、依赖和真实外部执行环境**的保护，不是停止整个软件开发。

| 工作类型 | 冻结期间状态 | 正确做法 |
|---|---|---|
| 代码阅读、架构分析、文档更新 | 可继续 | 直接执行 |
| 临时分支编码、commit、PR | 可继续 | 隔离分支，先查历史和文件所有权 |
| 已有依赖可运行的 Node tests | 可继续 | 使用仓库现有环境 |
| 依赖无关 Build / verify | 可继续 | 记录准确 SHA 和 Run |
| 需要新安装工具的测试 | 受限 | 先判断是否可用现有 runner、mock 或本地工具；不要擅自解除冻结 |
| Browser / GitHub API E2E | 当前受冻结条件控制 | 记录 skipped，不得冒充通过；继续可运行的本地契约覆盖 |
| Pages branch Preview | 当前受冻结条件控制 | 不把“代码可构建”写成 Preview 已部署 |
| Local Runtime E2E | 双条件门禁 | 需 `GLOBAL_INSTALLATION_FREEZE=false` 且 `AUTOMATION_BUILD_ENABLED=true`，并由 workflow_dispatch 启动 |
| Cloudflare 真实 DO / KV / Worker E2E | 受真实资源与冻结保护 | 开发期用模拟/适配层；真实资源验收按用户既定阶段统一安排 |
| Cron Issue Agent | 真实外部副作用受门禁保护 | 不为普通开发擅自启动定时处理 |

### 关键 workflow 入口
- `.github/workflows/test-project.yml`：`fast-validation` 可执行 Node tests / Build；Browser + GitHub API E2E 的 `test` job 受 `GLOBAL_INSTALLATION_FREEZE == 'false'` 条件控制。冻结状态报告 job 不是 fast-validation 的前置阻断。
- `.github/workflows/verify-project.yml`：dependency-free tests / Build 路径；仍需 runner 已提供所需 Node 版本。
- `.github/workflows/deploy-branch-preview.yml`：Preview 部署受全局冻结条件保护。
- `.github/workflows/workbench-local-runtime-e2e.yml`：必须同时满足全局冻结关闭和 `AUTOMATION_BUILD_ENABLED=true`，并手动 dispatch。
- `.github/workflows/code-auto-debug-cloudflare-e2e.yml` / `.github/workflows/workbench-cloudflare-e2e.yml`：真实 Cloudflare 资源路径受保护；不能用 mock 测试结果替代。
- `.github/workflows/cron-issue-agent.yml`：schedule / dispatch 会处理真实 Issue、评论/标签并上传日志；这是有外部副作用的自动化，不是普通测试开关。
- `.github/workflows/installation-environment-prepare.yml`：环境准备/安装动作要求冻结关闭和单次明确授权；不得为方便开发自动开启。

> 每次执行前必须读取 main 当前 workflow 文件，因为门禁可能变化；以上是 2026-12-04 核对结论，不是永久不变的代码事实。

## 4. Cloudflare 资源配额的开发边界

- Cloudflare KV 配额与 Durable Objects namespace 上限不应阻塞架构开发。
- 开发期间优先使用本地存储、模拟 DO、契约测试和可替换 adapter；接口与持久化语义应保持可迁移。
- 真实 Cloudflare KV / DO namespace 启用、部署和远程验收，可以推迟到整体架构接近闭环时统一处理。
- 不得为让 CI 变绿而删除真实资源验证、绕过配额错误，或把模拟结果写成真实资源通过。
- 真实资源遇到配额错误时，记录原始错误码、Build UUID、Run、SHA 和影响范围；继续做不依赖该资源的工作。

## 5. 每次新对话 / 新 Agent 接手的强制步骤

1. **先读认知**：本文件、`AGENTOS-COGNITIVE-ARCHITECTURE.md`、`AGENTOS-AUDIT-GOVERNANCE.md`、`WORKBENCH-HARD-CONSTRAINT-AUDIT.md`，以及目标模块的路线图 / ACCEPTANCE / handoff。
2. **核对 main**：读取当前 main SHA 和相关 workflow 当前内容；不能只依赖聊天记忆或旧 Run。
3. **核对已有工作**：查 open PR、Draft PR、分支、commit、Actions 和历史验收；检查文件所有权及重叠修改，避免重复实现或覆盖新文档。
4. **定义本轮边界**：写清目标、非目标、允许修改文件、冻结文件、外部副作用和验收类型。
5. **只补真实缺口**：已有实现和有效证据不重复造轮子；旧记录与新证据冲突时，以当前 main / 精确 SHA / 新鲜 Actions 为准，并保留历史记录。
6. **先做可运行验证**：运行适用 Node tests / Build；能用本地模拟继续的，不因远程资源门禁停工。
7. **真实 E2E 分层**：明确区分 unit/contract/mock、Browser E2E、Pages Preview、真实 Worker Runtime、真实 Cloudflare DO/KV、生产健康检查。每一层单独记录 PASS / FAIL / SKIPPED / BLOCKED / NOT RUN。
8. **失败先查日志**：读取失败 Job 的完整日志和步骤，不得重复派发旧 Run、盲目重试或凭猜测连续修改 workflow。
9. **通过及时交付**：目标验收完成后按仓库规则更新 PR；满足合并条件就及时合并，不无故堆积。未满足门槛则保留 Draft 并明确唯一剩余阻塞。
10. **合并后闭环**：记录 merge SHA、主支验证 Run、部署 Run、线上 HTTP 200 / 健康探测和文档更新；未做的项目明确写未做。

## 6. 统一状态用语

- `IMPLEMENTABLE`：可继续编码。
- `FAST_VALIDATION_PASS`：适用的 Node tests / Build 已在精确 SHA 通过。
- `E2E_SKIPPED_BY_FREEZE`：E2E 因冻结条件未运行，不是失败，也不是通过。
- `PREVIEW_NOT_VERIFIED`：没有当前 SHA 对应的 Preview + HTTP/browser 证据。
- `RUNTIME_NOT_VERIFIED`：真实 Worker Runtime 未完成验收。
- `EXTERNAL_RESOURCE_DEFERRED`：真实 KV/DO 资源按架构阶段延后。
- `EXTERNAL_SIDE_EFFECT_REQUIRES_AUTHORIZATION`：Cron / Issue 等真实外部动作未获本轮明确授权。
- `MERGED_AND_DEPLOYED`：只有 merge SHA、部署证据和线上健康探测齐全时才能使用。

状态必须逐层表达；不能用单一“已完成”覆盖多层证据。

## 7. 不可违反的协作约束

- 不得因为某个远程 E2E 被门禁跳过，就停止所有普通开发。
- 不得为了让某个 Run 全绿而擅自解除全局安装冻结、打开自动化构建、启动 Cron 或创建真实 Cloudflare 资源。
- 不得让用户去找助手本应读取的 Actions 日志、分支差异或现有实现。
- 不得重复查询同一个旧 Run 冒充推进；每次新提交都绑定新的完整 SHA 和对应 Run。
- 不得把分支测试通过说成 main 已合并、生产已部署或线上健康。
- 不得覆盖比分支更新的 main 文档；先同步 main，再以最新版本为底追加。
- 不得擅自修改用户明确冻结的文件 / workflow；本文件不扩大任何既有授权。
- 不得因认知文档更新就宣称代码执行协议、统一审计链或全入口 UEAP 已实现。

## 8. 交接结论

截至本次核对，正确的工作方式是：**继续正常项目开发；在不打开高风险全局门禁的前提下，把本地实现、契约测试、Node tests 和 Build 推进到可合并状态；将 Browser / Preview / Runtime / 真实 Cloudflare 资源 / Cron 作为独立验证层，按授权与资源条件处理。**

新对话必须先读本文件并核对当前 main 与 PR 状态。若实际 workflow、SHA 或 Actions 证据已变化，以最新仓库事实更新本文件，不得照搬旧状态。



## 2026-12-04 执行边界纠偏（覆盖本文中与之冲突的旧快照）

本节是当前有效规则；若本文较早章节仍写有“安装冻结期间只读”“禁止所有 Actions”“Build 可继续”或“Preview 一律受安装冻结阻断”等相反表述，以本节和仓库当前独立开关为准，并在后续维护中逐步清理旧快照。

1. **正常开发不冻结。** 可以继续读取、分析、编码、静态检查、提交、推送、创建/更新临时分支与 PR。安装冻结不等于代码只读，不等于禁止提交/推送/PR，也不等于禁止所有 GitHub Actions。
2. **避免浪费，不是禁止执行。** 不重复提交没有实质差异的改动，不对同一完整 SHA、同一测试范围反复启动相同验证；应复用可追溯且仍有效的成功证据。存在实质改动时正常提交；对受影响范围执行必要测试和 Actions。失败先读完整 Job/Step 日志，定位根因后集中修复，再做必要复验。不得把“去重”当成跳过真实回归的理由。
3. **安装冻结只禁止安装。** 禁止新增依赖、lockfile 变更、npm/pnpm/yarn 安装、浏览器/系统组件安装，以及会隐式执行这些安装的步骤。已有 Runner 工具、仓库缓存、浏览器缓存可直接使用时，允许运行无需安装的测试和验证。缺少工具且不允许安装时，只把依赖该工具的层级标记为 ENVIRONMENT_BLOCKED，其他可执行工作继续。
4. **Build 是独立开关。** 当前项目明确禁用 Build；不得运行 npm run build，不得擅自恢复 Build 或触发会执行 Build 的工作流。不能从安装冻结推导 Build 允许，也不能从 Build 禁用推导所有 Actions 禁止。
5. **Preview 与生产部署分开。** 隔离 Pages/Worker Preview 是正常开发验收能力，不是生产部署。已有 Wrangler、Playwright、浏览器缓存和所需凭据时，允许在临时分支部署隔离 Preview 并进行 HTTP/浏览器验证；安装冻结不应仅凭变量状态整体跳过 Preview。缺少实际工具/凭据/远程服务时，准确标记对应验收阻塞。生产部署仍需单独授权。
6. **测试分层与证据。** L1/L2 可执行测试不能被 L3/L4 环境阻塞；每层分别记录 PASS/FAIL/SKIPPED/BLOCKED/NOT RUN 和精确 SHA、Run、Job。Run 创建但 Jobs 为空不代表测试失败或通过，应先调查 workflow YAML/解析/触发条件；不得将空 Job Run 归类为代码测试失败。
7. **状态和历史证据必须准确。** 复用证据必须匹配完整 SHA、测试范围、清单和环境指纹；失败 Run 不写入 PASS 缓存。环境阻塞、外部服务不可用、代码断言失败、workflow 解析失败分别归因。旧交接记录只是历史快照，必须以当前 main、当前 PR head 和新鲜 Actions 证据校准。

固定节奏：核对当前 main/PR 与历史成果 → 找真实未完成项 → 完成相关改动 → 运行变更相关测试和适用负向门禁 → 达标后按持续预授权及时合并并部署 → 合并后 main 全量验证 → 更新权威记录。不得因某个远程环境暂不可用而停止独立可推进的代码实现、架构整改、静态分析和本地逻辑工作。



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


## 2026-12-06 — 架构缺口台账接手入口

新对话/执行 Agent 在读取本文件和 PROJECT-MEMORY 后，必须先读 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)，按其“已核销可复用 / 已实现未集成 / 尚未实现或证据不足”映射选择真实缺口。先检查 main 与相关 PR 的实现、SHA、测试，再决定是否补接入；不得重建已有身份、记忆、Manifest、Capability、task lineage、模型列表、任务存储或验收机制。G0 优先项为统一 Execution Context/UEAP、服务端 Policy Decision/resource scope、Audit Core/Evidence Ledger、任务状态机；PR #399 仍按独立 Workbench 第三项标准推进，不因本台账提前核销。本文档更新不代表代码、测试、合并或部署完成。


## 2026-12-06 交接：ProviderAccount 与多品牌 AI Team 产品认知

当前产品主语已明确：用户绑定自己有权使用的多个品牌 AI 平台账户，由聚合体在授权/额度/条款边界内组织多品牌 AI 完成分工、交接、互审和交付。后续开发不能只完成 provider/model API 轮换就宣称完成多品牌账户接入或 AI Team。

先读 ARCHITECTURE-VERIFIED-GAP-REGISTER.md 第 9 节、CORE-CAPABILITY-ARCHITECTURE.md 第 16 节、AGENTOS-COGNITIVE-ARCHITECTURE.md 对应认知段、AGENTOS-AUDIT-GOVERNANCE.md ProviderAccount 审计映射及 ACCEPTANCE.md 的 COG-PROVIDER-ACCOUNT-TEAM-20261206-001。执行顺序：
1. 在 main 和所有相关 PR 中盘点 Provider/Account/AuthGrant/Credential/Model/Runtime 现有实现、调用路径和历史验收；严禁重复建设。
2. 先完成账户归属与授权生命周期（服务端身份、绑定/解绑、scope、过期/撤销、秘密引用与隔离）。注意：worker.js 的 Feishu fsUSeal() 在 FEISHU_TOKEN_KEY 缺失时退回明文，不能复制到 AI Provider 凭据；必须实现强制加密、密钥版本/轮换和缺密钥 fail-closed。
3. 再完成 Account-aware Model Gateway（模型能力、账户选择、额度/计费归属、同用户授权集内有界 fallback）。
4. 再完成 Team Orchestrator 的跨品牌角色分工、handoff、上下文裁剪、互审、冲突处理和交付。
5. 同步 AG-01/03/04/05/09/10 事件与查询；测试覆盖跨用户、伪造 account ref、撤销、过期、额度耗尽、fallback 绕过和秘密泄露。

认知/文档状态不等于代码实现状态。每个整改必须记录完整 SHA、测试范围和 Run/Job；真实 Provider OAuth/额度或远程 Runtime 无法在开发环境使用时，只标记相应远程层级待验，继续推进本地 Adapter、Mock 授权、静态分析和隔离测试。Draft/临时分支状态不阻断成果回收；具备验证证据的独有成果应整合，合并 main 与生产部署分别按明确授权执行。


源码定位基线（PR #667 base commit 3cd5adc96314b7090d05c47539213338ee278361；worker.js blob SHA 98930ccf9d18c474d8570cf85fc7a44e64e7aa47）：codeLLM() 约第 450 行、fsLLMMsgs() 约第 8248 行、runWorkChat() 约第 9735 行、Feishu fsUSeal() 约第 9326 行。先从这些现有入口与调用关系盘点，不重建模型池/聊天循环；先解决账户身份、强制加密与 ProviderAccount 授权路由。



## OpenAI 官方 ChatGPT 账户接入补充：Sign in with ChatGPT（SIWC）

OpenAI ChatGPT 账户登录必须纳入聚合体 Provider 官方接入矩阵，不能因为它不是通用 OpenAI API Platform OAuth 就将其遗漏。SIWC 有两个独立授权面：

- **身份登录**：OIDC + PKCE，身份 scopes 为 `openid profile email`，用于验证 ChatGPT 身份和关联聚合体本地账户；不授予 ChatGPT 对话访问，也不授予通用 API 权限。
- **ChatGPT Plan Usage**：可选的独立 Responses API scope/consent，仅适用于符合资格的请求和用户额度；不能从身份登录或 Plus/Pro 订阅状态推断已获授权。

**强制运行与凭据边界：** SIWC access/refresh token 的持久化存储必须位于用户控制的本地环境；Plan Usage 请求必须由用户本地 Runtime 或仅由该用户控制的远程 Runtime 发出。禁止把 SIWC token 写入聚合体共享 Cloudflare Worker KV/DO、禁止云端共享代理/跨用户触发、额度池化/转移/转售/分享、账号轮换规避限额。用户后台自动化需明确授权。开源/本地集成路径不自动授权收费或远程托管 SaaS；后者须先取得 OpenAI 对应批准/资格。

**当前状态：** 官方 SIWC 能力已确认；聚合体身份登录和 Plan Usage 均尚未实现。现有 ProviderAccount API Key 路径继续并行，不得将 SIWC token 塞入 API Key credential store。代码整改必须由用户控制的 Local Runtime 持有 token，并通过受限任务桥接与云端 AgentOS 协作。

官方依据：
- https://developers.openai.com/siwc/quickstart
- https://developers.openai.com/siwc/token-sharing-open-source
- https://openai.com/policies/sign-in-with-chatgpt-terms/（2026-11-04 生效）


## Meta AI brand coverage and Meta Model API authorization boundary (2026-12-06)

Meta AI is included in the supported-brand inventory, with two distinct products/paths:

1. **Consumer Meta AI:** users access meta.ai and Meta apps with an existing Meta Account. Public official materials do not document a third-party OAuth grant for an external AgentOS to consume a user's Meta AI entitlement, saved history, or app session. Do not equate Facebook Login with Meta AI model authorization; do not collect passwords, scrape cookies, or reuse browser sessions.
2. **Meta Model API:** Meta separately offers a developer API for designated Meta models (including Muse Spark). It uses a Meta/Managed Account plus billing and API key; it is not the consumer Meta AI login/subscription.
3. **Terms gate:** Meta Model API Terms restrict key sharing and prohibit providing the Services/keys through a model aggregator, API gateway, proxy or similar service unless Meta expressly authorizes it in writing. Thus 聚合体 must not accept Meta Model API keys into the shared ProviderAccount/Gateway until written Meta authorization explicitly covers aggregator/gateway use.
4. Meta's AUP restricts automated agents that evade oversight or safeguards; any future approved integration must retain user authorization and human oversight.

**Current gap/status:** consumer Meta AI account connection and model access are not implemented; Meta Model API is officially documented but gated on written aggregator authorization. No Meta key/session is accepted by the current Gateway.

Official sources:
- https://ai.meta.com/meta-ai/assistant/
- https://dev.meta.ai/help
- https://dev.meta.ai/help/accounts-and-login/sign-up
- https://dev.meta.ai/legal/terms-of-service
- https://dev.meta.ai/legal/acceptable-use-policy


## Provider 多品牌覆盖矩阵交接（2026-12-06）

本轮将品牌接入可行性矩阵扩展到 API Key、官方 OAuth、订阅计划 Key、Local Runtime、WIF、消费者账户及聚合器条款限制。权威矩阵位于 PR #721 的 `PROVIDER-AUTH-CAPABILITY-MATRIX.md`；PR #667 的产品愿景、AI Team 路线、核心能力架构和架构缺口台账已同步对应产品认知。

**当前状态：研究/架构记录已更新，未新增 Provider 实现或验收。** 现有十个 API-Key adapter entry 不能直接作为十个独立模型品牌或十家真实账户验收通过的数字；Cerebras 是推理平台而非独立模型所有者品牌，其新 adapter 的真实账户/模型调用验收尚未完成。下一批候选是 Alibaba Cloud Model Studio/Qwen、Cohere、MiniMax；Perplexity、Together AI、Fireworks AI、Moonshot/Kimi 保持 research pending。OpenAI SIWC Plan Usage 走用户控制 Local Runtime；Meta Model API 等待书面聚合器授权；Google Gemini CLI OAuth 禁止第三方复用，Gemini Developer API Key 已有，Vertex AI ADC 作为独立 Google Cloud/Local Runtime 路线评估；Anthropic Claude.ai consumer session 不得复用为第三方 API 凭据。

后续执行必须先核对 PR #721 最新 HEAD 与精确 SHA 测试证据，再选择一个候选 Provider 做官方条款审查、独立 adapter、模型目录验证、真实调用、异常/越权/撤销测试和审计。不要因文档出现候选品牌就开放 capability registry 或 Provider allowlist。


### Provider terms gate handoff — 2026-12-06

The expanded PR #721 matrix now includes a terms gate for the next three API-documented candidates. Alibaba Cloud Model Studio/Qwen has a written-permission restriction on resale of the service/platform models; Cohere's located public Terms prohibit timesharing/service-bureau availability absent prior written permission and must be reconciled with any current enterprise/API Subscription Agreement; MiniMax terms restrict sublicensing/distribution and transfer of paid entitlements absent written consent. Keep shared hosted Gateway adapters disabled pending the applicable contract/permission decision. Do not start code implementation based only on API docs. Any local user-controlled runtime proposal must be separately assessed against the same provider terms.


### Google Gemini guard evidence handoff (2026-12-06)

PR #721 code/test SHA `01ad177d764376d009bce61f8fe8329e9519a59a`, Run [47576252627](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47576252627): L1 912/912 PASS (PACC-G0-050/056/057), L2 NOT REQUIRED, L3 PASS, L4 SKIPPED, installation freeze SUCCESS. Google Gemini CLI OAuth is explicitly denied; Vertex AI user ADC cannot be stored remotely pending Local Runtime. This does not constitute a real account/model integration or overall G0 acceptance. Current PR #721 has subsequent docs-only commits and remains Draft.


### Cerebras adapter verification handoff (2026-12-06)

- PR #721 code/test SHA `d8113260b183fe43573f3938761bff5620e5b7d0`; Run [47577424628](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47577424628).
- L1 915/915 PASS (PACC-G0-050/056/057/058/059 and PACC-UI-010); L2 NOT REQUIRED; L3 PASS; L4 SKIPPED; installation freeze SUCCESS.
- Cerebras is a tenth API-Key adapter and inference platform, not a distinct model-owner brand. Current gateway support is text chat/model discovery; function calling, streaming and multimodal are not exposed. No live account/model call.
- Current PR #721 head `ed2b2e22ec871b924023500adff181c37333d607` is docs-only relative to tested code/test SHA. Mainline integration and production release were outside the scope of this snapshot; G0 remains OPEN.


### Z.ai / GLM Developer API — next direct model-brand candidate (2026-12-06)

Z.ai's official Terms of Use (last updated 2026-04-14) and Additional Terms for API Services expressly permit developers to integrate the API into customer applications/downstream systems for End Users. This is a promising direct model-brand API route, separate from consumer Z.ai chat login and the GLM Coding Plan.

However, the API Terms require the application developer to establish End User agreements and provide user management, monitoring/warnings/emergency response, accurate model disclosures and content safeguards. API keys must remain secret and server-side; model outputs must not be used to train/optimize competing models; high-risk decision-making is prohibited. GLM Coding Plan keys/endpoints are separate from Standard API Keys and restricted to coding scenarios.

The official Standard API Quick Start documents `https://api.z.ai/api/paas/v4/chat/completions` with Bearer authentication. The published OpenAPI currently does not document a `GET /models` operation, while the existing ProviderAccount verifier expects model discovery. Therefore Z.ai remains disabled and unimplemented: the Additional API Terms also prohibit any use for decision-making activities, which may conflict with AgentOS planning, orchestration, tool selection and reviewer verdicts. Obtain written clarification covering those exact agentic uses before considering it for AI Team. Separately, design a transparent verification strategy because no official GET /models operation is published and a chat probe may incur charges. Full source and status are in PR #721's `PROVIDER-AUTH-CAPABILITY-MATRIX.md`.


### PR #667 architecture docs exact-SHA handoff (2026-12-06)

- Tested docs HEAD: `5394f7ae1b5bc0668676d1159b769a1149593612`.
- Run [47578222061](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47578222061): L1 831/831 PASS; L2 NOT REQUIRED; L3 PASS; L4 SKIPPED; installation freeze SUCCESS.
- L3 cleaned temporary GitHub refs and verified main SHA unchanged. Mainline integration and production release were outside the scope of this snapshot. PR #667 remains Draft.


### Z.ai AgentOS terms correction — 2026-12-06

The official Additional Terms for API Services include a broad prohibition on **any employment of Z.ai for decision-making activities**, in addition to the separately enumerated high-risk decision restrictions. This is a material fit issue for 聚合体: AgentOS may use a model to plan tasks, select tools, orchestrate executors, review outputs or recommend next actions. The terms do not define the phrase narrowly, and the general downstream-app integration grant does not clearly override this restriction.

**Architecture disposition:** Z.ai/GLM remains disabled and unimplemented in the shared ProviderAccount/Gateway and AI Team until Z.ai provides written clarification or express authorization covering these specific agentic uses. Do not treat the downstream integration grant alone as sufficient. Also retain the no-GET-/models gap: any future model verification probe may incur usage charges and must be clearly disclosed with explicit user confirmation.

Official source: https://chat.z.ai/legal-agreement/terms-of-service (Terms last updated 2026-04-14; Additional Terms for API Services, §1(f)(iv)); OpenAPI: https://docs.z.ai/openapi.json.


### Provider authorization correction — exact-SHA regression evidence (2026-12-06)

PR #721 code/test SHA `2766aa5e17a151f50ee239eb91d923b15c0a1121`, Actions Run [47578983456](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47578983456), overall SUCCESS:
- L1: 915/915 PASS, 0 failures; PACC-G0-050/051/052/053/054/055/056/057/058/059 and PACC-UI-010 passed.
- L2: NOT REQUIRED by impact selection.
- L3: PASS; GitHub lifecycle and Workbench merge transaction E2E passed, disposable refs cleaned, CAS race rejected safely, main SHA unchanged.
- L4: SKIPPED; no browser/device/real Cloudflare preview acceptance.
- Installation freeze: SUCCESS; no dependencies/browsers installed.

This verifies the Google Gemini CLI OAuth denial and Vertex ADC Local-Runtime boundary, along with existing OpenAI SIWC/Meta/Cerebras guards. It does not validate real Google/Cerebras accounts, SIWC Local Runtime, Meta authorization or overall G0. PR #721 remains Draft; mainline integration and production release were outside the scope of this snapshot. Subsequent commits on PR #721 are documentation-only; the current tested Worker/frontend/test blobs are unchanged. PR #667 itself is a separate documentation-only Draft and has no separate Actions acceptance.


### Additional hosted BYOK terms findings — 2026-12-06

The PR #721 official capability matrix now records a terms review of four additional API providers:

- **Perplexity Sonar/Agent API:** its API Terms grant use inside Customer Applications for End Users, but the licence is non-sublicensable/non-transferable; Authorized User accounts cannot be made accessible to third parties and API keys are Perplexity Confidential Information. A hosted BYOK Gateway that stores and uses each end user's key needs written confirmation.
- **Together AI:** ToS updated 2026-05-19 prohibit using the Service to develop a competitive product and prohibit transferring/reselling/licensing the Service or offering it standalone; API keys are personal/non-transferable. A multi-provider AgentOS/Gateway needs express written permission.
- **Fireworks AI:** published terms limit use to personal/internal business purposes, make API keys personal/non-transferable and restrict service transfer/sublicensing/resale. Hosted multi-tenant BYOK requires applicable enterprise terms or written permission.
- **Moonshot/Kimi OpenPlatform:** terms positively grant API integration into Customer Applications and offering to End Users, but also prohibit potentially competitive applications and API-key transfer to/from/with third parties. Kimi API, Kimi Code and Kimi Membership are separate products; API region and key must match. Hosted BYOK custody/AgentOS use requires written clarification.

**Disposition:** these are documented API candidates, not enabled integrations. Do not infer permission for a third-party operated multi-tenant Gateway from OpenAI-compatible endpoints or API-key availability. The exact source URLs and clause details are in PR #721 `PROVIDER-AUTH-CAPABILITY-MATRIX.md`.


### Superseding provider coverage verification — 2026-12-06

- **PR #721 implementation evidence:** code/test SHA `527f3682712a6aec4831d00e4cc9eccc334b87e1`; [Actions Run 47579368661](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47579368661) overall SUCCESS. L1 915/915 PASS; L2 NOT REQUIRED; L3 PASS (GitHub lifecycle and Workbench merge transaction E2E, disposable refs cleaned, CAS conflict rejected, main unchanged); L4 SKIPPED; installation freeze SUCCESS. This supersedes the older PR #721 code/test SHA `2766aa5...` evidence.
- **PR #667 documentation evidence:** SHA `bb31f0e0a9d74ce081a853ef8849e6eb96eb4695`; [Actions Run 47579259257](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47579259257) overall SUCCESS. L1 831/831 PASS; L2 NOT REQUIRED; L3 PASS; L4 SKIPPED; installation freeze SUCCESS.
- Subsequent changes on PR #667 are documentation-only across architecture, product vision, AI Team roadmap, acceptance, memory and handoff files. No Worker/frontend/test implementation changed. The latest docs-only head has not received a separate Actions run.
- Neither PR was merged to main or deployed to production. These runs do not establish real Provider account acceptance or overall G0 completion.


### Latest PR #667 documentation-head validation — 2026-12-06

The latest PR #667 documentation head `24c35b996632704f2529dd92bafe4ffd59302f8d` was checked by [Actions Run 47579646831](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47579646831), overall SUCCESS: L1 831/831 PASS; L2 NOT REQUIRED; L3 PASS; L4 SKIPPED; installation freeze SUCCESS. This exact run head matches the latest documentation commit at the time of the run. The PR contains documentation-only changes; it does not claim new Worker/provider code acceptance.


### Z.ai additional third-party-system restriction — 2026-12-06

A full read of Z.ai's official Terms (last updated 2026-04-14) shows an additional restriction: Additional API Terms §1(f)(x) prohibit access to or use of Z.ai services through unauthorized third-party software, plugins, add-ons or systems, while §1(a) allows integration into the developer's own applications/downstream systems. The terms do not clearly settle whether a third-party-operated hosted AgentOS/Gateway is an authorized integration. §1(f)(iv) also prohibits any employment for decision-making activities.

**Disposition:** keep Z.ai disabled until explicit written authorization covers the hosted third-party Gateway, each end user's own API key/account, and AgentOS planning, tool selection, orchestration and review. No Z.ai provider code, UI or model route is enabled.

Source: https://chat.z.ai/legal-agreement/terms-of-service (Terms last updated 2026-04-14; Additional API Terms §1(a), §1(f)(iv), §1(f)(x), §1(f)(xii)).


### Google Vertex AI Express Mode / API-key nuance — 2026-12-06

Google documents a Vertex AI Express Mode API-key path, but it is Preview/Pre-GA and intended for rapid prototyping/testing; Google's own API-key guide recommends ADC for production. Express Mode is a separate Google Cloud billing/quota surface, not Google AI Pro/Ultra consumer subscription usage, and does not provide customer-accessible Data Access audit logs. Standard Cloud API keys do not identify a principal; Vertex AI API-key use requiring IAM identity uses service-account-bound authorization keys, which are a distinct cloud workload principal. Production disposition: keep user ADC in user-controlled Local Runtime; treat service accounts/WIF as a separately administered cloud identity. Do not treat Express Mode keys as a production hosted Gateway OAuth alternative.

Sources: https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/express-mode/overview ; https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/start/api-keys ; https://docs.cloud.google.com/docs/authentication/api-keys.


## 2026-12-06 — 架构—审计—验收唯一交叉台账

跨 P0–P7、AG-01～AG-10、ProviderAccount/Local Runtime、Workbench 与历史合并成果的统一映射见 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)。接手任务先读取该台账并按其依赖关系选择真实缺口；不得把 PR 存在、文档映射或局部 L1/L3 通过视为架构节点验收。Workbench 十项硬约束、Workbench 14/17 项、AgentOS UCK 和 Audit Core 十项继续独立核销。


## 2026-12-06 — PR #978 Local Runtime partial execution evidence

The latest Local Runtime code/test tree validated at SHA `6c5ef57d967d41edebaa3ee3f214a1345865f746`, Run #47588693227: L1 254/254 PASS, L2 723/723 PASS, L3 PASS, L4 ENVIRONMENT_BLOCKED (prepared Wrangler/Playwright cache missing; no installation attempted; secret-canary scan passed), installation freeze SUCCESS. It adds encrypted Ed25519 identity/pending ack, explicit-account pairing CLI, signed polling/serve, local SIWC invocation, idempotent acknowledgements and lifecycle audit events.

This is not full G0/Local Runtime acceptance. AgentOS/Model Gateway integration, UEAP task/project/correlation binding, server-authoritative approvalRef/fingerprint, unified Audit Core/Evidence Ledger, lease renewal, pairing UI, process supervision, Vertex ADC, real Preview/account/device acceptance remain open. See `ARCHITECTURE-VERIFIED-GAP-REGISTER.md` §10 for P0–P7/AG mapping. PR #978 remains Draft; mainline integration and production release were outside the recorded scopement.

## GitHub Connector → controlled Relay → Actions operating contract (moved from PRODUCT-VISION.md)

The following is an operational handoff procedure, not product architecture. It is retained here so the product vision remains focused on product decisions and capability boundaries.

# 🚨 永久协作规则：GitHub Connector 与受控 Workflow Relay（必须遵守）

## 名称、位置与职责边界（不要混淆）

### 1. ChatGPT GitHub Connector
- 当前会话可用的平台连接器是 `mcp__GitHub__...` 工具组；它与仓库自建的 GitHub MCP Worker 是两个不同执行面。
- 每次操作必须以当前会话真实暴露的工具和 schema 为准。当前平台工具组支持仓库/文件/分支/PR/Actions 读取及授权范围内的文件、PR、评论等写操作；**当前工具清单没有原生 `workflow_dispatch` 动作**。不得把这项能力缺失扩大解释成 Relay 不存在或 Actions 无法调度。
- 平台连接器的读取、评论、文件写入权限不能互相推断；执行前检查具体工具、目标 SHA 和授权边界。

### 2. 仓库受控 Relay（当前主路径）
- 唯一现有 Relay：`.github/workflows/controlled-workflow-dispatch-relay.yml`；当前 main 中该 workflow 为 **active**。
- Relay 同时声明两种触发器：**直接 `workflow_dispatch`（当前主路径）**和旧式 `issue_comment`（PR #77 兼容入口）。
- 直接触发 Relay 时，workflow 自身的 ref 应指向包含该 Relay 定义的分支（正常使用 `main`）；三个输入字段为：
  - `target_workflow`：目标 workflow 文件名，例如 `verify-project.yml`；
  - `target_ref`：目标 workflow 要执行的分支或 commit ref；
  - `target_inputs`：目标 workflow inputs 的 JSON 字符串，缺省为 `{}`。
- Relay 校验仓库身份、目标 workflow 文件名/类别、ref 和具体 inputs schema，再从 Actions Secret 读取 `DISPATCH_TOKEN` 调用 GitHub workflow-dispatch API。日志必须实际确认校验通过及 HTTP 204；不能只凭触发请求已提交就报告成功。
- 仓库已有调用方证据：`.github/workflows/apply-v105.yml` 使用 GitHub API 对 `controlled-workflow-dispatch-relay.yml/dispatches` 发起请求，workflow ref 为 `main`，并传入上述三个字段。这证明仓库内 workflow 调用 Relay 的方式，不证明 ChatGPT 平台 Connector 或自建 MCP endpoint 已暴露同一动作。

### 3. PR #77 评论入口（Legacy / fallback）
- Relay 仍保留 `issue_comment` 触发器，但只接受 PR #77 的顶层评论，作者关联须为 OWNER、MEMBER 或 COLLABORATOR，正文以 `/dispatch ` 开头。
- PR #77 评论路径是历史兼容入口，不是唯一入口，也不再是默认调度方式。只有在直接 workflow_dispatch 确实不可用、且当前会话具备评论权限时，才考虑此 fallback；先查清现有评论是否已处理，严禁重复触发。
- 旧文档中“固定 Relay 评论入口”“必须通过 PR #77 评论调度”等说法均已过时，以本节和 `GITHUB-CONNECTOR-OPERATING-CONTRACT.md` 为准。

### 4. 仓库自建 GitHub MCP endpoint（独立且尚未完成验证）
- 用户已有 endpoint：`https://my-github-mcp.tianxinyuan881.workers.dev/mcp`。它不是 ChatGPT 平台的 `mcp__GitHub__...` Connector，也不是 Relay 本身；不得要求用户重复提供已有资产或凭据。
- 仓库验收记录显示：此前未认证 MCP `initialize` / `tools/list` 曾返回工具清单，`get_file` 曾读取仓库文件并返回 HTTP 200；后续对 endpoint 的探测返回 Cloudflare HTTP 1010 `browser_signature_banned`。Server 源码位置、部署仓库、当前工具 schema、服务端认证、仓库 allowlist、写入授权及是否提供 Relay dispatch 工具均**未验证**。
- 因此不得臆造 MCP 工具名/参数，不得宣称该 endpoint 当前可直接 dispatch，也不得把历史 `tools/list` 结果当作当前部署状态。要完成该项验证，必须取得该 Worker 的源码/部署配置只读证据，并在获准的安全环境中实测当前 `tools/list` 与对应工具调用；不读取或输出 Secret 明文。

### 5. Actions 调度验收
- 先记录目标 workflow、目标 ref 与解析后的完整 head SHA，并从 main 读取 Relay 当前 allowlist/schema 和目标 workflow active 状态。
- 直接调度时，记录 Relay Run ID、event、workflow ref、inputs；检查 Relay Job 日志中的校验结果和 HTTP 204；随后确认目标 workflow Run 的 event、ref、head SHA 与预期完全一致。
- 评论 fallback 时额外记录 comment ID、回读评论，并确认 Relay 的 `issue_comment` Run。不得把评论创建成功、Relay 成功或旧 SHA 的历史成功单独说成目标任务 PASS。
- 结果必须区分 PASS、FAIL、SKIPPED、BLOCKED、QUEUED、IN_PROGRESS、NOT_RUN、NOT_REQUIRED。常规代码 PR 的相应生产部署按持续预授权规则执行；HEAD 漂移或负向门禁失败暂停。生产配置/资源变更及 Secret/凭据操作仍遵守专项安全门禁；Relay 技术 allowlist 本身不构成用户授权。
- `DISPATCH_TOKEN` 只允许在 Actions 运行时从 GitHub Secret 读取；不得读取、请求、评论、提交或输出 Secret 明文。

---

---


## 2026-12-14 handoff — merged-branch cleanup delivery

- Implemented and integrated: PR #1425 cleanup workflow, main merge SHA `16d5fb933fc13f7a42e36313e0a25492c9d88db4`; PR #1431 Relay allowlist and contract tests, main SHA `d481ef06ad332405806f63645193ab60b01a5380`.
- End-to-end dispatch verified through the repository's existing ChatGPT GitHub Connector → PR #77 → controlled Relay → Actions path. No replacement connector, endpoint, or dispatch mechanism was introduced.
- First runtime evidence: PR #77 comment `7695481342`; Relay Run `49265034526` succeeded and logged HTTP 204; cleanup preview Run `49265052418` succeeded. Scan: 276 branches, 141 closed PRs merged to main, 0 eligible candidates, 0 deleted.
- Operational rule: preview first; deletion only after reviewing the precise candidate list and receiving a separate explicit confirmation. Delete mode requires `confirm=DELETE`. No scheduled unattended cleanup is active. Never claim preview as deletion or bypass the workflow using direct ref deletion.
- Canonical tool/dispatch contract: [GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md), section 8.


---
