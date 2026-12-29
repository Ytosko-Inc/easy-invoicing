import { isDay } from '../../shared/dates';
import { statusName } from '../../shared/status';
import type { InvoiceEvent, InvoiceLite, InvoiceRow, Page, Status } from '../../shared/types';
import { one } from '../db';
import { isId, need, pageOf, routes, type Ctx } from '../http';
import { loadSettings, statusSql } from '../load';
import { anywhere, atStart, wordsOf } from '../search';

const r = routes();
export default r;

const statuses = Object.keys(statusName) as Status[], shown = statusSql('$1');
/** The most invoices that can be chosen at one time. */
const MOST = 5000;

/** The filters from the address as SQL, and how many invoices each status has with the other filters. `$1` is today. */
async function filters(c: Ctx) {
  const db = c.get('db'), { today } = await loadSettings(db), { q } = pageOf(c), params: unknown[] = [today], add = (v: unknown) => `$${params.push(v)}`;
  const get = (k: string) => c.req.query(k) ?? '', status = statuses.filter((s) => get('status').split(',').includes(s)), org = get('org'), person = get('person'), from = get('from'), to = get('to'), words = wordsOf(q);
  const base: string[] = [];
  if (org) base.push(isId(org) ? `i.org_id = ${add(org)}` : 'false');
  if (person) { const p = isId(person) && add(person); base.push(p ? `(i.people->'to' ? ${p} or i.people->'cc' ? ${p} or i.people->'bcc' ? ${p})` : 'false'); }
  if (isDay(from)) base.push(`i.issued_on >= ${add(from)}::date`);
  if (isDay(to)) base.push(`i.issued_on <= ${add(to)}::date`);
  const kept = params.length;
  // The organization is searched by its name and unit code of today too, because an invoice keeps the name it was sent with.
  const look = (op: '~' | 'like', make: (w: string) => string) => {
    params.length = kept;
    return ['$1::date is not null', ...base, ...words.map((w) => { const p = add(make(w)); return `(i.search ${op} ${p} or i.org_id in (select o.id from invoice.orgs o where o.search ${op} ${p}))`; })].join(' and ');
  };
  const count = (where: string) => db.q<{ status: Status; n: number }>(`select ${shown} as status, count(*)::int as n from invoice.invoices i where ${where} group by 1`, params);
  let where = look('~', atStart), found = await count(where);
  if (words.length && !found.length) { where = look('like', anywhere); found = await count(where); }
  const counts = Object.fromEntries(statuses.map((s) => [s, found.find((x) => x.status === s)?.n ?? 0])) as Record<Status, number>;
  if (status.length) where += ` and ${shown} in (select jsonb_array_elements_text(${add(status)}::jsonb))`;
  return { db, params, counts, where, total: (status.length ? status : statuses).reduce((a, s) => a + counts[s], 0) };
}
/** Drafts and waiting ones first, then newest. */
const order = '(i.number is not null), i.issued_on desc nulls first, i.created_at desc, i.id';
const cols = `i.id, i.number, ${shown} as status, i.received, i.paused, i.no_email as "noEmail", i.bounced`;
const left = `case when i.status in ('unpaid','part') then greatest(i.total - i.received, 0) else 0 end`;

r.get('/api/invoices', async (c) => {
  const { db, params, counts, total, where } = await filters(c), { page: asked, size } = pageOf(c), page = Math.min(asked, Math.max(1, Math.ceil(total / size)));
  const rows = total ? await db.q<InvoiceRow>(`select ${cols}, i.currency, i.total, ${left} as left, i.issued_on as issued, i.due_on as due, i.next_at as "nextAt",
    i.paid_on as "paidOn", i.cancelled_on as "cancelledOn", i.refunded_on as "refundedOn", i.overdue_shown as "overdueShown",
    (select jsonb_build_object('id', o.id, 'name', o.name, 'unit', o.unit, 'logo', o.logo) from invoice.orgs o where o.id = i.org_id) as org
    from invoice.invoices i where ${where} order by ${order} limit ${size} offset ${(page - 1) * size}`, params) : [];
  return c.json({ rows, total, page, size, counts });
});

