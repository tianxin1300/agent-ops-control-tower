# GitHub App 安装授权与多仓库调度

> 当前状态（2026-12-16）：GitHub App `openmanus-gateway-app` 已安装；iPad 首次按钮触摸/跳转通过。无条件 Installation 状态查询、旧记录双仓库同步与自动展开仓库列表已部署至生产；待用户只刷新页面完成第二次实机验收。

## 1. GitHub App 注册表单

App 准确名称：**openmanus-gateway-app**。对应 GitHub App URL slug：`openmanus-gateway-app`。Worker 配置中的 `GITHUB_APP_SLUG` 必须填这个 slug。

| 字段 | 填写值 |
|---|---|
| Homepage URL | `https://zhineng-et5.pages.dev` |
| Callback URL | `https://openmanus-gateway.tianxinyuan881.workers.dev/api/github/app/callback` |
| Setup URL | 留空；启用安装时 OAuth 授权后，GitHub 不提供 Setup URL |
| Where can this GitHub App be installed? | Any account |
| Request user authorization (OAuth) during installation | **启用** |
| Webhook active | 关闭；不订阅事件 |

### Repository permissions

只设置以下权限：

- **Actions: Read and write** — 读取 workflow inventory 并触发固定的受控 Relay。
- **Contents: Read-only** — 核对受信 Relay workflow 的精确 Git blob SHA；不允许 App 写入仓库内容。
- **Metadata: Read-only** — GitHub 默认必需权限。

其他 Repository / Organization / Account permissions 全部保持 No access。不要增加 Contents write、Administration 或任何与本流程无关的权限。

启用 “Request user authorization (OAuth) during installation” 后，用户安装 App 时会走 GitHub App OAuth 授权并回到上面的 Callback URL。该流程不是传统 GitHub OAuth App；Client ID/Client Secret 是 GitHub App 自己的凭据。GitHub 官方说明：启用该选项后 Setup URL 不可用，回调地址用于用户授权完成后的跳转。<https://docs.github.com/en/apps/maintaining-github-apps/modifying-a-github-app-registration>

## 2. Cloudflare Worker 配置

在 Cloudflare **Worker `openmanus-gateway`**（不是 `my-github-mcp`）配置：

**Variables**
- `GITHUB_APP_ID` — GitHub App settings 页面中的 App ID（不是 Client ID）。
- `GITHUB_APP_SLUG` — `openmanus-gateway-app`。
- `GITHUB_APP_CLIENT_ID` — GitHub App Client ID。
- `GITHUB_APP_FRONTEND_URL` — 可选；默认 `https://zhineng-et5.pages.dev`。

**Secrets**
- `GITHUB_APP_CLIENT_SECRET` — GitHub App Client Secret。
- `GITHUB_APP_PRIVATE_KEY` — GitHub App 生成的完整 PEM 私钥内容。

私钥和 Client Secret 只在 Cloudflare Dashboard 中配置，不要发到聊天、Issue、PR、仓库文件或日志。不要把它们发给我。

**保持不变：**
- 现有 Worker 绑定的 `GITHUB_TOKEN` plain_text 不读取、不轮换、不迁移、不覆盖。
- `MCP_DISPATCH_TOKEN` 仍留在独立的 `my-github-mcp` Worker Secret 中。
- 使用 `openmanus-gateway` 已有的 `KV` 绑定和 `github:app:` 前缀，不新建 KV、不更改现有绑定。

## 3. 授权与运行流程

