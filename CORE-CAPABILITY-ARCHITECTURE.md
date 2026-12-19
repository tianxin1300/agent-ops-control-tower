# 聚合体核心能力架构（权威蓝图）

- 版本：2026-12-04
- 状态：目标架构与推进路线；不是实现/测试/验收声明
- 产品主线：Universal Agent Engine / Total Agent（唯一总 Agent 产品）
- 从属文档：[AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md)、[TOOL-HUB-ROADMAP.md](./TOOL-HUB-ROADMAP.md)

## Architecture taxonomy and authority (2026-12-07)

This document is the canonical definition of the eight capability modules and their interfaces. It must not be confused with the other architecture views:

- **Three product layers:** Universal Agent Engine / Total Agent; Scenario Agents; P7 Agent Developer Ecosystem / Agent Store.
- **Eight capability modules:** the modules defined in §2 below. These describe responsibilities inside the platform; they are not eight product tiers.
- **P0–P7:** the single build-priority sequence defined in AI-TEAM-ROADMAP.md. P0–P6 establish the reusable execution/governance engine; P7 opens the developer ecosystem. Scenario Agents are P1 workloads.
- **Acceptance ledgers:** AG-01–AG-10, AgentOS UCK, UEAP, Workbench and Audit Core retain their own scopes and denominators; they are not roadmap phases.

Authority: GLOBAL-PRODUCT-ARCHITECTURE.md owns user-confirmed product decisions and product-layer boundaries; this document owns the eight capability-module boundaries; AI-TEAM-ROADMAP.md owns the sole P0–P7 priority sequence; ARCHITECTURE-VERIFIED-GAP-REGISTER.md owns the architecture-to-code crosswalk; ACCEPTANCE.md owns acceptance evidence/status. AGENTOS-COGNITIVE-ARCHITECTURE.md owns the single-Agent cognitive kernel; AGENTOS-AUDIT-GOVERNANCE.md owns the AG-01–AG-10 governance/audit design; AGENT-CONTINUITY-AND-HANDOFF.md is a continuity/navigation summary, not a separate normative authority; DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md owns engineering execution handoff. Other documents summarize and link to these sources; they must not redefine them. Historical snapshots remain historical where superseded.

## 1. 产品定义

**聚合体是全球化、本地优先、BYOA 的 Universal Agent Engine / Total Agent 产品。** 用户连接自己拥有或获授权使用的多品牌 AI 账户和 API Key，由唯一 Total Agent 统筹模型、Scenario Agents、工具、项目与工作流，完成可验证的复杂任务。AgentOS 是每个 Agent 的认知内核，不是总编排器。

聚合体不是模型列表、聊天窗口集合或单一 Agent，而是把用户合法连接的模型、Agent、Runtime 与工具组织成可规划、可分工、可交接、可互审、可恢复、可验收、可交付的团队工作系统。

## 2. 八大核心能力模块

### 1) Total Agent Orchestration｜总 Agent 统筹与调度
理解用户目标和验收标准；拆解任务、分配角色、管理依赖与并行；选择合适模型/Agent/Runtime；组织上下文共享、结构化交接、互审、冲突协调、取消、恢复和最终交付。必须具备停止条件、预算与权限边界，不能无限循环或无界重试。

### 2) AgentOS｜智能体认知内核
提供单个 Agent 的理解、推理、规划、短期/长期/项目记忆、上下文管理、反思、自我纠正与经验沉淀。AgentOS 是 Agent 的认知能力，不等同于团队编排器；团队级任务状态和角色协作由 Orchestrator 负责。

### 3) Tool Hub｜开源工具中心
提供工具发现、分类、搜索、来源/许可证/版本/依赖/兼容性/权限说明，以及下载、安装、连接、授权、启停、升级、撤权和卸载生命周期。下载不等于信任，安装不等于授权，连接成功不等于允许调用。详见 TOOL-HUB-ROADMAP.md。

### 4) Workbench｜智能工程工作台
承载真实项目执行：仓库理解、自然语言改码、文件编辑、Git/分支/PR、构建、测试、日志诊断、修复、独立预览、多设备 E2E、合并验证和线上健康检查。既有 Workbench 14 项与硬约束审计保持独立分母和历史证据，不因新架构重新计数。

### 5) Model & Runtime Gateway｜模型与执行环境网关
统一接入经用户授权的模型、供应商 OAuth/API Key、官方支持的 CLI 认证和本地/远程 Agent Runtime；提供能力描述、路由、超时、限流、故障切换、成本/延迟观测和执行适配。复用现有 Gateway/Router/model list，不维护第二套模型清单。

### 6) Workflow Engine｜自动化工作流引擎
支持定时、事件、Webhook、任务队列、多步骤编排、暂停/恢复/取消、检查点、断点续跑、有限重试、失败补偿和可追踪日志。调度执行必须受权限、预算、幂等键和停止条件约束。

### 7) Trust & Governance｜安全治理中心
贯穿所有模块：身份、用户/项目/Agent/工具权限、最小权限、默认拒绝、密钥安全注入、隔离执行、人工审批、审计、成本配额、速率限制、防死循环/重复副作用、熔断、撤权和恢复。高影响外部操作必须有审批门槛。

### 8) Knowledge & Observability｜知识与运行观测中心
管理项目知识、团队记忆与个人记忆边界、来源追踪、任务历史、Agent 轨迹、模型/工具调用、成本/延迟、成功率、失败原因、质量验证、交付物与版本关联。记忆必须可纠正、可追踪、按权限隔离，不能把未经授权的数据跨项目共享。

## 3. 底层基础设施能力

- Agent / Tool Manifest：声明身份、版本、输入输出、依赖、能力、权限与运行要求。
- Capability Registry：以可验证能力描述供 Orchestrator 选择；不靠名称猜能力。
- Agent / Runtime Registry：登记用户已连接且可用的执行端点及其授权状态。
- Scheduler：有限并发、队列、优先级、超时、取消与公平调度。
- Interoperability：工具互操作优先 MCP；Agent-to-Agent 协作优先评估 A2A；只有真实缺口才定义聚合体扩展或 ACP，不为协议而造协议。
- Event Bus：传递任务状态、交接、审批、工具结果和审计事件。
- Runtime Isolation：隔离文件、网络、命令、资源和凭据访问。
- Storage：任务状态、配置、审计、记忆与交付物分层存储，明确保留期限和数据边界。
- API Gateway：统一认证、授权、限流、租户隔离与请求审计。

这些底座按真实业务需求逐步沉淀，不在 P0 阶段一次性建设通用平台。

## 4. 模块协作关系

用户目标与验收标准 → Team Orchestrator 规划与分工 → AgentOS 提供认知能力 → Model/Runtime Gateway 提供执行端 → Tool Hub 提供受控工具 → Workflow Engine 管理任务生命周期 → Workbench 承载代码/项目类真实工作 → 独立验证与交付。

Trust & Governance 与 Knowledge & Observability 横切所有环节。任何模块都不得绕过权限策略、审计、停止条件和独立验收。

## 5. 推进顺序与里程碑

