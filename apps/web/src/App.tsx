import { useEffect, useState } from 'react';
import { Detail } from './pages/Detail.js';
import { List } from './pages/List.js';

export function App() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const id = /^#\/invoices\/(\d+)$/.exec(hash)?.[1];
  return <main>{id ? <Detail key={id} id={id} /> : <List />}</main>;
}
