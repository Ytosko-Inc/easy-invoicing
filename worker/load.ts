import { brand } from '../brand';
import { defaultBusiness, defaultProfile, defaultSending, defaultSignature } from '../shared/defaults';
import { dayOf, todayIn } from '../shared/dates';
import { defaultTexts } from '../shared/mail/texts';
import { buildPaper } from '../shared/paper';
import type { Address, Business, Content, Currency, Day, Invoice, Method, Org, Payment, People, Person, Schedule, Settings, Status, Texts } from '../shared/types';
import { one, type Db } from './db';
import type { Env } from './env';
import { isId } from './http';

export async function loadSettings(db: Db): Promise<Settings> {
  const [parts, keys] = await Promise.all([db.q<{ part: string; value: object }>('select part, value from invoice.settings'), db.q<{ name: string; hint: string }>('select name, hint from invoice.secrets')]);
  const get = (p: string) => parts.find((x) => x.part === p)?.value ?? {}, hint = (n: string) => keys.find((k) => k.name === n)?.hint ?? null;
  const sending = { ...defaultSending, ...get('sending') };
  return { profile: { ...defaultProfile, ...get('profile') }, business: { ...defaultBusiness, ...get('business') }, signature: { ...defaultSignature, ...get('signature') }, texts: { ...defaultTexts, ...get('texts') }, sending, keys: { server: hint('server'), account: hint('account'), gemini: hint('gemini') }, today: todayIn(sending.zone) };
}

export type InvoiceDb = {
  id: string; code: string; org_id: string | null; number: string | null; status: Exclude<Status, 'overdue'>; people: People; content: Content; texts: Texts; mode: Invoice['mode']; schedule: Schedule | null;
  currency: Currency; total: number; received: number; paid_first: Day | null; issued_on: Day | null; due_on: Day | null; paid_on: Day | null; cancelled_on: Day | null; refunded_on: Day | null;
  sent_at: string | null; next_at: string | null; paused: boolean; runs: number; overdue_shown: boolean; no_email: boolean; bounced: string | null; snapshot: Snapshot | null; plan_id: string | null; revision: number; pdf_key: string | null; pdf_revision: number | null; created_at: string;
};
export type Snapshot = { org: Pick<Org, 'name' | 'companyNo' | 'address' | 'logo' | 'currency' | 'unit'>; person: Person | null; business: Business; method: Method | null };

/** Overdue is worked out here and in `statusSql`, nowhere else. */
export const shownStatus = (v: Pick<InvoiceDb, 'status' | 'due_on' | 'overdue_shown'>, today: Day): Status => ((v.status === 'unpaid' || v.status === 'part') && (v.overdue_shown || (!!v.due_on && v.due_on < today)) ? 'overdue' : v.status);
/** The same rule in SQL. `today` is a parameter such as `$2`. */
export const statusSql = (today: string, t = 'i') => `case when ${t}.status in ('unpaid','part') and (${t}.overdue_shown or ${t}.due_on < ${today}::date) then 'overdue' else ${t}.status end`;

