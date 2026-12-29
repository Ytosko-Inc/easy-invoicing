import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { runDue } from '../../worker/cron';
import { Oops, type App } from '../../worker/http';
import actions from '../../worker/routes/actions';
import { sendInvoice } from '../../worker/send';
import type { Invoice } from '../../shared/types';
import { every, world, type World } from './sending';

let w: World; const start = '2027-01-28T09:00:00Z';
beforeAll(async () => { w = await world(start); }); afterAll(() => w.close());
beforeEach(async () => { w.clock(start); w.sent.length = 0; for (const t of ['invoices', 'counters', 'told']) await w.db.q(`delete from invoice.${t}`); });
const app = new Hono<App>().use(async (c, next) => { c.set('db', w.db); await next(); }).route('/', actions); app.onError((e, c) => c.json({ error: e.message }, e instanceof Oops ? e.status : 500));
type Answer = { done: number; why?: string; invoice?: Invoice; error?: string };
const early = async (ids: string | string[], day?: string, id: string = crypto.randomUUID(), extra = false) => (await (await app.request('/api/invoices/actions', { method: 'POST', body: JSON.stringify({ id, ids: [ids].flat(), action: 'early', day, extra }) }, w.env)).json()) as Answer;
const due = () => runDue(w.db, w.env), at = async (t: string) => { w.clock(t); await due(); };
const begin = async (o: Parameters<World['add']>[0] = {}) => { const id = await w.add({ mode: 'rec', schedule: every({ date: '2027-01-28', rule: { kind: 'month', day: 29 } }), ...o }); await sendInvoice(w.db, w.env, id); return id; };
const made = (id: string) => w.db.q<{ plan_day: string; issued_on: string; due_on: string }>('select plan_day, issued_on, due_on from invoice.invoices where plan_id = $1 order by plan_day', [id]);

