import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import type { Org } from '../../../shared/types';
import { api, queries, refresh, useGet } from '../../api';
import { useTitle } from '../../title';
import { ic } from '../../ui/icons';
import { Dialog, OrgLogo, Seg, Wait, choosePicture, toast, useBusy } from '../../ui/ui';
import DetailsForm from './DetailsForm';
import { Items, People } from './SavedList';

type Tab = 'details' | 'people' | 'items';
const count = (n: number) => n.toLocaleString('en-US');

export default function Organization() {
  const { unit = '', tab } = useParams(), org = useGet<Org>(`/orgs/${unit}`), o = org.data, go = useNavigate();
  useTitle(o?.name ?? 'Organization');
  if (tab !== 'details' && tab !== 'people' && tab !== 'items') return <Navigate to={`/organizations/${unit}/details`} replace />;
  const tabs = o && <Seg<Tab> label="Parts of this organization" value={tab} onChange={(t) => go(`/organizations/${o.unit}/${t}`)} options={[['details', 'Details'], ['people', `People ${count(o.peopleCount)}`], ['items', `Saved items ${count(o.itemsCount)}`]]} />;
  return <div className="pad">
    <div className="top"><div className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}><Link className="ic" to="/organizations" aria-label="Back to organizations" style={{ flex: 'none' }}>{ic.back}</Link>{o && <OrgLogo org={o} />}<h1 style={{ overflowWrap: 'anywhere' }}>{o?.name ?? 'Organization'}</h1></div>
      {o && <Link className="btn" to={`/invoices/new?org=${o.id}`}>New invoice</Link>}</div>
    <Wait of={org}>{o && (tab === 'people' ? <People org={o} tabs={tabs} /> : tab === 'items' ? <Items org={o} tabs={tabs} /> : <><div className="hd2 tabs">{tabs}</div><Details o={o} path={`/orgs/${unit}`} /></>)}</Wait>
  </div>;
}

function Details({ o, path }: { o: Org; path: string }) {
  const go = useNavigate(), [act, busy] = useBusy(), [asking, setAsking] = useState(false);
  const keep = (x: Org) => { queries.setQueryData([path], x); void refresh('/orgs', '/invoices'); };
  const logo = (make: () => Promise<Org | null>, text: string) => act(async () => { const x = await make(); if (x) { keep(x); toast(text); } });
  const remove = () => act(async () => { await api(`/orgs/${o.id}`, { method: 'DELETE' }); setAsking(false); go('/organizations', { replace: true, state: { saved: true } }); void refresh('/orgs?', '/orgs/units', '/people', '/invoices'); toast(`${o.name} deleted`); });
  return <>
    <DetailsForm org={o} year={o.nextNumber.slice(-String(o.nextCount).padStart(3, '0').length - 4).slice(0, 4)} start={{ name: o.name, unit: o.unit, currency: o.currency, terms: o.terms, companyNo: o.companyNo, address: o.address, nextCount: String(o.nextCount) }}
      logo={<>{o.logo && <img className="lw" src={o.logo} alt={`Logo of ${o.name}`} />}<button type="button" className="btn" disabled={busy} onClick={() => logo(async () => { const file = await choosePicture(); return file && api<Org>(`/orgs/${o.id}/logo`, { method: 'PUT', file }); }, 'Logo saved')}>{o.logo ? 'Change' : <>{ic.plus}Upload logo</>}</button>{o.logo && <button type="button" className="btn" disabled={busy} onClick={() => logo(() => api<Org>(`/orgs/${o.id}/logo`, { method: 'DELETE' }), 'Logo removed. Invoices that were sent keep it.')}>Remove</button>}</>}
      extra={<button type="button" className="btn d" onClick={() => setAsking(true)}>Delete organization</button>}
      onSave={async (e) => { const x = await api<Org>(`/orgs/${o.id}`, { method: 'PUT', json: e }); keep(x); if (x.unit !== o.unit) { queries.setQueryData([`/orgs/${x.unit}`], x); go(`/organizations/${x.unit}/details`, { replace: true, state: { saved: true } }); } toast('Saved'); }} />
    {asking && <Dialog title={`Delete ${o.name}?`} onClose={() => setAsking(false)}><p style={{ maxWidth: 460, marginBottom: 20 }}>Its people and saved items are deleted too, and this can not be undone. Draft invoices stay, without an organization.</p>
      <div className="row"><button type="button" className="btn d" disabled={busy} onClick={remove}>{busy ? 'Deleting...' : 'Delete organization'}</button><button type="button" className="btn" onClick={() => setAsking(false)}>Keep it</button></div></Dialog>}
  </>;
}
