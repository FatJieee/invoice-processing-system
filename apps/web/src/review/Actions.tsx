import type { InvoiceDetail, SessionUser } from '@ips/shared';
import { useState } from 'react';
import { allowedActions } from './form.js';

type Props = {
  invoice: InvoiceDetail;
  user: SessionUser;
  /** True while there are typed changes that are not saved. */
  unsaved: boolean;
  busy: boolean;
  /** Present while the edit form is open. */
  save?: { disabled: boolean };
  act(name: 'submit' | 'withdraw' | 'approve' | 'reject' | 'discard', body: object): void;
};

export function Actions({ invoice, user, unsaved, busy, save, act }: Props) {
  const [reason, setReason] = useState('');
  const [discarding, setDiscarding] = useState(false);
  const can = allowedActions(invoice, user);
  const version = invoice.version;
  const needsReason = invoice.anomalies.length > 0;
  const deciding = can.approve || can.reject;
  const ownWork = invoice.status === 'pending_approval' && user.role === 'manager' && !can.approve;

  // An invoice that is finished, or still being read, has nothing to offer.
  if (!Object.values(can).some(Boolean) && !ownWork) return null;

  return (
    <section className="actions" aria-label="Actions">
      {save && (
        <button className="primary" form="edit-form" disabled={save.disabled}>Save and check again</button>
      )}
      {can.edit && (
        <>
          <button className="primary" disabled={busy || unsaved || !can.submit} onClick={() => act('submit', { version })}>
            Submit for approval
          </button>
          {unsaved && <span className="mute">Save your changes first.</span>}
        </>
      )}
      {deciding && (
        <>
          {invoice.checks?.bankAccount === 'not_checkable' && <p className="warning">Bank account not checked</p>}
          <label>Reason {needsReason ? '(required: there are anomalies)' : '(required to reject)'}
            <textarea rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </>
      )}
      {can.approve && (
        <button
          className="primary"
          disabled={busy || (needsReason && !reason.trim())}
          onClick={() => act('approve', { version, checksHash: invoice.checksHash, reason })}
        >
          Approve
        </button>
      )}
      {can.reject && (
        <button className="danger" disabled={busy || !reason.trim()} onClick={() => act('reject', { version, reason })}>Reject</button>
      )}
      {can.withdraw && <button disabled={busy} onClick={() => act('withdraw', { version })}>Withdraw</button>}
      {can.discard &&
        (discarding ? (
          <>
            <label>Why discard it? It leaves the list and cannot be brought back.
              <textarea rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <button className="danger" disabled={busy || !reason.trim()} onClick={() => act('discard', { version, reason })}>
              Confirm discard
            </button>
            <button onClick={() => setDiscarding(false)}>Cancel</button>
          </>
        ) : (
          <button className="danger" disabled={busy} onClick={() => setDiscarding(true)}>Discard</button>
        ))}
      {ownWork && <p>You uploaded, edited or submitted this invoice, so another manager has to approve it.</p>}
    </section>
  );
}
