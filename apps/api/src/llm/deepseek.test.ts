import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { deepseekExtractor } from './deepseek.js';

let server: Server;
let baseUrl: string;
let status = 200;
let reply: unknown;
let requests: Record<string, unknown>[] = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      requests.push(JSON.parse(body));
      response.writeHead(status, { 'content-type': 'application/json', 'retry-after': '0' });
      response.end(JSON.stringify(status === 200 ? reply : { error: { message: 'SECRET-BODY' } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
beforeEach(() => {
  status = 200;
  requests = [];
  reply = {
    id: '1', object: 'chat.completion', created: 0, model: 'deepseek-flash-served',
    choices: [{ index: 0, message: { role: 'assistant', content: '{"a":1}' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 30, completion_tokens: 5, total_tokens: 35, prompt_cache_hit_tokens: 10, prompt_cache_miss_tokens: 20 },
  };
});

const call = () =>
  deepseekExtractor({ provider: 'deepseek', baseUrl, model: 'deepseek-flash', apiKey: 'k' }).call(['PAGE TEXT']);

test('asks for JSON with thinking off and keeps the invoice apart from the instructions', async () => {
  await call();
  const body = requests[0] as { messages: { role: string; content: string }[] } & Record<string, unknown>;
  expect(body).toMatchObject({
    model: 'deepseek-flash', response_format: { type: 'json_object' }, thinking: { type: 'disabled' }, max_tokens: 8000,
  });
  expect(body.messages.map((m) => m.role)).toEqual(['system', 'user']);
  expect(body.messages[0]!.content).toContain('json');
  expect(body.messages[0]!.content).toContain('"bankAccounts"');
  expect(body.messages[0]!.content).not.toContain('PAGE TEXT');
  expect(body.messages[1]!.content).toContain('PAGE TEXT');
});

test('returns the content, the serving model and the token counts', async () => {
  expect(await call()).toMatchObject({
    kind: 'content', content: '{"a":1}', finishReason: 'stop', model: 'deepseek-flash-served',
    usage: { cacheHit: 10, cacheMiss: 20, output: 5 },
  });
});

test('counts every prompt token as a miss when the split is absent', async () => {
  (reply as { usage: object }).usage = { prompt_tokens: 30, completion_tokens: 5, total_tokens: 35 };
  expect(await call()).toMatchObject({ usage: { cacheHit: 0, cacheMiss: 30, output: 5 } });
});

test.each([
  [503, true], [429, true], [500, true], [400, false], [401, false], [402, false], [403, false],
])('HTTP %i is retryable: %s, and is sent only once', async (code, retryable) => {
  status = code;
  const result = await call();
  expect(result).toMatchObject({ kind: 'error', retryable, message: `HTTP ${code}` });
  expect(requests).toHaveLength(1);
});

test('an unreachable server is retryable', async () => {
  const offline = deepseekExtractor({ provider: 'deepseek', baseUrl: 'http://127.0.0.1:1', model: 'deepseek-flash', apiKey: 'k' });
  expect(await offline.call(['x'])).toMatchObject({ kind: 'error', retryable: true });
});
