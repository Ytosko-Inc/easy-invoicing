import { Hono } from 'hono';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { totals } from '../../shared/money';
import type { InvoiceEvent, InvoiceRow, Page, Status } from '../../shared/types';
import type { Env } from '../../worker/env';
import { Oops, type App } from '../../worker/http';
import list from '../../worker/routes/list';
import { testDb } from './db';
import { addInvoice, addOrg, addPerson } from './make';

let db: Awaited<ReturnType<typeof testDb>>, a: string, b: string, alex: string, boss: string;
const app = new Hono<App>().use(async (c, next) => { c.set('db', db); await next(); }).route('/', list); app.onError((e, c) => c.json({ error: e.message }, e instanceof Oops ? e.status : 500));
const get = async <T>(path: string) => (await (await app.request(`/api/invoices${path}`, {}, {} as Env)).json()) as T;
type List = Page<InvoiceRow> & { counts: Record<Status, number> };
const numbers = async (q: string) => (await get<List>(q)).rows.map((v) => v.number);
const line = (name: string, price = 10000, qty = 1) => [{ name, details: [], qty, price }];

beforeAll(async () => {
  db = await testDb(); a = await addOrg(db); b = await addOrg(db, { name: 'Harbour Goods', unit: 'HBR', currency: 'USD' });
  alex = await addPerson(db, a, 'Alex Morgan', 'alex@example.com'); boss = await addPerson(db, a, 'Bo Boss', 'bo@example.com');
  const s = (x: string) => ({ search: x.toLowerCase() });
  await addInvoice(db, a, { number: 'A1', issued_on: '2026-01-05', due_on: '2026-01-19', ...s('A1 Example Studio PO-77 Website design'), people: { to: [alex], cc: [boss], bcc: [] } });
  await addInvoice(db, a, { number: 'A2', issued_on: '2026-02-05', status: 'part', received: 4000, ...s('A2 Example Studio Hosting'), people: { to: [alex], cc: [], bcc: [] } });
  await addInvoice(db, a, { number: 'A3', issued_on: '2026-03-05', status: 'paid', received: 10000, paid_on: '2026-03-09', ...s('A3 Example Studio Design') });
  await addInvoice(db, b, { number: 'B1', issued_on: '2026-03-06', overdue_shown: true, currency: 'USD', ...s('B1 Old Name Webshop') });
  await addInvoice(db, a, { number: null, status: 'draft', issued_on: null, due_on: null, ...s('Example Studio Draft thing') });
  await addInvoice(db, b, { number: null, status: 'recurring', issued_on: null, due_on: null, next_at: '2099-01-01T00:00:00Z', ...s('Harbour Goods Care') });
});
afterAll(() => db.close());

