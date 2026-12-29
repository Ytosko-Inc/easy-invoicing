import { PGlite, types } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, readdirSync } from 'node:fs';
import type { Db } from '../../worker/db';

/** A real Postgres in memory with all our tables. Make one for each test file. */
export async function testDb(): Promise<Db & { close(): Promise<void> }> {
  const pg = new PGlite({ extensions: { pg_trgm }, parsers: { [types.DATE]: (x) => x, [types.TIMESTAMPTZ]: (x) => new Date(x).toISOString(), [types.INT8]: Number } });
  for (const f of readdirSync('db').filter((f) => f.endsWith('.sql')).sort()) await pg.exec(readFileSync(`db/${f}`, 'utf8'));
  type Q = Pick<PGlite, 'query'>;
  const wrap = (x: Q, inTx: boolean): Db => ({ q: async (t, p) => (await x.query(t, p as unknown[])).rows as never, tx: (fn) => (inTx ? fn(wrap(x, true)) : pg.transaction((t) => fn(wrap(t as unknown as Q, true)))) as never });
  return { ...wrap(pg, false), close: () => pg.close() };
}
