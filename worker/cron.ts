import { addDays, at, dayAfter, dayOf, daysBetween, long, short, todayIn } from '../shared/dates';
import { nextSend } from '../shared/ready';
import type { Day, Schedule, Settings } from '../shared/types';
import { tellOwner } from './alerts';
import { one, type Db } from './db';
import { recover, work } from './deliver';
import type { Env } from './env';
import { Oops } from './http';
import { loadSettings, newCode, type InvoiceDb } from './load';
import { addEvent, lockInvoice } from './queue';
import { saveRates } from './rates';
import { issue } from './send';

/** Runs every 5 minutes: sends what is due. Only a few each time, to stay inside the free plan; the rest follows with the next run. */
export async function runDue(db: Db, env: Env): Promise<void> {
  // A problem in one step never stops the others.
  for (const step of [(d: Db) => saveRates(d), recover, planned, (d: Db, e: Env) => work(d, e, { most: 4, wait: true }), tellOwner]) try { await step(db, env); } catch (e) { console.error('run', e); }
}

const due = (now: string) => `status in ('scheduled','recurring') and not paused and next_at <= ${now} and (problem is null or problem_for <> updated_at or problem_at <= ${now}::timestamptz - interval '15 minutes')`;
/** Scheduled and recurring invoices whose time has come. */
export async function planned(db: Db, env: Env): Promise<void> {
  const now = new Date().toISOString(), rows = await db.q<{ id: string }>(`select id from invoice.invoices where ${due('$1')} order by next_at limit 3`, [now]); if (!rows.length) return;
  const s = await loadSettings(db);
  for (const { id } of rows) try {
    await db.tx(async (t) => {
      // Another run may have it, or the owner stopped it just now.
      const v = await one<InvoiceDb>(t, `select * from invoice.invoices where id = $1 and ${due('$2')} for no key update skip locked`, [id, now]); if (!v) return;
      if (v.status === 'recurring' && v.schedule?.rule) return repeat(t, env, v, v.schedule, s);
      // A run a few minutes after midnight still uses the planned day. Only one that is days late gets the day of today.
      const zone = v.schedule?.zone ?? s.sending.zone, day = dayOf(v.next_at!, zone), today = todayIn(zone);
      await issue(t, env, v, s, { mode: 'now', day: v.content.issueDate ?? (daysBetween(day, today) > 1 ? today : day) });
    });
  } catch (e) { await problem(db, id, now, e instanceof Oops ? e.message : 'Something went wrong in the app'); if (!(e instanceof Oops)) console.error('planned', id, e); }
}
/** Nothing is lost: the invoice stays as it is and is tried again every 15 minutes, or at once after the owner changed it. */
const problem = (db: Db, id: string, now: string, why: string) => db.tx(async (t) => {
  const v = await lockInvoice(t, id, `and status in ('scheduled','recurring')`); if (!v) return;
  await t.q('update invoice.invoices set problem = $2, problem_at = $3, problem_for = updated_at where id = $1', [id, why, now]);
  await addEvent(t, id, `Could not go out: ${why}`, `problem:${id}:${v.next_at}:${why}`);
});

const some = 40, listed = (days: Day[]) => days.slice(0, some).map(long).join(', ') + (days.length > some ? ` and ${days.length - some} more` : '');
/**
 * Makes and sends the invoice for its day, and sets the next day. After a long break only the newest missed one goes out.
 * When its day is still to come, the owner sends it early: it is dated today, and that day is done. With `extra` it
 * is one more, for today, and the planned day stays.
 */
export async function repeat(t: Db, env: Env, v: InvoiceDb, w: Schedule, s: Settings, extra = false) {
  const rule = w.rule!, today = todayIn(w.zone), last = Date.parse(at(today, w.time, w.zone)) <= Date.now() ? today : addDays(today, -1), days = [extra ? today : dayOf(v.next_at!, w.zone)];
  for (let d = dayAfter(rule, days[0]!); !extra && d <= last && !(w.stop.kind === 'date' && d > w.stop.date); d = dayAfter(rule, d)) days.push(d);
  const day = days.pop()!, id = (await one<{ id: string }>(t, `insert into invoice.invoices (code, org_id, people, content, texts, currency, total, plan_id, plan_day, first_texts) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,(select first_texts from invoice.invoices where id = $8)) on conflict (plan_id, plan_day) do nothing returning id`,
    [newCode(), v.org_id, v.people, { ...v.content, issueDate: null }, v.texts, v.currency, v.total, v.id, day]))?.id;
  if (extra && !id) throw new Oops('One went out for today already');
  let runs = v.runs;
  if (id) {
    runs++; await addEvent(t, id, 'Made by a recurring invoice');
    // One that goes out days late still gives the client the full time to pay.
    const number = await issue(t, env, (await lockInvoice(t, id))!, s, { mode: 'now', day: day > today ? today : day, due: addDays(day > today || daysBetween(day, today) > 1 ? today : day, v.content.terms) });
    await addEvent(t, v.id, `${number} is on its way, for ${long(day)}`);
  }
  if (days.length) await addEvent(t, v.id, `Missed while the app was not running: ${listed(days)}. Only the one for ${long(day)} went out.`, `missed:${v.id}:${day}`);
  const next = nextSend(w, { last: extra ? addDays(dayOf(v.next_at!, w.zone), -1) : day, runs });
  await t.q('update invoice.invoices set runs = $2, next_at = $3, problem = null, updated_at = now() where id = $1', [v.id, runs, next && at(next, w.time, w.zone)]);
  if (!next) await addEvent(t, v.id, w.stop.kind === 'count' ? `Finished: all ${w.stop.count} went out` : `Finished: the last day was ${short(day)}`);
}
