# P0 执行上下文与交付矩阵

日期：2026-12-11
分支：`fix/p0-agent-execution-chain`
代码验证 SHA：`07a43df3411f486d83eb1b3cb9eec4ac256739cd`；本矩阵随后仅追加验收记录提交。

## 本轮已实现

| 阶段 | 代码入口 | 持久化内容 | 状态 |
|---|---|---|---|
| S1 Feishu 安全 | Feishu OAuth、refresh、toolcheck、用户 token 存储 | 加密 token、fail-closed、保存失败传播、诊断提示 | 已实现，已提交，已定向和全量验证；MCP Connector 真实发现/认证/调用仍未完成独立核验 |
| S2 统一执行上下文与审计 | `codeTaskRecord`、`codeWorkbenchExecutionContext`、Workbench policy、channel execution envelope | user、repo、ref、task_id、operation、session、policy decision、request_id、失败恢复记录、终态审计 | Workbench 关键链路及本轮 Web/Feishu/Slack/OpenAI/Scheduled 终态审计 fail-closed 已实现、已提交、已验证；非 Workbench 入口的完整运行时覆盖仍需继续 |
| S3 固定环境与 L4 验收 | `.github/workflows/test-project.yml`、Pages readiness、安装缓存 | 固定 digest、Chromium/WebKit 四项目、Pages Preview、外部 HTTP、资源清理 | 缓存契约和 Canary 次级失败已修复；`8321d942` 的 Pages readiness、Chromium iPhone 14 和三个 WebKit 项目均真实通过 |
| S4 save | `/api/code/branch/save-file` | checkpoint、真实文件 SHA、操作者审计、任务事件 | 已实现，已提交，已验证 |
| S4 verify | `/api/code/verify`、`codeVerifyStart` | verify 前授权意图、request_id、Runner lock、run record | 已实现、已提交、已定向验证；当前 SHA 的真实 GitHub lifecycle E2E 已通过 |
| S4 preview | `/api/code/branch/preview` | Pages request_id、pending 状态、任务上下文和事件 | 已实现、已提交、已验证；当前 SHA 的真实 Pages Preview readiness 已通过 |
| S4 merge | `/api/code/branch/merge` | merge 前授权、真实 commit SHA、history、delivery evidence、可恢复失败状态 | 已实现、已提交、已定向验证；当前 SHA 的真实 Workbench merge transaction GitHub API E2E 已通过 |
| S4 discard | `/api/code/branch/discard` | discard 前授权、分支删除、history、任务事件、恢复记录 | 已实现、已提交、已定向验证；当前 SHA 的完整 Workbench lifecycle E2E 已通过，专门真实 discard 故障恢复仍需独立证据 |
| S5 AgentOS/UEAP/Total Agent 与入口统一 | `runWorkChat`、AgentOS context、Dify、Issue/Cron、Agent Registry/MCP、Workbench | user、channel、task_id、project/repo、Manifest、policy、budget、checkpoint、events/trace | 已完成入口盘点；统一 task envelope、策略和事件关联尚未全部接入，未达到验收完成 |

## 统一上下文约束

`execution_context` 使用版本 `1`，服务端校验以下绑定：

- `user` 必须存在。
- `repo` 必须是合法的 owner/repository 形式。
- `ref` 必须是合法分支或 commit SHA。
- `task_id` 必须符合服务端 task ID 规则。
- `operation` 必须是 Workbench 操作。
- `policy.ok` 必须为 true。
- policy scope 的 principal、repo、ref、taskKey 必须与执行上下文一致。
- 同一任务允许更新 operation，但不能改变 user、repo、ref、task_id。

审计写入失败时，执行入口在外部副作用前返回 `503` 并拒绝继续。外部副作用已经发生时，返回 `partial` 或可恢复状态，并保留恢复记录。

## S5 入口盘点

