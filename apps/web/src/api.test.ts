import { afterEach, expect, test, vi } from 'vitest';
import { download, onUnauthorized } from './api.js';

afterEach(() => vi.unstubAllGlobals());

test('an expired session is announced, and nothing is saved', async () => {
  vi.stubGlobal('fetch', async () => new Response('{"code":"unauthorized"}', { status: 401 }));
  const signedOut = vi.fn();
  const stop = onUnauthorized(signedOut);
  expect(await download('/api/invoices/export.csv', 'invoices.csv')).toMatchObject({ ok: false, status: 401 });
  expect(signedOut).toHaveBeenCalledOnce();
  stop();
});

test('a server that cannot be reached is a refusal, not a crash', async () => {
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('offline');
  });
  expect(await download('/api/invoices/export.csv', 'invoices.csv')).toEqual({ ok: false, status: 0, code: 'unreachable' });
});
