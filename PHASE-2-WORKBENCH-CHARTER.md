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

# 第二阶段：AI 驱动的多项目开发、管理、验证与交付工作台
## Cloudflare Actions 权限：**已授权**
> # **仓库已授权 GitHub Actions 使用 Cloudflare API Token 与 Account ID Secrets，且 Cloudflare 构建权限已授权。** 凭据位于 GitHub → Settings → Secrets and variables → Actions，由指定工作流按步骤注入；Token 明文不得进入源码或日志。工作流位置、用途和作用范围统一见 [CLOUDFLARE-ACTIONS-AUTHORIZATION.md](./CLOUDFLARE-ACTIONS-AUTHORIZATION.md)。


> **本文件是第二阶段的正式目标与推进约束。** 后续需求分析、代码修改、PR 素材整合、测试和验收都必须以本文件为方向基准。它定义目标和验收方法，不代表其中列出的能力已经实现。实际状态必须由代码、测试日志、GitHub 操作记录、预览和部署健康检查证明。

## 0. 与 AgentOS 大脑升级路线的关系

本文件只定义**第二阶段 14 项工作台能力**，不代表 Agent 的智能能力已经完成。产品整体名称为 **聚合体 AgentOS — 多模型智能协作与自主交付平台**。AgentOS 大脑另按五层能力跟踪：①理解与记忆；②推理与规划；③行动与协作；④反思与恢复；⑤持续学习与交付。两条路线相互支撑，但必须分别验收：工作台功能、权限门禁、任务状态或部署成功不能替代真实模型对话、纠错、规划、工具执行与失败恢复证据。

当前 AgentOS 主支基线已包含 PR #377 统一认知内核（merge SHA `90e5113ef83fc1264dfae59f3e9ce7f21c60431a`）与 PR #389 Feishu 身份绑定（merge SHA `d9478757eb752efb511f172945d2da39bb0ae8fe`）。PR #353 的隔离真实模型 Preview Run `46894526125` 仍是基础记忆/纠正/三步只读规划证据，但不代表五层能力全部完成。PR #385 当前进行 Dify 工具信任边界整改；head `5cd0a98475256ce9eac620f7fb415af3f8c57ac5` 的完整 PR 验收 Run `46996760865` 已通过 818/818 tests、Build、四设备、GitHub lifecycle 与 Workbench merge transaction。Cloudflare Worker Build 失败根因已由只读诊断 Run `46997369585` 确认：Workers Free 每账户 100 个 Durable Object namespace 上限导致 wrangler preview 远程部署失败（10067），不是代码编译错误或 KV 配额；本地 Workerd runtime E2E 尚待完成，故未合并。AgentOS 五层路线与权威完成证据见 [AGENTOS-COGNITIVE-ARCHITECTURE.md](./AGENTOS-COGNITIVE-ARCHITECTURE.md) 和 [ACCEPTANCE.md](./ACCEPTANCE.md)。本章程仍只定义第二阶段 14 项工作台，不把五层大脑能力作为新增工作台项。

## 1. 总目标## 1. 总目标

第二阶段不是继续堆砌 AI 聊天、代码编辑或 GitHub 按钮，而是把这些能力真正连接成一个：

**由 AI 驱动、以项目为单位、以临时分支为隔离边界、以测试和部署验证为交付门槛的多项目开发工作台。**

产品目标名称：

**第二阶段：AI 驱动的多项目开发、管理、验证与交付工作台**

用户通过统一工作台提出开发需求。AI 围绕指定项目理解代码、制定计划、实际修改、处理错误；所有修改进入独立临时分支，经过用户审核、自动化测试和独立预览，再由用户确认是否合并与部署。整个过程可追踪、可恢复、可拒绝、可回滚。

## 2. 核心端到端工作流程

### 从自然语言需求到可交付版本

1. **AI 对话与任务分析**：用户描述需求；AI 理解目标项目、分析现有代码、检查相关实现并制定修改计划。
2. **项目与分支隔离**：选择 GitHub 项目；创建或选择独立临时分支；生成并绑定任务 ID。
3. **AI 实际开发**：模型读取项目文件、修改代码和测试，处理执行错误；每次修改与任务、分支关联。
4. **代码审核与版本管理**：用户查看文件树、搜索结果和差异；逐文件接受或拒绝；系统保护未审核内容并处理冲突。
5. **自动化验证**：运行测试、构建和浏览器验证；失败时定位具体 job、step、日志和错误，保留上下文交由 AI 修复后重试。
6. **独立预览与交付审核**：为项目/开发分支提供独立预览；确认预览来自正确分支和提交，并检查真实运行结果。
7. **合并与部署**：用户确认后合并目标分支；执行部署；验证线上 HTTP / 服务健康状态；形成可追溯交付记录。

## 3. 七个核心能力模块

