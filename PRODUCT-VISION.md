# 聚合体产品定位与能力蓝图

> **Architecture authority (2026-12-07):** This file is a product overview and historical decision record, not a second roadmap or implementation ledger. Current global product decisions are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md); module boundaries by [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md); the only priority sequence by [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); architecture-to-code mapping by [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md); and implementation/acceptance evidence by [ACCEPTANCE.md](./ACCEPTANCE.md). Earlier dated sections are historical unless explicitly reaffirmed by the latest decision records.

## Operational references

GitHub Connector / controlled Relay / Actions procedures are maintained in [DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md](./DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md). Cloudflare credential scope and workflow authorization are maintained in [CLOUDFLARE-ACTIONS-AUTHORIZATION.md](./CLOUDFLARE-ACTIONS-AUTHORIZATION.md). These operational references do not define product architecture.


> 本文定义 OpenManus Gateway 的产品定位、目标使用流程、适用项目范围和能力边界。它描述产品方向，不替代 `ACCEPTANCE.md` 中的代码级验收证据。凡标注“已有基础”“进行中”或“待验收”的能力，都必须以当前代码、自动化测试和真实预览/部署结果为准，不得仅凭规划文字认定完成。

## 1. 产品定位

**聚合体是一个 AI 驱动的多项目开发、管理、验证与交付工作台。**

它由 OpenManus Gateway、主页聊天与代码模式、开发台、GitHub，以及 Cloudflare Pages/Worker 等现有链路组成。目标不是把 AI 聊天和编辑器简单放在同一页面，而是把自然语言需求、项目理解、代码修改、人工审核、版本管理、自动化验证、独立预览和交付串成一条可追踪、可控制的工程流程。

产品体验以手机和平板为优先，同时支持桌面使用。用户通过统一入口管理多个 GitHub 项目；AI 在隔离的开发分支中完成工作，用户审核变更并决定是否推送、合并和发布。未经审核的修改不应直接污染正式主线。

## 2. 核心产品原则

1. **项目隔离**：以项目和临时分支作为开发边界，避免不同项目或任务互相污染。
2. **人工掌控**：AI 可以分析、修改和验证；推送、合并、发布等关键动作必须遵守明确的授权与审核边界。
3. **逐文件可审**：用户能够查看文件变更和差异，并对文件接受或拒绝；拒绝操作不能被静默绕过。
4. **全程可追踪**：任务 ID、分支、提交、运行记录、测试结果、预览和部署状态应能关联查询。
5. **失败可恢复**：失败要定位到具体步骤和日志；支持安全重试、丢弃和回滚，不以重复执行掩盖问题。
6. **先复用再补齐**：修改前先检查仓库已有实现和所有 PR/分支素材，去重后只补缺失能力，不重复造轮子。
7. **证据优先**：文档、按钮或工作流存在不代表能力已通过验收；必须由对应测试和真实运行证据支持。
8. **移动端优先**：文件树、差异、日志、状态、预览和关键操作应适配 iPhone/iPad 的视口与软键盘。

## 3. 产品能力分层

### 第一层：AI 工作入口

用户通过自然语言提出目标，AI 负责理解需求、读取项目上下文、拆解任务并执行开发工作。

目标能力：
- 主页 AI 对话与代码模式。
- 项目选择、任务创建和任务状态反馈。
- 读取项目结构、关键文件和现有实现，形成可靠的项目上下文。
- 将需求转化为可执行、可追踪的开发任务。

### 第二层：项目工程系统

AI 在受控的项目工作区中修改代码，用户掌握变更审核和版本边界。

目标能力：
- 多 GitHub 仓库/项目管理。
- 独立临时分支和分支生命周期管理。
- 文件树、文件搜索、代码编辑。
- 文件级差异查看、逐文件接受/拒绝和冲突处理。
- 提交历史、分支推送、合并、丢弃、重试和回滚。
- 任务 ID 与项目、分支、提交、运行记录之间的身份关联。

### 第三层：自动化验证与交付系统

将经过审核的代码转化为可运行、可访问、可交付的产品。

