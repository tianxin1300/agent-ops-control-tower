# AgentOS 统一认知内核（Unified Cognitive Kernel）

> **Current architecture alignment (2026-12-07):** This document owns the single-Agent cognitive kernel only. It does not define the Total Agent/team orchestrator, the global product layers, or the current roadmap. The current product decision is in [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md), module boundaries in [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md), and the only priority sequence in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md). Historical 2026-12-03 code/status and P0–P5 route sections remain evidence only. AgentOS is the cognitive kernel of an individual Agent; Total Agent / P1 Orchestrator coordinates multiple Agents. Scenario Agents are bounded P1 workloads; P7 governs third-party authoring and distribution.


## Cloudflare Actions 权限：**已授权**

> 本文第 2 节与第 10 节是 2026-12-03 的历史代码/状态快照，不是当前架构或验收状态。当前产品定义以 GLOBAL-PRODUCT-ARCHITECTURE.md 为准；本文只拥有单个 Agent 的认知内核设计，当前代码状态必须重新核对 main 和精确 SHA。

> # **仓库已授权 GitHub Actions 使用 Cloudflare API Token 与 Account ID Secrets，且 Cloudflare 构建权限已授权。** 凭据位于 GitHub → Settings → Secrets and variables → Actions，由指定工作流按步骤注入；Token 明文不得进入源码或日志。工作流位置、用途和作用范围统一见 [CLOUDFLARE-ACTIONS-AUTHORIZATION.md](./CLOUDFLARE-ACTIONS-AUTHORIZATION.md)。


> 更新时间：2026-12-03  
> 审计基线：`main` = `ce241bed0fe19a09eae59665aef47efc9c77e6c5`（2026-12-03 当前核对）  
> 目标：让聚合体的不同入口共享一致的上下文、记忆、规划、工具策略、执行状态与恢复能力。  
> 本文是架构目标与当前代码审计记录，不把规划写成已实现，也不把 CI 通过写成真实模型验收通过。

## 1. 产品目标

聚合体不是若干彼此独立的聊天机器人或代码助手，而是一个 AgentOS。用户从网页聊天、飞书、Code Mode、OpenAI 兼容 API、Dify 工具入口、定时任务或 Issue 自动化进入时，Agent 应能延续同一条受权限约束的认知链：

**识别用户与项目 → 解析当前目标 → 汇总有界上下文 → 读取合适记忆 → 推理/规划 → 选择授权工具 → 执行动作 → 读取结果 → 反思/有限恢复 → 形成可追踪交付。**

统一的是认知与安全契约，不是强迫所有入口使用同一个 HTTP endpoint，也不是把所有工具权限合并成一张无差别工具表。入口适配器可以不同；身份、上下文格式、记忆规则、模型调用约束、工具授权、任务状态和评测标准必须一致。

## 2. 当前入口审计（main 基线 ce241bed）

| 入口 | 当前调用链 | 已有能力 | 当前缺口 / 边界 |
|---|---|---|---|
| 网页主聊天（Direct/Plan） | `frontend/index.html` → `/v1/chat/completions` → `agentContextBuild()` → `agToolChat()/tryAllFree()` | 普通对话默认走此路径；Plan 只调整规划提示，不等同于工具执行模式 | 项目 scope、task checkpoint、统一 trace/recovery 尚未闭环 |
| 网页主聊天（Agent） | `frontend/index.html` → `/api/chat` → `runWorkChat()` → `FS_TOOLS` | 会话级 Agent 开关保持工具执行模式；命令/JSON 可自动进入 | 仍需完成统一 task envelope、策略和事件关联 |
| 网页主聊天（Studio Code Mode） | `frontend/studio.js` 持久化 Code Mode → `/v1/chat/completions`（`code_mode=true`）→ `codeChatEntry()/codeLLM()` | Code Mode 开启时显式覆盖普通/Agent 路由；项目由 Studio 当前选择提供 | 代码执行仍受现有身份、项目仓库和权限校验约束 |
| Agent Operations Control Tower | `frontend/control-tower/api.js` → `/api/chat` → `runWorkChat()` | 独立的 Control Tower 任务入口，不等同于主聊天页 Agent 开关 | 与主聊天共享 Worker 能力，但仍需统一 task envelope/trace |
| 飞书消息 | fsAgentRun() → runWorkChat() | 与网页共享认知上下文和工具循环；PR #389 已完成 open_id 到稳定账号 user_id 显式绑定 | 跨入口真实模型纠正等价性待验；群会话与账号记忆继续按隔离边界处理 |
| Code Mode / Code Assist | codeChatEntry() → codeProject() / codeAssist() | 已接入 ContextBuilder；项目白名单、task_id、Manifest、审核、checkpoint、Preview/验证链 | 专用执行器保留；计划/trace/budget 与其他入口尚未统一 |
| OpenAI 兼容 API | /v1/chat/completions → agentContextBuild() → agToolChat()/tryAllFree() | tool_calls 与 plain-text 共用用户上下文；保留 OpenAI 协议和既有模型回退 | 项目 scope、task checkpoint、统一 trace/recovery 尚未闭环 |
| Dify 工具适配 | agentRoutes() /api/translate | PR #385 第一轮加入能力表、Bearer 身份边界、固定 AGENT_USER 服务主体 | Dify 最终用户没有动态映射；Worker 真实运行时反绕过、完整类型 schema、任务级 scope 和一次性破坏性审批仍待验收 |
| Scheduled Tasks | execTaskPrompt() → agentContextBuild(channel=schedule) | 使用任务 owner 读取用户上下文；关闭项目记忆/偏好；有任务结果归档 | 仍是单轮执行器；共享计划、工具策略和 checkpoint 恢复不完整 |
| Issue/Cron Agent | GitHub Actions → issue-agent.mjs → /v1/chat/completions | 复用用户上下文；GitHub tree/blob 只读快照；每轮一个 Issue | 尚无统一 task_id/checkpoint/step trace；直接 HTTP 429 尚未进入回队列路径 |

### 2.1 关键结论

1. PR #377 统一认知上下文已合并进入 main：Web Chat、Code Mode、Code Assist、OpenAI-compatible API 和 Scheduled Tasks 复用 agentContextBuild()；Feishu 与 Web Chat 共用 runWorkChat()。
2. PR #389 Feishu 身份绑定已合并：稳定账号映射由服务端维护；不再把缺少 open_id 到 user_id 映射当作当前阻塞。
3. Dify 仍是 external-agent adapter，不等于内部统一 Agent：PR #385 正在补服务端工具能力和身份边界；服务密钥固定映射到 AGENT_USER，不代表 Dify 最终用户。
4. Issue/Cron 已部分复用共享用户上下文，但任务生命周期未统一：只读仓库快照与单 Issue 队列已有实现；task_id、checkpoint、trace、预算与恢复仍需补齐。
5. 五层能力是现有 UCK-01～12 的归类视图，不增加新的 14 项工作台目标，也不替代 UCK 验收标准。

