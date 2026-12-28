import type { InvoiceDetail, InvoiceEdit, PurchaseOrderDetail, SessionUser, SupplierOption } from '@ips/shared';
import { useState } from 'react';
import { inProgress, send, useResource } from '../api.js';
import { formatDate, formatMoney, formatQty, formatValue } from '../format.js';
import { ANOMALY, BLOCKER, FAILURE, notChecked, REFUSED, STATUS } from '../labels.js';
import { Actions } from '../review/Actions.js';
import { EditForm } from '../review/EditForm.js';
import { allowedActions, canSave, supplierLabel, toForm } from '../review/form.js';
import { History } from '../review/History.js';
import { PdfViewer } from '../review/PdfViewer.js';

const busy = (invoice: InvoiceDetail) => inProgress(invoice.status);
const never = () => false;

// Every value below comes from an untrusted document and is rendered as plain text.
export function Detail({ id, user }: { id: string; user: SessionUser }) {
  const { data: invoice, error, reload } = useResource<InvoiceDetail>(`/api/invoices/${id}`, busy);
  const suppliers = useResource<SupplierOption[]>('/api/suppliers', never).data ?? [];
  // Typed values stay here until they are saved or the person reloads, whatever the server says.
  const [draft, setDraft] = useState<InvoiceEdit | null>(null);
  const [refusal, setRefusal] = useState<{ code: string; field?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const order = useResource<PurchaseOrderDetail>(invoice?.poId ? `/api/purchase-orders/${invoice.poId}` : '/api/suppliers', never);
  if (!invoice) return <p>{error ?? 'Loading…'}</p>;

  const money = (sen: number | null) => formatMoney(sen, invoice.currency);
  const skipped = notChecked(invoice.checks);
  const fields: [string, string][] = [
    ['Supplier', supplierLabel(invoice, suppliers)],
    ['Invoice number', invoice.invoiceNumber ?? '—'],
    ['PO number', invoice.poNumber ?? '—'],
    ['Invoice date', formatDate(invoice.invoiceDate)],
    ['Due date', formatDate(invoice.dueDate)],
    ['Currency', invoice.currency ?? '—'],
    ['Tax', money(invoice.taxSen)],
    ['Total', money(invoice.totalSen)],
    ['Bank account', invoice.bankAccounts.join(', ') || '—'],
  ];
  const editable = allowedActions(invoice, user).edit;
  const value = draft ?? toForm(invoice);
  const poLines = invoice.poId ? (order.data?.lines ?? []) : [];

  const discard = () => {
    setDraft(null);
    setRefusal(null);
    reload();
  };
  async function write(method: 'POST' | 'PATCH', path: string, body: object) {
    setSending(true);
    setRefusal(null);
    const result = await send(method, `/api/invoices/${id}${path}`, body);
    setSending(false);
    if (result.ok) return discard();
    setRefusal(result);
    // Nothing typed is at risk after an action, so show the current state at once.
    if (method === 'POST') reload();
  }

  return (
    <>
      <p><a href="#/">← All invoices</a></p>
      <h1>{invoice.displayNo}</h1>
      <p><strong>{STATUS[invoice.status] ?? invoice.status}</strong> · {invoice.originalFilename}</p>
      <div className="review">
      <PdfViewer url={`/api/invoices/${id}/file`} />
      <div>
      {invoice.failureReason && <p className="error">{FAILURE[invoice.failureReason] ?? invoice.failureReason}</p>}
      {inProgress(invoice.status) && <p role="status">Reading the invoice…</p>}
      {skipped.length > 0 && <p className="warning">Not checked: {skipped.join(', ')}</p>}

      {invoice.anomalies.length > 0 && (
        <>
          <h2>Anomalies</h2>
          <table>
            <thead>
              <tr><th>Problem</th><th>Line</th><th>Expected</th><th>Actual</th><th className="num">Difference</th></tr>
            </thead>
            <tbody>
              {invoice.anomalies.map((anomaly, index) => (
                <tr key={index}>
                  <td>{ANOMALY[anomaly.code] ?? anomaly.code}</td>
                  <td>{anomaly.lineNo ?? '—'}</td>
                  <td>{formatValue(anomaly.expected, anomaly.diffUnit, invoice.currency)}</td>
                  <td>{formatValue(anomaly.actual, anomaly.diffUnit, invoice.currency)}</td>
                  <td className="num">
                    {anomaly.diffValue === null ? '—' : formatValue(String(anomaly.diffValue), anomaly.diffUnit, invoice.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {invoice.blockers.length > 0 && (
        <>
          <h2>Cannot be submitted</h2>
          <ul>{invoice.blockers.map((blocker) => <li key={blocker}>{BLOCKER[blocker] ?? blocker}</li>)}</ul>
        </>
      )}

      {editable ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void write('PATCH', '', value);
          }}
        >
          <h2>Fields</h2>
          <EditForm value={value} onChange={setDraft} invalid={refusal?.field ?? null} suppliers={suppliers} poLines={poLines} />
          <p className="save">
            <button disabled={sending || !canSave(invoice, draft !== null)}>Save and check again</button>
            {draft && <button type="button" onClick={discard}>Discard changes</button>}
          </p>
        </form>
      ) : (
        <>
            <h2>Extracted fields</h2>
            <dl>
              {fields.map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>

            {invoice.lines.length > 0 && (
              <>
                <h2>Lines</h2>
                <table>
                  <thead>
                    <tr><th>#</th><th>Code</th><th>Description</th><th className="num">Quantity</th><th className="num">Unit price</th><th className="num">Amount</th><th>PO line</th></tr>
                  </thead>
                  <tbody>
                    {invoice.lines.map((line) => (
                      <tr key={line.lineNo}>
                        <td>{line.lineNo}</td>
                        <td>{line.itemCode ?? '—'}</td>
                        <td>{line.description ?? '—'}</td>
                        <td className="num">{formatQty(line.quantityMilli)}</td>
                        <td className="num">{money(line.unitPriceSen)}</td>
                        <td className="num">{money(line.lineTotalSen)}</td>
                      <td>
                        {poLines.find((poLine) => poLine.id === line.poLineId)?.lineNo ?? '—'}
                        {line.poLineManual && ' (by hand)'}
                      </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
        </>
      )}

      {refusal && (
        <p role="alert" className="error">
          {REFUSED[refusal.code] ?? 'That did not work.'}{' '}
          {refusal.code === 'version_conflict' && <button type="button" onClick={discard}>Reload</button>}
        </p>
      )}
      {invoice.decisionReason && <p>{invoice.status === 'discarded' ? 'Discarded because' : 'Decision reason'}: {invoice.decisionReason}</p>}
      <Actions invoice={invoice} user={user} unsaved={draft !== null} busy={sending} act={(name, body) => void write('POST', `/${name}`, body)} />
      <History id={id} version={invoice.version} suppliers={suppliers} />
      </div>
      </div>
    </>
  );
}
