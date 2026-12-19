# Agent Ops Control Tower 仓库交接与执行账本（HANDOFF）

> **强制仓库分工与禁令（最高优先级，严禁混淆）**
> - **应用代码主仓库（唯一真相源）**：`https://github.com/tianxin1300/agent-ops-control-tower`（分支：`main`）
> - **试跑目标仓库（仅限沙箱验收）**：`https://github.com/tianxin1300/openmanus-v2`
> - **硬性禁令**：之后**严禁再向 `tianxin1300/openmanus-v2` 提交任何应用代码**。应用代码同步统一走 AI Studio 内置 GitHub sync，不维护自建推送路由、不配 `APP_GITHUB_TOKEN`。
> - **更新规则**：后续所有应用开发、构建、部署、修复、PR 与验收状态必须同步更新到本文件。

## 1. 当前架构与切片状态

- **目标形态**：**Cloudflare Pages + Workers 自动部署**（不买 VPS）；`/slice` 控制面运行在 `worker.js`（`src/worker-slice.js`，零 `node:*` 依赖，状态存 `env.KV`），验证执行器切换为 **GitHub Actions 远程执行器**（`docs/templates/slice-verify.yml`）。本地 Node `server.js` 保留作开发回归。
- **已实现（Slice 1 单条垂直闭环）**：
  - 入口工作台：`/slice`（保留原 `/` 兼容，并在首页顶栏、登录弹窗及主区卡片增加「试跑台」入口，手机端优先展示日志、Git 提交与 Diff）。
  - 链路状态机：`RECEIVED -> CONTEXT_BOUND -> PLANNED -> EDITING -> VERIFYING -> AWAITING_APPROVAL -> APPROVED | REJECTED | FAILED | CANCELLED | TIMED_OUT`。
  - 隔离执行：每轮运行克隆本地基线仓库到 `.slice-runtime/runs/<run_id>/workdir` 的独立分支，执行真实 Gemini 文件编辑与 `LocalNodeExecutor`（`child_process.spawn`, `shell: false`, 限时与可取消），通过 SSE 实时推送日志与状态，严格停在 `AWAITING_APPROVAL` 等待人工指纹校验批准。
  - 审计与安全：`src/core/audit.js`（追加写 JSONL，自动脱敏凭据）、`src/core/policy.js`（路径越界/敏感文件/命令白名单守卫）、`src/core/github-pr.js`（仅推送 `code/*` 到试跑目标仓库并核对 SHA，绝不自动合并）。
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

## 2. 服务端环境变量名称（按仓库职责严格拆分，仅列名称）

