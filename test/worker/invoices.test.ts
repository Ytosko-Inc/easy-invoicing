import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { addDays, todayIn } from '../../shared/dates';
import type { Content, InvoiceToEdit, Line, Person, Schedule } from '../../shared/types';
import type { Env } from '../../worker/env';
import { Oops, type App } from '../../worker/http';
import invoices from '../../worker/routes/invoices';
import { testDb } from './db';

let db: Awaited<ReturnType<typeof testDb>>, big: string, small: string, bank: string, wallet: string, p: Record<'ava' | 'ben' | 'cara' | 'solo', string>;
const env = { APP_URL: 'https://x' } as Env, app = new Hono<App>(), today = todayIn('Asia/Dhaka');
app.use('*', async (c, next) => { c.set('db', db); await next(); });
app.route('/', invoices);
app.onError((e, c) => { if (e instanceof Oops) return c.json({ error: e.message }, e.status); throw e; });
type Any = InvoiceToEdit & { error?: string };
const send = (method: string, path: string, json?: unknown) => app.request(`/api${path}`, { method, body: json === undefined ? undefined : JSON.stringify(json) }, env);
const call = async <T = Any>(method: string, path: string, json?: unknown) => (await send(method, path, json)).json() as Promise<T>;
const make = (json: object = { orgId: big }) => call('POST', '/invoices', json), read = (id: string) => call('GET', `/invoices/${id}`), put = (id: string, json: object) => call<{ updatedAt: string; nextAt: string | null; error?: string }>('PUT', `/invoices/${id}`, json);
const lines = (...l: Partial<Line>[]) => l.map((x) => ({ name: 'Design', details: [], qty: 1, price: 10_000, ...x }));
const one = async <T>(q: string, ...x: unknown[]) => (await db.q<T>(q, x))[0]!;

beforeAll(async () => {
  db = await testDb();
  const org = async (n: string, u: string, cur: string, terms: number) => (await one<{ id: string }>('insert into invoice.orgs (name, unit, currency, terms) values ($1,$2,$3,$4) returning id', n, u, cur, terms)).id;
  const person = async (o: string, n: string) => (await one<{ id: string }>('insert into invoice.people (org_id, name, email) values ($1,$2,$3) returning id', o, n, `${n.toLowerCase()}@example.com`)).id;
  big = await org('Harbour Goods', 'HBR', 'GBP', 30); small = await org('Northwind', 'NWL', 'BDT', 7);
  p = { ava: await person(big, 'Ava'), ben: await person(big, 'Ben'), cara: await person(big, 'Cara'), solo: await person(small, 'Solo') };
  const method = async (n: string) => (await one<{ id: string }>(`insert into invoice.methods (type, name) values ('bank', $1) returning id`, n)).id;
  bank = await method('First Bank'); wallet = await method('Second Bank');
  await db.q(`insert into invoice.settings (part, value) values ('profile', '{"name":"Robin"}'), ('sending', '{"local":"bills"}')`);
});
afterAll(() => db.close());
beforeEach(async () => { await db.q('delete from invoice.invoices'); await db.q(`delete from invoice.settings where part = 'texts'`); await db.q('update invoice.people set hidden = false'); await db.q('update invoice.methods set hidden = false'); });

test('a new invoice starts with the terms, currency, sender and texts of now, and with the only person', async () => {
  const v = await make({ orgId: small });
  expect(v).toMatchObject({ status: 'draft', number: null, currency: 'BDT', people: { to: [p.solo], cc: [], bcc: [] }, content: { terms: 7, methodId: bank, style: 'line', sender: { name: 'Robin', local: 'bills' } } });
  expect(v.firstTexts).toEqual(v.texts); expect((await make()).people.to).toEqual([]);
  expect((await make({})).org).toBeNull(); expect((await send('POST', '/invoices', { orgId: 'x' })).status).toBe(404);
});
test('the payment method and look come from the last invoice, but never a removed method', async () => {
  const v = await make(); await put(v.id, { content: { ...v.content, methodId: wallet, style: 'band' } });
  expect((await make()).content).toMatchObject({ methodId: wallet, style: 'band' });
  await db.q('update invoice.methods set hidden = true where id = $1', [wallet]); expect((await make()).content.methodId).toBe(bank);
});
test('a later change in Settings never reaches an invoice; undo has its own copy', async () => {
  const v = await make(), mine = { ...v.texts.sent, subject: 'Mine' }; await put(v.id, { texts: { sent: mine } });
  await db.q(`insert into invoice.settings (part, value) values ('texts', $1)`, [{ sent: { ...mine, subject: 'New default' }, paid: { ...mine, subject: 'New paid' } }]);
  const now = await read(v.id); expect([now.texts.sent.subject, now.firstTexts.sent.subject, now.texts.paid.subject]).toEqual(['Mine', v.texts.sent.subject, v.texts.paid.subject]);
  const copy = await make({ from: v.id }); expect([copy.texts.sent.subject, copy.texts.paid.subject, copy.firstTexts.sent.subject]).toEqual(['Mine', 'New paid', 'New default']);
});
test('saving keeps the total, currency and search right', async () => {
  const v = await make(); await put(v.id, { content: { ...v.content, po: 'PO-9', lines: lines({ name: 'Oak Shelf', qty: 2.5 }), discount: { kind: 'percent', value: 10 }, tax: { name: 'VAT', percent: 15 } }, people: { to: [p.ava], cc: [p.ben], bcc: [] } });
  expect(await one('select total, currency, search from invoice.invoices where id = $1', v.id)).toEqual({ total: 25_875, currency: 'GBP', search: 'harbour goods po-9 oak shelf' });
  expect((await read(v.id)).chosen.map((x) => x.name).sort()).toEqual(['Ava', 'Ben']);
});
test('another organization: people are cleared and the currency follows', async () => {
  const v = await make(); await put(v.id, { people: { to: [p.ava], cc: [], bcc: [] } }); await put(v.id, { orgId: small });
  expect(await read(v.id)).toMatchObject({ people: { to: [] }, currency: 'BDT', org: { name: 'Northwind' } });
});

