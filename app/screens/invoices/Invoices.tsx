import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { dayOf, nice } from '../../../shared/dates';
import { money } from '../../../shared/money';
import { can, statusName, type Action } from '../../../shared/status';
import type { InvoiceLite, InvoiceRow, Org, Page, Person, Settings, Status } from '../../../shared/types';
import { api, qs, useGet, useSettings } from '../../api';
import { OrgPicker } from '../../pickers/OrgPicker';
import { PeoplePicker } from '../../pickers/PeoplePicker';
import { useTitle } from '../../title';
import { ic, type IconName } from '../../ui/icons';
import { Empty, Hit, Menu, OrgLogo, Pager, SearchBox, StatusLine, Wait, toast, useAddress, useBusy } from '../../ui/ui';
import { ZipBar } from './ZipBar';
import { acts, editPath, isRed, pathOf } from './act';
import './invoices.css';
import { saveFile } from './pdf';
import { useActs } from './useActs';

type List = Page<InvoiceRow> & { counts: Record<Status, number> };
const chips: Status[] = ['unpaid', 'part', 'overdue', 'paid', 'draft', 'scheduled', 'recurring', 'cancelled', 'refunded'], waiting: Status[] = ['draft', 'scheduled', 'recurring'];
const bulk: [Action | 'zip', IconName, string][] = [['paid', 'check', 'Mark as paid'], ['remind', 'bell', 'Remind'], ['again', 'mail', 'Send again'], ['zip', 'down', 'ZIP'], ['cancel', 'x', 'Cancel']];
const count = (n: number) => n.toLocaleString('en-US');

export default function Invoices() {
  useTitle('Invoices');
  const a = useAddress(), s = useSettings(), q = a.get('search'), [status, org, person, from, to] = ['status', 'org', 'person', 'from', 'to'].map(a.get) as [string, string, string, string, string];
  const filters = { status, org, person, from, to, q }, list = useGet<List>(`/invoices${qs({ ...filters, page: a.page })}`), d = list.data, key = qs(filters);
  const orgName = useGet<Org>(org ? `/orgs/${org}` : null).data?.name, personName = useGet<Person>(person ? `/people/${person}` : null).data?.name;
  const [chosen, setChosen] = useState(new Map<string, InvoiceLite>()), [zip, setZip] = useState<InvoiceLite[] | null>(null), [run, busy] = useBusy(), does = useActs(() => setChosen(new Map()));
  // Another search or filter starts a new choice; another page does not.
  useEffect(() => setChosen(new Map()), [key]);

  const all = d ? Object.values(d.counts).reduce((x, n) => x + n, 0) : 0, sent = d ? d.total - (status ? (waiting.includes(status as Status) ? d.total : 0) : waiting.reduce((x, k) => x + d.counts[k], 0)) : 0;
  const pick = (rows: InvoiceLite[], on: boolean) => setChosen((was) => { const m = new Map(was); for (const v of rows) if (on) m.set(v.id, v); else m.delete(v.id); return m; });
  const everything = async () => { const r = await api<{ rows: InvoiceLite[]; total: number }>(`/invoices/ids${key}`); if (r.total > r.rows.length) toast(`Only the first ${count(r.rows.length)} are chosen. That is the most at one time.`); return r.rows; };
  const zipOf = (rows: InvoiceLite[]) => { const L = rows.filter((v) => can(v, 'pdf')); if (L.length) setZip(L); else toast('None of these invoices has a PDF yet'); };
  const csv = () => run(async () => { saveFile(await api<Blob>(`/invoices.csv${key}`), 'invoices.csv'); toast(`invoices.csv saved, ${count(sent)} ${sent === 1 ? 'row' : 'rows'}`); });
  const clear = () => a.set({ status: '', org: '', person: '', from: '', to: '', search: '', page: 1 });
  const here = d?.rows ?? [], allHere = here.length > 0 && here.every((v) => chosen.has(v.id));

  return <div className="pad inl">
    <div className="top"><h1>Invoices</h1><div className="row"><button type="button" className="btn" disabled={!sent || busy} onClick={csv}>{ic.down}CSV</button>
      <button type="button" className="btn" disabled={!sent || busy || !!zip} onClick={() => void run(async () => zipOf(await everything()))}>{ic.down}{d ? `Download ${count(sent)} as ZIP` : 'Download as ZIP'}</button></div></div>
    <div className="find"><SearchBox placeholder="Search by number, organization, item or PO" name="invoices" />
      <OrgPicker placeholder="All organizations" value={org && (orgName ?? '')} onPick={(o) => a.set({ org: o.id, person: '', page: 1 })} onAll={org ? () => a.set({ org: '', person: '', page: 1 }) : undefined} />
      <PeoplePicker placeholder="All people" orgId={org || null} value={person && (personName ?? '')} onPick={(p) => a.set({ person: p.id, page: 1 })} onAll={person ? () => a.set({ person: '', page: 1 }) : undefined} /></div>
    <div className="flt" role="group" aria-label="Status"><button type="button" className="chip" aria-pressed={!status} onClick={() => a.set({ status: '', page: 1 })}>All{d && ` ${count(all)}`}</button>
      {chips.map((k) => <button type="button" key={k} className="chip" aria-pressed={status.split(',').includes(k)} onClick={() => a.set({ status: k, page: 1 })}>{statusName[k]}{d && ` ${count(d.counts[k])}`}</button>)}</div>
    {(from || to) && <p className="days"><span>{from && to ? `Invoice date ${nice(from)} to ${nice(to)}` : from ? `Invoice date from ${nice(from)}` : `Invoice date up to ${nice(to)}`}</span><button type="button" className="lnk" onClick={() => a.set({ from: '', to: '', page: 1 })}>Show all dates</button></p>}
    {zip && <ZipBar rows={zip} onClose={() => setZip(null)} />}
    {chosen.size > 0 && <div className="bulk" role="region" aria-label="Chosen invoices"><b>{count(chosen.size)} selected</b>{allHere && d && chosen.size < d.total && <button type="button" className="btn u" disabled={busy} onClick={() => void run(async () => pick(await everything(), true))}>Select all {count(d.total)}</button>}<span className="sp" />
      {bulk.map(([k, icon, text]) => { const none = ![...chosen.values()].some((v) => can(v, k === 'zip' ? 'pdf' : k)); return <button type="button" className="btn" key={k} disabled={none || (k === 'zip' && !!zip)} title={none ? 'None of the selected invoices can do this' : undefined} onClick={() => (k === 'zip' ? zipOf([...chosen.values()]) : does.start(k, [...chosen.values()]))}>{ic[icon]}{text}</button>; })}
      <button type="button" className="btn" onClick={() => setChosen(new Map())}>Clear</button></div>}
    <Wait of={list}>{d && s && (d.total ? <div className={list.isPlaceholderData ? 'load' : ''}>
      <table className="ivt"><thead><tr><th className="ck1"><input type="checkbox" aria-label="Select all on this page" checked={allHere} onChange={(e) => pick(here, e.target.checked)} /></th><th>Organization</th><th>Number</th><th className="d1">Sent</th><th>Status</th><th className="r">Amount</th><th className="acts"><span className="vh">Actions</span></th></tr></thead>
        <tbody>{d.rows.map((v) => <Row key={v.id} v={v} s={s} q={q} on={chosen.has(v.id)} pick={(on) => pick([v], on)} does={does} />)}</tbody></table>
      <Pager {...d} onPage={(page) => a.set({ page }, true)} /></div>
      : key ? <Empty title="No invoices match">Try another search or filter.<br /><button type="button" className="btn" style={{ marginTop: 14 }} onClick={clear}>Show all invoices</button></Empty>
        : <Empty title="No invoices yet">Your invoices show up here.<br /><Link className="btn p" style={{ marginTop: 14 }} to="/invoices/new">{ic.plus}New invoice</Link></Empty>)}</Wait>
    {does.dialog}
  </div>;
}