目标能力：
- GitHub Actions 自动测试、构建和结果归档。
- Pages / Worker 的独立预览与部署状态跟踪。
- 测试失败时展示具体 job、step、错误和日志。
- 验证通过后按授权执行推送、合并和部署。
- 通过 HTTP 探测及实际页面/接口检查确认线上健康。
- 保留运行记录，支持故障定位和安全恢复。

## 4. 典型端到端使用流程

以开发一个新的 SaaS 客户管理系统为例：

1. **提出需求**：用户在主页告诉 AI：“我要做一个客户管理系统。”
2. **选择项目**：工作台选择目标 GitHub 仓库；若是新项目，则先建立仓库/项目关联。
3. **隔离任务**：为本次任务创建或选择独立临时分支，并建立可追踪的任务身份。
4. **AI 开发**：AI 检查项目结构和现有代码，再修改前端、后端、配置及测试。
5. **审核改动**：用户在手机/平板上查看文件列表和差异，逐文件接受或拒绝。
6. **独立预览**：在目标分支对应的预览环境检查真实运行效果。
7. **自动验证**：运行相关测试和构建；失败时定位日志、修复后重新验证。
8. **版本管理**：查看提交 SHA、修改内容和任务记录；必要时丢弃或回滚。
9. **授权交付**：用户确认后推送并合并到正式分支。
10. **部署与健康检查**：Actions 执行部署；检查 Pages/Worker 的实际响应和线上健康状态。

**关键边界：** 未经审核的修改停留在隔离开发边界内；合并主线不自动代表已授权生产部署；工作流显示成功也不能替代真实预览和线上健康检查。

## 5. 可管理的项目类型

只要项目能够由 GitHub 仓库管理，并且具有或能够配置相应的构建、测试和部署流程，就可以评估纳入工作台。

| 项目类型 | 可承担的开发与交付工作 |
| --- | --- |
| 网站 / Web 应用 | 前后端开发、测试、预览与部署 |
| SaaS 产品 | 功能开发、版本迭代、发布与回滚 |
| API / Worker | 接口开发、自动化测试和运行时部署 |
| AI 应用 | 前端、模型 API 接入、工具调用和业务逻辑开发 |
| 管理后台 | 页面、权限、数据管理功能开发 |
| 自动化工具 | 脚本、工作流、接口和任务管理 |
| 量化工具 | 指标、回测和数据分析系统开发 |
| 音视频工具 | 音视频处理、上传和任务调度系统开发 |

这并不意味着所有语言、框架和项目都能无配置自动部署。每个项目仍需要适配其运行环境、构建命令、测试方式、密钥和部署目标。

## 6. 当前能力状态与产品目标

以下是产品层面的状态分类，不是对当前代码的无条件验收结论。具体通过情况以 `ACCEPTANCE.md` 的最新测试记录为准。

| 能力 | 产品状态 | 验收要求 |
| --- | --- | --- |
| AI 聊天与主页代码模式 | 已有基础 | 验证需求入口、代码模式和任务上下文链路 |
| GitHub 项目接入与管理 | 已有基础 | 验证仓库授权、项目选择和访问边界 |
| Pages / Worker 自动化链路 | 已有基础，需逐项验收 | 验证构建、部署、状态回传和 HTTP 健康检查 |
| 历史任务状态与日志 | 已有基础 | 验证任务身份、持久化、隔离查询和日志关联 |
| 临时分支完整生命周期 | 进行中 / 待完整验收 | 验证创建、切换、推送、合并、丢弃和失败恢复 |
| 历史版本、回滚与重试 | 进行中 / 待完整验收 | 验证真实提交历史、回滚前置条件和安全重试 |
| 文件树与逐文件审核 | 进行中 / 待完整验收 | 验证差异准确性、接受/拒绝和状态持久化 |
| 每分支独立预览 | 已有工作流基础，实际部署待验收 | 验证预览确实来自目标分支且内容与提交一致 |
| 可视化三方冲突合并 | 尚未完成 | 需要真实冲突场景、冲突展示和解决后验证 |
| 通用云端 Shell | 尚不能认定具备 | 必须证明命令在受控执行环境中真实运行；仅回显输入不算 Shell |
| 任意语言/框架自动部署 | 不保证 | 必须按项目配置构建、测试、运行时和部署适配 |

