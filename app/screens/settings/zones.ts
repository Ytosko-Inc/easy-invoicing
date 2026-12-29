import type { Page } from '../../../shared/types';

export type Zone = { id: string; name: string; search: string };
// Some browsers still list a few cities under their old names.
const renamed: Record<string, string> = { 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon', 'Europe/Kiev': 'Europe/Kyiv', 'America/Godthab': 'America/Nuuk', 'Atlantic/Faeroe': 'Atlantic/Faroe' };
const part = (zone: string, timeZoneName: 'long' | 'shortOffset') => new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName }).formatToParts().find((p) => p.type === 'timeZoneName')?.value ?? '';
export const offset = (zone: string) => { try { return part(zone, 'shortOffset'); } catch { return ''; } };
export const zoneLabel = (zone: string) => zone.replace(/_/g, ' ');

let all: Zone[] | null = null;
/** All time zones, 30 at a time. This computer's own zone comes first. */
export async function findZones(q: string, page: number, size = 30): Promise<Page<Zone>> {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  all ??= [...new Set([here, ...Intl.supportedValuesOf('timeZone'), 'UTC'])].map((z) => { const id = renamed[z] ?? z, name = part(id, 'long'); return { id, name, search: `${zoneLabel(id)} ${zoneLabel(z)} ${name} ${offset(id)}`.toLowerCase() }; });
  const words = q.toLowerCase().split(/[\s/]+/).filter(Boolean), hits = all.filter((z) => words.every((w) => z.search.includes(w)));
  return { rows: hits.slice((page - 1) * size, page * size), total: hits.length, page, size };
}
