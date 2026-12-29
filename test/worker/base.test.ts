import { afterAll, beforeAll, expect, test } from 'vitest';
import { emptyContent } from '../../shared/defaults';
import { defaultTexts } from '../../shared/mail/texts';
import { loadInvoice, loadOrg, loadSettings, newCode } from '../../worker/load';
import { queueMail } from '../../worker/queue';
import { searchPage } from '../../worker/search';
import { testDb } from './db';

let db: Awaited<ReturnType<typeof testDb>>, org: string;
beforeAll(async () => {
  db = await testDb();
  org = (await db.q<{ id: string }>(`insert into invoice.orgs (name, unit, currency) values ('Example Studio','EXS','GBP') returning id`))[0]!.id;
  for (const [n, e] of [['Omar Tanaka', 'omar@example.com'], ['Ava Tanaka', 'ava@example.com'], ['John Doering', 'jd@example.com'], ['John Doe', 'john@example.com'], ['Mary 50%_Off', 'm@example.com']]) await db.q('insert into invoice.people (org_id, name, email) values ($1,$2,$3)', [org, n, e]);
});
afterAll(() => db.close());

const people = (q: string) => searchPage<{ name: string }>(db, { select: 'name', from: 'invoice.people', where: 'org_id = $1', params: [org], column: 'search', name: 'name', order: 'name', q, page: 1, size: 10 }).then((p) => p.rows.map((r) => r.name));

test('search: words in any order, starts of words first, exact names on top', async () => {
  expect(await people('tanaka om')).toEqual(['Omar Tanaka']);
  expect(await people('john doe')).toEqual(['John Doe', 'John Doering']);
  expect(await people('anaka')).toEqual(['Ava Tanaka', 'Omar Tanaka']);
  expect(await people('50%_')).toEqual(['Mary 50%_Off']);
  expect(await people("x' or 1=1 --")).toEqual([]);
});
test('a page past the end shows the last page', async () => {
  const p = await searchPage(db, { select: 'name', from: 'invoice.people', column: 'search', name: 'name', order: 'name', q: '', page: 99, size: 2 });
  expect([p.page, p.total, p.rows.length]).toEqual([3, 5, 1]);
});
test('numbers count up for each organization and year', async () => {
  const take = async (y: number) => (await db.q<{ n: number }>('select invoice.take_number($1,$2) as n', [org, y]))[0]!.n;
  expect([await take(2026), await take(2026), await take(2027)]).toEqual([1, 2, 1]);
  expect((await loadOrg(db, 'exs', '2026-12-29'))?.nextNumber).toBe('INVEXS2026003');
});
test('a new installation has working settings', async () => {
  const s = await loadSettings(db); expect(s.texts.sent.subject).toContain('{{number}}'); expect(s.keys.server).toBeNull();
});
test('an invoice loads with its organization, people and paper; the same email is queued once', async () => {
  const p = (await db.q<{ id: string }>(`select id from invoice.people where name = 'John Doe'`))[0]!.id, people = { to: [p], cc: [], bcc: [] };
  const id = (await db.q<{ id: string }>('insert into invoice.invoices (code, org_id, people, content, texts, currency, total) values ($1,$2,$3,$4,$5,$6,$7) returning id', [newCode(), org, people, { ...emptyContent(), lines: [{ name: 'Design', details: [], qty: 1.5, price: 10001 }] }, defaultTexts, 'GBP', 15002]))[0]!.id;
  const v = await loadInvoice(db, { APP_URL: 'https://x' }, { id });
  expect([v?.status, v?.org?.name, v?.chosen[0]?.name, v?.paper.number, v?.paper.to.person]).toEqual(['draft', 'Example Studio', 'John Doe', 'INVEXS2026003', 'John Doe']);
  const job = { invoiceId: id, kind: 'sent' as const, key: `sent:${id}`, mail: defaultTexts.sent, people };
  expect([await queueMail(db, job), await queueMail(db, job)]).toEqual([true, false]);
});