| 优先级 | 阶段 | 目标 | 验收重点 |
|---|---|---|---|
| P0 | 既有底座收尾 | AgentOS、Gateway/Router、Worker Runtime、Workbench 14 项和既有承诺 | 历史验收、SHA、Actions、Preview、真实运行逐项核实 |
| P1 | Total Agent orchestration | 任务拆解、角色分工、依赖、交接、互审、停止与交付 | 两个不同模型/Agent/Runtime 的真实端到端协作 |
| P2 | Model & Runtime Gateway | 合法连接、能力发现、统一调用、路由与故障处理 | 官方授权矩阵、真实调用、限流/超时/撤权测试 |
| P3 | Tool Hub | 目录、工具生命周期和受控调用 | H0 现状盘点后逐步实现 H1-H3 |
| P4 | Workflow Engine | 可恢复、可取消、可审计的任务自动化 | 检查点、幂等、失败恢复、停止条件 |
| P5 | Trust & Governance | 全链路安全与审批治理 | 越权负向测试、凭据安全、审批、审计与撤权 |
| P6 | Knowledge & Observability | 团队记忆、轨迹、质量、成本和交付追踪 | 来源/权限隔离、纠错、成本与质量证据 |
| P7 | Agent Developer Ecosystem / Agent Store | 第一方与第三方共用 Manifest/Capability 契约、互操作、SDK/authoring、隔离验证、来源证明/签名、Registry/discovery、发布与初始非商业开发者分发；商业卖家入驻、抽成/分账与创作者提现后置并单独验收 | 至少两个独立 Agent 实现互操作；供应链、签名、授权运行、生命周期和撤销门禁通过；首发不含付费市场或分账 |

安全治理不是等到 P5 才开始；默认拒绝、最小权限、密钥保护、审计、停止条件和反重复执行从 P0 起就是每项功能的强制门槛。Tool Hub 的 H0 是当前可立即执行的盘点任务，不代表 P3 已实现。

## 6. 连接合规边界

网页订阅、官方 API、供应商 OAuth、CLI 订阅认证和本地 Runtime 是不同授权路径。不得把 ChatGPT Plus、Claude Pro、Gemini 等网页订阅等同于第三方 API 权限。逐家核实供应商官方支持、授权范围、费用、服务条款和撤销机制。禁止把浏览器 Cookie、网页会话令牌或密码作为通用接入方式，禁止绕过登录、订阅或访问控制。

## 7. 状态与验收纪律

每个模块分别记录：规划、已有实现、部分实现、缺失、代码实现、单测、集成测试、真实运行、合并、生产部署。不得把规划写成实现，不得把构建通过写成端到端通过，不得把 skipped 写成 passed。

执行顺序固定为：历史验收记录 → main 已有实现 → 相关 PR/分支差异 → 真实缺口 → 最小实现 → 测试 → 独立预览/真实运行 → 合并 → main 验证 → 更新权威文档。通过的工作及时合并，不堆积重复 PR；生产部署需明确授权。

## 8. 当前状态与下一步

截至 2026-12-03，本文件是目标架构，不表示八大模块全部存在。当前优先执行 P0 既有承诺收尾，并并行开展 P1/P3 的只读能力盘点。第一份盘点产物应逐模块列出 main/PR/分支中的现有代码、测试和真实运行证据，标注已有/部分具备/缺失/不可安全复用，禁止先开发再查重。


## 9. H0 仓库现状初盘（main 代码检索，2026-12-03）

> 这是基于 main 代码与测试文件的初步证据盘点，不等于完整代码审计或真实运行验收；后续仍需逐个入口核对实现、权限边界、分支差异和实际运行。

| 能力域 | 已发现的仓库基础 | 初步判断 | 尚需核实/缺口 |
|---|---|---|---|
| AgentOS / 记忆上下文 | `agentContextBuild()`、`lmLoad()`、`codeMemoryLoad()`；`tests/agent-context-unification.test.cjs`、`tests/code-memory-isolation.test.cjs`、`tests/agent-conversation-capability.test.cjs` | 已有部分能力与测试 | 入口覆盖并不一致；需逐项核实共享上下文、跨项目隔离、真实模型调用和纠错后的长期保持 |
| 多步 Agent / 工具调用 | `runWorkChat()`、`FS_TOOLS`、`fsLLMMsgs()`，并有多步工具循环与解析测试 | 已有 Agent 执行基础 | 需盘点工具全量清单、工具授权模型、调用审计、隔离执行和跨 Agent 交接；不能仅凭 MCP 文档提及认定 MCP Runtime 已存在 |
| Model & Runtime Gateway | `codeLLM()`、`fsLLMMsgs()`、代码模式 provider/fallback 测试 `tests/code-mode-providers.test.cjs` | 已有模型路由/轮换基础 | 官方 OAuth/API/CLI 授权矩阵、本地 Runtime 注册与统一能力发现仍需单独审计 |
| Workbench | 项目白名单、任务 Manifest、权限确认、临时分支/验证链；`tests/task-manifest.test.cjs`、`tests/code-permission-guard.test.cjs` 等 | 已有较完整工程工作流基础 | 仍按 Workbench 14 项与硬约束审计独立核销；不得将其直接等同于通用 Orchestrator |
| Workflow Engine | `.github/CRON-ISSUE-AGENT.md`、`.github/workflows/cron-issue-agent.yml`、任务 Manifest/状态相关测试 | 已有特定 Cron/Issue 自动化与任务状态基础 | 通用队列、统一 Scheduler、跨 Agent 检查点/取消/恢复/幂等需核实；当前不能宣称完整通用工作流引擎已完成 |
| Trust & Governance | owner guard、命令/生产/删除/合并确认、任务路径范围、KV/项目隔离测试 | 已有部分强制策略基础 | 工具级 Capability 授权、全局审计、密钥注入、Runtime 隔离和统一人工审批闭环需进一步盘点 |
| Tool Hub | 仓库文档与测试中可检索到 MCP/Connector 概念；未在本轮检索中确认通用工具目录/安装器/连接生命周期实现 | 不能认定 Tool Hub 已实现 | H0 继续检查 MCP Server、Connector Registry、安装/升级/卸载、来源/许可证/制品校验与授权 UI 的具体代码位置 |
| Knowledge & Observability | 用户记忆、项目记忆、任务记录、运行日志和验收文档已有分散基础 | 已有分散式基础 | 团队级事件轨迹、成本/延迟归因、质量评分、统一审计查询和交付追踪需核实 |
| Agent / Capability Registry | 本轮代码检索未确认可复用的通用 Registry 实现 | 未确认 | 先查现有 schema/adapter/注册表后再决定是否需要建设 |

### H0 下一步检查清单

1. 读取 `worker.js` 的模型路由、Agent 工具注册、工具执行、授权检查、记忆、任务状态与 API 路由完整实现；只读审计，不因盘点而改动 Worker。
2. 扫描所有 `tests/*agent*`、`tests/*tool*`、`tests/*memory*`、`tests/*workflow*` 和相关 Playwright 用例，映射到上述能力矩阵，记录真实测试覆盖与未覆盖项。
3. 对比 main 与全部相关开放 PR/分支，区分已经合并、重复实现、独有未合并和冻结内容；不重复搬运已在 main 的能力。
4. 逐个验证现有连接器/MCP/CLI/Runtime 的授权方式、权限范围、凭据生命周期和实际调用；网页订阅不等于 API 权限。
5. 形成带文件路径、函数名、测试名、SHA、Actions/真实运行证据的 H0 完整盘点，再提出最小实现任务。

