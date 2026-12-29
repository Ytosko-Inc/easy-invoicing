import { Hono } from 'hono';
import { ownerOnly } from './auth';
import { runDue } from './cron';
import { connect } from './db';
import type { Env } from './env';
import { servePicture } from './files';
import { Oops, type App } from './http';
import actions from './routes/actions';
import invoices from './routes/invoices';
import list from './routes/list';
import methods from './routes/methods';
import orgs from './routes/orgs';
import overview from './routes/overview';
import pub from './routes/public';
import send from './routes/send';
import settings from './routes/settings';
import webhook from './routes/webhook';
import write from './routes/write';

/** What the app's pages may load. Pictures can come from any https address, because an email the owner writes can have them; a preview frame follows the same rules. */
const appPolicy = (supabase: string) => `default-src 'self'; connect-src 'self' blob: data: ${supabase}; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; frame-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`;

const app = new Hono<App>();
app.use('/api/*', ownerOnly);
app.get('/api/config', (c) => c.json({ supabaseUrl: c.env.SUPABASE_URL, supabaseKey: c.env.SUPABASE_KEY, brandfetchId: c.env.BRANDFETCH_ID ?? '' }, 200, { 'cache-control': 'no-store' }));
app.get('/files/:key', (c) => servePicture(c.env, c.req.param('key')));
app.use('/api/*', async (c, next) => {
  const { db, end } = connect(c.env.HYPERDRIVE.connectionString); c.set('db', db);
  try { await next(); } finally { c.executionCtx.waitUntil(end()); }
  if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
});
// Order matters only for `/api/invoices/...`: list and actions have fixed words, the others take an id.
for (const r of [list, actions, send, invoices, orgs, methods, settings, overview, write, webhook, pub]) app.route('/', r);
app.all('/api/*', (c) => c.json({ error: 'This was not found' }, 404));
// Every other address is a page of the app. Search engines only get the front page (index.html).
const pages = /^\/(overview|invoices|organizations|payment-methods|settings|i|print)(\/|$)/;
app.get('*', async (c) => {
  const page = pages.test(c.req.path), r = await c.env.ASSETS.fetch(new Request(new URL(page ? '/app' : '/404', c.req.url), { headers: { accept: 'text/html' } }));
  if (!page) return new Response(r.body, { status: 404, headers: r.headers });
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'same-origin', 'x-frame-options': 'SAMEORIGIN', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=31536000' });
  // Not while developing: Vite puts its own scripts in the page.
  if (!import.meta.env.DEV) headers.set('content-security-policy', appPolicy(c.env.SUPABASE_URL));
  return new Response(r.body, { headers });
});
app.onError((e, c) => {
  if (e instanceof Oops) return c.json({ error: e.message }, e.status);
  console.error(c.req.method, c.req.path, e);
  return c.json({ error: 'Something went wrong. Please try again.' }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(_event, env, ctx) { const { db, end } = connect(env.HYPERDRIVE.connectionString); try { await runDue(db, env); } finally { ctx.waitUntil(end()); } },
} satisfies ExportedHandler<Env>;
