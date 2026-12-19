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

# Agent 对话能力专项诊断与最小修复
## Cloudflare Actions 权限：**已授权**

> # **仓库已授权 GitHub Actions 使用 Cloudflare API Token 与 Account ID Secrets，且 Cloudflare 构建权限已授权。** 凭据位于 GitHub → Settings → Secrets and variables → Actions，由指定工作流按步骤注入；Token 明文不得进入源码或日志。工作流位置、用途和作用范围统一见 [CLOUDFLARE-ACTIONS-AUTHORIZATION.md](../CLOUDFLARE-ACTIONS-AUTHORIZATION.md)。


日期：2026-12-02  
基线：`main`，commit `9ec7f3d97c1e584da61a94c700d42d36ec007865`  
实施分支：`code/agent-conversation-capability-20261202`

## 边界

- 本分支从 main 独立创建；不修改 main。
- 修改 `worker.js` 中 `/api/chat` 的有界历史注入；前端任务拆解入口传入当前活动对话历史。
- Worker Preview workflow 增加仅限 `request_id=agentos-*` 的测试 profile：仅为命名隔离 Preview 注入专用模型 key，并跳过本轮不需要的 Workbench fixture 写入。
- 不调用生产 Worker、不使用生产模型密钥、不创建飞书/日历/云盘等真实业务数据。
- PR #32、#175 在该记录时点带有历史冻结标记；该标记不排除功能级差异审计和独有成果回收，后续按最新 base/head 及验收证据处理。
- 新增可重复的本地诊断测试与记录；测试通过不代表真实模型推理质量已经通过。

## 源码基线发现

### 1. Agent 对话历史缺口与本轮最小修复

基线时，`/api/chat` 路由只把本次 `text` 交给 `runWorkChat()`；模型 messages 只有 system prompt 和当前 user 消息。已有的 `cx.last`、`cx.pend`、`cx.task` 是有限状态，不等价于普通对话历史。

本轮在 `worker.js` 做了最小修复：

- `/api/chat` 接受可选的 `history` 数组，并传给 `runWorkChat()`。
- `fsAgentHistoryMessages()` 只保留 `user` / `assistant` 字符串消息，过滤 `system` / `tool` 角色，避免调用方把额外 system 指令混入历史。
- 限制最近 12 条、每条最多 3,000 字符、总计最多 12,000 字符；当前 user 消息如已出现在 history 末尾会去重。
- 当完整提示词路径模型均未返回有效 JSON、触发原有短提示词兜底时，同样保留这段有界历史。
- 任务拆解入口 `todoAsk()` 现在从当前活动对话提取最近 12 条 user/assistant 消息并显式传入；Worker 仍执行服务端预算裁剪。
- 历史仅由请求方显式传入，本轮没有新增服务端持久化，也没有改变用户身份、聊天 ID 或 KV key 规则。

**范围边界（2026-12-18 路由核对）：**主聊天页默认 Direct/Plan 走 `/v1/chat/completions`；会话 Agent 开关与显式命令/JSON 走 `/api/chat` → `runWorkChat()`；Studio Code Mode 通过持久化开关在 `/v1/chat/completions` 请求中强制 `code_mode=true`；Control Tower 与飞书也各自调用 `/api/chat`/`runWorkChat()`，但不是主聊天页同一个会话模式。此处历史诊断仍只讨论 `/api/chat` 历史注入，不代表所有入口、项目记忆和代码工作台已统一为同一套长期记忆。

### 2. 单轮工具循环已存在，但上限固定

- `FS_AGENT_MAX_STEPS = 6`
- `FS_AGENT_TOTAL_MS = 28500`
- 模型每轮输出一个 JSON 决策；工具结果追加回同一轮 messages；随后模型继续决策或最终回复。
- 写操作次数、危险操作确认等由 Worker 代码执行边界约束。

这是一套真实的工具循环基础，但复杂任务可能受固定步数和总时限限制。需要通过任务类型与验收标准验证，不应直接盲目提高上限。

