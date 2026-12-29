import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { emptyContent } from '../../shared/defaults';
import { defaultTexts } from '../../shared/mail/texts';
import { todayIn } from '../../shared/dates';
import type { Item, Org, OrgRow, Page, Person } from '../../shared/types';
import type { Env } from '../../worker/env';
import { Oops, type App } from '../../worker/http';
import { newCode } from '../../worker/load';
import orgs from '../../worker/routes/orgs';
import { testDb } from './db';

let db: Awaited<ReturnType<typeof testDb>>;
const files = new Map<string, unknown>(), env = { FILES: { put: async (k: string, v: unknown) => void files.set(k, v) } } as unknown as Env;
const app = new Hono<App>();
app.use('*', async (c, next) => { c.set('db', db); await next(); });
app.route('/', orgs);
app.onError((e, c) => { if (e instanceof Oops) return c.json({ error: e.message }, e.status); throw e; });

const send = (method: string, path: string, json?: unknown) => app.request(`/api${path}`, { method, body: json === undefined ? undefined : JSON.stringify(json) }, env);
/** The answer, or its error sentence. */
async function call<T = Record<string, never>>(method: string, path: string, json?: unknown): Promise<T & { error?: string }> { return (await send(method, path, json)).json() as Promise<T & { error?: string }>; }
const make = (o: object = {}) => call<Org>('POST', '/orgs', { name: 'Acme', unit: 'ACM', currency: 'USD', terms: 14, ...o });
const names = async (path: string) => (await call<Page<{ name: string }>>('GET', path)).rows.map((r) => r.name);
const year = todayIn('Asia/Dhaka').slice(0, 4);
const invoice = (orgId: string, x: { number?: string; currency?: string; total?: number; received?: number; status?: string } = {}) =>
  db.q('insert into invoice.invoices (code, org_id, number, status, currency, total, received, content, texts) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [newCode(), orgId, x.number ?? null, x.status ?? 'unpaid', x.currency ?? 'USD', x.total ?? 0, x.received ?? 0, emptyContent(), defaultTexts]);

beforeAll(async () => { db = await testDb(); });
afterAll(() => db.close());
beforeEach(async () => { await db.q('delete from invoice.invoices'); await db.q('delete from invoice.orgs'); await db.q('delete from invoice.rates'); });

test('an organization is created, read by unit code and changed one field at a time', async () => {
  const o = await make({ address: { city: ' Leeds ', country: 'United Kingdom', extra: 'x' } });
  expect(o).toMatchObject({ name: 'Acme', unit: 'ACM', nextNumber: `INVACM${year}001`, address: { city: 'Leeds', street: '' }, logo: null });
  expect(o.address).not.toHaveProperty('extra');
  expect((await call<Org>('PUT', '/orgs/acm', { terms: 30 }))).toMatchObject({ name: 'Acme', terms: 30, address: { city: 'Leeds' } });
  expect((await send('GET', '/orgs/none')).status).toBe(404);
});

test.each([
  [{ name: ' ' }, 'name'], [{ unit: 'A' }, '2 to 5 letters'], [{ unit: 'ABCDEF' }, '2 to 5 letters'], [{ unit: 'A1' }, '2 to 5 letters'], [{ unit: 'NEW' }, 'Choose another'],
  [{ currency: 'XYZ' }, 'currency'], [{ terms: 400 }, 'days'], [{ terms: 1.5 }, 'days'], [{ nextCount: 0 }, 'next number'],
])('wrong details are refused: %j', async (o, text) => {
  const r = await send('POST', '/orgs', { name: 'Acme', unit: 'ACM', currency: 'USD', terms: 14, ...o });
  expect(r.status).toBe(400); expect(((await r.json()) as { error: string }).error).toContain(text);
});

test('a unit code belongs to one organization, also when it is only on its older invoices', async () => {
  const a = await make(); await invoice(a.id, { number: `INVACM${year}001` });
  expect((await make({ name: 'Other' })).error).toBe('Acme already uses ACM. Choose another.');
  await call('PUT', `/orgs/${a.id}`, { unit: 'acme' });
  expect((await make({ name: 'Other' })).error).toBe('ACM is on older invoices of Acme. Choose another.');
  expect((await call('PUT', `/orgs/${a.id}`, { unit: 'ACM' })).error).toBeUndefined();
  expect(await call('GET', '/orgs/units?codes=ACM,FREE')).toEqual({ ACM: 'Acme already uses ACM. Choose another.' });
  expect(await call('GET', `/orgs/units?codes=ACM&org=${a.id}`)).toEqual({});
});

test('the next number can go up, but never back to a number that was used', async () => {
  const o = await make({ nextCount: 5 }); expect(o.nextNumber).toBe(`INVACM${year}005`);
  await invoice(o.id, { number: `INVACM${year}007` }); await invoice(o.id, { number: 'INVACM2019900' });
  expect((await call('PUT', '/orgs/ACM', { nextCount: 7 })).error).toBe(`INVACM${year}007 is used already. The next number must be 8 or more.`);
  expect((await call<Org>('GET', '/orgs/ACM')).nextCount).toBe(5);
  expect((await call<Org>('PUT', '/orgs/ACM', { nextCount: 8 })).nextCount).toBe(8);
});

test('the list: used recently first, by name, by what they owe in any currency, and search', async () => {
  const a = await make({ name: 'Alder', unit: 'ALD', currency: 'BDT', address: { city: 'Dhaka' } }), b = await make({ name: 'Birch', unit: 'BIR' }), c = await make({ name: 'Cedar Alder', unit: 'CED', currency: 'GBP' });
  await db.q(`update invoice.orgs set last_used = case name when 'Birch' then now() end`);
  await invoice(a.id, { number: 'N1', currency: 'BDT', total: 1_000_000, received: 200_000, status: 'part' });
  await invoice(b.id, { number: 'N2', total: 9_000 }); await invoice(b.id, { number: 'N3', total: 5_000, received: 5_000, status: 'paid' }); await invoice(b.id, { total: 777, status: 'draft' }); await invoice(b.id, { number: 'N5', total: 888, status: 'cancelled' });
  await invoice(c.id, { number: 'N4', currency: 'GBP', total: 7_500 });
  const p = await call<Page<OrgRow>>('GET', '/orgs');
  expect([p.rows.map((r) => r.name), p.recent, p.total]).toEqual([['Birch', 'Alder', 'Cedar Alder'], 1, 3]);
  expect(p.rows[0]).toMatchObject({ invoices: 3, paid: 5_000, unpaid: 9_000 }); expect(p.rows[1]).toMatchObject({ city: 'Dhaka', unpaid: 800_000, paid: 200_000 });
  expect(await names('/orgs?sort=name')).toEqual(['Alder', 'Birch', 'Cedar Alder']);
  expect(await names('/orgs?sort=owes')).toEqual(['Birch', 'Alder', 'Cedar Alder']); // without rates only dollars can be compared
  await db.q(`insert into invoice.rates values ('2020-01-01', '{"USD":1,"BDT":1,"GBP":1}'), ('2026-12-01', '{"USD":1,"BDT":125,"GBP":0.78}')`);
  expect(await names('/orgs?sort=owes')).toEqual(['Cedar Alder', 'Birch', 'Alder']);
  expect(await names('/orgs?q=alder')).toEqual(['Alder', 'Cedar Alder']); expect(await names('/orgs?q=bir')).toEqual(['Birch']);
  expect(await names('/orgs?size=2&page=2')).toEqual(['Cedar Alder']);
});

test('money in another currency than the organization has now is converted', async () => {
  const o = await make({ currency: 'BDT' }); await db.q(`insert into invoice.rates values ('2026-12-01', '{"USD":1,"BDT":125}')`);
  await invoice(o.id, { number: 'N1', currency: 'USD', total: 200, received: 100, status: 'part' });
  expect((await call<Page<OrgRow>>('GET', '/orgs')).rows[0]).toMatchObject({ paid: 12_500, unpaid: 12_500 });
});

test('people: checked, the same email only once, changed, hidden', async () => {
  const o = await make(), add = (name: string, email: string) => call<Person>('POST', '/orgs/ACM/people', { name, email });
  const p = await add('John Doe', 'john@example.com');
  expect((await add('', 'x@example.com')).error).toContain('name'); expect((await add('X', 'not an email')).error).toContain('email');
  expect((await add('Johnny', 'JOHN@example.com')).error).toBe('John Doe already has JOHN@example.com');
  const q = await add('John Doe', 'john.sales@example.com'); expect(q.id).toBeTruthy();
  expect((await call('PUT', `/people/${q.id}`, { email: 'john@example.com' })).error).toBe('John Doe already has john@example.com');
  expect(await call<Person>('PUT', `/people/${q.id}`, { name: 'Jon Doe', phone: ' +44 20 7946 0000 ' })).toEqual({ id: q.id, name: 'Jon Doe', email: 'john.sales@example.com', phone: '+44 20 7946 0000' });
  expect((await call<Person>('PUT', `/people/${q.id}`, { name: 'Jon Doe' })).phone).toBe('+44 20 7946 0000');
  expect((await call<Org>('PUT', '/orgs/ACM', { companyNo: ' 01234567 ' })).companyNo).toBe('01234567'); expect((await call<Org>('PUT', '/orgs/ACM', { terms: 7 })).companyNo).toBe('01234567');
  await db.q('update invoice.orgs set last_people = $1', [{ to: [p.id, q.id], cc: [p.id], bcc: [] }]);
  expect((await send('DELETE', `/people/${p.id}`)).status).toBe(200);
  expect((await call<Org>('GET', '/orgs/ACM'))).toMatchObject({ peopleCount: 1, lastPeople: { to: [q.id], cc: [], bcc: [] } });
  expect(await names('/orgs/ACM/people')).toEqual(['Jon Doe']); expect(await names('/people?q=doe')).toEqual(['Jon Doe']);
  expect((await call<Person>('GET', `/people/${p.id}`)).name).toBe('John Doe'); // an old filter still knows the name
  expect((await add('John Doe', 'john@example.com')).id).not.toBe(p.id); // removed, so the email is free again
  expect(o.peopleCount).toBe(0);
});

test('lists put the five used last on top, then the rest by name, on every page', async () => {
  const o = await make(); await db.q(`insert into invoice.people (org_id, name, email, last_used) select $1, 'P' || lpad(n::text, 2, '0'), n || '@example.com', case when n > 13 then now() + n * interval '1 minute' end from generate_series(1, 20) n`, [o.id]);
  const one = await call<Page<Person>>('GET', '/orgs/ACM/people?size=8');
  expect([one.rows.map((r) => r.name), one.recent]).toEqual([['P20', 'P19', 'P18', 'P17', 'P16', 'P01', 'P02', 'P03'], 5]);
  expect((await names('/orgs/ACM/people?size=8&page=3'))).toEqual(['P12', 'P13', 'P14', 'P15']);
  expect((await call<Page<Person>>('GET', '/orgs/ACM/people?q=p1')).recent).toBeUndefined();
});

test('items: checked, the same name only once, details and price', async () => {
  await make(); const add = (x: object) => call<Item>('POST', '/orgs/ACM/items', { name: 'Oak shelf', details: ['SKU 1', '  '], price: 1250, ...x });
  const t = await add({}); expect(t).toMatchObject({ name: 'Oak shelf', details: ['SKU 1'], price: 1250 });
  expect((await add({ name: 'OAK shelf' })).error).toBe('Oak shelf is saved already'); expect((await add({ name: 'A', price: -1 })).error).toContain('price'); expect((await add({ name: 'A', price: 1.5 })).error).toContain('price');
  expect((await add({ name: 'A', details: ['1', '2', '3', '4', '5', '6'] })).error).toContain('5 lines');
  expect(await call('PUT', `/items/${t.id}`, { price: 900 })).toMatchObject({ name: 'Oak shelf', details: ['SKU 1'], price: 900 });
  expect(await names('/orgs/ACM/items?q=sku')).toEqual(['Oak shelf']);
  await send('DELETE', `/items/${t.id}`); expect(await names('/orgs/ACM/items')).toEqual([]);
});

test('import adds what is new and right, once', async () => {
  await make(); await call('POST', '/orgs/ACM/people', { name: 'Ann', email: 'ann@example.com' });
  expect(await call('POST', '/orgs/ACM/people/check', { keys: ['ANN@example.com', 'bob@example.com'] })).toEqual({ saved: ['ANN@example.com'] });
  const rows = [{ name: 'Ann 2', email: 'Ann@example.com' }, { name: ' Bob ', email: 'bob@example.com' }, { name: 'Bob again', email: 'BOB@example.com' }, { name: '', email: 'c@example.com' }, { name: 'D', email: 'no' }];
  expect(await call('POST', '/orgs/ACM/people/import', { rows })).toEqual({ added: 1 }); expect(await names('/orgs/ACM/people?q=bob')).toEqual(['Bob']);
  expect(await call('POST', '/orgs/ACM/people/import', { rows })).toEqual({ added: 0 });
  expect(await call('POST', '/orgs/ACM/items/import', { rows: [{ name: 'Desk', price: 5000, details: ['Oak', ' '] }, { name: 'desk', price: 1 }, { name: 'Bad', price: -4 }, { name: 'Lamp', price: 'x' }, { name: 'Tray', price: 10, details: 'text' }] })).toEqual({ added: 2 });
  const desk = (await call<Page<Item>>('GET', '/orgs/ACM/items?q=desk')).rows[0]; expect(desk).toMatchObject({ price: 5000, details: ['Oak'] });
  expect((await call('POST', '/orgs/ACM/people/import', { rows: Array.from({ length: 5001 }, (_, i) => ({ name: 'x', email: `${i}@example.com` })) })).error).toContain('5,000');
  expect((await call('POST', '/orgs/ACM/people/import', { rows: 'x' })).error).toBeTruthy(); expect((await call<Org>('GET', '/orgs/ACM')).peopleCount).toBe(2);
});

test('logo: saved, changed and removed', async () => {
  await make(); const put = (type: string, body: Uint8Array<ArrayBuffer>) => app.request('/api/orgs/ACM/logo', { method: 'PUT', headers: { 'content-type': type }, body }, env);
  const r = (await (await put('image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]))).json()) as Org; expect(r.logo).toMatch(/^\/files\/.+\.png$/); expect(files.size).toBe(1);
  expect((await put('image/png', new Uint8Array([1, 2]))).status).toBe(400);
  expect((await call<Org>('DELETE', '/orgs/ACM/logo')).logo).toBeNull(); expect(files.size).toBe(1); // sent invoices still use the old picture
});

test('deleting: never with numbered or waiting invoices; drafts stay', async () => {
  const o = await make(); await invoice(o.id, { status: 'draft' }); await invoice(o.id, { status: 'scheduled' });
  expect((await call('DELETE', '/orgs/ACM')).error).toContain('waiting to go out');
  await db.q(`delete from invoice.invoices where status = 'scheduled'`); await invoice(o.id, { number: 'N1' });
  expect((await call('DELETE', '/orgs/ACM')).error).toBe('Acme has 1 invoice, so it can not be deleted. Your records need it.');
  await db.q(`delete from invoice.invoices where number = 'N1'`); expect((await send('DELETE', '/orgs/ACM')).status).toBe(200);
  expect(await db.q('select org_id, status from invoice.invoices')).toEqual([{ org_id: null, status: 'draft' }]); expect((await send('GET', '/orgs/ACM')).status).toBe(404);
});
