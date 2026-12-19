# GitHub Connector 与受控 Workflow Relay 操作契约

## 2026-12-19 当前 CI、合并部署与汇报规则（最高优先级）

1. **PR CI 只运行变更相关测试。** 使用 base-to-head 变更清单选择 L1/L2；纯 Markdown 文档变更标记为 DOCS_ONLY，不运行代码测试。未知/无法映射的代码变更仍 fail-safe 执行完整相关测试集，不得静默漏测。
2. **全量测试在合并后 main 验证。** main push 验证负责完整测试；全量测试不作为 PR 合并阻塞项。PR 的变更相关测试与必须适用的负向门禁必须通过。
3. **条件化验证。** L4 四设备矩阵只对前端/UI 变更运行；非前端变更不强制、不手动覆盖触发。OIDC 验证只针对 Runner 链路变更；普通任务的 task-bound Runner 日志投递仍按其运行时契约执行，不把它误称为 PR OIDC 验证。其他不适用项直接 SKIPPED/NOT_REQUIRED，不列为断点或待办。
4. **常规代码变更预授权。** 相关测试与适用负向门禁通过，即构成用户对该 PR 合并及相应生产部署的持续预授权，不逐轮请示。执行前必须核对 PR head、base 与当前 main 的精确 SHA；HEAD 漂移或负向门禁失败时暂停，重新核对/修复后再继续。普通测试通过不能覆盖负向门禁失败。
5. **汇报只报结果。** 只报告实现/提交/合并/部署结果、精确 SHA、适用测试与 Actions 证据、实际断点；不叙述检索、浏览或排查过程。SKIPPED/NOT_REQUIRED 只在确实影响验收判断时说明。

本规则覆盖此前“每次合并和生产部署分别逐次请示”的通用旧条款。涉及 Secret 明文、破坏性资源删除、账户/凭据安全边界或核心架构不可逆变更的操作，仍遵守各自专门安全门禁。


> **适用范围：** ChatGPT/GPT/执行 Agent 对 tianxin1300/openmanus-gateway 的远程 GitHub 仓库读取、变更、PR 协作与 GitHub Actions 调度。本文记录平台 GitHub Connector 与仓库 Relay 的职责边界，不描述或替代产品内 Worker/MCP 运行时。

## 1. 连接器身份与执行面边界

- 当前 ChatGPT 会话使用的 GitHub Connector 是 mcp__GitHub__... 工具组。它代表平台侧已连接的 GitHub 账号/安装授权；实际可读写仓库及可用动作以当前会话真实暴露的工具和 GitHub 授权为准。
- 它不是仓库中的 npm 依赖、前端模块、GitHub Actions workflow，也不是需要部署到 Cloudflare 的服务。
- 仓库自身的 Worker/MCP endpoint、Workbench 内的 GitHub 客户端或 frontend/index.html 应用内工具调用属于另一个执行面。它们可以服务产品运行时，但不得被误认成 ChatGPT GitHub Connector，也不得用它们替代本契约规定的远程 GitHub 仓库操作入口。
- 不得因为某个连接器没有直接的 workflow_dispatch 动作就断言无法运行 Actions；本仓库已有评论驱动的受控 Relay。

## 2. 当前 Connector 工具接口

以下是本项目操作中已核对的工具名称。每次执行仍须以当前会话实际可用工具及 schema 为准；工具缺失或权限不足时报告实际错误，不得猜测工具名或参数。

| 工具 | 用途 | 关键输入/输出 |
|---|---|---|
| mcp__GitHub__fetch | 读取 GitHub 仓库、目录、文件、分支、提交、PR、Issue、Actions workflow/run、状态等允许的资源 | 输入 url；返回文本内容 |
| mcp__GitHub__fetch_file | 按仓库路径读取文件，可指定 branch/tag/commit ref | repository_full_name、path、可选 ref；返回文件内容和 blob sha |
| mcp__GitHub__search | 搜索仓库文件与代码片段 | query、可选仓库范围 |
| mcp__GitHub__compare_commits | 比较两个 ref/commit，检查 ahead/behind 和文件差异 | repo_full_name、base、head |
| mcp__GitHub__add_comment_to_issue | 在 PR/Issue 对话中创建顶层评论；本项目用于向 PR #77 发出 Relay 调度命令 | repo_full_name、pr_number、comment；返回 comment ID |
| mcp__GitHub__fetch_issue_comments | 读取 PR/Issue 的评论，核对 Relay 调度评论是否真实写入 | repo_full_name、issue_number；跨页返回评论 |
| mcp__GitHub__fetch_commit_workflow_runs | 按提交 SHA 与触发 event 查询关联的 Actions runs | repo_full_name、commit_sha、可选 event |
| mcp__GitHub__fetch_workflow_run_jobs | 读取指定 Actions Run 的 Jobs，取得 job ID 与结论 | repo_full_name、run_id |
| mcp__GitHub__fetch_workflow_job_logs | 读取指定 Actions Job 的日志 | repo_full_name、job_id |

