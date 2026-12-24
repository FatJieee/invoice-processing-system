/** Largest amount accepted, in sen. Keeps every amount an exact JS integer. */
export const MAX_SEN = 1_000_000_000_000;

const MARKERS: [RegExp, string][] = [
  [/^(RM|MYR)$/, 'MYR'],
  [/^(US\$|USD|\$)$/, 'USD'],
  [/^(S\$|SGD)$/, 'SGD'],
  [/^€$/, 'EUR'],
  [/^£$/, 'GBP'],
  [/^¥$/, 'CNY'],
];

function markerCurrency(marker: string): string {
  const upper = marker.toUpperCase();
  return MARKERS.find(([pattern]) => pattern.test(upper))?.[1] ?? upper;
}

/** Turns "1,234.5" into 1234500 (for scale 3). Null when not a plain, well-grouped number. */
function toScaled(text: string, scale: number): number | null {
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  let fraction = match[2] ?? '';
  // Extra zeros lose nothing: "10.0000" is 10.
  if (fraction.length > scale) fraction = fraction.replace(/0+$/, '');
  if (fraction.length > scale) return null;
  const value = Number(match[1]!.replaceAll(',', '') + fraction.padEnd(scale, '0'));
  return Number.isSafeInteger(value) && value <= MAX_SEN ? value : null;
}

function splitSign(text: string): { negative: boolean; rest: string } {
  const bracketed = /^\((.*)\)$/.exec(text);
  if (bracketed) return { negative: true, rest: bracketed[1]!.trim() };
  if (text.startsWith('-')) return { negative: true, rest: text.slice(1).trim() };
  return { negative: false, rest: text };
}

export function parseAmount(raw: string): { sen: number; currency: string | null } | null {
  const outer = splitSign(raw.trim());
  const marker = '(US\\$|S\\$|\\$|€|£|¥|RM|[A-Za-z]{3})';
  const prefixed = new RegExp(`^${marker}\\.?\\s*(.*)$`, 'i').exec(outer.rest);
  const suffixed = prefixed ? null : new RegExp(`^(.*?)\\s*${marker}$`, 'i').exec(outer.rest);
  const found = prefixed?.[1] ?? suffixed?.[2] ?? null;
  const inner = splitSign((prefixed?.[2] ?? suffixed?.[1] ?? outer.rest).trim());

  const sen = toScaled(inner.rest, 2);
  if (sen === null) return null;
  return {
    sen: outer.negative || inner.negative ? -sen : sen,
    currency: found === null ? null : markerCurrency(found),
  };
}

export function parseQuantityMilli(raw: string): number | null {
  // A unit printed after the number ("100 pcs") is not part of the quantity.
  const number = raw.trim().replace(/(\d\)?)\s*[A-Za-z]{1,10}\.?$/, '$1');
  const { negative, rest } = splitSign(number);
  const milli = toScaled(rest, 3);
  if (milli === null) return null;
  return negative ? -milli : milli;
}

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

function monthNumber(name: string): number | null {
  const index = MONTHS.findIndex((month) => month.startsWith(name.toLowerCase()));
  return name.length >= 3 && index >= 0 ? index + 1 : null;
}

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/** Day-month-year order, English month names, or ISO. Returns YYYY-MM-DD. */
export function parseDate(raw: string): string | null {
  const text = raw.trim().replace(/\b(\d{1,2})(st|nd|rd|th)\b/i, '$1');
  let match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (match) return isoDate(Number(match[3]), Number(match[2]), Number(match[1]));

  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]));

  match = /^(\d{1,2})[\s-]+([A-Za-z]+)\.?,?[\s-]+(\d{4})$/.exec(text);
  if (match) {
    const month = monthNumber(match[2]!);
    return month === null ? null : isoDate(Number(match[3]), month, Number(match[1]));
  }

  match = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(text);
  if (match) {
    const month = monthNumber(match[1]!);
    return month === null ? null : isoDate(Number(match[3]), month, Number(match[2]));
  }
  return null;
}

/** quantity (thousandths) × unit price (sen), rounded half away from zero to the sen. */
export function lineTotalSen(quantityMilli: number, unitPriceSen: number): number {
  const product = BigInt(quantityMilli) * BigInt(unitPriceSen);
  const magnitude = product < 0n ? -product : product;
  const rounded = Number((magnitude + 500n) / 1000n);
  return product < 0n ? -rounded : rounded;
}
