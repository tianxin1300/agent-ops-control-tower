'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

async function signSlackRequest(secret, timestamp, rawBody) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(`v0:${timestamp}:${rawBody}`));
  return 'v0=' + Array.from(new Uint8Array(sigBuf), b => b.toString(16).padStart(2, '0')).join('');
}

function auditKV() {
  const rows = new Map();
  return {
    async get(key, type) {
      const value = rows.get(key);
      return type === 'json' && typeof value === 'string' ? JSON.parse(value) : value ?? null;
    },
    async put(key, value) { rows.set(key, value); },
    async list({ prefix, limit }) {
      return { keys: [...rows.keys()].filter(key => key.startsWith(prefix)).slice(0, limit).map(name => ({ name })) };
    }
  };
}

test('SLACK-001: GET /api/slack/events returns endpoint diagnostics without exposing secret values', async () => {
  const { default: worker } = await import('../worker.js');
  const env = {
    SLACK_SIGNING_SECRET: 'test_secret_123',
    SLACK_BOT_TOKEN: 'xoxb-test-token',
    GEMINI_API_KEY: 'test-gemini-key'
  };

  const res = await worker.fetch(new Request('https://worker.test/api/slack/events', { method: 'GET' }), env, {});
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.endpoint, '/api/slack/events');
  assert.equal(data.status, 'ready');
  assert.equal(data.signing_secret_configured, true);
  assert.equal(data.bot_token_configured, true);
  assert.equal(data.gemini_configured, true);
  assert.equal(JSON.stringify(data).includes('test_secret_123'), false, 'secrets must never be leaked');
  assert.equal(JSON.stringify(data).includes('xoxb-test-token'), false);
  assert.equal(JSON.stringify(data).includes('test-gemini-key'), false);
});

test('SLACK-002: POST /api/slack/events fails closed when unsigned, invalid signature, or expired timestamp', async () => {
  const { default: worker } = await import('../worker.js');
  const secret = 'valid_slack_secret_321';
  const env = { SLACK_SIGNING_SECRET: secret };
  const rawBody = JSON.stringify({ type: 'url_verification', challenge: 'challenge_123' });

  // 1. Missing signature header
  const noSigRes = await worker.fetch(new Request('https://worker.test/api/slack/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: rawBody
  }), env, {});
  assert.equal(noSigRes.status, 401);

  // 2. Tampered signature
  const now = Math.floor(Date.now() / 1000);
  const badSigRes = await worker.fetch(new Request('https://worker.test/api/slack/events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-slack-request-timestamp': String(now),
      'x-slack-signature': 'v0=0000000000000000000000000000000000000000000000000000000000000000'
    },
    body: rawBody
  }), env, {});
  assert.equal(badSigRes.status, 401);

  // 3. Expired timestamp (> 300 seconds)
  const expiredTime = now - 600;
  const expiredSig = await signSlackRequest(secret, String(expiredTime), rawBody);
  const expiredRes = await worker.fetch(new Request('https://worker.test/api/slack/events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-slack-request-timestamp': String(expiredTime),
      'x-slack-signature': expiredSig
    },
    body: rawBody
  }), env, {});
  assert.equal(expiredRes.status, 401);
});

test('SLACK-003: POST /api/slack/events URL verification handshake returns challenge', async () => {
  const { default: worker } = await import('../worker.js');
  const secret = 'signing_secret_handshake';
  const env = { SLACK_SIGNING_SECRET: secret };
  const rawBody = JSON.stringify({
    type: 'url_verification',
    token: 'Jhj5dZrVaK7ZwHHjRyZWjbDl',
    challenge: '3eZbrw1aBm2rZgRNFDxV2595E9CY3gmdALWMmHkvFXO7tYXAYM8P'
  });
  const now = Math.floor(Date.now() / 1000);
  const sig = await signSlackRequest(secret, String(now), rawBody);

  const res = await worker.fetch(new Request('https://worker.test/api/slack/events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-slack-request-timestamp': String(now),
      'x-slack-signature': sig
    },
    body: rawBody
  }), env, {});

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.challenge, '3eZbrw1aBm2rZgRNFDxV2595E9CY3gmdALWMmHkvFXO7tYXAYM8P');
});

