# 🚨 永久协作规则：GitHub Connector 与受控 Workflow Relay（必须遵守）

## 2026-12-19 当前 CI、合并部署与汇报规则（覆盖旧的通用授权措辞）

- PR CI 仅运行 base-to-head 变更相关测试；纯 Markdown 文档变更为 DOCS_ONLY。未知代码变更 fail-safe 运行相关完整测试。全量测试在合并后 main 验证运行，不阻塞 PR 合并。
- L4 仅前端/UI 变更运行；OIDC 验证仅 Runner 链路变更运行。其他不适用项直接 SKIPPED/NOT_REQUIRED，不列为断点。task-bound Runner 日志投递属于运行时契约，不等同于 PR OIDC 验证。
- 相关测试及适用负向门禁通过，即预授权常规代码 PR 合并及相应生产部署，不逐轮请示。执行前核对精确 PR head/base 与 main；HEAD 漂移或负向门禁失败时暂停。负向门禁失败不能被普通测试通过覆盖。
- 汇报只报结果、精确 SHA、适用测试/Actions 证据和实际断点，不汇报检索过程。
- Secret/凭据、破坏性资源操作、真实支付/资金动作及核心架构不可逆变更，仍遵守各自专项安全门禁。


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
- Relay 校验仓库身份、目标 workflow 文件名/类别、ref 和具体 inputs schema，再从 Actions Secret 读取 `DISPATCH_TOKEN` 调用 GitHub workflow-dispatch API。日志必须实际确认校验通过及 HTTP 200（含 workflow_run_id）或历史 HTTP 204；不能只凭触发请求已提交就报告成功。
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
- 直接调度时，记录 Relay Run ID、event、workflow ref、inputs；检查 Relay Job 日志中的校验结果和 HTTP 200（含 workflow_run_id）或历史 HTTP 204；随后确认目标 workflow Run 的 event、ref、head SHA 与预期完全一致。
- 评论 fallback 时额外记录 comment ID、回读评论，并确认 Relay 的 `issue_comment` Run。不得把评论创建成功、Relay 成功或旧 SHA 的历史成功单独说成目标任务 PASS。
- 结果必须区分 PASS、FAIL、SKIPPED、BLOCKED、QUEUED、IN_PROGRESS、NOT_RUN、NOT_REQUIRED。常规代码 PR 的相应生产部署按持续预授权规则执行；HEAD 漂移或负向门禁失败暂停。生产配置/资源变更及 Secret/凭据操作仍遵守专项安全门禁；Relay 技术 allowlist 本身不构成用户授权。
- `DISPATCH_TOKEN` 只允许在 Actions 运行时从 GitHub Secret 读取；不得读取、请求、评论、提交或输出 Secret 明文。

---

---

# OpenManus Gateway — 代码自动化验收规程

> 本文件是代码工作台验收索引，区分 Node.js 自动化测试、Playwright UI E2E 和尚未具备专属自动化测试的待验项。最近一次完整 main test-project Run ID 46490827960（代码 SHA bedc0f80504421f7316cd0594bd6a1cf92cc4971）为 408 项通过、0 项失败、0 项跳过；npm run build 成功。该次 main push 的独立 Pages Preview、四组移动端 Playwright、GitHub lifecycle E2E 与 Workbench merge E2E 均为 skipped，不能算通过。Playwright UI 文件当前有 13 个场景，分别在 Chromium · iPhone、WebKit · iPhone、WebKit · iPhone 13 Pro、WebKit · iPad 9th generation 四个项目执行；不计入 Node TAP 项数。

## AgentOS 大脑能力验收基线（独立于工作台 14 项）

**产品：聚合体 AgentOS — 多模型智能协作与自主交付平台。** 五层能力是对现有 UCK-01～12 的归类，不新增第二阶段 14 项工作台目标，也不以工作台按钮、状态机、部署门禁或单纯 CI 通过替代真实智能能力验收。

### 当前主支快照（2026-12-03，main ce241bed0fe19a09eae59665aef47efc9c77e6c5）

- PR #377 统一认知内核已合并，merge SHA 90e5113ef83fc1264dfae59f3e9ce7f21c60431a。完整验收 Run 46976555366：776/776 tests、Build、四设备、GitHub lifecycle、Workbench merge transaction 通过。该项完成共享 ContextBuilder，不代表五层全部完成。
- PR #389 Feishu 身份绑定已合并，merge SHA d9478757eb752efb511f172945d2da39bb0ae8fe。完整验收 Run 46986315583：793/793 tests、Build、四设备、GitHub lifecycle、Workbench merge transaction 通过。
- PR #353 隔离真实模型 Preview Run 46894526125 的 4 次请求通过初始信息记忆、多轮回忆、接受纠正、下一轮保持纠正值与三步只读规划；只证明当时验收的 /api/chat 与 runWorkChat 路径，不外推为所有入口都已通过真实模型验收。
- PR #385 Dify/工具策略仍开放、未合并。当前 head 5cd0a98475256ce9eac620f7fb415af3f8c57ac5 的 test-project Run 46996760865：818/818 tests、0 fail、0 skipped；Build、Pages Preview、iPhone 14 Chromium/WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit、GitHub lifecycle、Workbench merge transaction、22 个输出文件 secret-canary 均通过。Preview https://5aac705c.zhineng-et5.pages.dev HTTP 200。
- Workers Builds Build UUID 4a42e2da-abbb-427d-8e25-1863d0947dcc 与上一 head 60c19dec-82b2-421c-8dae-e6cf185e17ac 均在 npx wrangler preview 远程部署阶段失败。只读诊断 Run 46997369585 确认 npm run build 成功，错误码 10067 是 Workers Free 每账户 100 个 Durable Object namespace 上限；不是 JavaScript 编译错误，也不是 KV 配额。诊断仅使用 Cloudflare API GET，没有创建远程资源。远程 Worker Preview 受平台配额阻塞；本地 Workerd runtime E2E 尚待完成，不能记为远程 Worker runtime 已验收或生产健康通过。
- 未验证/不得宣称完成：全入口真实模型等价性、复杂规划质量、Dify 最终用户动态身份映射、完整工具类型 schema/任务级 scope/一次性破坏性审批、记忆 KV 读取失败恢复、Issue Agent 429 回队列、统一 task/checkpoint/trace/recovery 生命周期。

### 五层能力进度

| 能力层 | 当前状态 | 已有实现 / 证据 | 下一缺口 |
|---|---|---|---|
| 1. 理解与记忆 | 部分完成 | PR #377 ContextBuilder；PR #389 Feishu 身份绑定；PR #353 真实模型记忆/纠正验收 | KV 读取失败静默降级；记忆 append 可能在读失败后覆盖旧数据；跨入口真实模型等价性 |
| 2. 推理与规划 | 部分完成 | 三步真实模型只读规划；多步工具循环；Code Mode task Manifest | 跨入口统一计划、依赖、风险和状态契约；复杂任务评测 |
| 3. 行动与协作 | 整改中 | Code Mode 项目权限/审批/checkpoint；PR #385 工具登记门禁、Dify Bearer 与 capability 边界 | Worker runtime 反绕过、参数别名兼容、类型 schema、任务 scope 与审批 |
| 4. 反思与恢复 | 部分完成 | 有界模型循环、超时/池耗尽处理、Code Mode checkpoint/rollback | Issue Agent 直接 HTTP 429 回队列；统一错误分类、重试预算和恢复状态 |
| 5. 持续学习与交付 | 部分完成 | 用户/项目记忆、偏好、task_id、Verification Result、Delivery Evidence 与交付链 | 记忆读取/写入故障保护；Issue/Cron 统一任务生命周期；可编辑记忆反馈闭环 |

### 现有 UCK 对应关系（不新增验收编号）

- 理解与记忆：UCK-01～04、UCK-10。
- 推理与规划：UCK-05～06。
- 行动与协作：UCK-07、UCK-12。
- 反思与恢复：UCK-08～09、UCK-11。
- 持续学习与交付：UCK-09～11。

**执行约束：**先检查历史验收、main、相关 PR 与现有测试；只补可复现缺口；真实模型行为必须在隔离 Preview 验收；失败/未运行/skipped 不得记为 PASS；每项通过后按既定门槛合并并同步本权威清单。其他独立审计十项不属于 AgentOS 五层进度。

## 1. 唯一执行入口与判定规则## 1. 唯一执行入口与判定规则

在仓库根目录执行：

```bash
npm test
```

该命令运行 `node --test tests/*.test.cjs`，包括 `tests/code-mode-providers.test.cjs` 与 `tests/workbench-acceptance.test.cjs`。它不运行 `tests/workbench-ui.spec.cjs`；UI E2E 由 PR 工作流分别执行 Chromium 与 WebKit 的 iPhone 14 项目。AUTO-01～04、CHAIN-01～06 均有专属测试。WORKBENCH-01～15 的验收映射见下文。任何已声明专属测试失败、跳过、未执行或测试进程异常退出，对应项均不得判为通过。

- **通过**：该项对应的专属 Node.js 自动化测试本次执行成功。
- **未通过**：该项测试失败、被跳过、未执行，或测试无法完成。
- **未执行**：尚未运行本次 `npm test`。它不是通过。
- 每项测试必须直接验证对应源代码行为/逻辑，不以文档文字、Actions 绿灯或其他项目的测试结果替代。
- Actions 负责自动执行同一条 `npm test` 命令并保存日志；Actions 状态不能把失败测试改成通过。

## 2. 自动验收项目（10 项均有专属测试）

### AUTO-01 — 独立预览从当前编辑器内容生成

**自动化测试：** `ACCEPTANCE AUTO-01: independent preview is built from the current editor source`

**测试覆盖：**
- 开发台脚本可解析。
- 独立预览使用当前编辑器的 `ed.get()` 内容生成 iframe/srcdoc。
- 独立预览通过独立窗口打开。
- 不依赖 WebContainer 或其旧启动逻辑。

**通过条件：** 对应测试通过。

**失败条件：** 任一断言失败，或测试未执行。

### AUTO-02 — 独立预览同步运行结果、状态链和日志

**自动化测试：** `ACCEPTANCE AUTO-02: independent preview synchronizes results, status chain and run logs`

**测试覆盖：**
- 同步函数存在并处理预览 iframe、运行结果、状态链和日志区域。
- 编辑器当前内容同步到预览。
- 运行结果与状态链使用当前页面结果节点的克隆内容。
- 运行日志同步当前终端输出。
- 运行结果按钮操作能转发到原始结果按钮。

**通过条件：** 对应测试通过。

**失败条件：** 任一同步对象或同步逻辑缺失，或测试未执行。

### AUTO-03 — 编辑器长行换行配置完整

**自动化测试：** `ACCEPTANCE AUTO-03: Monaco and textarea fallback both wrap long lines without horizontal overflow`

**测试覆盖：**
- Monaco 启用 `wordWrap: on` 和 advanced wrapping。
- textarea fallback 使用软换行。
- textarea 样式启用 pre-wrap/anywhere，并隐藏横向溢出。
- Monaco 横向滚动条隐藏。

**通过条件：** 对应测试通过。

**失败条件：** 任一编辑器实现缺少换行/横向溢出约束，或测试未执行。

### AUTO-04 — 终端与运行日志标签页互斥切换及视口自适应

**自动化测试：** `ACCEPTANCE AUTO-04: terminal and run-log tabs switch exclusively and follow visual viewport changes`

**测试覆盖：**
- 终端与运行日志使用 `tablist`/`tab` 语义，并核对 `aria-controls`、初始 `aria-selected` 与面板关联。
- 切换标签时只显示选中的面板；进入运行日志标签时加载运行历史。
- 切回终端时恢复终端面板，运行日志面板隐藏。
- `visualViewport` 的 resize/scroll 及 window resize 事件同步工作台高度与顶部偏移量。

**通过条件：** 对应专属测试通过；测试同时验证标签切换状态、ARIA 状态、运行历史触发和视口变量更新。

### CHAIN-01 — 已生成状态与后续阶段隔离

**自动化测试：** `ACCEPTANCE CHAIN-01: generated state exists before any downstream delivery state`

**测试覆盖：** 空任务运行数据只显示“已生成”；已提交、已验证、部署中、已部署、线上健康不得提前点亮。

**通过条件：** 对应渲染逻辑测试通过。

**失败条件：** 任一后续阶段在没有对应事件时显示成功，或测试未执行。

### CHAIN-02 — 已提交状态必须有提交/关联标识

**自动化测试：** `ACCEPTANCE CHAIN-02: submitted state requires a commit or correlated run identifier`

**测试覆盖：** 无 SHA/提交标识/关联 run 时不显示已提交；存在有效关联标识时显示已提交。

**通过条件：** 对应渲染逻辑测试通过。

**失败条件：** 空数据误显示已提交，或有效标识不能点亮该阶段。

### CHAIN-03 — 已验证状态严格服从验证结论

**自动化测试：** `ACCEPTANCE CHAIN-03: verified state follows the verification conclusion only`

**测试覆盖：** 验证运行中不提前成功；success 显示成功；failure 显示失败。

**通过条件：** 对应渲染逻辑测试通过。

**失败条件：** 验证失败/未完成却显示成功，或成功结论没有正确反映。

### CHAIN-04 — 部署中状态只对应活动部署

**自动化测试：** `ACCEPTANCE CHAIN-04: deploying state appears only while deployment runs are active`

**测试覆盖：** queued/running 或关联部署 run 尚未结束时显示进行中；无活动部署时不显示部署中。

**通过条件：** 对应渲染逻辑测试通过。

**失败条件：** 无部署任务却显示部署中，或活动部署未显示进行中。

### CHAIN-05 — 已部署要求 Pages 与 Worker 都成功

**自动化测试：** `ACCEPTANCE CHAIN-05: deployed state requires both Pages and Worker deployment success`

**测试覆盖：** Pages 单独成功、Worker 失败或未完成均不得显示已部署；两者都 success 才显示已部署。

**通过条件：** 对应渲染逻辑测试通过。

**失败条件：** 任一服务失败/未完成仍显示已部署，或双成功未正确显示。

### CHAIN-06 — 线上健康要求当前部署真实 HTTP 200 状态

**自动化测试：** `ACCEPTANCE CHAIN-06: online health requires successful deployment and HTTP 200 for its run`

**测试覆盖：** 健康状态必须关联当前部署 run；checking 显示进行中；HTTP 200 显示健康；非 200 显示失败；其他 run 的旧健康结果不得串入。

**通过条件：** 对应渲染逻辑测试通过。

**失败条件：** 非 200/未探测/错误 run 的结果显示健康，或 HTTP 200 未正确显示。

## 3. 自动验收结果汇总

每次执行以本次 `npm test` 输出为准，不手动填写设备信息或线上证据。

| 编号 | 自动化测试名称 | 自动判定规则 |
|---|---|---|
| AUTO-01 | 独立预览从当前编辑器内容生成 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| AUTO-02 | 独立预览同步运行结果、状态链和日志 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| AUTO-03 | 编辑器长行换行配置完整 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| AUTO-04 | 终端与可展开运行日志互斥且视口自适应 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| CHAIN-01 | 已生成状态与后续阶段隔离 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| CHAIN-02 | 已提交状态必须有提交/关联标识 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| CHAIN-03 | 已验证状态严格服从验证结论 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| CHAIN-04 | 部署中状态只对应活动部署 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| CHAIN-05 | 已部署要求 Pages 与 Worker 都成功 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |
| CHAIN-06 | 线上健康要求当前部署真实 HTTP 200 状态 | 对应专属测试通过 = 通过；失败/跳过/未执行 = 未通过 |

**本次执行记录：**
- commit SHA：由 Actions 本次运行自动确定。
- 命令：`npm test`
- 总测试数 / 通过 / 失败 / 跳过：以 Node TAP 输出为准。
- Actions run：由对应提交的 test-project 运行记录提供。
- 10 项最终结论：只有 10 个专属测试全部通过才为“通过”；否则为“未通过”。

## 4. 范围边界

本文件只负责代码自动化验收索引。Playwright UI E2E 单独计数；人工设备操作、真实账号权限和生产环境验证不因本文件中的模拟测试通过而自动通过。

## 5. 最终交付结论

- **代码自动验收：** AUTO-01～04、CHAIN-01～06 共 10 项均有专属测试，按本次执行结果逐项判定；WORKBENCH-01～17 按各自列出的专属测试判定。不得将未执行或失败项计为通过。
- **最终交付：** 代码自动验收通过后，仍需按项目流程完成部署。

## 6. 开发工作台行为验收（WORKBENCH-01～05）

新增测试文件：tests/workbench-acceptance.test.cjs。这 5 项调用实际 Worker 函数，并以隔离的 GitHub API/KV 模拟器检查分支指针、请求参数、提交树和最终文件差异；不会写入真实 GitHub 仓库或真实 main。它们是自动化行为测试，不等同于真实 GitHub 账号/权限/网络条件下的端到端验收。

### WORKBENCH-01 — 临时分支隔离

自动化测试：ACCEPTANCE BRANCH-01: temp branch creation and edit leave main unchanged

测试覆盖：临时分支从 main 当前 SHA 创建；对临时分支提交变更后，main ref SHA 保持不变；临时分支 ref 指向新提交，main 仍指向原提交。

通过条件：对应测试通过，且 main SHA 未变化。

### WORKBENCH-02 — 主分支直接写入拦截

自动化测试：ACCEPTANCE MAIN-01: direct main write is rejected by the workbench write guard

测试覆盖：在没有活动临时分支、目标仍为 main 时调用开发台写入函数；写入必须在触发 GitHub 写工具前被拒绝。

通过条件：对应测试通过，并确认抛出“已阻止直接写入 main”。

### WORKBENCH-03 — 失败重试与局部回滚

自动化测试：ACCEPTANCE RETRY-ROLLBACK-01: retry reuses failed run and rollback restores only listed paths

测试覆盖：失败的 Actions run 重试必须调用同一个 run ID 的 rerun-failed-jobs，不能创建新的 run；重试计数增加，记录仍关联原 run ID；回滚创建以当前 SHA 为 parent 的新 commit，不 force 移动历史；回滚 tree 只包含历史记录列出的文件路径，其他当前文件继续由 current tree 保留。

通过条件：对应测试通过，且同一 run ID 被重试、回滚只覆盖指定路径。

### RUN-LIFECYCLE-01～22 — 任务身份、阶段、远端取消与失败重试

自动化测试：`tests/code-run-index-isolation.test.cjs` 中的 `RUN-LIFECYCLE-01～19`。

测试覆盖：
- 任务历史具备稳定 task_id、明确 phase / phase_label；状态转换追加有界阶段历史，最多保留最新 30 条，旧事件不能被等长替换记录抹掉。
- 终态 Actions 结果覆盖过期活动阶段；跨用户、未知任务和已结束任务不得被取消。
- 取消只对归属当前用户和授权仓库的活动 Actions run 发起；重复取消在 GitHub 确认前保持幂等，不提前显示“已取消”。
- 刷新任务时读取 GitHub Actions 真实状态并持久化；并行任务中任一子任务取消，不得被错误归类为整体成功；并行重试只重跑失败子任务并保留成功子任务。
- 单独验证任务和 Pages 部署任务均可从历史详情发起失败重试；验证重试必须明确确认命令执行，Pages 重试必须明确确认再次触发生产部署；两者均复用原 Actions run ID。
- 单独工作流重试使用共享 Durable Object 运行锁，并在获得锁后重新读取权威 KV 状态；并发重复请求最多只允许一个请求向 GitHub 发送 rerun-failed-jobs。
- 单独工作流重试无论 GitHub 拒绝派发还是本地持久化抛错，都必须释放运行锁；派发失败时保留原失败状态和重试计数。
- 并行 Pages/Worker 子任务重试使用独立操作锁，获得锁后重新读取权威 KV；并发重复请求最多一个能向 GitHub 发送 rerun-failed-jobs，且 GitHub 已接受后任何本地异常都必须释放锁。
- 远端取消按用户、仓库、Actions run 独立串行化；锁内重新读取记录，避免并发请求同时通过旧状态检查并重复发送 GitHub cancel；所有返回/异常路径均释放操作锁。
- 工作台任务详情展示阶段历史、远端刷新、取消入口，以及符合终态条件的重试入口。

通过条件：`RUN-LIFECYCLE-01～19` 全部通过；`npm test`、`npm run build`、四组移动端 Playwright 和独立 Pages Preview 检查通过。重试只允许针对已结束且失败、取消、超时或 action_required 的真实 Actions run；生产部署须通过独立授权流程发起，不作为重试副作用。

测试边界：Node 测试使用隔离 KV 与 GitHub API 模拟验证 Worker 函数；Playwright 验证移动端界面。独立 Preview 验证临时分支页面 HTTP 200 和页面打开。以上不代表生产环境已部署本次代码，也不代表真实生产部署已执行。

### PROJECT-CONTEXT-01～03 — 项目全景生成、脱敏与完整性

自动化测试：`tests/code-auto-debug.test.cjs` 中的 `P2-CONTEXT-001～003`。

测试覆盖：
- 每次代码项目任务读取授权仓库文件树，读取 README、package.json 和架构/验收文档，生成带用途、脚本、顶层目录及完整安全文件清单的 `PROJECT_CONTEXT.md` 内容。
- 排除 .env、密钥目录、凭据文件等敏感路径；文档中的 GitHub token、Bearer token、API key 等值必须脱敏。
- GitHub 文件树被截断或项目结构超过上下文上限时，停止调用 Agent，不允许以残缺结构继续修改。
- 项目全景内容持久化到用户授权项目对应的 KV 项目上下文记录，并在模型修改前注入任务提示。

实现边界：当前 `PROJECT_CONTEXT.md` 是带文件路径标识的 KV 持久化上下文工件，不是自动提交到 GitHub 仓库根目录的跟踪文件；它不会混入用户代码变更或临时分支合并差异。

通过条件：`P2-CONTEXT-001～003` 全部通过。

### WORKBENCH-04 — 文件级审核

自动化测试：ACCEPTANCE REVIEW-01: rejected file is absent from the final merge diff

测试覆盖：模拟两个文件均有改动，只接受其中一个；合并前重新读取 compare 文件清单；被拒绝文件恢复为基线内容，不进入最终合并文件集合。

通过条件：对应测试通过，最终合并差异不包含被拒绝文件，main 中该文件内容保持基线值。

### WORKBENCH-05 — 并发修改冲突保护

自动化测试：ACCEPTANCE CONFLICT-01: concurrent same-file edit blocks merge and preserves main

测试覆盖：临时分支创建后，main 的基线 SHA 前进，代表另一方已提交变更；合并必须检测旧基线并返回 conflict；不得调用成功合并路径，不得静默覆盖 main 内容。

通过条件：对应测试通过，冲突被拒绝且 main 文件内容保持并发提交版本。

### 新增行为验收结果

| 编号 | 自动化测试 | 通过条件 |
|---|---|---|
| WORKBENCH-01 | 临时分支隔离 | 临时分支变化，main SHA 不变 |
| WORKBENCH-02 | 主分支直接写入拦截 | main 写入在调用 GitHub 前被拒绝 |
| WORKBENCH-03 | 失败重试与局部回滚 | 重试复用原 run；回滚仅恢复清单内路径 |
| WORKBENCH-04 | 文件级审核 | 拒绝文件不进入最终合并差异 |
| WORKBENCH-05 | 并发修改冲突保护 | 旧基线触发冲突，main 不被覆盖 |


## 7. 权限、幂等、多文件审核与失败清理（WORKBENCH-06～09）

新增测试位于 `tests/workbench-acceptance.test.cjs`。这些测试执行 Worker 中的实际工作台函数，GitHub/KV 操作使用隔离模拟，不修改真实仓库。

### WORKBENCH-06 — 权限边界与操作者审计

**自动化测试：** `ACCEPTANCE PERMISSION-01: unauthorized identities cannot create, save, review, merge, discard, preview, or roll back; authorized actions are attributed`；`ACCEPTANCE WORKBENCH-AUTH-ROUTE-01: workbench HTTP routes reject missing, invalid and expired tokens before dispatch`

**测试覆盖：**
- 非授权用户及自动化身份尝试创建临时分支、编辑器保存、审核文件、合并推送、丢弃分支、触发预览和历史回滚。
- 七类受保护写入/部署操作均必须在任何 GitHub 写请求前拒绝。
- 授权创建记录 `created_by`。
- 授权保存记录 `last_saved_by` 与 `save_events.actor`；预览触发记录 `preview_started_by` 与 `preview_events.actor`。
- 历史回滚写入 `actor`；丢弃临时分支写入带操作者的 `workbench_discard` 历史事件，并在工作台历史区显示为不可回滚的操作记录。
- 文件拒绝审核记录 `last_reviewed_by` 与 `review_events.actor`。
- 合并历史记录 `actor`。

**通过条件：** 未授权操作没有 GitHub 写调用；授权操作的创建、审核和合并历史均可追溯到认证用户。

**边界：** HTTP 路由测试执行 Worker 中真实的 `userFromReq` 与工作台路由分支，覆盖缺失、无效、过期和有效 Bearer token；GitHub/KV 仍使用隔离模拟，不代表真实 Cloudflare 网络、真实登录账号或 GitHub 权限的生产端到端验收。

### WORKBENCH-07 — 重复执行与幂等性

**自动化测试：** `ACCEPTANCE IDEMPOTENCY-01: repeated create reuses one branch and repeated merge cannot create a second commit`；`ACCEPTANCE IDEMPOTENCY-CONCURRENT-CREATE-01`

**测试覆盖：**
- 同一用户/项目连续创建两次，第二次复用已有活动分支，不再创建新分支。
- 同一项目并发创建两次，第二个请求被锁拦截；首个创建完成后重试，复用同一分支。
- 同一临时分支合并成功后再次提交相同合并请求，不能再次创建提交或重复写入历史。

**通过条件：** 分支创建调用一次、合并调用一次、历史只增加一条。

**边界：** 本项覆盖顺序重复请求；尚不代表并发请求在 KV 竞态下已具备原子去重保证。

### WORKBENCH-08 — 多文件审核及重命名/删除边界

**自动化测试：** `ACCEPTANCE MULTI-REVIEW-01: mixed file review keeps accepted files and rejects rename/delete side effects`；`ACCEPTANCE WORKBENCH-RENAME-DIFF-01`、`ACCEPTANCE RENAME-REJECT-MERGE-01`；Playwright `rejecting a renamed file sends the previous filename so the source path can be restored`；`failed renamed-file rejection keeps the row retryable after restoring its source path`；`ACCEPTANCE RENAME-REJECT-MERGE-01: real rename rejection restores the source and excludes both paths from merge`；`ACCEPTANCE RENAME-REJECT-RESTORE-FAIL-01: failed source restoration never deletes the renamed destination or records a completed review`

**测试覆盖：**
- 一次包含修改、新增、删除、重命名的多文件变更。
- 只接受指定文件，其余文件不得进入最终比较结果。
- 拒绝重命名时同时恢复 `previous_filename` 源路径，并移除目标路径；集成回归测试将真实拒绝处理函数接入合并协调器，拒绝后重新计算 GitHub 差异，确认最终合并列表只剩接受文件。
- 拒绝删除时恢复基线文件；拒绝新增时删除新增文件。
- 审核人写入审核事件。
- Diff API 必须把 GitHub 的 `previous_filename` 映射为 `previous_path`，前端拒绝重命名时必须把旧路径传回 Worker；Node 与 Playwright 分别验证数据映射和实际按钮请求。
- 重命名拒绝出现部分失败（旧路径已恢复、目标路径删除失败）时，改动行必须保留、拒绝按钮恢复可用；重试仍传递 `previous_path`，成功后才移除改动行。
- 重命名拒绝时若旧路径恢复失败，必须在任何目标路径删除之前返回失败；新路径保持不变，审核事件不得记为成功，恢复成功后允许重试。

**通过条件：** 最终合并差异只包含接受的文件；被拒绝文件的旧路径、新路径及删除/新增副作用均不能漏进合并。

### WORKBENCH-09 — 失败后的状态清理

**自动化测试：** `ACCEPTANCE CLEANUP-01: failed deletion retains recoverable state; successful cancel clears branch and state for the next task`；`ACCEPTANCE LOCK-CLEANUP-01: failed or cancelled claim releases its operation lock and permits the next task`

**测试覆盖：**
- GitHub 删除临时分支失败时，不能假装取消成功或清除 KV 分支记录。
- 重试删除成功后，临时分支记录与审核状态清除。
- 清理完成后，同一项目可以创建新的任务分支。
- Durable Object 审核 claim 在失败完成后释放操作锁；取消清空后旧 claim 不残留，下一任务可重新创建。

**通过条件：** 删除失败保留可恢复状态；成功取消后旧状态清空，下一任务创建成功。

**边界：** 当前自动测试覆盖分支记录与审核状态清理；真实 Durable Object 锁在断网、进程中断和过期告警下的恢复仍需单独端到端验收。


## 8. 工作台写操作并发互斥（WORKBENCH-10）

### WORKBENCH-10 — 同一项目写操作互斥与无锁失败关闭

**自动化测试：** `ACCEPTANCE WORKBENCH-CONCURRENCY-01`、`ACCEPTANCE WORKBENCH-LOCK-FAIL-CLOSED-01`、`ACCEPTANCE WORKBENCH-SAVE-CAS-01`、`ACCEPTANCE WORKBENCH-LOCK-SCOPE-01`、`ACCEPTANCE WORKBENCH-LOCK-CASE-01`，并由 `ACCEPTANCE LOCK-CLEANUP-01` 检查 Durable Object 锁释放。

**测试覆盖：**
- 同一仓库跨授权用户的分支创建、编辑器保存、文件审核、合并、丢弃、预览触发和历史回滚共用同一把 Durable Object 锁；仓库名大小写变体映射到同一锁身份。
- 创建期间发起合并，第二个操作必须返回 busy，不得进入 GitHub 写操作；编辑器保存、文件审核、预览触发、丢弃和回滚也必须经过同一把锁。
- 锁只能由持有正确 token 的操作释放。
- 操作结束释放锁，后续操作可重新获取。
- 未绑定 `CODE_CLAIMS` 时，创建、编辑器保存、预览触发和合并均失败关闭，不得退回 KV/MCP 无锁写入。

**通过条件：** 并发写操作最多一个进入临界区；错误 token 不能解锁；缺少 Durable Object 绑定时不执行 GitHub 写操作。

**边界：** 当前自动测试模拟 Durable Object storage 与请求互斥；Cloudflare 生产 Durable Object 在部署配置、真实并发网络请求和进程中断场景仍需部署后 E2E 验收。


## 9. 分支创建记录持久化失败清理（WORKBENCH-11）

### WORKBENCH-11 — 创建分支后记录保存失败的补偿清理

**自动化测试：** `ACCEPTANCE CREATE-CLEANUP-01`

**测试覆盖：**
- GitHub 临时分支创建成功，但 KV 分支记录写入失败。
- 补偿删除 GitHub 临时分支成功时，返回失败但明确报告已清理，不留下无主分支。
- 补偿删除也失败时，返回失败并明确标记 `orphaned: true`，保留分支名供后续人工/自动重试清理。

**通过条件：** 记录持久化失败不能返回创建成功；补偿清理结果必须如实返回，不得隐藏遗留分支。


## 10. 文件审核拒绝路径与失败边界（WORKBENCH-12）

### WORKBENCH-12 — 文件审核的路径、权限、读取和写入失败保护

**自动化测试：** `ACCEPTANCE REVIEW-GUARD-01`、`REVIEW-GUARD-02`、`REVIEW-READ-01`、`REVIEW-READ-02`、`REVIEW-WRITE-01`、`REVIEW-WRITE-02`。

**测试覆盖：**
- 路径非法或命中保护规则时，在任何 GitHub 文件读取/写入前拒绝。
- 基线文件读取失败、临时分支文件读取失败时，不得修改分支。
- 恢复基线文件失败、删除新增文件失败时，不得写入“审核成功”的审计记录。

**通过条件：** 失败路径均返回失败；不得在信息不完整或写入失败时误报审核成功。


## 11. 合并成功后的历史与清理恢复（WORKBENCH-13）

### WORKBENCH-13 — 合并后部分失败的可恢复状态

**自动化测试：** `ACCEPTANCE MERGE-HISTORY-RECOVERY-01`、`MERGE-CLEANUP-01`、`MERGE-RECORD-CLEANUP-01`；Playwright `merged history recovery remains retryable after reload without a second GitHub merge`。

**测试覆盖：**
- GitHub 合并已成功但历史记录写入失败：保留临时分支和可恢复记录；重试先补写历史，不得再次调用合并。
- 历史保存成功但临时分支删除失败：记录 `merged_cleanup_failed`；重试只清理分支，不重复合并。
- 分支删除成功但 KV 记录删除失败：记录 `merged_record_cleanup_failed`；重试只完成状态清理，不重复合并。
- UI 必须把 `merged: true` 的部分失败识别为“已合并、待恢复”，不能显示普通推送失败；刷新后仍允许对 `merged_history_failed` / `merged_cleanup_failed` 状态执行恢复重试。

**通过条件：** 合并成功后的历史写入、分支删除和 KV 清理分别可恢复；重复请求不得生成第二次合并。


## 12. 仓库锁原子性与租约续期（WORKBENCH-14）

### WORKBENCH-14 — Durable Object 仓库锁必须原子获取并支持续期

**自动化测试：** `ACCEPTANCE WORKBENCH-LOCK-ATOMIC-01`、`WORKBENCH-LOCK-RENEW-01`、`WORKBENCH-LOCK-HEARTBEAT-01`、`WORKBENCH-LOCK-HEARTBEAT-FAIL-01`、`WORKBENCH-SAVE-CAS-01`、`WORKBENCH-PREVIEW-AUDIT-01`、`WORKBENCH-ROLLBACK-LOCK-01`。

**测试覆盖：**
- 两个并发请求同时获取同一仓库锁，事务竞争后只能有一个成功。
- 锁持有者可续期；错误 token 不得续期或延长其他操作的租约。
- 工作台长操作每 60 秒续租，结束时清除心跳并释放锁。
- 续租失败时立即中止该仓库后续 GitHub 请求（包括在途请求的 AbortSignal），返回不确定状态与 GitHub 核验提示；释放锁未确认时也不得误报操作完全成功。
- 编辑器保存必须经 Worker 锁入口执行，并以当前文件 SHA 做 compare-before-write；旧 SHA 返回冲突，不得覆盖新内容。
- 历史回滚和预览部署触发属于项目状态写操作，必须与创建、保存、审核、合并、丢弃共用同一仓库锁，避免回滚与其他写入同时推进目标分支。

**通过条件：** 锁获取/续期/释放全部在 Durable Object storage transaction 中完成；不能再用分离的 get/put 作为互斥依据。

## 13. main 合并基线的 compare-and-swap（WORKBENCH-15）

### WORKBENCH-15 — 合并必须绑定审核时的 base SHA 与 head SHA

**自动化测试：** `ACCEPTANCE MERGE-CAS-01`、`MERGE-CAS-02`、`MERGE-CAS-03`、`MERGE-CAS-04`、`MERGE-CAS-05`、`MERGE-CAS-06`、`MERGE-CAS-07`。

