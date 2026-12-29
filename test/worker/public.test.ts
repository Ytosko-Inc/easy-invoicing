import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { Hono } from 'hono';
import { emptyContent } from '../../shared/defaults';
import { defaultTexts } from '../../shared/mail/texts';
import type { Env } from '../../worker/env';
import { Oops, type App } from '../../worker/http';
import { makePdf, mayPrint, signPrint } from '../../worker/pdf';
import pub from '../../worker/routes/public';
import { testDb } from './db';

let db: Awaited<ReturnType<typeof testDb>>, org: string, person: string, n = 0;
const files = new Map<string, Uint8Array>(), print = vi.fn<(action: string, o: { url: string }) => Promise<Response>>();
const env = { APP_URL: 'https://x.test', ENCRYPTION_KEY: 'a2V5', BROWSER: { quickAction: print }, FILES: { get: async (k: string) => { const b = files.get(k); return b ? { arrayBuffer: async () => b.slice().buffer } : null; }, put: async (k: string, b: Uint8Array) => { files.set(k, b); } } } as unknown as Env;
const app = new Hono<App>().use(async (c, next) => { c.set('db', db); await next(); }).route('/', pub); app.onError((e, c) => c.json({ error: e.message }, e instanceof Oops ? e.status : 500));
const chrome = 'Mozilla/5.0 (Windows NT 10.0) Chrome/152', get = (path: string, agent = chrome) => app.request(path, { headers: { 'user-agent': agent } }, env);
const events = async (id: string) => (await db.q<{ text: string }>('select text from invoice.events where invoice_id = $1 order by id', [id])).map((e) => e.text);

beforeAll(async () => {
  db = await testDb(); org = (await db.q<{ id: string }>(`insert into invoice.orgs (name, unit, currency) values ('Example Studio','EXS','GBP') returning id`))[0]!.id;
  person = (await db.q<{ id: string }>(`insert into invoice.people (org_id, name, email) values ($1,'Alex Morgan','alex@example.com') returning id`, [org]))[0]!.id; await db.q(`insert into invoice.people (org_id, name, email) values ($1,'Hidden Boss','private-cc@example.com')`, [org]);
});
afterAll(() => db.close());
beforeEach(() => { print.mockReset(); print.mockImplementation(async () => new Response('%PDF-1.4 test')); });

