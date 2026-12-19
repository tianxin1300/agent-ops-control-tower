# AGENTOS-AUDIT-GOVERNANCE

> **Authority boundary (2026-12-07):** This document owns AG-01–AG-10 audit/governance design, event contracts and audit acceptance methods only. It does not redefine the product layers, eight capability modules, P0–P7 roadmap or implementation status. Refer to GLOBAL-PRODUCT-ARCHITECTURE.md for product decisions, CORE-CAPABILITY-ARCHITECTURE.md for module boundaries, AI-TEAM-ROADMAP.md for priorities, ARCHITECTURE-VERIFIED-GAP-REGISTER.md for architecture-to-code mapping, and ACCEPTANCE.md for evidence/status.
## 聚合体统一审计与治理架构

- 更新时间：2026-12-03
- 状态：长期产品架构与分阶段实施蓝图；不是代码实现或验收通过声明
- 所属：Trust & Governance × Knowledge & Observability 横向能力
- 上位架构：[CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md)
- 认知内核：[AGENTOS-COGNITIVE-ARCHITECTURE.md](./AGENTOS-COGNITIVE-ARCHITECTURE.md)
- Workbench 既有工程核销：[WORKBENCH-HARD-CONSTRAINT-AUDIT.md](./WORKBENCH-HARD-CONSTRAINT-AUDIT.md)
- 实际完成状态与运行证据：[ACCEPTANCE.md](./ACCEPTANCE.md)

> 本文件定义审计目标、事件契约、治理门禁和验收方法。规划内容不得写成已实现；已有日志、任务记录或单项测试不得自动认定为统一审计能力已经完成。

## 1. 产品目标：建立可追责的执行事实链

聚合体审计不等于记录日志。系统必须能够回答：

**谁（用户、Agent、系统或工具）在什么身份与授权下，对哪个项目/资源执行了什么动作，调用了什么模型或工具，产生了什么结果，是否经过审批，能否追溯到完整证据并在受控条件下复现。**

统一责任链：

Identity → Authorization → Task/Decision → Model/Tool/Runtime → Approval → Side Effect → Result → Evidence → Delivery

审计横跨八大核心模块，不成为与它们重复建设的第二套业务系统：

- Total Agent：记录规划、角色分工、Agent 交接、冲突裁决和停止原因。
- AgentOS：记录上下文来源、记忆引用、纠正和认知决策的必要元数据。
- Tool Hub：记录工具来源、版本、安装、连接、授权、调用与撤权。
- Workbench：记录仓库、分支、Manifest、Diff、测试、PR、合并和部署链。
- Model & Runtime Gateway：记录模型路由、Runtime 身份、调用结果、超时和降级。
- Workflow Engine：记录任务状态、调度、重试、取消、恢复和幂等结果。
- Trust & Governance：执行身份授权、策略判定、审批、拒绝、撤权和风险控制。
- Knowledge & Observability：提供审计查询、证据关联、质量、成本和保留策略。

## 2. 体系分层

### 2.1 Audit Core：统一审计底座

所有模块写入同一逻辑事件契约，复用现有身份、task_id、Manifest、任务历史、模型/工具调用与交付记录。先建立统一适配和索引，不先引入独立服务器或重复存储系统。

核心职责：
1. 统一事件 Schema 与版本管理。
2. 统一 Actor、Project、Task、Resource、Correlation 身份关联。
3. 统一授权上下文与审批引用。
4. 统一证据引用和审计查询。
5. 统一脱敏、访问控制、保留和完整性策略。
6. 对高影响副作用执行前置审计持久化门禁。

### 2.2 十个审计模块（权威功能分组）

| ID | 模块 | 必须回答的问题 | 主要事件 |
|---|---|---|---|
| AG-01 | 身份与授权审计 | 谁在什么身份、权限和授权范围下行动？ | 登录/登出、身份映射、授权/撤销、角色/权限变化、仓库/分支/环境 scope |
| AG-02 | 任务与决策审计 | 为什么做这件事，计划如何变化？ | 用户目标、task/parent_task、计划版本、子任务、Agent 分配、交接、分歧、裁决、暂停/恢复/取消 |
| AG-03 | 模型调用审计 | 哪个 Agent 为何调用哪个模型，结果如何？ | Provider、model ID/version、路由、角色、耗时、Token/费用估算、超时、限流、降级、重试 |
| AG-04 | 工具与外部连接器审计 | 调用了什么工具，访问/改变了什么资源？ | MCP/API/Connector 名称与版本、来源、许可证、参数摘要、目标资源、读写/删除/外发、结果 |
| AG-05 | 人工审批审计 | 谁批准了哪一个精确操作，实际执行是否一致？ | 风险等级、申请内容、审批人、批准/拒绝/超时/撤回、一次性消费、参数变化导致审批失效 |
| AG-06 | 代码与 Git 审计 | 哪个任务/Agent 修改了哪些代码并交付到哪里？ | repo、base/head ref、完整 SHA、Manifest、文件路径、Diff 摘要、commit、PR、review、merge |
| AG-07 | Runtime 与执行环境审计 | 命令和代码实际在哪里、以什么隔离权限运行？ | Runtime/镜像版本、沙箱、挂载、资源限制、网络策略、命令摘要、退出码、创建/销毁 |
| AG-08 | 记忆与知识变更审计 | 哪条记忆从何而来，被谁修改、谁在何时引用？ | 创建/修改/删除、来源类型、作者、项目范围、版本、引用、用户纠正、过期标记 |
| AG-09 | 系统配置与治理审计 | 哪项配置改变了系统行为，谁批准并修改？ | 模型路由、Agent/工具策略、审批策略、预算/配额、Webhook/Cron、审计访问/保留策略变化 |
| AG-10 | 审计日志自身完整性 | 谁读取、导出或改变了审计系统，历史是否可验证？ | 查询、读取、导出、保留/删除策略变化、备份/恢复、完整性校验、访问拒绝 |

