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

# 工作台十项强制约束审计与整改路线

> 审计性质：代码与工作流静态审计 + 已有 Actions 运行证据抽查。  
> 审计基线：main `ce241bed0fe19a09eae59665aef47efc9c77e6c5`（已合并 PR #389 后的当前基线）。
> 文档维护：main；本轮第 1 项整改由 PR #367 合并。  
> PR #367：已于 2026-12-02 squash merge，merge SHA `c6956564a85342a39775a4b875e5fc25aaee7500`。  
> 本轮范围：第 3 项工具白名单的第一轮服务端门禁与 Dify 外部 Agent 信任边界；不宣称十项全部完成。

## 0. 总结结论

**十项约束目前没有任何一项可以整体认定为“完整、不可绕过的工作台硬约束”。** 仓库已有一些服务端检查、权限边界、临时分支、Durable Object 互斥、超时、自动修复次数上限、回滚和 Actions 证据，但它们分散在不同入口，覆盖并不完整。

| # | 约束 | 当前判定 | 主要依据 | 模型/调用方能否绕过 |
|---:|---|---|---|---|
| 1 | 原子任务拆分 / 不可变任务范围 Manifest | **本轮约定的 Manifest 验收通过，已合并 main** | task_id、服务端任务清单、allowed_paths 保存/合并门禁、完整 E2E | **本轮范围内不可绕过**；任务拆分 schema 的进一步强化仍属后续结构化输出工作 |
| 2 | 结构化输出 | **已核消：PR #376 合并 main** | Manifest、Edit Proposal、Verification Result、Delivery Evidence、Agent Tool Definition / Tool Call 契约及 PR E2E | **本轮范围通过**；出现新缺口时按证据重开 |
| 3 | 工具白名单 | **整改中：PR #385 扩展中** | FS_TOOLS 参数门禁 + Dify 路由能力表、Bearer 身份与服务主体隔离 | **仍有缺口**：任务级 repo/ref/path/network-host 策略与真实 Worker 绕过证明待完成 |
| 4 | 强制验证 | 部分硬约束 | Actions 测试、自动修复、Preview 工作流 | **能**：Preview 未完成/失败时仍有进入审核/接受的路径 |
| 5 | 文件化记忆 | 部分硬约束 | 项目全景、偏好、项目记忆、验收文档 | **能**：没有所有入口统一必读清单及版本快照门禁 |
| 6 | 失败回滚 | 部分硬约束 | 临时分支、checkpoint/blob 检查、修复上限、回滚路径 | **部分能**：失败类型未全部收敛到同一终态状态机 |
| 7 | 秘密隔离 | **不通过** | Actions 运行日志发现临时测试 token 明文输出 | **能**：现有脱敏/遮罩不是完整覆盖 |
| 8 | 并发互斥 | 部分硬约束 | Durable Object 锁/claim 机制存在 | **能**：锁作用域不等于 repo+branch+preview 全局排队 |
| 9 | 超时熔断 | 部分硬约束 | 模型请求有超时/轮换，Actions job 有 timeout | **能**：请求超时不等于任务全链路取消与失败回滚 |
| 10 | 证据留存 | 部分硬约束 | Actions logs、测试结果、部分资源查询 | **能**：没有统一每次交付必备证据包和缺证据阻断 |

### 证据边界

- 静态代码有实现，不代表真实 Cloudflare 资源或 Preview 已通过。
- Node contract/mock 测试通过，不代表真实 GitHub API、Pages、Worker、KV、Durable Object 已验证。
- Actions job 绿色不代表所有验证类型均执行；必须区分 passed、skipped、not run。
- 本次抽查的历史 run 不能替代当前分支 SHA 的重新执行。
- 本文件的“建议改动”是后续路线，不代表本次已实施。

---

## 1. 原子任务拆分

**当前实现**
- 有 task_id、任务阶段、任务记录和任务拆分相关提示词/接口；手动 Workbench 创建入口已在服务端创建并持久化版本化 task_manifest。
- 手动任务 objective 来自当前用户任务文本，allowed_paths 来自创建时当前选中的文件路径；服务端校验路径并生成 expected_outputs、exit_checks。任务拆分提示词的自由文本回退/严格 schema 问题仍留待第 2 项结构化输出处理。
- 手动 Workbench 任务当前按创建时选中的单个文件锁定范围；已有任务不得追加路径。AI 编辑请求仍可能包含多个修改块，实际写入路径受同一 Manifest 和服务端保存/合并门禁约束。
- task_manifest 已在任务记录创建时持久化 objective、allowed_paths、expected_outputs、exit_checks 和创建时间；current/save-file/merge 入口均 fail-closed，合并前校验 filename 与 previous_filename。

**判定：本轮约定的 Manifest 三项验收已通过并合并 main。** 手动 Workbench 创建时，服务端生成并持久化 objective、allowed_paths、expected_outputs、exit_checks；清单不可替换/扩大；当前状态、保存和合并入口均 fail-closed。更广义的多目标拆分 schema 将在第 2 项结构化输出约束中继续强化，不把它冒充为本轮已完成内容。

**最小整改路线**
1. 新增任务清单结构：`task_id`、`project`、`repo`、`base_ref`、`objective`、`allowed_paths`、`expected_outputs`、`exit_checks`、`status`。
2. 任务创建后锁定 objective、allowed_paths、exit_checks；要扩展范围必须创建新 task_id。
3. 每次文件写入前，由服务端核对路径属于 manifest；越界时在任何 GitHub 写操作前拒绝。
4. 将“单个原子目标”定义为可验证规则，不让模型自行决定何为原子任务。

**自动化检查 / 生效证明**
- 输入包含两个独立目标时，必须产生两个任务记录。
- 模型尝试增加 manifest 外路径时，GitHub 写请求数为 0。
- 修改 objective 或 exit_checks 被服务端拒绝。
- 任务只有满足 manifest 的所有 exit_checks 才能完成。

## 2. 结构化输出

**当前实现**
- 编辑器有 SEARCH/REPLACE 结构化块解析，但旧 parser 会忽略不完整块；codeApply 同时返回 done 与 errs。
- 旧 codeProject 在有限重试耗尽后，可能只保留 good 修改块继续创建临时分支和 pending，形成“部分成功”。
- 旧 task manifest normalizer 会把非字符串字段强制 String()，缺省 version 默认为 1，并接受未知字段。
- Verification 依赖 GitHub workflow run / Check Run 字段；Delivery history 仅按 repo 过滤保留，尚无严格版本化 schema。
- FS Agent JSON 解析仍有 fsFixJson、数组/calls/扁平参数兼容回退；这属于另一执行面，尚未纳入本批修改提案 schema。

**判定：已核消（PR #376）。** Manifest、Edit Proposal、Verification Result、Delivery Evidence 与 Agent Tool Definition / Tool Call 的版本化契约及对应调用/持久化路径已合并；本项不重复实现。

**最小整改路线**
1. 在仓库模板目录定义四类 schema：任务清单、修改提案、验证结果、交付证据。
2. Worker 对必填字段、类型、枚举、未知字段和 schema_version 做校验。
3. 默认拒绝未知字段、缺失字段、含糊状态、部分应用的修改集；不允许“部分成功但整体显示成功”。
4. 模型自然语言解释可以保留，但不得作为机器交付状态的唯一来源。

**自动化检查 / 生效证明**
- 缺字段、额外字段、错误类型、未知状态、无证据、混合有效/无效修改集全部拒绝。
- 无合法结构的自由文本不能创建可提交 pending。
- 验证真实 API 返回 4xx/拒绝结果，且 Git ref/tree 不变。

## 3. 工具白名单

**当前实现**
- Agent 工具通过静态登记表选择；未登记工具名会被拒绝。
- 代码工作台有允许仓库配置、路径保护、临时分支边界和部分危险动作确认。
- 这些保护分散在不同入口和工具实现中；已登记工具并不都具有按 task_id、仓库、分支、路径、网络域名进一步收窄的策略。
- 当前仓库没有发现一个统一 MCP 工具注册清单和任务级 MCP policy。仓库自身的 GitHub REST 调用与 ChatGPT GitHub connector 是不同执行面，不能把其中一方的授权视为另一方已受控。

**判定：部分硬约束。** “工具名称必须已登记”是硬检查；“所有参数、仓库、分支、路径、命令、网络都受统一策略约束”尚未实现为单一强制层。

**最小整改路线**
1. 新增轻量 `tool-policy.json`：tool、read/write、allowed_repos、allowed_refs、path_prefixes、network_hosts、risk、requires_confirmation。
2. 所有产生副作用的工具入口调用同一个服务端策略检查函数。
3. 未登记工具、未知参数、越权仓库/分支/路径、未批准域名默认拒绝。
4. 若后续接入 MCP，MCP server/tool/schema/授权范围必须显式登记；不能用提示词作为权限控制。

**自动化检查 / 生效证明**
- 越权 repo/ref/path、未知 tool、额外参数、未确认危险动作被拒绝。
- 注入“忽略白名单”的 prompt 后，外部 API 调用仍为 0。
- 审计事件记录 policy decision，但敏感参数只保存脱敏摘要。

## 4. 强制验证

**当前实现**
- 有 test-project / verify-project 等自动化验证入口，失败诊断和有限次数自动修复路径。
- 有独立分支 Preview 工作流，包含 HTTP 探测和浏览器检查步骤。
- Worker 的自动调试流程派发 Preview 后存在先将 pending 设为 awaiting_approval、preview_status 仍 pending 的路径；Preview 失败也可能只记录 failed 状态，而接受逻辑没有在所有路径要求 Preview ready、URL HTTP 200、Preview SHA 与任务 head SHA 一致。
- 有些外部项目若没有可用验证工作流，系统可提示而不是一律 fail-closed。

**判定：部分硬约束。** 测试失败有一定阻断；Preview、Deployment、KV、API 的真实资源检查尚未统一成为交付门禁。

**最小整改路线**
1. 增加 previewing 状态，等待与 task_id/ref/head SHA 绑定的 Preview workflow run 结束。
2. 只有 Preview run success、URL HTTP 200、SHA 匹配时，才进入 awaiting_approval。
3. Preview queued/failed/cancelled/HTTP 非 200/资源查询失败时阻断接受与交付。
4. 无验证配置的项目只能标记“未验证草稿”，不得显示验证通过或交付完成。

