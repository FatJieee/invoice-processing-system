import type { InvoiceList, SessionUser, SupplierOption } from '@ips/shared';
import { useEffect, useRef, useState } from 'react';
import { download, inProgress, listQuery, NO_FILTERS, send, useResource, type Filters } from '../api.js';
import { Icon } from '../components/Icon.js';
import { initials } from '../components/initials.js';
import { formatMoney } from '../format.js';
import { REJECT, STATUS } from '../labels.js';
import { apiFilters, parseDateText } from '../list/dates.js';
import { clampPage, PAGE_SIZE } from '../list/pages.js';
import { NextApproval } from '../list/NextApproval.js';

const busy = (list: InvoiceList) => list.items.some((item) => inProgress(item.status));
const never = () => false;

type Props = {
  user: SessionUser;
  version: number;
  filters: Filters;
  page: number;
  onFilters(filters: Filters): void;
  onPage(page: number): void;
  /** The invoices on screen, for Previous and Next. */
  onIds(ids: number[]): void;
  /** Something was added, so the counts are out of date. */
  onChanged(): void;
};

export function List({ user, version, filters, page, onFilters, onPage, onIds, onChanged }: Props) {
  const [message, setMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const { data, error, reload } = useResource<InvoiceList>(`/api/invoices?${listQuery(apiFilters(filters), page)}`, busy);
  const suppliers = useResource<SupplierOption[]>('/api/suppliers', never).data ?? [];
  const filtered = Object.entries(filters).some(([name, value]) => name !== 'status' && value !== '');

  useEffect(() => {
    if (!data) return;
    onIds(data.items.map((item) => item.id));
    const last = clampPage(page, data.total);
    if (last !== page) onPage(last);
  }, [data, onIds, page, onPage]);

  const filter = (name: keyof Filters) => ({
    value: filters[name],
    onChange: (event: { target: { value: string } }) => {
      onFilters({ ...filters, [name]: event.target.value });
      onPage(1);
    },
  });
  const dateFilter = (name: 'dateFrom' | 'dateTo', label: string) => (
    <input
      {...filter(name)}
      className="date"
      aria-label={label}
      aria-invalid={parseDateText(filters[name]) === 'invalid' || undefined}
      placeholder={`${name === 'dateFrom' ? 'From' : 'To'} DD/MM/YYYY`}
    />
  );

  async function exportList() {
    setMessage('');
    // The filters as on screen: every page, not only this one.
    const result = await download(`/api/invoices/export.csv?${listQuery(apiFilters(filters), 1)}`, 'invoices.csv');
    if (!result.ok) setMessage('Export failed.');
  }

  async function upload(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setUploading(true);
    setMessage('');
    const body = new FormData();
    body.append('file', file);
    const result = await send<{ displayNo: string }>('POST', '/api/invoices', body);
    if (result.ok) setMessage(`Uploaded as ${result.data.displayNo}.`);
    else setMessage(result.code === 'unreachable' ? 'Upload failed. Is the server running?' : (result.code === 'storage_full' ? 'Upload failed. File storage is full.' : (REJECT[result.code] ?? 'Upload failed.')));
    input.value = '';
    setUploading(false);
    onPage(1);
    reload();
    onChanged();
  }

  return (
    <>
      <div className="row">
        <h1>{filters.status ? STATUS[filters.status] : 'All invoices'}</h1>
        <span className="spacer" />
        <input ref={picker} type="file" accept="application/pdf" hidden onChange={(e) => void upload(e.target)} />
        <button disabled={!data?.total} onClick={() => void exportList()}>
          <Icon name="download" size={17} />Export CSV
        </button>
        <button className="primary" disabled={uploading} onClick={() => picker.current?.click()}>
          <Icon name="upload" size={17} />Upload invoice
        </button>
      </div>
      <p className="upload-status" role="status">{uploading ? 'Uploading…' : message}</p>

      {user.role === 'manager' && !filters.status && <NextApproval userId={user.id} version={version} />}

      <div className="panel">
        <div className="filters">
          <label className="search">
            <Icon name="search" size={17} />
            <input type="search" aria-label="Invoice or number" placeholder="INV-000001 or supplier's" {...filter('q')} />
          </label>
          <select aria-label="Supplier" {...filter('supplierId')}>
            <option value="">All suppliers</option>
            {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
          {dateFilter('dateFrom', 'Invoice date from')}
          {dateFilter('dateTo', 'Invoice date to')}
          <select aria-label="Problems" {...filter('anomalies')}>
            <option value="">Any problems</option>
            <option value="yes">With problems</option>
            <option value="no">Without problems</option>
          </select>
          {filtered && <button onClick={() => { onFilters({ ...NO_FILTERS, status: filters.status }); onPage(1); }}>Clear</button>}
        </div>
        {error && <p className="error empty">{error}</p>}
        {data && data.total === 0 && (
          <p className="empty">{filtered || filters.status ? 'No invoices match.' : 'No invoices yet.'}</p>
        )}
        {data && data.total > 0 && (
          <table className="invoices">
            <thead>
              <tr><th>Supplier</th><th>Invoice</th><th>Problems</th><th>Status</th><th className="num">Total</th></tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id} onClick={() => { window.location.hash = `#/invoices/${item.id}`; }}>
                  <td>
                    <span className="supplier">
                      <span className="avatar">{initials(item.supplierName)}</span>
                      <span><b>{item.supplierName ?? '—'}</b><small>{item.invoiceNumber ?? '—'}</small></span>
                    </span>
                  </td>
                  <td><a href={`#/invoices/${item.id}`}>{item.displayNo}</a></td>
                  <td>
                    {item.anomalyCount > 0
                      ? <span className="flag">{item.anomalyCount} problem{item.anomalyCount > 1 ? 's' : ''}</span>
                      : <span className="mute">None</span>}
                  </td>
                  <td><span className={`badge ${item.status}`}>{STATUS[item.status] ?? item.status}</span></td>
                  <td className="num"><b>{formatMoney(item.totalSen, item.currency)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {data && data.total > PAGE_SIZE && (
        <p className="pager">
          <button disabled={page === 1} onClick={() => onPage(page - 1)}>Previous page</button>
          Page {page} of {Math.ceil(data.total / PAGE_SIZE)}
          <button disabled={page * PAGE_SIZE >= data.total} onClick={() => onPage(page + 1)}>Next page</button>
        </p>
      )}
    </>
  );
}