### 明确不能混淆的事项

- 页面上有终端输入框，不代表存在真正可执行的 Shell。
- 输入命令后只回显文本，不算命令执行。
- 有预览按钮，不代表预览服务真实启动或来自正确分支。
- Actions 绿灯不代表被跳过的 E2E、设备验收或真实部署也通过。
- 有回滚按钮，不代表存在可回滚历史或回滚 API 已在真实环境验证。
- 有任务状态文案，不代表状态、任务 ID 和运行记录已经可靠持久化关联。
- 支持 GitHub 仓库，不代表任意项目无需适配即可部署。

## 7. 验收与交付门槛

每项能力必须建立“实现—测试—真实运行—记录”的证据链：

1. **代码证据**：确认功能在目标分支/主线中真实存在，并检查权限、隔离和失败处理。
2. **自动化测试**：运行对应 Node.js、集成或 Playwright 测试；失败、跳过和未执行必须分别记录。
3. **真实预览**：确认预览部署使用目标分支的代码，并检查关键页面和接口。
4. **设备验收**：至少覆盖目标移动端视口、软键盘、编辑器换行、文件审核和日志可读性。
5. **交付验证**：检查提交 SHA、Actions 运行、部署状态及 HTTP 健康探测。
6. **恢复验证**：对丢弃、重试、回滚和冲突解决等高风险动作验证成功与失败路径。
7. **文档同步**：将结论、证据、未完成项和后续动作更新到 `ACCEPTANCE.md` 及项目交接记录。

不得用规划文档代替测试，不得把 skipped 写成 passed，也不得把生产部署视为测试的默认副作用。

## 8. PR 与分支素材整合规则

所有 PR 和开发分支都是项目功能素材来源，包括 Draft、关闭和曾冻结的 PR。PR 的状态只描述 GitHub 协作流程，不代表其中功能没有价值，也不构成排除其功能素材的理由。

整合时必须：
- 对照当前 main 与 PR head，检查文件差异、提交差异、依赖关系和测试覆盖。
- 先识别 main 已有的实现并去重，避免重复合并和重复造轮子。
- 对 main 缺失且有价值的独有功能，提取必要代码、测试和文档，整合到合适的目标分支。
- 不因 Draft、关闭或冻结而跳过审计；也不未经核验就整包覆盖历史代码。
- 对每项提取的功能运行对应测试，检查与现有架构的兼容性，并记录整合来源。
- 原 PR 是否重开、合并或保持原状态，与其功能是否被提取整合是两个独立决策。

## 9. 最终产品价值

聚合体的核心价值，是让用户从一个统一入口管理多个项目，并把 AI 开发能力与真实工程交付流程连接起来：从一句自然语言需求开始，经过项目理解、隔离开发、逐文件审核、测试、预览、版本控制，最终到经过授权的合并和部署。

它的目标是成为用户自己的轻量 AI 开发平台和项目控制中心，而不是一个只堆叠聊天、编辑器和按钮的网页。产品成熟度最终取决于端到端流程是否可靠、可审计、可恢复，并且在手机和平板上真正可用。

---

## 相关项目记录

- 自动化验收与逐项测试证据：[`ACCEPTANCE.md`](./ACCEPTANCE.md)
- 项目当前进度与交接：[`PROJECT-HANDOFF-2026-11-30.md`](./PROJECT-HANDOFF-2026-11-30.md)
- 长期协作规则与项目记忆：[`PROJECT-MEMORY.md`](./PROJECT-MEMORY.md)


## 仓库统一工作规则（当前有效）

