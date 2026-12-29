import { Suspense, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatches, useNavigate } from 'react-router';
import { brand } from '../brand';
import { useSettings } from './api';
import SignIn from './screens/signin/SignIn';
import { signOut, supabase, useSession } from './session';
import { ic, type IconName } from './ui/icons';
import { Avatar, Loading, Menu, Toast } from './ui/ui';

/** Address, icon, name, and a shorter name for the phone menu. */
const nav: [string, IconName, string, string?][] = [['/overview', 'chart', 'Overview'], ['/invoices', 'doc', 'Invoices'], ['/organizations', 'org', 'Organizations', 'Clients'], ['/payment-methods', 'card', 'Payment methods', 'Payments'], ['/settings', 'cog', 'Settings']];

export default function Shell() {
  const session = useSession(), entered = useRef(false), { pathname } = useLocation(), go = useNavigate();
  if (session === 'in') entered.current = true;
  // The page under the sign-in stays as it was, so nothing typed is lost when a session ends.
  return <>
    {session === 'out' && <SignIn />}
    {session === 'offline' && <div className="none"><b className="sg">No connection</b><p className="mut">Check your internet and try again.</p><p><button type="button" className="btn" style={{ marginTop: 14 }} onClick={() => void supabase().catch(() => {})}>Try again</button></p></div>}
    {session === 'loading' && !entered.current && <Loading />}
    {entered.current && <div inert={session === 'out'}><Frame path={pathname} go={go} /></div>}
    <Toast />
  </>;
}
function Frame({ path, go }: { path: string; go: (to: string) => void }) {
  const profile = useSettings()?.profile, plain = useMatches().some((m) => (m.handle as { plain?: boolean } | undefined)?.plain);
  return <div className={`app ${plain ? 'nomk' : ''}`}>
    <a className="skip" href="#main">Skip to the page</a>
    <aside>
      <Link to="/overview" className="home" aria-label={brand.appName}><img src={brand.logo} alt="" /></Link>
      <Link to="/invoices/new" className="mk">{ic.plus}New invoice</Link>
      {nav.map(([to, icon, name, less]) => <NavLink key={to} to={to} className="nav">{ic[icon]}<span className={less ? 'big' : ''}>{name}</span>{less && <span className="small" aria-hidden="true">{less}</span>}</NavLink>)}
      <div className="own"><Menu className="me" label="Your account" button={<><Avatar name={profile?.name || profile?.email || '?'} picture={profile?.picture} /><span className="big"><b>{profile?.name || 'Your name'}</b><small>{profile?.email}</small></span><span className="small" aria-hidden="true">Account</span></>}>
        {(close) => <><button type="button" onClick={() => { close(); go('/settings/profile'); }}>{ic.user}Your profile</button><button type="button" onClick={() => { close(); go('/settings/business'); }}>{ic.cog}Settings</button><button type="button" onClick={() => { close(); void signOut(); }}>{ic.out}Log out</button></>}
      </Menu></div>
    </aside>
    <main id="main" tabIndex={-1}><Suspense fallback={<Loading />}><div className="in" key={path.split('/').slice(0, 3).join('/')}><Outlet /></div></Suspense></main>
  </div>;
}