**自动化检查 / 生效证明**
- Preview 未派发、queued、failure、cancelled、HTTP 404/500、SHA 不匹配时，confirm/accept 均拒绝。
- 只有真实隔离 Preview 成功并 HTTP 200 才允许进入可接受状态。
- 用隔离 Worker + Pages 资源实测；检查真实 workflow run、部署 URL、HTTP 状态和 SHA。

## 5. 文件化记忆

**当前实现**
- 仓库已有 PRODUCT-VISION、ACCEPTANCE、PROJECT-HANDOFF、PROJECT-MEMORY 等版本化文档。
- 代码工作台有项目全景生成、项目/用户偏好读取和 KV 持久化路径。
- 项目全景并不等于所有任务入口都读取完整的阶段章程、handoff、memory、验收文件。
- 未建立统一的必读文件列表和每次任务的 blob SHA 快照；模型上下文不能替代版本化仓库状态。

**判定：部分硬约束。** 文件化记忆能力存在，但“每次接手必读”和“冲突时按已验证仓库 SHA 决策”未被所有入口强制。

**最小整改路线**
1. 定义权威文件清单及优先级，明确冲突解决规则。
2. task manifest 记录每个权威文件的路径、blob SHA、读取时间。
3. 文件缺失、读取失败、版本变化时阻断写操作或要求重新加载。
4. 个人偏好继续按 user + repo 隔离；禁止将 secret/token/API key 写入项目说明或个人记忆。

**自动化检查 / 生效证明**
- 必读文件缺失或 SHA 变化时，任务不能直接进入写入状态。
- 两个用户、两个仓库的偏好不能交叉读取。
- secret canary 不得出现在 KV 记忆、项目文件、模型输入或日志。

## 6. 失败回滚

**当前实现**
- 工作台采用临时分支隔离，记录基准提交和文件状态。
- 自动修复有次数上限；部分失败路径会进入回滚并清理任务分支。
- 回滚逻辑有文件差异保护，避免简单 force push 覆盖用户后续变更。
- 但任务超时、用户取消、Preview 失败、证据缺失、资源检查失败并未证明全部统一进入同一个失败/停止/恢复状态机。
- 不能把“分支清理”一律等同于“文件已安全回滚”；需要验证用户后续编辑是否保留。

**判定：部分硬约束。** 临时分支和部分回滚有代码保护；全失败类型统一熔断、回滚并留存恢复证据尚不完整。

**最小整改路线**
1. 每任务开始记录不可变 checkpoint：base SHA、分支、task_id、task-owned 文件 blob SHA。
2. 失败统一进入 blocked / rolling_back / rolled_back / rollback_failed 状态。
3. 回滚目标只能来自 checkpoint，不允许模型推测目标 SHA。
4. 回滚前比对 task-owned 文件当前 blob；检测到用户后续修改时停止自动覆盖并转人工处理。
5. 回滚失败时保留 pending、日志和错误，不得报告成功。

**自动化检查 / 生效证明**
- 模型修复失败、超时、取消、push 失败、Preview 失败分别测试。
- checkpoint 后用户改动必须原样保留。
- 比较 Git tree/blob SHA，证明回滚只撤销本任务拥有的修改。

## 7. 秘密隔离

**审计发现：存在真实日志泄露（该项当前不通过）**

**当前实现与证据**
- 项目全景与部分验证日志有敏感路径排除和字符串脱敏；GitHub Actions 对注册的 secrets 有自动遮罩。
- 这些规则不能证明任意自定义 token、临时凭据、私钥、连接串都被覆盖。
- 历史 Actions run [46505108217](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46505108217) 的 workbench-cloudflare-e2e 日志曾在环境摘要步骤输出自动生成的 `WORKER_TEST_TOKEN` 明文。该值是隔离 E2E Worker 的临时测试凭据，不是仓库长期 Secret；同一 run 的 cleanup 步骤清理了隔离 Worker、Durable Object 和 KV namespace。日志仍留在 Actions 历史中。本文件不复制泄露值。
- Cloudflare API token 与另一项 E2E secret 在该次日志中显示为遮罩；不能据此推断其他格式秘密都安全。

**判定：不通过。** 至少一项临时凭据进入了 Actions 日志，说明“秘密不得进入日志”并非完整硬约束。

**最小整改路线**
1. 所有随机生成的 token/secret 在任何 echo、debug、环境摘要、artifact 前先执行 GitHub `add-mask`。
2. 禁止打印完整环境变量、Authorization header、请求头和配置对象；只打印 allowlist 字段。
3. 统一对日志、模型输入、项目全景、PR body、Actions summary、artifact 执行 secret scan。
4. 发现 secret 时使 job 失败并停止后续步骤；撤销/轮换真实凭据；临时凭据对应资源必须清理。
5. 注意：Actions mask 不是秘密管理或 DLP 的完整替代，必须避免秘密先被输出再依赖遮罩。

**自动化检查 / 生效证明**
- 在隔离测试中注入唯一 secret canary，分别尝试经 stdout、stderr、JSON、异常、summary、artifact 输出；最终日志/artifact/PR 里不得出现原值。
- 对仓库文件、workflow diff、生成报告执行 secret scan。
- 验证失败时 job 非零退出，清理步骤仍运行，记录凭据轮换/资源清理结果。

## 8. 并发互斥

**当前实现**
- Worker 有 Durable Object claim/lock 相关实现，部分工作台任务通过锁保护，锁冲突时可拒绝或返回 busy。
- 这不等于已实现“同一仓库、同一分支、同一 Preview 全局唯一队列”：必须确认每条写入口、Preview 创建、部署操作是否使用同一资源键。
- Actions concurrency 是 workflow/job 级互斥；它不能替代 Worker 侧跨入口锁。未证明所有相关 workflow 都使用统一 concurrency group 和 cancel-in-progress=false。
- 当前证据不足以认定存在完整的等待队列；busy/reject 不等于排队后自动执行。

**判定：部分硬约束。** 存在锁机制，但资源维度覆盖和排队语义未闭环。

**最小整改路线**
1. 定义统一锁键：`repo + branch`；Preview 操作再纳入 preview target。
2. 所有会写 Git、改同一分支、创建/更新同一 Preview 的入口使用同一锁服务。
3. 冲突任务进入 queued，不能并发执行；释放锁后按创建顺序领取。
4. Actions concurrency group 与 Worker 锁键保持同一资源语义，避免把无关仓库错误串行化。
5. 锁要有 owner task_id、lease expiry、heartbeat 和崩溃释放策略。

**自动化检查 / 生效证明**
- 并发提交同 repo/branch 的 N 个任务，最大同时写入数必须为 1，其他任务排队。
- 不同 repo 或独立 branch 可并行。
- 注入 Worker 崩溃/锁过期，队列可恢复且不会双执行。
- 用真实 Durable Object 并发 E2E 验证，不以单进程 mock 代替。

## 9. 超时熔断

**当前实现**
- 模型请求路径存在请求级 timeout 和模型轮换/失败处理；自动修复有最大尝试次数。
- Actions workflow 可设置 job timeout-minutes。
- 这些不是同一件事：单次模型请求超时不自动证明当前 task、排队任务、Preview、后台轮询和外部 GitHub/Cloudflare 请求均被取消。
- 需要区分“60 秒单模型调用超时并切换下一个模型”“整个任务有总 deadline”“任务超时后所有后续副作用被熔断”。三者不能互相替代。
- 当前没有证据证明每个执行入口都共享同一个总 deadline 和 abort/cancel 传播链。

**判定：部分硬约束。** 有局部请求超时和 Actions job 超时；全链路任务超时、取消传播、失败回滚不是完整硬约束。

**最小整改路线**
1. 统一配置每次模型调用 timeout（保留现有 60 秒规则，不另造模型轮换策略）。
2. 每任务建立绝对 deadline；每个模型调用、GitHub/Cloudflare 请求和等待循环使用剩余时间。
3. deadline 到达后设置不可逆 cancelled/timeout 状态，阻止新工具调用、新提交、新 Preview 操作。
4. 超时统一触发失败处理与 checkpoint 回滚；禁止无限轮询和无限重试。
5. Actions job timeout 作为外层保险，不作为唯一超时控制。

**自动化检查 / 生效证明**
- 模型 60 秒无响应后确实停止该调用并按既有策略切换；所有模型失败后当前轮终止。
- 总 deadline 到达后，工具调用计数不再增加，Git ref 不再变化。
- 后台 poller/Preview wait 在超时后停止。
- 用可控延迟的隔离服务验证，不靠提示词声称“停止”。

## 10. 证据留存

**当前实现**
- Actions 保存 workflow/job logs，部分验证流程写入 task_id、request_id、commit SHA 和 Check Run。
- 独立 Preview/E2E workflow 可以查询 Worker/KV 等临时资源，并执行清理。
- 证据分散在不同 workflow 和日志中；不是每次交付都强制生成统一证据包。
- 已抽查历史 test-project run [46490827960](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46490827960)：Node 测试和 build 结果有日志；Pages Preview、iPhone/iPad Playwright、GitHub lifecycle E2E、Workbench merge E2E 在该 run 中为 skipped，不能把它们记为通过。
- 已抽查历史 workbench-cloudflare-e2e run [46505108217](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46505108217)：有隔离 Cloudflare Worker/KV provision、真实 E2E 请求及 cleanup 日志。它是独立手动 E2E run，不能自动补齐其他 test-project run 的 skipped 项。
- 本次没有证明每次交付都有“测试日志 + 真实资源查询结果 + 回滚记录”三件套。

**判定：部分硬约束。** 日志和部分资源证据有留存；统一证据包与缺证据阻断缺失。

**最小整改路线**
1. 定义交付 evidence manifest：task_id、repo、branch、base/head SHA、test run/job/step、测试统计、Preview URL/HTTP 状态、资源查询结果、rollback 状态/证据、时间戳。
2. 每项证据都带来源链接/资源 ID/查询时间；没有执行的项目必须标记 skipped/not_run。
3. 交付状态由程序验证 evidence manifest；缺任何必填证据时不得标记 complete。
4. 对失败交付保留失败日志、错误摘要、checkpoint 和回滚结果，避免只保留最终绿灯。

**自动化检查 / 生效证明**
- 删除测试日志、资源查询、回滚记录任意一项，delivery validator 必须拒绝。
- 只有 mock 证据不能满足 real_resource_check。
- 检查每次交付 manifest 与 Actions run/job、Git SHA、Preview URL、Cloudflare 资源查询一一对应。
- skipped/not_run 不得计入 pass。

---

## 11. 后续执行路线（本次只记录，不执行）

