import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { Link, Navigate, RouterProvider, createBrowserRouter, useRouteError } from 'react-router';
import { queries } from './api';
import Shell from './Shell';
import { supabase } from './session';
import './styles/base.css';
import { Loading } from './ui/ui';

const page = (load: () => Promise<{ default: ComponentType }>) => async () => ({ Component: (await load()).default });
const Missing = () => <div className="none"><b className="sg">This page was not found</b><p><Link className="btn" style={{ marginTop: 14 }} to="/overview">Go to Overview</Link></p></div>;
/** After an update an old tab can ask for a file that is gone; loading again once fixes it. */
function Broken() {
  const e = useRouteError();
  if (/dynamically imported|Failed to fetch|Importing a module/i.test(String(e)) && !sessionStorage.getItem('reloaded')) { sessionStorage.setItem('reloaded', '1'); location.reload(); return null; }
  console.error(e); return <div className="none"><b className="sg">Something went wrong on this page</b><p><button type="button" className="btn" style={{ marginTop: 14 }} onClick={() => location.reload()}>Load it again</button></p></div>;
}
// `plain` hides the New invoice button on phones, where the page has its own main button.
const plain = { plain: true };
const router = createBrowserRouter([
  { path: '/i/:code', lazy: page(() => import('./screens/client/ClientPage')), errorElement: <Broken />, hydrateFallbackElement: <Loading /> },
  { path: '/print/:code', lazy: page(() => import('./screens/client/PrintPage')), errorElement: <Broken />, hydrateFallbackElement: <i /> },
  { element: <Shell />, errorElement: <Broken />, hydrateFallbackElement: <Loading />, children: [{ errorElement: <Broken />, children: [
    { path: '/overview', lazy: page(() => import('./screens/overview/Overview')) },
    { path: '/invoices', lazy: page(() => import('./screens/invoices/Invoices')) },
    { path: '/invoices/new', lazy: page(() => import('./screens/editor/NewInvoice')), handle: plain },
    { path: '/invoices/:id', lazy: page(() => import('./screens/invoices/InvoicePage')), handle: plain },
    { path: '/invoices/:id/client-page', lazy: page(() => import('./screens/invoices/ClientView')), handle: plain },
    { path: '/invoices/:id/edit/:tab?', lazy: page(() => import('./screens/editor/Editor')), handle: plain },
    { path: '/organizations', lazy: page(() => import('./screens/orgs/Organizations')) },
    { path: '/organizations/new', lazy: page(() => import('./screens/orgs/NewOrganization')), handle: plain },
    { path: '/organizations/:unit/:tab?', lazy: page(() => import('./screens/orgs/Organization')), handle: plain },
    { path: '/payment-methods', lazy: page(() => import('./screens/methods/Methods')) },
    { path: '/payment-methods/add/:type?/:name?', lazy: page(() => import('./screens/methods/AddMethod')), handle: plain },
    { path: '/payment-methods/:id', lazy: page(() => import('./screens/methods/EditMethod')), handle: plain },
    { path: '/settings', element: <Navigate to="/settings/business" replace /> },
    { path: '/settings/:tab/:kind?', lazy: page(() => import('./screens/settings/Settings')), handle: plain },
    { path: '*', element: <Missing /> },
  ] }] },
]);
if (!/^\/(i|print)\//.test(location.pathname)) void supabase().catch(console.error);
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('reloaded'), 5000));
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queries}><RouterProvider router={router} /></QueryClientProvider></StrictMode>);
