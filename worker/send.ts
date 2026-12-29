import { nameOf } from '../shared/defaults';
import { addDays, at, long, ruleText, todayIn } from '../shared/dates';
import { totals } from '../shared/money';
import { buildPaper } from '../shared/paper';
import { firstMail, missing, most, nextSend, everyone, written } from '../shared/ready';
import type { Content, Day, Invoice, MailKind, Mode, People, Person, Schedule, Settings, Texts } from '../shared/types';
import { checkContent, checkPeople, checkTexts, searchOf } from './content';
import { connect, one, type Db } from './db';
import { work } from './deliver';
import type { Env } from './env';
import { Oops, isId, need, type Ctx } from './http';
import { linkOf, loadInvoice, loadMethod, loadOrg, loadSettings, numberOf, type InvoiceDb, type Snapshot } from './load';
import { addEvent, lockInvoice, queueMail } from './queue';
import { ratesOn } from './rates';
import { readSecret } from './secrets';

/** What "Correct and send again" changes on an unpaid invoice. The number stays. */
export type Correction = { people: People; content: Content; texts: Texts };

/**
 * Does what the invoice's `mode` says: send now, schedule, start recurring, or finish without email. With `correction`
 * it changes a sent, unpaid invoice and sends it again under the same number. A second call for the same thing changes nothing.
 * It only queues the email: call `kick(c)` after it.
 */
export async function sendInvoice(db: Db, env: Env, id: string, x: { correction?: Correction; mode?: Mode } = {}): Promise<Invoice> {
  const s = await loadSettings(db), row = need(await one<{ id: string }>(db, `select id from invoice.invoices where ${isId(id) ? 'id' : 'number'} = $1`, [id]), 'This invoice');
  await db.tx(async (t) => {
    const v = need(await lockInvoice(t, row.id), 'This invoice'), mode = x.mode ?? v.mode;
    if (x.correction) return correct(t, env, v, s, x.correction, x.mode);
    if (v.number) return; // sent already
    // Nobody ends the repeating by accident: "Send one now" keeps it going, and only "Stop recurring" ends it.
    if (v.status === 'recurring' && mode !== 'rec') throw new Oops('This invoice repeats. Choose Send one now, or Stop recurring first.', 409);
    if (mode === 'later' || mode === 'rec') return plan(t, env, v, s, mode);
    await issue(t, env, v, s, { mode, day: v.content.issueDate ?? todayIn(s.sending.zone) });
  });
  return need(await loadInvoice(db, env, { id: row.id }, s), 'This invoice');
}

/** Works through the waiting emails after the answer went out. Call it after every `queueMail`, when the transaction is done. */
export function kick(c: Ctx): void {
  let ctx: Ctx['executionCtx']; try { ctx = c.executionCtx; } catch { return; } // there is none in tests
  // Cloudflare stops this about 30 seconds after the answer. What isn't at Postmark in time goes out with the next 5-minute run.
  const { db, end } = connect(c.env.HYPERDRIVE.connectionString);
  ctx.waitUntil(work(db, c.env, { most: 2, until: Date.now() + 12_000 }).catch((e) => console.error('queue', e)).finally(end));
}

