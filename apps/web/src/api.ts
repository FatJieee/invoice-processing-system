import { useEffect, useState } from 'react';

const listeners = new Set<() => void>();
/** Calls `handler` whenever the server says nobody is signed in. */
export function onUnauthorized(handler: () => void): () => void {
  listeners.add(handler);
  return () => void listeners.delete(handler);
}
const announce = (status: number) => {
  if (status === 401) listeners.forEach((listener) => listener());
};

export type Sent<T> = { ok: true; data: T } | { ok: false; status: number; code: string; field?: string };

/** A write to the API. Refusals and network failures come back as values. */
export async function send<T>(method: 'POST' | 'PATCH', url: string, body?: unknown): Promise<Sent<T>> {
  const json = body !== undefined && !(body instanceof FormData);
  try {
    const response = await fetch(url, {
      method,
      ...(json && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      ...(body instanceof FormData && { body }),
    });
    const data = (response.status === 204 ? null : await response.json().catch(() => null)) as unknown;
    if (response.ok) return { ok: true, data: data as T };
    announce(response.status);
    const refusal = data as { code?: string; field?: string } | null;
    return {
      ok: false,
      status: response.status,
      code: refusal?.code ?? 'failed',
      ...(refusal?.field && { field: refusal.field }),
    };
  } catch {
    return { ok: false, status: 0, code: 'unreachable' };
  }
}

/** Saves a file from the API. Fetched first, so that a refusal is never saved as the file. */
export async function download(url: string, filename: string): Promise<Sent<null>> {
  try {
    const response = await fetch(url);
    announce(response.status);
    if (!response.ok) return { ok: false, status: response.status, code: 'failed' };
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = filename;
    link.click();
    // Revoked later: some browsers start reading the file only after the click returns.
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    return { ok: true, data: null };
  } catch {
    return { ok: false, status: 0, code: 'unreachable' };
  }
}

export type Filters = {
  status: string;
  supplierId: string;
  dateFrom: string;
  dateTo: string;
  anomalies: string;
  q: string;
};
export const NO_FILTERS: Filters = { status: '', supplierId: '', dateFrom: '', dateTo: '', anomalies: '', q: '' };

export function listQuery(filters: Filters, page: number): string {
  const used = Object.entries(filters).filter(([, value]) => value !== '');
  return new URLSearchParams([['page', String(page)], ...used]).toString();
}

/** Loads a JSON resource and reloads it every two seconds while `busy` says so. */
export function useResource<T>(url: string, busy: (data: T) => boolean) {
  const [state, setState] = useState<{ url: string; data?: T; error?: string }>({ url });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      try {
        const response = await fetch(url);
        announce(response.status);
        if (!response.ok) throw new Error(response.status === 404 ? 'Not found' : 'Could not load');
        const data = (await response.json()) as T;
        if (cancelled) return;
        setState({ url, data });
        if (busy(data)) timer = window.setTimeout(load, 2000);
      } catch (error) {
        if (cancelled) return;
        setState((previous) => ({ ...previous, url, error: (error as Error).message }));
        timer = window.setTimeout(load, 5000);
      }
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [url, version, busy]);

  const current = state.url === url ? state : { url };
  return { data: current.data, error: current.error, reload: () => setVersion((v) => v + 1) };
}

export const inProgress = (status: string) => status === 'received' || status === 'extracting';
