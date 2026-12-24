import { useEffect, useState } from 'react';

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
