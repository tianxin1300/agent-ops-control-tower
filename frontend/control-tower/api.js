(function (global) {
  "use strict";

  var GATEWAY_URL_KEY = "om_control_tower_gateway_url";
  var DRAFT_KEY = "om_control_tower_assistant_drafts";

  function sanitizeGatewayUrl(raw) {
    var trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    try {
      var parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return "";
      }
      return parsed.origin + parsed.pathname.replace(/\/+$/, "");
    } catch (e) {
      return "";
    }
  }

  function loadGatewayUrl() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(GATEWAY_URL_KEY);
      return sanitizeGatewayUrl(raw || "");
    } catch (e) {
      return "";
    }
  }

  function saveGatewayUrl(url) {
    var clean = sanitizeGatewayUrl(url);
    try {
      if (global.localStorage) {
        if (clean) global.localStorage.setItem(GATEWAY_URL_KEY, clean);
        else global.localStorage.removeItem(GATEWAY_URL_KEY);
      }
    } catch (e) { /* ignore storage errors */ }
    return clean;
  }

  function loadDrafts() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(DRAFT_KEY);
      var parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function saveAssistantDraft(assistantId, patch) {
    var all = loadDrafts();
    all[assistantId] = Object.assign({}, all[assistantId] || {}, patch, {
      updatedAt: new Date().toISOString()
    });
    try {
      if (global.localStorage) global.localStorage.setItem(DRAFT_KEY, JSON.stringify(all));
    } catch (e) { /* ignore storage errors */ }
    return all[assistantId];
  }

  async function probeHealth(baseUrl, fetchImpl) {
    var clean = sanitizeGatewayUrl(baseUrl);
    if (!clean) {
      return {
        connected: false,
        mode: "demo",
        status: 0,
        runtime: "standalone-demo",
        checkedAt: new Date().toISOString()
      };
    }

    var fn = fetchImpl || (typeof global.fetch === "function" ? global.fetch.bind(global) : null);
    if (!fn) {
      return {
        connected: false,
        mode: "demo",
        status: 0,
        runtime: "no-fetch-available",
        checkedAt: new Date().toISOString()
      };
    }

    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 4500) : null;
    try {
      var res = await fn(clean + "/healthz", {
        method: "GET",
        headers: { "Accept": "application/json" },
        signal: controller ? controller.signal : undefined
      });
      if (timer) clearTimeout(timer);
      var data = {};
      try { data = await res.json(); } catch (e) { data = {}; }
      return {
        connected: Boolean(res.ok && (data.ok === undefined || data.ok === true)),
        mode: res.ok ? "live_health_only" : "demo",
        status: res.status || 0,
        runtime: data.runtime || (res.ok ? "openmanus-gateway" : "unavailable"),
        checkedAt: new Date().toISOString()
      };
    } catch (err) {
      if (timer) clearTimeout(timer);
      return {
        connected: false,
        mode: "demo",
        status: 0,
        runtime: "unreachable",
        checkedAt: new Date().toISOString()
      };
    }
  }

  function buildAssistantManifest(assistant, lang) {
    var pick = global.CTI18n ? global.CTI18n.pick : function (v) { return typeof v === "string" ? v : (v["zh-CN"] || v["en-US"] || ""); };
    return {
      schemaVersion: "ueap.assistant.manifest/v1",
      sourceClassification: "demo-prototype-export",
      id: assistant.id,
      name: pick(assistant.name, lang),
      purpose: pick(assistant.purpose, lang),
      version: assistant.version,
      owner: pick(assistant.owner, lang),
      executionMode: assistant.execMode,
      modelPreference: assistant.modelPref,
      parameters: {
        temperature: assistant.temperature,
        maxTokens: assistant.maxTokens
      },
      systemPrompt: pick(assistant.systemPrompt, lang),
      capabilities: (assistant.capabilities || []).map(function (c) { return pick(c, lang); }),
      permissionBoundary: pick(assistant.permissions, lang),
      securityGuarantees: {
        secretsExposedInFrontend: false,
        requiresServerSideUeapAuthorization: true
      }
    };
  }

  function buildGatewayClientSnippet(baseUrl, assistant) {
    var clean = sanitizeGatewayUrl(baseUrl) || "https://your-gateway.example.workers.dev";
    var manifestRef = assistant && assistant.id ? String(assistant.id) : "default";
    return [
      "// Standalone openmanus-gateway /api/chat adapter (never embed secrets in frontend code)",
      "// Note: Control Tower manifest fields (assistant=" + manifestRef + ", execMode, modelPref, temperature, maxTokens) are local prototype metadata; Worker /api/chat currently accepts message/text, chat_id, history, and optional repo.",
      "export async function runControlTowerTask(sessionBearerToken, userPrompt, chatId) {",
      "  const response = await fetch(\"" + clean + "/api/chat\", {",
      "    method: \"POST\",",
      "    headers: {",
      "      \"Content-Type\": \"application/json\",",
      "      \"Authorization\": \"Bearer \" + sessionBearerToken",
      "    },",
      "    body: JSON.stringify({",
      "      message: userPrompt,",
      "      chat_id: chatId || undefined,",
      "      stream: false",
      "    })",
      "  });",
      "  if (!response.ok) {",
      "    throw new Error(\"Gateway returned HTTP \" + response.status);",
      "  }",
      "  return response.json();",
      "}"
    ].join("\n");
  }

  global.CTApi = {
    GATEWAY_URL_KEY: GATEWAY_URL_KEY,
    DRAFT_KEY: DRAFT_KEY,
    sanitizeGatewayUrl: sanitizeGatewayUrl,
    loadGatewayUrl: loadGatewayUrl,
    saveGatewayUrl: saveGatewayUrl,
    loadDrafts: loadDrafts,
    saveAssistantDraft: saveAssistantDraft,
    probeHealth: probeHealth,
    buildAssistantManifest: buildAssistantManifest,
    buildGatewayClientSnippet: buildGatewayClientSnippet
  };
})(typeof window !== "undefined" ? window : globalThis);
