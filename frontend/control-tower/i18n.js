(function (global) {
  "use strict";

  var STORAGE_KEY = "om_control_tower_lang";
  var DEFAULT_LANG = "zh-CN";
  var SUPPORTED = ["zh-CN", "en-US"];

  var MESSAGES = {
    "zh-CN": {
      appTitle: "AI 智能体工作台 · Agent Workbench & Control Tower",
      appShort: "AI 智能工作台",
      appSubtitle: "多智能体协同工作台与运维控制塔",
      skipToMain: "跳到主内容",

      // Language & Mode
      langLabel: "界面语言",
      langZh: "简体中文",
      langEn: "English",
      modeLabel: "工作模式",
      modeSimple: "普通模式",
      modeAdvanced: "专业模式",
      modeSimpleHint: "简洁工作台视图，隐藏底层配置参数",
      modeAdvancedHint: "展开右侧配置检查器与诊断视图（不改变实际执行权限）",
      inspectorToggleOpen: "配置检查器",
      inspectorToggleClose: "收起检查器",
      menuOpen: "打开导航菜单",
      menuClose: "关闭导航菜单",

      // Product Hierarchy Navigation (5 views + contextual Inspector Panel)
      navGroupPrimary: "工作区导航",
      navWorkbench: "AI 工作台",
      navAssistants: "智能助手管理",
      navTasks: "任务中心",
      navCapabilities: "能力中心",
      navControlTower: "运维控制塔",

      // Honest Data Classification
      sourceBadgeDemo: "演示数据",
      sourceBadgeLive: "已连接实时网关",
      sourceBadgeOffline: "未连接实时后端",
      sourceNoteDemo: "独立前端原型（演示数据 · 未连接实时网关）",
      sourceNoteLive: "已验证网关 /healthz（未接入模块仍标注为演示）",
      sourceBannerDemo: "当前运行在独立前端演示模式：所有助手、任务、连接与审批记录均为演示数据，尚未连接 openmanus-gateway 实时后端。",
      sourceBannerLive: "已验证网关健康状态：当前显示已连接端点的实时摘要，未接入模块仍明确标注。",
      sourceLearnMore: "接入边界说明",

      // 1. AI Workbench (Primary Default Experience — Calm Bolt.new style Launchpad)
      wbTitle: "AI 工作台",
      wbSubtitle: "描述您的业务目标，选择或自动匹配合适的数字助手立即开始。",
      wbGoalLabel: "您想让 AI 助手团队完成什么工作？",
      wbGoalPlaceholder: "例如：整理今天早上的客户退换货工单并生成回复草稿，或者检查最新供应商合同中的风险条款…",
      wbAssignLabel: "执行助手",
      wbAutoMatch: "智能自动匹配助手",
      wbStartBtn: "开始处理",
      wbOpenInspectorBtn: "高级参数",
      wbEmptyGoalErr: "请先描述您想要完成的目标，或点击下方示例直接开始。",
      wbQuickStartersTitle: "快速开始示例",
      wbStarter1: "整理今日早间 24 份客户退换货咨询并草拟回复",
      wbStarter2: "汇总本周竞品公开报价变动并生成一页简报",
      wbStarter3: "复核供应商年度续约合同中的合规风险",
      wbStarter4: "查看当前需要我审批或处理的问题",

      // Contextual Elements on Workbench (not overwhelming dashboard cards)
      wbRecentWorkTitle: "最近工作与进行中任务",
      wbRecentWorkViewAll: "进入任务中心",
      wbAvailableAssistantsTitle: "可用数字助手",
      wbAvailableAssistantsViewAll: "管理全部助手",
      wbAssignToAssistant: "交给它处理",
      wbAttentionNotice: "有 {count} 项事项需要您确认（例如文档连接授权过期或待人工审批）",
      wbGoControlTower: "前往运维控制塔处理",

      // Workbench Active Session View (Bolt.new polymorphic transition)
      wbBackToLaunchpad: "新建目标 / 返回工作台",
      wbSessionGoalTitle: "当前工作目标",
      wbSessionPlanTitle: "执行进度与步骤",
      wbSessionOutputTitle: "当前产出草稿（演示输出）",
      wbSessionOutputNote: "以上结果由独立前端演示工作台生成，未调用真实外部模型或写入业务系统。",
      wbFollowupPlaceholder: "继续补充要求或追问（例如：语气更委婉一些 / 在任务中心跟踪）…",
      wbFollowupSend: "继续沟通",
      wbOpenInTasks: "在任务中心查看",
      wbInspectSession: "在检查器查看参数",
      wbSessionUpdatedToast: "已将您的补充要求更新至当前工作会话（演示状态）",

      // Page Guidance (clean 1-line subtitles on management views)
      assistantsPurpose: "像管理团队成员一样查看每位 AI 助手的职责、当前任务、权限边界与运行状态。",
      tasksPurpose: "监督每项任务的执行步骤、进度、历史记录与失败原因，无需面对复杂的节点连线图。",
      capabilitiesPurpose: "统一管理 AI 服务商、模型、工具、MCP 集成与专业技能的连接状态（不展示任何密钥原文）。",
      controlTowerPurpose: "面向管理员与运营团队的治理视图：集中查看整体健康概览、异常提醒、人工审批与审计证据。",

      // 2. Agent Management (智能助手管理)
      assistantsSearchPlaceholder: "按名称、职责或负责人搜索助手…",
      filterAll: "全部",
      assistantsEmptyTitle: "没有找到匹配的智能助手",
      assistantsEmptyDesc: "请尝试调整筛选条件或清空搜索关键词。",
      btnResetFilters: "重置筛选",
      assistantRoleOwner: "负责人",
      assistantVersion: "版本",
      assistantCurrentTask: "当前任务",
      assistantNoCurrentTask: "暂无进行中的任务",
      assistantCapabilities: "具备能力",
      assistantPermissions: "权限范围",
      assistantRecentActivity: "最近动态",
      btnStartInWorkbench: "在工作台发起",
      btnViewDetails: "查看详情",
      btnPause: "暂停",
      btnResume: "恢复",
      btnConfigure: "配置参数",
      btnViewTasks: "查看任务",
      toastPaused: "已暂停「{name}」（演示状态）",
      toastResumed: "已恢复「{name}」工作（演示状态）",

      // 3. Task Center (任务中心)
      tasksSearchPlaceholder: "搜索任务名称或关联助手…",
      tasksFilterRunning: "运行中",
      tasksFilterPending: "等待中",
      tasksFilterCompleted: "已完成",
      tasksFilterFailed: "已失败",
      tasksEmptyTitle: "当前筛选下暂无任务",
      tasksEmptyDesc: "您可以切换状态标签，或回到 AI 工作台发起一项新任务。",
      taskAssignedTo: "执行助手",
      taskProgress: "执行进度",
      taskUpdatedAt: "更新时间",
      taskWorkflowTitle: "执行流程步骤",
      taskFailureReasonTitle: "为什么没有完成？",
      taskNextGuidanceTitle: "建议下一步",
      taskHistoryTitle: "执行历史",
      btnRetryTask: "重新尝试",
      btnOpenWorkbenchSession: "在工作台打开",
      taskRetryUnsupported: "需先解决授权或前置条件后再重试",
      toastRetried: "已将任务「{title}」重新加入执行队列（演示状态）",

      // 4. Capability Center (能力中心)
      toolsCatAll: "全部分类",
      toolsCatProvider: "AI 服务商",
      toolsCatModel: "AI 模型",
      toolsCatTool: "功能工具",
      toolsCatMcp: "MCP 集成",
      toolsCatSkill: "专业技能",
      toolsSearchPlaceholder: "搜索服务商、模型、工具或技能…",
      toolsEmptyTitle: "没有符合条件的能力或连接",
      toolsEmptyDesc: "试试切换到「全部分类」或清除搜索内容。",
      toolCredentialLabel: "凭据安全状态",
      toolCredentialSafe: "已使用受管凭据引用（不在前端存储或展示密钥）",
      toolCredentialMissing: "未配置受管凭据引用（请通过受管后端密钥库配置）",
      toolLastChecked: "最近检查",
      btnTestConnection: "检测连接",
      btnReauthGuide: "查看处理说明",
      btnInspectCapability: "查看接入详情",
      toastConnTestedDemo: "已完成「{name}」演示状态检查（当前仍未连接真实网关）",
      toastConnTestedLive: "已从已连接网关验证「{name}」状态",
      connectionCategoryCol: "分类",
      connectionNameCol: "名称与用途",
      connectionStatusCol: "连接状态",
      connectionNoteCol: "说明与凭据边界",
      connectionActionCol: "操作",
      catProvider: "AI 服务商",
      catModel: "AI 模型",
      catTool: "功能工具",
      catMcp: "MCP 集成",
      catSkill: "专业技能",

      // 5. Operations Control Tower (运维控制塔 — Governance, Overview Metrics, Attention, Security & Audit)
      ctTabAll: "运营总览与治理",
      ctTabAttention: "异常与待审批",
      ctTabAudit: "安全与审计记录",
      qAssistants: "我有多少个智能助手？",
      cardTotalAssistants: "智能助手总数",
      cardTotalAssistantsMeta: "{working} 工作中 · {idle} 待命 · {paused} 已暂停",
      qActiveTasks: "有多少任务正在执行？",
      cardActiveTasks: "运行中任务",
      cardActiveTasksMeta: "{pending} 项等待排队 · 共 {total} 项近期任务",
      qCompletedToday: "今天完成了多少任务？",
      cardCompletedToday: "今日已完成",
      cardCompletedTodayMeta: "均通过既定审批与结果核验",
      qProblems: "有没有异常需要注意？",
      cardIssues: "需要关注的问题",
      cardIssuesMeta: "{urgent} 项建议尽快处理",
      qConnections: "AI 服务连接正常吗？",
      cardConnections: "已连接 AI 服务",
      cardConnectionsMeta: "{healthy} / {total} 项处于已连接状态",

      attentionTitle: "需要关注的问题",
      attentionSubtitle: "清晰说明发生了什么、影响了哪位助手或任务、业务影响以及下一步怎么做。",
      attentionEmptyTitle: "当前没有需要处理的异常",
      attentionEmptyDesc: "所有数字员工与 AI 服务连接均处于正常状态。",
      attentionWhatLabel: "发生了什么",
      attentionAffectedLabel: "受影响的助手或任务",
      attentionImpactLabel: "造成的影响",
      attentionNextLabel: "建议下一步",
      attentionActionOpenTask: "查看关联任务",
      attentionActionOpenConn: "前往能力中心处理",
      attentionActionOpenSecurity: "定位到该审批单",
      attentionActionInspect: "在检查器查看诊断",

      securitySectionTitle: "安全、审批与审计记录",
      securitySectionSubtitle: "记录「谁在什么时候做了什么、为什么这么做」，专业模式可展开完整技术追踪依据。",
      secFilterAll: "全部记录",
      secFilterActivity: "操作动态",
      secFilterPermission: "权限记录",
      secFilterApproval: "审批记录",
      secFilterTool: "工具访问",
      secFilterSecurity: "安全事件",
      secSearchPlaceholder: "搜索操作人、助手、动作或原因…",
      secEmptyTitle: "暂无符合条件的安全或活动记录",
      secEmptyDesc: "请尝试调整过滤类别或搜索关键词。",
      secWho: "执行主体",
      secWhen: "时间",
      secWhy: "原因说明",
      secEvidence: "审计依据",
      secApprovalPending: "待您审批",
      secApprovalApproved: "已批准",
      secApprovalRejected: "已拒绝",
      btnApprove: "批准执行",
      btnReject: "拒绝",
      btnExpandTech: "展开技术细节",
      btnCollapseTech: "收起技术细节",
      toastApproved: "已记录批准决定（演示状态；真实审批受网关服务端校验约束）",
      toastRejected: "已拒绝该高风险请求（演示状态）",
      typeActivity: "操作动态",
      typePermission: "权限记录",
      typeApproval: "审批记录",
      typeTool: "工具访问",
      typeSecurity: "安全事件",

      // Shared Status Labels
      statusWorking: "工作中",
      statusIdle: "待命",
      statusNeedsAttention: "需要关注",
      statusPaused: "已暂停",
      statusCompleted: "已完成",
      statusFailed: "执行失败",
      statusPending: "等待中",
      statusConnected: "已连接",
      statusDisconnected: "未连接",
      statusAuthRequired: "需要重新授权",
      statusConnectionError: "连接异常",

      // 6. Contextual Inspector Panel (Google AI Studio style right-side drawer)
      inspectorTitle: "配置检查器",
      inspectorSubtitle: "面向高级用户的上下文参数、服务商与权限、接口诊断和代码导出",
      inspectorTabPrompt: "提示词与参数",
      inspectorTabProviders: "服务商与权限",
      inspectorTabDiagnostics: "接口诊断",
      inspectorTabExport: "网关与导出",
      inspectorTargetAssistant: "当前配置助手",
      inspectorVariationLabel: "行为风格预设",
      variationConservative: "稳健合规型",
      variationBalanced: "标准均衡型",
      variationThorough: "深度审查型",
      inspectorSystemPrompt: "系统提示词（System Prompt）",
      inspectorModelSelect: "主模型偏好",
      inspectorTemp: "创造性温度（Temperature）",
      inspectorMaxTokens: "单次回复上限（Max Tokens）",
      inspectorExecMode: "默认执行模式",
      execDirect: "Direct · 直接响应",
      execPlan: "Plan · 先规划后执行",
      btnApplyDraft: "保存配置草稿（仅本地演示）",
      toastDraftSaved: "已将「{name}」的配置草稿保存在本地浏览器中（演示用途）。",

      // Providers & Tool Permissions tab inside Inspector
      insProviderSectionTitle: "服务商路由与凭据边界",
      insProviderRoutingLabel: "首选推理服务商",
      insProviderFallbackLabel: "容灾备用策略",
      insProviderFallbackValue: "主服务限流时自动切换至受管备用池（前端不接触密钥）",
      insToolPermSectionTitle: "工具权限与执行边界",
      insToolPermBoundaryNote: "重要安全边界：切换至专业模式或展开检查器仅用于查看与调整草稿参数，绝对不会授予额外执行权限，也不会绕过 UEAP 人工审批控制。",
      insToolPermAllowedTitle: "允许调用的工具能力",
      insToolPermGuardTitle: "默认拒绝 / 需审批边界",

      // Diagnostics tab inside Inspector
      diagNoticeBanner: "只读诊断视图：不会提升用户权限，也不会绕过 UEAP 策略或人工审批门禁。",
      diagHealthTitle: "后端接口连通性",
      diagHealthBtn: "探测 /healthz",
      diagHealthNotConnected: "尚未连接（独立演示模式）",
      diagHealthConnected: "已连通（HTTP {status} · {runtime}）",
      diagHealthFailed: "探测失败（HTTP {status} · 保持独立演示模式）",
      diagHttpLabel: "最近状态码",
      diagTraceTitle: "最近任务执行追踪（Trace）",
      diagPolicyTitle: "UEAP 权限与审批策略摘要",
      diagPolicyRule1: "所有工具写入与外部发送均遵循服务端默认拒绝（Default-Deny）规则",
      diagPolicyRule2: "高风险动作必须保留 task_id、correlation_id 与人工审批记录",
      diagPolicyRule3: "前端永不接收、缓存或回显任何 API Key、Token 或用户密码",

      // Gateway & Export tab inside Inspector
      gatewayBoundaryTitle: "openmanus-gateway 接入分离层",
      gatewayBoundaryDesc: "本界面作为独立前端应用运行，不修改或替换现有网关代码。如需接入真实后端，填写受授权的网关地址即可，不在浏览器中存储密钥。",
      gatewayUrlLabel: "网关地址（留空即独立演示模式）",
      gatewayUrlPlaceholder: "例如：https://your-gateway.example.workers.dev",
      gatewaySaveUrlBtn: "测试并应用地址",
      gatewayResetUrlBtn: "恢复纯演示模式",
      gatewayInvalidUrl: "请输入以 http:// 或 https:// 开头的有效网关地址。",
      gatewayUrlCleared: "已恢复独立前端演示模式。",
      gatewayEnvTitle: "受管环境变量参考（只读 · 不包含密钥值）",
      exportDesc: "复制或下载当前助手的声明清单与 openmanus-gateway 客户端调用代码。",
      btnCopyManifest: "复制助手清单 JSON",
      btnCopySnippet: "复制接口调用代码",
      btnDownloadManifest: "下载 JSON 快照",
      toastCopied: "已复制到剪贴板",

      // Modals
      modalClose: "关闭",
      assistantDetailTitle: "助手档案详情",
      reauthGuideTitle: "连接恢复与安全授权说明",
      reauthGuideBody: "请由工作空间管理员前往受管 OAuth 授权中心或 Cloudflare Secrets 管理界面重新授权「{name}」。为保护凭据安全，本控制塔界面不会收集、保存或回显任何密钥原文。",
      gatewayNoticeModalTitle: "独立前端架构与后端接入边界说明",
      gatewayNoticeModalBody: "1）默认首页为简洁的 AI 工作台，助您快速描述目标并开始协作；2）助手管理、任务中心、能力中心与运维控制塔共用同一套语言、导航与后端适配器；3）所有演示数据均明确标注，未暴露任何密钥，专业模式仅开放检查器查看与草稿编辑，绝不授予额外权限。"
    },
    "en-US": {
      appTitle: "AI Workbench & Operations Control Tower",
      appShort: "AI Workbench",
      appSubtitle: "Polymorphic Agent Workspace & Operations Control Tower",
      skipToMain: "Skip to main content",

      // Language & Mode
      langLabel: "Language",
      langZh: "简体中文",
      langEn: "English",
      modeLabel: "Mode",
      modeSimple: "Simple",
      modeAdvanced: "Advanced",
      modeSimpleHint: "Calm task-first workspace with technical configuration hidden",
      modeAdvancedHint: "Opens the contextual Inspector Panel without granting extra permissions",
      inspectorToggleOpen: "Inspector",
      inspectorToggleClose: "Hide Inspector",
      menuOpen: "Open navigation menu",
      menuClose: "Close navigation menu",

      // Product Hierarchy Navigation
      navGroupPrimary: "Workspace",
      navWorkbench: "AI Workbench",
      navAssistants: "Agent Management",
      navTasks: "Task Center",
      navCapabilities: "Capability Center",
      navControlTower: "Operations Control Tower",

      // Honest Data Classification
      sourceBadgeDemo: "Demo Data",
      sourceBadgeLive: "Connected Live Data",
      sourceBadgeOffline: "Not Yet Connected",
      sourceNoteDemo: "Standalone prototype (Demo Data · Not Yet Connected)",
      sourceNoteLive: "Gateway /healthz verified (unintegrated views remain Demo)",
      sourceBannerDemo: "Running in standalone frontend prototype mode: assistants, tasks, connections, and audit records shown here are Demo Data and not connected to a live openmanus-gateway backend.",
      sourceBannerLive: "Gateway health verified: showing live endpoint status where connected while unintegrated views remain labeled.",
      sourceLearnMore: "Architecture & boundary",

      // 1. AI Workbench
      wbTitle: "AI Workbench",
      wbSubtitle: "Describe a goal, pick or auto-match a digital assistant, and start working immediately.",
      wbGoalLabel: "What would you like your AI team to work on?",
      wbGoalPlaceholder: "e.g., Summarize this morning's customer return tickets and draft replies, or check a vendor contract for compliance risks...",
      wbAssignLabel: "Assistant",
      wbAutoMatch: "Auto-match assistant",
      wbStartBtn: "Start Working",
      wbOpenInspectorBtn: "Parameters",
      wbEmptyGoalErr: "Describe a goal first, or pick a quick starter below.",
      wbQuickStartersTitle: "Quick Starters",
      wbStarter1: "Summarize 24 morning return tickets and draft replies",
      wbStarter2: "Compare weekly competitor pricing updates into a 1-page brief",
      wbStarter3: "Review vendor annual renewal contract for compliance risks",
      wbStarter4: "Review connections and approvals needing my attention",

      // Contextual Elements on Workbench
      wbRecentWorkTitle: "Recent Work & Progress",
      wbRecentWorkViewAll: "Open Task Center",
      wbAvailableAssistantsTitle: "Available Assistants",
      wbAvailableAssistantsViewAll: "Manage Agents",
      wbAssignToAssistant: "Use assistant",
      wbAttentionNotice: "{count} items need your review (expired connector auth or pending human approval)",
      wbGoControlTower: "Open Control Tower",

      // Workbench Active Session View
      wbBackToLaunchpad: "New Goal / Launchpad",
      wbSessionGoalTitle: "Active Goal",
      wbSessionPlanTitle: "Workflow Progress",
      wbSessionOutputTitle: "Working Output Draft (Demo Output)",
      wbSessionOutputNote: "Generated locally in standalone Demo Mode without invoking live external models or modifying external systems.",
      wbFollowupPlaceholder: "Add a follow-up instruction (e.g., make the tone warmer / check policy rules)...",
      wbFollowupSend: "Send Follow-up",
      wbOpenInTasks: "View in Task Center",
      wbInspectSession: "Inspect Parameters",
      wbSessionUpdatedToast: "Added your follow-up instruction to this working session (Demo State)",

      // Page Guidance
      assistantsPurpose: "Manage your digital assistants with clear ownership, active work, capabilities, and permission boundaries.",
      tasksPurpose: "Supervise running, pending, completed, and failed tasks through clean linear steps and plain-language explanations.",
      capabilitiesPurpose: "Inspect AI providers, models, tools, MCP integrations, and skills without ever exposing secrets in the browser.",
      controlTowerPurpose: "Administration and governance workspace for team-wide health, attention items, human approvals, security events, and audit evidence.",

      // 2. Agent Management
      assistantsSearchPlaceholder: "Search assistants by name, role, or owner...",
      filterAll: "All",
      assistantsEmptyTitle: "No assistants match your filters",
      assistantsEmptyDesc: "Clear the search query or select a different status filter.",
      btnResetFilters: "Reset Filters",
      assistantRoleOwner: "Owner",
      assistantVersion: "Version",
      assistantCurrentTask: "Current Task",
      assistantNoCurrentTask: "No task running right now",
      assistantCapabilities: "Capabilities",
      assistantPermissions: "Permissions",
      assistantRecentActivity: "Recent Activity",
      btnStartInWorkbench: "Work in Workbench",
      btnViewDetails: "View Details",
      btnPause: "Pause",
      btnResume: "Resume",
      btnConfigure: "Configure",
      btnViewTasks: "View Tasks",
      toastPaused: "Paused \"{name}\" (Demo State)",
      toastResumed: "Resumed \"{name}\" (Demo State)",

      // 3. Task Center
      tasksSearchPlaceholder: "Search tasks by title or assistant...",
      tasksFilterRunning: "Running",
      tasksFilterPending: "Pending",
      tasksFilterCompleted: "Completed",
      tasksFilterFailed: "Failed",
      tasksEmptyTitle: "No tasks in this view",
      tasksEmptyDesc: "Switch status filters or start a new goal from AI Workbench.",
      taskAssignedTo: "Assistant",
      taskProgress: "Progress",
      taskUpdatedAt: "Updated",
      taskWorkflowTitle: "Workflow Steps",
      taskFailureReasonTitle: "Why did it stop?",
      taskNextGuidanceTitle: "Recommended next step",
      taskHistoryTitle: "Execution History",
      btnRetryTask: "Retry Task",
      btnOpenWorkbenchSession: "Open in Workbench",
      taskRetryUnsupported: "Resolve authorization or prerequisite issue before retrying",
      toastRetried: "Re-queued task \"{title}\" (Demo State)",

      // 4. Capability Center
      toolsCatAll: "All Categories",
      toolsCatProvider: "AI Providers",
      toolsCatModel: "AI Models",
      toolsCatTool: "Tools",
      toolsCatMcp: "MCP Integrations",
      toolsCatSkill: "Skills",
      toolsSearchPlaceholder: "Search providers, models, tools, or skills...",
      toolsEmptyTitle: "No capabilities match this filter",
      toolsEmptyDesc: "Select All Categories or clear your search query.",
      toolCredentialLabel: "Credential Safety",
      toolCredentialSafe: "Managed credential reference configured (secrets never exposed in browser)",
      toolCredentialMissing: "Managed credential reference not configured in server vault",
      toolLastChecked: "Last checked",
      btnTestConnection: "Check Connection",
      btnReauthGuide: "How to Fix",
      btnInspectCapability: "Inspect Config",
      toastConnTestedDemo: "Checked \"{name}\" in Demo Mode (no live gateway connected)",
      toastConnTestedLive: "Verified \"{name}\" status from connected gateway",
      connectionCategoryCol: "Category",
      connectionNameCol: "Name & Purpose",
      connectionStatusCol: "Status",
      connectionNoteCol: "Health & Credential Safety",
      connectionActionCol: "Actions",
      catProvider: "AI Provider",
      catModel: "AI Model",
      catTool: "Tool",
      catMcp: "MCP Integration",
      catSkill: "Skill",

      // 5. Operations Control Tower
      ctTabAll: "Governance Overview",
      ctTabAttention: "Attention & Approvals",
      ctTabAudit: "Security & Audit",
      qAssistants: "How many AI assistants do I have?",
      cardTotalAssistants: "Total AI Assistants",
      cardTotalAssistantsMeta: "{working} working · {idle} idle · {paused} paused",
      qActiveTasks: "How many tasks are running?",
      cardActiveTasks: "Active Tasks",
      cardActiveTasksMeta: "{pending} pending · {total} recent tasks",
      qCompletedToday: "How many tasks were completed today?",
      cardCompletedToday: "Completed Today",
      cardCompletedTodayMeta: "Verified against approval rules",
      qProblems: "Are there any problems?",
      cardIssues: "Issues Requiring Attention",
      cardIssuesMeta: "{urgent} items awaiting review",
      qConnections: "Are my AI services connected?",
      cardConnections: "Connected AI Services",
      cardConnectionsMeta: "{healthy} of {total} integrations connected",

      attentionTitle: "Needs Attention",
      attentionSubtitle: "Explains what happened, what is affected, the business impact, and the next action.",
      attentionEmptyTitle: "All clear — no issues require action",
      attentionEmptyDesc: "Every active assistant and AI service connection is operating normally.",
      attentionWhatLabel: "What happened",
      attentionAffectedLabel: "Affected assistant or task",
      attentionImpactLabel: "Impact",
      attentionNextLabel: "What you should do next",
      attentionActionOpenTask: "Open Affected Task",
      attentionActionOpenConn: "Open Capability Center",
      attentionActionOpenSecurity: "Review Approval",
      attentionActionInspect: "Inspect Diagnostics",

      securitySectionTitle: "Security, Approvals & Audit Evidence",
      securitySectionSubtitle: "Clear records of who did what, when, and why. Advanced Mode expands technical trace details.",
      secFilterAll: "All Records",
      secFilterActivity: "Activity",
      secFilterPermission: "Permissions",
      secFilterApproval: "Approvals",
      secFilterTool: "Tool Access",
      secFilterSecurity: "Security Events",
      secSearchPlaceholder: "Search actor, assistant, action, or reason...",
      secEmptyTitle: "No security or activity records match",
      secEmptyDesc: "Clear your search or choose another record category.",
      secWho: "Actor",
      secWhen: "Time",
      secWhy: "Reason",
      secEvidence: "Audit Evidence",
      secApprovalPending: "Approval Needed",
      secApprovalApproved: "Approved",
      secApprovalRejected: "Rejected",
      btnApprove: "Approve",
      btnReject: "Reject",
      btnExpandTech: "Technical Details",
      btnCollapseTech: "Hide Technical Details",
      toastApproved: "Approval recorded in Demo State (live enforcement requires gateway verification)",
      toastRejected: "Request rejected in Demo State",
      typeActivity: "Activity",
      typePermission: "Permission",
      typeApproval: "Approval",
      typeTool: "Tool Access",
      typeSecurity: "Security Event",

      // Status Labels
      statusWorking: "Working",
      statusIdle: "Idle",
      statusNeedsAttention: "Needs Attention",
      statusPaused: "Paused",
      statusCompleted: "Completed",
      statusFailed: "Failed",
      statusPending: "Pending",
      statusConnected: "Connected",
      statusDisconnected: "Disconnected",
      statusAuthRequired: "Authentication Required",
      statusConnectionError: "Connection Error",

      // 6. Inspector Panel
      inspectorTitle: "Inspector Panel",
      inspectorSubtitle: "System prompts, model parameters, providers, tool permissions, diagnostics, and code export",
      inspectorTabPrompt: "Prompt & Params",
      inspectorTabProviders: "Providers & Perms",
      inspectorTabDiagnostics: "Diagnostics",
      inspectorTabExport: "Gateway & Export",
      inspectorTargetAssistant: "Target Assistant",
      inspectorVariationLabel: "Behavior Presets",
      variationConservative: "Conservative",
      variationBalanced: "Balanced",
      variationThorough: "Thorough Audit",
      inspectorSystemPrompt: "System Prompt",
      inspectorModelSelect: "Preferred Model",
      inspectorTemp: "Temperature",
      inspectorMaxTokens: "Max Tokens",
      inspectorExecMode: "Execution Mode",
      execDirect: "Direct · Single Turn",
      execPlan: "Plan · Step Approval",
      btnApplyDraft: "Save Local Draft (Demo)",
      toastDraftSaved: "Saved local draft configuration for \"{name}\" in browser storage.",

      // Providers & Tool Permissions
      insProviderSectionTitle: "Provider Routing & Credential Boundary",
      insProviderRoutingLabel: "Primary Routing Provider",
      insProviderFallbackLabel: "Failover Policy",
      insProviderFallbackValue: "Automatic failover to managed backup pool on rate limit (zero browser secrets)",
      insToolPermSectionTitle: "Tool Permissions & Execution Boundary",
      insToolPermBoundaryNote: "Security Boundary: Opening Advanced Mode or the Inspector Panel never grants additional execution permissions or bypasses UEAP approval gates.",
      insToolPermAllowedTitle: "Authorized Tool Scope",
      insToolPermGuardTitle: "Default-Deny / Human Approval Gates",

      // Diagnostics
      diagNoticeBanner: "Read-only diagnostics: never elevates permissions or bypasses UEAP controls.",
      diagHealthTitle: "Backend Health Check",
      diagHealthBtn: "Probe /healthz",
      diagHealthNotConnected: "Not Connected (Standalone Demo Mode)",
      diagHealthConnected: "Connected (HTTP {status} · {runtime})",
      diagHealthFailed: "Probe failed (HTTP {status} · Staying in Demo Mode)",
      diagHttpLabel: "Last HTTP Status",
      diagTraceTitle: "Recent Workflow Execution Trace",
      diagPolicyTitle: "UEAP Permission & Approval Policies",
      diagPolicyRule1: "External writes and tool invocations enforce server-side default-deny",
      diagPolicyRule2: "Privileged runs require task_id, correlation_id, and explicit approval records",
      diagPolicyRule3: "API keys, tokens, and secrets are never fetched or rendered in frontend DOM",

      // Gateway & Export
      gatewayBoundaryTitle: "openmanus-gateway Integration Boundary",
      gatewayBoundaryDesc: "Runs as a unified standalone frontend without modifying openmanus-gateway core. Provide an authorized gateway URL when ready without storing secrets in the browser.",
      gatewayUrlLabel: "Gateway Base URL (blank for Demo Mode)",
      gatewayUrlPlaceholder: "e.g. https://your-gateway.example.workers.dev",
      gatewaySaveUrlBtn: "Probe & Apply",
      gatewayResetUrlBtn: "Use Demo Mode",
      gatewayInvalidUrl: "Enter a valid gateway URL starting with http:// or https://.",
      gatewayUrlCleared: "Switched back to standalone Demo Mode.",
      gatewayEnvTitle: "Managed Environment References (Read-only · Secrets Hidden)",
      exportDesc: "Copy or download the selected assistant manifest and API client snippet for openmanus-gateway.",
      btnCopyManifest: "Copy Manifest JSON",
      btnCopySnippet: "Copy API Client Snippet",
      btnDownloadManifest: "Download JSON Snapshot",
      toastCopied: "Copied to clipboard",

      // Modals
      modalClose: "Close",
      assistantDetailTitle: "Assistant Profile",
      reauthGuideTitle: "Connection Recovery & Authorization Guide",
      reauthGuideBody: "Ask your workspace administrator to renew authorization for \"{name}\" in your managed OAuth flow or Cloudflare Secrets vault. To keep credentials safe, this interface never collects or displays secrets.",
      gatewayNoticeModalTitle: "Product Architecture & Integration Boundary",
      gatewayNoticeModalBody: "1) AI Workbench is the primary calm launchpad so users can state a goal and start right away; 2) Agent Management, Task Center, Capability Center, and Operations Control Tower share one unified UI, language dictionary, and gateway adapter; 3) Demo Data is always clearly labeled, secrets are never exposed, and Advanced Mode never grants extra execution permissions."
    }
  };

  function normalizeLang(lang) {
    return SUPPORTED.indexOf(lang) !== -1 ? lang : DEFAULT_LANG;
  }

  function loadLang() {
    try {
      var saved = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      return normalizeLang(saved || DEFAULT_LANG);
    } catch (e) {
      return DEFAULT_LANG;
    }
  }

  var currentLang = loadLang();

  function setLang(lang) {
    currentLang = normalizeLang(lang);
    try {
      if (global.localStorage) global.localStorage.setItem(STORAGE_KEY, currentLang);
    } catch (e) { /* ignore storage errors */ }
    if (global.document && global.document.documentElement) {
      global.document.documentElement.lang = currentLang;
    }
    return currentLang;
  }

  function getLang() {
    return currentLang;
  }

  function format(str, vars) {
    if (!vars) return str;
    return String(str).replace(/\{([a-zA-Z0-9_]+)\}/g, function (_, k) {
      return vars[k] !== undefined ? String(vars[k]) : "{" + k + "}";
    });
  }

  function t(key, vars, lang) {
    var active = normalizeLang(lang || currentLang);
    var dict = MESSAGES[active] || MESSAGES[DEFAULT_LANG];
    var fallback = MESSAGES[DEFAULT_LANG];
    var raw = dict[key] !== undefined ? dict[key] : (fallback[key] !== undefined ? fallback[key] : key);
    return format(raw, vars);
  }

  function pick(val, lang) {
    if (val == null) return "";
    if (typeof val === "string") return val;
    var active = normalizeLang(lang || currentLang);
    if (val[active] !== undefined) return val[active];
    if (val[DEFAULT_LANG] !== undefined) return val[DEFAULT_LANG];
    var keys = Object.keys(val);
    return keys.length ? String(val[keys[0]]) : "";
  }

  global.CTI18n = {
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_LANG: DEFAULT_LANG,
    SUPPORTED: SUPPORTED,
    MESSAGES: MESSAGES,
    getLang: getLang,
    setLang: setLang,
    t: t,
    pick: pick
  };
})(typeof window !== "undefined" ? window : globalThis);