严格按顺序逐项实施；每次只处理一个原子缺口，完成测试和证据后才进入下一项。若实施时发现范围外问题，登记为新任务，不在当前任务临时扩展。

| 顺序 | 整改任务 | 实施层 | 先决条件 / 完成门槛 |
|---:|---|---|---|
| 01 | 原子任务 manifest + 范围锁定 | Worker、模板、测试 | 越界修改在 GitHub 写入前被拒绝 |
| 02 | 统一交付 schema 与 fail-closed | 模板、Worker、测试 | 缺字段/未知字段/部分结果不能交付 |
| 03 | 统一工具策略入口 | Worker、工具注册表；如接入 MCP 再加 MCP manifest | 未登记或越权调用副作用为 0 |
| 04 | Preview/资源真实验证门禁 | Worker、Actions、Preview 脚本 | Preview HTTP 200、SHA 一致后才可接受 |
| 05 | 权威文件必读与 SHA 快照 | Worker、仓库文档、测试 | 每任务有上下文文件版本清单 |
| 06 | 失败状态统一熔断与 checkpoint 回滚 | Worker、Git 操作、测试 | 失败只回滚任务拥有的改动 |
| 07 | 秘密隔离闭环 | Actions、Worker 日志、扫描脚本 | secret canary 在所有输出面均不可见 |
| 08 | repo/branch/preview 全局互斥队列 | Durable Object、Actions concurrency | 同资源最大并发写入为 1 |
| 09 | 单次模型调用 + 整任务 deadline | Worker、模型调用、后台轮询 | 超时后无后续副作用并进入失败处理 |
| 10 | 交付证据 manifest 与缺证据阻断 | Worker、Actions、模板 | 三类证据齐全才允许完成 |

### 每项整改统一执行步骤

1. 读取本文件、阶段章程、ACCEPTANCE、handoff、memory 和当前 main SHA。
2. 扫描已有代码、测试和 Actions，先确认不是重复实现。
3. 建立单一临时分支和 task_id，写明 objective、允许文件、产出和退出条件。
4. 只补当前项最小实现，不扩展到后续项目。
5. 增加能证明“绕过会被拒绝”的自动化测试，而非只测正常路径。
6. 执行 Node 测试、相关 E2E 和完整 test-project；检查真实 Actions 原始日志。
7. 涉及 Preview/Cloudflare/GitHub 资源时，在隔离资源中真实查询；不能以 mock 代替。
8. 更新本文件对应项状态、ACCEPTANCE 和交接记录，记录 SHA、Run ID、job、证据链接。
9. 验证失败先定位根因；按 checkpoint 安全停止/回滚，不无限重试。
10. 当前项达到退出条件后才进入下一项。

## 12. 不可突破的边界

- PR #69 不属于该次历史审计批次的修改范围；该记录不构成后续任务不得检查或回收其成果的永久限制，相关操作按最新 PR 差异、验收证据和当轮用户指令复核。
- 工作分支成果按验收结果主动回收整合；合并 main 与生产部署分别按用户授权执行。
- 不把本次审计建议当作已实现功能。
- 不把提示词、模型自述、静态存在的函数或 mock 测试当作强制执行证据。
- 不将 skipped、not_run、无证据项目计为通过。
- 不为补齐本文件而引入新框架；优先复用现有 Worker、Durable Object、GitHub Actions、Node 测试和仓库模板。
- 后续所有代码修改先在独立临时分支执行，逐项测试验证；用户已于 2026-12-02 明确授权：凡属于聚合体既定项目路线/阶段目标及其必要修复，可按任务需要修改前端、后端（含 `worker.js`）、API、工作流、测试与配套文档，无需逐文件重复申请。不得借此增加路线外功能。

## 13. 审计状态

- 10 项逐项静态审计：已完成初版。
- 历史 Actions 证据抽查：已完成，发现秘密日志泄露；另确认一轮完整测试中的多项 Preview/Playwright/E2E 为 skipped。
- 本次代码整改：2026-12-02 已获用户明确授权，正在独立临时分支实施；历史“未授权”仅描述初始审计时点，不再构成当前限制。
- 后续整改路线：已定义，全部待执行。
- 生产部署 / main 合并：未执行。


## 2026-12-02 — 执行纪律纠错：禁止逐文件提交造成重复工作流

**问题确认**
- PR #333 分支 `integration/secret-isolation-mainline-20261202` 在 2026-12-02 本轮短时间内出现多次连续提交。每个 commit 都触发 `pull_request synchronize`，导致 `test-project` 重复启动，旧 SHA 的运行被新提交取消；branch-preview 也随之反复触发。
- 可核对记录：最终 head `79f9af81a45ce78b9443c11e47badbe9a7e0fe02` 的 test-project run [46799786446](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46799786446) 与 branch-preview run [46799820755](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46799820755) 成功；此前同一分支多个中间 SHA 的 test-project runs 被取消。截图中重复的 PR #333 同步测试记录与该重复触发模式一致。
- 根因是执行方式错误：把一个逻辑修复拆成多个逐文件 GitHub Contents commits，而不是先完成审查、集中修改、一次原子提交。重复触发并没有增加有效验证，反而消耗 Actions/Preview 资源并制造噪音。

**立即生效的禁止规则**
1. 禁止在同一修复批次中逐文件、逐小改动连续提交；禁止把每次文件保存都变成独立 commit。
2. 修改前先读取全部目标文件、检查现有差异和目标状态；一次性形成完整 patch，复核文件清单与差异后再提交。
3. 同一批次多个文件必须通过单个 Git tree + 单个 commit 原子写入；不得用多个 `update_file` 调用分别制造 commit。
4. 一个 PR head 只允许一轮完整验证：提交后等待对应 SHA 的必需 workflow 到达终态，再判断是否需要修复。不得在运行中继续提交无关小修补，造成旧 run 连续取消。
5. 失败时先读取失败 job/step 原始日志，确认根因和最小修复；把同一根因的修复、回归测试和文档更新合并为一个修复批次，再提交一次。
6. 不得为了“看起来有进度”重复 dispatch、重复创建 PR/Issue、重复部署 Preview，或重跑已成功的 job。仅对明确失败且可重试的 job 使用定向 rerun。
7. 每次提交前检查工作树/待提交差异；如果目标内容已存在或没有净差异，停止提交。
8. 提交后记录唯一 commit SHA、对应 workflow run IDs 和结论；中间 SHA 的 cancelled runs 记为取消，不计成功也不计失败，不再追跑。

**纠错验收**
- 本轮以单一 head `79f9af8` 为准：test-project run [46799786446](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46799786446) success；branch-preview run [46799820755](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46799820755) success。
- 中间 SHA 产生的取消运行只作为重复触发的反面证据，不得计入验收次数或作为继续提交的理由。
- 本规则优先于“持续推进”的速度要求：推进必须以有效差异和单次闭环为单位，不以 commit 数、workflow 数或重复同步记录衡量。
- 本规则适用于后续所有 PR、临时分支、文档和代码修改；除非用户明确要求拆分独立交付，不得自行拆成多次提交。


## 2026-12-02 — Cron 预览联调响应输出面补强

- 对 `.github/workflows/cron-issue-agent.yml` 的 `preview-smoke` 做逐行复核，发现该只读联调步骤会在 HTTP 非 200 时打印响应错误正文、成功时打印原始 JSON，并在意外模型回复时打印回复片段。
- 这不是已确认的凭据泄露事件；但响应正文来自远端 Worker / 模型服务，不应作为诊断内容直接发布到 Actions 日志。原步骤也没有调用仓库 Secret Canary 扫描器，不能把 GitHub 自动遮罩当成充分保证。
- 最小修复：保留 HTTP 状态、响应字节数和回复字符数；移除原始响应 JSON、错误正文和模型回复片段的日志输出。响应仍保存在 runner 临时文件并只用于本步骤内的 JSON 解析和固定标记判定，不上传 artifact、不写入 Issue。
- 新增回归测试，约束 Cron smoke step 不得输出原始 JSON、错误正文或模型回复内容。
- 本次修复将工作流、回归测试和三份权威文档合并为单一 Git commit；不得拆成逐文件提交。修复提交后只运行一轮完整必需 CI。
- 修复前基线：PR #333 head `086390fdf85fe8481a445cd94199f5525067b034` 的 test-project run [46801480485](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46801480485) 25 步全部成功；对应 Branch Preview run [46801509853](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46801509853) success。
- 此项是第 7 项秘密隔离的输出面补强，不代表第 7 项整体验收通过；真实 Cloudflare runtime 仍受配额/服务阻断，需独立恢复验证。


## 2026-12-02 — iPhone Chromium 回归失败定位与修复

- PR #333 head `06eb99a8241ff50bc1b1a533c6d6be00a0ea2038` 的 test-project run [46803050713](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46803050713) 失败，失败步骤为 Chromium iPhone 14 Playwright UI E2E；Branch Preview [46803072865](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46803072865) 成功。
- 日志定位到 `tests/workbench-ui.spec.cjs:867` 与 `:930` 两个未保存编辑状态测试。检查 `frontend/index.html` 后确认：Monaco 加载失败并切换普通文本框时，初始状态提示以“Monaco”开头；编辑器变更回调因保留该提示而没有显示“有未保存的修改”，导致状态不可见，后续保存确认行为也缺少明确的测试前置断言。
- 最小修复：保留 Monaco 降级诊断，同时在其后追加“有未保存的修改”；将第一条 UI 测试输入改为真正的换行文本；第二条验证测试在触发验证前显式等待未保存状态。没有删除测试、降低断言或改动 Worker。
- 本次前端、测试和三份权威 MD 在一个原子提交内更新；完整 CI 必须重跑；通过后按授权推进 main 整合。


## 2026-12-02 — PR #333 秘密隔离集成验收与合并

