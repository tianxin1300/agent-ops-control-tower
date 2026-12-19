(function (global) {
  "use strict";

  var I18n = global.CTI18n;
  var Data = global.CTData;
  var Api = global.CTApi;
  if (!I18n || !Data || !Api || typeof document === "undefined") return;

  var MODE_STORAGE_KEY = "om_control_tower_mode";

  function loadMode() {
    try {
      var saved = global.localStorage && global.localStorage.getItem(MODE_STORAGE_KEY);
      return saved === "advanced" ? "advanced" : "simple";
    } catch (e) {
      return "simple";
    }
  }

  function saveMode(mode) {
    try {
      if (global.localStorage) global.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch (e) { /* ignore storage errors */ }
  }

  var demo = Data.createDemoState();
  var drafts = Api.loadDrafts();
  demo.assistants.forEach(function (ast) {
    var d = drafts[ast.id];
    if (d && typeof d === "object") {
      if (typeof d.temperature === "number") ast.temperature = d.temperature;
      if (typeof d.maxTokens === "number") ast.maxTokens = d.maxTokens;
      if (d.execMode === "direct" || d.execMode === "plan") ast.execMode = d.execMode;
      if (d.modelPref) ast.modelPref = d.modelPref;
      if (typeof d.systemPromptText === "string" && d.systemPromptText.trim()) {
        ast.systemPrompt[I18n.getLang()] = d.systemPromptText;
      }
    }
  });

  var state = {
    page: "workbench", // 1. AI Workbench (Default Primary Experience)
    workbenchView: "launchpad", // "launchpad" | "session"
    workbenchGoalInput: "",
    workbenchAssignId: "auto",
    workbenchFollowupInput: "",
    activeSessionTaskId: demo.tasks[0].id,
    mode: loadMode(), // "simple" (default) | "advanced"
    inspectorOpen: loadMode() === "advanced", // Hidden by default in Simple Mode
    inspectorTab: "prompt",
    navOpen: false,
    selectedAssistantId: demo.assistants[0].id,
    selectedTaskId: demo.tasks[0].id,
    assistantFilter: "all",
    assistantQuery: "",
    assistantTaskFilterId: "",
    taskFilter: "all",
    taskQuery: "",
    toolFilter: "all",
    toolQuery: "",
    controlTowerTab: "all", // "all" | "attention" | "audit"
    securityFilter: "all",
    securityQuery: "",
    expandedAuditIds: {},
    gatewayUrl: Api.loadGatewayUrl(),
    gatewayHealth: {
      connected: false,
      mode: "demo",
      status: 0,
      runtime: "standalone-demo",
      checkedAt: ""
    },
    modal: null,
    toastMessage: "",
    toastTimer: 0,
    lastRenderedPage: "workbench"
  };

  function t(key, vars) {
    return I18n.t(key, vars);
  }

  function pick(val) {
    return I18n.pick(val);
  }

  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === undefined || v === null || v === false) return;
        if (k === "className") {
          node.className = v;
        } else if (k === "text") {
          node.textContent = String(v);
        } else if (k.indexOf("on") === 0 && typeof v === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else if (v === true) {
          node.setAttribute(k, "");
        } else {
          node.setAttribute(k, String(v));
        }
      });
    }
    if (children !== undefined && children !== null) {
      var arr = Array.isArray(children) ? children : [children];
      arr.forEach(function (child) {
        if (child === undefined || child === null || child === false) return;
        if (typeof child === "string" || typeof child === "number") {
          node.appendChild(document.createTextNode(String(child)));
        } else {
          node.appendChild(child);
        }
      });
    }
    return node;
  }

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function showToast(msg) {
    state.toastMessage = msg;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    render();
    state.toastTimer = setTimeout(function () {
      state.toastMessage = "";
      render();
    }, 3200);
  }

  function getAssistantById(id) {
    return demo.assistants.find(function (a) { return a.id === id; }) || demo.assistants[0];
  }

  function getTaskById(id) {
    return demo.tasks.find(function (tk) { return tk.id === id; }) || demo.tasks[0];
  }

  function statusMeta(status) {
    switch (status) {
      case "working": return { key: "statusWorking", cls: "ct-status ct-status-ok" };
      case "idle": return { key: "statusIdle", cls: "ct-status" };
      case "needs_attention": return { key: "statusNeedsAttention", cls: "ct-status ct-status-warn" };
      case "paused": return { key: "statusPaused", cls: "ct-status" };
      case "completed": return { key: "statusCompleted", cls: "ct-status ct-status-ok" };
      case "failed": return { key: "statusFailed", cls: "ct-status ct-status-err" };
      case "pending": return { key: "statusPending", cls: "ct-status ct-status-info" };
      case "connected": return { key: "statusConnected", cls: "ct-status ct-status-ok" };
      case "disconnected": return { key: "statusDisconnected", cls: "ct-status" };
      case "auth_required": return { key: "statusAuthRequired", cls: "ct-status ct-status-warn" };
      case "connection_error": return { key: "statusConnectionError", cls: "ct-status ct-status-err" };
      default: return { key: "statusIdle", cls: "ct-status" };
    }
  }

  function renderStatusBadge(status) {
    var meta = statusMeta(status);
    return h("span", { className: meta.cls, text: t(meta.key) });
  }

  function renderDataBadge() {
    if (state.gatewayHealth.connected) {
      return h("span", { className: "ct-status ct-status-ok", text: t("sourceBadgeLive") });
    }
    return h("span", { className: "ct-status ct-status-warn", text: t("sourceBadgeDemo") });
  }

  function renderManagementHead(titleText, descText) {
    return h("div", { className: "ct-page-head" }, [
      h("div", null, [
        h("h2", { text: titleText }),
        h("p", { text: descText })
      ]),
      h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, [
        renderDataBadge(),
        h("button", {
          type: "button",
          className: "ct-btn ct-btn-sm",
          text: t("sourceLearnMore"),
          onClick: function () {
            state.modal = { type: "boundary" };
            render();
          }
        })
      ])
    ]);
  }

  function countSummary() {
    var working = demo.assistants.filter(function (a) { return a.status === "working"; }).length;
    var idle = demo.assistants.filter(function (a) { return a.status === "idle"; }).length;
    var paused = demo.assistants.filter(function (a) { return a.status === "paused"; }).length;
    var attentionAst = demo.assistants.filter(function (a) { return a.status === "needs_attention"; }).length;

    var runningTasks = demo.tasks.filter(function (tk) { return tk.status === "working"; }).length;
    var pendingTasks = demo.tasks.filter(function (tk) { return tk.status === "pending"; }).length;
    var completedTasks = demo.tasks.filter(function (tk) { return tk.status === "completed"; }).length;
    var failedTasks = demo.tasks.filter(function (tk) { return tk.status === "failed"; }).length;

    var openAlerts = demo.alerts.filter(function (al) { return !al.resolved; });
    var pendingApprovals = demo.auditRecords.filter(function (r) { return r.approvalState === "pending"; }).length;
    var connectedConns = demo.connections.filter(function (c) { return c.status === "connected"; }).length;
    var issueConns = demo.connections.filter(function (c) {
      return c.status === "auth_required" || c.status === "connection_error";
    }).length;

    return {
      totalAssistants: demo.assistants.length,
      working: working,
      idle: idle,
      paused: paused,
      attentionAst: attentionAst,
      runningTasks: runningTasks,
      pendingTasks: pendingTasks,
      completedTasks: completedTasks,
      failedTasks: failedTasks,
      totalTasks: demo.tasks.length,
      openAlerts: openAlerts,
      pendingApprovals: pendingApprovals,
      connectedConns: connectedConns,
      totalConns: demo.connections.length,
      issueConns: issueConns
    };
  }

  function matchAssistantForGoal(goalText) {
    if (state.workbenchAssignId && state.workbenchAssignId !== "auto") {
      return getAssistantById(state.workbenchAssignId);
    }
    var low = String(goalText || "").toLowerCase();
    if (low.indexOf("合同") !== -1 || low.indexOf("contract") !== -1 || low.indexOf("合规") !== -1 || low.indexOf("compliance") !== -1) {
      return getAssistantById("ast-contract-audit");
    }
    if (low.indexOf("竞品") !== -1 || low.indexOf("研报") !== -1 || low.indexOf("简报") !== -1 || low.indexOf("pricing") !== -1 || low.indexOf("brief") !== -1) {
      return getAssistantById("ast-research-brief");
    }
    if (low.indexOf("会议") !== -1 || low.indexOf("日程") !== -1 || low.indexOf("meeting") !== -1) {
      return getAssistantById("ast-meeting-sync");
    }
    if (low.indexOf("发布") !== -1 || low.indexOf("release") !== -1) {
      return getAssistantById("ast-release-steward");
    }
    if (low.indexOf("对账") !== -1 || low.indexOf("发票") !== -1 || low.indexOf("ledger") !== -1) {
      return getAssistantById("ast-finance-recon");
    }
    return getAssistantById("ast-support-triage");
  }

  function startWorkbenchGoal(rawGoal) {
    var goal = String(rawGoal || "").trim();
    if (!goal) {
      showToast(t("wbEmptyGoalErr"));
      return;
    }
    var low = goal.toLowerCase();
    if (low.indexOf("审批") !== -1 || low.indexOf("approval") !== -1 || low.indexOf("需要我") !== -1 || low.indexOf("attention") !== -1) {
      state.page = "control-tower";
      state.controlTowerTab = "attention";
      state.workbenchGoalInput = "";
      render();
      return;
    }
    var ast = matchAssistantForGoal(goal);
    var newId = "tsk-" + (demo.tasks.length + 101);
    var newTask = {
      id: newId,
      title: { "zh-CN": goal, "en-US": goal },
      assistantId: ast.id,
      status: "working",
      progress: 35,
      updatedAt: "2026-12-09 05:48",
      retryable: false,
      steps: [
        { label: { "zh-CN": "理解目标并匹配能力与权限范围", "en-US": "Interpret goal & verify permission scope" }, state: "completed" },
        { label: { "zh-CN": "生成工作计划与草稿预览", "en-US": "Prepare work plan & draft output" }, state: "working" },
        { label: { "zh-CN": "等待您的最终确认", "en-US": "Await your final confirmation" }, state: "pending" }
      ],
      history: [
        {
          time: "05:48",
          note: {
            "zh-CN": "在 AI 工作台发起新目标，分配给「" + ast.name["zh-CN"] + "」（演示状态）",
            "en-US": "Started in AI Workbench and assigned to \"" + ast.name["en-US"] + "\" (Demo State)"
          }
        }
      ],
      outputPreview: {
        "zh-CN": "已接收目标「" + goal + "」，正由「" + ast.name["zh-CN"] + "」按只读权限范围梳理首批结果。如需外发消息或修改正式数据，将按策略等待您的明确批准。",
        "en-US": "Accepted goal \"" + goal + "\" for \"" + ast.name["en-US"] + "\" within read-only scope. Any outbound write or approval step will wait for your explicit confirmation."
      },
      trace: {
        taskId: "task-20261209-" + (demo.tasks.length + 101),
        correlationId: "corr-wb-" + (demo.tasks.length + 101),
        httpStatus: 202,
        policyDecision: "DEMO_WORKBENCH_SESSION"
      }
    };
    demo.tasks.unshift(newTask);
    state.selectedAssistantId = ast.id;
    state.selectedTaskId = newId;
    state.activeSessionTaskId = newId;
    state.workbenchView = "session";
    state.workbenchGoalInput = "";
    render();
  }

  /* ==================== 1. AI WORKBENCH (Primary Experience) ==================== */
  function renderWorkbench() {
    var s = countSummary();
    var frag = document.createDocumentFragment();

    if (state.workbenchView === "session") {
      var activeTask = getTaskById(state.activeSessionTaskId);
      var activeAst = getAssistantById(activeTask.assistantId);
      var fillCls = "ct-progress-fill" + (activeTask.status === "failed" ? " is-err" : (activeTask.status === "completed" ? " is-ok" : ""));

      var sessionChildren = [
        h("div", { className: "ct-session-bar" }, [
          h("div", { style: "display:flex;align-items:center;gap:10px;flex-wrap:wrap" }, [
            h("button", {
              type: "button",
              id: "ct-wb-back-btn",
              className: "ct-btn ct-btn-sm",
              text: t("wbBackToLaunchpad"),
              onClick: function () {
                state.workbenchView = "launchpad";
                render();
              }
            }),
            renderStatusBadge(activeTask.status),
            renderDataBadge()
          ]),
          h("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap" }, [
            h("button", {
              type: "button",
              className: "ct-btn ct-btn-sm",
              text: t("wbOpenInTasks"),
              onClick: function () {
                state.page = "tasks";
                state.selectedTaskId = activeTask.id;
                render();
              }
            }),
            h("button", {
              type: "button",
              className: "ct-btn ct-btn-sm",
              text: t("wbInspectSession"),
              onClick: function () {
                state.selectedAssistantId = activeAst.id;
                state.selectedTaskId = activeTask.id;
                state.inspectorOpen = true;
                render();
              }
            })
          ])
        ]),

        h("div", { className: "ct-card" }, [
          h("p", { className: "ct-meta-line", text: t("wbSessionGoalTitle") + " · " + pick(activeAst.name) }),
          h("h2", { style: "margin:0;font-size:18px", text: pick(activeTask.title) }),
          h("div", { className: "ct-progress-track", "aria-hidden": "true" }, [
            h("div", { className: fillCls, style: "width:" + activeTask.progress + "%" })
          ]),
          h("p", {
            className: "ct-meta-line ct-tabular",
            text: t("taskProgress") + " " + activeTask.progress + "% · " + t("taskUpdatedAt") + " " + activeTask.updatedAt
          })
        ]),

        activeTask.status === "failed" && activeTask.failureExplanation
          ? h("div", { className: "ct-callout ct-callout-err" }, [
              h("strong", { text: t("taskFailureReasonTitle") + " " }),
              h("span", { text: pick(activeTask.failureExplanation) }),
              activeTask.nextGuidance ? h("p", {
                style: "margin:8px 0 0",
                text: t("taskNextGuidanceTitle") + ": " + pick(activeTask.nextGuidance)
              }) : null
            ])
          : null,

        h("div", { className: "ct-card" }, [
          h("h3", { style: "margin:0;font-size:14px", text: t("wbSessionPlanTitle") }),
          h("ol", { className: "ct-steps" }, activeTask.steps.map(function (st, idx) {
            return h("li", { className: "ct-step-item" }, [
              h("span", { className: "ct-tabular", text: (idx + 1) + ". " + pick(st.label) }),
              renderStatusBadge(st.state)
            ]);
          }))
        ]),

        h("div", { className: "ct-card" }, [
          h("h3", { style: "margin:0;font-size:14px", text: t("wbSessionOutputTitle") }),
          h("div", {
            className: "ct-session-draft",
            text: activeTask.outputPreview
              ? pick(activeTask.outputPreview)
              : pick(activeTask.history[activeTask.history.length - 1].note)
          }),
          h("p", { className: "ct-meta-line", text: t("wbSessionOutputNote") })
        ]),

        h("form", {
          id: "ct-wb-followup-form",
          className: "ct-command-form",
          onSubmit: function (e) {
            e.preventDefault();
            var txt = state.workbenchFollowupInput.trim();
            if (!txt) return;
            activeTask.history.push({
              time: "05:49",
              note: { "zh-CN": "用户补充要求：" + txt, "en-US": "Follow-up: " + txt }
            });
            activeTask.outputPreview = {
              "zh-CN": "已记录您的补充要求「" + txt + "」，并同步更新演示草稿。",
              "en-US": "Updated working draft in Demo State with your follow-up: \"" + txt + "\"."
            };
            state.workbenchFollowupInput = "";
            showToast(t("wbSessionUpdatedToast"));
          }
        }, [
          h("input", {
            id: "ct-wb-followup-input",
            type: "text",
            className: "ct-command-input",
            value: state.workbenchFollowupInput,
            placeholder: t("wbFollowupPlaceholder"),
            "aria-label": t("wbFollowupPlaceholder"),
            onInput: function (e) { state.workbenchFollowupInput = e.target.value; }
          }),
          h("button", {
            type: "submit",
            className: "ct-btn ct-btn-primary ct-btn-sm",
            text: t("wbFollowupSend")
          })
        ])
      ];

      frag.appendChild(h("div", { className: "ct-session-wrap" }, sessionChildren));
      return frag;
    }

    // Default Calm Centered Launchpad (bolt.new style)
    var starters = [
      { key: "wbStarter1", text: t("wbStarter1") },
      { key: "wbStarter2", text: t("wbStarter2") },
      { key: "wbStarter3", text: t("wbStarter3") },
      { key: "wbStarter4", text: t("wbStarter4") }
    ];

    var centerChildren = [
      h("div", { className: "ct-wb-hero" }, [
        h("p", { className: "ct-wb-kicker", text: state.gatewayHealth.connected ? t("sourceNoteLive") : t("sourceNoteDemo") }),
        h("h2", { className: "ct-launchpad-title", text: t("wbGoalLabel") }),
        h("p", { className: "ct-launchpad-desc", text: t("wbSubtitle") })
      ]),

      h("form", {
        className: "ct-composer-card",
        onSubmit: function (e) {
          e.preventDefault();
          startWorkbenchGoal(state.workbenchGoalInput);
        }
      }, [
        h("textarea", {
          id: "ct-wb-goal-input",
          className: "ct-composer-textarea",
          value: state.workbenchGoalInput,
          placeholder: t("wbGoalPlaceholder"),
          "aria-label": t("wbGoalLabel"),
          onInput: function (e) { state.workbenchGoalInput = e.target.value; }
        }),
        h("div", { className: "ct-composer-footer" }, [
          h("div", { className: "ct-composer-left" }, [
            h("select", {
              id: "ct-wb-assign-select",
              className: "ct-select",
              "aria-label": t("wbAssignLabel"),
              onChange: function (e) { state.workbenchAssignId = e.target.value; }
            }, [
              h("option", { value: "auto", selected: state.workbenchAssignId === "auto", text: t("wbAutoMatch") })
            ].concat(demo.assistants.map(function (ast) {
              return h("option", {
                value: ast.id,
                selected: state.workbenchAssignId === ast.id,
                text: pick(ast.name)
              });
            }))),
            h("button", {
              type: "button",
              className: "ct-btn ct-btn-sm",
              text: t("wbOpenInspectorBtn"),
              onClick: function () {
                state.inspectorOpen = true;
                render();
              }
            })
          ]),
          h("div", { className: "ct-composer-right" }, [
            h("button", {
              type: "submit",
              id: "ct-wb-start-btn",
              className: "ct-btn ct-btn-primary",
              text: t("wbStartBtn")
            })
          ])
        ])
      ]),

      h("div", { className: "ct-starter-row", role: "group", "aria-label": t("wbQuickStartersTitle") }, starters.map(function (st) {
        return h("button", {
          type: "button",
          className: "ct-starter-btn",
          text: st.text,
          onClick: function () { startWorkbenchGoal(st.text); }
        });
      }))
    ];

    if (s.openAlerts.length > 0) {
      centerChildren.push(h("div", { className: "ct-context-notice" }, [
        h("span", { text: t("wbAttentionNotice", { count: s.openAlerts.length }) }),
        h("button", {
          type: "button",
          className: "ct-btn ct-btn-sm",
          text: t("wbGoControlTower"),
          onClick: function () {
            state.page = "control-tower";
            state.controlTowerTab = "attention";
            render();
          }
        })
      ]));
    }

    // Contextual Elements: Recent Work & Available Assistants (calm list, not KPI dashboard)
    var recentTasks = demo.tasks.slice(0, 4);
    var readyAssistants = demo.assistants.slice(0, 4);

    centerChildren.push(h("section", { className: "ct-context-grid" }, [
      h("div", { className: "ct-context-panel" }, [
        h("div", { className: "ct-context-head" }, [
          h("h3", { text: t("wbRecentWorkTitle") }),
          h("button", {
            type: "button",
            className: "ct-link-btn",
            text: t("wbRecentWorkViewAll"),
            onClick: function () {
              state.page = "tasks";
              render();
            }
          })
        ]),
        h("div", { className: "ct-context-list" }, recentTasks.map(function (tk) {
          var ast = getAssistantById(tk.assistantId);
          return h("div", { className: "ct-context-item" }, [
            h("div", { className: "ct-context-item-main" }, [
              h("p", { className: "ct-context-item-title", text: pick(tk.title) }),
              h("p", {
                className: "ct-context-item-meta ct-tabular",
                text: pick(ast.name) + " · " + tk.progress + "% · " + tk.updatedAt
              })
            ]),
            h("div", { style: "display:flex;align-items:center;gap:8px;flex-shrink:0" }, [
              renderStatusBadge(tk.status),
              h("button", {
                type: "button",
                className: "ct-btn ct-btn-sm",
                text: t("btnOpenWorkbenchSession"),
                onClick: function () {
                  state.activeSessionTaskId = tk.id;
                  state.selectedTaskId = tk.id;
                  state.selectedAssistantId = tk.assistantId;
                  state.workbenchView = "session";
                  render();
                }
              })
            ])
          ]);
        }))
      ]),

      h("div", { className: "ct-context-panel" }, [
        h("div", { className: "ct-context-head" }, [
          h("h3", { text: t("wbAvailableAssistantsTitle") }),
          h("button", {
            type: "button",
            className: "ct-link-btn",
            text: t("wbAvailableAssistantsViewAll"),
            onClick: function () {
              state.page = "assistants";
              render();
            }
          })
        ]),
        h("div", { className: "ct-context-list" }, readyAssistants.map(function (ast) {
          return h("div", { className: "ct-context-item" }, [
            h("div", { className: "ct-context-item-main" }, [
              h("p", { className: "ct-context-item-title", text: pick(ast.name) }),
              h("p", { className: "ct-context-item-meta", text: pick(ast.purpose) })
            ]),
            h("div", { style: "display:flex;align-items:center;gap:8px;flex-shrink:0" }, [
              renderStatusBadge(ast.status),
              h("button", {
                type: "button",
                className: "ct-btn ct-btn-sm",
                text: t("wbAssignToAssistant"),
                onClick: function () {
                  state.workbenchAssignId = ast.id;
                  state.selectedAssistantId = ast.id;
                  render();
                  var inputEl = document.getElementById("ct-wb-goal-input");
                  if (inputEl) inputEl.focus();
                }
              })
            ])
          ]);
        }))
      ])
    ]));

    frag.appendChild(h("div", { className: "ct-wb-center" }, centerChildren));
    return frag;
  }

  /* ==================== 2. AGENT MANAGEMENT ==================== */
  function renderAssistants() {
    var frag = document.createDocumentFragment();
    frag.appendChild(renderManagementHead(t("navAssistants"), t("assistantsPurpose")));

    var filters = [
      { id: "all", label: t("filterAll") },
      { id: "working", label: t("statusWorking") },
      { id: "idle", label: t("statusIdle") },
      { id: "needs_attention", label: t("statusNeedsAttention") },
      { id: "paused", label: t("statusPaused") }
    ];

    frag.appendChild(h("div", { className: "ct-toolbar" }, [
      h("div", { className: "ct-filter-tabs", role: "group", "aria-label": t("navAssistants") }, filters.map(function (f) {
        return h("button", {
          type: "button",
          className: "ct-filter-tab",
          "aria-pressed": state.assistantFilter === f.id ? "true" : "false",
          text: f.label,
          onClick: function () {
            state.assistantFilter = f.id;
            render();
          }
        });
      })),
      h("input", {
        id: "ct-search-assistants",
        type: "search",
        className: "ct-search",
        value: state.assistantQuery,
        placeholder: t("assistantsSearchPlaceholder"),
        "aria-label": t("assistantsSearchPlaceholder"),
        onInput: function (e) {
          state.assistantQuery = e.target.value;
          render();
        }
      })
    ]));

    var q = state.assistantQuery.trim().toLowerCase();
    var items = demo.assistants.filter(function (a) {
      if (state.assistantFilter !== "all" && a.status !== state.assistantFilter) return false;
      if (!q) return true;
      return (
        pick(a.name).toLowerCase().indexOf(q) !== -1 ||
        pick(a.purpose).toLowerCase().indexOf(q) !== -1 ||
        pick(a.owner).toLowerCase().indexOf(q) !== -1
      );
    });

    if (items.length === 0) {
      frag.appendChild(h("div", { className: "ct-empty" }, [
        h("h3", { text: t("assistantsEmptyTitle") }),
        h("p", { text: t("assistantsEmptyDesc") }),
        h("button", {
          type: "button",
          className: "ct-btn ct-btn-primary",
          text: t("btnResetFilters"),
          onClick: function () {
            state.assistantFilter = "all";
            state.assistantQuery = "";
            render();
          }
        })
      ]));
      return frag;
    }

    frag.appendChild(h("div", { className: "ct-assistant-grid" }, items.map(function (ast) {
      var isPaused = ast.status === "paused";
      return h("article", { className: "ct-card" }, [
        h("div", { className: "ct-assistant-top" }, [
          h("div", { className: "ct-assistant-id" }, [
            h("div", { className: "ct-avatar", "aria-hidden": "true", text: ast.avatarCode }),
            h("div", null, [
              h("h3", { className: "ct-assistant-name", text: pick(ast.name) }),
              h("p", {
                className: "ct-meta-line",
                text: pick(ast.owner) + " · " + t("assistantVersion") + " " + ast.version
              })
            ])
          ]),
          renderStatusBadge(ast.status)
        ]),
        h("p", { className: "ct-desc", text: pick(ast.purpose) }),
        h("dl", { className: "ct-kv-list" }, [
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("assistantCurrentTask") }),
            h("dd", { text: ast.currentTaskTitle ? pick(ast.currentTaskTitle) : t("assistantNoCurrentTask") })
          ]),
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("assistantCapabilities") }),
            h("dd", { text: ast.capabilities.map(pick).join(" · ") })
          ]),
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("assistantPermissions") }),
            h("dd", { text: pick(ast.permissions) })
          ]),
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("assistantRecentActivity") }),
            h("dd", { text: pick(ast.recentActivity) })
          ])
        ]),
        h("div", { className: "ct-actions-row" }, [
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-primary ct-btn-sm",
            text: t("btnStartInWorkbench"),
            onClick: function () {
              state.page = "workbench";
              state.workbenchView = "launchpad";
              state.workbenchAssignId = ast.id;
              state.selectedAssistantId = ast.id;
              render();
            }
          }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: t("btnViewDetails"),
            onClick: function () {
              state.modal = { type: "assistant", assistantId: ast.id };
              render();
            }
          }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: isPaused ? t("btnResume") : t("btnPause"),
            onClick: function () {
              if (isPaused) {
                ast.status = ast.currentTaskId ? "working" : "idle";
                showToast(t("toastResumed", { name: pick(ast.name) }));
              } else {
                ast.status = "paused";
                showToast(t("toastPaused", { name: pick(ast.name) }));
              }
            }
          }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: t("btnConfigure"),
            onClick: function () {
              state.selectedAssistantId = ast.id;
              state.inspectorOpen = true;
              state.inspectorTab = "prompt";
              render();
            }
          }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: t("btnViewTasks"),
            onClick: function () {
              state.page = "tasks";
              state.taskFilter = "all";
              state.assistantTaskFilterId = ast.id;
              var related = demo.tasks.find(function (tk) { return tk.assistantId === ast.id; });
              if (related) state.selectedTaskId = related.id;
              render();
            }
          })
        ])
      ]);
    })));

    return frag;
  }

  /* ==================== 3. TASK CENTER ==================== */
  function renderTasks() {
    var frag = document.createDocumentFragment();
    frag.appendChild(renderManagementHead(t("navTasks"), t("tasksPurpose")));

    var filters = [
      { id: "all", label: t("filterAll") },
      { id: "working", label: t("tasksFilterRunning") },
      { id: "pending", label: t("tasksFilterPending") },
      { id: "completed", label: t("tasksFilterCompleted") },
      { id: "failed", label: t("tasksFilterFailed") }
    ];

    frag.appendChild(h("div", { className: "ct-toolbar" }, [
      h("div", { className: "ct-filter-tabs", role: "group", "aria-label": t("navTasks") }, filters.map(function (f) {
        return h("button", {
          type: "button",
          className: "ct-filter-tab",
          "aria-pressed": state.taskFilter === f.id && !state.assistantTaskFilterId ? "true" : "false",
          text: f.label,
          onClick: function () {
            state.taskFilter = f.id;
            state.assistantTaskFilterId = "";
            render();
          }
        });
      })),
      h("input", {
        id: "ct-search-tasks",
        type: "search",
        className: "ct-search",
        value: state.taskQuery,
        placeholder: t("tasksSearchPlaceholder"),
        "aria-label": t("tasksSearchPlaceholder"),
        onInput: function (e) {
          state.taskQuery = e.target.value;
          render();
        }
      })
    ]));

    var q = state.taskQuery.trim().toLowerCase();
    var filtered = demo.tasks.filter(function (tk) {
      if (state.assistantTaskFilterId && tk.assistantId !== state.assistantTaskFilterId) return false;
      if (state.taskFilter !== "all" && tk.status !== state.taskFilter) return false;
      if (!q) return true;
      var ast = getAssistantById(tk.assistantId);
      return (
        pick(tk.title).toLowerCase().indexOf(q) !== -1 ||
        pick(ast.name).toLowerCase().indexOf(q) !== -1
      );
    });

    if (filtered.length === 0) {
      frag.appendChild(h("div", { className: "ct-empty" }, [
        h("h3", { text: t("tasksEmptyTitle") }),
        h("p", { text: t("tasksEmptyDesc") }),
        h("button", {
          type: "button",
          className: "ct-btn ct-btn-primary",
          text: t("btnResetFilters"),
          onClick: function () {
            state.taskFilter = "all";
            state.taskQuery = "";
            state.assistantTaskFilterId = "";
            render();
          }
        })
      ]));
      return frag;
    }

    var activeTask = filtered.find(function (tk) { return tk.id === state.selectedTaskId; }) || filtered[0];
    state.selectedTaskId = activeTask.id;
    var activeAst = getAssistantById(activeTask.assistantId);

    var listEl = h("div", { className: "ct-task-list" }, filtered.map(function (tk) {
      var ast = getAssistantById(tk.assistantId);
      var fillCls = "ct-progress-fill" + (tk.status === "failed" ? " is-err" : (tk.status === "completed" ? " is-ok" : ""));
      return h("button", {
        type: "button",
        className: "ct-task-row",
        "aria-selected": tk.id === activeTask.id ? "true" : "false",
        onClick: function () {
          state.selectedTaskId = tk.id;
          render();
        }
      }, [
        h("div", { className: "ct-task-row-head" }, [
          h("h3", { className: "ct-task-title", text: pick(tk.title) }),
          renderStatusBadge(tk.status)
        ]),
        h("p", {
          className: "ct-meta-line ct-tabular",
          text: pick(ast.name) + " · " + tk.progress + "% · " + tk.updatedAt
        }),
        h("div", { className: "ct-progress-track", "aria-hidden": "true" }, [
          h("div", { className: fillCls, style: "width:" + tk.progress + "%" })
        ])
      ]);
    }));

    var detailChildren = [
      h("div", { className: "ct-assistant-top" }, [
        h("div", null, [
          h("h3", { className: "ct-assistant-name", text: pick(activeTask.title) }),
          h("p", {
            className: "ct-meta-line ct-tabular",
            text: t("taskAssignedTo") + ": " + pick(activeAst.name) + " · " + t("taskUpdatedAt") + ": " + activeTask.updatedAt
          })
        ]),
        renderStatusBadge(activeTask.status)
      ])
    ];

    if (activeTask.status === "failed" && activeTask.failureExplanation) {
      detailChildren.push(h("div", { className: "ct-callout ct-callout-err" }, [
        h("strong", { text: t("taskFailureReasonTitle") + " " }),
        h("span", { text: pick(activeTask.failureExplanation) }),
        activeTask.nextGuidance ? h("p", {
          style: "margin:8px 0 0",
          text: t("taskNextGuidanceTitle") + ": " + pick(activeTask.nextGuidance)
        }) : null
      ]));
    }

    detailChildren.push(h("div", null, [
      h("h4", { style: "margin:0 0 8px;font-size:13px", text: t("taskWorkflowTitle") }),
      h("ol", { className: "ct-steps" }, activeTask.steps.map(function (step, idx) {
        return h("li", { className: "ct-step-item" }, [
          h("span", { className: "ct-tabular", text: (idx + 1) + ". " + pick(step.label) }),
          renderStatusBadge(step.state)
        ]);
      }))
    ]));

    detailChildren.push(h("div", null, [
      h("h4", { style: "margin:0 0 8px;font-size:13px", text: t("taskHistoryTitle") }),
      h("ul", { className: "ct-steps" }, activeTask.history.map(function (entry) {
        return h("li", { className: "ct-step-item" }, [
          h("span", { text: pick(entry.note) }),
          h("span", { className: "ct-meta-line ct-tabular", text: entry.time })
        ]);
      }))
    ]));

    var detailActions = [
      h("button", {
        type: "button",
        className: "ct-btn ct-btn-sm",
        text: t("btnOpenWorkbenchSession"),
        onClick: function () {
          state.page = "workbench";
          state.workbenchView = "session";
          state.activeSessionTaskId = activeTask.id;
          state.selectedAssistantId = activeTask.assistantId;
          render();
        }
      })
    ];

    if (activeTask.status === "failed") {
      if (activeTask.retryable) {
        detailActions.unshift(h("button", {
          type: "button",
          className: "ct-btn ct-btn-primary ct-btn-sm",
          text: t("btnRetryTask"),
          onClick: function () {
            activeTask.status = "working";
            activeTask.progress = 80;
            activeTask.steps.forEach(function (st) {
              if (st.state === "failed") st.state = "working";
            });
            activeTask.history.push({
              time: "05:49",
              note: {
                "zh-CN": "操作员在任务中心触发重试（演示状态）",
                "en-US": "Operator triggered retry from Task Center (Demo State)"
              }
            });
            showToast(t("toastRetried", { title: pick(activeTask.title) }));
          }
        }));
      } else {
        detailActions.push(h("span", { className: "ct-meta-line", text: t("taskRetryUnsupported") }));
      }
    }

    detailChildren.push(h("div", { className: "ct-actions-row" }, detailActions));

    if (state.mode === "advanced" && activeTask.trace) {
      detailChildren.push(h("div", { className: "ct-tech-box" }, [
        h("div", { text: "task_id: " + activeTask.trace.taskId }),
        h("div", { text: "correlation_id: " + activeTask.trace.correlationId }),
        h("div", { text: "http_status: " + activeTask.trace.httpStatus }),
        h("div", { text: "policy: " + activeTask.trace.policyDecision })
      ]));
    }

    var detailEl = h("aside", { className: "ct-card", "aria-label": t("taskWorkflowTitle") }, detailChildren);
    frag.appendChild(h("div", { className: "ct-task-layout" }, [listEl, detailEl]));
    return frag;
  }

  /* ==================== 4. CAPABILITY CENTER ==================== */
  function categoryLabel(cat) {
    switch (cat) {
      case "provider": return t("catProvider");
      case "model": return t("catModel");
      case "tool": return t("catTool");
      case "mcp": return t("catMcp");
      case "skill": return t("catSkill");
      default: return cat;
    }
  }

  function renderCapabilities() {
    var frag = document.createDocumentFragment();
    frag.appendChild(renderManagementHead(t("navCapabilities"), t("capabilitiesPurpose")));

    var cats = [
      { id: "all", label: t("toolsCatAll") },
      { id: "provider", label: t("toolsCatProvider") },
      { id: "model", label: t("toolsCatModel") },
      { id: "tool", label: t("toolsCatTool") },
      { id: "mcp", label: t("toolsCatMcp") },
      { id: "skill", label: t("toolsCatSkill") }
    ];

    frag.appendChild(h("div", { className: "ct-toolbar" }, [
      h("div", { className: "ct-filter-tabs", role: "group", "aria-label": t("navCapabilities") }, cats.map(function (c) {
        return h("button", {
          type: "button",
          className: "ct-filter-tab",
          "aria-pressed": state.toolFilter === c.id ? "true" : "false",
          text: c.label,
          onClick: function () {
            state.toolFilter = c.id;
            render();
          }
        });
      })),
      h("input", {
        id: "ct-search-tools",
        type: "search",
        className: "ct-search",
        value: state.toolQuery,
        placeholder: t("toolsSearchPlaceholder"),
        "aria-label": t("toolsSearchPlaceholder"),
        onInput: function (e) {
          state.toolQuery = e.target.value;
          render();
        }
      })
    ]));

    var q = state.toolQuery.trim().toLowerCase();
    var items = demo.connections.filter(function (cn) {
      if (state.toolFilter !== "all" && cn.category !== state.toolFilter) return false;
      if (!q) return true;
      return (
        pick(cn.name).toLowerCase().indexOf(q) !== -1 ||
        pick(cn.role).toLowerCase().indexOf(q) !== -1 ||
        pick(cn.plainNote).toLowerCase().indexOf(q) !== -1
      );
    });

    if (items.length === 0) {
      frag.appendChild(h("div", { className: "ct-empty" }, [
        h("h3", { text: t("toolsEmptyTitle") }),
        h("p", { text: t("toolsEmptyDesc") }),
        h("button", {
          type: "button",
          className: "ct-btn ct-btn-primary",
          text: t("btnResetFilters"),
          onClick: function () {
            state.toolFilter = "all";
            state.toolQuery = "";
            render();
          }
        })
      ]));
      return frag;
    }

    var tbody = h("tbody", null, items.map(function (cn) {
      var noteChildren = [
        h("div", { text: pick(cn.plainNote) }),
        h("div", {
          className: "ct-meta-line",
          style: "margin-top:4px",
          text: t("toolCredentialLabel") + ": " + (cn.credentialPresent ? t("toolCredentialSafe") : t("toolCredentialMissing"))
        }),
        h("div", {
          className: "ct-meta-line ct-tabular",
          text: t("toolLastChecked") + ": " + cn.lastChecked
        })
      ];
      if (state.mode === "advanced") {
        noteChildren.push(h("div", { className: "ct-tech-box", text: cn.techDetail }));
      }
      return h("tr", null, [
        h("td", { text: categoryLabel(cn.category) }),
        h("td", null, [
          h("strong", { text: pick(cn.name) }),
          h("div", { className: "ct-meta-line", text: pick(cn.role) })
        ]),
        h("td", null, renderStatusBadge(cn.status)),
        h("td", null, noteChildren),
        h("td", null, h("div", { style: "display:flex;gap:6px;flex-wrap:wrap" }, [
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: t("btnTestConnection"),
            onClick: function () {
              cn.lastChecked = "2026-12-09 05:49";
              showToast(state.gatewayHealth.connected
                ? t("toastConnTestedLive", { name: pick(cn.name) })
                : t("toastConnTestedDemo", { name: pick(cn.name) }));
            }
          }),
          (cn.status === "auth_required" || cn.status === "connection_error")
            ? h("button", {
                type: "button",
                className: "ct-btn ct-btn-sm",
                text: t("btnReauthGuide"),
                onClick: function () {
                  state.modal = { type: "reauth", connectionName: pick(cn.name) };
                  render();
                }
              })
            : null,
          state.mode === "advanced"
            ? h("button", {
                type: "button",
                className: "ct-btn ct-btn-sm",
                text: t("btnInspectCapability"),
                onClick: function () {
                  state.inspectorOpen = true;
                  state.inspectorTab = "providers";
                  render();
                }
              })
            : null
        ]))
      ]);
    }));

    frag.appendChild(h("div", { className: "ct-table-wrap" }, [
      h("table", { className: "ct-table" }, [
        h("thead", null, h("tr", null, [
          h("th", { text: t("connectionCategoryCol") }),
          h("th", { text: t("connectionNameCol") }),
          h("th", { text: t("connectionStatusCol") }),
          h("th", { text: t("connectionNoteCol") }),
          h("th", { text: t("connectionActionCol") })
        ])),
        tbody
      ])
    ]));

    return frag;
  }

  /* ==================== 5. OPERATIONS CONTROL TOWER (Governance, Overview & Audit) ==================== */
  function recordTypeLabel(type) {
    switch (type) {
      case "activity": return t("typeActivity");
      case "permission": return t("typePermission");
      case "approval": return t("typeApproval");
      case "tool": return t("typeTool");
      case "security": return t("typeSecurity");
      default: return type;
    }
  }

  function renderControlTower() {
    var s = countSummary();
    var frag = document.createDocumentFragment();
    frag.appendChild(renderManagementHead(t("navControlTower"), t("controlTowerPurpose")));

    var subTabs = [
      { id: "all", label: t("ctTabAll") },
      { id: "attention", label: t("ctTabAttention") },
      { id: "audit", label: t("ctTabAudit") }
    ];

    frag.appendChild(h("div", { className: "ct-filter-tabs", role: "group", "aria-label": t("navControlTower") }, subTabs.map(function (tb) {
      return h("button", {
        type: "button",
        className: "ct-filter-tab",
        "aria-pressed": state.controlTowerTab === tb.id ? "true" : "false",
        text: tb.label,
        onClick: function () {
          state.controlTowerTab = tb.id;
          render();
        }
      });
    })));

    if (state.controlTowerTab === "all") {
      var cards = [
        {
          q: t("qAssistants"),
          val: s.totalAssistants,
          label: t("cardTotalAssistants"),
          meta: t("cardTotalAssistantsMeta", { working: s.working, idle: s.idle, paused: s.paused }),
          badge: null
        },
        {
          q: t("qActiveTasks"),
          val: s.runningTasks,
          label: t("cardActiveTasks"),
          meta: t("cardActiveTasksMeta", { pending: s.pendingTasks, total: s.totalTasks }),
          badge: "working"
        },
        {
          q: t("qCompletedToday"),
          val: s.completedTasks,
          label: t("cardCompletedToday"),
          meta: t("cardCompletedTodayMeta"),
          badge: "completed"
        },
        {
          q: t("qProblems"),
          val: s.openAlerts.length,
          label: t("cardIssues"),
          meta: t("cardIssuesMeta", { urgent: s.openAlerts.length }),
          badge: s.openAlerts.length > 0 ? "needs_attention" : "completed"
        },
        {
          q: t("qConnections"),
          val: s.connectedConns + " / " + s.totalConns,
          label: t("cardConnections"),
          meta: t("cardConnectionsMeta", { healthy: s.connectedConns, total: s.totalConns }),
          badge: s.issueConns > 0 ? "needs_attention" : "connected"
        }
      ];

      frag.appendChild(h("section", { className: "ct-kpi-grid", "aria-label": t("ctTabAll") }, cards.map(function (c) {
        return h("article", { className: "ct-kpi-card" }, [
          h("div", null, [
            h("p", { className: "ct-kpi-question", text: c.q }),
            h("p", { className: "ct-kpi-value ct-tabular", text: c.val })
          ]),
          h("div", null, [
            h("p", { className: "ct-kpi-label", text: c.label }),
            h("p", { className: "ct-kpi-meta", text: c.meta })
          ]),
          c.badge ? h("div", null, renderStatusBadge(c.badge)) : null
        ]);
      })));
    }

    if (state.controlTowerTab === "all" || state.controlTowerTab === "attention") {
      frag.appendChild(h("div", { className: "ct-section-head", id: "ct-attention-section" }, [
        h("div", null, [
          h("h2", { text: t("attentionTitle") }),
          h("p", { text: t("attentionSubtitle") })
        ]),
        renderDataBadge()
      ]));

      if (s.openAlerts.length === 0) {
        frag.appendChild(h("div", { className: "ct-empty" }, [
          h("h3", { text: t("attentionEmptyTitle") }),
          h("p", { text: t("attentionEmptyDesc") })
        ]));
      } else {
        frag.appendChild(h("div", { className: "ct-alert-list" }, s.openAlerts.map(function (al) {
          var actionTextKey = al.targetPage === "tools"
            ? "attentionActionOpenConn"
            : (al.targetPage === "security" ? "attentionActionOpenSecurity" : "attentionActionOpenTask");
          return h("article", { className: "ct-alert-card" }, [
            h("div", { className: "ct-alert-head" }, [
              renderStatusBadge("needs_attention"),
              h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
                h("button", {
                  type: "button",
                  className: "ct-btn ct-btn-primary ct-btn-sm",
                  text: t(actionTextKey),
                  onClick: function () {
                    if (al.targetPage === "tools") {
                      state.page = "capabilities";
                    } else if (al.targetPage === "security") {
                      state.controlTowerTab = "audit";
                      state.securityFilter = "approval";
                    } else {
                      state.page = "tasks";
                    }
                    render();
                  }
                }),
                state.mode === "advanced" ? h("button", {
                  type: "button",
                  className: "ct-btn ct-btn-sm",
                  text: t("attentionActionInspect"),
                  onClick: function () {
                    state.inspectorOpen = true;
                    state.inspectorTab = "diagnostics";
                    render();
                  }
                }) : null
              ])
            ]),
            h("dl", { className: "ct-alert-grid" }, [
              h("div", { className: "ct-alert-field" }, [
                h("dt", { text: t("attentionWhatLabel") }),
                h("dd", { text: pick(al.what) })
              ]),
              h("div", { className: "ct-alert-field" }, [
                h("dt", { text: t("attentionAffectedLabel") }),
                h("dd", { text: pick(al.affected) })
              ]),
              h("div", { className: "ct-alert-field" }, [
                h("dt", { text: t("attentionImpactLabel") }),
                h("dd", { text: pick(al.impact) })
              ]),
              h("div", { className: "ct-alert-field" }, [
                h("dt", { text: t("attentionNextLabel") }),
                h("dd", { text: pick(al.next) })
              ])
            ])
          ]);
        })));
      }
    }

    if (state.controlTowerTab === "all" || state.controlTowerTab === "audit") {
      frag.appendChild(h("div", { className: "ct-section-head" }, [
        h("div", null, [
          h("h2", { text: t("securitySectionTitle") }),
          h("p", { text: t("securitySectionSubtitle") })
        ])
      ]));

      var secFilters = [
        { id: "all", label: t("secFilterAll") },
        { id: "approval", label: t("secFilterApproval") },
        { id: "security", label: t("secFilterSecurity") },
        { id: "permission", label: t("secFilterPermission") },
        { id: "tool", label: t("secFilterTool") },
        { id: "activity", label: t("secFilterActivity") }
      ];

      frag.appendChild(h("div", { className: "ct-toolbar" }, [
        h("div", { className: "ct-filter-tabs", role: "group", "aria-label": t("securitySectionTitle") }, secFilters.map(function (f) {
          return h("button", {
            type: "button",
            className: "ct-filter-tab",
            "aria-pressed": state.securityFilter === f.id ? "true" : "false",
            text: f.label,
            onClick: function () {
              state.securityFilter = f.id;
              render();
            }
          });
        })),
        h("input", {
          id: "ct-search-security",
          type: "search",
          className: "ct-search",
          value: state.securityQuery,
          placeholder: t("secSearchPlaceholder"),
          "aria-label": t("secSearchPlaceholder"),
          onInput: function (e) {
            state.securityQuery = e.target.value;
            render();
          }
        })
      ]));

      var q = state.securityQuery.trim().toLowerCase();
      var records = demo.auditRecords.filter(function (rec) {
        if (state.securityFilter !== "all" && rec.type !== state.securityFilter) return false;
        if (!q) return true;
        return (
          pick(rec.actor).toLowerCase().indexOf(q) !== -1 ||
          pick(rec.action).toLowerCase().indexOf(q) !== -1 ||
          pick(rec.why).toLowerCase().indexOf(q) !== -1
        );
      });

      if (records.length === 0) {
        frag.appendChild(h("div", { className: "ct-empty" }, [
          h("h3", { text: t("secEmptyTitle") }),
          h("p", { text: t("secEmptyDesc") }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-primary",
            text: t("btnResetFilters"),
            onClick: function () {
              state.securityFilter = "all";
              state.securityQuery = "";
              render();
            }
          })
        ]));
      } else {
        frag.appendChild(h("div", { className: "ct-alert-list" }, records.map(function (rec) {
          var approvalBadge = null;
          if (rec.approvalState === "pending") {
            approvalBadge = h("span", { className: "ct-status ct-status-warn", text: t("secApprovalPending") });
          } else if (rec.approvalState === "approved") {
            approvalBadge = h("span", { className: "ct-status ct-status-ok", text: t("secApprovalApproved") });
          } else if (rec.approvalState === "rejected") {
            approvalBadge = h("span", { className: "ct-status ct-status-err", text: t("secApprovalRejected") });
          }

          var isExpanded = Boolean(state.expandedAuditIds[rec.id]);
          var actions = [];
          if (rec.approvalState === "pending") {
            actions.push(h("button", {
              type: "button",
              className: "ct-btn ct-btn-primary ct-btn-sm",
              text: t("btnApprove"),
              onClick: function () {
                rec.approvalState = "approved";
                demo.alerts.forEach(function (al) {
                  if (al.targetId === rec.id) al.resolved = true;
                });
                showToast(t("toastApproved"));
              }
            }));
            actions.push(h("button", {
              type: "button",
              className: "ct-btn ct-btn-danger ct-btn-sm",
              text: t("btnReject"),
              onClick: function () {
                rec.approvalState = "rejected";
                demo.alerts.forEach(function (al) {
                  if (al.targetId === rec.id) al.resolved = true;
                });
                showToast(t("toastRejected"));
              }
            }));
          }
          if (state.mode === "advanced") {
            actions.push(h("button", {
              type: "button",
              className: "ct-btn ct-btn-sm",
              text: isExpanded ? t("btnCollapseTech") : t("btnExpandTech"),
              onClick: function () {
                state.expandedAuditIds[rec.id] = !isExpanded;
                render();
              }
            }));
          }

          return h("article", { className: "ct-card" }, [
            h("div", { className: "ct-assistant-top" }, [
              h("div", null, [
                h("p", {
                  className: "ct-meta-line ct-tabular",
                  text: recordTypeLabel(rec.type) + " · " + rec.when
                }),
                h("h3", { className: "ct-assistant-name", text: pick(rec.action) })
              ]),
              approvalBadge || h("span", { className: "ct-status", text: recordTypeLabel(rec.type) })
            ]),
            h("dl", { className: "ct-alert-grid" }, [
              h("div", { className: "ct-alert-field" }, [
                h("dt", { text: t("secWho") }),
                h("dd", { text: pick(rec.actor) })
              ]),
              h("div", { className: "ct-alert-field" }, [
                h("dt", { text: t("secWhen") }),
                h("dd", { className: "ct-tabular", text: rec.when })
              ]),
              h("div", { className: "ct-alert-field" }, [
                h("dt", { text: t("secWhy") }),
                h("dd", { text: pick(rec.why) })
              ]),
              h("div", { className: "ct-alert-field" }, [
                h("dt", { text: t("secEvidence") }),
                h("dd", { className: "ct-mono", text: rec.evidence })
              ])
            ]),
            actions.length ? h("div", { className: "ct-actions-row" }, actions) : null,
            (state.mode === "advanced" && isExpanded)
              ? h("div", { className: "ct-tech-box" }, [
                  h("div", { text: "correlation_id: " + rec.techDetails.correlationId }),
                  h("div", { text: "ueap_rule: " + rec.techDetails.ueapRule }),
                  h("div", { text: "http_status: " + rec.techDetails.httpStatus }),
                  h("div", { text: "note: " + rec.techDetails.latencyNote })
                ])
              : null
          ]);
        })));
      }
    }

    return frag;
  }

  /* ==================== 6. INSPECTOR PANEL (Contextual Advanced Config) ==================== */
  function renderInspectorDrawer() {
    var ast = getAssistantById(state.selectedAssistantId);
    var lang = I18n.getLang();
    var tabs = [
      { id: "prompt", label: t("inspectorTabPrompt") },
      { id: "providers", label: t("inspectorTabProviders") },
      { id: "diagnostics", label: t("inspectorTabDiagnostics") },
      { id: "export", label: t("inspectorTabExport") }
    ];

    var body = null;

    if (state.inspectorTab === "prompt") {
      var variations = [
        { id: "conservative", label: t("variationConservative") },
        { id: "balanced", label: t("variationBalanced") },
        { id: "thorough", label: t("variationThorough") }
      ];
      body = h("div", { className: "ct-inspector-body" }, [
        h("div", { className: "ct-field" }, [
          h("label", { for: "ct-ins-ast", text: t("inspectorTargetAssistant") }),
          h("select", {
            id: "ct-ins-ast",
            className: "ct-select",
            onChange: function (e) {
              state.selectedAssistantId = e.target.value;
              render();
            }
          }, demo.assistants.map(function (a) {
            return h("option", {
              value: a.id,
              selected: a.id === ast.id,
              text: pick(a.name)
            });
          }))
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { text: t("inspectorVariationLabel") }),
          h("div", { className: "ct-filter-tabs" }, variations.map(function (vr) {
            var preset = demo.variations[vr.id];
            var isMatched = ast.temperature === preset.temperature &&
              ast.maxTokens === preset.maxTokens &&
              ast.execMode === preset.execMode;
            return h("button", {
              type: "button",
              className: "ct-filter-tab",
              "aria-pressed": isMatched ? "true" : "false",
              text: vr.label,
              title: pick(preset.note),
              onClick: function () {
                ast.temperature = preset.temperature;
                ast.maxTokens = preset.maxTokens;
                ast.execMode = preset.execMode;
                render();
              }
            });
          }))
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { for: "ct-ins-prompt", text: t("inspectorSystemPrompt") }),
          h("textarea", {
            id: "ct-ins-prompt",
            className: "ct-textarea",
            value: pick(ast.systemPrompt),
            onInput: function (e) {
              ast.systemPrompt[lang] = e.target.value;
            }
          })
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { for: "ct-ins-model", text: t("inspectorModelSelect") }),
          h("select", {
            id: "ct-ins-model",
            className: "ct-select",
            onChange: function (e) {
              ast.modelPref = e.target.value;
            }
          }, [
            "OpenRouter / claude-sonnet-4-5",
            "Gemini / gemini-2.5-pro",
            "Gemini / gemini-2.5-flash",
            "Groq / llama-3.3-70b"
          ].map(function (m) {
            return h("option", { value: m, selected: ast.modelPref === m, text: m });
          }))
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { for: "ct-ins-temp", text: t("inspectorTemp") + ": " + ast.temperature }),
          h("input", {
            id: "ct-ins-temp",
            type: "range",
            min: "0",
            max: "1",
            step: "0.1",
            value: String(ast.temperature),
            onInput: function (e) {
              ast.temperature = Number(e.target.value);
              render();
            }
          })
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { for: "ct-ins-tokens", text: t("inspectorMaxTokens") }),
          h("input", {
            id: "ct-ins-tokens",
            type: "number",
            min: "256",
            max: "16384",
            step: "256",
            className: "ct-input ct-tabular",
            value: String(ast.maxTokens),
            onInput: function (e) {
              ast.maxTokens = Number(e.target.value) || 2048;
            }
          })
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { for: "ct-ins-exec", text: t("inspectorExecMode") }),
          h("select", {
            id: "ct-ins-exec",
            className: "ct-select",
            onChange: function (e) { ast.execMode = e.target.value; }
          }, [
            h("option", { value: "direct", selected: ast.execMode === "direct", text: t("execDirect") }),
            h("option", { value: "plan", selected: ast.execMode === "plan", text: t("execPlan") })
          ])
        ]),
        h("button", {
          type: "button",
          className: "ct-btn ct-btn-primary",
          text: t("btnApplyDraft"),
          onClick: function () {
            Api.saveAssistantDraft(ast.id, {
              temperature: ast.temperature,
              maxTokens: ast.maxTokens,
              execMode: ast.execMode,
              modelPref: ast.modelPref,
              systemPromptText: pick(ast.systemPrompt)
            });
            showToast(t("toastDraftSaved", { name: pick(ast.name) }));
          }
        })
      ]);
    } else if (state.inspectorTab === "providers") {
      var perms = ast.toolPermissions || { allowed: [], guarded: [] };
      body = h("div", { className: "ct-inspector-body" }, [
        h("div", { className: "ct-callout", text: t("insToolPermBoundaryNote") }),
        h("div", { className: "ct-card" }, [
          h("strong", { text: t("insProviderSectionTitle") }),
          h("dl", { className: "ct-kv-list" }, [
            h("div", { className: "ct-kv-row" }, [
              h("dt", { text: t("insProviderRoutingLabel") }),
              h("dd", { className: "ct-mono", text: ast.modelPref })
            ]),
            h("div", { className: "ct-kv-row" }, [
              h("dt", { text: t("insProviderFallbackLabel") }),
              h("dd", { text: t("insProviderFallbackValue") })
            ])
          ])
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { text: t("insToolPermSectionTitle") + " — " + pick(ast.name) }),
          h("div", { className: "ct-meta-line", text: t("insToolPermAllowedTitle") }),
          h("ul", { className: "ct-steps" }, perms.allowed.map(function (item) {
            return h("li", { className: "ct-step-item" }, [
              h("span", { text: pick(item) }),
              h("span", { className: "ct-status ct-status-ok", text: "ALLOW" })
            ]);
          })),
          h("div", { className: "ct-meta-line", style: "margin-top:6px", text: t("insToolPermGuardTitle") }),
          h("ul", { className: "ct-steps" }, perms.guarded.map(function (item) {
            return h("li", { className: "ct-step-item" }, [
              h("span", { text: pick(item) }),
              h("span", { className: "ct-status ct-status-warn", text: "GUARDED" })
            ]);
          }))
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { text: t("gatewayEnvTitle") }),
          h("ul", { className: "ct-steps" }, demo.managedEnvRefs.map(function (envRef) {
            return h("li", { className: "ct-step-item" }, [
              h("span", { className: "ct-mono", text: envRef.key + " — " + envRef.scope }),
              h("span", { className: "ct-meta-line ct-mono", text: "[REDACTED]" })
            ]);
          }))
        ])
      ]);
    } else if (state.inspectorTab === "diagnostics") {
      var recentTask = getTaskById(state.selectedTaskId);
      var healthMsg = state.gatewayHealth.connected
        ? t("diagHealthConnected", { status: state.gatewayHealth.status, runtime: state.gatewayHealth.runtime })
        : (state.gatewayHealth.status > 0
          ? t("diagHealthFailed", { status: state.gatewayHealth.status })
          : t("diagHealthNotConnected"));
      body = h("div", { className: "ct-inspector-body" }, [
        h("div", { className: "ct-callout", text: t("diagNoticeBanner") }),
        h("div", { className: "ct-card" }, [
          h("div", { className: "ct-assistant-top" }, [
            h("strong", { text: t("diagHealthTitle") }),
            h("span", {
              className: state.gatewayHealth.connected ? "ct-status ct-status-ok" : "ct-status ct-status-warn",
              text: state.gatewayHealth.connected ? t("sourceBadgeLive") : t("sourceBadgeOffline")
            })
          ]),
          h("p", { className: "ct-meta-line ct-tabular", text: healthMsg }),
          h("p", {
            className: "ct-meta-line ct-tabular",
            text: t("diagHttpLabel") + ": " + (state.gatewayHealth.status || "—")
          }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: t("diagHealthBtn"),
            onClick: async function () {
              state.gatewayHealth = await Api.probeHealth(state.gatewayUrl);
              render();
            }
          })
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { text: t("diagTraceTitle") }),
          h("pre", {
            className: "ct-code-block",
            text: JSON.stringify(recentTask.trace, null, 2)
          })
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { text: t("diagPolicyTitle") }),
          h("ul", { className: "ct-steps" }, [
            h("li", { className: "ct-step-item", text: t("diagPolicyRule1") }),
            h("li", { className: "ct-step-item", text: t("diagPolicyRule2") }),
            h("li", { className: "ct-step-item", text: t("diagPolicyRule3") })
          ])
        ])
      ]);
    } else {
      var manifestJson = JSON.stringify(Api.buildAssistantManifest(ast, lang), null, 2);
      var snippet = Api.buildGatewayClientSnippet(state.gatewayUrl, ast);
      body = h("div", { className: "ct-inspector-body" }, [
        h("div", { className: "ct-card" }, [
          h("strong", { text: t("gatewayBoundaryTitle") }),
          h("p", { className: "ct-meta-line", text: t("gatewayBoundaryDesc") })
        ]),
        h("div", { className: "ct-field" }, [
          h("label", { for: "ct-gw-url", text: t("gatewayUrlLabel") }),
          h("input", {
            id: "ct-gw-url",
            type: "url",
            className: "ct-input",
            placeholder: t("gatewayUrlPlaceholder"),
            value: state.gatewayUrl,
            onInput: function (e) { state.gatewayUrl = e.target.value; }
          }),
          h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
            h("button", {
              type: "button",
              className: "ct-btn ct-btn-primary ct-btn-sm",
              text: t("gatewaySaveUrlBtn"),
              onClick: async function () {
                var clean = Api.sanitizeGatewayUrl(state.gatewayUrl);
                if (state.gatewayUrl.trim() && !clean) {
                  showToast(t("gatewayInvalidUrl"));
                  return;
                }
                state.gatewayUrl = Api.saveGatewayUrl(clean);
                state.gatewayHealth = await Api.probeHealth(state.gatewayUrl);
                render();
              }
            }),
            h("button", {
              type: "button",
              className: "ct-btn ct-btn-sm",
              text: t("gatewayResetUrlBtn"),
              onClick: function () {
                state.gatewayUrl = Api.saveGatewayUrl("");
                state.gatewayHealth = {
                  connected: false,
                  mode: "demo",
                  status: 0,
                  runtime: "standalone-demo",
                  checkedAt: ""
                };
                showToast(t("gatewayUrlCleared"));
              }
            })
          ])
        ]),
        h("p", { className: "ct-meta-line", text: t("exportDesc") }),
        h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-primary ct-btn-sm",
            text: t("btnCopyManifest"),
            onClick: function () { copyText(manifestJson); }
          }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: t("btnCopySnippet"),
            onClick: function () { copyText(snippet); }
          }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: t("btnDownloadManifest"),
            onClick: function () { downloadJson(ast.id + "-manifest.json", manifestJson); }
          })
        ]),
        h("pre", { className: "ct-code-block", text: manifestJson }),
        h("pre", { className: "ct-code-block", text: snippet })
      ]);
    }

    return h("aside", {
      id: "ct-inspector-drawer",
      className: "ct-inspector",
      hidden: !state.inspectorOpen,
      "aria-label": t("inspectorTitle")
    }, [
      h("div", { className: "ct-inspector-head" }, [
        h("div", null, [
          h("h2", { text: t("inspectorTitle") }),
          h("p", { text: t("inspectorSubtitle") })
        ]),
        h("button", {
          type: "button",
          className: "ct-btn ct-btn-sm",
          text: t("modalClose"),
          onClick: function () {
            state.inspectorOpen = false;
            render();
          }
        })
      ]),
      h("div", { className: "ct-inspector-tabs", role: "tablist" }, tabs.map(function (tb) {
        return h("button", {
          type: "button",
          role: "tab",
          "aria-selected": state.inspectorTab === tb.id ? "true" : "false",
          text: tb.label,
          onClick: function () {
            state.inspectorTab = tb.id;
            render();
          }
        });
      })),
      body
    ]);
  }

  function copyText(text) {
    if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
      global.navigator.clipboard.writeText(text).then(function () {
        showToast(t("toastCopied"));
      }, function () {
        showToast(t("toastCopied"));
      });
    } else {
      showToast(t("toastCopied"));
    }
  }

  function downloadJson(filename, content) {
    try {
      var blob = new Blob([content], { type: "application/json;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) { /* ignore download errors */ }
  }

  function renderModal() {
    if (!state.modal) return null;
    var title = "";
    var content = [];
    if (state.modal.type === "boundary") {
      title = t("gatewayNoticeModalTitle");
      content.push(h("p", { style: "margin:0;line-height:1.65", text: t("gatewayNoticeModalBody") }));
    } else if (state.modal.type === "reauth") {
      title = t("reauthGuideTitle");
      content.push(h("p", {
        style: "margin:0;line-height:1.65",
        text: t("reauthGuideBody", { name: state.modal.connectionName || "" })
      }));
    } else if (state.modal.type === "assistant") {
      var ast = getAssistantById(state.modal.assistantId);
      title = t("assistantDetailTitle") + " — " + pick(ast.name);
      content.push(
        h("div", { className: "ct-assistant-top" }, [
          h("p", { className: "ct-desc", text: pick(ast.purpose) }),
          renderStatusBadge(ast.status)
        ]),
        h("dl", { className: "ct-kv-list" }, [
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("assistantRoleOwner") }),
            h("dd", { text: pick(ast.owner) })
          ]),
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("assistantVersion") }),
            h("dd", { text: ast.version })
          ]),
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("assistantPermissions") }),
            h("dd", { text: pick(ast.permissions) })
          ]),
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("assistantCurrentTask") }),
            h("dd", { text: ast.currentTaskTitle ? pick(ast.currentTaskTitle) : t("assistantNoCurrentTask") })
          ]),
          h("div", { className: "ct-kv-row" }, [
            h("dt", { text: t("inspectorSystemPrompt") }),
            h("dd", { text: pick(ast.systemPrompt) })
          ])
        ])
      );
    }

    return h("div", {
      className: "ct-modal-mask",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": title,
      onClick: function (e) {
        if (e.target === e.currentTarget) {
          state.modal = null;
          render();
        }
      }
    }, [
      h("div", { className: "ct-modal" }, [
        h("div", { className: "ct-modal-head" }, [
          h("h2", { text: title }),
          h("button", {
            type: "button",
            className: "ct-btn ct-btn-sm",
            text: t("modalClose"),
            onClick: function () {
              state.modal = null;
              render();
            }
          })
        ]),
        h("div", { className: "ct-modal-body" }, content)
      ])
    ]);
  }

  function render() {
    var root = document.getElementById("ct-root");
    if (!root) return;

    var activeEl = document.activeElement;
    var activeId = activeEl && activeEl.id ? activeEl.id : "";
    var selStart = activeEl && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;
    var selEnd = activeEl && typeof activeEl.selectionEnd === "number" ? activeEl.selectionEnd : null;
    var prevMain = document.getElementById("ct-main-content");
    var prevScrollTop = prevMain && state.lastRenderedPage === state.page ? prevMain.scrollTop : 0;

    var lang = I18n.getLang();
    document.documentElement.lang = lang;
    document.title = t("appTitle");

    var s = countSummary();
    var navItems = [
      { id: "workbench", label: t("navWorkbench"), count: null },
      { id: "assistants", label: t("navAssistants"), count: s.totalAssistants },
      { id: "tasks", label: t("navTasks"), count: s.runningTasks + s.pendingTasks },
      { id: "capabilities", label: t("navCapabilities"), count: s.connectedConns + "/" + s.totalConns },
      { id: "control-tower", label: t("navControlTower"), count: s.openAlerts.length > 0 ? s.openAlerts.length : null }
    ];

    var currentNav = navItems.find(function (n) { return n.id === state.page; }) || navItems[0];

    var sidebar = h("aside", { className: "ct-sidebar", "aria-label": t("navGroupPrimary") }, [
      h("div", { className: "ct-brand" }, [
        h("div", { className: "ct-brand-link" }, [
          h("div", { className: "ct-brand-mark", "aria-hidden": "true", text: "AW" }),
          h("h1", { className: "ct-brand-title", text: t("appShort") })
        ]),
        h("button", {
          type: "button",
          className: "ct-btn ct-btn-sm ct-mobile-close",
          "aria-label": t("menuClose"),
          text: "×",
          onClick: function () {
            state.navOpen = false;
            render();
          }
        })
      ]),
      h("p", { className: "ct-nav-section-title", text: t("navGroupPrimary") }),
      h("nav", { className: "ct-nav" }, navItems.map(function (item) {
        return h("button", {
          type: "button",
          className: "ct-nav-btn",
          "data-nav": item.id,
          "aria-current": state.page === item.id ? "page" : null,
          onClick: function () {
            state.page = item.id;
            if (item.id === "workbench") state.workbenchView = "launchpad";
            state.navOpen = false;
            render();
          }
        }, [
          h("span", { text: item.label }),
          item.count !== null ? h("span", { className: "ct-nav-count", text: String(item.count) }) : null
        ]);
      })),
      h("div", { className: "ct-sidebar-footer" }, [
        renderDataBadge(),
        h("p", {
          className: "ct-source-note",
          text: state.gatewayHealth.connected ? t("sourceBannerLive") : t("sourceBannerDemo")
        }),
        h("button", {
          type: "button",
          className: "ct-link-btn",
          text: t("sourceLearnMore"),
          onClick: function () {
            state.modal = { type: "boundary" };
            render();
          }
        })
      ])
    ]);

    var topbar = h("header", { className: "ct-topbar" }, [
      h("div", { className: "ct-topbar-left" }, [
        h("button", {
          type: "button",
          className: "ct-mobile-menu-btn",
          "aria-label": t("menuOpen"),
          text: "☰",
          onClick: function () {
            state.navOpen = !state.navOpen;
            render();
          }
        }),
        h("h2", { className: "ct-topbar-title", text: currentNav.label })
      ]),
      h("div", { className: "ct-topbar-controls" }, [
        h("div", { className: "ct-segmented", role: "group", "aria-label": t("modeLabel") }, [
          h("button", {
            type: "button",
            id: "ct-mode-simple",
            "aria-pressed": state.mode === "simple" ? "true" : "false",
            title: t("modeSimpleHint"),
            text: t("modeSimple"),
            onClick: function () {
              state.mode = "simple";
              state.inspectorOpen = false;
              saveMode("simple");
              render();
            }
          }),
          h("button", {
            type: "button",
            id: "ct-mode-advanced",
            "aria-pressed": state.mode === "advanced" ? "true" : "false",
            title: t("modeAdvancedHint"),
            text: t("modeAdvanced"),
            onClick: function () {
              state.mode = "advanced";
              state.inspectorOpen = true;
              saveMode("advanced");
              render();
            }
          })
        ]),
        h("select", {
          id: "ct-lang-select",
          className: "ct-select",
          "aria-label": t("langLabel"),
          onChange: function (e) {
            I18n.setLang(e.target.value);
            render();
          }
        }, [
          h("option", { value: "zh-CN", selected: lang === "zh-CN", text: t("langZh") }),
          h("option", { value: "en-US", selected: lang === "en-US", text: t("langEn") })
        ]),
        h("button", {
          type: "button",
          id: "ct-inspector-toggle",
          className: "ct-btn ct-btn-sm",
          text: state.inspectorOpen ? t("inspectorToggleClose") : t("inspectorToggleOpen"),
          onClick: function () {
            state.inspectorOpen = !state.inspectorOpen;
            render();
          }
        })
      ])
    ]);

    var pageBody = null;
    if (state.page === "workbench") pageBody = renderWorkbench();
    else if (state.page === "assistants") pageBody = renderAssistants();
    else if (state.page === "tasks") pageBody = renderTasks();
    else if (state.page === "capabilities") pageBody = renderCapabilities();
    else pageBody = renderControlTower();

    var mainEl = h("main", { id: "ct-main-content", className: "ct-main", tabIndex: "-1" }, [
      h("div", { className: "ct-container" }, pageBody)
    ]);

    var shell = h("div", { className: "ct-shell" + (state.navOpen ? " is-nav-open" : "") }, [
      h("a", { href: "#ct-main-content", className: "ct-skip-link", text: t("skipToMain") }),
      sidebar,
      h("div", {
        className: "ct-scrim",
        onClick: function () {
          state.navOpen = false;
          render();
        }
      }),
      h("div", { className: "ct-workspace" }, [topbar, mainEl]),
      renderInspectorDrawer(),
      renderModal(),
      state.toastMessage
        ? h("div", { className: "ct-toast", role: "status", text: state.toastMessage })
        : null
    ]);

    clear(root);
    root.appendChild(shell);
    state.lastRenderedPage = state.page;

    var nextMain = document.getElementById("ct-main-content");
    if (nextMain && prevScrollTop > 0) {
      nextMain.scrollTop = prevScrollTop;
    }

    if (activeId) {
      var restored = document.getElementById(activeId);
      if (restored && typeof restored.focus === "function") {
        try {
          restored.focus({ preventScroll: true });
        } catch (e) {
          restored.focus();
        }
        if (selStart !== null && selEnd !== null && typeof restored.setSelectionRange === "function") {
          try {
            restored.setSelectionRange(selStart, selEnd);
          } catch (e) { /* ignore non-selectable input types */ }
        }
      }
    }
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if (state.modal) { state.modal = null; render(); }
      else if (state.navOpen) { state.navOpen = false; render(); }
    }
  });

  global.CTApp = {
    getState: function () { return state; },
    render: render
  };

  render();
})(typeof window !== "undefined" ? window : globalThis);
