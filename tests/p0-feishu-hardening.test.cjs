"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

const worker = fs.readFileSync(path.join(__dirname, "..", "worker.js"), "utf8");
function sourceBetween(start, end) {
  const a = worker.indexOf(start);
  const b = worker.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `worker source boundary exists: ${start}`);
  return worker.slice(a, b);
}

function loadFeishuUserToken(overrides = {}) {
  const source = sourceBetween("const FS_UGROUP_DEF =", "async function fsAuthLink(");
  const sandbox = {
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    Date,
    Map,
    Set,
    String,
    JSON,
    Uint8Array,
    Math,
    setTimeout,
    T: () => undefined,
    FS_OPEN: () => "https://open.feishu.cn",
    fsFeishuFetch: async () => ({ ok: true, status: 200, json: async () => ({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 7200, refresh_token_expires_in: 2592000 }), text: async () => "{}" }),
    ...overrides
  };
  vm.runInNewContext(source + "\nglobalThis.subject = { fsUSeal, fsUOpen, fsUPut, fsUserToken };", sandbox, { filename: "p0-feishu-hardening.vm.js" });
  return sandbox.subject;
}

test("S1-FS-001: user tokens require an encryption key and plaintext KV records fail closed", async () => {
  const f = loadFeishuUserToken();
  await assert.rejects(() => f.fsUSeal({ KV: {} }, { access_token: "secret-token" }), /FEISHU_TOKEN_KEY/);
  assert.equal(await f.fsUOpen({ FEISHU_TOKEN_KEY: "key" }, JSON.stringify({ access_token: "legacy-plaintext" })), null);
});

test("S1-FS-002: refresh token rotation propagates secure-save failure instead of returning a usable token", async () => {
  const f = loadFeishuUserToken();
  const sealed = await f.fsUSeal({ FEISHU_TOKEN_KEY: "key" }, { access_token: "old-access", refresh_token: "old-refresh", expires_at: Date.now() - 1, refresh_expires_at: Date.now() + 600000, scope: "offline_access" });
  const env = {
    FEISHU_TOKEN_KEY: "key",
    KV: {
      get: async key => key === "fsuser:ou-user" ? sealed : null,
      put: async () => { throw new Error("KV unavailable"); },
      delete: async () => {}
    }
  };
  const result = await f.fsUserToken(env, "ou-user", [], false);
  assert.equal(result.tok, undefined);
  assert.match(result.err, /安全保存失败/);
});

test("S1-FS-003: OAuth and token diagnostics require encrypted storage", () => {
  assert.match(worker, /授权令牌必须加密保存/);
  assert.match(worker, /拒绝以明文保存令牌/);
  assert.doesNotMatch(worker, /没设 FEISHU_TOKEN_KEY 时令牌明文存在 KV/);
  assert.match(worker, /未配置安全令牌密钥，未执行授权交换/);
});