**本轮初盘仅执行只读审查，不修改 Worker、Secrets、Workflow、KV/DO 或生产资源；PR #396 的代码与文档成果按文件差异核验并提取，避免整包覆盖。**


## 10. H0 初盘补充：已合并能力与工具策略（2026-12-03）

- **PR #377 已合并**（merge SHA `90e5113ef83fc1264dfae59f3e9ce7f21c60431a`）：共享认知上下文 `agentContextBuild()` 已进入 main，覆盖网页主聊天、Code Mode/Code Assist 的共享上下文切片；测试覆盖上下文预算、脱敏、身份/仓库隔离。它不代表 Dify、Feishu、Issue/Cron 等所有入口已统一，也不代表全入口真实模型验收通过。
- **PR #385 已合并**（merge SHA `48baf5f27e503c0c17d0d221f81226b7070b38c3`）：main 已有 `fsToolPolicyCheck()` 与 `AGENT_TOOL_CAPABILITIES`，对登记工具、参数契约、Bearer 身份和 Dify adapter 信任边界执行服务端门禁。最新 PR head `a3076e351049111d1a5bb44c6fc253dfab7c4fae` 的 `test-project` Run `46999065895` 全部 required steps 成功，包括 Node、Build、Pages Preview、iPhone 14 Chromium/WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit、GitHub lifecycle、Workbench merge transaction 和 secret-canary。此前 code head `5cd0a98475256ce9eac620f7fb415af3f8c57ac5` 的 Run `46996760865` 记录 818/818 Node tests。
- **Tool Hub 状态校正**：main 已有 Dify/Agent 工具 API、`AGENT_TOOL_CAPABILITIES` 与 `openmanus_tools.yaml` OpenAPI 工具描述；这些属于可调用工具面与能力门禁，不等于通用 Tool Hub。当前仍未确认用户可浏览的统一工具目录、跨 Runtime 安装器、版本/许可证/制品校验、连接生命周期管理和统一撤权 UI。
- **Trust & Governance 状态校正**：已具备一部分工具参数/身份/能力门禁；仍需核实完整嵌套 schema、任务级 repo/ref/path/network scope、运行时隔离、一次性破坏性动作授权、统一审计查询和跨 Agent 撤权。
- **下一步**：继续 H0 对所有开放 PR/分支做去重和状态核验，再进入 P1 最小双 Agent/Runtime 协作闭环。PR #371 已由 #377 替代，不独立搬运；不要重复合并已进入 main 的 #377/#385 能力。


## 11. H0 相关 PR/分支去重快照（2026-12-03）

以下状态来自当前 GitHub PR 元数据与 main 源码/验收记录；只用于路线去重，不代表所有历史 PR 的每个提交都已逐行审计。

| PR | 当前状态 | 对核心能力路线的处理 |
|---|---|---|
| #377 | 已合并 | 共享认知上下文已在 main；不重复搬运 |
| #371 | 已关闭，明确由 #377 替代 | 不单独合并 |
| #385 | 已合并 | 工具参数/身份/Capability 门禁已在 main；继续做其未完成安全缺口，不重做基础门禁 |
| #389 / #387 | 已合并 | Feishu 身份绑定与 sender 记忆隔离已在 main；作为 AgentOS 现有能力 |
| #298 / #314 / #376 | 已合并 | 模型超时轮换测试、Issue Agent 大文件上下文、结构化 Workbench 契约已在 main；不重复实现 |
| #208 / #32 | 已合并 | Workbench 既有工程链已进入 main；不再重复整包合并 |
| #175 / #210 / #352 | 已关闭、未合并的历史 Draft | 仅作差异素材；不得因旧 PR 状态重开重复功能。先对照 main 的任务 Manifest、task_id、对话诊断测试与历史验收再决定是否有独有缺口 |
| #73 | 已关闭、未合并的历史 Draft | 动态项目注册表先以 main 的 CODE_REPOS/项目白名单/Workbench Registry 现状为准，禁止直接搬旧分支 |
| #132 | 已关闭、未合并 | 旧 SearXNG/web_search 分支不直接复活；搜索供应商选择按当前多源连接器现状重新核对，不回退到单一 SearXNG 路线 |

**H0 当前结论：** AgentOS 共享上下文、Feishu 身份/记忆隔离、模型 provider 超时轮换、Agent 工具策略、Workbench 任务/结构化输出与 Cron Issue Agent 已有大量 main 实现。下一阶段不是再搭一套 AgentOS/Workbench，而是完成这些既有能力的缺口核销，再做 AI Team 的最小双 Agent/Runtime 真实协作闭环。所有旧 Draft 均需按“main 是否已有、是否独有、是否安全、是否有当前测试证据”审计，不按 PR 数量搬运。


## 12. H0 当前开放 PR backlog 与去重判断（2026-12-03）

| PR | 主题 | 当前 main / 分支证据 | 处理决定 |
|---|---|---|---|
| #355 | 手动 Workbench 任务目标/路径采集与不可变 Manifest | main 已通过 #367 合并不可变 Manifest 生命周期；当前 main API 接收 `task_objective` + `allowed_paths`，而 #355 分支 Worker/UI 使用 `task_manifest` 对象，接口契约不一致 | 不整包迁移旧分支；只保留 UI 显式采集目标/路径的需求，按 main 现有 API 契约重做最小补丁并补测试 |
| #319 / #333 | Workbench/Agent E2E secret isolation | #333 已合并；main 已存在 `scripts/secret-canary-scan.mjs`、`tests/secret-canary-scan.test.cjs`、`tests/workbench-secret-isolation.test.cjs`。#319 仍 Draft，77 ahead / 54 behind，历史最新验收存在 Cloudflare 429 与旧 head 检查 | 视为部分实现已进入 main；不整包合并 #319。逐项对照最新分支，只有 main 缺失且当前 head 重新验收通过的安全修复才提取。硬约束 #7 未核销前不得标完成 |
| #361 | Owner-only production deploy gate | 新增 `authorize-production-deploy.yml`；main 尚无该文件；PR 仅 2 ahead / 36 behind，Validation pending | 属 Trust & Governance 高价值候选；先 rebase/移植到当前 main，检查 owner 身份、精确 SHA、成功 test-project 绑定和无自动部署，再做只读/模拟验证；不得触发生产部署 |
| #363 | AgentOS 生产 Pages/Worker 只读健康检查 | Draft；新增只读 workflow；6 ahead / 7 behind | 保留为诊断素材，核实权限与只读性后单独验收，不作为 AI Team 功能实现 |
| #328 / #324 / #296 | Relay/安全诊断/14 项交接文档 | 均为文档 PR，分别落后 main 52/52/54 commits；内容与本 PR 新版权威文档有重叠 | 不整包合并旧文档快照；只提取仍有效且未记录的证据，避免旧状态覆盖新事实 |

**Workbench 手动入口的真实缺口**：main 服务端已要求任务目标与 allowed_paths，并把 Manifest 持久化；当前前端从聊天目标和选中文件自动提供值，没有显式让用户确认/编辑允许路径。#355 提供的提示框需求可复用，但它的旧 Worker API 契约不能原样合并。该缺口应在 P0 的 Workbench 14 项/硬约束账本中核对，不得误报整个 Manifest 功能缺失。

