import type { Page } from '../shared/types';
import type { Db } from './db';

const like = (w: string) => w.replace(/[\\%_]/g, '\\$&');
const regex = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const wordsOf = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
/** For `column ~ $n`: the start of a word. */
export const atStart = (w: string) => (/^[\p{L}\p{N}]/u.test(w) ? '(^|[^[:alnum:]])' : '') + regex(w);
/** For `column like $n`: anywhere. */
export const anywhere = (w: string) => `%${like(w)}%`;

type Search = {
  select: string; from: string; where?: string; params?: unknown[];
  /** A lowercased text column, and the column that holds the name. */
  column: string; name: string;
  order: string; q: string; page: number; size: number;
};

/**
 * One page of a list, with search. Words match in any order. A hit at the start of a word wins; hits in the middle of
 * a word show only when there is nothing better. Exact names come first.
 */
export async function searchPage<T>(db: Db, x: Search): Promise<Page<T>> {
  const params = [...(x.params ?? [])];
  const add = (v: unknown) => `$${params.push(v)}`;
  const words = wordsOf(x.q);
  const count = async (w: string) => (await db.q<{ n: number }>(`select count(*)::int as n from ${x.from} where ${w}`, params))[0]!.n;
  const base = x.where ?? 'true';
  let where = base, order = x.order, total: number;
  if (words.length) {
    where = [base, ...words.map((w) => `${x.column} ~ ${add(atStart(w))}`)].join(' and ');
    total = await count(where);
    if (!total) {
      params.length = x.params?.length ?? 0;
      where = [base, ...words.map((w) => `${x.column} like ${add(anywhere(w))}`)].join(' and ');
      total = await count(where);
    }
    if (total) order = `case when lower(${x.name}) = ${add(words.join(' '))} then 0 when lower(${x.name}) like ${add(`${like(words.join(' '))}%`)} then 1 else 2 end, ${x.order}`;
  } else total = await count(where);
  const page = Math.min(x.page, Math.max(1, Math.ceil(total / x.size)));
  const rows = total ? await db.q<T>(`select ${x.select} from ${x.from} where ${where} order by ${order} limit ${x.size} offset ${(page - 1) * x.size}`, params) : [];
  return { rows, total, page, size: x.size };
}
