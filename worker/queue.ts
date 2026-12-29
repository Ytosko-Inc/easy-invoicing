import type { MailKind, Mail, People } from '../shared/types';
import type { Db } from './db';

export type Job = { id: string; invoice_id: string; key: string; kind: MailKind; mail: Mail; people: People; facts: { amount?: number }; state: string; attempts: number; run_after: string };

/** Puts one email in the queue. The same key twice does nothing, so a double click can't send twice. Returns false when it was there already. */
export async function queueMail(db: Db, j: { invoiceId: string; kind: MailKind; key: string; mail: Mail; people: People; facts?: Job['facts'] }): Promise<boolean> {
  const r = await db.q('insert into invoice.jobs (invoice_id, kind, key, mail, people, facts) values ($1,$2,$3,$4,$5,$6) on conflict (key) do nothing returning id', [j.invoiceId, j.kind, j.key, j.mail, j.people, j.facts ?? {}]);
  return r.length > 0;
}
/** One line in the invoice's history. */
export const addEvent = (db: Db, invoiceId: string, text: string, key?: string) => db.q('insert into invoice.events (invoice_id, text, key) values ($1,$2,$3) on conflict (key) do nothing', [invoiceId, text, key ?? null]);
