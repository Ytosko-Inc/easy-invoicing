import { dayOf, isDay, moment } from '../../shared/dates';
import { isCurrency } from '../../shared/money';
import { buckets, shows, type Overview, type OverviewRow, type Show, type Unit } from '../../shared/overview';
import type { Currency, Day, Org, Rule } from '../../shared/types';
import { one, type Db } from '../db';
import { Oops, routes } from '../http';
import { loadSettings, statusSql } from '../load';

const r = routes();
export default r;

r.get('/api/overview', async (c) => {
  const x = (k: string) => c.req.query(k) || '', currency = x('currency'), show = x('show') as Show;
  return c.json(await overview(c.get('db'), { from: x('from'), to: x('to'), currency: isCurrency(currency) ? currency : 'USD', show: shows.includes(show) ? show : '' }));
});

/** The first day of the bar that `d` is in, the same as in `buckets`. $1 is the first day. */
const barOf: Record<Unit, string> = { day: 'd', week: '$1::date + (d - $1::date) / 7 * 7', month: `greatest(date_trunc('month', d)::date, $1::date)`, year: `greatest(date_trunc('year', d)::date, $1::date)` };
const isLate = `${statusSql('$4')} = 'overdue'`;
/**
 * Payments and unpaid invoices of the period ($1 to $2) in one currency ($3), added up for each bar. Every amount is rounded first, so any
 * grouping gives the same total. A payment uses the rates saved with it; everything else the newest ones. `materialized` reads those only once.
 */
const amounts = (unit: Unit) => `with r as materialized (select key as cur, value::numeric as per from (select usd from invoice.rates order by day desc limit 1) x, jsonb_each_text(x.usd) where value::numeric > 0),
  money as materialized (
    select 'paid' as kind, p.on_date as d, p.amount as a, i.currency as cur, case when i.currency <> $3::text then nullif((p.rates->>i.currency)::numeric, 0) end as own, case when i.currency <> $3::text then nullif((p.rates->>$3::text)::numeric, 0) end as own_to
      from invoice.payments p join invoice.invoices i on i.id = p.invoice_id where p.on_date between $1::date and $2::date
    union all
    select case when ${isLate} then 'overdue' else 'unpaid' end, i.issued_on, greatest(i.total - i.received, 0), i.currency, null, null from invoice.invoices i where i.status in ('unpaid','part') and i.issued_on between $1::date and $2::date),
  rated as (select kind, d, a, m.cur, m.cur <> $3::text as other, own is not null and own_to is not null as kept, case when m.cur = $3::text then a else round(coalesce(a * own_to / own, a * t.per / f.per)) end as value
    from money m left join r f on f.cur = m.cur left join r t on t.cur = $3::text)
  select kind, ${barOf[unit]} as day, coalesce(sum(value), 0)::bigint as amount, bool_or(other and value is not null) as converted, bool_or(other and not kept and value is not null) as guessed,
    coalesce(jsonb_agg(distinct cur) filter (where value is null), '[]') as missing
  from rated group by 1, 2`;

const orgCols = `case when o.id is null then null else jsonb_build_object('id', o.id, 'name', o.name, 'unit', o.unit, 'logo', o.logo) end as org`;
/** Which invoices belong to what is shown, newest first, and how many. $3 is today. */
const open = `i.status in ('unpaid','part') and i.issued_on between $1::date and $2::date and ${statusSql('$3')}`, newest = 'i.issued_on desc, i.created_at desc';
const lists: Record<Show | '', { from: string; where: string; order: string; count: string }> = {
  '': { from: 'invoice.invoices i', where: `i.number is not null and (i.issued_on between $1::date and $2::date or exists (select 1 from invoice.payments p where p.invoice_id = i.id and p.on_date between $1::date and $2::date))`, order: newest, count: '0' },
  paid: { from: '(select invoice_id, max(on_date) as day, max(created_at) as at, count(*) over ()::int as n from invoice.payments where on_date between $1::date and $2::date group by 1 order by 2 desc, 3 desc limit 6) p join invoice.invoices i on i.id = p.invoice_id', where: 'true', order: 'p.day desc, p.at desc', count: 'p.n' },
  unpaid: { from: 'invoice.invoices i', where: `${open} <> 'overdue'`, order: newest, count: 'count(*) over ()::int' },
  overdue: { from: 'invoice.invoices i', where: `${open} = 'overdue'`, order: newest, count: 'count(*) over ()::int' },
};
type Row = Omit<OverviewRow, 'org'> & { org: Pick<Org, 'id' | 'name' | 'unit' | 'logo'> | null; n: number };