test('SLACK-004: @Gemini app_mention cleans mention tags, enforces Chinese reply prompt, and posts to Slack thread', async () => {
  const { default: worker } = await import('../worker.js');
  const secret = 'signing_secret_mention';
  const slackCalls = [];
  const geminiCalls = [];

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const urlStr = String(url);
    if (urlStr.includes('slack.com/api/chat.postMessage')) {
      const body = JSON.parse(opts.body);
      slackCalls.push({ url: urlStr, headers: opts.headers, body });
      return new Response(JSON.stringify({ ok: true, ts: '1700000000.000200' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (urlStr.includes('generativelanguage.googleapis.com')) {
      geminiCalls.push({ url: urlStr, headers: opts.headers, body: JSON.parse(opts.body) });
      return new Response(JSON.stringify({
        candidates: [{
          content: {
            parts: [{ text: '你好！这是来自 Gemini 的中文回复。' }]
          }
        }]
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return originalFetch(url, opts);
  };

  try {
    const env = {
      SLACK_SIGNING_SECRET: secret,
      SLACK_BOT_TOKEN: 'xoxb-mock-bot-token',
      GEMINI_API_KEY: 'mock-gemini-key',
      KV: auditKV()
    };

    const rawBody = JSON.stringify({
      type: 'event_callback',
      event_id: 'EvTest12345',
      event: {
        type: 'app_mention',
        user: 'U999999',
        text: '<@U12345678> what is quantum computing?',
        ts: '1700000000.000100',
        channel: 'C888888',
        thread_ts: '1700000000.000050'
      }
    });
    const now = Math.floor(Date.now() / 1000);
    const sig = await signSlackRequest(secret, String(now), rawBody);

    const waitPromises = [];
    const mockCtx = {
      waitUntil(promise) {
        waitPromises.push(promise);
      }
    };

    const res = await worker.fetch(new Request('https://worker.test/api/slack/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-slack-request-timestamp': String(now),
        'x-slack-signature': sig
      },
      body: rawBody
    }), env, mockCtx);

    assert.equal(res.status, 200);
    assert.equal((await res.json()).ok, true);

    // Await background execution
    await Promise.all(waitPromises);

    // Verify Gemini prompt enforced Chinese instruction and stripped mention tag
    assert.equal(geminiCalls.length, 1);
    const geminiPayload = geminiCalls[0].body;
    const userPromptContent = JSON.stringify(geminiPayload);
    assert.match(userPromptContent, /中文/);
    assert.match(userPromptContent, /what is quantum computing\?/);
    assert.doesNotMatch(userPromptContent, /<@U12345678>/);

    // Verify Slack message was dispatched to the correct channel and thread_ts
    assert.equal(slackCalls.length, 1);
    assert.equal(slackCalls[0].headers.Authorization, 'Bearer xoxb-mock-bot-token');
    assert.equal(slackCalls[0].body.channel, 'C888888');
    assert.equal(slackCalls[0].body.thread_ts, '1700000000.000050');
    assert.equal(slackCalls[0].body.text, '你好！这是来自 Gemini 的中文回复。');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('SLACK-005: bot messages are ignored and duplicate event_ids are deduplicated', async () => {
  const { default: worker } = await import('../worker.js');
  const secret = 'signing_secret_bot_guard';
  const env = { SLACK_SIGNING_SECRET: secret, KV: auditKV() };
  const now = Math.floor(Date.now() / 1000);

  // 1. Bot message is ignored
  const botBody = JSON.stringify({
    type: 'event_callback',
    event_id: 'EvBot1',
    event: {
      type: 'message',
      subtype: 'bot_message',
      text: 'hello from bot'
    }
  });
  const botSig = await signSlackRequest(secret, String(now), botBody);
  const botRes = await worker.fetch(new Request('https://worker.test/api/slack/events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-slack-request-timestamp': String(now),
      'x-slack-signature': botSig
    },
    body: botBody
  }), env, {});
  const botData = await botRes.json();
  assert.equal(botData.ignored, 'bot_message');

  // 2. Duplicate event deduplication
  const userEventBody = JSON.stringify({
    type: 'event_callback',
    event_id: 'EvDedup999',
    event: {
      type: 'app_mention',
      user: 'U111',
      text: '<@U999> hi',
      ts: '1700000001.000100',
      channel: 'C111'
    }
  });
  const userSig = await signSlackRequest(secret, String(now), userEventBody);
  const firstRes = await worker.fetch(new Request('https://worker.test/api/slack/events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-slack-request-timestamp': String(now),
      'x-slack-signature': userSig
    },
    body: userEventBody
  }), env, { waitUntil() {} });
  assert.equal((await firstRes.json()).ok, true);

  // Second call with same event_id
  const secondRes = await worker.fetch(new Request('https://worker.test/api/slack/events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-slack-request-timestamp': String(now),
      'x-slack-signature': userSig
    },
    body: userEventBody
  }), env, {});
  const secondData = await secondRes.json();
  assert.equal(secondData.duplicate, true);
});
