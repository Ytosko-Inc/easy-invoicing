import type { ReactNode } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { banks, foreign, popular, wallets } from '../../../shared/banks';
import type { Settings } from '../../../shared/types';
import { useGet } from '../../api';
import { useTitle } from '../../title';
import { art } from '../../ui/art';
import { ic } from '../../ui/icons';
import { Hit, MethodLogo, SearchBox, Wait, slug, useAddress } from '../../ui/ui';
import { Form, empty } from './Form';

const base = '/payment-methods/add', kinds = [['bank', 'Bank account', 'Local transfer or SWIFT', art.bank], ['wallet', 'Mobile wallet', `${wallets.slice(0, -1).join(', ')} or ${wallets.at(-1)}`, art.phone], ['cash', 'Cash', 'Paid by hand', art.cash]] as const;
const Page = ({ title, back, right, children }: { title: string; back: string; right?: ReactNode; children: ReactNode }) => <div className="pad"><div className="top"><div className="row"><Link className="ic" to={back} aria-label="Back">{ic.back}</Link><h1>{title}</h1></div>{right}</div>{children}</div>;

export default function AddMethod() {
  const { type, name } = useParams(), go = useNavigate(), a = useAddress(), settings = useGet<Settings>('/settings'); useTitle('Add a payment method');
  if (!type) return <Page title="How will they pay you?" back="/payment-methods"><div className="ty">{kinds.map(([k, t, hint, picture]) => <Link key={k} to={`${base}/${k}`}>{picture}<b>{t}</b><span className="mut">{hint}</span></Link>)}</div></Page>;
  const done = () => go('/payment-methods');
  if (type === 'cash') return <Page title="Which currency?" back={base}><Form start={{ ...empty, type, name: 'Cash', currency: 'BDT' }} onDone={done} /></Page>;
  if (type !== 'bank' && type !== 'wallet') return <Navigate to={base} replace />;
  if (!name) return type === 'bank' ? <Banks /> : <Page title="Which wallet?" back={base}><Grid type="wallet" names={wallets} size={104} other="Another wallet" /></Page>;
  const own = name === 'another', found = (type === 'bank' ? banks : wallets).find((n) => slug(n) === name), s = settings.data;
  if (!own && !found) return <Navigate to={`${base}/${type}`} replace />;
  return <Page title={found ?? (type === 'bank' ? 'Another bank' : 'Another wallet')} back={`${base}/${type}`}><Wait of={settings}>{s && <Form key={name} named={!own} start={{ ...empty, type, name: found ?? a.get('name'), holder: s.business.name || s.profile.name, kind: type === 'wallet' ? 'Personal' : '' }} onDone={done} />}</Wait></Page>;
}

function Banks() {
  const q = useAddress().get('search'), words = q.toLowerCase().split(/\s+/).filter(Boolean), found = banks.filter((n) => words.every((w) => n.toLowerCase().includes(w))), own = `${base}/bank/another`;
  const part = (title: string, names: string[], other?: string) => <section><h2>{title}</h2><Grid type="bank" names={names} q={q} other={other} /></section>;
  return <Page title="Which bank?" back={base} right={<div className="row"><SearchBox name="banks" placeholder={`Search ${banks.length} banks`} /><Link className="btn" to={own}>Another bank</Link></div>}>
    {!q ? <>{part('Popular', popular)}{part('All Bangladeshi banks', banks.filter((n) => !popular.includes(n) && !foreign.includes(n)))}{part('Foreign banks with branches in Bangladesh', foreign, 'Another bank')}</>
      : found.length ? part(`${found.length} found`, found, 'Another bank') : <div className="none"><b className="sg">No bank matches "{q}"</b><p style={{ marginTop: 14 }}><Link className="btn" to={`${own}?name=${encodeURIComponent(q)}`}>{ic.plus}Add "{q}" by hand</Link></p></div>}
  </Page>;
}
const Grid = ({ type, names, size = 64, q = '', other }: { type: 'bank' | 'wallet'; names: string[]; size?: number; q?: string; other?: string }) => <div className={`bk ${type === 'wallet' ? 'w' : ''}`}>{names.map((n) => <Link key={n} to={`${base}/${type}/${slug(n)}`}><MethodLogo method={{ name: n, type }} size={size} /><span><Hit text={n} q={q} /></span></Link>)}{other && <Link to={`${base}/${type}/another`}><span className="own1">{ic.plus}</span>{other}</Link>}</div>;