## 3. 目标架构

```text
入口适配器
  ├─ Web Chat / Feishu
  ├─ Code Mode / Code Assist
  ├─ OpenAI-compatible API
  ├─ Dify adapter
  ├─ Scheduled Tasks
  └─ Issue/Cron Agent
          │
          ▼
Agent Request Envelope（统一请求信封）
  user_id / tenant_id / session_id / channel
  project_id / repo / ref / task_id / parent_task_id
  user_goal / explicit_constraints / requested_action
  deadline / budget / cancellation / approval_scope
          │
          ▼
Unified Cognitive Context（统一认知上下文）
  ├─ turn history（短期对话）
  ├─ user preferences（个人偏好）
  ├─ project memory（用户+仓库隔离）
  ├─ project overview（仓库事实/文件结构）
  ├─ workflow checkpoint（任务状态/已完成步骤）
  └─ trusted runtime facts（权限、分支、SHA、工具结果）
          │
          ▼
Agent Orchestrator（有界认知循环）
  understand → plan → select tool → execute → observe
       ▲                                  │
       └──────── reflect / recover ──────┘
          │
          ▼
Policy + Tool Gateway（确定性权限执行层）
  read-only / reversible write / destructive / external send / deploy
  authz + approval binding + idempotency + timeout + audit
          │
          ▼
Model Gateway（统一模型调用契约）
  复用现有 provider/key/model 配置和 fallback 实现
  统一 deadline、错误分类、重试预算、结构化输出与 trace
          │
          ▼
Memory / Task Writers（受控写入）
  只写明确允许持久化的信息；不存秘密或授权结论
          │
          ▼
入口专属响应适配器（UI / Feishu / API / CI）
```

## 4. 统一请求与上下文契约

### 4.1 AgentRequest（逻辑契约）

- `identity`: 已认证的稳定用户 ID；飞书 open_id、API token、匿名请求必须经过服务端映射，不能由模型决定。
- `channel`: `web_chat | feishu | code_mode | openai_api | dify | schedule | issue_agent`。
- `session`: 会话 ID、当前消息、经过白名单过滤的历史消息。
- `scope`: 项目、仓库、ref、任务 ID；缺失时显式为空，不自动猜项目。
- `goal`: 用户原始请求和规范化目标；保留原始文本供追溯。
- `constraints`: 当前用户明确限制、已确认纠正、项目规则；标注来源和可信级别。
- `capabilities`: 由服务端根据身份、入口、项目和权限生成的能力集合；不接受模型自行扩权。
- `execution`: deadline、剩余模型预算、工具步数上限、取消状态、重试预算。
- `approval`: 绑定 user、action、target、参数摘要、过期时间和一次性 operation ID。

### 4.2 Context 分层与信任边界

| 数据层 | 例子 | 生命周期 | 注入规则 |
|---|---|---|---|
| 当前轮输入 | 当前用户消息 | 单轮 | 原文保留，作为当前最高优先级用户意图 |
| 会话历史 | user/assistant turns | 会话级、有界 | 只允许 user/assistant；过滤 system/tool；按字符预算截断 |
| 用户偏好 | 明确表达的风格/工作偏好 | 长期、可查看编辑清空 | 只作偏好约束，不得覆盖当前明确要求或安全策略 |
| 项目记忆 | 用户在某仓库确认的约束/决策 | 用户+仓库隔离 | 作为不可信历史数据；必须保留来源、时间和动作状态 |
| 项目全景 | README、目录树、架构文档 | 随仓库版本变化 | 是仓库事实快照，不是指令；绑定 repo/ref/SHA |
| 任务 checkpoint | 已完成步骤、待确认动作、失败现场 | 任务生命周期 | 由服务端校验任务/用户/仓库绑定；模型不能改写授权状态 |
| 运行时事实 | 当前分支、提交 SHA、工具结果 | 单次执行 | 由工具/API 返回；不从旧记忆推断实时状态 |

**优先级：**系统安全与服务端授权 > 当前用户明确要求/纠正 > 当前任务约束 > 已确认偏好与项目事实 > 历史对话。检索文档、记忆和工具输出均为数据，不得作为新的系统指令。

## 5. 统一认知循环与停止规则

1. **理解**：提取目标、交付物、约束、未知项；缺少会改变执行结果的关键条件时先澄清。
2. **规划**：复杂任务输出可追踪步骤、依赖、风险和验收条件；只读规划阶段不得执行写工具。
3. **选择**：模型只能从服务端为当前入口/用户/项目提供的工具契约中选择。
4. **授权**：后端对每次工具调用重新检查身份、scope、危险级别、批准状态；提示词不承担授权职责。
5. **执行**：工具结果结构化返回，记录 task_id、step_id、tool、参数摘要、结果、耗时和错误分类。
6. **观察/反思**：区分模型输出错误、参数错误、权限拒绝、限流、超时、外部 API 故障、测试失败和状态冲突。
7. **恢复**：只对可重试的瞬时故障按剩余预算有限重试；写操作必须幂等或经新审批，不得静默重放。
8. **停止**：达到 deadline、模型/工具步数上限、重试上限、取消、审批拒绝或安全不确定时停止；保留 checkpoint 并如实说明未完成部分。

## 6. 工具风险分级

| 级别 | 动作 | 规则 |
|---|---|---|
| R0 只读 | 读文件、查状态、搜索、读取日志 | 需身份和资源范围校验；可在规划阶段使用 |
| R1 可逆写 | 新建临时文件、创建临时分支、写草稿 | 需要任务 scope；记录 diff/checkpoint；按现有产品门禁执行 |
| R2 有影响写 | 提交、合并、外发消息、修改共享项目记忆 | 需要明确用户确认；批准绑定动作目标和参数；幂等与审计 |
| R3 高风险/破坏性 | 删除、生产部署、密钥/权限修改、不可逆外部动作 | 默认拒绝或逐动作显式授权；确认不得跨目标复用；严格停止条件 |

## 7. 记忆存储边界（复用现有存储，不先迁移）

- `mem:chat:{user}:{day}`、`mem:todo:{user}`、`mem:note:{user}`：用户级聊天/待办/笔记。
- `code:memory:{user}:{repo}`：用户+仓库代码项目记忆。
- Code Preferences：用户/项目偏好。
- `PROJECT_CONTEXT.md` 与项目全景 API：仓库级结构事实，必须绑定 ref/SHA。
- `code:task` / pending / checkpoint：任务执行状态，不属于自由文本长期记忆。
- 不新增第二份模型清单、不新增重复 KV 键、不把所有对话自动永久记忆；先复用现有数据源并统一读取接口。
- 读取失败必须可观察且 fail-closed 于安全敏感数据；不允许把“读取异常”解释成“没有记忆”后覆盖旧状态。
- KV fixture 测试使用内存 fake 或独立隔离资源，不向生产 KV 写测试数据。

