import type { Stats } from '@ips/shared';
import { parseDateText } from '../list/dates.js';

const MALAYSIAN_DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur', day: '2-digit', month: '2-digit', year: 'numeric',
});

/** The first of this month to today, as the date fields take them. */
export function currentMonth(now: Date): { from: string; to: string } {
  const to = MALAYSIAN_DATE.format(now);
  return { from: `01${to.slice(2)}`, to };
}

export function statsQuery(from: string, to: string): { query: string } | { error: string } {
  const [first, last] = [parseDateText(from), parseDateText(to)];
  if (!first || !last || first === 'invalid' || last === 'invalid') return { error: 'Enter both dates as DD/MM/YYYY.' };
  if (first > last) return { error: 'From is after To.' };
  return { query: `from=${first}&to=${last}` };
}

export type Figure = { label: string; value: string; note: string };

export function figures({ invoices, verified, withProblems, costedInvoices, costMicroUsd }: Stats): Figure[] {
  const none = { value: 'No data', note: '' };
  return [
    { label: 'Invoices', value: invoices.toLocaleString('en-US'), note: '' },
    {
      label: 'With problems',
      ...(verified
        ? { value: `${Math.round((withProblems / verified) * 100)}%`, note: `${withProblems} of ${verified} checked` }
        : none),
    },
    {
      label: 'Average AI cost',
      ...(costedInvoices
        ? {
            value: `US$${(costMicroUsd / costedInvoices / 1_000_000).toFixed(4)}`,
            note: `over ${costedInvoices} invoice${costedInvoices > 1 ? 's' : ''}`,
          }
        : none),
    },
  ];
}
