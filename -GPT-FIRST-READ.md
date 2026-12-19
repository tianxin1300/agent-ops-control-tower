# GPT / Agent 必须首先读取此文件

> **本文件是仓库根目录按文件名排序的首个普通文件。任何 GPT、ChatGPT、Manus、Agent 或自动化协作者，开始任何仓库工作前必须先读本文件。不得跳过，不得凭聊天记忆或旧摘要代替。**

## 每次任务的第一优先入口

1. **GitHub Connector**：使用当前会话真实可用的 GitHub Connector 工具，先读取当前 `main`、本文件指向的权威文档和实时仓库证据。不得猜工具能力，不得要求用户重复提供已有仓库配置。
2. **Actions Relay**：优先使用 `.github/workflows/controlled-workflow-dispatch-relay.yml` 的直接 `workflow_dispatch`。Relay workflow ref 为 `main`，输入为 `target_workflow`、`target_ref`、`target_inputs`。执行后核对 Relay Run/Job 的 HTTP 200（含 workflow_run_id）或历史 HTTP 204，以及目标 Run 的 event、ref、完整 SHA 和结果。
3. **PR #77**：仅为 Legacy / fallback 的 `issue_comment` 路径，不是默认入口，也不是唯一入口。不得再把 PR #77 当作首选调度方案。
4. **Cloudflare 配置核对入口**：GitHub 仓库 **Settings → Secrets and variables → Actions → Variables**。先核对现有 Cloudflare 相关变量名称、用途及 workflow 引用；同时读取 `CLOUDFLARE-ACTIONS-AUTHORIZATION.md` 核对 Secrets 中敏感凭据的名称与注入方式。
5. **凭据安全**：Cloudflare API Token 明文只能放在 GitHub Actions **Secrets**，不得放入 Variables、源码、Markdown、Issue、PR 评论或日志。不得尝试读取、回显或索取 Token 明文。API 无法读取 Secret 值不等于 Secret 未配置。
6. **禁止混淆**：当前会话 GitHub Connector、仓库自建 MCP endpoint、GitHub Actions Relay 是三个不同资产。必须分别按当前真实工具 schema 和仓库证据核实，不得混为一谈。

## 2026-12-19 当前 CI、合并部署与汇报规则（最高优先级）

1. **PR CI 只运行变更相关测试。** 使用 base-to-head 变更清单选择 L1/L2；纯 Markdown 文档变更标记为 DOCS_ONLY，不运行代码测试。未知/无法映射的代码变更仍 fail-safe 执行完整相关测试集，不得静默漏测。
2. **全量测试在合并后 main 验证。** main push 验证负责完整测试；全量测试不作为 PR 合并阻塞项。PR 的变更相关测试与必须适用的负向门禁必须通过。
3. **条件化验证。** L4 四设备矩阵只对前端/UI 变更运行；非前端变更不强制、不手动覆盖触发。OIDC 验证只针对 Runner 链路变更；普通任务的 task-bound Runner 日志投递仍按其运行时契约执行，不把它误称为 PR OIDC 验证。其他不适用项直接 SKIPPED/NOT_REQUIRED，不列为断点或待办。
4. **常规代码变更预授权。** 相关测试与适用负向门禁通过，即构成用户对该 PR 合并及相应生产部署的持续预授权，不逐轮请示。执行前必须核对 PR head、base 与当前 main 的精确 SHA；HEAD 漂移或负向门禁失败时暂停，重新核对/修复后再继续。普通测试通过不能覆盖负向门禁失败。
5. **汇报只报结果。** 只报告实现/提交/合并/部署结果、精确 SHA、适用测试与 Actions 证据、实际断点；不叙述检索、浏览或排查过程。SKIPPED/NOT_REQUIRED 只在确实影响验收判断时说明。

本规则覆盖此前“每次合并和生产部署分别逐次请示”的通用旧条款。涉及 Secret 明文、破坏性资源删除、账户/凭据安全边界或核心架构不可逆变更的操作，仍遵守各自专门安全门禁。

## 必须继续读取的仓库权威入口

按顺序读取：

1. `GPT-START-HERE.md`
2. `AGENTS.md`
3. `BRANCH-PR-DELIVERABLE-RECONCILIATION-POLICY.md`
4. `GITHUB-CONNECTOR-OPERATING-CONTRACT.md`
5. `CLOUDFLARE-ACTIONS-AUTHORIZATION.md`
6. `AGENT-CONTINUITY-AND-HANDOFF.md`
7. `PROJECT-MEMORY.md` 与 `ACCEPTANCE.md`
8. 本任务涉及的代码、测试、分支、PR、提交差异和最新精确 SHA Actions 证据。

## 仓库首页与后续操作