**H0 当前优先次序**：先处理 #396 文档分支与 main 的同步/验收；随后按 P0 核销 Workbench 手动入口的真实缺口和 #319 硬约束 #7；再审查 #361 owner-only 部署授权门禁。不得因为 PR 处于 open 状态就默认合并。


## 13. PR #396 最新验证与阻塞记录（2026-12-03）

- 本轮 `test-project` Run `47102016828` 实际验证 SHA `2167144d57182d7ad409705fdeb399f936411622`，不是当前分支最新 head。Node tests、Build、Pages Preview 部署和 Chromium readiness 成功；iPhone 14 Chromium E2E 为 31 passed / 2 failed，后续 WebKit、GitHub lifecycle、Workbench merge transaction 因失败而 skipped。
- 两项失败都在 Workbench Profile Settings UI：登录弹窗 `#auth-mask` 拦截“清空当前偏好”“保存项目说明/清空项目说明”等点击，导致 60 秒超时。失败不是文档内容或构建错误。PR #385 后续已合并其 UI fixture authenticated settings mocks，但该修复不在上述旧 SHA 的测试基线上。
- 当前 PR #396 head 已继续更新到最新文档 SHA；后续只增加/合并文档，没有应用代码变更。该最新 head 尚无对应完整 test-project 结果。PR #396 相对 main 仍落后 2 commits，GitHub 当前 `mergeable=false`；当前 head 的完整验收完成前，不将旧 SHA 的结果冒充最新 head 验收；达到验收条件后按授权整合。
- 下一步需先让 PR #396 与最新 main 完整同步，再对当前精确 head 运行一次完整 test-project；复核失败日志，只有 Node/Build/Pages/四设备/生命周期/Workbench merge/secret-canary 全部 required checks 成功才合并。


## 14. P1 首个实现切片：双模型只读团队协作

H0 main 源码初查没有发现 Team Orchestrator、团队任务状态或结构化 Agent handoff。当前 `runWorkChat()` 是单 Agent 工具循环，`codeLLM()` 是 provider/model fallback，`fsLLMMsgs()` 是多供应商并发尝试并返回首个有效回复。它们可以复用，但不可被误记为团队编排。

P1 第一刀采用只读 Planner → Executor → Reviewer 闭环：
- Planner 结构化输出任务目标、依赖、步骤与验收标准。
- Executor 接收 Planner 的显式 handoff，只生成执行方案/补丁建议，不调用写工具。
- Reviewer 使用不同 model ID，独立按验收标准核验 Executor 输出，可拒绝并说明缺口。
- Orchestrator 记录每一步角色、模型/provider、输入摘要、输出、状态、耗时、失败原因与停止原因。

实施约束：复用 `codeLLM()` 已有 provider/model 列表、密钥和 60 秒单模型超时，不复制模型目录；允许受控排除已使用 model ID。可用模型少于两个不同 model ID 时明确失败，不伪造多模型协作。总调用/重试有限，超时/限流/空回复后有界停止。首期限定为只读上下文分析，不产生工具副作用、KV/DO 写入或仓库变更；只读复用 `agentContextBuild()`，按用户/项目权限裁剪上下文。

验收需包含 schema fail-closed、模型多样性、交接完整性、Reviewer 拒绝能力、超时/限流停止、上下文隔离，以及隔离 Preview 的双模型真实请求；同时证明工具副作用数=0、KV/DO 写入数=0、生产资源访问数=0。首期通过后才规划带审批的 Workbench 执行切片。


---

## 2026-12-03 — Audit & Governance 统一审计架构

聚合体正式采用 **AGENTOS-AUDIT-GOVERNANCE** 作为横跨八大核心模块的统一审计与治理架构，详细规范见 [AGENTOS-AUDIT-GOVERNANCE.md](./AGENTOS-AUDIT-GOVERNANCE.md)。

审计不是单纯日志收集，必须能回答：谁（用户/Agent/系统/工具）在什么身份与授权下，对哪个项目/资源做了什么，调用了什么模型或工具，产生了什么结果，是否经过审批，以及能否关联到可复核证据。

架构分为三层：
1. **Audit Core**：统一事件 Schema、身份/授权上下文、Task/Correlation ID、审批引用、Evidence Ledger、脱敏、查询与完整性策略。
2. **十个审计模块**：身份与授权、任务与决策、模型调用、工具与外部连接器、人工审批、代码与 Git、Runtime 与执行环境、记忆与知识、系统配置与治理、审计日志自身完整性。
3. **十二个专业质量审计领域**：目标计划、Agent 行为、模型/Runtime、工具权限、代码变更、测试质量、安全隐私、工作流、记忆知识、成本资源、部署健康、交付结果。它们是横向规则集，不是新增十二套系统或进度分母。

实施顺序为 P0 统一事件/身份/任务/工具/审批/脱敏与高影响操作门禁；P1 模型、Runtime、Git、外部连接器、查询和导出；P2 记忆来源、配置治理、异常检测、完整性、备份与保留策略。安全要求从 P0 起生效，不等到 Trust & Governance 的后续产品化阶段。

现有 Workbench 十项硬约束、Workbench 14 项、AgentOS UCK 和核心架构模块保持各自独立分母与历史证据。审计架构只提供统一证据和治理能力，不自动核销既有项目。已有身份、Manifest、Capability、任务历史、Secret Canary 和 Actions 证据优先复用；未证明缺失前不得重复建设。

## 跨模块统一 Agent 执行协议

**UEAP（Unified Agent Execution & Audit Protocol）是八大核心模块共用的跨模块执行契约。** 它让不同入口、不同分支和不同 Agent 按同一任务身份、生命周期、交接、授权与证据节奏工作；不是第九个业务模块，也不是单独的调度器或审计数据库。

| 模块 | UEAP 接入职责 |
|---|---|
| Total Agent orchestration | 真正控制规划拆分、Agent 分配、依赖/并发、交接、预算、审批等待、取消/恢复和停止条件 |
| AgentOS | 将各入口请求规范化为 Task Envelope，提供认知上下文、记忆引用和计划/决策事件 |
| Tool Hub | 工具发现/连接/调用携带 task、actor、correlation 与 authorization context，返回调用证据 |
| Workbench | 代码 Agent 首个试点；关联 Manifest、分支、Diff、checkpoint、测试、Preview、PR、merge/deploy |
| Model & Runtime Gateway | 模型路由、Runtime 执行和降级继承同一任务身份、预算、deadline 与审计上下文 |
| Workflow Engine | 执行状态机、调度、幂等、重试、取消、恢复和事件投递；不重复维护第二套任务状态 |
| Trust & Governance | 服务端授权、风险分级、精确审批绑定、拒绝策略、先审计后执行与 fail-closed |
| Knowledge & Observability | 关联记忆/知识引用、证据查询、质量/成本指标、覆盖率和审计完整性 |

**三层边界：** Audit Event Core 记录不可抵赖的执行事实；UEAP 定义 Agent 共同执行契约；Team Orchestrator 决定谁在何时执行什么。任何一层都不能冒充另外两层。仅增加审计日志不会自动让分支 Agent 统一节奏；只有入口适配、服务端状态机与 Orchestrator 控制接入后，才可逐步认定统一执行。

统一关联字段至少包括 project_id、task_id、parent_task_id、correlation_id、agent_run_id、稳定 Actor、authorization_context、审批引用和 evidence_refs。子任务继承 correlation_id；单次 request_id 不能替代端到端关联 ID。各模块保留专用 API，但不得另造不兼容的任务身份和状态机。

