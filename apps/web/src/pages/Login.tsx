import type { SessionUser } from '@ips/shared';
import { useState, type FormEvent } from 'react';
import { send } from '../api.js';
import { Icon } from '../components/Icon.js';

const MESSAGES: Record<string, string> = {
  bad_credentials: 'Wrong email or password.',
  too_many_attempts: 'Too many failed attempts. Try again in 15 minutes.',
  unreachable: 'Cannot reach the server.',
};

export function Login({ onSignedIn }: { onSignedIn(user: SessionUser): void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await send<SessionUser>('POST', '/api/auth/login', { email, password });
    setBusy(false);
    if (result.ok) onSignedIn(result.data);
    else setMessage(MESSAGES[result.code] ?? 'Could not sign in.');
  }

  return (
    <form className="panel login" onSubmit={(event) => void submit(event)}>
      <div className="brand"><span className="logo"><Icon name="invoice" /></span>Invoice Desk</div>
      <h1>Sign in</h1>
      <label>Email
        <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>Password
        <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <button className="primary" disabled={busy}>Sign in</button>
      <p role="alert" className="error">{message}</p>
    </form>
  );
}
