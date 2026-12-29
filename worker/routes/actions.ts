import { nameOf } from '../../shared/defaults';
import { mailStop, payment, standing } from '../../shared/act';
import { addDays, at, dayAfter, dayOf, isDay, nice, short, todayIn } from '../../shared/dates';
import { clean } from '../../shared/mail/clean';
import { mailProblem, mailValues } from '../../shared/mail/values';
import { money } from '../../shared/money';
import { forClient } from '../../shared/paper';
import { can, statusName } from '../../shared/status';
import type { Day, Mail, MailKind, Settings } from '../../shared/types';
import { repeat } from '../cron';
import { one, type Db } from '../db';
import type { Env } from '../env';
import { Oops, body, isEmail, isId, need, routes, str } from '../http';
import { loadInvoice, loadMethod, loadSettings, peopleByIds, shownStatus, type InvoiceDb } from '../load';
import { addEvent, queueMail } from '../queue';
import { ratesOn } from '../rates';
import { kick, sendInvoice } from '../send';

const r = routes();
export default r;

/**
 * What the browser sends. `id` is made for each click, so the same click twice changes nothing twice. `day` is the next day of a recurring invoice: it goes out early, or with `extra` one more goes out today. `received` is the amount
 * the page showed; when it is another by now, a second tab was faster. `mail` is the text, 'own' for each invoice's own text, or null for no email.
 */
type Ask = {
  id: string | null; received?: number; mail: Mail | 'own' | null; date: Day; amount?: number; methodId: string | null; full: boolean; email: string; on?: boolean; day?: Day; extra: boolean;
};
type Result = { text: string; sent?: true; mail?: { kind: MailKind; key: string; amount?: number } };
type Run = (t: Db, v: InvoiceDb, x: Ask, s: Settings, env: Env) => Promise<Result>;

const top = 1e13, minute = () => Math.floor(Date.now() / 6e4);
/** Changes the invoice. `seen` means the client can see the change, so the PDF is made again. */
const set = (t: Db, id: string, values: Partial<InvoiceDb>, seen = true) => {
  const k = Object.keys(values);
  return t.q(`update invoice.invoices set ${k.map((c, i) => `${c} = $${i + 2}, `).join('')}revision = revision + ${seen ? 1 : 0}, updated_at = now() where id = $1`, [id, ...Object.values(values)]);
};
/** Takes back emails that did not go out yet. One that was handed to Postmark can't be stopped. */
const unqueue = async (t: Db, id: string, where: string, params: unknown[] = []) => (await t.q(`delete from invoice.jobs where invoice_id = $1 and (state = 'waiting' or (state = 'working' and handed_at is null)) and ${where} returning id`, [id, ...params])).length > 0;

/** Puts the invoice where its payments say it is. */
async function settle(t: Db, v: InvoiceDb) {
  const now = standing(v.total, await t.q<{ on_date: Day; amount: number; fee: number }>('select on_date, amount, fee from invoice.payments where invoice_id = $1 order by created_at, id', [v.id]));
  // An invoice that was sent as paid has no due day. It gets one when that payment is undone.
  const open = v.paid_first && now.status === 'unpaid' ? { paid_first: null, due_on: addDays(v.issued_on!, v.content.terms) } : {};
  await set(t, v.id, { status: now.status, received: now.received, paid_on: now.paidOn, refunded_on: now.refundedOn, ...open });
}
const pay = (t: Db, v: InvoiceDb, x: Ask, amount: number, fee = 0) => one<{ id: string }>(t, `insert into invoice.payments (invoice_id, on_date, amount, fee, method_id, rates, created_at)
  values ($1,$2,$3,$4,$5,${ratesOn('$2')}, clock_timestamp()) returning id`, [v.id, x.date, amount, fee, x.methodId ?? v.content.methodId]);
const onDay = (x: Ask, s: Settings) => (x.date === s.today ? '' : ` on ${nice(x.date)}`);
const mailed = (x: Ask, v: InvoiceDb) => x.mail !== null && !(x.mail === 'own' && (v.no_email || v.bounced));

/** The next day of a recurring invoice that is still to come, or null when it has ended. */
function nextTime(v: InvoiceDb, from: Day): string | null {
  const { rule, stop, time, zone } = v.schedule!, now = new Date().toISOString(); if (!rule) return null;
  for (let d = from; ; d = dayAfter(rule, d)) {
    if (stop.kind === 'date' && d > stop.date) return null;
    const when = new Date(at(d, time, zone)).toISOString(); if (when > now) return when;
  }
}
const nextDay = (v: InvoiceDb, iso = v.next_at) => (iso ? dayOf(iso, v.schedule!.zone) : null);