const bad: [string, (c: Content) => object, string][] = [
  ['no lines', (c) => ({ content: { ...c, lines: [] } }), 'at least one item'], ['too many lines', (c) => ({ content: { ...c, lines: Array(201).fill(lines()[0]) } }), 'at most 200'],
  ['six details', (c) => ({ content: { ...c, lines: lines({ details: Array(6).fill('x') }) } }), 'at most 5'], ['no quantity', (c) => ({ content: { ...c, lines: lines({ qty: 0 }) } }), 'quantity of "Design"'],
  ['four decimals', (c) => ({ content: { ...c, lines: lines({ qty: 1.0001 }) } }), 'quantity'], ['half a cent', (c) => ({ content: { ...c, lines: lines({ price: 1.5 }) } }), 'price'], ['below zero', (c) => ({ content: { ...c, lines: lines({ price: -1 }) } }), 'price'],
  ['a huge total', (c) => ({ content: { ...c, lines: lines({ price: 1e13, qty: 1000 }) } }), 'too big'], ['a discount over 100%', (c) => ({ content: { ...c, discount: { kind: 'percent', value: 101 } } }), 'discount'], ['tax', (c) => ({ content: { ...c, tax: { name: 'x', percent: -1 } } }), 'tax'],
  ['a wrong day', (c) => ({ content: { ...c, issueDate: '2026-02-30' } }), 'invoice date'], ['the sender', (c) => ({ content: { ...c, sender: { name: 'x', local: 'a b' } } }), 'before @'], ['a method', (c) => ({ content: { ...c, methodId: big } }), 'payment method'],
  ['someone twice', () => ({ people: { to: [p.ava], cc: [p.ava], bcc: [] } }), 'only one of'], ['a stranger', () => ({ people: { to: [p.solo], cc: [], bcc: [] } }), 'not in this organization'],
  ['a zone', () => ({ schedule: { date: today, time: '10:00', zone: 'Mars/One' } }), 'time zone'], ['a time', () => ({ schedule: { date: today, time: '25:00', zone: 'UTC' } }), 'time'], ['day 32', () => ({ schedule: { date: today, time: '10:00', zone: 'UTC', rule: { kind: 'month', day: 32 } } }), '1 to 31'],
  ['paid tomorrow', () => ({ paidOn: addDays(today, 1) }), 'future'], ['another word', () => ({ mode: 'soon' }), 'when it goes out'], ['an unknown email', () => ({ texts: { hello: {} } }), 'email'],
];
test.each(bad)('refused: %s', async (_, change, words) => {
  const v = await make(), r = await send('PUT', `/invoices/${v.id}`, change(v.content)); expect(r.status).toBe(400); expect(((await r.json()) as { error: string }).error).toContain(words);
  expect((await read(v.id)).updatedAt).toBe(v.updatedAt);
});
test('email HTML is made safe, unfinished drafts are fine', async () => {
  const v = await make(); expect((await put(v.id, { texts: { sent: { subject: '', body: '<p onclick="x()">Hi<script>alert(1)</script></p>' } }, content: { ...v.content, lines: lines({ name: '', price: 0 }) } })).error).toBeUndefined();
  expect((await read(v.id)).texts.sent).toEqual({ subject: '', body: '<p>Hi</p>', show: { frame: true, items: true, signature: true } });
});

test('two tabs: the second one is told, unless it saves the very same thing', async () => {
  const v = await make(), a = { content: { ...v.content, po: 'A' }, updatedAt: v.updatedAt }; const saved = await put(v.id, a);
  const again = await send('PUT', `/invoices/${v.id}`, a); expect(again.status).toBe(200); // its first answer was lost
  const b = await send('PUT', `/invoices/${v.id}`, { content: { ...v.content, po: 'B' }, updatedAt: v.updatedAt }); expect(b.status).toBe(409); expect((await read(v.id)).content.po).toBe('A');
  expect((await put(v.id, { content: { ...v.content, po: 'B' }, updatedAt: saved.updatedAt })).error).toContain('another tab'); // the same save again moved the time on
  expect((await put(v.id, { content: { ...v.content, po: 'B' }, updatedAt: (await read(v.id)).updatedAt })).error).toBeUndefined();
});

