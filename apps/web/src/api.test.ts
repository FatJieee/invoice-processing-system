import { afterEach, expect, test, vi } from 'vitest';
import { download, listQuery, NO_FILTERS, onUnauthorized, send } from './api.js';

const answer = (status: number, body?: unknown) =>
  vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));
afterEach(() => vi.unstubAllGlobals());

test('the list query carries only the filters in use', () => {
  expect(listQuery(NO_FILTERS, 1)).toBe('page=1');
  expect(listQuery({ ...NO_FILTERS, status: 'ready', q: 'A&B %' }, 2)).toBe('page=2&status=ready&q=A%26B+%25');
});

test('send posts JSON and returns the data', async () => {
  const fetch = answer(200, { id: 1 });
  vi.stubGlobal('fetch', fetch);
  expect(await send('POST', '/api/x', { version: 2 })).toEqual({ ok: true, data: { id: 1 } });
  expect(fetch).toHaveBeenCalledWith('/api/x', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"version":2}',
  });
});

test('an empty answer is fine', async () => {
  vi.stubGlobal('fetch', answer(204));
  expect(await send('POST', '/api/auth/logout')).toEqual({ ok: true, data: null });
});

test('a refusal gives its code and field, and a 401 is announced', async () => {
  const signedOut = vi.fn();
  const stop = onUnauthorized(signedOut);
  vi.stubGlobal('fetch', answer(400, { code: 'invalid_field', field: 'totalAmount' }));
  expect(await send('PATCH', '/api/x', {})).toEqual({ ok: false, status: 400, code: 'invalid_field', field: 'totalAmount' });
  expect(signedOut).not.toHaveBeenCalled();
  vi.stubGlobal('fetch', answer(401, { code: 'unauthenticated' }));
  await send('POST', '/api/x');
  expect(signedOut).toHaveBeenCalledOnce();
  stop();
});

test('a server that cannot be reached is a refusal, not a crash', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
  expect(await send('POST', '/api/x')).toEqual({ ok: false, status: 0, code: 'unreachable' });
});

test('a download with an expired session is announced, and nothing is saved', async () => {
  vi.stubGlobal('fetch', answer(401, { code: 'unauthenticated' }));
  const signedOut = vi.fn();
  const stop = onUnauthorized(signedOut);
  expect(await download('/api/invoices/export.csv', 'invoices.csv')).toMatchObject({ ok: false, status: 401 });
  expect(signedOut).toHaveBeenCalledOnce();
  stop();
});

test('a download from a server that cannot be reached is a refusal', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
  expect(await download('/api/invoices/export.csv', 'invoices.csv')).toEqual({ ok: false, status: 0, code: 'unreachable' });
});