| 入口 | 当前共享上下文 | 当前策略/审计 | 缺口 |
|---|---|---|---|
| Web 主聊天 Direct/Plan | `frontend/index.html` → `/v1/chat/completions`，共享 ContextBuilder | 认证、会话和模型路由；Plan 为提示层模式 | 仍需补齐统一 task envelope、budget/checkpoint/trace |
| Web 主聊天 Agent | `frontend/index.html` → `/api/chat` → `runWorkChat` → `FS_TOOLS` | 会话级 Agent 开关；命令/JSON 可自动进入；服务端工具策略继续生效 | 仍需补齐统一 task envelope 与跨入口关联 |
| Web Studio Code Mode | `frontend/studio.js` → `/v1/chat/completions`，强制 `code_mode=true`、`task_mode=code` 和当前 `code_project` | 本地持久化开关；进入现有 `codeChatEntry/codeLLM`，不是长文写作模式 | 需确保 UI、请求元数据和 Worker 路由日志保持一致 |
| Agent Operations Control Tower | `frontend/control-tower/api.js` → `/api/chat` → `runWorkChat` | 独立 CT 任务入口 | 与主聊天 Agent 开关分开核验，不混作同一入口 |
| Feishu `runWorkChat` | 与 Web 共用 `runWorkChat`、Feishu principal 和 session | Feishu scope、resource claims、事件已有 | 与 Workbench task_id 的跨入口关联仍不完整 |
| Workbench Code Mode | task_id、Manifest、checkpoint、DO lock、policy、events、runs | 本轮已补齐 save/verify/preview/merge/discard 关键阶段 | 最终统一查询接口仍待补齐 |
| OpenAI-compatible API | 通过聊天/Agent 兼容层进入 Worker | 入口级 auth 存在 | task envelope、budget、checkpoint 需继续核对 |
| Dify | Worker 中有 Dify provider 和 Agent tool 入口 | provider/Agent tool 认证存在 | 与统一 task_id、policy decision、delivery evidence 未完全贯通 |
| Issue Agent | 有长期令牌和 Agent 入口 | 独立 token 边界存在 | 需要统一 user/project/task/event 关联 |
| Cron/Schedule | `/api/tasks/schedules`、scheduled handler、`agentContextBuild(channel=schedule)` | schedule 入口和运行状态存在 | 与 Workbench task/Manifest/交付证据尚未统一 |
| Agent Registry/MCP | `/api/agents/registry`、MCP provider 调用、GitHub REST 等价实现 | provider/协议能力声明存在 | MCP connector 的外部 schema 与调用证据需在 connector 侧继续核验 |

本矩阵是代码盘点和当前实现状态记录，不替代真实外部验收。`1df33bf7` 已完成当前 S4 主交付链的 L3/L4 外部验收和四浏览器验证；专门的 discard 故障恢复、Worker Preview runtime 以及 S5 剩余入口统一仍未全部验收。

## 验证记录

