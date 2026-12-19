# 聚合体 Agent Infrastructure：历史技术演进记录

> **Superseded historical reference (2026-12-07):** This document is not an active product strategy or roadmap. Its former five-stage sequence and statements that defer Agent Store/marketplace are historical only. The sole current priority sequence is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); product decisions and the three product layers are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md); the eight capability-module boundaries are owned by [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md). Preserve this file only as dated historical technical context.

- 版本：2026-12-03
- 状态：已被 2026-12-06 用户确认的 Total Agent / P0–P7 最终架构取代；仅保留历史参考，不作为当前规划或实现/验收声明
- 仓库：tianxin1300/openmanus-gateway

## Historical snapshot: 2026-12-03 positioning and five-stage priority (superseded)

**本文件不是当前主产品路线图。** 当前主产品是聚合体 AI Team，目标是让用户连接自己已有或获授权使用的多个 AI，并让它们完成真实团队协作。Agent Infrastructure 是从真实 AI Team 协作需求中沉淀的长期技术底座，包含 Manifest、Capability、互操作协议、Registry、Scheduler 与开放 Network。

本文件后续五阶段设计仅保留为历史技术演进素材，不再作为当前执行顺序或验收依据；所有当前工作必须服从 [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md) 的 P0–P7。

## 2. 终局愿景与近期边界

长期愿景是开放 Agent Network：任何开发者可以创建 Agent；在明确授权后，Agent 能发现并调用其他 Agent；不同模型、平台和 Runtime 的 Agent 可以组成团队；聚合体提供身份、协议、能力发现、调度、权限、任务状态、审计和交付验证。

近期不以 Marketplace、Agent Store、商业化或 10,000 Agent 压测为目标。10,000 注册身份、活跃 Agent 和同时执行任务是不同容量指标，不能混为一谈。平台不强制第三方使用聚合体模型，也不强制第三方 Agent 运行在聚合体自有服务器。

## 3. 五阶段建设路线

### 阶段 1：Agent 标准（近期首要战略工作）

定义版本化 Agent Manifest 与 Capability Schema，至少描述稳定 Agent ID、Owner/Publisher、版本与生命周期状态；能力标识、能力版本、输入/输出 Schema；认证方式、调用权限、数据范围与副作用声明；支持的协议版本、Runtime 类型、调用端点或连接方式；超时、并发、幂等、取消和错误语义。

**验收：** 两个独立实现的 Agent 能发布并解析 Manifest；Schema 校验能识别缺失字段、未知版本、能力不匹配和权限声明不完整。此阶段不要求 Marketplace，也不要求大规模调度。

### 阶段 2：Agent Registry（注册与发现，不是商店）

提供注册、更新、版本管理、注销/停用、能力查询和访问控制。先支持个人、组织和私有空间；公开发现必须有明确发布与授权边界。

**验收：** 第三方开发者可注册自己的 Agent；另一个独立项目可按能力和版本查询，并在授权前不能调用私有 Agent。

### 阶段 3：Agent-to-Agent（真实任务交接）

定义请求、响应、任务 ID、状态、结果、错误、超时、取消、幂等键、交接上下文和审计记录。调用方必须明确传递任务目标、所需能力、权限范围和验收条件。

**验收：** Research Agent 与 Code Agent 至少来自不同实现或 Runtime，通过协议完成一次真实任务交接；结果结构化、可追踪，权限拒绝和超时路径均有测试。聚合体自有 Agent 互调不能单独作为互操作通过证据。

### 阶段 4：Agent Scheduler（调度与协作）

在 Manifest、Registry 和 A2A 生命周期稳定后，再实现能力匹配、依赖规划、队列、并发控制、资源分配、有限重试、检查点、取消、失败恢复、成本计量和死信处理。

**验收：** Architect → Coder → Tester 等至少三个角色 Agent 完成一个真实项目任务；每次分配、交接、失败、恢复和验收均可审计。不得广播任务给所有 Agent，也不得无限重试。

### 阶段 5：Agent Network 生态（长期）

当协议已有独立使用者、Registry 有真实 Agent、A2A 有真实工作流后，再评估 Agent 发布目录、评价与信誉、组织协作、跨平台联邦、商业化和 Marketplace。

**验收：** 外部开发者能独立创建、发布、升级 Agent；不同组织在明确授权下跨平台完成真实任务。Marketplace 的上线必须由真实供需和使用数据支持，而不是先上架空目录。

## 4. ACP：协议工作方向

ACP = Agent Collaboration Protocol（聚合体 Agent 协作协议），目前仅是项目内部的暂定名称，不代表已经发布或被行业采用的标准。

协议研究范围：Identity（Agent 身份、发布者与认证）；Manifest（版本化声明与兼容策略）；Capability（能力命名、版本、输入输出 Schema 和可验证约束）；Invocation（请求、响应、任务 ID、幂等和结果引用）；Lifecycle（接受、运行、等待、交接、完成、失败、取消与恢复）；Trust（最小权限、委托授权、租户隔离、审计、撤销与信任声明）。

**先做协议调研与互操作矩阵，再冻结 ACP v0。** 评估 MCP、A2A 及相关开放规范的适用范围、成熟度和互补关系；优先复用已有协议，不为命名而重造轮子。ACP 的潜在差异化应聚焦跨 Agent 身份、能力、授权、任务生命周期和信任治理的端到端组合。

## 5. 与现有项目的关系

