const test = require('node:test');
const assert = require('node:assert/strict');

let worker;
const workerReady = import('../worker.js').then(module => { worker = module.default; });

const tool = {
  type: 'function',
  function: {
    name: 'lookup',
    description: 'Test-only no-op tool schema',
    parameters: { type: 'object', properties: {}, required: [] }
  }
};

function fixtureKV() {
  const rows = new Map([
    ['token:alice-token', 'alice'],
    ['token:bob-token', 'bob']
  ]);
  return {
    rows,
    async get(key, type) {
      const value = rows.get(key);
      if (type === 'json' && typeof value === 'string') return JSON.parse(value);
      return value ?? null;
    },
    async put(key, value) { rows.set(key, value); }
  };
}

async function postCompletion(env, body) {
  await workerReady;
  const waits = [];
  const response = await worker.fetch(new Request('https://worker.test/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }), env, { waitUntil(promise) { waits.push(promise); } });
  const payload = await response.json();
  await Promise.all(waits);
  return { response, payload };
}

function requestBody(token, taskId, parentTaskId) {
  return {
    token,
    task_id: taskId,
    ...(parentTaskId === undefined ? {} : { parent_task_id: parentTaskId }),
    messages: [{ role: 'user', content: 'runtime context test' }],
    tools: [tool],
    tool_choice: 'auto'
  };
}

test('S5-OPENAI-PARENT-RUNTIME-01: same-owner completed parent is bound into the child UEAP context', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { role: 'assistant', content: 'runtime test response' } }]
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    const env = { KV: fixtureKV(), GROQ_KEYS: 'test-only-key' };
    const parent = await postCompletion(env, requestBody('alice-token', 'task-parent-runtime01'));
    assert.equal(parent.response.status, 200);
    const parentRecord = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-parent-runtime01'));
    assert.equal(parentRecord.audit_status, 'complete');
    assert.equal(parentRecord.execution_context.user, 'alice');

    const child = await postCompletion(env, requestBody('alice-token', 'task-child-runtime01', 'task-parent-runtime01'));
    assert.equal(child.response.status, 200);
    const childRecord = JSON.parse(env.KV.rows.get('execution:channel:openai_api:task-child-runtime01'));
    assert.equal(childRecord.execution_context.ueap.parent_task_id, 'task-parent-runtime01');
    assert.equal(childRecord.execution_context.ueap.actor, 'alice');
    assert.equal(childRecord.audit_status, 'complete');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('S5-OPENAI-PARENT-RUNTIME-02: another user cannot attach an existing parent execution', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('model provider must not be called for a rejected parent');
  };
  try {
    const env = { KV: fixtureKV() };
    env.KV.rows.set('execution:channel:openai_api:task-parent-runtime02', JSON.stringify({
      task_id: 'task-parent-runtime02',
      audit_status: 'complete',
      execution_context: {
        version: 1, user: 'alice', repo: 'channel/openai_api', ref: 'events',
        task_id: 'task-parent-runtime02', operation: 'channel.openai_api.event',
        session: 'openai:parent-runtime02', request_id: 'request-parent-runtime02',
        trace_id: 'request-parent-runtime02', at: new Date().toISOString(),
        policy: { ok: true, scope: { taskKey: 'task-parent-runtime02', principal: 'alice', repo: 'channel/openai_api', ref: 'events' } },
        ueap: { actor: 'alice', parent_task_id: '', agent_run_id: 'task-parent-runtime02' }
      }
    }));
    const result = await postCompletion(env, requestBody('bob-token', 'task-child-runtime02', 'task-parent-runtime02'));
    assert.equal(result.response.status, 403);
    assert.equal(result.payload.error, 'parent_task_forbidden');
    assert.equal(env.KV.rows.has('execution:channel:openai_api:task-child-runtime02'), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('S5-OPENAI-PARENT-RUNTIME-03: anonymous, missing and self-referential parent links fail closed', async () => {
  const env = { KV: fixtureKV() };
  const anonymous = await postCompletion(env, requestBody(undefined, 'task-child-runtime03', 'task-parent-runtime03'));
  assert.equal(anonymous.response.status, 403);
  assert.equal(anonymous.payload.error, 'parent_task_forbidden');

  const missing = await postCompletion(env, requestBody('alice-token', 'task-child-runtime04', 'task-parent-missing04'));
  assert.equal(missing.response.status, 403);
  assert.equal(missing.payload.error, 'parent_task_forbidden');

  const self = await postCompletion(env, requestBody('alice-token', 'task-self-runtime05', 'task-self-runtime05'));
  assert.equal(self.response.status, 400);
  assert.equal(self.payload.error, 'parent_task_invalid');
});

test('S5-OPENAI-PARENT-RUNTIME-04: incomplete parent evidence and unavailable KV fail closed', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('model provider must not be called for a rejected parent');
  };
  try {
    const env = { KV: fixtureKV() };
    env.KV.rows.set('execution:channel:openai_api:task-parent-runtime06', JSON.stringify({
      task_id: 'task-parent-runtime06',
      audit_status: 'partial',
      execution_context: {
        version: 1, user: 'alice', repo: 'channel/openai_api', ref: 'events',
        task_id: 'task-parent-runtime06', operation: 'channel.openai_api.event',
        session: 'openai:parent-runtime06', request_id: 'request-parent-runtime06',
        trace_id: 'request-parent-runtime06', at: new Date().toISOString(),
        policy: { ok: true, scope: { taskKey: 'task-parent-runtime06', principal: 'alice', repo: 'channel/openai_api', ref: 'events' } },
        ueap: { actor: 'alice', parent_task_id: '', agent_run_id: 'task-parent-runtime06' }
      }
    }));
    const partial = await postCompletion(env, requestBody('alice-token', 'task-child-runtime06', 'task-parent-runtime06'));
    assert.equal(partial.response.status, 403);
    assert.equal(partial.payload.error, 'parent_task_forbidden');

    const originalGet = env.KV.get.bind(env.KV);
    env.KV.get = async (key, type) => {
      if (key === 'execution:channel:openai_api:task-parent-runtime07') throw new Error('KV unavailable');
      return originalGet(key, type);
    };
    const unavailable = await postCompletion(env, requestBody('alice-token', 'task-child-runtime07', 'task-parent-runtime07'));
    assert.equal(unavailable.response.status, 503);
    assert.equal(unavailable.payload.error, 'parent_task_lookup_unavailable');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('S5-OPENAI-PARENT-RUNTIME-05: inconsistent parent record identity or channel is rejected', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('model provider must not be called for a rejected parent');
  };
  try {
    const env = { KV: fixtureKV() };
    const makeRecord = (taskId) => ({
      task_id: taskId,
      audit_status: 'complete',
      execution_context: {
        version: 1, user: 'alice', repo: 'channel/openai_api', ref: 'events',
        task_id: taskId, operation: 'channel.openai_api.event',
        session: 'openai:' + taskId, request_id: 'request-' + taskId,
        trace_id: 'request-' + taskId, at: new Date().toISOString(),
        policy: { ok: true, scope: { taskKey: taskId, principal: 'alice', repo: 'channel/openai_api', ref: 'events', channel: 'openai_api' } },
        ueap: { actor: 'alice', parent_task_id: '', agent_run_id: taskId }
      }
    });

    const wrongId = makeRecord('task-parent-runtime08');
    wrongId.task_id = 'task-other-runtime08';
    env.KV.rows.set('execution:channel:openai_api:task-parent-runtime08', JSON.stringify(wrongId));
    const mismatchedId = await postCompletion(env, requestBody('alice-token', 'task-child-runtime08', 'task-parent-runtime08'));
    assert.equal(mismatchedId.response.status, 403);

    const wrongChannel = makeRecord('task-parent-runtime09');
    wrongChannel.execution_context.policy.scope.channel = 'dify';
    env.KV.rows.set('execution:channel:openai_api:task-parent-runtime09', JSON.stringify(wrongChannel));
    const mismatchedChannel = await postCompletion(env, requestBody('alice-token', 'task-child-runtime09', 'task-parent-runtime09'));
    assert.equal(mismatchedChannel.response.status, 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
