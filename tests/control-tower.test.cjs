"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function createFakeDom() {
  const elementsById = new Map();
  let activeElement = null;

  function makeNode(tagName, nodeType) {
    const listeners = {};
    const attrs = {};
    const node = {
      tagName: tagName ? String(tagName).toUpperCase() : "",
      nodeType: nodeType || 1,
      id: "",
      className: "",
      value: "",
      selected: false,
      disabled: false,
      hidden: false,
      tabIndex: 0,
      scrollTop: 0,
      selectionStart: 0,
      selectionEnd: 0,
      children: [],
      childNodes: [],
      parentNode: null,
      style: {},
      _text: "",
      get firstChild() {
        return this.childNodes.length ? this.childNodes[0] : null;
      },
      get textContent() {
        if (this.nodeType === 3) return this._text;
        return this.childNodes.map((c) => c.textContent).join("");
      },
      set textContent(v) {
        this._text = String(v == null ? "" : v);
        if (this.nodeType === 1) {
          this.childNodes = this._text ? [makeTextNode(this._text)] : [];
          this.children = [];
        }
      },
      appendChild(child) {
        if (!child) return child;
        if (child.nodeType === 11) {
          for (const grand of child.childNodes.slice()) {
            this.appendChild(grand);
          }
          return child;
        }
        child.parentNode = this;
        this.childNodes.push(child);
        if (child.nodeType === 1) this.children.push(child);
        return child;
      },
      removeChild(child) {
        this.childNodes = this.childNodes.filter((c) => c !== child);
        this.children = this.children.filter((c) => c !== child);
        if (child && child.id && elementsById.get(child.id) === child) {
          elementsById.delete(child.id);
        }
        return child;
      },
      setAttribute(name, val) {
        const s = String(val);
        attrs[name] = s;
        if (name === "id") {
          this.id = s;
          elementsById.set(s, this);
        } else if (name === "value") {
          this.value = s;
        } else if (name === "hidden") {
          this.hidden = true;
        } else if (name === "disabled") {
          this.disabled = true;
        } else if (name === "selected") {
          this.selected = true;
        }
      },
      getAttribute(name) {
        if (name === "id") return this.id || null;
        return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
      },
      addEventListener(type, fn) {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
      },
      dispatchEvent(ev) {
        const event = ev || {};
        event.target = event.target || this;
        event.currentTarget = this;
        event.preventDefault = event.preventDefault || function () {};
        for (const fn of listeners[event.type] || []) {
          fn.call(this, event);
        }
      },
      click() {
        this.dispatchEvent({ type: "click" });
      },
      focus() {
        activeElement = this;
      },
      setSelectionRange(start, end) {
        this.selectionStart = start;
        this.selectionEnd = end;
      }
    };
    return node;
  }

  function makeTextNode(text) {
    const n = makeNode("", 3);
    n._text = String(text);
    return n;
  }

  const rootEl = makeNode("div", 1);
  rootEl.setAttribute("id", "ct-root");
  const bodyEl = makeNode("body", 1);
  bodyEl.appendChild(rootEl);

  const document = {
    documentElement: { lang: "zh-CN" },
    title: "",
    body: bodyEl,
    get activeElement() {
      return activeElement;
    },
    createElement(tag) {
      return makeNode(tag, 1);
    },
    createTextNode(text) {
      return makeTextNode(text);
    },
    createDocumentFragment() {
      return makeNode("#fragment", 11);
    },
    getElementById(id) {
      if (id === "ct-root") return rootEl;
      return findById(rootEl, id) || elementsById.get(id) || null;
    },
    addEventListener() {}
  };

  function findById(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    for (const c of node.children || []) {
      const hit = findById(c, id);
      if (hit) return hit;
    }
    return null;
  }

  function findAll(node, pred, acc = []) {
    if (!node) return acc;
    if (node.nodeType === 1 && pred(node)) acc.push(node);
    for (const c of node.children || []) findAll(c, pred, acc);
    return acc;
  }

  return { document, rootEl, findAll };
}

function loadControlTower(initialStorage = {}) {
  const storage = new Map(Object.entries(initialStorage));
  const { document, rootEl, findAll } = createFakeDom();
  const sandbox = {
    window: {
      localStorage: {
        getItem(k) {
          return storage.has(k) ? storage.get(k) : null;
        },
        setItem(k, v) {
          storage.set(k, String(v));
        },
        removeItem(k) {
          storage.delete(k);
        }
      },
      navigator: { clipboard: { writeText: async () => {} } }
    },
    document,
    URL,
    AbortController,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Date,
    RegExp,
    Error,
    setTimeout,
    clearTimeout
  };
  sandbox.window.document = document;
  sandbox.globalThis = sandbox.window;

  for (const file of [
    "frontend/control-tower/i18n.js",
    "frontend/control-tower/data.js",
    "frontend/control-tower/api.js",
    "frontend/control-tower/app.js"
  ]) {
    vm.runInNewContext(readRel(file), sandbox, { filename: file });
  }

  return { sandbox, storage, document, rootEl, findAll };
}

