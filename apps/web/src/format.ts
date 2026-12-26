const group = (whole: number) => whole.toLocaleString('en-US');

/** `currency` null means none was printed, which this system reads as ringgit. */
export function formatMoney(sen: number | null, currency: string | null): string {
  if (sen === null) return '—';
  const value = Math.abs(sen);
  const cents = String(value % 100).padStart(2, '0');
  const symbol = currency === null || currency === 'MYR' ? 'RM' : currency;
  return `${sen < 0 ? '-' : ''}${symbol} ${group(Math.trunc(value / 100))}.${cents}`;
}

export const formatRM = (sen: number | null): string => formatMoney(sen, null);

export function formatQty(milli: number | null): string {
  if (milli === null) return '—';
  const value = Math.abs(milli);
  const fraction = String(value % 1000).padStart(3, '0').replace(/0+$/, '');
  return `${milli < 0 ? '-' : ''}${group(Math.trunc(value / 1000))}${fraction ? `.${fraction}` : ''}`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const [year, month, day] = iso.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}

export function formatValue(value: string | null, unit: 'sen' | 'qty_milli' | null, currency: string | null = null): string {
  if (value === null) return '—';
  if (unit === 'sen') return formatMoney(Number(value), currency);
  if (unit === 'qty_milli') return formatQty(Number(value));
  return value;
}

const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** A moment, with date and time both in Malaysian time. */
export const formatDateTime = (iso: string): string => DATE_TIME.format(new Date(iso));