- `node --test tests/p0-feishu-hardening.test.cjs tests/workbench-behavior.test.cjs`：55/55 通过。
- `node --test tests/workbench-behavior.test.cjs tests/workbench-acceptance.test.cjs tests/workbench-worker-runtime-acl.test.cjs`：124/124 通过。
- `node --test tests/workbench-execution-context.test.cjs`：1/1 通过。
- `npm test`：1085/1085 通过。
- `npm run build`：通过。
- `npm run lint`：通过。
- `git diff --check`：通过。
- 环境准备 `48778317503`（`74ca1e00`）：success；L4 `48778321413`：failure，Chromium `26 passed / 7 failed`，WebKit iPhone 14、iPhone 13 Pro、iPad 9 因 Chromium 前序失败未执行。
- 环境准备 `48780056110`（`cf234454`）：success；L4 `48780059536`：failure，Chromium `26 passed / 7 failed`，WebKit 三项目因前序失败未执行。
- 最新环境准备 `48781478193`（`920af824`）：success；L4 `48781482002`：failure，Chromium `26 passed / 7 failed`，WebKit 三项目因前序失败未执行；L1/L2 与 L3 job 均 success。
- 最新 L4 已实际恢复 prepared tooling、完成 Pages Preview/browser readiness 前置链路；失败集中在 `WB3-MOBILE-016`、mobile viewport、merged-history recovery、merge conflict、discard-audit recovery、mobile AI completion 两项。不能把 WebKit skipped 记为通过。
- 矩阵提交后的 exact SHA `016c36ee5c888aeeb0873b050d5e7bc222d83cf5`：环境准备 `48782919186` success；L4 `48782927383` failure；L1/L2 与 L3 success。Pages Preview `https://bec7bfd5.zhineng-et5.pages.dev` HTTP 200 且 Chromium 连续两次 ready；`container-v1` Node cache 与 `/ms-playwright` 浏览器预检成功，未临时安装。
- `48782927383` 的 Chromium iPhone 14 实际结果为 `25 passed / 7 failed / 1 flaky`；失败为 `workbench-mobile-preview.spec.cjs:188`、`workbench-ui.spec.cjs:450/509/551/569/671/921`，flaky 为 `workbench-ui.spec.cjs:888`。Chromium 失败导致 `webkit-iphone`、`webkit-iphone13pro`、`webkit-ipad9` 未执行，不能记为通过；secret canary 检查 135 个输出文件通过，诊断保留原始 L4 失败。
- S3 根因证据：`48762876475` 在旧 SHA `472b4f30` 的宿主 runner 保存了 `installation-node22-...-4.135.0`；`48763102078` 在固定容器中使用 `HOME=/github/home`、`PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`，同名宿主缓存未命中，因而 Wrangler 缺失并阻断 L4。
- S3 修复：宿主缓存改为 `host-v1`，固定容器新增 `container-v1` Node tooling cache；L4 使用容器契约并复用镜像内置浏览器，不现场安装浏览器；前置失败时 artifact scan 跳过并写入有界诊断摘要。
- S3 workflow 静态核查：固定 digest、四个浏览器项目、缓存路径和诊断门禁均已保留；上述三次 exact-SHA Actions 已提供环境恢复与 L4 失败证据。
- 本轮新增提交：`74ca1e00` 修复移动工具栏关闭按钮和输出区移动布局；`cf234454` 为移动输出区显式分配 grid 行；`920af824` 将移动输出区固定在运行日志上方。三次 exact-SHA L4 均仍为同一 7 项失败，说明该 UI 根因尚未闭环。
- 最新 exact-SHA `8a0b45a68fc8a62c576afc9c006f864d693e58e4` 的 L4 `48792280405` 保留了同一组 7 项 Chromium iPhone 14 失败；失败截图和 trace 显示页面已进入 `#wb-main[data-panel="code"]`，但 `frontend/aggregator-studio.css` 的移动通用规则先将 `#wb-chat,#wb-left,#wb-right` 设为 `display:none!important`，后续选择器只恢复 `#wb-left`，导致整个 `#wb-right` 结果 pane（预览、结果、状态提示和 AI 应用按钮）不可见。该证据说明七项失败共享移动 Workbench pane 可见性根因，不是七个独立的后端生命周期故障；其中 fixture UI 用例也不等同于真实 S4 外部交付验收。
- 修复提交 `f30959a373407c7463849cc2a47c394103d69226`：在 `@media(max-width:900px)` 中为 `#wb-main[data-panel="code"] #wb-right` 增加与 `#wb-left` 同级的 `display:flex!important` 覆盖；同步在 `tests/workbench-studio-layout.test.cjs` 增加静态回归契约。定向静态测试 8/8 通过，`npm run lint`、`npm run build`、`git diff --check` 通过；尚未以该 SHA 部署新 Pages Preview，Chromium/WebKit 新 L4 尚未执行。
- exact-SHA `3172904901cb75af5950a26972f72269e06a6b89` 的环境准备 `48918833712` 成功，L1/L2 `150452977569` 与 L3 `150453202056` 成功；L4 `150453202004` 对应 workflow `48918947854` 失败，Chromium iPhone 14 为 `20 passed / 13 failed`，WebKit iPhone 14、iPhone 13 Pro、iPad 9 因 Chromium 前序失败而 skipped。新日志显示 `#wb-preview` iframe 拦截编辑器操作按钮 pointer events；根因为移动规则中的 `#wb-chat,#wb-left,#wb-right{...position:absolute;inset:0}` 与后续 `#wb-right` 的 bottom/height 规则同时生效，未清除 `top:0`，使右侧 pane 从顶部覆盖编辑器。该结果确认第一轮显示修复消除了原先“右 pane hidden”表现，但暴露了同一定位规则的第二层 cascade 缺陷。
- 修复提交 `0eb3b043aee312e76595e061cd8b3810bd15b28f`：在 `frontend/index.html` 的实际移动定位覆盖中增加 `top:auto!important`，并在 `tests/workbench-studio-layout.test.cjs` 锁定底部锚定契约；静态回归 8/8、`npm run lint`、`npm run build`、`git diff --check` 均通过。该 SHA 尚未部署新 Pages Preview，新的 Chromium/WebKit L4 尚未执行。
- 最终移动布局修复链提交 `61a59e65` 至 `8321d942`：将移动 Workbench 改为不重叠的 Grid 两行布局，明确 Chat/Code/Preview 面板显示范围，并为 390×360 短视口分配工具栏、状态链、标签、编辑区和 90px 日志区空间；同步保留布局静态契约和真实 viewport 回归证据。
- exact-SHA `8321d942af58e39796c861295cae4daf87daf1c3` 的 Actions run `48944266590`：L1/L2 job `150536265009` success，L3 job `150536469320` success，L4 job `150536469309` success。Pages Preview readiness、Secret Canary、Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9th generation 均为 success，四项目均实际执行而非 skipped；L4 artifact `workbench-playwright-48944266590-1`，digest `sha256:1f719f48c8ca2a3b8f40c4e1322b8b53081cca33313d5a72b542a7c6466beeef`。
- exact-SHA `1df33bf7cc48050577519a785487c7f5aa1fddac` 的 Actions run `49077677866`：L1/L2 job `150965343352` success，L3 job `150965415013` success，L4 job `150965415003` success。L3 的 GitHub branch/PR lifecycle 与 Workbench merge transaction 均实际执行并通过；L4 的隔离 Pages Preview readiness、Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9th generation 均实际执行并通过，不能与 skipped 混同。该 run 验证了当前 SHA 的 S4 外部交付主链和浏览器回归；不等同于 S5 全部入口的完整真实模型/凭据/恢复验收。
- 当前代码 SHA `1df33bf7cc48050577519a785487c7f5aa1fddac` 的定向回归：Slack 真实 `Worker.fetch`/执行上下文 `6/6`；Dify/Agent 工具信任边界与 provider `105/105`；Feishu S1 安全与跨入口审计 `9/9`。这些测试覆盖真实 Worker handler 和受控边界，但不替代 S5 全部入口的真实外部凭据、模型、取消/超时和恢复验收。
- `1df33bf7` 当前已推送到 `origin/fix/p0-agent-execution-chain`，未合并 main、未部署生产。远端 `main` 为 `1093ad5363363bce12a01ecc07522bfb2f6a9f2b`；当前整改分支相对 main 为 ahead 37、behind 3，main 独有提交为 `2e26834d`（Slack 入口）、`76a519f5`（prepared tooling artifact 部署链）和 `1093ad53`（正式 Worker 名称）。这些提交与整改分支在 `worker.js`、安装 workflow、缓存测试和 `wrangler.toml` 存在重叠，需单独整合分析，不能直接以当前 L4 证据替代整合后验证。
- 生产部署、生产变量、生产 KV：未触碰。