所有功能项固定按以下顺序执行，禁止重复造轮子、重复验收或长期停留在已通过事项：
1. 检查历史验收记录：先查 `ACCEPTANCE.md`、交接文档、历史 PR/Actions 结果，提取已有实现、测试证据、失败原因和未完成边界。
2. 检查 main 实现：确认主支已有代码、入口、测试和文档，避免重复实现。
3. 检查所有相关 PR/分支：比较文件差异与提交关系，识别可复用实现、重复实现、冲突和仍有效的任务级限制；不重复整合同一改动。
4. 只补真实缺口：仅对证据证明缺失或不符合验收条件的部分做最小修改，不为了“推进”而增加重复功能。
5. 测试通过后及时整合：在目标 PR 最新 head 上完成适用的测试、构建、预览和端到端验收；失败则读日志、修复后复验。验收通过的独有成果应及时纳入指定工作主线，不因历史 Draft/冻结标签而搁置；合并 main 按当轮用户指令与仓库门禁执行，生产部署另行授权。
6. 更新交接文档：合并后核对 main 的合并提交和状态，将完成清单、证据链接、未完成项及下一项同步到权威文档。

**记录原则：** `ACCEPTANCE.md` 是逐项完成状态与验收证据的唯一权威清单；其他 Markdown 保留本规则，并链接/引用权威清单，不另造互相冲突的进度表。历史记录不删除，但必须用最新带 SHA 的验收记录明确覆盖旧的“待验收/未合并”状态。Draft/冻结状态不排除 PR 内容参与查重和成果回收，也不自动改变 PR 状态；应按最新 base/head 逐项核对，已覆盖内容去重，独有且验证通过的成果及时整合。

---



---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and the P0–P7 roadmap)

聚合体长期定位调整为 **Agent 世界的 Git + GitHub Protocol Layer**：让不同开发者、模型和 Runtime 的 Agent 能被描述、发现、授权、调用、协作与验证。执行原则是 **短期做标准、中期做协作、长期形成开放 Agent Network**，而不是先建 Agent 商店。

Historical five-stage reference (2026-12-03; superseded): the following sequence is retained only as a dated technical discussion. It is not an active product strategy, priority sequence or acceptance plan. The only current priority sequence is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); product decisions are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md):
1. Agent Manifest 与 Capability Schema：统一身份、版本、能力、权限、输入输出和 Runtime 描述。
2. Agent Registry：先做注册、版本与能力发现，不做 Marketplace。
3. Agent-to-Agent：打通跨实现身份识别、授权、任务调用、生命周期、交接和结构化结果。
4. Agent Scheduler：在真实 A2A 交接成立后再做依赖规划、资源分配、并发与恢复。
5. Agent Network 生态：最后再评估发布市场、信誉、跨组织和商业化。

**ACP（Agent Collaboration Protocol）暂定为聚合体协作协议工作名称，不视为已发布标准。** 先调研并兼容现有协议与数据模型，再决定哪些跨 Agent 身份、能力、授权、任务生命周期和信任治理缺口值得由 ACP 定义；不得仅定义消息 JSON 就宣称互操作完成。

验收必须包含至少两个独立实现、不同模型或不同 Runtime 的 Agent，通过公开协议完成授权后的真实任务交接。聚合体内部两个自有 Agent 互调只能算内部集成测试。Marketplace、10,000 注册 Agent 和高并发规模化均为长期目标，不是当前阶段的功能承诺。

产品定位调整为 Agent 世界的 Git + GitHub Protocol Layer：先标准、再协作、后网络生态。Marketplace、Agent Store、商业化和 10,000 Agent 规模目标暂属长期选项，不是当前交付目标。


---

## Historical snapshot (2026-12-03; superseded by the 2026-12-06 Total Agent decision): prior AI Team / Agent Infrastructure framing

> This dated text is retained as historical context only. Current product terminology and layers are owned by GLOBAL-PRODUCT-ARCHITECTURE.md; Total Agent is the single product master gate.

## Historical snapshot (2026-12-03; prior AI Team / Agent Infrastructure framing superseded)

本节明确覆盖本文件此前追加的“Agent Infrastructure 是产品主线/近期首要战略工作”表述；此前内容保留为历史讨论记录，不再作为当前执行优先级。