**实现约束：**
- 合并前固定并核验 base SHA 与已审核 head SHA；任一发生变化，停止合并。
- 在以固定 base SHA 创建的隔离临时分支上计算三方合并树。
- 创建父提交固定为 `[expectedBaseSha, expectedHeadSha]` 的 merge commit。
- 最终只用 GitHub ref `PATCH force:false` 更新目标分支；若 main 在计算期间前进，非 fast-forward 更新必须失败，不得覆盖新提交。
- 隔离合并分支清理失败（包括请求抛异常）时，不得更新目标分支，并返回可追踪的遗留分支名。
- base/head SHA 格式非法时，任何 GitHub 写操作前拒绝。
- 隔离分支创建失败时，不执行后续 merge commit 创建或目标分支更新。

**通过条件：** main 在合并计算期间推进时，最终 ref 更新失败；只有目标分支仍处于预期基线时才可提交合并。


## 14. 实际测试文件与用例清单（核对基准）

以下清单按当前分支测试源文件逐项核对。测试名称是验收映射依据；如代码中的测试名称变化，必须同步更新本文件。

### 14.1 Node.js 工作台行为测试（49 个静态 test 声明）

文件：`tests/workbench-acceptance.test.cjs`

| 分组 | 专属测试名称 |
|---|---|
| 分支隔离与写入保护 | `ACCEPTANCE BRANCH-01`、`ACCEPTANCE MAIN-01`、`ACCEPTANCE CONFLICT-01` |
| 文件审核与重试回滚 | `ACCEPTANCE REVIEW-01`、`ACCEPTANCE RETRY-ROLLBACK-01`、`ACCEPTANCE MULTI-REVIEW-01`、`ACCEPTANCE MULTI-REVIEW-RECOVERY-01`、`ACCEPTANCE WORKBENCH-RENAME-DIFF-01` |
| 权限与幂等 | `ACCEPTANCE PERMISSION-01`、`ACCEPTANCE IDEMPOTENCY-01`、`ACCEPTANCE IDEMPOTENCY-CONCURRENT-CREATE-01` |
| 丢弃、失败清理与创建补偿 | `ACCEPTANCE CLEANUP-01`、`ACCEPTANCE DISCARD-AUDIT-RECOVERY-01`、`ACCEPTANCE LOCK-CLEANUP-01`、`ACCEPTANCE CREATE-CLEANUP-01` |
| 仓库写锁与租约 | `ACCEPTANCE WORKBENCH-CONCURRENCY-01`、`ACCEPTANCE WORKBENCH-LOCK-FAIL-CLOSED-01`、`ACCEPTANCE WORKBENCH-LOCK-SCOPE-01`、`ACCEPTANCE WORKBENCH-LOCK-CASE-01`、`ACCEPTANCE WORKBENCH-LOCK-ATOMIC-01`、`ACCEPTANCE WORKBENCH-LOCK-RENEW-01`、`ACCEPTANCE WORKBENCH-LOCK-HEARTBEAT-01`、`ACCEPTANCE WORKBENCH-LOCK-HEARTBEAT-FAIL-01`、`ACCEPTANCE WORKBENCH-SAVE-CAS-01`、`ACCEPTANCE WORKBENCH-PREVIEW-AUDIT-01`、`ACCEPTANCE WORKBENCH-ROLLBACK-LOCK-01` |
| 审核拒绝路径与失败保护 | `ACCEPTANCE REVIEW-GUARD-01`、`ACCEPTANCE REVIEW-GUARD-02`、`ACCEPTANCE REVIEW-READ-01`、`ACCEPTANCE REVIEW-READ-02`、`ACCEPTANCE REVIEW-WRITE-01`、`ACCEPTANCE REVIEW-WRITE-02` |
| 合并后恢复与清理 | `ACCEPTANCE MERGE-HISTORY-RECOVERY-01`、`ACCEPTANCE MERGE-CLEANUP-01`、`ACCEPTANCE MERGE-RECORD-CLEANUP-01` |
| 合并 CAS 与 Git ref 边界 | `ACCEPTANCE MERGE-CAS-01`～`MERGE-CAS-07`、`ACCEPTANCE GIT-REF-WRITE-01`、`ACCEPTANCE WORKBENCH-CAS-CONFLICT-01` |
| 多项目切换 | `ACCEPTANCE WORKBENCH-PROJECT-01`、`ACCEPTANCE WORKBENCH-PROJECT-02` |

**计数说明：** 上述分组对应文件内 49 个静态 `test(...)` 声明。实际运行数以 `npm test` 的 TAP 汇总为准；最近一次已核实的完整 PR 验收 `test-project #1485`（Run ID `46313537763`，SHA `a4bbae2685d7711f7360aee76cd96ef6c739ec08`）输出 357 项通过、0 项失败、0 项跳过。编号范围表达的是测试名称前缀，不代表每个数字只对应一个测试。特别是 WORKBENCH-15 的 CAS 验收由 7 个用例覆盖，另外还有 Git ref 写入端点和 422 冲突映射两个补充边界用例。

### 14.2 Playwright UI E2E（13 个场景 × 4 个浏览器/设备项目）

文件：`tests/workbench-ui.spec.cjs`

| 场景 | Chromium · iPhone | WebKit · iPhone | WebKit · iPhone 13 Pro | WebKit · iPad 9th generation |
|---|---|---|---|---|
| 文件审核：拒绝一个文件、接受另一个文件，只推送接受路径 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 文件重命名审核：拒绝时提交 previous_path，确保旧路径可恢复 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 重命名拒绝失败：恢复源路径后保留行并允许重试 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 终端/运行日志标签页互斥切换；检查移动视口尺寸变化后的布局变量 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 合并成功但历史记录失败：刷新后可重试恢复，且不重复 GitHub 合并 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 文件拒绝接口首次失败后，改动仍保留并允许重试 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 合并遇到 409 冲突时保留临时分支和已接受差异 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 分支已删除但审计/状态清理失败：界面保留重试入口 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 丢弃接口失败时保留活动分支并允许再次操作 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 丢弃保持 main 不变；历史回滚创建新的活动分支 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 手机工作台打开文件、编辑并只保存到临时分支，然后启动验证 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| AI 补全先预览，只有明确接受后才插入编辑器 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |
| 个人偏好与项目风格通过授权项目 API 编辑 | 独立执行 | 独立执行 | 独立执行 | 独立执行 |

浏览器缓存与安装约定（对应 `.github/workflows/test-project.yml`）：

- Playwright 浏览器二进制缓存目录：`~/.cache/ms-playwright`。
- 缓存键：`Linux-${runner.arch}-playwright-1.56.1-browsers-v2`（由工作流中的 runner OS、架构和 Playwright 版本共同确定）。
- 工作流先恢复 Actions 缓存，再检查 Chromium 与 WebKit 的可执行文件是否都存在；**缓存命中且两个浏览器均完整时，跳过 `npx playwright install chromium webkit`，不得重复下载浏览器二进制**。
- 只有缓存未命中或浏览器文件不完整时，才执行浏览器安装。不能把缓存命中后的测试步骤描述为重新安装浏览器。
- `npx playwright install-deps chromium webkit` 安装的是 Linux 系统级运行依赖，不是重新下载 Chromium/WebKit 浏览器本体；`npm install ... @playwright/test wrangler` 安装的是 Node 工具包，也不等于安装浏览器。
- 若日志显示浏览器本体仍被重复下载，应先核对缓存键、缓存恢复步骤和可执行文件检查结果，再处理；不要通过无条件执行 `playwright install` 绕过现有缓存。

工作流命令：
- `npx playwright test --project=chromium-iphone`
- `npx playwright test --project=webkit-iphone`
- `npx playwright test --project=webkit-iphone13pro`
- `npx playwright test --project=webkit-ipad9`

这些场景使用 Playwright API fixtures 模拟后端响应，验证前端交互与请求载荷；它们不是对真实 GitHub 仓库执行分支创建、合并或回滚的生产端到端测试。浏览器项目成功只代表该项目下的 UI 用例通过。

### 14.3 当前自动化覆盖边界

- `npm test` 不包含 Playwright UI E2E。
- Node.js Worker 行为测试使用隔离 GitHub API/KV/ Durable Object 模拟器，不会修改真实 main。
- UI E2E 使用浏览器路由 fixtures 模拟 API，不会真实调用后端写操作。
- 真实 GitHub 权限、真实 Durable Object 部署配置、真实网络故障恢复和生产 Pages/Worker 健康仍需独立环境验收。
- AUTO-04 已有专属测试；是否通过仍以本次 `npm test` 实际结果为准。

## 15. 工作台 UI 失败恢复验收（WORKBENCH-16）

### WORKBENCH-16 — 文件审核、合并冲突与丢弃失败必须保留可恢复状态

**自动化测试：**
- `failed file rejection keeps the diff visible and allows a successful retry`
- `merge conflict keeps the temporary branch and accepted diff available`
- `failed discard keeps the active branch and permits another attempt`

**测试覆盖：**
- 文件拒绝接口首次返回 HTTP 500：该文件仍留在改动列表，拒绝按钮恢复可用；再次操作成功后，文件才从列表移除。
- 合并接口返回 HTTP 409：显示冲突提示，保留活动临时分支、已接受文件和再次推送能力。
- 丢弃接口返回 HTTP 503：不能清除活动分支状态；丢弃按钮恢复可用，用户可以重试。
- 三个场景分别在 Chromium 与 WebKit 的 iPhone 14 项目执行。

**通过条件：** 任一失败响应均不能让前端误显示操作成功或丢失可恢复分支状态；重试入口必须恢复。

**边界：** 这三项 Playwright 测试使用浏览器 API fixtures 注入 500/409/503 响应，验证前端错误处理与状态保留；不代表真实 GitHub API 在生产网络中的端到端故障演练。
## 16. 多项目切换与未保存编辑保护（WORKBENCH-17）

### WORKBENCH-17 — 项目切换必须隔离临时分支并保护未保存修改

**自动化测试：**
- `ACCEPTANCE WORKBENCH-PROJECT-01: cancelling a dirty project switch preserves the current branch and edits`
- `ACCEPTANCE WORKBENCH-PROJECT-02: switching projects clears old branch state and loads the new project branch`

**测试覆盖：**
- 当前文件有未保存修改时，用户取消项目切换：项目选择器恢复原项目，当前临时分支、文件路径和审核决策保持不变，不触发新分支创建。
- 用户确认切换且当前无未保存修改时：更新目标项目 owner/repo，清除旧项目活动分支与文件审核决策，将文件路径重置到入口文件，重新创建/读取目标项目独立临时分支。
- 新项目分支建立后，重新加载编辑文件、文件树、改动差异与历史记录。

**通过条件：** 取消切换不污染当前项目状态；确认切换不沿用旧项目分支、SHA 或审核决策，且后续读取全部针对新项目。

**边界：** 测试在 VM 中执行真实前端切换函数并替换 API/DOM 依赖；不代表真实第二仓库的 GitHub 授权、网络访问或生产分支创建已完成验证。


## 17. 第一阶段扩展验收（P1-001～P1-087）

**完成情况：** P1-001～P1-087 共 87 项已纳入验收；当前完整 Node 测试集已扩展至 258 项，超过原定约 220 项目标。每项必须给出输入、操作、预期结果和失败判据；新增 P1 测试不修改 `worker.js`、前端业务代码、工作流或部署配置。

**测试类型边界：** P1-001～P1-078 调用从当前 `worker.js` 提取的真实函数，但 GitHub API、KV、Durable Object 均使用隔离模拟依赖；P1-079～P1-087 是对当前工作台前端源码入口/请求契约的静态存在性检查。它们属于 Node 自动化测试，不是实际 GitHub 分支/PR 操作，也不是真实 Durable Object 部署验收。真实 GitHub 与真实 DO 仍需单独环境验证，不计入本阶段模拟测试通过数。

### 权限边界与操作者审计（10）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-001 | 缺少 GH_PAT；调用 codePushGuard | 推送授权检查 | 拒绝并提示未配置令牌 | 未拒绝或提示可继续写入 |
| P1-002 | CODE_OWNER 为空；调用 codePushGuard | 推送授权检查 | 拒绝并提示未配置所有者 | 空所有者仍可推送 |
| P1-003 | 操作者为 intruder；目标 owner/repo | 检查操作者权限 | 拒绝非授权身份 | 越权身份获得空拒绝原因 |
| P1-004 | 目标仓库 other/repo 不在白名单 | 检查仓库白名单 | 拒绝仓库 | 非白名单仓库通过 |
| P1-005 | 绝对路径 /etc/passwd | 检查路径 | 拒绝非法路径 | 绝对路径通过 |
| P1-006 | 路径 src/../secret | 检查路径穿越 | 拒绝路径 | 路径穿越通过 |
| P1-007 | 路径 .git/config | 敏感路径检查 | 拒绝修改 Git 元数据 | 敏感文件通过 |
| P1-008 | 路径 config/.env.local | 敏感路径检查 | 拒绝环境文件 | 环境文件通过 |
| P1-009 | 路径 private_.key | 敏感路径检查 | 拒绝密钥文件 | 密钥文件通过 |
| P1-010 | 路径 deploy_token_prod | 敏感路径检查 | 拒绝令牌文件 | 令牌文件通过 |

### 幂等性与并发重复（12）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-011 | owner/repo 与 Owner/Repo | 检查仓库锁标识 | 大小写变体映射同一锁 ID | 同仓库绕过互斥 |
| P1-012 | CODE_REPOS=Owner/Repo，查询 owner/repo | 检查白名单 | 仓库白名单大小写不敏感 | 大小写导致合法仓库被拒 |
| P1-013 | CODE_CLAIMS 缺失 | 执行锁包装器 | 拒绝执行回调 | 无锁执行写操作 |
| P1-014 | DO claim 返回 busy=true | 执行锁包装器 | 返回 busy 且回调不运行 | 锁竞争仍执行写操作 |
| P1-015 | DO claim 成功，业务回调返回成功 | 执行锁包装器 | 回调一次并释放锁 | 锁未释放或重复执行回调 |
| P1-016 | 业务回调抛出 operation-failed | 执行锁包装器 | 释放锁后传播原异常 | 异常吞掉或锁泄漏 |
| P1-017 | DO unlock 失败 | 执行锁包装器 | 返回 lock_release_failed | 释放未确认仍报告成功 |
| P1-018 | 请求仓库 OWNER/REPO | 生成锁 ID | 规范化为 workbench:owner/repo | 大小写不同产生不同锁 |
| P1-019 | CODE_CLAIMS 未绑定 | 调用 codeWorkbenchLockCall | 返回 configured=false | 未配置 DO 被当作成功 |
| P1-020 | DO 响应 JSON 解析抛错 | 调用 codeWorkbenchLockCall | 返回无效响应失败对象 | 无效响应被当作获锁 |
| P1-021 | save/review/discard 作用于同仓库 | 逐项获取锁 | 三次都使用同一仓库锁 ID | 不同写操作使用不同锁域 |
| P1-022 | 业务回调返回 {ok:false,reason:stale} | 执行锁包装器 | 原样返回失败结果 | 业务失败被包装成成功 |

### 多文件审核（10）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-023 | src/app.js | 校验普通文件路径 | 通过 | 合法路径被拒 |
| P1-024 | frontend/studio.js | 校验嵌套路径 | 通过 | 嵌套路径被拒 |
| P1-025 | src/my-file.test.js | 校验连字符文件名 | 通过 | 连字符路径被拒 |
| P1-026 | src/my_file.js | 校验下划线文件名 | 通过 | 下划线路径被拒 |
| P1-027 | v2/2026/file.js | 校验多级目录 | 通过 | 正常多级目录被拒 |
| P1-028 | 空字符串 | 校验路径 | 拒绝 | 空路径通过 |
| P1-029 | /src/a.js | 校验前导斜杠 | 拒绝 | 绝对路径通过 |
| P1-030 | src//a.js | 校验重复分隔符 | 拒绝 | 空路径段通过 |
| P1-031 | src/./a.js | 校验当前目录段 | 拒绝 | 点路径段通过 |
| P1-032 | src/../a.js | 校验父目录段 | 拒绝 | 路径穿越通过 |

### 失败清理（12）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-033 | KV 中无活动分支记录 | 执行丢弃 | 幂等返回 already_absent，不删分支 | 误删其他分支 |
| P1-034 | 请求分支与 KV 分支不同 | 执行丢弃 | 拒绝且不调用 GitHub 删除 | 可删除其他活动分支 |
| P1-035 | GitHub 删除返回 503 | 执行丢弃 | 保留 KV，不写审计成功 | 删除失败仍清理记录 |
| P1-036 | 分支删除成功但审计写入抛错 | 执行丢弃 | 保存 discard_history_failed 恢复状态 | 审计失败后无恢复记录 |
| P1-037 | 审计成功但 KV delete 抛错 | 执行丢弃 | 保存 discard_record_cleanup_failed | 状态清理失败仍报告完成 |
| P1-038 | KV 无分支记录 | 读取当前分支 | 返回 active=false | 空记录误报活动分支 |
| P1-039 | GitHub ref 返回 404 | 读取当前分支 | 清理陈旧 KV 并标记 stale_branch_record | 404 后保留失效活动记录 |
| P1-040 | GitHub ref 返回 503 | 读取当前分支 | 返回失败并保留 KV | 网络错误导致恢复记录被删 |
| P1-041 | discard_history_failed 记录且 GitHub 404 | 读取当前分支 | 保留 discard_recovery 活动恢复入口 | 恢复入口丢失 |
| P1-042 | 尝试删除 main | 调用 codeDeleteBranch | 拒绝且不请求 GitHub | main 可被删除 |
| P1-043 | 删除 code/task-1 | 调用 codeDeleteBranch | DELETE 请求指向 git/refs/heads/code/task-1 | 使用错误的 refs API 路径 |
| P1-044 | 删除 code/../main | 调用 codeDeleteBranch | 拒绝且不请求 GitHub | 路径穿越删除被允许 |

### 分支隔离（8）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-045 | 读取 main ref 返回 404 | 创建临时分支 | 失败且不创建 ref | 无基线仍创建分支 |
| P1-046 | main 返回 SHA a…a | 创建 code/p-1 | 新分支 ref 指向该 SHA | 分支指向错误 commit |
| P1-047 | base=main;delete | 创建临时分支 | 在 GitHub 请求前拒绝 | 注入 ref 被请求 |
| P1-048 | 创建 ref 返回 422 | 创建临时分支 | 返回创建失败 | 创建失败仍报告成功 |
| P1-049 | 项目名 My Project | 生成临时分支名 | 规范化为 code/my-project-* | 分支名不安全 |
| P1-050 | 项目名 ../bad project | 生成临时分支名 | 去除路径穿越并规范化 | 生成可穿越分支名 |
| P1-051 | 项目名为空 | 生成临时分支名 | 使用 project 默认名 | 生成空项目分支名 |
| P1-052 | 项目名 UPPER_CASE | 生成临时分支名 | 规范化为小写且保留安全字符 | 大小写或字符清理错误 |

### 冲突保护（10）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-053 | 当前 base SHA 与审核 base 不同 | 执行 codeMergeTempBranch | 409 conflict，停止写入 | base 漂移仍合并 |
| P1-054 | 当前 head SHA 与审核 head 不同 | 执行 codeMergeTempBranch | 409 conflict，停止写入 | head 漂移仍合并 |
| P1-055 | expectedBaseSha 为空 | 执行合并 | 拒绝且不请求 GitHub | 空 SHA 进入合并 |
| P1-056 | expectedBaseSha 仅 3 位 | 执行合并 | 拒绝且不请求 GitHub | 短 SHA 进入合并 |
| P1-057 | expectedHeadSha 为空 | 执行合并 | 拒绝且不请求 GitHub | 空 head SHA 进入合并 |
| P1-058 | base ref 校验失败 | 执行合并 | 拒绝且不请求 GitHub | 非法 base ref 进入合并 |
| P1-059 | 合并源分支为 main | 执行合并 | 拒绝且不请求 GitHub | main 被当作临时源分支 |
| P1-060 | 检查最终 ref 更新实现 | 静态契约核验 | 必须 force=false 且绑定 expectedBaseSha | 允许 force push 覆盖基线 |
| P1-061 | 隔离 merge preview 返回 HTTP 409 | 核对合并冲突映射 | 返回 conflict=true | 冲突被误报成功 |
| P1-062 | scratch 临时分支删除失败 | 核对清理保护 | 返回 scratch_cleanup_failed，目标分支不更新 | 临时引用泄漏后仍更新目标 |

### 历史与回滚（8）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-063 | 历史列表为空 | 执行回滚 | 拒绝无历史回滚 | 空历史触发写操作 |
| P1-064 | 历史记录无 previous_sha | 执行回滚 | 拒绝 | 缺失版本指针仍回滚 |
| P1-065 | 历史仓库不在白名单 | 执行回滚 | 拒绝 | 非白名单仓库回滚 |
| P1-066 | codePushGuard 返回 denied | 执行回滚 | 拒绝 | 无权限身份可回滚 |
| P1-067 | 历史记录 files=[] | 执行回滚 | 拒绝整仓回滚，仅允许有文件清单的局部回滚 | 缺失文件清单导致整仓回滚 |
| P1-068 | Git tree 返回 truncated=true | 执行回滚 | 拒绝创建回滚 commit | 不完整文件树仍提交 |
| P1-069 | 历史回滚创建新 commit | 核对 commit parents | 新 commit 以当前 SHA 为 parent | 回滚重写历史指针 |
| P1-070 | 历史文件路径包含非法项 | 构建回滚文件树 | 路径先经过 codePathOk 过滤 | 非法路径进入回滚树 |

### 预览与环境隔离（8）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-071 | CODE_PREVIEW_URL=https://preview.example/run/{run_id} | 生成预览 URL | run_id 空格编码为 %20 | URL 参数未编码 |
| P1-072 | PREVIEW_URL=http://preview.example/{run_id} | 生成预览 URL | 使用合法配置并编码 run_id | 配置回退或编码错误 |
| P1-073 | 预览仓库为 other/repo | 请求预览 | 拒绝未配置仓库 | 其他仓库触发 Pages 工作流 |
| P1-074 | GitHub workflow dispatch 返回 500 | 请求预览 | 返回失败 | 部署启动失败被报成功 |
| P1-075 | 预览发起用户为 user | 保存预览记录 | 记录 preview_started_by 和 actor | 预览操作无操作者审计 |
| P1-076 | 预览事件超过 100 条 | 追加预览审计 | 仅保留最近 100 条 | 审计事件无上限增长 |
| P1-077 | 目标仓库为 openmanus-gateway | 生成分支预览 URL | 只生成 branch- 前缀隔离 URL | 错误生成生产预览 URL |
| P1-078 | 活动分支为 code/project-1 | dispatch 预览 | workflow ref 使用 current.branch | 预览错误引用 main |

### 文件树、搜索、逐文件审核与提交一致性（9）

| 编号 | 输入 | 操作 | 预期结果 | 失败判据 |
|---|---|---|---|---|
| P1-079 | 加载活动项目文件树 | 调用 loadWorkbenchTree | 存在活动仓库/分支读取入口 | 文件树读取入口缺失 |
| P1-080 | 渲染文件树节点 | 调用 renderWorkbenchTree | 存在路径渲染入口 | 文件树渲染入口缺失 |
| P1-081 | 选中一个文件路径 | 调用 openWorkbenchFile | 按所选路径打开文件 | 逐文件打开入口缺失 |
| P1-082 | 输入搜索 query | 执行文件搜索 | 存在 searchQuery 过滤入口 | 搜索入口缺失 |
| P1-083 | 分支有文件差异 | 加载工作台树/差异 | 差异数据用于审核列表 | 审核列表未使用差异 |
| P1-084 | 重命名文件 old.js → new.js | 拒绝重命名 | 请求载荷携带 previous_path=old.js | 拒绝时旧路径无法恢复 |
| P1-085 | 当前活动分支 code/task | 执行合并 | 请求绑定 branch 身份 | 合并请求未绑定活动分支 |
| P1-086 | 用户明确点击丢弃 | 执行 discardWorkbenchBranch | 存在明确丢弃操作入口 | 丢弃入口缺失 |
| P1-087 | 从项目 A 切换到项目 B | 执行 switchWorkbenchProject | 清理旧活动分支上下文 | 旧项目分支状态泄漏 |

**通过判定：** 87 个新增 `node:test` 用例全部执行并通过；`npm test` 总数以 Actions TAP 实际输出为准；`npm run build` 必须通过。若测试失败，保留真实失败日志，先修复测试夹具/断言，不通过弱化预期或删除用例来变绿。模拟测试结果不得标记为真实 GitHub/DO 验收通过。

**本阶段范围：** 独立分支 `code/workbench-acceptance-phase1-20261128`；当时仅修改 `ACCEPTANCE.md` 与 `tests/workbench-acceptance-phase1.test.cjs`，PR #32、PR #60 不在该阶段修改范围内。该阶段边界不延续为项目长期冻结规则。

## 18. 第二阶段：动态项目注册表与 CODE_REPOS 唯一准入（P2-PROJECT-001～009）

**目标：** 工作台与代码模式项目选择器只能展示 Worker 环境变量 `CODE_REPOS` 明确授权的仓库；未授权仓库不得读取文件、创建分支或执行任何写操作。

**实现范围：**
- 新增登录保护的 `GET /api/code/projects`，只返回 Worker 的 `CODE_REPOS` 解析结果。
- `CODE_REPOS` 未配置或为空时，授权仓库列表为空；不再使用代码内置仓库作为默认授权。
- 工作台和代码模式选择器均从该 API 动态加载，不再把两个固定仓库写死为项目注册表。
- 工作台文件读取统一经 Worker 的 `/api/code/file`，并返回文件 SHA；不再通过独立 MCP 文件读取通道绕过 Worker 仓库白名单。
- 分支创建、保存、文件树、审核、合并、丢弃和代码助手项目解析继续由 `codeRepoOk` 执行白名单校验。

**测试：** `tests/workbench-project-registry.test.cjs`：
- `P2-PROJECT-001`：未配置 `CODE_REPOS` 时，授权列表为空。
- `P2-PROJECT-002`：只接受合法 owner/repo 项，大小写重复项去重。
- `P2-PROJECT-003`：项目注册表严格对应白名单输入。
- `P2-PROJECT-004`：未授权仓库不能进入代码助手项目注册表。
- `P2-PROJECT-005`：登录保护的 `GET /api/code/projects` 只返回白名单项目。
- `P2-PROJECT-006`：工作台项目选择器读取 `GET /api/code/projects`，不使用固定项目选项。
- `P2-PROJECT-007`：工作台文件读取使用 Worker 文件 API，并携带返回的 SHA。
- `P2-PROJECT-008`：代码模式项目选择器读取 `GET /api/code/projects`；空列表或读取失败时禁用代码模式。
- `P2-PROJECT-009`：Worker 仓库授权逻辑不包含默认仓库回退清单。

既有项目切换测试已更新为使用完整 `owner/repo` 标识。

**测试类型边界：** 这些测试验证真实源码函数与前端请求契约，但项目列表使用隔离环境变量，不读取线上 Worker Secret；不代表已核验生产环境实际配置了哪些仓库，也不代表对任意仓库执行过真实 GitHub 写操作。

**预览边界：** 本次仅完成动态授权仓库列表和读写准入收口。独立 Pages 预览仍需逐仓库确认部署工作流、Cloudflare Pages 项目和预览 URL 契约；不得因仓库进入 `CODE_REPOS` 就假定它已具备可部署预览。

## 19. 第二阶段：工作台文件读取白名单闭环（P2-READ-001～004）

**目标：** 工作台读取文件必须经过已登录的 Worker API，并由 Worker 的 `CODE_REPOS` 唯一准入规则授权；不允许前端通过独立 MCP 文件读取通道绕过仓库白名单。

**自动化测试：**
- `P2-READ-001`：`CODE_REPOS` 未配置时，文件读取在任何 GitHub 请求前被拒绝。
- `P2-READ-002`：目标仓库不在 `CODE_REPOS` 时，文件读取在任何 GitHub 请求前被拒绝。
- `P2-READ-003`：白名单内文件读取使用指定临时分支 ref，并返回文件 SHA 与内容。
- `P2-READ-004`：工作台 `mcpGet` 通过已登录的 `/api/code/file` 读取；路由先验证登录身份，再调用受 `codeRepoOk` 保护的 `codeGetFile`。

**通过条件：** 四项全部执行并通过；未授权仓库不得触发 GitHub 文件读取；合法读取必须返回 SHA，供后续保存时进行版本一致性校验。

**测试边界：** `P2-READ-001～003` 使用隔离 fetch 模拟验证 Worker 实际读取函数；`P2-READ-004` 核对前端读取入口与 Worker 路由契约。它们不代表线上 Worker Secret、真实 GitHub 令牌或生产环境配置已验收。


## 20. 第二阶段：多项目待处理修改与审核 claim 隔离（P2-PEND-001～007）

**目标：** 同一登录用户在多个 CODE_REPOS 授权仓库中同时存在待处理修改时，待处理记录、Durable Object claim、确认、拒绝、丢弃和清理必须严格按仓库隔离；切换项目不得读取或操作另一个项目的待处理内容。

**实现约束：**
- Durable Object 身份由规范化后的用户 ID 与 owner/repo 共同组成，不允许仅按用户 ID 共用一个待处理记录。
- 每次加载、创建、claim、finish、discard、clear 均必须携带并核验同一个白名单仓库作用域。
- Worker 必须验证待处理记录内的 repo 与当前仓库作用域一致；Durable Object 对跨仓库 claim/finish/discard/clear 请求失败关闭。
- 工作台项目切换时清除旧项目的待处理预览，并重新按新项目加载；确认/丢弃请求必须携带所选项目仓库。
- 不允许通过 KV 旧键或缺少 repo 的请求回退到跨项目共享状态。

**自动化测试：** `tests/code-pending-isolation.test.cjs`：
- `P2-PEND-001`：DO 身份按用户与规范化仓库隔离；不同用户或不同仓库使用不同 DO ID，非白名单仓库无 DO。
- `P2-PEND-002`：同一用户在两个授权项目分别创建待处理记录，读取结果互不覆盖。
- `P2-PEND-003`：对一个仓库创建的待处理记录，不能通过另一个仓库作用域 claim。
- `P2-PEND-004`：项目创建、替换清理和确认流程统一传递仓库作用域。
- `P2-PEND-005`：pending 查询与 force-clear API 必须提供明确仓库作用域。
- `P2-PEND-006`：工作台 UI 发送当前选择仓库，切换项目时刷新待处理预览。
- `P2-PEND-007`：丢弃清理只删除当前用户与当前仓库的 KV 待处理键，不触碰其他项目记录。

**通过条件：** 七项专属测试全部通过，且 `npm test` 与 `npm run build` 成功。任何缺少仓库作用域或仓库不匹配的操作必须拒绝，不得跨项目读取、覆盖或清理。

**测试边界：** Node 测试直接提取 Worker Durable Object 类与辅助函数，使用隔离 storage/fetch 模拟；它证明代码路径的仓库隔离逻辑，不等同于 Cloudflare 已部署 Durable Object 的真实网络并发验收。真实多项目部署仍需在隔离 Worker Preview 上验证，生产配置与生产数据不参与。


## 21. 第二阶段：工作台历史版本与回滚的多项目隔离（P2-HISTORY-001～006）

**目标：** 同一用户在多个 CODE_REPOS 授权仓库中的提交历史、丢弃审计和回滚入口必须按用户与仓库隔离；项目 A 的历史不能显示在项目 B，也不能通过 B 的回滚请求操作 A 的提交。

**实现约束：**
- 历史 KV key 由用户与规范化 owner/repo 共同组成。
- 读取、写入历史必须先验证仓库在 CODE_REPOS 白名单内，并过滤记录 repo。
- 旧版用户级历史迁移时，只把 repo 与当前项目匹配的记录复制到项目级 key；不把其他项目记录带入。
- 历史查询 API 必须要求 repo；回滚请求必须同时提交 repo 与历史记录 ID，并在同一项目作用域内解析记录。
- 工作台历史列表和回滚请求使用当前选中的项目仓库。

**自动化测试：** `tests/code-history-isolation.test.cjs`：
- `P2-HISTORY-001`：历史 key 按用户和规范化仓库隔离。
- `P2-HISTORY-002`：保存一个项目历史时，不写入另一个项目的记录。
- `P2-HISTORY-003`：旧版用户级历史迁移时，仅按当前仓库过滤。
- `P2-HISTORY-004`：非白名单仓库不能读取或保存历史。
- `P2-HISTORY-005`：前端历史查询与回滚请求均携带当前仓库。
- `P2-HISTORY-006`：兼容旧三参数历史写入调用时，从记录中推导仓库，并仍然执行白名单与仓库过滤。

**通过条件：** 六项专属测试全部通过；`npm test` 与 `npm run build` 成功。

**测试边界：** 历史 KV 使用隔离模拟；不读取或修改生产用户历史。迁移逻辑只复制匹配当前仓库的记录，旧 key 保留供其他授权仓库后续迁移，不会由某一项目的清理操作删除。


## 22. 第二阶段：项目聊天记忆的多项目隔离（P2-MEM-001～007）

**目标：** 同一用户在不同 CODE_REPOS 仓库中的代码助手记忆必须彼此隔离；项目 A 的用户上下文、AI 回复和确认记录不得注入项目 B 的模型提示词。

**实现约束：**
- 记忆 KV key 同时包含用户标识和规范化 owner/repo。
- 记忆读取、追加与保存均验证仓库属于 CODE_REPOS 白名单。
- 代码助手按本次解析出的目标仓库读取和写入记忆；未指定仓库时只使用当前允许的默认项目。
- 每个项目独立保留最近 20 条记忆。
- 项目聊天记忆不得复用工作台提交历史的共享 KV key。

**自动化测试：** `tests/code-memory-isolation.test.cjs`：
- `P2-MEM-001`：记忆 key 按用户和规范化仓库隔离。
- `P2-MEM-002`：项目 A 的记忆不会注入项目 B 的模型提示词。
- `P2-MEM-003`：同一仓库内不同用户的记忆也彼此隔离。
- `P2-MEM-004`：CODE_REPOS 白名单外的仓库不能读取或写入记忆。
- `P2-MEM-005`：每个仓库独立保留最新 20 条记忆。
- `P2-MEM-006`：代码助手确认、用户输入和 AI 回复记忆均写入解析后的目标仓库。
- `P2-MEM-007`：项目聊天记忆不再读取或写入工作台共享历史 key。

**通过条件：** 七项专属测试全部通过；完整测试集与构建成功。

**测试边界：** 使用隔离 KV 模拟验证跨项目、跨用户隔离；不读取生产用户记忆，不写入生产 KV。


## 23. 当前推进记录（2026-11-29）

### 最近一次真实 CI 验证