| 模块 | 必须实现的能力 | 关键验收证据 |
| --- | --- | --- |
| AI 对话与任务入口 | 自然语言任务、项目理解、模型调用、计划、错误修复 | 任务从对话创建；AI 使用目标项目真实上下文；修改和修复有任务记录 |
| 多项目管理 | 多仓库、项目文件、独立分支、任务进度 | 不同仓库授权隔离；项目/分支切换正确；任务不会串线 |
| 代码编辑审核 | 文件树、搜索、编辑、差异预览、逐文件接受/拒绝 | 文件内容与 diff 一致；拒绝后修改不会被提交；审核状态可恢复 |
| Git 版本管理 | 分支、提交、合并、丢弃、历史、回滚、冲突保护 | 操作对应真实 GitHub 状态；历史可追溯；危险操作有保护和失败路径测试 |
| 自动化验证 | Actions、测试、构建、浏览器验证、失败重试 | 原始日志可查；失败能定位；重试不丢任务上下文；skipped 不算通过 |
| 任务追踪 | 任务 ID、状态机、执行日志、持久化状态、失败定位 | 状态绑定真实操作和 Run；刷新/重连后仍可恢复；用户与项目隔离 |
| 预览与交付 | 分支预览、项目预览、合并上线、部署健康检查 | 预览来自目标分支；部署结果可核验；线上健康检查有真实响应证据 |

## 4. 七项不可妥协的控制原则

1. **AI 不直接修改线上主分支。** 开发修改先进入独立临时分支。
2. **AI 修改不等于用户接受。** 修改必须经过差异预览和审核；拒绝必须真实生效。
3. **提交不等于验收。** 必须有实际测试和构建结果。
4. **测试通过不等于部署成功。** 必须单独验证预览和部署状态。
5. **部署成功不等于线上健康。** 必须有真实 HTTP / 服务健康检查。
6. **失败不能丢失上下文。** 任务、日志、分支、已接受修改和失败原因必须能恢复。
7. **多项目必须隔离。** 项目、分支、任务、日志和预览不能串线。

## 5. 第二阶段关键状态链

以下状态必须由真实数据驱动，不允许只修改前端文案来制造进度：

| 顺序 | 状态 | 必须具备的数据依据 |
| --- | --- | --- |
| 01 | 任务已创建 | 持久化任务记录、任务 ID、创建者 |
| 02 | 项目已识别 | 授权仓库、项目标识、目标 ref |
| 03 | 临时分支已创建 | GitHub 分支名、基准 SHA、分支 head SHA |
| 04 | AI 已完成修改 | 修改文件、变更摘要、对应任务和分支 |
| 05 | 等待代码审核 | 待审核文件清单、diff 和审核状态 |
| 06 | 已接受并提交 | 接受记录、提交 SHA、提交与任务关联 |
| 07 | 自动化验证中 | Actions Run ID、workflow/job 状态 |
| 08 | 验证通过 | 实际执行的测试/构建结果；无失败、无未执行项冒充通过 |
| 09 | 独立预览可用 | 预览 URL、目标分支/提交、HTTP 和页面验证结果 |
| 10 | 等待合并确认 | 目标分支、待合并 SHA、用户确认状态 |
| 11 | 部署中 | 部署 workflow/run 与部署目标状态 |
| 12 | 线上健康 | 真实 HTTP / 服务探测结果、时间和目标地址 |

异常路径必须保留为可追踪状态：

**失败 → 错误定位 → AI 修复 → 重新验证**

每个状态都必须能追溯到具体任务、GitHub 操作、Actions Run、日志和部署结果。状态不得在缺少前置证据时跳跃；失败或取消不得被伪装成成功。

## 6. 现状盘点与验收矩阵

### 6.1 盘点方法

先检查当前仓库代码、测试、工作流、PR/分支素材和现有验收文件，再将每项能力归类为：

- **已实现且已验证**：实现存在，专属测试通过，并有必要的真实运行证据。
- **部分实现**：只有部分链路或边界条件成立，尚未形成完整闭环。
- **缺失**：没有对应实现，或关键链路尚未建立。
- **存在 BUG**：已有实现，但测试或真实运行证明行为错误。
- **未验证**：代码可能存在，但对应测试/真实环境证据缺失。不得把它写成已完成。

### 6.2 具体验收矩阵