/** The person whose address did not work gets the right one, for this invoice and the next ones. */
async function correct(t: Db, v: InvoiceDb, email: string) {
  const p = (await peopleByIds(t, v.people)).find((x) => x.email.toLowerCase() === v.bounced?.toLowerCase());
  if (!p || p.email.toLowerCase() === email.toLowerCase()) return '';
  const other = await one<{ id: string }>(t, 'select id from invoice.people where org_id = $1 and not hidden and lower(email) = lower($2)', [v.org_id, email]);
  if (!other) await t.q('update invoice.people set email = $2 where id = $1', [p.id, email]);
  else {
    // Someone in the organization has this address already, so that person takes the place. Nobody is in the list twice.
    const swap = (col: string) => `(select jsonb_object_agg(k, (select coalesce(jsonb_agg(x order by n), '[]') from (select x, min(n) as n from (select case when e = $2 then $3 else e end as x, n from jsonb_array_elements_text(l) with ordinality y(e, n)) z group by x) u)) from jsonb_each(${col}) j(k, l))`;
    await t.q(`update invoice.invoices set people = ${swap('people')} where id = $1`, [v.id, p.id, other.id]);
    await t.q(`update invoice.orgs set last_people = ${swap('last_people')} where id = $1`, [v.org_id, p.id, other.id]);
  }
  await addEvent(t, v.id, `Address changed from ${v.bounced} to ${email}`);
  return email;
}

const actions: Record<'paid' | 'undo' | 'refund' | 'remind' | 'again' | 'overdue' | 'cancel' | 'stop' | 'pause' | 'early' | 'skip', Run> = {
  async paid(t, v, x, s) {
    const left = Math.max(0, v.total - v.received), amount = x.amount ?? left, { paid, fee } = payment(left, amount, x.full), m = (n: number) => money(n, v.currency);
    const p = amount ? await pay(t, v, x, amount, fee) : null;
    if (p) await settle(t, v); else await set(t, v.id, { status: 'paid', paid_on: x.date }); // an invoice of 0 has nothing to receive
    if (paid) await unqueue(t, v.id, `kind = 'remind'`);
    const kind = paid ? 'paid' : 'part', mail = mailed(x, v);
    return { text: `${m(amount)} received${onDay(x, s)}${paid ? ', paid in full' : `, ${m(left - amount)} left`}${fee ? `, ${m(fee)} counted as bank fees` : ''}${mail ? ', with email' : ', no email'}`, mail: mail ? { kind, key: `${kind}:${p?.id ?? v.id}`, amount: paid ? undefined : amount } : undefined };
  },
  async undo(t, v) {
    const p = need(await one<{ id: string; amount: number }>(t, 'select id, amount from invoice.payments where invoice_id = $1 order by created_at desc, id desc limit 1', [v.id]), 'The payment');
    await t.q('delete from invoice.payments where id = $1', [p.id]); await settle(t, v);
    const stopped = await unqueue(t, v.id, 'key in ($2, $3)', [`paid:${p.id}`, `part:${p.id}`]);
    return { text: `${p.amount > 0 ? 'Payment' : 'Refund'} of ${money(Math.abs(p.amount), v.currency)} undone${stopped ? ', its email was stopped' : ''}` };
  },
  async refund(t, v, x, s) {
    if (!x.amount) throw new Oops('Write the amount you gave back');
    if (x.amount > v.received) throw new Oops(`You can give back up to ${money(v.received, v.currency)}`);
    await pay(t, v, x, -x.amount); await settle(t, v);
    return { text: `${money(x.amount, v.currency)} refunded${onDay(x, s)}` };
  },
  async remind(t, v, _x, s) {
    if (v.bounced) throw new Oops(`${v.bounced} does not accept email. Correct the address first.`);
    // After the due day the client sees Overdue from now on.
    if (v.due_on && v.due_on < s.today && !v.overdue_shown) await set(t, v.id, { overdue_shown: true });
    return { text: 'Reminder sent', mail: { kind: 'remind', key: `remind:${v.id}:${minute()}` } };
  },
  async again(t, v, x) {
    const wrong = v.bounced && !x.email && (await peopleByIds(t, v.people)).some((p) => p.email.toLowerCase() === v.bounced!.toLowerCase());
    if (wrong) throw new Oops(`${v.bounced} does not accept email. Correct the address first.`);
    if (v.bounced && x.email) await correct(t, v, x.email);
    await set(t, v.id, { bounced: null, no_email: false }, false);
    const kind = v.paid_first ? 'pre' : v.status === 'paid' ? 'paid' : 'sent';
    return { text: v.no_email ? 'Sent by email' : 'Sent again', mail: { kind, key: `again:${v.id}:${minute()}${x.email && `:${x.email.toLowerCase()}`}` } };
  },
  async overdue(t, v, x) {
    const on = x.on ?? !v.overdue_shown; await set(t, v.id, { overdue_shown: on }, on !== v.overdue_shown);
    return { text: on ? 'Shown as overdue' : 'No longer shown as overdue' };
  },
  async cancel(t, v, x, s) {
    await set(t, v.id, { status: 'cancelled', cancelled_on: s.today }); await unqueue(t, v.id, `kind in ('sent', 'remind')`);
    const mail = mailed(x, v); return { text: `Cancelled, ${mail ? 'with' : 'no'} email`, mail: mail ? { kind: 'cancelled', key: `cancelled:${v.id}` } : undefined };
  },
  async stop(t, v) { await set(t, v.id, { status: 'draft', next_at: null, paused: false, runs: 0 }, false); return { text: `${v.status === 'recurring' ? 'Stopped' : 'Not sent'}, kept as a draft` }; },
  async pause(t, v, x) {
    if (!v.next_at) throw new Oops('This recurring invoice is finished. Nothing more goes out.');
    const on = x.on ?? !v.paused; if (on) { await set(t, v.id, { paused: true }, false); return { text: 'Paused' }; }
    const next = nextTime(v, nextDay(v)!); if (!next) throw new Oops('Its last day has passed. Edit it to choose a new one.');
    await set(t, v.id, { paused: false, next_at: next }, false); return { text: `Started again, next one ${nice(nextDay(v, next))}` };
  },
  async early(t, v, x, s, env) {
    if (!v.next_at || !v.schedule?.rule) throw new Oops('This recurring invoice is finished. Nothing more goes out.');
    // Its time may have come while the question was open. Then this must not send the one after it.
    if (nextDay(v) !== x.day) throw new Oops(`The one for ${short(x.day!)} went out already or was changed. Look at it again.`);
    if (x.extra && x.day! <= todayIn(v.schedule.zone)) throw new Oops('The next one goes out today. Send that one now.');
    await repeat(t, env, v, v.schedule, s, x.extra); const { next_at: next } = (await one<{ next_at: string | null }>(t, 'select next_at from invoice.invoices where id = $1', [v.id]))!;
    return { text: `${x.extra ? 'Sent one more' : `Sent early, in place of ${short(x.day!)}`}. ${next ? `The next one goes out ${nice(nextDay(v, next))}.` : 'It was the last one.'}`, sent: true };
  },
  async skip(t, v) {
    if (!v.next_at || !v.schedule?.rule) throw new Oops('This recurring invoice is finished. Nothing more goes out.');
    const was = nextDay(v)!, next = nextTime(v, dayAfter(v.schedule.rule, was));
    await set(t, v.id, { next_at: next }, false); return { text: `${short(was)} skipped, ${next ? `next one ${nice(nextDay(v, next))}` : 'it was the last one'}` };
  },
};
type Action = keyof typeof actions | 'now';

