import type { SessionUser } from '@ips/shared';
import { useEffect, useState } from 'react';
import { onUnauthorized, send } from './api.js';

/** Who is signed in. Any 401 from the server signs the page out. */
export function useSession() {
  const [state, setState] = useState<{ user: SessionUser | null; loading: boolean }>({ user: null, loading: true });
  const signIn = (user: SessionUser | null) => setState({ user, loading: false });

  useEffect(() => {
    const stop = onUnauthorized(() => signIn(null));
    void fetch('/api/auth/me')
      .then(async (response) => signIn(response.ok ? ((await response.json()) as SessionUser) : null))
      .catch(() => signIn(null));
    return stop;
  }, []);

  const signOut = async () => {
    await send('POST', '/api/auth/logout');
    window.location.hash = '#/';
    signIn(null);
  };
  return { ...state, signIn, signOut };
}