| ID | 模块 | 验收条目 | 当前状态 | 必需验证 |
| --- | --- | --- | --- | --- |
| P2-AI-01 | AI 入口 | 对话创建任务并生成稳定 task ID | 待盘点 | API/前端集成测试、持久化检查 |
| P2-AI-02 | AI 入口 | AI 读取目标项目结构和相关文件 | 待盘点 | 使用真实仓库上下文的集成测试 |
| P2-AI-03 | AI 入口 | 先分析并给出可追踪修改计划 | 待盘点 | 计划与任务记录关联测试 |
| P2-AI-04 | AI 入口 | AI 实际修改目标分支文件 | 待盘点 | 真实文件变更、diff 和提交证据 |
| P2-AI-05 | AI 入口 | 测试失败后保留上下文并驱动修复 | 待盘点 | 注入失败、修复、重跑的闭环测试 |
| P2-PROJ-01 | 多项目 | 多仓库授权和项目切换 | 待盘点 | 跨仓库授权隔离测试 |
| P2-PROJ-02 | 多项目 | 项目文件读取/搜索/修改边界 | 待盘点 | 路径约束、权限和越权测试 |
| P2-PROJ-03 | 多项目 | 每个任务绑定项目、ref 和临时分支 | 待盘点 | task/repo/ref/branch 错配拒绝测试 |
| P2-EDIT-01 | 编辑审核 | 文件树和文件搜索 | 待盘点 | 真实仓库文件与 UI/API 结果一致 |
| P2-EDIT-02 | 编辑审核 | 文件编辑和差异预览 | 待盘点 | 修改前后 diff 与实际 blob 对照 |
| P2-EDIT-03 | 编辑审核 | 逐文件接受 | 待盘点 | 仅接受文件进入提交的测试 |
| P2-EDIT-04 | 编辑审核 | 逐文件拒绝 | 待盘点 | 被拒绝内容不能进入提交/推送 |
| P2-EDIT-05 | 编辑审核 | 刷新、重连后审核状态可恢复 | 待盘点 | 持久化和恢复测试 |
| P2-GIT-01 | Git | 创建临时分支并记录基准 SHA | 待盘点 | GitHub API E2E |
| P2-GIT-02 | Git | 提交与任务/审核记录关联 | 待盘点 | commit SHA 与 task ID 关联测试 |
| P2-GIT-03 | Git | 推送前权限、目标分支和内容保护 | 待盘点 | 未授权/错分支/未审核内容拒绝测试 |
| P2-GIT-04 | Git | 合并前检查与用户确认 | 待盘点 | 未确认不得合并的 API/E2E 测试 |
| P2-GIT-05 | Git | 丢弃、历史、回滚和恢复 | 待盘点 | 有历史/无历史、成功/失败场景测试 |
| P2-GIT-06 | Git | 冲突检测和保护 | 待盘点 | 并发修改与冲突场景测试 |
| P2-TEST-01 | 自动化验证 | 测试和构建执行及结果归档 | 待盘点 | Actions 原始日志与状态检查 |
| P2-TEST-02 | 自动化验证 | 浏览器 UI 验证 | 待盘点 | Playwright 实际执行记录 |
| P2-TEST-03 | 自动化验证 | 失败定位到 job、step、日志和测试名 | 待盘点 | 人为制造失败并检查定位结果 |
| P2-TEST-04 | 自动化验证 | AI 修复后安全重试 | 待盘点 | 重试次数、停止条件、上下文保留 |
| P2-TASK-01 | 任务追踪 | 12 阶段状态机由真实事件驱动 | 待盘点 | 状态与 GitHub/Actions 事件对照 |
| P2-TASK-02 | 任务追踪 | 日志和任务记录持久化 | 待盘点 | 刷新/重连/重启后的读取测试 |
| P2-TASK-03 | 任务追踪 | 用户、项目、任务之间的数据隔离 | 待盘点 | 跨用户/跨仓库读取拒绝测试 |
| P2-TASK-04 | 任务追踪 | 失败、取消和恢复状态准确 | 待盘点 | 状态机异常路径测试 |
| P2-PREV-01 | 预览交付 | 每个分支预览绑定正确分支和 SHA | 待盘点 | 真实 Pages Preview 对照 Git SHA |
| P2-PREV-02 | 预览交付 | 预览页面和关键接口真实可用 | 待盘点 | HTTP 探测与浏览器 E2E |
| P2-PREV-03 | 预览交付 | 用户确认后才允许合并 | 待盘点 | 未确认操作拒绝测试 |
| P2-PREV-04 | 预览交付 | 部署状态和部署目标可追踪 | 待盘点 | 部署 Run、目标环境和提交关联 |
| P2-PREV-05 | 预览交付 | 线上 HTTP/服务健康检查 | 待盘点 | 真实线上探测记录；未授权不得触发生产部署 |

> 本矩阵初始状态统一标记为“待盘点”，避免把历史文档中的描述误当作当前事实。完成仓库审计后，逐条填写状态、测试名称、工作流 Run ID、提交 SHA、预览/探测证据和缺陷链接。

## 7. 按顺序实施的 14 项 Agent 能力与验收目标

本节是第二阶段的具体实施顺序。**严格按 1→14 逐项推进：当前项完成代码实现、专属测试、完整工作流验证和验收记录后，才进入下一项。** 先全局检查仓库已有代码、测试和 PR/分支素材；已有能力优先复用，重复实现不再新建。只做最小补充，不引入新框架、不擅自扩展范围。