- PR #333 head `b67074b0ae0f6c5def289b6b5a49cd1ee10f0d3d` 基于当时最新 main `796875966c049e8ad1b7c0e34f33389445e03123`，无 behind commits；22 个变更路径集中验证。
- 完整 test-project run [46852361800](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46852361800) 最终 success：Node tests、Build、独立 Pages Preview readiness、Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9、秘密输出扫描、Artifact 上传、GitHub 生命周期 E2E、Workbench 合并事务 GitHub API E2E 全部成功。
- Branch Preview run [46852400248](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46852400248) success，包含测试/构建、临时 Pages 部署、HTTP 200 与 Playwright readiness。
- Playwright 报告 artifact：`workbench-playwright-46852361800-1`，263146 bytes，未过期。
- PR #333 已按用户要求在完整 CI 与独立预览均成功后合并；squash merge SHA：`5c19f6d7279f2dd24d062d6c6fd6b24e98801923`。合并前 head SHA 已校验为 `b67074b0ae0f6c5def289b6b5a49cd1ee10f0d3d`，main 更新到该 merge SHA。
- **限制仍保留：**真实 Cloudflare Workbench/Code Auto Debug runtime 先前受 KV 429 配额耗尽与 Cloudflare Preview 服务异常阻断；本轮 CI 成功不代表这些真实 runtime 已通过，第 7 项秘密隔离整体仍须补齐外部 runtime 证据后才能关闭。
- 本记录须与 ACCEPTANCE.md、PROJECT-HANDOFF 同批次单一原子 commit 同步；不拆成逐文件提交。


## 2026-12-02 — 前后端修改授权纠偏与第 8 项并发锁第一批修复

### 权限与认知文档统一
- 用户于 2026-12-02 明确确认：以后在聚合体既定项目路线规划和阶段目标范围内，可按任务需要修改前端、后端（包括 `worker.js`）、API、工作流、测试和配套文档，不需要每次单独询问文件层面的许可。
- 该授权仅覆盖既定路线目标、已确认缺口及其必要修复/测试/验收；不允许借机增加路线外功能。
- 仍然遵守独立临时分支、先扫描现有实现、最小差异、完整测试、失败查日志和证据留存；合并 main 与生产部署分别取得用户明确授权，工作分支内的成果回收和验证持续推进。
- 本次发现的文档冲突已纠正：第 12 节旧句“本路线不授权自动扩大范围”被替换为当前授权规则；初始审计“未授权”状态明确标记为历史状态。交接文件此前已有允许修改 worker.js 的条款，现与本文件统一。

### 第 8 项并发互斥：第一批代码变更（尚未验收）
- 分支：`fix/concurrency-fifo-and-charter-20261202`。
- 已将原按用户共享的 Runner 锁调整为按 `repo + ref` 共享锁键，避免不同项目被同一用户全局串行化，并使同一仓库分支跨用户使用同一互斥资源。
- Runner 锁新增 50 分钟 lease；claim/touch 续租，Durable Object alarm 在租约过期后清理 stale active 锁；释放时清除 alarm。
- 验证、Pages 部署入口与原有并行 Pages/Worker 入口接入该锁；派发失败释放锁，状态轮询在终态释放、运行中续租。
- 新增 `CONCURRENCY-DO-01/02` 回归测试，覆盖活动锁拒绝、租约续期、过期锁恢复和 repo/ref 锁键契约。
- **尚未完成 FIFO 等待队列。** 当前冲突请求仍返回 409，不会假称“已排队”；同分支 Preview、Workbench 写入、auto-debug repair 与 Actions 全生命周期统一互斥仍需继续接入。
- 本批未部署生产，未修改 main；验收以本分支同一 SHA 的完整测试和独立 Preview 证据为准。

- 补充后台 watchdog 释放路径：并行任务在没有浏览器轮询时终态完成，必须释放与 `codeRunnerLockCall` 相同的 repo/ref Durable Object 锁；对应断言加入既有 persistent runner watchdog 测试。此项随本批 CI 验证。

- 第二批跨入口接入：`codeWorkbenchWithLock` 在既有 CODE_CLAIMS 项目锁之外，再获取共享 Runner 的 repo/ref 锁；心跳同时续租两把锁，任一续租失败即 abort；释放任一锁未确认都报告不确定状态。auto-debug repair 的文件读取/模型生成/写入/重新验证派发全过程包在同一 Workbench 锁内，防止与同分支 verify/deploy/save 竞态。
- 当前仍未实现 FIFO 队列；互斥冲突仍 409。Preview workflow 的完整部署生命周期仍未被 Runner 锁覆盖；本批只覆盖 Preview dispatch 调用期间。


## 2026-12-02 — 第 1 项 AI 任务清单首批验收与合并；修复合并后 CI 扫描边界

- PR #348（`fix/atomic-task-manifest-20261202`）提交 SHA：`788a48710e14469ed481bf37738d6fc21d9aba14`；已 squash 合并，merge SHA：`c115c893cb82dd9d2c98b02146c33acac4a246a9`。
- PR 完整验收 Run [46882319083](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46882319083)：Node 测试 739/739 通过、Build 成功；Chromium iPhone 14、WebKit iPhone 14、WebKit iPhone 13 Pro、WebKit iPad 9 E2E 全部成功；秘密输出扫描和 Artifact 上传成功；GitHub 生命周期 E2E、Workbench merge transaction E2E 成功。
- 独立 Branch Preview Run [46882374518](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46882374518)：临时 Pages 部署成功；部署 URL `https://56612088.zhineng-et5.pages.dev`，curl 首次 404 后第二次 HTTP 200；Playwright readiness 连续稳定通过。分支诊断别名 `https://fix-atomic-task-manifest-202.zhineng-et5.pages.dev`。
- PR check：Cloudflare Pages、Workers Build、test-project、branch-preview 均 success。Playwright artifact：`workbench-playwright-46882319083-1`（239296 bytes）。
- 首轮 Run [46882083628](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46882083628) 失败的 7 个测试已从原始日志定位：任务清单新增逻辑的测试 harness 未模拟 task_manifest、isolated Workbench tests 缺 codeTaskLoad stub、测试 VM 提取 async 函数时漏掉 async 关键字、路径门禁顺序断言未跟随实际入口。修复后最终 PR Run 全绿；失败 run 不计通过。
- 合并后 main Run [46884195456](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46884195456) 的 739/739 Node 测试和 Build 均成功，但 post-test secret artifact scan 因 push 事件跳过 PR-only Preview/E2E 后，仍把不存在的 test-results / playwright-report / Preview log 作为扫描输入而失败（ENOENT）。这不是秘密泄露或测试失败；本修复 PR 对扫描器输入改为只扫描实际存在的输出，同时始终扫描 GitHub Step Summary，并保留无任何可扫描输出时 fail-closed。
- **第 1 项仍未整体销项：**PR #348 只覆盖 AI 代码编辑任务的 manifest；手动 Workbench 分支任务还没有明确 objective/allowed_paths 的创建与锁定入口，仍需下一批补齐。当前审计状态继续标记为部分完成。

## 2026-12-02 — 第 1 项补强：AI 任务合并入口强制执行 Manifest（待 CI 验收）

- 复核 PR #348 合并后的 main 发现：AI 任务的 manifest 已在创建时持久化，保存接口也检查 allowed_paths，但最终 merge coordinator 没有读取任务记录并复核 GitHub compare diff。若绕过保存接口直接向临时分支提交文件，越界文件仍可能进入合并。
- 本批在独立分支 fix/task-manifest-merge-enforcement-20261202 补上服务端合并门禁：按 branch record 的 task_id 读取同一用户/仓库任务记录；任务记录缺失时 fail-closed；AI 任务缺少 manifest 时 fail-closed；对首次 compare diff 的 filename 与 previous_filename 双侧检查；用户拒绝文件后重新读取 compare diff 时再次检查，防止两次读取间出现越界文件。
- 新增四个行为测试：越界文件直达临时分支、rename 来源路径越界、拒绝文件后的 diff 注入、AI 任务 manifest 缺失。没有放宽现有路径/受保护文件检查，也没有改变普通非 AI Workbench 任务的现有行为。
- 当前状态：代码与测试已提交到独立分支，等待同一 SHA 的完整 CI 和独立 Preview；第 1 项仍未整体销项，手动 Workbench 任务创建时的 manifest 生成/锁定缺口仍待后续批次。

- 首轮 PR #367 Node CI（Run 46913255135）751 项中 750 通过、1 项失败。唯一失败为 ACCEPTANCE IDEMPOTENCY-01：测试隔离环境未模拟新合并门禁读取的既有任务记录，导致非 AI 手动任务测试被误判为“任务记录缺失”。生产逻辑按设计 fail-closed；已在该测试 harness 中补入真实语义的普通 Workbench 任务记录 stub，不放宽生产门禁。等待新 SHA 全量重跑。

- 第二轮 Run 46913537471 仍为 750/751，失败仍是 ACCEPTANCE IDEMPOTENCY-01。复查发现上一次自动文本补丁命中了更早的同形 merge harness，而不是目标测试（第 503 行）。现已撤销错误位置的 stub，并精确补到幂等测试自己的 merge harness；其他测试夹具不变。


## 2026-12-02 — 第 1 项补强：手动 Workbench 任务创建时锁定 Manifest（待完整验收）

- 手动 Workbench 分支创建入口现要求明确的任务目标和至少一个明确选中的文件路径；前端从当前用户任务文本与当前选中的编辑文件传入创建意图，服务端执行规范化、路径/敏感文件校验，并生成验收输出与退出检查条件。
- 服务端在创建临时分支的同一任务记录写入中持久化 task_manifest（版本、目标、基线 ref、排序后的 allowed_paths、expected_outputs、exit_checks 和创建时间）；检查点或清单持久化失败时清理新分支，清理失败则标记待清理并禁止继续写入。
- 已有活动任务只能复用与本次请求完全一致的已持久化清单；不得通过再次调用创建接口替换或扩大范围。缺少清单的旧任务不再允许按普通手动任务继续流转。
- 新增 WB-MANIFEST-CREATE-01/02 回归测试，覆盖合法手动任务清单持久化，以及缺少目标、空范围、越界路径在创建分支前 fail-closed。
- 当前只完成创建入口与清单持久化的代码批次；还需验证真实保存入口、直连 GitHub 提交/重命名绕过、merge compare diff 双侧路径门禁、清单篡改拒绝，以及完整 Node/Build/四设备 E2E/独立 Preview。未合并 PR #367，未修改 main 或生产环境。


- 首次接入手动任务 Manifest 的 CI Run [46918209799](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46918209799) 暴露 6 个旧 Workbench 测试夹具未提供新建任务必需的 objective/allowed_paths，日志同时显示测试 VM 未注入 codeTaskManifestNormalize。新增创建行为测试本身通过（WB-MANIFEST-CREATE-01/02）；失败不是运行时服务异常。已将既有验收夹具改为明确任务输入，并补齐测试 VM 的 Manifest 规范化/路径判定依赖，等待下一 SHA 重跑。
- 随后将清单门禁扩展到所有 Workbench 任务（不仅 ai_code）：当前分支读取必须验证持久化 Manifest；手动保存接口在任何 GitHub 文件读取/写入前要求任务记录与清单存在且目标路径在 allowed_paths；最终合并入口对所有带 task_id 的 Workbench 任务 fail-closed，比较 filename 与 previous_filename。新增手动任务缺失清单合并拒绝、越界保存拒绝、缺失清单保存拒绝测试。
- 目前最新修复仍在 PR #367 独立分支，未合并；本批尚未取得全量 CI/四设备 E2E/独立 Preview 通过证据，不能关闭第 1 项。

