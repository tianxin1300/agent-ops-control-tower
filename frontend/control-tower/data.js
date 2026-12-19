(function (global) {
  "use strict";

  var DEMO_ASSISTANTS = [
    {
      id: "ast-support-triage",
      avatarCode: "ST",
      avatarTone: "slate",
      name: { "zh-CN": "客服工单分诊助手", "en-US": "Support Triage Assistant" },
      purpose: {
        "zh-CN": "自动阅读客户咨询工单，识别紧急程度并草拟标准回复方案。",
        "en-US": "Reads incoming customer tickets, classifies urgency, and drafts standard responses."
      },
      status: "working",
      currentTaskId: "tsk-101",
      currentTaskTitle: {
        "zh-CN": "整理今日早间 24 份客户退换货咨询",
        "en-US": "Summarizing 24 morning return & exchange inquiries"
      },
      capabilities: [
        { "zh-CN": "工单情绪识别", "en-US": "Ticket sentiment detection" },
        { "zh-CN": "知识库政策检索", "en-US": "Policy knowledge retrieval" },
        { "zh-CN": "回复草稿生成", "en-US": "Draft reply authoring" }
      ],
      permissions: {
        "zh-CN": "只读工单与知识库 · 外发邮件需人工批准",
        "en-US": "Read tickets & knowledge base · Outbound replies require human approval"
      },
      version: "2.4.1",
      owner: { "zh-CN": "客户运营部 · 林敏", "en-US": "Customer Ops · Min Lin" },
      recentActivity: {
        "zh-CN": "8 分钟前完成 12 份常规工单分类",
        "en-US": "Categorized 12 routine tickets 8 min ago"
      },
      modelPref: "OpenRouter / claude-sonnet-4-5",
      temperature: 0.3,
      maxTokens: 2048,
      execMode: "plan",
      systemPrompt: {
        "zh-CN": "你是客服工单分诊助手。请先核对退换货知识库条款，给出清晰结论与建议话术；涉及退款批准的操作必须生成待审批请求，不得擅自发送外部消息。",
        "en-US": "You are the Support Triage Assistant. Verify return policy clauses first, summarize root cause, and draft clear replies. Refund approvals must wait for human sign-off."
      },
      toolPermissions: {
        allowed: [
          { "zh-CN": "tickets.read（只读工单列表）", "en-US": "tickets.read (read-only ticket queue)" },
          { "zh-CN": "kb.search（退换货政策检索）", "en-US": "kb.search (return policy retrieval)" }
        ],
        guarded: [
          { "zh-CN": "outbound.reply（外发回复需人工批准）", "en-US": "outbound.reply (requires human approval)" },
          { "zh-CN": "billing.refund（直接退款默认拒绝）", "en-US": "billing.refund (default-deny)" }
        ]
      }
    },
    {
      id: "ast-research-brief",
      avatarCode: "RB",
      avatarTone: "blue",
      name: { "zh-CN": "行业研报与简报助手", "en-US": "Research & Briefing Analyst" },
      purpose: {
        "zh-CN": "汇集多渠道公开资料与内部文档，生成管理层早会简报。",
        "en-US": "Synthesizes verified public sources and internal notes into executive briefings."
      },
      status: "working",
      currentTaskId: "tsk-102",
      currentTaskTitle: {
        "zh-CN": "撰写本周竞品价格变动摘要",
        "en-US": "Drafting weekly competitor pricing movement digest"
      },
      capabilities: [
        { "zh-CN": "只读网页搜索", "en-US": "Read-only web search" },
        { "zh-CN": "长文档摘要", "en-US": "Long-document synthesis" },
        { "zh-CN": "引用来源核验", "en-US": "Citation verification" }
      ],
      permissions: {
        "zh-CN": "只读 Search Pool 与资料库 · 仅输出内部简报",
        "en-US": "Read-only Search Pool & library · Internal briefing output only"
      },
      version: "1.9.0",
      owner: { "zh-CN": "市场战略组 · 陈哲", "en-US": "Market Strategy · Zhe Chen" },
      recentActivity: {
        "zh-CN": "15 分钟前更新 4 条来源引用记录",
        "en-US": "Updated 4 verified source citations 15 min ago"
      },
      modelPref: "Gemini / gemini-2.5-pro",
      temperature: 0.4,
      maxTokens: 4096,
      execMode: "direct",
      systemPrompt: {
        "zh-CN": "你是行业研报分析助手。每条事实陈述必须附带来源链接与更新时间，禁止编造未经核实的数据。",
        "en-US": "You are the Research & Briefing Analyst. Cite exact sources and timestamps for every factual claim and never fabricate unverified figures."
      },
      toolPermissions: {
        allowed: [
          { "zh-CN": "web_search.pool（只读公开检索）", "en-US": "web_search.pool (read-only public search)" },
          { "zh-CN": "brief.draft（生成内部简报草稿）", "en-US": "brief.draft (internal briefing draft)" }
        ],
        guarded: [
          { "zh-CN": "channel.broadcast（外部群发需审批）", "en-US": "channel.broadcast (requires approval)" }
        ]
      }
    },
    {
      id: "ast-contract-audit",
      avatarCode: "CA",
      avatarTone: "amber",
      name: { "zh-CN": "合同合规审查助手", "en-US": "Contract Compliance Reviewer" },
      purpose: {
        "zh-CN": "对照企业法务条款检查采购与服务合同中的风险点与缺漏。",
        "en-US": "Checks procurement and vendor contracts for policy risks and missing clauses."
      },
      status: "needs_attention",
      currentTaskId: "tsk-104",
      currentTaskTitle: {
        "zh-CN": "核对华东供应商年度续约合同（等待授权恢复）",
        "en-US": "Reviewing annual vendor renewal contract (awaiting re-auth)"
      },
      capabilities: [
        { "zh-CN": "条款差异比对", "en-US": "Clause diff comparison" },
        { "zh-CN": "法务风险标记", "en-US": "Compliance risk tagging" },
        { "zh-CN": "审批清单生成", "en-US": "Approval checklist output" }
      ],
      permissions: {
        "zh-CN": "访问文档连接器（需有效授权） · 禁止修改原合同",
        "en-US": "Document connector read access (valid auth required) · Cannot overwrite originals"
      },
      version: "3.1.0",
      owner: { "zh-CN": "法务合规部 · 周岚", "en-US": "Legal & Compliance · Lan Zhou" },
      recentActivity: {
        "zh-CN": "22 分钟前因文档连接器授权过期而暂停任务",
        "en-US": "Stopped 22 min ago due to expired document connector authorization"
      },
      modelPref: "OpenRouter / claude-sonnet-4-5",
      temperature: 0.1,
      maxTokens: 4096,
      execMode: "plan",
      systemPrompt: {
        "zh-CN": "你是合同合规审查助手。仅标记与企业标准条款不一致的条款，给出风险等级与法务复核建议，不得擅自确认签署。",
        "en-US": "You are the Contract Compliance Reviewer. Highlight deviations from standard legal terms, state risk impact clearly, and never auto-approve agreements."
      },
      toolPermissions: {
        allowed: [
          { "zh-CN": "docs_mcp.read（只读企业文档库）", "en-US": "docs_mcp.read (read-only enterprise docs)" },
          { "zh-CN": "legal_diff.check（条款风险标记）", "en-US": "legal_diff.check (risk tagging)" }
        ],
        guarded: [
          { "zh-CN": "docs_mcp.write（合同原件修改默认拒绝）", "en-US": "docs_mcp.write (default-deny)" },
          { "zh-CN": "contract.sign（签署确认默认拒绝）", "en-US": "contract.sign (default-deny)" }
        ]
      }
    },
    {
      id: "ast-meeting-sync",
      avatarCode: "MC",
      avatarTone: "neutral",
      name: { "zh-CN": "会议纪要与日程协同助手", "en-US": "Meeting & Schedule Coordinator" },
      purpose: {
        "zh-CN": "提取会议决议与待办责任人，并同步到团队飞书/日历待办清单。",
        "en-US": "Extracts action items from meetings and prepares schedule reminders."
      },
      status: "idle",
      currentTaskId: null,
      currentTaskTitle: null,
      capabilities: [
        { "zh-CN": "纪要要点提取", "en-US": "Action item extraction" },
        { "zh-CN": "责任人追踪", "en-US": "Owner assignment tracking" },
        { "zh-CN": "飞书消息草稿", "en-US": "Feishu summary drafting" }
      ],
      permissions: {
        "zh-CN": "读取日历空闲时段 · 群通知发布前需确认",
        "en-US": "Read calendar availability · Requires confirmation before posting to channels"
      },
      version: "1.6.3",
      owner: { "zh-CN": "行政协同组 · 苏晴", "en-US": "Workplace Ops · Qing Su" },
      recentActivity: {
        "zh-CN": "1 小时前完成了产品周会纪要整理",
        "en-US": "Completed weekly product sync notes 1 hr ago"
      },
      modelPref: "Groq / llama-3.3-70b",
      temperature: 0.3,
      maxTokens: 1536,
      execMode: "direct",
      systemPrompt: {
        "zh-CN": "你是会议纪要协同助手。输出「决策结论、行动项、责任人与截止时间」四栏结构。",
        "en-US": "You are the Meeting Coordinator. Format outputs into Decisions, Action Items, Owners, and Due Dates."
      },
      toolPermissions: {
        allowed: [
          { "zh-CN": "calendar.freebusy（只读日程空闲）", "en-US": "calendar.freebusy (read availability)" },
          { "zh-CN": "notes.summarize（纪要结构化整理）", "en-US": "notes.summarize (structured notes)" }
        ],
        guarded: [
          { "zh-CN": "feishu.post（群消息外发需确认）", "en-US": "feishu.post (requires confirmation)" }
        ]
      }
    },
    {
      id: "ast-release-steward",
      avatarCode: "RS",
      avatarTone: "emerald",
      name: { "zh-CN": "发布文档与变更核验助手", "en-US": "Release & Docs Steward" },
      purpose: {
        "zh-CN": "在代码或配置变更合并前整理变更说明并检查发布清单。",
        "en-US": "Prepares release notes and checks deployment readiness checklists before merges."
      },
      status: "idle",
      currentTaskId: null,
      currentTaskTitle: null,
      capabilities: [
        { "zh-CN": "变更日志整理", "en-US": "Changelog summarization" },
        { "zh-CN": "发布前清单校验", "en-US": "Pre-release checklist validation" }
      ],
      permissions: {
        "zh-CN": "只读分支差异 · 合并与发布必须经管理员批准",
        "en-US": "Read-only branch diff · Merges & deployments require owner approval"
      },
      version: "2.0.4",
      owner: { "zh-CN": "平台工程组 · 王磊", "en-US": "Platform Eng · Lei Wang" },
      recentActivity: {
        "zh-CN": "今日已通过 2 份发布核对清单",
        "en-US": "Validated 2 release checklists earlier today"
      },
      modelPref: "OpenRouter / claude-sonnet-4-5",
      temperature: 0.2,
      maxTokens: 3072,
      execMode: "plan",
      systemPrompt: {
        "zh-CN": "你是发布核验助手。用非技术人员也能看懂的语言总结每次改动影响，严禁跳过验收门禁。",
        "en-US": "You are the Release Steward. Summarize change impact in plain language and never bypass verification gates."
      },
      toolPermissions: {
        allowed: [
          { "zh-CN": "repo.diff_read（只读分支差异）", "en-US": "repo.diff_read (read-only diff)" },
          { "zh-CN": "release.checklist（发布清单核验）", "en-US": "release.checklist (readiness check)" }
        ],
        guarded: [
          { "zh-CN": "repo.merge（合并与部署需管理员批准）", "en-US": "repo.merge (requires owner approval)" }
        ]
      }
    },
    {
      id: "ast-finance-recon",
      avatarCode: "FR",
      avatarTone: "neutral",
      name: { "zh-CN": "对账与报表初审助手", "en-US": "Reconciliation & Ledger Helper" },
      purpose: {
        "zh-CN": "核对每日订单收款与发票记录，标出金额不一致的条目。",
        "en-US": "Cross-checks daily order receipts with invoices and flags discrepancies."
      },
      status: "paused",
      currentTaskId: null,
      currentTaskTitle: null,
      capabilities: [
        { "zh-CN": "表格差异核对", "en-US": "Spreadsheet discrepancy check" },
        { "zh-CN": "异常账目提醒", "en-US": "Anomaly notification" }
      ],
      permissions: {
        "zh-CN": "只读导出报表 · 无付款或财务写入权限",
        "en-US": "Read-only exported sheets · Zero payment or ledger write access"
      },
      version: "1.4.0",
      owner: { "zh-CN": "财务运营部 · 许宁", "en-US": "Finance Ops · Ning Xu" },
      recentActivity: {
        "zh-CN": "昨日 18:30 由负责人手动暂停（等待月末关账规则更新）",
        "en-US": "Paused by owner yesterday at 18:30 pending month-end rule update"
      },
      modelPref: "Gemini / gemini-2.5-flash",
      temperature: 0.1,
      maxTokens: 2048,
      execMode: "plan",
      systemPrompt: {
        "zh-CN": "你是财务初审助手。仅标出差异条目并说明差异金额，不得自行调整账目。",
        "en-US": "You are the Ledger Helper. Flag mismatches with exact currency differences and never modify accounting records."
      },
      toolPermissions: {
        allowed: [
          { "zh-CN": "sheets.read_export（只读导出对账表）", "en-US": "sheets.read_export (read-only sheets)" }
        ],
        guarded: [
          { "zh-CN": "ledger.write（账目与付款写入默认拒绝）", "en-US": "ledger.write (default-deny)" }
        ]
      }
    }
  ];

  var DEMO_TASKS = [
    {
      id: "tsk-101",
      title: { "zh-CN": "整理今日早间 24 份客户退换货咨询", "en-US": "Summarize 24 morning return & exchange inquiries" },
      assistantId: "ast-support-triage",
      status: "working",
      progress: 68,
      updatedAt: "2026-12-09 05:28",
      retryable: false,
      steps: [
        { label: { "zh-CN": "读取未分配工单", "en-US": "Fetch unassigned tickets" }, state: "completed" },
        { label: { "zh-CN": "核对退换货政策条文", "en-US": "Check return policy rules" }, state: "completed" },
        { label: { "zh-CN": "生成回复草稿并标注加急项", "en-US": "Draft replies & flag urgent cases" }, state: "working" },
        { label: { "zh-CN": "提交客服主管审批发送", "en-US": "Submit for supervisor approval" }, state: "pending" }
      ],
      history: [
        { time: "05:14", note: { "zh-CN": "已加载 24 条早间工单", "en-US": "Loaded 24 morning tickets" } },
        { time: "05:22", note: { "zh-CN": "完成 16 条回复草稿，标记 2 条高优先级", "en-US": "Completed 16 drafts, flagged 2 high priority" } }
      ],
      outputPreview: {
        "zh-CN": "已完成 16 份常规退换货草稿；其中 2 份涉及运费减免承诺，已自动生成审批单 APR-2026-091 等待主管确认后发出。",
        "en-US": "Completed 16 standard return reply drafts. 2 VIP shipping-waiver replies are held in approval gate APR-2026-091 pending manager sign-off."
      },
      trace: {
        taskId: "task-20261209-101",
        correlationId: "corr-st-8841",
        httpStatus: 200,
        policyDecision: "ALLOW_READ_TICKETS / REQUIRE_HUMAN_APPROVAL_SEND"
      }
    },
    {
      id: "tsk-102",
      title: { "zh-CN": "撰写本周竞品价格变动摘要", "en-US": "Draft weekly competitor pricing movement digest" },
      assistantId: "ast-research-brief",
      status: "working",
      progress: 45,
      updatedAt: "2026-12-09 05:24",
      retryable: false,
      steps: [
        { label: { "zh-CN": "检索最新公开报价页面", "en-US": "Search latest public pricing pages" }, state: "completed" },
        { label: { "zh-CN": "比对上周记录差异", "en-US": "Compare against last week baseline" }, state: "working" },
        { label: { "zh-CN": "生成一页管理层简报", "en-US": "Compile 1-page executive brief" }, state: "pending" }
      ],
      history: [
        { time: "05:10", note: { "zh-CN": "通过 Search Pool 采集 6 个参考页面", "en-US": "Collected 6 reference pages via Search Pool" } }
      ],
      outputPreview: {
        "zh-CN": "已核对 6 个公开报价页：发现 2 家竞品调整了企业版席位阶梯价，正在整理成一页管理层简报草稿。",
        "en-US": "Checked 6 public pricing pages: 2 competitors updated enterprise seat tiers; currently formatting the 1-page executive brief."
      },
      trace: {
        taskId: "task-20261209-102",
        correlationId: "corr-rb-3390",
        httpStatus: 200,
        policyDecision: "ALLOW_READONLY_SEARCH_POOL"
      }
    },
    {
      id: "tsk-103",
      title: { "zh-CN": "同步下午部门例会议程与待办", "en-US": "Sync afternoon team meeting agenda & action items" },
      assistantId: "ast-meeting-sync",
      status: "pending",
      progress: 0,
      updatedAt: "2026-12-09 05:18",
      retryable: false,
      steps: [
        { label: { "zh-CN": "读取今日会议日程", "en-US": "Read today's meeting calendar" }, state: "pending" },
        { label: { "zh-CN": "整理上期未闭环待办", "en-US": "Collect open action items" }, state: "pending" },
        { label: { "zh-CN": "草拟会前提醒", "en-US": "Draft pre-meeting reminder" }, state: "pending" }
      ],
      history: [
        { time: "05:18", note: { "zh-CN": "已排期，预计 08:30 自动启动", "en-US": "Scheduled to start automatically at 08:30" } }
      ],
      trace: {
        taskId: "task-20261209-103",
        correlationId: "corr-mc-7120",
        httpStatus: 202,
        policyDecision: "QUEUED_SCHEDULED_RUN"
      }
    },
    {
      id: "tsk-104",
      title: { "zh-CN": "核对华东供应商年度续约合同", "en-US": "Review East China vendor annual renewal contract" },
      assistantId: "ast-contract-audit",
      status: "failed",
      progress: 50,
      updatedAt: "2026-12-09 05:06",
      retryable: false,
      failureExplanation: {
        "zh-CN": "无法读取外部企业网盘中的合同 PDF：文档连接器授权已过期，系统已按安全策略自动中断读取。",
        "en-US": "Could not read the contract PDF from enterprise drive: Document Connector authorization expired, so access was halted safely."
      },
      nextGuidance: {
        "zh-CN": "请前往「工具与连接」，由管理员完成企业文档连接器的重新授权，再重新运行此任务。",
        "en-US": "Go to Tools & Connections to re-authorize the Enterprise Docs Connector, then run this task again."
      },
      steps: [
        { label: { "zh-CN": "定位续约合同版本", "en-US": "Locate renewal contract version" }, state: "completed" },
        { label: { "zh-CN": "读取附件正文与补充协议", "en-US": "Read contract attachment & addendum" }, state: "failed" },
        { label: { "zh-CN": "输出法务风险核对表", "en-US": "Generate legal risk checklist" }, state: "pending" }
      ],
      history: [
        { time: "05:04", note: { "zh-CN": "开始读取供应商文件夹", "en-US": "Started reading vendor folder" } },
        { time: "05:06", note: { "zh-CN": "文档连接器返回需要重新授权，任务安全停止", "en-US": "Docs Connector requested re-auth; stopped safely" } }
      ],
      trace: {
        taskId: "task-20261209-104",
        correlationId: "corr-ca-9914",
        httpStatus: 401,
        policyDecision: "FAIL_CLOSED_TOKEN_EXPIRED"
      }
    },
    {
      id: "tsk-105",
      title: { "zh-CN": "整理昨日客户常见问题并同步知识库草稿", "en-US": "Compile yesterday's top FAQs into knowledge base draft" },
      assistantId: "ast-support-triage",
      status: "failed",
      progress: 75,
      updatedAt: "2026-12-09 04:42",
      retryable: true,
      failureExplanation: {
        "zh-CN": "最后一步写入草稿时遇到上游模型服务短暂限流，草稿内容已完整保留在本地暂存。",
        "en-US": "Hit a brief rate limit from the upstream model provider while formatting the final FAQ draft; partial draft is safely preserved."
      },
      nextGuidance: {
        "zh-CN": "可直接点击下方「重新尝试」按钮继续完成最后一步，或切换备用模型服务。",
        "en-US": "Click Retry Task below to complete the final step, or switch to a backup provider."
      },
      steps: [
        { label: { "zh-CN": "汇总昨日高频咨询问题", "en-US": "Aggregate top questions" }, state: "completed" },
        { label: { "zh-CN": "合并重复问答", "en-US": "Merge duplicate answers" }, state: "completed" },
        { label: { "zh-CN": "生成知识库标准格式", "en-US": "Format FAQ draft" }, state: "failed" }
      ],
      history: [
        { time: "04:40", note: { "zh-CN": "已完成 18 条问答归类", "en-US": "Grouped 18 Q&A pairs" } },
        { time: "04:42", note: { "zh-CN": "上游限流中断（可重试）", "en-US": "Paused by upstream rate limit (retryable)" } }
      ],
      trace: {
        taskId: "task-20261209-105",
        correlationId: "corr-st-8802",
        httpStatus: 429,
        policyDecision: "RETRYABLE_UPSTREAM_QUOTA"
      }
    },
    {
      id: "tsk-106",
      title: { "zh-CN": "发布前变更摘要与影响核验（版本 2026.12.09）", "en-US": "Pre-release change summary & impact check (2026.12.09)" },
      assistantId: "ast-release-steward",
      status: "completed",
      progress: 100,
      updatedAt: "2026-12-09 04:15",
      retryable: false,
      steps: [
        { label: { "zh-CN": "读取待合并变更文件清单", "en-US": "Inspect pending file changes" }, state: "completed" },
        { label: { "zh-CN": "生成面向业务团队的变更摘要", "en-US": "Write plain-language release summary" }, state: "completed" },
        { label: { "zh-CN": "检查必须的测试与审批门禁", "en-US": "Verify required test & approval gates" }, state: "completed" }
      ],
      history: [
        { time: "04:15", note: { "zh-CN": "核验通过，清单已归档", "en-US": "Checklist passed and archived" } }
      ],
      trace: {
        taskId: "task-20261209-106",
        correlationId: "corr-rs-4012",
        httpStatus: 200,
        policyDecision: "VERIFIED_READONLY_CHECK"
      }
    },
    {
      id: "tsk-107",
      title: { "zh-CN": "生成早间产品周会决策与行动清单", "en-US": "Compile morning product sync decisions & actions" },
      assistantId: "ast-meeting-sync",
      status: "completed",
      progress: 100,
      updatedAt: "2026-12-09 03:50",
      retryable: false,
      steps: [
        { label: { "zh-CN": "提取会议决议", "en-US": "Extract decisions" }, state: "completed" },
        { label: { "zh-CN": "整理责任人与截止日期", "en-US": "Assign owners and due dates" }, state: "completed" }
      ],
      history: [
        { time: "03:50", note: { "zh-CN": "已发送会议纪要草稿给主持人确认", "en-US": "Sent summary draft to meeting host" } }
      ],
      trace: {
        taskId: "task-20261209-107",
        correlationId: "corr-mc-7004",
        httpStatus: 200,
        policyDecision: "COMPLETED_DRAFT_ONLY"
      }
    }
  ];

  var DEMO_CONNECTIONS = [
    {
      id: "conn-openrouter",
      category: "provider",
      name: "OpenRouter",
      role: { "zh-CN": "主推理模型网关服务商", "en-US": "Primary model routing provider" },
      status: "connected",
      credentialPresent: true,
      lastChecked: "2026-12-09 05:30",
      plainNote: {
        "zh-CN": "连接正常，支持对话与结构化任务规划。",
        "en-US": "Connected and ready for conversation and structured planning."
      },
      techDetail: "Provider: OpenRouter · Endpoint: /api/providers/health (Demo placeholder)"
    },
    {
      id: "conn-gemini",
      category: "provider",
      name: "Gemini",
      role: { "zh-CN": "多模态与长文档理解服务", "en-US": "Multimodal & long-context provider" },
      status: "connected",
      credentialPresent: true,
      lastChecked: "2026-12-09 05:30",
      plainNote: {
        "zh-CN": "连接正常，主要负责行业研报与文档分析。",
        "en-US": "Connected and handling research briefs and document synthesis."
      },
      techDetail: "Provider: Gemini · Region: Managed Gateway Secret Ref"
    },
    {
      id: "conn-claude-sonnet",
      category: "model",
      name: "claude-sonnet-4-5",
      role: { "zh-CN": "主力业务推理与文档审查模型", "en-US": "Primary reasoning & compliance review model" },
      status: "connected",
      credentialPresent: true,
      lastChecked: "2026-12-09 05:30",
      plainNote: {
        "zh-CN": "当前响应稳定，正由客服分诊与发布助手使用。",
        "en-US": "Stable response; used by Support Triage and Release Steward."
      },
      techDetail: "Model alias via OpenRouter · Context: 200k"
    },
    {
      id: "conn-search-pool",
      category: "tool",
      name: { "zh-CN": "统一联网检索池（Search Pool）", "en-US": "Unified Web Search Pool" },
      role: { "zh-CN": "只读公开网页检索与链接核验", "en-US": "Read-only public search & citation fetcher" },
      status: "connected",
      credentialPresent: true,
      lastChecked: "2026-12-09 05:25",
      plainNote: {
        "zh-CN": "已连接，采用多源只读搜索池，不修改任何外部页面。",
        "en-US": "Connected in read-only mode across search providers."
      },
      techDetail: "Tool Hub: web_search (Tavily/Exa/Serper/Brave pool)"
    },
    {
      id: "conn-enterprise-docs",
      category: "mcp",
      name: { "zh-CN": "企业文档连接器（Docs MCP）", "en-US": "Enterprise Docs Connector (MCP)" },
      role: { "zh-CN": "读取企业合同与项目资料库", "en-US": "Read enterprise contracts and project files" },
      status: "auth_required",
      credentialPresent: true,
      lastChecked: "2026-12-09 05:06",
      plainNote: {
        "zh-CN": "OAuth 授权已过期，合同审查助手当前无法读取最新合同文档。",
        "en-US": "OAuth authorization expired; Contract Reviewer cannot open new contract files until renewed."
      },
      techDetail: "MCP Connector: docs-mcp · HTTP 401 token_expired · Credential masked"
    },
    {
      id: "conn-feishu-notify",
      category: "tool",
      name: { "zh-CN": "飞书消息与审批推送", "en-US": "Feishu Messaging & Approvals" },
      role: { "zh-CN": "向团队发送会议摘要和审批提醒", "en-US": "Delivers team summaries and approval prompts" },
      status: "connection_error",
      credentialPresent: true,
      lastChecked: "2026-12-09 05:12",
      plainNote: {
        "zh-CN": "近期推送回调握手超时，暂不会自动外发通知；不影响日常工作，但需要管理员复查绑定。",
        "en-US": "Callback handshake timed out; outbound notices are held back safely until reviewed."
      },
      techDetail: "Channel: Feishu webhook · Timeout after 5000ms (Demo error simulation)"
    },
    {
      id: "conn-skill-compliance",
      category: "skill",
      name: { "zh-CN": "法务条款差异比对技能", "en-US": "Legal Clause Diff Skill" },
      role: { "zh-CN": "结构化标出合同缺漏与高风险条文", "en-US": "Highlights missing terms and compliance risks" },
      status: "disconnected",
      credentialPresent: false,
      lastChecked: "2026-12-09 04:00",
      plainNote: {
        "zh-CN": "尚未在本工作空间启用高级外部法务模板库，基础审查功能仍正常可用。",
        "en-US": "Optional external legal template pack is not connected; core review rules remain active."
      },
      techDetail: "Skill Pack: legal-diff-v2 · Not connected"
    }
  ];

  var DEMO_ALERTS = [
    {
      id: "alrt-1",
      severity: "high",
      what: {
        "zh-CN": "企业文档连接器授权已过期，合同读取被安全拦截。",
        "en-US": "Enterprise Docs Connector authorization expired, so contract access was halted."
      },
      affected: {
        "zh-CN": "合同合规审查助手 · 任务「核对华东供应商年度续约合同」",
        "en-US": "Contract Compliance Reviewer · Task \"Review East China vendor annual renewal contract\""
      },
      impact: {
        "zh-CN": "续约合同的风险核对表暂无法生成，其余助手不受影响。",
        "en-US": "The vendor renewal risk checklist cannot finish yet; other assistants are unaffected."
      },
      next: {
        "zh-CN": "前往「工具与连接」查看重新授权步骤，完成后回到任务页继续执行。",
        "en-US": "Open Tools & Connections to review the re-authorization guide, then rerun the task."
      },
      targetPage: "tools",
      targetId: "conn-enterprise-docs",
      resolved: false
    },
    {
      id: "alrt-2",
      severity: "medium",
      what: {
        "zh-CN": "有 1 项客服批量退款草稿等待人工审批确认。",
        "en-US": "1 customer refund draft batch is waiting for human approval."
      },
      affected: {
        "zh-CN": "客服工单分诊助手 · 审批单 APR-2026-091",
        "en-US": "Support Triage Assistant · Approval APR-2026-091"
      },
      impact: {
        "zh-CN": "为防止未经授权的退款或外发，消息会暂存为草稿直到主管批准。",
        "en-US": "Messages stay in draft mode so no unauthorized refund or customer email goes out."
      },
      next: {
        "zh-CN": "点击前往「安全与记录」，在审批记录中核对原因并选择批准或拒绝。",
        "en-US": "Open Security & Activity to review the rationale and approve or reject."
      },
      targetPage: "security",
      targetId: "aud-3",
      resolved: false
    },
    {
      id: "alrt-3",
      severity: "medium",
      what: {
        "zh-CN": "飞书消息通知回调最近一次握手超时，已自动停用自动外发。",
        "en-US": "Feishu notification callback timed out; automatic outbound notices are paused safely."
      },
      affected: {
        "zh-CN": "工具连接「飞书消息与审批推送」",
        "en-US": "Connection \"Feishu Messaging & Approvals\""
      },
      impact: {
        "zh-CN": "会议纪要和提醒仍会在页面内正常生成，只是暂时不会主动推送到群聊。",
        "en-US": "Summaries still generate inside the workspace, but channel push delivery is paused."
      },
      next: {
        "zh-CN": "进入「工具与连接」点击检测连接或检查绑定状态。",
        "en-US": "Visit Tools & Connections to run a connection check or review channel binding."
      },
      targetPage: "tools",
      targetId: "conn-feishu-notify",
      resolved: false
    }
  ];

  var DEMO_AUDIT_RECORDS = [
    {
      id: "aud-1",
      type: "activity",
      actor: { "zh-CN": "客服工单分诊助手", "en-US": "Support Triage Assistant" },
      action: { "zh-CN": "读取早间 24 条客服工单并归类", "en-US": "Read and grouped 24 morning support tickets" },
      when: "2026-12-09 05:22",
      why: {
        "zh-CN": "按每日例行排班筛选退换货优先级",
        "en-US": "Scheduled morning triage to prioritize return inquiries"
      },
      evidence: "task-20261209-101 · Read-only scope",
      approvalState: null,
      techDetails: {
        correlationId: "corr-st-8841",
        ueapRule: "ueap.tickets.read:allow",
        httpStatus: 200,
        latencyNote: "Simulated demo event"
      }
    },
    {
      id: "aud-2",
      type: "security",
      actor: { "zh-CN": "UEAP 安全网关规则", "en-US": "UEAP Policy Guard" },
      action: { "zh-CN": "拦截「企业文档连接器」过期令牌请求", "en-US": "Blocked expired token request on Enterprise Docs Connector" },
      when: "2026-12-09 05:06",
      why: {
        "zh-CN": "凭据授权已到期，系统执行默认拒绝以防未授权读取",
        "en-US": "Authorization expired; enforced fail-closed protection"
      },
      evidence: "HTTP 401 · fail-closed policy",
      approvalState: null,
      techDetails: {
        correlationId: "corr-ca-9914",
        ueapRule: "ueap.connector.oauth:deny_expired",
        httpStatus: 401,
        latencyNote: "No secret logged"
      }
    },
    {
      id: "aud-3",
      type: "approval",
      actor: { "zh-CN": "客服工单分诊助手（提交给 林敏）", "en-US": "Support Triage Assistant (for Min Lin)" },
      action: { "zh-CN": "申请外发 2 份 VIP 退货安抚回复", "en-US": "Requested approval to send 2 VIP return empathy replies" },
      when: "2026-12-09 05:26",
      why: {
        "zh-CN": "涉及对外承诺退货运费减免，需客户运营负责人最终确认",
        "en-US": "Includes shipping fee waiver commitment requiring manager sign-off"
      },
      evidence: "APR-2026-091 · Approval Gate",
      approvalState: "pending",
      techDetails: {
        correlationId: "corr-st-8849",
        ueapRule: "ueap.outbound.reply:require_approval",
        httpStatus: 202,
        latencyNote: "Awaiting explicit owner signature"
      }
    },
    {
      id: "aud-4",
      type: "tool",
      actor: { "zh-CN": "行业研报与简报助手", "en-US": "Research & Briefing Analyst" },
      action: { "zh-CN": "调用 Search Pool 搜索 6 条公开报价页面", "en-US": "Queried Search Pool across 6 public pricing pages" },
      when: "2026-12-09 05:10",
      why: {
        "zh-CN": "采集每周竞品简报所需的公开引用来源",
        "en-US": "Gathering public citations for weekly competitor brief"
      },
      evidence: "Tool Hub: web_search (read-only)",
      approvalState: null,
      techDetails: {
        correlationId: "corr-rb-3390",
        ueapRule: "toolhub.search_pool:allow_readonly",
        httpStatus: 200,
        latencyNote: "Read-only search egress"
      }
    },
    {
      id: "aud-5",
      type: "permission",
      actor: { "zh-CN": "财务运营部 · 许宁", "en-US": "Finance Ops · Ning Xu" },
      action: { "zh-CN": "确认「对账助手」保持零财务写入权限并暂停运行", "en-US": "Confirmed read-only boundary and paused Ledger Helper" },
      when: "2026-12-08 18:30",
      why: {
        "zh-CN": "月末关账期间先核对新版发票规则再恢复",
        "en-US": "Updating month-end invoice rules before resuming"
      },
      evidence: "PERM-2026-044 · Least-privilege lock",
      approvalState: null,
      techDetails: {
        correlationId: "corr-fr-1102",
        ueapRule: "ueap.ledger.write:deny",
        httpStatus: 200,
        latencyNote: "Owner-initiated state transition"
      }
    },
    {
      id: "aud-6",
      type: "approval",
      actor: { "zh-CN": "平台工程组 · 王磊", "en-US": "Platform Eng · Lei Wang" },
      action: { "zh-CN": "批准「发布核验清单 2026.12.09」归档", "en-US": "Approved archival of Release Checklist 2026.12.09" },
      when: "2026-12-09 04:16",
      why: {
        "zh-CN": "确认变更范围明确且回归测试门禁全部通过",
        "en-US": "Confirmed bounded diff scope and passing regression gates"
      },
      evidence: "task-20261209-106 · Signed",
      approvalState: "approved",
      techDetails: {
        correlationId: "corr-rs-4012",
        ueapRule: "ueap.release.checklist:approved",
        httpStatus: 200,
        latencyNote: "Verified archive record"
      }
    }
  ];

  var VARIATION_PRESETS = {
    conservative: {
      temperature: 0.1,
      maxTokens: 1536,
      execMode: "plan",
      note: {
        "zh-CN": "稳健合规型：低发散度，所有外发及变更均先生成人工审批单。",
        "en-US": "Conservative: low variance, mandatory step approval before external writes."
      }
    },
    balanced: {
      temperature: 0.3,
      maxTokens: 2048,
      execMode: "plan",
      note: {
        "zh-CN": "标准均衡型：兼顾业务表达清晰度与受控执行边界。",
        "en-US": "Balanced: clear business phrasing with standard safety checkpoints."
      }
    },
    thorough: {
      temperature: 0.5,
      maxTokens: 4096,
      execMode: "direct",
      note: {
        "zh-CN": "深度审查型：允许更长的多源比对与详尽依据输出。",
        "en-US": "Thorough Audit: expanded token budget for multi-source synthesis."
      }
    }
  };

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  global.CTData = {
    createDemoState: function () {
      return {
        assistants: clone(DEMO_ASSISTANTS),
        tasks: clone(DEMO_TASKS),
        connections: clone(DEMO_CONNECTIONS),
        alerts: clone(DEMO_ALERTS),
        auditRecords: clone(DEMO_AUDIT_RECORDS),
        variations: clone(VARIATION_PRESETS),
        managedEnvRefs: [
          { key: "KV", scope: "Durable / KV namespace binding (Cloudflare Workers)", state: "bound_masked" },
          { key: "CODE_CLAIMS", scope: "Durable Object · branch & task claim lock", state: "bound_masked" },
          { key: "CODE_RUNNER", scope: "Durable Object · isolated verification coordinator", state: "bound_masked" },
          { key: "PROVIDER_SECRETS", scope: "Server-side Secrets Vault (never exposed to browser)", state: "secret_hidden" }
        ]
      };
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