| 顺序 | 目标 | 最小实现要求 | 完成验收的关键证据 |
| --- | --- | --- | --- |
| 01 | 项目全景 | 每次任务开始前读取目标项目结构及必要说明，生成或更新项目全景文件，说明项目用途、主要目录、关键入口和约束，供 Agent 使用 | 真实仓库扫描；生成文件与目录结构一致；排除密钥、凭证、.env 和敏感文件；项目变化后可更新；测试证明 Agent 在任务前读取 |
| 02 | 自动调试 | 测试失败时提取失败测试名、错误、相关文件和日志交给 Agent 修复；修复失败再按本任务检查点回滚，不得一失败就直接回滚用户改动 | 注入失败的闭环测试：定位→修复→重跑；修复失败安全回滚；原有用户改动保留 |
| 03 | 聊天与干活打通 | 对话中的明确开发指令可创建或关联任务，驱动读文件、提出修改、执行获准操作、跑测试，并将结果和日志带回对话 | 聊天入口触发的真实端到端任务；task ID、分支、变更、测试和回复关联一致；权限未授予时不得执行 |
| 04 | 可工作的文件编辑器 | 手机端可浏览文件树、打开和编辑文件，并在授权范围内运行任务或测试；不是只读展示或假终端 | 真实文件读写测试；编辑结果与 Git diff 一致；移动端 Playwright 覆盖打开、编辑、保存和运行 |
| 05 | 个人偏好记忆读取 | 每次任务前读取用户可编辑的偏好文件及项目说明，帮助 Agent 遵守偏好和项目风格 | 任务启动读取证据；偏好确实影响任务约束；敏感信息过滤；跨用户隔离 |
| 06 | 编辑器代码补全 | 用户在编辑器中主动请求补全时，结合光标附近代码和文件上下文生成建议；先展示建议，不自动写入 | 上下文相关性测试；建议预览；未接受不写文件；接受后 diff 可见且可撤销 |
| 07 | 手机端顺手操作 | 手机布局清晰紧凑；派发、查看日志等核心动作有明确入口；按钮可点、状态可见，避免遮挡编辑器和日志 | iPhone/iPad 实机或 Playwright 视口验证；关键按钮可触达；日志展开有效；键盘不遮挡编辑/输出；无横向溢出 |
| 08 | 改动预览与撤销 | 文件修改前后展示 diff；每个任务自动建立任务级检查点；支持一键撤销。自动修复失败时只回滚本任务相对检查点的改动，不覆盖检查点前用户已有改动 | 检查点与 task ID 绑定；混合用户原有改动和 Agent 改动的回滚测试；撤销后内容与检查点一致；并发/冲突时安全拒绝 |
| 09 | 执行前确认与权限边界 | 读取、修改、运行命令分开授权；删除文件、安装依赖和高风险命令必须事前确认；手机端明确展示将执行的动作、目标和影响 | 未授权操作拒绝测试；危险命令确认门禁测试；授权范围不能被扩大；确认记录可追溯；密钥不进入 UI/日志 |
| 10 | 任务状态与实时日志 | 明确显示分析、修改、测试、修复等阶段；日志可展开；中断后可恢复或取消；避免重复派发和无限执行 | 状态由真实任务事件驱动；日志持久化；刷新/重连后恢复；取消/恢复/重复请求测试；无事件不得伪造进度 |
| 11 | 测试结果闭环 | 测试失败时展示失败摘要和相关文件；Agent 修复后只重跑相关测试并按策略执行必要的完整验证；达到重试上限必须停止并说明原因 | 失败注入、失败摘要、相关文件定位、修复和重跑测试；最大重试次数及停止条件测试；不无限循环、不把 skipped 算通过 |
| 12 | 项目与个人记忆可编辑 | 项目说明和个人偏好均可查看、修改、清空；每次任务读取最新内容；严禁把秘密、密钥或敏感文件写入记忆 | 查看/修改/清空 API 与 UI 测试；任务读取最新版本；敏感内容写入拒绝/脱敏测试；用户与项目隔离 |
| 13 | 上下文安全补全 | 补全建议必须尊重当前文件、语言、光标位置和选区；用户接受后才写入；不得覆盖光标附近已有内容；保留撤销 | 光标/选区边界测试；并发编辑或内容变化后过期建议拒绝应用；接受/拒绝/撤销测试；写入范围精确 |
| 14 | 手机上的安全编辑体验 | 自动保存或明确提示未保存；支持语法高亮、搜索和文件路径导航；运行任务期间不得丢失编辑内容 | 移动端编辑器端到端测试；自动保存/离开页面提示；语法高亮、搜索、路径导航；任务运行期间切换/重连后内容保留 |

### 14 项的共同实施约束

