import { at, isDay } from '../../shared/dates';
import { emptyContent, nameOf } from '../../shared/defaults';
import { sameMail } from '../../shared/mail/values';
import { totals } from '../../shared/money';
import { missing, nextSend } from '../../shared/ready';
import type { Content, InvoiceToEdit, MailKind, Mode, People, Person, Settings, Texts } from '../../shared/types';
import { checkContent, checkPeople, checkSchedule, checkTexts, searchOf } from '../content';
import { one, type Db } from '../db';
import type { Env } from '../env';
import { Oops, body, isId, need, routes, type Ctx } from '../http';
import { loadInvoice, loadSettings, newCode, type InvoiceDb } from '../load';
import { addEvent } from '../queue';
import { lastRun } from '../send';

const r = routes();
export default r;

type Row = InvoiceDb & { first_texts: Texts | null; updated_at: string };
const what = 'This invoice', nobody: People = { to: [], cc: [], bcc: [] };
const rowOf = async (db: Db, id: string) => need(await one<Row>(db, `select * from invoice.invoices where ${isId(id) ? 'id' : 'number'} = $1`, [id]), what);

export async function loadToEdit(db: Db, env: Pick<Env, 'APP_URL'>, id: string, settings?: Settings): Promise<InvoiceToEdit> {
  const row = await rowOf(db, id), [v, last] = await Promise.all([loadInvoice(db, env, { id: row.id }, settings), lastRun(db, row.id)]);
  return { ...need(v, what), firstTexts: row.first_texts ?? row.texts, updatedAt: row.updated_at, runs: row.runs, lastRun: last };
}
r.get('/api/invoices/:id', async (c) => c.json(await loadToEdit(c.var.db, c.env, c.req.param('id'))));

type OrgDb = { id: string; name: string; currency: string; terms: number };
const orgOf = (db: Db, id: string | null) => (id ? one<OrgDb>(db, 'select id, name, currency, terms from invoice.orgs where id = $1', [id]) : Promise.resolve(null));
/** With one person only, that person is in To. */
async function onlyPerson(db: Db, org: string): Promise<People> { const p = await db.q<{ id: string }>('select id from invoice.people where org_id = $1 and not hidden limit 2', [org]); return p.length === 1 ? { ...nobody, to: [p[0]!.id] } : nobody; }

/** What a new invoice starts with: the organization's terms, and the payment method and look of the last invoice. */
async function startContent(db: Db, s: Settings, org: OrgDb | null): Promise<Content> {
  const last = await one<{ style: Content['style'] }>(db, `select content->>'style' as style from invoice.invoices order by created_at desc limit 1`);
  return { ...emptyContent(nameOf(s), s.sending.local, org?.terms), style: last?.style === 'band' ? 'band' : 'line', methodId: await usualMethod(db, org?.id ?? null) };
}
/** The one on this organization's last invoice, else on the last invoice of all, else the oldest. Never a removed one. */
const usualMethod = async (db: Db, org: string | null) => (await one<{ id: string }>(db, `select m.id from invoice.methods m left join lateral (select i.org_id = $1::uuid as same, i.created_at from invoice.invoices i where i.content->>'methodId' = m.id::text order by (i.org_id = $1::uuid) desc nulls last, i.created_at desc limit 1) u on true
  where not m.hidden order by u.same desc nulls last, u.created_at desc nulls last, m.created_at limit 1`, [org]))?.id ?? null;

r.post('/api/invoices', async (c) => {
  const db = c.var.db, b = await body<{ orgId?: unknown; from?: unknown }>(c), s = await loadSettings(db);
  const from = typeof b.from === 'string' ? await rowOf(db, b.from) : null, asked = from ? from.org_id : b.orgId ?? null;
  if (asked !== null && (typeof asked !== 'string' || !isId(asked))) throw new Oops('This organization was not found', 404);
  const org = await orgOf(db, asked); if (asked && !org) throw new Oops('This organization was not found', 404);
  let content = await startContent(db, s, org), people = org ? await onlyPerson(db, org.id) : nobody, texts = s.texts;
  if (from) {
    const method = await one(db, 'select 1 from invoice.methods where id::text = $1 and not hidden', [from.content.methodId]);
    content = { ...from.content, issueDate: null, methodId: method ? from.content.methodId : content.methodId };
    const here = new Set((await db.q<{ id: string }>('select id from invoice.people where org_id = $1 and not hidden and id::text in (select jsonb_array_elements_text($2::jsonb))', [from.org_id, [...from.people.to, ...from.people.cc, ...from.people.bcc]])).map((p) => p.id));
    people = { to: from.people.to.filter((p) => here.has(p)), cc: from.people.cc.filter((p) => here.has(p)), bcc: from.people.bcc.filter((p) => here.has(p)) };
    // An email the owner changed on the original comes along; the others are the ones from Settings today.
    const first = from.first_texts ?? from.texts; texts = { ...s.texts };
    for (const k of Object.keys(first) as MailKind[]) if (from.texts[k] && !sameMail(from.texts[k], first[k])) texts[k] = from.texts[k];
  }
  const id = await db.tx(async (t) => {
    const v = (await one<{ id: string }>(t, 'insert into invoice.invoices (code, org_id, people, content, texts, first_texts, currency, total, search) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id',
      [newCode(), org?.id ?? null, people, content, texts, s.texts, from && from.total > 0 ? from.currency : org?.currency ?? 'USD', totals(content.lines, content.discount, content.tax).total, searchOf(null, org?.name ?? '', content)]))!.id;
    await addEvent(t, v, from ? `Copied from ${from.number ?? 'another draft'}` : 'Created'); return v;
  });
  return c.json(await loadToEdit(db, c.env, id, s), 201);
});