十个模块是统一审计功能分组，不代表要创建十个独立 Agent、十套工作流或十个重复数据库。

### 2.3 十二个专业质量审计领域（横向规则集）

十个审计模块记录事实；专业质量审计判断事实是否符合要求。以下十二个领域作为规则集和验收视角，映射到十个模块，不额外增加业务模块或工程进度分母：

1. 目标与计划质量
2. Agent 行为与协作质量
3. 模型与 Runtime 可靠性
4. 工具选择与权限正确性
5. 代码与变更范围正确性
6. 测试覆盖与结果真实性
7. 安全与隐私保护
8. 工作流与任务生命周期
9. 记忆与知识准确性
10. 成本与资源效率
11. 部署与线上运行健康
12. 交付完整性与用户目标达成

开发者/执行 Agent 不得单独批准自己的质量结论。高风险或关键交付应由独立 Reviewer、独立测试执行器或确定性服务端校验提供证据。

## 3. 统一审计事件契约

各模块写入同一版本化事件结构。字段可按事件类型选填，但身份、资源、动作、结果、关联关系和证据引用必须满足对应 Schema。

| 字段 | 含义 |
|---|---|
| schema_version / event_id / timestamp | 事件契约版本、唯一事件 ID、RFC3339 时间 |
| actor.type / actor.id / actor.role | user / agent / system / tool 类型、稳定身份和角色 |
| identity_context | user_id、tenant_id、session_id、channel |
| action | 明确动作名，如 tool.call、git.commit、approval.grant |
| resource.type / resource.id | 被访问或改变的资源类型与稳定 ID |
| project_id / task_id / parent_task_id / step_id | 项目、任务、父任务与步骤关联 |
| agent_run_id / correlation_id | Agent 单次运行 ID 与端到端链路 ID |
| authorization | allow/deny、policy_id、policy_version、授权 scope 摘要 |
| approval_id / operation_fingerprint | 审批引用与精确动作/目标/参数摘要指纹 |
| risk_level / result | R0-R3 风险等级；success/failure/denied/pending/cancelled/timeout/unknown |
| input_summary / output_summary | 脱敏后的输入与输出摘要 |
| duration_ms | 执行耗时 |
| evidence_refs | commit SHA、PR、Actions Run、artifact 等证据引用 |
| previous_event_digest / event_digest | 后续完整性校验阶段使用的摘要链字段 |

契约要求：

- Actor 必须是稳定身份引用，不能只记录显示名称。
- 每个可归属任务的事件关联 project_id、task_id、correlation_id；不适用时明确为空，不得猜测。
- 记录授权判定、策略版本与 scope 摘要；不记录 API Key、OAuth Token、密码、Cookie 或私钥。
- 记录拒绝、失败、超时、取消和未知结果，不只记录成功。
- 模型/工具参数默认保存经过脱敏的摘要；提示词和完整回复默认不保存，确有需要时必须有明确用途、权限、保留期限和脱敏策略。
- Git/部署证据优先使用完整 SHA、Run ID、不可变工件引用；分支名和可变 URL 不能单独作为版本证据。
- Schema 升级必须向后兼容或提供明确迁移版本；未知字段、未知状态和不合法身份默认拒绝进入高风险执行链。

## 4. 授权与审批绑定

授权和审批必须由服务端执行，不能依靠 Prompt、前端隐藏按钮或 Agent 自我声明。

### 4.1 风险级别

| 等级 | 操作类型 | 执行规则 |
|---|---|---|
| R0 | 只读查询、读取授权范围内文件/日志 | 身份与资源 scope 校验；记录访问事件 |
| R1 | 可逆、局部、隔离写入，如临时分支/草稿 | 需要任务 Manifest 与路径/资源 scope；记录 Diff 和 checkpoint |
| R2 | 提交、合并、修改共享配置/记忆、对外发送 | 需要明确授权；按动作策略要求人工确认；幂等与审计 |
| R3 | 生产部署、删除/覆盖数据、权限/密钥修改、不可逆外部动作 | 默认拒绝，逐动作审批；审批和执行必须精确绑定 |

### 4.2 审批必须绑定精确操作

审批记录至少绑定：
- 发起用户、被授权 Agent/服务主体和所属项目。
- action、resource、目标环境/仓库/ref。
- 参数规范化摘要及 operation_fingerprint。
- 风险等级、policy_version、审批人、审批结论。
- 创建时间、过期时间、一次性 nonce/operation ID。
- 批准后实际执行的结果与证据。

执行前重新校验。目标、参数、SHA、环境、权限范围或策略版本发生影响安全的变化时，原审批失效，必须重新审批。拒绝、超时、撤回和重复消费都要记录。审批成功不等于动作成功；必须另有实际执行结果。

## 5. 事件写入、敏感数据与完整性

### 5.1 先记录，再执行副作用

