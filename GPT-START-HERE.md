# GPT 项目接手入口（所有对话必读）

> **最高优先级：每次新对话/接手先读取仓库根目录首文件 [`-GPT-FIRST-READ.md`](./-GPT-FIRST-READ.md)，再读本文件。不得将本文件或聊天记忆替代首文件。**

> 本文件是聚合体仓库的统一入口。任何 GPT / ChatGPT 新对话、分支执行 Agent 或自动化协作者，在对 `tianxin1300/openmanus-gateway` 开始分析、编码、测试、审计或调度前，必须先读取本文件，再按下列顺序读取权威资料。不要要求用户重复提供仓库中已经记录的连接器、权限、工作流、令牌 Secret 名称或历史决策。


## 仓库置顶工具与配置检查（每次任务首先执行）

1. **GitHub Connector：** 使用当前会话真实可用的 `mcp__GitHub__...` 工具和 schema；先读仓库当前 main、权威文档及相关 PR/分支/Actions 证据，不得凭记忆猜测。
2. **Actions 调度：** 首选 main 上 `.github/workflows/controlled-workflow-dispatch-relay.yml` 的直接 `workflow_dispatch`，传入 `target_workflow`、`target_ref`、`target_inputs`；核验 Relay HTTP 200（含 workflow_run_id）或历史 HTTP 204、Relay Job 和目标 Run 的 event/ref/完整 SHA。PR #77 仅为 Legacy fallback，不是默认或唯一入口。
3. **Cloudflare 配置：** 仓库 Settings → Secrets and variables → Actions → **Variables** 是用户指定的 Cloudflare 配置核对入口；检查现有变量名称、用途和 workflow 引用。并同时读取 `CLOUDFLARE-ACTIONS-AUTHORIZATION.md` 核对 Secrets 注入。Cloudflare API Token 明文必须保存在 **Secrets**，不得放入 Variables 或任何仓库文本；绝不读取、输出或索取明文。
4. **禁止误判：** Secret 值无法通过普通仓库接口读取，不代表未配置；不得把平台 GitHub Connector、仓库自建 MCP endpoint 与 Actions Relay 混为一谈。不得拿旧 PR #77 替代当前 Relay 主路径。

权威细节：[GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md)、[GITHUB-APP-INSTALLATION-AUTH.md](./GITHUB-APP-INSTALLATION-AUTH.md)、[CLOUDFLARE-ACTIONS-AUTHORIZATION.md](./CLOUDFLARE-ACTIONS-AUTHORIZATION.md) 和当前 Relay YAML。


## 1. 权威读取顺序

1. `-GPT-FIRST-READ.md`：仓库首读入口和不可跳过的执行门禁。
2. `GPT-START-HERE.md`（本文件）：入口、优先级和必读清单。
3. `AGENTS.md`：所有工程 Agent 共用的强制执行入口。
4. `BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md`：必须先读的唯一治理权威；按其中步骤查重并复用现有分支、PR、提交和测试。
5. `AGENT-CONTINUITY-AND-HANDOFF.md`：当前项目状态、活动 PR、跨对话交接。
6. `PROJECT-MEMORY.md`：长期决策和 Connector → Relay → Actions 操作链。
7. `ACCEPTANCE.md`：验收状态、精确 SHA、Run / Job 证据和未核销项。
8. 当前 `main`、相关分支和 PR、相关提交/文件差异以及最新精确 SHA Actions 证据；再读本任务专题文档。
9. 涉及 Cloudflare Actions 凭据时，读取 `CLOUDFLARE-ACTIONS-AUTHORIZATION.md`。

如历史交接、旧摘要与当前 main / PR / 新鲜 Actions 证据冲突，以当前仓库代码和最新可验证证据为准；权威文档负责记录规则，不可替代真实运行证据。

## 2. GitHub Connector 与 Actions 调度

- **平台工具边界：** 当前会话的 `mcp__GitHub__...` 工具组可读写仓库资源，但当前工具清单没有原生 `workflow_dispatch` 动作。每次以真实工具 schema 为准。
- **当前 Relay 主路径：** `.github/workflows/controlled-workflow-dispatch-relay.yml` 在 main 中为 active，并直接支持 `workflow_dispatch`。原仓库直接调用时 Relay ref 为 `main`；GitHub App 多仓库路径使用目标仓库默认分支，输入字段为 `target_workflow`（目标 workflow 文件名）、`target_ref`（目标分支/commit ref）、`target_inputs`（JSON 字符串，缺省 `{}`）。Relay workflow_dispatch 路径使用当前仓库受信 Relay；Relay Job 使用本次运行短时、仓库范围的 GitHub Actions token（Actions write）触发目标 workflow，不读取全局 Worker `GITHUB_TOKEN`。必须核对 HTTP 200（含 workflow_run_id）或历史 HTTP 204，并回读目标 Run 的 event、ref 和完整 SHA。PR #77 issue_comment 仅保留在原仓库作为 legacy。
- **仓库内调用证据：** `.github/workflows/apply-v105.yml` 已通过 GitHub API 调用 Relay 的 `workflow_dispatch`，workflow ref 为 `main`，并传入上述三个输入。这是仓库内 workflow 到 Relay 的真实调用方式，不代表当前 ChatGPT Connector 或自建 MCP 已提供直接 dispatch 工具。
- **PR #77 仅为 Legacy fallback：** Relay 仍保留 `issue_comment` 触发器，限 PR #77 且作者关联为 OWNER/MEMBER/COLLABORATOR，评论以 `/dispatch ` 开头。它不是唯一入口，也不是默认路径；不得再写成“固定唯一 Relay 入口”。
- **自建 MCP endpoint 是独立资产：** `https://my-github-mcp.tianxinyuan881.workers.dev/mcp`。历史记录中曾成功执行 MCP initialize/tools/list 与只读 get_file；最近一次记录为 HTTP 1010 `browser_signature_banned`。Server 源码、当前工具 schema、认证/allowlist/写入授权及是否暴露 dispatch 均未验证。不得猜测工具名，不得把它与平台 Connector 混为一谈，也不得宣称当前可用或不存在。
- **权威操作契约：** [GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md)。新对话必须先读该文件与当前 Relay YAML。
- **安全边界：** Relay workflow allowlist 不是用户授权。常规代码 PR 的对应生产部署按持续预授权规则执行；Secret/凭据变更、破坏性资源操作及核心架构不可逆变更仍遵守专项安全门禁；不得读取或输出 `DISPATCH_TOKEN` 明文。
## 3. Cloudflare 凭据与授权

