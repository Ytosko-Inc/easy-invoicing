import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Item, Org } from '../../shared/types';
import { queries } from '../../app/api';
import { ItemPicker } from '../../app/pickers/ItemPicker';
import { NewPersonForm } from '../../app/pickers/NewPersonForm';
import NewOrganization from '../../app/screens/orgs/NewOrganization';
import Organization from '../../app/screens/orgs/Organization';

vi.mock('../../app/session', () => ({ token: async () => 't', sessionEnded: () => {} }));
const org: Org = { id: 'o1', name: 'Acme', unit: 'ACM', currency: 'USD', terms: 14, companyNo: '', address: { street: '', street2: '', city: 'Leeds', state: '', zip: '', country: 'United Kingdom' }, logo: null, nextNumber: 'INVACM2026003', nextCount: 3, peopleCount: 0, itemsCount: 0, lastPeople: { to: [], cc: [], bcc: [] } };
let sent: [string, string, unknown][];
beforeEach(() => {
  queries.clear(); sent = [];
  vi.stubGlobal('fetch', async (url: string, x: RequestInit) => {
    const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } }), body = x.body ? JSON.parse(x.body as string) : null;
    if (x.method !== 'GET') sent.push([x.method!, url, body]);
    if (url.startsWith('/api/orgs/units')) return json(url.includes('HAR') ? { HAR: 'Harbour already uses HAR. Choose another.' } : {});
    if (url === '/api/settings') return json({ today: '2026-12-29', business: { country: 'Bangladesh' } });
    if (url.includes('/items')) return json({ rows: [{ id: 't1', name: 'Oak shelf', details: ['SKU 1'], price: 1800 }], total: 1, page: 1, size: 30 });
    if (url.endsWith('/people') && x.method === 'POST') return json({ id: 'p1', ...body });
    return json({ ...org, ...body });
  });
});
const show = (path: string) => { const router = createMemoryRouter([{ path: '/organizations/new', element: <NewOrganization /> }, { path: '/organizations/:unit/:tab?', element: <Organization /> }, { path: '/overview', element: 'Overview' }], { initialEntries: [path] }); render(<QueryClientProvider client={queries}><RouterProvider router={router} /></QueryClientProvider>); return router; };
const box = (name: string) => screen.findByRole<HTMLInputElement>('textbox', { name });

test('a new organization: the unit code suggests itself and skips a code that is used', async () => {
  const router = show('/organizations/new'); await userEvent.type(await box('Organization name'), 'Harbour Goods');
  await waitFor(async () => expect((await box('Unit code')).value).toBe('HAG'));
  expect(screen.getByText('INVHAG2026001')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Create organization' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/organizations/ACM/people'.replace('ACM', 'HAG')));
  expect(sent[0]).toMatchObject(['POST', '/api/orgs', { name: 'Harbour Goods', unit: 'HAG', nextCount: 1, address: { country: 'Bangladesh' } }]);
});

test('details: save is off until something changes, sends only that, and leaving asks first', async () => {
  const router = show('/organizations/ACM/details'), city = await box('City'), save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save details' });
  expect(save.disabled).toBe(true); await userEvent.type(city, 'x'); expect(save.disabled).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: /^People/ })); expect(await screen.findByText('Leave without saving?')).toBeTruthy(); expect(router.state.location.pathname).toContain('details');
  await userEvent.click(screen.getByRole('button', { name: 'Stay here' })); await userEvent.type(city, '{backspace}'); expect(save.disabled).toBe(true);
  await userEvent.selectOptions(screen.getByLabelText('Pay within'), '30'); await userEvent.click(save); await waitFor(() => expect(sent).toEqual([['PUT', '/api/orgs/o1', { terms: 30 }]]));
});

test('the arrows in the item list change the quantity and do not pick the item', async () => {
  const step = vi.fn(), pick = vi.fn(); render(<ItemPicker orgId="o1" currency="USD" onPick={pick} onStep={step} onNew={() => {}} onInvoice={(t: Item) => (t.id === 't1' ? 2 : 0)} />);
  await userEvent.click(screen.getByRole('combobox')); expect(await screen.findByText('2 on invoice')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'One more' })); expect(step).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), 1); expect(pick).not.toHaveBeenCalled();
  await userEvent.click(screen.getByText('Oak shelf')); expect(pick).toHaveBeenCalledTimes(1);
});

test('a new person: what was typed goes in the right box', async () => {
  const done = vi.fn(); render(<NewPersonForm orgId="o1" typed="mina@example.com" onDone={done} onCancel={() => {}} />);
  expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe('mina@example.com'); await userEvent.type(screen.getByLabelText('Name'), 'Mina{enter}');
  await waitFor(() => expect(done).toHaveBeenCalledWith({ id: 'p1', name: 'Mina', email: 'mina@example.com', phone: '' }));
});