- R2/R3 及其他策略定义的有副作用动作，必须先完成服务端授权、审批核验，并持久化审计意图/执行申请，再调用外部副作用。
- 如果审计写入、授权核验或审批核验不可用，相关高影响操作必须 fail-closed；不得先执行后补日志。
- R0 只读请求可按可用性策略降级，但必须明确标注审计缺失，不能伪称完整追踪。
- 工具执行前后分别记录 intent 与 outcome；进程崩溃后可以识别“已申请但结果未知”，不得自动当作成功。

### 5.2 敏感信息保护

- 密钥只存 Secret Manager/凭据系统引用和权限元数据，不复制秘密值。
- Authorization header、Cookie、环境变量、私钥、连接串和用户敏感数据禁止原样写日志。
- Prompt、模型回复、文件内容和命令输出默认最小化采集；必要保存时按数据分类实施加密、访问控制、脱敏和期限。
- 审计查询、导出、下载和权限变化本身也必须产生审计事件。
- 日志访问权限与业务操作权限分离；普通 Agent 不得删除或改写审计历史。

### 5.3 追加式与完整性保护

目标采用追加式事件接口，业务流程不提供任意覆盖历史事件的能力。后续阶段增加事件摘要链、周期性签名快照、独立备份和恢复校验。哈希链只能帮助发现篡改，不能单独证明事件来源真实；身份认证、写入权限、密钥保护和独立备份必须共同成立。

本地优先部署可以复用现有数据库/文件存储与加密备份，不为审计先引入独立服务器。数据删除、保留和用户权利请求必须有明确策略，并留下不泄露被删除内容的合规处置记录。

## 6. 审计状态与核销判定

| 状态 | 定义 | 交付门禁 |
|---|---|---|
| NOT_CHECKED | 未检查/未执行 | 不通过 |
| PASS | 规则执行成功且证据完整 | 可进入下一门禁 |
| FAIL | 检查发现违反规则或断言失败 | 阻断 |
| BLOCKED | 缺少授权、环境、依赖或证据 | 阻断 |
| WAIVED | 有权限主体批准的限范围例外 | 仅在批准范围和有效期内放行 |

核销要求：

1. 必须有对应代码/策略实现和专属测试，不以文档描述代替。
2. 必须覆盖允许、拒绝、失败、超时、重试、并发和绕过路径。
3. 必须验证直接 API/服务端入口，不只测试 UI。
4. 必须检查真实运行证据；Mock/静态检查不能替代真实运行。
5. 证据必须绑定完整 SHA、Actions Run、测试结果、环境和目标资源。
6. 关键结果由独立审计者或确定性校验器复核。
7. 通过后合并并更新权威记录；不得重复建设或重复执行已核销项目。

WAIVED 不是 PASS。例外必须注明批准人、原因、范围、补偿控制和到期时间；不得用例外掩盖持续失败。

## 7. 十项审计模块与八大产品模块映射

| 产品模块 | 主要审计接入 |
|---|---|
| Total Agent | AG-01、AG-02、AG-03、AG-05、AG-10 |
| AgentOS | AG-01、AG-02、AG-03、AG-08、AG-10 |
| Tool Hub | AG-01、AG-04、AG-05、AG-09、AG-10 |
| Workbench | AG-01、AG-02、AG-05、AG-06、AG-07、AG-10 |
| Model & Runtime Gateway | AG-01、AG-03、AG-07、AG-09、AG-10 |
| Workflow Engine | AG-02、AG-04、AG-05、AG-07、AG-09、AG-10 |
| Trust & Governance | 全部十项，负责策略和阻断 |
| Knowledge & Observability | 全部十项，负责索引、查询、成本/质量关联与保留 |

十二个专业质量审计领域作为规则集映射到以上事件，不另建十二套审计系统。

## 8. 与现有 Workbench 十项硬约束审计的关系

本架构不重命名、不重置、不扩大既有 Workbench 十项硬约束审计分母。两者关系是“统一审计底座为硬约束提供证据”，而不是把十项合并成新的审计计数。

| 既有 Workbench 硬约束 | 本审计体系可提供的证据/控制 |
|---|---|
| 1. 原子任务与 Manifest | AG-02 任务决策、AG-06 Git 变更、AG-07 Runtime scope |
| 2. 结构化输出 | AG-02 任务契约、AG-04 Tool Call、交付 Schema |
| 3. 工具白名单 | AG-01 身份授权、AG-04 工具调用、AG-05 一次性审批、AG-09 策略版本 |
| 4. 强制验证 | 十二领域中的测试质量、AG-06/AG-07/交付证据 |
| 5. 文件化记忆 | AG-08 来源、版本、引用与纠正 |
| 6. 失败回滚 | AG-02 任务状态、AG-07 执行环境、checkpoint 与恢复证据 |
| 7. 秘密隔离 | AG-03/04/07 脱敏、AG-09 配置、AG-10 审计访问与完整性 |
| 8. 并发互斥 | AG-02 任务生命周期、幂等键、锁/队列事件 |
| 9. 超时熔断 | AG-03 模型超时、AG-07 Runtime、AG-02 任务 deadline/停止 |
| 10. 证据留存 | AG-10 完整性与备份、统一 Evidence Ledger、AG-06 交付追踪 |

映射仅表示未来可复用的证据和控制关系，不代表原有任何一项自动通过。

## 9. 分阶段实施

### P0 — 建立最小可用审计底座（先做）

- 定义版本化 Audit Event Schema 与事件写入接口。
- 复用现有稳定用户身份、项目、task_id、Manifest 和工作台历史，不重复造身份/任务存储。
- 接入身份/授权判定、任务阶段、工具调用、Git 写操作与审批事件。
- 为 R2/R3 增加服务端审批绑定和审计先写后执行门禁。
- 统一敏感字段脱敏；禁止凭据和完整环境变量进入事件。
- 建立最小查询能力：按 project_id、task_id、actor_id、correlation_id 还原时间线。
- 为失败、拒绝、超时、取消和结果未知建立事件。

