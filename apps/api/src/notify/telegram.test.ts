import { afterEach, expect, test, vi } from 'vitest';
import { telegramSender } from './telegram.js';

const config = { token: '123456:SECRET-TOKEN', chatId: '-100200300' };
const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

afterEach(() => vi.restoreAllMocks());

test('posts the text to the chat', async () => {
  const calls: [string, RequestInit][] = [];
  const send = telegramSender(config, async (url, init) => {
    calls.push([String(url), init!]);
    return new Response('{"ok":true}');
  });
  expect(await send('hello')).toEqual({ ok: true });
  expect(calls[0]![0]).toBe('https://api.telegram.org/bot123456:SECRET-TOKEN/sendMessage');
  expect(JSON.parse(String(calls[0]![1].body))).toEqual({ chat_id: '-100200300', text: 'hello' });
});

test('reports how long Telegram asks it to wait', async () => {
  const send = telegramSender(config, reply(429, { ok: false, parameters: { retry_after: 30 } }));
  expect(await send('x')).toEqual({ ok: false, code: 'HTTP 429', retryAfterSec: 30 });
});

test('a refusal without JSON is still an ordinary failure', async () => {
  const send = telegramSender(config, async () => new Response('<html>', { status: 502 }));
  expect(await send('x')).toEqual({ ok: false, code: 'HTTP 502' });
});

test('a network error never carries the token, and nothing is printed', async () => {
  const printed = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
  const send = telegramSender(config, async () => {
    throw new TypeError('fetch failed: https://api.telegram.org/bot123456:SECRET-TOKEN/sendMessage');
  });
  const result = await send('x');
  expect(result).toMatchObject({ ok: false });
  expect(JSON.stringify(result)).not.toContain('SECRET');
  for (const spy of printed) expect(spy).not.toHaveBeenCalled();
});
