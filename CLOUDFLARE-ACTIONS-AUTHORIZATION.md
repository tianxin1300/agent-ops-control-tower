# Cloudflare Actions 授权与凭据登记

> 本文件是聚合体仓库中 Cloudflare GitHub Actions 授权的权威说明。它登记授权事实、Secret 名称和调用边界；**不保存、不请求、不展示任何 Token 明文**。
>
> **连接器边界：** ChatGPT 远程 GitHub 仓库操作使用当前会话的 GitHub Connector（mcp__GitHub__...）；仓库内 Worker/MCP endpoint 属于产品运行时的另一执行面，不能替代 GitHub Connector。受控 Relay 使用的 DISPATCH_TOKEN 与本文件登记的 Cloudflare API Token 是不同凭据，权限与用途不得混淆。Connector 与 PR #77 的调度细节见 [GITHUB-CONNECTOR-OPERATING-CONTRACT.md](./GITHUB-CONNECTOR-OPERATING-CONTRACT.md)。

## 授权状态

- 仓库：`tianxin1300/openmanus-gateway`
- 用户已明确确认：GitHub Actions 已获授权使用 Cloudflare API Token 与 Account ID Secrets，Cloudflare 构建权限已授权。
- 凭据位置：GitHub 仓库 → Settings → Secrets and variables → Actions。
- 当前仓库代码引用以下 Secret 名称：
  - `CLOUDFLARE_API_TOKEN`
  - `CLOUDFLARE_ACCOUNT_ID`
- GitHub Actions 在需要的步骤中通过 `secrets.*` 注入；Connector / GPT 对话无需也不应读取 Secret 明文。
- GitHub Secrets 的值不可通过普通仓库内容读取接口回显；不能因无法读取明文而推断 Secret 不存在。只有真实 workflow 日志明确报缺失、鉴权失败或权限不足时，才将对应项判为运行阻塞。

## Token 权限范围的证据边界

- 仓库文档和 workflow 可以证明 Secret 名称、注入位置、调用的 Cloudflare API / Wrangler 操作，以及用户确认的“已授权”状态。
- **当前可读取的仓库资料没有记录该 API Token 在 Cloudflare 控制台中勾选的逐项权限名称、Account/Zone 资源范围或 Token 到期时间。** 不得凭 workflow 使用场景猜测并把某组权限写成已核实事实。
- 如未来确需核实逐项 scope，应以 Cloudflare 控制台中的 Token 配置或真实 API 403 / 权限错误为证据；不要求用户在聊天中粘贴 Token 明文。若只是正常执行现有 workflow，不得因 scope 未被 Markdown 逐项列出而重复向用户索取凭据。

## 已核对的工作流使用点

| Workflow | Cloudflare 操作 | Secret 注入 / 边界 |
|---|---|---|
| `.github/workflows/deploy-project.yml` | Wrangler Pages deploy，Pages project `zhineng`，目标固定为 `main` | Token + Account ID；生产 Pages 操作，必须遵守独立生产授权边界 |
| `.github/workflows/deploy-branch-preview.yml` | 临时分支 Pages Preview，curl HTTP 200 + Playwright readiness | Token + Account ID；隔离 Preview，不等于生产部署 |
| `.github/workflows/workbench-cloudflare-e2e.yml` | 隔离 Worker / KV / Durable Object E2E 与清理 | Token + Account ID；仅隔离测试资源，清理步骤必须执行 |
| `.github/workflows/code-auto-debug-cloudflare-e2e.yml` | 自动调试流程的隔离 Cloudflare E2E | Token + Account ID；与模型 Secret 分开管理 |
| `.github/workflows/verify-cloudflare-build-incident.yml` | Cloudflare Build 元数据与日志只读查询（GET only） | Token + Account ID；只读诊断，不代表部署权限 |

Worker `openmanus-gateway` 的生产部署不再由 GitHub Actions workflow 执行。唯一自动部署入口是 Cloudflare Workers Builds Git integration：仓库 `tianxin1300/openmanus-gateway`、生产分支 `main`、`auto_build_enabled=true`、branch include `main`、path include `*`、无 path excludes。GitHub Actions 中旧的 `deploy-worker.yml` 手动部署 workflow 已退役，受控 Relay 不再允许 dispatch 它。该边界避免 Workers Builds 与 Wrangler Actions 双重部署竞争。

以上是本次仓库代码核对到的引用点，不代表每个 workflow 在当前开关状态下都可执行；仍须逐项检查 workflow 条件、全局变量和实际 Run。

## 权限与安全边界

- Cloudflare API Token 必须使用完成相应工作流所需的最小权限；不得将它与 Cloudflare Global API Key 混为一谈。
- Account ID 是标识信息，不是 Token；两者分别通过对应 Secret 注入。
- Token 不得出现在源码、配置文件、Markdown、Issue、PR 评论、命令行参数、Actions Summary、artifact、测试快照或日志中。
- 禁止输出完整环境变量、Authorization Header、请求头或 Wrangler 配置对象。
- 临时测试 Token 必须在输出前注册 GitHub Actions mask，并经 secret-canary 扫描；清理步骤必须在失败路径执行。
- 不得在聊天中索取或粘贴 Token 明文。若需轮换，应由仓库所有者在 GitHub Secrets 中更新，不在仓库提交变更值。

## 执行规则

1. 开始 Cloudflare 相关任务前，GPT 必须先读取本文件和 `GPT-START-HERE.md`。
2. 先核对目标 workflow 的当前版本、触发条件、全局安装冻结变量和所需 Secret 引用。
3. 运行前明确区分 Pages Preview、隔离 Worker E2E、只读 Cloudflare Build 诊断和生产 Pages 部署。Worker 生产部署只由 Cloudflare Workers Builds 对 main push 自动执行；不得通过手动 workflow_dispatch 或第二条 Wrangler Actions 路径部署。
4. 失败时读取完整 Job / Step 日志，按 Secret 缺失、Token 权限不足、账户 / 资源错误、workflow 条件跳过、代码错误分别归因；不得仅凭旧记忆要求用户重新提供凭据。
5. 任何权限或 Secret 名称变更，都必须同步更新本文件并通过 PR 记录；绝不提交 Secret 值。

## 核验基线

本文件依据仓库现有文档中的授权声明，以及上述 workflow 对 `secrets.CLOUDFLARE_API_TOKEN` / `secrets.CLOUDFLARE_ACCOUNT_ID` 的实际引用建立。逐项 Token scope 目前没有可核验的仓库证据，因此明确留空，不猜测、不虚构。


---
