import { existsSync, readFileSync } from 'node:fs';
import { bindings, defineConfig, triggers } from 'cf/config';

/**
 * Going live: your own values come from deploy.json (copy deploy.example.json; it is never committed).
 * On your computer: everything comes from .dev.vars, which `npm run db:setup` makes.
 */
const live = !!process.env.DEPLOY, own = live ? JSON.parse(readFileSync('deploy.json', 'utf8')) : {};
const local = !live && existsSync('.dev.vars') ? Object.fromEntries([...readFileSync('.dev.vars', 'utf8').matchAll(/^(\w+)="(.*)"\r?$/gm)].map((m) => [m[1]!, bindings.text(m[2]!)])) : {};
/** Links are made as `appUrl` + `/i/...`, so a slash at the end would break every link in every email. */
const address = (x: string) => bindings.text(x.replace(/\/+$/, ''));
const values = live ? { SUPABASE_URL: address(own.supabaseUrl), SUPABASE_KEY: bindings.text(own.supabaseKey), OWNER_EMAIL: bindings.text(own.ownerEmail ?? ''), OWNER_ID: bindings.text(own.ownerId ?? ''), APP_URL: address(own.appUrl), BRANDFETCH_ID: bindings.text(own.brandfetchId ?? ''), ENCRYPTION_KEY: bindings.secret(), WEBHOOK_SECRET: bindings.secret() } : local;

export default defineConfig({
  worker: {
    name: own.name ?? 'easy-invoicing',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: 'worker/index.ts',
    observability: { enabled: true },
    // Sends what is due: scheduled and recurring invoices, and anything still waiting in the queue.
    triggers: [triggers.scheduled({ schedule: '*/5 * * * *' })],
    env: {
      ...values,
      HYPERDRIVE: bindings.hyperdrive({ id: own.hyperdriveId ?? 'local', dev: { connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' } }),
      FILES: bindings.r2({ name: own.bucket ?? 'easy-invoicing' }),
      BROWSER: bindings.browser({}),
      ASSETS: bindings.assets(),
    },
  },
});
