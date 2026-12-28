import type { Filters } from '../api.js';

/** A typed DD/MM/YYYY date as ISO, null when blank. The browser's own date field follows its language. */
export function parseDateText(text: string): string | null | 'invalid' {
  if (!text.trim()) return null;
  const match = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(text);
  if (!match) return 'invalid';
  const [, day, month, year] = match;
  const iso = `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  // 31/02 is either unreadable or rolls over into March.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : 'invalid';
}

/** The filters as the server takes them: a date that cannot be read is left out. */
export function apiFilters(filters: Filters): Filters {
  const iso = (text: string) => {
    const parsed = parseDateText(text);
    return parsed === 'invalid' ? '' : (parsed ?? '');
  };
  return { ...filters, dateFrom: iso(filters.dateFrom), dateTo: iso(filters.dateTo) };
}