function Row({ v, s, q, on, pick, does }: { v: InvoiceRow; s: Settings; q: string; on: boolean; pick: (on: boolean) => void; does: ReturnType<typeof useActs> }) {
  const go = useNavigate(), name = v.org?.name ?? 'No organization yet', what = v.number ?? `the ${statusName[v.status].toLowerCase()} for ${name}`, to = pathOf(v);
  // A click anywhere on the row opens it. Links keep working with Ctrl, and marking text with the mouse opens nothing.
  const open = (e: React.MouseEvent) => { if ((e.target as Element).closest('a,button,input,label,.menu') || getSelection()?.toString()) return; if (e.ctrlKey || e.metaKey) window.open(to, '_blank'); else go(to); };
  return <tr className={`go ${on ? 'sel' : ''}`} onClick={open}>
    <td className="ck1"><label><input type="checkbox" aria-label={`Select ${what}`} checked={on} onChange={(e) => pick(e.target.checked)} /></label></td>
    <td className="og1"><div className="who"><OrgLogo org={v.org} /><span>{v.org ? <Hit text={name} q={q} /> : <span className="mut">{name}</span>}</span></div></td>
    <td className="no n1">{v.number ? <Link to={to}><Hit text={v.number} q={q} /></Link> : <span className="mut">Given when sent</span>}</td>
    <td className="d1">{v.issued ? nice(v.issued) : <span className="mut">Not yet</span>}</td>
    <td className="s1"><StatusLine v={v} today={s.today} next={v.nextAt && dayOf(v.nextAt, s.sending.zone)} /></td>
    <td className="r a1"><span className="amt">{money(v.total, v.currency)}</span></td>
    <td className="r acts">{v.number ? <button type="button" className="ic" aria-label={`Download the PDF of ${v.number}`} disabled={does.busy} onClick={() => does.start('pdf', [v])}>{ic.down}</button> : <Link className="ic" to={editPath(v)} aria-label={`Edit ${what}`}>{ic.edit}</Link>}
      <Menu button={ic.dots} label={`More actions for ${what}`}>{(close) => <>{can(v, 'edit') && <Link to={editPath(v)}>{ic.edit}Edit</Link>}
        {acts(v).map(([k, icon, text]) => <span key={k} style={{ display: 'contents' }}>{isRed(k) && <hr />}<button type="button" className={isRed(k) ? 'd' : ''} disabled={does.busy} onClick={() => { close(); does.start(k, [v]); }}>{ic[icon]}{text}</button></span>)}</>}</Menu></td>
  </tr>;
}
