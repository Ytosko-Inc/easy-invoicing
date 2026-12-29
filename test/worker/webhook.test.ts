import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { Hono } from 'hono';
import { openAlerts } from '../../worker/alerts';
import { decide, work } from '../../worker/deliver';
import { ownerOnly } from '../../worker/auth';
import type { App } from '../../worker/http';
import hook, { sameSecret } from '../../worker/routes/webhook';
import { sendInvoice } from '../../worker/send';
import { correction, world, type World } from './sending';

let w: World; const now = '2027-01-31T04:00:00Z', time = '2027-01-31T04:00:10.9070259Z';
beforeAll(async () => { w = await world(now); }); afterAll(() => w.close());
beforeEach(async () => { w.clock(now); w.sent.length = 0; w.replies.length = 0; for (const t of ['invoices', 'counters']) await w.db.q(`delete from invoice.${t}`); });
const app = new Hono<App>().use('/api/*', ownerOnly).use(async (c, next) => { c.set('db', w.db); await next(); }).route('/', hook);
const post = async (b: object | string, secret = 'long random text') => (await app.request(`/api/postmark/${encodeURIComponent(secret)}`, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) }, w.env)).status;
const run = () => work(w.db, w.env, { most: 5 }), job = async (id: string, i = 0) => (await w.jobs(id))[i]!;
const sent = async (o?: Parameters<World['add']>[0]) => { const id = await w.add(o); await sendInvoice(w.db, w.env, id); await run(); w.clock(1); return { id, m: (await job(id)).message_id as string }; };
const bounce = (MessageID: string, Email = 'alex@example.com', Type = 'HardBounce', o = {}) => ({ RecordType: 'Bounce', ID: 1, Type, MessageID, Email, BouncedAt: time, ...o });