export async function overview(db: Db, q: { from: string; to: string; currency: Currency; show: Show | '' }): Promise<Overview> {
  if ([q.from, q.to].some((d) => d && !isDay(d))) throw new Oops('Choose two days');
  const [s, all] = await Promise.all([loadSettings(db), one<{ first: Day | null; last: Day | null; rates: Day | null; method: boolean }>(db, `select least((select min(on_date) from invoice.payments), (select min(issued_on) from invoice.invoices)) as first,
    greatest((select max(on_date) from invoice.payments), (select max(issued_on) from invoice.invoices)) as last, (select max(day) from invoice.rates) as rates, exists (select 1 from invoice.methods where not hidden) as method`)]);
  const { today, business: b, sending } = s, { first, last, rates, method } = all!;
  // Without a period it is lifetime: from the first payment or invoice, to today or a later one.
  const [from, to] = [q.from || (first && first < today ? first : today), q.to || (!q.from && last && last > today ? last : today)].sort() as [Day, Day];
  const { unit, bars } = buckets(from, to), list = lists[q.show];
  const [sums, rows, next] = await Promise.all([
    db.q<{ kind: Show; day: Day; amount: number; converted: boolean; guessed: boolean; missing: Currency[] }>(amounts(unit), [from, to, q.currency, today]),
    db.q<Row>(`select i.id, i.number, ${statusSql('$3')} as status, i.currency, i.total, case when i.status in ('unpaid','part') then greatest(i.total - i.received, 0) else 0 end as left, i.due_on as due, i.paused,
        i.paid_on as "paidOn", i.cancelled_on as "cancelledOn", i.refunded_on as "refundedOn", i.bounced, ${list.count} as n, ${orgCols}
      from ${list.from} left join invoice.orgs o on o.id = i.org_id where ${list.where} order by ${list.order} limit 6`, [from, to, today]),
    db.q<{ id: string; at: string; rule: Rule | null; currency: Currency; total: number; org: Row['org'] }>(`select i.id, i.next_at as at, i.schedule->'rule' as rule, i.currency, i.total, ${orgCols} from invoice.invoices i left join invoice.orgs o on o.id = i.org_id
      where i.next_at is not null and not i.paused and i.status in ('scheduled','recurring') order by i.next_at, i.created_at limit 5`),
  ]);
  const of = (k: Show) => sums.filter((x) => x.kind === k), total = (k: Show) => of(k).reduce((a, x) => a + x.amount, 0);
  const shown = new Map(of(q.show || 'paid').map((x) => [x.day, x.amount])), missing = [...new Set(sums.flatMap((x) => x.missing))];
  return {
    today, first, from, to, currency: q.currency, show: q.show, totals: { paid: total('paid'), unpaid: total('unpaid'), overdue: total('overdue') },
    unit, bars: bars.map((x) => ({ ...x, amount: shown.get(x.from) ?? 0 })),
    rows: rows.map(({ n: _, ...x }) => x), count: rows[0]?.n ?? 0,
    next: next.map(({ at, ...x }) => ({ ...x, day: dayOf(at, sending.zone), time: moment(at, sending.zone).slice(-5) })),
    converted: sums.some((x) => x.converted), rateDay: sums.some((x) => x.guessed) ? rates : null, estimated: of('paid').some((x) => x.guessed), missing,
    start: first ? null : { business: !!(b.business && b.reply && (b.street || b.city)), method, mail: !!(s.keys.server && sending.domain) },
  };
}
