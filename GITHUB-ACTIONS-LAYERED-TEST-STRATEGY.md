# GitHub Actions 分层测试执行策略

> 状态：PR 实施中。此策略定义测试选择、证据复用和失败归因；实际执行状态以对应完整 SHA 的 Actions 记录为准。
>
> GitHub Actions 的调度入口、ChatGPT GitHub Connector 工具名称及 PR #77 Relay 操作链统一见 [GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md)。不要将评论创建、Relay 接受请求和目标 workflow 通过混为同一状态。

## 1. 四层测试

| 层级 | 目标 | 触发规则 | 结果含义 |
|---|---|---|---|
| L1 单元测试 | 函数、规则、数据结构与局部契约 | 日常优先；按变更文件映射到直接相关测试 | 只证明本层选定测试 |
| L2 模块集成测试 | AgentOS、Orchestrator、Workbench、Gateway 模块及接口协作 | 按影响模块执行，并扩展到受影响依赖模块 | 不得因 L1 通过而省略 |
| L3 端到端测试 | 输入→规划→执行→审查→交付完整链路 | 关键里程碑、核心执行链/权限/持久化/交付协议变化 | 受外部环境门禁时记录 BLOCKED/SKIPPED，不记 PASS |
| L4 完整设备矩阵 | iPhone、iPad、浏览器、Preview/部署环境 | 阶段验收，或 UI/浏览器/运行环境变化 | 只在实际设备与部署证据齐备时判通过 |

测试规划器无法可靠识别变更归属、基线不可用或变更范围未知时，必须退回完整 Node 测试集，不能用空测试集或“无影响”绕过验证。worker.js 属于共享执行入口，变更时执行全量 Node 测试；L1 先执行入口契约测试，L2 执行其余 Node 回归。模块映射必须将单元测试与集成测试分开，禁止同一组测试先放入 L1、再被去重逻辑从 L2 全部删除。

## 2. 五条防负担机制

1. **同一提交去重**：仅当完整 commit SHA、测试范围哈希、测试文件清单、Node 主版本、runner OS/架构均一致，且证据状态为 PASS 时复用。不同 SHA 不复用同一提交证据。
2. **并发控制**：并发组按 workflow + 实际被测试的完整 SHA（PR 使用 GitHub 合并测试 SHA）分组；同一 SHA 串行，避免重复 Run 同时执行；不同 SHA 使用不同并发组，不互相取消或覆盖。
3. **影响范围触发**：从 PR base 到 head 的文件差异生成 L1/L2 测试清单；共享入口、未知范围或依赖影响不明确时扩大回归，而不是缩小测试。
4. **验收证据复用**：证据必须记录完整 SHA、scope hash、测试清单、环境指纹、Run ID/Attempt、结束时间和 PASS 状态。源码树相同但 SHA 或测试范围不同，不构成同一提交证据。
5. **失败准确归因**：区分 CODE_TEST_FAILURE、ENVIRONMENT_BLOCKED、DEPENDENCY_FREEZE_BLOCKED、EXTERNAL_SERVICE_UNAVAILABLE、NOT_RUN、SKIPPED。环境阻塞不是代码失败，也绝不是代码通过。

## 3. 去重边界

去重是避免重复执行相同 SHA + 相同范围，不是跳过受影响回归的理由。任何变更导致 L2 依赖模块受影响时，必须执行对应集成测试；证据不匹配、失效、缺失或无法验证时必须重新运行。失败 Run 不得写入成功证据缓存。

## 4. 门禁与环境

- Build 开关独立于测试分层；本轮不启用 Build。
- 全局依赖安装冻结独立于 Actions；可使用 runner 已提供的 Node 环境运行无需安装的测试。
- 浏览器、Preview、真实 Runtime、Cloudflare 资源等环境不可用时，记录准确阻塞类别和原始证据，不得把 L3/L4 伪装成通过。Preview 是正常的隔离验收能力，允许在临时分支部署；安装冻结只禁止安装，不禁止使用已经准备好的 Wrangler/Playwright。
- L1/L2 不依赖 L3/L4 才能启动；某一层阻塞不能停止其他可执行层。

## 5. 验收证据字段

