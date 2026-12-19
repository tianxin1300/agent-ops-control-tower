import app, { CodeClaimDO } from "../worker.js";

export { CodeClaimDO };

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
});

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/__e2e/")) {
      const providedSecret = request.headers.get("x-workbench-e2e") || "";
      if (!env.WORKBENCH_E2E_SECRET || providedSecret !== env.WORKBENCH_E2E_SECRET) {
        // Diagnostic contains only presence/match booleans; never log either secret value.
        console.log("[E2E] secret gate rejected request", JSON.stringify({
          path: url.pathname,
          secretConfigured: !!env.WORKBENCH_E2E_SECRET,
          headerPresent: !!providedSecret
        }));
        return new Response("Not found", { status: 404 });
      }
      if (url.pathname === "/__e2e/kv/probe" && request.method === "GET") {
        if (!env.KV) return json({ ok: false, code: "kv_unbound" }, 503);
        const key = "__e2e_probe:" + Date.now() + ":" + Math.random().toString(36).slice(2);
        try {
          await env.KV.put(key, "ready", { expirationTtl: 60 });
          const value = await env.KV.get(key);
          await env.KV.delete(key);
          return json({ ok: value === "ready" });
        } catch (_) {
          return json({ ok: false, code: "kv_unavailable" }, 503);
        }
      }
      if (url.pathname === "/__e2e/do/workbench-state" && request.method === "GET") {
        if (!env.CODE_CLAIMS) return json({ ok: false, code: "claims_unbound" }, 503);
        const scopeRepo = String(url.searchParams.get("repo") || "").toLowerCase();
        if (!scopeRepo) return json({ ok: false, code: "repo_missing" }, 400);
        const id = env.CODE_CLAIMS.idFromName("workbench:" + scopeRepo);
        const stub = env.CODE_CLAIMS.get(id);
        return stub.fetch("https://workbench-lock/state", { method: "GET", headers: { "Content-Type": "application/json" } });
      }
      if (url.pathname.startsWith("/__e2e/do/")) {
        const action = url.pathname.slice("/__e2e/do/".length);
        const allowed = ["branch-lock", "branch-renew", "branch-unlock", "create", "claim", "finish", "discard", "discard-release", "clear", "state", "unknown"];
        if (!allowed.includes(action)) return json({ ok: false }, 404);
        if (action === "state" && request.method !== "GET") return json({ ok: false, msg: "state requires GET" }, 405);
        if (action !== "state" && request.method !== "POST") return json({ ok: false, msg: "DO mutation requires POST" }, 405);
        const body = request.method === "GET" ? {} : await request.json().catch(() => ({}));
        if (!env.CODE_CLAIMS) return json({ ok: false, msg: "CODE_CLAIMS is not bound" }, 503);
        const scopeRepo = String(body.scope_repo || body.repo || url.searchParams.get("repo") || "probe").toLowerCase();
        const scope = String(body.scope || url.searchParams.get("scope") || "shared");
        const id = env.CODE_CLAIMS.idFromName("e2e:" + scopeRepo + ":" + scope);
        const stub = env.CODE_CLAIMS.get(id);
        const response = await stub.fetch("https://workbench-lock/" + action, {
          method: request.method,
          headers: { "Content-Type": "application/json" },
          ...(request.method === "GET" ? {} : { body: JSON.stringify(body) })
        });
        if (response.status === 404) {
          console.log("[E2E] Durable Object action returned 404", JSON.stringify({ action, method: request.method }));
        }
        return response;
      }
      if (url.pathname === "/__e2e/kv/history" && request.method === "GET") {
        if (!env.KV) return json({ ok: false, msg: "KV is not bound" }, 503);
        const listed = await env.KV.list({ prefix: "code:history" });
        const rows = [];
        for (const key of listed.keys || []) {
          const value = await env.KV.get(key.name, "json");
          if (Array.isArray(value)) rows.push(...value.map(row => ({ ...row, _kv_key: key.name })));
          else if (value) rows.push({ _kv_key: key.name, value });
        }
        return json({ ok: true, keys: (listed.keys || []).map(key => key.name), rows });
      }
      return json({ ok: false }, 404);
    }
    return app.fetch(request, env, ctx);
  }
};