/** Every invoice that fits, with only what is needed to choose what to do with it. For "Select all" and the ZIP. */
r.get('/api/invoices/ids', async (c) => {
  const { db, params, total, where } = await filters(c);
  return c.json({ rows: await db.q<InvoiceLite>(`select ${cols} from invoice.invoices i where ${where} order by ${order} limit ${MOST}`, params), total });
});

r.get('/api/invoices/:id/events', async (c) => {
  const db = c.get('db'), x = c.req.param('id'), { page: asked } = pageOf(c), size = 7;
  const { id } = need(await one<{ id: string }>(db, `select id from invoice.invoices where ${isId(x) ? 'id' : 'number'} = $1`, [x]), 'This invoice');
  const { total, reminded } = (await one<{ total: number; reminded: string | null }>(db, `select count(*)::int as total, max(at) filter (where text like 'Reminder sent%') as reminded from invoice.events where invoice_id = $1`, [id]))!;
  const page = Math.min(asked, Math.max(1, Math.ceil(total / size)));
  const rows = await db.q<InvoiceEvent>(`select e.id::text, e.at, e.text from invoice.events e where e.invoice_id = $1 order by e.at desc, e.id desc limit ${size} offset ${(page - 1) * size}`, [id]);
  return c.json({ rows, total, page, size, reminded } satisfies Page<InvoiceEvent> & { reminded: string | null });
});

/* ---------- a table for the accountant. Postgres writes it, because the Worker has 10 ms ---------- */
/** Text in quotes. What a spreadsheet would run as a formula gets a ' in front. */
const text = (x: string) => {
  const t = `regexp_replace(coalesce(${x}, ''), '[\\x01-\\x1f]+', ' ', 'g')`;
  return `'"' || replace(case when ${t} ~ '^\\s*[=+@＝＋＠－-]' then '''' || ${t} else ${t} end, '"', '""') || '"'`;
};
const money = (x: string) => `((${x}) / 100.0)::numeric(20,2)::text`, day = (x: string) => `coalesce(${x}::text, '')`;
const table: [string, string][] = [
  ['Number', text('i.number')], ['Issued', day('i.issued_on')], ['Due', day('i.due_on')], ['Paid', day('i.paid_on')], ['Cancelled', day('i.cancelled_on')], ['Refunded', day('i.refunded_on')],
  ['Organization', text(`coalesce(i.snapshot->'org'->>'name', (select o.name from invoice.orgs o where o.id = i.org_id))`)],
  ['Status', `case ${shown} ${statuses.map((s) => `when '${s}' then '${statusName[s]}'`).join(' ')} end`], ['Currency', 'i.currency'],
  ['Subtotal', money('s.subtotal')], ['Discount', money('d.discount')], ['Tax', money('i.total - s.subtotal + d.discount')], ['Total', money('i.total')], ['Received', money('i.received')], ['Left', money(left)],
];
r.get('/api/invoices.csv', async (c) => {
  const { db, params, where } = await filters(c);
  const { csv } = (await one<{ csv: string | null }>(db, `select string_agg(${table.map((x) => x[1]).join(` || ',' || `)}, E'\\r\\n' order by i.issued_on, i.number) as csv from invoice.invoices i
    cross join lateral (select coalesce(sum(case when i.content->'roundUp' = 'true' then ceil(round(n) / 100) * 100 else round(n) end), 0) as subtotal from (select (l->>'qty')::numeric * (l->>'price')::numeric as n from jsonb_array_elements(i.content->'lines') l) x) s
    cross join lateral (select case i.content->'discount'->>'kind' when 'percent' then least(s.subtotal, round(s.subtotal * (i.content->'discount'->>'value')::numeric / 100)) when 'amount' then least(s.subtotal, (i.content->'discount'->>'value')::numeric) else 0 end as discount) d
    where i.number is not null and ${where}`, params))!;
  // The first letter tells Excel that this is UTF-8.
  return c.body(`\ufeff${table.map((x) => x[0]).join(',')}\r\n${csv ? `${csv}\r\n` : ''}`, 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="invoices.csv"' });
});
