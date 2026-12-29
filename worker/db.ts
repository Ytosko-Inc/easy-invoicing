import postgres from 'postgres';

/** The whole database access: a query, and a transaction. Pass objects for jsonb. For lists use `(select jsonb_array_elements_text($1::jsonb))`. */
export interface Db {
  q<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}
export const one = async <T>(db: Db, text: string, params?: unknown[]) => (await db.q<T>(text, params))[0] ?? null;

const text = (oid: number) => ({ to: oid, from: [oid], serialize: (x: unknown) => String(x), parse: (x: string) => x });
export function connect(url: string): { db: Db; end: () => Promise<void> } {
  const sql = postgres(url, { max: 3, fetch_types: false, idle_timeout: 5, types: { day: text(1082), moment: { ...text(1184), parse: (x: string) => new Date(x).toISOString() }, big: { to: 20, from: [20], serialize: (x: unknown) => String(x), parse: Number } } });
  const wrap = (s: postgres.Sql): Db => ({
    q: async (t, p = []) => (await s.unsafe(t, p as never[])) as never,
    tx: (fn) => ('begin' in s ? (s as postgres.Sql).begin((t) => fn(wrap(t as unknown as postgres.Sql))) : fn(wrap(s))) as never,
  });
  return { db: wrap(sql), end: () => sql.end({ timeout: 1 }) };
}
