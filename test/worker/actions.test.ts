import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { addDays, todayIn } from '../../shared/dates';
import { defaultTexts } from '../../shared/mail/texts';
import type { Invoice, Mail } from '../../shared/types';
import type { Env } from '../../worker/env';
import { Oops, type App } from '../../worker/http';
import actions from '../../worker/routes/actions';
import { kick, sendInvoice } from '../../worker/send';
import { testDb } from './db';
import { addInvoice, addOrg, addPerson } from './make';

vi.mock('../../worker/send', () => ({ kick: vi.fn(), sendInvoice: vi.fn() }));
let db: Awaited<ReturnType<typeof testDb>>, org: string, alex: string;
const today = todayIn('Asia/Dhaka'), late = addDays(today, -5), texts = { ...defaultTexts, paid: { ...defaultTexts.paid, subject: 'Own {{number}}' } };
const app = new Hono<App>().use(async (c, next) => { c.set('db', db); await next(); }).route('/', actions); app.onError((e, c) => c.json({ error: e.message }, e instanceof Oops ? e.status : 500));
type Answer = { done: number; skipped: number; why?: string; invoice?: Invoice; error?: string };
const click = () => crypto.randomUUID();
const go = async (ids: string | string[], action: string, x: object = {}) => (await (await app.request('/api/invoices/actions', { method: 'POST', body: JSON.stringify({ id: click(), ids: [ids].flat(), action, ...x }) }, { APP_URL: 'https://x.test' } as Env)).json()) as Answer;
const add = (x: Record<string, unknown> = {}) => addInvoice(db, org, { people: { to: [alex], cc: [], bcc: [] }, texts, ...x });
const plan = (x: Record<string, unknown> = {}) => add({ number: null, status: 'recurring', issued_on: null, due_on: null, mode: 'rec', next_at: '2098-12-31T04:00:00Z', schedule: { date: '2026-12-31', time: '10:00', zone: 'Asia/Dhaka', rule: { kind: 'month', day: 31 }, stop: { kind: 'never' } }, ...x });
const jobs = (id: string) => db.q<{ key: string; kind: string; mail: Mail; facts: object }>('select key, kind, mail, facts from invoice.jobs where invoice_id = $1 order by created_at, key', [id]);
const events = async (id: string) => (await db.q<{ text: string }>('select text from invoice.events where invoice_id = $1 order by id', [id])).map((e) => e.text);
const row = async (id: string) => (await db.q<Record<string, unknown>>('select * from invoice.invoices where id = $1', [id]))[0]!;

beforeAll(async () => { db = await testDb(); org = await addOrg(db); alex = await addPerson(db, org, 'Alex Morgan', 'alex@example.com'); await db.q('insert into invoice.rates values ($1, $2), ($3, $4)', ['2026-01-01', { GBP: 1 }, today, { GBP: 0.78 }]); await db.q(`insert into invoice.secrets values ('server', 'x', '1234')`); await db.q(`insert into invoice.settings values ('sending', $1)`, [{ domain: 'example.com' }]); });
afterAll(() => db.close());
beforeEach(() => { vi.mocked(kick).mockClear(); vi.mocked(sendInvoice).mockReset(); });
// Whatever was done, the money adds up: what an invoice received is the sum of its payments, and never less than nothing.
afterEach(async () => { expect(await db.q(`select i.number from invoice.invoices i where received <> coalesce((select sum(amount) from invoice.payments p where p.invoice_id = i.id), 0) or received < 0 or (status = 'paid') <> (paid_on is not null)`)).toEqual([]); });

