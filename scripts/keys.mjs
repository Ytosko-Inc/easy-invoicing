// Puts your Postmark and Gemini keys into the database, encrypted, without typing them into the page.
//   node scripts/keys.mjs <database url> <file with ENCRYPTION_KEY="..."> server=<file>:<NAME> account=<file>:<NAME> gemini=<file>:<NAME>
// A value can also be given directly: server=POSTMARK_API_TEST (Postmark's own key for trying things; it sends nothing).
import { readFileSync } from 'node:fs';
import postgres from 'postgres';

const [url, keyFile, ...pairs] = process.argv.slice(2);
const read = (file, name) => { const m = readFileSync(file, 'utf8').match(new RegExp(`^${name}\\s*=\\s*"?([^"\\r\\n]+)"?`, 'mi')); if (!m) throw new Error(`${name} is not in ${file}`); return m[1].trim(); };
const key = await crypto.subtle.importKey('raw', Buffer.from(read(keyFile, 'ENCRYPTION_KEY'), 'base64'), 'AES-GCM', false, ['encrypt']), text = new TextEncoder();
const sql = postgres(url, { onnotice: () => {} });
for (const p of pairs) {
  const name = p.slice(0, p.indexOf('=')), from = p.slice(name.length + 1), cut = from.lastIndexOf(':'), value = cut > 1 ? read(from.slice(0, cut), from.slice(cut + 1)) : from;
  const iv = crypto.getRandomValues(new Uint8Array(12)), locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: text.encode(`invoice:${name}`) }, key, text.encode(value));
  await sql`insert into invoice.secrets (name, value, hint) values (${name}, ${Buffer.concat([iv, new Uint8Array(locked)]).toString('base64')}, ${value.slice(-4)}) on conflict (name) do update set value = excluded.value, hint = excluded.hint, updated_at = now()`;
  console.log('saved', name);
}
await sql.end();