- Cloudflare Actions 授权事实、Secret 名称、使用工作流、作用边界和安全要求，统一见 `CLOUDFLARE-ACTIONS-AUTHORIZATION.md`。
- Token 明文只能保存在 GitHub Actions Secrets；不得写入源码、Markdown、Issue、PR 评论、日志、模型上下文或提交历史。
- 不得要求用户再次提供已经登记的 Secret 名称或重复说明 Cloudflare 已授权事实。若真实运行显示缺少 Secret / 权限，再依据具体日志说明缺失项。
- GPT 对话和 GitHub Connector 不应尝试读取或输出 Secret 明文；GitHub Secrets API 的不可读性不等于 Secret 未配置。

## 4. 当前执行硬边界

- 必须先按 `BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md` 查当前 main、所有分支和 PR 的完整状态及相关成果差异，然后核对目标 PR 的 base/head、完整 SHA、历史验收记录和最新 Actions 证据；不要沿用过期摘要。
- 不得要求用户重复提供仓库、PR、分支或既有验收信息；先查项目账本和 GitHub。不得把未合并分支中的成果描述为 main 已完成。
- 安装冻结只禁止安装和新增依赖，不是全项目只读；Build 当前独立禁用，不得执行 `npm run build` 或触发会运行 Build 的流程。
- PR CI 仅执行 base-to-head 变更相关测试；纯 Markdown 文档变更为 DOCS_ONLY。全量测试在合并后 main 验证运行，不阻塞 PR 合并。
- L4 仅前端/UI 变更运行；OIDC 验证仅 Runner 链路变更运行。其他不适用项直接跳过，不列为待办。普通 task-bound Runner 日志投递是运行时功能，不等同于 PR OIDC 验证。
- 相关测试及适用负向门禁通过即预授权合并和相应生产部署，不逐轮请示；执行前核对精确 HEAD。HEAD 漂移或负向门禁失败时暂停。普通测试通过不能覆盖负向门禁失败。
- 汇报只报结果、SHA、适用测试/Actions 证据和实际断点，不汇报检索过程。
- 仅在确实需要用户决策、授权或遇到无法绕过的真实阻塞时暂停。不要重复查询同一个旧 Run，不要空转。
- 工作方式：优先复用现有分支、PR、提交和测试成果；只有证明没有可复用工作项时才创建新分支/PR。完成最新 main、全部相关分支/PR、差异和精确 SHA 验证后，及时回收并整合已验证的独有成果，不得因历史 Draft/冻结标签将其搁置，也不得重复堆积同类 PR。
- 合并与部署：mainline 整合按当前用户指令、PR 检查和仓库门禁推进；生产部署、生产配置/资源变更分别遵守各自明确授权与安全门禁。不得把某个历史任务的“暂不合并/暂不部署”扩大成全项目长期禁令，也不得把 Preview 当成生产部署。
- 文件范围：不改与当前任务无关的文件或工作流。`worker.js` 可在既定路线和真实缺口范围内做最小必要修改并补齐测试；不得无依据整文件覆盖或重写 AgentOS 核心/精密状态机。任何仍有效的具体冻结项必须核实其当前范围和证据。
- 已有实现和验收通过的事项先查证、去重；测试通过后按授权及时合并并更新权威记录，不围绕已完成事项重复打转。

## 5. 文档维护规则

本文件是所有 GPT 对话的仓库入口。改变长期执行规则、权限边界、连接器调度方式或权威文件优先级时，必须同步更新本文件及对应专题文档，并记录变更 SHA / PR。不得只在聊天里约定而不落仓库。


### Merged-branch cleanup

- The manual-only cleanup workflow is `.github/workflows/cleanup-merged-branches.yml` (PR #1425); its narrowly scoped Connector/Relay dispatch exception is in `.github/workflows/controlled-workflow-dispatch-relay.yml` (PR #1431). See [GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md), section 8, for the exact guardrails and verified run evidence.
- Always run preview first and review the exact candidate list. Actual deletion requires a separate explicit confirmation and `confirm=DELETE`; never bypass the workflow with direct ref deletion. No unattended schedule is enabled.
- First preview evidence: Relay Run `49265034526` (HTTP 204); cleanup preview Run `49265052418`; 276 branches scanned, 0 eligible, 0 deleted. This was a preview, not a deletion.
---
