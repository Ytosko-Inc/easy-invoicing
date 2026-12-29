import { one, type Db } from './db';
import type { Env } from './env';
import { Oops } from './http';

export type SecretName = 'server' | 'account' | 'gemini';
type KeyEnv = Pick<Env, 'ENCRYPTION_KEY'>;

function key(env: KeyEnv) {
  const k = Buffer.from(env.ENCRYPTION_KEY ?? '', 'base64'); if (k.length !== 32) throw new Oops('ENCRYPTION_KEY is missing or wrong. It must be 32 random bytes in base64.', 409);
  return crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
// The name is bound to the text, so one saved key can't be passed off as another.
const alg = (name: SecretName, iv: Uint8Array<ArrayBuffer>) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`invoice:${name}`) });

/** Saves a key encrypted. Only its last 4 characters stay readable. */
export async function saveSecret(env: KeyEnv, db: Db, name: SecretName, value: string): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), text = await crypto.subtle.encrypt(alg(name, iv), await key(env), new TextEncoder().encode(value));
  await db.q('insert into invoice.secrets (name, value, hint) values ($1,$2,$3) on conflict (name) do update set value = excluded.value, hint = excluded.hint, updated_at = now()', [name, Buffer.concat([iv, new Uint8Array(text)]).toString('base64'), value.slice(-4)]);
}

/** The saved key, or null when there is none. */
export async function readSecret(env: KeyEnv, db: Db, name: SecretName): Promise<string | null> {
  const row = await one<{ value: string }>(db, 'select value from invoice.secrets where name = $1', [name]); if (!row) return null;
  const k = await key(env);
  try {
    const b = new Uint8Array(Buffer.from(row.value, 'base64'));
    return new TextDecoder().decode(await crypto.subtle.decrypt(alg(name, b.slice(0, 12)), k, b.slice(12)));
  } catch { throw new Oops('A saved key can not be read, because ENCRYPTION_KEY is not the one it was saved with. Paste the key again in Settings, Sending.', 409); }
}