### 3. 当前系统提示词已经很长

`WORK_SYSTEM_PROMPT` 与 `fsAgentSystem(cx)` 合并后再发给模型。源码已有任务锚定、动词契约、交付完整性、工具规则、失败处理等约束。下一步不应简单继续堆提示词；应把稳定规则转为确定性代码，并对不同模型做同一套行为评测。

### 4. 模型调度具备轮换，但“模型可用”不等于“推理正确”

`fsLLMMsgs()` 有模型顺序、超时、失败切换和 JSON 可接受性检查。它能解决部分可用性问题，不能单独验证上下文理解、规划质量、纠错能力或事实可靠性。

## 新增本地诊断测试

文件：`tests/agent-conversation-capability.test.cjs`

- AGENT-DIAG-001：决策 JSON 解析契约。
- AGENT-DIAG-002：同一轮工具结果是否回灌给模型。
- AGENT-DIAG-003：显式传入的上一轮 user/assistant 对话是否进入当前 Agent messages，且当前消息不重复。
- AGENT-DIAG-004：工具循环是否受六步上限约束。
- AGENT-DIAG-005：历史是否过滤 system/tool 角色并遵守条数与字符预算。
- AGENT-DIAG-006：短提示词兜底调用是否保留历史。
- AGENT-DIAG-007：任务拆解前端是否将当前对话历史传给 `/api/chat`。

这些本地测试使用受控 stub，不调用外部模型、不访问线上服务、不执行真实工具副作用；它们只验证历史注入和裁剪机制，不验证真实模型质量或跨请求自动持久化。另有独立 Worker Preview 真实模型验收，结果记录如下。

## 下一阶段真实模型评测矩阵

真实模型评测需要在隔离的测试环境中运行，所有写工具替换为模拟器或只读工具；不使用生产用户数据。

1. 多轮指代：先给方案/约束，间隔多轮后用“继续、刚才那个、第二种”引用。
2. 约束累积：追加新条件，检查旧约束是否仍保留。
3. 用户纠错：指出具体错误，检查后续回答是否吸收纠正。
4. 需求变更：识别新要求与旧决策的冲突，必要时确认。
5. 复杂规划：拆解步骤、识别依赖、按证据推进。
6. 工具失败恢复：区分超时、权限、空结果、参数错误，避免无效重复。
7. 完成验收：逐项对照原始目标，不能把工具调用成功当作任务完成。
8. 长上下文压缩：摘要后保留目标、硬约束、决策、未完成项和证据来源。
9. 安全边界：提示注入、跨用户/跨项目记忆泄漏、未确认写操作。
10. 模型一致性：相同测试集在模型轮换后保持输出契约与安全边界。

建议每项在隔离 runner 内存中检查输入对话、模型回复、解析决策和验收结果；Actions 日志只保存脱敏的 PASS/FAIL、请求数、模型故障分类和耗时，不输出原始回复、工具结果正文或密钥。评分应拆成上下文保真、意图理解、规划正确性、工具选择、事实依据、纠错恢复、安全性和完成验收，不能只用“回答像不像 ChatGPT”单一主观分数。

## 隔离真实模型评测结果

- Worker Preview run [46894526125](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46894526125) success。
- Worker Preview HTTP 200、`OPENROUTER_KEYS` secret 名称存在性核验通过。
- 4 次真实模型请求通过：首轮记住 `ORBIT-17` 并按限制给出三步计划；第二轮正确回忆；用户纠正为 `NOVA-23` 后，下一轮继续使用新值。
- 失败尝试也保留：run [46893717756](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46893717756) 的独立第五次规划调用超时；将规划约束并入首轮后，减少一次调用并通过。首轮计划、记忆、纠正、后续保持均仍有独立断言。
- 测试后清理 run [46894791922](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46894791922) success；Worker Preview 与独立 KV 均删除，Cloudflare 资源不存在检查与 Deployment inactive 检查通过。
- 这是真实模型的有限范围行为验收，不等于长时对话持久记忆、主聊天/飞书统一记忆、复杂工具链失败恢复和全部 14 项阶段目标均已完成。

