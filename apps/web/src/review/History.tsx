import type { HistoryEntry, SupplierOption } from '@ips/shared';
import { useResource } from '../api.js';
import { formatDateTime } from '../format.js';
import { ACTION } from '../labels.js';
import { describeChanges } from './changes.js';

const never = () => false;

type Props = { id: string; version: number; suppliers: SupplierOption[] };

export function History({ id, version, suppliers }: Props) {
  // The version is in the address only so that a change loads the list again.
  const { data } = useResource<HistoryEntry[]>(`/api/invoices/${id}/history?v=${version}`, never);
  if (!data?.length) return null;
  return (
    <>
      <h2>History</h2>
      <ol className="history">
        {data.map((entry) => (
          <li key={entry.id}>
            {formatDateTime(entry.createdAt)} ·{' '}
            <strong>{ACTION[entry.action] ?? entry.action}</strong> · {entry.actorName}
            {entry.action === 'edit' && (
              <ul>
                {describeChanges(entry.before, entry.after, suppliers).map((change) => <li key={change}>{change}</li>)}
              </ul>
            )}
            {entry.reason && <div>Reason: {entry.reason}</div>}
          </li>
        ))}
      </ol>
    </>
  );
}
