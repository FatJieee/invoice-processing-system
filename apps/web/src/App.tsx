import { useCallback, useEffect, useState } from 'react';
import { NO_FILTERS, type Filters } from './api.js';
import { useSession } from './auth.js';
import { Notice } from './components/Notice.js';
import { Sidebar } from './components/Sidebar.js';
import { Login } from './pages/Login.js';
import { Detail } from './pages/Detail.js';
import { List } from './pages/List.js';
import { Stats } from './pages/Stats.js';

export function App() {
  const [hash, setHash] = useState(window.location.hash);
  // Kept here so that the list is as it was on the way back from an invoice.
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [ids, setIds] = useState<number[]>([]);
  const [notice, setNotice] = useState('');
  const clearNotice = useCallback(() => setNotice(''), []);
  const changed = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash);
      changed();
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, [changed]);

  const { user, loading, signIn, signOut } = useSession();
  if (loading) return <main><p>Loading…</p></main>;
  if (!user) return <main><Login onSignedIn={signIn} /></main>;

  const id = /^#\/invoices\/(\d+)$/.exec(hash)?.[1];
  const statsOpen = hash === '#/stats';
  return (
    <div className="shell">
      <Sidebar
        user={user}
        status={id || statsOpen ? null : filters.status}
        statsOpen={statsOpen}
        version={version}
        onStatus={(status) => {
          setFilters((current) => ({ ...current, status }));
          setPage(1);
          changed();
        }}
        onSignOut={() => void signOut()}
      />
      <main>
        {statsOpen ? (
          <Stats />
        ) : id ? (
          <Detail
            key={id}
            id={id}
            user={user}
            ids={ids}
            onDone={(message) => {
              setNotice(message);
              window.location.hash = '#/';
            }}
            onChanged={changed}
          />
        ) : (
          <List
            user={user}
            version={version}
            filters={filters}
            page={page}
            onFilters={setFilters}
            onPage={setPage}
            onIds={setIds}
            onChanged={changed}
          />
        )}
      </main>
      <Notice text={notice} onDone={clearNotice} />
    </div>
  );
}