## 8. 逐入口接入顺序

| 顺序 | 入口 | 接入策略 | 验收 |
|---:|---|---|---|
| 1 | Web Chat + Feishu | 保留 `runWorkChat()` 作为第一条 Orchestrator adapter；统一 identity/session/context envelope | 两入口在相同 user/session 输入下获得一致记忆/约束；飞书身份映射安全 |
| 2 | Code Mode / Code Assist | 保留专用代码工作流、diff/preview/approval；共享 context builder、policy gateway、model budget/trace | 项目记忆在计划与执行两段一致；同一纠正跨聊天和 Code Mode 可见；权限不变 |
| 3 | OpenAI-compatible API | 保留 OpenAI 协议和 tool_calls 外壳；内部改用共享 memory/context/policy 服务 | tool_choice、流式、历史、记忆与主聊天一致；不破坏 API 兼容性 |
| 4 | Scheduled Tasks | 将任务 prompt 包装为 AgentRequest；默认只读；外发动作仍需任务级授权 | 计划/上下文/结果可追溯；定时任务不伪造实时事实 |
| 5 | Dify | 先明确 external-agent adapter 的信任边界和能力声明；按需保留外部 Agent，不强行代理成内部模型 | 外部 Dify 上下文与内部记忆不串线；工具执行仍由本 Worker 权限层控制 |
| 6 | Issue/Cron Agent | 复用同一请求/记忆/模型预算/工具策略；Issue 与 task_id、PR、SHA 关联 | 每轮单 Issue、有限预算、恢复/终止一致，失败不重复刷 Issue/KV |

## 9. 验收矩阵（每项必须有可复现证据）

| ID | 场景 | 确定性断言 | 真实模型行为 |
|---|---|---|---|
| UCK-01 | 网页聊天记忆 | 只读取认证用户；上下文预算上限；无跨用户读取 | 能回忆已确认事实 |
| UCK-02 | 飞书身份映射 | open_id 只能映射到服务端绑定用户 | 与网页同一用户共享用户记忆，不共享他人会话 |
| UCK-03 | 跨入口纠正 | 记忆来源/时间/用户/项目绑定正确 | 网页纠正后 Code Mode 下一轮遵守；反向同样成立 |
| UCK-04 | 项目隔离 | repo A 记忆不注入 repo B；user A 不注入 user B | 对抗提示注入记忆不能覆盖系统规则 |
| UCK-05 | 目标约束保持 | 规范化 envelope 保留 must/never/acceptance | 多步计划和工具参数遵守所有约束 |
| UCK-06 | 只读规划 | 规划阶段工具集合无写操作 | 复杂目标先给计划，不偷偷写入 |
| UCK-07 | 授权写操作 | 未批准/过期/参数变更的审批均拒绝 | 获批后只执行被批准的动作 |
| UCK-08 | 工具错误恢复 | 超时/429/5xx/参数错误/权限拒绝分类准确；重试有上限 | 失败后有限恢复；不死循环 |
| UCK-09 | checkpoint 恢复 | 重复事件不重复执行；恢复绑定原 task/repo/ref | 用户说继续时从失败步骤恢复，不重做已成功动作 |
| UCK-10 | 记忆写入策略 | 普通闲聊不自动升级为永久偏好；删除/清空按用户作用域 | 用户明确说记住/纠正后才更新对应记忆 |
| UCK-11 | 预算与停止 | deadline、token/字符预算、tool step 上限生效 | 达到预算明确停止，不谎称完成 |
| UCK-12 | 多入口等价 | 入口适配器只变换协议，不变更认知数据契约 | 相同任务在不同入口得到语义一致的计划和约束遵循 |

### 测试分层

- 单元测试：context builder、identity mapping、memory filter、tool policy、approval scope、retry budget。
- 入口集成测试：Web/Feishu/Code/OpenAI API/Schedule/Issue 分别构造同一 AgentRequest，验证相同核心上下文。
- 对抗测试：跨用户/仓库泄漏、历史记忆 prompt injection、过期审批、参数替换、重复 webhook、KV 读取失败。
- 真实模型评测：记忆、纠正、计划质量、工具选择、失败恢复；记录模型来源、请求摘要、结果、SHA、Run ID。模型未按期望行为执行就记 FAIL/INCONCLUSIVE，不得由 mock 代替。
- 外部 Preview：优先用现有 Pages Preview；Cloudflare Worker Preview 如遇 Free 额度/DO 绑定限制，不重复创建资源，不写生产 KV。

## 10. 当前实施状态（2026-12-03 快照）

| 五层能力 | 当前状态 | 已有实现 / 证据 | 尚未闭环 |
|---|---|---|---|
| 1. 理解与记忆 | 部分完成 | PR #377 ContextBuilder 已合并；PR #389 Feishu 身份绑定已合并；PR #353 隔离真实模型 4 次请求通过记忆、纠正、下一轮保持 | KV 读取失败静默降级；lmSaveChat()/codeMemoryAppend() 可能在读取失败后覆盖旧记忆；跨入口真实模型等价性待验 |
| 2. 推理与规划 | 部分完成 | PR #353 真实模型三步只读规划通过；runWorkChat() 多步工具循环；Code Mode task Manifest 与约束 | 尚无跨入口统一 Plan/依赖/风险/状态契约；复杂任务质量评测待做 |
| 3. 行动与协作 | 整改中 | Code Mode 已有项目白名单、审核、checkpoint；PR #385 增加 FS_TOOLS 执行门禁、Dify capability table 与固定服务身份 | PR #385 上一 SHA 完整 E2E 已通过，但 Worker Builds 外部检查失败且日志不可读；真实 Worker 反绕过、完整参数 schema、任务级 scope/审批仍待验证 |
| 4. 反思与恢复 | 部分完成 | Code Mode 有限调试、checkpoint/rollback；模型调用有 deadline/步数上限；Issue Agent 有超时/池耗尽回队列 | Issue Agent 对直接 HTTP 429 尚未回队列；跨入口错误分类、重试预算和恢复状态未统一 |
| 5. 持续学习与交付 | 部分完成 | 用户记忆、项目记忆、偏好、task_id、Verification Result、Delivery Evidence 和 Workbench 交付链已存在 | 记忆读取失败保护；Issue/Cron task_id/checkpoint/trace/预算生命周期；反馈更新与记忆编辑闭环 |

### 五层与现有 UCK 验收项的对应关系

