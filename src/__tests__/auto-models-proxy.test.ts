// Floor retry and request snapshot, over real sockets against a stub upstream.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import Anthropic from '@anthropic-ai/sdk';
import { createProxyApp } from '../proxy/server.js';
import { routeHistory, type HandlerConfig } from '../proxy/handler.js';
import { DEFAULT_MODELS } from '../models.js';

const FLOOR = DEFAULT_MODELS.sonnet;
const NEW = 'claude-sonnet-9';
type Reply = number | 'ok' | 'truncated';

async function setup(reply: (model: string) => Reply, config: Partial<HandlerConfig> = {}) {
  const calls: string[] = [];
  const upstream = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw) as { model: string; stream?: boolean };
      calls.push(body.model);
      const r = reply(body.model);
      if (typeof r === 'number') {
        res.writeHead(r, { 'content-type': 'application/json', 'x-should-retry': 'false' });
        res.end(JSON.stringify({ type: 'error', error: { type: 'x', message: `no ${body.model}` } }));
        return;
      }
      const message = {
        id: 'msg_1', type: 'message', role: 'assistant', model: body.model,
        content: [{ type: 'text', text: `hello from ${body.model}` }],
        stop_reason: r === 'truncated' ? 'max_tokens' : 'end_turn',
        usage: { input_tokens: 10, output_tokens: r === 'truncated' ? 50 : 3 },
      };
      if (!body.stream) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(message));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { ...message, content: [], stop_reason: null } });
      send('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } });
      send('message_stop', {});
      res.end();
    });
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const client = new Anthropic({ apiKey: 'sk-fake', baseURL: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}` });
  const rejected: string[] = [];
  const full: HandlerConfig = {
    classifier: 'heuristic', defaultModel: NEW, verbose: false, provider: 'bedrock', forceRoute: true,
    models: { ...DEFAULT_MODELS, sonnet: NEW },
    floorModels: DEFAULT_MODELS,
    onModelRejected: (id) => rejected.push(id),
    ...config,
  };
  const app = createProxyApp(full, client);
  const proxy = await new Promise<ReturnType<typeof serve>>((resolve) => {
    const s = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, () => resolve(s));
  });
  after(() => { proxy.close(); upstream.close(); });
  const base = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  const post = (stream = false, content = 'hi') =>
    fetch(`${base}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'auto', max_tokens: 100, stream, messages: [{ role: 'user', content }] }),
    });
  return { calls, rejected, post, base, config: full };
}

const rejectNew = (status: number) => (model: string): Reply => (model === NEW ? status : 'ok');

describe('automatic model rejected by the API', () => {
  for (const stream of [false, true]) {
    const kind = stream ? 'streaming' : 'non-streaming';
    for (const status of [400, 403, 404]) {
      it(`${kind}: retries once with the floor id on ${status}`, async () => {
        const { calls, rejected, post } = await setup(rejectNew(status));
        const res = await post(stream);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('x-router-model'), FLOOR);
        assert.match(await res.text(), new RegExp(`hello from ${FLOOR}|message_stop`));
        assert.deepEqual(calls, [NEW, FLOOR]);
        assert.equal(routeHistory.at(-1)!.model, FLOOR);
        assert.deepEqual(rejected, status === 400 ? [] : [NEW]);
      });
    }

    it(`${kind}: returns the original error and rejects nothing when the floor fails too`, async () => {
      const { calls, rejected, post } = await setup((m) => (m === NEW ? 404 : 403));
      const res = await post(stream);
      assert.equal(res.status, 404);
      assert.match(await res.text(), /no claude-sonnet-9/);
      assert.deepEqual(calls, [NEW, FLOOR]);
      assert.deepEqual(rejected, []);
    });

    it(`${kind}: passes 429 through`, async () => {
      const { calls, post } = await setup(rejectNew(429));
      assert.equal((await post(stream)).status, 429);
      assert.deepEqual(calls, [NEW]);
    });
  }

  it('does not retry a floor id', async () => {
    const { calls, post } = await setup(() => 404, { models: DEFAULT_MODELS });
    assert.equal((await post()).status, 404);
    assert.deepEqual(calls, [FLOOR]);
  });

  it('retries the escalation call on the floor without repeating the first call', async () => {
    const OPUS = 'claude-opus-9';
    const { calls, rejected, post } = await setup(
      (m) => (m === NEW ? 'truncated' : m === OPUS ? 404 : 'ok'),
      { models: { ...DEFAULT_MODELS, sonnet: NEW, opus: OPUS } },
    );
    const res = await post();
    assert.equal(res.headers.get('x-router-model'), DEFAULT_MODELS.opus);
    assert.deepEqual(calls, [NEW, OPUS, DEFAULT_MODELS.opus]);
    assert.deepEqual(rejected, [OPUS]);
  });

  it('the classifier calls the haiku floor id', async () => {
    const { calls, post } = await setup(() => 'ok', {
      classifier: 'ai',
      models: { ...DEFAULT_MODELS, haiku: 'claude-haiku-9' },
    });
    await post();
    assert.equal(calls[0], DEFAULT_MODELS.haiku);
  });

  it('/health reports the live tier models', async () => {
    const { base, config } = await setup(() => 'ok', {
      autoTiers: { haiku: true, sonnet: true, opus: false, fable: true },
    });
    const read = async () => ((await (await fetch(`${base}/health`)).json()) as { tierModels: Record<string, unknown> }).tierModels;
    assert.deepEqual((await read()).sonnet, { model: NEW, auto: true });
    config.models = { ...config.models, sonnet: 'claude-sonnet-10' };
    assert.deepEqual((await read()).sonnet, { model: 'claude-sonnet-10', auto: true });
    assert.deepEqual((await read()).opus, { model: DEFAULT_MODELS.opus, auto: false });
  });
});