## 2026-12-13 Evidence Ledger 查询与恢复补充

- 代码提交 `265de9ae` 已实现 OpenAI 终态审计闭环、Evidence Ledger 正式查询与 partial 恢复；提交 `59c99290` 将可恢复 partial 自动接入正式查询，并加强 owner/repo 绑定。
- 当前代码提交 `07a43df3411f486d83eb1b3cb9eec4ac256739cd` 进一步覆盖“Ledger 已写成功、主记录终态写失败”留下的 `pending` 主记录：正式查询仅在恢复验证完整 Ledger 后返回证据，恢复失败仍返回 `503`，不将 partial/pending 伪装为完整结果。新增 `S2-LEDGER-RUNTIME-09`。
- 当前本地验证：Evidence/OpenAI 定向 `17/17`；`npm test` `1118/1118`，0 failed、0 skipped；`npm run lint` 和 `git diff --check` 通过。
- Actions Run `49103916536` 精确绑定父提交 `59c99290`，L1/L2、L3、L4 均 success，L4 四项目均实际执行；该运行不得外推为当前 `07a43df3` 的 Actions 证据。当前 SHA 的新 Actions 需单独记录。

## 2026-12-13 本轮 P0 整合与 Scheduled 审计证据

- 代码提交 `09a741b8` 已推送到 `origin/fix/p0-agent-execution-chain`，未合并 main、未部署生产。
- main 独有 `2e26834d` 的 Slack 基础功能已核对为整改提交 `b3a5b8a4` 的增强版实现（保留 Slack Worker.fetch、签名、去重及执行信封审计），未机械 cherry-pick 旧实现；`76a519f5` 的 prepared Node tooling Artifact 部署链已精准移植到 `.github/workflows/deploy-worker.yml`，并将其缓存/Artifact 契约合并至现有 L4 容器准备流程；`1093ad53` 的正式 Worker 名称已写入 `wrangler.toml`。同步新增 CI 静态契约断言。
- Scheduled Worker 已修复为：执行信封生成失败立即停止；开始审计写入失败停止；终态审计写入失败抛出错误，不再仅记录日志后返回潜在成功。`tests/cross-entry-execution-envelope.test.cjs` 已同步回归断言。
- 定向回归：`node --test` 54/54 通过，覆盖 Workflow cache/deploy、跨入口 envelope、Slack Worker.fetch、Issue Agent、Local Runtime、checkpoint、task lineage。
- 完整回归：`npm test` 1098/1098 通过，0 failed、0 skipped。
- 语法/静态：`node --check worker.js`、`node --check .github/scripts/issue-agent.mjs`、`git diff --check` 通过；本轮未运行 `npm run build`，遵循当前仓库 Build 禁用规则。
- 本轮尚未为新代码 SHA 重新触发 L3/L4；既有 `1df33bf7` 的 Run `49077677866` 证据仍只绑定旧代码 SHA，不能外推为 `09a741b8` 的新 L3/L4 通过。