**聚合体当前主产品是 Total Agent orchestration：让用户合法连接自己拥有或获授权使用的多个 AI、Agent 与 Runtime，并让它们围绕同一任务完成规划、分工、上下文交接、协作、互审、验证和交付。** 不是先建设通用 Agent Registry、开放网络或 Marketplace。

主次关系：AI Team 是面向用户的价值与产品主线；AgentOS 是单个 Agent 的认知内核；Gateway/Router/Runtime 是接入与执行底座；Workbench 14 项是首个真实执行场景并独立验收；Agent Manifest、Capability、ACP/A2A 互操作、Registry、Scheduler 与 Agent Network 从真实协作需求中逐步沉淀，属于长期基础设施路线。

**Historical roadmap snapshot (2026-12-03; superseded):** the P0–P5 sequence in this paragraph is retained only as a historical record. The current and only roadmap is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); P7 includes third-party Agent publishing and the Agent Store final vision.

连接边界：网页订阅（如 Plus/Pro）不自动等于第三方 API 权限。必须区分官方 OAuth、官方 API、CLI 订阅认证和本地 Runtime；逐供应商验证支持方式、计费、权限与条款。不得把浏览器 Cookie、网页会话或密码当通用 API。

产品愿景以用户可感知的团队协作为首要价值；“Agent 世界的 Git + GitHub Protocol Layer”降为长期技术愿景。

Historical note: the 2026-12-03 wording above predates the confirmed Total Agent product layers and final P0–P7 vision. Current product decisions belong to GLOBAL-PRODUCT-ARCHITECTURE.md; only P0–P7 sequencing belongs to AI-TEAM-ROADMAP.md. Do not use this snapshot to defer Agent Store from the final vision or to redefine the current product. Historical implementation and acceptance evidence remains unchanged.


## 2026-12-03 产品补充：AI Team 配套 Tool Hub

AI Team 增加 **Tool Hub（开源工具中心）** 作为工具发现、下载、安装、连接、授权和生命周期管理入口。AI Team 负责任务规划与 Agent 协作，Tool Hub 负责工具供给和权限治理；AgentOS 仍是单体 Agent 认知内核，Workbench 仍承担工程执行与交付。

Tool Hub 首期先盘点仓库现有 MCP、Connector、工具注册、权限和 Runtime 能力，禁止重复造轮子。目录必须展示上游来源、许可证、版本、兼容性、依赖和权限；下载不得暗中执行，安装不得自动授权，连接成功不得默认开放给所有 Agent。高风险文件、Shell、网络、云服务及外部副作用权限遵循最小权限与人工审批。详细阶段与验收门槛以 [TOOL-HUB-ROADMAP.md](./TOOL-HUB-ROADMAP.md) 为准。

本次仅同步产品规划，不代表 Tool Hub UI、目录服务、安装器或工具沙箱已实现。


---

## Historical module index (2026-12-03; terminology superseded)

> The module list below is a dated snapshot. Current module names are owned by CORE-CAPABILITY-ARCHITECTURE.md; Total Agent is the product master gate and AgentOS is single-Agent cognition.

## 2026-12-03 — 聚合体核心能力架构统一索引

本文件涉及的产品/技术/验收内容统一服从 [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md) 的八大模块与分阶段路线：Total Agent orchestration、AgentOS、Tool Hub、Workbench、Model & Runtime Gateway、Workflow Engine、Trust & Governance、Knowledge & Observability。Total Agent orchestration 是当前产品主线；Agent Infrastructure 是由真实协作需求驱动的长期底层演进方向。

**状态纪律：** 核心架构属于目标规划，不代表相关功能已经实现或验收；各模块现状必须以 main 代码、测试、真实运行和 SHA/Actions 证据核实。安全治理从 P0 起横切所有模块。优先查历史验收、main 与现有 PR/分支，再补真实缺口；通过的改动及时合并，不重复造轮子，不改变 Workbench 14 项及既有硬约束分母。


---

## 2026-12-03 — 统一审计与治理产品能力

