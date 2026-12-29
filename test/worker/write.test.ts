import { Hono } from 'hono';
import { afterEach, expect, test, vi } from 'vitest';
import { defaultTexts } from '../../shared/mail/texts';
import type { MailKind } from '../../shared/types';
import { check, examples, writeMail } from '../../worker/gemini';
import { Oops, type App } from '../../worker/http';
import route from '../../worker/routes/write';
import { readSecret } from '../../worker/secrets';

vi.mock('../../worker/secrets', () => ({ readSecret: vi.fn(async () => 'test-key') }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const good = { subject: 'Invoice {{number}}', body: '<p>Hi {{person}},</p><p>{{amount}} is due on {{due_date}}.</p>' };
const answer = (x: unknown, status = 'completed') => Response.json({ status, steps: [{ type: 'thought', signature: 'x' }, { type: 'model_output', content: [{ type: 'text', text: typeof x === 'string' ? x : JSON.stringify(x) }] }] });
/** Answers in this order, and remembers what was sent. */
const fake = (...answers: (() => Response | Promise<Response>)[]) => { const sent: { url: string; init: RequestInit }[] = []; vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { sent.push({ url, init }); return answers[Math.min(sent.length, answers.length) - 1]!(); }); return sent; };
const kinds = Object.keys(defaultTexts) as MailKind[], bad = (x: unknown, kind: MailKind = 'sent', wish = '') => { const r = check(x, kind, wish); return 'problem' in r ? r.problem : null; };

test('the examples in the prompt follow our own rules', () => { for (const k of kinds) expect(bad(examples[k], k), k).toBeNull(); });

test('a good answer is cleaned and kept', () => {
  const r = check({ subject: ' <b>Invoice</b>\n{{number}} ', body: '```<div><p style="color:red" onclick="x">Hi {{ person }} — hello</p>\n<p></p><p><strong>{{amount}}</strong> <em>{{due_date}}</em> <a href="https://x.test">x</a><img src="https://x.test/a.png"></p></div>```' }, 'sent', '');
  expect(r).toEqual({ mail: { subject: 'Invoice {{number}}', body: '<p>Hi {{person}} - hello</p><p><b>{{amount}}</b> <i>{{due_date}}</i> x</p>', show: { frame: true, items: true, signature: true } } });
});
test('bad answers are refused with a reason', () => {
  const b = (body: string, x: object = {}) => bad({ ...good, body, ...x });
  for (const x of [null, [], 'x', {}, { subject: 'a' }, { subject: 1, body: 2 }]) expect(bad(x)).toMatch(/JSON/);
  expect(bad({ ...good, subject: ' ' })).toMatch(/subject/); expect(bad({ ...good, subject: 'x'.repeat(200) + '{{number}}' })).toMatch(/subject/); expect(b('<p> </p>')).toMatch(/body/);
  expect(b(good.body + '<p>{{paid_date}}</p>')).toMatch(/paid_date/); expect(b(good.body + '<p>{{first_name}}</p>')).toMatch(/first_name/); expect(b(good.body + '<p>{{link}}</p>')).toMatch(/link/); expect(b(good.body + '<p>{{my_name}}</p>')).toMatch(/my_name/);
  expect(b('<p>Hi, {{amount}} please.</p>')).toMatch(/due_date/); expect(bad({ ...good, subject: 'Your invoice' })).toMatch(/number/);
  expect(b(good.body + 'loose words')).toMatch(/<p>/); expect(b(good.body + '<p>[Your name]</p>')).toMatch(/\[Your name\]/);
  for (const t of ['$850', '£ 1,200.50', '৳500', '850 USD', '2026-12-29', '29 December', 'December 29', '5th Jan']) expect(b(`${good.body}<p>Pay ${t} now</p>`), t).toMatch(/amount|date/);
  expect(bad({ ...good, body: good.body + '<p>We are closed until 5 January.</p>' }, 'sent', 'say we are closed until 5 January')).toBeNull(); expect(b(good.body + '<p>We answer in 2 days, 24 hours a day</p>')).toBeNull();
});

test('only the kind, the wish and field names go to Google', async () => {
  const sent = fake(() => answer(good));
  expect(await writeMail('test-key', 'sent', 'short please')).toMatchObject(good);
  expect(sent).toHaveLength(1); const { url, init } = sent[0]!, body = JSON.parse(String(init.body));
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions'); expect(new Headers(init.headers).get('x-goog-api-key')).toBe('test-key'); expect(url + init.body).not.toContain('test-key');
  expect(body).toMatchObject({ model: 'gemini-3.1-flash-lite', store: false, response_format: { mime_type: 'application/json' } }); expect(body.input).toContain('short please'); expect(body.input).toContain('{{due_date}}'); expect(body.input).not.toContain('{{paid_date}}');
  for (const rule of ['<p>', '<br>', '<b>', '<i>', '<ul>', '<ol>', '<li>', '{{name}}', 'signature', 'style', 'picture', 'link', 'English']) expect(body.system_instruction, rule).toContain(rule);
});
test('a bad answer gets one more try, with the reason', async () => {
  let sent = fake(() => answer({ ...good, subject: 'x' }), () => answer(good));
  expect(await writeMail('k', 'sent', 'x')).toMatchObject(good); expect(sent).toHaveLength(2); expect(JSON.parse(String(sent[1]!.init.body)).input).toContain('{{number}} is missing');
  sent = fake(() => answer('not json'));
  await expect(writeMail('k', 'sent', 'x')).rejects.toThrow(/text is unchanged/); expect(sent).toHaveLength(2);
});
test('every failure has its own clear sentence, and the key is never in it', async () => {
  const fails = async (r: () => Response | Promise<Response>, tries = 1) => { const sent = fake(r), e = await writeMail('secret-key', 'sent', 'x').then(() => null, (e: Error) => e); expect(e).toBeInstanceOf(Oops); expect(e!.message).not.toContain('secret-key'); expect(sent).toHaveLength(tries); return e!.message; };
  const error = (status: number, message = '') => () => Response.json({ error: { message } }, { status });
  expect(await fails(error(400, 'API key not valid. Please pass a valid API key.'))).toMatch(/key/); expect(await fails(error(403))).toMatch(/key/); expect(await fails(error(401))).toMatch(/key/);
  expect(await fails(error(429))).toMatch(/limit/); expect(await fails(error(503))).toMatch(/try again/i); expect(await fails(error(400, 'bad request'))).toMatch(/try again/i);
  expect(await fails(() => Promise.reject(new TypeError('network')))).toMatch(/try again/i); expect(await fails(() => Promise.reject(new DOMException('x', 'TimeoutError')))).toMatch(/too long/);
  expect(await fails(() => new Response('<html>'), 2)).toMatch(/unchanged/); expect(await fails(() => answer(good, 'incomplete'), 2)).toMatch(/unchanged/);
});
test('it gives up after 15 seconds in all', async () => {
  const limit = vi.spyOn(AbortSignal, 'timeout'), sent = fake(() => answer('x'), () => answer(good));
  await writeMail('k', 'sent', 'x'); expect(limit).toHaveBeenCalledExactlyOnceWith(15_000); expect(sent[0]!.init.signal).toBe(sent[1]!.init.signal); limit.mockRestore();
});

test('the route checks what it gets', async () => {
  const app = new Hono<App>().route('/', route); app.onError((e, c) => c.json({ error: e.message }, e instanceof Oops ? e.status : 500));
  const post = async (x: unknown) => { const r = await app.request('/api/write', { method: 'POST', body: JSON.stringify(x), headers: { 'content-type': 'application/json' } }, {}); return [r.status, await r.json()] as [number, { error?: string }]; };
  const sent = fake(() => answer(good));
  expect((await post({ kind: 'nope', wish: 'x' }))[0]).toBe(400); expect((await post({ kind: 'toString', wish: 'x' }))[0]).toBe(400); expect((await post({ kind: 'sent', wish: ' ' }))[1].error).toMatch(/what the email should say/); expect(sent).toHaveLength(0);
  expect(await post({ kind: 'sent', wish: 'x'.repeat(5000) })).toEqual([200, expect.objectContaining(good)]); expect(String(sent[0]!.init.body)).not.toContain('x'.repeat(501));
  vi.mocked(readSecret).mockResolvedValueOnce(null); expect(await post({ kind: 'sent', wish: 'x' })).toEqual([409, { error: 'Add your Gemini key in Settings, Sending first.' }]);
});