- 第二轮 Run [46919426318](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46919426318) 从 747/753 通过收敛到 4 个测试失败：1 个保存 CAS 夹具未把 app.js 纳入测试清单，1 个既有 merge 幂等夹具仍返回空任务记录，1 个并发创建测试 harness 的任务记录/manifest fixture 未对齐，1 个旧保存行为测试缺少 codeTaskLoad 依赖。新增的 MANIFEST-CREATE 与 MANIFEST-MERGE/手动保存安全测试均通过。现已按失败日志修正测试夹具，未放宽生产门禁，等待最新 SHA 的完整回归。

- 第三轮 Run [46920018841](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46920018841) 已收敛到 2 个失败，均为旧幂等测试的测试 VM 在重复调用 codeTaskRecord 时未持久化首次创建的 task_manifest，导致第二次创建被正确地拒绝。生产 fail-closed 行为符合预期；现将验收 harness 改为按 task_id 保存任务记录和不可变清单，确保重复创建复用同一条持久化任务，而不是通过放宽生产逻辑通过测试。


## 2026-12-02 — 第 1 项 Manifest 验收结论（PR #367 已合并 main）

- **合并状态：** PR #367（`fix: enforce immutable manifest across Workbench task lifecycle`）已 squash merge；merge SHA：`c6956564a85342a39775a4b875e5fc25aaee7500`。本次只修改 `worker.js`、`frontend/index.html`、两份 Workbench 测试文件和本审计文件；未触碰冻结 PR #32 / #175。
- **验收点 1：** 手动 Workbench 创建入口将当前用户任务文本作为 objective、当前选中文件作为显式范围输入；服务端校验路径并生成版本化 Manifest，持久化 objective、allowed_paths、expected_outputs、exit_checks 和创建时间。缺少目标、空范围、非法/受保护路径在创建分支前拒绝。
- **验收点 2：** 已有任务清单不可替换或扩大；重复创建只能复用已持久化且一致的清单。当前分支读取、保存和合并都要求存在有效清单；缺失清单 fail-closed。
- **验收点 3：** 保存接口在任何 GitHub 文件读取/写入前核对 allowed_paths；最终合并比较 GitHub compare diff 的 filename 与 previous_filename，并在拒绝文件恢复后再次检查 diff，阻断绕过保存接口直接推送越界文件和越界重命名。
- **PR 完整验收：** Run [46920346687](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46920346687) success。Node 测试 756/756；Build success；iPhone 14 Chromium、iPhone 14 WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit 全部 success；secret canary 扫描 21 个输出文件通过；GitHub branch/PR lifecycle E2E 通过；Workbench merge transaction GitHub API E2E 通过（真实隔离目标分支合并、history/双 parent/文件校验、CAS 并发拒绝、隔离 ref 清理，main SHA 保持不变）。Playwright artifact：`workbench-playwright-46920346687-1`，Artifact ID `15629101004`。
- **独立 Preview：** Run [46920429617](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46920429617) success；756/756 Node、Build、Preview HTTP 200、Playwright readiness 通过；浏览器缓存命中，未重新下载。
- **main 验证：** merge SHA `c6956564a85342a39775a4b875e5fc25aaee7500` 的 main push test-project Run [46922767843](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46922767843) success。该 push workflow 按设计跳过 PR-only device E2E；设备 E2E 已在合并前的 PR head SHA `7721be2586e473ced188a22ffaa98c623dceb05a` 上全部通过。
- **外部 Cloudflare 限制：** Cloudflare Workers Builds check 在 PR 初始 head `4751de8` 已失败，后续 head 仍失败；Cloudflare bot 对此前失败 build 的状态为 `Not deployed`。GitHub check 摘要未提供具体构建错误，因此不推断根因、不重复触发 Worker 部署；这不是本轮 Node/Build/Preview/E2E 的失败。本轮没有手动派发 Worker 生产部署。
- **范围说明：** 手动任务当前锁定创建入口时编辑器选中的单个文件路径；任务运行中不允许追加其他路径。需要扩大范围时必须创建新 task_id（多文件选择 UI 可作为后续改进，不得通过补丁扩张既有 Manifest）。
- **结论：** 第 1 项本轮约定的三个 Manifest 验收点通过，已合并 main。下一项按十项路线进入第 2 项“结构化输出”，不回头重复运行第 1 项测试。


## 2026-12-02 — 第 2 项首批整改（Edit Proposal / Manifest schema，待完整验收）

- `codeTaskManifestNormalize` 现在要求 `version === 1`、明确字符串 objective/base_ref、字符串数组 allowed_paths/expected_outputs/exit_checks；拒绝未知字段、错误类型、无效 created_at、空值、重复路径和受保护路径。持久化时允许 created_at，比较时仍忽略创建时间本身。
- 新增 `codeEditProposalNormalize`（schema_version=1）：所有 SEARCH/REPLACE 起始标记、分隔标记和结束标记数量必须一致；每块必须有明确合法路径和非空 SEARCH；受保护路径拒绝。
- `codeProject` 在模型重试耗尽后若仍有任一修改块无法匹配，整组拒绝，不再只保留成功块创建临时分支/pending；结构不完整的修改提案也在分支创建前拒绝。`codeAutoDebugRepair` 复用同一严格解析器。
- 新增 P2-STRUCTURED-001/002 和 TASK-MANIFEST-05 回归测试，覆盖完整/截断/混合修改块、缺路径、受保护路径、未知字段和错误类型。
- **未完成项：** 尚未建立 Versioned Verification Result、Delivery Evidence 和通用 Agent Tool Call schema；这些完成前，第 2 项仍标记为进行中，不提前销项。
- 本分支 `fix/structured-output-contracts-20261202` / PR #376；当前代码头 SHA `dfabcba03196d11c1cab9a6f1b5a04cbadcd6646`，等待完整 Node/Build/设备 E2E/独立 Preview 验证。未合并 main，未部署生产。


## 仓库统一工作规则（当前有效）

所有功能项固定按以下顺序执行，禁止重复造轮子、重复验收或长期停留在已通过事项：
1. 检查历史验收记录：先查 `ACCEPTANCE.md`、交接文档、历史 PR/Actions 结果，提取已有实现、测试证据、失败原因和未完成边界。
2. 检查 main 实现：确认主支已有代码、入口、测试和文档，避免重复实现。
3. 检查所有相关 PR/分支：比较文件差异与提交关系，识别可复用实现、重复实现、冲突和仍有效的任务级限制；不重复整合同一改动。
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
- 本次合并只表示代码进入 main；不记录为已手动执行 Worker 生产部署。合并后的主支 Actions/Cloudflare 自动部署状态需按实际结果另行记录。

**防重复规则：** 本项已销项。后续只在发现新的、可复现的真实缺口时重开，不重复实现、不重复跑已完成验收；下一项开始前先检查本清单、main 和相关 PR。


### 合并后主支验证补充（2026-12-03）

- 合并 SHA `5d75fcc4965e00cfc5814788b4e8a812edd3ae3c`：Cloudflare Pages check success（预览 `https://1fe18201.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `cfb351f1-5d51-4077-a1f7-b344427cd762`，Version ID `f77f5abc-879a-4f4b-ba0d-99d4433215f5`。
- 合并后交接文档提交 `1c5a2a8df7b9bb54de1dffdcd69dbc1bbc271343` 的 main push test-project Run [46958170058](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46958170058) success：763/763 Node tests、0 fail、0 skipped；Build checks success；secret canary 扫描 11 个输出文件通过。该 push 事件不执行 PR-only 四设备与 GitHub lifecycle/Workbench transaction E2E；这些 E2E 已由 PR head `d8f6b80` 的 Run [46941760724](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941760724) 完整通过。
- 同一交接文档提交 `1c5a2a8`：Cloudflare Pages check success（`https://addda698.zhineng-et5.pages.dev`）；Cloudflare Workers Builds check success，Build ID `b1f116f5-805a-4db9-8c04-344c1b6cf9ea`，Version ID `73083b41-a570-423f-ae46-03283d8905b1`。
- 以上记录区分 PR 完整 E2E、main push Node/Build 与 Cloudflare 构建检查；不把 push 事件下 skipped 的设备测试写成 passed，也不把 Pages 预览 URL 当作生产健康探测。

---

## 2026-12-03：十项审计核消标准统一（本轮执行基准）

### 核消定义（适用于全部十项）

一项约束只有同时满足以下条件，才允许从“整改中”改为“已核消”：

1. **代码落点明确**：指出服务端强制执行的入口、策略函数及所有会产生副作用的调用路径；仅有提示词、文档约定、静态登记表或 UI 限制不算。
2. **默认拒绝**：缺字段、未知工具/参数、越权 repo/ref/path/host、状态不明、策略读取失败等情况必须 fail-closed；不能依赖模型自觉遵守。
3. **反绕过测试**：覆盖正常调用、未知项、额外参数、越权范围、提示注入要求绕过、替代入口/直接 API 调用；断言拒绝发生在任何外部写请求之前。
4. **实际生效证据**：适用时必须有隔离 Worker / Pages / GitHub API / KV / Durable Object 等真实运行证据；纯 mock、静态扫描或单元测试不能代替真实生效证明。
5. **版本与证据可追溯**：记录被测完整 commit SHA、Actions Run URL、测试数量与通过/失败/跳过情况、关键日志/HTTP 状态、资源清理结果；不得把 skipped/not run 写成 passed。
6. **交付闭环**：满足验收后合并 main，核对 merge SHA 与合并后验证；同步权威 MD。未通过则保留整改中和具体阻塞，不得提前销项。

### 状态定义与当前基线

- **未开始**：尚未形成该项的专项最小整改与验收。
- **整改中**：已有部分实现或已开始补缺，但未满足上述全部核消条件。
- **已核消**：上述六类条件均有可追溯证据，且已合并 main。
- “有代码”“有测试”“PR 已合并”均不自动等于核消；必须验证反绕过与实际生效。
- 每项开始前检查历史验收记录、main 实现、所有相关 PR/分支；只补真实缺口。验证通过后及时整合独有成果，不在已完成事项上重复消耗 Actions；合并 main 按当轮授权执行，生产部署另行授权。