1. **先查后补**：先扫描现有实现、测试和相关 PR/分支素材，记录复用点、缺口和重复项；不得未检查仓库就新增功能。
2. **一项一闭环**：按表中顺序处理，不并行堆叠未验收功能；完成一项再开始下一项。
3. **最小改动**：沿用现有 Worker、前端、任务和测试架构；不引入新框架、不重复建设已有能力。
4. **不覆盖用户工作**：所有 Agent 改动有任务级检查点和 diff；回滚仅撤销本任务变更；检测到用户并发编辑或基线变化时应停止并提示冲突。
5. **权限默认收敛**：读、写、命令执行分别授权；高风险动作先确认；用户未确认不得执行。
6. **修复有上限**：自动调试和重试必须设置明确次数/时间上限；达到上限停止并保留现场、错误和日志。
7. **记忆安全**：项目全景和偏好文件不得收录 token、密码、密钥、.env、个人敏感信息或其他凭证；提供查看、编辑和清空能力。
8. **移动端真实验收**：至少覆盖手机和 iPad 关键工作流；不能只用桌面截图或静态 DOM 存在证明可用。
9. **证据同步**：每项完成后更新 ACCEPTANCE.md、本文件矩阵和交接记录，写明文件、测试名、预期/实际、Actions Run ID、提交 SHA、失败/跳过项。
10. **失败先诊断**：出现红叉必须查看失败 job、step 和原始日志，定位具体测试和原因后修复；不得重复提交已知失败的内容。
11. **授权边界**：本清单本身不改变 PR 状态或授权范围；合并 main、生产部署及生产配置变更分别按当轮最新明确授权执行。工作分支成果回收、整合和验证持续推进。

### 与前述能力模块的关系

本 14 项是前述七个核心模块的落地顺序，不是另建一套系统。第 5/12 项分别定义“任务前读取偏好”和“记忆可编辑及安全管理”；第 6/13 项分别定义“补全能力”和“补全写入的上下文/冲突保护”；第 7/14 项分别定义“移动端操作效率”和“移动端编辑数据安全”。这些是递进验收要求，不是重复开发许可。

---

## 8. 标准化测试验收规范（15 类、300 个用例）

第二阶段的可靠性与交付验收，统一使用独立测试计划：

**[AGENT-ACCEPTANCE-TEST-PLAN.md](./AGENT-ACCEPTANCE-TEST-PLAN.md)**

该文件恢复 15 类标准及 300 个用例的历史分母，并记录当前可追溯的测试锚点和缺失项；它**不包含**全部 300 条的原始 ID、输入、操作、预期结果或失败条件。每条原始用例的恢复状态必须按文件中的证据记录，未找回的继续标为 `NEEDS_RECOVERY`，不得从现有测试数量推断已恢复。

**执行规则：**恢复历史用例须保留原始 ID、类别、真实输入、操作步骤、预期结果、失败条件、证据层级和清理后置条件；未知信息不得编造。新增加的测试须标记为新增覆盖，不得填入历史用例空缺。执行结果按准确 SHA、范围、环境和 Run 记录；`SKIPPED`、阻塞、未执行或 Mock-only 证据不得记为真实链路 PASS。300 条全部恢复并达到各自证据门槛前，不得宣称整套验收通过。

本测试计划沿用第 10 节定义的授权与环境隔离规则；阶段验收通过后，按成果情况继续推进整合。

---

## 9. 推进方法与每项缺口的完成定义

严格按以下节奏推进：

1. **先盘点，不先重写**：检查现有代码、测试、工作流、验收文档和 PR/分支素材，识别已有实现、重复实现、缺失和 BUG。
2. **一次解决一个真实缺口**：先选依赖明确、影响核心闭环的缺口；避免并行引入互相冲突的实现。
3. **最小化修改**：优先复用现有架构和实现，只补缺失逻辑，不引入无必要的新框架或重复服务。
4. **补专属测试**：测试必须验证真实行为和失败边界，不能只断言静态文本或 UI 文案。
5. **更新验收说明**：记录改动文件、测试名称、预期/实际、通过/失败/跳过情况和遗留问题。
6. **运行完整 test-project**：检查 Actions 的真实 job、step 和原始日志；失败必须定位并修复，不重复提交已知失败的内容。
7. **验证真实环境**：按授权执行隔离预览和实际接口/浏览器检查；生产操作必须另行授权。
8. **再推进下一缺口**：只有当前缺口的代码、测试和所需运行证据齐备，才将其标记完成。

### 单项缺口的完成定义

一个缺口只有同时满足以下条件，才可标记为“已实现且已验证”：

- 对应代码已存在于指定目标分支；
- 对应专属测试通过，且没有将 skipped/未执行算作通过；
- 完整 test-project 的结果已检查，失败日志已处理；
- 涉及外部系统时，有真实 GitHub/Actions/Preview/部署证据；
- 权限、隔离、失败恢复和移动端影响已按范围检查；
- `ACCEPTANCE.md` 与项目交接记录已同步；
- 本节记录的主线整合与生产操作均须有对应授权记录；未执行事项按当前证据标记待处理。

## 10. 第一阶段基线说明

用户提供的阶段基线为：**第一阶段已完成 220 项自动化测试，以及 2 项真实 GitHub API E2E。** 这属于阶段交接基线；后续必须从仓库和 Actions 记录重新核对具体测试范围、提交 SHA、Run ID 和执行结果。

