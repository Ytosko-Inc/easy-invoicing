import { useState } from 'react';
import { currencies } from '../../../shared/money';
import type { Currency, Method } from '../../../shared/types';
import { api, refresh } from '../../api';
import { Spokes } from '../../ui/art';
import { Dialog, MethodLogo, toast, useBusy } from '../../ui/ui';
import './methods.css';

export type Details = Omit<Method, 'id' | 'used'>;
export const empty: Details = { type: 'bank', name: '', holder: '', number: '', branch: '', kind: '', swift: '', routing: '', currency: null };
export const typeName = { bank: 'Bank account', wallet: 'Mobile wallet', cash: 'Cash' };

/** The details of a payment method. `named` is true when its name was picked from the list. */
export function Form({ start, id, named, onDone, extra }: { start: Details; id?: string; named?: boolean; onDone: () => void; extra?: React.ReactNode }) {
  const [m, setM] = useState(start), [run, busy] = useBusy(), bank = m.type === 'bank', changed = (Object.keys(start) as (keyof Details)[]).some((k) => m[k] !== start[k]);
  const field = (k: 'name' | 'holder' | 'number' | 'branch' | 'swift' | 'routing', label: string, wide = true, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label className={wide ? 'c6' : ''}>{label}<input value={m[k]} onChange={(e) => setM({ ...m, [k]: k === 'swift' ? e.target.value.toUpperCase() : e.target.value })} maxLength={80} autoComplete="off" spellCheck={false} {...more} /></label>;
  const save = (e: React.FormEvent) => { e.preventDefault(); void run(async () => { await api(id ? `/methods/${id}` : '/methods', { method: id ? 'PUT' : 'POST', json: m }); void refresh('/methods'); toast('Saved'); onDone(); }); };
  return <form className="mform" onSubmit={save}><div><div className="f">
    {m.type === 'cash' ? <label className="c6">Currency<select value={m.currency ?? ''} onChange={(e) => setM({ ...m, currency: e.target.value as Currency })}>{(Object.keys(currencies) as Currency[]).map((c) => <option key={c} value={c}>{currencies[c].name} ({c})</option>)}</select></label> : <>
      {!named && field('name', bank ? 'Bank name' : 'Wallet name', true, { required: true, autoFocus: !id })}
      {bank && field('branch', 'Branch (optional)', true, { placeholder: 'Branch name' })}
      {field('holder', 'Account name', bank, { required: true, maxLength: 120 })}
      {!bank && <label>Account type<select value={m.kind || 'Personal'} onChange={(e) => setM({ ...m, kind: e.target.value })}>{['Personal', 'Agent', 'Merchant'].map((k) => <option key={k}>{k}</option>)}</select></label>}
      {field('number', bank ? 'Account number' : 'Mobile number', true, { required: true, placeholder: bank ? 'Account number' : '01XXX-XXXXXX', maxLength: 60, inputMode: bank ? 'text' : 'tel' })}
      {bank && <>{field('swift', 'SWIFT code (optional)', false, { placeholder: '8 or 11 characters', maxLength: 14 })}{field('routing', 'Routing number (optional)', false, { placeholder: '9 digits', maxLength: 20, inputMode: 'numeric' })}</>}
    </>}
  </div><div className="row" style={{ marginTop: 22 }}><button className="btn p" disabled={busy || (!!id && !changed)}>{busy ? 'Saving...' : id ? 'Save changes' : m.type === 'cash' ? 'Save cash' : bank ? 'Save bank account' : 'Save wallet'}</button>{extra}<span className="mut">{id && changed && !busy ? 'Not saved yet' : ''}</span></div></div>
    <Card m={m} /></form>;
}
function Card({ m }: { m: Details }) {
  return <div className="pcd"><svg aria-hidden="true" viewBox="0 0 480 262" preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}><Spokes x={400} y={40} length={900} width={16} opacity={0.08} /><circle cx="400" cy="40" r="74" fill="#fff" opacity=".08" /></svg>
    <div className="row" style={{ gap: 14, flexWrap: 'nowrap' }}><MethodLogo method={m.name || m.type === 'cash' ? m : { ...m, name: '?' }} size={56} /><b className="sg" style={{ fontSize: 19 }}>{m.name || typeName[m.type]}</b></div>
    <div className="n">{m.type === 'cash' ? currencies[m.currency ?? 'USD'].name : m.number || '•••• •••• ••••'}</div>
    {m.type === 'cash' ? <dl><div><dt>Paid by hand</dt></div></dl> : <dl><div><dt>Account name</dt><dd>{m.holder || '••••••••'}</dd></div>{m.type === 'bank' ? <div><dt>SWIFT</dt><dd>{m.swift || '••••••••'}</dd></div> : <div><dt>Account type</dt><dd>{m.kind || 'Personal'}</dd></div>}</dl>}
  </div>;
}

export const uses = (n = 0) => (n ? `${n.toLocaleString('en-US')} invoice${n === 1 ? '' : 's'}` : 'Not used yet');
export function Remove({ m, onClose, onDone }: { m: Method; onClose: () => void; onDone?: () => void }) {
  const [run, busy] = useBusy();
  return <Dialog title={`Remove ${m.name}?`} onClose={onClose}><div style={{ maxWidth: 440 }}>
    <p>{m.used ? `${uses(m.used)} ${m.used === 1 ? 'uses' : 'use'} it and will keep it, drafts and recurring ones too. After this you can't choose it for new invoices.` : "No invoice uses it. After this you can't choose it for new invoices."}</p>
    <div className="row" style={{ marginTop: 22 }}><button type="button" className="btn d" disabled={busy} onClick={() => run(async () => { await api(`/methods/${m.id}`, { method: 'DELETE' }); void refresh('/methods'); toast('Removed'); onClose(); onDone?.(); })}>{busy ? 'Removing...' : 'Remove'}</button><button type="button" className="btn" onClick={onClose}>Keep it</button></div>
  </div></Dialog>;
}