| 变量名 | 所属仓库 / 用途 | 是否必填 |
| --- | --- | --- |
| `GEMINI_API_KEY` | 服务端调用真实 Gemini 模型（缺失时严格 `AI_KEY_MISSING`，无 Mock 回退） | 必填 |
| `SLICE_GITHUB_REPO` | 试跑目标仓库（固定为 `tianxin1300/openmanus-v2`，仅用于 `code/*` PR 试跑） | 试跑 PR 必填 |
| `SLICE_GITHUB_TOKEN` | 仅对试跑目标仓库 `openmanus-v2` 具备 Contents / Pull requests 读写权限的令牌 | 试跑 PR 必填 |
| `SLICE_GITHUB_BASE_BRANCH` | 试跑目标仓库基线分支（默认 `main`） | 可选 |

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
| 试跑仓库 PR SHA 核对（`openmanus-v2`） | DONE | PR `#1`：`https://github.com/tianxin1300/openmanus-v2/pull/1` · 分支 `code/task_2722f01081454b07` · `pr_head_sha === local_commit_sha === 6eb32624ae27f268a035f0f6a1469ce6d33ae378` · `sha_match=true` · `merged=false` | 审计扫描 `CLEAN`，符合试跑目标仓库职责 |
| 历史误提交留痕（`openmanus-v2`） | CORRECTED（禁再写入） | `openmanus-v2@main` 曾误收一次应用代码导入 `a8a2eb56445b808a4f657745f65af6c81822fa06` | **已更正分工并硬拦截，严禁再往 v2 推应用代码**；不擅自强推清理 |
| 生产构建与独立启动验证（`dist/` + `Dockerfile`） | DONE（历史本地验证） | `npm run build` 产出 `dist/`（46 文件 / `3.25 MB`）；本地 Node 启动 `339ms` | 部署目标已改为 Cloudflare Pages/Workers，详见 `docs/DEPLOYMENT.md` |
| `/slice` 改造为 Cloudflare Worker 可运行 | DONE（Worker 已上线，待 Pages 连接） | `https://agent-ops-control-tower.tianxinyuan881.workers.dev/api/slice/status` 返回 `200`（`ai_configured=true`、`kv_configured=true`、`github.configured=true`）；`frontend/deploy-config.js` 已指向该 Worker，`wrangler.toml` 已改名 `agent-ops-control-tower` 并移除旧生产 KV ID | 需将 Pages 部署与本次提交同步，确保前端命中新 `deploy-config.js` |
| `slice-verify.yml` 写入 `openmanus-v2` 并触发实测 | DONE（已触发运行） | 已写入 `.github/workflows/slice-verify.yml`（commit `57f4605b8008f37461fc8f1c5d3d4acf39a05880`），`workflow_dispatch` 返回 `204`，Actions Run `#50504620508` 已成功启动执行（`in_progress`） | 证明 `SLICE_GITHUB_TOKEN` 权限与远程执行触发链路已打通 |
| 应用代码提交到 `agent-ops-control-tower` | DONE（已推送） | `tianxin1300/agent-ops-control-tower@main`（`f55cdc3e935062a847916da10366ff2c85765c90` · `deploy-config.js` 指向新 Worker、`wrangler.toml` 独立命名空间与 `1482/1482` 测试通过） | 严禁往 `openmanus-v2` 推送应用代码 |
| 统一 `SLICE_GEMINI_MODEL` 读取与默认模型 | DONE（已推送） | `tianxin1300/agent-ops-control-tower@main`（`8b311f01001f8b54d8f3621f85d21af7d310bd28` · 默认 `gemini-3.5-flash-lite`） | 状态与调用统一解析 |
| `task_2c1877aaf70f46a5` 排查、无测试/`DOCS_ONLY` 策略、失败不显待审批与 13 Pro Max 适配 | DONE（已推送） | `8475aa0ec758bdfcc191dc1ac672c2d6e359bdbb` · Actions `#50509374585` `Run allowlisted verification` 因 `v2` 误导历史全量 `npm test` 失败；已将 `slice-verify.yml` 升级为 `DOCS_ONLY`/定向 `test/`/无代码测试显式处理，失败态严禁展示待审批，`/slice` 已适配 iPhone 13 Pro Max | 应用代码仅推 `agent-ops-control-tower`；`openmanus-v2` 仅更新 `.github/workflows/slice-verify.yml` |
| KV 写入额度优化（轮询零写入 + 登录减写） | DONE（本轮） | 状态未变轮询 **0 次 KV 写**（事件内嵌 `slice:run:*`、`actions_run_id` 仅首次落盘 +1、只读接口 0 写、登录无失败记录不删 `rl:*`）；每轮运行至待审批/失败仅 **6–7 次 KV 写**（开 PR +2、批准 +4），轮询间隔改为 5s | `wrangler.toml` 不共用生产 KV；单测 `WORKER-SLICE-09` 覆盖 |

## 4. 关键运行入口与测试命令

- **生产构建 / 启动**：`npm run build` → `npm run start:prod`（产物位于 `dist/`，含 `build-manifest.json`）
- **启动本地开发服务**：`node server.js`（默认端口 `3000`）
- **试跑工作台页面**：`/slice`（兼容 `/slice/`、`/slice/index.html`、`/slice.html`）
- **核心接口**：
  - `GET /api/slice/status` — 返回执行器、AI 与试跑仓库（`github`）状态（不含凭据）
  - `GET /api/slice/runs` / `POST /api/slice/runs` — 运行列表 / 发起新任务
  - `GET /api/slice/runs/:id/events` — 实时 SSE 事件流（终态自动发 `event: done` 并关闭）
  - `POST /api/slice/runs/:id/approve` / `reject` / `cancel` — 人工审批门禁（校验操作指纹与基线防漂移）
  - `POST /api/slice/runs/:id/github-pr` — 仅向试跑目标仓库（`SLICE_GITHUB_REPO` = `openmanus-v2`）推送 `code/*` 分支开 PR 并核对 SHA（不合并）
- **回归测试命令**：
  `node --test tests/slice1-local-pipeline.test.cjs tests/local-runtime.test.cjs tests/server-static-cache.test.cjs tests/frontend-polling.test.cjs tests/homepage-devbench.test.cjs tests/workspace-agent-registry-ui.test.cjs tests/workbench-empty-state.test.cjs`

## 5. 下一步规划（按优先级）

1. 通过 AI Studio 内置 GitHub sync 面板将应用代码同步到 `tianxin1300/agent-ops-control-tower`（`main`）。
2. `tianxin1300/openmanus-v2` 仅保留作试跑目标仓库（历史误提交 `a8a2eb56445b808a4f657745f65af6c81822fa06` 由仓库所有者按需处理）。
3. 选择生产宿主（当前推荐 VPS + Docker，见 `docs/DEPLOYMENT.md`），前置反代鉴权与持久化挂载 `.slice-runtime/`、`.slice-workspace/`。
4. 按 P0 → P1 → P2 → P3 顺序在 `agent-ops-control-tower` 推进真实实现，每步独立开分支走 PR 验收，严禁跳过验证与审批门禁。