export const numberOf = (unit: string, year: number | string, n: number) => `${brand.numberPrefix}${unit}${year}${String(n).padStart(3, '0')}`;
export const linkOf = (env: Pick<Env, 'APP_URL'>, code: string) => `${env.APP_URL}/i/${code}`;
export const newCode = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, '-').replace(/\//g, '_');

const blank: Address = { street: '', street2: '', city: '', state: '', zip: '', country: '' };
type OrgDb = { id: string; name: string; unit: string; currency: Currency; terms: number; company_no: string; address: Partial<Address>; logo: string | null; last_people: People; next: number | null; people: number; items: number };
export async function loadOrg(db: Db, idOrUnit: string, today: Day): Promise<Org | null> {
  const y = today.slice(0, 4), o = await one<OrgDb>(db, `select o.id, o.name, o.unit, o.currency, o.terms, o.company_no, o.address, o.logo, o.last_people, (select next from invoice.counters c where c.org_id = o.id and c.year = $2) as next,
    (select count(*)::int from invoice.people p where p.org_id = o.id and not p.hidden) as people, (select count(*)::int from invoice.items t where t.org_id = o.id and not t.hidden) as items
    from invoice.orgs o where ${isId(idOrUnit) ? 'o.id = $1' : 'o.unit = upper($1)'}`, [idOrUnit, Number(y)]);
  return o && { id: o.id, name: o.name, unit: o.unit, currency: o.currency, terms: o.terms, companyNo: o.company_no, address: { ...blank, ...o.address }, logo: o.logo, nextCount: o.next ?? 1, nextNumber: numberOf(o.unit, y, o.next ?? 1), peopleCount: o.people, itemsCount: o.items, lastPeople: o.last_people };
}
const methodCols = 'id, type, name, holder, number, branch, kind, swift, routing, currency';
export const loadMethod = (db: Db, id: string | null) => (id ? one<Method>(db, `select ${methodCols} from invoice.methods where id = $1`, [id]) : Promise.resolve(null));
export const peopleByIds = async (db: Db, p: People): Promise<Person[]> => { const ids = [...p.to, ...p.cc, ...p.bcc]; return ids.length ? db.q<Person>('select id, name, email, phone from invoice.people where id::text in (select jsonb_array_elements_text($1::jsonb))', [ids]) : []; };

/** One invoice with everything the screens, the PDF and the emails need. A sent invoice uses its own saved copy, never today's details. */
export async function loadInvoice(db: Db, env: Pick<Env, 'APP_URL'>, where: { id?: string; code?: string }, settings?: Settings): Promise<Invoice | null> {
  const [col, val] = where.code ? ['code', where.code] : isId(where.id ?? '') ? ['id', where.id] : ['number', where.id];
  const v = await one<InvoiceDb>(db, `select * from invoice.invoices where ${col} = $1`, [val]); if (!v) return null;
  const s = settings ?? (await loadSettings(db)), [org, chosen, method, payments] = await Promise.all([v.org_id ? loadOrg(db, v.org_id, s.today) : null, peopleByIds(db, v.people), v.snapshot ? null : loadMethod(db, v.content.methodId), db.q<{ id: string; on_date: Day; amount: number; fee: number; method_id: string | null }>('select id, on_date, amount, fee, method_id from invoice.payments where invoice_id = $1 order by created_at, id', [v.id])]);
  const status = shownStatus(v, s.today), issued = v.issued_on ?? v.content.issueDate ?? (v.next_at ? dayOf(v.next_at, v.schedule?.zone ?? s.sending.zone) : s.today);
  const snap: Snapshot = v.snapshot ?? { org: org ?? { name: '', companyNo: '', unit: '', address: blank, logo: null, currency: v.currency }, person: chosen.find((p) => p.id === v.people.to[0]) ?? null, business: s.business, method };
  const received = v.received, left = ['unpaid', 'part', 'overdue'].includes(status) ? Math.max(0, v.total - received) : 0;
  return {
    id: v.id, code: v.code, number: v.number, status, org, people: v.people, chosen, content: v.content, texts: v.texts, mode: v.mode, schedule: v.schedule, paidFirst: v.paid_first, currency: v.currency, total: v.total, received, left,
    issued: v.issued_on, due: v.due_on, sentAt: v.sent_at, nextAt: v.next_at, paused: v.paused, paidOn: v.paid_on, cancelledOn: v.cancelled_on, refundedOn: v.refunded_on, overdueShown: v.overdue_shown, noEmail: v.no_email, bounced: v.bounced,
    payments: payments.map((p): Payment => ({ id: p.id, date: p.on_date, amount: p.amount, methodId: p.method_id, fee: p.fee })),
    paper: buildPaper({ number: v.number ?? org?.nextNumber ?? '', status, content: v.content, org: snap.org, person: snap.person, business: snap.business, method: snap.method, issued, due: v.due_on, paidFirst: v.paid_first, paidOn: v.paid_on, cancelledOn: v.cancelled_on, refundedOn: v.refunded_on, received, link: linkOf(env, v.code) }),
  };
}
