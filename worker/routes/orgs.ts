import { brand } from '../../brand';
import { emailPattern, isEmail } from '../../shared/email';
import { isCurrency } from '../../shared/money';
import type { Address, Item, Org, OrgRow, Person } from '../../shared/types';
import { one, type Db } from '../db';
import { savePicture } from '../files';
import { Oops, body, isId, need, pageOf, routes, str, type Ctx } from '../http';
import { loadOrg, loadSettings } from '../load';
import { searchPage } from '../search';

const r = routes();
export default r;

const today = async (db: Db) => (await loadSettings(db)).today;
const theOrg = async (c: Ctx) => { const db = c.get('db'); return need(await loadOrg(db, c.req.param('id')!, await today(db)), 'This organization'); };
/** The id of the organization in the address, which can also be its unit code. */
async function orgId(c: Ctx) { const x = c.req.param('id')!; return need(await one<{ id: string }>(c.get('db'), `select id from invoice.orgs where ${isId(x) ? 'id = $1' : 'unit = upper($1)'}`, [x]), 'This organization').id; }

/* ---------- organizations ---------- */
const rate = (currency: string) => `nullif((r.usd->>${currency})::numeric, 0)`;
/** A sum over the sent invoices, in the organization's currency (or in dollars). What has no exchange rate yet is left out. */
const sum = (what: string, to = 'o.currency') => `(select coalesce(round(sum(case when i.currency = ${to} then ${what} else ${what} * ${rate(to)} / ${rate('i.currency')} end)), 0)::bigint from invoice.invoices i where i.org_id = o.id and i.number is not null)`;
const unpaid = `case when i.status in ('unpaid','part') then greatest(i.total - i.received, 0) else 0 end`;
const orders: Record<string, string> = { name: 'lower(o.name), o.id', owes: `${sum(unpaid, "'USD'")} desc, lower(o.name), o.id`, recent: 'o.last_used desc nulls last, lower(o.name), o.id' };

r.get('/api/orgs', async (c) => {
  const db = c.get('db'), at = pageOf(c), sort = c.req.query('sort') ?? '', by = Object.hasOwn(orders, sort) ? sort : 'recent';
  const p = await searchPage<OrgRow>(db, {
    select: `o.id, o.name, o.unit, o.currency, o.logo, coalesce(o.address->>'city', '') as city, coalesce(o.address->>'country', '') as country,
      (select count(*)::int from invoice.invoices i where i.org_id = o.id and i.number is not null) as invoices, ${sum('i.received')} as paid, ${sum(unpaid)} as unpaid`,
    from: `invoice.orgs o cross join (select coalesce((select usd from invoice.rates order by day desc limit 1), '{}') as usd) r`, column: 'o.search', name: 'o.name', order: orders[by]!, ...at });
  if (!at.q && by === 'recent') p.recent = (await one<{ n: number }>(db, 'select least(count(*), 5)::int as n from invoice.orgs where last_used is not null'))!.n;
  return c.json(p);
});

/** Why these unit codes can't be used, if they can't. A code on another organization's old invoices would make their numbers mix. */
const taken = async (db: Db, codes: string[], org: string | null) => Object.fromEntries((await db.q<{ code: string; now: string | null; old: string | null }>(
  `select * from (select x.code, (select name from invoice.orgs where unit = x.code and id is distinct from $2) as now,
    (select o.name from invoice.invoices i join invoice.orgs o on o.id = i.org_id where starts_with(i.number, $3::text || x.code || '2') and i.org_id is distinct from $2 limit 1) as old
    from jsonb_array_elements_text($1::jsonb) x(code)) t where now is not null or old is not null`, [codes, org, brand.numberPrefix]))
  .map((x) => [x.code, x.now ? `${x.now} already uses ${x.code}. Choose another.` : `${x.code} is on older invoices of ${x.old}. Choose another.`]));
r.get('/api/orgs/units', async (c) => c.json(await taken(c.get('db'), (c.req.query('codes') ?? '').split(',').filter((x) => /^[A-Z]{2,5}$/.test(x)).slice(0, 12), isId(c.req.query('org') ?? '') ? c.req.query('org')! : null)));