async function add(o: Record<string, unknown> = {}) {
  const code = `code${String(++n).padStart(20, '0')}`, cc = (await db.q<{ id: string }>(`select id from invoice.people where name = 'Hidden Boss'`))[0]!.id, x: Record<string, unknown> = {
    code, org_id: org, number: `INVEXS2026${100 + n}`, status: 'unpaid', people: { to: [person], cc: [cc], bcc: [cc] }, texts: { ...defaultTexts, paid: { ...defaultTexts.paid, subject: 'private-text' } }, currency: 'GBP', total: 10000, issued_on: '2026-12-01', due_on: '2099-01-01', sent_at: '2026-12-01T00:00:00Z',
    content: { ...emptyContent('private-sender', 'private-local'), lines: [{ name: 'Design', details: ['One'], qty: 1, price: 10000, itemId: 'private-item' }] },
    snapshot: { org: { name: 'Example Studio', unit: 'EXS', currency: 'GBP', address: {}, logo: null }, person: { id: person, name: 'Alex Morgan', email: 'alex@example.com' }, business: { business: 'Sample Business', reply: 'hello@example.com', secret: 'private-business' }, method: { id: 'private-method', type: 'bank', name: 'Example Bank', number: '0000', used: 'private-used' } }, ...o };
  const k = Object.keys(x), id = (await db.q<{ id: string }>(`insert into invoice.invoices (${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(x)))[0]!.id; return { id, code };
}

test('a client sees the invoice and nothing private', async () => {
  const v = await add(), r = await get(`/api/public/i/${v.code}`), text = await r.text(); expect(r.status).toBe(200);
  expect(JSON.parse(text)).toMatchObject({ number: 'INVEXS2026101', to: { person: 'Alex Morgan', email: 'alex@example.com', phone: '', companyNo: '' }, method: { number: '0000' }, lines: [{ name: 'Design' }], link: `https://x.test/i/${v.code}` });
  for (const x of ['private', 'Hidden Boss', v.id, org, person]) expect(text).not.toContain(x); expect(r.headers.get('x-robots-tag')).toContain('noindex'); expect(r.headers.get('cache-control')).toContain('no-store');
});
test('drafts, scheduled and recurring invoices look the same as a wrong code', async () => {
  const wrong = await get('/api/public/i/wrongwrongwrongwrong'), same = await wrong.text(); expect(wrong.status).toBe(404);
  for (const o of [{ status: 'draft', number: null }, { status: 'scheduled', number: null }, { status: 'recurring', number: null }, { status: 'draft' }]) { const v = await add(o); for (const end of ['', '/pdf']) { const r = await get(`/api/public/i/${v.code}${end}`); expect([r.status, await r.text()]).toEqual([404, same]); } }
  expect((await get(`/api/public/i/${encodeURIComponent("' or 1=1 --")}`)).status).toBe(404); expect(print).not.toHaveBeenCalled();
});
test('overdue stays private until the owner shows it', async () => {
  const see = async (o: Record<string, unknown>) => ((await (await get(`/api/public/i/${(await add(o)).code}`)).json()) as { status: string }).status;
  expect(await see({ due_on: '2026-12-02' })).toBe('unpaid'); expect(await see({ due_on: '2026-12-02', status: 'part', received: 100 })).toBe('part'); expect(await see({ due_on: '2026-12-02', overdue_shown: true })).toBe('overdue');
});
test('opened is written once in 30 minutes, and not for the owner or robots', async () => {
  const v = await add(), url = `/api/public/i/${v.code}`;
  await get(`${url}?preview=1`); for (const a of ['WhatsApp/2.23', 'Slackbot-LinkExpanding 1.0', 'facebookexternalhit/1.1', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'curl/8', '']) await get(url, a); expect(await events(v.id)).toEqual([]);
  await Promise.all([get(url), get(url), get(url, 'Mozilla/5.0 (Linux; Android 14; CUBOT P80)')]); await get(url); expect(await events(v.id)).toEqual(['Opened by Alex Morgan']);
  await db.q(`update invoice.events set at = now() - interval '31 minutes', key = key || 'old' where invoice_id = $1`, [v.id]); await get(url); expect(await events(v.id)).toHaveLength(2);
});
test('the PDF is made once for each revision and downloads with its number', async () => {
  const v = await add(), url = `/api/public/i/${v.code}/pdf`, r = await get(url);
  expect([r.status, r.headers.get('content-type'), r.headers.get('content-disposition')]).toEqual([200, 'application/pdf', `attachment; filename="INVEXS2026${100 + n}.pdf"`]); expect(await r.text()).toContain('%PDF');
  expect((await get(`${url}?ready=1`)).status).toBe(204); await get(url); await get(`/api/invoices/${v.id}/pdf`); expect(print).toHaveBeenCalledTimes(1); expect(await events(v.id)).toEqual(['PDF downloaded by Alex Morgan']); expect([...files.keys()]).toContain(`pdf/${v.id}/1.pdf`);
  await db.q('update invoice.invoices set revision = 2 where id = $1', [v.id]); await makePdf(env, db, v.id); expect(print).toHaveBeenCalledTimes(2); expect((await db.q('select pdf_key, pdf_revision from invoice.invoices where id = $1', [v.id]))[0]).toEqual({ pdf_key: `pdf/${v.id}/2.pdf`, pdf_revision: 2 });
});
test('a busy or broken browser never saves a PDF', async () => {
  const v = await add(); print.mockImplementation(async () => new Response('Rate limit exceeded', { status: 429, headers: { 'retry-after': '7' } }));
  await expect(makePdf(env, db, v.id)).rejects.toMatchObject({ retryAfter: 7 }); const r = await get(`/api/public/i/${v.code}/pdf`); expect([r.status, r.headers.get('retry-after')]).toEqual([503, '7']);
  print.mockImplementation(async () => new Response('Browser time limit exceeded for today', { status: 429 })); await expect(makePdf(env, db, v.id)).rejects.toSatisfy((e) => (e as { retryAfter: number }).retryAfter > 60);
  for (const bad of [new Response('no', { status: 500 }), new Response('<html>')]) { print.mockImplementation(async () => bad); await expect(makePdf(env, db, v.id)).rejects.toThrow('Browser Run'); }
  expect((await db.q('select pdf_key from invoice.invoices where id = $1', [v.id]))[0]).toEqual({ pdf_key: null }); expect(await events(v.id)).toEqual([]); const d = await add({ status: 'draft', number: null }); await expect(makePdf(env, db, d.id)).rejects.toThrow('until it is sent');
});
test('only our own signed link opens the print page, for one invoice and 5 minutes', async () => {
  const v = await add(), k = await signPrint(env, v.code); expect((await get(`/api/public/i/${v.code}?k=${k}`)).status).toBe(200); expect(await events(v.id)).toEqual([]);
  expect((await get(`/api/public/i/${v.code}?k=x.y`)).status).toBe(404); expect(await mayPrint(env, 'other', k)).toBe(false); expect(await mayPrint(env, v.code, await signPrint(env, v.code, Date.now() - 1))).toBe(false);
});
test('a client sees amounts rounded up when the invoice does that', async () => {
  const v = await add({ content: { ...emptyContent(), lines: [{ name: 'SSL', details: [], qty: 1, price: 650 }], roundUp: true } }); expect(await (await get(`/api/public/i/${v.code}`)).json()).toMatchObject({ roundUp: true, lines: [{ price: 650 }] });
});
