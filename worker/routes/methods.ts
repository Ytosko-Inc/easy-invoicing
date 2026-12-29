import { isCurrency } from '../../shared/money';
import type { Method } from '../../shared/types';
import { one, type Db } from '../db';
import { Oops, body, isId, need, routes, str } from '../http';

type Details = Omit<Method, 'id' | 'used'>;
/** Checks a payment method. Fields that don't belong to its type are emptied. */
export function checkMethod(x: Record<string, unknown>, type: unknown = x.type): Details {
  const blank = { holder: '', number: '', branch: '', kind: '', swift: '', routing: '', currency: null };
  if (type === 'cash') { if (!isCurrency(x.currency)) throw new Oops('Choose a currency'); return { ...blank, type, name: 'Cash', currency: x.currency }; }
  if (type !== 'bank' && type !== 'wallet') throw new Oops('Choose how they will pay you');
  const name = str(x.name, 80), holder = str(x.holder, 120), number = str(x.number, 60), base: Details = { ...blank, type, name, holder, number };
  if (!name) throw new Oops(type === 'bank' ? 'The bank needs a name' : 'The wallet needs a name'); if (!holder) throw new Oops('The account name is missing'); if (!number) throw new Oops(type === 'bank' ? 'The account number is missing' : 'The mobile number is missing');
  if (type === 'wallet') return { ...base, kind: ['Personal', 'Agent', 'Merchant'].find((k) => k === x.kind) ?? 'Personal' };
  const swift = str(x.swift, 20).replace(/\s/g, '').toUpperCase(), routing = str(x.routing, 20);
  if (swift && !/^[A-Z\d]{4}[A-Z]{2}[A-Z\d]{2}([A-Z\d]{3})?$/.test(swift)) throw new Oops('A SWIFT code has 8 or 11 characters, for example ABCDBDDH');
  if (routing && !/^\d[\d -]{3,}$/.test(routing)) throw new Oops('A routing number has only digits');
  return { ...base, branch: str(x.branch, 120), swift, routing };
}

const cols = ['type', 'name', 'holder', 'number', 'branch', 'kind', 'swift', 'routing', 'currency'] as const, values = (m: Details) => cols.map((k) => m[k]);
const read = (db: Db, id: string | null = null) => db.q<Method>(`select m.id, ${cols.map((k) => `m.${k}`).join(', ')}, coalesce(u.n, 0) as used from invoice.methods m left join (select content->>'methodId' as id, count(*)::int as n from invoice.invoices group by 1) u on u.id = m.id::text where not m.hidden and ($1::uuid is null or m.id = $1::uuid) order by m.created_at, m.id`, [id]);
async function noTwin(db: Db, m: Details, id: string | null = null) {
  if (await one(db, `select 1 from invoice.methods where not hidden and type = $1 and lower(name) = lower($2) and regexp_replace(number, '\\W', '', 'g') = regexp_replace($3, '\\W', '', 'g') and currency is not distinct from $4 and ($5::uuid is null or id <> $5::uuid)`, [m.type, m.name, m.number, m.currency, id])) throw new Oops('You already have this payment method', 409);
}

const r = routes(), what = 'This payment method', idOf = (x: string) => (isId(x) ? x : need<string>(null, what));
r.get('/api/methods', async (c) => c.json(await read(c.var.db)));
r.post('/api/methods', async (c) => {
  const db = c.var.db, m = checkMethod(await body(c)); await noTwin(db, m);
  const row = await one<{ id: string }>(db, `insert into invoice.methods (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, values(m));
  return c.json((await read(db, row!.id))[0], 201);
});
r.put('/api/methods/:id', async (c) => {
  const db = c.var.db, id = idOf(c.req.param('id')), old = need((await read(db, id))[0], what), m = checkMethod(await body(c), old.type); await noTwin(db, m, id);
  await db.q(`update invoice.methods set ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')} where id = $${cols.length + 1}`, [...values(m), id]);
  return c.json((await read(db, id))[0]);
});
// Hidden, not deleted: invoices that use it still show it.
r.delete('/api/methods/:id', async (c) => { need(await one(c.var.db, 'update invoice.methods set hidden = true where id = $1 and not hidden returning id', [idOf(c.req.param('id'))]), what); return c.json({ ok: true }); });
export default r;
