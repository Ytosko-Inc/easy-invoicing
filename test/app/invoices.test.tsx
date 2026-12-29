import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import { queries } from '../../app/api';
import InvoicePage from '../../app/screens/invoices/InvoicePage';
import Invoices from '../../app/screens/invoices/Invoices';
import { defaultBusiness, defaultProfile, defaultSending, defaultSignature, emptyContent } from '../../shared/defaults';
import { monthName, todayIn } from '../../shared/dates';
import { defaultTexts } from '../../shared/mail/texts';
import type { Invoice, InvoiceRow, Status } from '../../shared/types';
import { paper } from './paper';

vi.mock('../../app/session', () => ({ token: async () => 't', sessionEnded: () => {} }));
const settings = { today: '2026-12-29', profile: { ...defaultProfile, name: 'Robin Sample' }, business: defaultBusiness, signature: defaultSignature, texts: defaultTexts, sending: { ...defaultSending, domain: 'example.com' }, keys: { server: '1234', account: null, gemini: null } };
const base: Invoice = {
  id: 'i1', code: 'abc', number: 'INVEXS2026008', status: 'unpaid', org: null, people: { to: ['p1'], cc: [], bcc: [] }, chosen: [{ id: 'p1', name: 'Alex Morgan', email: 'alex@example.com', phone: '' }], content: { ...emptyContent('Robin Sample'), methodId: 'm1' }, texts: defaultTexts, mode: 'now', schedule: null, paidFirst: null,
  currency: 'GBP', total: 120000, received: 0, left: 120000, issued: '2026-12-29', due: '2027-01-12', sentAt: null, nextAt: null, paused: false, paidOn: null, cancelledOn: null, refundedOn: null, overdueShown: false, noEmail: false, bounced: null, payments: [], paper: paper(),
};
let v: Invoice, rows: InvoiceRow[], sent: { url: string; body: Record<string, unknown> }[], answer: object, fail: boolean;
beforeEach(() => {
  queries.clear(); v = base; rows = []; sent = []; answer = { done: 1, skipped: 0 }; fail = false;
  vi.stubGlobal('fetch', async (url: string, x: RequestInit) => {
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (x.method === 'POST') { sent.push({ url, body: JSON.parse(x.body as string) }); if (fail) { fail = false; throw new Error('gone'); } return json(answer); }
    if (url === '/api/settings') return json(settings); if (url === '/api/methods') return json([{ id: 'm1', type: 'bank', name: 'Example Bank', number: '0000 1111' }]); if (url.includes('/events')) return json({ rows: [], total: 0, page: 1, size: 7, reminded: null });
    if (url === '/api/alerts') return json({ error: 'This was not found' }, 404); if (url.startsWith('/api/invoices/ids')) return json({ rows: [...rows, { ...rows[0], id: 'far', number: 'FAR' }], total: rows.length + 1 });
    if (url.startsWith('/api/invoices?') || url === '/api/invoices') return json({ rows, total: rows.length + 1, page: 1, size: 10, counts: Object.fromEntries((['draft', 'scheduled', 'recurring', 'unpaid', 'part', 'overdue', 'paid', 'cancelled', 'refunded'] as Status[]).map((s) => [s, s === 'unpaid' ? rows.length + 1 : 0])) });
    return json(v);
  });
});
const show = (path: string) => { const router = createMemoryRouter([{ path: '/invoices', element: <Invoices /> }, { path: '/invoices/:id', element: <InvoicePage /> }, { path: '/invoices/:id/edit/:tab?', element: 'Editor' }], { initialEntries: [path] }); render(<QueryClientProvider client={queries}><RouterProvider router={router} /></QueryClientProvider>); return router; };
const open = async (name = 'Mark as paid') => { show('/invoices/INVEXS2026008'); await userEvent.click(await screen.findByRole('button', { name })); };
const amount = () => screen.findByRole<HTMLInputElement>('textbox', { name: 'Amount received, in GBP' }), subject = () => screen.getByRole('textbox', { name: 'Subject' }).textContent!.replace(/\u200b/g, '');
const type = async (t: string) => { const box = await amount(); await userEvent.clear(box); await userEvent.type(box, t); };
const press = (name: string) => userEvent.click(screen.getAllByRole('button', { name }).at(-1)!), off = (name: string) => (screen.getAllByRole('button', { name }).at(-1) as HTMLButtonElement).disabled;