const modes: Mode[] = ['now', 'later', 'rec', 'none'];
type Change = Partial<Record<'orgId' | 'people' | 'content' | 'texts' | 'mode' | 'schedule' | 'paidOn' | 'currency' | 'updatedAt', unknown>>;
/**
 * Saves the parts that are sent along. `updatedAt` is what the editor saw last: when another tab saved something else in between, nothing
 * is written. `currency` says that the prices are in the organization's currency; without it they stay in the one they were typed in. Drafts may be unfinished; a scheduled or recurring invoice must always be ready to go out, because nobody looks at it again.
 */
async function save(c: Ctx) {
  const db = c.var.db, b = await body<Change>(c), id = c.req.param('id')!, s = await loadSettings(db);
  const answer = await db.tx(async (t) => {
    const v = need(await one<Row>(t, `select * from invoice.invoices where ${isId(id) ? 'id' : 'number'} = $1 for update`, [id]), what), waiting = v.status === 'scheduled' || v.status === 'recurring';
    if (v.status !== 'draft' && !waiting) throw new Oops('This invoice was sent already, so it can not be changed here', 422);
    const orgId = b.orgId === undefined ? v.org_id : b.orgId; if (orgId !== null && (typeof orgId !== 'string' || !isId(orgId))) throw new Oops('This organization was not found', 404);
    const org = await orgOf(t, orgId); if (orgId && !org) throw new Oops('This organization was not found', 404);
    const people = b.people !== undefined ? await checkPeople(t, orgId, b.people) : orgId === v.org_id ? v.people : nobody;
    const content = b.content === undefined ? v.content : await checkContent(t, b.content), texts = b.texts === undefined ? v.texts : { ...v.texts, ...checkTexts(b.texts) };
    const mode = b.mode === undefined ? v.mode : (b.mode as Mode), schedule = b.schedule === undefined ? v.schedule : checkSchedule(b.schedule), paidOn = b.paidOn === undefined ? v.paid_first : b.paidOn;
    if (!modes.includes(mode)) throw new Oops('Choose when it goes out'); if (waiting && mode !== 'later' && mode !== 'rec') throw new Oops('Choose a day for this invoice, or send it now');
    if (v.status === 'recurring' && mode !== 'rec') throw new Oops('This invoice repeats. Stop recurring first, then change how it goes out.');
    if (paidOn !== null && (!isDay(paidOn) || paidOn > s.today)) throw new Oops('The date paid can not be in the future'); if (paidOn && mode === 'rec') throw new Oops('A recurring invoice can not be paid already');
    const total = totals(content.lines, content.discount, content.tax).total, currency = org && (b.currency === org.currency || !total) ? org.currency : v.currency;
    // The day stays when only the words changed, also after "Skip the next one".
    let status = v.status, next = v.next_at; const last = waiting ? await lastRun(t, v.id) : null;
    if (waiting && (b.schedule !== undefined || b.mode !== undefined)) { status = mode === 'rec' ? 'recurring' : 'scheduled'; const day = schedule && nextSend(schedule, { last, runs: v.runs }); next = day ? at(day, schedule!.time, schedule!.zone) : null; }
    const saved = await one<{ updated_at: string }>(t, `update invoice.invoices set org_id = $2, people = $3, content = $4, texts = $5, mode = $6, schedule = $7, paid_first = $8, currency = $9, total = $10, search = $11, status = $12, next_at = $13, updated_at = greatest(clock_timestamp(), updated_at + interval '1 millisecond')
      where id = $1 and ($14::timestamptz is null or date_trunc('milliseconds', updated_at) = $14::timestamptz
        or (org_id is not distinct from $2 and people = $3 and content = $4 and texts = $5 and mode = $6 and schedule is not distinct from $7 and paid_first is not distinct from $8)) returning updated_at`,
      [v.id, orgId, people, content, texts, mode, schedule, paidOn, currency, total, searchOf(v.number, org?.name ?? '', content), status, next, typeof b.updatedAt === 'string' && !Number.isNaN(Date.parse(b.updatedAt)) ? b.updatedAt : null]);
    if (!saved) throw new Oops('This invoice was changed in another tab or on another device', 409);
    if (waiting) {
      const now = (await loadInvoice(t, c.env, { id: v.id }, s))!, [gap] = missing({ ...now, orgId, myName: nameOf(s), last, runs: v.runs });
      if (gap) throw new Oops(gap.text); await addEvent(t, v.id, 'Changed');
    }
    return { updatedAt: saved.updated_at, nextAt: next };
  });
  return c.json(answer);
}
r.put('/api/invoices/:id', save);

r.delete('/api/invoices/:id', async (c) => {
  const v = await rowOf(c.var.db, c.req.param('id'));
  if (!(await c.var.db.q(`delete from invoice.invoices where id = $1 and status = 'draft' and number is null returning id`, [v.id])).length) throw new Oops('Only a draft can be deleted', 409);
  return c.json({ ok: true });
});

/** Who got the last invoice of this organization, with names. Removed people are left out. */
r.get('/api/orgs/:id/last-people', async (c) => {
  if (!isId(c.req.param('id'))) throw new Oops('This organization was not found', 404);
  return c.json(await c.var.db.q<Person>(`select p.id, p.name, p.email, p.phone from invoice.people p join invoice.orgs o on o.id = p.org_id where o.id = $1 and not p.hidden and p.id::text in (select jsonb_array_elements_text((o.last_people->'to') || (o.last_people->'cc') || (o.last_people->'bcc')))`, [c.req.param('id')]));
});
