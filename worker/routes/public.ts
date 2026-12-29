import { forClient } from '../../shared/paper';
import type { Address, Invoice, PaperData } from '../../shared/types';
import { Oops, need, routes, type Ctx } from '../http';
import { loadInvoice } from '../load';
import { PdfBusy, makePdf, mayPrint } from '../pdf';
import { addEvent } from '../queue';

const r = routes();

const address = (a: Address): Address => ({ street: a.street, street2: a.street2, city: a.city, state: a.state, zip: a.zip, country: a.country });
/** Only what is written on the invoice. Each field is named, so a new private one can't slip out. */
export function publicPaper(v: Pick<Invoice, 'paper' | 'overdueShown'>): PaperData {
  const p = forClient(v.paper, v.overdueShown), f = p.from, m = p.method;
  return {
    number: p.number, status: p.status, style: p.style, currency: p.currency, issued: p.issued, due: p.due, terms: p.terms, po: p.po, note: p.note, paidFirst: p.paidFirst, paidOn: p.paidOn, cancelledOn: p.cancelledOn, refundedOn: p.refundedOn,
    from: { ...address(f), business: f.business, name: f.name, reply: f.reply, phone: f.phone, tax: f.tax }, to: { name: p.to.name, companyNo: p.to.companyNo, person: p.to.person, email: p.to.email, phone: p.to.phone, address: address(p.to.address), logo: p.to.logo },
    method: m && { id: '', type: m.type, name: m.name, holder: m.holder, number: m.number, branch: m.branch, kind: m.kind, swift: m.swift, routing: m.routing, currency: m.currency },
    lines: p.lines.map((l) => ({ name: l.name, details: l.details, qty: l.qty, price: l.price })), discount: p.discount && { kind: p.discount.kind, value: p.discount.value }, tax: p.tax && { name: p.tax.name, percent: p.tax.percent }, roundUp: p.roundUp, received: p.received, link: p.link,
  };
}

/** A wrong code and an invoice that was not sent look exactly the same. Only our own print page may open one that is just being sent. */
async function sentInvoice(c: Ctx, code: string, printing = false) {
  const v = /^[\w-]{16,64}$/.test(code) ? await loadInvoice(c.get('db'), c.env, { code }) : null;
  return need(v?.number && (printing || (v.status !== 'draft' && v.status !== 'scheduled' && v.status !== 'recurring')) ? v : null, 'This invoice');
}

const robot = /(?<!cu)bot|crawl|spider|slurp|preview|externalhit|whatsapp|embedly|headless|curl|wget|python|axios|node|okhttp|go-http|java\//i;
/** Writes "Opened by Alex Morgan" at most once in 30 minutes. Not for the owner (`?preview=1`) and not for robots that make link previews. */
async function record(c: Ctx, v: Invoice, what: 'Opened' | 'PDF downloaded') {
  const agent = c.req.header('user-agent') ?? ''; if (c.req.query('preview') || !agent || robot.test(agent)) return;
  const db = c.get('db'), text = `${what} by ${v.paper.to.person || v.paper.to.name || 'your client'}`;
  if ((await db.q(`select 1 from invoice.events where invoice_id = $1 and text = $2 and at > now() - interval '30 minutes' limit 1`, [v.id, text])).length) return;
  await addEvent(db, v.id, text, `${what}:${v.id}:${Math.floor(Date.now() / 18e5)}`);
}

r.get('/api/public/i/:code', async (c) => {
  const code = c.req.param('code'), k = c.req.query('k'); if (k !== undefined && !(await mayPrint(c.env, code, k))) throw new Oops('This invoice was not found', 404);
  const v = await sentInvoice(c, code, k !== undefined); if (k === undefined) await record(c, v, 'Opened');
  return c.json(publicPaper(v), 200, { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' });
});

/** `?ready=1` only makes sure the PDF is there, so the page can wait for it before the download starts. */
r.get('/api/public/i/:code/pdf', async (c) => {
  const v = await sentInvoice(c, c.req.param('code'));
  return pdf(c, v, async () => { await record(c, v, 'PDF downloaded'); });
});
r.get('/api/invoices/:id/pdf', async (c) => pdf(c, need(await loadInvoice(c.get('db'), c.env, { id: c.req.param('id') }), 'This invoice')));

async function pdf(c: Ctx, v: Invoice, done?: () => Promise<void>) {
  let b: Uint8Array;
  try { b = await makePdf(c.env, c.get('db'), v.id); } catch (e) {
    if (e instanceof PdfBusy) return c.json({ error: e.retryAfter > 60 ? 'No more PDFs can be made today. Please try again tomorrow.' : `The PDF is being made. Please try again in ${e.retryAfter} seconds.` }, 503, { 'retry-after': String(e.retryAfter) });
    if (e instanceof Oops) throw e;
    console.error('pdf', v.id, e); throw new Oops('The PDF could not be made. Please try again.', 502);
  }
  if (c.req.query('ready')) return c.body(null, 204);
  await done?.();
  return c.body(b as Uint8Array<ArrayBuffer>, 200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${(v.number ?? 'invoice').replace(/[^\w-]/g, '')}.pdf"`, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' });
}
export default r;
