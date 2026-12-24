import type { InvoiceList } from '@ips/shared';
import { useState } from 'react';
import { inProgress, useResource } from '../api.js';
import { formatMoney } from '../format.js';
import { REJECT, STATUS } from '../labels.js';

const busy = (list: InvoiceList) => list.items.some((item) => inProgress(item.status));

export function List() {
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const { data, error, reload } = useResource<InvoiceList>(`/api/invoices?page=${page}`, busy);

  async function upload(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setUploading(true);
    setMessage('');
    const body = new FormData();
    body.append('file', file);
    try {
      const response = await fetch('/api/invoices', { method: 'POST', body });
      const result = (await response.json()) as { code?: string; displayNo?: string };
      setMessage(response.ok ? `Uploaded as ${result.displayNo}.` : (REJECT[result.code ?? ''] ?? 'Upload failed.'));
      setPage(1);
      reload();
    } catch {
      setMessage('Upload failed. Is the server running?');
    } finally {
      input.value = '';
      setUploading(false);
    }
  }

  return (
    <>
      <h1>Invoices</h1>
      <label className="upload">
        Upload a PDF invoice
        <input type="file" accept="application/pdf" disabled={uploading} onChange={(e) => void upload(e.target)} />
      </label>
      <p role="status">{uploading ? 'Uploading…' : message}</p>
      {error && <p className="error">{error}</p>}
      {data && data.total === 0 && <p>No invoices yet.</p>}
      {data && data.total > 0 && (
        <table>
          <thead>
            <tr><th>Invoice</th><th>Supplier</th><th>Number</th><th className="num">Total</th><th>Status</th><th className="num">Anomalies</th></tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr key={item.id}>
                <td><a href={`#/invoices/${item.id}`}>{item.displayNo}</a></td>
                <td>{item.supplierName ?? '—'}</td>
                <td>{item.invoiceNumber ?? '—'}</td>
                <td className="num">{formatMoney(item.totalSen, item.currency)}</td>
                <td>{STATUS[item.status] ?? item.status}</td>
                <td className="num">{item.anomalyCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && data.total > 20 && (
        <p className="pager">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          Page {page} of {Math.ceil(data.total / 20)}
          <button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </p>
      )}
    </>
  );
}
