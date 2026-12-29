import type { MailKind, Mail, People } from '../shared/types';
import { one, type Db } from './db';
import type { InvoiceDb } from './load';

export type Job = { id: string; invoice_id: string; key: string; kind: MailKind; mail: Mail; people: People; facts: { amount?: number }; state: string; attempts: number; run_after: string };

/** Puts one email in the queue. The same key twice does nothing, so a double click can't send twice. Returns false when it was there already. */
export async function queueMail(db: Db, j: { invoiceId: string; kind: MailKind; key: string; mail: Mail; people: People; facts?: Job['facts'] }): Promise<boolean> {
  const r = await db.q('insert into invoice.jobs (invoice_id, kind, key, mail, people, facts) values ($1,$2,$3,$4,$5,$6) on conflict (key) do nothing returning id', [j.invoiceId, j.kind, j.key, j.mail, j.people, j.facts ?? {}]);
  return r.length > 0;
}
/** One line in the invoice's history. The same `key` twice writes nothing, and then the answer is false. `at` is for something that happened earlier. */
export const addEvent = async (db: Db, invoiceId: string, text: string, key?: string, at?: string): Promise<boolean> => (await db.q('insert into invoice.events (invoice_id, text, key, at) values ($1,$2,$3,coalesce($4::timestamptz, now())) on conflict (key) do nothing returning id', [invoiceId, text, key ?? null, at ?? null])).length > 0;
/** Nobody else can change this invoice until the transaction ends. Lock the invoice before its jobs, never the other way round, so two runs can't wait for each other. */
export const lockInvoice = (t: Db, id: string, and = '') => one<InvoiceDb>(t, `select * from invoice.invoices where id = $1 ${and} for no key update`, [id]);
