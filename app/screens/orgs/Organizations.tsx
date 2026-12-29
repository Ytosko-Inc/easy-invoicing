import { useRef } from 'react';
import { Link } from 'react-router';
import { money } from '../../../shared/money';
import type { OrgRow, Page } from '../../../shared/types';
import { qs, useGet } from '../../api';
import { useTitle } from '../../title';
import { ic } from '../../ui/icons';
import { Empty, Hit, OrgLogo, Pager, SearchBox, Wait, useAddress } from '../../ui/ui';
import './orgs.css';

const Card = ({ o, q }: { o: OrgRow; q: string }) => <Link className="oc" to={`/organizations/${o.unit}/details`}>
  <span className="bn"><span className="unit"><Hit text={o.unit} q={q} /></span>{o.logo ? <img className="lw" src={o.logo} alt="" /> : <OrgLogo org={o} size={64} />}</span>
  <span className="tx"><b><Hit text={o.name} q={q} /></b><b className="r">{o.invoices ? money(o.paid, o.currency, 0) : ''}</b>
    <span className="mut">{[o.city, o.country].filter(Boolean).join(', ')}</span><span className={`mut r ${o.unpaid ? 'bad' : ''}`}>{o.unpaid ? `${money(o.unpaid, o.currency, 0)} not paid` : o.invoices ? 'All paid' : 'No invoices yet'}</span></span>
</Link>;

export default function Organizations() {
  useTitle('Organizations');
  const a = useAddress(), q = a.get('search'), sort = a.get('sort'), list = useGet<Page<OrgRow>>(`/orgs${qs({ q, sort, page: a.page, size: 9 })}`), d = list.data, all = useRef('');
  if (d && !q && !list.isPlaceholderData) all.current = `${d.total.toLocaleString('en-US')} `;
  return <div className="pad">
    <div className="top"><h1>Organizations</h1><Link className="btn p" to="/organizations/new">{ic.plus}Add organization</Link></div>
    <div className="find two2"><SearchBox placeholder={`Search ${all.current}organizations by name or unit code`} />
      <select className="btn" aria-label="Sort by" value={sort || 'recent'} onChange={(e) => a.set({ sort: e.target.value === 'recent' ? '' : e.target.value, page: 1 })}><option value="recent">Used recently</option><option value="name">Name, A to Z</option><option value="owes">Owes the most</option></select></div>
    {sort === 'owes' && <p className="mut" style={{ margin: '-12px 0 18px' }}>Compared in dollars. <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">Rates By Exchange Rate API</a></p>}
    <Wait of={list}>{d && (d.total
      ? <div className={list.isPlaceholderData ? 'load' : ''}><div className="og">{d.rows.map((o) => <Card key={o.id} o={o} q={q} />)}</div><Pager {...d} onPage={(page) => a.set({ page }, true)} /></div>
      : q ? <Empty title={`No organizations match "${q}"`}>Check the spelling, or search by another word.</Empty> : <Empty title="No organizations yet">Add the clients you send invoices to.</Empty>)}</Wait>
  </div>;
}
