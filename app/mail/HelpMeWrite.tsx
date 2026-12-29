import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Mail, MailKind } from '../../shared/types';
import { api, useSettings } from '../api';
import { ic } from '../ui/icons';
import { toast, useBusy } from '../ui/ui';
import './mail.css';

const start: Record<MailKind, string> = { sent: 'Friendly and short', pre: 'Say thank you for paying early', paid: 'Say thank you for the payment', part: 'Say thank you, and what is left to pay', remind: 'A friendly reminder', cancelled: 'Say sorry, nothing to pay' };
type Props = { kind: MailKind; value: Mail; onChange: (m: Mail) => void };
/** "Help me write" with Gemini. It fills in the subject and message, keeps the three switches, and can give the old text back. */
export const HelpMeWrite = (p: Props) => <Help key={p.kind} {...p} />;

function Help({ kind, value, onChange }: Props) {
  const [open, setOpen] = useState(false), [wish, setWish] = useState(start[kind]), [old, setOld] = useState<Mail | null>(null), [go, busy] = useBusy(), settings = useSettings(), now = useRef({ value, onChange }), here = useRef(true);
  now.current = { value, onChange };
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const write = () => go(async () => {
    const m = await api<Mail>('/write', { json: { kind, wish } });
    if (!here.current) return; // another email is open now
    const before = now.current.value; setOld(before); setOpen(false); now.current.onChange({ ...before, subject: m.subject, body: m.body }); toast('Written. Change anything you like.');
  });
  const undo = old && <button type="button" className="btn" onClick={() => { now.current.onChange({ ...value, subject: old.subject, body: old.body }); setOld(null); }}>{ic.undo}Use my old text</button>;
  if (settings && !settings.keys.gemini) return <div className="row hw"><button type="button" className="btn" disabled>{ic.spark}Help me write</button><Link className="lnk" to="/settings/sending">Add a Gemini key to use this</Link></div>;
  if (!open) return <div className="row hw"><button type="button" className="btn" onClick={() => setOpen(true)}>{ic.spark}Help me write</button>{undo}</div>;
  return <div className="ai">
    <label>What should it say?<input value={wish} maxLength={500} autoFocus disabled={busy} onChange={(e) => setWish(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (wish.trim()) void write(); } }} /></label>
    <div className="row" style={{ marginTop: 12 }}><button type="button" className="btn p" disabled={busy || !wish.trim()} onClick={write}>{busy ? 'Writing...' : 'Write it'}</button><button type="button" className="btn" onClick={() => setOpen(false)} disabled={busy}>Close</button>{!busy && undo}<span className="mut" role="status">{wish.trim() ? 'Gemini sees only what you write here and the names of the fields.' : 'Write a few words first.'}</span></div>
  </div>;
}
