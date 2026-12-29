import { nameOf } from '../shared/defaults';
import { mailHtml, mailSubject, mailText, type MailData } from '../shared/mail/html';
import { mailProblem, mailValues } from '../shared/mail/values';
import { forClient } from '../shared/paper';
import type { Invoice, MailKind, Person, Settings } from '../shared/types';
import { one, type Db } from './db';
import type { Env } from './env';
import { Oops } from './http';
import { loadInvoice, loadSettings, peopleByIds } from './load';
import { PdfBusy, makePdf } from './pdf';
import { address, send, type Message, type SendResult } from './postmark';
import { addEvent, lockInvoice, type Job } from './queue';
import { readSecret } from './secrets';

/**
 * The queue. A job goes: waiting -> working (claimed) -> handed over -> sent, failed or check.
 * `handed_at` is saved before Postmark is called. A job that stopped before that is simply done again; one that stopped after it may
 * have gone out, so it becomes `check` and only the owner may send it again.
 */
type Claimed = Job & { claim: string };
const MIN = 6e4, iso = (ms = Date.now()) => new Date(ms).toISOString();
/** Minutes to wait after Postmark was too busy: 3 more tries in one hour. */
const pauses = [5, 15, 40];
const lost = 'Postmark did not answer, so it is not clear if the email arrived.';

/** Sends a few waiting emails, one after another. Nothing is handed to Postmark after `until`. With `wait` it waits for the next free PDF (one every 10 seconds). */
export async function work(db: Db, env: Env, { most, until = Infinity, wait = false }: { most: number; until?: number; wait?: boolean }): Promise<void> {
  for (let n = 0; n < most && Date.now() < until; n++) {
    const j = await claim(db); if (!j) return;
    let busy = 0;
    try { busy = await deliver(db, env, j, until); } catch (e) {
      if (e instanceof Oops) await fail(db, j, e.message);
      else { console.error('email', j.id, e); await later(db, j, 'It could not be made', await patience(db, j)); }
    }
    if (wait && busy > 0 && busy <= 15 && n < most - 1) await new Promise((r) => setTimeout(r, busy * 1000));
  }
}

/** One run takes one job, and no other run gets the same one. The emails of one invoice go out in their order. */
export async function claim(db: Db): Promise<Claimed | null> {
  // The later of the two clocks: a job that was just added must be found at once, also when they differ a little.
  return one<Claimed>(db, `update invoice.jobs set state = 'working', claim = gen_random_uuid(), claimed_at = $1, handed_at = null where id = (
    select j.id from invoice.jobs j where j.state = 'waiting' and j.run_after <= greatest($1::timestamptz, now())
      and not exists (select 1 from invoice.jobs e where e.invoice_id = j.invoice_id and e.state in ('waiting','working') and e.seq < j.seq)
    order by j.run_after, j.seq limit 1 for update skip locked) and state = 'waiting' returning *`, [iso()]);
}

/** Which email is right for the invoice as it is now. Null when it makes no sense any more, for example a reminder for a paid invoice. */
export function fits(kind: MailKind, v: Pick<Invoice, 'status' | 'received'>, paidMailWaits: boolean): MailKind | null {
  if (v.status === 'cancelled') return kind === 'cancelled' ? kind : null;
  if (v.status === 'refunded') return null;
  if (v.status === 'paid') return kind === 'sent' ? (paidMailWaits ? null : 'pre') : kind === 'pre' || kind === 'paid' ? kind : null;
  if (kind === 'pre') return 'sent';
  if (kind === 'paid' || kind === 'cancelled') return null;
  return kind === 'part' && !v.received ? null : kind;
}

