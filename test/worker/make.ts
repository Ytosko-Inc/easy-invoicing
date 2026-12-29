import { emptyContent } from '../../shared/defaults';
import { defaultTexts } from '../../shared/mail/texts';
import { newCode } from '../../worker/load';
import type { Db } from '../../worker/db';

const add = async (db: Db, table: string, x: Record<string, unknown>) => { const k = Object.keys(x); return (await db.q<{ id: string }>(`insert into invoice.${table} (${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(x)))[0]!.id; };
export const addOrg = (db: Db, x: Record<string, unknown> = {}) => add(db, 'orgs', { name: 'Example Studio', unit: 'EXS', currency: 'GBP', ...x });
export const addPerson = (db: Db, org: string, name: string, email: string) => add(db, 'people', { org_id: org, name, email });
let n = 0;
/** A sent, unpaid invoice of £100.00, unless `x` says otherwise. `lines` is a shorter way to write the content. */
export const addInvoice = (db: Db, org: string, { lines, content, ...x }: Record<string, unknown> = {}) => add(db, 'invoices', {
  code: newCode(), org_id: org, number: `INVEXS2026${String(++n).padStart(3, '0')}`, status: 'unpaid', currency: 'GBP', total: 10000, issued_on: '2026-12-01', due_on: '2099-01-01', texts: defaultTexts,
  content: { ...emptyContent('Robin Sample'), lines: lines ?? [{ name: 'Design', details: [], qty: 1, price: 10000 }], ...(content as object) }, ...x });
