import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { Hono } from 'hono';
import { defaultTexts } from '../../shared/mail/texts';
import type { Method, Settings } from '../../shared/types';
import type { Env } from '../../worker/env';
import { Oops, type App } from '../../worker/http';
import { address, makeWebhook, send, verifiedDomains } from '../../worker/postmark';
import methods from '../../worker/routes/methods';
import settings from '../../worker/routes/settings';
import { readSecret, saveSecret } from '../../worker/secrets';
import { testDb } from './db';

const env = { ENCRYPTION_KEY: btoa('0123456789abcdef0123456789abcdef'), WEBHOOK_SECRET: 'long-secret', APP_URL: 'http://localhost:5174' } as Env;
let db: Awaited<ReturnType<typeof testDb>>, app: Hono<App>;
beforeAll(async () => {
  db = await testDb(); app = new Hono<App>();
  app.use(async (c, next) => { c.set('db', db); c.set('email', 'owner@example.com'); await next(); });
  app.route('/', settings); app.route('/', methods); app.onError((e, c) => (e instanceof Oops ? c.json({ error: e.message }, e.status) : c.json({ error: String(e) }, 500)));
});
beforeEach(() => db.q('delete from invoice.secrets')); afterEach(() => vi.unstubAllGlobals()); afterAll(() => db.close());
const call = async <T = any>(method: string, path: string, json?: unknown, e: Env = env) => { const r = await app.request(path, { method, body: json === undefined ? undefined : JSON.stringify(json) }, e); return { status: r.status, data: (await r.json()) as T }; };
/** Answers fetch from a list of [part of the address, status, body], and remembers what was asked. */
const net = (...answers: [string, number, unknown][]) => {
  const asked: { url: string; method: string; body: any; headers: Record<string, string> }[] = [];
  vi.stubGlobal('fetch', async (url: string, x: RequestInit = {}) => { asked.push({ url, method: x.method ?? 'GET', body: x.body ? JSON.parse(String(x.body)) : null, headers: x.headers as Record<string, string> }); const a = answers.find(([u]) => `${x.method ?? 'GET'} ${url}`.includes(u)); if (!a) throw new TypeError('no network'); return new Response(typeof a[2] === 'string' ? a[2] : JSON.stringify(a[2]), { status: a[1] }); });
  return asked;
};

/* ---------- encryption ---------- */
test('a key comes back the same, is never stored as text, and is different every time', async () => {
  const raw = async () => (await db.q<{ value: string; hint: string }>(`select value, hint from invoice.secrets where name = 'server'`))[0]!;
  await saveSecret(env, db, 'server', 'token-abcd-1234'); const a = await raw(); await saveSecret(env, db, 'server', 'token-abcd-1234'); const b = await raw();
  expect(await readSecret(env, db, 'server')).toBe('token-abcd-1234'); expect(a.value).not.toBe(b.value); expect(atob(a.value)).not.toContain('token'); expect(a.hint).toBe('1234');
  expect(await readSecret(env, db, 'gemini')).toBeNull();
});
test('a wrong key, changed text or another name can not be read', async () => {
  await saveSecret(env, db, 'server', 'token-abcd-1234');
  await expect(readSecret({ ENCRYPTION_KEY: btoa('x'.repeat(32)) }, db, 'server')).rejects.toThrow(/ENCRYPTION_KEY/); await expect(readSecret({ ENCRYPTION_KEY: '' }, db, 'server')).rejects.toThrow(/missing/);
  await db.q(`insert into invoice.secrets (name, value, hint) select 'account', value, hint from invoice.secrets where name = 'server'`); await expect(readSecret(env, db, 'account')).rejects.toThrow(Oops);
  const v = (await db.q<{ value: string }>(`select value from invoice.secrets where name = 'server'`))[0]!.value, b = Buffer.from(v, 'base64'); b[20]! ^= 1;
  await db.q(`update invoice.secrets set value = $1 where name = 'server'`, [b.toString('base64')]); await expect(readSecret(env, db, 'server')).rejects.toThrow(Oops);
});