浏览器 UI、隔离 Pages 预览、线上 Durable Object 等仍需按各自验收范围区分。未执行、被跳过或仅由模拟测试覆盖的项目，不得计入真实环境通过项。第一阶段测试数量不能替代第二阶段的端到端验收。

## 11. 历史 PR 范围与操作记录（2026-12-01；不构成当前永久限制）

以下内容记录当时第二阶段任务的 PR 范围和流程状态，仅用于解释历史决策，不自动约束后续任务。后续如需处理这些 PR，必须重新核对最新 base/head、实际差异、PR 状态和当前用户指令：

- PR #32、#60 当时不在该阶段的修改范围内；这不构成以后任务不得检查、回收其独有成果或修复真实缺口的禁令。
- PR #61 在该记录时点为 Draft；该状态仅记录当时流程，不排除后续差异审计和独有成果回收。
- PR #62、#63 当时按用户审核决定处理其状态；后续状态变更应依据当轮用户指令和当前证据。
- 合并 main 与生产部署分别取得当轮明确授权；工作分支内的成果回收、整理、验证和 PR 准备持续推进，不受这两项授权门禁阻断。
- 生产部署及生产配置变更另行遵守安全门禁；该门禁不限制非生产环境的开发、验证与成果整合。
- PR 状态变化应基于当前任务目标、最新证据和用户指令，不把历史 PR 冻结/Draft 标签当作永久状态。

本文件的第二阶段产品目标与历史 PR 流程状态相互独立；不得用旧 PR 状态冻结后续产品实现。

## 13. 工作台十项硬约束审计路线

执行第二阶段工作台功能前，必须先遵循 [WORKBENCH-HARD-CONSTRAINT-AUDIT.md](./WORKBENCH-HARD-CONSTRAINT-AUDIT.md) 中的十项审计结论与整改顺序。该文件记录当前硬约束判定、可绕过边界、最小补充层、自动化检查和生效证明。**审计路线中的整改项目前均为待执行，不得视为已实现；必须一次只推进一个原子任务，并以真实测试和运行证据关闭。**

## 12. 最终验收标准

第二阶段完成时，用户只需要在一个工作台里提出开发需求，AI 就能围绕指定项目完成：

**分析 → 项目隔离 → 实际编码 → 逐文件人工审核 → 版本管理 → 自动化测试 → 失败定位与 AI 修复 → 独立预览 → 用户确认 → 合并 → 部署验证 → 线上健康检查 → 交付结果。**

全过程必须：

- 以项目为单位隔离；
- 以临时分支为开发边界；
- 以用户审核控制代码接受；
- 以测试和部署验证作为交付门槛；
- 以任务 ID、GitHub 操作、Actions Run 和日志形成完整追踪；
- 具备失败恢复、拒绝、丢弃和回滚能力；
- 在手机、平板和桌面上可实际使用。

**最终目标不是“按钮都存在”，而是整条工程交付链真实闭环。**

## 2026-12-01 实施记录：第一轮 1–5 项验收

- PR #215 已合并，merge commit：4ffafc3bef1646d972048190d4a9bda13f3bb8b0。PR head：6586bdd0a14a07d24c440566470e8056adc4adf6。
- 第 1 项项目全景：P2-CONTEXT-001～003 与 P2-OVERVIEW-008/009 通过；真实 Worker E2E run 46544682773 证明项目上下文在 Agent 任务/模型工作前读取。PROJECT_CONTEXT.md 作为逻辑工件存入授权项目 KV 并注入任务上下文，不写入用户仓库工作树。
- 第 2 项自动调试：真实失败注入→定位→修复→重跑闭环在隔离 Worker E2E run 46544682773 通过；自动修复有两次上限，失败回滚限定任务分支。
- 第 3 项聊天与干活打通：主页 Code Mode 请求进入项目 Agent 的真实 Worker E2E run 46544682773 通过，任务身份链保持一致。
- 第 4 项文件编辑器：真实 Worker 文件保存/回读/验证/丢弃链路通过；PR #215 最新 head 的四组 Playwright（iPhone 14 Chromium、iPhone 14 WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit）通过。物理设备人工验收仍未单独完成。
- 第 5 项个人偏好读取：P2-PREF-001～009 通过；修正偏好 UI Playwright fixture 后，四组设备项目完整通过。
- PR #215 最新 head 的 test-project run 46553352775：666/666 Node tests、Build、四组 Playwright、GitHub lifecycle E2E、Workbench merge transaction E2E 全部成功；同 SHA branch preview run 46553409949 成功。
- 合并后 main commit 4ffafc3bef1646d972048190d4a9bda13f3bb8b0 的 test-project run 46557515508：Node tests 与 Build 成功；push 事件下 Playwright、GitHub lifecycle 与 merge E2E 按工作流条件 skipped。合并 commit 的 Pages Preview 成功；没有生产发布动作。
- 随后的 diag-report run 46557515334 成功，自动生成并推送诊断报告提交 86b337b（仅 diag/report.txt）。
- 第 6 项编辑器代码补全：main 已有 API、前端主动请求交互和专属测试；已完成盘点，尚未完成本轮正式验收。下一步只验证上下文相关性、建议预览、接受前不写入及接受后 diff，不重复造轮子。
- PR #215 的 Cloudflare Workers Build 外部检查曾长期 pending；它不在当前可见的活动 ruleset（Copilot review）中，GitHub API 的 branch protection 读取返回 403。该外部检查未被宣称通过。