const parts: (keyof Address)[] = ['street', 'street2', 'city', 'state', 'zip', 'country'];
type Details = Pick<Org, 'name' | 'unit' | 'currency' | 'terms' | 'companyNo' | 'address'>;
/** Checks what was sent. Anything left out stays as it was. */
function details(b: Record<string, unknown>, was: Details): Details {
  const x = { ...was, ...b } as Record<keyof Details, unknown>, a = { ...was.address, ...(x.address as object) } as Record<string, unknown>;
  const name = str(x.name, 120), unit = str(x.unit, 9).toUpperCase(), terms = x.terms, currency = x.currency;
  if (!name) throw new Oops("Write the organization's name");
  if (!/^[A-Z]{2,5}$/.test(unit)) throw new Oops('The unit code is 2 to 5 letters, A to Z');
  if (unit === 'NEW') throw new Oops('NEW can not be a unit code. Choose another.'); // /organizations/new is a page
  if (!isCurrency(currency)) throw new Oops('Choose a currency');
  if (typeof terms !== 'number' || !Number.isInteger(terms) || terms < 0 || terms > 365) throw new Oops('Pay within must be 0 to 365 days');
  return { name, unit, currency, terms, companyNo: str(x.companyNo, 40), address: Object.fromEntries(parts.map((k) => [k, str(a[k])])) as Address };
}
const isTaken = (e: unknown) => (e as { code?: string })?.code === '23505';

async function save(c: Ctx, was: Org | null) {
  const db = c.get('db'), b = await body(c), day = await today(db), next = b.nextCount;
  const d = details(b, was ?? { name: '', unit: '', currency: 'USD', terms: 14, companyNo: '', address: {} as Address });
  if (next !== undefined && (typeof next !== 'number' || !Number.isInteger(next) || next < 1 || next > 999_999)) throw new Oops('The next number must be 1 or more');
  if (d.unit !== was?.unit) { const no = (await taken(db, [d.unit], was?.id ?? null))[d.unit]; if (no) throw new Oops(no, 409); }
  const values = [d.name, d.unit, d.currency, d.terms, d.companyNo, d.address];
  const id = await db.tx(async (t) => {
    const o = (await (was ? one<{ id: string }>(t, 'update invoice.orgs set name = $1, unit = $2, currency = $3, terms = $4, company_no = $5, address = $6 where id = $7 returning id', [...values, was.id])
      : one<{ id: string }>(t, 'insert into invoice.orgs (name, unit, currency, terms, company_no, address, last_used) values ($1,$2,$3,$4,$5,$6, now()) returning id', values)))!.id;
    if (next !== undefined && next !== was?.nextCount) await setNext(t, o, day.slice(0, 4), next as number);
    return o;
  }).catch((e) => { throw isTaken(e) ? new Oops(`${d.unit} was just taken by another organization. Choose another.`, 409) : e; });
  return c.json(await loadOrg(db, id, day), was ? 200 : 201);
}
/** The count is written first, so an invoice that is being sent right now is waited for before the check. */
async function setNext(db: Db, id: string, year: string, next: number) {
  await db.q('insert into invoice.counters as c (org_id, year, next) values ($1,$2,$3) on conflict (org_id, year) do update set next = excluded.next', [id, Number(year), next]);
  const used = await one<{ number: string; n: number }>(db, `select number, substring(number from $2)::int as n from invoice.invoices where org_id = $1 and number ~ $2 order by n desc limit 1`, [id, `[A-Z]${year}([0-9]{3,6})$`]);
  if (used && next <= used.n) throw new Oops(`${used.number} is used already. The next number must be ${used.n + 1} or more.`);
}
r.post('/api/orgs', (c) => save(c, null));
r.get('/api/orgs/:id', async (c) => c.json(await theOrg(c)));
r.put('/api/orgs/:id', async (c) => save(c, await theOrg(c)));

r.delete('/api/orgs/:id', async (c) => {
  const o = await theOrg(c);
  await c.get('db').tx(async (t) => {
    await t.q('select 1 from invoice.orgs where id = $1 for update', [o.id]);
    const n = (await one<{ sent: number; waiting: number }>(t, `select count(number)::int as sent, (count(*) filter (where number is null and status <> 'draft'))::int as waiting from invoice.invoices where org_id = $1`, [o.id]))!;
    if (n.sent) throw new Oops(`${o.name} has ${n.sent} ${n.sent === 1 ? 'invoice' : 'invoices'}, so it can not be deleted. Your records need ${n.sent === 1 ? 'it' : 'them'}.`, 409);
    if (n.waiting) throw new Oops(`${o.name} has invoices waiting to go out. Stop them first.`, 409);
    await t.q(`update invoice.invoices set org_id = null, people = '{"to":[],"cc":[],"bcc":[]}', updated_at = now() where org_id = $1`, [o.id]);
    await t.q('delete from invoice.orgs where id = $1', [o.id]);
  });
  return c.json({ ok: true });
});

