import { isZone } from '../../shared/dates';
import { clean } from '../../shared/mail/clean';
import { kindName } from '../../shared/mail/texts';
import type { Mail } from '../../shared/types';
import { savePicture } from '../files';
import { Oops, body, isEmail, routes, str, type Ctx } from '../http';
import { loadSettings } from '../load';
import { checkServer, makeWebhook, verifiedDomains } from '../postmark';
import { readSecret, saveSecret, type SecretName } from '../secrets';

type Check = (x: unknown) => unknown;
const text = (max = 120): Check => (x) => str(x, max), object = (x: unknown) => (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
const email: Check = (x) => { const e = str(x, 254); if (e && !isEmail(e)) throw new Oops(`"${e}" is not an email address`); return e; };
/** "www.example.com" becomes https://www.example.com. */
export function link(x: unknown): string {
  const t = str(x, 500); if (!t) return '';
  const full = /^[a-z][a-z\d+.-]*:/i.test(t) && !/^[^/]+:\d/.test(t) ? t : `https://${t}`, u = URL.parse(full);
  if (u?.protocol !== 'https:' || !u.hostname.includes('.')) throw new Oops(`"${t}" is not a web address. It must start with https://`);
  return /[\s"<>]/.test(full) ? u.href : full;
}
const picture: Check = (x) => { const p = str(x, 500); return !p || /^\/files\/[\w-]+\.(png|jpg|webp|svg)$/.test(p) ? p : link(p); };
const list = (max: number, what: string, one: (x: Record<string, unknown>) => object | null): Check => (x) => { const a = Array.isArray(x) ? x.map((v) => one(object(v))).filter(Boolean) : []; if (a.length > max) throw new Oops(`There can be at most ${max} ${what}`); return a; };
const named: Check = (x) => { const o = object(x), url = link(o.url); return { text: str(o.text, 80) || url.replace(/^https:\/\//, ''), url }; };

function mail(x: unknown, name: string): Mail {
  const o = object(x), show = object(o.show), subject = str(o.subject, 300), raw = typeof o.body === 'string' ? o.body.trim() : '';
  if (raw.length > 60_000) throw new Oops(`"${name}" is too long`);
  const html = clean(raw);
  if (!subject || !html.replace(/<[^>]*>|&nbsp;|\s/g, '')) throw new Oops(`"${name}" needs a subject and a message`);
  return { subject, body: html, show: { frame: show.frame !== false, items: show.items !== false, signature: show.signature !== false } };
}
/** One check for each field. A request may hold only some fields; the others stay as they are. */
const parts: Record<string, Record<string, Check>> = {
  profile: { name: (x) => { const n = str(x, 80); if (!n) throw new Oops('Your name can not be empty'); return n; }, picture: (x) => picture(x) || null },
  business: { business: (x) => { const n = str(x, 120); if (!n) throw new Oops('The business name can not be empty'); return n; }, name: text(), street: text(), street2: text(), city: text(), state: text(), zip: text(20), country: text(60), reply: email, phone: text(40), tax: text(60) },
  signature: {
    name: text(), line: text(), email, picture, booking: named, website: named,
    phones: list(6, 'phone numbers', (p) => { const number = str(p.number, 40); if (!number) return null; if (!/\d/.test(number)) throw new Oops(`"${number}" is not a phone number`); return { label: str(p.label, 20) || 'Phone', number, note: str(p.note, 40) }; }),
    icons: list(12, 'icons', (i) => { const v = { name: str(i.name, 40), url: link(i.url), picture: picture(i.picture), on: i.on !== false }; if (!v.name && !v.url && !v.picture) return null; if (!v.name || !v.url || !v.picture) throw new Oops(`The icon "${v.name || v.url || v.picture}" needs a name, an address and a picture`); return v; }),
  },
  texts: Object.fromEntries(Object.entries(kindName).map(([k, name]) => [k, (x: unknown) => mail(x, name)])),
  sending: {
    zone: (x) => { if (!isZone(x)) throw new Oops('Choose a time zone from the list'); return x; },
    time: (x) => { if (typeof x !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x)) throw new Oops('Choose a time'); return x; },
    domain: (x) => { const d = str(x, 200).toLowerCase(); if (d && !/^([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z\d-]{2,}$/.test(d)) throw new Oops(`"${d}" is not a domain`); return d; },
    local: (x) => { const l = str(x, 64).toLowerCase(); if (!/^[a-z\d_+-]+(\.[a-z\d_+-]+)*$/.test(l)) throw new Oops('The part before @ can only have letters, numbers, dots and dashes'); return l; },
  },
};
export function checkPart(part: string, values: Record<string, unknown>): Record<string, unknown> {
  const checks = Object.hasOwn(parts, part) ? parts[part]! : null; if (!checks) throw new Oops('This was not found', 404);
  const out = Object.fromEntries(Object.entries(checks).filter(([k]) => values[k] !== undefined).map(([k, check]) => [k, check(values[k])]));
  if (!Object.keys(out).length) throw new Oops('There is nothing to save');
  return out;
}

const all = async (c: Ctx) => { const s = await loadSettings(c.var.db); return c.json({ ...s, profile: { ...s.profile, email: c.var.email } }); };
const r = routes();
r.get('/api/settings', all);
r.post('/api/settings/picture', async (c) => c.json({ url: await savePicture(c.env, c.req.raw) }));
r.put('/api/settings/:part', async (c) => {
  const part = c.req.param('part'), value = checkPart(part, await body(c));
  await c.var.db.q('insert into invoice.settings as s (part, value) values ($1,$2) on conflict (part) do update set value = s.value || excluded.value, updated_at = now()', [part, value]);
  return all(c);
});

/* ---------- keys ---------- */
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
async function checkGemini(key: string): Promise<string> {
  let a: Response; try { a = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15_000) }); } catch { throw new Oops('Gemini did not answer. Please try again.', 502); }
  if ([400, 401, 403].includes(a.status)) throw new Oops('Gemini does not accept this key', 422);
  if (!a.ok) throw new Oops(`Gemini answered with an error (${a.status}). Please try again.`, 502);
  return 'Gemini answered: the key works.';
}
const tests: Record<SecretName, (key: string) => Promise<string>> = {
  server: async (k) => { const s = await checkServer(k); return `Postmark answered: server ${s.name}.${s.sandbox ? ' It is a sandbox server, so its emails never reach anybody.' : ''}`; },
  account: async (k) => { const d = await verifiedDomains(k); return d.length ? `The account token works: ${count(d.length, 'verified domain')}.` : 'The account token works, but no domain is verified in Postmark yet.'; },
  gemini: checkGemini,
};
/** Saves the keys that were typed and tests them. An empty text tests the saved key again. A key that is refused is not saved, so a working one is never lost. */
r.put('/api/keys', async (c) => {
  const input = await body(c), db = c.var.db, said: string[] = []; let ok = true, tested = false, before = '';
  const say = (saved: string, x: string) => { said.push(saved === before ? x : saved + x); before = saved; };
  for (const name of ['server', 'account', 'gemini'] as const) {
    if (typeof input[name] !== 'string') continue;
    const typed = input[name].trim(); if (typed && !/^[\x21-\x7e]{10,300}$/.test(typed)) throw new Oops('This does not look like a key. Copy it again, without spaces.');
    const key = typed || (await readSecret(c.env, db, name)); if (!key) continue;
    tested = true;
    try {
      const answer = await tests[name](key); if (typed) await saveSecret(c.env, db, name, typed);
      say(typed ? 'Saved. ' : '', answer);
      if (name === 'server' && !/^https?:\/\/(localhost|127\.)/.test(c.env.APP_URL)) {
        try { await makeWebhook(key, `${c.env.APP_URL}/api/postmark/${encodeURIComponent(c.env.WEBHOOK_SECRET)}`); said.push('Delivery reports are on.'); } catch (e) { if (!(e instanceof Oops)) throw e; ok = false; said.push(`Delivery reports could not be turned on. ${e.message}`); }
      }
    } catch (e) {
      if (!(e instanceof Oops)) throw e;
      ok = false; const lost = typed && e.status === 502; if (lost) await saveSecret(c.env, db, name, typed);
      say(lost ? 'Saved, but not tested. ' : typed ? 'Not saved. ' : '', e.message);
    }
  }
  if (!tested) throw new Oops('Paste a key first');
  return c.json({ ok, message: said.map((x) => (/[.!?]$/.test(x) ? x : `${x}.`)).join(' ') });
});
r.get('/api/domains', async (c) => { const key = await readSecret(c.env, c.var.db, 'account'); return c.json(key ? await verifiedDomains(key) : []); });
export default r;