/** One invoice, all or nothing. Says if an email is waiting. Throws an Oops when it can't be done. */
const act = (db: Db, env: Env, id: string, action: keyof typeof actions, x: Ask, s: Settings) => db.tx(async (t) => {
  const v = need(await one<InvoiceDb>(t, 'select * from invoice.invoices where id = $1 for no key update', [id]), 'This invoice'), click = x.id ? `click:${x.id}:${id}` : undefined;
  if (click && (await one(t, 'select 1 from invoice.events where key = $1', [click]))) return false;
  const status = shownStatus(v, s.today);
  if (action === 'cancel' && v.received > 0 && v.status === 'part') throw new Oops(`${v.number} has a payment on it. Undo it or record a refund first.`);
  if (!can({ status, received: v.received, noEmail: v.no_email, number: v.number, paused: v.paused, bounced: v.bounced }, action)) throw new Oops(`${v.number ?? 'This invoice'} is ${statusName[status].toLowerCase()}${v.paused ? ' and paused' : ''}, so this can't be done`);
  if (x.received !== undefined && x.received !== v.received) throw new Oops('This invoice was changed in another tab. Look at it again, then try once more.');
  const { text, mail, sent } = await actions[action](t, v, x, s, env);
  if (mail) {
    // The email is checked against the invoice as it is now, after the change.
    const now = (await loadInvoice(t, env, { id }, s))!, m = x.mail && x.mail !== 'own' ? x.mail : now.texts[mail.kind];
    const off = mailStop(s); if (off) throw new Oops(off);
    if (!now.people.to.length) throw new Oops(`${v.number} has nobody to email. Nobody is in To.`);
    const problem = mailProblem(m, mailValues({ paper: forClient(now.paper, now.overdueShown), kind: mail.kind, myName: nameOf(s), amount: mail.amount }));
    if (problem) throw new Oops(problem);
    const { amount } = mail, added = await queueMail(t, { invoiceId: id, kind: mail.kind, key: mail.key, mail: m, people: now.people, facts: amount ? { amount } : {} });
    if (!added) return false; // two tabs in the same minute: one reminder is enough
  }
  await addEvent(t, id, text, click);
  return !!mail || !!sent;
});