test('tomorrow’s goes out now, next month is on time, and the one after goes out 2 days early', async () => {
  const id = await begin(); expect((await w.row(id)).next_at).toContain('2027-01-29');
  expect(await early(id, '2027-01-29')).toMatchObject({ done: 1, invoice: { status: 'recurring', nextAt: '2027-02-28T04:00:00.000Z' } }); await due(); expect(w.sent).toHaveLength(1);
  await at('2027-01-29T04:00:00Z'); await at('2027-02-27T04:00:00Z'); expect(w.sent).toHaveLength(1);
  await at('2027-02-28T04:00:00Z'); await due(); expect(w.sent).toHaveLength(2);
  w.clock('2027-03-27T06:00:00Z'); expect((await early(id, '2027-03-29')).invoice!.nextAt).toContain('2027-04-29'); await due(); expect(w.sent).toHaveLength(3);
  await at('2027-03-29T04:00:00Z'); expect(w.sent).toHaveLength(3); await at('2027-04-29T04:00:00Z'); await due(); expect(w.sent).toHaveLength(4);
  expect(await made(id)).toEqual([['01-29', '01-28', '02-11'], ['02-28', '02-28', '03-14'], ['03-29', '03-27', '04-10'], ['04-29', '04-29', '05-13']].map(([plan_day, issued_on, due_on]) => ({ plan_day: `2027-${plan_day}`, issued_on: `2027-${issued_on}`, due_on: `2027-${due_on}` })));
  expect((await w.row(id)).runs).toBe(4); expect((await w.events(id)).filter((e) => e.includes('early'))).toEqual(['Sent early, in place of 29 Jan. The next one goes out 28 Feb 2027.', 'Sent early, in place of 29 Mar. The next one goes out 29 Apr 2027.']);
});
test('a double click, a second tab and the clock never send it twice', async () => {
  const id = await begin(), click = crypto.randomUUID(); await early(id, '2027-01-29', click); expect((await early(id, '2027-01-29', click)).done).toBe(1); expect(await early(id, '2027-01-29')).toMatchObject({ done: 0, why: expect.stringContaining('already') }); expect(await made(id)).toHaveLength(1);
  w.clock('2027-02-28T04:00:00Z'); await Promise.all([due(), early(id, '2027-02-28'), due()]); await due(); expect(await made(id)).toHaveLength(2); expect(w.sent).toHaveLength(2); expect((await w.row(id)).next_at).toContain('2027-03-29');
  expect((await early(id)).error).toContain('not understood'); expect((await early([id, crypto.randomUUID()], '2027-03-29')).error).toBeTruthy();
});
test('it counts for "stop after", and a finished or paused one can not do it', async () => {
  const id = await begin({ schedule: every({ date: '2027-01-28', rule: { kind: 'month', day: 29 }, stop: { kind: 'count', count: 1 } }) }); expect((await early(id, '2027-01-29')).invoice).toMatchObject({ status: 'recurring', nextAt: null });
  expect(await w.events(id)).toContain('Finished: all 1 went out'); expect((await early(id, '2027-01-29')).done).toBe(0);
  const p = await begin(); await w.db.q('update invoice.invoices set paused = true where id = $1', [p]); expect((await early(p, '2027-01-29')).why).toContain('paused'); expect((await early(await w.add(), '2027-01-29')).done).toBe(0);
});
test('when it can not go out nothing changes, and stopping and starting again does not repeat the early one', async () => {
  const id = await begin(); await w.db.q('update invoice.people set hidden = true where id = $1', [w.alex]); const no = await early(id, '2027-01-29'); await w.db.q('update invoice.people set hidden = false where id = $1', [w.alex]);
  expect(no).toMatchObject({ done: 0, why: expect.stringContaining('Client') }); expect(await w.row(id)).toMatchObject({ runs: 0, status: 'recurring' }); expect(await made(id)).toHaveLength(0);
  await early(id, '2027-01-29'); await w.db.q(`update invoice.invoices set status = 'draft', next_at = null, runs = 0 where id = $1`, [id]); await sendInvoice(w.db, w.env, id); expect((await w.row(id)).next_at).toContain('2027-02-28');
});
const more = (id: string, day: string) => early(id, day, undefined, true);
test('started a day after its day: one goes out now, and next month is still on time', async () => {
  w.clock('2026-12-30T09:00:00Z'); const id = await begin({ schedule: every({ date: '2026-12-29', rule: { kind: 'month', day: 29 } }) }); expect((await more(id, '2027-01-29')).invoice!.nextAt).toContain('2027-01-29'); await due(); expect(w.sent).toHaveLength(1);
  expect((await more(id, '2027-01-29')).why).toContain('already'); expect(await made(id)).toMatchObject([{ plan_day: '2026-12-30', issued_on: '2026-12-30', due_on: '2027-01-13' }]); expect(await w.events(id)).toContain('Sent one more. The next one goes out 29 Jan 2027.');
  await at('2027-01-29T04:00:00Z'); await due(); expect(w.sent).toHaveLength(2); expect((await w.row(id))).toMatchObject({ runs: 2, next_at: expect.stringContaining('2027-02-28') });
});
test('one more keeps a skipped day skipped, counts for "stop after", and is refused on the day itself', async () => {
  const rule = { kind: 'month' as const, day: 29 }, id = await begin({ schedule: every({ date: '2027-01-28', rule, stop: { kind: 'count', count: 2 } }) }); await w.db.q(`update invoice.invoices set next_at = '2027-02-28T04:00:00Z' where id = $1`, [id]);
  expect((await more(id, '2027-02-28')).invoice!.nextAt).toContain('2027-02-28'); w.clock('2027-02-05T04:00:00Z'); expect((await more(id, '2027-02-28')).invoice!.nextAt).toBeNull();
  w.clock('2027-01-29T03:00:00Z'); const b = await begin(); expect((await more(b, '2027-01-29')).why).toContain('goes out today'); expect(await made(b)).toHaveLength(0);
});