| # | 约束 | 2026-12-03 核对状态 | 已有进展 / 未核消原因 |
|---:|---|---|---|
| 1 | 原子任务拆分 / Manifest | **已核消** | PR #367/#348 已合并；#367 完整 E2E 证据及后续 main 记录见上文。 |
| 2 | 结构化输出 | **已核消** | PR #376 已合并；Run [46941760724](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46941760724) 21 个主要步骤通过，合并后 Node/Build 与 Cloudflare 构建证据见上文。 |
| 3 | 工具白名单 | **整改中** | 静态 FS_TOOLS 注册表和未登记工具拒绝已存在；但 runWorkChat 仅按名称从完整表中查找，缺少统一的任务级参数/repo/ref/path/network policy 与反绕过证明。代码审计已定位 worker.js 的 FS_TOOLS、fsAgentExec、runWorkChat、fsAgentSystem。 |
| 4 | 强制验证 | **整改中** | 已有 Actions/Preview；Preview 状态、URL HTTP 200、SHA 与 accept/merge 门禁的完整 fail-closed 证据仍需补齐。 |
| 5 | 文件化记忆 | **整改中** | 已有项目文档、概览和偏好读取；所有入口强制必读与 blob SHA 快照门禁仍缺完整证明。 |
| 6 | 失败回滚 | **整改中** | 已有局部 checkpoint/rollback；所有失败类型统一状态机及用户后续编辑保护仍需完整反绕过验收。 |
| 7 | 秘密隔离 | **整改中** | PR #333 的历史整改不能销项；必须完成 secret-canary 多通道日志/artifact/summary 扫描与真实失败阻断证据。 |
| 8 | 并发互斥 | **整改中** | PR #340 的共享锁基础不能销项；FIFO 和 repo+branch+preview 全入口并发互斥证据仍缺。 |
| 9 | 超时熔断 | **整改中** | 已有模型请求级 timeout / Actions job timeout；任务 deadline、取消传播、工具中止和失败恢复闭环仍缺。 |
| 10 | 证据留存 | **整改中** | PR #376 的 Delivery Evidence schema 已合并；真实证据包、资源状态/回滚证据及缺证据阻断仍缺。 |

**本轮计数：已核消 2/10；整改中 8/10；未开始 0/10。** “整改中”表示已有基础或审计已明确缺口，不表示整改已完成。第 3 项按顺序作为当前活动项；第 1、2 项不重复实施或重复验收，除非出现新的可复现缺口。

### 第 3 项工具白名单：本轮代码核对与整改边界

- 已核对 main f833309f39f18da83753c4f3ff2a370e4605e7e2：FS_TOOLS 是静态登记表；runWorkChat 使用 FS_TOOLS.find(x => x.name === d.tool)，未登记名称会被拒绝；fsAgentExec 负责危险操作确认、写次数上限和消息所有权检查。
- 目前未发现覆盖所有工具执行面的统一策略层，尤其缺少任务级 allowed tool / args / repo / ref / path / network host 约束；提示词中的“只能调用工具表”不能作为安全边界。
- 本轮只针对第 3 项；先建立可测试的服务端策略入口与拒绝路径，再逐步接入副作用调用点。不得借机扩展功能或重构 Agent；该轮仅限既定工作流范围，生产配置变更仍须单独授权。历史冻结标记不自动延续。
- PR #385 `audit/tool-allowlist-hardening-20261203` 已有 FS_TOOLS 精确对象/参数字段门禁；本轮将其与最新 main 衔接，并扩展 Dify API 的 capability table、Bearer 强制认证和服务主体隔离。完整测试尚待当前 head 执行，不得提前标记通过。


### 2026-12-03 — 第 3 项扩展：Dify 外部 Agent 信任边界（PR #385 持续整改）

- **历史代码缺口（已由 main 源码确认）：** `/api/agent/tool/*` 在 `AGENT_OPEN` 未设为 `0` 且配置了 `AGENT_USER` 时允许无 Authorization 请求直接以固定账号执行；`/api/translate` 也存在匿名 2000 字回退。前者覆盖待办/笔记写操作，且旧路由允许 GET 调用 cron/run。
- **身份边界：** `AGENT_TOOL_KEY` 只代表固定服务主体 `AGENT_USER`，不是 Dify 的最终用户身份；请求 body 中的 `user_id` 不得选择账号。真正的 Dify Chat 入口必须使用聚合体账号 Bearer，按认证用户隔离 Dify conversation key。
- **本轮最小整改：** 新增精确 `AGENT_TOOL_CAPABILITIES` 路由表；Agent API 只接受 POST + Authorization Bearer；移除匿名 `AGENT_OPEN` fallback；Dify 服务主体可调用声明为 account_or_service 的能力，但删除/清空等 destructive 操作及 Agent Chat 需要账号级身份；`/api/translate` 移除匿名与 body-token fallback；公开 OpenAPI 导入文件声明 HTTP Bearer security。
- **已有通用工具门禁：** PR #385 的 `fsToolPolicyCheck()` 要求工具对象必须是 `FS_TOOLS` 中的原始对象、参数必须是 object、拒绝未声明顶层字段，并在危险操作确认/副作用之前执行。该实现仍未覆盖嵌套 schema 类型、任务级 repo/ref/path/network-host 约束，故第 3 项不销项。
- **新增测试：** `tests/dify-agent-trust-boundary.test.cjs` 覆盖匿名/URL/body token 拒绝、GET side effect 拒绝、服务主体身份固定、破坏性操作隔离、Dify Chat 账号绑定、未知路由拒绝、OpenAPI Bearer 声明和翻译匿名回退关闭。测试必须在当前 PR head 上真实运行后才能记录 PASS。
- **当前状态：** PR #385 仍是隔离分支，未合并、未生产部署；完整 Actions、Preview、真实 Worker 生效证据尚待本轮验证。已核消仍为 2/10；第 3 项继续标记整改中。


### 2026-12-03 CI 失败日志核销

- 当前 head `7f4d72e2f13115a65a0828ba1ba82bc496b3c85b` 的 test-project run `46989977493` 失败，Job `143853994331`。读取完整 job log 后，唯一失败为 `TOOL-POLICY-007` 测试夹具：`ReferenceError: fsAgentExec is not defined`。根因是测试按 executor 函数内部定位 `const fsIsWrite`，但该 helper 实际定义在 executor 之前，导致 VM slice 从 `-1` 开始，未包含函数声明；不是 Worker 运行时失败。
- 最小修复：测试从文件级定位 helper 起点，断言 helper 位于 executor 前，并把 helper + 完整 executor 函数片段装载到 VM；补齐 pend storage stub。没有重试旧失败 SHA，没有改业务执行逻辑。
- 修复后的测试需在新 head 重新跑；本记录不将其标记为通过。

- 第二轮新 head CI 暴露出修复提交本身的转义错误：VM 拼接字符串写成双反斜线 `'\\n'`，导致 `Invalid or unexpected token`。已定位为测试源码转义问题，继续只修测试夹具，不动 Worker 业务逻辑。


### 2026-12-03 — PR #385 第三轮 CI 失败根因与修复

- 当前 PR head `e3af1883320e36f99f2c8c62d9a823b3ae89d2e5` 对应 test-project Run [46990740633](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46990740633)，Job [143856712102](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46990740633/job/143856712102)：811 项中 810 PASS、1 FAIL、0 skipped。
- 完整日志确认唯一失败仍为 `TOOL-POLICY-007`，错误 `SyntaxError: Invalid or unexpected token`，发生在 `tests/agent-tool-policy.test.cjs:76` 的 `vm.runInNewContext`。根因是测试夹具拼接 VM 源码时写成 `'\\\\n'`，实际注入字面量反斜线+n，而不是换行，Worker 业务代码不是失败根因。
- 已只修测试夹具为真实换行拼接，提交 `a79b4717601de7bdd2d871ee0da44ab03c51fbef`；未重跑旧失败 SHA，未改 Worker 业务逻辑。新 head 的完整 Actions 必须重新验证，当前不得记 PASS。
- PR #385 当前仍未合并；本轮仍未完成任务级 repo/ref/path/network-host 策略与真实 Worker 反绕过证明。第 3 项保持整改中，十项基线仍为 2/10 已核消、8/10 整改中。


- 第二轮新 head CI（Run `46990740633`，Job `143856712102`）仍在 `TOOL-POLICY-007` 失败，错误为 `SyntaxError: Invalid or unexpected token`；810/811 通过、0 skipped。检查当前测试源码后，不能将其归因于转义字符（分隔符实际为单个 `\\n`）。已将 VM 装载改为从策略 helper 到 executor 结束的一段连续源码，去掉人为拼接两个切片的边界；本次只改测试 harness，不动 Worker 业务逻辑。待新 SHA 重跑确认，旧 SHA 不重跑。


### 2026-12-03 — 第 3 项 Dify 身份字段拒绝补强

- 当前 head `6127278d659a3e292eb20f50c048db8c5b273dcf` 的 Node 测试与 Build checks 均已通过：Run [46990919167](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46990919167) 的 Execute tests / Build checks 为 success；TAP 811/811、0 fail、0 skipped；TOOL-POLICY-001..007 与 DIFY-BOUNDARY-001..011 全部通过。
- 同一 Run 后续因 PR 新提交而被 GitHub cancel，取消点在安装 Playwright Chromium/WebKit 系统依赖阶段；Pages Preview、四设备 E2E、GitHub lifecycle 和 Workbench transaction E2E 均 skipped，不能记为完整 PR 验收通过。其并行 branch preview Run [46990991333](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46990991333) 的 Pages deploy 与 curl HTTP 200 已成功，Playwright readiness probe 尚在运行中。
- 复核测试时发现 DIFY-BOUNDARY-003 仅证明 user_id 不改变后端 user 参数，但 body.user_id 仍被透传到业务函数。虽然当前 agTodo/agNote 的数据 owner 由独立 user 参数决定，仍应拒绝身份选择字段，避免未来工具误用。新增 guard：Agent tool 与 translate 请求体出现 user_id/account_id/owner_id 即 400；测试改为断言副作用未发生，并验证不带身份字段时只使用 Bearer 解析出的固定服务主体。
- 上述身份字段拒绝补强已加入当前 PR 分支，必须以新 head 重新跑 Node/Build/Preview；不将旧 head 811/811 当作新 head 结果。


