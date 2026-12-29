import type { People } from '../../shared/types';
import { one, type Db } from '../db';
import { markSent, notDelivered } from '../deliver';
import { isId, routes } from '../http';
import { peopleByIds } from '../load';
import { addEvent, lockInvoice } from '../queue';

/** Reports from Postmark: postmarkapp.com/developer/webhooks/webhooks-overview */
type Report = { RecordType?: string; MessageID?: string; Metadata?: Record<string, string>; Recipient?: string; Email?: string; ID?: number; Type?: string; Description?: string; DeliveredAt?: string; BouncedAt?: string; ReceivedAt?: string };
type Row = { id: string; invoice_id: string; key: string; claim: string; state: string; people: People; message_id: string | null };

/** Why an email did not arrive, in simple words. Types that are not here (an answer from someone on holiday, for example) mean nothing. */
const reasons: Record<string, string> = {
  HardBounce: 'the address does not exist or takes no email', BadEmailAddress: 'the address is not right', SoftBounce: 'the mailbox is full or closed', DnsError: 'the mail server of this address was not found', Blocked: 'the mail server refused it',
  SpamNotification: 'it was taken for spam', DMARCPolicy: 'the mail server refused it, because the domain is not fully set up', SMTPApiError: 'Postmark stopped this address after an earlier problem', ManuallyDeactivated: 'this address is turned off in Postmark', VirusNotification: 'the mail server refused it',
};

/** Compared by their hashes, so the time it takes says nothing about the secret. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const [x, y] = await Promise.all([a, b].map(async (t) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))))) as [Uint8Array, Uint8Array]; let off = 0;
  for (let i = 0; i < x.length; i++) off |= x[i]! ^ y[i]!;
  return off === 0;
}

/** One report. The same one twice changes nothing: every line has its own key, and everything else hangs on that line. */
export async function report(db: Db, r: Report): Promise<void> {
  const { RecordType: type, MessageID: message } = r, email = String(r.Recipient ?? r.Email ?? '').trim().slice(0, 254); if (!type || !message || !email) return;
  const cols = 'id, invoice_id, key, claim, state, people, message_id', job = r.Metadata?.job ?? '';
  // Postmark can be faster than our own save. Then the job is found by the id we sent along.
  const j = (await one<Row>(db, `select ${cols} from invoice.jobs where message_id = $1`, [message])) ?? (isId(job) ? await one<Row>(db, `select ${cols} from invoice.jobs where id = $1`, [job]) : null); if (!j) return;
  const now = Date.now(), said = Date.parse(r.DeliveredAt ?? r.BouncedAt ?? r.ReceivedAt ?? ''), at = new Date(said > now - 30 * 864e5 && said < now ? said : now).toISOString(), who = email.toLowerCase();
  await db.tx(async (t) => {
    await lockInvoice(t, j.invoice_id);
    const people = await peopleByIds(t, j.people), name = people.find((p) => p.email.toLowerCase() === who)?.name ?? email;
    // This proves that Postmark has the email, also when its answer got lost. Then nobody has to send it again.
    const fresh = (await one<Row>(t, `select ${cols} from invoice.jobs where id = $1`, [j.id]))!, first = people.find((p) => p.id === j.people.to[0])?.name ?? name, all = people.length;
    if (fresh.state === 'working' || fresh.state === 'check' || (fresh.state === 'waiting' && type !== 'Bounce')) await markSent(t, fresh, fresh.message_id ? null : message, first + (all > 1 ? ` and ${all - 1} more` : ''));
    if (type === 'Delivery') await addEvent(t, j.invoice_id, `Delivered to ${name}`, `delivery:${message}:${who}`, at);
    else if (type === 'SpamComplaint') await addEvent(t, j.invoice_id, `${name} marked the email as spam`, `spam:${message}:${who}`, at);
    else if (type === 'Bounce') {
      if (r.Type === 'Transient') await addEvent(t, j.invoice_id, `The email to ${name} is delayed`, `delay:${message}:${who}`, at);
      else if (r.Type && Object.hasOwn(reasons, r.Type)) await notDelivered(t, j, email, reasons[r.Type]!, `bounce:${message}:${who}`, at);
    } else if (type === 'Open') {
      const text = `Email opened by ${name}`;
      if (!(await t.q(`select 1 from invoice.events where invoice_id = $1 and text = $2 and at between $3::timestamptz - interval '30 minutes' and $3::timestamptz + interval '30 minutes' limit 1`, [j.invoice_id, text, at])).length) await addEvent(t, j.invoice_id, text, `open:${message}:${who}:${at}`, at);
    }
  });
}

const r = routes();
r.post('/api/postmark/:secret', async (c) => {
  if (!(await sameSecret(c.req.param('secret'), c.env.WEBHOOK_SECRET))) return c.json({ error: 'This was not found' }, 403);
  // Anything we don't know gets a 200 too: Postmark tests the address with made-up messages, and your other services may use the same server.
  const b = await c.req.json<Report>().catch(() => null); if (!b || typeof b !== 'object') return c.body(null, 200);
  // The secret is in the address, so an error is caught here and never written down with it. Postmark tries again after a 500.
  try { await report(c.var.db, b); } catch (e) { console.error('report from Postmark', b.RecordType, b.MessageID, e); return c.body(null, 500); }
  return c.body(null, 200);
});
export default r;