P0 验收：能从一个任务 ID 还原用户目标、执行者、授权范围、模型/工具调用、审批决定、Git 变更和最终结果；未授权写操作在任何副作用前被拒绝；审计写入失败时高影响动作不执行；秘密 Canary 不进入日志或导出。

### P1 — 补齐执行与交付追踪

- 模型路由、Token/费用估算、限流/超时/降级。
- MCP/API/Connector 连接与外部资源操作。
- Runtime/命令/网络/沙箱元数据。
- Git Diff、完整 SHA、PR、Review、Actions、Preview 和部署关联。
- 审计搜索、过滤、时间线、导出和权限隔离。
- 证据包与可复现运行清单。

### P2 — 完整治理与长期可靠性

- 记忆来源/版本/引用追踪。
- 系统配置与策略版本变更审计。
- 异常检测、循环调用、越权尝试和成本异常。
- 追加式存储、摘要链/签名快照、备份与恢复校验。
- 保留期限、归档、删除处置与访问审计。
- 跨 Agent 独立审计、质量评分与持续改进。

安全原则从 P0 起生效；P2 是治理产品化和高级能力，不是安全控制的起点。

## 10. 必须通过的验收场景

1. 能否还原某个交付物从用户需求、计划、Agent 分工到 PR/部署的完整过程？
2. 能否证明某次写文件、联网、发送外部消息或部署由哪个主体、在什么授权下执行？
3. 被拒绝、失败、超时、取消和结果未知的操作是否同样有记录？
4. 能否将代码 Diff 关联到 task_id、Agent、模型、审批、测试结果和完整 SHA？
5. 审计查询/导出是否隔离权限，且不会泄露密钥、私人提示词和敏感数据？
6. 日志读取、导出、保留策略变化、备份和恢复是否留下审计事件？
7. 审批后替换 SHA、目标仓库、环境或参数，是否被拒绝并要求重新审批？
8. 并发重复请求、重放旧 approval_id、重复 webhook 是否只能产生一次副作用？
9. 审计存储不可用时，高影响写操作是否 fail-closed？
10. 审计者是否独立于被审计的执行 Agent，且证据可由第三方复核？

## 11. 当前状态纪律与实施边界

- 当前已有分散基础：AgentOS 身份/上下文、Workbench task Manifest、部分操作者历史、工具 Capability/参数门禁、Actions/Secret Canary、测试与部署记录。
- 这些基础不等于十个审计模块已经统一接入；是否满足每项要求必须按代码路径、测试和真实运行逐项核实。
- 尚未以本文件声明统一事件 Schema、完整审批账本、跨模块审计查询、审计日志完整性保护或完整 Evidence Ledger 已实现。
- Workbench 十项硬约束仍按 WORKBENCH-HARD-CONSTRAINT-AUDIT.md 的独立分母、历史核销记录和最新证据执行；AgentOS UCK 与 Workbench 14 项也保持独立。
- 本文件只定义长期审计架构；生产部署、审批边界变更以及对受保护 PR/工作流的修改，均须遵循各自独立授权门禁。
- 所有实施任务先检查 main、现有 PR/分支、历史验收与测试；只补真实缺口。通过后按既定规则合并并更新 ACCEPTANCE.md，不长期堆积已通过 PR。

## 12. 文档与证据更新记录

| 日期 | 更新 | 状态 |
|---|---|---|
| 2026-12-03 | 首次建立 AGENTOS-AUDIT-GOVERNANCE 架构蓝图；定义十个审计模块、十二个质量审计领域、统一事件契约、审批绑定、证据和分阶段验收 | 规划已记录；代码实现未据此宣称完成 |
## 13. 认知同步—工程整改联动核销门槛（新增强制项）

本节是跨模块治理门槛，不新增十个审计模块、十二个质量审计领域或 Workbench 十项硬约束的工程分母。凡新增、修订或纠正产品/架构/安全/工程认知，必须同步建立可追踪的工程核销链，避免“文档已同步、实现仍缺失”。

### 13.1 固定闭环

1. **认知落文档**：记录目标、边界、术语、优先级、非目标和明确的未实现状态，并链接权威文档。
2. **历史去重**：检查 main、已合并 PR、开放/ Draft PR、分支和历史验收记录；区分已实现、部分实现、缺失、被替代、不可复用，禁止重复造轮子。
3. **认知映射到实现**：将每条可执行要求映射到具体代码入口、服务端策略、数据结构、测试文件和运行环境；纯规划项标明未来阶段，不伪装成当前整改。
4. **建立差距与任务**：每个真实缺口关联唯一 Issue/PR 或明确的现有任务；写清责任边界、允许修改范围、阻断项和完成条件。
5. **实施整改**：优先复用 main 已有能力，只补差距；不得以 Prompt、前端隐藏控件、Mock 或文档说明代替服务端强制。
6. **验证与反绕过**：覆盖正向、拒绝、失败、超时、重放、并发和直接 API 绕过路径；按风险执行隔离环境真实运行。
7. **证据核销**：绑定完整代码 SHA、Actions Run/Job、测试结果、Preview/Runtime 目标和关键日志；区分 PASS、FAIL、BLOCKED、SKIPPED，跳过不算通过。
8. **合并与回写**：满足既定门禁后合并；更新权威 MD 的实现状态、证据链接、合并 SHA 和剩余缺口。完成项登记后停止重复执行，除非出现新的可复现缺陷。

