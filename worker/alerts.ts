import type { Alert } from '../shared/alerts';
import { esc } from '../shared/mail/clean';
import type { Db } from './db';
import type { Env } from './env';
import { Oops } from './http';
import { loadSettings } from './load';
import { address, checkServer, send } from './postmark';
import { readSecret } from './secrets';

type Row = { kind: Alert['kind']; key: string; at: string; why: string | null; job_id: string | null; invoice_id: string; number: string | null; org: string | null };
/** Everything the owner has to look at. A problem is gone when it is solved, so nothing has to be "closed". */
export async function openAlerts(db: Db): Promise<Alert[]> {
  const rows = await db.q<Row>(`with x as (
      select j.state as kind, j.state || ':' || j.id || ':' || coalesce(j.claim::text, '') as key, coalesce(j.handed_at, j.claimed_at, j.created_at) as at, j.error as why, j.id as job_id, j.invoice_id from invoice.jobs j
        where j.state in ('failed','check') and not exists (select 1 from invoice.jobs n where n.invoice_id = j.invoice_id and n.seq > j.seq and n.state in ('waiting','working','sent'))
      union all select 'waiting', 'waiting:' || j.id || ':' || extract(epoch from j.stuck_since), j.stuck_since, j.error, j.id, j.invoice_id from invoice.jobs j where j.state in ('waiting','working') and j.stuck_since < $1::timestamptz - interval '1 hour'
      union all select 'bounced', 'bounced:' || coalesce(e.id::text, i.id || ':' || i.bounced), coalesce(e.at, i.updated_at), i.bounced, null, i.id from invoice.invoices i
        left join lateral (select id, at from invoice.events where invoice_id = i.id and text like 'Not delivered to %' order by id desc limit 1) e on true where i.bounced is not null
      union all select 'planned', 'planned:' || i.id || ':' || extract(epoch from i.next_at) || ':' || i.problem, i.problem_at, i.problem, null, i.id from invoice.invoices i
        where i.problem is not null and i.problem_for = i.updated_at and i.status in ('scheduled','recurring') and not i.paused
      union all select 'missed', e.key, e.at, e.text, null, e.invoice_id from invoice.events e where e.key like 'missed:%' and e.at > $1::timestamptz - interval '14 days')
    select x.*, i.number, coalesce(i.snapshot->'org'->>'name', o.name) as org from x join invoice.invoices i on i.id = x.invoice_id left join invoice.orgs o on o.id = i.org_id left join invoice.jobs j on j.id = x.job_id
    where i.status not in ('cancelled','refunded') or j.kind = 'cancelled' order by x.at desc, x.key limit 50`, [new Date().toISOString()]);
  return rows.map((r) => ({ key: r.key, kind: r.kind, text: sentence(r), at: r.at, invoiceId: r.invoice_id, number: r.number, org: r.org ?? '', link: r.number ? `/invoices/${r.number}` : `/invoices/${r.invoice_id}/edit`, jobId: r.job_id }));
}
const stop = (x: string | null) => { const t = (x ?? '').trim(); return t && !/[.!?]$/.test(t) ? `${t}.` : t; };
function sentence(r: Row): string {
  const what = `${r.number ?? 'the invoice'}${r.org ? ` to ${r.org}` : ''}`, planned = `The planned invoice${r.org ? ` for ${r.org}` : ''}`;
  switch (r.kind) {
    case 'failed': return `The email with ${what} was not sent. ${stop(r.why)}`;
    case 'check': return `It is not clear if the email with ${what} arrived, because Postmark did not answer. Look in Postmark or ask your client before you send it again.`;
    case 'waiting': return `The email with ${what} is still waiting. ${stop(r.why)}`;
    case 'bounced': return `The email with ${what} did not arrive at ${r.why}. Correct the address and send it again.`;
    case 'planned': return `${planned} could not go out. ${stop(r.why)} It is tried again by itself.`;
    case 'missed': return `${planned}: ${r.why}`;
  }
}

/** One plain email to the owner about everything new. Called by the 5-minute run. */
export async function tellOwner(db: Db, env: Env): Promise<void> {
  // A lost answer often clears up by itself when Postmark reports the delivery, so it gets 10 minutes.
  const all = (await openAlerts(db)).filter((a) => a.kind !== 'check' || Date.parse(a.at) < Date.now() - 6e5); if (!all.length) return;
  const known = new Set((await db.q<{ key: string }>('select key from invoice.told where key in (select jsonb_array_elements_text($1::jsonb))', [all.map((a) => a.key)])).map((k) => k.key)); if (all.every((a) => known.has(a.key))) return;
  const s = await loadSettings(db), token = await readSecret(env, db, 'server'), to = env.OWNER_EMAIL || s.profile.email || s.business.reply; if (!token || !to || !s.sending.domain) return;
  // Is Postmark there at all? If not, wait for the next run instead of losing the message.
  try { await checkServer(token); } catch (e) { if (!(e instanceof Oops) || e.status === 502) return; }
  // Written down before it is sent: better one message too few than two. The app shows them all anyway.
  const mine = new Set((await db.q<{ key: string }>('insert into invoice.told (key) select jsonb_array_elements_text($1::jsonb) on conflict (key) do nothing returning key', [all.map((a) => a.key)])).map((k) => k.key)), news = all.filter((a) => mine.has(a.key)); if (!news.length) return;
  const one = news.length === 1, first = news[0]!, lines = news.map((a) => ({ text: a.text, url: env.APP_URL + a.link }));
  const a = await send(token, {
    from: address(`${s.business.business} invoices`, `${s.sending.local}@${s.sending.domain}`), to: [to], subject: one ? `Please look at ${first.number ?? `the invoice for ${first.org}`}` : `${news.length} invoices need a look`,
    text: `${lines.map((l) => `${l.text}\n${l.url}`).join('\n\n')}\n\nYou get this message once for each problem.`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:23px;color:#0F172A">${lines.map((l) => `<p>${esc(l.text)}<br><a href="${esc(l.url)}">Open the invoice</a></p>`).join('')}<p style="color:#475569">You get this message once for each problem.</p></div>`,
  });
  if (a.result === 'rejected') { console.error('The owner could not be told', a.reason); await db.q('delete from invoice.told where key in (select jsonb_array_elements_text($1::jsonb))', [[...mine]]); }
}
