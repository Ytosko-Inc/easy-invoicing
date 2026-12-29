import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { openAlerts } from '../../worker/alerts';
import { runDue } from '../../worker/cron';
import { claim, decide, fits, work } from '../../worker/deliver';
import { queueMail } from '../../worker/queue';
import { sendInvoice } from '../../worker/send';
import { answer, correction, dying, world, type World } from './sending';

let w: World; const now = '2027-01-31T04:00:00Z';
beforeAll(async () => { w = await world(now); }); afterAll(() => w.close());
beforeEach(async () => { w.clock(now); w.replies.length = 0; w.sent.length = 0; w.owner.length = 0; w.prints.length = 0; w.files.clear(); w.postmarkUp = true; w.print = () => new Response('%PDF-1.4 x'); for (const t of ['invoices', 'counters', 'told']) await w.db.q(`delete from invoice.${t}`); });
const run = () => work(w.db, w.env, { most: 5 }), due = () => runDue(w.db, w.env), sentOne = async (o?: Parameters<World['add']>[0]) => { const id = await w.add(o); await sendInvoice(w.db, w.env, id); return id; }, job = async (id: string) => (await w.jobs(id))[0]!, kinds = async () => (await openAlerts(w.db)).map((a) => a.kind);
const mail = async (id: string, kind: 'paid' | 'part' | 'remind' | 'cancelled' | 'sent', facts = {}) => { const v = await w.row(id); await queueMail(w.db, { invoiceId: id, kind, key: `${kind}:${id}:${Math.random()}`, mail: v.texts[kind], people: v.people, facts }); };