/* ---------- settings ---------- */
test('saving some fields leaves the others alone', async () => {
  await call('PUT', '/api/settings/business', { business: ' Sample\n Business ', city: 'Sampletown', hack: 1 });
  const { data } = await call<Settings>('PUT', '/api/settings/business', { reply: 'hello@example.com' });
  expect(data.business).toMatchObject({ business: 'Sample  Business', city: 'Sampletown', reply: 'hello@example.com' }); expect(data.business).not.toHaveProperty('hack'); expect(data.profile.email).toBe('owner@example.com');
  const paid = { ...defaultTexts.paid, subject: 'Thanks {{person}}' }; await call('PUT', '/api/settings/texts', { paid });
  expect((await call<Settings>('PUT', '/api/settings/texts', { part: { subject: 'x', body: '<p onclick="x()">Hi<script>x()</script></p>' } })).data.texts.part.body).toBe('<p>Hi</p>');
  const t = (await call<Settings>('PUT', '/api/settings/texts', { remind: { ...defaultTexts.remind, show: { frame: false } } })).data.texts;
  expect(t.paid).toEqual(paid); expect(t.remind.show).toEqual({ frame: false, items: true, signature: true }); expect(t.sent).toEqual(defaultTexts.sent);
});
test('wrong values are refused with a sentence', async () => {
  const bad = async (part: string, v: unknown) => { const r = await call('PUT', `/api/settings/${part}`, v); expect(r.status, JSON.stringify(v)).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500); return r.data.error as string; };
  expect(await bad('business', { reply: 'hello@' })).toContain('not an email'); expect(await bad('profile', { name: '  ' })).toContain('empty'); await bad('profile', { picture: 'javascript:alert(1)' }); await bad('profile', { picture: '/files/../secret' });
  await bad('sending', { zone: 'Mars/Base' }); await bad('sending', { time: '25:00' }); await bad('sending', { domain: 'not a domain' }); await bad('sending', { local: 'a@b' }); await bad('sending', { local: 'a.' });
  await bad('texts', { sent: { subject: '', body: '<p>x</p>' } }); await bad('texts', { sent: { subject: 'x', body: '<p>&nbsp; </p>' } }); await bad('signature', { website: { text: 'x', url: 'javascript:alert(1)' } }); await bad('signature', { website: { text: 'x', url: 'http://example.com' } });
  await bad('signature', { icons: [{ name: 'GitHub', url: 'https://example.com' }] }); await bad('nothing', { a: 1 }); await bad('constructor', { a: 1 }); await bad('business', { other: 1 }); await bad('business', []);
});
test('signature: addresses get https, empty rows go away', async () => {
  const { data } = await call<Settings>('PUT', '/api/settings/signature', { website: { text: '', url: 'www.example.com' }, booking: { text: 'Book a call', url: '' }, phones: [{ label: '', number: '+1 555 0100', note: '' }, { label: 'Home', number: '' }], icons: [{ name: '', url: '', picture: '' }, { name: 'GitHub', url: 'github.com/example', picture: '/files/a-1.png', on: false }] });
  expect(data.signature.website).toEqual({ text: 'www.example.com', url: 'https://www.example.com' }); expect(data.signature.phones).toEqual([{ label: 'Phone', number: '+1 555 0100', note: '' }]);
  expect(data.signature.icons).toEqual([{ name: 'GitHub', url: 'https://github.com/example', picture: '/files/a-1.png', on: false }]);
});