## 2026-12-13 Evidence Ledger 当前工作树增量（未提交）

Ledger 两项真实运行时测试文件通过 `16/16`：新增滚动超过 100 条后早期缺项恢复、complete 主记录缺行 fail-closed、真实 `Worker.fetch` cursor 翻页，以及 1001 条事件的 KV cursor 完整性核验。`npm run lint` 和 `git diff --check` 通过；继承记录中的 `npm test` 1122/1122 仅绑定先前未提交工作树，本轮提交前需重跑。当前变更涉及 `worker.js` 与两项 Ledger runtime tests，尚无该代码最终 SHA 的 Actions 结果。

状态：Ledger 该局部缺陷已在工作树实现并经定向验证；未提交、未推送、未集成 main、未部署、未验收。P0/S5 继续未完成；跨入口执行上下文、Tool Policy、终态审计与恢复、Workbench 历史承诺、全部历史 PR 与 main 独有成果的安全整合准备仍需按证据核销，不可由本轮 Ledger 测试替代。


提交前工作树全量 `npm test` 已重跑：`1122/1122` 通过，0 failed、0 skipped（日志 `/tmp/p0-ledger-npm-test.log`）。此为本地工作树结果，最终 SHA 的 Actions 尚待验证。


精确 SHA `cb8fd06d04417d65ae599ebfd34b95871b0c34ed` 的 Run [49109072494](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49109072494) 已完成并 success：L1 实际执行通过；L2 未要求（`L2_NOT_REQUIRED`，不是 PASS）；L3 branch/PR lifecycle 与 Workbench merge transaction 均实际通过；L4 Pages Preview readiness 与四个指定设备（Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9th generation）均实际执行通过，secret scan/artifact 上传通过。job IDs：`151064403664`、`151064601492`、`151064601465`。这是 `cb8fd06d` 的证据；本段后续文档提交将产生新 SHA，不能声称本次 Actions 绑定到新 SHA。

