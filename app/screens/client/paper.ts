import type { PaperData } from '../../../shared/types';

export class Missing extends Error {}
/** The client's page has no sign-in, so it doesn't use `api()`. */
export async function getPaper(code: string, query = ''): Promise<PaperData> {
  let r: Response; try { r = await fetch(`/api/public/i/${encodeURIComponent(code)}${query}`); } catch { throw new Error('No connection. Check your internet and try again.'); }
  if (r.status === 404) throw new Missing(); if (!r.ok) throw new Error('Something went wrong. Please try again.');
  return r.json();
}