### 13.2 核销状态

| 状态 | 含义 |
|---|---|
| COGNITION_SYNCED | 认知已写入权威文档；仅代表规划/规则同步 |
| IMPLEMENTATION_MAPPED | 已完成 main/PR/分支去重，并将要求映射到实现入口 |
| REMEDIATION_IN_PROGRESS | 已确认缺口，整改正在进行 |
| EVIDENCE_PENDING | 代码已修改，但完整测试或真实运行证据未齐 |
| VERIFIED | 当前完整 SHA 的适用测试与真实运行证据通过，独立复核完成 |
| MERGED_AND_RECORDED | 已合并 main，权威文档已回写最终 SHA/Run/运行证据 |
| BLOCKED | 因权限、环境、依赖或证据缺失而阻断 |

不得将 COGNITION_SYNCED、IMPLEMENTATION_MAPPED、代码提交成功或单项 Node 测试通过标记为整改核销。SKIPPED、旧 SHA 的成功结果、Mock 和静态检查不能替代当前 head 的适用验收。

### 13.3 每项同步必须附带的核销记录

- 认知条目 ID、权威文档和本次变更摘要。
- main 基线 SHA，以及检查过的相关 PR/分支和历史验收。
- 代码入口/文件路径/服务端执行点与对应测试。
- 已有实现、部分实现、缺失项及不复用理由。
- 唯一整改任务/PR、head SHA、允许修改范围。
- 适用测试矩阵、负向/反绕过场景和真实运行环境。
- Actions Run/Job、结果、Preview/Runtime 地址或资源标识（不得包含秘密）。
- 最终合并 SHA、权威文档回写位置和剩余风险。

本次新增认知的初始状态为 COGNITION_SYNCED；代码审计与整改必须逐项推进，不能因为本节写入而自动升级为 VERIFIED。
## 14. 认知核销流程与统一 Audit Core 的事件级联动（补齐闭环）

第 13 节定义的是认知整改工作流状态；它不是第二套审计系统，也不能替代本文件第 3 节的统一 Audit Event Schema。所有认知同步与工程整改节点必须复用同一 Audit Core、身份授权、证据引用和审计访问控制。

### 14.1 统一关联标识

每个认知变更建立稳定的 `cognition_id`（例如 `COG-AUDIT-20261203-001`），并为一次完整整改建立 `remediation_id`。从文档变更、历史去重、代码映射、整改 PR、测试、审批、合并到权威记录回写，均携带同一个 `correlation_id`；子任务可使用 `parent_task_id` 关联。

事件仍使用第 3 节统一 Schema，不另造事件表或私有字段体系。以下领域字段放入受版本控制的 `event_payload`（或 Schema 扩展区），并通过 Schema 校验：
- `cognition_id`、`remediation_id`、`lifecycle_state`、`transition_from`、`transition_to`；
- `authority_doc`、`main_base_sha`、`implementation_refs`、`related_prs`；
- `test_matrix_ref`、`run_ids`、`runtime_target`、`merge_sha`、`remaining_gaps`。

不得将访问令牌、密钥、完整敏感提示词或未经脱敏的私人数据写入事件。

### 14.2 必须记录的生命周期事件

| 认知流程节点 | 建议 action | 关键证据 |
|---|---|---|
| 认知创建/修订 | cognition.created / cognition.updated | 文档路径、版本/commit、摘要 |
| 历史去重与现状映射 | cognition.implementation_mapped | main SHA、已检查 PR/分支、代码入口、缺口 |
| 整改任务启动/变更 | remediation.started / remediation.updated | Issue/PR、授权范围、owner、目标 SHA |
| 测试与运行 | remediation.verification_completed | 完整 SHA、Actions Run/Job、PASS/FAIL/SKIPPED、环境、测试矩阵 |
| 人工审批 | remediation.approval_decided | 精确审批主体、对象、参数摘要、一次性批准消费结果；复用 AG-05 |
| 合并与回写 | remediation.merged / cognition.recorded | merge SHA、合并后验证、权威文档回写 commit |
| 阻断/回退 | remediation.blocked / remediation.reopened | 阻断原因、失败证据、恢复/重开依据 |

以上是统一事件 Schema 中的 action 约定，不是新建审计模块。按事件语义复用 AG-01 身份授权、AG-02 任务决策、AG-05 人工审批、AG-06 Git、AG-07 Runtime、AG-09 配置治理及 AG-10 审计完整性。

### 14.3 状态机与审计结果必须分离

第 13 节的 `COGNITION_SYNCED`、`IMPLEMENTATION_MAPPED`、`REMEDIATION_IN_PROGRESS`、`EVIDENCE_PENDING`、`VERIFIED`、`MERGED_AND_RECORDED`、`BLOCKED` 是工作流生命周期状态；第 6 节的 PASS/FAIL/BLOCKED/SKIPPED 是单次控制、测试或验证的结果。两者不得混用：
- 一次测试 FAIL 不自动把整个整改生命周期改成 FAIL；它产生失败事件并保持/转入 REMEDIATION_IN_PROGRESS。
- 任一强制测试 SKIPPED 都不能满足 VERIFIED 的证据门槛。
- BLOCKED 必须记录具体阻断条件、责任边界和解除条件，不得伪装成等待通过。
- VERIFIED 必须满足全部适用测试与真实运行证据；MERGED_AND_RECORDED 还须有合并 SHA 和权威记录回写事件。