聚合体的 Trust & Governance 与 Knowledge & Observability 通过统一的 **AGENTOS-AUDIT-GOVERNANCE** 架构形成横向审计能力，详细蓝图见 [AGENTOS-AUDIT-GOVERNANCE.md](./AGENTOS-AUDIT-GOVERNANCE.md)。

审计必须形成身份、授权、任务决策、模型/工具/Runtime 调用、人工审批、执行结果和交付证据的责任链；不是只保存普通日志。十个审计模块与十二个质量审计领域共享 Audit Core，不创建重复 Agent、重复工具注册表或重复工作流。

本架构是长期规划，不代表统一审计功能已实现。现有 Workbench 十项硬约束、Workbench 14 项和 AgentOS UCK 保持独立验收分母；具体实现状态只以代码、专属测试、完整 SHA、Actions 和真实运行证据为准。

## 统一 Agent 执行与审计协议

聚合体的所有工作入口和代码执行 Agent 将逐步接入 **UEAP（Unified Agent Execution & Audit Protocol，聚合体统一 Agent 执行与审计协议）**。产品目标是让用户在一次任务中跨入口、跨分支组织 Agent 协作，而不是每个 Agent 各自理解任务、各自维护状态、重复读取上下文或独立宣称完成。

UEAP 统一任务信封、Actor、task/correlation/parent/run ID、授权上下文、计划、任务交接、状态迁移、取消/恢复和证据引用。共同执行节奏为：接收目标 → 绑定项目/上下文/权限 → 规划 → 授权 → 分配 → 执行/交接 → 独立验证 → 审批 → 交付或明确失败状态。

必须区分：Audit Event Core 负责记录事实；UEAP 负责定义 Agent 共同执行契约；Total Agent orchestration 负责真正调度、分工、并发、交接、预算、恢复和停止。审计日志本身不会自动指挥 Agent，统一 Prompt 也不能替代服务端权限与状态机。

首个工程试点是 Workbench 代码 Agent：把用户对话任务、项目/分支、Manifest、代码与模型/工具调用、测试、Preview、PR、审批、合并和部署证据关联到同一 correlation_id。先复用现有 task history、task lineage、checkpoint、Verification Result、Delivery Evidence 和门禁；未接入入口明确标记 LEGACY_UNBRIDGED。此为渐进接入目标，不代表当前所有 Agent 已统一。

协议设计与架构同步不等于代码实现完成；只有当前 SHA 的适用测试、真实运行、审批与证据链通过并合并后，才能更新为已接入。该协议不改变 Workbench 14 项、十项硬约束或 AgentOS UCK 的验收分母。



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

## 2026-12-06 产品主定位纠偏：用户自有多品牌 AI Team

本节覆盖本文早期“聚合体就是多项目开发工作台”的单一定位表述。此前第 1～9 节关于项目隔离、Workbench、GitHub、测试、Preview 和交付的内容继续有效，但应重新理解为 **AI Team 的重要执行场景与工程工作台能力**，不是聚合体产品边界的全部。

**聚合体的主产品是：用户把自己拥有或获授权使用的不同品牌 AI 平台账户连接进来，聚合体负责让这些 AI 在统一任务、权限和审计体系下组成团队，完成规划、分工、执行、交接、互审、纠错、验证和交付。** 用户提供 AI 账户/可用额度，聚合体提供账户管理、AgentOS 认知内核、Team Orchestrator、工具与项目工作区、治理和交付能力。不能把多模型 API 轮换等同于用户账户接入，也不能把多次模型调用等同于多 Agent 团队协作。

### 用户账户与 AI 资源对象
- Provider：AI 品牌/服务提供方。
- ProviderAccount：用户在某个 Provider 的账户；允许一个用户绑定多个品牌及同品牌多个账户。
- AuthGrant：Provider 对该账户授予聚合体的授权及 scope、有效期、撤销状态。
- CredentialRef：受控凭据系统中的非秘密引用。
- Model：某账户授权范围内实际可调用的模型。
- Agent：承担 Planner、Executor、Reviewer 等角色的执行主体。
- Runtime：模型、CLI、远程 Agent 或本地 Agent 实际运行的环境。