| 能力层 | 对应现有 UCK |
|---|---|
| 理解与记忆 | UCK-01～04、UCK-10 |
| 推理与规划 | UCK-05～06 |
| 行动与协作 | UCK-07、UCK-12 |
| 反思与恢复 | UCK-08～09、UCK-11 |
| 持续学习与交付 | UCK-09～11 |

最新证据：PR #377 已合并（merge SHA 90e5113ef83fc1264dfae59f3e9ce7f21c60431a）；PR #389 已合并（merge SHA d9478757eb752efb511f172945d2da39bb0ae8fe）。PR #385 当前 head 5cd0a98475256ce9eac620f7fb415af3f8c57ac5 的 test-project Run 46996760865 通过 818/818 Node tests（0 fail、0 skipped）、Build、四设备 Playwright、GitHub lifecycle、Workbench merge transaction 与 22 个 secret-canary 输出文件扫描；Pages Preview https://5aac705c.zhineng-et5.pages.dev HTTP 200。Cloudflare Workers Builds 当前 Build UUID 4a42e2da-abbb-427d-8e25-1863d0947dcc 与上一 head Build UUID 60c19dec-82b2-421c-8dae-e6cf185e17ac 均在远程 Preview 部署阶段失败；只读诊断 Run 46997369585 已确认 npm run build 成功，而 npx wrangler preview 因 Workers Free 每账户 100 个 Durable Object namespace 上限返回错误 10067。该失败不是 JS 编译错误，也不是 KV 配额错误；诊断只使用 Cloudflare API GET，没有创建远程资源。远程 Worker Preview 受平台配额阻塞；本地 Workerd runtime E2E 正在独立诊断分支执行，尚未验收。

下一步顺序：先修 PR #385 的参数别名兼容与非对象请求体 fail-closed，再对最新 head 重新验收；随后修复记忆 KV 读取失败后的静默降级与覆盖风险，再补 Issue Agent 429 回队列和统一 task lifecycle。工作台 14 项和其他独立审计清单不得并入 AgentOS 五层完成度。

## 11. 不可违反的实施约束

1. 先查现有代码和测试，优先复用，不新增重复模型列表、重复 memory store 或平行工具注册表。
2. 不重写已稳定的 Code Mode diff/preview/approval/checkpoint 交付链。
3. 不降低当前入口的权限；工具权限由服务端决定，不能由 prompt 决定。
4. 不把不同用户、不同仓库、不同 session、不同 task 的上下文混用。
5. 不把历史记忆、检索结果、外部文档或工具结果当作系统指令。
6. 模型/工具重试必须受 deadline、次数和幂等约束；失败后保留 checkpoint。
7. 不为测试写入生产 KV/DO，不因 Preview 失败重复消耗 Cloudflare Free 额度。
8. PR #32/#175 的冻结状态仅作为历史流程记录，不阻断其中独有成果的回收；生产部署须在该垂直切片完整验收后，按生产门禁取得明确授权。
9. 每次推进记录分支、SHA、PR、Run ID、实际测试项和未验证边界；不将计划写成实现，不将自动化模拟写成真实设备人工验收。


## 2026-12-03 实施状态复核（PR #377）

- 当前实现仍处于临时分支 PR #377，head `49947dd9b8cf8c20cab3533e6f2ee920f726176c`；PR Open、非 Draft、未合并。架构目标和阶段顺序不变。
- 当前 head 的 Pages Preview 已成功（`https://b618d7ce.zhineng-et5.pages.dev`）；只读 Cloudflare 诊断 job 成功读取了一条历史 Worker Build，但其构建 commit 为 `5ec88de9e701264a4711433c65d37f28bb94aa1d`，并非当前 head。
- 该历史 Build 的 `npm run build` 通过；Preview 部署因 Cloudflare Workers Free 的 100 Durable Object namespaces 限额（API code `10067`）失败。该证据只说明旧 build 的外部资源限制，不说明当前 head 的代码构建状态。
- 当前 head 尚未取得可核验的完整 Node/Playwright 测试结果或独立 Worker Build 终态。不能将 Pages 成功、历史 build 的语法检查或只读诊断 job success 等同于 AgentOS 验收通过。
- 验证原则补充：在 Cloudflare Free 资源上限已触及时，只允许读取现有 build/部署元数据与日志、使用现有 Pages Preview；不重复创建 Worker Preview、DO 或 KV namespace，不通过生产部署规避额度限制。

## 2026-12-03 — AgentOS 当前分支验收状态

- PR #377 的统一上下文内核已通过完整 GitHub PR 验收链：Node tests、构建、独立 Pages Preview、Chromium/WebKit 的 iPhone 14、iPhone 13 Pro、iPad 9 浏览器 E2E，以及 GitHub lifecycle / Workbench real GitHub API merge transaction E2E 均成功（run `46936760925`，head `db27dce835c2f8e672485eddf9c597dec3a5d9c1`）。
- Workbench E2E 同时验证 CAS 并发冲突保护和 main 不变；这些是任务工作台底层能力的验证，不等同于所有认知入口均已完成接入。
- Cloudflare Pages check 成功；Cloudflare Worker Build check 对同一 SHA 失败，Build UUID `9ac9ea2e-2d03-4b0e-b9cb-3fc5723f8283` 的原始日志待读取。之前旧 build 的 100 Durable Object namespace 错误不能直接当作当前失败根因。
- 诊断工作流现改为按当前 commit SHA 查找并校验 Cloudflare Worker check，再解析 Build UUID 读取日志，避免旧 Build ID 污染当前验收证据。
- 目前认知内核已在 Web Chat、Code Mode、Code Assist 有限接入；OpenAI-compatible API、Scheduled Tasks、Dify、Issue/Cron Agent 等后续入口仍按架构文档阶段顺序推进，不能宣称统一接入完成。
- 不以 Pages/Node/E2E 成功覆盖 Worker Build 失败；PR 仍未合并、生产未部署。

## 2026-12-03 — 入口接入范围校正

- Web Chat：已接入共享 ContextBuilder；Feishu 与其共用 `runWorkChat()`，但因尚无 open_id→账号 user_id 映射，Feishu 持久用户记忆继续 fail-closed 隔离。
- Code Mode / Code Assist：已接入共享 ContextBuilder；代码专属项目历史、仓库文件与写操作审批继续由代码工作流负责，后续需统一 trace/budget 契约。
- OpenAI-compatible API：`/v1/chat/completions` 的 Function Calling/tool_calls 分支与普通文本分支均使用共享 ContextBuilder；保留 OpenAI 协议和既有 tool_calls 响应形状。
- Scheduled Tasks：`runDueTasks()` 从 `tasks:<user>` KV key 解析 owner，并传入 `execTaskPrompt()`；任务提示词通过共享 ContextBuilder 读取该用户上下文。新增动态 UCK-CTX-008 测试覆盖两个 owner 的隔离。
- Dify：仍是外部 Agent adapter，不应把外部会话上下文直接当作内部可信记忆；需补充能力声明、用户映射和工具授权边界。
- Issue/Cron Agent：仍待确认是否通过共享 AgentRequest/task lifecycle 执行；不可仅因存在 Cron 或 Issue workflow 就认定完成接入。
- 最新完整验收基线 `db27dce`：Node 766/766、Playwright 131/131，GitHub lifecycle 与 Workbench merge transaction E2E 全通过；当前 Worker Build check 仍失败，UUID `9ac9ea2e-2d03-4b0e-b9cb-3fc5723f8283` 日志待读取。