## 仓库统一工作规则（当前有效）

所有功能项固定按以下顺序执行，禁止重复造轮子、重复验收或长期停留在已通过事项：
1. 检查历史验收记录：先查 `ACCEPTANCE.md`、交接文档、历史 PR/Actions 结果，提取已有实现、测试证据、失败原因和未完成边界。
2. 检查 main 实现：确认主支已有代码、入口、测试和文档，避免重复实现。
3. 检查所有相关 PR/分支：比较文件差异与提交关系，识别可复用实现、重复实现、冲突和仍有效的任务级限制；同一改动只整合一次。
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
- 本次合并表示代码进入 main；Worker 生产发布状态需依据合并后的 Actions/Cloudflare 实际结果单独记录。

**防重复规则：** 本项已销项。后续只在发现新的、可复现的真实缺口时重开，不重复实现、不重复跑已完成验收；下一项开始前先检查本清单、main 和相关 PR。


### 合并后主支验证补充（2026-12-03）

- 合并 SHA `5d75fcc4965e00cfc5814788b4e8a812edd3ae3c`：Cloudflare Pages check success（预览 `https://1fe18201.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `cfb351f1-5d51-4077-a1f7-b344427cd762`，Version ID `f77f5abc-879a-4f4b-ba0d-99d4433215f5`。
- 合并后交接文档提交 `1c5a2a8df7b9bb54de1dffdcd69dbc1bbc271343` 的 main push test-project Run [46958170058](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46958170058) success：763/763 Node tests、0 fail、0 skipped；Build checks success；secret canary 扫描 11 个输出文件通过。该 push 事件不执行 PR-only 四设备与 GitHub lifecycle/Workbench transaction E2E；这些 E2E 已由 PR head `d8f6b80` 的 Run [46941760724](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941760724) 完整通过。
- 同一交接文档提交 `1c5a2a8`：Cloudflare Pages check success（`https://addda698.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `b1f116f5-805a-4db9-8c04-344c1b6cf9ea`，Version ID `73083b41-a570-423f-ae46-03283d8905b1`。
- 以上记录区分 PR 完整 E2E、main push Node/Build 与 Cloudflare 构建检查；不把 push 事件下 skipped 的设备测试写成 passed，也不把 Pages 预览 URL 当作生产健康探测。


### 合并后主支验证补充（2026-12-03）

- 合并 SHA `5d75fcc4965e00cfc5814788b4e8a812edd3ae3c`：Cloudflare Pages check success（预览 `https://1fe18201.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `cfb351f1-5d51-4077-a1f7-b344427cd762`，Version ID `f77f5abc-879a-4f4b-ba0d-99d4433215f5`。
- 合并后交接文档提交 `1c5a2a8df7b9bb54de1dffdcd69dbc1bbc271343` 的 main push test-project Run [46958170058](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46958170058) success：763/763 Node tests、0 fail、0 skipped；Build checks success；secret canary 扫描 11 个输出文件通过。该 push 事件不执行 PR-only 四设备与 GitHub lifecycle/Workbench transaction E2E；这些 E2E 已由 PR head `d8f6b80` 的 Run [46941760724](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941760724) 完整通过。
- 同一交接文档提交 `1c5a2a8`：Cloudflare Pages check success（`https://addda698.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `b1f116f5-805a-4db9-8c04-344c1b6cf9ea`，Version ID `73083b41-a570-423f-ae46-03283d8905b1`。
- 以上记录区分 PR 完整 E2E、main push Node/Build 与 Cloudflare 构建检查；不把 push 事件下 skipped 的设备测试写成 passed，也不把 Pages 预览 URL 当作生产健康探测。

---



---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and P0–P7)

聚合体长期定位调整为 **Agent 世界的 Git + GitHub Protocol Layer**：让不同开发者、模型和 Runtime 的 Agent 能被描述、发现、授权、调用、协作与验证。执行原则是 **短期做标准、中期做协作、长期形成开放 Agent Network**，而不是先建 Agent 商店。

Historical five-stage reference (2026-12-03; superseded): the following sequence is retained only as a dated technical discussion. It is not an active product strategy, priority sequence or acceptance plan. The only current priority sequence is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); product decisions are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md):
1. Agent Manifest 与 Capability Schema：统一身份、版本、能力、权限、输入输出和 Runtime 描述。
2. Agent Registry：先做注册、版本与能力发现，不做 Marketplace。
3. Agent-to-Agent：打通跨实现身份识别、授权、任务调用、生命周期、交接和结构化结果。
4. Agent Scheduler：在真实 A2A 交接成立后再做依赖规划、资源分配、并发与恢复。
5. Agent Network 生态：最后再评估发布市场、信誉、跨组织和商业化。