/** Answers how many seconds the PDF maker needs before the next one, or 0. */
async function deliver(db: Db, env: Env, j: Claimed, until: number): Promise<number> {
  // Read first, and compared again when it is handed over: so the email, its PDF and the invoice always say the same.
  const row = await one<{ revision: number }>(db, 'select revision from invoice.invoices where id = $1', [j.invoice_id]); if (!row) return 0;
  const s = await loadSettings(db), v = (await loadInvoice(db, env, { id: j.invoice_id }, s))!, others = await db.q(`select 1 from invoice.jobs where invoice_id = $1 and kind = 'paid' and state = 'waiting'`, [v.id]);
  const kind = fits(j.kind, v, others.length > 0);
  if (!kind) return leaveOut(db, j, v);
  const m = await compose(db, env, j, kind, v, s), token = await readSecret(env, db, 'server'); if (!token) throw new Oops('Add your Postmark server token in Settings, Sending');
  let pdf: Uint8Array;
  try { pdf = await makePdf(env, db, v.id); } catch (e) {
    if (e instanceof Oops) throw e;
    if (e instanceof PdfBusy) { await later(db, j, e.retryAfter > 60 ? 'No more PDFs can be made today. It goes out by itself when they can be made again.' : 'Its PDF is waiting for a free moment.', e.retryAfter); return e.retryAfter; }
    console.error('pdf', v.id, e); await later(db, j, 'Its PDF could not be made yet.', await patience(db, j)); return 0;
  }
  if (Date.now() > until) { await release(db, j); return 0; }
  if (!(await handOver(db, j, row.revision))) return 0;
  await settle(db, j, m.names, await send(token, { ...m.message, attachments: [{ name: `${v.number}.pdf`, type: 'application/pdf', content: pdf }] }));
  return 0;
}

/** The whole message, from the invoice's own saved copy. Throws when it can't go out. */
async function compose(db: Db, env: Env, j: Claimed, kind: MailKind, v: Invoice, s: Settings): Promise<{ message: Message; names: string }> {
  const mail = kind === j.kind ? j.mail : v.texts[kind], paper = forClient(v.paper, v.overdueShown), values = mailValues({ paper, kind, myName: nameOf(s), amount: j.facts.amount });
  const wrong = mailProblem(mail, values); if (wrong) throw new Oops(wrong);
  const found = await peopleByIds(db, j.people), seen = new Set<string>();
  const pick = (ids: string[]) => ids.map((i) => found.find((p) => p.id === i)).filter((p): p is Person => { const e = p?.email.toLowerCase(); if (!e || seen.has(e)) return false; seen.add(e); return true; });
  const to = pick(j.people.to), cc = pick(j.people.cc), bcc = pick(j.people.bcc), all = to.length + cc.length + bcc.length, list = (x: Person[]) => x.map((p) => address(p.name, p.email));
  if (!to.length) throw new Oops('Nobody is left in To');
  if (!s.sending.domain) throw new Oops('Choose your sending domain in Settings, Sending');
  const from = v.content.sender, data: MailData = { mail, kind, paper, values, signature: s.signature, appUrl: env.APP_URL };
  return {
    names: to[0]!.name + (all > 1 ? ` and ${all - 1} more` : ''),
    message: {
      from: address(from.name || nameOf(s), `${from.local || s.sending.local}@${s.sending.domain}`), to: list(to), cc: list(cc), bcc: list(bcc), replyTo: s.business.reply || paper.from.reply,
      subject: mailSubject(mail, values), html: mailHtml(data), text: mailText(data), headers: { 'X-Invoice-Id': v.id }, metadata: { invoice: v.id, job: j.id },
    },
  };
}

/* ---------- every change of a job. Each one only works for the run that holds the claim. ---------- */

