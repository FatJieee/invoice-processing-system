import type { InvoiceList, SessionUser } from '@ips/shared';
import { useRef } from 'react';
import { inProgress, listQuery, NO_FILTERS, useResource } from '../api.js';
import { STATUS } from '../labels.js';
import { Icon, type IconName } from './Icon.js';
import { initials } from './initials.js';

const LINKS: [status: string, icon: IconName][] = [
  ['', 'invoice'],
  ['needs_review', 'review'],
  ['ready', 'ready'],
  ['pending_approval', 'pending'],
  ['approved', 'approved'],
  ['rejected', 'rejected'],
  ['discarded', 'discarded'],
];

const reading = (list: InvoiceList) => list.items.filter((item) => inProgress(item.status)).length;
const busy = (list: InvoiceList) => reading(list) > 0;
const never = () => false;

const countUrl = (status: string, key: string) => `/api/invoices?${listQuery({ ...NO_FILTERS, status }, 1)}&v=${key}`;

/** The last count stays on screen while the next one loads. */
function useLast(value: number | undefined) {
  const last = useRef<number | undefined>(undefined);
  if (value !== undefined) last.current = value;
  return last.current;
}

function Count({ status, version }: { status: string; version: string }) {
  const total = useLast(useResource<InvoiceList>(countUrl(status, version), never).data?.total);
  return <span className="count">{total ?? ''}</span>;
}

type Props = {
  user: SessionUser;
  /** The status on screen, or null when something other than the list is open. */
  status: string | null;
  statsOpen: boolean;
  /** Changes whenever the counts may have changed. */
  version: number;
  onStatus(status: string): void;
  onSignOut(): void;
};

export function Sidebar({ user, status, statsOpen, version, onStatus, onSignOut }: Props) {
  // "All invoices" is watched while the system reads; the other counts follow it.
  const all = useResource<InvoiceList>(countUrl('', String(version)), busy).data;
  const key = `${version}-${useLast(all && reading(all)) ?? 0}`;
  const total = useLast(all?.total);

  return (
    <nav className="sidebar" aria-label="Invoices">
      <div className="brand"><span className="logo"><Icon name="invoice" /></span>Invoice Desk</div>
      {LINKS.map(([value, icon]) => (
        <a
          key={value}
          href="#/"
          aria-current={status === value ? 'page' : undefined}
          onClick={() => onStatus(value)}
        >
          <Icon name={icon} />
          <span>{value ? STATUS[value] : 'All invoices'}</span>
          {value ? <Count status={value} version={key} /> : <span className="count">{total ?? ''}</span>}
        </a>
      ))}
      <a href="#/stats" className="report" aria-current={statsOpen ? 'page' : undefined}>
        <Icon name="stats" />
        <span>Statistics</span>
      </a>
      <div className="who">
        <div className="me">
          <span className="avatar round">{initials(user.name)}</span>
          <div><strong>{user.name}</strong>{user.role === 'manager' ? 'Manager' : 'Processor'}</div>
        </div>
        <button className="signout" onClick={onSignOut}><Icon name="signout" size={18} />Sign out</button>
      </div>
    </nav>
  );
}