test('paid: all that is left, with the rates of the day and the invoice’s own text', async () => {
  const id = await add(), r = await go(id, 'paid', { mail: 'own' });
  expect(r).toMatchObject({ done: 1, skipped: 0, invoice: { status: 'paid', received: 10000, left: 0, paidOn: today, paper: { status: 'paid' }, payments: [{ amount: 10000, fee: 0, date: today }] } });
  expect(await jobs(id)).toMatchObject([{ kind: 'paid', key: `paid:${r.invoice!.payments[0]!.id}`, mail: { subject: 'Own {{number}}' } }]); expect(await row(id)).toMatchObject({ revision: 2 }); expect(kick).toHaveBeenCalledTimes(1);
  expect((await db.q<{ rates: object }>('select rates from invoice.payments where invoice_id = $1', [id]))[0]!.rates).toEqual({ GBP: 0.78 }); expect(await events(id)).toEqual(['£100.00 received, paid in full, with email']);
});
test('three parts over three months, then paid', async () => {
  const id = await add(); let r = await go(id, 'paid', { amount: 3000, date: '2026-01-10', mail: defaultTexts.part, received: 0 });
  expect(r.invoice).toMatchObject({ status: 'part', received: 3000, left: 7000, paidOn: null }); expect(await jobs(id)).toMatchObject([{ kind: 'part', facts: { amount: 3000 } }]);
  r = await go(id, 'paid', { amount: 3000, date: '2026-02-10', mail: null, received: 3000 }); expect(r.invoice).toMatchObject({ status: 'part', left: 4000 }); r = await go(id, 'paid', { date: '2026-02-01', mail: null });
  // Money that came in January keeps the exchange rate of January.
  expect((await db.q<{ rates: object }>(`select rates from invoice.payments where invoice_id = $1 and on_date = '2026-01-10'`, [id]))[0]!.rates).toEqual({ GBP: 1 });
  // It was paid on the day the last money came, also when an older payment is written down later.
  expect(r.invoice).toMatchObject({ status: 'paid', received: 10000, paidOn: '2026-02-10' }); expect(await jobs(id)).toHaveLength(1); expect((await events(id))[0]).toBe('£30.00 received on 10 Jan 2026, £70.00 left, with email');
});
test('a small missing part is bank fees; too much is income', async () => {
  const a = await add(), b = await add(); expect((await go(a, 'paid', { amount: 9950, full: true })).invoice).toMatchObject({ status: 'paid', received: 9950, left: 0, payments: [{ fee: 50 }] }); expect((await go(b, 'paid', { amount: 25000 })).invoice).toMatchObject({ status: 'paid', received: 25000, payments: [{ fee: 0 }] });
  expect((await go(a, 'undo')).invoice).toMatchObject({ status: 'unpaid', left: 10000 });
});
test('the same click twice, also at the same moment, changes nothing twice', async () => {
  const id = await add(), x = { id: click(), amount: 2000, mail: defaultTexts.part }; await Promise.all([go(id, 'paid', x), go(id, 'paid', x)]); expect((await go(id, 'paid', x))).toMatchObject({ done: 1, invoice: { received: 2000 } }); expect(await jobs(id)).toHaveLength(1);
  const back = { id: click(), amount: 500 }; await go(id, 'refund', back); expect((await go(id, 'refund', back)).invoice!.received).toBe(1500); const undo = { id: click() }; await go(id, 'undo', undo); expect((await go(id, 'undo', undo)).invoice!.received).toBe(2000);
  const p = await plan(), skip = { id: click() }; await go(p, 'skip', skip); expect((await go(p, 'skip', skip)).invoice!.nextAt).toContain('2099-01-31'); const o = { id: click() }; await go(id, 'overdue', o); expect((await go(id, 'overdue', o)).invoice!.overdueShown).toBe(true); expect(await events(id)).toHaveLength(4);
});
test('a second tab that shows an old amount can not add or undo a payment', async () => {
  const id = await add(); await go(id, 'paid', { amount: 4000, received: 0 });
  for (const a of ['paid', 'undo', 'refund']) expect(await go(id, a, { amount: 4000, received: 0 })).toMatchObject({ done: 0, skipped: 1, why: expect.stringContaining('another tab'), invoice: { received: 4000 } });
});
test('undo takes back the last one and stops its email when it did not go out yet', async () => {
  const id = await add(); await go(id, 'paid', { amount: 4000, mail: defaultTexts.part }); await go(id, 'paid', { mail: 'own' }); expect(await jobs(id)).toHaveLength(2); await db.q(`update invoice.jobs set state = 'sent' where invoice_id = $1 and kind = 'part'`, [id]);
  expect((await go(id, 'undo')).invoice).toMatchObject({ status: 'part', received: 4000, paidOn: null }); expect(await jobs(id)).toMatchObject([{ kind: 'part' }]); expect((await events(id)).at(-1)).toBe('Payment of £60.00 undone, its email was stopped');
  expect((await go(id, 'undo')).invoice).toMatchObject({ status: 'unpaid', received: 0 }); expect(await jobs(id)).toHaveLength(1); expect(await go(id, 'undo')).toMatchObject({ done: 0, why: expect.stringContaining('is unpaid') });
});
test('an invoice that was sent as paid gets a due day when its payment is undone', async () => {
  const id = await add({ status: 'paid', paid_first: '2026-12-01', paid_on: '2026-12-01', due_on: null, received: 10000 }); await db.q('insert into invoice.payments (invoice_id, on_date, amount) values ($1, $2, 10000)', [id, '2026-12-01']);
  expect((await go(id, 'undo')).invoice).toMatchObject({ paidFirst: null, due: '2026-12-15', left: 10000, paper: { paidFirst: false, due: '2026-12-15' } });
});
test('refunds: a part, then all, and the wrong one can be undone', async () => {
  const id = await add(); await go(id, 'paid', { amount: 12000 }); expect((await go(id, 'refund', { amount: 2000 })).invoice).toMatchObject({ status: 'paid', received: 10000 });
  expect(await go(id, 'refund', { amount: 10001 })).toMatchObject({ done: 0, why: 'You can give back up to £100.00' }); expect((await go(id, 'refund', {})).why).toContain('Write the amount');
  expect((await go(id, 'refund', { amount: 10000, date: '2026-12-20' })).invoice).toMatchObject({ status: 'refunded', received: 0, refundedOn: '2026-12-20', paidOn: null }); expect((await go(id, 'refund', { amount: 1 })).done).toBe(0);
  expect((await go(id, 'undo')).invoice).toMatchObject({ status: 'paid', received: 10000, refundedOn: null, paidOn: today }); expect(await jobs(id)).toEqual([]);
});
test('a reminder after the due day shows the client Overdue; two tabs in a minute send one', async () => {
  vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
  const id = await add({ due_on: late }), soon = await add(), mail = { ...defaultTexts.remind, subject: 'Hello {{number}}' }; await go(id, 'remind', { mail }); await go(id, 'remind', { mail }); vi.useRealTimers();
  expect(await jobs(id)).toMatchObject([{ kind: 'remind', mail: { subject: 'Hello {{number}}' } }]); expect(await events(id)).toEqual(['Reminder sent']); expect(await row(id)).toMatchObject({ overdue_shown: true, revision: 2 });
  await go(soon, 'remind'); expect(await row(soon)).toMatchObject({ overdue_shown: false, revision: 1 }); await go(soon, 'paid'); expect(await jobs(soon)).toEqual([]);
});
test('overdue: on and off, only what the client sees', async () => {
  const id = await add(); expect((await go(id, 'overdue', { on: true })).invoice).toMatchObject({ status: 'overdue', overdueShown: true }); expect((await go(id, 'overdue', { on: false })).invoice).toMatchObject({ status: 'unpaid', overdueShown: false }); expect((await row(id)).revision).toBe(3); expect(await jobs(id)).toEqual([]); expect(kick).not.toHaveBeenCalled();
});
test('cancel: with email, never twice, and not with money on it', async () => {
  const id = await add(), paid = await add(); await go(id, 'remind'); await go(id, 'cancel', { mail: 'own' }); expect(await jobs(id)).toMatchObject([{ kind: 'cancelled', key: `cancelled:${id}` }]); expect(await row(id)).toMatchObject({ status: 'cancelled', cancelled_on: today });
  expect(await go(id, 'cancel', { mail: 'own' })).toMatchObject({ done: 0, skipped: 1, why: expect.stringContaining('is cancelled') }); await go(paid, 'paid', { amount: 100 }); expect((await go(paid, 'cancel')).why).toContain('has a payment on it');
});
test('send again: a wrong address is corrected for the person too', async () => {
  const p = await addPerson(db, org, 'Mina', 'mnia@example.com'), people = { to: [p], cc: [alex], bcc: [] }, id = await add({ bounced: 'mnia@example.com', people });
  expect((await go(id, 'again')).why).toContain('Correct the address first'); expect((await go(id, 'remind')).why).toContain('Correct the address first'); expect((await go(id, 'again', { email: 'no' })).error).toContain('not right'); expect(await jobs(id)).toEqual([]);
  expect((await go(id, 'again', { email: 'mina@example.com' })).invoice).toMatchObject({ bounced: null, chosen: expect.arrayContaining([expect.objectContaining({ name: 'Mina', email: 'mina@example.com' })]) }); expect(await jobs(id)).toMatchObject([{ kind: 'sent' }]); expect((await row(id)).revision).toBe(1);
});
test('send again: when someone else has the right address already, they take the place', async () => {
  const p = await addPerson(db, org, 'Wrong Alex', 'alxe@example.com'), id = await add({ bounced: 'alxe@example.com', people: { to: [p], cc: [alex], bcc: [] } }), twice = await add({ bounced: 'alxe@example.com', people: { to: [p, alex], cc: [], bcc: [] } });
  await db.q('update invoice.orgs set last_people = $2 where id = $1', [org, { to: [p], cc: [], bcc: [] }]);
  await go(id, 'again', { email: 'ALEX@example.com' }); await go(twice, 'again', { email: 'alex@example.com' }); expect((await row(twice)).people).toEqual({ to: [alex], cc: [], bcc: [] }); expect((await row(id)).people).toMatchObject({ to: [alex] });
  expect((await db.q<{ last_people: object }>('select last_people from invoice.orgs where id = $1', [org]))[0]!.last_people).toEqual({ to: [alex], cc: [], bcc: [] });
});
test('an invoice finished without email can be emailed later, with the text that fits', async () => {
  const a = await add({ no_email: true }), b = await add({ no_email: true }), nobody = await add({ no_email: true, people: { to: [], cc: [], bcc: [] } }), done = await add();
  await go(a, 'again'); expect(await jobs(a)).toMatchObject([{ kind: 'sent' }]); expect((await row(a)).no_email).toBe(false); await go(b, 'paid', { mail: 'own' }); expect(await jobs(b)).toEqual([]); await go(b, 'again'); expect(await jobs(b)).toMatchObject([{ kind: 'paid' }]);
  expect((await go(nobody, 'again')).why).toContain('nobody'); expect((await row(nobody)).no_email).toBe(true); await go(done, 'paid'); expect((await go(done, 'again')).done).toBe(0);
});
test('recurring: skip, pause, start again on a day to come, stop', async () => {
  const id = await plan(); expect((await go(id, 'skip')).invoice!.nextAt).toBe('2099-01-31T04:00:00.000Z'); expect((await go(id, 'skip')).invoice!.nextAt).toContain('2099-02-28'); expect((await go(id, 'skip')).invoice!.nextAt).toContain('2099-03-31');
  expect((await go(id, 'pause', { on: true })).invoice!.paused).toBe(true); expect((await go(id, 'skip')).why).toContain('paused'); await db.q(`update invoice.invoices set next_at = '2026-01-31T04:00:00Z' where id = $1`, [id]);
  const next = (await go(id, 'pause', { on: false })).invoice!; expect(next.paused).toBe(false); expect(Date.parse(next.nextAt!)).toBeGreaterThan(Date.now()); expect(Date.parse(next.nextAt!)).toBeLessThan(Date.now() + 32 * 864e5);
  expect((await go(id, 'stop')).invoice).toMatchObject({ status: 'draft', nextAt: null }); expect((await go(id, 'stop')).done).toBe(0); expect((await events(id)).at(-1)).toBe('Stopped, kept as a draft');
});
test('recurring: skipping the last one ends it, and it can not start again after its last day', async () => {
  const schedule = { date: '2026-01-01', time: '10:00', zone: 'Asia/Dhaka', rule: { kind: 'weeks', every: 1 }, stop: { kind: 'date', date: '2099-01-01' } }, id = await plan({ schedule }), old = await plan({ schedule: { ...schedule, stop: { kind: 'date', date: '2026-01-10' } }, next_at: '2026-01-08T04:00:00Z', paused: true });
  expect((await go(id, 'skip')).invoice).toMatchObject({ status: 'recurring', nextAt: null }); expect((await go(id, 'skip')).why).toContain('finished'); expect((await go(old, 'pause', { on: false })).why).toContain('last day has passed');
});
test('send it now: once, and only a scheduled one', async () => {
  const id = await plan({ status: 'scheduled', mode: 'later' }), other = await plan(); vi.mocked(sendInvoice).mockImplementation(async (d, _e, i) => { await d.q(`update invoice.invoices set status = 'unpaid', number = 'NOW1' where id = $1`, [i]); return {} as Invoice; });
  expect((await go(id, 'now')).invoice).toMatchObject({ number: 'NOW1' }); expect((await go(id, 'now')).done).toBe(1); expect(sendInvoice).toHaveBeenCalledTimes(1); expect(vi.mocked(sendInvoice).mock.calls[0]![3]).toEqual({ mode: 'now' }); expect(kick).toHaveBeenCalled(); expect((await go(other, 'now')).why).toContain('not scheduled');
  vi.mocked(sendInvoice).mockRejectedValue(new Oops('Add the Postmark key first')); expect(await go(await plan({ status: 'scheduled' }), 'now')).toMatchObject({ done: 0, why: 'Add the Postmark key first' });
});
test('many at once: what can not be done is skipped and counted, the rest is done', async () => {
  const ok = [await add(), await add({ no_email: true }), await add({ bounced: 'alex@example.com' })], no = [await add({ status: 'draft', number: null }), await add({ status: 'cancelled' })], gone = click();
  expect(await go([...ok, ...no, gone, ok[0]!], 'paid', { mail: 'own' })).toEqual({ done: 3, skipped: 3, why: expect.any(String) }); expect((await Promise.all(ok.map(jobs))).map((j) => j.length)).toEqual([1, 0, 0]); for (const id of ok) expect((await row(id)).received).toBe(10000);
  expect((await go(ok, 'paid', { amount: 5 })).error).toContain('one invoice at a time');
});
test('an email that can not be sent changes nothing at all', async () => {
  const id = await add(), was = await row(id); for (const [mail, text] of [[{ ...defaultTexts.paid, subject: ' ' }, 'a subject'], [{ ...defaultTexts.paid, body: '<p>{{amount_left}}</p>' }, "can't be filled in"], [{ ...defaultTexts.paid, body: '<script>x</script>' }, 'a message']] as const) expect((await go(id, 'paid', { mail })).why).toContain(text);
  expect(await row(id)).toEqual(was); expect(await events(id)).toEqual([]); const r = await go(id, 'paid', { mail: { ...defaultTexts.paid, body: '<p onclick="x">Hi {{person}}<script>x</script></p>' } }); expect(r.done).toBe(1); expect((await jobs(id))[0]!.mail.body).toBe('<p>Hi {{person}}</p>');
});
test('without Postmark a payment can be saved, but not with an email', async () => {
  await db.q(`update invoice.secrets set name = 'account'`); const id = await add(); expect((await go(id, 'paid', { mail: 'own' })).why).toContain('Connect Postmark'); expect((await go(id, 'paid')).done).toBe(1); await db.q(`update invoice.secrets set name = 'server'`);
});
test('later changes in Settings never reach the texts of an old invoice', async () => {
  const id = await add(); await db.q(`insert into invoice.settings values ('texts', $1)`, [{ remind: { ...defaultTexts.remind, subject: 'New' }, cancelled: { ...defaultTexts.cancelled, subject: 'New' } }]); await go(id, 'remind'); expect((await jobs(id))[0]!.mail.subject).toBe(defaultTexts.remind.subject); await go(id, 'cancel', { mail: 'own' }); expect((await jobs(id))[0]!.mail.subject).toBe(defaultTexts.cancelled.subject); await db.q(`delete from invoice.settings where part = 'texts'`);
});
test.each([
  [{ action: 'explode' }, 'not understood'], [{ action: 'constructor' }, 'not understood'], [{ ids: [] }, 'not understood'], [{ ids: ['x'] }, 'not understood'], [{ id: 'x' }, 'not understood'], [{ id: undefined }, 'not understood'], [{ amount: 0 }, 'more than 0'], [{ amount: -5 }, 'more than 0'], [{ amount: 1.5 }, 'more than 0'], [{ amount: '5' }, 'more than 0'],
  [{ date: '2099-01-01' }, 'future'], [{ date: '2026-02-30' }, 'future'], [{ methodId: '00000000-0000-0000-0000-000000000000' }, 'payment method'], [{ mail: { subject: 5 } }, 'email was not understood'],
])('wrong input is refused: %j', async (x, text) => { const id = await add(); expect((await go(id, 'paid', x)).error).toContain(text); expect((await row(id)).received).toBe(0); });
test('an invoice of nothing can be marked as paid', async () => { const id = await add({ total: 0, content: { lines: [{ name: 'Free', details: [], qty: 1, price: 0 }] } }); expect((await go(id, 'paid', { mail: 'own' })).invoice).toMatchObject({ status: 'paid', payments: [] }); expect((await jobs(id))[0]!.key).toBe(`paid:${id}`); });
test('a corrected address goes out at once, also in the same minute as the last try', async () => {
  vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] }); const p = await addPerson(db, org, 'Nia', 'n1a@example.com'), id = await add({ people: { to: [p], cc: [], bcc: [] } }); await go(id, 'again');
  await db.q(`update invoice.invoices set bounced = 'n1a@example.com' where id = $1`, [id]); expect((await go(id, 'again', { email: 'nia@example.com' })).invoice!.bounced).toBeNull(); vi.useRealTimers(); expect(await jobs(id)).toHaveLength(2);
});
test('a paid invoice whose email came back can be sent to the right address', async () => {
  const p = await addPerson(db, org, 'Ola', '0la@example.com'), id = await add({ people: { to: [p], cc: [], bcc: [] } }); await go(id, 'paid'); await db.q(`update invoice.invoices set bounced = '0la@example.com' where id = $1`, [id]);
  expect((await go(id, 'again', { email: 'ola@example.com' })).invoice).toMatchObject({ bounced: null, status: 'paid' }); expect(await jobs(id)).toMatchObject([{ kind: 'paid' }]);
});