// The old picture stays: invoices that were sent with it still show it.
async function setLogo(c: Ctx, logo: string | null) { const o = await theOrg(c); await c.get('db').q('update invoice.orgs set logo = $2 where id = $1', [o.id, logo]); return c.json({ ...o, logo }); }
r.put('/api/orgs/:id/logo', async (c) => { await orgId(c); return setLogo(c, await savePicture(c.env, c.req.raw)); });
r.delete('/api/orgs/:id/logo', (c) => setLogo(c, null));

/* ---------- people and saved items ---------- */
/** One page: the five used last on top, then by name. */
async function list<T>(c: Ctx, table: 'people' | 'items', select: string, org: string | null) {
  const db = c.get('db'), at = pageOf(c), where = `${org ? 't.org_id = $1' : 'true'} and not t.hidden`, params = org ? [org] : [];
  const recent = `select t.id from invoice.${table} t where ${where} and t.last_used is not null order by t.last_used desc, t.id limit 5`;
  const p = await searchPage<T>(db, { select, from: `invoice.${table} t`, where, params, column: 't.search', name: 't.name', order: `case when t.id in (${recent}) then t.last_used end desc nulls last, lower(t.name), ${table === 'people' ? 't.email' : 't.id'}, t.id`, ...at });
  if (!at.q) p.recent = (await db.q(recent, params)).length;
  return c.json(p);
}
const personCols = 't.id, t.name, t.email, t.phone', itemCols = 't.id, t.name, t.details, t.price';
r.get('/api/people', (c) => list<Person>(c, 'people', `${personCols}, (select o.name from invoice.orgs o where o.id = t.org_id) as org`, null));
r.get('/api/orgs/:id/people', async (c) => list<Person>(c, 'people', personCols, await orgId(c)));
r.get('/api/orgs/:id/items', async (c) => list<Item>(c, 'items', itemCols, await orgId(c)));

type Row = { id: string; org_id: string };
const row = async <T>(c: Ctx, table: 'people' | 'items', cols: string, what: string) => need(isId(c.req.param('id')!) ? await one<T & Row>(c.get('db'), `select ${cols}, t.org_id from invoice.${table} t where t.id = $1`, [c.req.param('id')]) : null, what);
/** Runs a save. When the email or name is there already, says who has it. */
async function once<T>(c: Ctx, run: () => Promise<T | null>, table: 'people' | 'items', org: string, key: string) {
  try { return need(await run()); } catch (e) {
    if (!isTaken(e)) throw e;
    const x = await one<{ name: string }>(c.get('db'), `select name from invoice.${table} where org_id = $1 and not hidden and lower(${table === 'people' ? 'email' : 'name'}) = lower($2)`, [org, key]);
    throw new Oops(table === 'people' ? `${x?.name ?? 'Someone'} already has ${key}` : `${x?.name ?? key} is saved already`, 409);
  }
}

function person(b: Record<string, unknown>) {
  const name = str(b.name), email = str(b.email, 300);
  if (!name) throw new Oops("Write the person's name"); if (!isEmail(email)) throw new Oops('This email address is not right');
  return [name, email, str(b.phone, 40)] as const;
}
// Someone just added counts as used, so they are on top of the next list.
r.post('/api/orgs/:id/people', async (c) => { const org = await orgId(c), [name, email, phone] = person(await body(c)); return c.json(await once(c, () => one<Person>(c.get('db'), 'insert into invoice.people as t (org_id, name, email, phone, last_used) values ($1,$2,$3,$4, now()) returning ' + personCols, [org, name, email, phone]), 'people', org, email), 201); });
r.get('/api/people/:id', async (c) => { const { org_id, ...p } = await row<Person>(c, 'people', personCols, 'This person'); return c.json(p); });
r.put('/api/people/:id', async (c) => { const p = await row<Person>(c, 'people', personCols, 'This person'), [name, email, phone] = person({ ...p, ...(await body(c)) }); return c.json(await once(c, () => one<Person>(c.get('db'), 'update invoice.people t set name = $2, email = $3, phone = $4 where id = $1 returning ' + personCols, [p.id, name, email, phone]), 'people', p.org_id, email)); });
r.delete('/api/people/:id', async (c) => {
  const p = await row<Person>(c, 'people', personCols, 'This person');
  await c.get('db').tx(async (t) => {
    await t.q('update invoice.people set hidden = true where id = $1', [p.id]);
    await t.q(`update invoice.orgs set last_people = jsonb_build_object('to', (last_people->'to') - $2::text, 'cc', (last_people->'cc') - $2::text, 'bcc', (last_people->'bcc') - $2::text) where id = $1`, [p.org_id, p.id]);
  });
  return c.json({ ok: true });
});