文件更新、分支创建、提交和 PR 创建等写操作只能在用户授权范围内执行；更新既有文件前先读取当前 blob SHA，避免覆盖并行修改。读取权限、评论权限和代码写入权限必须分别验证，不能互相推断。

## 3. 当前主路径：直接 workflow_dispatch Relay

Relay 文件 `.github/workflows/controlled-workflow-dispatch-relay.yml` 在当前 main 中为 active，支持直接 `workflow_dispatch`。直接触发 Relay 的请求结构如下（示意，不是要求照抄执行）：

```yaml
ref: main
inputs:
  target_workflow: "verify-project.yml"
  target_ref: "目标分支或 commit SHA"
  target_inputs: "{}"
```

字段含义：
- `target_workflow`：目标 workflow 文件名（只允许 Relay YAML 中的白名单类别/特殊例外）。
- `target_ref`：目标 workflow 的分支或 commit ref。
- `target_inputs`：目标 workflow 输入的 JSON 字符串，必须符合该 workflow 的专属 schema；不需要输入时为 `{}`。

GitHub App 多仓库路径由 [GITHUB-APP-INSTALLATION-AUTH.md](./GITHUB-APP-INSTALLATION-AUTH.md) 约束：后端只对当前用户已安装、已选择的仓库触发；先验证 Relay 文件的受信 Git blob SHA `33d511a8818bdb8526647dd15782bbb7eca8a940`，再检查 Relay 与固定目标 `verify-project.yml` 均 active。当前 App UI 只允许目标仓库默认分支。Relay workflow_dispatch 可在包含同一受信 Relay 文件的仓库运行；Relay Job 用本次运行短时 GitHub Actions token（仅 Actions write）触发同仓库目标 workflow，不读取全局 Worker `GITHUB_TOKEN`，也不要求每仓库配置 `DISPATCH_TOKEN`。必须核对 HTTP 200（含 workflow_run_id）或历史 HTTP 204，并单独回读目标 Run。

仓库内调用方证据：`.github/workflows/apply-v105.yml` 使用 GitHub API 调用 `controlled-workflow-dispatch-relay.yml/dispatches`，Relay workflow ref 为 `main`，输入为 `target_workflow`、`target_ref`、`target_inputs`。这证明仓库内 workflow 可以直接调用 Relay；不证明 ChatGPT 平台 Connector 或自建 MCP endpoint 暴露相同动作。

## 4. PR #77 评论入口：Legacy / fallback

Relay 仍保留 `issue_comment` 触发器作为 legacy fallback，但只在原仓库 `tianxin1300/openmanus-gateway` 接受 PR #77 的 pull-request 顶层评论，作者关联必须为 OWNER、MEMBER 或 COLLABORATOR，评论正文以 `/dispatch ` 开头。其他仓库的 issue_comment 事件被拒绝。该入口不是默认调度方式。

只有直接 `workflow_dispatch` 入口确实不可用且当前会话具备评论权限时，才考虑 fallback：
1. 读取目标 workflow 当前 allowlist/schema、目标 ref 与完整 SHA。
2. 向 PR #77 发布格式为 `/dispatch {"workflow":"目标.yml","ref":"目标ref","inputs":{}}` 的评论。
3. 记录 comment ID 并回读评论；确认 Relay 的 `issue_comment` Run 和 Job 日志。
4. 核对目标 workflow Run 的 event、ref、head SHA。第一条评论是否已处理未查清前不得重复评论。

不得把 PR #77 描述为固定唯一入口；历史文档中此类表述已过时。

## 5. 两种 GitHub Connector 必须区分

