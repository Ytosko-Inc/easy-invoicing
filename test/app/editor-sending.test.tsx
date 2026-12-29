import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { queries } from '../../app/api';
import { defaultBusiness, emptyContent } from '../../shared/defaults';
import { defaultTexts } from '../../shared/mail/texts';
import type { Line } from '../../shared/types';
import { at, base, it, line, main, no, org, price, show } from './editor';

vi.mock('../../app/session', () => ({ token: async () => 't', sessionEnded: () => {}, config: {} }));

test('what is missing is said, and leads to the right step', async () => {
  it.v = base({ content: { ...emptyContent('Robin'), methodId: 'gone', lines: [line({ price: 0 })] }, people: { to: [], cc: [], bcc: [] }, texts: { ...defaultTexts, sent: { ...defaultTexts.sent, subject: '' } } });
  const router = show(`/invoices/${it.v.id}/edit`); await waitFor(() => expect(router.state.location.pathname).toContain('/edit/client')); await screen.findByText('Who gets it?'); expect(main('Send now').disabled).toBe(true); expect(main('Send now').title).toBe('Add someone to To');
  await userEvent.click(await screen.findByRole('button', { name: 'Use the same people' })); await userEvent.click(screen.getByRole('button', { name: 'The total is zero' })); expect(router.state.location.pathname).toContain('/edit/items'); expect(screen.getByText(/this one is free/)).toBeTruthy();
  await userEvent.type(await price(), '9'); await userEvent.click(screen.getByRole('button', { name: /needs a subject/ })); expect(router.state.location.pathname).toContain('/edit/mail');
});

test('sending: one question, one call, however often it is pressed', async () => {
  let done!: (r: Response) => void; it.send = () => new Promise((r) => { done = r; }); const router = show(`/invoices/${it.v.id}/edit/items`); const p = await price(); await userEvent.clear(p); await userEvent.type(p, '50');
  await userEvent.click(main('Send now')); expect(screen.getByText(/\$50.00, goes out now/)).toBeTruthy(); expect(screen.getByText(/Mina \(mina@example.com\)/)).toBeTruthy(); expect(it.sends).toHaveLength(0);
  const yes = screen.getByRole('dialog').querySelector<HTMLButtonElement>('.btn.w')!; fireEvent.click(yes); fireEvent.click(yes); await waitFor(() => expect(it.sends).toHaveLength(1)); fireEvent.click(yes); fireEvent.keyDown(yes, { key: 'Enter', repeat: true });
  expect((it.puts[0]!.content as { lines: Line[] }).lines[0]!.price).toBe(5_000); // saved first
  await act(async () => done(Response.json({ ...it.v, status: 'unpaid', number: 'INVACM2026003' }))); await waitFor(() => expect(router.state.location.pathname).toBe('/invoices/INVACM2026003')); expect(it.sends).toEqual([{}]);
});
test('sending: a lost answer is looked up instead of asking to send again', async () => {
  it.send = () => { it.v = { ...it.v, status: 'unpaid', number: 'INVACM2026003', updatedAt: at(30) }; throw new TypeError('lost'); };
  const router = show(`/invoices/${it.v.id}/edit/items`); await price(); await userEvent.click(main('Send now')); await userEvent.click(screen.getByRole('dialog').querySelector<HTMLButtonElement>('.btn.w')!); await waitFor(() => expect(router.state.location.pathname).toBe('/invoices/INVACM2026003')); expect(it.sends).toHaveLength(1);
});
test('sending: a refusal is shown in the question, and it can be tried again', async () => {
  it.send = () => no(400, 'Postmark refused it'); show(`/invoices/${it.v.id}/edit/items`); await price(); await userEvent.click(main('Send now')); const yes = screen.getByRole('dialog').querySelector<HTMLButtonElement>('.btn.w')!; await userEvent.click(yes);
  expect(await screen.findByText('Postmark refused it')).toBeTruthy(); expect(yes.disabled).toBe(false);
});