| 现有积累 | 在新架构中的角色 | 边界 |
|---|---|---|
| Gateway | Agent 接入与协议入口 | 不等于 Registry |
| Router | 模型、Agent 与 Runtime 路由基础 | 不自动代表具备跨 Agent 调度 |
| Worker Runtime | 受控执行基础设施 | 外部 Runtime 仍需适配接入 |
| AgentOS | 单个 Agent 的认知内核 | Network 不要求所有 Agent 使用它 |
| Memory | Agent 上下文与长期记忆能力 | 不是协议护城河的唯一来源 |
| Workbench 14 项 | 开发、管理、验证与交付工作台 | 独立验收，不并入 Network 五阶段 |
| GitHub 集成 | 项目版本、任务与协作基础 | 不是对 GitHub 功能的全面复制 |
| Cron Issue Agent | 内部自动化执行客户端 | 不等于公共 Agent 市场或调度网络 |

## 6. 核心架构原则

- 逻辑 Agent 身份与运行实例分离；同一身份可有多个受控实例。
- 控制平面与执行平面分离；任务状态持久化，执行资源按需启动和释放。
- 默认拒绝、最小权限、显式委托、租户隔离和可审计。
- 超时、有限重试、幂等、取消、死信与恢复必须是协议和运行时的一等能力。
- 不为每个 Agent 创建独立云资源命名空间；共享资源需分片、配额和隔离设计。
- 不把注册量等同并发量；先测量任务模型、队列深度、执行时长、模型成本和失败率。
- 不强制模型或 Runtime 绑定；提供适配器与兼容层。
- 任何新能力先检查 main、历史 PR、已有测试和验收证据，再补最小缺口。

## 7. 当前仓库执行顺序

### P0：先收尾既有工作，不跳级

- AgentOS 当前五层认知内核继续按既有验收矩阵推进。
- PR #385 代码验收 head 为 5cd0a98475256ce9eac620f7fb415af3f8c57ac5，其完整 test-project Run 46996760865 已通过 818/818 Node tests、Build、四设备 Playwright、GitHub lifecycle、Workbench merge transaction 与 22 个输出文件 secret-canary 扫描；Pages Preview HTTP 200。
- PR #385 文档 head a3076e351049111d1a5bb44c6fc253dfab7c4fae 的 test-project Run 46999065895 已成功。
- 独立本地 Workerd Runtime Run 46998530838 为 cancelled，必须重新执行并取得成功证据；不能把取消写成通过。
- 远程 Worker Preview 曾因 Cloudflare Workers Free 每账户 Durable Object namespace 100 个上限报错 10067；这是平台配额阻塞，不是 JS 编译错误。不要重复创建远程 namespace 或误报为 Worker Runtime 已验收。
- 上述证据来自 PR #385 的独立分支，不代表该 PR 已合并或生产已部署；合并状态需重新实时核对。

### P1：完成 Agent 标准研究

- 检查仓库已有 Agent、Dify adapter、MCP、工具 schema、身份和权限实现，列出现有能力与缺口。
- 调研现有开放协议和 Schema 约定，形成兼容性矩阵。
- 起草 Manifest / Capability Schema 草案和契约测试，不先开发 Marketplace。

### P2：最小 Registry 与跨实现 A2A

- 在标准稳定后实现最小注册/查询 API。
- 用一个聚合体 Agent 和一个独立第三方 Runtime Agent 做端到端调用。
- 只有真实跨实现调用成功后，才进入 Scheduler。

## 8. 统一验收与交付纪律

每一项固定执行：历史验收记录 → main 实现 → 相关 PR/分支差异 → 真实缺口 → 最小修改 → 自动化测试 → 独立预览/运行证据 → 合并 → main 验证 → 更新权威交接。已通过事项不重复造轮子，不长期堆积可合并成果。Draft 或关闭状态不自动代表功能无价值，但也不能跳过逐文件差异与验证。

规划状态、代码实现状态、测试状态、真实运行状态、合并状态和生产部署状态必须分别记录。未执行、取消、跳过、外部配额阻塞均不得记为通过。

## 9. 成功标准

近期成功不是注册了多少 Agent，而是：两个来源不同、实现不同、模型或 Runtime 不同的 Agent，能在明确授权下，通过公开、版本化、可测试的协议，安全完成真实任务交接，并留下可审计的生命周期与结果证据。

长期再以真实第三方开发者、跨组织工作流、Agent 信誉、调度效率、成本和规模化指标衡量 Agent Network。


## 2026-12-03 优先级纠偏

本段是 2026-12-03 历史快照，已由 GLOBAL-PRODUCT-ARCHITECTURE.md 2026-12-06 的最终产品定义取代：Total Agent 是唯一总 Agent 产品主闸；AgentOS 是单 Agent 认知内核；八大模块是技术能力；P0–P7 是唯一建设顺序。原五阶段仅作为历史基础设施演进记录，不构成当前优先级。请以 [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md) 和 [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md) 为准.


---

## 2026-12-03 — 聚合体核心能力架构统一索引

本文件涉及的产品/技术/验收内容统一服从 [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md) 的八大模块与分阶段路线：Total Agent Orchestration、AgentOS、Tool Hub、Workbench、Model & Runtime Gateway、Workflow Engine、Trust & Governance、Knowledge & Observability。AI Team Orchestrator 是当前产品主线；Agent Infrastructure 是由真实协作需求驱动的长期底层演进方向。

**状态纪律：** 核心架构属于目标规划，不代表相关功能已经实现或验收；各模块现状必须以 main 代码、测试、真实运行和 SHA/Actions 证据核实。安全治理从 P0 起横切所有模块。优先查历史验收、main 与现有 PR/分支，再补真实缺口；通过的改动及时合并，不重复造轮子，不改变 Workbench 14 项及既有硬约束分母。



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