- **ChatGPT 平台 GitHub Connector：** 当前会话暴露为 `mcp__GitHub__...` 工具组。当前工具清单没有原生 `workflow_dispatch` 动作；存在 fetch、文件读取/更新、PR/Issue 评论等具体工具，使用前仍须核对实时 schema。
- **仓库自建 MCP endpoint：** `https://my-github-mcp.tianxinyuan881.workers.dev/mcp`，是独立资产，不等于平台 Connector 或 Relay。仓库验收记录显示此前 initialize/tools/list 与只读 get_file 曾成功，后续 endpoint 探测返回 HTTP 1010 `browser_signature_banned`。Server 源码、部署仓库、当前工具 schema、认证、仓库 allowlist、写入授权以及是否暴露 workflow dispatch 均未验证。不得猜测工具名或宣称已具备 dispatch 能力；需要源码/部署证据与当前安全实测才能关闭此缺口。

## 5. 结果判定与审计记录

每次调度至少记录：

- 目标仓库、目标 workflow、目标 ref/branch、调度前完整目标 SHA；
- PR #77 comment ID 与评论正文；
- Relay Run ID、Job 结论、关键日志证据及 dispatch HTTP 200（含 workflow_run_id）或历史 HTTP 204 是否实际出现；
- 目标 workflow Run ID、event、head branch、head SHA、各 Job 结果；若 Relay 去重跳过，记录其复用的既有 Run ID；
- 结果状态：PASS、FAIL、SKIPPED、BLOCKED、QUEUED、IN_PROGRESS、NOT_RUN 或 NOT_REQUIRED。不得将 skipped、旧 SHA 的成功记录或只创建了评论当作本次 PASS。

历史成功 Run 只能作为机制曾经工作过的证据，不能替代本次目标 SHA 的验证。

## 6. 关联权威文档

- GPT 对话统一入口：GPT-FIRST-READ.md、GPT-START-HERE.md。
- GitHub App 安装授权与多仓库调度：[GITHUB-APP-INSTALLATION-AUTH.md](./GITHUB-APP-INSTALLATION-AUTH.md)。
- 跨对话协作记忆：PROJECT-MEMORY.md。
- 分支/PR/测试/交接执行链：DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md。
- Cron Issue Agent：.github/CRON-ISSUE-AGENT.md。
- Actions 测试分层：GITHUB-ACTIONS-LAYERED-TEST-STRATEGY.md。
- Cloudflare Actions 凭据与权限范围：CLOUDFLARE-ACTIONS-AUTHORIZATION.md。

本文件是 Connector 身份、工具接口和 Relay 调度流程的单一操作说明。其他文档应链接到这里，不应复制出另一套工具名、endpoint 或调度规则。


## 8. Manual merged-branch cleanup (PR #1425 + PR #1431)

The repository now exposes the existing merged-branch cleanup workflow through the established Connector → PR #77 → Relay → Actions path. This is an on-demand, manual operation; no scheduled unattended deletion is enabled.

- **PR #1425** added `.github/workflows/cleanup-merged-branches.yml`; merged to main as `16d5fb933fc13f7a42e36313e0a25492c9d88db4`.
- **PR #1431** added the narrow Relay exception and contract tests; merged to main as `d481ef06ad332405806f63645193ab60b01a5380`.
- The Relay exception admits only the exact workflow filename `cleanup-merged-branches.yml`, requires target ref `main`, permits only `mode`, `min_age_days`, and optional `confirm`; mode is `preview|delete`, age is 30–3650 days, delete requires exact `confirm=DELETE`, and preview must not carry the delete confirmation.
- The cleanup workflow itself protects the default/main branch, protected branches, release/hotfix and environment branches, branches used by open PRs, and any branch whose current tip SHA no longer exactly matches the merged PR head SHA. It rechecks eligibility immediately before deletion.
- **Required operating sequence:** always dispatch `mode=preview` first; inspect every candidate's branch, merged PR, merge age, and tip SHA; ask for explicit user confirmation of the displayed candidate set; only then dispatch `mode=delete` with `confirm=DELETE`. A previous authorization to run preview does not authorize later deletion. Never call a direct delete-ref action to bypass this workflow.
- **Verified first preview:** Connector comment ID `7695481342` on PR #77; Relay run `49265034526` succeeded and logged dispatch HTTP 204; cleanup preview run `49265052418` succeeded on main SHA `d481ef06ad332405806f63645193ab60b01a5380`. It scanned 276 branches and 141 closed PRs merged against main; 0 branches met all deletion conditions; 0 branches were deleted. The log explicitly confirmed preview-only/no refs changed.
- **No scheduled cleanup is enabled.** The assistant may run a preview on request through the Connector. Deletion remains a separate, explicitly confirmed action.

Do not describe the first preview as a cleanup deletion or claim any branch was removed. The workflow implementation and Relay allowlist are separate layers; both PRs are required for the end-to-end path.


---