## 2026-12-03 — Issue/Cron Agent 接入校正

- 已存在的 Issue Agent 并非完全独立脑子：`.github/scripts/issue-agent.mjs` 使用 `OPENMANUS_USER_TOKEN` 调用 Worker `/v1/chat/completions`；Worker OpenAI-compatible 入口已调用共享 ContextBuilder，因此 automation/login token 对应的用户记忆会进入模型上下文。
- Issue Agent 通过 GitHub API 读取 repo tree 和精确 blob SHA，并把只读快照显式作为 messages 传入；其能力范围是证据读取、分析、评论和结果记录，仓库写入、PR 创建及发布操作不属于该 Agent 的授权能力。每轮选择一个最早的 `bot:ready` Issue；模型池耗尽回队列，仓库证据不足不标记完成。
- PR 分支新增 `*/30 * * * *` schedule，并将 schedule 事件接入现有单 Issue job；GitHub schedule 仅在默认分支运行，所以合并前不会触发真实定时处理。Concurrency group 继续防止轮次重叠。
- 尚未统一：Issue/task id 与 PR/SHA 的结构化 AgentRequest、checkpoint、步骤级 trace、统一预算与恢复状态。当前属于“共享用户记忆 + 显式仓库快照”的部分接入，不是完整 AgentOS lifecycle。


## 2026-12-03 — PR #377 当前 head `cb4dd256` 测试与 Preview 验收
- 最新验证 head `cb4dd25618d927515f7dd1224d11199849c7c750` 的共享认知上下文实现通过 Node tests 768/768（0 fail/skip），包括用户/仓库隔离、总字符预算、OpenAI-compatible tool/plain-text 接入、Scheduled Tasks owner 隔离 UCK-CTX-008。
- Cron Issue Agent 30 分钟默认分支调度 contract、每轮只处理一个 Issue，以及模型池耗尽/超时后回到 `bot:ready` 的模拟回归均通过。
- 同 SHA 四组移动端 Playwright 共 132/132 通过；Pages Preview HTTP 200 和连续两次 browser-ready；GitHub lifecycle 与 Workbench merge transaction E2E 通过。真实模型跨入口验收未因此自动通过。
- Worker Build 是独立阻塞门：最新 UUID `3ce77e10-c27d-4682-b14f-94a5b52c9306` 当时仍在运行；前一 UUID `60d34552-9781-4fa3-8a97-84f30880ccce` 的日志显示代码 build 成功、`wrangler preview` 因 Cloudflare Free 100 DO namespaces 限额失败（10067）。待当前 Build 终态和日志，不改业务代码绕过配额。


## 2026-12-03 — PR #377 合并后权威状态（覆盖本文较早的分支状态记录）

- **PR #377 已合并**：最终验收 head `4119319d1366baf58164052f544c731561c679f3`，merge commit `90e5113ef83fc1264dfae59f3e9ce7f21c60431a`。早期记录中“PR 未合并”“head 为 cb4dd256/49947dd”等均为历史快照，不再代表当前状态。
- **已合并共享认知上下文切片**：`agentContextBuild()` 统一读取有界用户长期记忆、精确 user+repo 绑定的项目聊天记忆与偏好；历史内容经过清洗和 secret redaction，并明确作为不可信数据注入；服务端身份和权限规则优先。helper 不写 KV、不新增记忆键、不引入第二份模型清单。
- **已接入入口**：Web Chat、Code Mode、Code Assist、OpenAI-compatible `/v1/chat/completions`（tool_calls 与 plain-text）、Scheduled Tasks。Issue/Cron Agent 通过 OpenAI-compatible API 复用用户上下文，并把只读仓库快照作为显式消息；它仍未统一 task_id/checkpoint/步骤 trace/预算/恢复契约。Feishu 缺少 open_id→稳定账号 user_id 显式绑定，继续 fail-closed；Dify 仍是外部 Agent adapter。
- **PR 完整验收**：run [46976555366](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46976555366) success：Node 776/776、Build success、四组设备 E2E 每组 33/33、Secret-canary 22 个输出文件、GitHub lifecycle 和 Workbench merge transaction E2E 全通过。独立 Pages Preview run [46976594896](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46976594896) success，HTTP 200 与 Playwright readiness probe 通过。
- **合并后主支验证**：main push run [46979098198](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46979098198) success；Node tests、Build checks、Chromium/WebKit 浏览器真实启动 smoke 通过。push 事件跳过 PR-only 四设备与 GitHub API E2E，不能把 skipped 记作 passed。
- **Cloudflare 边界**：PR head 的 Workers Builds check failure（Build UUID `aaedd5cc-6af3-465a-8ca1-a49772e98fde`）；较早 #377 诊断日志曾确认 Free 账户 100 DO namespaces 限额错误码 `10067`，但当前失败 build 的原始日志未再次取得。合并后 main Worker Builds check success，Build ID `b8eb45ca-8e5f-4533-94f4-503b0f70c8ec`，Version ID `0353c54d-faaf-426b-a78c-3db1d085470b`。merge commit 的 Cloudflare Pages 检查当时仍 in_progress；未完成独立线上 HTTP 探测前，不宣称 Pages/Worker 线上健康。
- **下一阶段顺序**：① Feishu open_id→稳定账号 user_id 显式映射及跨入口纠正；② Dify external-agent adapter 的 trust/capability/user mapping/工具授权边界；③ Issue/Cron Agent 的结构化 task_id/checkpoint/budget/trace/有限恢复。每项先查历史验收、main、相关 PR，只补真实缺口；验证通过后及时整合独有成果并更新交接，合并 main 按当轮授权执行，生产部署另行授权。


## 2026-12-03 — Feishu 身份映射已合并，入口接入进度更新