- [README.md](./README.md) 是仓库首页导航，已包含本置顶入口的说明。
- [GPT-START-HERE.md](./GPT-START-HERE.md) 是 GPT 接手流程。
- [AGENTS.md](./AGENTS.md) 是所有工程 Agent 的共同契约。
- 每次开始工作，先刷新 main SHA，再按核销政策检查全部分支、PR、提交和已有实现，先复用/回收成果，禁止重复修复和无依据新建分支。
- 普通代码 PR 的相关测试和适用负向门禁通过后，合并与对应生产部署按持续预授权执行；HEAD 漂移或负向门禁失败暂停。Secret/凭据、破坏性远程操作和核心架构不可逆变更仍遵守专项安全门禁。

**如果 GPT 只记住一个仓库文件，必须先记住并读取本文件。不得把本文件当成普通说明或可选文档。**

## 当前工程状态与交接（2026-12-16 01:45 UTC；每次任务开始须刷新）

> 本节是最近一次已核实的交接快照，不得当作永久状态。开始新任务时，先读取当前 main SHA、相关 workflow 最新 Run 和下列权威记录，再更新本节；不得沿用过期 Run 状态。

### 最新交付：对话操作栏 + 输入框工具栏统一极简灰色（2026-12-16）

- **代码提交 / Pages 部署 SHA：** `e24879c9612b1fc1018059827b8a2bfec113fec6`（main）。
- **对话操作栏：** 复制、朗读、翻译、对、错、存资料、重新生成、导出统一为文字标签和中性灰色控件；移除对/错/存资料及复制/朗读/翻译/重新生成/导出的彩色 emoji；统一 30px 高度、8px 圆角、灰底灰字、无阴影/渐变/彩色边框。反馈已选状态仅加深灰色，不改变反馈 POST/API 或知识库存储 POST/API。
- **底部输入工具栏：** 代码模式、同时启动、历史版本、GitHub 仓库、定位、语音、工具集、Direct、Plan 的按钮/选择控件统一 30px 高度、9px 圆角、12px 字号、灰底灰字；hover/选中/录音状态保持中性灰；长文字单行省略。GitHub 显示“GitHub 仓库”+灰色数字徽章。
- **触摸边界：** GitHub 44px 垂直触摸扩展、touchend/click 防重复激活、user-select:none 与展开/收起逻辑保留。
- **修改文件：** `frontend/index.html`、`frontend/visual-system.css`、`frontend/studio-components.css`、`tests/minimalist-action-toolbar.test.cjs`。
- **明确未修改：** GitHub 仓库保存 API、CORS PUT、GitHub App 安装/绑定、Token、聊天 SSE 实时状态、Worker 业务逻辑、API_BASE。
- **验证：** Verify Run [49695237328](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695237328) success，1205 tests passed / 0 failed，`npm run build` success。受控 Relay Run [49695247331](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695247331) 与目标 Verify Run [49695264692](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695264692) success。
- **Worker 生产部署：** Relay Run [49695362472](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695362472) success；Deploy Run [49695370243](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695370243) success；Version ID `e2e2a118-18cf-4a8b-aae0-ca590d92cdf6`；Deployment ID `20ffcc00-935e-43a3-9612-26dbfd8ef749`；Cloudflare API 确认 100% traffic。
- **Pages 生产部署：** Relay Run [49695354987](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695354987) success；Deploy Run [49695379617](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49695379617) success；Production Deployment ID `46c29a13-6455-41d0-be05-54c7ac961f3b`；[本次部署预览](https://46c29a13.zhineng-et5.pages.dev)，稳定生产地址 [zhineng-et5.pages.dev](https://zhineng-et5.pages.dev)。
- **仓库复核：** main 为唯一提交线；扫描完整 Git tree，远端分支 132 个、开放 PR 20 个；未见本轮对话操作栏/工具栏改动的专属候选 PR；未创建新分支或 PR。
- **待用户验收：** iPad 刷新生产页面，检查对话气泡操作按钮与底部工具栏是否统一灰色、尺寸一致、选中态只加深灰、GitHub 数字徽章与 44px 触摸正常。自动化测试不替代 iPad 实机验收。

### 历史交付：iPad 底部工具栏统一尺寸与 GitHub 仓库数字徽章（2026-12-16）

- **代码部署 SHA：** `c0a912929883b014ace07c1109b99ad56942dc90`（main；后续文档同步不改变前端部署内容）。
- **修复范围：** `frontend/studio.js`、`frontend/studio-components.css`、`tests/github-app-touch-target.test.cjs`。底部工具栏代码模式、同时启动、历史版本、GitHub 仓库、定位、语音、工具集、Direct、Plan 统一 30px 视觉高度、内边距、13px 圆角、12px 字号；长标签单行省略。GitHub 按钮显示“GitHub 仓库”+数字圆徽章，不再将“已选 N 个”写入文字。
- **触摸边界：** GitHub 按钮仍使用原生 touchend/click 防重复激活与 user-select:none；透明伪元素在按钮外延伸 7px，上下总触摸高度 44px，且 overflow:visible 防止触摸区域被裁切。按钮展开/收起逻辑未改。
- **禁止触碰项核对：** 未修改保存 API、CORS PUT、GitHub App 安装/绑定、Token、聊天 SSE 实时状态、Worker 业务逻辑或 API_BASE。Worker 仅按用户要求重新部署以提供新 Version ID。
- **回归测试：** `tests/github-app-touch-target.test.cjs`；Verify Run [49693810556](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693810556) success，1202 passed / 0 failed；`npm run build` success。受控 Relay Run [49693849223](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693849223) success；目标 Verify Run [49693869134](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693869134) success。
- **Worker 生产部署：** Relay Run [49693954877](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693954877) success；Deploy Run [49693971196](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693971196) success；Worker Version ID `c5ef1e47-ab09-4f1f-8ee8-9aeffb1c6f00`；Cloudflare Deployment ID `bc7076a9-fa82-4da0-81ba-c1e63b8a0621`，Cloudflare API 确认 100% traffic。
- **Pages 生产部署：** Relay Run [49693962878](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693962878) success；Deploy Run [49693975631](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49693975631) success；Pages Production Deployment ID `74cd8dac-3c4d-4280-b794-c84871e24cc4`，deploy stage success；[部署预览](https://74cd8dac.zhineng-et5.pages.dev)，稳定地址 [zhineng-et5.pages.dev](https://zhineng-et5.pages.dev)。
- **分支/PR核对：** 已读取远端分支分页（132 个分支）与全部当前开放 PR（20 个）；未发现标题指向本次工具栏对齐的候选，未创建新分支或 PR。
- **待用户验收：** iPad 刷新生产页面，核对整排九个控件高度一致、长文字不换行、GitHub 数字徽章显示、触摸区域可正常展开/收起且无蓝色文字选择点。自动化测试通过不替代 iPad 实机验收。

### 历史交付：GitHub App 仓库选择保存后自动收起（2026-12-16）

- 当前主线实现 SHA：`7f10a582fac0d27409710025091e6cd49495c2be`；当前 main 最新文档 SHA：`c5f9e9dd83654efc3540c591e2715a48ee2280a9`。
- 已修复 `frontend/studio.js` 保存成功后调用 `ghAppRefresh(true)` 强制重新展开的问题；现在成功保存后按钮显示“GitHub 仓库 · 已选 N 个”，面板自动收起，同一工具栏显示“已保存 N 个仓库”2 秒后消失，标签继续双向切换。
- 回归测试：`tests/github-app-touch-target.test.cjs`；Verify Run [49691660283](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691660283) success（`npm test` / `npm run build`）。
- Worker Version `65518128-ccdd-4fd2-8570-8a1c11fe4879`，Deployment `b0994d0e-7f7d-4cb8-8978-e93df83217d3`，Worker Run [49691817879](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691817879) success。
- Pages Deployment `d46a9195-6b9f-4cdb-87f9-c095835c1215`，Production stage success；Pages Run [49691867158](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691867158) success。
- Relay Runs：[Worker 49691796869](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691796869)、[Pages 49691849688](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691849688)，均 success。
- 用户待在 iPad 实测：保存后自动收起、2 秒提示、点击仓库标签可展开/收起。自动化通过不等于 iPad 实机通过。

### 历史验收：线上聊天 SSE 实时任务状态（保留原始记录）

- **当前主线：** `main`；本次交接文档提交：`b8af92a2de9cf35e1d1337ea04bea460448b54d6`；浏览器诊断脚本最新提交：`13adfee971c7cdb4511b3e99860cdb48fb03b6cb`（此前修复 `chatResponses` 未定义引用的提交为 `a2209b6970a19821ff93d8482bc3d72fabd2dfef`）。
- **已实现并已部署的业务代码：** SSE 任务事件与长任务流式输出，相关业务提交 `fc6daccbd71c05b76f8e3af4edce313096315dd7`。Worker 部署 Run `49580302955`；Pages 部署 Run `49580427283`。本轮仅修改浏览器测试脚本，**不得因测试脚本修改而重新部署 Worker/Pages**。
- **已通过的真实 Worker 验证：** Run `49582463315`。长任务真实输出 4,191 字符；真实上游 404 触发 `model_error → model_retry → model_start` 并由备用模型完成。此证据不等于 `model_timeout` 专项已通过，也不等于手机浏览器端到端已通过。
- **浏览器验收尚未通过：** Run `49628647104`（目标 Job `152843329791`）在等待首个可见 `.task-live-event` 时失败；未进入可确认的真实任务发送与完整 SSE UI 验收，且没有生成 Artifacts。不得报告浏览器验收通过。
- **失败证据补强已提交：** 初始诊断提交 `df2f08c296188314fd3925bc046bd098648aa947`，后续修复提交 `a2209b6970a19821ff93d8482bc3d72fabd2dfef`（删除未定义 `chatResponses` 依赖，使用代理捕获的真实 SSE 响应体）、`13adfee971c7cdb4511b3e99860cdb48fb03b6cb`（分别保留浏览器原始 POST 与代理收到的 POST）。脚本现包含请求、响应状态/前500字符、首批原始 SSE、前端回调计数、失败 DOM/截图、控制台与页面错误诊断字段；尚未获得新的独立浏览器 Run 结果，且尚未由目标 workflow 的 `node --check` 实际验证。
- **下一步唯一工作：** 先修复并静态检查上述测试脚本，确保失败时仍上传完整诊断 Artifacts；然后通过 GitHub MCP Connector 的 workflow-dispatch 写操作，直接触发 `.github/workflows/controlled-workflow-dispatch-relay.yml`（Relay ref=`main`），再由 Relay 派发真实目标 workflow 文件 `test-mobile-chat-e2e.yml` 到 `main`（该文件的 `name`/显示名称是 `test-live-chat-browser`，不能把显示名称误当成文件名）。目标 workflow 的唯一输入为可选 `request_id`，Relay 的 `target_inputs` 应为 JSON 字符串，例如 `{"request_id":"live-sse-diagnostics-<唯一标识>"}`。读取 Relay 与目标 Run/Job 日志和 Artifacts，按证据区分请求未发出、认证失败、SSE 未到达或前端未解析。不得用 PR #77 旧评论入口替代直接 dispatch。
- **验收边界：** 诊断脚本变更只需重跑浏览器测试，不触发 Worker/Pages 部署；只有业务代码发生变化且用户授权时才重新部署。不得把 404 重试链写成 timeout 通过；不得把 Worker 真实测试通过写成手机浏览器端到端通过。


### GitHub MCP Connector：直接触发受控 Relay 的真实调用契约（不可用 PR 评论代替）

本项目的调度链必须是 **GitHub MCP Connector → GitHub Actions workflow_dispatch → controlled-workflow-dispatch-relay.yml → 目标 workflow**。不是向 PR #77 发评论，也不是 rerun 旧 Run。

- Relay workflow API：`POST https://api.github.com/repos/tianxin1300/openmanus-gateway/actions/workflows/controlled-workflow-dispatch-relay.yml/dispatches`
- Relay 自身 ref：`main`
- 请求 body 的准确结构：

```json
{
  "ref": "main",
  "inputs": {
    "target_workflow": "test-mobile-chat-e2e.yml",
    "target_ref": "main",
    "target_inputs": "{\"request_id\":\"live-sse-diagnostics-<唯一标识>\"}"
  }
}
```

- 目标 workflow 文件是 `.github/workflows/test-mobile-chat-e2e.yml`；其 YAML `name` 为 `test-live-chat-browser`，声明 `workflow_dispatch`，仅有可选输入 `request_id`。Relay 的 `target_workflow` 必须填写文件名 `test-mobile-chat-e2e.yml`，不能填写显示名称。Relay 会校验目标文件名、ref 和 inputs，然后使用本次 Relay Job 的短时 GitHub Actions token（Actions write）调用目标 workflow；不读取全局 Worker `GITHUB_TOKEN`，也不要求 `DISPATCH_TOKEN` Secret。
- 触发成功的第一层证据是 GitHub 对 Relay dispatch 请求返回 HTTP 200（含 workflow_run_id）或历史 HTTP 204；第二层必须读取新建 Relay Run，确认 `event=workflow_dispatch`、`head_branch=main`，并从 Job 日志确认验证通过及向目标 workflow dispatch HTTP 200（含 target Run ID）或 HTTP 204；第三层读取新建目标 Run，确认 `event=workflow_dispatch`、`head_branch=main`、head SHA 与调度前记录一致。
- **MCP 工具能力边界必须如实核验：** 当前会话可见的 `mcp__GitHub__...` 工具清单中没有 workflow-dispatch/create-dispatch 动作；其中 `mcp__GitHub__fetch` 明确是 GET-only，不能拿它发送上述 POST。不得臆造工具名或把 fetch/rerun/comment 冒充 dispatch。执行本链需要当前会话真实暴露的 GitHub MCP workflow-dispatch 动作；若工具未暴露，状态必须记为 BLOCKED，不能声称已触发。仓库自建 MCP endpoint 是另一资产，只有其当前 `tools/list` 证明确实暴露对应动作后才能调用。

### 每次交付必须回写

将本轮真实结果同步到 `PROJECT-MEMORY.md`、`ACCEPTANCE.md` 或已有对应权威账本，并更新本节交接快照：准确 SHA、文件路径、测试结果、Actions Run/Job ID、部署状态、未完成项。不要新建重复状态文档；不要只更新本文件而不更新对应权威验收记录。


### GitHub App 多仓库授权（2026-12-16；状态刷新/双仓库同步已部署，待 iPad 只刷新验收）

- 权威专题：[GITHUB-APP-INSTALLATION-AUTH.md](./GITHUB-APP-INSTALLATION-AUTH.md)。App `openmanus-gateway-app` 已安装；用户确认 GitHub Installation 的 Only select repositories 中授权 `tianxin1300/openmanus-gateway` 与另一个九一仓库。iPad Connect 按钮触摸与 GitHub 跳转实测通过，触摸代码冻结不再改。
- 失败根因：前端曾只在 `github_app=connected` query marker 存在时执行回跳恢复；用户从 GitHub 安装页手动返回/重新打开 Pages 不带 marker。原初始化静默查询没有展开已连接仓库面板；旧 KV 还只记录首次单仓库授权。
- 当前实现：每次页面初始化/刷新无条件请求带登录态的 `GET /api/github/app/status`，不依赖回跳 query。成功后按钮显示“GitHub 仓库”、自动展开仓库列表，并显示服务端状态（已安装/未安装/查询失败）、GitHub 账号、Installation 仓库名称/数量、产品端已选数量。未登录时也会发起请求，由服务端返回 401 并在 UI 显示查询失败，不会伪报未安装。
- 旧记录迁移：旧版单仓库记录通过历史授权仓库数量与已选 ID 快照识别；后来在 GitHub Installation 新增授权的仓库会在首次状态查询时增量同步。产品端保存过选择后记录 Installation 授权快照，后续只增量加入 GitHub 新授权仓库，不会恢复用户主动取消的仓库；撤销仓库会剔除。
- 安全：服务端按当前聚合体用户隔离 KV；每次状态/保存/dispatch 重新验证 App Installation 和 GitHub 当前授权范围。产品端未选、Installation 未授权或已撤销的仓库仍 Default Deny。
- **最终代码 SHA：** `8e0708a183fb95c7a066648420b8bac6d894ae0b`。L1/L2 + Build Run [49676716655](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49676716655) success。
- **Worker 生产部署：** Run [49677012865](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49677012865) success；Version `4b6fea93-7509-4e38-8062-f5d1ae725a3f`（856）；Deployment `66bcff60-9cc6-488e-b7f1-19939a2d71bd`，100% 流量。
- **Pages 生产部署：** Run [49677016956](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49677016956) success；Pages Deployment `ee8ce85e-7a2f-4cf6-b997-4b0b899f68e2`，deploy stage success；[部署预览](https://ee8ce85e.zhineng-et5.pages.dev)。
- Relay Runs：Worker [49676990109](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49676990109) success；Pages [49677000121](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49677000121) success。
- 本轮未修改 Connect 按钮触摸代码、`GITHUB_TOKEN`、GitHub App secrets、Worker bindings 或 `API_BASE`。
- **待验收：** 用户只需在 iPad 刷新聚合体，不需要再次点击 Connect GitHub。真实用户态 status JSON 由该用户的登录会话保护；本会话没有用户的登录 Token，不能从外部伪造/读取该私有响应。前端现在会直接显示真实服务端响应摘要，需以用户刷新后看到的“服务端状态”及两个仓库名称为准。


### 当前任务交接：GitHub App 已安装账号重新绑定（2026-12-16）

- 现行实现先由已登录聚合体用户 POST `/api/github/app/install` 创建 state + 单次 launch ticket，再导航到 Worker `GET /api/github/app/install?ticket=...`；Worker 校验 ticket 后 302 到 GitHub App OAuth authorize。callback 用 OAuth user identity + `/user/installations` 验证现有 Installation，并绑定到发起请求的产品用户；已有 Installation 无需卸载/重装。无 Installation 才走首次安装 fallback。
- 变更文件：`github-app.js`、`worker.js`、`frontend/studio.js`、`tests/github-app-installation.test.cjs`。Connect 按钮触摸事件处理未修改。
- 代码 SHA：`5c1daa3064ce299dc9db5cdad361216833f4b373`；验证 Run [49679079001](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679079001) success；1195 tests passed / 0 failed / 0 skipped；build success。
- OAuth 重新绑定流程及本轮 OAuth code-exchange 诊断修复已部署到生产。用户真实 Installation 是否绑定仍待 iPad 使用全新 OAuth code 实测确认；不能把自动化测试当作用户真实绑定。
- GitHub 官方说明：GitHub App 支持 OAuth web application flow，授权后 callback 返回 code/state，再以用户 token 查询其可访问的 App Installations：<https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app>。

### 本轮部署结果（2026-12-16；以 Cloudflare 实际部署记录为准）

- 最终 main SHA：`817fdeb024a99f28fc3622676041f2d2fe894c2c`；本次运行代码 SHA：`5c1daa3064ce299dc9db5cdad361216833f4b373`（其后仅增加交接文档）。
- 验证：Run [49679079001](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679079001) success；1195 passed / 0 failed / 0 skipped；build success。最终 main 文档提交后验证 Run [49679369962](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679369962) success。
- Worker：Run [49679414952](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679414952) success；Version 863，Version ID `b872e17a-1ea0-4b94-b514-8a45d3c5276e`；Cloudflare Deployment ID `2423bbbe-aefa-453e-bbf3-9a7b5de76376`；Cloudflare 实际查询确认 100% traffic。
- Pages：Run [49679404112](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679404112) success；Cloudflare Pages Deployment ID `a256ae98-5163-441f-a0e0-b2dca4c70f81`；production deploy stage success；部署 URL `https://a256ae98.zhineng-et5.pages.dev`。
- Worker Relay Run `49679298490` 与 Pages Relay Run `49679289973` 均 success；另有随后针对最新文档 SHA 的 Relay/target deploy Run，最终以 Worker `49679414952` 和 Pages `49679404112` 为准。
- 尚待用户 iPad 单次 Connect GitHub 实机验收；真实用户态 `/api/github/app/status` 必须以用户浏览器结果为准。

### 2026-12-16 OAuth code-exchange 故障排查与修复（最新）

- **原失败证据边界：** 用户实测 callback 已到 Worker，但旧代码把 GitHub token endpoint 的错误响应丢弃，只抛出通用 `GitHub OAuth code exchange failed`；Cloudflare Observability 在对应时间窗检索该错误无事件记录。因此无法还原那一次已消费 code 的原始 OAuth error，禁止猜测其为 `bad_verification_code` 或 `incorrect_client_credentials`。
- **Cloudflare 配置核对：** Worker 明文变量 `GITHUB_APP_ID=6239418`、`GITHUB_APP_CLIENT_ID=Iv23li6nlAA5vJZL4KQE`、`GITHUB_APP_SLUG=openmanus-gateway-app`、`GITHUB_APP_FRONTEND_URL=https://zhineng-et5.pages.dev`。Secret binding `GITHUB_APP_CLIENT_SECRET` 确实存在且类型为 `secret_text`；Cloudflare API 明确不返回 Secret 值或更新时间，故不能声称已比对它是否为 GitHub 当前最新值，也没有改写/轮换它。
- **Callback 核对：** Worker 运行时从当前 Worker origin 生成并在授权与 token exchange 两阶段复用 `https://openmanus-gateway.tianxinyuan881.workers.dev/api/github/app/callback`。用户的浏览器确实回调到该 Worker 域名；Cloudflare API 不提供 GitHub App Developer Settings 中已登记 Callback URL 的读取能力，不能声称已直接读取设置页字段。
- **新运行时验证：** 已登录用户点击 Connect 时，Worker 先用 App JWT 请求 GitHub `GET /app`（callback 阶段核验 App ID / Client ID / slug）；并在生成 OAuth state 前，用故意无效的独立 dummy code 对 GitHub token endpoint 做配置预检。预期 `bad_verification_code` 表示 client credentials 与 redirect_uri 已被 GitHub 接受；`incorrect_client_credentials`、`redirect_uri_mismatch` 等则在跳转前返回具体错误，不消耗用户真实 OAuth code。callback 的实际 code exchange 现在保留 GitHub 原始 `error`、`error_description`、`error_uri`、HTTP status、client ID 和 callback URL，并做 Secret 字符串脱敏后写日志/返回诊断。
- **代码与验证：** 代码 SHA `1e7f25c4ab64f20521199b5def74a10ddcf30127`；`npm test` 1197 passed / 0 failed / 0 skipped；`npm run build` success。验证 Run [49681873557](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49681873557) success。
- **Worker 生产部署：** Run [49681993093](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49681993093) success；Version ID `731c18cc-0404-4d84-9164-1e79dfcd3e04`；Cloudflare Deployment ID `3409ace8-b4df-408a-9527-d49a068d4fdd`；100% traffic。
- **Pages 生产部署：** Run [49682002227](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49682002227) success；Pages Deployment ID `ea9c24c9-12de-4b55-aa99-51bb770ee74d`；Production stage success；[部署预览](https://ea9c24c9.zhineng-et5.pages.dev)。Relay Runs：Worker `49681973136`、Pages `49681981039`，均 success。
- **下一步实机验收：** 用户只需在 iPad 重新点击一次 Connect GitHub，生成全新的 OAuth state/code。旧 code 不可重用，也不要刷新旧 Worker 错误页。若预检通过才会跳 GitHub；若 Secret 或 callback 不匹配，会在跳转前显示准确错误；若 callback 仍失败，页面与日志会保留 GitHub 原始错误。用户无需在聊天中发送 Secret。


## 2026-12-16 GitHub App 仓库选择保存失败：CORS PUT 修复

- **用户实测：** GitHub App 服务端状态为“已安装”，Installation 已同步 18 个仓库；在产品仓库面板只勾选 `tianxin1300/openmanus-gateway` 后点击“保存授权仓库”，页面报 `Load failed`，选择未保存。
- **真实保存接口：** `PUT https://openmanus-gateway.tianxinyuan881.workers.dev/api/github/app/repositories`，JSON body 为 `{ selected_repository_ids: string[] }`。不是 POST，也不是 GitHub API 直接保存；Worker 校验当前 Installation 授权范围后写入按产品用户隔离的 KV。
- **已确认根因：** Worker 全局 CORS `Access-Control-Allow-Methods` 原来为 `GET,POST,PATCH,DELETE,OPTIONS`，遗漏了前端实际发送的 `PUT`。Pages → Worker 的浏览器跨域预检因此不允许 PUT，导致浏览器 Fetch 报网络层 `Load failed`。此错误发生在保存业务逻辑和 GitHub API 校验之前；不能将其归因为 GitHub 返回 401/500。
- **原请求日志边界：** Cloudflare Workers Observability 对 2026-12-16 00:20–01:10 UTC 的该接口路径查询未返回匹配事件。故无法证明当时 Worker 收到 OPTIONS/PUT，也没有可引用的该次 HTTP 状态或 GitHub 原始错误；不能编造 401、500 或 GitHub 错误。代码层面的 CORS 方法遗漏已足以解释浏览器失败。修复后新增 OPTIONS 预检日志、PUT 收到/成功/失败日志和请求关联 ID。
- **修复内容：** `worker.js` 的 CORS 方法列表加入 PUT，针对仓库保存接口的 OPTIONS 返回 204 并记录请求的 Origin / requested method / requested headers；`github-app.js` 保留 GitHub API HTTP 状态、message、documentation_url 和 errors，保存失败时返回 `code`、`request_id`、`upstream` 并写结构化日志；`frontend/studio.js` 显示真实 HTTP 状态、后端错误和请求 ID，网络层失败则显示真实 PUT URL 与 CORS/网络诊断提示。
- **代码提交：** `worker.js` `127d79178b78e1751356b9df90b8450d047b9a32`；`github-app.js` `3689ba42c6481044c178742b38941f3f9599f4f8`；`frontend/studio.js` `3337133d892ab844459a3a6a2623ba00ba64aefe`；`tests/github-app-installation.test.cjs` `41e167e8fdc1736329487be045cbd8240f18b767`。均直接提交 main；无新分支、无 PR。最终运行时代码 SHA：`41e167e8fdc1736329487be045cbd8240f18b767`。
- **验证：** Actions Run [49686139416](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686139416) success；1198 tests passed / 0 failed / 0 skipped；`npm run build` success。
- **Worker 生产部署：** Relay Run [49686295878](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686295878) success；部署 Run [49686312253](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686312253) success；Worker Version ID `ef344465-32af-440d-9dd4-71febca32f51`（version 878）；Cloudflare Deployment ID `27d915a8-8b58-43ac-bf57-8035a1425b82`，100% traffic。
- **Pages 生产部署：** Relay Run [49686305457](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686305457) success；部署 Run [49686338291](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686338291) success；Pages Deployment ID `7580238f-8e77-46ac-b84f-54f6b735718c`，Production deploy stage success；部署预览 [7580238f.zhineng-et5.pages.dev](https://7580238f.zhineng-et5.pages.dev)，稳定地址仍为 [zhineng-et5.pages.dev](https://zhineng-et5.pages.dev)。
- **待用户一次性实机验收：** 在 iPad 当前生产页面刷新后，只勾选 `tianxin1300/openmanus-gateway`，点击一次“保存授权仓库”。成功应显示已保存 1 个，并刷新后仍只显示该仓库已选。若失败，页面现在会显示 HTTP 状态 / 后端错误 / request ID；提供该错误截图即可，不要重复点击。真实 Installation 和用户态选择是否成功仍以这次 iPad 验收为准。


## 2026-12-16 Workers Logs 持久化诊断已启用

- **历史日志结论：** 本次检查前，Cloudflare Worker Script Settings 的 `observability` 为 `null`，Workers Logs 未启用持久化；因此对用户先前保存失败时间窗的查询没有可用的历史 invocation/custom log，无法证明 OPTIONS/PUT 是否到达 Worker，也无法给出旧请求的 HTTP 状态或 GitHub upstream 错误。不要虚构历史日志。
- **当前日志配置：** 已对 `openmanus-gateway` 启用 Observability、Workers Logs、invocation logs、持久化和 100% sampling；Cloudflare Script Settings PATCH 后立即 GET 回读，确认 `enabled=true`、`logs.enabled=true`、`invocation_logs=true`、`persist=true`、`head_sampling_rate=1`。`wrangler.toml` 同步登记对应 observability 配置，后续部署保持配置一致。
- **最新 Worker 生产版本：** Version ID `4fa6ccc7-accf-430f-9e5b-8246e2b8f92b`；Cloudflare Deployment ID `78a4dc58-98d7-4235-ba24-b1156882bedb`；流量 100%。Worker 部署 workflow Run [49686775113](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686775113) success；该部署基于 observability 配置提交 `b38fb85c1d6b8227dcb97fcea14d48b839efbc66`。
- **最终主线验证：** Acceptance 文案的中间版本曾触发既有“自动验收项不得混入手工证据标记”测试，已修正文案；最新 main SHA `d1f9d4859c227454de7d72152ce6728f19780a7c` 的 Verify Run [49686852905](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49686852905) success，1198 passed / 0 failed / 0 skipped，build success。
- **最新 Pages 生产部署：** Deployment ID `f228b9d4-c03a-4d6d-9c1e-c64153c8907f`，production deploy stage success，部署 commit `d1f9d4859c227454de7d72152ce6728f19780a7c`；稳定生产地址仍为 `https://zhineng-et5.pages.dev`。
- **下一次实机请求：** 修复后的 PUT 预检日志和请求处理日志现已持久化。用户在 iPad 只需进行一次保存尝试；若失败，使用页面显示的 request ID / HTTP 状态与 Cloudflare Observability 查询同一请求，区分 CORS OPTIONS、PUT 处理、KV 写入和 GitHub upstream 响应。



## 2026-12-16 GitHub App 仓库选择保存后自动收起（已部署，待 iPad 复验）

- **用户反馈：** 只勾选 `tianxin1300/openmanus-gateway` 后点击“保存授权仓库”，服务端保存成功但仓库面板仍保持展开，遮挡对话输入区。
- **根因：** 保存 PUT 成功回调随后调用 `ghAppRefresh(true)`；该刷新函数会主动把面板设为展开，因此覆盖了保存成功后的收起状态。
- **前端修复：** `frontend/studio.js` 保存成功后直接采用响应中的 `selected_repository_ids` 更新已选数量，不再调用会强制展开的刷新函数；将按钮文案更新为“GitHub 仓库 · 已选 N 个”，设置 `aria-expanded=false` 并收起面板；同一工具栏位置显示“已保存 N 个仓库”，2 秒后自动隐藏。点击仓库标签仍通过原有切换逻辑展开/收起。
- **回归测试：** `tests/github-app-touch-target.test.cjs` 新增保存后收起、两秒提示、标签双向切换断言。未改动保存接口、PUT/CORS、`github-app.js`、`worker.js`、GitHub App 绑定、Token 或 API_BASE。
- **实现提交：** `frontend/studio.js` 提交 `24ddf944803bfa58cdac3f835a018f6bf65ef139`；回归测试提交 `7f10a582fac0d27409710025091e6cd49495c2be)。均直接提交 `main`，无新分支、无 PR。
- **验证：** Verify Run [49691660283](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691660283) success；`npm test` 与 `npm run build` 均通过。
- **Worker 部署：** Relay Run [49691796869](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691796869) success；Deploy Run [49691817879](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691817879) success；Worker Version ID `65518128-ccdd-4fd2-8570-8a1c11fe4879`，Cloudflare Worker Deployment ID `b0994d0e-7f7d-4cb8-8978-e93df83217d3`，100% traffic。
- **Pages 部署：** Relay Run [49691849688](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691849688) success；Deploy Run [49691867158](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49691867158) success；Pages Production Deployment ID `d46a9195-6b9f-4cdb-87f9-c095835c1215`，Production stage success；[部署预览](https://d46a9195.zhineng-et5.pages.dev)，稳定地址仍为 [zhineng-et5.pages.dev](https://zhineng-et5.pages.dev)。
- **待用户实测：** iPad 打开生产地址，检查已选 1 个时按钮折叠文案；保存成功后面板自动收起、提示显示约 2 秒后消失；再次点击“GitHub 仓库 · 已选 1 个”可展开，再点可收起。自动化测试通过不替代 iPad 实机验收。