### 14.4 与既有审计门禁的衔接

- 创建/修改认知、映射和只读检查属于低风险记录操作，但仍须记录执行者和来源。
- 修改代码、策略、共享记忆或外部系统属于相应风险级别的受控动作，必须遵守 AG-01/AG-05 的授权和精确审批绑定；不得因“整改任务”名义豁免。
- 合并、生产部署、密钥/权限/审计策略变更仍按既有 R2/R3 门禁执行。认知核销状态不能代替审批。
- 高影响副作用执行前，必须完成审计写入、授权核验和审批核验；任一环节不可用时保持 fail-closed。
- 查询、导出、回写或变更核销记录的访问也遵守 AG-10 审计访问规则。

### 14.5 当前同步项的真实状态

本次认知同步规则已在文档中定义；但仓库当前是否已存在上述事件写入、统一 correlation_id 贯穿、状态迁移校验和查询能力，尚未完成代码级核对。因此认知核销项的工作流状态仍为 **COGNITION_SYNCED**；事件级工程接入尚未完成代码盘点，不得宣称 Audit Core 已接入或完整闭环。下一步必须对 main 做代码与测试盘点，复用已有任务历史、trace、Verification Result、Delivery Evidence 和审计日志能力，只补真实缺口。

## 15. 聚合体统一 Agent 执行与审计协议（UEAP）

协议名称：Unified Agent Execution & Audit Protocol（UEAP，聚合体统一 Agent 执行与审计协议）。它是各入口 Agent、分支代码 Agent 与未来团队 Agent 共用的执行契约，将任务身份、生命周期、Agent 交接、授权审批和审计证据连接为同一条执行链；不是新增审计数据库，也不意味着仅部署 Audit Core 就会自动协调 Agent。

### 15.1 三层职责必须分离

1. **Audit Event Core（事实记录层）**：提供统一版本化事件 Schema、持久化、证据引用、查询、脱敏和完整性控制。回答“实际发生了什么”，不决定下一步由谁执行。
2. **Agent Execution Protocol（共同执行契约）**：规定 Agent 如何接收任务、继承身份与关联 ID、提交计划、声明能力需求、交接上下文、回报结果、取消/恢复和结束任务。回答“所有 Agent 必须按什么节奏协作”。
3. **Team Orchestrator（控制与调度层）**：负责任务拆分、Agent/模型/工具选择、依赖与并发、交接路由、预算/截止时间、审批等待、冲突裁决、重试/恢复和停止条件。真正控制“下一步谁做什么”。不能把审计日志或 Prompt 当作 Orchestrator。

三层共享同一任务与事件身份。不得由各 Agent 自建互不兼容的 task 状态、审计表或第二套任务存储。

### 15.2 统一任务信封与关联标识

每个入口适配为统一 Task Envelope，至少包含：
- protocol_version、project_id、task_id、parent_task_id、correlation_id；
- actor（稳定的 user/agent/system/tool 身份）、session_id、entrypoint；
- goal、constraints、requested_outcome、deadline、budget；
- repo/ref/allowed_paths 等资源范围（适用时）；
- authorization_context、approval_refs、risk_level；
- cancellation_token、idempotency_key、context_refs、evidence_refs。

顶层任务创建一次 task_id 与 correlation_id；所有子任务使用独立 task_id，继承同一 correlation_id，并通过 parent_task_id 形成树。Agent 每次执行有独立 agent_run_id，Actor 必须记录真实执行主体。request_id 只能标识单次请求，不得代替端到端 correlation_id。分支名、对话文本或 Agent 自报名称不能代替稳定身份。

### 15.3 统一生命周期节奏

所有入口必须映射到共同生命周期；允许某入口跳过不适用步骤，但必须记录原因，不能静默伪造完成：

RECEIVED → CONTEXT_BOUND → PLANNED → AUTHORIZED → ASSIGNED → EXECUTING ↔ HANDOFF → VERIFYING → AWAITING_APPROVAL → DELIVERED

终态及控制状态：FAILED、BLOCKED、CANCELLED、TIMED_OUT、PARTIALLY_DELIVERED。恢复必须产生新事件并引用原任务/步骤，不得覆盖历史。

关键规则：
- 任务先绑定项目、用户、资源范围和权限，再允许 Agent 规划/执行。
- 计划包含步骤 ID、依赖、负责 Agent、所需 Capability、风险、预期证据和停止条件。
- 每次分配/交接记录发送方、接收方、任务范围、上下文引用、已完成/未完成项、剩余预算/截止时间和交接原因。
- 接收 Agent 必须显式接受或拒绝交接；不得仅凭共享聊天记录推断已接手。
- 工具/模型调用属于任务步骤，必须带同一 task_id、correlation_id、agent_run_id 与授权上下文。
- Reviewer 必须与被审查执行主体可区分；高风险动作不得由执行 Agent 自我批准。
- 取消、超时、预算耗尽、授权撤销和失败必须传播到子任务及运行中的工具；无法即时停止时记录 stop_pending 与最终结果。
- 状态迁移由服务端校验；非法、越权或重复迁移拒绝并审计。状态快照可缓存，但事件事实不可静默改写。

### 15.4 事件与交接约定