test('a recurring invoice is saved only with its button', async () => {
  it.v = base({ status: 'recurring', mode: 'rec', schedule: { date: '2026-10-31', time: '10:00', zone: 'Asia/Dhaka', rule: { kind: 'month', day: 31 }, stop: { kind: 'never' } }, nextAt: '2099-01-31T04:00:00Z', runs: 2 });
  show(`/invoices/${it.v.id}/edit/items`); const p = await price(); expect(main('Save changes').disabled).toBe(true); await userEvent.clear(p); await userEvent.type(p, '60'); await new Promise((r) => setTimeout(r, 1200)); expect(it.puts).toHaveLength(0); expect(sessionStorage.getItem(`invoice:${it.v.id}`)).toContain('6000');
  await userEvent.click(main('Save changes')); await waitFor(() => expect(it.puts).toHaveLength(1)); expect(it.puts[0]).not.toHaveProperty('schedule'); expect(it.sends).toHaveLength(0);
});
test('nothing in the editor ends a recurring invoice by accident', async () => {
  it.v = base({ status: 'recurring', mode: 'rec', schedule: { date: '2026-10-31', time: '10:00', zone: 'Asia/Dhaka', rule: { kind: 'month', day: 31 }, stop: { kind: 'never' } }, nextAt: '2099-01-31T04:00:00Z', runs: 2 });
  show(`/invoices/${it.v.id}/edit/items?settings=open`); const p = await price(); expect(screen.getByText(/^It repeats/)).toBeTruthy(); expect(screen.queryByText('No email')).toBeNull();
  const menu = () => userEvent.click(screen.getAllByRole('button', { name: 'More for this recurring invoice', hidden: true })[0]!), names = () => [...document.querySelectorAll('.split .menu button')].map((b) => b.textContent);
  await menu(); expect(names()).toEqual(['Send one now', 'Stop recurring']); await userEvent.click(screen.getByRole('button', { name: 'Send one now', hidden: true })); expect(await screen.findByRole('button', { name: "Send January's invoice early", hidden: true })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Close', hidden: true })); await userEvent.clear(p); await userEvent.type(p, '60'); await menu(); await userEvent.click(screen.getByRole('button', { name: 'Send one now', hidden: true })); await new Promise((r) => setTimeout(r, 200)); expect(screen.queryByText('Send one now?')).toBeNull(); expect(it.sends).toHaveLength(0);
});
test('a correction never saves by itself and goes out with everything', async () => {
  it.v = base({ status: 'unpaid', number: 'INVACM2026002', issued: '2026-12-20', due: '2027-01-03', left: 10_000 }); show('/invoices/INVACM2026002/edit/items'); const p = await price(); expect(screen.queryByRole('button', { name: 'More ways to send' })).toBeNull();
  await userEvent.clear(p); await userEvent.type(p, '60'); await new Promise((r) => setTimeout(r, 1200)); expect(it.puts).toHaveLength(0); expect(sessionStorage.getItem(`invoice:${it.v.id}`)).toContain('6000');
  await userEvent.click(main('Send corrected invoice')); await userEvent.click(screen.getByRole('dialog').querySelector<HTMLButtonElement>('.btn.w')!); await waitFor(() => expect(it.sends).toHaveLength(1)); expect(it.sends[0]).toMatchObject({ correction: { people: { to: ['p1'] }, content: { lines: [{ price: 6_000 }] } } }); expect(sessionStorage.length).toBe(0);
});
test('new details of the client are enough to correct an invoice', async () => {
  const sent = (o: object) => { const v = base({ status: 'unpaid', number: 'INVACM2026002', issued: '2026-12-20', due: '2027-01-03', left: 10_000 }), business = { ...defaultBusiness, reply: 'r@example.com' }; return { ...v, org: { ...org, ...o }, paper: { ...v.paper, from: business, to: { name: 'Acme', companyNo: '', person: 'Mina', email: 'mina@example.com', phone: '', address: org.address, logo: null } } }; };
  it.v = sent({}); show('/invoices/INVACM2026002/edit/items'); await price(); expect(main('Send corrected invoice').title).toBe('Nothing changed yet'); cleanup();
  it.v = sent({ companyNo: '01234567' }); queries.clear(); show('/invoices/INVACM2026002/edit/items'); await price(); expect(main('Send corrected invoice').disabled).toBe(false);
});
test('a paid invoice can not be corrected here', async () => { it.v = base({ status: 'paid', number: 'INVACM2026002', received: 10_000 }); show('/invoices/INVACM2026002/edit/items'); expect(await screen.findByText("INVACM2026002 can't be changed")).toBeTruthy(); });
test('a correction that is refused, because another tab changed the invoice, is never called sent', async () => {
  it.v = base({ status: 'unpaid', number: 'INVACM2026002', issued: '2026-12-20', due: '2027-01-03', left: 10_000 }); it.send = () => { it.v = { ...it.v, status: 'paid', received: 10_000, updatedAt: at(40) }; return no(409, 'Only an unpaid invoice without any payment can be corrected'); };
  const router = show('/invoices/INVACM2026002/edit/items'), p = await price(); await userEvent.clear(p); await userEvent.type(p, '60'); await userEvent.click(main('Send corrected invoice')); await userEvent.click(screen.getByRole('dialog').querySelector<HTMLButtonElement>('.btn.w')!);
  expect(await screen.findByText('Only an unpaid invoice without any payment can be corrected')).toBeTruthy(); expect(router.state.location.pathname).toContain('/edit/items');
});
test('prices in another currency than the organization has now stop the sending until they are confirmed', async () => {
  it.v = base({ currency: 'GBP' }); show(`/invoices/${it.v.id}/edit/items`); await price(); expect(main('Send now').disabled).toBe(true); expect(main('Send now').title).toBe('Check the prices');
  await userEvent.click(screen.getByRole('button', { name: 'They are right' })); await waitFor(() => expect(main('Send now').disabled).toBe(false)); expect(it.puts).toEqual([{ currency: 'USD', updatedAt: '2026-12-29T10:00:00.000Z' }]);
});
test('the total can count every amount rounded up, and back', async () => {
  it.v = base({ content: { ...base().content, lines: [line({ price: 650 }), line({ name: 'Second', price: 500 })] } }); show(`/invoices/${it.v.id}/edit/items`); await price().catch(() => {}); const box = await screen.findByLabelText<HTMLInputElement>('Round up in the total, so $6.50 counts as $7'), total = () => document.querySelector('.sumx .t b')!.textContent;
  expect([box.checked, total()]).toEqual([false, '$11.50']); await userEvent.click(box); expect([box.checked, total(), document.querySelector('.it .amt')!.textContent]).toEqual([true, '$12.00', '$6.50']);
  await waitFor(() => expect(it.puts.at(-1)).toMatchObject({ content: { roundUp: true } }), { timeout: 3000 }); await userEvent.click(box); expect(total()).toBe('$11.50'); await waitFor(() => expect((it.puts.at(-1) as { content: object }).content).not.toHaveProperty('roundUp'), { timeout: 3000 });
});