账户归属由聚合体服务端认证身份确定；请求体 user_id/account_id 不能选择或覆盖归属。每次模型调用必须绑定有效 ProviderAccount/AuthGrant，并记录额度/计费归属。失败回退只允许在同一授权主体、策略允许的账户集合内有界执行，禁止跨用户/租户借用账户。

### 官方接入与安全边界
逐 Provider 核实正式支持的 OAuth/授权 API、官方 API Key、官方 CLI/订阅认证和本地 Runtime；分别记录权限 scope、条款、费用、额度、过期/刷新/撤销与错误语义。网页订阅不自动等于 API 权限。禁止抓取或复用浏览器 Cookie、网页会话令牌、密码，禁止绕过供应商登录、订阅或访问控制。AI Provider 凭据必须由强制加密的 Credential Store 保存；缺少加密密钥、密文损坏或密钥版本未知时 fail-closed，绝不明文降级。现有 Feishu OAuth 属于外部协作平台授权，不能当作 AI Provider OAuth；其可选加密并允许明文 fallback 的 fsUSeal() 也不得复用为 AI 凭据存储。

### 多品牌团队与 Workbench 的关系
Team Orchestrator 根据任务角色、模型能力、用户授权、额度预算和策略选择不同 ProviderAccount 上的 AI；Planner → Executor → Reviewer 之间传递结构化 handoff，记录账户、模型、角色、上下文范围、决策、成本、结果和证据。上下文只传递任务所需且经项目/资源权限裁剪的内容，不自动转发私有会话历史或秘密。

Workbench 是 AI Team 可调用的项目执行环境：承接仓库准入、项目/任务隔离、代码修改、工具执行、测试、Preview、PR 和交付。其他 Agent 工作场景也可接入同一 Orchestrator/AgentOS，不应把 AI Team 限制成代码 Agent。

### 当前代码缺口（按源码初盘，未核销）
main 的 codeLLM()/fsLLMMsgs() 使用 Worker 环境级供应商 Key 和 provider/model fallback；runWorkChat() 是单 Agent 工具循环。当前初盘未发现用户级 ProviderAccount/AuthGrant 数据模型、账户级路由、AI Provider 授权生命周期或跨品牌结构化团队 handoff。现有 Feishu OAuth 仅证明外部平台授权路径存在，不证明 AI Provider 账户接入。以上缺口统一登记于 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md) 第 9 节，并按 [ACCEPTANCE.md](./ACCEPTANCE.md) 的 COG-PROVIDER-ACCOUNT-TEAM-20261206-001 核销；本节文档更新不代表代码已实现、测试通过或整体产品验收完成。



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


## 多品牌账户接入范围与边界（2026-12-06）

聚合体面向用户连接自己拥有或获授权使用的多品牌 AI 平台账户。官方账号授权与用户自有 API Key 是并行入口；消费者订阅、开发者 API、订阅计划 Key、服务账号/WIF 和 Local Runtime 是不同授权面，不得相互推断或混用。

官方接入可行性矩阵（品牌/API surface、OAuth、API Key、订阅 Key、Local Runtime、条款限制及当前代码状态）维护在 PR #721 的 `PROVIDER-AUTH-CAPABILITY-MATRIX.md`。当前十个 API-Key adapter entry 仅代表代码层存在适配器，不代表十个独立模型品牌或十家真实账户已验收；Cerebras 属推理平台，不计为独立模型所有者品牌。Meta 聚合器授权、OpenAI SIWC 本地运行、Anthropic Claude.ai session 限制，以及 Google Gemini CLI OAuth 禁止第三方复用、Vertex AI ADC 独立 Local Runtime 的边界必须保留。

长期品牌覆盖目标以逐家通过真实账户/模型调用闭环为准，不以列表数量、协议兼容或 Mock 测试计数。未完成官方来源核验、服务条款审查和聚合体端到端验收的候选品牌保持 disabled/research-pending。


### Cerebras inference platform status (2026-12-06)

