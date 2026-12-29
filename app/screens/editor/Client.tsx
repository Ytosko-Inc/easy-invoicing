import { useEffect, useRef, useState } from 'react';
import { everyone, most } from '../../../shared/ready';
import type { Org, OrgRow, Page, People, Person } from '../../../shared/types';
import { api, qs, refresh, useGet, useSettings } from '../../api';
import { NewPersonForm } from '../../pickers/NewPersonForm';
import { PeoplePicker } from '../../pickers/PeoplePicker';
import { ic } from '../../ui/icons';
import { Avatar, Dialog, Empty, Hit, OrgLogo, Pager, SearchBox, Wait, toast, useAddress, useBusy } from '../../ui/ui';
import DetailsForm from '../orgs/DetailsForm';
import type { Draft, State } from './draft';

/** With a mouse there is a keyboard. On a phone, focus would only open the keyboard over the page. */
export const fine = () => typeof matchMedia === 'function' && matchMedia('(pointer:fine)').matches;

/** The list of organizations, with the ones used recently on top. */
export function ChooseOrg({ onPick, onCancel }: { onPick: (id: string) => Promise<unknown>; onCancel?: () => void }) {
  const a = useAddress(), q = a.get('search'), list = useGet<Page<OrgRow>>(`/orgs${qs({ q, page: a.page, size: 7 })}`), d = list.data, all = useRef(''), box = useRef<HTMLDivElement>(null), enter = useRef(false), [adding, setAdding] = useState(false), [go, busy] = useBusy();
  if (d && !q && !list.isPlaceholderData) all.current = `${d.total.toLocaleString('en-US')} `;
  const input = () => box.current?.querySelector('input'), pick = (id: string) => go(() => onPick(id));
  useEffect(() => { if (fine()) input()?.focus(); }, []);
  // Enter takes the first one, also when the answer is still on its way.
  const first = () => { if (!enter.current || !d || list.isPlaceholderData || (input()?.value.trim() ?? '') !== q) return; enter.current = false; if (d.rows[0]) void pick(d.rows[0].id); };
  useEffect(first);
  return <div ref={box}>
    <div className="hd2" style={{ marginBottom: 18 }}><h2 style={{ fontSize: 23 }}>Who is this invoice for?</h2><div className="row">{onCancel && <button type="button" className="btn" onClick={onCancel}>Keep the one I have</button>}<button type="button" className="btn" onClick={() => setAdding(true)}>{ic.plus}New organization</button></div></div>
    <div onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enter.current = true; first(); } else enter.current = false; }}><SearchBox placeholder={`Search ${all.current}organizations by name or unit code`} /></div>
    <Wait of={list}>{d && (d.total ? <div className={list.isPlaceholderData || busy ? 'load' : ''}>
      <div className="ol">{d.rows.map((o) => <button type="button" key={o.id} disabled={busy} onClick={() => pick(o.id)}><OrgLogo org={o} size={46} /><span className="tx"><b className="sg"><Hit text={o.name} q={q} /></b><span className="mut">{[o.city, o.country].filter(Boolean).join(', ')}</span></span><span className="g"><span className="no"><Hit text={o.unit} q={q} /></span><br /><span className="mut">{o.invoices ? `${o.invoices.toLocaleString('en-US')} ${o.invoices === 1 ? 'invoice' : 'invoices'}` : 'No invoices'}</span></span></button>)}</div>
      <Pager {...d} onPage={(page) => a.set({ page }, true)} /></div>
      : q ? <Empty title={`No organizations match "${q}"`}>Check the spelling, or add a new organization.</Empty> : <Empty title="No organizations yet">Add the client you want to send an invoice to.</Empty>)}</Wait>
    {adding && <NewOrg onClose={() => setAdding(false)} onDone={async (id) => { setAdding(false); await pick(id); }} />}
  </div>;
}
function NewOrg({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => Promise<unknown> }) {
  const s = useSettings(), box = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>('[name=client-org]')?.focus()); return () => cancelAnimationFrame(t); }, []);
  if (!s) return null;
  const start = { name: '', unit: '', currency: 'USD' as const, terms: 14, companyNo: '', nextCount: '1', address: { street: '', street2: '', city: '', state: '', zip: '', country: s.business.country } };
  return <Dialog title="New organization" onClose={onClose}><div className="neworg" ref={box}><DetailsForm start={start} year={s.today.slice(0, 4)} logo={<span className="mut">You can add a logo later, on its own page.</span>}
    onSave={async (e) => { const o = await api<Org>('/orgs', { json: { ...start, ...e, nextCount: e.nextCount ?? 1 } }); void refresh('/orgs'); toast(`${o.name} created. Now add its people.`); await onDone(o.id); }} /></div></Dialog>;
}

type Field = keyof People;
const names: Record<Field, string> = { to: 'To', cc: 'Cc', bcc: 'Bcc' }, fields: Field[] = ['to', 'cc', 'bcc'], fold = 6;
const without = (p: People, id: string): People => ({ to: p.to.filter((x) => x !== id), cc: p.cc.filter((x) => x !== id), bcc: p.bcc.filter((x) => x !== id) });

