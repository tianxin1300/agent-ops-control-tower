# OpenManus v2 仓库交接与执行账本（HANDOFF）

> **单一真相源（Source of Truth）**：`https://github.com/tianxin1300/openmanus-v2`（默认分支：`main`）
> **更新规则**：后续所有开发、修复、验收、PR 与部署均以本仓库为准；每完成一步，必须同步更新本文件中的状态、精确 Commit SHA、测试证据、PR 链接、阻塞项与下一步。

## 1. 当前架构与切片状态

- **目标形态**：Node.js 22 本地优先（Local-First）+ 可替换执行器抽象（`ExecutorAdapter` / `LocalNodeExecutor`）。
- **已实现（Slice 1 单条垂直闭环）**：
  - 入口工作台：`/slice`（保留原 `/` 兼容，并在首页顶栏、登录弹窗及主区卡片增加「试跑台」入口，手机端优先展示日志、Git 提交与 Diff）。
  - 链路状态机：`RECEIVED -> CONTEXT_BOUND -> PLANNED -> EDITING -> VERIFYING -> AWAITING_APPROVAL -> APPROVED | REJECTED | FAILED | CANCELLED | TIMED_OUT`。
  - 隔离执行：每轮运行克隆本地基线仓库到 `.slice-runtime/runs/<run_id>/workdir` 的独立分支，执行真实 Gemini 文件编辑与 `LocalNodeExecutor`（`child_process.spawn`, `shell: false`, 限时与可取消），通过 SSE 实时推送日志与状态，严格停在 `AWAITING_APPROVAL` 等待人工指纹校验批准。
  - 审计与安全：`src/core/audit.js`（追加写 JSONL，自动脱敏凭据）、`src/core/policy.js`（路径越界/敏感文件/命令白名单守卫）、`src/core/github-pr.js`（服务端环境变量注入 `git push` 凭据，禁止明文进入前端/命令行/`.git/config`/日志，PR 后二次拉取核对 `pr.head.sha === local_commit_sha`，绝不自动合并）。
- **仅保留接口、尚未实现（调用返回 `501 NOT_IMPLEMENTED`）**：
  - P0：`IdentityProvider`
  - P1：`TeamOrchestrator`
  - P2：`ProviderAccountRegistry`、`ModelGateway`、远程/容器 `ExecutorAdapter`
  - P3：`ToolRegistry`
  - P4：`WorkflowScheduler`
  - P5：`PolicyEngine`（集中式）
  - P6：`MemoryStore`、`ObservabilityQuery`
  - P7：`AgentPackageRegistry`
  - Commercial：`BillingAdapter`

## 2. 服务端环境变量名称（仅列名称，严禁写入明文）

| 变量名 | 用途 | 是否必填 |
| --- | --- | --- |
| `GEMINI_API_KEY` | 服务端调用真实 Gemini 模型生成文件修改（缺失时严格 `AI_KEY_MISSING`，无 Mock 回退） | 必填 |
| `SLICE_GITHUB_TOKEN` | 仅对目标仓库具备 Contents / Pull requests 读写权限的令牌 | 推送/开 PR/同步时必填 |
| `SLICE_GITHUB_REPO` | 目标 GitHub 仓库（格式 `owner/repo`，当前为 `tianxin1300/openmanus-v2`） | 推送/开 PR/同步时必填 |
| `SLICE_GITHUB_BASE_BRANCH` | 基线分支（默认 `main`） | 可选 |

更多历史兼容变量占位符见 `.env.example`（全部为空值）。

## 3. 已完成与已验收步骤记录

