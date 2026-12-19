# OpenManus Gateway / 聚合体

> **GPT / ChatGPT 每次接手仓库的第一条指令：先打开并完整读取根目录首文件 [`-GPT-FIRST-READ.md`](./-GPT-FIRST-READ.md)。该文件是唯一的首读入口；未读前不得开始任何分析或操作。**

> **仓库最高执行门禁｜先核销历史成果，再开展任何工作。禁止重复开发、重复修复、重复测试和无休止堆积分支/PR。**
>
> **任何 GPT、Manus、Agent、自动化或贡献者，在创建分支、编写代码、修复缺陷、扩展测试、重构、整合或清理之前，必须先核对当前 main、全部远端分支、全部开放及已关闭 PR、提交历史、实际代码/测试差异和精确 SHA 的 Actions 证据。先回收已有成果，确认真实缺口；没有完成核销，不得开始重复工作。**

## 仓库置顶操作入口：GitHub Connector / Actions Relay / Cloudflare 配置

**每次仓库任务开始时，先核对并复用以下现有资产；不得跳过文档直接猜工具、翻旧 PR，或要求用户重复提供已有配置。**

1. **GitHub 仓库操作连接器：** 使用当前会话已连接的 GitHub Connector（工具组 `mcp__GitHub__...`），按当前真实工具 schema 读取仓库、文件、分支、PR、提交和 Actions 证据。
2. **Actions 调度主路径：** 使用 main 上现存的 `.github/workflows/controlled-workflow-dispatch-relay.yml`，优先走其直接 `workflow_dispatch`。Relay workflow ref 为目标仓库默认分支，输入为 `target_workflow`、`target_ref`、`target_inputs`；当前 GitHub App 入口固定触发受信 Relay 和 `verify-project.yml`。调度后核对 HTTP 200（含 workflow_run_id）或历史 HTTP 204，并回读目标 Run 的 event、ref、完整 SHA 与结果。
3. **PR #77 不是默认入口：** 它只保留为 Relay 的 Legacy / fallback `issue_comment` 入口。只有直接 `workflow_dispatch` 确实不可用且具备评论权限时，才按操作契约考虑 fallback；不得把 PR #77 当成唯一或首选调度入口。
4. **Cloudflare 仓库配置位置：** 在 GitHub 仓库打开 **Settings → Secrets and variables → Actions → Variables**，先核对现有 Cloudflare 相关变量/配置名称及引用；同时按权威授权文档核对 **Secrets** 中的敏感凭据名称和 workflow 注入位置。**Cloudflare API Token 明文属于敏感凭据，只能放在 GitHub Actions Secrets，不得放入 Variables、源码、文档、评论或日志；不得读取、回显或索取明文。** 不得因 API 无法读取 Secret 值就推断其未配置。
5. **权威文档先读：** [GPT-START-HERE.md](./GPT-START-HERE.md)、[GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md)、[CLOUDFLARE-ACTIONS-AUTHORIZATION.md](./CLOUDFLARE-ACTIONS-AUTHORIZATION.md)，并读取当前 Relay YAML。以上文档与实时仓库状态冲突时，核对最新 main 和实际 workflow/Run 证据后修正文档。

**禁止：** 把旧 PR #77 当默认调度方案；把平台 GitHub Connector、仓库自建 MCP endpoint 和 Actions Relay 混为一谈；凭记忆猜测配置名/权限；把 Cloudflare 生产部署与普通验证调度混淆。生产部署仍须本次明确授权。

GitHub App 动态安装授权、仓库选择和 Relay SHA 校验见 [GITHUB-APP-INSTALLATION-AUTH.md](./GITHUB-APP-INSTALLATION-AUTH.md)。本 README 是 GitHub 仓库首页入口和架构导航，不取代下列权威架构、实现状态、治理及验收文档。**核销规则的唯一权威政策文件是 [BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md](./BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md)。**

## 1. 项目架构总览

**产品定位：** 聚合体（OpenManus Gateway）是面向多项目的 AI Agent 开发、管理、执行、验证与交付工作台。它把用户目标转化为可追踪任务，在身份与权限边界内组织 Agent、模型和工具，完成执行、持久化、失败恢复、审计、验证和交付。

**整体逻辑链：**

`用户目标/需求 → 身份与项目上下文 → 规划与任务编排 → AgentOS / Total Agent → 模型与运行时网关、Tool Hub、外部连接器 → Tool Policy / Capability / 审批 → 执行与状态持久化 → checkpoint / cancel / recovery → Audit & Observability → 测试验证 → 交付与知识沉淀`

以上是目标架构链；每个环节是否已实现、已集成、已验证，必须以当前代码、差异和精确 SHA 的测试证据为准，不得把架构设计描述成实现完成。

### 核心子系统与边界