const place = { client: 'Client', items: 'Items', mail: 'Mail', settings: 'Invoice settings' };
/** Checks that it can go out, and takes a copy of everything it shows. Throws a sentence that says what to fix and where. */
async function prepare(t: Db, env: Env, v: InvoiceDb, s: Settings, x: { mode: Mode; day: Day; due?: Day }) {
  const org = v.org_id ? await loadOrg(t, v.org_id, x.day) : null, mail = x.mode !== 'none', fresh = !v.number;
  // People the owner took out of the organization don't get anything any more.
  const found = await t.q<Person>('select id, name, email, phone from invoice.people where org_id = $1 and not hidden and id::text in (select jsonb_array_elements_text($2::jsonb))', [v.org_id, everyone(v.people)]);
  const here = (ids: string[]) => ids.filter((i) => found.some((p) => p.id === i)), people: People = { to: here(v.people.to), cc: here(v.people.cc), bcc: here(v.people.bcc) };
  const content: Content = { ...v.content, lines: written(v.content.lines) }, person = found.find((p) => p.id === people.to[0]) ?? null, method = await loadMethod(t, content.methodId);
  const snapshot: Snapshot = { org: { name: org?.name ?? '', companyNo: org?.companyNo ?? '', unit: org?.unit ?? '', address: org?.address ?? { street: '', street2: '', city: '', state: '', zip: '', country: '' }, logo: org?.logo ?? null, currency: v.currency }, person, business: s.business, method };
  const due = v.paid_first ? null : x.due ?? addDays(x.day, content.terms);
  const paper = buildPaper({ ...snapshot, number: v.number ?? org?.nextNumber ?? '', status: v.paid_first ? 'paid' : 'unpaid', content, issued: x.day, due, paidFirst: v.paid_first, link: linkOf(env, v.code) });
  const last = x.mode === 'rec' ? await lastRun(t, v.id) : null, [gap] = missing({ orgId: v.org_id, people, content, texts: v.texts, mode: x.mode, schedule: v.schedule, paper, myName: nameOf(s), last, runs: v.runs });
  if (gap) throw new Oops(`${place[gap.step]}: ${gap.text}`, 422);
  if (v.paid_first && (x.mode === 'rec' || v.paid_first > s.today)) throw new Oops(`Invoice settings: ${x.mode === 'rec' ? 'A recurring invoice can not be paid already' : 'The date paid can not be in the future'}`, 422);
  if (fresh && org!.currency !== v.currency) throw new Oops(`Items: ${org!.name} uses ${org!.currency} now, but these prices are in ${v.currency}. Open its Items and confirm the prices.`, 422);
  if (fresh && method && (await one<{ hidden: boolean }>(t, 'select hidden from invoice.methods where id = $1', [method.id]))?.hidden) throw new Oops('Invoice settings: The payment method was removed. Choose another one.', 422);
  if (mail) {
    if (everyone(people).length > most.people) throw new Oops(`Client: One email can go to at most ${most.people} people`, 422);
    if (!s.sending.domain) throw new Oops('Choose your sending domain in Settings, Sending', 422);
    if (!s.business.reply) throw new Oops('Add your email for replies in Settings, Business', 422);
    if (!(await readSecret(env, t, 'server'))) throw new Oops('Add your Postmark server token in Settings, Sending', 422);
  }
  return { org: org!, people, content, snapshot, due, last, total: totals(content.lines, content.discount, content.tax).total, kind: firstMail(paper) as MailKind };
}
export const lastRun = async (db: Db, id: string) => (await one<{ day: Day | null }>(db, 'select max(plan_day) as day from invoice.invoices where plan_id = $1', [id]))!.day;

/** Gives it a number and queues its email, all or nothing. The invoice must be locked, or new in this transaction. `due` is for one that goes out late. */
export async function issue(t: Db, env: Env, v: InvoiceDb, s: Settings, x: { mode: 'now' | 'none'; day: Day; due?: Day }): Promise<string> {
  const p = await prepare(t, env, v, s, x), year = Number(x.day.slice(0, 4)), now = new Date().toISOString(), paid = v.paid_first; let number = '';
  // A number can be there already when the owner set the count back, or when another organization had this unit code before.
  for (let i = 0; !number; i++) {
    if (i > 500) throw new Oops('No free invoice number was found. Set the next number of this organization higher.', 409);
    const next = numberOf(p.org.unit, year, (await one<{ n: number }>(t, 'select invoice.take_number($1,$2) as n', [p.org.id, year]))!.n);
    if (!(await one(t, 'select 1 from invoice.invoices where number = $1', [next]))) number = next;
  }
  await t.q(`update invoice.invoices set number = $2, status = $3, mode = $4, issued_on = $5, due_on = $6, paid_on = $7, received = $8, total = $9, people = $10, content = $11, snapshot = $12, search = $13, sent_at = $14, no_email = $15,
    next_at = null, paused = false, problem = null, updated_at = now() where id = $1`,
    [v.id, number, paid ? 'paid' : 'unpaid', x.mode, x.day, p.due, paid, paid ? p.total : 0, p.total, p.people, p.content, p.snapshot, searchOf(number, p.org.name, p.content), now, x.mode === 'none']);
  if (paid) await t.q(`insert into invoice.payments (invoice_id, on_date, amount, method_id, rates) values ($1,$2,$3,$4,${ratesOn('$2')})`, [v.id, paid, p.total, p.content.methodId]);
  await used(t, p, now);
  await addEvent(t, v.id, x.mode === 'none' ? `Finished without email as ${number}` : `Got the number ${number}`);
  if (x.mode === 'now') await queueMail(t, { invoiceId: v.id, kind: p.kind, key: `sent:${v.id}:${v.revision}`, mail: v.texts[p.kind], people: p.people });
  return number;
}
/** For "used recently" in the lists, and "Use the same people". */
async function used(t: Db, p: Awaited<ReturnType<typeof prepare>>, now: string) {
  await t.q(`update invoice.orgs set last_used = $2, last_people = coalesce($3::jsonb, last_people) where id = $1`, [p.org.id, now, p.people.to.length ? p.people : null]);
  await t.q('update invoice.people set last_used = $2 where org_id = $1 and id::text in (select jsonb_array_elements_text($3::jsonb))', [p.org.id, now, everyone(p.people)]);
  await t.q('update invoice.items set last_used = $2 where org_id = $1 and not hidden and lower(name) in (select lower(jsonb_array_elements_text($3::jsonb)))', [p.org.id, now, p.content.lines.map((l) => l.name.trim())]);
}