每条 PASS 证据至少包含：commitSha、scopeHash、levels、testFiles、nodeMajor、runnerOS、runnerArch、runId、runAttempt、completedAt、status。复用条件必须逐字段校验，不得只按 branch、PR 编号或源码树 SHA 命中。


## 6. L3 / L4 独立性
- L3 GitHub 生命周期与合并 API E2E 独立于 L4 浏览器/Preview 环境；L4 缺少浏览器缓存、Preview 凭据或依赖安装冻结时，不得阻断 L3。
- L4 仅在 UI/设备/浏览器范围受影响时执行；普通 Workbench 服务端策略改动不自动触发设备矩阵。测试规划器须使用路径分隔符精确识别 Workbench UI 子路径，并由单元测试覆盖 UI 命中与服务端不命中两种情况。L4 先检查已有 Wrangler、Playwright 与浏览器缓存：准备完整就部署隔离 Preview 并执行设备测试；缺失且不允许安装时记录 ENVIRONMENT_BLOCKED，不将其伪装成代码失败或 PASS。
- 当前工作流中的 L3 E2E 覆盖 GitHub 生命周期与合并 API；不能将其夸大为已覆盖完整产品任务链。完整输入→规划→执行→审查→交付链路仍需由对应真实任务 E2E 证据证明。

## 7. Cloudflare Pages Preview 边界
- 临时分支的隔离 Preview 是正常开发与验收能力，允许按 L4 影响范围部署；不得将 Preview 误解为生产部署。
- Cloudflare Pages Git 集成可能独立监听分支 push；GitHub Actions 内的 if 条件不能控制 Cloudflare Pages Git 集成。
- 本工作流也保留 Wrangler 显式部署隔离 Preview 的步骤，部署分支必须使用非 main 的临时名称，并验证返回的唯一部署 URL。
- 不假定任何 commit message 前缀能够跳过 Cloudflare Pages 自动 Preview；若需要避免重复 Preview，应依据 Cloudflare Pages 当前项目配置与实际部署证据调整，而不是使用未经验证的前缀。


## 8. Workflow YAML 解析失败与零 Job Run 处理

GitHub Actions Run 显示 failure 但 Jobs 数组为空、没有 Job 日志且 Run 日志下载返回 404 时，不得将其归因为 L1/L2 测试失败。优先检查 workflow YAML 是否解析成功、事件是否匹配、workflow 是否启用以及 job 是否被创建。特别注意：YAML plain scalar 不会把 shell 引号当作 YAML 引号；例如单行写成 run: echo "STATUS: detail" 会因冒号后空格被解释为 YAML mapping。包含冒号空格的命令必须写成块标量 run: |，再在块内使用 shell 引号。

PR #431 本轮已定位到该类根因：test-project.yml 的 L2_NOT_REQUIRED 汇总步骤曾使用含有冒号+空格的单行 run 标量，导致 workflow 无法正常解析并产生零 Job Run。修复提交 4950312b9bb38fd02a49e866b5dc002e37355349 已将其改为块标量；新增的 workflow-trigger-contract 测试会扫描仓库 workflow 文件中的单行 run 标量，防止同类 YAML 解析回归。该修复已由修复后真实 Actions Run 47380737283（完整 SHA c8af12f2bf08a3f688b6e3a8e66e1656443dbda0）证明工作流正常加载；L1/L2 PASS、L3 GitHub 生命周期与合并 API E2E PASS，L4 因本次不涉及 UI/设备路径而 SKIPPED。PR #431 已于 2026-12-04 合并至 main，merge commit 为 736ba97b33f962ff1d9cafa81278e0626d8eb853。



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


## 9. 2026-12-04 红叉修复与当前状态记录

