import type { Mode } from '../../shared/types';
import { openAlerts } from '../alerts';
import { decide } from '../deliver';
import { Oops, isId, need, routes, type Ctx } from '../http';
import { loadInvoice } from '../load';
import { kick, sendInvoice, type Correction } from '../send';

const r = routes(), modes: Mode[] = ['now', 'later', 'rec', 'none'];

/** What has to be looked at, newest first: `Alert[]` from shared/alerts.ts. */
r.get('/api/alerts', async (c) => c.json(await openAlerts(c.var.db)));

/** Body (optional): `{ mode?, correction?: { people, content, texts } }`. */
r.post('/api/invoices/:id/send', async (c) => {
  const text = await c.req.text(); let b: { mode?: Mode; correction?: Correction };
  try { b = text ? JSON.parse(text) : {}; } catch { throw new Oops('The request was not understood'); }
  if (!b || typeof b !== 'object' || (b.mode !== undefined && !modes.includes(b.mode)) || (b.correction !== undefined && (!b.correction || typeof b.correction !== 'object'))) throw new Oops('The request was not understood');
  const v = await sendInvoice(c.var.db, c.env, c.req.param('id'), { mode: b.mode, correction: b.correction });
  kick(c); return c.json(v);
});

/** "Send again" and "It arrived", for an email that failed or got lost. The answer is the invoice. */
async function choose(c: Ctx, what: 'again' | 'arrived') {
  const job = c.req.param('id')!; if (!isId(job)) throw new Oops('This email was not found', 404);
  const id = await decide(c.var.db, job, what); if (what === 'again') kick(c);
  return c.json(need(await loadInvoice(c.var.db, c.env, { id }), 'This invoice'));
}
r.post('/api/jobs/:id/again', (c) => choose(c, 'again'));
r.post('/api/jobs/:id/arrived', (c) => choose(c, 'arrived'));
export default r;
