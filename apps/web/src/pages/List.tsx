import type { InvoiceList, SupplierOption } from '@ips/shared';
import { useState } from 'react';
import { inProgress, listQuery, NO_FILTERS, send, useResource, type Filters } from '../api.js';

type Props = {
  filters: Filters;
  page: number;
  onFilters(filters: Filters): void;
  onPage(page: number): void;
  /** Something was added, so the counts are out of date. */
  onChanged(): void;
};
import { formatMoney } from '../format.js';
import { REJECT, STATUS } from '../labels.js';

const busy = (list: InvoiceList) => list.items.some((item) => inProgress(item.status));
const never = () => false;

export function List({ filters, page, onFilters: setFilters, onPage: setPage, onChanged }: Props) {
  const [message, setMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const { data, error, reload } = useResource<InvoiceList>(`/api/invoices?${listQuery(filters, page)}`, busy);
  const suppliers = useResource<SupplierOption[]>('/api/suppliers', never).data ?? [];
  const filtered = Object.entries(filters).some(([name, value]) => name !== 'status' && value !== '');
  const filter = (name: keyof Filters) => ({
    value: filters[name],
    onChange: (event: { target: { value: string } }) => {
      setFilters({ ...filters, [name]: event.target.value });
      setPage(1);
    },
  });

  async function upload(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setUploading(true);
    setMessage('');
    const body = new FormData();
    body.append('file', file);
    const result = await send<{ displayNo: string }>('POST', '/api/invoices', body);
    if (result.ok) setMessage(`Uploaded as ${result.data.displayNo}.`);
    else setMessage(result.code === 'unreachable' ? 'Upload failed. Is the server running?' : (REJECT[result.code] ?? 'Upload failed.'));
    input.value = '';
    setUploading(false);
    setPage(1);
    reload();
    onChanged();
  }

  return (
    <>
      <h1>Invoices</h1>
      <label className="upload">
        Upload a PDF invoice
        <input type="file" accept="application/pdf" disabled={uploading} onChange={(e) => void upload(e.target)} />
      </label>
      <p role="status">{uploading ? 'Uploading…' : message}</p>
      <div className="filters">
        <label>Supplier
          <select {...filter('supplierId')}>
            <option value="">All</option>
            {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
        </label>
        <label>Invoice date from <input type="date" {...filter('dateFrom')} /></label>
        <label>to <input type="date" {...filter('dateTo')} /></label>
        <label>Anomalies
          <select {...filter('anomalies')}>
            <option value="">All</option>
            <option value="yes">With anomalies</option>
            <option value="no">Without</option>
          </select>
        </label>
        <label>Invoice or number <input type="search" placeholder="INV-000001 or supplier's" {...filter('q')} /></label>
        {filtered && <button onClick={() => { setFilters({ ...NO_FILTERS, status: filters.status }); setPage(1); }}>Clear</button>}
      </div>
      {error && <p className="error">{error}</p>}
      {data && data.total === 0 && <p>{filtered ? 'No invoices match.' : 'No invoices yet.'}</p>}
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
