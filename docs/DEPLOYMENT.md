# Agent Ops Control Tower — Cloudflare Pages / Workers 部署与改造清单

> **部署目标已切换为 Cloudflare Pages + Workers 自动部署（不买 VPS）。**
> - 应用代码主仓库：`tianxin1300/agent-ops-control-tower`（经 AI Studio 内置 GitHub sync 同步）
> - 试跑目标仓库：`tianxin1300/openmanus-v2`（仅用于 `code/*` PR 与远程 Actions 验证）
> - 本地 `server.js` 与 `Dockerfile` 仅保留作本地开发/回归用途，不再作为生产宿主推荐。

## 1. `/slice` 改造清单（已完成代码落地）

| 原模块（Node 本地依赖） | Cloudflare Worker 改造（零 `node:*` / 零 `process.env`） | 状态 |
| --- | --- | --- |
| `src/slice-routes.js` + 本地 `fs` 状态/审计 | 新增 `src/worker-slice.js`，挂载进 `worker.js`（`/api/slice*`）；运行态、事件、审计、基线工作区全部存 `env.KV` | 已实现 + 单测通过 |
| `src/core/ai-editor.js` (`@google/genai`) | Worker 端直接用 `fetch` 调 Gemini REST API（`generativelanguage.googleapis.com`），缺失 `GEMINI_API_KEY` 时严格 `503 AI_KEY_MISSING`（无 Mock） | 已实现 + 单测通过 |
| `src/core/executor.js` (`child_process.spawn node --test`) | 切换为 **GitHub Actions 远程执行器**（`github-actions-remote`）：Git Data API 创建 `code/<task_id>` 提交 → `workflow_dispatch` 触发 `slice-verify.yml` → 轮询 `/actions/runs` 与 `/jobs` | 已实现 + 模板已备（`docs/templates/slice-verify.yml`） |
| `src/core/git.js` + `src/core/github-pr.js` (`git` CLI) | 改为纯 GitHub REST Git Data API（blobs/trees/commits/refs）+ `POST /pulls` 开 PR 并校验 `pr_head_sha === commit_sha`（绝不合并） | 已实现 + 单测通过 |
| `node:crypto` / `node:path` | 改用 Web Standard `crypto.randomUUID()`、`crypto.subtle.digest('SHA-256')` 与纯 JS POSIX 路径守卫 | 已实现 + 单测通过 |
| SSE 长连接（进程内存 EventEmitter） | Worker 返回 `transport: "polling"`，`frontend/slice/app.js` 自动改用增量轮询 `GET /api/slice/runs/:id/events?after=<seq>&mode=poll`（兼容本地 Node SSE） | 已实现 |
| 前端 `/slice` 同源请求 | `frontend/slice.html` 引入 `/deploy-config.js`，`app.js` 读取 `window.DEPLOY_CONFIG.API_BASE` 跨域直连 Worker | 已实现 |
| 可选访问保护 | 新增 `env.SLICE_ACCESS_TOKEN` Bearer 校验（常时比对，配置后未带令牌返回 `401`）+ `env.SLICE_ALLOWED_ORIGINS` CORS 白名单 | 已实现 + 单测通过 |

## 2. Cloudflare Worker 环境变量 / Secrets（仅列名称）

| 名称 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Secret | 必填 | 服务端调用 Gemini REST API |
| `SLICE_GITHUB_TOKEN` | Secret | 远程验证必填 | 仅授试跑仓 `tianxin1300/openmanus-v2` Contents / Pull requests / Actions 读写权限 |
| `SLICE_GITHUB_REPO` | Var/Secret | 远程验证必填 | 试跑目标仓库（如 `tianxin1300/openmanus-v2`） |
| `SLICE_GITHUB_BASE_BRANCH` | Var | 可选 | 默认 `main` |
| `SLICE_VERIFY_WORKFLOW` | Var | 可选 | 默认 `slice-verify.yml` |
| `SLICE_GEMINI_MODEL` | Var | 可选 | 默认 `gemini-3.5-flash-lite` |
| `SLICE_ACCESS_TOKEN` | Secret | **公网部署强烈建议** | 保护 `/api/slice/*` 全部读写接口（当前无 P0 用户登录） |
| `SLICE_ALLOWED_ORIGINS` | Var | 可选 | 逗号分隔的允许前端来源（默认放行 `*.pages.dev`、`*.run.app`、`localhost`） |