1. 用户必须先登录聚合体；后端生成 256-bit 随机 `state`，存入 KV，10 分钟过期且只能使用一次，并绑定当前产品用户。
2. 前端跳转 GitHub App installation 页面。GitHub 完成安装和用户 OAuth 授权后回调本 Worker。
3. 后端交换 OAuth code，读取 GitHub 当前用户身份，并调用 `GET /user/installations`，确认该用户确实有权访问属于本 App 的 Installation。若回调包含 `installation_id`，必须在用户可访问列表中精确匹配；若未包含，则仅在该 GitHub 用户对本 App 恰好只有一个 Installation 时自动选择，多个 Installation 返回 409，不猜测、不自动挑选。**绝不只信任 URL 中的 installation_id。**
4. 后端用 App JWT 获取 Installation Token；Installation Token 不持久化。OAuth user access token 只用于回调身份/Installation 归属验证，验证后即丢弃，不保存。
5. 仓库列表由 GitHub 当前 Installation API 返回。GitHub App 安装页中由用户明确选择授权的仓库，在回调后全部同步为产品端初始选择并持久化到服务端 KV；用户可在聚合体内取消勾选、保存或切换。后续在 GitHub 安装设置中新增授权仓库时，前端会显示实时授权列表，新增仓库需在产品内勾选保存后才可调度。
6. 每个产品用户当前只绑定一个 GitHub App Installation；每次读取列表、保存选择和触发 workflow，服务端重新验证 installation、账户、仓库当前访问范围和用户已保存选择。撤销、失效、未选中或超出安装范围全部 Default Deny。
7. 当前“运行验证”入口只触发仓库默认分支上的 `verify-project.yml`，固定先调用 `controlled-workflow-dispatch-relay.yml`；前端不能指定任意 workflow 或任意 ref。

## 4. 受控 Relay 的跨仓库前置条件

后端不再维护仓库名称白名单。是否可执行由 GitHub App 当前 Installation 授权、产品用户服务端选择、受信 Relay 内容和 workflow active 状态共同决定。

为了防止在其他仓库触发同名恶意 workflow，后端会核对 Relay 文件的 Git blob SHA：

`33d511a8818bdb8526647dd15782bbb7eca8a940`

因此，除 `tianxin1300/openmanus-gateway` 外的目标仓库，还必须在其默认分支包含**完全相同内容**的：

`/.github/workflows/controlled-workflow-dispatch-relay.yml`

并启用 `/.github/workflows/verify-project.yml`。缺文件、停用或内容 SHA 不匹配都会拒绝执行。当前 GitHub App 只有 Contents read-only，不会擅自向其他仓库写入 Relay 文件；需先把受信 Relay 文件复制到该仓库一次。之后切换已授权仓库不需要修改产品代码或重新部署。

Relay 自身使用该仓库 Actions Job 自动生成的短时 `github.token`（仅 Actions write）触发同仓库 `verify-project.yml`。这不是 Cloudflare Worker 中现有的全局 `GITHUB_TOKEN`，也不用于用户身份验证；不需要在每个仓库另配 `DISPATCH_TOKEN` Secret。

## 5. 验收边界

- 已实现：GitHub App OAuth 安装回调、产品用户 state 绑定、用户 Installation 归属验证、Installation Token、动态仓库读取、服务端仓库选择、实时撤销检查、固定 Relay + 内容 SHA 校验、默认分支验证调度 UI。
- 本轮修复：不依赖 `github_app=connected` 回跳参数；聚合体每次页面初始化/刷新都主动调用 `/api/github/app/status`，以服务端结果决定按钮状态并自动展开仓库列表。界面显示服务端明确诊断（已安装/未安装/查询失败、GitHub 账号、Installation 授权仓库数与名称、产品内已选数）。GitHub 安装页用户明确授权的所有仓库均同步为产品端初始选择；旧版单仓库 Installation 记录会在首次状态读取时增量同步后来新授权的仓库，产品内保存过的取消选择不会被后续状态刷新覆盖。产品内取消/保存仍走服务端验证。
- 当前未完成：本轮修改的自动化测试、生产 Worker/Pages 部署、真实回跳状态与仓库列表实机复验、多仓库切换实机验收，以及跨仓库真实 workflow_dispatch 与目标 Run ID/结果回读。
- 在 App 和凭据配置前，不得报告真实多仓库授权、切换、线上调度或 E2E 已通过。
- 当前 Relay dispatch 兼容 GitHub REST API 的 HTTP 200（返回 workflow_run_id）和历史 HTTP 204；目标 workflow 的运行结果必须另行回读确认。



## 6. 平板连接按钮触摸验收

- GitHub 连接入口使用原生 HTML `<button type="button">`，固定 DOM id 为 `om-github-connect`。
- 触摸样式必须包含 `-webkit-user-select: none`、`user-select: none`、`touch-action: manipulation`，iPad 触摸目标最小高度 44px。
- 同一激活处理器绑定 `click` 与非 passive 的 `touchend`；`touchend` 阻止文本长按选择，并抑制随后可能出现的合成 click，避免一次触摸发出两次连接请求。
- 触摸后立即显示“正在连接 GitHub…”并设置 `aria-busy`，失败时显示错误并恢复按钮。
- 自动化源码契约测试：`tests/github-app-touch-target.test.cjs`。
- **物理 iPad 录屏仍须在真实设备上完成**；自动化测试或桌面触摸模拟不能替代真实平板录屏。录屏需显示点击前、触摸按下反馈、点击后状态提示或 GitHub 跳转，并能看清没有蓝色选字控点。


