import { useEffect, useState } from 'react';
import { useSession } from './auth.js';
import { Login } from './pages/Login.js';
import { Detail } from './pages/Detail.js';
import { List } from './pages/List.js';

export function App() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const { user, loading, signIn, signOut } = useSession();
  if (loading) return <main><p>Loading…</p></main>;
  if (!user) return <main><Login onSignedIn={signIn} /></main>;

  const id = /^#\/invoices\/(\d+)$/.exec(hash)?.[1];
  return (
    <>
      <header>
        <span>{user.name} · {user.role === 'manager' ? 'Manager' : 'Processor'}</span>
        <button onClick={() => void signOut()}>Sign out</button>
      </header>
      <main>{id ? <Detail key={id} id={id} user={user} /> : <List />}</main>
    </>
  );
}