const isMail = (m: unknown): m is Mail => { const x = m as Mail | null; return !!x && typeof x === 'object' && typeof x.subject === 'string' && typeof x.body === 'string' && x.body.length <= 100_000; };
/** Checks what was sent before anything is changed. */
async function read(db: Db, b: Record<string, unknown>, action: Action, s: Settings): Promise<Ask> {
  const { id, amount, date = s.today, mail, methodId, received, day } = b, email = str(b.email, 300);
  if (id !== undefined && !(typeof id === 'string' && isId(id))) throw new Oops('The request was not understood');
  if (!id && (action === 'paid' || action === 'undo' || action === 'refund' || action === 'skip' || action === 'early')) throw new Oops('The request was not understood');
  if (action === 'early' && !isDay(day)) throw new Oops('The request was not understood');
  if (!isDay(date) || date > s.today || date < '2000-01-01') throw new Oops('Choose a date that is not in the future');
  if (amount !== undefined && !(typeof amount === 'number' && Number.isInteger(amount) && amount > 0 && amount <= top)) throw new Oops('Write the amount as a number, more than 0');
  if (b.email !== undefined && !isEmail(email)) throw new Oops('This email address is not right');
  if (mail !== undefined && mail !== null && mail !== 'own' && !isMail(mail)) throw new Oops('The email was not understood');
  if (methodId) need(isId(String(methodId)) ? await loadMethod(db, String(methodId)) : null, 'This payment method');
  const show = isMail(mail) ? mail.show : null;
  return {
    id: (id as string | undefined) ?? null, received: typeof received === 'number' ? received : undefined, date, amount: amount as number | undefined, methodId: methodId ? String(methodId) : null, full: b.full === true, email, on: typeof b.on === 'boolean' ? b.on : undefined, day: isDay(day) ? day : undefined, extra: b.extra === true,
    mail: isMail(mail) ? { subject: str(mail.subject, 1000), body: clean(mail.body), show: { frame: show?.frame !== false, items: show?.items !== false, signature: show?.signature !== false } } : mail === 'own' || action === 'remind' || action === 'again' ? 'own' : null,
  };
}

/** Does one thing with one or many invoices. What can't be done is skipped and counted, and `why` says the first reason. */
r.post('/api/invoices/actions', async (c) => {
  const db = c.get('db'), b = await body(c), action = b.action as Action, ids = Array.isArray(b.ids) ? [...new Set(b.ids as unknown[])] : [];
  if (!(action === 'now' || Object.hasOwn(actions, action)) || !ids.length || ids.length > 50 || !ids.every((x): x is string => typeof x === 'string' && isId(x))) throw new Oops('The request was not understood');
  if (ids.length > 1 && (b.amount !== undefined || b.email !== undefined || b.day !== undefined)) throw new Oops('An amount, an address or a day is for one invoice at a time');
  const s = await loadSettings(db), x = await read(db, b, action, s); let done = 0, waiting = false, why: string | undefined;
  for (const id of ids) {
    try {
      if (action === 'now') { await sendNow(db, c.env, id); waiting = true; } else if (await act(db, c.env, id, action, x, s)) waiting = true;
      done++;
    } catch (e) { if (!(e instanceof Oops)) throw e; why ??= e.message; }
  }
  if (waiting) kick(c);
  return c.json({ done, skipped: ids.length - done, why, invoice: ids.length === 1 ? await loadInvoice(db, c.env, { id: ids[0]! }, s) : undefined });
});

/** `sendInvoice` has its own lock and makes sure that one invoice is sent once. */
async function sendNow(db: Db, env: Env, id: string) {
  const v = need(await one<{ status: string; number: string | null }>(db, 'select status, number from invoice.invoices where id = $1', [id]), 'This invoice');
  if (v.number) return; // the second click, or its time had just come
  if (v.status !== 'scheduled') throw new Oops("This invoice is not scheduled, so this can't be done");
  await sendInvoice(db, env, id, { mode: 'now' });
}
