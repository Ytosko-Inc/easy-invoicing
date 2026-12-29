import { one, type Db } from './db';
import type { Env } from './env';
import { Oops, need } from './http';

/** The free plan makes one PDF every 10 seconds and 10 browser minutes a day. Try again after `retryAfter` seconds. */
export class PdfBusy extends Error { constructor(readonly retryAfter: number) { super(`The PDF can be made in ${retryAfter} seconds`); } }

const hmac = async (env: Env, text: string) => {
  const e = new TextEncoder(), key = await crypto.subtle.importKey('raw', e.encode(env.ENCRYPTION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, e.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
};
/** Lets our own browser open the print page for 5 minutes. */
export async function signPrint(env: Env, code: string, until = Date.now() + 3e5) { return `${until}.${await hmac(env, `print:${code}:${until}`)}`; }
export async function mayPrint(env: Env, code: string, k: string) {
  const [until = '', sent = ''] = k.split('.'), right = await hmac(env, `print:${code}:${until}`); let off = sent.length ^ right.length;
  for (let i = 0; i < right.length; i++) off |= right.charCodeAt(i) ^ sent.charCodeAt(i);
  return off === 0 && Number(until) > Date.now();
}

/**
 * The invoice as a PDF. It is made once for each `revision` and kept, so raise `revision` whenever the invoice looks different.
 * Throws PdfBusy when it has to wait, and a normal error when printing failed.
 */
export async function makePdf(env: Env, db: Db, invoiceId: string): Promise<Uint8Array> {
  const v = need(await one<{ code: string; number: string | null; revision: number; pdf_key: string | null; pdf_revision: number | null }>(db, 'select code, number, revision, pdf_key, pdf_revision from invoice.invoices where id = $1', [invoiceId]), 'This invoice');
  if (!v.number) throw new Oops('This invoice has no PDF until it is sent', 409);
  if (v.pdf_key && v.pdf_revision === v.revision) { const f = await env.FILES.get(v.pdf_key); if (f) return new Uint8Array(await f.arrayBuffer()); }
  const b = await print(env, `${env.APP_URL}/print/${v.code}?k=${await signPrint(env, v.code)}`), key = `pdf/${invoiceId}/${v.revision}.pdf`;
  await env.FILES.put(key, b, { httpMetadata: { contentType: 'application/pdf' } });
  await db.q('update invoice.invoices set pdf_key = $2, pdf_revision = $3 where id = $1 and coalesce(pdf_revision, 0) <= $3', [invoiceId, key, v.revision]);
  return b;
}

async function print(env: Env, url: string): Promise<Uint8Array> {
  const r = await env.BROWSER.quickAction('pdf', {
    url, viewport: { width: 794, height: 1123 }, gotoOptions: { waitUntil: 'load', timeout: 20000 }, waitForSelector: { selector: 'body[data-ready]', timeout: 20000 }, actionTimeout: 40000,
    pdfOptions: { format: 'a4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } },
  });
  if (r.ok) { const b = new Uint8Array(await r.arrayBuffer()); if (b[0] === 0x25 && b[1] === 0x50) return b; throw new Error('Browser Run did not return a PDF'); }
  const why = (await r.text()).slice(0, 500);
  // The day's browser minutes come back at midnight UTC.
  if (r.status === 429) throw new PdfBusy(/today/i.test(why) ? Math.ceil((864e5 - (Date.now() % 864e5)) / 1000) + 60 : Math.max(1, Math.ceil(Number(r.headers.get('retry-after'))) || 10));
  throw new Error(`Browser Run ${r.status}: ${why}`);
}
