import { readFileSync, readdirSync } from 'node:fs';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { runDue } from '../../worker/cron';
import { connect } from '../../worker/db';
import { work } from '../../worker/deliver';
import { report } from '../../worker/routes/webhook';
import { sendInvoice } from '../../worker/send';
import { correction, every, once, world, type World } from './sending';

/**
 * Many things at once on a real Postgres, because the one in memory does one transaction at a time. It makes its own database and removes it:
 *   REAL_DB=postgresql://postgres:postgres@127.0.0.1:54322/postgres npx vitest run test/worker/locks.test.ts
 */
const url = process.env.REAL_DB ?? '', name = `sending_test_${process.pid}`;
describe.skipIf(!url)('on a real Postgres', () => {
  let w: World, pools: ReturnType<typeof connect>[], errors: ReturnType<typeof vi.spyOn>; const now = '2027-01-31T04:00:00Z';
  const admin = async (text: string) => { const sql = postgres(url, { max: 1, onnotice: () => {} }); try { await sql.unsafe(text); } finally { await sql.end(); } };
  beforeAll(async () => {
    await admin(`create database ${name}`); const own = Object.assign(new URL(url), { pathname: `/${name}` }).href, sql = postgres(own, { max: 1, onnotice: () => {} });
    for (const f of readdirSync('db').filter((x) => x.endsWith('.sql')).sort()) await sql.unsafe(readFileSync(`db/${f}`, 'utf8')); await sql.end();
    pools = Array.from({ length: 6 }, () => connect(own)); w = await world(now, { ...pools[0]!.db, close: async () => {} });
  });
  afterAll(async () => { await w?.close(); await Promise.all(pools.map((p) => p.end())); await admin(`drop database if exists ${name} with (force)`); });
  beforeEach(async () => { errors = vi.spyOn(console, 'error'); errors.mockClear(); await w.db.q(`insert into invoice.rates values ('2027-01-31', '{}') on conflict do nothing`); w.clock(now); w.sent.length = 0; await w.db.q('delete from invoice.invoices'); await w.db.q('delete from invoice.counters'); });
  const pool = (i: number) => pools[i % pools.length]!.db, many = <T,>(n: number, fn: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => fn(i))), run = (i: number, most = 50) => work(pool(i), w.env, { most }), twice = () => { const seen = w.sent.map((m) => m.Metadata!.job); return seen.length - new Set(seen).size; };

  test('30 clicks at once: one number, one email', async () => {
    const id = await w.add(), all = await many(30, (i) => sendInvoice(pool(i), w.env, id)); await many(6, run);
    expect(new Set(all.map((v) => v.number)).size).toBe(1); expect(w.sent).toHaveLength(1); expect((await w.one('select next from invoice.counters')).next).toBe(2);
  });
  test('30 invoices at once: 30 numbers without a gap, 6 runs send each once', async () => {
    const ids: string[] = []; for (let i = 0; i < 30; i++) ids.push(await w.add()); const all = await many(30, (i) => sendInvoice(pool(i), w.env, ids[i]!));
    expect(all.map((v) => v.number).sort()).toEqual(ids.map((_, i) => `INVEXS2027${String(i + 1).padStart(3, '0')}`)); await many(12, (i) => run(i)); expect(w.sent).toHaveLength(30); expect(twice()).toBe(0); expect(errors).not.toHaveBeenCalled();
  });
  test('6 clocks at once and the owner pressing "Send it now": everything once', async () => {
    const ids: string[] = []; for (let i = 0; i < 3; i++) { const id = await w.add(i === 1 ? { mode: 'rec', schedule: every() } : { mode: 'later', schedule: once('2027-01-31') }); w.clock('2027-01-30T04:00:00Z'); await sendInvoice(w.db, w.env, id); ids.push(id); }
    w.clock(now); await Promise.all([...Array.from({ length: 6 }, (_, i) => runDue(pool(i), w.env)), ...[0, 2].map((k) => sendInvoice(pool(k + 1), w.env, ids[k]!, { mode: 'now' }))]); await run(0); expect(w.sent).toHaveLength(3); expect(twice()).toBe(0); expect((await w.db.q('select 1 from invoice.invoices where plan_id = $1', [ids[1]])).length).toBe(1); expect((await w.one('select next from invoice.counters')).next).toBe(4); expect(errors).not.toHaveBeenCalled();
  });
  test('a correction in the middle of sending: the new version goes out once, the old one never after it', async () => {
    for (let i = 0; i < 25; i++) {
      const id = await w.add(), v = await sendInvoice(w.db, w.env, id); w.sent.length = 0;
      await Promise.all([run(1), new Promise((r) => setTimeout(r, i * 2)).then(() => sendInvoice(pool(2), w.env, id, { correction: correction(v, { lines: [{ name: 'Website design', details: [], qty: 1, price: 90000 }] }) })), run(3)]); await run(4);
      const totals = w.sent.map((m) => (m.TextBody.includes('£900.00') ? 'new' : 'old')); expect(totals.filter((x) => x === 'new'), `try ${i}: ${totals}`).toHaveLength(1); expect(totals.at(-1)).toBe('new'); expect(totals.length).toBeLessThan(3);
    }
    expect(errors).not.toHaveBeenCalled();
  });
  test('reports while the answer is being saved: no deadlock, one line each', async () => {
    const ids: string[] = []; for (let i = 0; i < 20; i++) { ids.push(await w.add()); await sendInvoice(w.db, w.env, ids[i]!); } const real = globalThis.fetch, reports: Promise<void>[] = [];
    globalThis.fetch = async (...x: Parameters<typeof fetch>) => { const r = await real(...x), { MessageID } = await r.clone().json() as { MessageID: string }, Metadata = w.sent.at(-1)!.Metadata; for (let k = 0; k < 3; k++) reports.push(report(pool(k + 3), { RecordType: 'Delivery', MessageID, Recipient: 'alex@example.com', DeliveredAt: now, Metadata })); return r; };
    await many(6, (i) => run(i)); await Promise.all(reports); globalThis.fetch = real; expect(w.sent).toHaveLength(20); expect(errors).not.toHaveBeenCalled();
    for (const id of ids) expect((await w.events(id)).slice(1).sort()).toEqual(['Delivered to Alex Morgan', 'Sent to Alex Morgan']);
  });
});
