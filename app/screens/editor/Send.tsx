import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { dayOf, short } from '../../../shared/dates';
import { money } from '../../../shared/money';
import type { Currency, Day, Invoice, InvoiceToEdit, Mode, People, Settings } from '../../../shared/types';
import { ApiError, api, refresh } from '../../api';
import { ic } from '../../ui/icons';
import { Dialog, Menu, OrgLogo, toast } from '../../ui/ui';
import type { Draft, State } from './draft';
import { choose } from './Drawer';
import { labelOf, totalOf, whenOf } from './paper';

/** Did it go out after all? Asked when the answer got lost on the way, so nobody presses the button a second time for nothing. */
const went = (d: Draft, before: string, v: InvoiceToEdit) => (d.kind === 'draft' ? v.status !== 'draft' : d.kind === 'waiting' ? v.status !== 'scheduled' && v.status !== 'recurring' : v.updatedAt !== before);
/** Saves everything, then does what the main button says. */
export async function sendDraft(d: Draft): Promise<Invoice> {
  d.tidy(); await d.save(); if (d.kind === 'draft' && d.changes()) await d.save();
  const { edit } = d.now(), { people, content, texts } = edit, before = d.savedAt, json = d.kind === 'fix' ? { correction: { people, content, texts } } : d.kind === 'waiting' ? { mode: edit.mode } : {};
  let v: Invoice;
  try { v = await api<Invoice>(`/invoices/${d.v.id}/send`, { json }); } catch (e) {
    const unsure = !(e instanceof ApiError) || e.status === 0 || (e.status === 409 && d.kind !== 'fix') || e.status >= 500, now = unsure ? await api<InvoiceToEdit>(`/invoices/${d.v.id}`).catch(() => null) : null;
    if (!now || !went(d, before, now)) throw e; v = now;
  }
  d.done(); void refresh('/invoices', '/orgs', '/overview'); return v;
}

const ways: [Mode, boolean, string, string][] = [['now', false, 'Send now', 'They pay you later'], ['now', true, 'Send as paid', 'You already have the money'], ['later', false, 'Schedule', 'Goes out on a day you choose'], ['rec', false, 'Recurring', 'Goes out again and again'], ['none', false, 'Finish without email', 'You get the PDF and link to share yourself']];
/** The main button with its menu. `why` says what is missing. */
export function SendButton({ draft, s, settings, why, busy, onPress, onPlan }: { draft: Draft; s: State; settings: Settings; why: string; busy: boolean; onPress: () => void; onPlan: () => void }) {
  const { mode, paidOn } = s.edit, label = labelOf(draft, s);
  const pick = (m: Mode, paid: boolean) => { const day: Day | null = m === 'now' ? (paid ? paidOn ?? settings.today : null) : paidOn; choose(draft, settings, m, day); if (m === 'later' || m === 'rec') onPlan(); };
  return <span className="pop split"><button type="button" className="btn p" disabled={!!why || busy} title={why || undefined} onClick={onPress}>{busy ? 'One moment...' : label}</button>
    {draft.kind !== 'fix' && <Menu className="btn p" label="More ways to send" width={330} disabled={busy} button={ic.chev}>{(close) => ways.map(([m, paid, name, text]) => { const on = mode === m && (m !== 'now' || !!paidOn === paid); return <button type="button" key={name} aria-pressed={on} onClick={() => { close(); pick(m, paid); }}><span style={{ width: 17 }}>{on && ic.check}</span><span><b>{name}</b><small>{text}</small></span></button>; })}</Menu>}</span>;
}

const names: Record<keyof People, string> = { to: 'To', cc: 'Cc', bcc: 'Bcc' };
/** The last question: who gets it, how much, and when. */
export function Question({ draft, s, settings, currency, onClose }: { draft: Draft; s: State; settings: Settings; currency: Currency; onClose: () => void }) {
  const go = useNavigate(), [busy, setBusy] = useState(false), [error, setError] = useState(''), on = useRef(false), opened = useRef(Date.now()), label = labelOf(draft, s), { edit, org } = s, total = totalOf(s), none = draft.kind === 'fix' ? draft.v.noEmail : edit.mode === 'none';
  const yes = useRef<HTMLButtonElement>(null); useEffect(() => { const t = requestAnimationFrame(() => yes.current?.focus()); return () => cancelAnimationFrame(t); }, []);
  const free = edit.content.lines.filter((l) => l.name.trim() && !l.price).length;
  const send = async () => {
    if (on.current) return; on.current = true; setBusy(true); setError('');
    const { kind } = draft, { mode } = edit;
    try {
      const v = await sendDraft(draft), next = v.nextAt ? short(dayOf(v.nextAt, edit.schedule?.zone ?? settings.sending.zone)) : '';
      onClose(); go(v.number ? `/invoices/${v.number}` : '/invoices', { replace: true });
      toast(kind === 'fix' ? `The corrected invoice is ${none ? 'saved' : 'on its way'}` : mode === 'later' ? `Scheduled. Goes out ${next}.` : mode === 'rec' ? `Recurring. Goes out ${next}.` : none ? `${v.number} is ready to share` : `${v.number} is on its way${edit.paidOn ? ', as paid' : ''}`);
    } catch (e) { on.current = false; setBusy(false); setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.'); }
  };
  // The second click of a double click lands beside the question; it must not close it.
  return <Dialog title={`${label}?`} onClose={() => { if (!on.current && Date.now() - opened.current > 400) onClose(); }}><div className="ask">
    <div className="who" style={{ marginBottom: 16 }}><OrgLogo org={org} size={48} /><div>{org?.name}<small>{money(total, currency)}, {whenOf(draft, s)}</small></div></div>
    {none ? <p>No email goes out. You get the PDF and the link on the next page.</p> : (Object.keys(names) as (keyof People)[]).map((k) => { const p = edit.people[k].map((id) => s.known[id]); return p.length > 0 && <p key={k}><b>{names[k]}:</b> {p.slice(0, p.length > 8 ? 7 : 8).map((x) => (x ? `${x.name} (${x.email})` : 'Someone')).join(', ')}{p.length > 8 && ` and ${p.length - 7} more`}</p>; })}
    {draft.v.status === 'recurring' && draft.kind === 'waiting' && <p className="need">It goes out this one time, and does not repeat any more. To send one now and keep repeating, close this and choose Send one now in its menu in Invoices.</p>}
    {free > 0 && <p className="need">{free === 1 ? '1 item has' : `${free} items have`} a price of 0.</p>}
    {!edit.content.methodId && !edit.paidOn && <p className="need">There is no payment method, so your client won't see how to pay.</p>}
    {error && <p className="need" role="alert">{error}</p>}
    {/* A key that is held down must not answer the question. */}
    <button type="button" className="btn p w" style={{ marginTop: 20 }} ref={yes} disabled={busy} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }} onClick={send}>{busy ? 'One moment...' : label}</button>
  </div></Dialog>;
}