/* ---------- keys ---------- */
test('keys are tested; a refused one is not saved; the answer never holds the key', async () => {
  net(['/server', 200, { Name: 'Ytosko', DeliveryType: 'Live' }], ['/domains', 401, { ErrorCode: 10, Message: 'Bad' }]);
  const a = await call('PUT', '/api/keys', { server: ' server-token-1234 ', account: 'account-token-5678' });
  expect(a.data).toEqual({ ok: false, message: 'Saved. Postmark answered: server Ytosko. Not saved. Postmark does not accept this account token.' });
  const { data } = await call<Settings>('GET', '/api/settings'); expect(data.keys).toEqual({ server: '1234', account: null, gemini: null }); expect(JSON.stringify(data)).not.toContain('server-token');
  net(['/server', 401, {}]); await call('PUT', '/api/keys', { server: 'another-token-9999' }); expect(await readSecret(env, db, 'server')).toBe('server-token-1234');
  net(); const lost = await call('PUT', '/api/keys', { gemini: 'gemini-key-0000' }); expect(lost.data.message).toContain('Saved, but not tested'); expect(await readSecret(env, db, 'gemini')).toBe('gemini-key-0000');
  net(['gemini-3.1-flash-lite', 200, {}]); expect((await call('PUT', '/api/keys', { gemini: '' })).data).toEqual({ ok: true, message: 'Gemini answered: the key works.' });
  expect((await call('PUT', '/api/keys', { account: '' })).status).toBe(400); expect((await call('PUT', '/api/keys', { server: 'two words here' })).status).toBe(400);
});
test('on a real address the webhook is made too, and a failure there is told', async () => {
  const live = { ...env, APP_URL: 'https://inv.example.com' };
  const asked = net(['/server', 200, { Name: 'Live' }], ['GET https://api.postmarkapp.com/webhooks', 200, { Webhooks: [] }], ['POST https://api.postmarkapp.com/webhooks', 200, { ID: 1 }]);
  expect((await call('PUT', '/api/keys', { server: 'server-token-1234' }, live)).data).toEqual({ ok: true, message: 'Saved. Postmark answered: server Live. Delivery reports are on.' });
  expect(asked[2]!.body).toMatchObject({ Url: 'https://inv.example.com/api/postmark/long-secret', MessageStream: 'outbound', Triggers: { Delivery: { Enabled: true }, Bounce: { Enabled: true }, SpamComplaint: { Enabled: true }, Open: { Enabled: true, PostFirstOpenOnly: true } } });
  net(['/server', 200, { Name: 'Live' }], ['GET https://api.postmarkapp.com/webhooks', 200, { Webhooks: [] }], ['POST', 422, { Message: 'Verification failed' }]);
  const b = (await call('PUT', '/api/keys', { server: '' }, live)).data; expect(b.ok).toBe(false); expect(b.message).toContain('could not be turned on'); expect(b.message).not.toContain('long-secret');
});
test('our webhook is changed, not made twice', async () => {
  const asked = net(['GET', 200, { Webhooks: [{ ID: 5, Url: 'https://other.example.com/hook' }, { ID: 9, Url: 'https://inv.example.com/api/postmark/old' }] }], ['PUT', 200, {}]);
  await makeWebhook('t', 'https://inv.example.com/api/postmark/new'); expect(asked.map((a) => a.method)).toEqual(['GET', 'PUT']); expect(asked[1]!.url).toMatch(/\/webhooks\/9$/);
});