test('drafts and waiting ones first, then newest; the same page never repeats a row', async () => {
  const all = await get<List>(''); expect(all.rows.map((v) => v.number)).toEqual([null, null, 'B1', 'A3', 'A2', 'A1']); expect([all.total, all.page, all.size]).toEqual([6, 1, 10]);
  expect(all.rows.at(-2)).toMatchObject({ status: 'part', left: 6000, received: 4000, org: { name: 'Example Studio', unit: 'EXS' } }); expect(all.rows.find((v) => v.number === 'A3')!.left).toBe(0);
  const pages = await Promise.all([1, 2, 3].map((p) => get<List>(`?size=2&page=${p}`))); expect(new Set(pages.flatMap((p) => p.rows.map((v) => v.id))).size).toBe(6); expect((await get<List>('?size=2&page=99')).page).toBe(3);
});
test('overdue is worked out from the day, and counts keep the other filters but not the status', async () => {
  const d = await get<List>('?status=overdue'); expect(d.rows.map((v) => v.number)).toEqual(['B1', 'A1']); expect(d.total).toBe(2);
  expect(d.counts).toEqual({ draft: 1, scheduled: 0, recurring: 1, unpaid: 0, part: 1, overdue: 2, paid: 1, cancelled: 0, refunded: 0 });
  expect((await get<List>(`?status=paid&org=${a}`)).counts).toMatchObject({ overdue: 1, draft: 1, recurring: 0 }); expect((await get<List>('?status=nonsense')).total).toBe(6);
});
test('filters: organization, person in To, Cc or Bcc, and dates', async () => {
  expect(await numbers(`?org=${b}`)).toEqual([null, 'B1']); expect(await numbers(`?person=${alex}`)).toEqual(['A2', 'A1']); expect(await numbers(`?person=${boss}`)).toEqual(['A1']);
  expect(await numbers('?from=2026-02-01&to=2026-03-04')).toEqual(['A2']); expect(await numbers('?from=2026-02-31')).toHaveLength(6); expect(await numbers("?org=x'--")).toEqual([]);
});
test('search: number, organization, PO and items; the new name and code of a renamed organization too', async () => {
  expect(await numbers('?q=a2')).toEqual(['A2']); expect(await numbers('?q=po-77')).toEqual(['A1']); expect(await numbers('?q=design%20exam')).toEqual(['A3', 'A1']); expect(await numbers('?q=hbr')).toEqual([null, 'B1']); expect(await numbers('?q=harbour%20webshop')).toEqual(['B1']); expect(await numbers('?q=old%20name')).toEqual(['B1']);
  expect(await numbers('?q=ebsite')).toEqual(['A1']); expect(await numbers('?q=%25')).toEqual([]);
  // The middle of a word counts only when no invoice of any status has a better hit.
  expect(await numbers('?q=desi&status=part')).toEqual([]); expect((await get<List>('?q=web&status=part')).counts).toMatchObject({ overdue: 2, part: 0 });
});
test('the ids of every invoice that fits, for choosing them all', async () => {
  const d = await get<{ rows: InvoiceRow[]; total: number }>(`/ids?org=${a}&size=1`); expect([d.rows.length, d.total]).toEqual([4, 4]); expect(Object.keys(d.rows[0]!).sort()).toEqual(['bounced', 'id', 'noEmail', 'number', 'paused', 'received', 'status']);
});
test('history: 7 on a page, newest first, and when the last reminder went out', async () => {
  const id = await addInvoice(db, a, { number: 'H1', issued_on: '2020-01-01' });
  for (let i = 1; i <= 9; i++) await db.q('insert into invoice.events (invoice_id, at, text) values ($1,$2,$3)', [id, `2026-01-0${i}T00:00:00Z`, i === 4 ? 'Reminder sent' : `Event ${i}`]);
  const p = await get<Page<InvoiceEvent> & { reminded: string }>('/H1/events'); expect([p.rows.length, p.rows[0]!.text, p.total, p.reminded]).toEqual([7, 'Event 9', 9, '2026-01-04T00:00:00.000Z']); expect((await get<Page<InvoiceEvent>>(`/${id}/events?page=2`)).rows.map((e) => e.text)).toEqual(['Event 2', 'Event 1']);
  expect((await app.request('/api/invoices/none/events')).status).toBe(404); await db.q('delete from invoice.invoices where id = $1', [id]);
});

test('CSV: one row for each sent invoice, right money, and nothing a spreadsheet would run', async () => {
  const evil = await addOrg(db, { name: ' =HYPERLINK("http://x","Pay")', unit: 'EVL' }), bangla = await addOrg(db, { name: 'রহিম ট্রেডার্স, ঢাকা', unit: 'BNG' });
  const content = { lines: [...line('A', 3333, 2.5), ...line('B', 199)], discount: { kind: 'percent', value: 12.5 }, tax: { name: 'VAT', percent: 15 } }, t = totals(content.lines, content.discount as never, content.tax);
  await addInvoice(db, evil, { number: 'C1', content, total: t.total, status: 'part', received: 100 }); await addInvoice(db, bangla, { number: 'C2', issued_on: '2026-12-02', content: { discount: { kind: 'amount', value: 2500 } }, total: 7500 });
  const r = await app.request('/api/invoices.csv'), raw = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await r.arrayBuffer()), rows = raw.slice(1).trim().split('\r\n'); expect(raw[0]).toBe('\ufeff'); expect(r.headers.get('content-type')).toContain('text/csv');
  expect(rows[0]).toBe('Number,Issued,Due,Paid,Cancelled,Refunded,Organization,Status,Currency,Subtotal,Discount,Tax,Total,Received,Left'); expect(rows.slice(1).map((x) => x.split(',')[0])).toEqual(['"A1"', '"A2"', '"A3"', '"B1"', '"C1"', '"C2"']);
  const m = (n: number) => (n / 100).toFixed(2);
  expect(rows[5]).toBe(`"C1",2026-12-01,2099-01-01,,,,"' =HYPERLINK(""http://x"",""Pay"")",Partly paid,GBP,${m(t.subtotal)},${m(t.discount)},${m(t.tax)},${m(t.total)},1.00,${m(t.total - 100)}`);
  expect(rows[6]).toBe('"C2",2026-12-02,2099-01-01,,,,"রহিম ট্রেডার্স, ঢাকা",Unpaid,GBP,100.00,25.00,0.00,75.00,0.00,75.00');
  expect((await (await app.request('/api/invoices.csv?q=webshop')).text()).trim().split('\r\n')).toHaveLength(2); expect((await (await app.request('/api/invoices.csv?q=nothing')).text()).trim().split('\r\n')).toHaveLength(1);
});
