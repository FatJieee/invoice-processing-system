import type { HistoryEntry } from '@ips/shared';
import { useResource } from '../api.js';
import { formatDate } from '../format.js';
import { ACTION } from '../labels.js';

const never = () => false;

/** Fields an edit changed, by name. */
function changed(before: unknown, after: unknown): string {
  const old = (before ?? {}) as Record<string, unknown>;
  return Object.entries((after ?? {}) as Record<string, unknown>)
    .filter(([key, value]) => JSON.stringify(old[key]) !== JSON.stringify(value))
    .map(([key]) => key)
    .join(', ');
}

export function History({ id, version }: { id: string; version: number }) {
  // The version is in the address only so that a change loads the list again.
  const { data } = useResource<HistoryEntry[]>(`/api/invoices/${id}/history?v=${version}`, never);
  if (!data?.length) return null;
  return (
    <>
      <h2>History</h2>
      <ol className="history">
        {data.map((entry) => (
          <li key={entry.id}>
            {formatDate(entry.createdAt)} {new Date(entry.createdAt).toLocaleTimeString('en-GB')} ·{' '}
            <strong>{ACTION[entry.action] ?? entry.action}</strong> · {entry.actorName}
            {entry.action === 'edit' && <div>Changed: {changed(entry.before, entry.after) || 'nothing'}</div>}
            {entry.reason && <div>Reason: {entry.reason}</div>}
          </li>
        ))}
      </ol>
    </>
  );
}