UEAP 不另造事件系统；所有动作写入第 3 节 Audit Event Schema，并使用第 14 节生命周期事件约定。建议统一动作族：task.received/context_bound/planned/authorized/assigned/accepted/rejected/started/progressed/handed_off/resumed/cancel_requested/cancelled/completed/failed/blocked/timed_out；agent.run_started/run_completed/run_failed；review.requested/review_completed；orchestration.decision/stop_reason。

事件必须记录状态迁移前后值、Actor、授权判定、关联 ID、时间、结果与证据引用。敏感上下文通过受权限保护的引用传递，不在交接事件中复制凭据或无界对话全文。

### 15.5 入口接入点与渐进覆盖

- **AgentOS 入口适配器**：Web Chat、Feishu、Code Mode/Code Assist、OpenAI-compatible API、Dify、Scheduled Tasks、Issue/Cron 将请求规范化为 Task Envelope；保留各入口协议，不强迫共用一个 HTTP endpoint。
- **Team Orchestrator**：消费已授权任务与计划，负责分配、并发、交接、等待、取消、恢复和停止。
- **Workbench**：把项目/仓库/ref/Manifest/allowed_paths、临时分支、Diff、checkpoint、测试、Preview、PR、merge/deploy 作为可追踪任务步骤。
- **Model & Runtime Gateway / Tool Hub**：每次模型、Runtime、MCP/API/Connector 调用继承任务与授权上下文，返回结构化结果与证据。
- **Knowledge & Observability**：记忆读写、知识引用、成本/质量观测关联同一任务；不得将未经验证的 Agent 推断写成事实记忆。

旧入口在适配前标记 LEGACY_UNBRIDGED，并记录覆盖率、缺失字段与风险；不得声称全系统已统一。按一个现有 Workbench 代码 Agent 流程先完成端到端试点，再扩展其他入口。

### 15.6 复用现有底座与当前工程状态

优先复用 main 已有的 codeTaskRecord()/codeTaskLoad()、任务事件历史、task_id、父子运行关联、Manifest、不可变 checkpoint、Versioned Verification Result、Delivery Evidence、Actions Run 关联及现有权限/确认门禁。扩展既有任务记录和事件适配，不新建平行任务数据库。

当前代码初盘已确认上述底座部分存在，但 main 尚未证实具备完整统一 event_id、稳定 Actor/authorization_context/approval_id、跨入口 correlation_id、统一状态迁移校验和完整 Evidence Ledger。不得把 request_id、awaiting_approval 或现有任务 events 误称为完整 UEAP/Audit Core。

实施顺序：
- P0：协议与 Schema 版本；Task Envelope；Actor/授权上下文；task/correlation/parent/run ID 贯穿；服务端状态机；审批绑定；拒绝/失败/取消事件；高影响动作先审计后执行、fail-closed；覆盖率与反绕过测试。
- P1：Workbench 代码 Agent 端到端试点，关联模型/工具、分支、Diff、测试、Preview、PR、审批、merge SHA；独立 Reviewer 验证。
- P2：逐个接入其他 AgentOS 入口、Team Orchestrator、Tool Hub、Model/Runtime 与记忆入口；提供统一查询、覆盖率和恢复能力。
- P3：跨实现 Agent 协议互操作、质量评分、异常检测与审计完整性增强。

每阶段分别记录规划、实现、测试、真实运行、合并和部署；任何未接入入口均明确标记。UEAP 不改变 Workbench 十项硬约束、Workbench 14 项或 AgentOS UCK 的既有验收分母。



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


## 2026-12-06 — Audit Core 与历史治理成果的架构缺口映射

历史可复用的身份映射、Capability 门禁、Manifest、危险操作审批、任务历史和 Delivery Evidence 已映射到 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)。它们属于分散治理基础，不等于统一 Audit Core 已完整实现。当前 G0 缺口仍包括统一版本化事件写入、审计先写后执行、跨模块 correlation 查询、Evidence Ledger、拒绝/失败/取消/重试记录，以及审计存储故障 fail-closed。不得新建第二套任务存储或审计数据库；先复用现有模块并补统一适配和可验证接入。


## 2026-12-06 — ProviderAccount / AuthGrant 审计映射

用户自有多品牌 AI 账户是聚合体核心资源，必须纳入现有十个审计模块，不新增审计分母或第二套日志系统：

- **AG-01 身份与授权**：账户绑定/解绑、账户归属 user/tenant、OAuth consent、API Key/CLI 授权登记、scope 变化、刷新/过期/撤销、授权主体变化、拒绝与跨用户访问拦截。
- **AG-03 模型调用**：每次调用使用的 provider_id、非秘密 provider_account_ref、auth_mode、auth_grant_ref、model ID/version、Agent role/run、路由原因、预算/额度归属、耗时、费用估算、限流/降级/重试和结果。
- **AG-04 工具与外部连接器**：Provider adapter/CLI/Runtime 的来源、版本、授权能力、外部数据传递范围和执行结果。
- **AG-05 人工审批**：需要人工同意的账户绑定、授权 scope 扩大、账户共享/组织级授权和高风险数据外发，审批必须绑定精确 ProviderAccount/AuthGrant/scope/operation fingerprint。
- **AG-09 系统配置与治理**：账户默认路由、模型白名单、预算/额度阈值、自动回退规则和 Provider adapter 配置变更。
- **AG-10 审计完整性**：审计查询和导出受独立授权；绝不记录 OAuth Token、API Key、密码、Cookie、refresh token、私钥或原始 Authorization header。

