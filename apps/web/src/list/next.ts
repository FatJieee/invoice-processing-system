import type { InvoiceDetail } from '@ips/shared';

/**
 * The first pending invoice this user may approve. The list does not say who was
 * involved in each, so they are looked at one at a time.
 */
export async function pickNext(
  ids: number[],
  load: (id: number) => Promise<InvoiceDetail | null>,
  userId: number,
): Promise<InvoiceDetail | null> {
  for (const id of ids) {
    const invoice = await load(id);
    if (invoice?.status === 'pending_approval' && !invoice.involvedUserIds.includes(userId)) return invoice;
  }
  return null;
}