- 零 Job 历史 Run（包括 47378184144、47377479840、47376638179、47376424687、47375209781、47375171547、47375128427、47374765716）不是测试断言失败：根因是 test-project.yml 的单行 YAML plain scalar 含有冒号+空格，导致 workflow 解析失败。改为 run: | 后，PR 事件正常生成 Jobs；新增单测防止回归。
- PR #431 最终 SHA c8af12f2bf08a3f688b6e3a8e66e1656443dbda0 的 Run 47380737283 全部适用层级通过：L1/L2 PASS、L3 PASS、L4 按变更范围 SKIPPED；Build 未执行。PR #431 已合并，merge commit 736ba97b33f962ff1d9cafa81278e0626d8eb853。
- PR #435 文档认知同步在最新 main 基线上由 Run 47381555179 验证：L1/L2 PASS、L3 PASS、L4 按纯文档变更范围 SKIPPED；该次 workflow 不含 Build。PR #435 已合并，merge commit ac7bea979fcad622737719603011524b4c313d4a。
- PR #435 初次创建时，旧 main 版 test-project.yml 自动触发 Run 47379646458，其中执行了 npm run build。这是本轮误触发，不代表 Build 恢复授权；之后已合并 PR #431，当前 main 的 test-project.yml 已核实不包含 npm run build。后续禁止复用旧 workflow 或再次触发 Build。
- PR #399 的历史失败 Run 47368872814 对应旧 SHA e3e97bad，已被后续提交覆盖。当前 head 1bb79749be402d4cab17a512ac4256078f405dce 的 Run 47384651827 已 success：L1/L2 PASS、L4 按非 UI 变更范围 SKIPPED；L3 Run 47383956951 在 SHA b2955737f4fec307bacc7ca887fe486733ea4b1f 上 PASS，之后到当前 head 的提交只调整测试，不改 worker.js，因此 L3 证据仍适用。Build 未执行；该记录时点 PR #399 为 Draft，Workbench 第三项仍未核销。该流程状态不排除后续继续审计和回收独有成果。
- PR #403 当前 head 的 Run 47351840402 已成功；其旧 SHA 失败记录已被后续提交覆盖。PR #418 与 PR #415 已合并，旧红叉属于历史提交，不得重复重跑。

历史失败 Run 保留为审计记录；是否仍是当前问题，只按当前 PR head 的新鲜证据判断。

### Evidence precision note — PR #399 current validation

Run 47384651827 on code/test SHA 1bb79749be402d4cab17a512ac4256078f405dce executed 879 Node tests: **L1 879/879 PASS**. Planner output had L2_FILES=[]; therefore **L2 was NOT_REQUIRED / not selected**, not a separately executed PASS. L3 Run 47383956951 passed on SHA b2955737f4fec307bacc7ca887fe486733ea4b1f; subsequent commits through 1bb7974 changed tests only, not worker.js, so that L3 evidence remains applicable to the Worker code. L4 was skipped because the change set did not include UI/device paths. PR #399 remains Draft and item 3 is not closed.


## 2026-12-04 PR #399 最新 PR-event 验收（覆盖此前旧状态快照）

- 当前完整 PR head `fc09177dcc1e8f9491b9c2fab405141a456c2625` 的 PR Run `47385447871` 已 success。
- L1：879/879 PASS。L2_FILES=[]，因此 L2 为 NOT_REQUIRED（未单独执行，不得写成 L2 PASS）。L3：GitHub 生命周期与 Worker 合并 API E2E PASS。L4：因本次变更不涉及 UI/设备路径而 SKIPPED。
- 本次 PR Run 未执行 Build、依赖安装、隔离 Preview 或 Worker 部署。
- 早先 workflow_dispatch Run `47384651827` 是当前 PR-event 运行前的 fallback 记录；它只证明 L1 879/879 PASS，L2 未选取，L3/L4 未运行。当前 PR-event Run `47385447871` 才是当前完整 head 的 L1/L3 证据。
- PR #399 仍为 Draft；Workbench 第三项工具策略审计尚未完整核销。不得将当前范围测试成功等同于第三项完整验收。


## 2026-12-14 — cleanup Relay contract validation evidence

PR #1431 validation Run `49264688666` on head SHA `73239d2b16ab8b6149a7a00b8a920120f7627f3c`: L1/L2 PASS (6 checks, 0 failures), L3 PASS, L4 SKIPPED. The Pages Preview check succeeded; it is not production deployment. The later runtime dispatch proof is separate: Relay Run `49265034526` succeeded with HTTP 204 and cleanup preview Run `49265052418` succeeded with 0 eligible candidates and 0 deletions. Do not combine PR validation and runtime preview into one test result or report skipped L4 as PASS. See [GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md), section 8.


---