/** Back in the queue. `why` is what the owner reads when it takes longer than an hour. */
const later = (db: Db, j: Claimed, why: string, seconds: number) => db.q(`update invoice.jobs set state = 'waiting', run_after = $3, error = $4, stuck_since = coalesce(stuck_since, $5) where id = $1 and claim = $2 and state = 'working' and handed_at is null`, [j.id, j.claim, iso(Date.now() + seconds * 1000), why, iso()]);
const release = (db: Db, j: Claimed) => db.q(`update invoice.jobs set state = 'waiting', run_after = $3 where id = $1 and claim = $2 and state = 'working' and handed_at is null`, [j.id, j.claim, iso()]);
/** One minute at first, then longer the longer it takes, at most half an hour. */
async function patience(db: Db, j: Claimed) { const x = await one<{ since: string | null }>(db, 'select stuck_since as since from invoice.jobs where id = $1', [j.id]); return Math.min(1800, Math.max(60, x?.since ? (Date.now() - Date.parse(x.since)) / 1000 : 0)); }

/** The point of no return. False when the invoice changed in between (it starts again) or when the job isn't ours any more. */
const handOver = (db: Db, j: Claimed, revision: number) => db.tx(async (t) => {
  const v = await lockInvoice(t, j.invoice_id); if (!v) return false;
  if (v.revision !== revision) { await release(t, j); return false; }
  return (await t.q(`update invoice.jobs set handed_at = $3, attempts = attempts + 1, stuck_since = null where id = $1 and claim = $2 and state = 'working' and handed_at is null returning id`, [j.id, j.claim, iso()])).length > 0;
});

async function settle(db: Db, j: Claimed, names: string, a: SendResult) {
  // Postmark's answer must not get lost because the database was away for a moment.
  for (let i = 0; ; i++) try { return await save(db, j, names, a); } catch (e) { if (i === 2) throw e; await new Promise((r) => setTimeout(r, 300)); }
}
const save = (db: Db, j: Claimed, names: string, a: SendResult) => db.tx(async (t) => {
  await lockInvoice(t, j.invoice_id);
  if (a.result === 'sent') { await markSent(t, j, a.id, names); if (a.note) await leftOut(t, j, a.note); return; }
  if (a.result === 'unknown') return doubt(t, j);
  const pause = a.retry ? pauses[(await one<{ attempts: number }>(t, 'select attempts from invoice.jobs where id = $1', [j.id]))!.attempts - 1] : undefined;
  if (pause) await t.q(`update invoice.jobs set state = 'waiting', handed_at = null, run_after = $3, error = $4 where id = $1 and claim = $2 and state = 'working'`, [j.id, j.claim, iso(Date.now() + pause * MIN), a.reason]);
  else await setFailed(t, j, a.reason);
});