**ACP（Agent Collaboration Protocol）暂定为聚合体协作协议工作名称，不视为已发布标准。** 先调研并兼容现有协议与数据模型，再决定哪些跨 Agent 身份、能力、授权、任务生命周期和信任治理缺口值得由 ACP 定义；不得仅定义消息 JSON 就宣称互操作完成。

验收必须包含至少两个独立实现、不同模型或不同 Runtime 的 Agent，通过公开协议完成授权后的真实任务交接。聚合体内部两个自有 Agent 互调只能算内部集成测试。Marketplace、10,000 注册 Agent 和高并发规模化均为长期目标，不是当前阶段的功能承诺。

Workbench 14 项仍是聚合体自身的开发、管理、验证与交付工作台，不改名、不并入 Network 五阶段，也不以其完成情况替代 ACP/Registry/A2A 的互操作验收。Workbench 可作为首批真实 Agent Runtime/协作场景。


---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md 2026-12-06): prior AI Team / Agent Infrastructure terminology

> The following dated text records an earlier framing only. Current product terminology is: Total Agent is the single product master gate; AgentOS is one Agent's cognitive kernel; the eight modules are technical capabilities; P0–P7 are build priorities. Do not use this historical snapshot to redefine current product layers or roadmap.

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and the P0–P7 roadmap)

本节明确覆盖本文件此前追加的“Agent Infrastructure 是产品主线/近期首要战略工作”表述；此前内容保留为历史讨论记录，不再作为当前执行优先级。

**聚合体当前主产品是 Total Agent Orchestration：让用户合法连接自己拥有或获授权使用的多个 AI、Agent 与 Runtime，并让它们围绕同一任务完成规划、分工、上下文交接、协作、互审、验证和交付。** 不是先建设通用 Agent Registry、开放网络或 Marketplace。

Historical statement from 2026-12-03: the former AI Team / Agent Infrastructure product hierarchy is superseded. Current product layers and terminology are owned by GLOBAL-PRODUCT-ARCHITECTURE.md; this text is retained only as a dated decision record.

当前路线：P0 收尾现有 AgentOS/Workbench 与既有承诺；P1 盘点现有连接器并验证官方 OAuth/API Key/本地 CLI 或 Runtime 接入；P2 做至少两个不同模型或 Agent/Runtime 的真实协作闭环；P3 补团队记忆、权限、审计、取消、恢复、成本和人工审批；P4 抽象 Manifest/Capability/互操作协议；P5 再评估 Registry、开放网络和 Marketplace。

连接边界：网页订阅（如 Plus/Pro）不自动等于第三方 API 权限。必须区分官方 OAuth、官方 API、CLI 订阅认证和本地 Runtime；逐供应商验证支持方式、计费、权限与条款。不得把浏览器 Cookie、网页会话或密码当通用 API。

Workbench 是 AI Team 首个可验证的真实执行工作场景；14 项仍按原章程独立核销，不能以团队编排规划代替。

当前产品决策与三层产品结构以 [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md) 为准；唯一建设优先级以 [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md) 的 P0–P7 为准。旧 Agent Infrastructure 五阶段与 AI Team 主线表述仅为历史记录，不构成当前路线。规划、实现、测试、真实运行、合并和生产部署状态继续分开记录；既有历史验收不因战略调整而被改写。


---

## 2026-12-03 — 聚合体核心能力架构统一索引

本文件涉及的产品/技术/验收内容统一服从 [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md) 的八大模块与分阶段路线：Total Agent Orchestration、AgentOS、Tool Hub、Workbench、Model & Runtime Gateway、Workflow Engine、Trust & Governance、Knowledge & Observability。Total Agent Orchestration 是当前产品主线；Agent Infrastructure 是由真实协作需求驱动的长期底层演进方向。

**状态纪律：** 核心架构属于目标规划，不代表相关功能已经实现或验收；各模块现状必须以 main 代码、测试、真实运行和 SHA/Actions 证据核实。安全治理从 P0 起横切所有模块。优先查历史验收、main 与现有 PR/分支，再补真实缺口；通过的改动及时合并，不重复造轮子，不改变 Workbench 14 项及既有硬约束分母。


---

## 2026-12-03 — Workbench Manifest 当前契约校准

main 已由 PR #367 合并不可变任务 Manifest：创建任务时服务端要求有效目标与允许路径，保存/合并前按持久化 Manifest 做 fail-closed 检查。当前前端通过 `currentChatTaskObjective()` 与选中文件 `FILE` 自动提供 `task_objective`、`allowed_paths`；尚未实现单独的用户显式确认/编辑允许路径体验。PR #355 旧分支的 `task_manifest` 请求体与 main API 契约不一致；如补齐体验，按 main 的 `task_objective` + `allowed_paths` 契约重做最小补丁并保持既有验收分母。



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
