import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { Hono } from 'hono';
import { defaultTexts } from '../../shared/mail/texts';
import { loadInvoice } from '../../worker/load';
import { Oops, type App } from '../../worker/http';
import route from '../../worker/routes/send';
import { sendInvoice } from '../../worker/send';
import { work } from '../../worker/deliver';
import { correction, dying, every, once, world, type World } from './sending';

let w: World; const now = '2027-01-31T04:00:00Z';
beforeAll(async () => { w = await world(now); }); afterAll(() => w.close());
beforeEach(async () => { w.clock(now); w.replies.length = 0; w.sent.length = 0; await w.db.q('delete from invoice.invoices'); await w.db.q('delete from invoice.counters'); });
const send = (id: string, x?: Parameters<typeof sendInvoice>[3]) => sendInvoice(w.db, w.env, id, x), run = () => work(w.db, w.env, { most: 5 });

test('sending gives a number, days, a saved copy and one email in the queue', async () => {
  const id = await w.add({ cc: [w.cc] }), v = await send(id);
  expect(v).toMatchObject({ number: 'INVEXS2027001', status: 'unpaid', issued: '2027-01-31', due: '2027-02-14', noEmail: false, left: 85000 });
  expect(await w.row(id)).toMatchObject({ search: 'invexs2027001 example studio website design', snapshot: { org: { name: 'Example Studio', currency: 'GBP' }, person: { name: 'Alex Morgan' }, method: { name: 'Example Bank' } } });
  expect(await w.jobs(id)).toMatchObject([{ kind: 'sent', key: `sent:${id}:1`, state: 'waiting' }]); expect(await w.events(id)).toEqual(['Got the number INVEXS2027001']);
  expect(await w.one('select last_used, last_people from invoice.orgs where id = $1', [w.org])).toEqual({ last_used: new Date(now).toISOString(), last_people: { to: [w.alex], cc: [w.cc], bcc: [] } });
  expect((await w.db.q('select name from invoice.items where last_used is not null'))).toEqual([{ name: 'Website design' }]);
});
test('a double click, a second tab and a retry use one number and one email', async () => {
  const id = await w.add(), all = await Promise.all([send(id), send(id), send(id, { mode: 'now' })]); await send(id); await run(); await send(id); await run();
  expect(new Set(all.map((v) => v.number))).toEqual(new Set(['INVEXS2027001'])); expect(await w.jobs(id)).toHaveLength(1); expect(w.sent).toHaveLength(1);
  expect((await w.one('select next from invoice.counters')).next).toBe(2);
});
test('a crash at any step leaves a whole invoice or none, and never uses up a number', async () => {
  for (let n = 1; ; n++) {
    const id = await w.add(), d = dying(w.db, n), done = await sendInvoice(d.db, w.env, id).then(() => true, () => false), v = await w.row(id), jobs = await w.jobs(id);
    expect([v.number === null, v.status === 'draft', jobs.length === 0, v.snapshot === null], `step ${n}`).toEqual(Array(4).fill(v.number === null));
    await send(id); expect(await w.jobs(id)).toHaveLength(1);
    if (done) { expect(n).toBeGreaterThan(20); expect((await w.db.q(`select number from invoice.invoices order by number`)).map((x) => Number((x.number as string).slice(-3)))).toEqual(Array.from({ length: n }, (_, i) => i + 1)); break; }
  }
});
test('what is missing is said in one sentence, and nothing happens', async () => {
  const no = async (o: Parameters<World['add']>[0], text: string | RegExp, x?: Parameters<typeof sendInvoice>[3]) => { const id = await w.add(o); await expect(send(id, x)).rejects.toThrow(text); expect(await w.row(id)).toMatchObject({ number: null, status: 'draft' }); expect(await w.jobs(id)).toEqual([]); };
  await no({ to: [] }, /^Client: /); await no({ content: { lines: [{ name: '', details: [''], qty: 1, price: 0 }] } }, /^Items: /);
  await no({ content: { lines: [{ name: 'Free', details: [], qty: 1, price: 0 }] } }, /^Items: .*total/); await no({ content: { discount: { kind: 'percent', value: 100 } } }, /^Items: .*total/);
  await no({ texts: { sent: { ...defaultTexts.sent, subject: ' ' } } }, /^Mail: .*subject/); await no({ texts: { sent: { ...defaultTexts.sent, body: '<p>Hi {{persn}}</p>' } } }, 'Mail: "persn"');
  await no({ mode: 'later' }, /^Invoice settings: /); await no({ mode: 'later', schedule: once('2027-01-30') }, /^Invoice settings: 30 Jan, 10:00/); await no({ mode: 'rec', schedule: every(), paid: '2027-01-30' }, 'can not be paid already');
  await no({ paid: '2027-02-05' }, 'future'); await no({ currency: 'USD' }, 'Example Studio uses GBP now, but these prices are in USD');
  await w.db.q('update invoice.methods set hidden = true'); await no({}, 'payment method was removed'); await w.db.q('update invoice.methods set hidden = false');
  await w.db.q(`update invoice.people set hidden = true where id = $1`, [w.alex]); await no({}, /^Client: /); await w.db.q('update invoice.people set hidden = false');
  const key = await w.one('delete from invoice.secrets returning *'); await no({}, 'Add your Postmark server token in Settings, Sending'); expect((await send(await w.add({ to: [] }), { mode: 'none' })).number).toBe('INVEXS2027001');
  await w.db.q('insert into invoice.secrets (name, value, hint) values ($1,$2,$3)', [key.name, key.value, key.hint]);
  await w.db.q(`update invoice.settings set value = value - 'domain' where part = 'sending'`); await no({}, 'Choose your sending domain in Settings, Sending'); await w.db.q(`update invoice.settings set value = value || '{"domain":"mail.example.com"}' where part = 'sending'`);
});
test('the number belongs to the year of the invoice date, and a taken one is jumped over', async () => {
  expect((await send(await w.add({ content: { issueDate: '2026-12-30' } }))).number).toBe('INVEXS2026001'); expect((await send(await w.add())).number).toBe('INVEXS2027001');
  await w.db.q('update invoice.counters set next = 1'); expect((await send(await w.add())).number).toBe('INVEXS2027002');
});
test('sent as paid: payment with the rates of the day, no due day, its own email', async () => {
  await w.db.q(`insert into invoice.rates values ('2027-01-20','{"USD":1,"GBP":0.7}'),('2027-01-31','{"USD":1,"GBP":0.8}') on conflict do nothing`);
  const id = await w.add({ paid: '2027-01-21' }), v = await send(id); expect(v).toMatchObject({ status: 'paid', due: null, paidOn: '2027-01-21', received: 85000, left: 0, payments: [{ date: '2027-01-21', amount: 85000, methodId: w.method }] });
  expect((await w.one('select rates from invoice.payments where invoice_id = $1', [id])).rates.GBP).toBe(0.7); await w.db.q('delete from invoice.rates');
  await run(); expect(w.sent[0]!.Subject).toBe('Paid invoice INVEXS2027001 from Robin Sample'); expect(await w.events(id)).toContain('Sent as paid to Alex Morgan'); expect((await send(await w.add({ paid: '2027-01-21' }))).payments).toHaveLength(1);
});
test('finished without email: a number and no email', async () => {
  const id = await w.add({ mode: 'none', to: [] }), v = await send(id); expect(v).toMatchObject({ number: 'INVEXS2027001', status: 'unpaid', noEmail: true }); expect(await w.jobs(id)).toEqual([]); expect(await w.events(id)).toEqual(['Finished without email as INVEXS2027001']);
});
test('scheduled and recurring invoices wait without a number; send it now takes a scheduled one', async () => {
  const id = await w.add({ mode: 'later', schedule: once('2027-02-03') }), v = await send(id); await send(id); expect(v).toMatchObject({ status: 'scheduled', number: null, nextAt: '2027-02-03T04:00:00.000Z' }); expect(await w.events(id)).toEqual(['Scheduled for 3 February 2027, 10:00']);
  expect(await send(id, { mode: 'now' })).toMatchObject({ status: 'unpaid', number: 'INVEXS2027001', issued: '2027-01-31', nextAt: null, mode: 'now' }); expect(await w.jobs(id)).toHaveLength(1);
  const rec = await w.add({ mode: 'rec', schedule: every({ date: '2027-02-01' }) }); expect(await send(rec)).toMatchObject({ status: 'recurring', number: null, nextAt: '2027-02-28T04:00:00.000Z' });
  
  for (const mode of ['now', 'none', 'later'] as const) await expect(send(rec, { mode })).rejects.toThrow('This invoice repeats'); expect(await send(rec)).toMatchObject({ status: 'recurring', number: null, nextAt: '2027-02-28T04:00:00.000Z' }); expect(await w.jobs(rec)).toHaveLength(0);
});
test('the sent invoice, its PDF and later emails keep the old details', async () => {
  const id = await w.add(); await send(id); await run(); const before = (await loadInvoice(w.db, w.env, { id }))!.paper;
  await w.db.q(`update invoice.orgs set name = 'New Name', address = '{"city":"Paris"}' where id = $1`, [w.org]); await w.db.q(`update invoice.people set name = 'Someone Else' where id = $1`, [w.alex]); await w.db.q(`update invoice.methods set number = '9999'`); await w.db.q(`update invoice.settings set value = value || '{"business":"Other"}' where part = 'business'`);
  await w.db.q(`insert into invoice.settings (part, value) values ('texts', $1)`, [{ remind: { ...defaultTexts.remind, subject: 'A NEW TEXT' } }]);
  const v = (await loadInvoice(w.db, w.env, { id }))!; expect(v.paper).toEqual(before);
  await w.db.q(`insert into invoice.jobs (invoice_id, key, kind, mail, people) values ($1, 'remind:x', 'remind', $2, $3)`, [id, v.texts.remind, v.people]); await run();
  expect(w.sent[1]!.Subject).toBe('Reminder: invoice INVEXS2027001'); expect(w.sent[1]!.HtmlBody).toContain('Hi Alex'); expect(w.sent[1]!.HtmlBody).not.toMatch(/New Name|Someone|A NEW/);
  await w.db.q(`delete from invoice.settings where part = 'texts'`); await w.db.q(`update invoice.orgs set name = 'Example Studio', address = '{}' where id = $1`, [w.org]); await w.db.q(`update invoice.people set name = 'Alex Morgan' where id = $1`, [w.alex]); await w.db.q(`update invoice.methods set number = '0000'`); await w.db.q(`update invoice.settings set value = value || '{"business":"Sample Business"}' where part = 'business'`);
});
test('correct and send again: same number, one new email, and the old one never goes out', async () => {
  const id = await w.add(), v = await send(id), fix = correction(v, { lines: [{ name: 'Website design', details: [], qty: 1, price: 90000 }] });
  await w.db.q(`update invoice.invoices set bounced = 'alex@example.com' where id = $1`, [id]);
  const [a] = await Promise.all([send(id, { correction: fix }), send(id, { correction: fix })]); expect(a).toMatchObject({ number: 'INVEXS2027001', total: 90000, bounced: null, issued: '2027-01-31' });
  expect(await w.row(id)).toMatchObject({ revision: 2 }); expect(await w.jobs(id)).toMatchObject([{ key: `sent:${id}:2` }]); await run(); expect(w.sent).toHaveLength(1); expect(w.sent[0]!.TextBody).toContain('£900.00'); expect((await w.events(id)).filter((e) => e === 'Corrected and sent again')).toHaveLength(1);
  await w.db.q(`update invoice.invoices set updated_at = now() - interval '1 day' where id = $1`, [id]); await expect(send(id, { correction: fix })).rejects.toThrow('Nothing was changed'); await expect(send(id, { correction: correction(v, { issueDate: '2026-12-01' }) })).rejects.toThrow('belongs to 2027');
});
test('only an unpaid invoice with a number and no payment can be corrected', async () => {
  const id = await w.add(); await expect(send(id, { correction: correction((await loadInvoice(w.db, w.env, { id }))!) })).rejects.toThrow('not sent yet'); const v = await send(id);
  for (const [status, received] of [['part', 100], ['paid', 85000], ['cancelled', 0], ['refunded', 0]]) { await w.db.q('update invoice.invoices set status = $2, received = $3 where id = $1', [id, status, received]); await expect(send(id, { correction: correction(v, { po: 'X' }) })).rejects.toThrow('Only an unpaid invoice'); }
  expect(await w.row(id)).toMatchObject({ revision: 1 });
});
test('the API: a request without a body, wrong requests, and the owner\'s choice for a lost email', async () => {
  const app = new Hono<App>().use(async (c, next) => { c.set('db', w.db); await next(); }).route('/', route); app.onError((e, c) => c.json({ error: e.message }, e instanceof Oops ? e.status : 500));
  const post = async (path: string, body?: string) => { const r = await app.request(path, { method: 'POST', body }, w.env); return [r.status, await r.json()] as [number, any]; }, id = await w.add();
  expect((await post(`/api/invoices/${id}/send`, '{"mode":"rubbish"}'))[0]).toBe(400); expect((await post(`/api/invoices/${id}/send`, 'x'))[0]).toBe(400); expect((await post('/api/invoices/nothing/send'))[0]).toBe(404);
  expect(await post(`/api/invoices/${id}/send`)).toMatchObject([200, { number: 'INVEXS2027001' }]); expect(await post('/api/invoices/INVEXS2027001/send')).toMatchObject([200, { id }]);
  w.replies.push('lost'); await run(); const [a] = (await (await app.request('/api/alerts', {}, w.env)).json()) as any[]; expect(a).toMatchObject({ kind: 'check', number: 'INVEXS2027001', org: 'Example Studio', link: '/invoices/INVEXS2027001' });
  expect((await post('/api/jobs/none/again'))[0]).toBe(404); expect((await post(`/api/jobs/${crypto.randomUUID()}/again`))[0]).toBe(404);
  expect(await post(`/api/jobs/${a.jobId}/arrived`)).toMatchObject([200, { id }]); await post(`/api/jobs/${a.jobId}/again`); await run(); expect(w.sent).toHaveLength(1); expect(await (await app.request('/api/alerts', {}, w.env)).json()).toEqual([]);
});
test('without a name in Your profile the business details give it; without an email for replies nothing goes out', async () => {
  const part = (p: string, v: object) => w.db.q('update invoice.settings set value = $2 where part = $1', [p, v]), business = { business: 'Sample Business', name: 'Robin Sample', reply: 'hello@example.com' }; await part('profile', {});
  await send(await w.add({ content: { sender: { name: '', local: 'billing' } } })); await run(); expect(w.sent[0]).toMatchObject({ Subject: 'Invoice INVEXS2027001 from Robin Sample', From: '"Robin Sample" <billing@mail.example.com>' });
  await part('business', { ...business, reply: '' }); await expect(send(await w.add())).rejects.toThrow('Add your email for replies'); await part('business', business); await part('profile', { name: 'Robin Sample' });
});
test('a rounded total: the invoice, the email and a copy made by a recurring invoice', async () => {
  const content = { lines: [{ name: 'SSL', details: [], qty: 1, price: 650 }, { name: 'Balancer', details: [], qty: 1, price: 500 }], roundUp: true }, v = await send(await w.add({ content })); expect(v).toMatchObject({ total: 1200, left: 1200, content: { roundUp: true }, paper: { roundUp: true } }); await run(); const html = w.sent.at(-1)!.HtmlBody; for (const x of ['\u00a312.00', '\u00a36.50', 'The total counts each amount rounded up']) expect(html).toContain(x);
  const fixed = await send(v.id, { correction: correction(v, { roundUp: undefined }) }); expect(fixed.total).toBe(1150); expect(fixed.content).not.toHaveProperty('roundUp');
});
