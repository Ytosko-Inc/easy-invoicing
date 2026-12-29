// Starts the local Supabase, creates the tables and the test login, and fills in .dev.vars. Safe to run again.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';

const run = (args) => execFileSync('supabase', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' });
try { run(['status']); } catch { run(['start']); }
const env = Object.fromEntries(run(['status', '-o', 'env']).split('\n').map((l) => l.match(/^(\w+)="?(.*?)"?\r?$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const key = env.PUBLISHABLE_KEY || env.ANON_KEY, admin = env.SERVICE_ROLE_KEY || env.SECRET_KEY;

if (!existsSync('.dev.vars')) writeFileSync('.dev.vars', readFileSync('.dev.vars.example', 'utf8').replace(/SUPABASE_KEY=".*"/, `SUPABASE_KEY="${key}"`));
const sql = postgres(env.DB_URL, { onnotice: () => {} });
for (const f of readdirSync('db').filter((f) => f.endsWith('.sql')).sort()) { await sql.unsafe(readFileSync(`db/${f}`, 'utf8')); console.log('ran', f); }
await sql.end();
const r = await fetch(`${env.API_URL}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: admin, authorization: `Bearer ${admin}`, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', password: 'easy-invoicing', email_confirm: true }) });
console.log(r.ok ? 'made the test login owner@example.com' : 'the test login is there already', `(${r.status})`);
