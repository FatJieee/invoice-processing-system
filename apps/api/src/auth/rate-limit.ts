const WINDOW_MS = 15 * 60_000;

/** Counts failed sign-ins per key in memory: there is one process. */
export function failureLimiter(now: () => Date) {
  const failures = new Map<string, number[]>();
  const recent = (key: string) => {
    const since = now().getTime() - WINDOW_MS;
    const list = (failures.get(key) ?? []).filter((at) => at > since);
    if (list.length > 0) failures.set(key, list);
    else failures.delete(key);
    return list;
  };
  return {
    blocked: (key: string, limit: number) => recent(key).length >= limit,
    record: (key: string) => void failures.set(key, [...recent(key), now().getTime()]),
    clear: (key: string) => void failures.delete(key),
    /** Takes back the latest count, for an attempt that turned out to be right. */
    undo: (key: string) => void failures.get(key)?.pop(),
  };
}