Cerebras Inference is included as an additional user-owned API-Key ingress platform. It is not counted as a separate model-owning brand because it hosts models from third-party model owners. Its current 聚合体 adapter is code/mock verified for text chat and model discovery only; it does not yet expose provider-native function calling, streaming or multimodal. Real Cerebras account acceptance remains open.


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

## 2026-12-06 — Global product direction (authoritative)

Global product, identity, local-first and BYOA decisions are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md). This document does not redefine those decisions.

## Payment and Credits rollout (reference only)

The authoritative two-phase decision is in [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md#4-billing-subscriptions-and-staged-credits-authoritative). Phase 1: Paddle USD card subscriptions only; no Credits, top-ups, Alipay or automatic recharge. Phase 2: Coinbase Payments USDT/USDC one-time top-ups targeted 2–3 weeks after first launch, subject to provider account, network, jurisdiction, and end-to-end acceptance; OpenRouter-style Credits targeted 2–3 months after listing ($10 = 1,000 Credits) for Pro/plugins/templates; Paddle Alipay one-time top-ups launch with Credits, subject to separate approval and CNY/location rules. The same stable user ID links subscriptions and Credits. WeChat Pay remains a later regional channel. No saved payment methods or automatic recharge are in scope. Credits never pay BYOA model-provider usage.

## 2026-12-06 — Final product-layer decision (reference)

The single product definition and three-layer structure are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md). This document does not redefine the Total Agent, AgentOS, the eight capability modules, or P0–P7.

The approved final destination includes first-party and third-party Scenario Agents plus the P7 Agent Developer Ecosystem / Agent Store. P7 authoring, validation, provenance, signing, Registry/discovery, publishing and distribution are part of the existing P0–P7 vision; broad public marketplace and commercial surfaces follow accepted P0–P6 governance. This is not a new P8 or a new product line.

Payment provider sequencing and the post-listing Credits roadmap are owned exclusively by GLOBAL-PRODUCT-ARCHITECTURE.md §4. Creator onboarding, split payouts, refunds, tax, disputes and accounting require separate provider/legal acceptance; platform subscription billing does not prove marketplace payout capability. Commercial assumptions such as take rates, certification fees, package prices, subscriber counts and revenue forecasts remain unapproved hypotheses.

The implementation crosswalk is maintained only in [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md); acceptance evidence and independent denominators remain in [ACCEPTANCE.md](./ACCEPTANCE.md).

## GitHub developer supply chain and Agent Store boundary (2026-12-07)

GitHub is the preferred initial developer source and collaboration integration for the existing P7 ecosystem: developers can author Agent packages in repositories, collaborate through Issues and pull requests, attach CI evidence, and publish versioned source releases. 聚合体 is responsible for what happens after source intake: validating the package, building it in isolation, verifying dependencies and requested permissions, producing an immutable signed artifact, publishing it to the Agent Registry/Store, and governing installation, execution, updates, revocation and takedown.

The boundary is explicit:

- **GitHub** manages source collaboration and source history; it does not authorize an Agent to access a 聚合体 user's models, tools, projects or data.
- **Universal Agent Engine / P0–P6** manages runtime orchestration and all identity, grants, scopes, approvals, isolation, audit and delivery decisions.
- **P7 Agent Developer Ecosystem / Agent Store** manages package contracts, developer tooling, validation, provenance, signing, Registry/discovery, distribution and later package commerce.
- **GitHub Marketplace** is a separate channel for GitHub Apps and Actions. It is not the 聚合体 Agent Store, and a GitHub Marketplace listing is not an Agent security certification.

Repository contents and build scripts are untrusted. A pinned commit/release must pass isolated build and validation; no ambient secrets are exposed; the resulting artifact is immutable and signed; runtime authorization is independently evaluated for each user/task. GitHub is the first integration, not the only publishing source. This direction is part of the existing P7 final vision, not a new phase or P8.

This is an architecture decision and mapping only. It does not claim an importer, isolated builder, signer, Registry, Agent Store, GitHub App, Marketplace listing, official partnership or creator payout flow is implemented or accepted.


---