| 子系统 | 职责 |
|---|---|
| **AgentOS** | 智能体运行基础：上下文、认知/规划、任务生命周期、记忆、策略与执行治理；不得未经批准重写核心或状态机。 |
| **Total Agent** | 面向用户的多项目、多 Agent 总协调与工作入口，组织复杂任务和跨项目工作。 |
| **Workbench** | 项目工作区与工程执行面：代码任务、分支/文件操作、运行、预览、验证、交付及任务记录。 |
| **Tool Hub / UEAP** | 统一工具接入与执行适配，承载工具契约、能力描述、调用边界和跨执行面的适配。 |
| **Model & Runtime Gateway / BYOA** | 模型与运行时抽象、用户自带账号/密钥接入；凭据隔离，禁止客户端覆盖服务端身份或凭据。 |
| **Tool Policy & Governance** | 服务端 Default Deny、身份/用户/项目/任务范围、Manifest/Capability、审批、最小权限和安全策略。 |
| **Audit & Operations Control Tower** | 统一活动证据、运行状态、治理审计和运维控制入口；不以仪表盘替代真实执行链。 |
| **Validation & Delivery** | L1–L4 分层验证、精确 SHA/Actions 证据、交付验收与知识沉淀。 |

**关键技术与安全约束：** Cloudflare Workers + Durable Objects；前端原生 JavaScript；安装冻结，未经批准不增加依赖；身份认证、用户/项目/任务隔离、服务端 Default Deny、凭据隔离、任务状态/取消/恢复/审计必须保持闭环。生产部署、生产配置和破坏性远程操作遵循各自明确授权边界。

## 2. 开始任何工作前：强制核销门禁

1. 刷新并记录当前 `main` SHA、完整仓库树。
2. 分页读取全部远端分支及全部 open/closed PR；核对 head/base、提交、合并状态和引用关系。
3. 对候选成果比较 ancestry、实际文件 diff、调用链、数据契约、测试和文档；相同分支名或相同 HEAD 不足以证明语义重复。
4. 将每项归类为：已在 main、可复用、已实现待集成、重复实现、独有未合并成果、尚未核实缺口、已确认缺口、可安全归档/删除或继续保留。
5. 先回收独有代码、测试、文档和证据，再决定整合或清理。优先复用现有分支/PR；只有证明无合适承载项或确有隔离需要，才允许新建。
6. 测试证据必须绑定精确 SHA 和环境；PASS、FAIL、SKIPPED、BLOCKED、ENVIRONMENT_BLOCKED、NOT RUN 必须如实区分。
7. 更新现有权威账本，不创建重复状态源。交付报告列明基线 SHA、扫描分页/数量、分支与 PR 处置、回收成果、提交 SHA、测试命令、Actions Run ID、整合与清理状态。

**禁止事项：** 未核销就新开分支；同一缺陷换分支反复修；同一功能多套实现；重复创建测试套件；已验证成果长期滞留；仅凭分支名/PR标题/相同 SHA 删除成果；把计划、文档或 preview 当作代码整合/测试/清理完成。

完整规则与分类定义见 [分支、PR 与交付成果核销政策](./BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md)。

## 3. 权威文档导航

文档各自保留职责；不要用 README 或新文件替代现有知识体系。

| 层次 | 权威文件 | 职责 |
|---|---|---|
| 仓库执行入口 | [AGENTS.md](./AGENTS.md) | 所有 Agent 的工作契约、安全边界和执行门禁。 |
| GPT 接手入口 | [GPT-START-HERE.md](./GPT-START-HERE.md) | 对话接手顺序、连接器和项目执行上下文。 |
| **产品架构总览** | [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md) | 产品使命、全局架构决策、模块边界与商业化方向。 |
| 核心能力架构 | [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md) | 核心能力分层、系统关系与能力契约。 |
| AgentOS 治理 | [AGENTOS-AUDIT-GOVERNANCE.md](./AGENTOS-AUDIT-GOVERNANCE.md)、[AGENTOS-COGNITIVE-ARCHITECTURE.md](./AGENTOS-COGNITIVE-ARCHITECTURE.md) | 审计治理、认知与运行架构。 |
| 实现缺口账本 | [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md) | 区分已实现、待集成、未核实和已确认缺口。 |
| 开发链与交接 | [DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md](./DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md)、[PROJECT-MEMORY.md](./PROJECT-MEMORY.md) | 当前开发状态、持久约束、历史决策与后续交接。 |
| 验收证据 | [ACCEPTANCE.md](./ACCEPTANCE.md) | 验收项、精确 SHA、测试和 Actions 证据。 |
| 分支/PR 核销 | [BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md](./BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md) | 全仓库反重复开发、成果回收、整合和清理的唯一政策依据。 |
| GitHub 操作 | [GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md)、[GITHUB-ACTIONS-LAYERED-TEST-STRATEGY.md](./GITHUB-ACTIONS-LAYERED-TEST-STRATEGY.md) | 连接器、Relay、Actions 与分层测试契约。 |

## 4. 当前状态的证据原则

README 和架构文档只负责导航、定义和约束，不代表所有模块已经闭环。当前实现状态以代码核查、PR 差异、验收账本和 exact-SHA Actions 证据为准。任何汇报必须区分：

- **Implemented**：代码中有可定位实现；
- **Integrated**：已接入目标调用链和权限/状态边界；
- **Verified**：对应测试在所报告 SHA 和环境真实通过；
- **Delivered**：成果已进入指定工作主线并更新权威记录。

分支整合、合并 main 和生产部署是不同操作，按当前用户授权和仓库门禁分别执行。不得把历史任务的临时限制扩大为长期禁令，也不得以生产部署尚未授权为由搁置已获授权的代码整合。

---

**所有执行者先读本页，再读 AGENTS.md 与 GPT-START-HERE.md；任何工作先做全仓库成果核销。不得重复造轮子，不得继续堆积分支和 PR。**