test("Standalone Workbench & Control Tower entry exists and openmanus-gateway core remains untouched", () => {
  const html = readRel("frontend/control-tower.html");
  assert.ok(html.includes("./control-tower/styles.css"));
  assert.ok(html.includes("./control-tower/i18n.js"));
  assert.ok(html.includes("./control-tower/data.js"));
  assert.ok(html.includes("./control-tower/api.js"));
  assert.ok(html.includes("./control-tower/app.js"));
  assert.ok(html.includes('id="ct-root"'));

  const gatewayHtml = readRel("frontend/index.html");
  assert.ok(gatewayHtml.includes("openmanus") || gatewayHtml.includes("workspace-stores.js"));
  const css = readRel("frontend/control-tower/styles.css");
  assert.ok(css.includes("@media (prefers-color-scheme: dark)"));
  assert.ok(css.includes(".ct-composer-card"));
  assert.ok(css.includes(".ct-inspector"));
});

test("CTI18n enforces strict zh-CN default, complete key parity with en-US, and session persistence", () => {
  const { sandbox, storage } = loadControlTower();
  const { CTI18n } = sandbox.window;

  assert.equal(CTI18n.getLang(), "zh-CN");
  const zhKeys = Object.keys(CTI18n.MESSAGES["zh-CN"]).sort();
  const enKeys = Object.keys(CTI18n.MESSAGES["en-US"]).sort();
  assert.deepEqual(zhKeys, enKeys, "zh-CN and en-US must define identical translation keys");

  for (const key of zhKeys) {
    assert.ok(String(CTI18n.MESSAGES["zh-CN"][key]).trim().length > 0, "Empty zh-CN key: " + key);
    assert.ok(String(CTI18n.MESSAGES["en-US"][key]).trim().length > 0, "Empty en-US key: " + key);
  }

  CTI18n.setLang("en-US");
  assert.equal(storage.get(CTI18n.STORAGE_KEY), "en-US");

  const reloaded = loadControlTower({ [CTI18n.STORAGE_KEY]: "en-US" });
  assert.equal(reloaded.sandbox.window.CTI18n.getLang(), "en-US");
});