async function plan(t: Db, env: Env, v: InvoiceDb, s: Settings, mode: 'later' | 'rec') {
  const status = mode === 'rec' ? 'recurring' : 'scheduled'; if (v.status === status && v.next_at) return; // it waits already
  const p = await prepare(t, env, v, s, { mode, day: v.schedule?.date ?? s.today }), w = v.schedule as Schedule, day = nextSend(w, { last: p.last, runs: v.runs })!, next = at(day, w.time, w.zone);
  await t.q('update invoice.invoices set status = $2, mode = $3, next_at = $4, paused = false, total = $5, people = $6, search = $7, problem = null, updated_at = now() where id = $1', [v.id, status, mode, next, p.total, p.people, searchOf(null, p.org.name, p.content)]);
  await addEvent(t, v.id, w.rule ? `Started: ${ruleText(w.rule).toLowerCase()}. The first one goes out on ${long(day)}, ${w.time}.` : `Scheduled for ${long(day)}, ${w.time}`);
}

async function correct(t: Db, env: Env, v: InvoiceDb, s: Settings, x: Correction, asked?: Mode) {
  if (!v.number || v.status !== 'unpaid' || v.received !== 0) throw new Oops(!v.number ? 'This invoice was not sent yet, so change it directly' : 'Only an unpaid invoice without any payment can be corrected', 409);
  // An invoice that was finished without email stays without one.
  const mode: Mode = (asked ?? (v.no_email ? 'none' : 'now')) === 'none' ? 'none' : 'now', people = await checkPeople(t, v.org_id, x.people), content = await checkContent(t, x.content), texts = { ...v.texts, ...checkTexts(x.texts) };
  const day = content.issueDate ?? v.issued_on!; if (day.slice(0, 4) !== v.issued_on!.slice(0, 4)) throw new Oops(`Invoice settings: The number ${v.number} belongs to ${v.issued_on!.slice(0, 4)}, so the invoice date must be in that year`, 422);
  const p = await prepare(t, env, { ...v, people, content, texts }, s, { mode, day }), revision = v.revision + 1;
  const before = (await one<{ same: boolean; again: boolean }>(t, `select people = $2 and content = $3 and texts = $4 and snapshot = $5 and issued_on = $6 as same, revision > 1 and updated_at > now() - interval '10 minutes' as again from invoice.invoices where id = $1`, [v.id, p.people, p.content, texts, p.snapshot, day]))!;
  if (before.same && !v.bounced) { if (before.again) return; throw new Oops('Nothing was changed. To send the same invoice once more, use "Send again".', 409); }
  await t.q(`update invoice.invoices set people = $2, content = $3, texts = $4, snapshot = $5, issued_on = $6, due_on = $7, total = $8, search = $9, revision = $10, bounced = null, overdue_shown = false, no_email = $11, sent_at = $12, updated_at = now() where id = $1`,
    [v.id, p.people, p.content, texts, p.snapshot, day, p.due, p.total, searchOf(v.number, p.org.name, p.content), revision, mode === 'none', new Date().toISOString()]);
  // The old version must not go out any more. One that is at Postmark already stays as it is.
  await t.q(`delete from invoice.jobs where invoice_id = $1 and (state = 'waiting' or (state = 'working' and handed_at is null))`, [v.id]);
  await used(t, p, new Date().toISOString());
  await addEvent(t, v.id, mode === 'none' ? 'Corrected' : 'Corrected and sent again');
  if (mode === 'now') await queueMail(t, { invoiceId: v.id, kind: p.kind, key: `sent:${v.id}:${revision}`, mail: texts[p.kind], people: p.people });
}