## 7. 2026-12-16 生产部署记录

- 最终代码 SHA：`8e0708a183fb95c7a066648420b8bac6d894ae0b`。
- L1/L2 + Build Run：`49676716655` success。
- Worker deploy Run：`49677012865` success；Worker Version `4b6fea93-7509-4e38-8062-f5d1ae725a3f`（856）；Cloudflare Deployment `66bcff60-9cc6-488e-b7f1-19939a2d71bd`，100% traffic。
- Pages deploy Run：`49677016956` success；Pages Deployment `ee8ce85e-7a2f-4cf6-b997-4b0b899f68e2`，production deploy stage success。
- Relay Runs：Worker `49676990109`；Pages `49677000121`；均 success。
- 仍待用户在 iPad 只刷新页面，核对真实用户态 status 显示和仓库列表。当前会话没有用户的产品登录 Token，不能代替用户读取私有 status JSON；不要把 mock 测试返回冒充用户真实 Installation 记录。


## 8. 已安装 App 的重新授权与一键绑定（2026-12-16）

**不要把 GitHub App 安装状态当作聚合体用户绑定状态。** App 已安装时，重新打开 `/apps/<slug>/installations/new` 可能只进入仓库范围更新页，不一定重新发出 OAuth callback。已有 Installation 的连接入口应走 GitHub App 的 OAuth web application flow：

1. 聚合体登录用户向 Worker 认证 POST `/api/github/app/install`。
2. Worker 写入产品用户绑定的随机 state，并生成单次 launch ticket；响应中的 URL 指向 Worker 自己的 `GET /api/github/app/install?ticket=...`。
3. 浏览器导航到 Worker，Worker 校验并消费 ticket，再 302 到 `https://github.com/login/oauth/authorize`，包含 GitHub App Client ID、登记的 Worker Callback URL 和 state。
4. Worker callback 交换 code，读取 GitHub 用户身份和 `/user/installations`，只选择该 GitHub 用户确实可访问且 app_id 匹配的 Installation；然后验证 Installation 详情、签发短期 Installation Token、读取实时仓库清单，并写入发起流程的聚合体用户 KV。
5. 对已存在的唯一 Installation，这个过程直接完成绑定，无需卸载或重新安装 App。若该 GitHub 用户没有此 App 的 Installation，callback 才继续到 App 安装页并保留 callback URL/state，供首次安装完成后复用同一 callback。

launch ticket 和 OAuth state 分离，避免浏览器跨站导航丢失聚合体 Bearer Token；二者随机生成、短 TTL、单次消费。GitHub user access token 仅用于 callback 身份核验，不持久化。多 Installation 时拒绝猜测。前端仍保留原 Connect 按钮触摸处理，不改 API_BASE、secrets 或 Token。