事件 Schema 可增加非秘密字段 provider_id、provider_account_ref、auth_grant_ref、auth_mode、credential_ref、billing_owner_ref、routing_reason、fallback_from_account_ref。Provider Credential Store 必须强制加密、支持密钥版本与轮换；密钥缺失/解密失败时 fail-closed，绝不回退明文。现有 Feishu fsUSeal() 的可选加密模式不满足该要求，不可直接复用。字段必须是服务端解析/生成的引用，不能信任客户端提交的 account/user 字段；credential_ref 不得可反查秘密值。审计记录账户切换、授权拒绝、额度耗尽、授权失效和 fallback 结果，确保能够回答“谁的哪个账户，在何种授权下，被哪个 Agent 用于哪次模型调用”。


## 2026-12-06 — P0–P7 与 AG-01～AG-10 依赖映射补充

权威逐项交叉台账见 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md) 第 10 节。本文件第 7 节的“产品模块→审计项”是责任归属映射；第 10 节台账进一步明确每个 AG 项的 P 阶段、代码证据对象和最低验收标准。两层映射不可混为一张完成清单。

依赖顺序：P0 身份/任务/授权/审计事件契约先建立；P2 ProviderAccount-aware Model/Runtime Gateway 消费可信账户与授权；P1 Orchestrator 在已授权模型/Agent/Runtime 上完成跨品牌分工与交接；P3 Tool Hub、P4 Workflow 分别提供受控工具和可恢复任务执行；P5 Trust 对全部阶段持续强制；P6 Knowledge/Observability 贯穿记录证据；P7 只在真实互操作闭环后抽象生态协议。P1 与 P2 的产品路线优先级仍服从 CORE-CAPABILITY-ARCHITECTURE.md，以上是安全/技术前置依赖，不重写产品优先级。

Workbench 十项硬约束仍是独立分母。AG-01～AG-10 的映射不代表 Workbench 任一项自动销项；尤其 Workbench 第 3 项必须按专项账本核验服务端授权、资源范围、任务绑定、默认拒绝和绕过防护。


## 2026-12-06 — Local Runtime implementation evidence overlay

PR #978 now supplies partial P0/P2/P5/P6 evidence: encrypted local Ed25519 runtime identity; explicit-account pairing; signed runtime claim/ack; local SIWC invocation; encrypted pending acknowledgement recovery; and DO events for ack, expiry, cancellation and revocation. Exact source/test SHA `6c5ef57d967d41edebaa3ee3f214a1345865f746`, Run #47588693227: L1 254/254, L2 723/723, L3 PASS, L4 ENVIRONMENT_BLOCKED, installation freeze SUCCESS.

This does not close AG-01/03/05/07/10:
- AG-01/07 still lack UEAP task/project/correlation/agent-run and runtime grant binding.
- AG-03 lacks AgentOS/Model Gateway dispatch into Local Runtime.
- AG-05 lacks server-authoritative approvalRef + operation fingerprint + policy-version binding; current enqueue consent is owner-authenticated `user_approved` plus short-lived consent ID.
- AG-10 local DO events are not integrated into unified Audit Event Core/Evidence Ledger or cross-module evidence queries.
- L4 Preview, real provider account/model and device acceptance remain open.


---

## 2026-12-06 — P7 publisher, Scenario Agent and marketplace governance mapping

Third-party Agent publishing is within the existing P7 final vision. It introduces no new audit module or denominator. Reuse AG-01–AG-10 and the existing Audit Core.

Required governance coverage:
- **AG-01 Identity & authorization:** publisher identity and ownership; user/tenant identity; install/uninstall; account/grant ownership; scope consent, renewal, expiry and revocation.
- **AG-02 Task lifecycle:** Agent package/version and publisher bound to task, project, run and handoff; preserve parent/child run lineage.
- **AG-03 Model invocation:** record non-secret provider/account/grant references, selected model/runtime, routing reason, Agent/package version, budget owner and outcome; enforce the user's BYOA grants.
- **AG-04 Tool/external connector:** publisher provenance, tool source/version/license, requested capability, resolved grant and data egress scope.
- **AG-05 Human approval:** bind high-risk data access, external communication, financial/legal/health-related side effects and permission expansion to an authoritative approval reference, exact operation fingerprint and policy version.
- **AG-06 Delivery/evidence:** preserve package version, inputs/outputs references, validation/evaluation results, approvals, execution evidence, rollback and delivery status.
- **AG-07 Project/resource isolation:** bind package execution to authorized project/resource IDs and task scope; reject cross-tenant and out-of-scope references.
- **AG-08 Agent/runtime behavior:** isolate execution, enforce resource/network limits, cancellation, timeout, dependency integrity and recovery.
- **AG-09 Policy/configuration:** record review status, allow/deny decisions, capability policy, ranking/placement policy and emergency disable changes.
- **AG-10 Audit integrity:** append tamper-evident lifecycle events for submit, validate, sign, publish, discover, install, grant, execute, update, revoke, uninstall, takedown and payout/refund; keep secrets and raw credentials out of evidence.

A publisher's Manifest, signature, paid verification badge, rating or marketplace listing is never an authorization grant. Runtime authorization must be re-evaluated at execution time using server-authoritative identity, task/project binding, policy version and active user grants. Missing evidence, invalid signatures, revoked releases, scope mismatch, stale approval or audit write failure must fail closed for protected operations.

Commercial ranking, sponsored placement and certification must be transparent and must not imply that payment buys elevated execution permissions or a security guarantee. Marketplace seller onboarding, revenue share, payout, refunds, tax and disputes require separate Billing & Entitlements and jurisdiction/provider acceptance; no particular commission or certification price is approved.


---
