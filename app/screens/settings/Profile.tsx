import { useEffect, useState } from 'react';
import type { Settings } from '../../../shared/types';
import { api } from '../../api';
import { supabase } from '../../session';
import { Avatar, Dialog, SaveRow, choosePicture, toast, useBusy } from '../../ui/ui';
import { Password } from '../signin/Password';
import { saveSettings, usePart } from './draft';
import { Section } from './Section';

export default function Profile({ s }: { s: Settings }) {
  const p = usePart('profile', s.profile), { picture, email } = s.profile, [run, busy] = useBusy(), [changing, setChanging] = useState(false);
  const upload = () => run(async () => { const file = await choosePicture(256); if (!file) return; const { url } = await api<{ url: string }>('/settings/picture', { file }); await saveSettings('profile', { picture: url }); toast('Picture saved'); });
  const others = () => run(async () => { const { error } = await (await supabase()).auth.signOut({ scope: 'others' }); if (error) throw new Error('Could not log out the other devices. Please try again.'); toast('Done. Other devices are logged out within an hour.'); });
  return <>
    <Section title="Picture" text="Shown in this app, beside your name."><div className="row c6" style={{ gap: 24, flexWrap: 'nowrap' }}>
      <Avatar name={s.profile.name || email || '?'} picture={picture} size={112} />
      <div><div className="row"><button type="button" className="btn" disabled={busy} onClick={upload}>{picture ? 'Change picture' : 'Upload a picture'}</button>{picture && <button type="button" className="btn d" disabled={busy} onClick={() => run(async () => { await saveSettings('profile', { picture: null }); toast('Picture removed'); })}>Remove</button>}</div>
        <p className="mut" style={{ marginTop: 8 }}>JPG, PNG or WebP. It is cut to a square.</p></div>
    </div></Section>
    <Section title="Name" text="Shown in this app, and as the sender of your emails.">
      <label className="c6">Your name<input value={p.value.name} onChange={(e) => p.set({ name: e.target.value })} maxLength={80} autoComplete="off" /></label>
      <SaveRow label="Save name" changed={p.changed('name')} onSave={() => p.save('name')} />
    </Section>
    <Section title="Sign-in" text="If you use this account on other sites too, a new password works for all of them.">
      <label className="c6">Email<input value={email} readOnly className="ro" /></label>
      <div className="row c6"><button type="button" className="btn" onClick={() => setChanging(true)}>Change password</button><button type="button" className="btn" disabled={busy} onClick={others}>Log out of other devices</button></div>
    </Section>
    {changing && <ChangePassword email={email} onClose={() => setChanging(false)} />}
  </>;
}

function ChangePassword({ email, onClose }: { email: string; onClose: () => void }) {
  const [now, setNow] = useState(''), [next, setNext] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { document.querySelector<HTMLInputElement>('.passform input[type=password]')?.focus(); }, []);
  const save = async () => {
    if (next.length < 8) return 'The new password needs at least 8 characters';
    if (next === now) return 'The new password is the same as the current one';
    const { auth } = await supabase();
    // Signing in again proves the current password, and gives a new session, which Supabase may ask for.
    const a = await auth.signInWithPassword({ email, password: now });
    if (a.error) return a.error.status === 400 ? 'The current password is not right' : a.error.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : 'No connection. Please try again.';
    const b = await auth.updateUser({ password: next, current_password: now });
    if (b.error) return b.error.code === 'weak_password' ? `This password is too easy to guess. ${b.error.message}` : `The password was not changed. ${b.error.message}`;
    return null;
  };
  return <Dialog title="Change password" onClose={onClose}><form className="passform" onSubmit={async (e) => {
    e.preventDefault(); if (busy) return; setBusy(true); setError('');
    const problem = await save().catch(() => 'No connection. Please try again.'); setBusy(false);
    if (problem) setError(problem); else { onClose(); toast('Password changed. Your other devices are logged out.'); }
  }}>
    <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
    <Password label="Current password" value={now} onChange={setNow} /><Password label="New password" fresh value={next} onChange={setNext} />
    <p className="mut">At least 8 characters. Your other devices are logged out.</p>
    {error && <p className="need" role="alert" style={{ margin: 0 }}>{error}</p>}
    <button className="btn p" disabled={busy}>{busy ? 'Changing...' : 'Change password'}</button>
  </form></Dialog>;
}