test('a copy has no number, days, payments or schedule, and leaves removed people and methods out', async () => {
  const v = await make(); await put(v.id, { people: { to: [p.ava, p.ben], cc: [p.cara], bcc: [] }, content: { ...v.content, methodId: wallet, issueDate: today, lines: lines({ name: 'Old work' }) } });
  await db.q(`update invoice.invoices set number = 'INVHBR2026001', status = 'paid', received = total, issued_on = $2, paid_on = $2, paid_first = $2, sent_at = now(), mode = 'later', snapshot = '{}' where id = $1`, [v.id, today]);
  await db.q(`update invoice.people set hidden = true where name = 'Ben'`); await db.q('update invoice.methods set hidden = true where id = $1', [wallet]);
  const c = await make({ from: 'INVHBR2026001' });
  expect(c).toMatchObject({ status: 'draft', number: null, issued: null, paidOn: null, paidFirst: null, received: 0, mode: 'now', schedule: null, people: { to: [p.ava], cc: [p.cara], bcc: [] }, content: { issueDate: null, methodId: bank, lines: [{ name: 'Old work' }] }, total: 10_000 });
  expect(await one('select text from invoice.events where invoice_id = $1', c.id)).toEqual({ text: 'Copied from INVHBR2026001' });
});

test('a sent invoice can not be changed or deleted here; a draft can be deleted', async () => {
  const v = await make(); await db.q(`update invoice.invoices set number = 'INVHBR2026002', status = 'unpaid' where id = $1`, [v.id]);
  expect((await send('PUT', `/invoices/${v.id}`, { content: v.content })).status).toBe(422); expect((await send('DELETE', '/invoices/INVHBR2026002')).status).toBe(409);
  const d = await make(); expect((await send('DELETE', `/invoices/${d.id}`)).status).toBe(200); expect((await send('GET', `/invoices/${d.id}`)).status).toBe(404);
});

test('a recurring invoice: must stay ready, keeps its day when only words change, gets a new one with a new rule', async () => {
  const v = await make(), rule: Schedule = { date: today, time: '10:00', zone: 'UTC', rule: { kind: 'days', every: 10 }, stop: { kind: 'never' } }, next = `${addDays(today, 20)}T10:00:00.000Z`;
  await put(v.id, { people: { to: [p.ava], cc: [], bcc: [] }, content: { ...v.content, lines: lines({}) }, mode: 'rec', schedule: rule });
  await db.q(`update invoice.invoices set status = 'recurring', next_at = $2, runs = 1 where id = $1`, [v.id, next]);
  await db.q(`insert into invoice.invoices (code, org_id, number, status, content, texts, plan_id, plan_day) values ('c1', $1, 'INVHBR2026003', 'unpaid', $2, $3, $4, $5)`, [big, v.content, v.texts, v.id, addDays(today, 10)]);
  expect((await put(v.id, { content: { ...v.content, po: 'X', lines: lines({}) } })).nextAt).toBe(next);
  expect((await put(v.id, { schedule: { ...rule, rule: { kind: 'days', every: 5 } } })).nextAt).toBe(`${addDays(today, 15)}T10:00:00Z`);
  expect((await put(v.id, { people: { to: [], cc: [], bcc: [] } })).error).toBe('Add someone to To'); expect((await put(v.id, { texts: { sent: { subject: '', body: '' } } })).error).toContain('needs a subject');
  expect((await put(v.id, { schedule: { ...rule, stop: { kind: 'count', count: 1 } } })).error).toContain('never goes out'); expect((await put(v.id, { mode: 'now' })).error).toContain('send it now');
  expect((await put(v.id, { mode: 'later', schedule: { ...rule, rule: null, date: addDays(today, 3) } })).error).toContain('This invoice repeats');
  expect(await read(v.id)).toMatchObject({ status: 'recurring', people: { to: [p.ava] }, runs: 1, lastRun: addDays(today, 10) });
});
test('the people of last time, with names and without removed ones', async () => {
  await db.q('update invoice.orgs set last_people = $2 where id = $1', [big, { to: [p.ava], cc: [p.ben], bcc: [] }]); await db.q(`update invoice.people set hidden = true where name = 'Ben'`);
  expect((await call<Person[]>('GET', `/orgs/${big}/last-people`)).map((x) => x.name)).toEqual(['Ava']);
});

test('prices keep the currency they were typed in until the owner confirms the new one', async () => {
  const org = (await one<{ id: string }>(`insert into invoice.orgs (name, unit, currency) values ('Was in dollars', 'WID', 'USD') returning id`)).id, v = await make({ orgId: org }); await put(v.id, { content: { ...v.content, lines: lines({}) }, currency: 'USD' });
  await db.q(`update invoice.orgs set currency = 'BDT' where id = $1`, [org]);
  const copy = await make({ from: v.id }); expect(copy.currency).toBe('USD'); await put(v.id, { content: { ...v.content, lines: lines({}), po: 'PO 1' } }); expect((await read(v.id)).currency).toBe('USD');
  await put(v.id, { currency: 'BDT' }); expect((await read(v.id)).currency).toBe('BDT');
});
