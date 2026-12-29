import type { InvoiceDetail, PurchaseOrderDetail, SupplierOption } from '@ips/shared';
import { formatDate, formatMoney, formatQty } from '../format.js';
import { supplierLabel } from './form.js';

type Props = {
  invoice: InvoiceDetail;
  suppliers: SupplierOption[];
  poLines: PurchaseOrderDetail['lines'];
  /** Absent when the invoice cannot be edited. */
  onEdit?: () => void;
};

/** The extracted values, read only. */
export function Summary({ invoice, suppliers, poLines, onEdit }: Props) {
  const money = (sen: number | null) => formatMoney(sen, invoice.currency);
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
  /** Marks a value that a problem is about. */
  const flagged = (lineNo: number, ...codes: string[]) =>
    invoice.anomalies.some((a) => a.lineNo === lineNo && codes.includes(a.code)) ? 'bad' : undefined;

  return (
    <>
      <section className="panel pad">
        <div className="row">
          <h2>Details</h2>
          <span className="spacer" />
          {onEdit && <button type="button" className="link" onClick={onEdit}>Edit fields</button>}
        </div>
        <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </section>
      {invoice.lines.length > 0 && (
        <section className="panel">
          <table className="lines">
            <thead>
              <tr><th>#</th><th>Item</th><th className="num">Quantity</th><th className="num">Unit price</th><th className="num">Amount</th><th>PO line</th></tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.lineNo}>
                  <td className="mute">{line.lineNo}</td>
                  <td className={flagged(line.lineNo, 'PO_LINE_UNMATCHED')}>
                    <b>{line.description ?? '—'}</b>
                    <small>{line.itemCode ?? '—'}</small>
                  </td>
                  <td className="num"><span className={flagged(line.lineNo, 'QTY_MISMATCH', 'QTY_EXCEEDS_RECEIVED')}>{formatQty(line.quantityMilli)}</span></td>
                  <td className="num"><span className={flagged(line.lineNo, 'PRICE_MISMATCH')}>{money(line.unitPriceSen)}</span></td>
                  <td className="num"><span className={flagged(line.lineNo, 'LINE_TOTAL_MISMATCH')}>{money(line.lineTotalSen)}</span></td>
                  <td>
                    {poLines.find((poLine) => poLine.id === line.poLineId)?.lineNo ?? '—'}
                    {line.poLineManual && ' (by hand)'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
