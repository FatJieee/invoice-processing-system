import type { Stats as Figures } from '@ips/shared';
import { useState } from 'react';
import { useResource } from '../api.js';
import { currentMonth, figures, statsQuery } from '../stats/figures.js';

const never = () => false;

function Results({ query }: { query: string }) {
  const { data, error } = useResource<Figures>(`/api/stats?${query}`, never);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <p className="mute">Loading…</p>;
  return (
    <dl className="figures">
      {figures(data).map(({ label, value, note }) => (
        <div className="panel pad" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
          <dd className="mute">{note}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stats() {
  const [range, setRange] = useState(() => currentMonth(new Date()));
  const asked = statsQuery(range.from, range.to);
  const date = (name: 'from' | 'to', label: string) => (
    <label>
      {label}
      <input
        className="date"
        placeholder="DD/MM/YYYY"
        value={range[name]}
        onChange={(event) => setRange({ ...range, [name]: event.target.value })}
      />
    </label>
  );

  return (
    <>
      <h1>Statistics</h1>
      <p className="mute">Invoices by the day they entered the system.</p>
      <div className="row range">
        {date('from', 'From')}
        {date('to', 'To')}
      </div>
      {'error' in asked ? <p className="error" role="alert">{asked.error}</p> : <Results query={asked.query} />}
    </>
  );
}