接入顺序：先复用现有任务记录、Manifest、checkpoint、Verification Result、Delivery Evidence 与权限门禁；完成 Workbench 代码 Agent 端到端试点，再扩展 AgentOS 其他入口、Model/Runtime、Tool Hub 和 Workflow Engine。未接入入口标记 LEGACY_UNBRIDGED 并披露覆盖率。UEAP 是跨模块架构与后续工程核销要求，不新增 Workbench 14 项、十项硬约束或 AgentOS UCK 的验收分母。


## 15. P0 横切审计映射与当前证据基线（2026-12-04）

> 本节是现有 P0–P7 路线的横切核对索引，不新增产品阶段、不重置任何既有验收分母。状态只表示当前证据所支持的程度；“部分完成”不代表可交付核销。

### 15.1 与既有权威账本的关系

- 本文件不再定义产品路线。P0–P7 唯一建设顺序由 AI-TEAM-ROADMAP.md 维护；本节仅保留 2026-12-04 的历史证据快照。
- `ACCEPTANCE.md` 继续分别维护 AgentOS UCK/五层能力、Workbench 自动验收与 WORKBENCH-01～17、TASK-LINEAGE/TASK-WORKFLOW 等独立分母。
- `WORKBENCH-HARD-CONSTRAINT-AUDIT.md` 继续维护十项工作台硬约束，不因本节改变分母或历史状态。
- `AGENTOS-AUDIT-GOVERNANCE.md` 维护 Audit Core、十个审计模块、十二个质量审计领域及认知整改核销状态；架构文档不作为代码实现证据。
- 本节只把跨账本的共性阻塞映射到八个审计维度，不创建第二套产品路线或第二份测试清单。

### 15.2 八个横切维度当前核对

| 维度 | 对应主路线/既有账本 | 当前状态 | 已有证据 | 尚未核销的关键缺口 |
|---|---|---|---|---|
| P0-X1 Actions 执行治理 | P0 / Workflow Engine / 硬约束 8、10 | 部分完成 | PR #420 已合并：Relay 对同 SHA 活动 run 去重（Run 47246908477）；PR #421 已合并：冻结期间减少无效自动 runner（Run 47247334260）；PR #422 已合并：全仓安装冻结 inventory（Run 47248167799，merge SHA `eacd9d5b2b676d5cc074c38b5b18b3b186214c9d`）。PR #425 已合并（merge SHA `324861792129c31280dcd2e218af595a506642a2`）：移除 `apply-v105.yml` 的 main push 自触发与直接 main 写入；诊断脚本只生成报告，不再提交/推送，也不再执行安装依赖型 npm build。合并后通过 PR #77 评论 `/dispatch {"workflow":"test-project.yml","ref":"main","inputs":{}}`（comment ID `7399845349`）真实触发 Relay Run `47257681783`；Relay 日志确认 GitHub API HTTP 204；目标 `test-project` Run `47257702595` 的 event=`workflow_dispatch`、head SHA=`acc2589327f735bdab445d8029b458509a782471`，823/823 Node tests、dependency-free build 成功；安装冻结状态 job 与 browser/GitHub API E2E 按冻结策略 skipped。 | 尚未在合并后的 main 上实际手动 dispatch `apply-v105.yml` 本身，因此其自动生成候选 PR 后续触发 Relay 的完整链路仍未真实跑通；不得用独立 Relay 冒烟代替这一步。另发现 `.github/workflows/workbench-e2e-manual-trigger.yml` 仍持有 `actions:write` 并直接 dispatch `test-project.yml`，但输入严格限定到唯一固定验收分支；它绕过 Relay 去重，需先确认是否属于冻结工作流，再决定是否改造。全仓其他 Actions 入口仍需继续核对。 |
| P0-X2 依赖与基础设施解耦 | P0 工程保障 / Model & Runtime Gateway / Workflow Engine | 部分完成 | main 有全局安装冻结与依赖安装 inventory 门禁；允许在冻结期间继续做不依赖安装的 Node/静态工作。 | 可替换 Adapter/Mock 的业务覆盖面、各模块离线开发能力和最终真实基础设施接入矩阵仍需代码盘点；PR #407 的补充规范尚未合并。 |
| P0-X3 统一任务生命周期 | P0 / P1 Orchestrator / Workflow Engine / AgentOS UCK | 部分完成 | main 已有 task_id、任务阶段、父子工作流关联、Manifest、checkpoint 与任务历史测试；CORE 本文件已有 UEAP 契约。PR #403 当前 SHA `8de7055b4c436485aaa27c9be2873a0f719db188` 的 Run 47250283628 快速测试与 build 成功。 | UEAP 尚未证明所有入口接入；Issue/Cron、模型调用、Workbench 与外部工具的 task/actor/correlation/deadline/recovery 仍有未统一路径。PR #403 的真实 Local Worker E2E 受全局安装冻结阻断。 |
| P0-X4 权限与安全边界 | P0 强制门槛 / Trust & Governance / 硬约束 3、7、8 | 部分完成 | PR #385 已合并，main 已有工具 Capability/身份与参数门禁；Manifest、allowed_paths 和工作台写操作保护已有专属测试。 | 任务级 repo/ref/path/network scope、一次性高影响审批、全入口反绕过及秘密输出面闭环仍未全部核销。PR #399 是任务范围绑定候选，当前仍为 Draft；其精确 head 的 test-project Run 47151601541 已完成 839/839 Node tests、Build、Pages Preview、四设备 Playwright、GitHub lifecycle 与 Workbench merge transaction；但 Cloudflare Workers Git 集成另有 Worker build failed / Not deployed 记录，因此不能声称 Worker Preview 已验收，也不能据此直接合并。 |
| P0-X5 审计与证据链 | P0 Audit Core / Knowledge & Observability / UEAP | 部分完成 | 已有 `AGENTOS-AUDIT-GOVERNANCE.md` 统一架构；main 已有 task/actor 历史和 Delivery Evidence 等分散基础；PR #403 增加 Agent 模型调用事件主体归属修复。 | Audit Event Schema 的统一写入、审计先写后执行、审批绑定、跨模块 correlation 查询、完整 Evidence Ledger 和审计存储故障 fail-closed 尚未证明完整实现。 |
| P0-X6 失败恢复与防死循环 | P0 / Workflow Engine / AgentOS UCK / 硬约束 6、9 | 部分完成 | 已有模型请求级 timeout/fallback、有界循环、任务取消、checkpoint/rollback 和 Actions job timeout。 | 全任务 deadline、取消传播到模型/工具/GitHub/Preview、失败统一终态与回滚、Issue Agent 429 回队列仍未闭环。 |
| P0-X7 分层测试与证据复用 | P0 全部模块 / ACCEPTANCE / 硬约束 4、10 | 部分完成 | main 有 Node、契约、Playwright、Preview、真实 Runtime 等分层测试；PR #420/#421/#422 的当前 SHA 验证记录可复核；test-project 已有成功证据缓存与协调测试。 | 安装冻结期间浏览器/真实 Worker 验证明确受阻；每个 PR 当前 SHA 的适用测试仍须核对；不得把 skipped、旧 SHA 或缓存命中误作完整 E2E。 |
| P0-X8 核心产品闭环 | P1 Total Agent orchestration（不是 P0 新阶段） | P1 规划已定义；实现未核销 | CORE 第 14 节已有双模型只读 Planner→Executor→Reviewer 首个切片设计；现有单 Agent/工具循环可复用。 | 尚无两个不同模型/Agent/Runtime 的真实端到端团队协作证据。此项保留为 P1 产品闭环目标，不得倒置 P0–P7 优先级。 |