test('delivery, bounce, complaint and open; the same report twice changes nothing', async () => {
  const { id, m } = await sent({ cc: [w.cc] });
  for (let i = 0; i < 2; i++) for (const x of [{ RecordType: 'Delivery', MessageID: m, Recipient: 'Alex@example.com', DeliveredAt: time }, { RecordType: 'Delivery', MessageID: m, Recipient: 'priya@example.com', DeliveredAt: time }, { RecordType: 'Open', MessageID: m, Recipient: 'alex@example.com', ReceivedAt: '2027-01-31T04:00:30Z' }, { RecordType: 'SpamComplaint', MessageID: m, Email: 'priya@example.com', BouncedAt: time }]) expect(await post(x)).toBe(200);
  expect(await w.events(id)).toEqual(['Got the number INVEXS2027001', 'Sent to Alex Morgan and 1 more', 'Delivered to Alex Morgan', 'Delivered to Priya Shah', 'Email opened by Alex Morgan', 'Priya Shah marked the email as spam']); expect((await w.row(id)).bounced).toBeNull();
  expect((await w.one(`select at from invoice.events where text = 'Delivered to Alex Morgan'`)).at).toBe('2027-01-31T04:00:10.907Z');
});
test('a bounce marks the invoice, and a delivery to somebody else does not clear it', async () => {
  const { id, m } = await sent({ cc: [w.cc] }); await post(bounce(m)); await post(bounce(m)); await post({ RecordType: 'Delivery', MessageID: m, Recipient: 'priya@example.com', DeliveredAt: time }); await post({ RecordType: 'Delivery', MessageID: m, Recipient: 'alex@example.com', DeliveredAt: time });
  expect((await w.row(id)).bounced).toBe('alex@example.com'); expect((await w.events(id)).filter((e) => e.startsWith('Not delivered'))).toEqual(['Not delivered to alex@example.com: the address does not exist or takes no email']); expect((await openAlerts(w.db)).map((a) => a.kind)).toEqual(['bounced']);
});
test('a delay and an automatic answer are not a bounce; a full mailbox is', async () => {
  const { id, m } = await sent(); await post(bounce(m, undefined, 'Transient')); await post(bounce(m, undefined, 'AutoResponder')); await post(bounce(m, undefined, 'toString')); expect((await w.row(id)).bounced).toBeNull(); expect((await w.events(id)).at(-1)).toBe('The email to Alex Morgan is delayed'); await post(bounce(m, undefined, 'SoftBounce')); expect((await w.row(id)).bounced).toBe('alex@example.com');
});
test('a late bounce of the old email does not mark the corrected invoice', async () => {
  const { id, m } = await sent(), v = await sendInvoice(w.db, w.env, id); await sendInvoice(w.db, w.env, id, { correction: correction(v, { po: 'PO-9' }) }); await run(); await post(bounce(m)); expect((await w.row(id)).bounced).toBeNull(); expect((await w.events(id)).at(-1)).toContain('Not delivered'); await post(bounce((await job(id, 1)).message_id)); expect((await w.row(id)).bounced).toBe('alex@example.com');
});
test('a report that is faster than our own save is found by the job, and the history has one line', async () => {
  const id = await w.add(); await sendInvoice(w.db, w.env, id); let status = 0; const real = globalThis.fetch;
  globalThis.fetch = async (...x: Parameters<typeof fetch>) => { const r = await real(...x), { MessageID } = await r.clone().json() as { MessageID: string }; if (MessageID) status = await post({ ...bounce(MessageID), Metadata: w.sent[0]!.Metadata }); return r; };
  await run(); globalThis.fetch = real; expect(status).toBe(200); expect(await job(id)).toMatchObject({ state: 'sent', message_id: expect.any(String) }); expect((await w.row(id)).bounced).toBe('alex@example.com'); expect((await w.events(id)).filter((e) => e.startsWith('Sent to'))).toHaveLength(1);
});
test('a report solves a lost answer, also when the owner just chose to send again', async () => {
  for (const again of [false, true]) {
    const id = await w.add(); await sendInvoice(w.db, w.env, id); w.replies.push('lost'); await run(); const j = await job(id); expect(j.state).toBe('check'); if (again) await decide(w.db, j.id, 'again');
    w.sent.length = 0; await post({ RecordType: 'Delivery', MessageID: 'late', Recipient: 'alex@example.com', DeliveredAt: time, Metadata: { invoice: id, job: j.id } }); await run(); expect(w.sent).toHaveLength(0); expect(await job(id)).toMatchObject({ state: 'sent', message_id: 'late' }); expect(await openAlerts(w.db)).toEqual([]); await w.db.q('delete from invoice.invoices');
  }
});
test('opens: one line in 30 minutes for a person', async () => {
  const { id, m } = await sent({ cc: [w.cc] }), open = (t: string, Recipient = 'alex@example.com') => post({ RecordType: 'Open', MessageID: m, Recipient, ReceivedAt: t }); w.clock('2027-01-31T08:00:00Z');
  await Promise.all([open('2027-01-31T05:00:00Z'), open('2027-01-31T05:10:00Z')]); await open('2027-01-31T05:29:00Z'); await open('2027-01-31T05:10:00Z', 'priya@example.com'); await open('2027-01-31T06:00:00Z'); await open('2027-01-31T05:10:00Z'); expect((await w.events(id)).filter((e) => e.includes('opened'))).toEqual(['Email opened by Alex Morgan', 'Email opened by Priya Shah', 'Email opened by Alex Morgan']);
});
test('a wrong secret gets nothing, and unknown messages get a 200', async () => {
  const { id, m } = await sent(); for (const s of ['wrong', 'long random tex', 'long random textt', ' ']) expect(await post(bounce(m), s)).toBe(403); expect((await w.row(id)).bounced).toBeNull(); expect(await sameSecret('', '')).toBe(false);
  for (const x of [bounce('00000000-0000-0000-0000-000000000000'), bounce('x', 'john@example.com', 'HardBounce', { Metadata: { job: "' or 1=1" } }), { RecordType: 'SubscriptionChange', MessageID: m, Recipient: 'alex@example.com' }, {}, 'not json', '[]', 'null']) expect(await post(x)).toBe(200); expect((await w.events(id))).toHaveLength(2);
});
test('when saving fails Postmark is asked to try again', async () => {
  const { m } = await sent(), db = w.db; const broken = new Hono<App>().use(async (c, next) => { c.set('db', { ...db, tx: async () => { throw new Error('away'); } }); await next(); }).route('/', hook);
  expect((await broken.request('/api/postmark/long%20random%20text', { method: 'POST', body: JSON.stringify(bounce(m)) }, w.env)).status).toBe(500);
});