test('paid: the email follows the amount by itself, and the email shows the invoice after the payment', async () => {
  await open(); expect((await amount()).value).toBe('1200'); expect(subject()).toContain('Payment received'); expect(screen.queryByText(/bank fees/)).toBeNull();
  await type('400'); expect(subject()).toContain('Part payment'); expect(screen.getByText('The missing £800.00 is bank fees, count it as fully paid')).toBeTruthy();
  await press('Save part payment'); await waitFor(() => expect(sent).toHaveLength(1)); expect(sent[0]!.body).toMatchObject({ action: 'paid', ids: ['i1'], amount: 40000, full: false, received: 0, date: '2026-12-29', methodId: 'm1', mail: { subject: defaultTexts.part.subject } });
});
test('paid: the missing part as bank fees makes it a paid email again; more than the total is fine', async () => {
  await open(); await type('1190'); await userEvent.click(screen.getByLabelText(/bank fees/)); expect(subject()).toContain('Payment received'); await press('Mark as paid'); await waitFor(() => expect(sent[0]!.body).toMatchObject({ amount: 119000, full: true, mail: { subject: defaultTexts.paid.subject } }));
});
test('paid: a text the owner changed stays when the amount changes', async () => {
  await open(); await amount(); const box = screen.getByRole('textbox', { name: 'Subject' }); box.append(' Thanks a lot'); fireEvent.input(box); await type('400'); expect(subject()).toContain('Thanks a lot');
  await userEvent.click(screen.getByRole('button', { name: 'Undo my changes' })); expect(subject()).toContain('Part payment');
});
test('paid: a wrong amount or date can not be saved, and the reason is shown', async () => {
  await open(); await type('abc'); expect(off('Mark as paid')).toBe(true); expect(screen.getByText(/Write the amount you received/)).toBeTruthy(); await type('5000'); expect(screen.getByText(/£3,800.00 more than/)).toBeTruthy(); expect(off('Mark as paid')).toBe(false);
  fireEvent.change(screen.getByLabelText('Date paid'), { target: { value: '2027-01-01' } }); expect(off('Mark as paid')).toBe(true); expect(sent).toEqual([]);
});
test('no email by default when the invoice was finished without email, or when the address does not work', async () => {
  v = { ...base, noEmail: true }; await open(); await amount(); expect(screen.getByLabelText<HTMLInputElement>('Email the client').checked).toBe(false); expect(screen.queryByRole('textbox', { name: 'Subject' })).toBeNull(); await press('Mark as paid'); await waitFor(() => expect(sent[0]!.body.mail).toBeNull());
});
test('when the connection is lost, trying again is the same click', async () => {
  await open(); await amount(); fail = true; await press('Mark as paid'); await waitFor(() => expect(off('Mark as paid')).toBe(false)); await press('Mark as paid'); await waitFor(() => expect(sent).toHaveLength(2)); expect(sent[0]!.body.id).toBe(sent[1]!.body.id);
});
test('a refund starts with what was paid too much, and undo says what it takes back', async () => {
  v = { ...base, status: 'paid', received: 150000, left: 0, paidOn: '2026-12-29', payments: [{ id: 'x', date: '2026-12-28', amount: 150000, fee: 0, methodId: 'm1' }] }; await open('Record a refund'); expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Amount given back, in GBP' })).value).toBe('300');
  await userEvent.click(screen.getByRole('button', { name: 'Close' })); await userEvent.click(screen.getAllByRole('button', { name: 'Undo payment' })[0]!); expect(await screen.findByText(/The payment of £1,500.00 from 28 Dec 2026/)).toBeTruthy();
});
test('a draft opens the editor', async () => { v = { ...base, number: null, status: 'draft' }; const r = show('/invoices/i1'); await waitFor(() => expect(r.state.location.pathname).toBe('/invoices/i1/edit')); });

