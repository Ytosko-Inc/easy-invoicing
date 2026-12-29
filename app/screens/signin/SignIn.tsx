import { useEffect, useRef, useState } from 'react';
import { brand } from '../../../brand';
import { queries } from '../../api';
import { signIn } from '../../session';
import { Spokes } from '../../ui/art';
import { Password } from './Password';

export default function SignIn() {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), first = useRef<HTMLInputElement>(null);
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) first.current?.focus(); }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return; setBusy(true); setError('');
    const problem = await signIn(email.trim(), password).catch(() => 'No connection. Check your internet and try again.');
    // The page behind is still there. What it could not read while signed out is read again.
    if (problem) { setError(problem); setBusy(false); } else void queries.invalidateQueries();
  };
  return <div className="login" role="dialog" aria-modal="true" aria-label="Sign in"><form onSubmit={submit}>
    <img src={brand.logo} alt={brand.name} /><h1>Sign in to your invoices</h1>
    <label>Email<input ref={first} type="email" name="email" autoComplete="username" placeholder="you@example.com" autoCapitalize="none" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    <div style={{ marginTop: 16 }}><Password label="Password" value={password} onChange={setPassword} /></div>
    {error && <p className="need" role="alert" style={{ margin: '16px 0 0' }}>{error}</p>}
    <button className="btn p w" style={{ marginTop: 22 }} disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
    <p className="mut" style={{ marginTop: 18 }}>You stay signed in on this device until you log out.</p>
  </form><Art /></div>;
}

/** A made-up paid invoice in the brand's colours. */
function Art() {
  const { ink, accent } = brand.colors, soft = '#E2E8F0', grey = '#CBD5E1';
  const bar = (x: number, y: number, w: number, c: string = soft, h = 9) => <rect key={`${x} ${y}`} x={x} y={y} width={w} height={h} rx={h / 2} fill={c} />;
  return <div className="art" aria-hidden="true"><svg viewBox="0 0 880 900" preserveAspectRatio="xMidYMid slice"><Spokes x={440} y={450} length={1100} width={46} opacity={0.09} /></svg><svg viewBox="0 0 880 900">
    <defs><filter id="paper" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="34" stdDeviation="38" floodOpacity=".45" /></filter></defs>
    <circle cx="640" cy="640" r="150" fill={accent} />
    <g transform="rotate(-4 440 450)"><g filter="url(#paper)"><rect x="205" y="118" width="470" height="664" rx="4" fill="#fff" /></g>
      <image href={brand.logo} x="243" y="152" width="150" height="34" preserveAspectRatio="xMinYMid meet" />
      <text x="637" y="180" textAnchor="end" fontFamily="SG" fontWeight="600" fontSize="30" fill={ink}>Invoice</text>
      <rect x="243" y="212" width="394" height="5" rx="2.5" fill="#047857" /><text x="243" y="240" fontFamily="Inter" fontWeight="600" fontSize="14" fill="#047857">Paid</text>{bar(559, 230, 78)}
      {bar(243, 276, 44, grey, 7)}{bar(243, 294, 116, ink, 10)}{bar(243, 315, 138)}{bar(243, 333, 92)}
      {bar(447, 276, 30, grey, 7)}{bar(447, 294, 134, ink, 10)}{bar(447, 315, 156)}{bar(447, 333, 110)}
      <rect x="243" y="376" width="394" height="30" rx="4" fill="#F1F6FA" />{bar(257, 387, 62, grey, 8)}{bar(583, 387, 40, grey, 8)}
      {[[424, 148, 66], [478, 112, 52], [532, 170, 74]].map(([y, a, b]) => <g key={y}>{bar(257, y!, a!, ink, 10)}{bar(257, y! + 19, a! * 0.7, soft, 7)}{bar(623 - b!, y!, b!, ink, 10)}<path d={`M243 ${y! + 40}H637`} stroke={soft} /></g>)}
      {bar(463, 602, 56, grey, 9)}<rect x="547" y="592" width="90" height="28" rx="6" fill={accent} />
      <rect x="243" y="660" width="54" height="54" rx="12" fill={ink} /><path d="M256 690l10 10 18-22" fill="none" stroke="#fff" strokeWidth="5" />{bar(313, 672, 118, ink, 10)}{bar(313, 693, 84)}
    </g>
  </svg></div>;
}
