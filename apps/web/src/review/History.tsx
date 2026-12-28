import type { HistoryEntry, SupplierOption } from '@ips/shared';
import { useState } from 'react';
import { useResource } from '../api.js';
import { Icon, type IconName } from '../components/Icon.js';
import { formatDateTime } from '../format.js';
import { ACTION } from '../labels.js';
import { describeChanges } from './changes.js';

const never = () => false;
const SHOWN = 4;

const ICONS: Record<string, IconName> = {
  upload: 'upload', receive_email: 'upload', extracted: 'tick', extraction_failed: 'review', rechecked: 'tick',
  edit: 'edit', submit: 'send', withdraw: 'undo', approve: 'approved', reject: 'rejected', discard: 'discarded',
};

type Props = { id: string; version: number; suppliers: SupplierOption[] };

export function History({ id, version, suppliers }: Props) {
  const [all, setAll] = useState(false);
  // The version is in the address only so that a change loads the list again.
  const { data } = useResource<HistoryEntry[]>(`/api/invoices/${id}/history?v=${version}`, never);
  if (!data?.length) return null;
  const newest = [...data].reverse();

  return (
    <section className="panel history">
      <h2>History</h2>
      <ol>
        {(all ? newest : newest.slice(0, SHOWN)).map((entry) => {
          const changes = entry.action === 'edit' ? describeChanges(entry.before, entry.after, suppliers) : [];
          return (
            <li key={entry.id}>
              <time>{formatDateTime(entry.createdAt)}</time>
              <span className="mark"><span><Icon name={ICONS[entry.action] ?? 'tick'} size={15} /></span></span>
              <div>
                <b>{ACTION[entry.action] ?? entry.action}</b> <span className="mute">by {entry.actorName}</span>
                {changes.length > 0 && (
                  <table className="changes">
                    <tbody>
                      {changes.map((change) => (
                        <tr key={change.field}>
                          <th scope="row">{change.field}</th>
                          <td>{change.from !== null && <del>{change.from}</del>}</td>
                          <td className="mute">→</td>
                          <td>{change.to !== null && <ins>{change.to}</ins>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {entry.reason && <div>Reason: {entry.reason}</div>}
              </div>
            </li>
          );
        })}
      </ol>
      {data.length > SHOWN && (
        <button onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${data.length} entries`}</button>
      )}
    </section>
  );
}