/** Also used when Postmark reports an email before we saved its answer. The history line is written once. */
export async function markSent(t: Db, j: Pick<Claimed, 'id' | 'claim' | 'invoice_id' | 'key'>, messageId: string | null, names: string, at?: string) {
  const [done] = await t.q<{ handed_at: string | null; kind: MailKind }>(`update invoice.jobs set state = 'sent', message_id = coalesce($3, message_id), error = null, stuck_since = null where id = $1 and claim is not distinct from $2 and state <> 'failed' returning handed_at, kind`, [j.id, j.claim, messageId]); if (!done) return;
  await addEvent(t, j.invoice_id, j.key.startsWith('sent:') ? `Sent ${done.kind === 'pre' ? 'as paid ' : ''}to ${names}` : `Email sent to ${names}`, `mail:${j.id}:${j.claim}`, at ?? done.handed_at ?? iso());
  await t.q('update invoice.invoices set no_email = false where id = $1 and no_email', [j.invoice_id]);
}
/** Postmark took the email but left somebody out, because an earlier one to that address came back. */
async function leftOut(t: Db, j: Claimed, note: string) {
  const bad = (await peopleByIds(t, j.people)).filter((p) => note.toLowerCase().includes(p.email.toLowerCase()));
  for (const p of bad) await notDelivered(t, j, p.email, 'Postmark stopped this address after an earlier problem', `left:${j.id}:${j.claim}:${p.email}`);
  if (!bad.length && /not deliver|inactive/i.test(note)) await addEvent(t, j.invoice_id, `Postmark says: ${note.slice(0, 300)}`, `left:${j.id}:${j.claim}`);
}
/** Marks the invoice, unless a newer email is on its way: then that one tells. */
export async function notDelivered(t: Db, j: Pick<Claimed, 'id' | 'invoice_id'>, email: string, why: string, key: string, at?: string) {
  if (!(await addEvent(t, j.invoice_id, `Not delivered to ${email}: ${why}`, key, at))) return;
  await t.q(`update invoice.invoices i set bounced = $2 where id = $1 and not exists (select 1 from invoice.jobs n, invoice.jobs o where o.id = $3 and n.invoice_id = i.id and n.seq > o.seq and n.state in ('waiting','working','sent','check'))`, [j.invoice_id, email, j.id]);
}
async function doubt(t: Db, j: Claimed) {
  if ((await t.q(`update invoice.jobs set state = 'check', error = $3 where id = $1 and claim = $2 and state = 'working' returning id`, [j.id, j.claim, lost])).length) await addEvent(t, j.invoice_id, lost, `check:${j.id}:${j.claim}`);
}
async function setFailed(t: Db, j: Claimed, why: string) {
  if ((await t.q(`update invoice.jobs set state = 'failed', error = $3 where id = $1 and claim = $2 and state = 'working' returning id`, [j.id, j.claim, why])).length) await addEvent(t, j.invoice_id, `Email not sent: ${why}`, `failed:${j.id}:${j.claim}`);
}
const fail = (db: Db, j: Claimed, why: string) => db.tx(async (t) => { await lockInvoice(t, j.invoice_id); await setFailed(t, j, why); });
const leaveOut = (db: Db, j: Claimed, v: Invoice) => db.tx(async (t) => {
  await lockInvoice(t, j.invoice_id);
  if ((await t.q(`delete from invoice.jobs where id = $1 and claim = $2 and state = 'working' and handed_at is null returning id`, [j.id, j.claim])).length) await addEvent(t, j.invoice_id, `An email was left out, because the invoice is ${v.status === 'part' ? 'partly paid' : v.status === 'overdue' ? 'unpaid' : v.status} now`);
  return 0;
});

/** Jobs of a run that stopped in the middle (more than 10 minutes ago). */
export async function recover(db: Db): Promise<void> {
  const old = iso(Date.now() - 10 * MIN);
  await db.q(`update invoice.jobs set state = 'waiting', run_after = $2, stuck_since = coalesce(stuck_since, claimed_at), error = 'Making it stopped in the middle.' where state = 'working' and handed_at is null and claimed_at < $1`, [old, iso()]);
  for (const j of await db.q<Claimed>(`select * from invoice.jobs where state = 'working' and claimed_at < $1 limit 20`, [old])) await db.tx(async (t) => { await lockInvoice(t, j.invoice_id); await doubt(t, j); });
}

/** The owner's choice for an email that failed or got lost. Both do nothing when it was sent in the meantime, so a second click is harmless. */
export const decide = (db: Db, jobId: string, what: 'again' | 'arrived') => db.tx(async (t) => {
  const found = await one<{ invoice_id: string }>(t, 'select invoice_id from invoice.jobs where id = $1', [jobId]); if (!found) throw new Oops('This email was not found', 404);
  await lockInvoice(t, found.invoice_id);
  if (what === 'arrived') { if ((await t.q(`update invoice.jobs set state = 'sent', error = null where id = $1 and state in ('check','failed') returning id`, [jobId])).length) await addEvent(t, found.invoice_id, 'You marked the email as arrived'); }
  else if ((await t.q(`update invoice.jobs set state = 'waiting', run_after = $2, attempts = 0, handed_at = null, error = null, stuck_since = null where id = $1 and state in ('check','failed') returning id`, [jobId, iso()])).length) await addEvent(t, found.invoice_id, 'You chose to send the email again');
  else await t.q(`update invoice.jobs set run_after = $2 where id = $1 and state = 'waiting' and stuck_since is not null`, [jobId, iso()]);
  return found.invoice_id;
});