### 15.3 当前 P0 判定与下一步

1. **P0 仍未整体收尾。** 八个横切维度目前没有任何一项可仅凭现有文档和局部证据整体核销；其中 X1、X2、X3、X4、X5、X6、X7 均为部分完成。
2. **P0 的实际分母不变。** Workbench 十项硬约束、Workbench 14/17 项验收、AgentOS UCK 和 Audit Core 各自保持独立分母与历史记录；不得将它们相加成一个新百分比。
3. **P1 不冒充 P0。** X8 是 P1 Total Agent orchestration 的最终产品闭环目标；可以做只读准备和能力盘点，但不能以它替代 P0 底座收尾。
4. **下一步先核销有代码落点的真实阻塞：** 继续复核剩余 Actions 入口的触发/去重矩阵（PR #425 已移除 apply-v105 直接写 main 旁路，但合并后的首次 workflow_dispatch/Relay 实际运行仍待验证）；检查依赖适配层与离线测试边界；对 UEAP 入口逐个做 task/actor/correlation 覆盖盘点；优先审查任务级 scope、秘密隔离、全任务 deadline 与证据缺失 fail-closed。
5. 每项继续遵守历史验收 → main → 相关 PR/分支 → 最小缺口 → 当前 SHA 测试 → 真实运行 → 合并 → main 复验 → 权威文档回写。全局安装冻结未解除前，安装依赖型验证统一标记 `BLOCKED_BY_GLOBAL_INSTALLATION_FREEZE`；不触发生产部署。

### 15.4 本次证据边界

- main 基线（PR #426 文档合并后）：`acc2589327f735bdab445d8029b458509a782471`。
- PR #420：合并；Run `47246908477`，Node/Build 成功；Browser/GitHub API E2E 按冻结策略跳过。
- PR #421：合并；Run `47247334260`，Node/Build 成功；Browser/GitHub API E2E 按冻结策略跳过。
- PR #422：合并；Run `47248167799`，820/820 Node tests、Build 成功；Browser/GitHub API E2E 按冻结策略跳过。
- PR #403：当前 head `8de7055b4c436485aaa27c9be2873a0f719db188`；Run `47250283628` 快速测试与 build 成功；Browser/GitHub API E2E skipped，Local Worker E2E blocked。
- PR #363：当前 head `8d10d9c28462c4cbd65d548eac1c356d04ae11fb`；未找到该精确 SHA 的 PR workflow run，不计为通过。
- PR #407：当前 head `77395fe9b6848305d10849044fb5727e88d68333`；文档分支尚未合并。
- PR #399：当前 head `f26822392bc19d2aeef6d7c0ca03a99cd3467629`；test-project Run `47151601541` 精确匹配该 SHA，839/839 Node tests、0 fail、0 skipped；Build、Pages Preview、四设备 Playwright、GitHub lifecycle、Workbench merge transaction 均 success。Cloudflare Workers Git 集成另有 Worker build failed / Not deployed 评论；因此 Worker Preview 仍未通过，不能把 Pages/Actions 通过外推为 Worker 真实运行通过。
- 上述 run 仅证明各自精确 SHA 和所执行的测试范围；不能跨 SHA、跨环境或跨测试层级互相替代。
- P0-X1 整改记录：PR #425 已把 `apply-v105.yml` 改为 main 上手动触发、隔离分支生成候选 PR、受控 Relay 派发标准验证；`diag_v110.py` 不再执行 git commit/push，也不再运行 `npm run build`。PR #425 合并后，独立 Relay 冒烟已真实通过：comment `7399845349` → Relay Run `47257681783`（日志确认 HTTP 204）→ test-project Run `47257702595`（823/823 tests、dependency-free build成功；E2E按冻结策略跳过）。这证明 Relay 和目标 workflow_dispatch 的独立链路可用，但不等于 apply-v105 本身已经运行；后者首次合并后手动 dispatch 仍待核验。只核销“直接 main 写入旁路已移除”和“Relay独立派发链路冒烟通过”，不核销整个 Actions 执行治理维度。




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


## 2026-12-06 — 历史核销成果与最终架构集成缺口台账

新增权威交叉映射：[ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)。该台账将历史已合并/已核销成果映射到 P0–P7，区分 VERIFIED_REUSABLE、IMPLEMENTED_NOT_INTEGRATED、GAP_NOT_VERIFIED，并记录首批 G0/G1/G2 集成缺口。它不重置 Workbench 十项硬约束、Workbench 14/17 项、AgentOS UCK、Audit Core 十模块/十二质量领域的独立分母，也不把局部 PASS 扩大成整层完成。

当前架构判断：优先复用 PR #377 认知上下文、PR #389 Feishu 身份映射、PR #385 Capability/Dify 门禁、Workbench Manifest/task lineage、现有模型池与 Actions/Preview 证据链；真正的跨模块缺口集中在统一 Execution Context/UEAP 贯穿、Policy Decision/resource scope、Audit Core 事件写入与 Evidence Ledger、任务状态机、Model/Runtime Adapter、Tool Hub 生命周期、双 Agent 真实协作和统一观测查询。详细证据边界与整改门槛以台账为准。


## 16. 产品核心能力纠偏：用户自有多品牌 AI 账户与协作

聚合体的核心产品不是“把多个模型 API 放进一个聊天框”，而是：**用户将自己有权使用的不同品牌 AI 平台账户/运行时接入聚合体，由聚合体在用户授权边界内组织它们成为可协作的 AI 团队。** 用户账户资源、Provider、模型、Agent、Runtime 是不同对象，不得混称为“模型列表”。

### 16.1 统一对象与边界
- Provider：品牌/服务提供方；ProviderAccount：某个聚合体用户绑定的该 Provider 账户；AuthGrant：该账户授予聚合体的特定授权；CredentialRef：凭据保管系统中的非秘密引用；Model：账户授权范围内可调用的模型；Agent：承担角色与任务的执行主体；Runtime：模型或 Agent 实际运行环境。
- 一个用户可绑定多个品牌、同品牌多个账户；账户归属必须绑定已认证的聚合体 user/tenant，不能由请求体 user_id/account_id 指定或覆盖。
- Agent 调用必须显式选择一个当前有效且属于当前用户/租户的 ProviderAccount/AuthGrant，并校验模型能力、授权 scope、账户状态、额度/预算与策略；不得因某账户失败而静默借用其他用户或未授权账户。
- 凭据只存受控 Secret/Credential Store；数据库、UEAP、审计和日志仅保存随机/稳定引用、授权元数据和脱敏摘要，不保存 Token、API Key、密码、Cookie、浏览器会话或私钥。凭据必须强制加密；加密密钥缺失、密文损坏或密钥版本未知时 fail-closed，禁止任何明文 fallback。现有 Feishu fsUSeal() 在 FEISHU_TOKEN_KEY 缺失时会回退明文，不得直接复用作 AI 凭据存储。

