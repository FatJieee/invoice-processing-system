const group = (whole: number) => whole.toLocaleString('en-US');

export function formatRM(sen: number | null): string {
  if (sen === null) return '—';
  const value = Math.abs(sen);
  const cents = String(value % 100).padStart(2, '0');
  return `${sen < 0 ? '-' : ''}RM ${group(Math.trunc(value / 100))}.${cents}`;
}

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

export function formatValue(value: string | null, unit: 'sen' | 'qty_milli' | null): string {
  if (value === null) return '—';
  if (unit === 'sen') return formatRM(Number(value));
  if (unit === 'qty_milli') return formatQty(Number(value));
  return value;
}
