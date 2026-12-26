import type { InvoiceDetail, SessionUser } from '@ips/shared';
import { inProgress, useResource } from '../api.js';
import { formatDate, formatMoney, formatQty, formatValue } from '../format.js';
import { ANOMALY, BLOCKER, FAILURE, notChecked, STATUS } from '../labels.js';

const busy = (invoice: InvoiceDetail) => inProgress(invoice.status);

// Every value below comes from an untrusted document and is rendered as plain text.
export function Detail({ id }: { id: string; user: SessionUser }) {
  const { data: invoice, error } = useResource<InvoiceDetail>(`/api/invoices/${id}`, busy);
  if (!invoice) return <p>{error ?? 'Loading…'}</p>;

  const money = (sen: number | null) => formatMoney(sen, invoice.currency);
  const skipped = notChecked(invoice.checks);
  const fields: [string, string][] = [
    ['Supplier', invoice.supplierName ?? '—'],
    ['Invoice number', invoice.invoiceNumber ?? '—'],
    ['PO number', invoice.poNumber ?? '—'],
    ['Invoice date', formatDate(invoice.invoiceDate)],
    ['Due date', formatDate(invoice.dueDate)],
    ['Currency', invoice.currency ?? '—'],
    ['Tax', money(invoice.taxSen)],
    ['Total', money(invoice.totalSen)],
    ['Bank account', invoice.bankAccounts.join(', ') || '—'],
  ];

  return (
    <>
      <p><a href="#/">← All invoices</a></p>
      <h1>{invoice.displayNo}</h1>
      <p><strong>{STATUS[invoice.status] ?? invoice.status}</strong> · {invoice.originalFilename}</p>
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
              <tr><th>#</th><th>Code</th><th>Description</th><th className="num">Quantity</th><th className="num">Unit price</th><th className="num">Amount</th></tr>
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
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