### 16.2 官方授权模式矩阵
分别适配并逐 Provider 记录官方支持状态：OAuth/授权 API、官方 API Key、官方 CLI/订阅认证、本地用户自托管 Runtime。网页订阅权益不自动授予第三方 API 权限；只有供应商明确支持且条款允许的 OAuth/CLI 路径才可使用对应订阅权益。不得抓取或复用网页 Cookie/会话令牌，不绕过登录、验证码、订阅或访问控制。每个适配器需有授权范围、计费主体、额度查询能力、过期/刷新/撤销机制、服务条款链接与故障语义。

### 16.3 多品牌 AI 团队协作
Orchestrator 可按任务角色分派不同 ProviderAccount 上的模型/Agent，例如规划、执行、审查；角色不绑定固定品牌。每次 handoff 保留 task/correlation/agent_run 关联、输入输出摘要、账户引用、模型标识、授权决策、预算消耗和结果证据。共享上下文按用户/项目/任务授权裁剪；不得把某一账户的私有会话历史自动泄露给另一 Provider 或 Agent。

### 16.4 本能力的独立验收边界
必须覆盖账户绑定/解绑、多个账户选择、OAuth/API Key/CLI/Runtime 各自能力边界、过期/撤销、额度不足、Provider 不可用、账户跨用户串用、无授权调用、降级路由和审计归因。此能力映射到 P0 身份/Trust、P1 Orchestrator、P2 Model/Runtime Gateway、P5 Trust、P6 Audit；它不改变任何既有验收分母。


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


## Provider / Runtime 多品牌接入扩展（2026-12-06）

Model Gateway 的扩展单位是 Provider API surface，而不是简单的品牌字符串。每个 surface 必须声明官方认证方式、账户/租户主体、credential 类型、endpoint/region、模型目录、能力协议、额度计费、refresh/revoke、条款限制和 runtime placement。Provider 的消费者 App、开发者 API、订阅计划 Key、Workload Identity 与本地 CLI/session 需要独立建模。

统一官方接入矩阵见 PR #721 的 `PROVIDER-AUTH-CAPABILITY-MATRIX.md`。当前十个 API-Key adapter entry 不等于十个模型所有者品牌或十个真实账户验收结果；Cerebras 是推理平台，且其新 adapter 尚待真实账户调用验收。下一批候选及授权边界按该矩阵管理；不得因 OpenAI-compatible 请求格式而跳过 Provider-specific adapter、条款核验或真实调用验收。

云端 AgentOS 可以编排用户授权的远程 API 调用和本地 Runtime task bridge，但 Local Runtime 专属令牌必须留在用户控制环境；Meta 聚合器授权、OpenAI SIWC Plan Usage 和其他供应商特殊条款均由服务端策略强制执行。


### Google model ingress boundary — 2026-12-06

Google's three relevant surfaces must remain separate:
- Gemini Developer API: user-owned AI Studio API Key; existing cloud ProviderAccount adapter.
- Gemini CLI Google-account login: authenticates to Gemini Code Assist (including eligible Google AI Pro/Ultra plans). Google's official Gemini CLI terms prohibit third-party tools/services from directly accessing the backend using CLI OAuth. 聚合体 must not collect or reuse these tokens.
- Vertex AI GenAI API: separate Google Cloud API. User ADC credentials stay in user-controlled Local Runtime; Cloud project/IAM/region/billing apply. A service account or workload identity is a distinct cloud principal, not the user's consumer Google AI subscription.

PR #721 code/test SHA `01ad177d764376d009bce61f8fe8329e9519a59a` adds pre-persistence denials for Gemini CLI OAuth and cloud-stored user ADC; PACC-G0-056/057 pass in Run [47576252627](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47576252627). This is a negative-guard acceptance only; it is not a real Google account or Vertex model-call integration.


### Cerebras Gateway capability boundary — 2026-12-06

Cerebras is the tenth API-Key adapter but an inference platform, not a model-owning brand. The official adapter uses owner-scoped encrypted API Key, Bearer auth, model discovery and chat completions with `max_completion_tokens`. Current Gateway exposes text chat only; native function calling, streaming and multimodal inputs remain unsupported in this adapter. Exact code/test SHA `d8113260b183fe43573f3938761bff5620e5b7d0`, Run [47577424628](https://github.com/tianxin1300/openmanus-gateway/actions/runs/47577424628): L1 915/915 PASS, L3 PASS, L2 NOT REQUIRED, L4 SKIPPED. No live Cerebras account/model call is claimed.


### Z.ai / GLM Developer API — next direct model-brand candidate (2026-12-06)

Z.ai's official Terms of Use (last updated 2026-04-14) and Additional Terms for API Services expressly permit developers to integrate the API into customer applications/downstream systems for End Users. This is a promising direct model-brand API route, separate from consumer Z.ai chat login and the GLM Coding Plan.

However, the API Terms require the application developer to establish End User agreements and provide user management, monitoring/warnings/emergency response, accurate model disclosures and content safeguards. API keys must remain secret and server-side; model outputs must not be used to train/optimize competing models; high-risk decision-making is prohibited. GLM Coding Plan keys/endpoints are separate from Standard API Keys and restricted to coding scenarios.

The official Standard API Quick Start documents `https://api.z.ai/api/paas/v4/chat/completions` with Bearer authentication. The published OpenAPI currently does not document a `GET /models` operation, while the existing ProviderAccount verifier expects model discovery. Therefore Z.ai remains disabled and unimplemented: the Additional API Terms also prohibit any use for decision-making activities, which may conflict with AgentOS planning, orchestration, tool selection and reviewer verdicts. Obtain written clarification covering those exact agentic uses before considering it for AI Team. Separately, design a transparent verification strategy because no official GET /models operation is published and a chat probe may incur charges. Full source and status are in PR #721's `PROVIDER-AUTH-CAPABILITY-MATRIX.md`.


### Z.ai AgentOS terms correction — 2026-12-06

The official Additional Terms for API Services include a broad prohibition on **any employment of Z.ai for decision-making activities**, in addition to the separately enumerated high-risk decision restrictions. This is a material fit issue for 聚合体: AgentOS may use a model to plan tasks, select tools, orchestrate executors, review outputs or recommend next actions. The terms do not define the phrase narrowly, and the general downstream-app integration grant does not clearly override this restriction.

**Architecture disposition:** Z.ai/GLM remains disabled and unimplemented in the shared ProviderAccount/Gateway and AI Team until Z.ai provides written clarification or express authorization covering these specific agentic uses. Do not treat the downstream integration grant alone as sufficient. Also retain the no-GET-/models gap: any future model verification probe may incur usage charges and must be clearly disclosed with explicit user confirmation.

Official source: https://chat.z.ai/legal-agreement/terms-of-service (Terms last updated 2026-04-14; Additional Terms for API Services, §1(f)(iv)); OpenAPI: https://docs.z.ai/openapi.json.


### Additional hosted BYOK terms findings — 2026-12-06

The PR #721 official capability matrix now records a terms review of four additional API providers:

- **Perplexity Sonar/Agent API:** its API Terms grant use inside Customer Applications for End Users, but the licence is non-sublicensable/non-transferable; Authorized User accounts cannot be made accessible to third parties and API keys are Perplexity Confidential Information. A hosted BYOK Gateway that stores and uses each end user's key needs written confirmation.
- **Together AI:** ToS updated 2026-05-19 prohibit using the Service to develop a competitive product and prohibit transferring/reselling/licensing the Service or offering it standalone; API keys are personal/non-transferable. A multi-provider AgentOS/Gateway needs express written permission.
- **Fireworks AI:** published terms limit use to personal/internal business purposes, make API keys personal/non-transferable and restrict service transfer/sublicensing/resale. Hosted multi-tenant BYOK requires applicable enterprise terms or written permission.
- **Moonshot/Kimi OpenPlatform:** terms positively grant API integration into Customer Applications and offering to End Users, but also prohibit potentially competitive applications and API-key transfer to/from/with third parties. Kimi API, Kimi Code and Kimi Membership are separate products; API region and key must match. Hosted BYOK custody/AgentOS use requires written clarification.

**Disposition:** these are documented API candidates, not enabled integrations. Do not infer permission for a third-party operated multi-tenant Gateway from OpenAI-compatible endpoints or API-key availability. The exact source URLs and clause details are in PR #721 `PROVIDER-AUTH-CAPABILITY-MATRIX.md`.


### Z.ai additional third-party-system restriction — 2026-12-06

A full read of Z.ai's official Terms (last updated 2026-04-14) shows an additional restriction: Additional API Terms §1(f)(x) prohibit access to or use of Z.ai services through unauthorized third-party software, plugins, add-ons or systems, while §1(a) allows integration into the developer's own applications/downstream systems. The terms do not clearly settle whether a third-party-operated hosted AgentOS/Gateway is an authorized integration. §1(f)(iv) also prohibits any employment for decision-making activities.

**Disposition:** keep Z.ai disabled until explicit written authorization covers the hosted third-party Gateway, each end user's own API key/account, and AgentOS planning, tool selection, orchestration and review. No Z.ai provider code, UI or model route is enabled.

Source: https://chat.z.ai/legal-agreement/terms-of-service (Terms last updated 2026-04-14; Additional API Terms §1(a), §1(f)(iv), §1(f)(x), §1(f)(xii)).


## 2026-12-06 — 架构节点与审计十项的统一核销索引

本文件定义八大能力模块和 P0–P7 依赖路线；跨模块历史成果、真实缺口、AG-01～AG-10 映射、Provider/Local Runtime PR 定位及最低验收标准统一见 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)。该台账不改变本文件的产品主线和阶段优先级，也不把审计项合并为架构阶段。安全/身份/任务/审计是 P0 前置契约并横切所有阶段；P2 Provider Gateway 与用户控制 Runtime 必须建立在可信账户和授权基础上，P1 跨品牌协作只能消费已授权的模型/Agent/Runtime。