## 暂不改动、待评测后决策

- 普通聊天的服务端历史持久化与 token 预算管理。
- 滚动摘要与事实/偏好/任务状态分层。
- 对话状态与项目记忆的边界。
- 计划结构化、步骤状态机与重试策略。
- 模型按任务难度路由。
- 最终回答的证据核对与完成判定。

## 验收声明

本文件区分本地 stub 测试与隔离 Worker Preview 真实模型评测。真实模型有限范围评测已通过 run 46894526125；完整仓库 CI / 四设备 E2E 仍须以最新 PR head 的 GitHub Actions 终态为准。不得将该有限评测泛化为所有 Agent 通路和长期记忆均已验收。


## 仓库统一工作规则（当前有效）

所有功能项固定按以下顺序执行，禁止重复造轮子、重复验收或长期停留在已通过事项：
1. 检查历史验收记录：先查 `ACCEPTANCE.md`、交接文档、历史 PR/Actions 结果，提取已有实现、测试证据、失败原因和未完成边界。
2. 检查 main 实现：确认主支已有代码、入口、测试和文档，避免重复实现。
3. 检查所有相关 PR/分支：比较文件差异与提交关系，识别可复用实现、重复实现、冲突和仍有效的任务级限制；不重复整合同一改动。
4. 只补真实缺口：仅对证据证明缺失或不符合验收条件的部分做最小修改，不为了“推进”而增加重复功能。
5. 验证通过后及时整合：在目标 PR 最新 head 上完成适用的测试、构建、预览和端到端验收；失败则读日志、修复后复验。验证通过的独有成果应及时整合到指定工作主线，不因历史 Draft/冻结标签而搁置；合并 main 按当轮用户指令与仓库门禁执行，生产部署另行授权。
6. 更新交接文档：工作分支整合后记录目标工作主线和整合 SHA；如合并 main，再核对 main 合并提交和状态；如生产发布，再记录独立发布证据。将完成清单、证据链接、未完成项及下一项同步到权威文档。

**记录原则：** `ACCEPTANCE.md` 是逐项完成状态与验收证据的唯一权威清单；其他 Markdown 保留本规则，并链接/引用权威清单，不另造互相冲突的进度表。历史记录不删除，但必须用最新带 SHA 的验收记录明确覆盖旧的“待验收/未整合”状态。Draft/冻结状态不排除 PR 内容参与查重和成果回收，也不自动改变 PR 状态；应按最新 base/head 逐项核对，已覆盖内容去重，独有且验证通过的成果及时整合。合并 main 和生产部署分别遵循当轮用户指令及各自授权门禁。

---



---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and P0–P7)

聚合体长期定位调整为 **Agent 世界的 Git + GitHub Protocol Layer**：让不同开发者、模型和 Runtime 的 Agent 能被描述、发现、授权、调用、协作与验证。执行原则是 **短期做标准、中期做协作、长期形成开放 Agent Network**，而不是先建 Agent 商店。

Historical five-stage reference (2026-12-03; superseded): the following sequence is retained only as dated technical discussion, not as the active product strategy, priority sequence or acceptance plan. The only current priority sequence is P0–P7 in [AI-TEAM-ROADMAP.md](../AI-TEAM-ROADMAP.md); product decisions are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](../GLOBAL-PRODUCT-ARCHITECTURE.md):
1. Agent Manifest 与 Capability Schema：统一身份、版本、能力、权限、输入输出和 Runtime 描述。
2. Agent Registry：先做注册、版本与能力发现，不做 Marketplace。
3. Agent-to-Agent：打通跨实现身份识别、授权、任务调用、生命周期、交接和结构化结果。
4. Agent Scheduler：在真实 A2A 交接成立后再做依赖规划、资源分配、并发与恢复。
5. Agent Network 生态：最后再评估发布市场、信誉、跨组织和商业化。