const topPrice = 1e13;
function item(b: Record<string, unknown>) {
  const name = str(b.name), list = (Array.isArray(b.details) ? b.details : []).map((x) => str(x)).filter(Boolean), price = b.price;
  if (!name) throw new Oops("Write the item's name"); if (list.length > 5) throw new Oops('Details can have up to 5 lines');
  if (typeof price !== 'number' || !Number.isInteger(price) || price < 0 || price > topPrice) throw new Oops('The price is not right');
  return [name, list, price] as const;
}
r.post('/api/orgs/:id/items', async (c) => { const org = await orgId(c), x = item(await body(c)); return c.json(await once(c, () => one<Item>(c.get('db'), 'insert into invoice.items as t (org_id, name, details, price, last_used) values ($1,$2,$3::jsonb,$4, now()) returning ' + itemCols, [org, ...x]), 'items', org, x[0]), 201); });
r.put('/api/items/:id', async (c) => { const t = await row<Item>(c, 'items', itemCols, 'This item'), x = item({ ...t, ...(await body(c)) }); return c.json(await once(c, () => one<Item>(c.get('db'), 'update invoice.items t set name = $2, details = $3::jsonb, price = $4 where id = $1 returning ' + itemCols, [t.id, ...x]), 'items', t.org_id, x[0])); });
r.delete('/api/items/:id', async (c) => { const t = await row<Item>(c, 'items', itemCols, 'This item'); await c.get('db').q('update invoice.items set hidden = true where id = $1', [t.id]); return c.json({ ok: true }); });

/* ---------- import: Postgres reads and checks the rows itself, because the Worker has 10 ms ---------- */
const clean = (x: string) => `btrim(regexp_replace(coalesce(${x}, ''), '[\\x01-\\x1f\\x7f]', ' ', 'g'))`;
const imports = {
  people: { key: 'email', insert: `insert into invoice.people (org_id, name, email, phone) select distinct on (lower(email)) $1::uuid, left(name, 200), email, left(phone, 40) from (select n, ${clean(`x->>'name'`)} as name, ${clean(`x->>'email'`)} as email, ${clean(`x->>'phone'`)} as phone from raw) y where name <> '' and length(email) < 255 and email ~ $3 order by lower(email), n` },
  items: { key: 'name', insert: `insert into invoice.items (org_id, name, details, price) select distinct on (lower(name)) $1::uuid, name, details, price::bigint from (select n, left(${clean(`x->>'name'`)}, 200) as name, case when x->>'price' ~ $3 then (x->>'price')::numeric end as price,
    coalesce((select jsonb_agg(left(d, 200) order by i) from (select i, ${clean('v')} as d from jsonb_array_elements_text(case jsonb_typeof(x->'details') when 'array' then x->'details' else '[]' end) with ordinality e(v, i)) f where d <> ''), '[]') as details from raw) y where name <> '' and price <= ${topPrice} and jsonb_array_length(details) <= 5 order by lower(name), n` },
};
/** Bad text for Postgres (not JSON, not a list) is the sender's mistake, not ours. */
const asked = <T>(q: Promise<T>) => q.catch((e) => { throw String(e?.code).startsWith('22') ? new Oops('The rows were not understood') : e; });
async function bigText(c: Ctx) { const t = await c.req.text(); if (t.length > 8_000_000) throw new Oops('This file is too big. Split it into smaller files.'); return t; }

for (const kind of ['people', 'items'] as const) {
  const { key, insert } = imports[kind];
  /** Which of these emails (or names) are saved already. */
  r.post(`/api/orgs/:id/${kind}/check`, async (c) => {
    const saved = await asked(c.get('db').q<{ k: string }>(`select k from jsonb_array_elements_text($2::text::jsonb->'keys') k where lower(k) in (select lower(${key}) from invoice.${kind} where org_id = $1 and not hidden)`, [await orgId(c), await bigText(c)]));
    return c.json({ saved: saved.map((x) => x.k) });
  });
  r.post(`/api/orgs/:id/${kind}/import`, async (c) => {
    const a = (await asked(one<{ total: number; added: number }>(c.get('db'), `with all_rows as (select x, n from jsonb_array_elements($2::text::jsonb->'rows') with ordinality e(x, n)), raw as (select * from all_rows where (select count(*) from all_rows) <= 5000),
      added as (${insert} on conflict do nothing returning 1) select (select count(*)::int from all_rows) as total, count(*)::int as added from added`, [await orgId(c), await bigText(c), kind === 'people' ? emailPattern : '^[0-9]{1,14}$'])))!;
    if (a.total > 5000) throw new Oops('Up to 5,000 rows can be added at one time');
    return c.json({ added: a.added });
  });
}
