const API = "https://api.github.com";
const API_VERSION = "2022-11-28";
const RELAY_WORKFLOW = "controlled-workflow-dispatch-relay.yml";
const RELAY_WORKFLOW_PATH = ".github/workflows/" + RELAY_WORKFLOW;
const TARGET_WORKFLOW = "verify-project.yml";
const INSTALLATION_TTL = 31536000;
const STATE_TTL = 600;
const INSTALLATION_TOKEN_CACHE_MARGIN_SECONDS = 60;
const installationTokenCache = new Map();

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }
});
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomHex = (length = 32) => hex(crypto.getRandomValues(new Uint8Array(length)));
const b64url = (bytes) => {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
};
const utf8 = (value) => new TextEncoder().encode(String(value));
const sha256 = async (value) => hex(await crypto.subtle.digest("SHA-256", utf8(value)));
const derLength = (n) => {
  if (n < 128) return new Uint8Array([n]);
  const bytes = [];
  while (n > 0) { bytes.unshift(n & 255); n >>>= 8; }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
};
const der = (tag, content) => new Uint8Array([tag, ...derLength(content.length), ...content]);
const concat = (...parts) => {
  const size = parts.reduce((n, p) => n + p.length, 0), out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
};
function privateKeyDer(pem) {
  const text = String(pem || "").replace(/\\n/g, "\n").trim();
  const match = /-----BEGIN (RSA PRIVATE KEY|PRIVATE KEY)-----([\s\S]+?)-----END \1-----/.exec(text);
  if (!match) throw new Error("GITHUB_APP_PRIVATE_KEY must be a GitHub App PEM private key");
  const raw = Uint8Array.from(atob(match[2].replace(/\s/g, "")), c => c.charCodeAt(0));
  if (match[1] === "PRIVATE KEY") return raw;
  const algorithm = der(0x30, new Uint8Array([0x06,0x09,0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x01,0x05,0x00]));
  return der(0x30, concat(der(0x02, new Uint8Array([0])), algorithm, der(0x04, raw)));
}
function appConfig(env) {
  const appId = String(env.GITHUB_APP_ID || "").trim();
  const slug = String(env.GITHUB_APP_SLUG || "").trim();
  const clientId = String(env.GITHUB_APP_CLIENT_ID || "").trim();
  const clientSecret = String(env.GITHUB_APP_CLIENT_SECRET || "");
  const key = String(env.GITHUB_APP_PRIVATE_KEY || "");
  if (!appId || !/^[0-9]+$/.test(appId) || !slug || !/^[a-z0-9-]{1,100}$/.test(slug) ||
      !clientId || !clientSecret.trim() || !key.trim()) {
    return { ok: false, msg: "GitHub App 尚未配置：需要 GITHUB_APP_ID、GITHUB_APP_SLUG、GITHUB_APP_CLIENT_ID、GITHUB_APP_CLIENT_SECRET、GITHUB_APP_PRIVATE_KEY。" };
  }
  return { ok: true, appId, slug, clientId, clientSecret, key };
}
async function appJwt(env) {
  const config = appConfig(env);
  if (!config.ok) throw new Error(config.msg);
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(utf8(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = b64url(utf8(JSON.stringify({ iat: now - 60, exp: now + 540, iss: config.appId })));
  const input = header + "." + payload;
  const key = await crypto.subtle.importKey("pkcs8", privateKeyDer(config.key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, utf8(input));
  return input + "." + b64url(signature);
}
async function githubRequest(path, token, options = {}) {
  const response = await fetch(API + path, {
    method: options.method || "GET",
    redirect: "error",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": API_VERSION,
      "User-Agent": "openmanus-gateway-github-app",
      ...(options.body ? { "Content-Type": "application/json" } : {})
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {})
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { message: "GitHub returned a non-JSON response" }; }
  if (!response.ok) {
    const error = new Error("GitHub API request failed (HTTP " + response.status + "): " + String(data.message || "request rejected").slice(0, 240));
    error.status = response.status;
    error.github = {
      http_status: response.status,
      message: String(data.message || "request rejected").slice(0, 500),
      documentation_url: String(data.documentation_url || "").slice(0, 500),
      errors: Array.isArray(data.errors) ? data.errors.slice(0, 10) : []
    };
    throw error;
  }
  return { status: response.status, data };
}
async function installationToken(env, installationId) {
  // Keep opaque Installation credentials only in the isolate memory cache; never persist them.
  const config = appConfig(env);
  if (!config.ok) throw new Error(config.msg);
  const cacheKey = config.appId + ":" + String(installationId);
  const now = Math.floor(Date.now() / 1000);
  const cached = installationTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > now + INSTALLATION_TOKEN_CACHE_MARGIN_SECONDS) return cached.token;
  if (cached && cached.pending) return cached.pending;
  const pending = (async () => {
    const jwt = await appJwt(env);
    const created = await githubRequest("/app/installations/" + encodeURIComponent(installationId) + "/access_tokens", jwt, {
      method: "POST"
    });
    const token = String(created.data.token || "");
    if (!token) throw new Error("GitHub did not return an installation access token");
    const expiresAt = Math.floor(Date.parse(String(created.data.expires_at || "")) / 1000);
    if (Number.isFinite(expiresAt) && expiresAt > Math.floor(Date.now() / 1000) + INSTALLATION_TOKEN_CACHE_MARGIN_SECONDS) {
      installationTokenCache.set(cacheKey, { token, expiresAt, permissions: created.data.permissions || null });
    } else {
      installationTokenCache.delete(cacheKey);
    }
    return token;
  })();
  installationTokenCache.set(cacheKey, { pending, expiresAt: 0 });
  try { return await pending; }
  catch (error) {
    if (installationTokenCache.get(cacheKey)?.pending === pending) installationTokenCache.delete(cacheKey);
    throw error;
  }
}
async function listInstallationRepositories(token) {
  const all = [];
  for (let page = 1; page <= 5; page++) {
    const result = await githubRequest("/installation/repositories?per_page=100&page=" + page, token);
    const rows = Array.isArray(result.data.repositories) ? result.data.repositories : [];
    all.push(...rows);
    if (rows.length < 100 || all.length >= Number(result.data.total_count || 0)) break;
  }
  return all.slice(0, 500).map(repo => ({
    id: String(repo.id), full_name: String(repo.full_name || ""),
    name: String(repo.name || ""), owner: String(repo.owner && repo.owner.login || ""),
    private: !!repo.private, default_branch: String(repo.default_branch || "main"),
    description: String(repo.description || ""), html_url: String(repo.html_url || ""),
    stargazers_count: Number(repo.stargazers_count || 0), forks_count: Number(repo.forks_count || 0),
    language: String(repo.language || ""), license: String(repo.license && repo.license.spdx_id || "")
  })).filter(repo => /^\d+$/.test(repo.id) && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo.full_name));
}
const userKey = async (user) => "github:app:installation:v1:" + await sha256(String(user || ""));
const stateKey = async (state) => "github:app:state:v1:" + await sha256(String(state || ""));
const launchKey = async (ticket) => "github:app:launch:v1:" + await sha256(String(ticket || ""));
async function loadInstallation(env, user) {
  if (!env.KV) throw new Error("GitHub App state storage is unavailable");
  const record = await env.KV.get(await userKey(user), "json");
  if (!record || record.version !== 1 || String(record.user || "") !== String(user) ||
      !/^\d+$/.test(String(record.installation_id || "")) || !Array.isArray(record.selected_repository_ids)) return null;
  return record;
}
export async function githubAppAccess(env, user, repositoryFullName = "") {
  const principal = String(user || "").trim();
  if (!principal) return { ok: false, status: 401, msg: "GitHub App access requires an authenticated product user" };
  try {
    const live = repositoryFullName
      ? await getLiveRepositoryConnection(env, principal, repositoryFullName)
      : await getLiveConnection(env, principal);
    if (!live.record) return { ok: false, status: 403, reason: "user_installation_binding_missing", msg: "当前聚合体登录用户没有 GitHub App Installation 绑定记录" };
    const selected = new Set(live.record.selected_repository_ids.map(String));
    const repositories = live.repositories.filter(repo =>
      selected.has(String(repo.id)) &&
      String(repo.owner || "").toLowerCase() === String(live.record.account_login || "").toLowerCase()
    );
    if (repositoryFullName) {
      const requested = String(repositoryFullName).trim().toLowerCase();
      const liveRepository = live.repositories.find(repo => String(repo.full_name || "").toLowerCase() === requested);
      if (!liveRepository) return { ok: false, status: 403, reason: "repository_not_in_live_installation", msg: "目标仓库不在当前用户 Installation Token 的实时仓库清单中" };
      if (String(liveRepository.owner || "").toLowerCase() !== String(live.record.account_login || "").toLowerCase()) {
        return { ok: false, status: 403, reason: "repository_owner_mismatch", msg: "目标仓库 owner 与当前用户绑定的 GitHub App Installation 账户不一致" };
      }
      if (!selected.has(String(liveRepository.id))) {
        return { ok: false, status: 403, reason: "repository_not_selected", msg: "目标仓库存在于 Installation，但未包含在当前用户保存的 selected_repository_ids 中" };
      }
      return { ok: true, user: principal, repo: String(liveRepository.full_name || "").toLowerCase(), token: live.token, installation_id: String(live.record.installation_id), account: { login: live.record.account_login, id: live.record.account_id }, repository: liveRepository, repositories };
    }
    return { ok: true, user: principal, token: live.token, installation_id: String(live.record.installation_id), account: { login: live.record.account_login, id: live.record.account_id }, repositories };
  } catch (error) {
    return { ok: false, status: error.status || 503, reason: error.reason || "installation_validation_failed", github_http_status: Number(error.status || 0) || null, msg: "GitHub App Installation 无法实时验证，已拒绝访问：" + String(error.message || "request failed").slice(0, 180) };
  }
}
async function getLiveRepositoryConnection(env, user, repositoryFullName) {
  const record = await loadInstallation(env, user);
  if (!record) return { record: null, repositories: [], token: "" };
  const fullName = String(repositoryFullName || "").trim();
  const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(fullName);
  if (!match) {
    const error = new Error("GitHub repository name is invalid");
    error.status = 403;
    error.reason = "repository_not_in_live_installation";
    throw error;
  }
  const token = await installationToken(env, record.installation_id);
  const config = appConfig(env);
  const tokenEntry = config.ok ? installationTokenCache.get(config.appId + ":" + String(record.installation_id)) : null;
  const permissions = tokenEntry && tokenEntry.permissions;
  if (!permissions || permissions.contents !== "read" || permissions.actions !== "write" || permissions.metadata !== "read") {
    const error = new Error("GitHub App Installation Token lacks required contents:read, actions:write, metadata:read permissions");
    error.status = 403;
    error.reason = "installation_permissions_insufficient";
    throw error;
  }
  let result;
  try {
    result = await githubRequest("/repos/" + encodeURIComponent(match[1]) + "/" + encodeURIComponent(match[2]), token);
  } catch (error) {
    if (error.status === 404) {
      error.status = 403;
      error.reason = "repository_not_in_live_installation";
    }
    throw error;
  }
  const repo = result.data || {};
  const owner = repo.owner || {};
  const id = String(repo.id || "");
  if (!/^\d+$/.test(id) || String(repo.full_name || "").toLowerCase() !== fullName.toLowerCase()) {
    const error = new Error("GitHub returned a repository identity mismatch");
    error.status = 403;
    error.reason = "repository_not_in_live_installation";
    throw error;
  }
  if (String(owner.id || "") !== String(record.account_id || "") ||
      String(owner.login || "").toLowerCase() !== String(record.account_login || "").toLowerCase()) {
    const error = new Error("Repository owner does not match the bound GitHub App Installation account");
    error.status = 403;
    error.reason = "repository_owner_mismatch";
    throw error;
  }
  const selected = new Set(record.selected_repository_ids.map(String));
  let previouslyAuthorizedIds = Array.isArray(record.authorized_repository_ids)
    ? record.authorized_repository_ids.map(String)
    : null;
  if (!previouslyAuthorizedIds) {
    const previousCount = Number(record.repository_count_at_connect || 0);
    previouslyAuthorizedIds = previousCount > 0 && record.selected_repository_ids.length === previousCount
      ? record.selected_repository_ids.map(String)
      : null;
  }
  let changed = false;
  if (previouslyAuthorizedIds && !previouslyAuthorizedIds.includes(id)) {
    // Preserve the existing policy: newly installed repositories are auto-selected,
    // while a repository previously authorized and then deselected stays deselected.
    previouslyAuthorizedIds.push(id);
    selected.add(id);
    record.authorized_repository_ids = previouslyAuthorizedIds;
    record.selected_repository_ids = [...selected];
    changed = true;
  }
  if (!selected.has(id)) {
    const error = new Error("Target repository is installed but not selected for this product user");
    error.status = 403;
    error.reason = "repository_not_selected";
    throw error;
  }
  if (changed) await env.KV.put(await userKey(user), JSON.stringify(record), { expirationTtl: INSTALLATION_TTL });
  const repository = {
    id, full_name: String(repo.full_name), name: String(repo.name || match[2]),
    owner: String(owner.login || ""), private: !!repo.private,
    default_branch: String(repo.default_branch || "main"),
    description: String(repo.description || ""), html_url: String(repo.html_url || ""),
    stargazers_count: Number(repo.stargazers_count || 0), forks_count: Number(repo.forks_count || 0),
    language: String(repo.language || ""), license: String(repo.license && repo.license.spdx_id || "")
  };
  return { record, repositories: [repository], repository, token, permissions };
}
async function getLiveConnection(env, user) {
  const record = await loadInstallation(env, user);
  if (!record) return { record: null, repositories: [], token: "" };
  const installation = await githubRequest("/app/installations/" + encodeURIComponent(record.installation_id), await appJwt(env));
  const account = installation.data.account || {};
  if (installation.data.suspended_at || String(account.id || "") !== String(record.account_id || "") ||
      String(account.login || "").toLowerCase() !== String(record.account_login || "").toLowerCase()) {
    const error = new Error("GitHub App Installation is suspended or no longer matches the bound account");
    error.status = 403;
    error.reason = "installation_account_mismatch_or_suspended";
    throw error;
  }
  const token = await installationToken(env, record.installation_id);
  const repositories = await listInstallationRepositories(token);
  const liveRepositoryIds = repositories.map(repo => String(repo.id));
  const liveIds = new Set(liveRepositoryIds);
  const selected = new Set(record.selected_repository_ids.map(String).filter(id => liveIds.has(id)));
  let previouslyAuthorizedIds = Array.isArray(record.authorized_repository_ids)
    ? record.authorized_repository_ids.map(String)
    : null;
  if (!previouslyAuthorizedIds) {
    const previousCount = Number(record.repository_count_at_connect || 0);
    // Migrate legacy single-repository records: before this field existed, the
    // callback selected every repository only when exactly one was installed.
    // If selected count equals the recorded installation count, that selection
    // is a reliable snapshot of the old authorized set.
    previouslyAuthorizedIds = previousCount > 0 && record.selected_repository_ids.length === previousCount
      ? record.selected_repository_ids.map(String)
      : null;
  }
  if (previouslyAuthorizedIds) {
    const previouslyAuthorized = new Set(previouslyAuthorizedIds);
    for (const id of liveRepositoryIds) if (!previouslyAuthorized.has(id)) selected.add(id);
  }
  const nextSelected = [...selected];
  const changed = JSON.stringify(record.selected_repository_ids.map(String)) !== JSON.stringify(nextSelected) ||
    JSON.stringify(record.authorized_repository_ids || []) !== JSON.stringify(liveRepositoryIds) ||
    Number(record.repository_count_at_connect || 0) !== liveRepositoryIds.length;
  record.selected_repository_ids = nextSelected;
  record.authorized_repository_ids = liveRepositoryIds;
  record.repository_count_at_connect = liveRepositoryIds.length;
  if (changed) await env.KV.put(await userKey(user), JSON.stringify(record), { expirationTtl: INSTALLATION_TTL });
  return { record, repositories, token, permissions: installation.data.permissions && typeof installation.data.permissions === "object" ? installation.data.permissions : {} };
}
function validRef(value) {
  const ref = String(value || "");
  return ref.length > 0 && ref.length <= 120 && /^[A-Za-z0-9._/-]+$/.test(ref) &&
    !ref.startsWith("/") && !ref.endsWith("/") && !ref.includes("//") &&
    !ref.split("/").some(part => !part || part === "." || part === "..");
}
async function startConnect(env, user, url) {
  const config = appConfig(env);
  if (!config.ok) return json({ ok: false, msg: config.msg }, 503);
  if (!env.KV) return json({ ok: false, msg: "GitHub App state storage is unavailable" }, 503);
  const callbackUrl = new URL("/api/github/app/callback", url.origin).toString();
  // Validate the App identity and OAuth client credentials before sending the
  // user to GitHub. A deliberately invalid one-time code must be rejected as
  // bad_verification_code; incorrect credentials or callback mismatch surface
  // here without consuming a real user authorization code.
  try {
    const preflightResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "openmanus-gateway-github-app" },
      body: new URLSearchParams({
        client_id: config.clientId, client_secret: config.clientSecret,
        code: "openmanus-oauth-preflight-" + randomHex(16), redirect_uri: callbackUrl
      })
    });
    const preflightRaw = await preflightResponse.text();
    let preflight = {};
    try { preflight = preflightRaw ? JSON.parse(preflightRaw) : {}; }
    catch { preflight = Object.fromEntries(new URLSearchParams(preflightRaw).entries()); }
    if (preflight.error !== "bad_verification_code") {
      const detail = {
        http_status: preflightResponse.status,
        error: String(preflight.error || (preflight.access_token ? "unexpected_access_token" : "unknown_oauth_preflight_error")),
        error_description: String(preflight.error_description || preflightRaw || "GitHub did not return the expected invalid-code response")
          .replaceAll(config.clientSecret, "[redacted]").slice(0, 500),
        error_uri: String(preflight.error_uri || "").slice(0, 300),
        client_id: config.clientId,
        callback_url: callbackUrl
      };
      console.error("github_oauth_configuration_preflight_failed", detail);
      throw new Error("GitHub OAuth configuration preflight failed: " + JSON.stringify(detail));
    }
  } catch (error) {
    return json({ ok: false, msg: String(error.message || "GitHub OAuth configuration preflight failed").slice(0, 900) }, error.status || 502);
  }
  // Bind the OAuth state to the authenticated product user before leaving this Worker.
  const state = randomHex(32);
  await env.KV.put(await stateKey(state), JSON.stringify({
    version: 1, user: String(user), callback_url: callbackUrl,
    created_at: Date.now(), phase: "user_authorization"
  }), { expirationTtl: STATE_TTL });
  // Browser navigation cannot attach the product Bearer token. A separate
  // single-use launch ticket lets the authenticated POST create state, then
  // sends the browser to this Worker endpoint for the GitHub redirect.
  const ticket = randomHex(32);
  await env.KV.put(await launchKey(ticket), JSON.stringify({ version: 1, state }), { expirationTtl: STATE_TTL });
  const launchUrl = new URL("/api/github/app/install", url.origin);
  launchUrl.searchParams.set("ticket", ticket);
  return json({ ok: true, install_url: launchUrl.toString(), expires_in: STATE_TTL });
}
async function launchInstall(env, url) {
  const ticket = String(url.searchParams.get("ticket") || "");
  if (!/^[a-f0-9]{64}$/.test(ticket) || !env.KV) return new Response("GitHub App install launch rejected.", { status: 400 });
  const key = await launchKey(ticket);
  let launch;
  try { launch = await env.KV.get(key, "json"); }
  catch { return new Response("GitHub App state storage unavailable.", { status: 503 }); }
  if (!launch || launch.version !== 1 || !/^[a-f0-9]{64}$/.test(String(launch.state || ""))) {
    return new Response("GitHub App install launch expired or already used. Return to the app and connect again.", { status: 400 });
  }
  await env.KV.delete(key);
  const pending = await env.KV.get(await stateKey(launch.state), "json");
  if (!pending || pending.version !== 1 || !pending.user || Date.now() - Number(pending.created_at || 0) > STATE_TTL * 1000) {
    return new Response("GitHub App authorization state expired. Return to the app and connect again.", { status: 400 });
  }
  const config = appConfig(env);
  if (!config.ok) return new Response(config.msg, { status: 503 });
  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", config.clientId);
  authorize.searchParams.set("redirect_uri", String(pending.callback_url || ""));
  authorize.searchParams.set("state", launch.state);
  authorize.searchParams.set("allow_signup", "false");
  return Response.redirect(authorize.toString(), 302);
}
async function callback(request, env, url) {
  const state = String(url.searchParams.get("state") || "");
  const requestedInstallationId = String(url.searchParams.get("installation_id") || "");
  const code = String(url.searchParams.get("code") || "");
  if (url.searchParams.get("error")) return new Response("GitHub authorization was declined.", { status: 403 });
  if (!/^[a-f0-9]{64}$/.test(state) || (requestedInstallationId && !/^[0-9]+$/.test(requestedInstallationId)) ||
      !/^[A-Za-z0-9._-]{8,200}$/.test(code)) {
    return new Response("GitHub App callback rejected: invalid OAuth callback.", { status: 400 });
  }
  if (!env.KV) return new Response("GitHub App state storage unavailable.", { status: 503 });
  const key = await stateKey(state);
  let pending;
  try { pending = await env.KV.get(key, "json"); } catch { return new Response("GitHub App state storage unavailable.", { status: 503 }); }
  if (!pending || pending.version !== 1 || !pending.user || Date.now() - Number(pending.created_at || 0) > STATE_TTL * 1000) {
    return new Response("GitHub App state expired or already used. Return to the app and connect again.", { status: 400 });
  }
  await env.KV.delete(key);
  try {
    const config = appConfig(env);
    if (!config.ok) throw new Error(config.msg);
    const callbackUrl = String(pending.callback_url || "");
    const expectedCallbackUrl = new URL("/api/github/app/callback", url.origin).toString();
    if (callbackUrl !== expectedCallbackUrl) {
      throw new Error("OAuth callback URL changed between authorization and callback; stored=" +
        callbackUrl.slice(0, 220) + "; received=" + expectedCallbackUrl.slice(0, 220));
    }

    // Verify that the configured App ID, Client ID and private key all identify
    // the same GitHub App before attempting the one-time code exchange.
    const appIdentity = await githubRequest("/app", await appJwt(env));
    if (String(appIdentity.data.id || "") !== config.appId ||
        String(appIdentity.data.client_id || "") !== config.clientId ||
        String(appIdentity.data.slug || "") !== config.slug) {
      console.error("github_app_identity_mismatch", {
        configured_app_id: config.appId,
        github_app_id: String(appIdentity.data.id || ""),
        configured_client_id: config.clientId,
        github_client_id: String(appIdentity.data.client_id || ""),
        configured_slug: config.slug,
        github_slug: String(appIdentity.data.slug || "")
      });
      throw new Error("GitHub App identity mismatch: Worker App ID / Client ID / slug do not match the App identified by its private key.");
    }

    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "openmanus-gateway-github-app" },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, code, redirect_uri: callbackUrl })
    });
    const tokenRaw = await tokenResponse.text();
    let oauth = {};
    try { oauth = tokenRaw ? JSON.parse(tokenRaw) : {}; }
    catch {
      const parsed = new URLSearchParams(tokenRaw);
      oauth = Object.fromEntries(parsed.entries());
    }
    if (!tokenResponse.ok || !oauth.access_token) {
      const detail = {
        http_status: tokenResponse.status,
        error: String(oauth.error || "missing_access_token"),
        error_description: String(oauth.error_description || tokenRaw || "GitHub returned no access token")
          .replaceAll(config.clientSecret, "[redacted]").slice(0, 500),
        error_uri: String(oauth.error_uri || "").slice(0, 300),
        client_id: config.clientId,
        callback_url: callbackUrl
      };
      console.error("github_oauth_code_exchange_failed", detail);
      throw new Error("GitHub OAuth token exchange rejected: " + JSON.stringify(detail));
    }
    const userToken = String(oauth.access_token);
    const githubUser = await githubRequest("/user", userToken);
    if (!githubUser.data.id || !githubUser.data.login) throw new Error("GitHub did not return an authenticated user identity");
    const accessibleInstallations = [];
    for (let page = 1; page <= 5; page++) {
      const result = await githubRequest("/user/installations?per_page=100&page=" + page, userToken);
      const rows = Array.isArray(result.data.installations) ? result.data.installations : [];
      accessibleInstallations.push(...rows.filter(item => String(item.app_id) === config.appId));
      if (rows.length < 100) break;
    }
    let authorizedInstallation = null;
    if (requestedInstallationId) {
      authorizedInstallation = accessibleInstallations.find(item => String(item.id) === requestedInstallationId) || null;
    } else if (accessibleInstallations.length === 1) {
      authorizedInstallation = accessibleInstallations[0];
    } else if (accessibleInstallations.length > 1) {
      const error = new Error("This GitHub user has multiple installations of this App; keep one installation per product account before connecting.");
      error.status = 409;
      throw error;
    }
    if (!authorizedInstallation) {
      // No existing Installation is visible to this authenticated GitHub user.
      // Continue the same one-click flow by sending them to install/configure
      // the App with a fresh, one-time state bound to the same product user.
      if (!requestedInstallationId && accessibleInstallations.length === 0) {
        const installState = randomHex(32);
        await env.KV.put(await stateKey(installState), JSON.stringify({
          version: 1, user: String(pending.user), callback_url: String(pending.callback_url || new URL("/api/github/app/callback", url.origin).toString()), created_at: Date.now(), phase: "installation"
        }), { expirationTtl: STATE_TTL });
        const installUrl = "https://github.com/apps/" + encodeURIComponent(config.slug) +
          "/installations/new?state=" + encodeURIComponent(installState);
        return Response.redirect(installUrl, 302);
      }
      const error = new Error("The signed-in GitHub user does not have access to the requested GitHub App installation");
      error.status = 403;
      throw error;
    }
    const installationId = String(authorizedInstallation.id);
    const jwt = await appJwt(env);
    const installation = await githubRequest("/app/installations/" + installationId, jwt);
    const token = await installationToken(env, installationId);
    const repositories = await listInstallationRepositories(token);
    const account = installation.data.account || {};
    if (!account.id || !account.login || !repositories.length || String(installation.data.app_id || config.appId) !== config.appId) {
      return new Response("GitHub App installation has no accessible repositories or does not match this App.", { status: 403 });
    }
    const record = {
      version: 1, user: String(pending.user), installation_id: installationId,
      account_id: String(account.id), account_login: String(account.login),
      github_user_id: String(githubUser.data.id), github_user_login: String(githubUser.data.login),
      selected_repository_ids: repositories.map(repo => String(repo.id)), authorized_repository_ids: repositories.map(repo => String(repo.id)), connected_at: new Date().toISOString(),
      repository_count_at_connect: repositories.length
    };
    await env.KV.put(await userKey(pending.user), JSON.stringify(record), { expirationTtl: INSTALLATION_TTL });
    const destination = String(env.GITHUB_APP_FRONTEND_URL || "https://zhineng-et5.pages.dev").replace(/\/$/, "");
    return Response.redirect(destination + "/?github_app=connected", 302);
  } catch (error) {
    return new Response("GitHub App installation could not be verified: " + String(error.message || "request failed").slice(0, 900), { status: error.status || 502 });
  }
}
async function status(env, user) {
  try {
    const live = await getLiveConnection(env, user);
    if (!live.record) return json({
      ok: true, connected: false, repositories: [], selected_repository_ids: [],
      permissions: {}, capabilities: {
        contents_read: false, actions_read: false, actions_dispatch: false,
        direct_contents_write: false, direct_git_ref_write: false, write_via_relay: false,
        write_transport: "controlled-workflow-dispatch-relay.yml"
      }
    });
    const selected = new Set(live.record.selected_repository_ids.map(String));
    const permissions = live.permissions || {};
    const canRead = value => ["read", "write"].includes(String(value || "").toLowerCase());
    const actionsWrite = String(permissions.actions || "").toLowerCase() === "write";
    let relayAvailable = false;
    const relayRepo = live.repositories.find(repo => selected.has(String(repo.id))) || live.repositories[0] || null;
    if (actionsWrite && relayRepo) {
      try {
        const relayPath = "/repos/" + relayRepo.full_name + "/actions/workflows/" + RELAY_WORKFLOW;
        const relayContentPath = "/repos/" + relayRepo.full_name + "/contents/" + RELAY_WORKFLOW_PATH +
          "?ref=" + encodeURIComponent(relayRepo.default_branch || "main");
        const [relayWorkflow, relayContent, writeWorkflow] = await Promise.all([
          githubRequest(relayPath, live.token),
          githubRequest(relayContentPath, live.token),
          githubRequest("/repos/" + relayRepo.full_name + "/actions/workflows/workbench-github-write.yml", live.token)
        ]);
        const writeWorkflowAvailable = writeWorkflow.data.state === "active" &&
          writeWorkflow.data.path === ".github/workflows/workbench-github-write.yml";
        relayAvailable = relayWorkflow.data.state === "active" &&
          relayWorkflow.data.path === RELAY_WORKFLOW_PATH &&
          relayWorkflowContractValid(relayContent.data.content) &&
          writeWorkflowAvailable;
      } catch {
        relayAvailable = false;
      }
    }
    return json({
      ok: true, connected: true,
      account: { login: live.record.account_login, id: live.record.account_id },
      repositories: live.repositories.map(repo => ({ ...repo, selected: selected.has(repo.id) })),
      selected_repository_ids: [...selected],
      permissions,
      capabilities: {
        contents_read: canRead(permissions.contents),
        actions_read: canRead(permissions.actions),
        actions_dispatch: actionsWrite,
        direct_contents_write: false,
        direct_git_ref_write: false,
        write_via_relay: actionsWrite && relayAvailable,
        relay_available: relayAvailable,
        write_transport: "controlled-workflow-dispatch-relay.yml"
      }
    });
  } catch (error) {
    return json({ ok: false, msg: "GitHub Installation 无法验证，已拒绝列出或执行仓库。 " + String(error.message || "").slice(0, 180) }, error.status || 503);
  }
}
async function saveSelection(env, user, request) {
  const requestId = request.headers.get("cf-ray") || crypto.randomUUID();
  const origin = request.headers.get("Origin") || "";
  let body;
  try { body = await request.json(); } catch {
    console.warn("github_app_repository_selection_invalid_json", { request_id: requestId, origin });
    return json({ ok: false, code: "INVALID_JSON", request_id: requestId, msg: "请求内容不是有效 JSON" }, 400);
  }
  if (!Array.isArray(body.selected_repository_ids) || body.selected_repository_ids.length > 500) return json({ ok: false, code: "INVALID_SELECTION", request_id: requestId, msg: "selected_repository_ids 必须是最多 500 个仓库 ID 的数组" }, 400);
  const ids = body.selected_repository_ids.map(String);
  if (ids.some(id => !/^\d+$/.test(id)) || new Set(ids).size !== ids.length) return json({ ok: false, code: "INVALID_SELECTION", request_id: requestId, msg: "仓库 ID 无效或重复" }, 400);
  console.info("github_app_repository_selection_received", {
    request_id: requestId, method: "PUT", path: "/api/github/app/repositories",
    origin, selected_count: ids.length
  });
  try {
    const live = await getLiveConnection(env, user);
    if (!live.record) return json({ ok: false, code: "INSTALLATION_NOT_CONNECTED", request_id: requestId, msg: "请先连接 GitHub App" }, 403);
    const available = new Set(live.repositories.map(repo => repo.id));
    if (ids.some(id => !available.has(id))) return json({ ok: false, code: "REPOSITORY_OUTSIDE_INSTALLATION", request_id: requestId, msg: "所选仓库不在 GitHub 当前 Installation 授权范围内" }, 403);
    live.record.selected_repository_ids = ids;
    live.record.authorized_repository_ids = live.repositories.map(repo => String(repo.id));
    live.record.repository_count_at_connect = live.record.authorized_repository_ids.length;
    await env.KV.put(await userKey(user), JSON.stringify(live.record), { expirationTtl: INSTALLATION_TTL });
    console.info("github_app_repository_selection_saved", { request_id: requestId, selected_count: ids.length, status: 200 });
    return json({ ok: true, request_id: requestId, selected_repository_ids: ids });
  } catch (error) {
    const github = error.github || null;
    const message = String(error.message || "request failed").slice(0, 500);
    console.error("github_app_repository_selection_failed", {
      request_id: requestId, status: error.status || 503, message, github
    });
    const detail = github
      ? "GitHub API HTTP " + github.http_status + ": " + github.message
      : message;
    return json({
      ok: false, code: "GITHUB_REPOSITORY_SELECTION_FAILED", request_id: requestId,
      msg: "GitHub 授权范围验证或保存失败：" + detail,
      upstream: github
    }, error.status || 503);
  }
}
function relayWorkflowContractValid(encodedContent) {
  let source = "";
  try {
    source = atob(String(encodedContent || "").replace(/\s/g, ""));
  } catch {
    return false;
  }
  if (!source || source.length > 128000) return false;
  source = source.replace(/\r\n/g, "\n").replace(/\\n/g, "\n");
  const contract = [
    /(?:^|\n)on:\s*\n\s+workflow_dispatch:\s*\n\s+inputs:/,
    /(?:^|\n)\s+target_workflow:\s*\n/,
    /(?:^|\n)\s+target_ref:\s*\n/,
    /(?:^|\n)\s+target_inputs:\s*\n/,
    /(?:^|\n)\s+issue_comment:\s*\n\s+types:\s*\[created\]/,
    /github\.event\.issue\.number\s*==\s*77/,
    /github\.event\.comment\.author_association/,
    /startsWith\(github\.event\.comment\.body,\s*['"]\/dispatch\s+['"]\)/,
    /(?:^|\n)permissions:\s*\n\s+actions:\s*write(?:\s|$)/,
    /workbench-github-write\.yml/,
    /SKIP_DUPLICATE_REQUEST_ID/,
    /RELAY_ACTIONS_TOKEN:/,
    /["']Authorization["']:\s*["']Bearer ["']\s*\+\s*token/,
    /actions\/workflows\/.*\/dispatches/,
    /method=["']POST["']/,
    /TRIGGER_ACTOR:\s*\$\{\{\s*github\.actor\s*\}\}/,
    /if lower == ["']workbench-github-write\.yml["']:\s*if os\.environ\["EVENT_NAME"\] != ["']workflow_dispatch["']/,
    /os\.environ\.get\(["']TRIGGER_ACTOR["']\) != ["']openmanus-gateway-app\[bot\]["']/,
    /mcp-\[0-9a-f\]\{48\}/,
    /inputs\.get\(["']operation["']\) not in \{"create_branch",\s*"update_file",\s*"patch_file",\s*"delete_file",\s*"delete_branch",\s*"merge_branch",\s*"rollback"\}/,
    /expected_branch_sha/,
    /patch_file/,
    /diff_paths != \[\(path, path\)\]/
  ];
  if (!contract.every(pattern => pattern.test(source))) return false;
  if (/^\s+contents:\s*write\s*$/m.test(source)) return false;
  return true;
}
async function dispatch(env, user, request) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, msg: "请求内容不是有效 JSON" }, 400); }
  const repositoryId = String(body.repository_id || "");
  if (!/^\d+$/.test(repositoryId)) return json({ ok: false, msg: "缺少有效 repository_id" }, 400);
  try {
    const live = await getLiveConnection(env, user);
    if (!live.record) return json({ ok: false, msg: "请先连接 GitHub App" }, 403);
    if (!live.record.selected_repository_ids.includes(repositoryId)) return json({ ok: false, msg: "该仓库未被当前用户选中授权，Default Deny。" }, 403);
    const repo = live.repositories.find(item => item.id === repositoryId);
    if (!repo || repo.owner.toLowerCase() !== String(live.record.account_login || "").toLowerCase()) return json({ ok: false, msg: "该仓库不属于当前 GitHub App Installation 账户或已不在授权范围内" }, 403);
    const requestedRef = body.target_ref == null || body.target_ref === "" ? repo.default_branch : String(body.target_ref);
    if (requestedRef !== repo.default_branch) return json({ ok: false, msg: "当前入口只允许触发该仓库默认分支；拒绝其他 ref。" }, 403);
    const relayContent = await githubRequest("/repos/" + repo.full_name + "/contents/.github/workflows/" + RELAY_WORKFLOW + "?ref=" + encodeURIComponent(repo.default_branch), live.token);
    if (!relayWorkflowContractValid(relayContent.data.content)) return json({ ok: false, code: "RELAY_WORKFLOW_CONTRACT_INVALID", msg: "目标仓库 Relay 文件未通过受控协议校验；拒绝执行。" }, 409);
    const relay = await githubRequest("/repos/" + repo.full_name + "/actions/workflows/" + RELAY_WORKFLOW, live.token);
    if (relay.data.state !== "active" || relay.data.path !== ".github/workflows/" + RELAY_WORKFLOW) {
      return json({ ok: false, msg: "目标仓库缺少启用状态的受控 Relay workflow" }, 409);
    }
    const target = await githubRequest("/repos/" + repo.full_name + "/actions/workflows/" + TARGET_WORKFLOW, live.token);
    if (target.data.state !== "active" || target.data.path !== ".github/workflows/" + TARGET_WORKFLOW) {
      return json({ ok: false, msg: "目标仓库缺少启用状态的 verify-project.yml，拒绝触发 Relay" }, 409);
    }
    const targetRef = repo.default_branch;
    if (!validRef(targetRef)) return json({ ok: false, msg: "仓库默认分支 ref 格式无效" }, 409);
    const requestId = String(body.request_id || ("github-app-" + Date.now() + "-" + randomHex(8))).slice(0, 160);
    if (typeof env.__codeMcpCall !== "function") return json({ ok: false, msg: "统一 MCP Relay 执行器不可用，拒绝直接 workflow_dispatch。" }, 503);
    const dispatched = await env.__codeMcpCall(user, repo.full_name, body.task_id || "", "dispatch_workflow", {
      target_workflow: TARGET_WORKFLOW,
      target_ref: targetRef,
      target_inputs: { ref: targetRef, request_id: requestId }
    }, { confirmed: false });
    if (!dispatched || !dispatched.ok) {
      const status = dispatched && dispatched.status || 502;
      return json({
        ok: false,
        code: dispatched && dispatched.code || ("HTTP_" + String(status)),
        tool: dispatched && dispatched.tool || "dispatch_workflow",
        task_id: dispatched && dispatched.task_id || "",
        request_id: dispatched && dispatched.request_id || "",
        error_summary: dispatched && dispatched.error_summary || String(dispatched && (dispatched.msg || dispatched.text) || "MCP Relay dispatch failed").slice(0, 240),
        msg: String(dispatched && (dispatched.msg || dispatched.text) || "MCP Relay dispatch 失败").slice(0, 700)
      }, status);
    }
    let result = {};
    try { result = JSON.parse(String(dispatched.text || "{}")); } catch {}
    return json({
      ok: true, dispatched: true, repository: repo.full_name,
      relay_workflow: RELAY_WORKFLOW, target_workflow: TARGET_WORKFLOW,
      relay_ref: repo.default_branch, target_ref: targetRef,
      relay_run_id: result.run_id ? String(result.run_id) : "",
      relay_run_url: String(result.run_url || ""),
      target_run_id: result.target_run_id ? String(result.target_run_id) : "",
      target_run_url: String(result.target_run_url || ""),
      request_id: dispatched.request_id || "",
      status: result.status || "running",
      conclusion: result.conclusion || null,
      message: "已通过原 my-github-mcp dispatch_workflow 工具调用受控 Relay；目标 Run 尚未完成时保持 running。"
    }, 202);
  } catch (error) {
    return json({ ok: false, msg: "GitHub dispatch 被拒绝或上游失败：" + String(error.message || "request failed").slice(0, 220) }, error.status || 502);
  }
}
export async function githubAppRoute(request, env, user, url = new URL(request.url)) {
  const path = url.pathname;
  if (path === "/api/github/app/callback" && request.method === "GET") return callback(request, env, url);
  if (path === "/api/github/app/install" && request.method === "GET") return launchInstall(env, url);
  if (!user) return json({ ok: false, msg: "需要有效的聚合体登录会话" }, 401);
  if ((path === "/api/github/app/install" || path === "/api/github/app/connect") && request.method === "POST") return startConnect(env, user, url);
  if (path === "/api/github/app/status" && request.method === "GET") return status(env, user);
  if (path === "/api/github/app/repositories" && request.method === "PUT") return saveSelection(env, user, request);
  if (path === "/api/github/app/dispatch" && request.method === "POST") return dispatch(env, user, request);
  if (path === "/api/github/app/connection" && request.method === "DELETE") {
    if (!env.KV) return json({ ok: false, msg: "GitHub App state storage is unavailable" }, 503);
    await env.KV.delete(await userKey(user));
    return json({ ok: true, disconnected: true });
  }
  return json({ ok: false, msg: "Not found" }, 404);
}