- PR：[#175](https://github.com/tianxin1300/openmanus-gateway/pull/175)，Draft / Open，目标分支 `code/permission-boundaries-20261129`，工作分支 `code/task-lifecycle-20261130`。
- 验证提交：`a4bbae2685d7711f7360aee76cd96ef6c739ec08`。
- Actions：`test-project #1485`，Run ID `46313537763`。
- Node TAP：357 tests，357 pass，0 fail，0 skipped。
- Build checks：通过。
- Playwright：Chromium · iPhone 13/13；WebKit · iPhone 13/13；WebKit · iPhone 13 Pro 13/13；WebKit · iPad 9th generation 13/13。
- GitHub branch / PR lifecycle E2E：通过；Workbench merge transaction GitHub API E2E：通过。
- 浏览器缓存步骤成功；此记录不要求重新安装或重复下载已有浏览器缓存。
- 本次 CI 证明该提交在上述自动化测试和隔离 Preview 检查中通过；不代表已合并或已部署生产。

### 失败修复闭环核对

此前相邻失败运行暴露的测试隔离问题（测试沙箱缺少 `codeRunnerLockCall`、`CODE_PROJECT_CONTEXT_PATH`）以及项目全景测试夹具不一致，已在后续提交修正；#1485 原始日志中 `P2-CONTEXT-001`、Actions retry、`ACCEPTANCE RETRY-ROLLBACK-01` 均为 `ok`。因此这些旧失败不应再次重复提交修复。

### PR 范围与阶段边界

- 当前 PR #175 的 GitHub 元数据显示 16 个变更文件、99 个 commits；PR 描述目前写的是第 10 项的三文件最小增量。两者范围描述不一致，必须在后续阶段审查中逐文件核对，不能将整条 PR 自动视为仅包含第 10 项。
- 第 10 项任务生命周期元数据测试已随 #1485 通过；远端取消与中断恢复的真实运行行为仍不能仅凭模拟测试宣称已完成。
- 本次没有合并 PR、没有部署生产，也没有修改 `codeRetryRun` 或冻结工作流。
- 尚未完成：14 项目标的逐项源码盘点、PR #175 的 16 文件归属核验，以及尚无专属测试/真实 Preview 证据的功能验收。未完成项不得标记为通过。
- 后续推进原则：先对照仓库现有实现和本文件的验收映射查缺补漏；只修复有证据的缺陷；每次修复关联具体测试与验证 run；禁止为追求绿灯删除、跳过或弱化测试。


## 24. PR #175 变更范围复核（2026-11-30）

本节按 GitHub PR 文件清单复核，不把 PR 描述当作实际变更清单。

### 16 个变更文件的归属

| 文件 | 实际归属 | 复核边界 |
|---|---|---|
| `worker.js` | 个人偏好、任务运行索引/阶段映射、取消/刷新/重试、自动修复上下文、CodeRunnerDO 状态汇总 | 同一文件包含多个目标，不能整体归为第 10 项；取消与重试远端并发语义不能仅凭静态断言验收 |
| `frontend/index.html` | 工作台/任务生命周期界面接线 | 需结合 UI 测试和真实预览验收，不将 Node 静态契约等同手机实测 |
| `tests/code-auto-debug.test.cjs` | 项目全景、自动调试静态契约 | 沙箱提取 Worker 函数；不等于真实 GitHub Actions/Cloudflare 运行 |
| `tests/code-auto-debug-runtime.test.cjs` | 自动调试状态机运行测试 | GitHub API、KV 等由测试替身模拟 |
| `tests/code-auto-debug-cloudflare-e2e.mjs` | Cloudflare 隔离 Worker E2E 脚本 | 只有对应 workflow run 成功才可记为真实 Preview E2E 通过 |
| `tests/code-auto-debug-e2e-wrapper.mjs` | Cloudflare E2E Worker 导出包装 | 属于 E2E 支撑，不是独立产品功能 |
| `.github/workflows/code-auto-debug-cloudflare-e2e.yml` | Cloudflare E2E 自动化流程 | 需单独核对触发记录与真实执行结果 |
| `tests/code-user-preferences.test.cjs` | 个人偏好/项目风格隔离与兼容测试 | 当前包含 9 项偏好测试；KV 为内存替身 |
| `tests/code-run-index-isolation.test.cjs` | 任务运行索引隔离与状态摘要测试 | 需区分索引模拟与远端 Actions 状态真实性 |
| `tests/code-mode-providers.test.cjs` | 既有 Actions 重试行为回归 | #1485 已通过，不重复修复已通过断言 |
| `tests/code-permission-guard.test.cjs` | 权限/运行锁回归测试 | #1485 已通过，不把旧失败当成当前失败 |
| `tests/workbench-acceptance.test.cjs` | 工作台验收回归 | #1485 已通过；测试通过不替代设备手工验收 |
| `tests/workbench-ui.spec.cjs` | 移动端工作台 UI | #1485 四套浏览器/设备各 13 项通过 |
| `ACCEPTANCE.md` | 验收证据与阶段记录 | 本节为范围盘点记录 |
| `.github/workflows/test-project.yml` | 测试、构建、浏览器缓存及 E2E 编排 | 浏览器缓存已命中；不得重复安装已有浏览器 |
| `.github/workflows/deploy-branch-preview.yml` | 独立分支预览部署流程 | 变更涉及预览基础设施，不等于已部署生产 |

### 当前证据与明确缺口

- 代码祖先提交 `a4bbae2685d7711f7360aee76cd96ef6c739ec08` 的 `test-project #1485`（Run ID `46313537763`）已记录 357/357 Node 测试通过、构建通过，以及四套 Playwright 各 13/13 通过。文档提交 `f8c879c19db5a8419097106a977c2e75d5e2f318` 未触发新的 workflow run；不得把 #1485 说成验证了文档提交本身。
- 项目偏好测试明确覆盖个人偏好跨项目共享、项目风格按仓库隔离、清空个人偏好和旧键兼容；测试使用内存 KV，不代表生产 KV 迁移已验收。
- 自动调试测试覆盖项目全景生成、修复次数上限、失败分支回滚、匹配 Check Run 诊断和真实 Worker E2E 工作流契约；其中多数 Node 测试使用隔离 VM/KV/GitHub API 替身。真实 Cloudflare E2E 必须以独立 workflow run 为证。
- 此处此前识别的 codeCancelRun 并发取消风险已在第 25 节修复：按用户/仓库/run_id 使用独立操作锁，锁内重新读取记录，并在 finally 释放锁；新增 RUN-LIFECYCLE-22 覆盖并发取消。
- 并行子任务重试此前复用父任务 request_id，导致相同 ID 的幂等 claim 可能允许并发请求同时通过；已改为每次操作独立 token，并使用独立的 per-run retry 锁，避免与全局并行部署锁冲突。新增 RUN-LIFECYCLE-20/21 覆盖并发重复触发和异常释放。
- PR 描述与 16 文件实际范围不一致；本次完成了文件归属盘点，但尚未重写 PR 描述或改变 PR 状态。

### 下一步验收原则

1. 以 14 项目标为主索引，将每项拆成“源码入口、专属测试、真实预览/设备证据、未覆盖项”，不按 PR 文件数量推断完成度。
2. 对项目全景提取、自动修复、偏好存储和手机编辑等非第 10 项目标继续查缺补漏；只在确认真实实现缺陷后提交最小补丁。
3. 第 10 项本轮已针对取消与并行重试的真实并发漏洞完成最小修复；Run #1495 同一代码 SHA 的完整 CI 已通过，后续仅在出现可复现回归或新漏洞时重新打开。
4. 任何新修复先跑针对性测试，再按必要性跑完整验证；不重复安装浏览器、不盲目重跑已通过工作流。
5. 每次新增验证记录提交 SHA、Run ID、实际通过/失败数量和测试类型；模拟结果与真实 GitHub/Cloudflare/设备验收分开记录。


## 25. 第10项并发漏洞修复（2026-11-30）

本次针对可复现的并发风险重新打开第10项，仅修复任务取消/重试的操作锁边界：

- 并行 Pages/Worker 子任务重试此前复用父任务 request_id。CodeRunnerDO 对相同 request_id 的 claim 按幂等成功处理，因此两个并发重试可能同时通过锁并重复调用 GitHub rerun-failed-jobs。现改为每次重试使用独立操作 token，获得锁后重新读取 KV 权威状态，并在 finally 中释放锁。
- 单任务/并行任务取消此前在读取记录后才写入 cancel_requested_at；并发请求可能同时读到未取消状态并重复调用 GitHub cancel。现按用户、仓库、run_id 使用独立 Durable Object 锁，锁内重新读取记录，finally 释放锁；不占用并行部署的全局运行锁。
- 新增 RUN-LIFECYCLE-20：并行子任务并发重试只允许一个 GitHub rerun 请求。
- 新增 RUN-LIFECYCLE-21：GitHub 已接受重试但本地持久化异常时，操作锁仍释放。
- 新增 RUN-LIFECYCLE-22：并发取消请求只允许一个 GitHub cancel 请求。

代码提交：
- 并行重试锁修复：dcf89257dff67f73ca220c01861faac4b2456de0
- 取消操作串行化：b7cbe45ee2914bffc1588f2302d3777c1abf3793
- 并行重试锁与全局部署锁隔离：96d7cd39d3832d15eee4269a859a1a7417a2c05a
- 并行重试并发/异常清理测试：5b15685b1ff474837dee6d6949f544f18f9dc738
- 并发取消测试及测试夹具：ec41d98e9ff36d7643e0ec26965e05c27dbc3bf9

验收状态：已通过同一代码 SHA `96d7cd39d3832d15eee4269a859a1a7417a2c05a` 的完整 CI。`test-project #1495`（Run ID `46317959820`）：Node TAP 360/360 通过、0 失败；Build 通过；Chromium · iPhone 14、WebKit · iPhone 14、WebKit · iPhone 13 Pro、WebKit · iPad 9th generation 各 13/13 通过；GitHub branch/PR lifecycle E2E 与 Workbench merge transaction GitHub API E2E 均通过。独立 Preview `deploy-branch-preview #247`（Run ID `46318012680`）测试、构建、部署、curl HTTP 200 与 Playwright 打开检查均通过。Playwright 浏览器缓存命中，日志明确显示浏览器二进制下载跳过。\n\n**第10项状态：冻结。** 后续不再进行重复实现或常规重构；只有出现可复现的状态错误、取消/重试竞态、安全漏洞或回归测试失败，才重新打开第10项。未合并 PR、未部署生产。

## 26. 2026-11-30 推进记录补记：第10项冻结与后续失败核查

### 第10项冻结边界

- 第10项（任务状态、阶段、取消/重试生命周期）沿用第25节冻结结论；本补记不把后续安全审查重新归入第10项，也不新增第10项功能或重复执行其专项验收。
- 2026-11-30 后续提交中，历史回滚受保护路径校验、Diff 敏感文件内容脱敏、重命名前后路径保护，归属第8项 Diff/回滚安全与第9项权限边界；不得记为第10项进度。
- PR #175 为 Draft / Open 仅是 PR 流程状态，不构成排除其功能素材的理由。其当前 head/base 和逐文件独有差异以文末第30节校准记录为准；已覆盖部分不重复搬运，main 缺失的独有功能仍需提取、验证并整合。

### 最新真实 CI 结果（失败，不得标记通过）

- Workflow：`test-project #1505`，Run ID `46319846881`，对应上述 HEAD。
- Job ID：`141525182224`；`Execute tests` 失败。
- Node TAP：308 项，305 pass、3 fail、0 skipped；构建/其他步骤状态不能覆盖测试失败结论。
- 已从该 Job 日志确认的首个明确错误：`tests/workbench-acceptance.test.cjs:1787` 存在非法正则表达式，Node.js 报 `SyntaxError: Invalid regular expression flags`，导致该测试文件无法加载。日志中的表达式为 `/secret-value|\\\\.env\\\\.production|secrets\\\\/service\\\\.json/`；需要在统一检查测试源码与夹具后修正转义，不得删除或弱化安全断言。
- 该次失败不能归咎于第10项，也不能声称第8/9项已通过验收。修复前不重跑整套工作流；先整体核对受保护路径、Diff 脱敏、rename 两端校验及其测试，再一次性修复并提交。
- Run #1503（Run ID `46319731078`）此前也失败；其失败原因尚未在本补记中完成日志核实，不作推断。

### 防止重复消耗 CI 的执行约束

1. 第10项按当前 main 实现和验收证据维护；历史阶段的冻结范围不自动延续。若出现可复现的生命周期状态错误或取消/重试竞态，继续在原实现上修复并补充专项测试。
2. 同一安全问题的源码、测试夹具、静态断言和文档必须先整体核对，再作为一个修复批次提交；禁止逐文件拆成多次提交触发重复 CI。
3. 失败后先读失败 Job 日志，确认具体测试名、文件、行号和实际错误；不得盲目重跑或重复提交尚未修正的文件。
4. 本节记录的是失败事实和待修复项，不是验收通过声明。只有修复后同一代码 SHA 的验证结果全部通过，才能更新对应第8/9项状态。


## 15. 任务身份与工作流任务链（TASK-LINEAGE / TASK-WORKFLOW）

### TASK-LINEAGE-01～12 — 对话、代码修改与工作台任务身份连续性

自动化测试：tests/task-id-lineage.test.cjs。

覆盖：对话任务在模型执行前生成稳定 task_id，编辑消息生成新 ID；pending、确认、提交历史沿用同一 ID；临时分支创建/保存/审核/合并/预览/丢弃和审计事件绑定任务身份；verify/deploy/both 及 Pages/Worker 子任务共享 task_id，且与 request_id 分离。

通过条件：12 项专属测试全部通过；错配任务不得执行工作台写操作。

### TASK-WORKFLOW-01～11 — 工作流上下文与子任务关联

自动化测试：tests/task-id-workflow-context.test.cjs。

覆盖：task- 前缀与格式校验、repo 授权检查；活动分支缺失/错配 task_id 在 dispatch 前拒绝；匹配 ID 原样保留；legacy branch 安全补链；verify/deploy/both 共用 codeWorkflowContext；both 路由转发 repo/ref/task_id；前端同时启动请求携带当前工作台 task ID；父/子 run 与 durable task record 关联；GET /api/code/tasks 按登录用户、授权项目和 task_id 读取任务并刷新 Pages Preview 状态；生产部署入口固定 main。

通过条件：11 项专属测试全部通过；错配时不得触发 GitHub Actions dispatch。

**当前验证边界：** test-project Run 46489267254（代码 SHA fcdf89eab93d273b5dacf7f9c092013d8476d923）的 Node TAP 为 406/406、0 fail、0 skipped，Build checks 成功。该次 push 未执行 Pages Preview、Playwright 或真实 Cloudflare Runtime E2E；这些仍为未验收项。


## 27. Worker Preview 的任务 API 认证与隔离检查（2026-11-30）

### 本次查缺补漏
- 历史快照：PR #175（HEAD `a2996734`）相对当时 main 落后 107 commits，当时未发现需要再次搬运的独有提交，PR 处于 Draft。该结论不替代当前 base/head 复核；发现 main 缺失且依赖完整的成果时仍应提取整合。
- 对照 PR #210（HEAD `af065a30`）：任务 ID、任务记录、工作流上下文、子任务 run 关联和任务查询 API 的核心实现已经在 main；不重复复制 Worker/frontend。PR #210 当时保持 Draft；该流程状态不构成长期冻结，后续仍按最新 base/head 逐项核对，只提取 main 缺失的独有成果。
- 找到一处仍缺少的真实验收：main 的 `deploy-worker-preview.yml` 只检查 Worker Preview 首页 HTTP 200，没有验证 `/api/code/tasks` 的认证与用户/仓库隔离；预览配置也没有显式设置该预览唯一授权的 `CODE_REPOS`。
- 已在 main 的独立 Worker Preview 工作流中补齐：预览配置将 `CODE_REPOS` 限定为输入仓库；在本次独立 KV namespace 内写入两个短期随机测试 token 和一个 `task-` 任务记录；部署后要求任务 API 正常用户 HTTP 200、跨用户 HTTP 404、未授权仓库 HTTP 403、匿名 HTTP 401，全部通过才会标记 Preview deployment ready。
- 测试 token 只写入临时预览 KV，使用 GitHub Actions mask；生产 KV 与生产 Worker 均不参与该预览测试。

### 代码与验证证据
- 主要提交：`7f874f0ac9da062c44e049e0826e6da7484ac2d8`（加入预览任务 API 检查）；`32d98cde173acfa2ffdf13f5ada2e18831f00882`（修正 shell 换行转义）；`3b050c730ee7e636211a3f416f828a7cfbaa38e5`（修正静态测试的换行解析）。
- 新增 `tests/deploy-worker-preview-task-api.test.cjs`，4 项静态契约检查覆盖预览 repo scope、隔离 KV fixture、四种 API 身份响应以及 shell/GITHUB_ENV 换行边界。
- 最新完整 Node/Build 验证：`test-project` Run ID `46497023573`，测试代码 SHA `3b050c730ee7e636211a3f416f828a7cfbaa38e5`；Node TAP 616/616 pass、0 fail、0 skipped；Build checks success。
- 同一 run 的 Pages Preview、Playwright（iPhone/iPad）、GitHub lifecycle E2E、Workbench merge E2E 均 skipped。新增的 Worker Preview 真实 API smoke test 尚未执行，因为 `deploy-worker-preview.yml` 是受控的 workflow_dispatch 流程；静态契约通过不能替代真实 Worker Preview 验收。
- 本次没有生产部署。上一中间提交 Run `46496779236` 的 615 pass / 1 fail 是新测试把换行符当作字面反斜线解析，已在后续提交修正；没有删除或弱化断言。

### 后续动作
1. 在具备受控 Cloudflare Secret 的手动触发条件下运行独立 Worker Preview create，核验四种真实 HTTP 状态；完成后按 deployment metadata 删除 Preview 与专用 KV，并验证资源已消失。
2. 继续审计其他 PR 的独有功能，不再重复整合 #175/#210 已存在于 main 的任务链。
3. 每次推进都区分静态测试、Node 模拟、真实 Cloudflare Runtime、Preview、移动设备验收；未执行项不得标记通过。


## 28. 真实 Runtime task lineage 与 110 项工作台矩阵（2026-11-30）

### task_id 真实运行链
- main 的 Worker 在真实分支创建时生成 `task-` 格式 task_id。Runtime E2E 不再自造 ID，而是读取 `branch/create` 返回的 `created.task_id`。
- Runtime E2E helper 在同一活动分支的重复 create、merge、discard 请求中读取当前分支记录并自动转发 task_id；测试断言重复 create 不改变 ID，merge 返回同一 ID，随后 `GET /api/code/tasks` 能读取 `stage=committed` 和 `committed` 事件。
- 保留隔离 E2E Worker 的专用 secret 门禁；其 KV 历史检查只访问本次临时 Worker 专用 KV，不访问生产 KV。

### 110 项真实 Cloudflare Runtime 矩阵
- main 新增 `tests/workbench-live-unique-cases.mjs`，由 `workbench-cloudflare-e2e.mjs` 调用四个独立套件：Online 30、Race 20、Recovery 15、Project-name 25；另有 20 个安全/权限场景，总计 110 项真实 HTTP/DO/KV/GitHub 场景。
- 新增 `tests/workbench-live-e2e-contract.test.cjs`，验证矩阵套件、危险写操作确认参数、E2E DO/KV 路由 secret 门禁、手动触发和清理、main SHA 不变及临时分支清理契约。
- 当前 Cloudflare Runtime workflow 保持 `workflow_dispatch` 手动触发；矩阵的 110 项真实场景尚未实际运行。Node 静态契约通过不能替代真实 Worker/DO/KV/GitHub E2E。

### 最新验证
- task-lineage Runtime E2E 适配与矩阵静态契约修复提交：`6e70e9d966fc0029df1d0861276b4180151c8b3b`、`f95ac6939e033280c3da1953dcd1acf985d7951a`。
- 最新 test-project Run `46498528673`，代码 SHA `f95ac6939e033280c3da1953dcd1acf985d7951a`：Node TAP 624/624 pass、0 fail、0 skipped；Build checks success。
- Pages Preview、Playwright（iPhone/iPad）、GitHub lifecycle E2E、Workbench merge E2E 均 skipped；手动 Cloudflare Runtime 110 项矩阵未运行。
- 中间 Run `46497874893` 为 619 pass / 5 fail：3 项旧 task-lineage 静态断言未适配运行脚本的自动 task_id 继承；2 项矩阵契约断言错误假定项目用例有静态 ID 列表和不存在的 workflow 字段。现已改为检查 Worker 返回 task ID、自动继承逻辑、动态项目用例和实际工作流资源变量，没有删除 110 项 live cases。
- 本次没有生产部署。

### 后续
1. 在受控手动触发中运行 `workbench-cloudflare-e2e.yml`，取得 110 项真实场景的逐项结果，并核对临时 Worker、KV、DO、GitHub refs 全部清理。
2. 继续按功能差异审计其他 PR；不重复整合 main 已有的 #111/#175/#210 task lineage。

## 29. 真实 Cloudflare Runtime 110/110 验收完成（2026-11-30）

### 本批代码与 CI
- `tests/workbench-cloudflare-e2e.mjs` 与 `tests/workbench-live-unique-cases.mjs` 的真实运行脚本已按当前任务安全契约修正：破坏性 discard 显式传 `confirm_delete` 和当前分支 `task_id`；恢复套件复用同一安全清理 helper；项目名称矩阵清理也绑定当前 task_id。
- `WB3-ONLINE-005` 改用仓库实际存在的 `package.json`，不再假设仓库存在 `README.md`。
- `tests/workbench-cloudflare-task-lineage.test.cjs` 同步更新，静态断言现在检查清理调用同时携带确认参数和 task_id。
- 质量门禁从 PR #144 的素材提取 `tests/workflow-trigger-contract.test.cjs`，防止 `test-project.yml` 重复声明 `workflow_dispatch`。提交 `e8df2d36`。
- 运行 `46504828410`（代码 SHA `c037910c6dcd2000ea9f704cc1e90fb9a9d7f21a`）：Node TAP **664/664 pass、0 fail、0 skipped**；Build checks success。Push 触发下 Pages Preview、Playwright、GitHub lifecycle E2E 和 Workbench merge E2E 均 skipped，不计为通过。
- 运行脚本修复提交：`5523397ed65c0b85d7d69edf1d4be4e3920be465`；静态契约更新提交：`c037910c6dcd2000ea9f704cc1e90fb9a9d7f21a`。

### 真实 L4 Runtime 结果
- 运行 `46505108217`，工作流 head/main SHA `01b0f83084d8f0dc696e647b26478e0146433ade`，最终 conclusion success。
- **110/110 个真实 L4 场景通过，0 failed，0 not attempted**：Online 30、Security 20、Race 20、Recovery 15、Project-name 25。
- 覆盖真实 Worker HTTP 路由、SQLite Durable Object 锁竞争/续租/释放、KV 分支与历史记录、GitHub 临时分支创建/合并/清理。
- 真实测试产生的合并提交 `0600f8f5621e7986d20811031a14f1a67ba82a60` 位于一次性 E2E 目标分支，不是 main。
- 日志明确验证 main 在运行前后保持同一 SHA `01b0f83084d8f0dc696e647b26478e0146433ade`；临时 Worker、DO 类、KV namespace 和本次临时 GitHub refs 清理成功。
- 中间运行 `46503554296` 的 46 项失败是 E2E 测试清理漏传确认参数/task_id 导致活动分支残留，并且一个文件样本不存在；没有通过放宽权限或删除断言来修复。
- 重试 `46504967709` 在 Cloudflare KV namespace 创建阶段收到 HTTP 404，未进入 Worker 部署；清理步骤确认未创建临时资源。随后 `46505108217` 成功完成全量矩阵。
- 本批没有生产 Worker 部署或生产 Pages 发布。

### 分支素材去重结论
- #175/#210/#111/#114 的 task_id/task lineage 部分核心已在 main；这只代表对应功能不重复搬运，不代表这些 PR 的其他差异被排除。所有 PR（包括 Draft/冻结项）仍须逐文件审计其 main 缺失的独有功能。
- #148/#153/#157/#165/#167/#170 当前 head 相对 main 没有独有提交，不重复搬运。
- #141/#144 的项目概览与自动修复能力已在 main；#144 仅有一项 main 缺失的 workflow trigger contract test，本批已提取。
- #136 的 541-case 计划文档与旧移动预览测试不直接移植：旧 Playwright spec 使用 main 当前不存在的选择器（如 `#wb-open`、`#wb-preview`、`#wb-prev-refresh`、`#wb-runlogs-tab`），其独立浏览器 workflow 与现有 `test-project` 预览/Playwright 链重复；main 现有 13 项功能型 UI 测试及 110 项真实 L4 矩阵保留。
- #132 分支带有 SearXNG 相关 UI 痕迹；main 已通过现有 `runConnectors(["searchpool"])` 使用 Search Pool，不再引入 SearXNG。
- 发现一个历史取消运行遗留分支：`e2e-workbench-runtime-46208325955`（来源 run `46208325955`，状态 cancelled，无 PR 引用）。本次新运行没有遗留 refs；当前 GitHub connector 没有删除 ref 的写操作，旧分支仍需通过有权限的 GitHub 删除操作清理。

### 仍未验收
- 本次 Node/Build 成功不代表 Pages Preview 或 iPhone/iPad Playwright 成功；它们在 push 触发时 skipped。
- 没有进行实体 iPhone/iPad 操作，也没有生产部署。
- 下一步先处理上述历史 E2E 遗留 ref 的安全清理，再继续审计尚有独有提交的 PR 素材；每次只提取 main 缺少且依赖完整的功能单元。

### 文档同步说明
- 当前 main HEAD 为 docs-only commit `bfae4ce719cf02ef8f1302d3d79d22d9a24e7dd6`，仅修改本文件、`PROJECT-HANDOFF-2026-11-30.md`、`PROJECT-MEMORY.md` 三份记录；不改变 Worker、前端或测试代码。
- 真实 Runtime 验收所用代码 HEAD 仍是 `01b0f83084d8f0dc696e647b26478e0146433ade`；Node/Build 验收代码 SHA 为 `c037910c6dcd2000ea9f704cc1e90fb9a9d7f21a`。


## 30. 2026-12-01 当前状态校准：所有 PR 均作为功能素材

> 本节优先于本文档此前任何将 Draft/冻结 PR 排除出成果回收范围的旧表述。PR 状态只代表协作/审查状态，不代表功能价值或整合资格。

### 当前 GitHub 状态（读取时间：2026-12-01）
- main ref：`ea9f4f267e630bfde088df7a527c8076875c49a8`。
- 当前开放 PR：20 个，全部 Draft（PR #203 已因功能完全重复而关闭）。Draft 不能作为跳过审查的理由，也不能直接等同于可整包合并。
- 开放 PR 清单（编号 / 分支）：#210 `integration/task-id-lineage-consolidation-20261130`；#175 `code/task-lifecycle-20261130`；#170 `code/permission-boundaries-20261129`；#167 `code/workbench-permission-guards-20261129`；#165 `code/workbench-undo-safety-20261129`；#157 `code/mobile-workbench-quick-actions-20261129`；#155 `code/editor-ai-completion-20261129`；#153 `code/workbench-user-preferences-20261129`；#150 `code/mobile-workbench-edit-run-20261129`；#148 `code/chat-work-integration-20261129`；#144 `code/auto-debug-item2-20261129`；#141 `code/project-overview-20261129`；#136 `code/workbench-541-expansion-20261129`；#133 `code/workbench-behavior-tests-20261129`；#132 `feat/searxng-web-search-evidence-20261129`；#111 `code/unified-task-id-lifecycle-phase2-20261129`；#106 `code/phase2-acceptance-matrix-20261129`；#102 `code/run-index-repo-isolation-20261129`；#69 `code/dynamic-project-registry-preview-phase2-20261128`；#61 `code/workbench-acceptance-phase1-20261128`。

### 对 PR #175 的正确处理
- PR #175 当前为 Open + Draft，head `a2996734d732ea1fb00b74645274ae0741444d7f`，base 为 `code/permission-boundaries-20261129`。它的 18 个改动文件全部属于功能素材审计范围。
- 当前 main 的 `worker.js` 已存在 `codeTaskPhase`、`codeCancelRun`、`codeRefreshRun`、`codePersistRun`、`codeRunIndexSummary` 等任务阶段/取消/刷新/持久化逻辑；main 的 `tests/code-run-index-isolation.test.cjs` 已包含 RUN-LIFECYCLE-01～22 对应测试标识。这证明部分核心实现已在 main，不能据此推断 PR #175 的 18 个文件全部没有独有价值。
- 继续审计必须以 PR 的真实 base/head 和逐文件 patch 为准：把已存在的功能标记为“已覆盖”；把 main 缺少的独有功能、测试、修复或文档契约列出，检查依赖和安全边界后提取。若提取后的功能通过验证，就整合进 main；不因 Draft/冻结而排除。
- PR #175 的历史流程状态无需改变，其代码仍参与功能级审计。整支迁移与提取独有功能是两件事；优先核验并整合可验证的功能单元，避免把堆叠分支历史整体覆盖到 main。

### 后续统一执行规则
1. 21 个开放 PR 全部进入素材审计队列；关闭、冻结、Draft PR 以及已合并 PR 的历史差异，也按需用于查漏，不预设排除名单。
2. 每个 PR 先确认 base/head SHA，再读取完整 changed files / patch；对照 main 的实际代码、测试和工作流，建立“已覆盖 / 独有可整合 / 依赖未满足 / 重复 / 有风险”结论。
3. 先处理依赖链底层和可独立验证的功能；不得仅凭旧交接记录中的“已覆盖”标签跳过当前代码核验。
4. 每次功能整合必须对应代码提交和真实验证；Node、Build、Preview、Playwright、Cloudflare Runtime 分开记录，skipped 不算通过。
5. 第10项不重复造轮子，但其 PR 素材仍参与全局查重和功能补缺；只有发现 main 缺失的独有功能，或出现可复现缺陷，才作针对性修改。
6. 常规代码 PR 的相应生产部署按 2026-12-19 持续预授权规则执行；该规则不覆盖生产配置/资源变更、Secret/凭据或破坏性操作的专项安全门禁。

### 当前工作状态
- 本次完成的是事实源校准与规则纠偏，尚未提交任何 PR #175 的新代码增量，也未声称 21 个 PR 已完成审计或整合。
- 最近一次读取到的 Actions：test-project Run `46506876175` success（head SHA `2d4e3c766d7d6c92fdc433cfb0654e1c2250a82b`）。该 run 的测试数量及各 skipped 步骤须以其 job 日志为准；不能仅凭 workflow conclusion 宣称全部端到端验收通过。
- 本节记录时 main ref 为 `ea9f4f267e630bfde088df7a527c8076875c49a8`；如 main 再前进，下一次工作必须重新读取 main ref 和 PR head，不沿用本节 SHA。


## 31. PR #203 去重关闭与文档提交验证（2026-12-01）

### PR #203 的功能级查重结果
- PR #203 原本改动 5 个文件：`worker.js`、`frontend/index.html`、`package.json`、`tests/automation-token.test.cjs`、`PROJECT-MEMORY.md`。
- 与当前 main 逐文件核对：main 已有相同的 `/api/automation-token` GET/POST/DELETE 管理路由、`omcron_` Bearer 认证范围限制、个人中心生成/复制/撤销 UI、专用 Preview Worker host 限定；`tests/automation-token.test.cjs` 与 PR 分支 blob SHA 完全相同；main 的 `package.json` 已用 `node --test tests/*.test.cjs` 覆盖该测试。
- 因此 PR #203 的功能增量已经全部在 main，分支没有需要再次搬运的独有功能。PR 分支相对当时 main 落后 776 commits，且其旧 PROJECT-MEMORY 修改会带回过期的项目状态，应逐文件核验，仅提取 main 缺失且依赖完整的成果。
- 已将 PR #203 关闭为未合并的重复项（closed，merged=false）。这是去重清理，不是丢弃功能；长期自动化令牌功能仍保留在 main。

### 文档提交的真实验证
- 文档纠偏提交：`6d56b68707926e2dc84cf893b17e7892234ccfa1`。
- 对应 test-project Run `46520220977`：Node TAP **664/664 pass、0 fail、0 skipped**；Build checks success。
- 同一 push 的 Pages Preview、Playwright（iPhone/iPad）、GitHub lifecycle E2E、Workbench merge E2E 均 skipped；不得将其描述为端到端通过。diag-report Run `46520221030` success。
- 本次没有改动 Worker/前端功能代码，没有生产部署。

### PR 队列校准
- PR #203 已从开放队列移出，关闭原因是其全部功能增量已存在于 main。
- 当前开放 PR 数量由 21 降为 20；其余开放 PR 仍全部作为素材，不能因 Draft/冻结而排除。


## 2026-12-01 第二阶段重启：第 1–3 项真实验收记录

- 工作分支：`restart/phase2-roadmap-20261201`，从 main 基线 `8cc5c063f2955a1d74b5a24dc486deaed86c18fb` 建立；本节记录不代表已经合并 main。
- 第 1 项「项目全景」：复用 main 已有 `codeProjectOverview`、安全路径过滤、凭据脱敏、截断/超限 fail-closed、KV 持久化和模型调用前注入。Node/Build run `46521259563`（SHA `ec23c202bbf8edb4b40026c2fe5032e818ffc3b9`）664/664 tests pass，0 fail；其中 `P2-CONTEXT-001～003` 与 `P2-OVERVIEW-001～007` 全部为 ok。真实 Worker E2E run `46544682773` 再次验证主页 Code Mode 任务在 Agent 执行前生成并读取 `PROJECT_CONTEXT.md`。该文件是用户/仓库作用域的 KV 上下文工件，不写入项目 Git 工作树。
- 第 2 项「自动调试」：同一真实隔离 E2E 对 `frontend/devrun.js` 注入初始化保护回归；真实 `verify-project` 首次失败，现有模型链在 1 次修复后恢复产品代码，原验收测试 blob SHA 保持不变；验证重跑通过，任务分支 Pages Preview 成功，随后临时分支被丢弃。修复上限仍为 2 次，没有新增模型列表或框架。
- 第 3 项「聊天与干活打通」：同一 E2E 通过真实 OpenAI-compatible `POST /v1/chat/completions`、`code_mode=true` 进入所选项目 Agent，并成功创建项目任务；不是直接调用内部代码任务 API 的 mock。
- 第 4 项「可工作的文件编辑器」目前仅确认后端闭环部分：真实临时分支创建、文件读取、保存、回读、Actions 验证和丢弃均通过；手机端文件树/编辑器 UI 的 iPhone/iPad Playwright 与实体设备验收尚未完成，不标记为完成。
- 最终真实 E2E：run `46544682773` success。日志明确包含项目全景生成、真实聊天交接、自动修复、原测试不变、Pages Preview success、工作台文件保存/回读、Run/Verify success、分支丢弃和 Worker/三个 Durable Objects 清理成功。触发分支已自动删除；main SHA 前后保持 `8cc5c063f2955a1d74b5a24dc486deaed86c18fb`。
- 测试脚本修复：前两次真实 E2E 暴露 `/api/code/confirm` 和 Workbench save/verify/discard 调用漏传 `task_id`。已只在重启分支的 `tests/code-auto-debug-cloudflare-e2e.mjs` 中修复，后续 run `46544682773` 完整通过；未修改 Worker 生产逻辑。
- 仍未合并 main、未部署生产。下一步按 14 项顺序进入第 4 项，先核对现有移动端文件树/编辑器实现和 Playwright 素材，再只补真实缺口。


## 2026-12-01 第 4–5 项盘点与验收更新

### 第 4 项：可工作的文件编辑器

- 当前 main 已有文件树、编辑器、软换行 fallback、临时分支保存和 Run/Verify；没有重复新增编辑器框架。
- PR #150 的历史 test-project run `46260367607`：296 tests pass、0 fail、Build pass；Playwright 四个配置（Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9）各 11/11，共 44/44。该 PR 保留工作流/测试素材；按文件差异提取 main 缺失的有效成果，main 与该分支的编辑器产品源码无差异。
- 当前 main 的 PR #214 test-project run `46541665667` 中，Chromium iPhone 14 的 13 项里 12 项通过，包含“移动端打开文件、编辑、保存到临时分支并启动验证”；失败的是偏好设置用例，不是编辑器用例，因此 WebKit 后续步骤被 workflow 顺序跳过。
- 真实 Worker E2E run `46544682773` 另行验证了临时分支创建、文件读取、保存、回读、Actions 验证和丢弃。
- 结论：第 4 项的代码与四配置 Playwright 验收已有通过证据；仍未完成实体 iPhone 13 Pro / iPad 9 的人工设备验收，不将浏览器模拟写成实体设备验收。

### 第 5 项：记住人（读取偏好）

- main 已有个人偏好与项目风格的 user/repo scoped KV、授权 GET/PUT API、敏感值拒绝、长度上限、模型提示注入；`tests/code-user-preferences.test.cjs` 的 `P2-PREF-001～009` 在 main test-project run `46521259563` 全部 ok；该运行 664/664 tests pass、0 fail，Build pass。
- PR #153 分支与 main 对比 ahead=0、behind=343、无差异文件，已关闭为重复项（merged=false），保留分支作为素材；没有把已在 main 的功能重复合并。
- UI 偏好设置用例在 run `46541665667` 失败。Playwright artifact 的 network trace 证明，测试使用合成登录令牌，却没有 mock `/api/automation-token` 和 `/api/location`；真实 Worker 对这两个请求返回 401，页面按预期重新显示登录失效遮罩，导致“保存”按钮不可点击。这是测试隔离缺口，不是偏好 API 或保存按钮的已证实产品缺陷。
- 已在重启分支的 `tests/workbench-ui.spec.cjs` 补上这两个认证端点的成功 fixture，避免合成令牌请求真实 Worker；需要本分支下一次完整 test-project / 四浏览器验证确认修复。
- 第 12 项“偏好可编辑、清空和删除”的完整交互仍按原顺序留待后续阶段，不提前宣称完成。

### 当前工作分支差异边界

- `restart/phase2-roadmap-20261201` 相对 main 只包含路线/审计文档、项目全景行为测试、真实 E2E 脚本 task_id 修正和移动端偏好 UI fixture 修正；未修改 `worker.js`，未改 main，未生产部署。
- 项目全景新增行为测试 `P2-OVERVIEW-008～009`：断言上下文先持久化再进入模型提示；项目树/概览不完整或 KV 写入失败时必须在模型调用前停止。
- 下一步先用一个完整 PR CI 验证当前批量改动；通过后整合，再进入第 6 项之前先按顺序处理第 5 项 UI 验收。


## 2026-12-01 PR #215 完整验证通过

- 最新 head `9c8dc0e2d303bc6bcf13e271a578a7ba8c1ec357` 的 test-project run `46548623753`：成功；Node 测试 666/666、0 fail，Build 通过。
- P2-OVERVIEW-008/009 与 P2-PREF-001～009 均在该 run 中逐项通过。
- 四套 Playwright：Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9 均完成；之前三组成功、该轮最终 iPad 9 也完成且整个 job success。
- 真实 GitHub API Worker merge E2E 通过：临时目标分支生成正确双 parent merge commit、历史记录正确、目标 ref 指向合并提交、临时分支/记录清理；CAS 并发冲突被拒绝且保留竞争提交；main SHA 未变化。
- 同一 head 的 branch preview workflow_dispatch run `46548647124` 成功。此前 run `46547594372` 的失败根因是测试沙箱未注入 `codeTaskMatches`；已修正依赖装载并由新 run 实证通过。
- PR #215 当前仅改工作流、测试和路线/交接文档，未改 `worker.js`；main 尚未合并，未生产部署。

## 2026-12-01 第二阶段重启验收记录（PR #215）

- PR #215 已合并：merge commit 4ffafc3bef1646d972048190d4a9bda13f3bb8b0；PR head 6586bdd0a14a07d24c440566470e8056adc4adf6。
- PR head test-project run 46553352775：666/666 Node tests、Build、四组 Playwright（Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9）、GitHub branch/PR lifecycle E2E、Workbench merge transaction GitHub API E2E 全部成功。
- 同一 SHA 的 branch preview workflow_dispatch run 46553409949 成功；Pages Preview 已部署到独立预览地址。没有生产部署。
- 合并后 main run 46557515508：Node tests 与 Build 成功；push 事件条件下 Playwright、GitHub lifecycle 和 Workbench merge E2E 为 skipped，明确不计为本次合并后通过；PR head 上述全套 E2E 已通过。
- 合并后 Pages Preview check 成功；diag-report run 46557515334 成功并生成诊断报告提交 86b337b。
- 第 1～5 项的专属证据已记录于阶段章程；第 6 项代码补全仍在盘点/正式验收前，不标记完成。
- Cloudflare Workers Build 外部 check 在 PR head 上长期 pending；未声称通过。它不在当前可见活动 ruleset 中，branch protection 读取接口受限（403）。

## 2026-12-01 第 6 项合并与第 8 项任务检查点实施记录

### 第 6 项：编辑器代码补全撤销（PR #224）

- PR #224 已合并，merge commit：`0fe259424667712b15bad9074d585585d01e96f2`。
- 合并后 main 的 test-project run `46570601916` success；Node 测试、Build checks 成功。
- Cloudflare Pages 生产部署 check success。
- Cloudflare Workers 生产 Build `0e08e31d-acbd-4e5d-8bfb-a961637c383e` success，部署版本 ID：`fd286f38-37c7-4dff-ac86-43ccab130f34`。
- 本次只涉及前端和测试，没有改 `worker.js`。生产 Worker 构建/部署已由 Cloudflare check 确认成功；本记录没有独立的生产 Worker HTTP 200 探活证据，不将其写成已完成线上探活。

### 第 8 项：任务级不可变检查点与显式回滚状态（PR #230 已关闭未合并；唯一 hardening 候选为 PR #239）

- 分支：`workbench/task-checkpoint-rollback-20261201`。
- 最新已完整验证的代码 head：`9a6fc3c701a3e9fbec6c9fda37ca2711688a9d6e`。
- 为 AI 临时分支持久化任务检查点：基准 ref/SHA、任务分支、任务文件原始 blob SHA；手动 Workbench 文件在首次保存时记录原始 blob SHA，后续保存不得覆盖该值。
- 接受修改写入历史时携带检查点；回滚时校验检查点基准 SHA、文件路径和基线 blob SHA，校验不一致则在任何 GitHub 写入前拒绝。
- 显式回滚状态为 `rolling_back`、`rolled_back`、`rollback_failed`。开始状态无法持久化时不执行回滚；回滚结果终态无法保存时不得报告成功。
- 旧历史记录仍保留原回滚路径；不把缺少检查点的历史伪装成新格式。
- 本次尚未把模型超时、取消、验证失败、预览失败等所有失败类型自动接入回滚；这些触发器仍是后续独立工作，不标记已完成。

### PR #230 验收证据

- test-project run `46572099484` success：Node TAP **668/668 pass、0 fail、0 skipped**；Build checks success；Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9 四组 Playwright 均通过；GitHub branch/PR lifecycle E2E 和 Workbench merge transaction GitHub API E2E 均通过。
- 同一代码 head 的 branch preview run `46572138010` success：临时 Pages Preview 部署成功、curl HTTP 200、Playwright 打开预览成功。
- Cloudflare Pages PR Preview check success。
- Cloudflare Workers Builds 外部 Preview check 与仓库自己的 Build checks 分开记录；在确认其最终状态/原因前，不把它记为通过。
- PR #230 已 Closed；其实现仅作为素材，已覆盖部分不重复搬运。当前唯一 hardening 候选是 PR #239，待本节当前 head 的验收记录与合并决策。


### Cloudflare Worker Preview 外部检查归因（只读诊断，2026-12-01）

- 只读诊断工作流 run `46573086558` 检查 Build ID `eeead3dc-a6e7-477c-8cc6-67ddc9319831`，artifact 为 `cloudflare-build-eeead3dc-readonly-diagnostic`。
- Cloudflare 返回 `status=stopped`、`build_outcome=cancelled`。日志证明 `npm run build` 成功，随后开始执行 `npx wrangler preview`；没有看到编译失败，也没有生产部署。
- 该 Build 的来源分支是临时 E2E 分支 `e2e/workbench-46572099484-1-base`，对应临时 trigger `e2e/workbench-46572099484-1-base`；trigger 在 E2E cleanup 时于 `2026-12-01T04:01:44.369Z` 被删除。因此这是临时 E2E trigger 被清理导致的取消，不是 PR #230 的 Worker 代码构建失败。
- Cloudflare Worker Preview 设置显示 PR 分支 `workbench/task-checkpoint-rollback-20261201` 已注册且 `auto_build=true`；但本次读取的最近 50 条 Worker-tag build history 中未找到该精确分支的 build 记录。因此不能声称该 PR 分支的 Worker Preview 已成功。
- PR #230 的仓库 Node/Build、四设备 Playwright、GitHub lifecycle E2E、Workbench merge/CAS E2E 和独立 Pages Preview HTTP 200 均已通过；Cloudflare Worker Preview 仍单独标记为未验证。该记录中的 PR Draft 是当时流程状态；Worker Preview 仍单独标记为未验证。后续按最新 head 和真实预览证据决定成果整合及发布步骤。

### 第 8 项补充：检查点持久化失败关闭（本轮修复）

- `P2-CHECKPOINT-005`：新建 Workbench 临时分支后，如果任务检查点无法持久化，必须清理刚创建的 GitHub 分支并删除活动分支记录；清理失败时标记为 `checkpoint_cleanup_required`，后续读取/写入必须失败关闭。
- `P2-CHECKPOINT-006`：手动保存文件前，先把该路径首次读取到的原始 blob SHA 写入任务检查点；检查点写入失败时，GitHub 文件写入调用次数必须为 0。
- `P2-CHECKPOINT-007`：成功保存的调用顺序必须是“持久化原始 blob 检查点 → GitHub 文件写入 → 保存事件记录”；首个 blob SHA 在后续保存中保持不变。
- 重复保存不得覆盖首次记录的原始 blob SHA。保存后的任务事件若写入失败，不得丢失已持久化的原始检查点；结果需明确区分文件保存和事件记录状态。
- 本轮针对原始实现的两个真实缺口：分支创建路径未检查 `codeTaskRecord` 返回值；手动保存路径在 GitHub 文件写入之后才尝试记录检查点。
- PR #230 已关闭且未合并；其分支代码和测试继续作为素材。本轮在独立 hardening 分支修复，不复用关闭 PR 的状态作为验收结论。


## 2026-12-01 第 8 项 hardening 权威验收状态（PR #239）

### 当前代码与分支

- PR：[#239](https://github.com/tianxin1300/openmanus-gateway/pull/239)，Open + Draft，尚未合并。
- 当前 PR head：`b122758b7142b91f215e886a20e65ba11d56612a`。
- 当前 Worker 逻辑最近提交：`82b52aac5b9e3d9ba95a290b6379e92c0419ad89`；之后的提交只扩展 E2E readiness/回归测试。
- PR #230 已 Closed；#233、#240 是同一检查点/撤销目标的重复素材，作为同一成果族统一核验。#239 是唯一 hardening 候选。

### 实际修复

- Workbench 分支创建后必须先持久化不可变任务检查点；持久化失败时拒绝继续，必要时保留 `checkpoint_cleanup_required` 状态。
- 活动分支读取、审核、预览、保存入口统一核对 checkpoint version、branch、base ref、base SHA；缺失或错配时 fail closed。
- 手动保存文件前记录第一次观察到的原始 blob SHA；后续保存不覆盖初始值。
- 回滚逐文件核验任务检查点和当前 blob SHA；用户后续编辑不被自动覆盖。
- 自动修复达到上限、验证 workflow cancelled/timed_out、模型修复停留 repairing 超过 120 秒时进入回滚状态；任务终态明确区分 `rolling_back`、`rolled_back`、`rollback_failed`。
- 自动回滚的分支 HEAD 校验和分支清理放在与 Workbench 文件保存共用的 `codeWorkbenchWithLock` 锁内，避免检查 SHA 与删除分支之间的并发保存竞态。锁不可用时 fail closed，不读取后续 HEAD、不删除分支。
- 清理失败保留 pending；任务终态持久化失败不报告回滚成功；检测到分支在验证后变化时保留分支并记录 `rollback_conflict`。
- 现有 Cloudflare Worker E2E 初始化加入 KV 创建后 HTTP 404 有界重试；Worker 部署后连续 3 次 readiness 成功才开始测试，并只对 Cloudflare edge 的 `Script not found` 做有限重试。没有使用生产 KV。

### 最新验证证据

- 当前 head test-project run [46640188979](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46640188979)：Node **682/682 pass、0 fail、0 skipped**；Build checks success；但该 run 在 Cloudflare Pages PR Preview deploy 步骤收到 `Unknown internal error occurred`，因此四设备 Playwright 和后续 E2E 步骤未运行。不能把该 run 标记为完整通过。
- 当前 head 独立 Pages branch preview run [46640238806](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46640238806) success：Build、临时 Pages Preview 部署、curl HTTP 200、Playwright 打开预览全部 success。
- Worker 逻辑 head `82b52aac` 的真实 Cloudflare Worker runtime E2E run [46640010376](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46640010376) success：**110/110 unique L4 live cases pass、0 fail**；真实 Worker HTTP routes、SQLite Durable Object 锁竞争/续租/释放、KV 分支/历史持久化、真实 GitHub merge/rollback 通过；main SHA 保持 `c95d41f046953fe2e32031753f332d91e5a1cfeb`；临时 Worker、DO、KV 和 Git refs 清理成功。
- 较早完整 UI 验收 run [46635623413](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46635623413) success：674/674 Node、Build、四设备 Playwright、GitHub lifecycle E2E、Workbench merge/CAS E2E 全部成功。其后未改前端 UI；后续变更集中在 Worker 自动回滚安全和 E2E harness。
- 当前 head branch preview 已由 run `46640238806` 独立验证；不要把旧 SHA 的完整 Playwright 结果写成当前 head 的新结果。

### 失败与修复记录（保留，不抹除）

- run `46639446482`：Node tests 669 pass / 11 fail。根因是自动回滚锁代码块替换时遗留旧分支冲突处理代码，造成测试抽取的 Worker 函数片段出现非法 return；已由后续提交清除重复代码块，并在当前 head 重新通过 681/681。
- run `46639106132`：真实 Worker E2E 在首次 Durable Object 请求时遇到 Cloudflare edge 的 `Script not found`；临时资源清理成功。现已给 E2E 脚本加入稳定 readiness 和有界重试；当前 head 的 Node tests / Build 已验证脚本语法和静态约束，仍需最新 head 的真实 Worker E2E 再跑一次确认。
- run `46640188979`：Node/Build 成功，Pages preview deploy 返回 Cloudflare `Unknown internal error occurred`；不是应用编译错误。当前 head 的独立 branch preview run `46640238806` 已成功，但完整 test-project 仍需一次完整通过记录。
- run `46639616535` 被后续提交取消；取消前 Chromium 的一个 UI 用例因页面显示 Cloudflare Pages “Nothing is here yet” 而等待 `#wb-open` 超时。该Playwright error-context 显示当时 Preview edge 未提供应用内容，不能归类为产品代码断言失败，也不能算完整 Playwright 通过。
- Cloudflare Workers Builds 外部 Preview check Build ID `1d0cfef2-ccc7-4fc5-b6f4-4d11f74fec59` 仍失败。只读诊断 run [46636049660](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46636049660) 确认 `npm run build` 成功，失败在 Cloudflare Git Preview 的 `npx wrangler preview`：缺少 `previews.kv_namespaces`。现有 KV ID 是生产 KV，明确不复用；没有修改生产配置。真实 Worker E2E 使用隔离 KV 通过，不代表这个外部 check 已通过。

### 当前验收结论与下一步

- 检查点持久化、分支访问 fail-closed、用户后续编辑保护、自动修复失败/取消/超时终态、共享 Workbench 锁等核心逻辑已落地；Node/Build 当前 head 通过。
- 当前 head 独立 Pages Preview 通过；真实 Worker 110/110 已在 Worker 逻辑 head `82b52aac` 通过。
- **第 8 项仍未标记完成、未合并。** 合并门槛：最新 head 的 test-project 完整成功（四设备 Playwright、GitHub lifecycle、Workbench merge/CAS E2E）；最新 head 的真实 Worker E2E 再通过一次。Cloudflare Git Preview 的独立 KV 配置限制作为已归因的外部基础设施问题保留，不得把生产 KV 用作预览。
- 完整验收后合并 PR #239；合并后核验 main test-project、生产 Worker Build/部署和线上 HTTP 200，再在本文件及项目交接记录写入真实 merge SHA 并明确标记“已合并”。未取得 HTTP 200 前不标记线上健康。


## 2026-12-01 12:12 UTC：PR #239 失败根因核对与最新验收

### 当前已核验代码

- PR #239 当前 head：`1bf4fb9d3de069a74e1e5ebb284a6548135c6178`，仍为 Open + Draft，未合并。
- main 保持 `c95d41f046953fe2e32031753f332d91e5a1cfeb`。
- 当前 head 的 `worker.js` blob 与真实 Worker E2E 成功验证的 head `0e020373cc69a92a27f089a8c2e567d7011f0a7a` 完全相同：`8a5fdb50d86fa092464c6903b6f2e573597b5071`。之后仅修正测试静态断言，没有再改 Worker 业务代码。

### 已确认的失败原因和修复

- run `46639446482`：自动回滚函数替换时留下重复的旧冲突处理代码，导致函数片段出现 `Illegal return statement`，11 项测试失败。提交 `82b52aac` 清理重复块，并将 HEAD 检查和分支清理放在共享 Workbench 锁内。
- runs `46637200026`、`46637356853`：`P2-AUTO-003` 静态断言期待旧的回滚结果文案，与实际 `repair_limit` 返回文案不一致。随后修正结果文案，当前完整测试已通过。
- run `46640856264`：`ACCEPTANCE.md` 中误用了被自动化规程禁止的人工视觉材料表述，触发已有文档约束测试；后续改为 Playwright error-context 描述，不再把自动化失败误写为人工验收证据。
- run `46640953090`：Cloudflare Worker E2E 的临时 workers.dev 边缘路由返回 HTML 404。E2E 脚本加入仅针对 Cloudflare edge Page/Script not found 的有界重试和稳定 readiness；最新独立 Worker E2E 已成功。
- run `46641307263`：测试新增的 Cloudflare favicon 静态断言本身有非法正则转义，Node 报 `SyntaxError: Invalid regular expression flags`，620/621。先后两次修正中，提交 `c2fefc74` 仍多转义一层，导致 run `46642171948` 681/682；提交 `1bf4fb9d` 改为普通 JS 字符串断言，并在提交前按实际源码字符验证匹配。最新 run 已全绿。保留这些失败记录，不将中间失败 run 计为通过。

### 最新完整验证

- test-project run [46642496373](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46642496373)，head `1bf4fb9d`：**682/682 Node tests pass，0 fail，0 skipped**；Build checks success；Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9 四组 Playwright success；GitHub branch/PR lifecycle E2E success；Workbench merge/CAS E2E success。
- branch preview run [46642534367](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46642534367)：Pages Preview 部署 success，curl HTTP 200，Playwright page.goto HTTP 200。
- 真实 Cloudflare Worker runtime E2E run [46641378762](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46641378762)，Worker blob 与当前 head 完全相同：**110/110 unique L4 live cases pass，0 fail**；真实 Worker HTTP routes、SQLite Durable Object 锁竞争/续租/释放、KV 分支/历史持久化、隔离 GitHub merge 均通过；main SHA 未变，临时 Worker、DO、KV 和 Git refs 清理成功。
- Cloudflare Pages 外部 check success。

### Cloudflare Workers Builds 外部失败的只读归因

- 当前 head 外部 Workers Builds check 对应 Build ID `c083d411-d1ad-4da0-b66f-a092a4820d39`。只读诊断 run [46643622942](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46643622942)，artifact `cloudflare-build-c083d411-readonly-diagnostic`。
- Build metadata 显示来源分支是临时 E2E 分支 `e2e-workbench-merge-46642496373-1-base`，commit 是当前 PR head `1bf4fb9d`；对应临时 trigger 在 E2E cleanup 时删除。
- Cloudflare 日志明确：`npm run build` 成功；失败发生在 `npx wrangler preview`，因为配置缺少 `previews.kv_namespaces`。Cloudflare 错误输出了 KV ID `b7af651ce05a42049c6da51921ccbcd7`。Build API 最终显示 `stopped/cancelled`，同时 trigger 的 `deleted_on` 与 E2E 临时分支清理时间吻合。
- Worker Preview 列表中 PR 分支已登记且 `auto_build=true`，但本次 Worker-tag build history 没有 PR 分支本身的匹配记录；本次失败 build 来自 E2E 临时分支，不是 PR 分支独立 Worker Build。
- **不得把上述 KV ID 直接写入 Preview 配置**：它可能是现有生产 KV；没有确认隔离 namespace 前，不得把生产数据绑定给 Preview。当前没有修改 Cloudflare 配置、生产 Worker 或生产 KV。
- 结论：该外部 check 的失败根因是 Cloudflare Git Preview 缺少独立 KV preview binding，且触发来源是临时 E2E 分支；不是 `npm run build` 或 PR Worker 代码语法失败。该外部 check 仍标记 failure，不得伪报通过。

### 当前结论

- PR #239 的仓库 Node/Build、四设备 Playwright、Pages Preview HTTP 200、真实 Worker 110/110 E2E 均通过。
- Cloudflare Workers Builds 外部 check 仍失败，已归因但未修复其 Preview KV 配置；没有把生产 KV 用作预览。
- PR #239 继续 Draft；main 未改变。后续若要修 Cloudflare Preview，必须先建立/确认独立 Preview KV namespace 或明确排除临时 E2E 分支自动构建，不能复用生产 KV。后续若要修 Cloudflare Preview，必须先建立/确认独立 Preview KV namespace 或明确排除临时 E2E 分支自动构建，不能复用生产 KV。


### Cloudflare Workers Builds 进一步复核（2026-12-01 12:22 UTC）

- 当前 PR 分支的最新 Workers Builds check 对应 Build ID `446ab2a4-634f-4e29-a579-6aece100efa9`；只读诊断 run [46645364036](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46645364036)，artifact `cloudflare-build-446ab2a4-readonly-diagnostic`。
- 与此前临时 E2E Build `c083d411` 不同，这次 Cloudflare Build metadata 明确显示 source branch 为 `workbench/task-checkpoint-rollback-hardening-20261201`，trigger 未删除，属于 PR 分支本身的 Worker Preview 构建。
- 日志再次确认 `npm run build` 成功；失败发生在 `npx wrangler preview`：缺少 `previews.kv_namespaces` block。
- 已比较 PR 分支与 main 的 `wrangler.toml`：blob SHA 完全相同，文件没有 `[previews]` / `[[previews.kv_namespaces]]` 配置；现有 `[[kv_namespaces]]` 的 ID 为 `b7af651ce05a42049c6da51921ccbcd7`。这是当前生产 Worker 配置引用的 KV ID，不能复制到 Preview。
- 因此，当前外部 Worker Preview check 失败的确定根因是：**PR 分支没有绑定独立的 Preview KV namespace**。不是 Worker JS 编译错误，也不只是临时 E2E trigger 清理。
- 修复选项需要 Cloudflare 资源/配置变更：建立独立 Preview KV namespace 并在 `wrangler.toml` 配置 `previews.kv_namespaces`，或明确关闭/排除此 PR 的 Cloudflare Worker Preview 自动构建。当前没有执行任何 Cloudflare 写操作，也没有改生产 KV/Worker。
- 当前 PR #239 仓库 test-project 仍为 682/682、四设备 Playwright、GitHub lifecycle、Workbench merge/CAS E2E 全通过；Pages Preview HTTP 200；真实 Worker runtime E2E 110/110。**但 Workers Builds 外部 check 仍 failure，PR 继续 Draft；待 Preview 环境问题解决或明确其非阻断属性后，再按差异回收成果。**


## 2026-12-01 12:31 UTC：PR #239 当前 head 最终复核（以本节覆盖旧 head 状态）

- PR #239 当前 head：83ae3aee82dae831d154304f3d0d8fbc5cf4aa3b，Open + Draft，base main，未合并。
- main SHA：c95d41f046953fe2e32031753f332d91e5a1cfeb，本轮未变。
- 当前 head 完整 test-project run [46645624507](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46645624507)：682/682 Node tests pass，0 fail，0 skipped；Build checks success；Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9 四组 Playwright success；GitHub branch/PR lifecycle E2E success；Workbench merge transaction GitHub API E2E success。
- 同一 head 独立 Pages Preview run [46645653736](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46645653736)：Build、临时 Pages Preview 部署、curl HTTP 200、Playwright 导航 HTTP 200 均 success。
- 当前 head 的 worker.js blob SHA 为 8a5fdb50d86fa092464c6903b6f2e573597b5071，与真实 Cloudflare Worker runtime E2E 成功 run [46641378762](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46641378762) 所验证的 Worker blob 完全相同；该 runtime run 110/110 live checks pass，覆盖真实 Worker routes、KV、Durable Object 锁竞争/续租/释放及隔离 GitHub merge，临时 Worker/DO/KV 清理成功，main SHA 未变。该证据覆盖相同 Worker 代码，但不是对文档/测试文件变更的重新 runtime 部署。
- 最近失败 run [46643933958](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46643933958)：Node 测试第 132 项 ACCEPTANCE.md: ten code acceptance items each map to an executable npm test and exclude manual iPad sign-off 失败；根因是验收文档内容触发既有人工设备证据约束正则，不是 Worker 功能回归。该文档断言问题在后续文档提交修正，当前 46645624507 的完整 682 项通过证明修正有效。
- 当前 PR #239 变更 12 个文件，核心 Worker 代码与真实 runtime 成功版本一致；当前完整仓库 CI 和独立 Pages Preview 已在最新 head 通过。
- Cloudflare Workers Builds 外部 Preview check 仍 failure：PR 分支 Build ID 446ab2a4-634f-4e29-a579-6aece100efa9；只读诊断 run [46645364036](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46645364036) 确认 npm run build 成功，npx wrangler preview 因缺少独立 previews.kv_namespaces 配置失败。现有 KV ID 属生产绑定，不得复用；没有修改 Cloudflare 资源/生产配置。此项是单独的 Preview 配置阻塞，不得记为通过。
- 结论：PR #239 仓库完整 CI、四设备 Playwright、GitHub/Workbench E2E、Pages HTTP 200 和相同 Worker blob 的真实 runtime 110/110 均有证据；外部 Cloudflare Worker Preview check 仍失败。PR 继续 Draft，直到 Preview 隔离配置问题按安全方式解决或明确豁免其非阻断属性；随后按差异回收成果并执行相应验收。


## 2026-12-01 第8项最终合并记录（覆盖此前尚未合并的旧状态文字）
- PR #239 已于 12:41:19 UTC 合并，merge SHA `897139675a5917665a26a623826857ca903985e6`。
- PR #255 已于 12:53:31 UTC 合并，merge SHA `d71e282cdeff5e9f29dd0cdb87ddba74390099af`。
- 第8项 immutable task checkpoint、rollback safeguards、KV read fail-closed 已进入 main；#233/#240 的同类功能不再重复开发或迁移。
- #255 head test-project `46649313532` 和 Pages Preview `46649391892` 均 success；合并后 main test-project `46650685433` success。
- #255 分支 Cloudflare Workers Builds 的失败根因由只读诊断 run `46650630389` 查明：`npm run build` 成功，`npx wrangler preview` 缺少独立 `previews.kv_namespaces` 配置。不可使用生产 KV ID。合并 SHA 的 Workers Builds 状态仍须记录最终结论。
- 手动 Cloudflare runtime E2E `46649244062` 的隔离 KV namespace 404 是单独的测试环境问题；未修改生产 Cloudflare 资源。


## 2026-12-01 13:02 UTC：权威交接同步（覆盖此前快照状态）

### 当前主线与验证
- PR #257（权威交接文档）已合并；merge SHA：`54e3f9c4b9c2b24ffc25b9d2e528bed00a84ab5e`。
- 该合并后的 main 验证 run `46651677063` 已完成，结论 `success`，验证 SHA 为上述 merge SHA。
- 随后 main HEAD 已前进到 `afd045d9091ccdc0d01bee0a877d9c2f77b12b12`；后续验证和 PR 比对以实时 main HEAD 为准，不把旧 SHA 当作当前 HEAD。
- PR #239（第8项检查点主实现）与 #255（KV 读取异常 fail-closed）均已合并；合并后 main test-project run #46650685433 success。第8项不再重复开发/合并 #233/#240 同类实现。

### PR 去重与状态修正
- PR #221 已添加 superseded 说明并关闭；旧交接内容由 #257 合并后的 `ACCEPTANCE.md` 与 `PROJECT-HANDOFF-2026-12-01.md` 取代。
- PR #245、#167、#170、#175 在本次核验时均已是 closed + unmerged；没有把 closed 误记为 merged。
- PR #257 已 merged；#239、#255、#224、#219、#215、#208 等已合并成果按各自 merge SHA 记录，不重复搬运。
- PR #111 与 #210 仍 open + Draft。#111 head `dd621f4f14615ba99fc90c9924d01d431270f53a` 相对当前 main 有 21 个独有提交；#210 head `af065a30e5f6d6d39e172cf1a80177f526d121cc` 在 #111 head 上再增加 5 个提交。#210 的增量触及 `worker.js` 与任务工作流测试；#111/#210 的分支历史还包含旧 Preview workflow 和前端改动。
- 不允许把 #111 或 #210 整支直接合入 main。先逐文件核验 main 缺失的行为，提取最小独立功能单元，确认现有测试/真实运行覆盖后再决定是否补丁。尤其不为“合并分支”而整包覆盖 `worker.js` 或旧 Preview workflow。

### 当前执行边界
- 第8项已完成；第9项权限边界素材 #167/#170 已关闭且不能重复搬运其旧分支；仍需从 main 当前入口核查真实权限缺口。
- 第10项任务生命周期仍为部分实现。优先核对 #111 的 durable task identity/lifecycle 与 #210 的 workflow task_id binding 增量，覆盖重复派发、分支归属、刷新/重连、取消/重试及子运行 lineage；模拟测试不能替代真实 Worker/Actions 验证。
- 所有状态以最新 GitHub PR 元数据、main SHA 和实际 workflow run 为准；本文件历史段落保留作时间线，不得将其中旧的“未合并/待合并”快照覆盖本节最新结论。


## 32. 2026-12-01 第9项权限边界补强：历史回滚前置授权

### 查出的真实缺口
- `codeRollback` 包装函数此前先读取用户的回滚历史，并可能先写入任务 `rolling_back` 事件，之后才进入 `codeRollbackUnlocked`；主人权限校验只在更深层的写入保护中执行。
- 这导致已登录但非主人的请求虽然最终不能完成 Git 回滚，却可能在被拒绝前触发历史读取和任务状态写入，违反“拒绝必须发生在任何副作用之前”的权限边界。

### 修复与测试
- 在 `codeRollback` 的第一段加入 `codeOwnerGuard`；非主人立即返回 HTTP 403，不读取历史、不写任务状态、不获取项目锁、不调用 GitHub。
- 扩展 `P2-PERM-014`：非主人请求携带回滚确认仍须在 history read / lock / rollback 之前被拒绝；主人请求缺少确认时仍在 history read 前返回 409。
- 新增 `P2-PERM-019`：从真实 `userFromReq` 与公开路由分支验证 verify、deploy、both、retry、branch merge、branch discard、rollback 七个入口的缺失/无效/过期令牌拒绝，以及认证用户身份向权限处理函数的传递。
- 测试夹具增加 `codeOwnerGuard` 默认依赖，保持只测试底层回滚算法的既有用例隔离；专门权限测试使用 Worker 的真实 guard。

### 验证状态（代码 head `52ceac03b800097a0e34253471f05c9a3411243d`）
- `test-project` Run `46655462197`：Node `Execute tests` 与 `Build checks` 已 success；四设备 Playwright 与后续 E2E 步骤仍在运行，未提前记为全流程通过。
- 独立 Pages Preview Run `46655495995`：测试、构建、临时 Pages Preview 部署、curl HTTP 200、Playwright 打开检查均 success。
- Cloudflare Workers Builds 外部检查 Build ID `a3fd7130-5efb-43a4-a0b1-459851b03f0d` 已失败。只读诊断 run [46656761233](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46656761233)，artifact `cloudflare-build-393eea59-readonly-diagnostic`，确认 `npm run build` 成功，失败发生在 `npx wrangler preview`：缺少 `previews.kv_namespaces`。Wrangler 建议的 KV ID `b7af651ce05a42049c6da51921ccbcd7` 与 `wrangler.toml` 现有生产 `[[kv_namespaces]]` ID 相同，不能复制到 Preview；没有创建资源或修改生产配置。当前没有可确认的独立 Preview KV namespace，因此外部 Worker Preview Build 仍是已知阻塞项。
- 历史状态：PR #259 当时为 Open + Draft；该轮未改 main、未执行生产部署、未改生产 Worker/KV/Cloudflare 配置。该状态不构成后续冻结。

### 后续
- 等待四设备 Playwright、GitHub lifecycle E2E、Workbench merge transaction E2E 和 Cloudflare Workers Builds 的最终状态。
- 如最终 head 全部必需检查通过，再由本 PR 进入第9项合并评估；未通过则先读取具体失败日志修复。


## 2026-12-01 13:39 UTC — PR #259 第9项完整设备与工作台 E2E 结果

- 验证对象：PR #259 分支 `fix/permission-bound-confirmation-20261201`，代码 head `27d9c969f700106a62bd08ff8e633a89e28ae961`。
- `test-project` run `46657097581`：job `142676580228` completed / success。Node `Execute tests`、`Build checks`、Playwright 浏览器安装与缓存、独立 Pages PR Preview 部署均 success。
- 四组移动端 UI E2E 全部 success：Chromium · iPhone 14、WebKit · iPhone 14、WebKit · iPhone 13 Pro、WebKit · iPad 9th generation。
- GitHub branch and pull-request lifecycle E2E success；Workbench merge transaction GitHub API E2E success。
- 此 run 的全部 job steps 均 completed / success；不是仅 Node 测试通过。Node suite 报告为 684 tests / 684 passed / 0 failed（该数字只代表 Node TAP，不包含 Playwright 场景数）。
- 本结果是 PR 分支的自动化与设备模拟验收，不等同于真实 iPhone/iPad 人工验收，也不代表生产部署。
- Cloudflare Workers Builds 外部 Preview check 仍有独立已知阻塞：`npm run build` 成功，但 Wrangler Preview 缺少独立 `previews.kv_namespaces`；生产 KV ID 不可复用。未创建 KV、未改生产资源/配置。该外部 check 不得标成通过。
- PR #259 仍 Open + Draft；main 未修改，未生产部署。第9项代码与本次 GitHub/Pages 自动化验收通过，但在独立 Worker Preview 环境阻塞解决/经授权接受前，不宣称全部交付完成。


## 2026-12-01 13:50 UTC — PR #259 文档 head 全量 CI 最终结果

- 验证 commit：`5451e4cdab918ce3bf1d35929ead247da532cadd`（仅更新验收/交接文档，Worker 代码与前一已验收代码 head 相同）。
- `test-project` run `46659674384`：completed / success，job `142685633263` 的全部步骤 completed / success。
- Node `Execute tests`、`Build checks`、隔离 Pages PR Preview deploy 全部 success。
- 四组 Playwright UI E2E 全部 success：Chromium · iPhone 14、WebKit · iPhone 14、WebKit · iPhone 13 Pro、WebKit · iPad 9th generation。
- GitHub branch and pull-request lifecycle E2E success；Workbench merge transaction GitHub API E2E success。
- Node TAP 684/684 passed、0 failed；该数字不含 Playwright UI E2E。
- Playwright 报告 artifact：`workbench-playwright-46659674384-1`（artifact ID `15492888996`）。
- 同一 commit 的独立 branch preview run `46659660203` completed / success：测试、Build、临时 Pages Preview 部署、curl HTTP 200、Playwright 打开检查均通过；Cloudflare Pages check success。
- Cloudflare Workers Builds 外部 check Build ID `e8c272ba-9b01-4372-8895-7c18a0716c8c` completed / failure。已知根因仍为 Wrangler Preview 缺少独立 `previews.kv_namespaces`；之前只读诊断 run `46656761233` 已证明 Wrangler 建议的 KV ID 与生产 KV ID相同，禁止复用。该外部 check 不计为通过；没有 Cloudflare 资源/生产配置变更。
- PR #259 仍 Open + Draft，未合并；本次没有 main 修改或生产部署。


## 2026-12-01 14:04 UTC — 第9项最终复验与第10项最小测试提取合入

- PR #259 最新代码/文档 head `136575e1e05e3830b7f6f9f0b2fd4ade716a4e50`，test-project run `46661172002` completed / success：684/684 Node tests passed、0 failed；Build checks passed；四设备 Playwright（Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9）全部 passed；GitHub branch/PR lifecycle E2E 与 Workbench merge transaction E2E passed。
- 同一 head 的独立 branch preview run `46661211793` completed / success：Node tests、Build、临时 Pages deploy、curl HTTP 200、Playwright 打开检查全部 passed。
- 之前文档 head `0de762b` 的一次失败由新增验收措辞触发既有文档 guard；在 `136575e` 修正文案后，上述完整复验通过。没有代码回归。
- 从 #111 提取的唯一明确测试覆盖差异通过 PR #262 合入：merge commit `d09bccbea014d00969d81a07692f846eac5e157d`，仅修改 `tests/code-run-index-isolation.test.cjs`，新增 RUN-ISOLATION-12，分别断言 durable task history 保留 `request_id`、Actions `run_id`、scope-bound `log_key` 和 `run_url`。
- main post-merge test-project run `46663063558` completed / success：684/684 tests passed、0 failed，Build checks passed。该 push run 的移动端 Playwright 与 GitHub/Workbench E2E 按工作流配置 skipped；它们在 PR #262 的完整 run `46661680016` 中全部 passed。
- PR #262 的独立 branch preview run `46661752182` completed / success，包含 curl HTTP 200 与 Playwright 打开检查。
- main 的 diag-report run `46663063677` completed / success，自动生成提交 `a4ba4554ba47aed0a6ad7f1c7ae1cba1aa36a7c1` 仅修改 `diag/report.txt`（164 additions / 164 deletions），不涉及产品代码；本次未观察到该自动提交继续触发 diag-report 循环。
- PR #111 与 #210 已在逐项去重后关闭（未合并）；其任务身份/工作流上下文功能已在 main，唯一 RUN-ISOLATION-12 覆盖差异已由 PR #262 提取并合入。不得重新合并这两个旧栈。
- Cloudflare Workers Builds 外部 Preview check 仍因缺少独立 `previews.kv_namespaces` 而失败；禁止复用生产 KV ID。未创建 Preview KV、未修改生产配置。
- 历史状态：PR #259 当时为 Open + Draft，尚未合并或生产部署；Worker Preview 外部配置阻塞当时仍未解决。后续按最新证据重新评估。


## 第10项 — 任务状态与实时日志（main 当前实现覆盖）
- 主实现包括稳定 task_id、用户/仓库/任务隔离的持久化记录、阶段标签与有界 phase_history、Actions 子运行 lineage、远端刷新、取消确认、失败任务重试及并发操作锁。
- 专属回归：`tests/code-run-index-isolation.test.cjs` 中 RUN-LIFECYCLE-01～22（含 05B 幂等取消）与 RUN-ISOLATION-12；`tests/task-id-workflow-context.test.cjs` 中 TASK-WORKFLOW-01～11。
- 覆盖重点：终态覆盖陈旧活动阶段、刷新读取远端 Actions 状态、取消未获 GitHub 确认前不报已取消、并行任务仅重跑失败 child、成功 child 保留、重复取消/重试只派发一次、持久化异常后锁释放、request_id/run_id/log_key/run_url 不混用。
- 判定：第10项实现及自动化验收已完成。仅当真实运行中出现可复现的新状态/日志缺陷时重开；不重复建设 task_id 或生命周期基础设施。


## 第11项专项验收补充：测试结果闭环

### 当前已具备的闭环行为

- **失败摘要：** `.github/workflows/verify-project.yml` 在 install/test/build 失败时生成 `OpenManus verification diagnostics` Check Run；按 `request_id` 写入 `external_id`，对 Bearer、GitHub token、API key 等敏感值脱敏，并限制摘要长度与日志片段数量。
- **关联测试重跑：** 自动修复写入任务临时分支后，使用新的 request_id 重新派发 `verify-project.yml`；`codeAutoDebugTick` 只读取与当前 request_id 对应的诊断 Check Run，不能误用其他任务的旧摘要。
- **重试上限：** 自动修复最多 2 次；达到上限后进入任务分支回滚/终态处理，不继续无限循环。
- **失败恢复：** 取消/超时可触发安全回滚；若分支 head 已被用户后续修改则保留分支并记录冲突；清理或锁获取失败时保留可恢复状态，不误报回滚成功。
- **派发失败闭环：** PR #267 增加 P2-AUTO-RUNTIME-013～015，验证文件写入失败不会继续派发验证、验证重派失败不会误报修复成功、Pages 预览派发失败会持久化 failed 状态和用户警告。

### 专属测试映射

- `tests/code-auto-debug.test.cjs`：P2-AUTO-002/003/004/008/009/012，覆盖失败摘要读取、修复次数上限、成功验证后才开放审批、request_id 关联诊断和 Check Run 脱敏输出。
- `tests/code-auto-debug-runtime.test.cjs`：P2-AUTO-RUNTIME-001～015，覆盖失败后修复并重新验证、预览顺序、达到上限回滚、诊断缺失时不盲目调用模型、取消/超时、用户后续编辑保护、清理失败、回滚锁失败，以及 PR #267 新增的三种派发/写入失败。
- PR #267 已 squash merge：`f9a0508c59262b6b66e9472aad88c79421dd0bb7`。合并前 test-project run `46666935232` completed/success：687/687 Node tests、0 failed、0 skipped；四组 Playwright 各 13/13；GitHub branch/PR lifecycle E2E 与 Workbench merge transaction E2E 均通过。

### 诊断报告口径纠正

`diag_v110.py` 原先把单文件命令 `node --test --test-reporter=spec tests/code-mode-providers.test.cjs` 标题写成“npm test（node --test tests/*.cjs）”。其 91/91 结果只是 code-mode-providers 单文件冒烟测试，不是完整测试集。修正后必须明确显示“聚焦冒烟测试”，不得用于替代 `npm test` 全量结果。本节对应的静态回归测试确保报告标题与实际命令一致。

### 尚未宣告完成的边界

PR #267 的完整 CI 是合并前分支证据；当前 main 合并后的完整 test-project run 尚需单独核实。diag/report.txt 的 91/91 单文件冒烟结果不计作 main 全量测试通过。在 main post-merge 全量测试结果确认前，第11项保持“主链与自动化覆盖已具备，主支后验收待核”，不提前标记完成。


### Playwright 浏览器缓存作用域

GitHub Actions 的 `pull_request` 与功能分支 `workflow_dispatch` 使用不同的缓存作用域；同名 key 并不保证这两类事件能读取对方分支写入的缓存。修复方式是在 `main` push 时也执行 Playwright 浏览器缓存恢复/安装步骤，使默认分支成为两类工作流共同可读的缓存来源。两条工作流继续使用相同的操作系统、架构和 Playwright 版本 key；后续 PR 与独立 Pages Preview 应优先恢复默认分支缓存。首次在 main 建立该缓存可能需要一次安装，之后不得每个 PR 重复下载。


## 2026-12-01 第11项/第12项重新核验（以 main 实际代码与运行记录为准）

### 第11项：精准相关测试重跑仍缺失

- 已合并 PR #267、#276；PR #276 head run `46674632176` 完整成功（691/691 Node、0 fail/skip、Build、四设备 Playwright、GitHub lifecycle E2E、Workbench merge transaction E2E）。
- main push run `46676060710` 完整成功（691/691 Node、0 fail/skip、Build）。这证明全量验证通过，不证明精准相关测试重跑已实现。
- `.github/workflows/verify-project.yml` 仅接收 `request_id` 和 `ref`，每次执行完整 `npm test` 与 `npm run build`；没有 test file/name filter 或失败测试定位输入。自动修复后重新派发的是全量验证。
- 因此第11项的失败摘要、重试上限、恢复保护已覆盖，但“只重跑相关测试”仍是明确缺口，不能标记全部完成。

### 第12项：现有能力与真实缺口

- P2-PREF-001～009 已覆盖个人偏好 API、授权、敏感值拒绝、长度上限、个人跨项目共享、项目风格 repo 隔离、个人偏好 API 清空与旧版迁移；Workbench UI 有读取/编辑/保存用例，但缺少清空 UI 专项验收。
- P2-MEM-001～007 已覆盖项目聊天记忆按 user + repo 隔离、白名单、最近 20 条保留、目标仓库读写和与 Workbench history key 隔离；当前是 Agent 自动追加，不具备用户管理 CRUD UI/API。
- P2-OVERVIEW-001～009 已覆盖项目全景生成、敏感值脱敏、安全路径、完整性、KV 持久化和失败关闭；`/api/code/project-context` 目前只有 GET，项目 `PROJECT_CONTEXT.md` 没有用户编辑/清空 API/UI。
- 第12项继续保持部分完成；不重复开发已存在的偏好读写和记忆隔离。

### 缓存与诊断报告

- main push run `46676060710` 保存默认分支 Playwright cache key `Linux-X64-playwright-1.56.1-browsers-v2`。
- branch preview run `46674727833` 明确 cache hit、browser downloads skipped，Pages HTTP 200 与 Playwright open 均通过。
- `diag/report.txt` 现明确把 91/91 标记为 code-mode-providers 单文件冒烟测试，不再混同完整 npm test。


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
- 截至该记录时点：PR 为 Open + Draft；PR test-project run [46759702885](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46759702885) 仍 in_progress。Node Execute tests 与 Build checks 已 success；Playwright/后续 GitHub 与 Workbench E2E 尚未完成。
- 同一 PR head 的 Cloudflare Pages Preview 与 Cloudflare Workers Preview checks 均已报告 success；这是隔离 PR Preview，不是 production 部署。
- main 未修改，PR 未合并，未执行生产部署。PR 全部必需检查通过前不得将此修复记为合并或交付完成。



### 2026-12-01 22:41 UTC — PR #314 全量 CI 复核补记

- 最新完整 test-project run [46760610394](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46760610394)：**709 tests / 709 pass / 0 fail**。
- Node 执行、Build checks、Playwright Chromium iPhone 14、WebKit iPhone 14 / iPhone 13 Pro / iPad 9th generation、GitHub PR 生命周期 E2E、Workbench merge transaction E2E 全部 success。
- Pages 临时预览 HTTP 200、Playwright readiness probe success；对应独立 branch preview run [46760701152](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46760701152) success。
- 同一 PR head 的 Cloudflare Pages check success，但 **Cloudflare Workers Builds check failure**，构建 UUID 为 `4f7e645b-eb24-4506-98f1-e666d8bf5c23`。此项尚未取得构建日志并查明原因，不能记为通过；需要只读查询该 build 的状态/日志后再判断是否为 PR Preview 构建配置问题或外部构建失败。
- 当前 PR #314 仍 Open + Draft，mergeable=true；main 未变更。GitHub test-project 与 branch preview 通过不覆盖 Cloudflare Workers Builds 红叉。
- 下一步：只读获取 Cloudflare build UUID 对应的构建详情和日志；确认失败原因后，若属 PR preview 配置则最小修复并复测。不得触发生产部署。


### 2026-12-01 22:44 UTC — Cloudflare Workers Builds 红叉根因核查更正

- 只读 Cloudflare Builds API 已成功返回 build UUID `4f7e645b-eb24-4506-98f1-e666d8bf5c23` 的详情和完整日志。
- 该 build 的 `build_outcome=cancelled`、`status=stopped`，不是代码构建失败；`npm run build` 明确输出 `Success: Build command completed`。之后才进入 `npx wrangler preview`，日志停在临时安装 `wrangler@4.170.0`。
- Cloudflare build 元数据明确指向临时分支 `e2e-workbench-merge-46760610394-1-base`、提交 `6e1321c9fd165b937df1d0d7175672a1d989646e`，并非 PR #314 head。
- GitHub test-project run [46760610394](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46760610394) 的 Workbench merge transaction E2E 日志确认：该测试创建 disposable base/head refs，在验证合并与 CAS 后于 22:40:19 清理这些 refs；Cloudflare build 于 22:39:52 开始、22:40:22 被标记 cancelled。时间顺序与临时分支在 Cloudflare preview 构建完成前被清理相吻合。
- **结论：该红叉是 Cloudflare 对 Workbench E2E 临时分支构建的取消记录，不是 PR #314 的源码构建失败，也不能视为 PR #314 的 Workers Preview 验收失败。** 这是基于 build branch/SHA、构建日志和 E2E cleanup 日志的证据判断；没有证据表明需要改 PR 代码或生产配置。
- PR #314 当前 head 为 `9391e067911ed1d627fb9c6e0f597fe19c84b7e0`，base 为 `6924365321b0c630ca5635408c4e723c8b849743`；该记录时点为 Open + Draft、mergeable=true。针对该最新 head 的 test-project run [46762444774](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46762444774) 已通过 Node tests 与 Build checks、Pages preview 和 readiness probe；四设备 Playwright 当时仍在执行，必须等完整 run 结束后再记最终结果。
- 本轮仅记录临时 E2E 分支 Cloudflare build 的取消行为，不以业务代码变更处理该问题；如需消除噪音，应在专门工作项中调整 E2E 临时分支与 Cloudflare Builds 的触发/清理协调。


## 2026-12-02 — 防止重复提交与重复 Actions 消耗（强制执行）

- PR #333 本轮出现逐文件连续提交；每个 commit 触发 `pull_request synchronize`，导致 test-project 多次启动、中间 SHA runs 被取消，并反复触发 branch-preview。该做法是执行错误，不是有效的增量验证。
- **禁止**同一修复批次逐文件提交、每次保存即 commit、在 CI 运行期间为同一目标连续追加小 commit，或重复 dispatch 已有验证。
- 多文件修改必须先全部读取、一次性完成 patch 与差异审查，再使用单个 Git tree / 单个 commit 原子提交。
- 每个提交 SHA 只启动并等待一轮必需验证；先等该 SHA 的必需 checks 终态。失败先查原始日志，按根因集中修复，再提交一个修复批次。
- 不重跑已成功 job；不把 cancelled run 当失败或成功；不为制造进度重复创建 PR/Issue/Preview。
- 提交前检查净差异，内容已存在或无差异时不提交。每批记录唯一 commit SHA、workflow run ID 和终态。
- 本轮最终 head `79f9af81a45ce78b9443c11e47badbe9a7e0fe02`：test-project [46799786446](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46799786446) success；branch-preview [46799820755](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46799820755) success。中间 SHA 的取消运行不计入验收。


## 2026-12-02 — Cron 预览响应禁止写入 Actions 日志

- 复核发现 Cron `preview-smoke` 原先会打印 HTTP 错误响应正文、成功原始 JSON 和意外模型回复片段。未确认发生实际凭据泄露，但这些远端响应不应直接发布到 Actions 日志。
- 修复为仅记录 HTTP 状态、响应字节数、回复字符数；响应内容只在 runner 临时文件/进程内用于判定，不输出、不上传 artifact、不写入 Issue。
- 已增加静态回归测试，防止重新引入原始响应打印。
- 修复前基线 PR #333 head `086390f`：test-project [46801480485](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46801480485) 25 步 success；Branch Preview [46801509853](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46801509853) success。
- 此项只关闭一个已识别的输出面风险；第 7 项整体仍待真实 Cloudflare runtime 验证。


## 2026-12-02 — 移动端未保存状态回归修复

- 最新 CI run [46803050713](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46803050713) 的 Chromium iPhone 14 UI E2E 失败；Branch Preview [46803072865](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46803072865) 成功。
- 修复 Monaco 降级到普通文本框时未保存状态提示被降级诊断遮蔽的问题；保留原诊断并追加“有未保存的修改”。
- Playwright 测试改为真实换行输入，并在验证测试中先确认未保存状态；保留原有确认次数、取消后不启动验证等行为断言。
- 仅在完整 CI 全绿后才允许合并 main；当前尚未合并。


## 2026-12-02 — PR #333 秘密隔离集成合并验收

- 完整 CI：[46852361800](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46852361800)，最终 success；设备测试覆盖 iPhone 14 Chromium、iPhone 14 WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit，均通过；秘密输出扫描、GitHub 生命周期 E2E、Workbench 合并事务 E2E 均通过。
- 独立 Branch Preview：[46852400248](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46852400248) success，HTTP 200 与页面 readiness 均通过。
- Playwright artifact `workbench-playwright-46852361800-1` 已成功上传，263146 bytes。
- PR #333 已合并至 main，squash merge SHA：`5c19f6d7279f2dd24d062d6c6fd6b24e98801923`；main 当前基线以该 SHA 为准。
- 真实 Cloudflare runtime 仍因此前 KV 配额 429 / Preview 服务异常未完成验证；第 7 项不可仅凭本轮 GitHub CI 绿灯宣告整体验收通过。


## 2026-12-02 — 第 8 项并发互斥新增验收契约（进行中）

### CONCURRENCY-DO-01 — Durable Object lease 过期恢复
自动化测试：`tests/code-mode-providers.test.cjs` — `CONCURRENCY-DO-01: CodeRunnerDO rejects live leases and recovers expired leases`。

覆盖：同一 scope 的有效 lease 阻止第二个 claim；touch 更新 lease；过期 lease 不再阻止新任务；非 owner request_id 不能释放当前锁。

### CONCURRENCY-DO-02 — repo/ref 作用域
自动化测试：`tests/code-mode-providers.test.cjs` — `CONCURRENCY-DO-02: runner lock identity is shared by repository and ref, not user-wide`。

覆盖：锁身份以规范化 repo 与 ref 构造，不再仅按用户共享；缺少 repo/ref 的请求 fail closed。

**当前限制：** 这两项只验收第一批锁粒度和租约恢复，不代表 FIFO 排队、Workbench/Preview/auto-debug 跨入口互斥或真实 Durable Object 并发 E2E 已完成。相关缺口仍为未通过/未验收。

- CONCURRENCY-DO-03（追加到 persistent runner watchdog 测试）：后台 watchdog 在不依赖浏览器轮询的情况下，必须释放与 repo/ref 作用域一致的 Runner DO 锁；断言核对 DO ID 与 request_id。

## 2026-12-02 — 第 8 项跨入口锁新增验收契约（进行中）

- `ACCEPTANCE WORKBENCH-RUNNER-LOCK-01`：验证 Workbench 写操作以活动临时分支作为 Runner lock ref，并在执行后释放同一 request_id。
- `ACCEPTANCE WORKBENCH-RUNNER-LOCK-02`：同 repo/ref 已有 workflow Runner lock 时，Workbench 操作不得进入回调或触发 CODE_CLAIMS 锁。
- auto-debug repair 通过既有 Workbench 锁 wrapper 执行；`tests/code-auto-debug-runtime.test.cjs` 为隔离单测提供透明的 lock stub，实际行为由 Workbench 锁专项测试覆盖。


# 项目正式名称与阶段进度

## 项目名称：聚合体 AgentOS

**定位：多模型智能协作与自主交付平台。**

“聚合体”作为产品品牌保留；“AgentOS”描述其核心方向：统一理解用户目标与项目上下文，复用现有模型池和工具体系，完成任务规划、执行、失败恢复、测试验证与交付。不是另起一个独立框架，也不是单纯聊天模型聚合器。

## 2026-12-02 — AgentOS 第一阶段：对话上下文闭环（进行中）

### 本阶段目标
让 Agent 在任务拆解与 Work Agent 路径中获得有界、可信的多轮上下文，并通过真实模型验证“记忆—纠正—后续保持”。

### 已完成的代码工作
- 独立分支：`code/agent-conversation-capability-20261202`。
- Draft PR：[#353 Agent 对话上下文注入与预算保护](https://github.com/tianxin1300/openmanus-gateway/pull/353)。
- `worker.js`：`/api/chat` 显式接收 history；只保留 user/assistant；最近 12 条、单条 3,000 字符、总计 12,000 字符；去重当前 user；完整提示词和短提示词兜底均注入历史。
- `frontend/index.html`：任务拆解入口从当前活动对话提取最近 12 条 user/assistant 消息传给 `/api/chat`，避免后端新增参数但前端调用方不传历史的空修复。
- `tests/agent-conversation-capability.test.cjs`：覆盖 Agent parser、同轮工具结果回灌、跨轮历史注入、六步上限、角色过滤/预算、兜底路径和前端任务拆解历史传递。
- 保留原模型池轮换、工具执行、危险操作确认和任务权限边界；未修改主聊天 `/v1/chat/completions` 的模型供应商顺序。

### 隔离真实模型验收
- 使用现有专用 GitHub Secret `PR60_PREVIEW_OPENROUTER_KEYS`，仅写入命名 Worker Preview 的 `OPENROUTER_KEYS`；通过 `wrangler preview secret list` 只核对 secret 名称存在，不读取或打印密钥值。
- Worker Preview 使用独立 KV namespace 与 Cloudflare Preview 隔离资源。AgentOS 测试 profile 使用合成 `who/chat` 标识，不写入 Workbench 测试 fixture，不访问生产 KV/DO。
- 真实评测覆盖：多轮回忆、用户纠正、下一轮保持纠正值，以及在只读/不访问生产/不提交代码约束下的三步规划。
- 最新成功 run [46894526125](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46894526125)：Worker Preview HTTP 200、Preview 专用密钥名称验证、4 次真实模型请求全部通过；Actions 输出 PASS 与请求数，不输出模型原始回复或密钥。
- Preview URL：`https://wb-agentos-ctx4-20261202-openmanus-gateway.tianxinyuan881.workers.dev`（测试完成后已删除）。
- 清理 run [46894791922](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46894791922) success：Worker Preview 删除、独立 KV namespace 删除、Cloudflare 资源 HTTP 404 复核、GitHub Deployment 状态 inactive 全部通过。

### 验收边界与状态
- 初始 stub/构建验证 run [46890966914](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46890966914) success；对应 Pages branch preview run [46891035503](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46891035503) success。它们只覆盖当时的代码 SHA，不等于后续改动或真实模型通过。
- 真实模型评测已通过 run [46894526125](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46894526125)，隔离资源清理已通过 run [46894791922](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46894791922)。最新完整仓库 CI / 四设备 E2E 仍待本 PR 最新 head 的 Actions 终态。
- **当前状态：真实模型对话验收通过；完整仓库 CI / 四设备 E2E 待验收；未合并 main，未部署生产。**
- 只有真实模型评测、全套仓库 CI、Pages/Worker Preview HTTP 200 与验收清单均通过后，才将 PR #353 合并 main 并执行生产 Worker 部署；部署后必须再验证线上 HTTP 200 与模型 API 健康。


### 隔离 Preview 首次运行故障记录（2026-12-02）
- Worker Preview 首次创建 run [46893369134](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46893369134)：独立 KV namespace 创建成功，但既有 Workbench 测试 fixture 写入返回 Cloudflare HTTP 429；真实模型步骤因此未执行。
- 失败清理流程已删除本次创建的隔离 KV namespace；没有创建 Worker Preview、没有写入生产 KV，也没有调用模型。
- 根因不是 Agent 代码：本轮 AgentOS 真实模型测试不需要 Workbench 认证 fixture。已调整 Preview workflow：request_id 以 `agentos-` 开头时跳过 Workbench fixture seed/API ownership 测试，使用独立 chat/who 标识运行只读 Agent 对话评测；其他 Worker Preview 仍保留原有 fixture 与认证隔离测试。
- 该调整不是忽略 HTTP 429：只移除本次不相关的 fixture 写入，AgentOS 真实评测仍必须通过实际 Worker Preview 与真实模型请求。


### 真实模型第一次有效对话评测记录（2026-12-02）
- Worker Preview run [46893717756](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46893717756)：Worker Preview 创建、专用密钥注入、密钥名称验证与 HTTP 200 均通过；Preview/KV 在失败后清理成功。
- 同一轮 Agent 真实模型评测中，多轮回忆、用户纠正、下一轮保持纠正值的四轮对话已通过；第五个独立规划请求超时（安全诊断分类 `timeout`，未执行工具）。
- 因为第五个请求超时，整组评测仍判失败，不能记为整体通过。已将规划约束合并到首轮记忆请求，减少一次模型调用；仍保留对三步格式、只读约束和不访问生产约束的断言。


### AgentOS 真实模型验收最终通过（2026-12-02）
- Worker Preview 创建与真实模型验收：[46894526125](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46894526125) success。
- 专用 Preview 密钥存在性核验通过；Worker HTTP 200；真实模型 4 次请求通过多轮回忆、纠正、下一轮保持纠正值、三步只读规划。
- 此前 run [46893717756](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46893717756) 中，前四轮回忆/纠正通过，但第五次独立规划请求超时；因此将规划约束合并到首轮提示，减少一次模型调用后通过。失败尝试保留为证据，不覆盖为成功。
- Worker Preview 与 KV 清理：[46894791922](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46894791922) success；Cloudflare 资源已删除并复核，Deployment 状态 inactive。
- 本次只验证 `/api/chat` / `runWorkChat()` 的显式历史注入，不宣称整个主聊天、飞书、项目记忆和代码工作台已经统一为单一长期记忆系统。

## 2026-12-03 — 第 2 项首批回归失败分析与修复（待复验）

- 首轮完整 test-project 在旧 head 45b4969ce72ab89a1d147f9608476808da64f691 失败：Run [46928281172](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46928281172) 与后续受控 dispatch Run [46928960415](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46928960415)。Node 测试报告为 759 项、752 通过、7 失败；失败发生在 Execute tests，Build/Preview/设备 E2E 未执行。秘密扫描通过。
- 失败原因已定位：自动修复与项目任务测试的 VM harness 未注入新 codeEditProposalNormalize；TASK-MANIFEST-05 测试夹具把换行符多转义一层；P2-STRUCTURED-001 暴露出 10 字符分隔符可能被 5–9 字符正则从中间截取。
- 后续分支提交已修正两个测试 harness 和 Manifest 测试夹具；提交 cd193b9bf114e127211ebebadd1e0317f52a3202 为 SEARCH/REPLACE 起始、分隔、结束标记增加边界约束，并补充超长分隔符回归断言。
- **当前判定：修复已提交，尚未复验。** 旧 head 的失败不能覆盖新 head；必须对最新分支 head 重新运行完整 Node/Build/Preview/四设备 E2E 后再判断。未合并 main，未部署生产。


## 2026-12-03 — 第 2 项首批修复复验（代码测试通过，完整验收待补）

- 用户于 2026-12-02T16:55:37Z 在 PR #77 发布受控调度评论；Dispatch relay 成功识别并启动 `test-project`，Run [46929561420](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46929561420) 对应 PR #376 分支 `fix/structured-output-contracts-20261202` 的精确 head `69786240037a1dda517bb41ae3f87059c2c16c81`。
- Run 结果 success：Execute tests 共 759 项，759 pass、0 fail；Build checks success；秘密扫描通过。
- 本次事件为 `workflow_dispatch`，因此独立 Pages Preview、Chromium 预检、iPhone 14 Chromium/WebKit、iPhone 13 Pro、iPad 9 WebKit、GitHub branch/PR lifecycle E2E、Workbench merge transaction E2E 均 skipped。不能将其记为完整设备/预览验收通过。
- 本次确认旧 head 上 7 个失败已在最新代码 head 上清零；Node 测试与构建门禁通过。剩余完整 Preview/设备 E2E 需通过受控调度器的 PR 事件路径补验。
- 第 2 项剩余结构化契约仍未完成：Verification Result、Delivery Evidence、General Agent Tool Call schema。已检查现有实现：验证运行记录目前直接保存 GitHub Actions 状态字段，运行日志/phase_history 有持久化但无独立版本化验证结果 normalizer；交付历史目前是通用记录行；Agent Function Calling 已有 OpenAI 格式兼容映射，但未见统一严格 tool-call schema。后续必须在现有逻辑上最小补齐，不新建重复执行框架。
- PR #376 仍未合并；未改 main，未部署生产。

## 2026-12-03 — 第 2 项剩余三类结构化契约实现（待 CI 验证）

- 在现有 `worker.js` 任务记录、GitHub Actions 状态刷新和 Groq Function Calling 路径上增加严格 schema normalizer，没有引入新框架或新的执行循环。
- Verification Result：版本化 `version: 1` schema，校验 Actions run ID、workflow/ref、40 位 head SHA、状态/结论、HTTPS run URL、更新时间和有界 Job 列表；运行刷新后写入运行记录，并同步到对应任务记录。
- Delivery Evidence：版本化 `version: 1` schema，绑定 task_id、repo、Workbench 临时分支和 40 位合并 commit SHA，可记录预览状态/链接、PR 链接及验证 run IDs；Workbench 合并成功后写入任务记录。历史证据在后续任务更新时也会重新校验。
- General Agent Tool Call：校验 OpenAI 兼容工具定义、参数 schema、tool_choice、工具调用 ID/函数名和 JSON object arguments；无效模型调用不再返回给上游。
- 新增 `tests/structured-output-contracts.test.cjs`，覆盖三类 schema 的合法、非法、越界、未知字段和未声明工具等情况。
- 当前实现提交：`b261814`、`c9edd6a`、`1f6417f`、`687d231`；测试文件提交：`7550bf0`。上述新测试及 Worker 改动尚未由最新 head 的 CI 运行验证，不计为通过。
- 本次仍仅修改 PR #376 分支；未合并 main，未部署生产。

### 2026-12-03 补充：契约边界加固

- Verification Result 状态枚举补齐 GitHub Actions 的 requested/waiting/pending 等生命周期状态；历史任务记录中的既有 verification_result / delivery_evidence 在每次更新时也会重新严格校验。
- Agent Tool Call 进一步拒绝重复 call ID 和未知 envelope 字段；上下文转换时丢弃没有对应 assistant tool_call 声明的孤立 tool 消息，避免把损坏的工具往返交给模型。
- 新增测试覆盖重复 call ID、交付 PR 证据的未知字段等边界。
- 当前最新分支 head：`57d26c6cab9ca1c9cfbf993b817f2cab723bbf70`。以上新增测试尚未由此 head 的 GitHub Actions 执行；必须以最新 head 的 Run 结果为验收依据。

## 2026-12-03 — 第 2 项结构化契约最新 head 复验（Node/Build 通过，完整 E2E 待补）

- 最新 head：`9d005c7246badc06c789da77c5777c282ab0494f`。为修复 Delivery Evidence 新增逻辑对应的 Workbench VM harness 缺少真实 `codeDeliveryEvidenceNormalize` 依赖问题，测试 harness 现在从同一份 Worker 源码提取并注入该 normalizer；没有用宽松 stub 替代生产逻辑。
- 受控 relay Run [46939031139](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46939031139) success；精确 SHA 的 test-project Run [46939067354](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46939067354) success。
- Run 46939067354 的 Execute tests：763 项，763 pass、0 fail、0 skipped；Build checks success；secret canary 扫描通过（8 个输出文件未发现 canary）。
- 本次事件为 `workflow_dispatch`：Pages Preview 部署步骤、Chromium readiness、iPhone 14 Chromium/WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit、GitHub branch/PR lifecycle E2E、Workbench merge transaction E2E 均 skipped。不能将本次 Node/Build 通过记为设备或 GitHub 生命周期验收通过。
- Cloudflare Pages 自动分支预览评论报告最新提交 `9d005c7` 部署成功：`https://fix-structured-output-contra.zhineng-et5.pages.dev`。这只证明 Pages branch preview 部署成功；本轮 test-project 没有对该 URL 执行浏览器 readiness 或设备 E2E。
- **当前判定：结构化契约相关代码已在最新 head 通过 763 项 Node 测试与 Build；完整 Pages 浏览器/四设备/GitHub 生命周期/Workbench 合并事务验收仍待补。** PR #376 仍开放，未合并 main，未部署生产。


## 2026-12-03 — 第 2 项结构化输出契约：完整 PR 验收通过，准备合并

- 验收对象：PR #376，分支 `fix/structured-output-contracts-20261202`，测试 head `d8f6b80d5d6628e3c70f151e66e72505f39a6d76`；main 基线 `84b68614f22fac57f03f40ef39d712d88e9e126f`。
- PR 事件 test-project Run [46941760724](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941760724) success。21 个主要步骤全部 success：Execute tests、Build、独立 Pages Preview 部署与 Chromium readiness、iPhone 14 Chromium、iPhone 14 WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit、secret canary 输出扫描、GitHub branch/PR lifecycle E2E、Workbench merge transaction E2E。
- GitHub lifecycle E2E 确认临时分支/提交创建并清理、临时 PR 创建后关闭且未合并、main SHA 不变。Workbench merge E2E 使用真实 GitHub API 验证 Worker 合并 helper、双 parent merge commit、历史记录、文件落树、临时 ref 清理；并验证 CAS 并发冲突被拒绝且竞争提交未被覆盖，main SHA 不变。
- 同一代码 head 的独立 Pages Preview Run [46941896254](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941896254) success；预览 URL `https://bedf044d.zhineng-et5.pages.dev/` HTTP 200，Playwright Chromium readiness 连续两次通过。
- 本次是 PR 事件完整验收；四组设备、GitHub 生命周期和 Workbench merge transaction 均实际执行并通过。早先 763/763 的 workflow_dispatch 结果仅作为较早 head 的独立测试证据，不替代本次完整 PR head 验收。
- **结论：第 2 项结构化输出契约实现已在该 head 完成完整 PR 验收，具备合并条件。** 本记录写入时 PR 尚未合并；合并后补记 main merge SHA 与合并后状态，不得把预览部署称为生产部署。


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


---

## ### PR #346 — KV polling write amplification（2026-12-03）

**状态：已验收、已 squash 合并；主支代码检查通过。**

- PR: [#346](https://github.com/tianxin1300/openmanus-gateway/pull/346)
- PR head: `d926e26b121f608828df829a52f0e3b6bb7a79fb`
- squash merge: `b131e498b1b589bcf04add0fdd5e96390a9b4411`
- 当前 main 后续诊断报告提交：`93b8ac392d84ddc7df4b7a6c76bc5eae6d1f1eaa`（仅更新 `diag/report.txt`）
- 完整 PR 验收 run: [46970757226](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46970757226) — **success**
  - Node tests：764/764，0 failed
  - Build checks：success
  - Chromium 与 WebKit headless 实际启动及 data URL 页面导航：均 PASS
  - 独立 Pages Preview：部署成功；HTTP 200 与 Chromium readiness probe 通过
  - Playwright：Chromium · iPhone 14、WebKit · iPhone 14、WebKit · iPhone 13 Pro、WebKit · iPad 9；每组 33/33 passed
  - GitHub branch/PR lifecycle E2E：临时分支、提交和 PR 创建/清理通过；main SHA 未被测试改动
  - Workbench merge transaction E2E：真实临时目标分支合并、双父提交历史、非快进 CAS 拒绝及资源清理均 PASS；main SHA 未被测试改动
  - secret-canary：22 个输出文件扫描通过
- 同 SHA 分支预览 run: [46970793795](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46970793795) — success；HTTP 200 与 Playwright readiness probe 通过
- 合并后 main push run: [46972890660](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46972890660) — success；764/764 Node tests、Build、浏览器真实启动均通过。该 push 事件按触发条件跳过 PR-only 设备 E2E、GitHub lifecycle 和 Workbench merge transaction；这些项目已由上面的完整 PR run 验收，不将 skipped 记作 passed。
- Cloudflare Workers Builds check：success；Build ID `db44156d-7391-4b03-8865-0f0a6ea7f5d9`，Version ID `f1c50fa3-8b7f-4fd9-ac60-be92365b9859`。此 Build check 不等于独立 HTTP 200 健康探测；本记录不把它写成线上健康 HTTP 200。
- 失败修复记录：较早 run [46970581992](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46970581992) 的 2 个失败是旧测试仍断言 `ldd` 检查实现；按实际 headless 浏览器启动路径改为 Chromium/WebKit 真实 smoke test，并同步更新两处测试契约后，最终 run 764/764 通过。

**防重复结论：** PR #346 已销项。后续不重新实现、不重复跑这项已通过的 PR-only E2E；只有出现新的可复现缺口或相关代码发生变化时才重新开启。下一项先检查本记录、当前 main 和相关 PR；验收通过后及时整合到指定工作主线，合并 main 按当轮授权执行，生产部署另行授权。


## 2026-12-03 — AgentOS 统一认知内核 PR #377 最新验收与合并记录

- PR：[#377](https://github.com/tianxin1300/openmanus-gateway/pull/377)，已合并；最终验收 head `4119319d1366baf58164052f544c731561c679f3`，squash merge commit `90e5113ef83fc1264dfae59f3e9ce7f21c60431a`。
- 完整 PR 验收 run [46976555366](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46976555366)：**success**。
  - Node tests：776/776，0 fail、0 skipped；Build checks success。
  - Chromium · iPhone 14、WebKit · iPhone 14、WebKit · iPhone 13 Pro、WebKit · iPad 9：每组 33/33 passed。
  - GitHub branch/PR lifecycle E2E：success。
  - Workbench merge transaction GitHub API E2E：success；真实临时分支合并、双父历史、非快进 CAS 拒绝和资源清理均通过，main SHA 未被 E2E 修改。
  - Secret-canary：22 个输出文件扫描通过。
- 独立分支 Pages Preview run [46976594896](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46976594896)：**success**；Preview `https://7acd92f7.zhineng-et5.pages.dev`，HTTP 200，Playwright readiness probe 通过。
- PR head Cloudflare checks：Pages success；Workers Builds check failure（Build UUID `aaedd5cc-6af3-465a-8ca1-a49772e98fde`）。较早 PR #377 诊断 run [46959616591](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46959616591) 曾确认 Cloudflare Free 100 Durable Object namespaces 错误码 `10067`；当前该 PR preview build 的完整原始日志未重新取得，因此不把当前失败根因写成已再次确认。
- 合并后 main commit `90e5113ef83fc1264dfae59f3e9ce7f21c60431a` 的 Workers Builds check：**success**；Build ID `b8eb45ca-8e5f-4533-94f4-503b0f70c8ec`，Version ID `0353c54d-faaf-426b-a78c-3db1d085470b`。
- 合并后 main push run [46979098198](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46979098198)：**success**；Node tests、Build checks、Chromium/WebKit 真实启动 smoke 均通过。该 push 事件按条件跳过 PR-only 四设备 E2E、GitHub lifecycle 和 Workbench transaction；这些项目以同一 PR head 的完整 run [46976555366](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46976555366) 为验收证据，不能把 skipped 写成 passed。
- Cloudflare Pages 对 merge commit `90e5113` 的生产构建检查在本记录生成时仍为 in_progress；没有取得该 Pages 部署的独立 HTTP 200 探测，也没有取得 Worker 独立 HTTP 健康探测。因此只记录 Worker Build check success，不宣称 Pages/Worker 已完成线上健康验收。
- 认知入口状态：Web Chat、Code Mode、Code Assist、OpenAI-compatible `/v1/chat/completions`（tool_calls 与 plain-text）、Scheduled Tasks 已复用共享 ContextBuilder；Issue/Cron Agent 通过 OpenAI-compatible API 复用用户上下文并附带只读仓库快照，但结构化 task/checkpoint/budget/trace 生命周期仍未统一；Feishu 因缺少 open_id→稳定账号 user_id 显式映射继续 fail-closed；Dify 仍是外部 Agent adapter。
- **防重复结论：** PR #377 已销项，不重开、不重复实现 ContextBuilder。下一阶段依架构顺序处理 Feishu 身份映射与跨入口纠正，再处理 Dify trust/capability/user mapping，最后统一 Issue/Cron Agent task/checkpoint/budget/trace 生命周期。每项先查历史验收、main 和相关 PR，只补真实缺口；通过即合并并同步文档。


## 2026-12-03 — AgentOS Feishu 身份绑定（PR #389）已合并

- **状态：完成并已合并 main。** PR [#389](https://github.com/tianxin1300/openmanus-gateway/pull/389) squash merge commit：`d9478757eb752efb511f172945d2da39bb0ae8fe`；验收代码 head：`44d562ca7a29029e9e47482eaf4f30efc4704b0c`；main 合并前基线：`9526ad329e6ab1e564a769715a48ccffe26d1e70`。
- **完整 PR 验收：** test-project Run [46986315583](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46986315583) success。Node TAP：793/793 pass、0 fail、0 skipped；Build checks success；secret canary 扫描通过；Pages Preview 部署及 Chromium readiness 成功；iPhone 14 Chromium、iPhone 14 WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit 全部 success；GitHub branch/PR lifecycle E2E 与 Workbench merge transaction GitHub API E2E success。
- 独立分支预览 Run [46986352825](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46986352825) success；Preview `https://876d6af4.zhineng-et5.pages.dev`，HTTP 200，Playwright readiness 通过。
- **合并后状态：** main push test-project Run [46988519519](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46988519519) 在记录时仍运行；Execute tests 与 Build checks 已成功，PR-only Preview/四设备/lifecycle 阶段按 push 事件条件跳过或尚未运行，不将 skipped 计为 passed。diag-report Run [46988519529](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46988519529) 也在运行。
- **Cloudflare 外部检查：** PR head 的 Workers Builds check [Build UUID 69633f93-1260-48f9-86eb-b43eb327e465](https://dash.cloudflare.com/09ed899db903b3657d82a62425f6afec/workers/services/view/openmanus-gateway/production/builds/69633f93-1260-48f9-86eb-b43eb327e465) 为 failure；GitHub check 摘要仅提供 Build ID，没有具体错误日志，根因未确认。PR head Pages check 当时仍 in_progress；独立 Pages Preview 已成功。不得把 Workers Build failure 推断为 DO namespace 配额，也不得宣称 Worker/Pages 生产线上健康已验证。
- **实现范围：** Profile 一次性 5 分钟绑定码；只存 SHA-256 hash；复用现有 `CODE_CLAIMS` Durable Object transaction 原子维护 open_id↔user_id 双向唯一关系；冲突/过期/重放/解绑/DO 不可用 fail-closed；飞书绑定命令仅接受私聊，群聊绑定码作废；绑定码日志脱敏；Feishu 仅在显式验证绑定后才共享稳定账号长期记忆，短期会话继续隔离；绑定 API 仅接受 Authorization Bearer。
- **下一项：** Dify external-agent adapter 的 trust boundary、capability declaration、user mapping 与 Worker-side tool authorization。开始前检查 main 与所有相关 PR，复用现有策略入口；不把外部 Dify 的上下文或工具权限直接信任为内部权限。

**防重复结论：** PR #389 已销项；不重做 Feishu identity mapping。仅在出现新可复现缺陷时重开。


## 2026-12-03 — Dify 外部 Agent 信任边界整改（PR #385，待验收）

- 代码审计 main `ce241bed0fe19a09eae59665aef47efc9c77e6c5` 确认：旧 `/api/agent/tool/*` 在 `AGENT_OPEN` 未设为 `0` 且配置 `AGENT_USER` 时存在匿名固定账号回退；`/api/translate` 也存在匿名 2000 字回退；旧 Agent route 允许 GET cron/run。该问题属于 Dify 外部工具的认证/身份/能力边界，不是新增功能需求。
- PR #385 `audit/tool-allowlist-hardening-20261203` 正在合并通用 FS_TOOLS 参数门禁与 Dify 适配器加固：精确工具对象与参数字段校验、显式 route capability map、Bearer-only、移除匿名回退、固定服务主体 `AGENT_USER`、账号级 destructive 限制、OpenAPI Bearer 安全声明。
- Dify 的 `AGENT_TOOL_KEY` 是固定服务主体凭据，不代表 Dify 最终用户；Dify Chat 入口使用聚合体账号 Bearer，服务端身份决定 conversation scope。不得从 body 的 `user_id` 选择账户。
- 新增 `tests/dify-agent-trust-boundary.test.cjs`（11 个场景）；当前 PR head 的 Actions 尚待触发和验证。此处只记录代码整改范围，不记录测试通过、Preview 通过或生产 Worker 已部署。
- **状态：** 十项约束已核消 2/10；第 3 项工具白名单仍整改中。验收门槛：当前 head Node tests/Build、独立 Preview、真实 Worker 未授权拒绝/服务身份验证；通过后合并并更新最终 SHA/Run 证据。


### 2026-12-03 — PR #385 首轮 CI 失败根因与修复

- Run `46989977493` / Job `143853994331` 的唯一测试失败为 `TOOL-POLICY-007`：`fsAgentExec is not defined`。根因是测试夹具错误地从 executor 函数内部查找实际位于其前面的 `const fsIsWrite` helper，造成 VM 代码切片起点为 -1。Worker 业务代码并非此次失败原因。
- 已修正测试夹具切片边界和 VM stub；待新 head CI 验证。失败 SHA 不重跑。

- 第二轮新 head CI 暴露出修复提交本身的转义错误：VM 拼接字符串写成双反斜线 `'\\n'`，导致 `Invalid or unexpected token`。已定位为测试源码转义问题，继续只修测试夹具，不动 Worker 业务逻辑。


### 2026-12-03 — PR #385 中间验收与身份字段补强

- head `6127278d659a3e292eb20f50c048db8c5b273dcf` 的 Node suite **811/811 pass、0 fail、0 skipped**，Build checks success（Run [46990919167](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46990919167)）。但同一完整 PR workflow 随后因分支新提交被取消，系统依赖安装阶段取消；Pages/device/lifecycle E2E 为 skipped，不构成完整验收。
- 并行 branch preview Run [46990991333](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46990991333) 已完成 Pages 部署及 curl HTTP 200，Playwright readiness probe 当时仍在运行。
- 审查 11 个 Dify 测试后，额外拒绝请求体中的 `user_id` / `account_id` / `owner_id`，避免即使业务函数当前忽略身份字段，未来也产生身份混淆。此补强的新 head 尚待完整测试，不能把 811/811 继承为新 head 通过。


### 2026-12-03 — PR #385 当前 SHA 验证进展（第 3 项仍整改中）

- 被测代码 SHA：`6529436f33237865df9fe306b244c237785d1301`。通过受控 Relay Run [46991598257](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991598257) 派发 `test-project.yml`；目标 Run [46991616137](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991616137) success：Node **811/811 pass、0 fail、0 skipped**，Build checks success，secret-canary 检查通过。
- 同一 SHA 的独立 Pages Preview Run [46991615509](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991615509) success：部署 URL `https://9bb9d1c9.zhineng-et5.pages.dev`，curl HTTP 200，Playwright readiness probe 通过（2 次尝试）。该 URL 是临时 Pages 预览，不是 Worker 生产部署。
- 失败闭环：前一 SHA `de049fc092810f0d3795fcd6655a247c28150d4b` 的 Run [46991395828](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991395828) 为 810/811，唯一失败 DIFY-BOUNDARY-006。日志证实测试夹具仍携带已被新策略拒绝的 body.user_id；已移除该字段，伪造身份仍由 DIFY-BOUNDARY-003 单独验证为 400 且无副作用。新 SHA 的 811/811 通过覆盖了该修复。
- **未执行 / 不得记为通过：** 本次 `workflow_dispatch` 下 test-project 的四设备 E2E、GitHub lifecycle E2E、Workbench merge transaction E2E 均 skipped；Pages Preview 不是 Worker API 运行时验证。真实隔离 Worker 对 Dify 未授权拒绝、服务主体身份及越权调用的运行时验证仍未完成。
- **状态：** 第 3 项仍为整改中；任务级 repo/ref/path/network-host policy、嵌套参数 schema、破坏性动作独立一次性批准和真实 Worker 反绕过证据仍未齐备。当前 PR #385 未合并、未生产部署。


### 2026-12-03 — PR #385 合并与验收状态校准

- PR [#385](https://github.com/tianxin1300/openmanus-gateway/pull/385) 已合并，merge commit `48baf5f27e503c0c17d0d221f81226b7070b38c3`。此前记录中“未合并”的状态作废。
- 代码 SHA `5cd0a98475256ce9eac620f7fb415af3f8c57ac5` 的 Run [46996760865](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46996760865)：818/818 tests、0 fail、0 skipped；Build、Pages Preview、iPhone 14 Chromium/WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit、GitHub lifecycle、Workbench merge transaction 均 success。
- 合并后文档同步 SHA `a3076e351049111d1a5bb44c6fc253dfab7c4fae` 的 Run [46999065895](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46999065895) 同样全绿（818/818、0 fail、0 skipped，完整 E2E 全部 success）。
- 旧 Run [46992972658] 的 iPhone 14 Chromium timeout 保留为历史失败；后续新 SHA 完整验收通过，不抹除旧失败记录。
- PR #385 合并只代表已实现的 AgentOS 工具策略 / Dify 信任边界子集进入 main；Workbench 十项硬约束审计仍为 2/10 已核消、8/10 整改中，第 3 项未核销，任务级 repo/ref/path/network-host policy 与隔离 Worker runtime 反绕过证据仍待完成。

---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and the P0–P7 roadmap)

聚合体长期定位调整为 **Agent 世界的 Git + GitHub Protocol Layer**：让不同开发者、模型和 Runtime 的 Agent 能被描述、发现、授权、调用、协作与验证。执行原则是 **短期做标准、中期做协作、长期形成开放 Agent Network**，而不是先建 Agent 商店。

Historical five-stage reference (2026-12-03; superseded): the following sequence is retained only as dated technical discussion, not as the active product strategy, priority sequence or acceptance plan. The only current priority sequence is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); product decisions are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md):
1. Agent Manifest 与 Capability Schema：统一身份、版本、能力、权限、输入输出和 Runtime 描述。
2. Agent Registry：先做注册、版本与能力发现，不做 Marketplace。
3. Agent-to-Agent：打通跨实现身份识别、授权、任务调用、生命周期、交接和结构化结果。
4. Agent Scheduler：在真实 A2A 交接成立后再做依赖规划、资源分配、并发与恢复。
5. Agent Network 生态：最后再评估发布市场、信誉、跨组织和商业化。

**ACP（Agent Collaboration Protocol）暂定为聚合体协作协议工作名称，不视为已发布标准。** 先调研并兼容现有协议与数据模型，再决定哪些跨 Agent 身份、能力、授权、任务生命周期和信任治理缺口值得由 ACP 定义；不得仅定义消息 JSON 就宣称互操作完成。

验收必须包含至少两个独立实现、不同模型或不同 Runtime 的 Agent，通过公开协议完成授权后的真实任务交接。聚合体内部两个自有 Agent 互调只能算内部集成测试。Marketplace、10,000 注册 Agent 和高并发规模化均为长期目标，不是当前阶段的功能承诺。

新增五阶段路线只建立规划与验收门槛，不将任何阶段预先标记为完成。AgentOS、Worker Runtime、Workbench 14 项与 Agent Infrastructure 必须分账验收；阶段完成必须有真实跨实现证据。


---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md)

> This dated wording is retained as historical evidence only. Current product terminology: Total Agent is the single product master gate; AgentOS is one Agent's cognitive kernel; the eight modules are technical capabilities; P0–P7 are build priorities. See the global architecture authority.

## Historical snapshot (2026-12-03; superseded product hierarchy)

本节明确覆盖本文件此前追加的“Agent Infrastructure 是产品主线/近期首要战略工作”表述；此前内容保留为历史讨论记录，不再作为当前执行优先级。

**聚合体当前主产品是 Total Agent orchestration：让用户合法连接自己拥有或获授权使用的多个 AI、Agent 与 Runtime，并让它们围绕同一任务完成规划、分工、上下文交接、协作、互审、验证和交付。** 不是先建设通用 Agent Registry、开放网络或 Marketplace。

该段是历史产品层次记录；当前权威术语、三层结构和八大模块职责以 GLOBAL-PRODUCT-ARCHITECTURE.md 与 CORE-CAPABILITY-ARCHITECTURE.md 为准。

**Historical roadmap snapshot (2026-12-03; superseded):** the P0–P5 sequence in this historical record is not current. The only active global roadmap is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); P7 includes third-party Agent publishing and the Agent Store final vision.

连接边界：网页订阅（如 Plus/Pro）不自动等于第三方 API 权限。必须区分官方 OAuth、官方 API、CLI 订阅认证和本地 Runtime；逐供应商验证支持方式、计费、权限与条款。不得把浏览器 Cookie、网页会话或密码当通用 API。

新增 AI Team 里程碑必须进入权威验收矩阵，但不得虚构已完成状态；已有 AgentOS/Workbench 验收项保持原分母和证据。

统一建设优先级：[AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md)，仅 P0–P7；产品决策与术语以 GLOBAL-PRODUCT-ARCHITECTURE.md 为准。规划、实现、测试、真实运行、合并和生产部署状态继续分开记录；既有历史验收不因战略调整而被改写。


---

## 2026-12-03 — Tool Hub（开源工具中心）纳入 AI Team 路线

- **状态：产品规划已同步；未实现、未测试、未验收、未合并 main。** 本记录不新增已完成代码验收项，不改变 Workbench 14 项或既有验收分母。
- **产品边界：** Tool Hub 是 Universal Agent Engine / Total Agent 的 P3 工具发现与治理能力，负责目录、来源/许可证/版本/依赖/权限信息、下载、安装、连接、授权、启停、升级和卸载；不是 Agent Marketplace，也不替代 AgentOS、Team Orchestrator 或 Workbench。
- **下一步 H0：** 先盘点 main 与所有相关 PR/分支中的 MCP、Connector、Tool Registry、工具调用接口、Runtime、权限策略和现有 UI，输出已有/部分具备/缺失/不可安全复用矩阵，避免重复开发。
- **规划阶段：** H1 精选可浏览目录；H2 受控安装与连接管理；H3 Orchestrator 按 Capability 与授权策略选择工具并形成可审计调用链。详细定义见 [TOOL-HUB-ROADMAP.md](./TOOL-HUB-ROADMAP.md)。
- **强制安全验收：** 下载不得暗中执行；安装不得自动授权；连接成功不得默认开放调用；来源、许可证、固定版本与制品校验需可追溯；默认拒绝、最小权限、隔离运行、凭据安全注入、负向越权测试、撤权/禁用/卸载/回滚和审计必须覆盖；高影响外部操作需人工审批。
- **验收纪律：** 只有真实工具完成发现→下载/安装→连接→最小授权→调用→独立验证→撤权/卸载闭环，并具备 SHA、Actions、Preview 和真实运行证据，才可将对应阶段标记为完成。


---

## 2026-12-03 — 聚合体核心能力架构统一索引

本文件涉及的产品/技术/验收内容统一服从 [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md) 的八大模块与分阶段路线：Total Agent orchestration、AgentOS、Tool Hub、Workbench、Model & Runtime Gateway、Workflow Engine、Trust & Governance、Knowledge & Observability。本索引保留 2026-12-03 的历史模块称谓；当前模块边界见 CORE-CAPABILITY-ARCHITECTURE.md，产品决策见 GLOBAL-PRODUCT-ARCHITECTURE.md。

**状态纪律：** 核心架构属于目标规划，不代表相关功能已经实现或验收；各模块现状必须以 main 代码、测试、真实运行和 SHA/Actions 证据核实。安全治理从 P0 起横切所有模块。优先查历史验收、main 与现有 PR/分支，再补真实缺口；通过的改动及时合并，不重复造轮子，不改变 Workbench 14 项及既有硬约束分母。


---

## 2026-12-03 — 核心架构 H0 初盘：合并状态校准

- PR #377 共享认知上下文已合并（`90e5113ef83fc1264dfae59f3e9ce7f21c60431a`）；`agentContextBuild()` 已在 main，PR #371 已被替代，不重复搬运。
- PR #385 工具策略与 Dify 信任边界已合并（`48baf5f27e503c0c17d0d221f81226b7070b38c3`）；`fsToolPolicyCheck()`、`AGENT_TOOL_CAPABILITIES` 已在 main。Run `46999065895` 对应最新 PR head，Node/Build/Pages Preview/四设备 E2E/GitHub lifecycle/Workbench merge transaction/secret-canary 全部成功。
- 以上是既有 AgentOS 能力的状态校准，不新增 Workbench 14 项验收分母，不代表全入口真实模型行为、Tool Hub、通用 Scheduler 或 Agent Registry 已完成。
- H0 继续检查现有 PR/分支，避免重复开发；后续每项以代码路径、测试、SHA 和真实运行证据核销。


---

## 2026-12-03 — H0 PR 去重快照

- 已合并并应复用：#377（共享认知上下文）、#385（Agent 工具策略/Dify 信任边界）、#389/#387（Feishu 身份与记忆隔离）、#298（模型超时/轮换测试）、#314（Issue Agent 大文件上下文）、#376（结构化 Workbench 契约）、#208/#32（Workbench 既有工程链）。
- 已关闭、被替代或仅作历史素材：#371 被 #377 替代；#175/#210/#352/#73 为关闭的历史 Draft，先对照 main 现有任务 Manifest、项目注册、对话诊断和验收证据，不重开重复功能；#132 是关闭的旧 SearXNG/web_search 分支，不直接复活单一 SearXNG 方案。
- 以上清单不替代逐文件差异审计；新增工作必须先查 main 和 PR/分支，只有确认 main 缺失且有独有价值时才提取实现。


---

## 2026-12-03 — H0 开放 PR 去重补充

- #367 已合并不可变 Workbench Manifest；#355 旧分支使用的 `task_manifest` 请求体与当前 main 的 `task_objective` + `allowed_paths` 契约不一致，不得原样合并。仅保留前端显式采集目标/路径的独有需求，按 main 契约重做。
- #333 已合并 Secret Canary 基线；main 已有 scanner 脚本和隔离测试。#319 仍 Draft 且明显落后 main，历史验收有 Cloudflare 429/旧 head 限制；不整包合并，硬约束 #7 仍须按当前 head 证据核销。
- #361 Owner-only production deploy gate 在本条历史记录时尚未进入 main，验证 pending；后续处理须按当前 main、PR 差异、精确 SHA 和部署授权门禁重新核验，不得将该历史状态解释为项目永久禁止生产部署。
- #363 是 Draft 只读健康诊断；#328/#324/#296 是明显落后的文档 PR，只提取有效新证据，不覆盖当前权威文档。


---

## 2026-12-03 — PR #396 当前 CI 状态

- Run `47102016828` 验证旧 head `2167144d57182d7ad409705fdeb399f936411622`：Node tests、Build、Pages Preview 与 Chromium readiness 成功；iPhone 14 Chromium 31 passed / 2 failed，WebKit/后续 E2E skipped。
- 根因：Profile Settings UI 两项场景被登录弹窗 `#auth-mask` 遮挡点击，触发 60 秒超时。PR #385 随后合并了 authenticated settings endpoint fixture 修复；该 Run 早于该修复，不能作为最新 main 基线的最终判断。
- PR #396 当前 head 在上述 SHA 之后又增加了文档提交，尚无精确 head 的完整验收；且分支相对 main 落后 2 commits、当前 `mergeable=false`。先同步 main，再跑当前 head 全量验收；通过后将 main 缺失且独有的成果提取整合。


---

## 2026-12-03 — 审计架构索引（不新增验收分母）

统一审计与治理的长期产品蓝图见 [AGENTOS-AUDIT-GOVERNANCE.md](./AGENTOS-AUDIT-GOVERNANCE.md)。该文件定义十个审计模块、十二个横向质量审计领域、事件 Schema、审批绑定、证据与 P0–P2 实施顺序。

**本索引不新增 ACCEPTANCE 项、不改变 Workbench 14 项、Workbench 十项硬约束或 AgentOS UCK 的分母与当前状态。** 架构文档不作为实现/测试/运行通过证据；未来每个实现项仍须在本文件按既有规则登记专属测试、完整 SHA、Actions 和真实运行结果。
## 2026-12-03 — 新增认知同步—工程整改联动核销门槛

- **新增跨模块治理门槛，不新增既有工程验收分母。** 新增/修订产品、架构、安全或工程认知后，不得止步于 MD；必须完成 main/PR/分支历史去重、代码入口映射、真实缺口清单、唯一整改任务、代码修复、正向/负向/反绕过测试、真实运行和当前完整 SHA 证据；验证通过的独有成果应及时整合到指定工作主线并回写权威记录。合并 main 与生产部署分别遵循当轮用户指令和各自授权门禁，不得把 main 合并或生产部署作为阻止工作分支整合的理由。
- 统一状态：COGNITION_SYNCED → IMPLEMENTATION_MAPPED → REMEDIATION_IN_PROGRESS → EVIDENCE_PENDING → VERIFIED → INTEGRATED_AND_RECORDED（工作分支整合）；如需合并 main，另记录 MAIN_MERGED；如需生产发布，另记录 PRODUCTION_RELEASED。因权限/环境/依赖/证据缺失可标记 BLOCKED。SKIPPED、Mock、旧 SHA 和文档描述不构成通过。
- 每项记录认知 ID、权威文档、main 基线 SHA、已检查 PR/分支、实现入口、测试矩阵、当前 head SHA、Actions Run/Job、真实 Preview/Runtime 证据、工作分支整合 SHA；如发生 main 合并则另记 MAIN_MERGED SHA，如发生生产发布则另记发布证据，并记录剩余风险。
- **本次审计治理认知状态：COGNITION_SYNCED；代码审计与整改尚未核销。** PR #397 当前已知移动端文件切换测试失败必须按失败日志修复并对当前 head 完成适用验收，不能以文档同步替代。
- 本门槛不改变 Workbench 十项硬约束、Workbench 14 项或 AgentOS UCK 的既有分母和历史核销状态。
## 2026-12-03 — 认知核销流程接入统一审计链路（设计补齐，代码待核）

- 认知整改工作流状态不是第二套审计系统；所有节点必须复用 AGENTOS-AUDIT-GOVERNANCE.md 的统一 Audit Event Schema 和 Audit Core。
- 每项认知变更使用稳定 cognition_id，每次整改使用 remediation_id，全链路 correlation_id 连续关联；通过 evidence_refs 绑定文档 commit、main 基线 SHA、实现入口、PR/head SHA、Actions Run/Job、测试矩阵、真实 Runtime、审批和 merge SHA。
- 必须记录 cognition.created/updated、cognition.implementation_mapped、remediation.started/updated、remediation.verification_completed、remediation.approval_decided、remediation.merged、cognition.recorded、remediation.blocked/reopened 等事件；统一复用 AG-01/02/05/06/07/09/10，不另建审计模块。
- 生命周期状态与单次测试结果分离；SKIPPED 不满足 VERIFIED；高影响动作仍须精确授权/审批、先审计后执行，审计不可用时 fail-closed。
- **状态：设计级事件契约已补入文档；main 代码是否已有完整事件写入、correlation_id 贯穿、状态迁移校验和查询能力尚待逐项核实。** 不得把文档补齐写成 Audit Core 工程接入完成。

## 2026-12-03 — UEAP 统一 Agent 执行与审计协议认知同步

- **认知 ID：** COG-UEAP-20261203-001
- **整改 ID：** REM-UEAP-20261203-001（代码整改尚未启动；本次只完成架构/验收契约同步）
- **状态：** COGNITION_SYNCED。统一协议已写入 Audit Governance、AgentOS Cognitive Architecture、Core Capability Architecture 与 Product Vision；不代表 main 代码已接入。
- **协议分层：** Audit Event Core 记录事实；UEAP 规定共同任务信封、生命周期、Agent 交接和状态迁移；Team Orchestrator 负责真实调度、分工、并发、预算、审批等待、取消、恢复和停止条件。三者不得混为一谈。
- **统一节奏：** 接收 → 上下文/权限绑定 → 规划 → 授权 → 分配/接受 → 执行/交接 → 独立验证 → 审批 → 交付或明确失败/阻断/取消。
- **关联契约：** 顶层任务创建 task_id/correlation_id；子任务独立 task_id、继承 correlation_id、关联 parent_task_id；Agent 执行生成 agent_run_id。request_id 不替代 correlation_id。任务信封必须携带稳定 Actor、授权上下文、资源范围、取消/预算/截止时间和证据引用。
- **首个试点：** Workbench 代码 Agent 端到端流程；优先复用 main 已有 codeTaskRecord/codeTaskLoad、任务事件历史、task lineage、Manifest、checkpoint、Verification Result、Delivery Evidence、Actions Run 关联和现有权限门禁。未接入入口标记 LEGACY_UNBRIDGED 并披露覆盖率。
- **实施核销顺序：** 先做实现入口/分支去重映射，再完成 P0 事件契约与 ID 贯穿、服务端状态机、审批绑定、fail-closed、拒绝/失败/取消记录及反绕过测试；随后完成 Workbench 端到端试点，再逐入口扩展 Orchestrator、Model/Runtime、Tool Hub、Workflow 与 Knowledge。
- **边界：** 本次仅文档认知同步，不新增或改变 Workbench 14 项、Workbench 十项硬约束、AgentOS UCK 的验收分母；不表示代码、测试、真实运行、合并或生产部署完成。
- **验收纪律：** 必须以 main 基线 SHA、实现映射、唯一整改 PR、当前 head 完整 SHA、Actions Run/Job、真实 Preview/Runtime、审批记录和 merge SHA 逐阶段核销。旧 SHA、Mock、SKIPPED、文档描述均不算通过。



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


## 2026-12-06 — 最终架构历史核销成果与集成缺口索引

新增跨账本映射：[ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)。该文档只负责把历史核销成果映射到 P0–P7，并标注已完成可复用、已有实现但未集成、尚未实现/证据不足三类状态；不新增或重置任何既有验收分母。Workbench 十项硬约束、Workbench 14/17 项、AgentOS UCK、Audit Core 十个审计模块及十二个质量领域仍以各自账本和当前 SHA/Run 为准。本文列出的历史 PASS 不能外推为全架构 PASS；当前 G0 集成缺口必须逐项建立代码映射和测试证据。


## 2026-12-06 — 用户自有多品牌 AI 账户与 AI Team 协作验收契约

- **认知 ID：** COG-PROVIDER-ACCOUNT-TEAM-20261206-001
- **整改 ID：** REM-PROVIDER-ACCOUNT-TEAM-20261206-001
- **状态：** COGNITION_SYNCED / IMPLEMENTATION_NOT_STARTED（本条只定义产品和验收边界；代码状态须按当前 SHA 另行核实）。
- **产品定义：** 用户绑定自己有权使用的不同品牌 AI 平台账户，聚合体在用户授权、Provider 条款和账户额度边界内调度不同品牌模型/Agent/Runtime，完成规划、执行、交接、互审、纠错和交付。多模型 API 路由不是账户接入的替代品，也不是多 Agent 团队协作的验收证据。
- **统一对象：** Provider、ProviderAccount、AuthGrant、CredentialRef、Model、Agent、Runtime；账户归属由服务端认证身份确定，客户端 user_id/account_id 不具备身份效力。
- **授权边界：** 分别支持并验证供应商正式提供的 OAuth/API、API Key、官方 CLI/订阅认证及本地 Runtime；网页订阅不自动等于 API 权限。禁止抓取 Cookie/网页会话、密码复用和绕过访问控制。秘密只存受控凭据系统，事件只记录非秘密引用。加密密钥缺失、密文损坏、密钥版本未知或解密失败必须 fail-closed，验证不存在明文 fallback；不得直接复用 Feishu fsUSeal() 的可选加密实现。
- **路由边界：** 每次模型调用绑定当前用户/tenant 有效的账户和授权；只允许在同一授权主体、策略允许的账户集合内回退；额度不足、撤销、过期、scope 收缩和 Provider 故障必须显式记录，不得静默跨用户/跨租户借用账户。
- **协作验收：** 至少两个不同品牌 ProviderAccount 上的 Planner/Executor/Reviewer 角色完成真实或受控 Runtime 的分工、handoff、互审、冲突处理和交付；共享上下文按任务与资源 scope 裁剪，不转发私有会话历史或秘密。
- **安全测试：** 正常绑定/解绑、多账户选择、无授权调用、伪造账户归属、跨用户/租户访问、撤销后调用、刷新失败、额度耗尽、fallback 绕过、账户信息泄露和审计秘密扫描。
- **审计要求：** AG-01/03/04/05/09/10 记录账户绑定、授权生命周期、Provider/account/grant 引用、模型调用、路由原因、额度/费用归属、fallback、拒绝和撤销；绝不记录 Token/API Key/Cookie/密码/私钥。
- **核销规则：** 本契约不改变 Workbench 十项硬约束、Workbench 14/17 项、AgentOS UCK、Audit Core 十模块/十二领域分母。只有代码、针对性测试、当前 SHA、Actions/Runtime 证据及对应独立审核均通过，才能把实现状态从 GAP_NOT_VERIFIED 推进到 VERIFIED；文档同步本身不核销代码缺口。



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

### SIWC 独立验收状态

- 认知/架构：已补充官方 ChatGPT SIWC 独立路径。
- 代码：未实现；远程 Worker 凭据存储不得接收 SIWC token。
- 待验：OIDC PKCE/state/nonce、ID token issuer/audience/signature/expiry、动态 client registration、用户/工作区/client 绑定、稳定 ext_agent_host_id、本地加密 token store、refresh/revoke、Responses API 本地调用、云端 AgentOS 最小任务桥、跨用户/后台触发防护和 no-pooling。
- 托管/SaaS Plan Usage：OpenAI 资格/批准未确认前不得开放。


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


## 2026-12-06 — Provider 多品牌接入可行性矩阵（研究记录，非验收）

- 官方接入矩阵：PR #721 分支 `feat/provider-g0-gateway-guard-20261206` 的 `PROVIDER-AUTH-CAPABILITY-MATRIX.md`。
- 当前代码切片：10 个 API-Key adapter entry（包括新增 Cerebras Inference）；不等于 10 个独立模型品牌，也不等于 10 家真实 Provider 账户/模型调用验收通过。Cerebras 新适配器的 Actions 验证和真实账户验收另行记录。
- 下一批官方 API 文档候选：Alibaba Cloud Model Studio/Qwen、Cohere、MiniMax；尚未实现聚合体 adapter。
- Research pending：Perplexity、Together AI、Fireworks AI、Cerebras、Moonshot/Kimi；尚不能计入已验证可接入数。
- 独立授权边界：Google Gemini CLI Google-account OAuth 禁止第三方工具/服务复用；Gemini Developer API 使用 API Key；Vertex AI user ADC 需用户控制 Local Runtime；OpenAI SIWC Plan Usage 需用户控制 Local Runtime；Meta Model API 需明确书面聚合器授权；Anthropic Claude.ai consumer session 不可作为第三方 API 凭据。
- 本次变更仅为官方来源矩阵和架构认知同步；没有启用新 Provider，没有真实凭据调用，没有新增端到端验收通过项。Mock/L1/L3 不得替代真实 Provider 验收。


### Provider hosted-Gateway terms review — not accepted (2026-12-06)

- Alibaba Cloud Model Studio/Qwen: API Key and region-specific endpoint are documented; service agreement prohibits resale of the service/platform models without written permission. Hosted aggregator/resale interpretation requires written confirmation.
- Cohere: located public Terms of Use apply to API and prohibit timesharing/service-bureau availability or commercial exploitation absent prior written permission. The located version is dated 2022-09-07; current Subscription Agreement must be checked.
- MiniMax: API Key and Token Plan subscription key are distinct; public terms restrict sublicensing/distribution and transfer of paid entitlements absent written permission. Named DIY tool support does not approve hosted multi-tenant gateway use.
- No new Provider enabled or real-account test performed. All three remain documented candidates with hosted-gateway terms gates. The PR #721 matrix contains source links and decision details.


## Google Gemini OAuth policy correction — architecture evidence (2026-12-06)

This supersedes earlier architecture/acceptance statements that Google Gemini Developer API has an official third-party OAuth authorization flow. The prior OAuth reference was for Gemini cryptocurrency exchange, not Google Gemini AI. Google's official Gemini CLI terms explicitly prohibit third-party tools/services from directly accessing Gemini Code Assist backend services using Gemini CLI OAuth (including the documented OpenClaw example). The Gemini Developer API uses API keys. Vertex AI ADC is a separate Google Cloud API surface; user ADC must remain in user-controlled Local Runtime and uses GCP project/IAM/billing, not Google AI Pro/Ultra consumer subscription quota. PR #721 adds server-side denial and PACC-G0-056/057 regression tests; Actions evidence is pending.


### Google Gemini authorization guard — exact-SHA evidence

PR #721 code/test SHA `01ad177d764376d009bce61f8fe8329e9519a59a`; Run [47576252627](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47576252627): L1 912/912 PASS including PACC-G0-050/056/057; L2 NOT REQUIRED; L3 PASS; L4 SKIPPED; installation freeze SUCCESS. The run verifies that prohibited Gemini CLI OAuth and unimplemented Vertex user ADC cannot enter remote ProviderAccount persistence. It does not validate real Google login, Vertex Local Runtime transport, overall G0, merge or deployment. PR #721 remains Draft.


### Cerebras Inference adapter — exact-SHA code evidence (2026-12-06)

PR #721 code/test SHA `d8113260b183fe43573f3938761bff5620e5b7d0`; Run [47577424628](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47577424628): L1 915/915 PASS including PACC-G0-050/056/057/058/059 and PACC-UI-010; L2 NOT REQUIRED; L3 PASS; L4 SKIPPED; installation freeze SUCCESS. Cerebras API-Key adapter is code/mock verified only; no live account or model call. Current Gateway surface supports text chat/model discovery, not function calling, streaming or multimodal. PR #721 current head `ed2b2e22ec871b924023500adff181c37333d607` adds docs only after tested SHA. Mainline integration and production release were outside the scope of this snapshot.


### Z.ai / GLM Developer API — next direct model-brand candidate (2026-12-06)

Z.ai's official Terms of Use (last updated 2026-04-14) and Additional Terms for API Services expressly permit developers to integrate the API into customer applications/downstream systems for End Users. This is a promising direct model-brand API route, separate from consumer Z.ai chat login and the GLM Coding Plan.

However, the API Terms require the application developer to establish End User agreements and provide user management, monitoring/warnings/emergency response, accurate model disclosures and content safeguards. API keys must remain secret and server-side; model outputs must not be used to train/optimize competing models; high-risk decision-making is prohibited. GLM Coding Plan keys/endpoints are separate from Standard API Keys and restricted to coding scenarios.

The official Standard API Quick Start documents `https://api.z.ai/api/paas/v4/chat/completions` with Bearer authentication. The published OpenAPI currently does not document a `GET /models` operation, while the existing ProviderAccount verifier expects model discovery. Therefore Z.ai remains disabled and unimplemented: the Additional API Terms also prohibit any use for decision-making activities, which may conflict with AgentOS planning, orchestration, tool selection and reviewer verdicts. Obtain written clarification covering those exact agentic uses before considering it for AI Team. Separately, design a transparent verification strategy because no official GET /models operation is published and a chat probe may incur charges. Full source and status are in PR #721's `PROVIDER-AUTH-CAPABILITY-MATRIX.md`.


### PR #667 architecture documentation exact-SHA verification — 2026-12-06

- PR #667 docs HEAD: `5394f7ae1b5bc0668676d1159b769a1149593612`.
- Actions Run [47578222061](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47578222061): overall SUCCESS.
- L1: 831/831 PASS; L2 NOT REQUIRED; L3 PASS (GitHub branch/PR lifecycle and Workbench merge transaction); L4 SKIPPED; installation freeze SUCCESS.
- L3 created and deleted disposable refs, verified main SHA unchanged and merge transaction cleanup. This is documentation/architecture branch verification, not Provider runtime acceptance.
- PR #667 remains Draft; mainline integration and production release were outside the scope of this snapshot.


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


## 2026-12-06 — 最终架构 × 审计十项 × 验收标准统一索引

本次架构映射的唯一交叉台账为 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md) 第 10 节。它逐项列出 AG-01～AG-10 对应的 P0–P7 架构阶段、责任模块、代码证据对象和最低验收标准，并明确 Provider/Local Runtime 相关 PR 的架构定位及依赖顺序。

验收时必须同时满足三层关系：
1. **架构层**：目标 P 节点及其前置依赖已满足；不能先实现下游功能再补造上游身份/授权契约。
2. **审计层**：对应 AG 项的服务端控制、事件和拒绝/失败路径已实现；不能用文档映射或其他 AG 项的测试代替。
3. **交付层**：代码、专属测试、完整 SHA、Actions Run/Job、真实运行层级和剩余风险均有证据；SKIPPED/BLOCKED/Mock 不得记为真实 E2E PASS。

Workbench 十项硬约束、Workbench 14/17 项、AgentOS UCK 与 Audit Core 十项保持独立分母；交叉映射不改变各自分母，也不自动核销任何一项。PR #667 的文档映射本身不构成代码实现或整体验收通过。


## PR #978 — Local Runtime pairing and signed task execution status

- Exact code/test SHA `6c5ef57d967d41edebaa3ee3f214a1345865f746`, Run [47588693227](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47588693227).
- L1 **254/254 PASS**; L2 **723/723 PASS**; L3 **PASS**; installation-freeze **SUCCESS**.
- L4 **ENVIRONMENT_BLOCKED**: prepared Wrangler/Playwright cache missing; no installation attempted; secret-canary scan passed.
- Implemented partial Local Runtime path: encrypted Ed25519 identity/pending ack, explicit-account `pair`, signed polling `serve`, local SIWC Responses execution, idempotent ack and task expiry/revocation event records.
- Still OPEN: AgentOS/Model Gateway integration, UEAP task/project/correlation/agent-run binding, server-authoritative approvalRef/fingerprint, unified Audit Core/Evidence Ledger, lease renewal, Workbench pairing UI, process supervision, Vertex ADC, real Preview/account/device acceptance. PR #978 remains Draft; mainline integration and production release were outside the recorded scope.


---

## 2026-12-06 — P0–P7 Scenario Agent and third-party ecosystem acceptance mapping

This is an acceptance mapping supplement for the already-approved P0–P7 vision. It does not create P8, replace the architecture verified-gap register, or reduce any existing acceptance denominator. The authoritative crosswalk is ARCHITECTURE-VERIFIED-GAP-REGISTER.md §12.

### Product-layer acceptance boundaries

- **Universal Agent Engine (P0–P6):** the Total Agent must coordinate real tasks across authorized Agents/models/tools, preserve task/project/tenant boundaries, supervise execution, recover from failures and verify delivery. A chat response or model fallback is not a completed orchestration loop.
- **Scenario Agents:** first-party and third-party packages must declare versioned purpose, schemas, capability requirements, requested scopes, risk, approval points, workflow composition, compatibility and evaluation evidence. Package metadata is not authority.
- **P7 Developer Ecosystem / Agent Store:** initial release covers developer authoring/SDK, shared Manifest/Capability schema validation, independent Agent interoperability, publisher provenance/signatures, Registry/discovery, publication, package distribution, install/update/revoke/takedown. It is not a commercial marketplace launch: paid listings, seller onboarding, commissions, revenue share, split payouts and creator withdrawals are excluded. Those require a later independent commercial acceptance.

### Mandatory negative and adversarial acceptance

1. Reject malformed, unsigned, forged, revoked or tampered package releases.
2. Reject package version/dependency substitution and incompatible runtime contracts.
3. Reject permission escalation, unknown capabilities, stale consent and user-supplied forged account/grant references.
4. Reject cross-user, cross-tenant, cross-project and cross-task data/resource access.
5. Reject direct tool/model invocation that bypasses the Total Agent, P5 policy, Tool Hub or Workbench authorization boundary.
6. Require exact task/project/run binding and authoritative approval for protected side effects; reject replayed, expired or operation-mismatched approvals.
7. Verify cancellation, timeout, resource/network isolation, uninstall, grant revocation, emergency takedown and rollback.
8. Verify audit evidence for allow, deny, failure, approval, execution, update and revocation without recording secrets.
9. Verify independent Agent implementations and real authorized handoff; internal first-party self-calls alone do not prove P7 interoperability.
10. Commercial events, paid entitlements, refunds, commissions and seller/creator payouts are out of scope for the initial Store release; test them only in a later separately authorized commercial phase after the relevant provider/legal/tax/accounting contracts exist.

### Commercial assumptions are not acceptance criteria

A 30% platform fee, USD 99/year verification fee, USD 19.90 package price, a claimed subscriber count or revenue projection is not a confirmed product decision or acceptance result. Payment provider sequencing and Credits rollout are owned by GLOBAL-PRODUCT-ARCHITECTURE.md §4. The initial Store release is developer distribution only; do not infer seller onboarding, paid package sales or split payouts from platform subscription billing. Creator payout, tax, legal, dispute and provider capabilities require a later separate decision and acceptance. BYOA model usage billing remains distinct from platform subscription, Credits and Agent-package entitlements.

Documentation alignment does not prove implementation. Every accepted item still requires exact source/PR SHA, relevant positive and negative tests, runtime evidence where applicable, and explicit status at the existing gate.


## P7 GitHub developer supply-chain mapping — 2026-12-07

**Status: ARCHITECTURE MAPPED / IMPLEMENTATION NOT ACCEPTED.** This is an acceptance boundary, not a passed gate or a new denominator. The detailed lifecycle and adversarial criteria are maintained in `ARCHITECTURE-VERIFIED-GAP-REGISTER.md §12.8–§12.12`.

| Capability slice | Required evidence before acceptance | Current status |
|---|---|---|
| Authorized GitHub source link | Minimal OAuth/App scopes; owner/repository authorization; unlink/revocation; cross-user/private-repository denial | NOT IMPLEMENTED / NOT ACCEPTED |
| Pinned source import | Immutable commit/release pin; manifest validation; hostile archive/path handling; no execution during import | NOT IMPLEMENTED / NOT ACCEPTED |
| Isolated build and validation | Ephemeral least-privilege sandbox; no ambient secrets; controlled egress; dependency/license/security review; deterministic evaluation and cleanup | NOT IMPLEMENTED / NOT ACCEPTED |
| Artifact provenance and signing | Immutable artifact digest; publisher identity; source-to-artifact attestation; signature verification; tamper and key-revocation tests | NOT IMPLEMENTED / NOT ACCEPTED |
| P7 Registry / Agent Store publication | Versioned metadata, compatibility, discoverability, publisher trust, abuse/takedown and artifact pinning | NOT IMPLEMENTED / NOT ACCEPTED |
| Install and runtime governance | Explicit user consent; per-task identity/grant/scope re-check; default-deny; isolation; approvals; audit; secret non-disclosure | NOT IMPLEMENTED / NOT ACCEPTED |
| Update, revoke and recover | Permission diff; signed update; rollback; uninstall; grant/publisher/artifact revocation; takedown propagation | NOT IMPLEMENTED / NOT ACCEPTED |
| Agent Store commerce and creator payout | Separate seller onboarding, provider capability, legal/tax, refunds/disputes, reconciliation and accounting acceptance | NOT SELECTED / NOT IMPLEMENTED |

GitHub Marketplace (GitHub Apps/Actions) is not the 聚合体 Agent Store (portable Scenario Agent packages). GitHub is the initial source integration, not the only permitted publisher path. Existing GitHub repository access, Actions success, a Manifest schema or documentation do not satisfy any row above. No GitHub partnership, GitHub Marketplace listing, production App registration, new OAuth scope, live payment or creator payout is claimed or authorized.

Existing P0–P7, AG-01–AG-10, GPA-01–GPA-10, Workbench, AgentOS UCK, UEAP and Audit Core acceptance denominators remain unchanged.

## 2026-12-06 — Global Product Architecture acceptance gates (GPA-01–GPA-10)

The new global product architecture gates are defined in [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md). GPA-01–GPA-10 form a separate architecture acceptance namespace and **must not** be merged into or used to reduce existing Workbench 14-item, AgentOS, UEAP, security, or historical test denominators.

At introduction, GPA-01–GPA-10 are **PLANNED / NOT YET ACCEPTED**. No implementation or test evidence is inferred from this documentation change. Each gate must later record code references, positive and negative test evidence, privacy/security coverage, exact commit SHA, and any external dependency limitation. Provider-neutral payment contracts and fake adapters can be implemented and tested without live provider credentials or real charges. Phase 1 first launch is Paddle USD card subscriptions only; no Credits, top-ups, Alipay, or automatic recharge. Phase 2 crypto target: Coinbase Payments at https://payments.coinbase.com for USDT/USDC one-time top-ups approximately 2–3 weeks after first launch, subject to provider account, supported assets/networks, jurisdiction, payment verification, and end-to-end acceptance. Phase 2 Credits target: OpenRouter-style USD balance approximately 2–3 months after listing, initially $10 = 1,000 Credits for Pro/plugins/templates, with Paddle Alipay one-time top-ups alongside Credits subject to separate approval and China/CNY/location restrictions. Both phases use the same stable user ID. No saved payment methods or automatic recharge. WeChat Pay is a later regional channel. Credits never pay BYOA model-provider usage. Vendor-specific acceptance remains a later integration layer.


## 2026-12-06 — GPA commercial distribution clarification

The global commercial direction is English-first and USD-first for public website, product introduction, and public pricing; checkout presentment/settlement currency may vary by provider and region. Target distribution includes Apple App Store and Google Play as separate store adapters. Phase 1 first launch: Paddle USD card subscriptions only. Phase 2: Coinbase Payments USDT/USDC one-time top-ups approximately 2–3 weeks after first launch; OpenRouter-style Credits approximately 2–3 months after listing ($10 = 1,000 Credits) for Pro/plugins/templates, with Paddle Alipay one-time top-ups alongside Credits subject to approval and China/CNY/location rules. Same stable user ID across both phases. No saved methods or automatic recharge. Credits do not pay BYOA model-provider usage. USD remains the global public pricing default. Do not architecturally require company incorporation or mainland-China filing, while provider eligibility and jurisdiction-specific legal/tax duties must be verified before launch.

This clarification extends GPA-03 (provider-neutral billing adapters) and GPA-08 (English-first localization); it creates no accepted implementation status. Store purchase verification, direct-provider webhook integrity, refunds, entitlement lifecycle, and real payout acceptance remain unimplemented/unverified until supported by code and evidence. See [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md).


## Cryptocurrency payment channel reservation (2026-12-06)

Reserve a provider-neutral Crypto Payment Adapter as priority 2 from the first-launch architecture within Billing & Entitlements. The adapter slot and contract must exist from launch; live checkout activation remains separately gated. It must not bypass the shared order and entitlement lifecycle. Before any production integration, define and test supported asset/network allowlists, quote currency and expiry, exchange-rate source and volatility handling, payment-address/invoice binding, confirmation/finality policy, underpayment/overpayment/expiry handling, idempotent event processing, replay protection, refund/charge-dispute policy where applicable, reconciliation, sanctions/AML and jurisdictional compliance responsibilities, and provider custody/security boundaries. Never request or store users' seed phrases or private keys. Prefer a regulated payment processor or a narrowly scoped non-custodial integration only after an explicit vendor/jurisdiction decision. Cryptocurrency receipts must remain separate from BYOA provider credentials and model-usage charges.

This is a staged rollout target: Coinbase Payments at https://payments.coinbase.com is selected for one-time USDT/USDC top-ups approximately 2–3 weeks after first launch. Intended wallet options are Coinbase Wallet, MetaMask, Phantom, Trust Wallet, Rabby, Solflare, Rainbow, OKX Wallet, and WalletConnect. The provider adapter and wallet selection flow remain planned; account eligibility, supported assets/networks, jurisdiction, payment verification and end-to-end acceptance are not yet accepted. No real funds movement is authorized.


## 2026-12-06 — Payment adapter abstraction correction (PLANNED)

The billing core must be vendor-neutral and consume internal payment contracts only. Phase 1 first launch is Paddle USD card subscriptions only, with no Credits or top-ups. Phase 2 adds Coinbase Payments USDT/USDC one-time top-ups approximately 2–3 weeks after first launch, then USD Credits approximately 2–3 months after listing ($10 = 1,000 Credits) for Pro/plugins/templates with Paddle Alipay one-time top-ups subject to approval and China/CNY/location restrictions. Both phases use the same stable user ID. No saved methods or automatic recharge; WeChat Pay is later. Apple App Store and Google Play remain separate store-billing adapters. USD remains the default public reference currency; Alipay is CNY/location-restricted and must use traceable FX conversion for USD-denominated Credits.

**Acceptance status: PLANNED / NOT IMPLEMENTED / NOT ACCEPTED.** Future tests must prove adapter contract conformance, signature verification, idempotency, replay resistance, amount/currency and account binding, lifecycle mapping, refunds/revocations, reconciliation, failure isolation, and default-deny behavior for unverified events. No vendor account, live checkout, real charge, or funds movement is authorized by this reservation.


---

## 2026-12-06 — Product vision alignment: P7 third-party Agent ecosystem

The P7 developer ecosystem is part of the user's existing final P0–P7 vision. This entry supersedes older strategic wording that excluded Marketplace from the product destination, without deleting historical records or changing acceptance denominators.

P7 scope includes shared Manifest/Capability contracts, independent Agent interoperability, developer authoring/SDK, deterministic validation, publisher provenance and signatures, Registry/discovery, publishing, developer distribution, versioning and revocation. The initial Agent Store release is non-commercial developer distribution only; paid listings, seller onboarding, commissions, revenue share, split payouts and creator withdrawals belong to a later separately accepted commercial phase. Scenario Agents are P1 workloads; P5 Trust & Governance governs all first-party and third-party packages. Tool Hub remains P3 and is not the Agent Marketplace.

The initial Agent Store release is developer distribution, not a commercial seller marketplace. P0–P6 execution and governance must be accepted before broad third-party runtime/commercial rollout; P7 standards/interoperability and developer distribution may advance incrementally when real integration requires them. Later commercial marketplace acceptance must cover seller onboarding, commissions/split payouts, refunds, tax, disputes, accounting, publisher trust, package tampering, permission escalation, tenant/task/project isolation, task-bound grants, approval, audit, revocation, rollback and takedown, plus independent Agent interoperability.

Commercial assumptions such as 30% commission, USD 99/year certification, USD 19.90 package pricing, subscriber counts and revenue projections are not confirmed decisions. Paddle first-launch subscription billing does not imply seller onboarding or split payout support. Creator payout requires separate provider/legal/tax/dispute/accounting acceptance. No implementation or marketplace acceptance is claimed here.

## 2026-12-09 local integration evidence

The current integration tree passed the complete Node suite with 1058/1058 tests, 0 failures, and 0 skips. `npm run lint` and `npm run build` passed. The targeted Workbench ACL, task-scope, resource-scope, and egress suite passed 177/177. The local Node runtime returned HTTP 200 for `/healthz` and `/`, and returned HTTP 401 for unauthenticated Agent Registry access.

This is local evidence for the integrated code tree. It does not close the separately defined Workbench third-item/live reverse-authorization gate, browser/device acceptance, provider-account interoperability, or Cloudflare deployment gate. Cloudflare deployment is pending because Wrangler is unauthenticated in the current environment; repository Actions workflow files are disabled and are not used as a substitute.


## 2026-12-09 sandbox integration correction

- 当前 main 基线：`24d354db33ef3d8ca1dd439f232dd10f17e2c86e`；用户提供的 `7ad5e6487943bd6952abea0e6c97846dc878b9fe` 已为祖先。
- 指定历史分支已完成逐项差异审计。没有整支覆盖 main。Workbench ACL、Manifest、资源范围和 egress 相关实现已在当前 main；Agent Registry、Total Agent 工作区和 Node local runtime 也已保留。
- 本次只恢复 16 个 `.github/workflows/*.yml.disabled` 的标准文件名。workflow 内容未改，未触发 Actions；这是为了让原始静态回归测试读取既定路径。
- `npm test`：1058/1058 通过，0 失败，0 跳过。
- `npm run build`：通过。
- 本地 HTTP：`/healthz` 返回 200；首页标题为 `聚合体 · AI 工作空间`；未登录 `/api/agents/registry` 返回 401；路径穿越返回 404。
- 未验收：真实 Cloudflare 部署和线上健康、Workbench 第三项远程 runtime、浏览器/设备矩阵、真实 provider-account 互操作、P0–P7 全量产品验收和真实多 Agent 外部端到端调度。

## 2026-12-09：六分支有效成果实际整合
- 从本地完整镜像逐文件审计六个历史分支；未覆盖 main 中更完整的 Worker 安全实现。
- 从 `preview/google-ai-studio-build-workspace-20261208` 整合 Build Studio 三栏工作台、移动端面板切换、样式和 `tests/workbench-studio-layout.test.cjs`。
- 从 `preview/validated-local-runtime-20261208` 整合 Agent Registry 的 Bearer token 请求头，覆盖读取、创建和删除。
- Node local runtime、Workbench ACL、Manifest、资源范围和 egress 测试主体已经存在于 main，未重复覆盖。
- 首次整合测试发现前端样式误插入内嵌预览字符串，导致 4 个既有脚本解析测试失败；已改为仅在文档末尾挂载样式并复测通过。
- `npm test`：1060/1060 通过，0 失败，0 跳过。`npm run build`、`node --check frontend/workspace-home.js`、`node --check worker.js`、`node --check server.js` 均通过。


## 2026-12-10 Actions 解冻与输入栏修复验收

远程 main 基线为 `5241ed7e29afd7b500ad5e260b545538bf0944f7`。本轮代码与工作流提交为 `79f9056b9cb64d1e71950b9b705449c0d4c309c0`，已正常推送到 `main`，未使用 force push。仓库 Actions 设置核查结果为 `enabled: true`、`allowed_actions: all`、`sha_pinning_required: false`；`verify-project.yml`、`test-project.yml`、`controlled-workflow-dispatch-relay.yml` 均为活动的 `.yml` 工作流。

首次精确 SHA 验证运行 [48384445923](https://github.com/tianxin1300/openmanus-gateway/actions/runs/48384445923) 已真实创建并进入 job，但因 GitHub runner 只有 Node 20，旧的“必须由 runner 提供 Node 22”门禁以退出码 78 阻断，未执行测试和构建。用户随后明确授权解除安装冻结。本轮移除 CI、PR 验收、安装准备和受控调度中的全局冻结门禁，改由 `actions/setup-node@v4` 显式准备 Node 22；依赖安装仍只允许在带 `authorize_installation=yes` 的安装准备工作流中执行。Cloudflare Worker/Pages 生产部署仍保持 `workflow_dispatch` 和 `GLOBAL_INSTALLATION_FREEZE` 门控，没有触发部署。

输入栏修复后，`#box` 直接包含 `#clip`、`#inp`、`#send`，不包含 `.composer-field`、`#loc-toggle`、`#mic`；定位和话筒位于外部 `.composer-controls`；折叠药丸不再包含 `#pill-mic`。新增 `tests/composer-structure.test.cjs`。本地证据为 `npm test` 1080/1080 通过、0 失败、0 跳过；`npm run build` 通过；三个 runtime/frontend `--check` 通过；输入栏定向测试 3/3 通过；`git diff --check` 通过。

仓库变量 API 写入仍返回 `403 Resource not accessible by integration`，因此没有声称 `GLOBAL_INSTALLATION_FREEZE` 变量已被 API 修改。非生产 CI、安装和调度工作流已在代码中移除该冻结依赖；生产部署门控保留为安全边界。待完成的远程证据是在最新 main 提交上重新 dispatch `verify-project.yml`，记录新的 run ID、Node 22 准备结果、完整测试和构建结论；该远程运行完成前不将远程 CI 标为通过。


## 2026-12-10 精确 SHA Actions 复验结果

最终 main 文档提交 SHA `7dfb8e235052a53524494966ff2486a3e5ccbaeb` 的 [verify-project Run 48385729277](https://github.com/tianxin1300/openmanus-gateway/actions/runs/48385729277) 已成功完成。该 run 由 `workflow_dispatch` 启动，head SHA 与目标提交精确匹配；`Setup Node 22`、`Verify Node 22`、`npm test`、`npm run build` 和验证摘要步骤均为成功。定向测试输入为空，未执行 targeted rerun；完整 npm 测试和构建实际执行。该证据只覆盖项目依赖无关测试/构建工作流，不代表浏览器设备、Cloudflare、生产部署或 Workbench 第三项远程验收已完成。

## 2026-12-13 — Documentation truncation recovery

- Remote branch `fix/p0-agent-execution-chain` was inspected at `21a192d8bdf73befb54193d22476b27a3b4e2c3f`; `main` remained `1093ad5363363bce12a01ecc07522bfb2f6a9f2b`.
- That documentation commit unintentionally replaced the historical contents of `ACCEPTANCE.md` (2,338 lines at its parent) and `PROJECT-MEMORY.md` (619 lines at its parent) with short append notes. Both files have been restored from parent `07a43df3411f486d83eb1b3cb9eec4ac256739cd`; the existing P0 execution matrix update is retained.
- This correction is documentation-only. It does not change the code-validation SHA, create new test or Actions evidence, or mark P0/S5 accepted. No `main` merge, production deployment, production variable, KV, or data operation was performed.


## 2026-12-13 Evidence Ledger 窗口滚动恢复与完整性校验（工作树验证）

- 审阅基线：`5029f2476f5bebec67d1652c9c6859489e6ae62c`，分支 `fix/p0-agent-execution-chain`；该基线不是本条代码修复的提交 SHA。
- 可复现缺陷：首次 Ledger 行写入失败后，后续成功事件可能将主记录提前标记为 `complete`；且主记录仅保留最近 100 条事件，导致超过窗口后早期缺项不可恢复；完整记录的缺行也可能未被一致性检查发现。
- 当前未提交修复：保留待恢复 Ledger 事件；后续写入前恢复不完整记录；完整性验证分页检查预期序号连续性及 user/repo/task/correlation/request/trace 绑定；查询检测到 complete 记录缺行时尝试恢复，失败则 fail-closed。KV 不提供跨写事务原子性，本实现不宣称原子事务。
- 同步回归：新增超过 100 条后早期缺项恢复、1001 条分页完整性验证、complete 主记录缺行拒绝、真实 `Worker.fetch` 查询分页测试；更新 KV cursor 与真实 execution-context fixture。
- 当前工作树验证（非提交 SHA 证据）：Ledger 两个定向测试文件 `16/16` 通过（0 skipped）；`npm run lint` 通过；`git diff --check` 通过。继承的本轮上次完整测试记录为 `npm test` `1122/1122`、0 failed、0 skipped，但该结果属于当时工作树；本次提交前全量测试仍待重跑。
- 当前代码改动尚未提交/推送，故无最终 SHA Actions 证据。P0/S5 仍未完成；本项局部 Ledger 修复不代表跨入口审计、授权和恢复闭环完成。


### 本轮全量测试结果更正

上述提交前待重跑项已于当前工作树完成：`npm test` `1122/1122` 通过，0 failed、0 skipped（日志 `/tmp/p0-ledger-npm-test.log`）。该结果仍是提交前工作树证据，不可冒充最终提交 SHA 的 Actions 验证。


### 精确 SHA Actions 结果：`cb8fd06d04417d65ae599ebfd34b95871b0c34ed`

- GitHub Actions Run [49109072494](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49109072494)，workflow_dispatch，head SHA 精确匹配 `cb8fd06d…`，总体 success。L1/L2 job `151064403664`：L1 unit tests 实际执行并成功；L2 affected-module tests 未执行，workflow 记录为 `L2_NOT_REQUIRED`（不可表述为 PASS）。exact-SHA manifest 恢复及校验步骤成功。
- L3 job `151064601492` 成功；GitHub branch/pull-request lifecycle 与 Workbench merge transaction GitHub API E2E 两步骤均实际执行并通过。
- L4 job `151064601465` 成功；隔离 Cloudflare Pages Preview 部署及 Chromium readiness 实际通过；Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9th generation 四项目均实际执行并通过；输出 secret-canary scan 与诊断状态记录成功，Playwright artifact 上传成功。
- Node.js 20 action 弃用提示为 warning。该结果绑定 `cb8fd06d…`；本段是对该 SHA 的精确记录。若后续文档另行提交，不能将本次 Actions 自动外推到后续 SHA。

## 2026-12-13 手动计划任务执行链修复

- 基线为 `01b4ce5966af1addfdba59ac2464625b12270bb9`，分支为 `fix/p0-agent-execution-chain`。代码提交 `9d6317aa9f4cb8fb383662960aca9bff2adad68c` 已推送至该分支；main 仍为 `1093ad5363363bce12a01ecc07522bfb2f6a9f2b`，本轮未合并 main。
- `/api/tasks/schedules/:id/run` 现在把 `userFromReq` 得到的用户传给 `execTaskPrompt()`。任务仍从该用户的 `tasks:<user>` 记录中读取。执行前创建现有 `codeChannelExecutionContext()` envelope，并依序持久化 started、intent、owner-scope authorization 事件；事件绑定同一 task_id、request_id、trace_id 和 schedule record ID。Execution Context 同时传入共享 `agentContextBuild()`。自动计划任务路径也把已有 child envelope 传入 Context Builder。
- 初始审计或 Ledger 写入失败时 handler 返回 503 且不调用模型。终态审计失败时 handler 返回 503、状态为 `audit_failed`，不报告成功；任务记录明确标为结果不可视为完成。正常响应字段保持既有 `ok/status/result/links/msg` 形状。
- 新增 `tests/scheduled-task-manual-runtime.test.cjs` 的三个真实 `Worker.fetch` 用例，使用受控 AI provider fixture，验证双用户 owner/memory 隔离、execution envelope 与四阶段事件关联、开始审计失败不执行，以及终态 Ledger 失败不返回成功。更新 `tests/agent-context-unification.test.cjs` 对自动任务上下文透传的断言。
- 在代码 SHA `9d6317aa9f4cb8fb383662960aca9bff2adad68c` 执行：定向 context/envelope/runtime 集合 `19/19`；全量 `npm test` `1125/1125`，0 failed、0 skipped；`npm run lint`、测试文件 `node --check`、`git diff --check` 均通过。
- Actions Run [49113311976](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49113311976) 的 `head_sha` 精确匹配 `9d6317aa9f4cb8fb383662960aca9bff2adad68c`，总体 success。L1 实际执行通过；L2 标记 `L2_NOT_REQUIRED`，不是 PASS；L3 job skipped；L4 job skipped（本轮明确 `authorize_l4=no`，未部署 Pages Preview，也未运行浏览器项目）。L1/L2 job ID `151077848098`，L3 `151078012905`，L4 `151078013610`。Node.js 20 deprecation 为 warning。
- 局部 Scheduled manual-run 缺口状态：`IMPLEMENTED_NOT_INTEGRATED`。S5 和 P0 仍未完成；未合并 main、未部署生产、未修改生产变量或读取/修改生产 KV。

## 2026-12-13 GitHub MCP 与 Cloudflare Secrets 访问核查补充

- 既往外部协议探测成功：未认证 `initialize` 与 `tools/list` 返回 MCP 工具；清单含 `get_file`、`update_file`。曾实际调用未认证 `get_file` 读取 `tianxin1300/openmanus-gateway` 的 `frontend/index.html`，HTTP 200。未调用 `update_file`，无任何写入证据。这是历史结果，不是本次部署状态证明。
- 本次对 `https://my-github-mcp.tianxinyuan881.workers.dev/mcp` 的响应为 Cloudflare HTTP 1010 `browser_signature_banned`。按要求未重试；这不能定位 Server 源码、Worker 名称或部署仓库。Endpoint、`frontend/index.html` 的 `wb-devbench` 与 `tests/workbench-ui.spec.cjs` 保持原样。
- Server 源码、部署配置、绑定 Git 仓库、构建来源/历史、`get_file`/`update_file` 服务端认证、仓库 allowlist、路径限制与写入授权均未验证。历史未认证 `get_file` 的 200 是已验证的读取边界缺口；`update_file` 暴露在工具 schema 中，但写入授权是否存在未知。最小修复需要目标 Worker 源码只读访问、部署配置/历史只读访问，以及非生产 Preview Worker 的发布验证权限；不授权真实写工具或生产部署。
- 本次 GitHub Actions repository secrets/variables 元数据接口分别返回 HTTP 403 `Resource not accessible by integration`，因此无法确认 Repository secrets/variables 的名称和存在性。GitHub 当前列出 `workbench-preview` Environment，其 secrets 与 variables 列表均为零项。工作流源码引用 `secrets.CLOUDFLARE_API_TOKEN` 和 `secrets.CLOUDFLARE_ACCOUNT_ID`；这些是工作流依赖名称，不是本会话读取到的 Secret 值或 Settings 存在性证明。
- Actions Run `49110212655` 在旧 SHA `01b4ce5966af1addfdba59ac2464625b12270bb9` 成功部署隔离 Cloudflare Pages PR Preview，并通过当次 L4。它证明该次 Pages Preview 工作流可用，不证明凭据具备目标 MCP Worker 的只读查询或发布权限。未发现该 Endpoint 对应 Worker 的源仓库或绑定配置，不能据此声称 Server 源码不存在。
- 所需最小只读权限：GitHub repository Actions Secrets/Variables 元数据只读；Cloudflare 正确 Account ID 下的 Workers Scripts:Read，以及读取已部署绑定/路由所需的最小只读权限。当前 GitHub Connector 对上述 repository metadata 返回 403；`My Browser` connector 在 Session 中为 disabled。未读取、输出或记录任何 Secret 明文；未发起 Cloudflare API 写操作。
- MCP Server 服务端安全项状态：`GAP_NOT_VERIFIED`。P0 不因本次运行时修复或 Actions 通过而完成。


## 2026-12-13 — Memory KV read-failure guard and main integration candidate

- Code commit `c0a91565d7915c90f28bba1f2ccc2c3299708a70` (`fix/p0-agent-execution-chain`; parent `aa2bb855279c4dc527cfe8712a70df817ae635b2`) preserves project and long-term chat memory when KV reads fail, and prevents malformed stored values from being overwritten. It adds `tests/memory-read-failure-runtime.test.cjs`, exercising the real `Worker.fetch` path. No dependency or API contract was added.
- At exact code SHA `c0a91565…`, targeted runtime tests passed `24/24`; full `npm test` passed `1127/1127` with 0 failures and 0 skipped; build, syntax and diff checks passed. The exact-SHA Actions run [49119145251](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49119145251) completed successfully on that SHA. L1 executed and passed. L2 was skipped and explicitly recorded `L2_NOT_REQUIRED`. The plan marked L3 required, but L3 and L4 jobs were skipped; neither level passed in this run.
- Local detached integration candidate `1f8f9b31b6f255e18d631b256aae01cc97236667` has parents `c0a91565…` and `1093ad5363363bce12a01ecc07522bfb2f6a9f2b` (current `main`). Its tree `1ae9171b15049d066250d713f7f6b884f2a83049` exactly matches the code parent tree. The candidate is local only, not pushed or merged; it has no Actions result. On this exact candidate SHA, local `npm test` passed `1127/1127` with 0 failures and 0 skipped; lint, build, syntax and diff checks passed. Main-only Slack and prepared-tooling deployment behavior was retained during conflict resolution; `wrangler.toml` and `.github/workflows/deploy-worker.yml` match main. Other overlap resolutions retained the branch's audit fixtures/assertions and the repaired `worker.js` behavior. Candidate remains `IMPLEMENTED_NOT_INTEGRATED` pending separate approval for main integration.
- MCP status is unchanged: historical unauthenticated `initialize`, `tools/list` and `get_file` success remains distinct from the later Cloudflare 1010 response. `update_file` was not called. Worker source, deployment association, server authentication, repository allowlist, path boundary and write authorization remain `GAP_NOT_VERIFIED`; no secret values were read and no production operation occurred.
- This memory-read fix does not close S1–S5 or P0 as a whole. S5 remains incomplete. Existing main-only capabilities are preserved in the local candidate but are not yet integrated. This record adds evidence only and does not change acceptance status for other denominators.

### Documentation commit validation — `243bb1785165fed30e8e61647c940d8a7464ffab`

The docs-only commit adds the preceding two append-only entries. At this exact SHA, local `npm test` passed `1127/1127` with 0 failures and 0 skipped; `git diff --check` passed. Relay comment `7673850379` dispatched `test-project.yml` through Relay Run `49119982730`, which validated the request and received GitHub API HTTP 204. Exact-SHA target Run [49119994521](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49119994521) completed successfully with `head_sha=243bb178…`. Its L1 executed and passed `1127/1127`; L2 was not required (`L2_NOT_REQUIRED`); L3 job `151099044102` and L4 job `151099044026` were skipped. The Node.js 20 deprecation annotation was a warning. No browser or integration E2E test ran for this docs-only SHA.


## 2026-12-14 — merged-branch cleanup workflow acceptance

### Implementation and integration

- PR #1425: added `.github/workflows/cleanup-merged-branches.yml`; merged main SHA `16d5fb933fc13f7a42e36313e0a25492c9d88db4`.
- PR #1431: added the dedicated cleanup workflow Relay exception and contract regression assertions; merged main SHA `d481ef06ad332405806f63645193ab60b01a5380`.
- Relay constraints: exact workflow allowlist exception; ref must be `main`; accepted inputs limited to `mode`, `min_age_days`, optional `confirm`; mode `preview|delete`; age 30–3650 days; delete requires exact `DELETE`; preview rejects delete confirmation.
- Cleanup eligibility requires a same-repository PR merged into main, age threshold met, exact branch tip/head SHA match, and no protected/default/release/hotfix/environment/open-PR exclusion. Branch state is rechecked immediately before deletion.

### Live execution evidence

- Connector comment on PR #77: `7695481342`.
- Relay workflow run: `49265034526`, success; dispatch API HTTP 204 confirmed in logs.
- Cleanup preview run: `49265052418`, success; workflow_dispatch on main SHA `d481ef06ad332405806f63645193ab60b01a5380`.
- Scan result: 276 branches and 141 closed PRs merged against main scanned; 0 eligible branches; 0 deleted. Logs confirm preview-only and no branch refs changed.
- PR #1431 validation run: `49264688666`; L1/L2 PASS (6 checks, 0 failures), L3 PASS, L4 SKIPPED. A skipped L4 is not a pass. Pages Preview check success is not a production deployment.

### Acceptance boundary

The Connector → Relay → cleanup workflow path is proven for preview. Actual deletion has not yet been executed or accepted by this run. Every deletion requires a new review of the preview candidates and explicit user confirmation; the workflow additionally requires `confirm=DELETE`. No scheduled/unattended deletion is enabled. Never use direct delete-ref to bypass these controls.

## 2026-12-14 — PR #1464 governance and branch-lifecycle recovery

- Refreshed baseline: `main=7753ea9017245a7a667f2c5b9b16068191a4327a`; immediately before it, scan baseline was `3164cf9a0e499383934e936c4ae2a536c2b09bff`. The new main commit only adds `README.md`; its reconciliation entry links to the same single policy, with no overlapping changed path. PR #1464 branch `docs/repository-wide-no-repeat-work-20261214`, pre-change head `a6428f52a54ba2720affb739529921f00bf0e778`. Full scan completed: 280 remote branches; 1,459 PRs (23 open, 1,436 closed). These counts are the scan snapshot, not a deletion authorization.
- Existing exact-head evidence for `a6428f5`: `test-project` Run [49305730306](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49305730306) conclusion SUCCESS. L1/L2 job `151709537423` PASS (the L2 integration step was not required/skipped); L3 job `151709951527` PASS; L4 job `151709954461` SKIPPED. Cloudflare Pages check `151710998214` PASS. Cloudflare Workers Builds check `151710738466` FAIL (Build ID `3064ea3a-a784-4f0f-8db9-c048853f54e8`); the check output does not expose a root cause, so this is not recorded as an environment pass or as resolved.
- Local full L1: `node --test tests/*.test.cjs` — 1,097 passed, 0 failed, 0 skipped; `npm run lint`, changed-script `node --check`, four workflow YAML parses, and `git diff --check` passed.
- Post-push exact SHA `9ebe14e164b36f0344dbdaf3bd2a746c46f2fa6b`: Relay comment [#7703054558](https://github.com/tianxin1300/openmanus-gateway/pull/77#issuecomment-7703054558) → Relay Run [49314121039](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49314121039) SUCCESS, Job `151739331932`, HTTP 204 → target `test-project` Run [49314145083](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49314145083) SUCCESS. L1 job `151739427049` PASS, 1,097/1,097; L2 NOT_REQUIRED; cleanup job `151739982720` PASS; L3 job `151739985981` SKIPPED; L4 job `151739984802` SKIPPED. The planner set `l3Required=true`, but the existing manual-dispatch guard only permits the designated `code/workbench-acceptance-phase1-20261128` ref. This security boundary was not broadened.
- The automatic PR Run [49313822877](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49313822877) on `9ebe14e` ended `action_required` with no jobs; GitHub's page states it awaits maintainer approval in PR #1464. The REST approval endpoint rejected this same-repository run (HTTP 403; fork-only endpoint). No L3 PASS is claimed; the authorized route to obtain PR-event L3 still requires that maintainer approval.
- Cloudflare Pages check `151738421606` PASS. Workers Builds check `151739106574` FAIL (Build ID `510552a2-2bc7-4913-a94c-4ca77755d966`); like the prior `151710738466` failure, its check output has no failure reason and the dashboard detail was unavailable. The root cause is unverified and the check is not PASS.
- Final ledger baseline HEAD `85e08c66f0a506dc4d0ca95b99523ca017db41ab`: Relay comment [#7703204177](https://github.com/tianxin1300/openmanus-gateway/pull/77#issuecomment-7703204177) → Run [49315231335](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49315231335) SUCCESS. L1/L2 job `151743319420` PASS (1,097/1,097; L2 NOT_REQUIRED); L3 job `151743781642` SKIPPED; L4 job `151743784263` SKIPPED; owned-ref cleanup job `151743785658` PASS. L3 remains skipped by the existing workflow_dispatch ref guard. Cloudflare Pages check `151742745836` PASS; no Workers Builds check was present on this HEAD at the final check snapshot. The prior Workers Builds failure remains unexplained and is not represented as a pass.
- Pull-request event Run [49315036415](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49315036415) on the same HEAD ended `action_required`, with no jobs, awaiting maintainer approval. This is the PR-event route for L3; the repository's manual-dispatch ref boundary remains unchanged.
- Prior checked PR HEAD `047b7f65a5466fb140b0d3ae33c0508c2843a594`: Relay comment [#7703298061](https://github.com/tianxin1300/openmanus-gateway/pull/77#issuecomment-7703298061) → Run [49315871319](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49315871319) SUCCESS. L1/L2 job `151745673000` PASS; L2 NOT_REQUIRED; L3 `151746166100` SKIPPED; L4 `151746164271` SKIPPED; owned-ref cleanup `151746162519` PASS. Pages check `151745626947` PASS. Workers Builds check `151746820653` FAIL (Build ID `f59359db-2dff-4fb5-8eb2-d668e0a33900`); its GitHub check exposes no failure reason or annotations.
- Latest checked PR HEAD `81d5561758908f2b175e00f7e1f1226032746990`: Relay comment [#7703388961](https://github.com/tianxin1300/openmanus-gateway/pull/77#issuecomment-7703388961) → Run [49316540923](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49316540923) SUCCESS. L1/L2 job `151748012115` PASS; L2 NOT_REQUIRED; L3 `151748509058` SKIPPED; L4 `151748509077` SKIPPED; owned-ref cleanup `151748507383` PASS. Pages check `151747986304` PASS. Workers Builds check `151748833182` FAIL (Build ID `2dbe35c5-5f38-4536-9038-3c18785df12c`); the GitHub check exposes no failure reason or annotations and Cloudflare dashboard hostname resolution failed in this environment, so the root cause remains unverified.
- Pull-request event Run [49316503619](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49316503619) for that HEAD ended `action_required` with no jobs. Maintainer approval is still required for PR-event L3; no security guard was changed.
- Recovered into this existing PR the distinct dependency-isolation guide and historical 15 × 20 acceptance taxonomy (`ENGINEERING-DEPENDENCY-ISOLATION.md`, `AGENT-ACCEPTANCE-TEST-PLAN.md`). The plan is explicitly partial: original case-by-case definitions remain `NEEDS_RECOVERY`; no new cases or PASS claims were invented. `PHASE-2-WORKBENCH-CHARTER.md` now describes this boundary accurately.
- History dispositions: #377 merge `90e5113ef83fc1264dfae59f3e9ce7f21c60431a` is an ancestor of current main; its scoped memory/context implementation and tests are already on main. #371's relevant test files/behavior were carried by #377; no duplicate implementation was copied. #65's 60-second `codeLLM` timeout is present in `worker.js` and `tests/code-mode-providers.test.cjs`. #69/#73 project-registry behavior has current `codeProjectRegistry` and registry tests; no stale branch was merged wholesale.
- #67's `PHASE2_GAP_MATRIX.md` is an old source snapshot; its capabilities overlap the current Phase-2 charter and its status claims are not current. It was not added as a second matrix. #61's E2E paths and tests are present in current main and were extended in this PR rather than imported from its stale tree. #454/#453 have identical head `2689384cccb74fe4fda1c7072e10b313b949bee5` and identical patches; the current main owns the tool-policy implementation/tests. No historical branch was deleted.
- Eight `code/project-mwx*` refs point to `6fd96410f662c4562c9b4fbd204e7d5ed90f85b5` or `9325a45ff879d68bf66bffeb28c85c722582b717`; the reviewed commits are ancestors of main. Four `code/recover-stale-*` refs all point to `298aa126df08eb838bffa4c483e3052a555de031`; their old recovery run [46792383660](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46792383660) failed and is not cleanup evidence.
- Historical temporary E2E runs `45991141315`, `46207887188`, `45990400693`, `45990609580`, `45994385174`, `45994438862`, and `46284067073` are CANCELLED. Run [47582616993](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47582616993) failed L1/L2 and L3; L4 was skipped. Their refs lack this implementation's exact run-owned marker/parent-chain proof and remain protected. No remote branch deletion or main merge was performed.
- PR #1436 was open/draft on a stale base. Its useful dependency-isolation and historical acceptance-plan documents were recovered without merging its old branch history; its dated PR inventory and duplicate cross-conversation protocol were not copied. It was closed as superseded by #1464 after recovery; its remote branch and commits were retained. PR totals after closure: 22 open / 1,437 closed. No branch was deleted.
- P0 impact boundary: this PR changes governance/docs and E2E lifecycle automation only. It does not implement or accept the separate P0 task-correlation/Event Envelope workstream; existing P0 runtime gaps and acceptance denominators remain unchanged.


---

## GitHub App 多仓库授权（2026-12-16）

| 验收项 | 当前状态 | 证据/缺口 |
|---|---|---|
| GitHub App OAuth + Installation callback 代码 | 已提交到 main | `github-app.js`；`worker.js` 路由；`frontend/studio.js` 授权仓库 UI |
| 产品用户 state 绑定、OAuth 用户身份与 Installation 归属验证 | 已实现 | 一次性 10 分钟 state；`GET /user` + `GET /user/installations`；多 Installation 不猜测，返回 409 |
| Installation Token、动态仓库读取与服务端选择 | 已实现 | 每次请求重验 Installation、账户、仓库；KV 保存用户选择；不读取全局 Worker `GITHUB_TOKEN` |
| Relay Default Deny | 已实现 | 固定 Relay + Git blob SHA 校验；只允许所选仓库默认分支和 `verify-project.yml` |
| Node 测试与构建 | 一轮已通过 | Run `49649230197`，SHA `5f94194c9f8a1fc2c28f3ea041d5f426fbff8535`：1186/1186 pass，0 fail；最新增加的多 Installation 测试由 Run `49649266633`（SHA `35d29b8b33e248016955077d91c00fc80c179110`）继续验证 |
| GitHub App 注册 | 未完成 | 用户尚未创建 App |
| Cloudflare App Variables/Secrets | 未完成 | 尚未配置 App ID、slug、Client ID、Client Secret、Private Key |
| Worker/Pages 生产部署 | 未执行 | 本轮未部署；没有新的 Worker Version ID |
| 真实 OAuth 安装、两仓库切换、线上 workflow_dispatch | NOT RUN | App 和凭据配置前不可能完成真实验收；没有真实 Relay/目标 Run ID |

**验收边界：** 代码实现不等于 App 已连接；GitHub API 模拟测试不等于真实 GitHub 安装；HTTP 200/204 接受 dispatch 不等于目标 workflow 已完成。必须在用户注册 App、配置 Worker 凭据并明确授权部署后，再进行真实多仓库 E2E 和目标 Run 回读。


## 2026-12-16 — GitHub App Installation 回跳恢复与仓库列表

**实现与整合**
- main 实现 SHA：`240165cf95331e30c282e7b8931c8b87cf616fcc`。
- `github-app.js`：Installation 仅授权一个仓库时，回调自动将该唯一仓库保存为产品端初始选择；多仓库不猜选，继续要求用户显式勾选保存。
- `frontend/studio.js`：识别 `github_app=connected` 回跳标记，主动请求 `/api/github/app/status`，显示状态同步提示；成功后展开仓库列表、更新按钮状态并清除一次性 query marker。未登录/状态读取错误不会清除产品登录 Token。
- `tests/github-app-installation.test.cjs`：新增单仓库回调自动预选测试。
- iPad Connect 按钮触摸代码未改；用户已实机确认按钮快点跳转 GitHub App 页。

**真实 Actions 与部署证据**
- Verify / npm test / Build：Run [49674207661](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49674207661)，SHA `240165cf95331e30c282e7b8931c8b87cf616fcc`，success；npm test 与 npm run build 均 success。
- Pages 生产部署：Run [49674274763](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49674274763)，success；Cloudflare Pages Deployment `64ce6c24-abd0-4cb4-acbc-c6438ae4a496`，production，deploy stage success。
- Worker 生产部署：Run [49674292977](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49674292977)，success；Worker Version `6c3d52f6-3825-43b4-95fd-00ac8adad16f`（849），Cloudflare Deployment `0083aa58-3ec9-4d9d-893d-f17936c01f63`，100% traffic。
- Relay Runs：Pages dispatch Relay [49674260350](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49674260350)，Worker dispatch Relay [49674271310](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49674271310)，均 success。

**验收边界**
- 已完成：代码提交 main、L1/L2 全套 npm tests、Build、Pages/Worker 生产部署。
- 待实机确认：从 GitHub App 安装页返回后，按钮显示已连接、`tianxin1300/openmanus-gateway` 出现在仓库列表并默认选中。
- 尚未宣称通过：真实多仓库切换的设备验收、目标仓库跨仓库 workflow_dispatch 及目标 Run 结果回读。部署成功不等于用户端回跳 E2E 完成。
- 本轮未修改 `GITHUB_TOKEN`、Cloudflare App secrets、Worker bindings 或 `API_BASE`；未修改 Connect 按钮触摸修复。


## 2026-12-16 — GitHub App 手动返回状态刷新 / 双仓库同步

**用户发现的真实缺陷**
- iPad 首次安装跳转已通过；用户在 GitHub App 安装页授权两个仓库后手动返回 Pages，页面没有 query marker，仍显示 Connect GitHub，未展开仓库列表。
- 原因：状态恢复仅依赖 `github_app=connected`；且已连接状态的面板没有在初始化时展开。旧版 KV 的首次安装记录只含单仓库产品选择。

**本轮修复**
- `frontend/studio.js`：每次页面初始化/刷新无条件调用认证后的 `/api/github/app/status`；不依赖回跳 query；自动展开状态面板，显示服务端“已安装/未安装/查询失败”、GitHub 账号、Installation 授权仓库清单/数量、产品内已选数量。
- `github-app.js`：callback 同步 Installation 当前全部授权仓库；旧版单仓库 KV 记录首次读取时增量纳入后来新授权仓库。持久化 Installation 授权 ID 快照；产品端保存后仅自动加入未来新授权仓库，不会覆盖用户取消的既有仓库。撤销仓库从产品选择剔除。
- 测试：覆盖 callback 双仓库同步、旧版单仓库记录扩展为双仓库、用户取消既有仓库后新增第三仓库只自动加入新授权仓库、非 Installation 仓库拒绝、产品未选仓库 Default Deny。

**提交与部署**
- 相关代码提交：`cc036b6d40f83635485f30105e67054d956e8894`、`890758b0b0083369edcc583c62373de03a11657d`、`475d3d22348774bca18ede204496e96bf7a39b07`、`798e8470014a1c4d8919e532b27874731a93bebe`、`a98ea5092f57fc164d8858272a9a4786b4e3f020`、`fabe63cee2be2ceacbbf9c9f937300a8e6cfd6e3`。
- 最新完整 L1/L2+Build、Worker 部署、Pages 部署必须以本轮最终 main SHA 的 Actions Run 与 Cloudflare Version/Deployment 为准；在证据到齐前保持未完成状态。
- 未修改 Connect 按钮触摸实现、`API_BASE`、`GITHUB_TOKEN`、Worker bindings 或 GitHub App secrets。
- 待 iPad 只刷新页面后实测：按钮自动显示 GitHub 仓库；服务端状态显示已安装；两个授权仓库均列出并已同步；用户不需要再次点击 Connect GitHub。真实用户态 status JSON 尚未从用户浏览器取得。


## 2026-12-16 — GitHub App 无条件 Installation 状态查询与双仓库同步（生产已部署）

**实现**
- `frontend/studio.js` 每次页面初始化/刷新无条件调用 `GET /api/github/app/status`，不依赖 `github_app=connected` query。响应成功时按钮显示“GitHub 仓库”、自动展开仓库列表，并显示服务端状态、GitHub 账号、Installation 仓库名称/数量及产品端已选数量；未安装和查询失败分别明确显示。
- `github-app.js` callback 同步当前 Installation 全部授权仓库；旧版单仓库记录会在首次状态查询时增量纳入后来新授权仓库。产品端保存选择后记录当前授权仓库快照，未来新增授权只增量加入，用户主动取消的旧仓库不会重新选中；撤销仓库剔除。
- L1/L2 + Build Run [49676716655](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49676716655)，SHA `8e0708a183fb95c7a066648420b8bac6d894ae0b`，success。
- Worker Run [49677012865](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49677012865)，success；Version `4b6fea93-7509-4e38-8062-f5d1ae725a3f`（856）；Deployment `66bcff60-9cc6-488e-b7f1-19939a2d71bd`，100% traffic。
- Pages Run [49677016956](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49677016956)，success；Pages Deployment `ee8ce85e-7a2f-4cf6-b997-4b0b899f68e2`，production deploy stage success。
- Relay Runs [49676990109](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49676990109)（Worker）与 [49677000121](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49677000121)（Pages）均 success。
- 用户未要求修改且本轮未修改 Connect 按钮触摸实现、`API_BASE`、`GITHUB_TOKEN`、Worker bindings 或 GitHub App secrets。

**验收边界**
- 已完成：代码提交 main、全套 `npm test`、`npm run build`、Worker/Pages 生产部署。
- 待完成：用户在 iPad 只刷新聚合体后确认真实用户态 status 显示已安装及两个仓库列表/勾选状态。自动化测试使用隔离 mock Installation，不冒充用户线上状态。当前会话不能读取用户的登录 Token，因此不能从外部代替用户取得其私有 `/api/github/app/status` JSON；前端已显示服务端真实响应摘要。


## 2026-12-16 — 已安装 GitHub App 的用户重新绑定（代码已验证，部署待完成）

- 旧问题：产品用户 state 曾生成，但前端直跳 App 安装/更新页；对已安装 App，更新仓库范围不会保证重新执行 OAuth callback，导致 Installation ID 没有写入该聚合体用户 KV。
- 修复：认证 POST `/api/github/app/install` 创建产品用户 state + 单次 launch ticket；浏览器先导航 Worker `GET /api/github/app/install?ticket=...`，Worker 消耗 ticket 后再 302 到 GitHub OAuth authorize。callback 用 code 换临时 user token，核验 `/user` 和 `/user/installations` 中该用户可访问的正确 App Installation，再读取实时仓库并写入当前产品用户 KV。已安装 Installation 可直接绑定，无需卸载重装。没有 Installation 时保留首次安装 fallback。
- 修改：`github-app.js`、`worker.js`、`frontend/studio.js`、`tests/github-app-installation.test.cjs`。Connect 按钮触摸处理器未改。
- 验证：main 代码 SHA `5c1daa3064ce299dc9db5cdad361216833f4b373`；Run [49679079001](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679079001) success；npm test 1195 passed、0 failed、0 skipped；npm run build success。
- 未改：GitHub/Cloudflare Token、API_BASE、Worker secrets/bindings。未新建分支/PR。
- 已完成：本次 OAuth 诊断修复 Worker/Pages 生产部署；Worker Version `731c18cc-0404-4d84-9164-1e79dfcd3e04` / Deployment `3409ace8-b4df-408a-9527-d49a068d4fdd` / Run `49681993093`；Pages Deployment `ea9c24c9-12de-4b55-aa99-51bb770ee74d` / Run `49682002227`。仍待用户 iPad 使用全新 OAuth code 完成实机闭环验收。

### 本轮部署结果（2026-12-16；以 Cloudflare 实际部署记录为准）

- 最终 main SHA：`817fdeb024a99f28fc3622676041f2d2fe894c2c`；本次运行代码 SHA：`5c1daa3064ce299dc9db5cdad361216833f4b373`（其后仅增加交接文档）。
- 验证：Run [49679079001](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679079001) success；1195 passed / 0 failed / 0 skipped；build success。最终 main 文档提交后验证 Run [49679369962](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679369962) success。
- Worker：Run [49679414952](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679414952) success；Version 863，Version ID `b872e17a-1ea0-4b94-b514-8a45d3c5276e`；Cloudflare Deployment ID `2423bbbe-aefa-453e-bbf3-9a7b5de76376`；Cloudflare 实际查询确认 100% traffic。
- Pages：Run [49679404112](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679404112) success；Cloudflare Pages Deployment ID `a256ae98-5163-441f-a0e0-b2dca4c70f81`；production deploy stage success；部署 URL `https://a256ae98.zhineng-et5.pages.dev`。
- Worker Relay Run `49679298490` 与 Pages Relay Run `49679289973` 均 success；另有随后针对最新文档 SHA 的 Relay/target deploy Run，最终以 Worker `49679414952` 和 Pages `49679404112` 为准。
- 尚待用户 iPad 单次 Connect GitHub 实机验收；真实用户态 `/api/github/app/status` 必须以用户浏览器结果为准。

### 2026-12-16 OAuth code-exchange 故障排查与修复（最新）

- **原失败证据边界：** 用户实测 callback 已到 Worker，但旧代码把 GitHub token endpoint 的错误响应丢弃，只抛出通用 `GitHub OAuth code exchange failed`；Cloudflare Observability 在对应时间窗检索该错误无事件记录。因此无法还原那一次已消费 code 的原始 OAuth error，禁止猜测其为 `bad_verification_code` 或 `incorrect_client_credentials`。
- **Cloudflare 配置核对：** Worker 明文变量 `GITHUB_APP_ID=6239418`、`GITHUB_APP_CLIENT_ID=Iv23li6nlAA5vJZL4KQE`、`GITHUB_APP_SLUG=openmanus-gateway-app`、`GITHUB_APP_FRONTEND_URL=https://zhineng-et5.pages.dev`。Secret binding `GITHUB_APP_CLIENT_SECRET` 确实存在且类型为 `secret_text`；Cloudflare API 明确不返回 Secret 值或更新时间，故不能声称已比对它是否为 GitHub 当前最新值，也没有改写/轮换它。
- **Callback 核对：** Worker 运行时从当前 Worker origin 生成并在授权与 token exchange 两阶段复用 `https://openmanus-gateway.tianxinyuan881.workers.dev/api/github/app/callback`。用户的浏览器确实回调到该 Worker 域名；Cloudflare API 不提供 GitHub App Developer Settings 中已登记 Callback URL 的读取能力，不能声称已直接读取设置页字段。
- **新运行时验证：** 已登录用户点击 Connect 时，Worker 先用 App JWT 请求 GitHub `GET /app`（callback 阶段核验 App ID / Client ID / slug）；并在生成 OAuth state 前，用故意无效的独立 dummy code 对 GitHub token endpoint 做配置预检。预期 `bad_verification_code` 表示 client credentials 与 redirect_uri 已被 GitHub 接受；`incorrect_client_credentials`、`redirect_uri_mismatch` 等则在跳转前返回具体错误，不消耗用户真实 OAuth code。callback 的实际 code exchange 现在保留 GitHub 原始 `error`、`error_description`、`error_uri`、HTTP status、client ID 和 callback URL，并做 Secret 字符串脱敏后写日志/返回诊断。
- **代码与验证：** 代码 SHA `1e7f25c4ab64f20521199b5def74a10ddcf30127`；`npm test` 1197 passed / 0 failed / 0 skipped；`npm run build` success。验证 Run [49681873557](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49681873557) success。
- **Worker 生产部署：** Run [49681993093](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49681993093) success；Version ID `731c18cc-0404-4d84-9164-1e79dfcd3e04`；Cloudflare Deployment ID `3409ace8-b4df-408a-9527-d49a068d4fdd`；100% traffic。
- **Pages 生产部署：** Run [49682002227](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49682002227) success；Pages Deployment ID `ea9c24c9-12de-4b55-aa99-51bb770ee74d`；Production stage success；[部署预览](https://ea9c24c9.zhineng-et5.pages.dev)。Relay Runs：Worker `49681973136`、Pages `49681981039`，均 success。
- **下一步实机验收：** 用户只需在 iPad 重新点击一次 Connect GitHub，生成全新的 OAuth state/code。旧 code 不可重用，也不要刷新旧 Worker 错误页。若预检通过才会跳 GitHub；若 Secret 或 callback 不匹配，会在跳转前显示准确错误；若 callback 仍失败，页面与日志会保留 GitHub 原始错误。用户无需在聊天中发送 Secret。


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
- **待用户一次性实机验收：** 在 iPad 当前生产页面刷新后，只勾选 `tianxin1300/openmanus-gateway`，点击一次“保存授权仓库”。成功应显示已保存 1 个，并刷新后仍只显示该仓库已选。若失败，页面现在会显示 HTTP 状态 / 后端错误 / request ID；提供该错误详情即可，不要重复点击。真实 Installation 和用户态选择是否成功仍以这次 iPad 验收为准。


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


## Historical acceptance — iPad composer toolbar visual alignment (deployed; physical iPad check pending)

- **Scope:** `frontend/studio.js`, `frontend/studio-components.css`, `tests/github-app-touch-target.test.cjs`; mainline code SHA `c0a912929883b014ace07c1109b99ad56942dc90`.
- **Behavior:** all bottom composer controls (code mode, simultaneous start, history, GitHub repository, location, voice, Tool Hub, Direct, Plan) share 30px visual height, common vertical padding/radius/font sizing, and one-line ellipsis. GitHub label is `GitHub 仓库` plus a numeric circular badge.
- **Touch:** 44px vertical hit target retained using an unclipped transparent pseudo-element; `touch-action: manipulation`, `user-select: none`, and existing touchend/click de-duplication retained. Expand/collapse handler unchanged.
- **Scope exclusions:** no save API, CORS PUT, GitHub App binding, Token, chat SSE/live status, Worker business logic, or API_BASE changes.
- **Automated verification:** Run [49693810556](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693810556) success; 1202 passed / 0 failed; build success. Relay [49693849223](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693849223) and target Verify [49693869134](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693869134) success.
- **Worker production:** Relay [49693954877](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693954877); deploy [49693971196](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693971196); Version `c5ef1e47-ab09-4f1f-8ee8-9aeffb1c6f00`; Deployment `bc7076a9-fa82-4da0-81ba-c1e63b8a0621`; 100% traffic.
- **Pages production:** Relay [49693962878](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693962878); deploy [49693975631](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693975631); Deployment `74cd8dac-3c4d-4280-b794-c84871e24cc4`; production deploy stage success.
- **Manual acceptance:** iPad visual equality, truncation, badge rendering, touch activation and absence of text-selection handles remain pending user confirmation.


## 2026-12-16 — minimalist chat and composer action controls (deployed; iPad check pending)

- **Code SHA:** `e24879c9612b1fc1018059827b8a2bfec113fec6` on main.
- **Message action row:** copy, read aloud, translate, thumbs-up/down feedback, save-to-library, regenerate, export use text-only labels and consistent neutral-gray 30px controls. Selected feedback is darker gray only. No shadows, gradients, or colored borders.
- **Composer toolbar:** all buttons/select controls share 30px height, 9px radius, 12px type, gray background/text, and single-line truncation. GitHub uses “GitHub 仓库” plus a gray numeric badge. Active/recording/hover states remain neutral.
- **Touch:** retain 44px vertical GitHub hit area, touchend/click de-duplication, selection suppression, and expand/collapse behavior.
- **Scope exclusions:** no GitHub save API, CORS PUT, GitHub App binding, Token, chat SSE/live status, Worker business logic, or API_BASE changes.
- **Verification:** [49695237328](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695237328) success; 1205 passed / 0 failed; build success. Relay [49695247331](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695247331) and Verify [49695264692](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695264692) success.
- **Worker:** Relay [49695362472](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695362472), Deploy [49695370243](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695370243), Version `e2e2a118-18cf-4a8b-aae0-ca590d92cdf6`, Deployment `20ffcc00-935e-43a3-9612-26dbfd8ef749`, 100% traffic.
- **Pages:** Relay [49695354987](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695354987), Deploy [49695379617](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695379617), Production Deployment `46c29a13-6455-41d0-be05-54c7ac961f3b`.
- **Manual acceptance:** iPad visual equality, neutral selected states, truncation, badge rendering, touch activation, and no text-selection handles remain pending user confirmation.


## 2026-12-18 — Chat JSON dispatch and mobile terminal acceptance (PR #2070)

**Status: PR implementation validated; production acceptance NOT COMPLETE.**

Production log review for `task-8123e0a7-b131-4eba-92cd-b1a4224fdfb6` established that chat identity, task ID, repository, and request ID reached Gateway/MCP. The failed tool request was a Workbench `create_branch` call, not the requested `test-project.yml` dispatch. Relay Run `50294047442` rejected it because the Gateway-generated `request_id` was missing from Relay's common input allowlist. No target test-project Run was created.

PR #2070 fixes the Relay request-ID contract, sends complete flat dispatch JSON directly to the registered tool without LLM reinterpretation, signs/logs the `entrypoint` marker, preserves strict identity/repository gates, and fixes the mobile terminal header.

Validation on code SHA `107420c6417bb5c3b54aee2d74ba35781d3fa71e`, Run `50298806772`:
- L1 1400/1400 PASS; L2 NOT_REQUIRED; L3 PASS.
- L4 PASS: Chromium iPhone 14 37/37; WebKit iPhone 14 37/37; WebKit iPhone 13 Pro 37/37; WebKit iPad 9 36 passed / 1 phone-only assertion skipped.
- Relay request-ID matching and mismatch rejection validator tests PASS.
- OIDC task-bound Runner log job SKIPPED. Actual execution-level `merge_branch` and `rollback` jobs SKIPPED. Do not accept these as complete.

PR #2070 is open and not merged. Gateway and Pages production deployment has not been performed. The requested test ref `ci/dispatch-task-terminal-closure-20261218` was PR #2011's source branch and was deleted after squash merge; it must be recreated from merge SHA `b2395abec269d0782d51b7e3a73683538c89a9cb` before the same JSON can be dispatched. Real task acceptance must originate from the authenticated production chat page, not a manually triggered Actions run.
