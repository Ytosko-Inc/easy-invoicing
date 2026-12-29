import { isEmail } from '../../../shared/email';
import { toMinor } from '../../../shared/money';

/** `line` is the row number the owner sees in a spreadsheet. */
export type Found<T> = { good: (T & { line: number })[]; bad: { line: number; text: string; why: string }[] };
export type NewPerson = { name: string; email: string; phone: string };
export type NewItem = { name: string; price: number; details: string[] };
export const examples = {
  people: 'Name,Email,Phone\nAlex Morgan,alex@example.com,+44 20 7946 0000\nPriya Shah,priya@example.com,\n',
  items: 'Item,Price,Details\nWebsite design,850.00,"Landing page\nFive inner pages"\nMonthly support,120.00,Fixes and small changes\n',
};

/** Excel saves UTF-8 with a mark, UTF-16, or old Windows text. */
export function textOf(file: ArrayBuffer): string {
  const [a, b] = new Uint8Array(file);
  if (a === 0x50 && b === 0x4b) throw new Error('This is an Excel file. Open it in Excel, choose Save as, pick CSV, and use that file.');
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) return new TextDecoder(a === 0xff ? 'utf-16le' : 'utf-16be').decode(file);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(file); } catch { return new TextDecoder('windows-1252').decode(file); }
}

/** Every row as a list of cells. Quotes can hold commas, line breaks and "" for a quote. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), sep = separator(t), rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (c === sep || c === '\n') { row.push(cell.trim()); cell = ''; if (c === '\n') { rows.push(row); row = []; } }
    else cell += c;
  }
  row.push(cell.trim()); rows.push(row);
  while (rows.length && !rows[rows.length - 1]!.some(Boolean)) rows.pop();
  return rows;
}
function separator(t: string) {
  const line = t.trimStart().replace(/"(?:[^"]|"")*"/g, '').split('\n', 1)[0]!, count = (s: string) => line.split(s).length;
  return [',', ';', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a));
}

/** "$1,250.50", "1.250,50" and "85,00" -> cents. Null when it isn't a price. */
export function priceOf(text: string): number | null {
  let t = text.replace(/[$৳£€₹\s\u00a0]|\b(USD|BDT|GBP|EUR|INR)\b/gi, '');
  const comma = t.lastIndexOf(','), dot = t.lastIndexOf('.');
  // The last mark is the decimal one, except a comma with exactly 3 digits after it.
  if (comma > dot && (dot >= 0 || !/,\d{3}$/.test(t))) t = t.replace(/\./g, '').replace(/,(?=.*,)/g, '').replace(',', '.');
  return toMinor(t);
}

function table(text: string, isData: (row: string[]) => boolean, titles: RegExp) {
  const all = parseCsv(text).map((cells, i) => ({ cells, line: i + 1 })).filter((r) => r.cells.some(Boolean)), top = all[0];
  if (!top) throw new Error('This file is empty');
  const head = !isData(top.cells) && top.cells.some((c) => titles.test(c)) ? top.cells : null, rows = head ? all.slice(1) : all;
  if (!rows.length) throw new Error('This file has a title row, but nothing under it');
  return { rows, col: (yes: RegExp, no = /^$/) => (head ? head.findIndex((h) => yes.test(h) && !no.test(h)) : -1), head };
}
const text = (cells: string[]) => cells.filter(Boolean).join(', ').replace(/\s+/g, ' ').slice(0, 120);
/** Sorts rows into good and bad. `read` returns a sentence when the row can't be used. */
function sort<T>(rows: { cells: string[]; line: number }[], read: (cells: string[]) => { value?: T; show: string[]; why?: string }, key: (x: T) => string, same: string): Found<T> {
  const good: Found<T>['good'] = [], bad: Found<T>['bad'] = [], seen = new Map<string, number>();
  for (const { cells, line } of rows) {
    const { value, show, why } = read(cells), k = value && key(value).toLowerCase(), before = k && seen.get(k);
    if (!value || before) bad.push({ line, text: text(show), why: why ?? `Same ${same} as row ${before}` }); else { seen.set(k!, line); good.push({ line, ...value }); }
  }
  return { good, bad };
}

export function readPeople(file: string): Found<NewPerson> {
  const { rows, col } = table(file, (r) => r.some(isEmail), /\b(name|e-?mail|contact|person)\b/i);
  let email = col(/e-?mail/i); if (email < 0) email = rows.map((r) => r.cells.findIndex(isEmail)).find((i) => i >= 0) ?? -1;
  if (email < 0) throw new Error('No email addresses were found in this file. It needs a column with the name and one with the email.');
  const first = col(/\b(first|given)\b/i), last = col(/\b(last|family)\b|surname/i); let name = col(/\bname\b/i, /first|last|given|family|company|organi|user|mail/i);
  if (name < 0 && first < 0) name = col(/contact|person/i, /mail|phone|mobile|number/i); if (name < 0 && first < 0) name = email ? 0 : 1;
  const phone = col(/phone|mobile|\btel\b|\bcell\b/i);
  return sort(rows, (c) => {
    const p = { name: (name >= 0 ? c[name] ?? '' : `${c[first] ?? ''} ${c[last] ?? ''}`).replace(/\s+/g, ' ').trim().slice(0, 200), email: c[email] ?? '', phone: (c[phone] ?? '').slice(0, 40) }, why = !p.email ? 'No email address' : !isEmail(p.email) ? 'The email address is not right' : !p.name ? 'No name' : undefined;
    return { value: why ? undefined : p, show: [p.name, p.email], why };
  }, (p) => p.email, 'email');
}

export function readItems(file: string): Found<NewItem> {
  const { rows, col, head } = table(file, (r) => r.some((c) => priceOf(c) !== null), /\b(price|rate|cost|amount|item|product|service|name|details?|description)\b/i);
  const start = rows[0]!.cells, money = /price|rate|cost|amount/i, more = /detail|desc|sku|code|note/i;
  const price = head ? col(money) : start.findLastIndex((c) => priceOf(c) !== null);
  if (price < 0) throw new Error('No price was found in this file. It needs a column with the item and one with the price.');
  let name = head ? col(/item|product|service|name|title/i, new RegExp(`${money.source}|${more.source}`, 'i')) : start.findIndex((c, i) => i !== price && priceOf(c) === null); if (name < 0) name = price ? 0 : 1;
  const details = (head ?? start).flatMap((h, i) => (i !== name && i !== price && (!head || more.test(h)) ? [i] : []));
  return sort(rows, (c) => {
    const n = (c[name] ?? '').replace(/\s+/g, ' ').slice(0, 200), p = priceOf(c[price] ?? ''), d = details.flatMap((i) => (c[i] ?? '').split('\n')).map((x) => x.trim().slice(0, 200)).filter(Boolean);
    const why = !n ? 'No name' : !c[price] ? 'No price' : p === null || p > 1e13 ? 'The price is not right' : d.length > 5 ? 'More than 5 lines of details' : undefined;
    return { value: why ? undefined : { name: n, price: p!, details: d }, show: [n, c[price] ?? ''], why };
  }, (t) => t.name, 'name');
}