- 实现文件：`github-app.js`、`worker.js`、`frontend/studio.js`；回归测试：`tests/github-app-installation.test.cjs`。
- 代码 SHA：`5c1daa3064ce299dc9db5cdad361216833f4b373`；全套 1195 tests passed，build success；验证 Run [49679079001](https://github.com/tianxin1300/openmanus-gateway/actions/runs/49679079001)。
- 本次 OAuth 中转与 code-exchange 诊断修复已部署；Worker Version `731c18cc-0404-4d84-9164-1e79dfcd3e04` / Deployment `3409ace8-b4df-408a-9527-d49a068d4fdd` / Run `49681993093`；Pages Deployment `ea9c24c9-12de-4b55-aa99-51bb770ee74d` / Run `49682002227`。待用户用全新 code 实机验收。

GitHub 官方流程依据：GitHub App 可使用 OAuth web application flow 取得用户 access token；授权 URL 使用 `/login/oauth/authorize`，回调返回 code/state，之后通过 `/user/installations` 确认该用户可访问的 App Installation。参见 <https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app>。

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

## 6. Installation Token 格式兼容（2026-12-16）

- GitHub 新签发的 Installation Token 使用 ghs_ 前缀的 stateless JWT 格式，约 520 字符；旧格式仍可能在兼容场景中出现。两者都只作为不透明 Bearer 凭据使用。
- 当前 github-app.js 的 installationToken() 只读取 created.data.token 并转成字符串；githubRequest() 将完整字符串放入 Authorization: Bearer ...。没有长度限制、Installation Token 正则校验、JWT 分段解析或内容解码。
- Installation Token 不写入 KV、数据库、浏览器存储或配置字段；只在请求链路中使用。KV 的 Installation 记录仅保存产品用户、Installation/账号 ID、仓库 ID 和选择快照，不保存任何 access token。OAuth user access token 也仅用于回调身份验证，不持久化。
- 仓库没有 Installation Token 的定长数据库列或自定义 Authorization 头长度限制；本实现直接使用标准 Fetch Authorization header。回归测试使用 520 字符、包含两个点的 ghs_ fixture 验证请求头完整透传，并断言 KV 不含该 Token。
- 本实现不需要添加 token 正则；避免引入不必要的格式依赖。若未来确有外部边界必须做格式识别，应使用 GitHub 更新后的匹配规则并保持不透明处理，不得解析 JWT 内容。
- 临时 X-GitHub-Stateless-S2S-Token 头已于 GitHub 公告的 2026-11-30 弃用日期之后，不再使用；生产请求不发送该头。当前验证以 GitHub 默认签发格式为准。
- 刷新状态是独立的前端责任：frontend/studio.js 在 mountGitHubApp() 初始化时调用 ghAppResumeAfterInstall()，后者每次主动执行 GET /api/github/app/status，不依赖 github_app=connected query marker。对应静态回归测试确保该启动调用不被移除。

## 7. MCP 只读任务状态工具（2026-12-19，源码待合并与独立部署）

- **工具：** 现有 `my-github-mcp` 增加 `get_task_status(task_id)`，只读查询 Gateway 持久化的 Runner 状态和日志投递证据。工具固定作用域为 `tianxin1300/openmanus-gateway`；任务 owner 由 Gateway 从现有服务端 `AGENT_USER` 配置派生，不接受调用者传入 owner/repo 来扩大权限。
- **服务认证：** 复用 Gateway 与 `my-github-mcp` 已有的 `MCP_DISPATCH_TOKEN`，对 Gateway 的 `POST /api/internal/mcp/task-status` 请求使用 HMAC 签名。签名上下文包含 `iss=my-github-mcp`、独立 audience、`scope=task.status.read`、HTTP method/path、短时效 `iat/exp`、nonce、固定 repo 和 task_id。Gateway 验证 Bearer、签名、有效期、scope 与 repo，并从既有 `AGENT_USER` 服务端配置派生 owner；不接受调用者自报 owner，也不接受浏览器 Cookie 或用户会话。
- **数据授权：** Gateway 按 task_id 读取 repo-task 索引、owner-task 索引、不可变 Runner request 索引和 Durable Object 状态；逐项校验由 `AGENT_USER` 派生的 owner、repo、task_id、request_id、workflow、ref 与 target_request_id。索引不匹配或任务不属于该服务 owner 时按未找到处理；若 `AGENT_USER` 未配置则 fail closed。
- **返回字段：** 分开返回整体 `status/conclusion` 与 Target Run `target_status/target_conclusion`；分别返回 Gateway `log_sequence/gateway_received_count` 和上传器 `uploader_confirmed_count/last_success_sequence`，并返回 stream_complete 接收标记、Run URL、SHA、测试/投递结论及脱敏的最后接收记录元数据。不返回原始日志行、Token 或凭据。
- **写权限边界：** `dispatch_workflow`、`get_file`、`update_file` 保持原有 Gateway 签名上下文门禁；仅新增只读状态工具可使用此服务身份路径。不得把只读身份扩展为文件写入、工作流 dispatch、合并或部署权限。
- **凭据与部署：** 不新增 PAT、不输出或记录现有 secret 值。此 PR 只提交 Gateway 与 MCP Worker 源码及测试；`my-github-mcp` 生产 Worker 不在本次 CI 中部署，合并后仍需单独授权部署并验证工具发现/调用。