## 2026-12-13 Scheduled manual-run and MCP access status

| P0 item | Evidence | Status |
|---|---|---|
| Scheduled task manual run | Commit `9d6317aa9f4cb8fb383662960aca9bff2adad68c`; authenticated owner passed to shared Context Builder; start/intent/owner-scope authorization/terminal evidence; real `Worker.fetch` coverage including start and terminal Ledger failures | `IMPLEMENTED_NOT_INTEGRATED` |
| GitHub MCP server-side security | Historical unauthenticated `get_file` returned HTTP 200; `update_file` was listed but not called; current endpoint probe returned HTTP 1010; target Worker source and deployed authorization boundary inaccessible | `GAP_NOT_VERIFIED` |

For Scheduled manual-run SHA `9d6317aa9f4cb8fb383662960aca9bff2adad68c`, `npm test` passed `1125/1125`, 0 failed/0 skipped; `npm run lint`, syntax, and diff checks passed. Actions Run [49113311976](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49113311976) matches that SHA: L1 passed; L2 `L2_NOT_REQUIRED`; L3 skipped; L4 skipped by explicit `authorize_l4=no`. This does not complete S5. Overall P0 remains open.

Repository-level GitHub Actions secrets/variables names could not be listed because both metadata endpoints returned HTTP 403. The only listed Environment, `workbench-preview`, has zero Environment secrets and variables. Workflow source references `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; no values were accessed. Run `49110212655` only proves the old SHA's isolated Pages Preview path worked, not that the credential can inspect or deploy the MCP Worker. Required next access is GitHub Actions secrets/variables metadata read and Cloudflare account-scoped Workers Scripts:Read plus minimal deployed binding/route read. `My Browser` is disabled. No production changes or MCP write calls were made.


## 2026-12-18 MCP correlation and deployment ownership correction (not P0 closure)

- Production evidence for the Gateway/MCP request correlation defect is recorded in `PROJECT-MEMORY.md` under the 2026-12-18 entry. The Gateway now normalizes caller-supplied `target_inputs.request_id` to one server-generated ID across the signed context and MCP tool arguments; MCP's strict request-ID comparison and HMAC verification remain unchanged.
- PR #1853 also removes GitHub Actions `push: main` deploy triggers for Worker and Pages. Cloudflare Workers Builds and Pages Git integration remain the automatic main-push deployment owner. This addresses a duplicate deployment path; it does not mark AgentOS/Workbench P0 execution, authorization, recovery, audit, or end-to-end acceptance complete.
- Status at this matrix update: PR #1853 is open pending exact-HEAD validation and merge. A production Workbench replay and Relay/Target completion evidence are still required after the Cloudflare Git deployments.


## 2026-12-18 update — Chat dispatch / Relay / mobile terminal (PR #2070)

Status: `IMPLEMENTED_IN_PR / NOT_PRODUCTION_ACCEPTED`.

- Gateway now routes complete flat dispatch JSON directly to `dispatch_workflow` through the existing server-side tool policy, preventing model reinterpretation.
- Relay now checks the target Workbench `request_id` against `MANUAL_REQUEST_ID` and includes it in the operation common allowlist.
- The server-created `entrypoint` is HMAC-signed and recorded in Gateway audit logs. Web-chat identity, task ID, and repository scope remain required.
- Mobile terminal header layout and phone-width browser assertions are included.

Evidence on code SHA `107420c6417bb5c3b54aee2d74ba35781d3fa71e`, Actions Run `50298806772`: L1 1400/1400 PASS; L3 PASS; L4 PASS (three phone configurations 37/37; iPad 36 passed and one phone-only assertion skipped). L2 was NOT_REQUIRED by impact plan.

This does **not** close the production execution chain. The real task `task-8123e0a7-b131-4eba-92cd-b1a4224fdfb6` failed at Relay Run `50294047442` before a `test-project.yml` Target Run existed. The PR-stage OIDC task-bound Runner log job and actual execution-level `merge_branch` / `rollback` jobs were SKIPPED; validator-only success is not a substitute. Production chat task acceptance remains pending merge/deploy and a new user-created task.