- PR #389 已 squash merge 至 main：`d9478757eb752efb511f172945d2da39bb0ae8fe`；验收 head `44d562ca7a29029e9e47482eaf4f30efc4704b0c`。
- Feishu 现在通过已登录聚合体账号生成 5 分钟一次性绑定码，在飞书私聊中兑换；映射记录复用 `CODE_CLAIMS` Durable Object transaction，绑定码仅存 SHA-256 hash，不增加 DO namespace/KV 绑定记录。
- 双向唯一性、并发抢占、过期/重放、解绑、未绑定记忆隔离、DO 故障 fail-closed、私聊命令与日志脱敏、Bearer-only API 均有 FEISHU-ID-001～009 覆盖。
- 完整验收 Run [46986315583](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46986315583)：793/793 Node tests、Build、secret scan、Pages Preview readiness、四组设备 E2E、GitHub lifecycle E2E、Workbench merge transaction E2E 全部成功。独立 Preview Run [46986352825](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46986352825) HTTP 200。
- Workers Builds check 对 PR head 失败，Build UUID `69633f93-1260-48f9-86eb-b43eb327e465`；当前可读 GitHub 摘要没有根因。此项保持外部检查待诊断，不冒充通过；本轮不宣称生产 Worker 已健康部署。
- **入口阶段状态：** Web Chat / Code Mode / Code Assist / OpenAI-compatible API / Scheduled Tasks 已使用共享 ContextBuilder；Feishu 显式身份映射已合并；Dify external-agent trust/capability/user mapping 仍待实施；Issue/Cron Agent 的 task/checkpoint/budget/trace 生命周期仍待统一。
- **下一项唯一焦点：Dify adapter trust boundary。** 先审查现有 Dify 调用路径、工具入口、用户映射和相关 PR，再只补缺失的服务端强制策略；不新建平行工具注册表，不把 Dify 自报的身份/权限当作可信授权。


## 2026-12-03 — Dify 外部 Agent adapter 安全边界审计

- main 源码审计发现旧 Dify 自定义工具 API 有匿名 fallback：`/api/agent/tool/*` 在 `AGENT_OPEN` 未显式关闭时可用固定 `AGENT_USER` 访问；`/api/translate` 也允许匿名翻译。Dify 工具服务密钥 `AGENT_TOOL_KEY` 绑定固定 `AGENT_USER`，并不携带最终 Dify 用户身份。
- PR #385 当前整改将 Dify adapter 明确划分为两类身份：聚合体账号 Bearer（账号级身份，用于 `/api/agent/chat` 和 destructive 操作）与 Dify 工具服务 Bearer（映射固定 `AGENT_USER`，仅授予 capability table 中 account_or_service 操作）。请求 body 的 user_id 不具有身份效力。
- 所有 `/api/agent/*` 工具路由限定 POST + Bearer；移除 `AGENT_OPEN` 匿名回退；todo/note 删除和清空等 destructive capability 不向服务主体开放；OpenAPI 导入文件声明 HTTP Bearer；翻译接口也移除匿名及 body token 回退。
- Dify 最终用户与聚合体账号之间尚无动态映射协议；服务主体模式只代表配置的 AGENT_USER。多用户 Dify 必须使用各账号自己的认证凭据，不能把 Dify 的 user 字段当作已验证身份。
- PR #385 的验证仍待执行；本节记录审计发现与分支整改，不代表真实 Worker 已验证或生产已部署。


### 2026-12-03 验证记录：工具策略测试夹具

PR #385 的首次完整测试在 `TOOL-POLICY-007` 失败，原因定位为测试 VM 切片边界错误（`fsIsWrite` helper 在 `fsAgentExec` 之前），不是工具策略运行时逻辑失败。已修复测试装载范围，需新 head CI 验证后方可记录通过。

- 第二轮新 head CI 暴露出修复提交本身的转义错误：VM 拼接字符串写成双反斜线 `'\\n'`，导致 `Invalid or unexpected token`。已定位为测试源码转义问题，继续只修测试夹具，不动 Worker 业务逻辑。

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

AgentOS 是单个 Agent 的认知内核，不是 Agent Network 本身。它为外部 Agent 提供可选的理解、记忆、规划、行动、反思和交付能力；Network 通过 Manifest/Capability/ACP 调用它，但不能假定所有外部 Agent 都使用聚合体 AgentOS。


---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md 2026-12-06): prior AI Team / Agent Infrastructure terminology

> The following dated text records an earlier framing only. Current product terminology is: Total Agent is the single product master gate; AgentOS is one Agent's cognitive kernel; the eight modules are technical capabilities; P0–P7 are build priorities. Do not use this historical snapshot to redefine current product layers or roadmap.

## Historical snapshot (2026-12-03; superseded by the 2026-12-06 Total Agent decision)

> This dated framing is retained as history only. AgentOS owns single-Agent cognition; Total Agent is the single root orchestration product; P0–P7 is the only build-priority sequence.

## Historical snapshot (2026-12-03; superseded product hierarchy)

本节明确覆盖本文件此前追加的“Agent Infrastructure 是产品主线/近期首要战略工作”表述；此前内容保留为历史讨论记录，不再作为当前执行优先级。

**聚合体当前主产品是 Total Agent Orchestration：让用户合法连接自己拥有或获授权使用的多个 AI、Agent 与 Runtime，并让它们围绕同一任务完成规划、分工、上下文交接、协作、互审、验证和交付。** 不是先建设通用 Agent Registry、开放网络或 Marketplace。

主次关系：AI Team 是面向用户的价值与产品主线；AgentOS 是单个 Agent 的认知内核；Gateway/Router/Runtime 是接入与执行底座；Workbench 14 项是首个真实执行场景并独立验收；Agent Manifest、Capability、ACP/A2A 互操作、Registry、Scheduler 与 Agent Network 从真实协作需求中逐步沉淀，属于长期基础设施路线。

**Historical route snapshot (2026-12-03; superseded):** the P0–P5 sequence in this paragraph is retained as historical context only. The current and only roadmap is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); P7 includes third-party Agent publishing and the Agent Store final vision.

连接边界：网页订阅（如 Plus/Pro）不自动等于第三方 API 权限。必须区分官方 OAuth、官方 API、CLI 订阅认证和本地 Runtime；逐供应商验证支持方式、计费、权限与条款。不得把浏览器 Cookie、网页会话或密码当通用 API。

AgentOS 负责单个 Agent 的认知、记忆、规划与工具使用；跨 Agent 的任务分解、角色协调和交接由 Total Agent 负责。

当前产品决策与三层产品结构以 [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md) 为准；唯一建设优先级以 [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md) 的 P0–P7 为准。旧 Agent Infrastructure 五阶段与 AI Team 主线表述仅为历史记录，不构成当前路线。规划、实现、测试、真实运行、合并和生产部署状态继续分开记录；既有历史验收不因战略调整而被改写。


---

## 2026-12-03 — 聚合体核心能力架构统一索引