> 绑定要求：`wrangler.toml` 已移除旧生产 KV ID，仅保留独立 `binding = "KV"`，请在 Cloudflare Dashboard 为 `agent-ops-control-tower` 绑定专属 KV 命名空间（严禁与 `openmanus-gateway` 共用）。

## 3. 目前跑不通 / 必须人工补齐的部分（如实列出）

1. **Worker 内不能直接跑 `node --test` / `git`**：Cloudflare V8 Isolate 无子进程、无 `git`、无本地盘；必须走 GitHub Actions 远程执行器。
2. **试跑仓库缺少远程验证 workflow 文件**：`tianxin1300/openmanus-v2` 默认分支上已同步 `.github/workflows/slice-verify.yml`。
3. **Cloudflare Secrets 与自动部署需在控制台完成**：
   - AI Studio 的 Secrets **不会**自动同步到 Cloudflare Workers，需在 Cloudflare Dashboard 或 `wrangler secret put` 单独写入 `GEMINI_API_KEY`、`SLICE_GITHUB_TOKEN`、`SLICE_GITHUB_REPO`（及建议的 `SLICE_ACCESS_TOKEN`）。
   - Cloudflare Pages（`frontend/`）与 Workers（根 `worker.js`）需在 Cloudflare Dashboard 连接 `tianxin1300/agent-ops-control-tower` 开启 Git 自动部署（仓库现有 `.github/workflows/deploy-project.yml` 只部署 Pages，不包含 `wrangler deploy` 部署 Worker）。
4. **现有 `KV` 最终一致性与免费写入额度**：Cloudflare KV 免费档每日账户级合计约 1,000 次写入；当前已将事件内嵌进 `slice:run:*`、状态未变化轮询改为 **0 次写入**、只读接口 0 次写入、登录成功无失败记录时不删 `rl:*`（正常登录 1 次写入），每轮运行至 `AWAITING_APPROVAL`/`FAILED` 仅需 **6–7 次 KV 写入**（开 PR +2、批准 +4），轮询间隔调整为 5 秒。后续高并发建议迁入仓库已声明的 `CODE_RUNNER` Durable Object。
5. **实时流延迟**：从 Node 本地毫秒级 SSE 改为 5 秒间隔轮询 + GitHub Actions 启动排队（通常 15–90 秒/次），且无法在 Worker 单次请求里实时逐行回传 runner stdout，只能在任务结束后拉取 job/step 摘要。
6. **无 P0 登录认证**：公网 Worker 若不配 `SLICE_ACCESS_TOKEN`（或前置 Cloudflare Access），任何人拿到 URL 都可触发任务消耗额度和写试跑分支。

## 4. Cloudflare 自动部署接入步骤

1. 用 AI Studio 内置 GitHub sync 将本仓库最新代码同步到 `tianxin1300/agent-ops-control-tower@main`。
2. 在 **Cloudflare Dashboard → Workers & Pages**：
   - **Pages（`zhineng`）**：连接 `agent-ops-control-tower`，Build output directory 填 `frontend`。
   - **Worker（`agent-ops-control-tower`）**：连接 `agent-ops-control-tower`，使用根目录 `wrangler.toml`（已改名 `agent-ops-control-tower` 并移除旧生产 KV ID，使用独立 `KV` 命名空间）。
3. 将 `docs/templates/slice-verify.yml` 提交到试跑目标仓 `tianxin1300/openmanus-v2` 的 `.github/workflows/slice-verify.yml`（已完成）。
4. 验证：`GET https://agent-ops-control-tower.tianxinyuan881.workers.dev/api/slice/status` 返回 `runtime: "cloudflare-worker"`、`kv_configured: true`、`ai_configured: true`、`github.configured: true`。