## 2026-12-06 — Global, local-first, BYOA architecture constraints (authoritative)

[GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md) owns global product decisions, including local-first execution, dual BYOA modes, identity, localization and the payment/Credits rollout. This document owns only the eight capability-module boundaries. Do not copy vendor priority or payment activation rules here.

The Billing & Entitlements capability implements the single two-phase decision in GLOBAL-PRODUCT-ARCHITECTURE.md §4: Phase 1 is Paddle USD card subscriptions only, with no Credits, top-ups, Alipay, or automatic recharge. Phase 2 adds Coinbase Payments USDT/USDC one-time top-ups targeted 2–3 weeks after first launch (subject to provider account, network, jurisdiction, and end-to-end acceptance), then the OpenRouter-style USD Credits ledger targeted 2–3 months after listing ($10 = 1,000 Credits) for Pro/plugins/templates, with Paddle Alipay one-time top-ups alongside Credits subject to approval and CNY/location rules. Both phases use the same user ID. No saved methods or automatic recharge are in scope. Credits never pay BYOA model-provider usage. These are target decisions, not implementation or acceptance evidence.

Existing acceptance denominators remain unchanged.

## 2026-12-06 — Three-layer platform mapping to the existing core modules

The Universal Agent Engine, Scenario Agents and Agent Developer Ecosystem are product-layer views of the existing architecture, not additional modules or a new roadmap.

- **Universal Agent Engine / Total Agent (one product):** the integrated Agent system comprising AgentOS cognition, the Total Agent's root orchestration, Model & Runtime Gateway, Tool Hub, Workflow Engine, Trust & Governance, and Knowledge & Observability. The Total Agent is the single root Agent and master gate that coordinates all Scenario Agents; it cannot bypass identity, grant, scope, task binding, approval or audit.
- **Scenario Agents:** versioned first-party or third-party packages running on the existing engine. Their manifests declare purpose, schemas, capability requirements, requested scopes, risk, approvals, workflow composition, compatibility and evaluation evidence. They do not own provider credentials or self-authorize.
- **Agent Developer Ecosystem:** P7 standards, SDK/authoring, validation, publisher provenance/signing, Registry/discovery, publication and distribution; later marketplace surfaces depend on independent interoperability and accepted P0–P6 governance.

P0–P6 remain the execution and governance foundation; P7 is the open ecosystem layer. Scenario Agents are P1 workloads, and P5 governs their trust and permissions. Tool Hub is P3 tool supply/governance, not an Agent marketplace. This clarification does not add P8 or alter existing acceptance denominators.

Commercial package entitlements must reuse Billing & Entitlements and remain separate from BYOA model-provider usage. Do not assume Paddle's subscription billing decision includes third-party seller onboarding or split payouts; those require a separate capability and jurisdiction gate. See ARCHITECTURE-VERIFIED-GAP-REGISTER.md §12 for the authoritative detailed crosswalk.
## P7 developer supply chain: GitHub source to governed Agent distribution (2026-12-07)

P7 includes an upstream developer supply chain, not merely a catalogue. GitHub is the preferred first source integration for repository-based Agent development, while the platform must remain source-provider-neutral over time.

The canonical flow is:

`authorized source link → pinned commit/release import → isolated build/validation → dependency/license/security review → capability/permission review → immutable artifact + signed provenance → Registry publication → explicit user install/grants → governed runtime → update/revoke/takedown`

Responsibilities are deliberately split:
- GitHub provides source collaboration, review history, releases and CI evidence.
- P7 provides Agent Manifest/Capability versioning, SDK/authoring, import contracts, package validation, provenance, signatures, Registry/discovery and distribution.
- P0/P5 provide identity, provider-account/API-key grants, tenant/project/task/resource scope, approvals, default-deny and runtime enforcement.
- P4 provides durable package validation/install/update/revocation workflows.
- P6 provides source-to-artifact-to-run traceability, evidence retention, evaluation and operational visibility.
- Billing & Entitlements may later support paid Agent packages, but creator onboarding, split payouts, refunds, tax, disputes and accounting require separate acceptance. The Paddle first-launch subscription direction is not evidence of marketplace payout support.

GitHub Marketplace and the Agent Store are distinct: the former lists GitHub Apps/Actions under GitHub policy; the latter distributes portable Scenario Agents that run under 聚合体 governance. Neither listing nor CI success substitutes for package security review. Do not execute repository code during import or expose user/provider secrets to build jobs. A Manifest requests capabilities; it never grants them.

The detailed lifecycle and acceptance criteria are maintained only in [ARCHITECTURE-VERIFIED-GAP-REGISTER.md §12.8–§12.12](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md). This mapping does not assert implementation or acceptance and does not add P8.


---
