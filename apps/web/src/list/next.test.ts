import type { InvoiceDetail } from '@ips/shared';
import { expect, test } from 'vitest';
import { pickNext } from './next.js';

const detail = (id: number, involvedUserIds: number[]) =>
  ({ id, status: 'pending_approval', involvedUserIds }) as InvoiceDetail;
// 1 cannot be loaded, 2 involves user 7, 3 does not.
const load = async (id: number) => (id === 1 ? null : detail(id, id === 2 ? [7] : [1]));

test('offers the first pending invoice this manager may approve', async () => {
  expect((await pickNext([1, 2, 3], load, 7))?.id).toBe(3);
});

test('offers nothing when none qualifies', async () => {
  expect(await pickNext([1, 2], load, 7)).toBeNull();
  expect(await pickNext([], load, 7)).toBeNull();
});