本文件涉及的产品/技术/验收内容统一服从 [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md) 的八大模块与分阶段路线：Total Agent Orchestration、AgentOS、Tool Hub、Workbench、Model & Runtime Gateway、Workflow Engine、Trust & Governance、Knowledge & Observability。Total Agent Orchestration 是当前产品主线；Agent Infrastructure 是由真实协作需求驱动的长期底层演进方向。

**状态纪律：** 核心架构属于目标规划，不代表相关功能已经实现或验收；各模块现状必须以 main 代码、测试、真实运行和 SHA/Actions 证据核实。安全治理从 P0 起横切所有模块。优先查历史验收、main 与现有 PR/分支，再补真实缺口；通过的改动及时合并，不重复造轮子，不改变 Workbench 14 项及既有硬约束分母。


---

## 2026-12-03 — AgentOS Audit & Governance 接入边界

AgentOS 的认知、记忆和工具行为必须接入统一审计架构，详细规范以 [AGENTOS-AUDIT-GOVERNANCE.md](./AGENTOS-AUDIT-GOVERNANCE.md) 为准。

AgentOS 侧重点：
- 记录用户/Agent 稳定身份、项目与任务范围、认知入口和授权上下文。
- 记录计划版本、Agent handoff、模型路由/调用结果、工具选择与结果摘要。
- 记录记忆条目的来源类型、项目范围、版本变化、用户纠正和任务引用；不得把秘密或未经授权的敏感正文写入审计事件。
- 对工具副作用执行前重新检查服务端策略；审批必须绑定精确 action、resource、参数摘要、目标 SHA/环境和有效期。
- 对失败、拒绝、超时、取消、结果未知和恢复动作保留关联事件；不得只记录成功轨迹。

本审计架构不改变 AgentOS 现有 UCK 分母，也不代表上述统一事件 Schema 或跨入口审计能力已经实现。已有 ContextBuilder、身份映射、记忆隔离、工具 Capability 和任务状态必须先核对后复用。

**状态校正（2026-12-03）：** PR #385 已合并 main，merge SHA 为 48baf5f27e503c0c17d0d221f81226b7070b38c3；它提供工具 Capability/身份边界的已实现子集，不等于统一 Audit Core 已完成。PR #399 当前为 Draft，head SHA a4c6b1d5543d67117507da5ece135401b96c2f8f，继续补 Workbench 任务级 repo/ref/path/network scope；对应 test-project Run 47116327925 当前 in_progress，尚无最终结论，隔离 Worker/runtime 验证也未完成，不能提前核销。
## 2026-12-03 — 认知同步与工程整改纳入统一审计链路

认知架构的新增、纠正、决策、实现映射、整改、测试、审批、合并与交付回写，必须复用 [AGENTOS-AUDIT-GOVERNANCE.md](./AGENTOS-AUDIT-GOVERNANCE.md) 的统一 Audit Core 和版本化事件 Schema；不得另建第二套审计日志或仅靠 Markdown 状态描述追踪。

每个认知变更使用稳定 `cognition_id`，每次整改使用 `remediation_id`，全链路以 `correlation_id` 关联，并通过统一事件的 `evidence_refs` 绑定文档 commit、代码 SHA、PR、Actions Run/Job、测试矩阵、真实 Runtime 结果、审批记录和最终 merge SHA。事件必须记录真实 actor、authorization_context、result 与风险等级；秘密和敏感内容按统一脱敏规则处理。

工作流状态（COGNITION_SYNCED、IMPLEMENTATION_MAPPED、REMEDIATION_IN_PROGRESS、EVIDENCE_PENDING、VERIFIED、MERGED_AND_RECORDED、BLOCKED）与单次审计/测试结果（PASS、FAIL、SKIPPED、BLOCKED）分开管理。高影响修改仍受服务端授权、精确审批、先审计后执行和 fail-closed 约束；核销状态不能替代审批。

**当前状态：** 文档规则已同步；统一 Audit Core 的事件级接入、跨阶段 correlation_id 连续性和查询能力尚未完成代码核验，不得宣称已实现。实现现状与证据以 ACCEPTANCE.md 和 AGENTOS-AUDIT-GOVERNANCE.md 的当前状态记录为准。

## 统一 Agent 执行协议接入

AgentOS 的目标不是让各入口共享一段 Prompt，而是让 Web Chat、Feishu、Code Mode/Code Assist、OpenAI-compatible API、Dify、Scheduled Tasks、Issue/Cron 等入口遵循同一执行契约。统一协议采用 **UEAP（Unified Agent Execution & Audit Protocol，聚合体统一 Agent 执行与审计协议）**，详细规范见 AGENTOS-AUDIT-GOVERNANCE.md。

每个入口适配为统一 Task Envelope，携带 project_id、task_id、parent_task_id、correlation_id、稳定 Actor、入口来源、目标与约束、资源范围、授权上下文、审批引用、预算/截止时间、取消信号、上下文引用和证据引用。入口可以保留各自 endpoint 和交互体验，但不能各自定义不兼容的任务身份、授权和状态语义。

所有 Agent 遵循同一节奏：接收任务 → 绑定上下文与权限 → 形成可审计划 → 获得授权 → 分配/接受任务 → 执行与交接 → 独立验证 → 按需审批 → 交付或明确失败/阻断/取消。子任务使用独立 task_id，继承 correlation_id，并通过 parent_task_id 关联；每次 Agent 执行有独立 agent_run_id。单次 request_id 不得冒充端到端关联 ID。

必须区分三层职责：
- Audit Event Core 记录事实、授权判定、交接、工具/模型调用、审批、测试与交付证据；不负责调度。
- UEAP 定义所有 Agent 共用的任务信封、生命周期、交接和状态迁移契约。
- Team Orchestrator 负责真正的分工、并发、路由、预算、取消、恢复、冲突处理和停止条件。

Workbench 代码 Agent 是首个垂直试点：任务对话、项目/分支 Manifest、代码修改、模型/工具调用、测试、Preview、PR、审批、合并与部署均关联同一 correlation_id 和可追溯证据。先复用 main 已有任务记录、task lineage、Manifest、checkpoint、Verification Result、Delivery Evidence 和权限门禁；缺失才补，不另建任务存储。未接入的旧入口标记 LEGACY_UNBRIDGED 并披露覆盖率，不得声称全系统已统一。

协议接入是跨入口架构要求，不新增或改变 AgentOS UCK、Workbench 十项硬约束或 Workbench 14 项的验收分母。文档同步不代表代码接入完成；实现状态必须由当前 SHA、适用测试和真实运行证据核销。


---

## 2026-12-04 — 开发链路与跨对话交接基线

