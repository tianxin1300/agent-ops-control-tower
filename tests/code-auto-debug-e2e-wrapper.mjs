import worker, { CodeClaimDO, CodeRunnerDO } from '../worker.js';

export class E2EKV {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const key = url.searchParams.get('key') || '';
    if (!key) return new Response('missing key', { status: 400 });
    if (url.pathname === '/get' && request.method === 'GET') {
      const value = await this.state.storage.get(key);
      if (value === undefined) return new Response('', { status: 404 });
      return Response.json({ value });
    }
    if (url.pathname === '/put' && request.method === 'POST') {
      await this.state.storage.put(key, await request.text());
      return Response.json({ ok: true });
    }
    if (url.pathname === '/delete' && request.method === 'DELETE') {
      const deleted = await this.state.storage.delete(key);
      return Response.json({ ok: true, deleted });
    }
    if (url.pathname === '/list' && request.method === 'GET') {
      const values = await this.state.storage.list({ prefix: url.searchParams.get('prefix') || '' });
      return Response.json({ keys: [...values.keys()].map(name => ({ name })), list_complete: true });
    }
    return new Response('not found', { status: 404 });
  }
}

export { CodeClaimDO, CodeRunnerDO };

function createKV(env) {
  const id = env.TEST_KV.idFromName('code-auto-debug-e2e-kv');
  const stub = env.TEST_KV.get(id);
  return {
    async get(key, type) {
      const response = await stub.fetch('https://e2e-kv/get?key=' + encodeURIComponent(String(key)));
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('E2E KV get failed: ' + response.status);
      const body = await response.json();
      const mode = typeof type === 'string' ? type : type && type.type;
      return mode === 'json' ? JSON.parse(body.value) : body.value;
    },
    async put(key, value) {
      const body = typeof value === 'string' ? value : JSON.stringify(value);
      const response = await stub.fetch('https://e2e-kv/put?key=' + encodeURIComponent(String(key)), {
        method: 'POST',
        body
      });
      if (!response.ok) throw new Error('E2E KV put failed: ' + response.status);
    },
    async delete(key) {
      const response = await stub.fetch('https://e2e-kv/delete?key=' + encodeURIComponent(String(key)), { method: 'DELETE' });
      if (!response.ok) throw new Error('E2E KV delete failed: ' + response.status);
    },
    async list(options = {}) {
      const response = await stub.fetch('https://e2e-kv/list?prefix=' + encodeURIComponent(String(options.prefix || '')));
      if (!response.ok) throw new Error('E2E KV list failed: ' + response.status);
      return response.json();
    }
  };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const kv = createKV(env);
    if (url.pathname === '/__e2e/seed' && request.method === 'POST') {
      if (!env.E2E_BOOTSTRAP_SECRET || request.headers.get('X-E2E-Secret') !== env.E2E_BOOTSTRAP_SECRET) {
        return new Response('forbidden', { status: 403 });
      }
      const body = await request.json().catch(() => ({}));
      if (!body.token || !body.user) return Response.json({ ok: false, msg: 'token and user required' }, { status: 400 });
      await kv.put('token:' + String(body.token), String(body.user));
      return Response.json({ ok: true });
    }
    return worker.fetch(request, { ...env, KV: kv }, ctx);
  }
};
