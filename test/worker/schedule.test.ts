import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { defaultTexts } from '../../shared/mail/texts';
import { openAlerts } from '../../worker/alerts';
import { planned, runDue } from '../../worker/cron';
import { sendInvoice } from '../../worker/send';
import { dying, every, once, world, type World } from './sending';

let w: World; const start = '2027-01-20T04:00:00Z';
beforeAll(async () => { w = await world(start); }); afterAll(() => w.close());
beforeEach(async () => { w.clock(start); w.sent.length = 0; w.owner.length = 0; for (const t of ['invoices', 'counters', 'told']) await w.db.q(`delete from invoice.${t}`); });
const due = () => runDue(w.db, w.env), at = async (t: string) => { w.clock(t); await due(); };
const begin = async (o: Parameters<World['add']>[0]) => { const id = await w.add({ mode: 'rec', schedule: every(), ...o }); await sendInvoice(w.db, w.env, id); return id; };
const made = async (id: string) => (await w.db.q<{ plan_day: string; issued_on: string; number: string; status: string; due_on: string }>('select plan_day, issued_on, number, status, due_on from invoice.invoices where plan_id = $1 order by plan_day', [id]));

test('a scheduled invoice goes out once, at its time', async () => {
  const id = await begin({ mode: 'later', schedule: once('2027-02-03') }); await at('2027-02-03T03:59:00Z'); expect(w.sent).toHaveLength(0);
  w.clock('2027-02-03T04:00:00Z'); await Promise.all([due(), due()]); await due(); expect(w.sent).toHaveLength(1); expect(await w.row(id)).toMatchObject({ status: 'unpaid', number: 'INVEXS2027001', issued_on: '2027-02-03', due_on: '2027-02-17', next_at: null });
});
test('send it now and the clock at the same moment: one number, one email', async () => {
  const id = await begin({ mode: 'later', schedule: once('2027-02-03') }); w.clock('2027-02-03T04:00:00Z'); await Promise.all([due(), sendInvoice(w.db, w.env, id, { mode: 'now' }), due()]); await due(); expect(w.sent).toHaveLength(1); expect((await w.one('select next from invoice.counters')).next).toBe(2);
});
test('day 31 uses the last day of short months and comes back, also in a leap year', async () => {
  const id = await begin({ schedule: every({ date: '2028-01-01' }) }); for (const d of ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30', '2028-05-31']) { await at(`${d}T03:55:00Z`); await at(`${d}T04:00:00Z`); await due(); }
  expect((await made(id)).map((x) => [x.plan_day, x.issued_on, x.number])).toEqual([['2028-01-31', 1], ['2028-02-29', 2], ['2028-03-31', 3], ['2028-04-30', 4], ['2028-05-31', 5]].map(([d, n]) => [d, d, `INVEXS202800${n}`])); expect(w.sent).toHaveLength(5); expect(await w.row(id)).toMatchObject({ status: 'recurring', runs: 5, number: null, next_at: '2028-06-30T04:00:00.000Z' });
});
test('it copies its own content, texts and people, and later changes in Settings change nothing', async () => {
  const id = await begin({ cc: [w.cc], content: { po: 'PO-1', issueDate: '2026-12-01' }, texts: { sent: { ...defaultTexts.sent, subject: 'Mine {{number}} for {{month}}' } } }); await w.db.q(`insert into invoice.settings (part, value) values ('texts', $1)`, [{ sent: { ...defaultTexts.sent, subject: 'NEW' } }]);
  await w.db.q('update invoice.invoices set first_texts = $2 where id = $1', [id, defaultTexts]); await at('2027-01-31T04:00:00Z'); await at('2027-02-28T04:00:00Z'); expect(w.sent.map((m) => m.Subject)).toEqual(['Mine INVEXS2027001 for January', 'Mine INVEXS2027002 for February']); expect(w.sent[0]!.Cc).toContain('priya'); await w.db.q(`delete from invoice.settings where part = 'texts'`);
  const v = await w.one('select * from invoice.invoices where plan_id = $1', [id]); expect(v.content).toMatchObject({ po: 'PO-1', issueDate: null, lines: [{ price: 85000 }] }); expect(v.first_texts).toEqual(defaultTexts); expect(await w.events(id)).toContain('INVEXS2027001 is on its way, for 31 January 2027');
});
test('it stops after its count or its last day', async () => {
  const a = await begin({ schedule: every({ stop: { kind: 'count', count: 2 } }) }), b = await begin({ schedule: every({ stop: { kind: 'date', date: '2027-03-01' } }) }), c = await begin({ schedule: every({ date: '2027-01-21', rule: { kind: 'weeks', every: 2 }, stop: { kind: 'count', count: 1 } }) });
  for (const d of ['01-21', '01-31', '02-28', '03-31', '04-30']) await at(`2027-${d}T04:00:00Z`);
  for (const id of [a, b]) expect((await made(id)).map((x) => x.plan_day)).toEqual(['2027-01-31', '2027-02-28']); expect(await made(c)).toHaveLength(1); for (const id of [a, b, c]) expect(await w.row(id)).toMatchObject({ status: 'recurring', next_at: null });
  expect((await w.events(a)).at(-1)).toBe('Finished: all 2 went out'); expect((await w.events(b)).at(-1)).toBe('Finished: the last day was 28 Feb'); await expect(sendInvoice(w.db, w.env, await w.add({ mode: 'rec', schedule: every({ stop: { kind: 'date', date: '2027-01-25' } }) }))).rejects.toThrow(/^Invoice settings: /);
});
test('after three months without the app only the newest missed one goes out', async () => {
  const id = await begin({}); await at('2027-05-10T08:00:00Z'); await due(); expect(await made(id)).toMatchObject([{ plan_day: '2027-04-30', issued_on: '2027-04-30', due_on: '2027-05-24' }]); expect(w.sent).toHaveLength(1);
  const missed = 'Missed while the app was not running: 31 January 2027, 28 February 2027, 31 March 2027. Only the one for 30 April 2027 went out.'; expect(await w.events(id)).toContain(missed); expect(await w.row(id)).toMatchObject({ runs: 1, next_at: '2027-05-31T04:00:00.000Z' });
  expect((await openAlerts(w.db)).map((a) => a.kind)).toEqual(['missed']); expect(w.owner).toHaveLength(1); w.clock(60 * 24 * 15); expect(await openAlerts(w.db)).toEqual([]);
  const daily = await begin({ schedule: every({ date: '2027-06-01', rule: { kind: 'days', every: 1 } }) }); await at('2027-09-01T03:00:00Z'); expect((await made(daily)).map((x) => x.plan_day)).toEqual(['2027-08-31']); expect((await w.events(daily)).find((e) => e.startsWith('Missed'))).toContain('and 51 more');
});
test('a late one never goes past the last day', async () => {
  const id = await begin({ schedule: every({ stop: { kind: 'date', date: '2027-03-15' } }) }); await at('2027-07-01T04:00:00Z'); expect((await made(id)).map((x) => x.plan_day)).toEqual(['2027-02-28']); expect(await w.row(id)).toMatchObject({ next_at: null });
});
test('paused does nothing', async () => {
  const id = await begin({}); await w.db.q('update invoice.invoices set paused = true where id = $1', [id]); await at('2027-03-31T05:00:00Z'); expect(await made(id)).toEqual([]); expect(await openAlerts(w.db)).toEqual([]);
  const { nextSend } = await import('../../shared/ready'), v = await w.row(id); expect(nextSend(v.schedule, { runs: v.runs })).toBe('2027-04-30');
});
test('the clock time stays the same when summer time starts', async () => {
  const id = await begin({ schedule: every({ date: '2027-03-27', zone: 'Europe/London', rule: { kind: 'days', every: 1 } }) }); for (const [t, n] of [['2027-03-27T10:00:00Z', 1], ['2027-03-28T08:59:00Z', 1], ['2027-03-28T09:00:00Z', 2], ['2027-03-29T09:00:00Z', 3]] as const) { await at(t); expect((await made(id)).length, t).toBe(n); }
  const night = await begin({ mode: 'later', schedule: once('2027-10-31', { zone: 'Europe/London', time: '01:30' }) }); await at('2027-10-31T00:30:00Z'); await at('2027-10-31T01:30:00Z'); expect(w.sent.filter((m) => m.Metadata!.invoice === night)).toHaveLength(1);
});
test('when it can\'t go out it is kept, the owner is told once, and it goes out after the fix', async () => {
  const id = await begin({}), one = await begin({ mode: 'later', schedule: once('2027-01-31') }); await w.db.q('update invoice.people set hidden = true where id = $1', [w.alex]); await at('2027-01-31T04:00:00Z'); for (let i = 0; i < 6; i++) { w.clock(5); await due(); }
  expect(w.sent).toHaveLength(0); expect(await w.row(id)).toMatchObject({ status: 'recurring', runs: 0, problem: expect.stringMatching(/^Client: /) }); expect(await made(id)).toEqual([]); expect(await w.db.q('select * from invoice.counters')).toEqual([]); expect(w.owner).toHaveLength(1);
  expect((await openAlerts(w.db)).map((a) => [a.kind, a.link])).toEqual(expect.arrayContaining([['planned', `/invoices/${id}/edit`], ['planned', `/invoices/${one}/edit`]])); expect((await w.events(id)).filter((e) => e.startsWith('Could not go out'))).toHaveLength(1);
  await w.db.q('update invoice.people set hidden = false'); w.clock(15); await due(); await due(); expect(w.sent).toHaveLength(2); expect(await made(id)).toHaveLength(1); expect(await openAlerts(w.db)).toEqual([]);
});
test('a change by the owner makes it try again at once', async () => {
  const id = await begin({}); await w.db.q('update invoice.people set hidden = true where id = $1', [w.alex]); await at('2027-01-31T04:00:00Z'); await w.db.q('update invoice.people set hidden = false'); w.clock(1); await due(); expect(w.sent).toHaveLength(0);
  await w.db.q(`update invoice.invoices set updated_at = updated_at + interval '1 second' where id = $1`, [id]); expect(await openAlerts(w.db)).toEqual([]); await due(); expect(w.sent).toHaveLength(1);
});
test('a crash at any step makes neither two invoices nor none', async () => {
  for (let n = 0; ; n++) {
    w.clock('2027-01-20T04:00:00Z'); await w.db.q('delete from invoice.invoices'); w.sent.length = 0; const id = await begin({}); w.clock('2027-01-31T04:00:00Z'); const d = dying(w.db, n); await planned(d.db, w.env).catch(() => {});
    w.clock(16); await due(); w.clock(5); await due(); expect(await made(id), `step ${n}`).toHaveLength(1); expect(w.sent, `step ${n}`).toHaveLength(1); expect(await w.row(id)).toMatchObject({ runs: 1, next_at: '2027-02-28T04:00:00.000Z' }); if (!d.died()) { expect(n).toBeGreaterThan(20); break; }
  }
}, 60000);
test('many at the same time all go out, a few in each run', async () => {
  const ids: string[] = []; for (let i = 0; i < 8; i++) ids.push(await begin({})); w.clock('2027-01-31T04:00:00Z'); for (let i = 0; i < 4; i++) { await due(); w.clock(5); } expect(new Set(w.sent.map((m) => m.Subject)).size).toBe(8); expect(w.sent).toHaveLength(8);
});
test('an invoice planned for just before midnight keeps its day, its year and its number', async () => {
  w.clock('2026-12-31T17:58:00Z'); const id = await w.add({ mode: 'later', schedule: once('2026-12-31', { time: '23:59' }) }); await sendInvoice(w.db, w.env, id); w.clock('2026-12-31T18:03:00Z'); await planned(w.db, w.env);
  expect(await w.row(id)).toMatchObject({ number: expect.stringMatching(/2026\d{3}$/), issued_on: '2026-12-31', due_on: '2027-01-14' });
});