/* ---------- Postmark ---------- */
const m = { from: address('Robin "R" <Sample>\n', 'billing@example.com'), to: ['a@example.com', 'b@example.com'], subject: 'Hi', html: '<p>Hi</p>', text: 'Hi', metadata: { job: '1' }, headers: { 'X-Test': '1' }, attachments: [{ name: 'a.pdf', type: 'application/pdf', content: new Uint8Array([37, 80, 68, 70]) }] };
test('one email is sent with everything it needs', async () => {
  const asked = net(['/email', 200, { ErrorCode: 0, Message: 'OK', MessageID: 'id-1' }]); expect(await send('t', m)).toEqual({ result: 'sent', id: 'id-1' });
  expect(asked[0]!.body).toMatchObject({ From: '"Robin R Sample" <billing@example.com>', To: 'a@example.com, b@example.com', Metadata: { job: '1' }, Headers: [{ Name: 'X-Test', Value: '1' }], Attachments: [{ Name: 'a.pdf', ContentType: 'application/pdf', Content: 'JVBERg==' }] }); expect(asked[0]!.body).not.toHaveProperty('Cc');
});
test('a clear no can be told apart from a lost answer', async () => {
  const get = async (status: number, data: unknown) => { net(['/email', status, data]); return send('t', m); };
  expect(await get(422, { ErrorCode: 406, Message: 'x' })).toMatchObject({ result: 'rejected', retry: false, reason: expect.stringContaining('bounced') }); expect(await get(422, { ErrorCode: 300, Message: 'Bad To' })).toMatchObject({ result: 'rejected', reason: expect.stringContaining('Bad To') });
  expect(await get(429, 'slow down')).toMatchObject({ result: 'rejected', retry: true }); expect(await get(413, '<html>')).toMatchObject({ result: 'rejected', reason: expect.stringContaining('too big') }); expect(await get(401, { ErrorCode: 10 })).toMatchObject({ result: 'rejected', retry: false });
  for (const [s, d] of [[500, {}], [503, 'down'], [200, 'cut off'], [408, {}]] as const) expect(await get(s, d)).toEqual({ result: 'unknown' });
  net(); expect(await send('t', m)).toEqual({ result: 'unknown' });
});
test('only domains with DKIM are offered', async () => {
  net(['/domains', 200, { Domains: [{ Name: 'z.example', DKIMVerified: true }, { Name: 'no.example', DKIMVerified: false }, { Name: 'a.example', DKIMVerified: true }] }]); expect(await verifiedDomains('t')).toEqual(['a.example', 'z.example']);
});

/* ---------- payment methods ---------- */
test('payment methods: add, use, change, hide', async () => {
  const bank = { type: 'bank', name: 'City Bank', holder: 'Robin Sample', number: '1111 0000', swift: 'abcd bddh', routing: '111111111', kind: 'x', currency: 'USD' };
  const a = await call<Method>('POST', '/api/methods', bank); expect(a.status).toBe(201); expect(a.data).toMatchObject({ swift: 'ABCDBDDH', kind: '', currency: null, used: 0 });
  expect((await call('POST', '/api/methods', { ...bank, number: '11110000' })).status).toBe(409);
  expect((await call<Method>('POST', '/api/methods', { type: 'cash', currency: 'BDT', number: '1' })).data).toMatchObject({ name: 'Cash', number: '', currency: 'BDT' }); expect((await call('POST', '/api/methods', { type: 'cash', currency: 'BDT' })).status).toBe(409);
  await db.q(`insert into invoice.invoices (code, content, texts) values ('m1', $1, '{}')`, [{ methodId: a.data.id }]);
  const b = await call<Method>('PUT', `/api/methods/${a.data.id}`, { ...bank, type: 'cash', number: '2222' }); expect(b.data).toMatchObject({ type: 'bank', number: '2222', used: 1 });
  expect((await call('DELETE', `/api/methods/${a.data.id}`)).status).toBe(200); expect((await call('DELETE', `/api/methods/${a.data.id}`)).status).toBe(404); expect((await call('PUT', `/api/methods/${a.data.id}`, bank)).status).toBe(404);
  expect((await call<Method[]>('GET', '/api/methods')).data.map((x) => x.name)).toEqual(['Cash']); expect(await db.q('select 1 from invoice.methods where id = $1', [a.data.id])).toHaveLength(1);
  for (const x of [{ ...bank, holder: '' }, { ...bank, swift: 'ABC' }, { ...bank, routing: 'abc' }, { type: 'cash', currency: 'XXX' }, { type: 'gold' }, {}]) expect((await call('POST', '/api/methods', x)).status).toBe(400);
  expect((await call('PUT', '/api/methods/nope', bank)).status).toBe(404);
});
