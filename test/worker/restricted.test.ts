import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';

const files = readdirSync('db').filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(`db/${f}`, 'utf8'));

test('the restricted database user from docs/setup.md can run the app and nothing else', async () => {
  const pg = new PGlite({ extensions: { pg_trgm } });
  for (const f of files) await pg.exec(f);
  await pg.exec("create table public.other (secret text); insert into public.other values ('website')");
  await pg.exec(/```sql\n(create role[\s\S]*?)```/.exec(readFileSync('docs/setup.md', 'utf8'))![1]!);
  await pg.exec('create table invoice.added_later (id int)'); // a table from a later update works too
  await pg.exec('set role invoice_app');
  await pg.exec("insert into invoice.orgs (name, unit, currency) values ('Example Studio', 'EXS', 'GBP'); insert into invoice.added_later values (1)");
  const org = (await pg.query<{ id: string }>("select id from invoice.orgs where search like '%exam%'")).rows[0]!.id;
  expect((await pg.query('select invoice.take_number($1, 2026) as n', [org])).rows).toEqual([{ n: 1 }]);
  await expect(pg.query('select * from public.other')).rejects.toThrow(/permission denied/);
  await expect(pg.query('drop table invoice.orgs')).rejects.toThrow(/must be owner/);
  await pg.close();
});