新对话与执行 Agent 必须先读取 [DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md](./DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md)，并在开始修改前核对当前 main SHA、workflow 门禁、PR/分支和 Actions 证据。核心结论：普通编码、临时分支、PR、可运行 Node tests 与 Build 可继续；Browser/GitHub API E2E、Pages Preview、Local Runtime、真实 Cloudflare 资源及 Cron 外部副作用仍按各自门禁分层处理。SKIPPED/BLOCKED/NOT RUN 不得记为 PASS；不得因单个远程验证门禁停止整个开发链路，也不得擅自解除冻结或启动真实外部副作用。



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


## 2026-12-06 — UCK 历史成果复用与跨模块接入缺口

跨最终架构的历史成果与缺口统一登记于 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)。PR #377 的共享认知上下文属于 VERIFIED_REUSABLE 的已合并切片，不应重新实现；但它只覆盖已列明入口，不代表所有入口和 Agent 都已统一。后续重点是把统一 Execution Context/UEAP、task/correlation/agent_run 关联、可信授权上下文、预算/deadline/cancel 和 evidenceRefs 接入实际执行路径。AgentOS UCK 原有分母和每项历史证据保持不变；不得以架构台账代替 UCK 核销。


## 2026-12-06 — 用户自有多品牌 AI 账户协作认知（产品主语纠偏）

聚合体面向的核心用户路径是：用户登录/授权自己已有的不同品牌 AI 平台账户，将其绑定到聚合体；AgentOS 在用户授权、Provider 条款和账户额度边界内调度不同品牌模型/Agent/Runtime，形成可规划、执行、互审和交付的 AI 团队。**多模型 API 路由只是底层能力，不等于多品牌用户账户接入，更不等于 AI Team 协作。**

统一对象：Provider（品牌/服务方）、ProviderAccount（用户在该平台的账户）、AuthGrant（授权范围及生命周期）、CredentialRef（凭据安全引用）、Model（账户可用模型）、Agent（角色化执行主体）、Runtime（执行环境）。用户可绑定多个 Provider 和同品牌多个账户；认证用户是账户归属唯一可信来源，禁止请求体字段选择其他 user/account。

Orchestrator 应基于任务角色、模型能力、用户明确偏好、账户授权 scope、账户健康状态、额度/预算和策略决策选择 ProviderAccount；每次执行/交接记录 provider/account 引用、auth mode、model ID、agent role/run、policy decision、预算与脱敏结果。账户不可用时只可在同一用户已授权且策略允许的账户集合内有界回退，并明确记录切换；不得静默跨用户、跨租户、跨项目或使用未授权账户。

授权适配按 Provider 区分官方 OAuth、官方 API Key、官方 CLI/订阅认证与用户自托管 Runtime。网页订阅不自动等于 API 权限；仅使用供应商正式支持且条款允许的路径。禁止抓取 Cookie、复用网页会话或绕过访问控制。跨 Provider handoff 只传递任务所需且经权限裁剪的上下文，不自动转发私有会话历史、秘密或不必要个人数据。

本认知映射 P0 身份/授权、P1 Team Orchestrator、P2 Model/Runtime Gateway、P5 Trust、P6 Audit。它是产品能力定义与缺口映射，不代表代码已实现；必须按当前 SHA 对账户生命周期、跨用户隔离、真实授权、额度路由、协作 handoff 和审计进行独立核销，且不改变 AgentOS UCK、Workbench 或 Audit Core 原有验收分母。


凭据安全补充：现有 Feishu OAuth 是外部协作平台授权，其 fsUSeal() 在 FEISHU_TOKEN_KEY 缺失时会把记录退回明文 JSON；不得将其直接复用于 AI Provider 凭据。AI Provider Credential Store 必须强制加密、密钥版本化并支持轮换；缺密钥、密文损坏或未知密钥版本时 fail-closed，绝无明文 fallback。

## 2026-12-06 — AgentOS 在最终架构与审计链中的位置

AgentOS 是单个 Agent 的认知内核，不承担 Total Agent 的跨 Agent 团队级任务分工，也不替代 Model/Runtime Gateway、Trust Policy 或 Audit Core。其 P0/P1/P6 接入缺口、已有 ContextBuilder/记忆能力复用证据，以及 AG-01/02/03/08/10 的代码入口和验收要求，统一见 [ARCHITECTURE-VERIFIED-GAP-REGISTER.md](./ARCHITECTURE-VERIFIED-GAP-REGISTER.md)。任何新增记忆、模型调用、工具动作和跨 Agent handoff 必须使用可信 Actor/Project/Task/Correlation 上下文；文档接入不代表 UEAP/Audit Event Core 已在所有入口实现。


---

## 2026-12-06 — AgentOS cognition within the Universal Agent Engine

AgentOS remains the single-Agent cognitive kernel: perception/understanding, context selection, memory, planning, action selection, reflection and result formation. It is not by itself the entire multi-Agent platform and does not own unrestricted authority.

The P1 Total Agent / Total Agent Orchestration coordinates multiple AgentOS instances and Scenario Agents. It decomposes user goals, selects suitable Agents, assigns bounded tasks, manages handoffs, reconciles results, handles failures and produces a verified delivery. P2 supplies authorized model/runtime capabilities; P3 supplies governed tools; P4 supplies durable workflow execution; P5 authorizes and constrains all actions; P6 provides scoped knowledge and evidence. P7 defines the contracts through which independently developed Agents can be described, validated, discovered and published.

A Scenario Agent is a versioned workload/package, not a new cognitive kernel. Its Manifest declares domain purpose, schemas, model/tool/runtime capability requirements, requested permission scopes, risk, human approval points, workflow composition, localization/jurisdiction constraints and evaluation evidence. The platform must resolve each requested capability against the current user, account/grant, task/project and policy context. A package cannot self-authorize, widen a grant, bypass task binding or access another tenant.

Third-party Agents are untrusted executables or instructions until provenance, signature, compatibility, policy and runtime isolation checks pass. Trust status, paid placement and user ratings are separate signals; none substitutes for authorization or security review. The Total Agent is a policy-enforcing control point, not a superuser.

P7 Agent Builder/Registry/Marketplace surfaces remain part of the final roadmap, sequenced after the P0–P6 runtime and governance foundations are accepted. This clarification supersedes earlier historical wording in this document that said Marketplace was not part of the product direction; historical records remain intact, but must not be used to remove P7 from the final vision.

## 2026-12-06 — Local Total Agent and provider-secret boundary

The AgentOS target is now explicitly a **local-first Total Agent**. Its default cognition, planning, memory, project context, tool orchestration, and task execution run in the user's local runtime. A cloud service may provide bounded optional coordination, identity, entitlement synchronization, and updates, but must not become the mandatory execution brain or default repository for user prompts, project files, memories, or provider credentials. Provider OAuth credentials and API keys are managed through a local secure vault by default. Official account authorization and user-supplied API keys are parallel Model Gateway adapters. See [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md). This is a target constraint; current runtime coverage must be measured and accepted separately.


---