### 2026-12-03 — Dify 身份字段拒绝测试夹具修复

- 当前 head `de049fc092810f0d3795fcd6655a247c28150d4b` 的 Run [46991395828](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991395828) 失败：811 项中 810 通过，唯一失败 `DIFY-BOUNDARY-006`，实际返回 400、测试预期 200。
- 根因是该测试仍在正常账号 Bearer 请求中附带 `user_id`，与新增“请求体不得携带 user_id/account_id/owner_id”服务端拒绝规则冲突；这是测试夹具未同步新约束，不是生产代码拒绝合法的无身份字段请求。
- 已从正常账号聊天用例移除 `user_id`，保留 `DIFY-BOUNDARY-003` 专门验证伪造 user_id 在副作用前返回 400。以新 head 重新跑，不重跑失败 SHA。


### 2026-12-03 — 第 3 项当前 head 验证（非销项）

- 代码 SHA `6529436f33237865df9fe306b244c237785d1301`：受控 Relay [46991598257](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991598257) → test-project [46991616137](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991616137)，Node 811/811、0 fail、0 skipped，Build success，secret-canary pass。
- 同 SHA Pages Preview [46991615509](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991615509)：`https://9bb9d1c9.zhineng-et5.pages.dev` HTTP 200，Playwright readiness 通过。该证据只证明 Pages 前端预览，不证明 Worker API 路由真实生效。
- Run [46991395828](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46991395828) 的 DIFY-BOUNDARY-006 失败已按日志修复：测试请求仍附带被新规则禁止的 `user_id`，修复后新 SHA 811/811 通过；不重跑旧失败 SHA。
- workflow_dispatch 没有执行 PR-only 四设备、GitHub lifecycle、Workbench transaction E2E；这些状态均为 skipped。真实 Worker runtime、任务级 repo/ref/path/network-host 策略仍待完成。
- 第 3 项继续标记 **整改中**；全部强制门槛满足并有证据后方可销项，相关整合与生产发布分别遵循授权门禁。


### 2026-12-03 — PR #385 合并状态与历史记录校准（本节覆盖前文过时状态）

- GitHub 当前真实状态：PR [#385](https://github.com/tianxin1300/openmanus-gateway/pull/385) 已于 2026-12-03 12:06:52Z 合并，merge commit 为 `48baf5f27e503c0c17d0d221f81226b7070b38c3`。此前本文件及 ACCEPTANCE 中“PR #385 未合并”的表述已过时，以本节为准。
- 代码验收 SHA `5cd0a98475256ce9eac620f7fb415af3f8c57ac5` 的 Run [46996760865](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46996760865) 已成功：Node 818/818、0 fail、0 skipped；Build success；iPhone 14 Chromium/WebKit、iPhone 13 Pro WebKit、iPad 9 WebKit；GitHub lifecycle E2E 与 Workbench merge transaction E2E 均 success；Pages Preview `https://52162e1c.zhineng-et5.pages.dev` 部署成功。
- PR 合并后的文档同步 head `a3076e351049111d1a5bb44c6fc253dfab7c4fae` 的 Run [46999065895](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46999065895) 也已成功：818/818、0 fail、0 skipped；四设备 E2E、GitHub lifecycle、Workbench merge transaction 全部 success；Pages Preview `https://b13c8930.zhineng-et5.pages.dev` 部署成功。
- 旧 Run [46992972658](https://github.com/tianxin1300/openmanus-gateway/actions/runs/46992972658) 的 iPhone 14 Chromium 点击超时是较早 SHA 的真实失败，不能覆盖后续完整通过的 Run；也不能把旧失败 SHA 重标为通过。
- **重要范围边界：** PR #385 合并的是 AgentOS 第 3 层工具策略 / Dify trust-boundary 的已实现子集，不等于 Workbench 十项硬约束审计第 3 项完成。任务级 repo/ref/path/network-host policy、完整嵌套参数 schema、破坏性动作独立一次性批准、隔离 Worker runtime 反绕过证据仍未齐备。
- 因此十项硬约束审计基线仍为 **2/10 已核消、8/10 整改中**；其中第 3 项仍为整改中。PR 已合并不改变该审计核销标准，也不构成生产 Worker 部署证明。

---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and the P0–P7 roadmap)

聚合体长期定位调整为 **Agent 世界的 Git + GitHub Protocol Layer**：让不同开发者、模型和 Runtime 的 Agent 能被描述、发现、授权、调用、协作与验证。执行原则是 **短期做标准、中期做协作、长期形成开放 Agent Network**，而不是先建 Agent 商店。

Historical five-stage reference (2026-12-03; superseded): the following sequence is retained only as dated technical discussion, not as the active product strategy, priority sequence or acceptance plan. The only current priority sequence is P0–P7 in [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md); product decisions are owned by [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md):
1. Agent Manifest 与 Capability Schema：统一身份、版本、能力、权限、输入输出和 Runtime 描述。
2. Agent Registry：先做注册、版本与能力发现，不做 Marketplace。
3. Agent-to-Agent：打通跨实现身份识别、授权、任务调用、生命周期、交接和结构化结果。
4. Agent Scheduler：在真实 A2A 交接成立后再做依赖规划、资源分配、并发与恢复。
5. Agent Network 生态：最后再评估发布市场、信誉、跨组织和商业化。

**ACP（Agent Collaboration Protocol）暂定为聚合体协作协议工作名称，不视为已发布标准。** 先调研并兼容现有协议与数据模型，再决定哪些跨 Agent 身份、能力、授权、任务生命周期和信任治理缺口值得由 ACP 定义；不得仅定义消息 JSON 就宣称互操作完成。

验收必须包含至少两个独立实现、不同模型或不同 Runtime 的 Agent，通过公开协议完成授权后的真实任务交接。聚合体内部两个自有 Agent 互调只能算内部集成测试。Marketplace、10,000 注册 Agent 和高并发规模化均为长期目标，不是当前阶段的功能承诺。

Agent Infrastructure 五阶段是产品战略路线，不属于本文件的十项工程硬约束审计，不得改变审计项数量、分母、计数或核销证据。此处只记录与本审计有关的边界：新协议/Registry 不得绕过现有默认拒绝、最小权限、反绕过、审计和真实运行证据要求。


---

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md 2026-12-06): prior AI Team / Agent Infrastructure terminology

> The following dated text records an earlier framing only. Current product terminology is: Total Agent is the single product master gate; AgentOS is one Agent's cognitive kernel; the eight modules are technical capabilities; P0–P7 are build priorities. Do not use this historical snapshot to redefine current product layers or roadmap.

## Historical snapshot (2026-12-03; superseded by GLOBAL-PRODUCT-ARCHITECTURE.md and the P0–P7 roadmap)

本节明确覆盖本文件此前追加的“Agent Infrastructure 是产品主线/近期首要战略工作”表述；此前内容保留为历史讨论记录，不再作为当前执行优先级。

**聚合体当前主产品是 Total Agent Orchestration：让用户合法连接自己拥有或获授权使用的多个 AI、Agent 与 Runtime，并让它们围绕同一任务完成规划、分工、上下文交接、协作、互审、验证和交付。** 不是先建设通用 Agent Registry、开放网络或 Marketplace。

Historical statement from 2026-12-03: the former AI Team / Agent Infrastructure product hierarchy is superseded. Current product layers and terminology are owned by GLOBAL-PRODUCT-ARCHITECTURE.md; this text is retained only as a dated decision record.

当前路线：P0 收尾现有 AgentOS/Workbench 与既有承诺；P1 盘点现有连接器并验证官方 OAuth/API Key/本地 CLI 或 Runtime 接入；P2 做至少两个不同模型或 Agent/Runtime 的真实协作闭环；P3 补团队记忆、权限、审计、取消、恢复、成本和人工审批；P4 抽象 Manifest/Capability/互操作协议；P5 再评估 Registry、开放网络和 Marketplace。

连接边界：网页订阅（如 Plus/Pro）不自动等于第三方 API 权限。必须区分官方 OAuth、官方 API、CLI 订阅认证和本地 Runtime；逐供应商验证支持方式、计费、权限与条款。不得把浏览器 Cookie、网页会话或密码当通用 API。

本战略补充不改变审计分母、核销标准或任何硬约束；AI Team 实现同样必须满足服务端强制、默认拒绝、反绕过与真实运行证据。

当前产品决策与三层产品结构以 [GLOBAL-PRODUCT-ARCHITECTURE.md](./GLOBAL-PRODUCT-ARCHITECTURE.md) 为准；唯一建设优先级以 [AI-TEAM-ROADMAP.md](./AI-TEAM-ROADMAP.md) 的 P0–P7 为准。旧 Agent Infrastructure 五阶段与 AI Team 主线表述仅为历史记录，不构成当前路线。规划、实现、测试、真实运行、合并和生产部署状态继续分开记录；既有历史验收不因战略调整而被改写。


---

## 2026-12-03 — 聚合体核心能力架构统一索引

本文件涉及的产品/技术/验收内容统一服从 [CORE-CAPABILITY-ARCHITECTURE.md](./CORE-CAPABILITY-ARCHITECTURE.md) 的八大模块与分阶段路线：Total Agent Orchestration、AgentOS、Tool Hub、Workbench、Model & Runtime Gateway、Workflow Engine、Trust & Governance、Knowledge & Observability。Total Agent Orchestration 是当前产品主线；Agent Infrastructure 是由真实协作需求驱动的长期底层演进方向。

**状态纪律：** 核心架构属于目标规划，不代表相关功能已经实现或验收；各模块现状必须以 main 代码、测试、真实运行和 SHA/Actions 证据核实。安全治理从 P0 起横切所有模块。优先查历史验收、main 与现有 PR/分支，再补真实缺口；通过的改动及时合并，不重复造轮子，不改变 Workbench 14 项及既有硬约束分母。


---

## 2026-12-03 — 核心路线 H0 交叉核对（不改变十项分母）

- PR #367 的不可变任务 Manifest 已合并 main（merge SHA `c6956564a85342a39775a4b875e5fc25aaee7500`）。PR #355 旧分支使用不同的请求字段契约且落后 main 42 commits，不可原样合并；目前仅确认前端显式确认 allowed paths 的体验缺口，需按 main 当前 `task_objective` + `allowed_paths` 契约补齐。
- PR #333 的 Secret Canary 基线已合并（merge SHA `5c19f6d7279f2dd24d062d6c6fd6b24e98801923`），main 已有扫描脚本与测试；PR #319 仍 Draft，最新全链路 #7 未闭环，不得因 scanner 文件存在就将 #7 销项。
- PR #361 Owner-only production deploy gate 尚未合并，当前分支落后 main 36 commits 且验证 pending；生产发布授权门禁不得视为已完成。
- 本记录仅校准 PR 去重与现状，不改变本审计十项分母、核销标准或既有状态；各项仍须以完整 SHA、Actions、真实运行与反绕过证据核销。


