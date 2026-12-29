import { useEffect, useState, type ReactNode } from 'react';
import { brand } from '../../../brand';
import { currencies, money } from '../../../shared/money';
import type { Address, Currency, Org } from '../../../shared/types';
import { qs, useGet } from '../../api';
import { useBusy } from '../../ui/ui';
import { AddressFields } from '../../ui/Address';
import Unsaved from './Unsaved';
import { unitIdeas } from './unit';
import './orgs.css';

export type Form = { name: string; unit: string; currency: Currency; terms: number; companyNo: string; address: Address; nextCount: string };
export type Edits = Partial<Omit<Form, 'nextCount'>> & { nextCount?: number };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function useLater<T>(x: T): T { const [y, set] = useState(x); useEffect(() => { const t = setTimeout(() => set(x), 250); return () => clearTimeout(t); }, [x]); return y; }

/** The details of a new organization (no `org`) or a saved one. `onSave` gets only what changed. */
export default function DetailsForm({ org, start, year, logo, extra, onSave }: { org?: Org; start: Form; year: string; logo: ReactNode; extra?: ReactNode; onSave: (e: Edits) => Promise<unknown> }) {
  const [edits, setEdits] = useState<Partial<Form>>({}), [go, busy] = useBusy(), set = (e: Partial<Form>) => setEdits((x) => ({ ...x, ...e }));
  const f = { ...start, ...edits };

  // The unit code suggests itself from the name until it is typed by hand.
  const auto = !org && edits.unit === undefined, ideas = auto ? unitIdeas(f.name) : [], asked = useLater((auto ? ideas : f.unit !== start.unit && f.unit.length > 1 ? [f.unit] : []).join(','));
  const used = useGet<Record<string, string>>(asked ? `/orgs/units${qs({ codes: asked, org: org?.id })}` : null).data ?? {};
  if (auto) f.unit = ideas.find((x) => !used[x]) ?? ideas[0] ?? '';

  const changed = (Object.keys(edits) as (keyof Form)[]).filter((k) => !same(edits[k], start[k])), clash = f.unit !== start.unit ? used[f.unit] : undefined;
  const wrong = !f.name.trim() ? (changed.length ? 'Write the name first' : '') : f.unit.length < 2 ? 'The unit code needs 2 to 5 letters' : clash ? 'Choose another unit code' : !(Number(f.nextCount) >= 1) ? 'The next number must be 1 or more' : '';
  const save = () => go(async () => { const { nextCount, ...rest } = Object.fromEntries(changed.map((k) => [k, f[k]])) as Partial<Form>; await onSave({ ...rest, ...(org ? {} : { unit: f.unit }), ...(nextCount === undefined ? {} : { nextCount: Number(nextCount) }) }); setEdits({}); });
  const off = !changed.length || !!wrong || busy, terms = [...new Set([0, 7, 14, 15, 30, 45, 60, 90, f.terms])].sort((a, b) => a - b), moved = org && f.currency !== org.currency && org.itemsCount > 0;

  return <form onSubmit={(e) => { e.preventDefault(); if (!off) void save(); }}>
    <Unsaved when={!!changed.length && !busy} />
    <div className="oh"><div className="row">{logo}</div><div className="sp r"><div className="mut">Next invoice number</div><div className="sg">{brand.numberPrefix}{f.unit || '___'}{year}{String(Number(f.nextCount) || 1).padStart(3, '0')}</div></div></div>
    <div className="f" style={{ maxWidth: 820 }}>
      <label className="c4">Organization name<input name="client-org" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Company name" maxLength={120} autoComplete="off" data-1p-ignore data-lpignore="true" autoFocus={!org} /></label>
      <label className="c2">Unit code<input name="unit" value={f.unit} onChange={(e) => set({ unit: e.target.value.replace(/[^a-z]/gi, '').toUpperCase() })} placeholder="ABC" maxLength={5} autoComplete="off" autoCapitalize="characters" spellCheck={false} style={{ fontWeight: 600 }} aria-describedby="unit-note" aria-invalid={!!clash} /></label>
      <p className={`c6 ${clash ? 'bad' : 'mut'}`} id="unit-note" role="status" style={{ marginTop: -6 }}>{clash ?? (org && f.unit !== org.unit && org.nextCount > 1 ? 'Invoices that were sent keep their old number. New ones use the new code.' : '2 to 5 letters. It goes in every invoice number, so numbers never clash between clients.')}</p>
      <label className="c6">Company number<input name="company-no" value={f.companyNo} onChange={(e) => set({ companyNo: e.target.value })} placeholder="Optional, shown on the invoice" maxLength={40} autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" /></label>
      <AddressFields value={f.address} onChange={(x) => set({ address: { ...f.address, ...x } })} />
      <label className="c2">Currency<select name="currency" value={f.currency} onChange={(e) => set({ currency: e.target.value as Currency })}>{Object.entries(currencies).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</select></label>
      <label className="c2">Pay within<select name="terms" value={f.terms} onChange={(e) => set({ terms: Number(e.target.value) })}>{terms.map((t) => <option key={t} value={t}>{t ? `${t} days` : 'The same day'}</option>)}</select></label>
      <label className="c2">Next number<input name="next" type="number" min={1} max={999999} step={1} value={f.nextCount} onChange={(e) => set({ nextCount: e.target.value })} /></label>
      {moved && <p className="need c6" style={{ margin: 0 }}>Saved prices are not converted: {money(10000, org.currency)} becomes {money(10000, f.currency)}. Check the saved items after this.</p>}
      <div className="row c6 sv"><button type="submit" className="btn p" disabled={off}>{busy ? 'Saving...' : org ? 'Save details' : 'Create organization'}</button><span className="mut" role="status">{busy ? '' : (changed.length || !org) && wrong ? wrong : !org && !f.name.trim() ? 'Write the name first' : changed.length && org ? 'Not saved yet' : ''}</span>{extra && <span className="sp">{extra}</span>}</div>
    </div>
  </form>;
}