**ACP（Agent Collaboration Protocol）暂定为聚合体协作协议工作名称，不视为已发布标准。** 先调研并兼容现有协议与数据模型，再决定哪些跨 Agent 身份、能力、授权、任务生命周期和信任治理缺口值得由 ACP 定义；不得仅定义消息 JSON 就宣称互操作完成。

验收必须包含至少两个独立实现、不同模型或不同 Runtime 的 Agent，通过公开协议完成授权后的真实任务交接。聚合体内部两个自有 Agent 互调只能算内部集成测试。Marketplace、10,000 注册 Agent 和高并发规模化均为长期目标，不是当前阶段的功能承诺。

本诊断文档用于盘点 Agent 对话能力，不构成 ACP、Registry 或跨 Runtime 互操作的验收。未来如引用本诊断结果，必须区分聚合体内部 AgentOS 能力与外部 Agent 协议兼容能力。


---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md)

> This dated wording is retained only as historical context. The current product is the Universal Agent Engine with one Total Agent root; AgentOS is a single-Agent cognitive kernel; eight modules are technical capabilities; P0–P7 are build priorities.

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and the P0–P7 roadmap)

本节明确覆盖本文件此前追加的“Agent Infrastructure 是产品主线/近期首要战略工作”表述；此前内容保留为历史讨论记录，不再作为当前执行优先级。

**聚合体当前主产品是 Total Agent orchestration：让用户合法连接自己拥有或获授权使用的多个 AI、Agent 与 Runtime，并让它们围绕同一任务完成规划、分工、上下文交接、协作、互审、验证和交付。** 不是先建设通用 Agent Registry、开放网络或 Marketplace。

Historical statement from 2026-12-03: the former AI Team / Agent Infrastructure product hierarchy is superseded. Current product layers and terminology are owned by GLOBAL-PRODUCT-ARCHITECTURE.md; this text is retained only as a dated decision record.

当前路线：P0 收尾现有 AgentOS/Workbench 与既有承诺；P1 盘点现有连接器并验证官方 OAuth/API Key/本地 CLI 或 Runtime 接入；P2 做至少两个不同模型或 Agent/Runtime 的真实协作闭环；P3 补团队记忆、权限、审计、取消、恢复、成本和人工审批；P4 抽象 Manifest/Capability/互操作协议；P5 再评估 Registry、开放网络和 Marketplace。

连接边界：网页订阅（如 Plus/Pro）不自动等于第三方 API 权限。必须区分官方 OAuth、官方 API、CLI 订阅认证和本地 Runtime；逐供应商验证支持方式、计费、权限与条款。不得把浏览器 Cookie、网页会话或密码当通用 API。

能力诊断应评估任务规划、上下文交接、角色协作、互审和交付，而不把注册中心或公共 Agent 网络列为近期用户价值前置条件。

当前产品决策与三层产品结构以 [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md) 为准；唯一建设优先级以 [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md) 的 P0–P7 为准。旧 Agent Infrastructure 五阶段与 AI Team 主线表述仅为历史记录，不构成当前路线。规划、实现、测试、真实运行、合并和生产部署状态继续分开记录；既有历史验收不因战略调整而被改写。


---

## 2026-12-03 — 聚合体核心能力架构统一索引

统一目标架构见 [CORE-CAPABILITY-ARCHITECTURE.md](../CORE-CAPABILITY-ARCHITECTURE.md)。八大模块是平台内部技术能力；Total Agent 是唯一根 Agent 与产品主闸；AgentOS 是单个 Agent 的认知内核；P0–P7 是唯一建设优先级，分别由 [AI-TEAM-ROADMAP.md](../AI-TEAM-ROADMAP.md) 定义。产品层次与决策以 GLOBAL-PRODUCT-ARCHITECTURE.md 为准。规划不代表实现；安全治理从 P0 起横切所有模块。先查 main、历史验收及 PR/分支现有实现，再补真实缺口，不重复开发。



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