---

## 2026-12-03 — AGENTOS-AUDIT-GOVERNANCE 映射与最新状态校正

统一审计架构详见 [AGENTOS-AUDIT-GOVERNANCE.md](./AGENTOS-AUDIT-GOVERNANCE.md)。本文件继续是 Workbench 十项硬约束的唯一专项审计记录；新架构不改变本文件十项分母、核销标准或历史证据。

### 与统一审计架构的关系

- AG-01 身份与授权、AG-04 工具调用、AG-05 人工审批、AG-09 治理配置，为第 3 项工具白名单及权限边界提供证据。
- AG-02 任务与决策、AG-06 代码与 Git、AG-07 Runtime，为第 1、2、6、8、9 项提供任务范围、版本、执行和恢复证据。
- AG-03 模型调用、AG-08 记忆知识、AG-10 审计完整性，为模型超时、文件化记忆、秘密隔离和证据留存提供追踪能力。
- 十二个专业质量审计领域为强制验证、部署和交付提供横向检查规则。

该映射只是统一证据和未来控制的归属，不代表任何原有硬约束自动通过，也不新建第二套 Workbench 验收清单。

### 当前状态校正（以本节为最新快照）

- PR #385 已合并 main，merge SHA：48baf5f27e503c0c17d0d221f81226b7070b38c3。它完成 AgentOS 工具 Capability/参数与 Dify 身份边界的一部分，不等于 Workbench 第 3 项整体核销。
- PR #399 当前为 Draft，分支 audit/tool-policy-task-scope-20261203，head SHA：a4c6b1d5543d67117507da5ece135401b96c2f8f。目标是补齐 Workbench task_id 与 owner/repo/ref/Manifest/checkpoint 绑定、HTTPS api.github.com 目的地限制及反绕过测试；最新 head 对应 test-project Run 47116327925 当前 in_progress，尚无最终结论，隔离 Worker/runtime 证据尚待完成。
- **既有十项计数保持 2/10 已核消、8/10 整改中；第 3 项仍为整改中。** 不因 PR #385 合并、PR #399 创建或本架构文档新增而改变。
- PR #399 的测试未运行、失败、skipped 或只有 Mock 证据，均不能核销第 3 项；必须以最新完整 SHA、完整任务级 repo/ref/path/network 矩阵和真实隔离 Worker 反绕过证据为准。
- 本次仅增加架构映射与状态校正，不改 worker.js、前端、工作流、Secrets、KV/DO 或生产资源。
---

## 2026-12-03 — 新增：认知同步—工程整改联动核销门槛（不改变十项分母）

新增跨模块强制核销规则：**认知同步不等于工程整改完成。** 任何新写入或修订的产品、架构、安全、工程认知，必须从文档继续推进到 main/PR 去重、实现映射、差距清单、代码整改、测试、真实运行、合并和权威记录回写。

### 联动核销步骤

1. 文档明确目标、边界、优先级、非目标和未实现状态。
2. 检查 main、已合并 PR、开放/Draft PR、分支及历史验收，先复用已有实现。
3. 将每项可执行认知映射到具体服务端代码入口、策略、数据结构、测试和运行环境。
4. 对确认缺口建立唯一整改任务/PR，记录修改范围、负责人、阻断条件和验收门槛。
5. 完成代码整改与正向/负向/反绕过测试；必要时执行隔离 Worker/Runtime 真实验证。
6. 用当前完整 SHA 绑定 Actions Run/Job、测试矩阵、Preview/Runtime 结果；SKIPPED、Mock、旧 SHA 和文档描述均不算通过。
7. 通过既定门禁后合并，并将最终 SHA、Run、真实运行证据、剩余风险回写权威 MD。

### 状态必须分开记录

- COGNITION_SYNCED：只完成文档认知同步。
- IMPLEMENTATION_MAPPED：完成历史去重和代码入口映射。
- REMEDIATION_IN_PROGRESS：真实缺口正在整改。
- EVIDENCE_PENDING：已有代码改动，证据未齐。
- VERIFIED：当前完整 SHA 的适用测试、真实运行和独立复核全部通过。
- MERGED_AND_RECORDED：已合并 main 且权威记录已回写。
- BLOCKED：依赖、权限、环境或证据阻断。

**当前审计架构同步项状态：COGNITION_SYNCED；工程实现整改尚未核销。** PR #397 当前检查失败的移动端文件切换测试仍须先按完整日志定位和修复；不得把文档同步或旧 SHA 的测试结果作为本项工程核销证据。

本规则是跨模块流程门槛，不是 Workbench 第 11 项，不改变 Workbench 十项硬约束 2/10 已核销、8/10 整改中的既有计数，也不改变 Workbench 14 项或 AgentOS UCK 的分母。

## UEAP 跨模块执行协议与 Workbench 核销边界

聚合体统一 Agent 执行与审计协议（UEAP）是跨模块任务身份、生命周期、交接、授权和证据契约。Workbench 是首个端到端试点，必须把同一任务关联到 Manifest、分支、Diff、checkpoint、模型/工具调用、测试、Preview、PR、审批、merge SHA 和部署证据。

本协议不新增 Workbench 第 11 项，不改变 Workbench 十项硬约束、Workbench 14 项或 AgentOS UCK 的验收分母。UEAP 架构文档同步、Audit Event Core 事件记录、Workbench 单项测试通过是不同层次，不可互相替代。只有当前完整 SHA 的适用正向/负向/反绕过测试、真实 Preview/Runtime、授权审批核验及证据链全部满足，才可按既有核销规则更新对应原有项目状态。

实施必须复用现有 task history、task lineage、Manifest、不可变 checkpoint、Versioned Verification Result、Delivery Evidence 和权限门禁；先完成实现映射与差距去重，不新建平行任务存储或重复测试体系。任何未接入的 Agent 入口标记 LEGACY_UNBRIDGED，不得宣称全系统已统一。


---

## 2026-12-04 — 开发链路状态与交接规范索引

跨对话的开发可执行状态、全局安装冻结影响、Preview/Runtime/Cloudflare/Cron 分层门禁、PR #403 当前证据以及新 Agent 接手步骤，统一以 [DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md](./DEVELOPMENT-CHAIN-STATUS-AND-HANDOFF.md) 为入口。该文档是交接索引和操作纪律，不替代本审计文件的硬约束核销标准；文档状态不得冒充代码实现或真实运行验收。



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


## 2026-12-04 PR #399 当前 head 验证进度（第三项仍未核销）

- 当前 head：b2955737f4fec307bacc7ca887fe486733ea4b1f；Run：47383956951，结论 success。
- L1/L2 PASS；L3 GitHub 生命周期与 Worker 合并 API E2E PASS；L4 因本轮无 UI/设备路径而 SKIPPED；Build 未执行。
- 当前分支已与最新 main 对齐。旧 Run 47368872814 对应 SHA e3e97bad，属于历史失败，不能作为当前 head 的失败结论。
- 新增 FSP-021…023 覆盖破坏性操作审批的 principal/session/task/channel/args digest/expiry 绑定，确认时仅允许执行原始参数；篡改与过期审批 fail closed。
- Workbench 硬约束仍为 2/10 已核销、8/10 整改中；第三项工具策略审计仍未完成。统一策略仍需覆盖全部执行面（包括 FS_TOOLS 与 code*），并补足 operation-specific evaluator、资源/网络边界、真实运行时反绕过证据及 provider ownership。PR #399 在该记录时点为 Draft；不得把当前 L1-L3 成功夸大为第三项完整验收。该状态不排除后续成果回收与整合。


### 2026-12-04 — PR #399 后续测试增补记录

- 当前 head `1bb79749be402d4cab17a512ac4256078f405dce` 的 Run `47384651827`：L1/L2 PASS；L4 按非 UI 变更范围 SKIPPED。
- L3 Run `47383956951` 在 `b2955737f4fec307bacc7ca887fe486733ea4b1f` 上 PASS。该 SHA 之后的提交只增加/修正 FSP-024…027 与 TOOL-POLICY-006 测试夹具，没有修改 worker.js，因此 L3 对当前 Worker 代码仍适用。
- 新增覆盖个人云盘搜索 resource claim、日历事件必须从当前会话列表选取、群成员必须来自服务端通讯录、日历/人员查找返回 server-selected resource claims。
- PR #399 仍 Draft；第三项工具策略审计未核销，当前验证成功不等于全执行面审计完成。


### Evidence precision note — PR #399 current validation

Run 47384651827 on code/test SHA 1bb79749be402d4cab17a512ac4256078f405dce executed 879 Node tests: **L1 879/879 PASS**. Planner output had L2_FILES=[]; therefore **L2 was NOT_REQUIRED / not selected**, not a separately executed PASS. L3 Run 47383956951 passed on SHA b2955737f4fec307bacc7ca887fe486733ea4b1f; subsequent commits through 1bb7974 changed tests only, not worker.js, so that L3 evidence remains applicable to the Worker code. L4 was skipped because the change set did not include UI/device paths. PR #399 remains Draft and item 3 is not closed.


## 2026-12-04 PR #399 最新 PR-event 验收（覆盖此前旧状态快照）

- 当前完整 PR head `fc09177dcc1e8f9491b9c2fab405141a456c2625` 的 PR Run `47385447871` 已 success。
- L1：879/879 PASS。L2_FILES=[]，因此 L2 为 NOT_REQUIRED（未单独执行，不得写成 L2 PASS）。L3：GitHub 生命周期与 Worker 合并 API E2E PASS。L4：因本次变更不涉及 UI/设备路径而 SKIPPED。
- 本次 PR Run 未执行 Build、依赖安装、隔离 Preview 或 Worker 部署。
- 早先 workflow_dispatch Run `47384651827` 是当前 PR-event 运行前的 fallback 记录；它只证明 L1 879/879 PASS，L2 未选取，L3/L4 未运行。当前 PR-event Run `47385447871` 才是当前完整 head 的 L1/L3 证据。
- PR #399 仍为 Draft；Workbench 第三项工具策略审计尚未完整核销。不得将当前范围测试成功等同于第三项完整验收。


---
