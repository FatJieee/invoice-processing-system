import type { InvoiceDetail, InvoiceList } from '@ips/shared';
import { useEffect, useState } from 'react';
import { listQuery, NO_FILTERS, useResource } from '../api.js';
import { initials } from '../components/initials.js';
import { formatMoney } from '../format.js';
import { pickNext } from './next.js';

const never = () => false;
const load = (id: number) =>
  fetch(`/api/invoices/${id}`)
    .then(async (response) => (response.ok ? ((await response.json()) as InvoiceDetail) : null))
    .catch(() => null);

/** The newest invoice waiting for this manager. Shows nothing when there is none. */
export function NextApproval({ userId, version }: { userId: number; version: number }) {
  const pending = useResource<InvoiceList>(
    `/api/invoices?${listQuery({ ...NO_FILTERS, status: 'pending_approval' }, 1)}&v=${version}`,
    never,
  ).data;
  const [next, setNext] = useState<InvoiceDetail | null>(null);

  useEffect(() => {
    let cancelled = false;
    void pickNext(pending?.items.map((item) => item.id) ?? [], load, userId).then((found) => {
      if (!cancelled) setNext(found);
    });
    return () => {
      cancelled = true;
    };
  }, [pending, userId]);

  if (!next) return null;
  const problems = next.anomalies.length;
  return (
    <section className="panel next">
      <span className="avatar round">{initials(next.supplierName)}</span>
      <div>
        <span className="mute">Next for your approval, {pending?.total} pending</span>
        <strong>{next.supplierName ?? '—'}</strong>
        {problems > 0 ? <span className="flag">{problems} problem{problems > 1 ? 's' : ''}</span> : <span className="mute">No problems</span>}
      </div>
      <span className="amount">{formatMoney(next.totalSen, next.currency)}</span>
      <button className="primary" onClick={() => { window.location.hash = `#/invoices/${next.id}`; }}>Review now</button>
    </section>
  );
}