test('one email with its PDF, and everything it needs', async () => {
  const id = await sentOne({ cc: [w.cc] }); await run(); const m = w.sent[0]!;
  expect(m).toMatchObject({ From: '"Robin Sample" <billing@mail.example.com>', To: '"Alex Morgan" <alex@example.com>', Cc: '"Priya Shah" <priya@example.com>', ReplyTo: 'hello@example.com', Subject: 'Invoice INVEXS2027001 from Robin Sample', Metadata: { invoice: id, job: (await job(id)).id }, Headers: [{ Name: 'X-Invoice-Id', Value: id }] });
  expect(m.Attachments).toMatchObject([{ Name: 'INVEXS2027001.pdf', ContentType: 'application/pdf' }]); expect(Buffer.from(m.Attachments![0]!.Content, 'base64').toString()).toContain('%PDF'); expect(m.TextBody).toContain('14 February 2027');
  expect(await job(id)).toMatchObject({ state: 'sent', attempts: 1, message_id: expect.any(String), error: null }); expect(await w.events(id)).toEqual(['Got the number INVEXS2027001', 'Sent to Alex Morgan and 1 more']); await run(); await due(); expect(w.sent).toHaveLength(1);
});
test('two runs at once never take the same job', async () => {
  const ids = [await sentOne(), await sentOne(), await sentOne()]; await Promise.all([run(), run(), due()]); expect(w.sent).toHaveLength(3); expect(new Set(w.sent.map((m) => m.Metadata!.invoice))).toEqual(new Set(ids));
  await sentOne(); const [a, b] = await Promise.all([claim(w.db), claim(w.db)]); expect([a, b].filter(Boolean)).toHaveLength(1);
});
test('a crash at any step: never two emails, and never silently none', async () => {
  let certain = 0, unsure = 0;
  for (let n = 0; ; n++) {
    w.clock(now); w.sent.length = 0; const id = await sentOne(), d = dying(w.db, n); await work(d.db, w.env, { most: 1 }).catch(() => {}); const before = w.sent.length;
    for (const wait of [1, 5, 11, 5, 5]) { w.clock(wait); await due(); }
    const j = await job(id); expect(w.sent.length, `step ${n}`).toBe(1); expect(j.state, `step ${n}`).toBe(j.attempts === 1 && j.message_id ? 'sent' : 'check');
    if (j.state === 'check') { unsure++; expect(before).toBe(1); expect((await openAlerts(w.db)).filter((a) => a.invoiceId === id).map((a) => a.kind)).toEqual(['check']); } else certain++;
    if (!d.died()) break;
  }
  expect(certain).toBeGreaterThan(8); expect(unsure).toBeGreaterThan(2);
}, 60000);
test('a run that wakes up after its job was given to another one does nothing', async () => {
  const id = await sentOne(); let wake = () => {}; const asleep = new Promise<void>((r) => { wake = r; }), real = w.env.BROWSER.quickAction, slow = { ...w.env, BROWSER: { quickAction: async (...x: any[]) => { await asleep; return (real as any)(...x); } } } as typeof w.env;
  const old = work(w.db, slow, { most: 1 }); while ((await job(id)).state !== 'working') await new Promise((r) => setTimeout(r, 5));
  w.clock(11); await due(); expect(w.sent).toHaveLength(1); wake(); await old; expect(w.sent).toHaveLength(1); expect((await job(id)).state).toBe('sent');
});
test('a lost answer waits for the owner', async () => {
  const id = await sentOne(); w.replies.push('lost'); await run(); expect(await job(id)).toMatchObject({ state: 'check' }); for (let i = 0; i < 20; i++) { w.clock(5); await due(); } expect(w.sent).toHaveLength(1);
  expect(w.owner).toHaveLength(1); expect(w.owner[0]).toMatchObject({ To: 'owner@example.com', Subject: 'Please look at INVEXS2027001' }); expect(w.owner[0]!.TextBody).toContain('https://x.test/invoices/INVEXS2027001');
  const j = (await job(id)).id; await Promise.all([decide(w.db, j, 'again'), decide(w.db, j, 'again')]); await run(); await decide(w.db, j, 'again'); await run(); expect(w.sent).toHaveLength(2); expect((await job(id)).state).toBe('sent'); expect(await kinds()).toEqual([]);
});
test('Postmark is busy, then takes it', async () => {
  const id = await sentOne(); w.replies.push(answer.busy(), answer.busy()); await run(); await run(); expect(w.sent).toHaveLength(1); expect(await job(id)).toMatchObject({ state: 'waiting', attempts: 1 });
  w.clock(5); await run(); w.clock(10); await run(); expect(w.sent).toHaveLength(2); w.clock(5); await run(); expect(w.sent).toHaveLength(3); expect(await job(id)).toMatchObject({ state: 'sent', attempts: 3 }); expect(w.owner).toHaveLength(0);
});
test('4 busy answers in an hour mean failed; send again starts from the beginning', async () => {
  const id = await sentOne(); w.replies.push(answer.busy(), answer.busy(), answer.busy(), answer.busy()); for (let i = 0; i <= 12; i++) { await due(); w.clock(5); } expect(w.sent).toHaveLength(4); expect(await job(id)).toMatchObject({ state: 'failed', error: 'Postmark is busy' });
  await due(); expect(w.owner).toHaveLength(1); expect(await w.events(id)).toContain('Email not sent: Postmark is busy'); w.replies.push(answer.busy()); await decide(w.db, (await job(id)).id, 'again'); await run(); w.clock(5); await run(); expect(await job(id)).toMatchObject({ state: 'sent', attempts: 2 });
});
test('a refusal for good fails at once, and the owner hears it once', async () => {
  const id = await sentOne(); w.replies.push(answer.no(406)); await run(); expect((await job(id)).state).toBe('failed'); for (let i = 0; i < 5; i++) { w.clock(5); await due(); } expect(w.sent).toHaveLength(1); expect(w.owner).toHaveLength(1); expect((await openAlerts(w.db))[0]!.text).toMatch(/^The email with INVEXS2027001 to Example Studio was not sent\. Postmark stopped/);
});
test('Postmark is down: the owner is told as soon as it is back, once', async () => {
  const id = await sentOne(); w.postmarkUp = false; await due(); expect((await job(id)).state).toBe('check'); for (let i = 0; i < 6; i++) { w.clock(5); await due(); } expect(w.owner).toHaveLength(0);
  w.postmarkUp = true; w.clock(5); await Promise.all([due(), due()]); w.clock(5); await due(); expect(w.owner).toHaveLength(1);
});
test('somebody Postmark left out is shown as not delivered', async () => {
  const id = await sentOne({ cc: [w.cc] }); w.replies.push(() => answer.ok('m1', 'Message OK, but will not deliver to these inactive addresses: priya@example.com')); await run();
  expect(await w.row(id)).toMatchObject({ bounced: 'priya@example.com' }); expect((await w.events(id)).at(-1)).toContain('Not delivered to priya@example.com'); expect(await kinds()).toEqual(['bounced']);
});
test('no PDF, no email: it waits, and after an hour the owner is told', async () => {
  const id = await sentOne(); w.print = () => new Response('Rate limit exceeded', { status: 429, headers: { 'retry-after': '9' } }); await run(); expect(await job(id)).toMatchObject({ state: 'waiting', attempts: 0 });
  w.print = () => new Response('Browser time limit exceeded for today', { status: 429 }); w.clock(5); await due(); for (let i = 0; i < 14; i++) { w.clock(5); await due(); } expect(w.sent).toHaveLength(0); expect(w.owner).toHaveLength(1); expect(w.owner[0]!.TextBody).toContain('No more PDFs can be made today');
  w.print = () => new Response('%PDF-1.4 ok'); w.clock('2027-02-01T00:05:00Z'); await due(); expect(w.sent).toHaveLength(1); expect(await kinds()).toEqual([]);
});
test('a broken PDF maker is tried again with longer breaks', async () => {
  const id = await sentOne(); w.print = () => new Response('no', { status: 500 }); for (let i = 0; i < 36; i++) { await due(); w.clock(5); } expect(w.sent).toHaveLength(0); expect(w.prints.length).toBeGreaterThan(5); expect(w.prints.length).toBeLessThan(20); expect(w.owner).toHaveLength(1);
  w.print = () => new Response('%PDF-1.4 ok'); await decide(w.db, (await job(id)).id, 'again'); await run(); expect(w.sent).toHaveLength(1);
});
test('an invoice that changes while its PDF is made goes out in its new form only', async () => {
  const id = await sentOne(); let n = 0; w.print = () => new Response(`%PDF-1.4 ${++n}`); const real = w.env.FILES.put;
  (w.env.FILES as any).put = async (k: string, b: Uint8Array) => { await (real as any)(k, b); if (n === 1) await w.db.q('update invoice.invoices set revision = revision + 1, total = 90000 where id = $1', [id]); };
  await run(); (w.env.FILES as any).put = real; expect(w.sent).toHaveLength(1); expect(Buffer.from(w.sent[0]!.Attachments![0]!.Content, 'base64').toString()).toBe('%PDF-1.4 2');
  const other = await sentOne(), v = await sendInvoice(w.db, w.env, other); w.print = () => new Response('%PDF-1.4 y');
  (w.env.FILES as any).put = async (k: string, b: Uint8Array) => { (w.env.FILES as any).put = real; await (real as any)(k, b); await sendInvoice(w.db, w.env, other, { correction: correction(v, { po: 'PO-7' }) }); };
  await run(); await run(); expect(w.sent.filter((m) => m.Metadata!.invoice === other)).toHaveLength(1); expect((await w.jobs(other)).map((j) => j.state)).toEqual(['sent']);
});
test('emails of one invoice go out in order, and never say something that is not true any more', async () => {
  expect([fits('sent', { status: 'cancelled', received: 0 }, false), fits('remind', { status: 'paid', received: 1 }, false), fits('sent', { status: 'paid', received: 1 }, false), fits('sent', { status: 'paid', received: 1 }, true), fits('pre', { status: 'unpaid', received: 0 }, false), fits('paid', { status: 'unpaid', received: 0 }, false), fits('remind', { status: 'overdue', received: 0 }, false)]).toEqual([null, null, 'pre', null, 'sent', null, 'remind']);
  const id = await sentOne(); await run(); await w.db.q(`update invoice.invoices set status = 'part', received = 5000, revision = 2 where id = $1`, [id]); await mail(id, 'part', { amount: 5000 }); await mail(id, 'remind'); await run(); expect(w.sent.map((m) => m.Subject)).toEqual(['Invoice INVEXS2027001 from Robin Sample', 'Part payment received for invoice INVEXS2027001', 'Reminder: invoice INVEXS2027001']); expect(w.sent[1]!.TextBody).toContain('I have received £50.00');
  const gone = await sentOne(); await w.db.q(`update invoice.invoices set status = 'cancelled', cancelled_on = '2027-01-31', revision = 2 where id = $1`, [gone]); await mail(gone, 'cancelled'); w.sent.length = 0; await run(); expect(w.sent.map((m) => m.Subject)).toEqual(['Invoice INVEXS2027002 is cancelled']); expect(await w.events(gone)).toContain('An email was left out, because the invoice is cancelled now');
});
test('nothing is handed over when the time after an answer is nearly over', async () => {
  const id = await sentOne(); w.print = () => { w.clock(1); return new Response('%PDF-1.4 x'); }; await work(w.db, w.env, { most: 2, until: Date.now() + 12_000 }); expect(w.sent).toHaveLength(0); expect((await job(id)).state).toBe('waiting'); await due(); expect(w.sent).toHaveLength(1); expect(w.prints).toHaveLength(1);
});
test('a missing key or nobody in To fails with a clear sentence', async () => {
  const a = await sentOne(), key = await w.one('delete from invoice.secrets returning *'); await run(); expect((await job(a)).error).toContain('Add your Postmark server token'); await w.db.q('insert into invoice.secrets (name, value, hint) values ($1,$2,$3)', [key.name, key.value, key.hint]);
  const b = await sentOne(); await w.db.q(`update invoice.jobs set people = '{"to":[],"cc":[],"bcc":[]}' where invoice_id = $1`, [b]); await run(); expect((await job(b)).error).toBe('Nobody is left in To'); expect(w.sent).toHaveLength(0); await due(); expect(w.owner).toHaveLength(1); expect(w.owner[0]!.Subject).toBe('2 invoices need a look');
});
