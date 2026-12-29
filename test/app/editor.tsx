import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { beforeEach, vi } from 'vitest';
import { queries } from '../../app/api';
import Editor from '../../app/screens/editor/Editor';
import NewInvoice from '../../app/screens/editor/NewInvoice';
import { defaultBusiness, defaultSignature, emptyContent } from '../../shared/defaults';
import { defaultTexts } from '../../shared/mail/texts';
import type { InvoiceToEdit, Line, Org } from '../../shared/types';
import { paper } from './paper';

export const line = (x: Partial<Line> = {}): Line => ({ name: 'Design', details: [''], qty: 1, price: 10_000, ...x });
export const org: Org = { id: 'o1', name: 'Acme', unit: 'ACM', currency: 'USD', terms: 14, companyNo: '', address: { street: '', street2: '', city: 'Leeds', state: '', zip: '', country: '' }, logo: null, nextNumber: 'INVACM2026003', nextCount: 3, peopleCount: 2, itemsCount: 1, lastPeople: { to: ['p1'], cc: [], bcc: [] } };
export const mina = { id: 'p1', name: 'Mina', email: 'mina@example.com', phone: '' }, method = { id: 'm1', type: 'bank', name: 'First Bank', holder: 'R', number: '1', branch: '', kind: '', swift: '', routing: '', currency: null };
const settings = { profile: { name: 'Robin', picture: null, email: 'r@example.com' }, business: { ...defaultBusiness, reply: 'r@example.com' }, signature: defaultSignature, texts: defaultTexts, sending: { zone: 'Asia/Dhaka', time: '10:00', domain: 'example.com', local: 'billing' }, keys: { server: '1234', account: null, gemini: null }, today: '2026-12-29' };
export const base = (x: Partial<InvoiceToEdit> = {}): InvoiceToEdit => ({
  id: `i${++made}`, code: 'c', number: null, status: 'draft', org, people: { to: ['p1'], cc: [], bcc: [] }, chosen: [mina], content: { ...emptyContent('Robin'), lines: [line()], methodId: 'm1' }, texts: defaultTexts, firstTexts: defaultTexts, mode: 'now', schedule: null, paidFirst: null,
  currency: 'USD', total: 10_000, received: 0, left: 0, issued: null, due: null, sentAt: null, nextAt: null, paused: false, paidOn: null, cancelledOn: null, refundedOn: null, overdueShown: false, noEmail: false, bounced: null, payments: [], paper: paper({ link: 'https://x/i/c' }), updatedAt: '2026-12-29T10:00:00.000Z', runs: 0, lastRun: null, ...x });
let made = 0;
type Answer = () => Response | Promise<Response>;
/** The fake server: the invoice it has, what it was sent, and what it answers. */
export const it = { v: null as unknown as InvoiceToEdit, puts: [] as Record<string, unknown>[], sends: [] as unknown[], put: (() => Response.json({})) as Answer, send: (() => Response.json({})) as Answer };
export const at = (n: number) => `2026-12-29T10:00:${String(n).padStart(2, '0')}.000Z`, no = (status: number, error: string) => Response.json({ error }, { status });
beforeEach(() => {
  queries.clear(); localStorage.clear(); sessionStorage.clear(); it.puts = []; it.sends = []; it.v = base();
  it.put = () => Response.json({ updatedAt: at(it.puts.length), nextAt: null }); it.send = () => Response.json({ ...it.v, status: 'unpaid', number: 'INVACM2026003' });
  vi.stubGlobal('matchMedia', () => ({ matches: false })); vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('fetch', async (url: string, x: RequestInit) => {
    const body = x.body ? JSON.parse(x.body as string) : null;
    if (x.method === 'PUT') { it.puts.push(body); return it.put(); }
    if (url.endsWith('/send')) { it.sends.push(body); return it.send(); }
    if (url === '/api/invoices' && x.method === 'POST') { it.puts.push(body); return Response.json(it.v); }
    if (url.startsWith('/api/invoices/')) return Response.json(it.v);
    if (url === '/api/settings') return Response.json(settings); if (url === '/api/methods') return Response.json([method]);
    if (url.includes('last-people')) return Response.json([mina]);
    if (url.startsWith('/api/orgs?')) return Response.json({ rows: [{ ...org, city: 'Leeds', country: '', invoices: 1 }], total: 1, page: 1, size: 7, recent: 1 });
    return Response.json({ rows: [], total: 0, page: 1, size: 30 });
  });
});
export const show = (path: string) => { const router = createMemoryRouter([{ path: '/invoices/new', element: <NewInvoice /> }, { path: '/invoices/:id/edit/:tab?', element: <Editor /> }, { path: '/invoices/:id', element: 'The invoice page' }, { path: '/invoices', element: 'The list' }], { initialEntries: [path] }); render(<QueryClientProvider client={queries}><RouterProvider router={router} /></QueryClientProvider>); return router; };
export const price = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Price' }), main = (name: string) => screen.getAllByRole<HTMLButtonElement>('button', { name })[0]!;
export const kept = () => localStorage.getItem(`invoice:${it.v.id}`);

