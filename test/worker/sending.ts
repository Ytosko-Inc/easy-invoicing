import { vi } from 'vitest';
import { emptyContent } from '../../shared/defaults';
import { defaultTexts } from '../../shared/mail/texts';
import type { Content, Invoice, Schedule, Texts } from '../../shared/types';
import type { Db } from '../../worker/db';
import type { Env } from '../../worker/env';
import { newCode } from '../../worker/load';
import { saveSecret } from '../../worker/secrets';
import { testDb } from './db';

export type Sent = { From: string; To: string; Cc?: string; Bcc?: string; ReplyTo?: string; Subject: string; HtmlBody: string; TextBody: string; Metadata?: Record<string, string>; Headers: { Name: string; Value: string }[]; Attachments?: { Name: string; ContentType: string; Content: string }[] };
type Reply = Response | 'lost' | (() => Response | 'lost');
export const answer = { ok: (id = crypto.randomUUID() as string, note = 'OK') => Response.json({ ErrorCode: 0, Message: note, MessageID: id }), busy: () => new Response('{}', { status: 429 }), no: (code: number, status = 422) => Response.json({ ErrorCode: code, Message: 'No' }, { status }) };

/** A world of its own: database, Postmark, PDF maker and clock. Nothing leaves the computer. */
export async function world(now = '2027-01-31T04:00:00Z', own?: Db & { close(): Promise<void> }) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  const db = own ?? (await testDb()), sent: Sent[] = [], owner: Sent[] = [], replies: Reply[] = [], files = new Map<string, Uint8Array>(), prints: string[] = [];
  const w = {
    db, sent, /** What Postmark says next; when empty it says yes. */ replies, /** Emails to the owner. */ owner, files, prints, postmarkUp: true,
    print: (() => new Response('%PDF-1.4 ' + prints.length)) as () => Response,
    env: {
      APP_URL: 'https://x.test', OWNER_EMAIL: 'owner@example.com', ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'), WEBHOOK_SECRET: 'long random text',
      BROWSER: { quickAction: async (_: string, o: { url: string }) => { prints.push(o.url); return w.print(); } },
      FILES: { get: async (k: string) => { const b = files.get(k); return b ? { arrayBuffer: async () => b.slice().buffer } : null; }, put: async (k: string, b: Uint8Array) => { files.set(k, b); } },
    } as unknown as Env,
    clock: (t: string | number) => vi.setSystemTime(typeof t === 'number' ? Date.now() + t * 6e4 : new Date(t)),
    one: async <T = Record<string, any>>(text: string, p?: unknown[]) => (await db.q<T>(text, p))[0]!,
    row: (id: string) => w.one('select * from invoice.invoices where id = $1', [id]),
    jobs: (id: string) => db.q<Record<string, any>>('select * from invoice.jobs where invoice_id = $1 order by seq', [id]),
    events: async (id: string) => (await db.q<{ text: string }>('select text from invoice.events where invoice_id = $1 order by id', [id])).map((e) => e.text),
    org: '', other: '', alex: '', cc: '', method: '',
    async add(o: { status?: string; mode?: string; schedule?: Schedule; content?: Partial<Content>; texts?: Partial<Texts>; to?: string[]; cc?: string[]; next?: string; paid?: string; currency?: string; org?: string } = {}) {
      const content: Content = { ...emptyContent('Robin Sample', 'billing', 14), lines: [{ name: 'Website design', details: ['Landing page'], qty: 1, price: 85000 }], methodId: w.method, ...o.content };
      return (await w.one<{ id: string }>('insert into invoice.invoices (code, org_id, status, mode, schedule, people, content, texts, currency, total, next_at, paid_first) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id',
        [newCode(), o.org ?? w.org, o.status ?? 'draft', o.mode ?? 'now', o.schedule ?? null, { to: o.to ?? [w.alex], cc: o.cc ?? [], bcc: [] }, content, { ...defaultTexts, ...o.texts }, o.currency ?? 'GBP', 85000, o.next ?? null, o.paid ?? null])).id;
    },
    close: async () => { vi.useRealTimers(); vi.unstubAllGlobals(); await db.close(); },
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://open.er-api.com/')) return new Response(null, { status: 503 });
    if (!w.postmarkUp) throw new TypeError('no network');
    if (url.endsWith('/server')) return Response.json({ Name: 'Test' });
    if (!url.startsWith('https://api.postmarkapp.com/email')) throw new Error(`Not allowed in a test: ${url}`);
    const m = JSON.parse(init!.body as string) as Sent; if (m.To === 'owner@example.com') { owner.push(m); return answer.ok(); }
    sent.push(m); const r = replies.shift() ?? answer.ok, x = typeof r === 'function' ? r() : r; if (x === 'lost') throw new DOMException('too slow', 'TimeoutError'); return x;
  });
  const put = (part: string, value: object) => db.q('insert into invoice.settings (part, value) values ($1,$2)', [part, value]);
  await put('profile', { name: 'Robin Sample' }); await put('business', { business: 'Sample Business', name: 'Robin Sample', reply: 'hello@example.com' }); await put('sending', { zone: 'Asia/Dhaka', time: '10:00', domain: 'mail.example.com', local: 'billing' });
  await saveSecret(w.env, db, 'server', 'POSTMARK_API_TEST');
  const id = async (text: string, p: unknown[] = []) => (await w.one<{ id: string }>(text, p)).id;
  w.method = await id(`insert into invoice.methods (type, name, holder, number) values ('bank','Example Bank','Robin Sample','0000') returning id`);
  w.org = await id(`insert into invoice.orgs (name, unit, currency) values ('Example Studio','EXS','GBP') returning id`); w.other = await id(`insert into invoice.orgs (name, unit, currency) values ('Northwind Ltd','NWL','USD') returning id`);
  w.alex = await id(`insert into invoice.people (org_id, name, email) values ($1,'Alex Morgan','alex@example.com') returning id`, [w.org]); w.cc = await id(`insert into invoice.people (org_id, name, email) values ($1,'Priya Shah','priya@example.com') returning id`, [w.org]);
  await db.q(`insert into invoice.items (org_id, name) values ($1,'Website design'),($1,'Not used')`, [w.org]);
  return w;
}
export type World = Awaited<ReturnType<typeof world>>;

/** The computer goes off in front of query number `n`: that one and everything after it never happens. */
export function dying(db: Db, n: number): { db: Db; died: () => boolean } {
  let left = n; const step = () => { if (left-- <= 0) throw new Error('crash'); };
  const wrap = (x: Db): Db => ({ q: async (t, p) => { step(); return x.q(t, p); }, tx: async (fn) => { step(); return x.tx(async (t) => { const r = await fn(wrap(t)); step(); return r; }); } });
  return { db: wrap(db), died: () => left < 0 };
}
export const every = (o: Partial<Schedule> = {}): Schedule => ({ date: '2027-01-31', time: '10:00', zone: 'Asia/Dhaka', rule: { kind: 'month', day: 31 }, stop: { kind: 'never' }, ...o });
export const once = (date: string, o: Partial<Schedule> = {}): Schedule => every({ date, rule: null, ...o });
export const correction = (v: Invoice, content: Partial<Content> = {}) => ({ people: v.people, texts: v.texts, content: { ...v.content, ...content } });