| 阶段 | 状态 | 关键标识 / 证据 | 备注 |
| --- | --- | --- | --- |
| GitHub 导入迁移与本地 Node 启动 | DONE | `server.js` 运行于 `0.0.0.0:3000`；`/healthz`、`/`、`/api/models`、`/v1/models` 均 `200` | 原有 Worker/Pages 逻辑完整保留 |
| Slice 1 核心链路与接口契约 | DONE | `src/contracts/*`、`src/core/*`、`src/slice-routes.js`、`frontend/slice*` | 未实现 P 层统一 `501 NOT_IMPLEMENTED` |
| 缺失 Key 严格失败关闭验证 | DONE | `run_c21e532bb7ec4b42` → `FAILED (AI_KEY_MISSING)` | 证明无 Mock 回退 |
| 真实 AI 试跑 #1（`math.js` 扩展） | DONE | `run_978fe68478154a81` / `task_f5fffb9038244f45` · `google-gemini/gemini-helium` · `node --test` `exit=0 (183ms)` · `fp_9345925d98819134246ef52a79769d7a` | 已优化提示词避免单行压缩，停在 `AWAITING_APPROVAL` |
| 真实 AI 验收 #2（`docs/acceptance/task-sha-live-trial.md`） | DONE | `run_95dcf48a46084a14` / `task_2722f01081454b07` · base `29499009a05a42da85202710d53f927130bda7c0` · commit `6eb32624ae27f268a035f0f6a1469ce6d33ae378` · `node --test` `exit=0 (208ms)` | 真实 `task_id` 已写入文件，原 `.slice-workspace` 未改 |
| 预览首页与手机端 `/slice` 修复 | DONE | 首页新增「试跑台」顶栏/卡片/登录弹窗入口，消除 `⚠️ 服务暂未配置` 误导提示；`/slice` 手机端日志与 Git/Diff 置顶并加快捷跳转条 | 24/24 测试、构建与 Lint 通过 |
| 真实 GitHub 空仓库推送与 PR SHA 核对 | DONE | PR `#1`：`https://github.com/tianxin1300/openmanus-v2/pull/1` · 分支 `code/task_2722f01081454b07` · `pr_head_sha === local_commit_sha === 6eb32624ae27f268a035f0f6a1469ce6d33ae378` · `sha_match=true` · `merged=false` | 审计扫描 `CLEAN`，零凭据泄漏 |
| 完整应用代码提交到 `openmanus-v2 main` | DONE（不含 `.github/workflows/`） | 基于 `29499009a05a42da85202710d53f927130bda7c0` 快进提交（不强推，保留 PR `#1` 历史）；因当前 `SLICE_GITHUB_TOKEN` 无 `workflow` scope，旧 `.github/workflows/*.yml` 暂未推送 | 精确 `main` HEAD SHA 以远端最新提交为准 |

## 4. 关键运行入口与测试命令

- **启动本地服务**：`node server.js`（默认端口 `3000`）
- **试跑工作台页面**：`/slice`（兼容 `/slice/`、`/slice/index.html`、`/slice.html`）
- **核心接口**：
  - `GET /api/slice/status` — 执行器、AI 与 GitHub 配置就绪状态（不含任何凭据）
  - `GET /api/slice/runs` / `POST /api/slice/runs` — 运行列表 / 发起新任务
  - `GET /api/slice/runs/:id/events` — 实时 SSE 事件流（终态自动发 `event: done` 并关闭）
  - `POST /api/slice/runs/:id/approve` / `reject` / `cancel` — 人工审批门禁（校验操作指纹与基线防漂移）
  - `POST /api/slice/runs/:id/github-pr` — 推送 `code/*` 分支开 PR 并核对 SHA（不合并）
  - `POST /api/slice/github/sync-main` — 显式确认后将当前完整应用代码快进同步到目标仓库 `main`（默认跳过 `.github/workflows/`，仅在令牌含 `workflow` scope 时传 `include_workflows: true`）
- **回归测试命令**：
  `node --test tests/slice1-local-pipeline.test.cjs tests/local-runtime.test.cjs tests/server-static-cache.test.cjs tests/frontend-polling.test.cjs tests/homepage-devbench.test.cjs tests/workspace-agent-registry-ui.test.cjs tests/workbench-empty-state.test.cjs`

## 5. 下一步规划（按优先级）

1. 在 `tianxin1300/openmanus-v2` 核对完整应用代码已落地 `main`，决定 PR `#1` 的审阅/处理方式。
2. 如需把 `.github/workflows/*.yml` 一并同步到 `openmanus-v2`，请在令牌上补充 `workflow` 权限后再执行同步（或按需重建精简 CI）。
3. 按 P0 → P1 → P2 → P3 顺序逐步把 `src/contracts/interfaces.js` 中的预留接口替换为真实实现，每完成一项独立开 `code/*` 分支走 PR 验收，严禁跳过验证与审批门禁。
