import { useState } from 'react';
import { brand } from '../../../brand';
import { signIn } from '../../session';

export default function SignIn() {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  return <div className="login"><form onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError((await signIn(email.trim(), password).catch(() => 'No connection. Please try again.')) ?? ''); setBusy(false); }}>
    <img src={brand.logo} alt={brand.name} /><h1>Sign in to your invoices</h1>
    <label>Email<input type="email" name="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    <label style={{ marginTop: 16 }}>Password<input type="password" name="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    {error && <p className="need" role="alert" style={{ margin: '16px 0 0' }}>{error}</p>}
    <button className="btn p w" style={{ marginTop: 22 }} disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
  </form></div>;
}