test("AI Workbench is the calm default Launchpad, supports polymorphic sessions, and Control Tower is the governance view", () => {
  const { sandbox, document, rootEl, findAll } = loadControlTower();
  const state = sandbox.window.CTApp.getState();

  // 1. Default homepage is AI Workbench (not enterprise admin KPI dashboard)
  assert.equal(state.page, "workbench");
  assert.equal(state.workbenchView, "launchpad");
  assert.equal(document.documentElement.lang, "zh-CN");
  assert.ok(document.getElementById("ct-wb-goal-input"), "Centered goal composer must render on default homepage");
  assert.ok(document.getElementById("ct-wb-start-btn"));
  assert.equal(findAll(rootEl, (n) => n.className === "ct-kpi-grid").length, 0, "Default homepage must NOT render admin KPI dashboard");

  // Technical configuration is hidden by default in Simple Mode
  assert.equal(state.mode, "simple");
  assert.equal(document.getElementById("ct-inspector-drawer").hidden, true);

  // Switch language to English immediately
  document.getElementById("ct-lang-select").dispatchEvent({ type: "change", target: { value: "en-US" } });
  assert.equal(document.documentElement.lang, "en-US");
  assert.ok(rootEl.textContent.includes("AI Workbench"));
  assert.ok(rootEl.textContent.includes("Agent Management"));
  assert.ok(rootEl.textContent.includes("Task Center"));
  assert.ok(rootEl.textContent.includes("Capability Center"));
  assert.ok(rootEl.textContent.includes("Operations Control Tower"));

  // Submit a goal in AI Workbench -> transitions into active Working Session
  const goalInput = document.getElementById("ct-wb-goal-input");
  goalInput.dispatchEvent({ type: "input", target: { value: "Draft weekly competitor pricing summary" } });
  const composerForm = findAll(rootEl, (n) => n.className === "ct-composer-card")[0];
  composerForm.dispatchEvent({ type: "submit" });

  assert.equal(sandbox.window.CTApp.getState().workbenchView, "session");
  assert.ok(rootEl.textContent.includes("Draft weekly competitor pricing summary"));
  assert.ok(rootEl.textContent.includes("Working Output Draft"));
  assert.ok(document.getElementById("ct-wb-followup-input"));

  // Switch to Advanced Mode -> opens Inspector Panel with Prompt, Providers & Perms, Diagnostics, Gateway & Export
  document.getElementById("ct-mode-advanced").click();
  const inspector = document.getElementById("ct-inspector-drawer");
  assert.equal(inspector.hidden, false);
  const inspectorTabs = findAll(inspector, (n) => n.getAttribute("role") === "tab");
  assert.equal(inspectorTabs.length, 4);
  inspectorTabs[1].click(); // Providers & Perms
  const inspectorAfter = document.getElementById("ct-inspector-drawer");
  assert.ok(inspectorAfter.textContent.includes("Provider Routing & Credential Boundary"));
  assert.ok(inspectorAfter.textContent.includes("never grants additional execution permissions"));

  // Navigate through the 5 product hierarchy views
  const navBtns = findAll(rootEl, (n) => n.className === "ct-nav-btn");
  assert.equal(navBtns.length, 5);

  // 2. Agent Management (with focus preservation test on search)
  navBtns[1].click();
  const searchAst = document.getElementById("ct-search-assistants");
  assert.ok(searchAst);
  searchAst.focus();
  searchAst.selectionStart = 7;
  searchAst.selectionEnd = 7;
  searchAst.dispatchEvent({ type: "input", target: { value: "Support" } });
  assert.equal(document.activeElement.id, "ct-search-assistants");
  assert.equal(document.activeElement.selectionStart, 7);
  assert.ok(rootEl.textContent.includes("Support Triage Assistant"));

  // 3. Task Center
  findAll(rootEl, (n) => n.className === "ct-nav-btn")[2].click();
  assert.ok(rootEl.textContent.includes("Workflow Steps"));

  // 4. Capability Center
  findAll(rootEl, (n) => n.className === "ct-nav-btn")[3].click();
  assert.ok(rootEl.textContent.includes("OpenRouter"));
  assert.ok(rootEl.textContent.includes("Authentication Required"));

  // 5. Operations Control Tower (governance, overview, attention, security & approval)
  findAll(rootEl, (n) => n.className === "ct-nav-btn")[4].click();
  assert.equal(findAll(rootEl, (n) => n.className === "ct-kpi-grid").length, 1);
  assert.ok(rootEl.textContent.includes("Needs Attention"));
  assert.ok(rootEl.textContent.includes("Approval Needed"));

  const approveBtns = findAll(rootEl, (n) => n.tagName === "BUTTON" && n.textContent === "Approve");
  assert.equal(approveBtns.length, 1);
  approveBtns[0].click();
  assert.ok(!rootEl.textContent.includes("Approval Needed"));
  assert.equal(sandbox.window.CTApp.getState().mode, "advanced");
});

test("Workbench & Control Tower never expose credentials or API keys and CTApi handles gateway probes safely", async () => {
  const { sandbox, rootEl } = loadControlTower();
  const { CTApi, CTData } = sandbox.window;

  const combinedSource = [
    readRel("frontend/control-tower/data.js"),
    readRel("frontend/control-tower/api.js"),
    readRel("frontend/control-tower/app.js"),
    rootEl.textContent
  ].join("\n");

  for (const forbiddenPattern of [
    /sk-[a-zA-Z0-9]{16,}/,
    /AIza[0-9A-Za-z\-_]{20,}/,
    /ghp_[0-9A-Za-z]{20,}/,
    /Bearer\s+[a-zA-Z0-9._-]{16,}/
  ]) {
    assert.equal(forbiddenPattern.test(combinedSource), false, "Secret-like token detected: " + forbiddenPattern);
  }

  assert.equal(CTApi.sanitizeGatewayUrl("javascript:alert(1)"), "");
  assert.equal(CTApi.sanitizeGatewayUrl("https://example.workers.dev///"), "https://example.workers.dev");

  const offline = await CTApi.probeHealth("");
  assert.equal(offline.connected, false);
  assert.equal(offline.mode, "demo");

  const failed = await CTApi.probeHealth("https://example.workers.dev", async () => ({
    ok: false,
    status: 503,
    async json() { return { ok: false }; }
  }));
  assert.equal(failed.connected, false);
  assert.equal(failed.mode, "demo");
  assert.equal(failed.status, 503);

  const live = await CTApi.probeHealth("https://example.workers.dev", async () => ({
    ok: true,
    status: 200,
    async json() { return { ok: true, runtime: "cloudflare-workers" }; }
  }));
  assert.equal(live.connected, true);
  assert.equal(live.mode, "live_health_only");
  assert.equal(live.runtime, "cloudflare-workers");

  const demo = CTData.createDemoState();
  const manifest = CTApi.buildAssistantManifest(demo.assistants[0], "zh-CN");
  assert.equal(manifest.securityGuarantees.secretsExposedInFrontend, false);
  assert.equal(manifest.securityGuarantees.requiresServerSideUeapAuthorization, true);
});
