import type { InvoiceDetail, InvoiceEdit, PurchaseOrderDetail, SessionUser, SupplierOption } from '@ips/shared';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon.js';
import { inProgress, send, useResource } from '../api.js';
import { formatMoney } from '../format.js';
import { BLOCKER, FAILURE, REFUSED, STATUS } from '../labels.js';
import { Actions } from '../review/Actions.js';
import { EditForm } from '../review/EditForm.js';
import { Checks } from '../review/Checks.js';
import { allowedActions, canSave, toForm } from '../review/form.js';
import { History } from '../review/History.js';
import { doneMessage, neighbours } from '../review/navigate.js';
import { PdfViewer } from '../review/PdfViewer.js';
import { ProblemList } from '../review/ProblemList.js';
import { Summary } from '../review/Summary.js';

const busy = (invoice: InvoiceDetail) => inProgress(invoice.status);
const never = () => false;

// Every value below comes from an untrusted document and is rendered as plain text.
type Props = {
  id: string;
  user: SessionUser;
  /** The invoices of the list page this one was opened from. */
  ids: number[];
  onDone(message: string): void;
  onChanged(): void;
};

export function Detail({ id, user, ids, onDone, onChanged }: Props) {
  const { data: invoice, error, reload } = useResource<InvoiceDetail>(`/api/invoices/${id}`, busy);
  const suppliers = useResource<SupplierOption[]>('/api/suppliers', never).data ?? [];
  // Typed values stay here until they are saved or the person reloads, whatever the server says.
  const [draft, setDraft] = useState<InvoiceEdit | null>(null);
  const [refusal, setRefusal] = useState<{ code: string; field?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [opened, setOpened] = useState(false);
  const alert = useRef<HTMLParagraphElement>(null);
  // The buttons stay on screen, so the answer to one may be far above it.
  useEffect(() => {
    if (!refusal) return;
    const marked = document.querySelector<HTMLElement>('#edit-form [aria-invalid]');
    if (marked) marked.focus();
    else alert.current?.scrollIntoView({ block: 'center' });
  }, [refusal]);
  const order = useResource<PurchaseOrderDetail>(invoice?.poId ? `/api/purchase-orders/${invoice.poId}` : '/api/suppliers', never);
  if (!invoice) return <p>{error ?? 'Loading…'}</p>;

  const editable = allowedActions(invoice, user).edit;
  // A failed extraction needs a person's save, so its form is open from the start.
  const editing = editable && (opened || draft !== null || invoice.blockers.includes('NOT_REVIEWED'));
  const value = draft ?? toForm(invoice);
  const poLines = invoice.poId ? (order.data?.lines ?? []) : [];

  const discard = () => {
    setDraft(null);
    setRefusal(null);
    reload();
  };
  const around = neighbours(ids, invoice.id, draft !== null);
  const open = (to: number) => {
    window.location.hash = `#/invoices/${to}`;
  };

  // A failed extraction has no read view to go back to, only typing to drop.
  const mustReview = invoice.blockers.includes('NOT_REVIEWED');

  async function write(method: 'POST' | 'PATCH', path: string, body: object) {
    setSending(true);
    setRefusal(null);
    const result = await send(method, `/api/invoices/${id}${path}`, body);
    setSending(false);
    if (result.ok) {
      setOpened(false);
      onChanged();
      const done = doneMessage(path.slice(1));
      if (done) return onDone(done);
      return discard();
    }
    onChanged();
    setRefusal(result);
    // Nothing typed is at risk after an action, so show the current state at once.
    if (method === 'POST') reload();
  }

  return (
    <>
      <div className="row">
        <a className="back" href="#/"><Icon name="back" size={18} />Back to list</a>
        <span className="spacer" />
        {around && (
          <>
            <button disabled={around.previous === null} onClick={() => open(around.previous!)}>Previous</button>
            <button disabled={around.next === null} onClick={() => open(around.next!)}>Next</button>
          </>
        )}
      </div>
      <header className="title">
        <div>
          <div className="row">
            <h1>{invoice.supplierName ?? invoice.displayNo}</h1>
            <span className={`badge ${invoice.status}`}>{STATUS[invoice.status] ?? invoice.status}</span>
          </div>
          <span className="mute">{invoice.displayNo}, invoice number {invoice.invoiceNumber ?? '—'}, {invoice.originalFilename}</span>
        </div>
        <span className="spacer" />
        <div className="total">
          <span className="mute">Total</span>
          <b>{formatMoney(invoice.totalSen, invoice.currency)}</b>
        </div>
      </header>

      <div className="split">
        <PdfViewer url={`/api/invoices/${id}/file`} />
        <div className="stack">
          {inProgress(invoice.status) && <p role="status">Reading the invoice…</p>}
          {invoice.failureReason && <p className="error">{FAILURE[invoice.failureReason] ?? invoice.failureReason}</p>}
          {refusal && (
            <p ref={alert} role="alert" className="error">
              {REFUSED[refusal.code] ?? 'That did not work.'}{' '}
              {refusal.code === 'version_conflict' && <button type="button" onClick={discard}>Reload</button>}
            </p>
          )}
          {invoice.decisionReason && <p>{invoice.status === 'discarded' ? 'Discarded because' : 'Decision reason'}: {invoice.decisionReason}</p>}

          <ProblemList anomalies={invoice.anomalies} currency={invoice.currency} />
          {invoice.blockers.length > 0 && (
            <section className="panel pad">
              <h2>Cannot be submitted</h2>
              <ul>{invoice.blockers.map((blocker) => <li key={blocker}>{BLOCKER[blocker] ?? blocker}</li>)}</ul>
            </section>
          )}
          <Checks checks={invoice.checks} />

          {editing ? (
            <form
              id="edit-form"
              className="panel pad"
              onSubmit={(event) => {
                event.preventDefault();
                void write('PATCH', '', value);
              }}
            >
              <div className="row">
                <h2>Fields</h2>
                <span className="spacer" />
                {(!mustReview || draft !== null) && (
                  <button type="button" className="link" onClick={() => { setOpened(false); discard(); }}>
                    {mustReview ? 'Discard changes' : 'Cancel editing'}
                  </button>
                )}
              </div>
              <EditForm value={value} onChange={setDraft} invalid={refusal?.field ?? null} suppliers={suppliers} poLines={poLines} />
            </form>
          ) : (
            <Summary invoice={invoice} suppliers={suppliers} poLines={poLines} onEdit={editable ? () => setOpened(true) : undefined} />
          )}
        </div>
      </div>
      <History id={id} version={invoice.version} suppliers={suppliers} />
      <Actions
        invoice={invoice}
        user={user}
        unsaved={draft !== null}
        busy={sending}
        save={editing ? { disabled: sending || !canSave(invoice, draft !== null) } : undefined}
        act={(name, body) => void write('POST', `/${name}`, body)}
      />
    </>
  );
}