export function ClientTab({ draft, s, next, why, onChange }: { draft: Draft; s: State; next: () => void; why: string; onChange: () => void }) {
  const o = s.org!, p = s.edit.people, [open, setOpen] = useState<Field | null>(null), [adding, setAdding] = useState<{ field: Field; typed: string } | null>(null), box = useRef<HTMLDivElement>(null), none = draft.kind === 'fix' ? draft.v.noEmail : s.edit.mode === 'none';
  const list = useGet<Person[]>(`/orgs/${o.id}/last-people`), last = list.data ?? [], here = new Set(last.map((x) => x.id)), used = everyone(p).length > 0;
  const before: People = { to: o.lastPeople.to.filter((x) => here.has(x)), cc: o.lastPeople.cc.filter((x) => here.has(x)), bcc: o.lastPeople.bcc.filter((x) => here.has(x)) };
  const lastNames = fields.flatMap((k) => before[k].map((id) => `${last.find((x) => x.id === id)!.name}${k === 'to' ? '' : ` (${names[k]})`}`));
  const add = (k: Field, x: Person) => { const now = draft.now().edit.people; if (!everyone(now).includes(x.id) && everyone(now).length >= most.people) return toast(`One email can go to at most ${most.people} people`); const rest = without(now, x.id); draft.people({ ...rest, [k]: [...rest[k], x.id] }, x); };
  const toggle = (k: Field, x: Person) => (draft.now().edit.people[k].includes(x.id) ? draft.people(without(draft.now().edit.people, x.id)) : add(k, x));
  const back = (k: Field) => requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>(`[data-f=${k}] input`)?.focus());
  // Two keys for the usual case: Enter for the same people, Enter for the next step.
  const quick = useRef<HTMLButtonElement>(null), on = useRef<HTMLButtonElement>(null), ready = !!list.data || !everyone(o.lastPeople).length;
  useEffect(() => { if (!ready || !fine()) return; if (used) on.current?.focus(); else if (quick.current) quick.current.focus(); else back('to'); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <div className="cho">{o.logo ? <img className="lw" src={o.logo} alt={o.name} /> : <><OrgLogo org={o} size={58} /><b className="sg">{o.name}</b></>}{draft.kind !== 'fix' && <button type="button" className="btn sp" onClick={onChange}>Change</button>}</div>
    <h2 style={{ marginBottom: 14 }}>Who gets it?</h2>
    {none && <p className="mut" style={{ margin: '-6px 0 14px' }}>You finish this one without email, so nobody is needed here.</p>}
    <div className="env" ref={box}>{fields.map((k) => <div key={k} data-f={k}><span className="k">{names[k]}</span><div className="tok">
      {(open === k ? p[k] : p[k].slice(0, fold)).map((id) => { const x = s.known[id]; return <span className="pc1" key={id} title={x?.email}><Avatar name={x?.name ?? '?'} size={26} /><span>{x?.name ?? 'Someone'}</span><button type="button" aria-label={`Remove ${x?.name ?? 'this person'}`} onClick={() => { draft.people(without(p, id)); back(k); }}>{ic.x}</button></span>; })}
      {p[k].length > fold && <button type="button" className="lnk" onClick={() => setOpen(open === k ? null : k)}>{open === k ? 'Show fewer' : `and ${p[k].length - fold} more`}</button>}
      <PeoplePicker many orgId={o.id} placeholder={p[k].length ? 'Add more' : k === 'to' && o.peopleCount ? `Search ${o.peopleCount.toLocaleString('en-US')} ${o.peopleCount === 1 ? 'person' : 'people'}` : 'Search people'} onPick={(x) => toggle(k, x)}
        state={(x) => { const at = fields.find((f) => p[f].includes(x.id)); return at === k ? 'Added' : at ? `In ${names[at]}` : null; }} onNew={(typed) => setAdding({ field: k, typed })} onBackspace={() => { const id = p[k].at(-1); if (id) draft.people(without(p, id)); }} />
    </div></div>)}</div>
    {adding ? <NewPersonForm key={`${adding.field}${adding.typed}`} orgId={o.id} typed={adding.typed} note={`Goes in ${names[adding.field]}, and is saved for ${o.name}`} onCancel={() => { setAdding(null); back(adding.field); }} onDone={(x) => { add(adding.field, x); setAdding(null); back(adding.field); toast(`${x.name} added`); }} />
      : !used && lastNames.length > 0 && <div className="hint"><span>Last time: <b>{lastNames.length > 8 ? `${lastNames.slice(0, 7).join(', ')} and ${lastNames.length - 7} more` : lastNames.join(', ')}</b></span><button type="button" className="btn sp" ref={quick} onClick={() => { draft.people(before, ...last); requestAnimationFrame(() => on.current?.focus()); }}>Use the same people</button></div>}
    <div className="row steps"><span className="mut sp">{why}</span><button type="button" className="btn p" disabled={!!why} ref={on} onClick={next}>Next: items</button></div>
  </>;
}