test('the list: choose a page, then all of them, and only what fits can be pressed', async () => {
  const row = (id: string, x: Partial<InvoiceRow> = {}) => ({ ...base, id, number: id.toUpperCase(), org: { id: 'o', name: 'Acme', unit: 'ACM', logo: null }, ...x }) as InvoiceRow; rows = [row('a'), row('b', { received: 5, status: 'part' })]; answer = { done: 3, skipped: 0 };
  const router = show('/invoices'); await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all on this page' })); expect(screen.getByText('2 selected')).toBeTruthy(); await userEvent.click(screen.getByRole('button', { name: 'Select all 3' })); expect(await screen.findByText('3 selected')).toBeTruthy();
  await press('Remind'); await userEvent.click(await screen.findByRole('button', { name: 'Send reminders' })); await waitFor(() => expect(sent[0]!.body).toMatchObject({ action: 'remind', ids: ['a', 'b', 'far'] })); await waitFor(() => expect(screen.queryByText('3 selected')).toBeNull());
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select B' })); expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true); await userEvent.click(screen.getByRole('button', { name: /^Unpaid/ })); expect(router.state.location.search).toBe('?status=unpaid'); await waitFor(() => expect(screen.queryByText('1 selected')).toBeNull());
});
test('recurring: one can go out now, in place of the next one or before it, and the question says what follows', async () => {
  const plan = { status: 'recurring' as const, number: null, issued: null, due: null, nextAt: '2099-03-01T11:59:00Z' }; v = { ...base, ...plan, mode: 'rec', runs: 1, lastRun: '2020-01-01', schedule: { date: '2099-01-01', time: '11:59', zone: 'Europe/London', rule: { kind: 'month', day: 1 }, stop: { kind: 'count', count: 3 } }, texts: { ...defaultTexts, sent: { ...defaultTexts.sent, subject: 'Invoice for {{month}}' } } } as Invoice;
  rows = [{ ...base, ...plan, org: { id: 'o', name: 'Acme', unit: 'ACM', logo: null } } as unknown as InvoiceRow]; show('/invoices'); await userEvent.click((await screen.findAllByRole('button', { name: /More/ }))[0]!); await userEvent.click(await screen.findByRole('button', { name: 'Send one now' }));
  expect(await screen.findByText(/Nothing goes out on 1 Mar 2099. The next one goes out on 1 Apr 2099./)).toBeTruthy(); expect(screen.getByText(/The next one goes out on 1 Mar 2099, as planned./)).toBeTruthy(); expect(screen.getByRole('button', { name: `Send ${monthName(todayIn('Europe/London'))}'s invoice now` })).toBeTruthy(); expect(screen.queryByText(/not March/) !== null).toBe(new Date().getMonth() !== 2);
  await press("Send March's invoice early"); await waitFor(() => expect(sent).toHaveLength(1)); expect(sent[0]!.body).toMatchObject({ action: 'early', ids: ['i1'], day: '2099-03-01', extra: false });
});
test('recurring: when this month went out already, the next one early comes first and one more is called extra', async () => {
  const day = todayIn('UTC'), plan = { status: 'recurring' as const, number: null, issued: null, due: null, nextAt: '2099-03-01T11:59:00Z' }; v = { ...base, ...plan, mode: 'rec', runs: 1, lastRun: day, schedule: { date: '2020-01-01', time: '11:59', zone: 'UTC', rule: { kind: 'month', day: 1 }, stop: { kind: 'never' } } } as unknown as Invoice;
  rows = [{ ...base, ...plan, org: { id: 'o', name: 'Acme', unit: 'ACM', logo: null } } as unknown as InvoiceRow]; show('/invoices'); await userEvent.click((await screen.findAllByRole('button', { name: /More/ }))[0]!); await userEvent.click(await screen.findByRole('button', { name: 'Send one now' }));
  await screen.findByText(/as planned/); expect([...document.querySelectorAll('dialog .go')].map((b) => b.textContent)).toEqual(["Send March's invoice early", 'Send an extra invoice now']);
  await press('Send an extra invoice now'); await waitFor(() => expect(sent[0]!.body).toMatchObject({ action: 'early', day: '2099-03-01', extra: true }));
});
