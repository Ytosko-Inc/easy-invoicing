import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { dayOf, moment, nice } from '../../../shared/dates';
import { money } from '../../../shared/money';
import type { Invoice, InvoiceEvent, Method, Page, Settings } from '../../../shared/types';
import { refresh, useGet, useSettings } from '../../api';
import { InvoiceView } from '../../invoice/InvoiceView';
import { useTitle } from '../../title';
import { ic } from '../../ui/icons';
import { OrgLogo, Pager, StatusLine, Wait, toast, useAddress, useBusy } from '../../ui/ui';
import { Alerts } from './Alerts';
import { acts, copyLink, editPath, isRed } from './act';
import './invoices.css';
import { useActs } from './useActs';

export default function InvoicePage() {
  const { id = '' } = useParams(), get = useGet<Invoice>(`/invoices/${id}`), s = useSettings(), v = get.isPlaceholderData ? undefined : get.data; useTitle(v?.number ?? 'Invoice');
  // The address uses the number. A draft or a waiting invoice opens where it can be changed.
  if (v && (!v.number || ['draft', 'scheduled', 'recurring'].includes(v.status))) return <Navigate to={editPath(v)} replace />;
  if (v?.number && v.number !== id) return <Navigate to={`/invoices/${v.number}`} replace />;
  return <><div className="eh ivh"><div className="row"><Link className="ic" to="/invoices" aria-label="Back to invoices">{ic.back}</Link><h1>{v?.number ?? id}</h1></div>{v?.org && <Link className="who" to={`/organizations/${v.org.unit}/details`}><OrgLogo org={v.org} size={34} /><span>{v.org.name}</span></Link>}</div>
    <Wait of={{ ...get, isPending: get.isPending || get.isPlaceholderData || !s }}>{v && s && <Sheet key={v.id} v={v} s={s} />}</Wait></>;
}

function Sheet({ v, s }: { v: Invoice; s: Settings }) {
  const does = useActs(), [pages, setPages] = useState(1), [run] = useBusy(), list = acts(v), [main, ...rest] = list[0]?.[0] === 'paid' ? list : [null, ...list], m = (n: number) => money(n, v.currency);
  return <div className="iv2">
    <div className="desk"><div className={`stick ${pages > 1 ? 'many' : ''}`}><InvoiceView paper={v.paper} onPages={setPages} /></div></div>
    <div className="ivs">
      <div className={`sum ${m(v.total).length > 14 ? 'long' : ''}`}>{m(v.total)}</div>
      <StatusLine v={v} today={s.today} next={v.nextAt && dayOf(v.nextAt, s.sending.zone)} />
      {v.bounced && <div className="need"><b>The email did not arrive.</b><br />{v.bounced} did not accept it.{list.some(([a]) => a === 'again') && <> Correct the address and send it again.<br /><button type="button" className="btn" onClick={() => does.start('again', [v])}>Correct the address</button></>}</div>}
      <Alerts invoice={v} />
      {v.left > 0 && v.received > 0 && <div className="got"><div className="half"><i style={{ width: `${(v.received / v.total) * 100}%` }} /></div><p className="mut">{m(v.received)} received, {m(v.left)} left</p></div>}
      {main && <button type="button" className="btn p w" onClick={() => does.start('paid', [v])}>{ic.check}Mark as paid</button>}
      <div className="act">{rest.map((x) => x && <button type="button" key={x[0]} className={isRed(x[0]) ? 'd' : ''} disabled={does.busy} onClick={() => does.start(x[0], [v])}>{ic[x[1]]}{x[2]}</button>)}</div>
      <p className="copy"><span className="mut">{v.noEmail ? 'Finished without email. Share the page yourself:' : 'Your client can open it with this link:'}</span> <button type="button" className="lnk" onClick={() => void run(async () => { await copyLink(v.paper.link); toast('Link copied'); })}>Copy link</button></p>
      {v.payments.length > 0 && <Payments v={v} />}
      <History v={v} zone={s.sending.zone} />
    </div>
    {does.dialog}
  </div>;
}

function Payments({ v }: { v: Invoice }) {
  const methods = useGet<Method[]>('/methods').data, m = (n: number) => money(n, v.currency), name = (id: string | null) => methods?.find((x) => x.id === id)?.name ?? (id && id === v.paper.method?.id ? v.paper.method.name : '');
  return <section><h2>Payments</h2><ul className="pay">{v.payments.map((p) => <li key={p.id}><span>{nice(p.date)}<small>{[p.amount < 0 ? 'Refund' : name(p.methodId), p.fee > 0 && `${m(p.fee)} bank fees`].filter(Boolean).join(', ')}</small></span><b className={p.amount < 0 ? 'back' : ''}>{m(p.amount)}</b></li>)}</ul>
    {v.payments.length > 1 && <p className="all"><span>Received in all</span><b>{m(v.received)}</b></p>}</section>;
}

function History({ v, zone }: { v: Invoice; zone: string }) {
  const a = useAddress(), page = Math.max(1, parseInt(a.get('history')) || 1), get = useGet<Page<InvoiceEvent>>(`/invoices/${v.id}/events${page > 1 ? `?page=${page}` : ''}`), d = get.data;
  // Emails go out a little after the click. For a minute the page looks by itself, so the owner sees that it went.
  useEffect(() => { let n = 0; const t = setInterval(() => { if (++n > 12) clearInterval(t); else if (!document.hidden) void refresh(`/invoices/${v.id}/events`, '/alerts'); }, 5000); return () => clearInterval(t); }, [v]);
  return <section><h2>History</h2><Wait of={get}>{d && <div className={get.isPlaceholderData ? 'load' : ''}>{d.rows.length ? <ul className="tl">{d.rows.map((e) => <li key={e.id}><span>{e.text}</span><span className="mut">{moment(e.at, zone)}</span></li>)}</ul> : <p className="mut">Nothing yet.</p>}
    <Pager {...d} onPage={(p) => a.set({ history: p === 1 ? '' : p }, true)} /></div>}</Wait></section>;
}
