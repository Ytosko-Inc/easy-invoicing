/**
 * Makes any HTML safe to put into an email or on a page. It reads the text itself (no DOM, so it also runs in the Worker), keeps only
 * what is on the lists below and writes everything new, so the result is always balanced and never closes the box it is put in.
 */
const set = (s: string) => new Set(s.split(' '));
const tags = set('a b strong i em u s p div span br hr ul ol li h1 h2 h3 h4 blockquote table thead tbody tr td th img center font small');
const empty = set('br hr img'), endsP = set('p div ul ol li h1 h2 h3 h4 blockquote table center hr'), parts = set('table thead tbody tr'), heads = set('h1 h2 h3 h4');
/** Thrown away together with everything inside. */
const withContent = set('script style title textarea xmp iframe noembed noframes noscript template object svg math plaintext');

const names: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', rarr: '→', larr: '←', times: '×', euro: '€', pound: '£', yen: '¥', cent: '¢', deg: '°', shy: '\u00ad', colon: ':', Tab: '\t', NewLine: '\n', lpar: '(', rpar: ')' };
const control = /[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;
const char = (n: number) => (n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '').replace(control, '');
const entity = /&(?:#(\d+);?|#x([\da-f]+);?|([a-z][a-z\d]*);)/gi;
const known = (all: string, dec?: string, hex?: string, name?: string) => (dec ? char(parseInt(dec, 10)) : hex ? char(parseInt(hex, 16)) : names[name!] ?? all);
export const decode = (s: string) => s.replace(entity, known);
/** Makes plain text safe inside HTML and inside attributes. */
export const esc = (s: string) => s.replace(/[&<>"\u00a0]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? '&nbsp;');
/** Text that is already HTML: known entities are written the same way every time, unknown ones stay as they are. */
const text = (s: string) => s.replace(/&(?:#(\d+);?|#x([\da-f]+);?|([a-z][a-z\d]*);)|[&<>\u00a0]/gi, (all, d, h, n) => { if (n && !Object.hasOwn(names, n)) return all; return esc(all[1] ? known(all, d, h, n) : all).replace('&quot;', '"'); });

const url = (s: string) => s.replace(/[\s"<>`\\]/g, encodeURIComponent);
/** A link that may be used in an email, or null. http becomes https. */
export function safeLink(x: string): string | null {
  const u = x.trim().replace(/^http:/i, 'https:');
  if (/^\{\{\s*link\s*\}\}$/.test(u)) return '{{link}}';
  return /^(https:\/\/[^\s/?#\\]|mailto:[^\s]|tel:[+\d])/i.test(u) && !/[\t\r\n]/.test(u) ? url(u) : null;
}
export function safePicture(x: string): string | null {
  const u = x.trim().replace(/^http:/i, 'https:');
  return /^https:\/\/[^\s/?#\\]/i.test(u) || /^data:image\/(png|jpeg|gif|webp);base64,[a-z\d+/]+=*$/i.test(u) ? url(u) : null;
}
const property = /^(color|background(-color)?|font(-(family|size|style|weight))?|text-(align|decoration|transform|indent)|line-height|letter-spacing|white-space|vertical-align|(max-|min-)?(width|height)|(margin|padding)(-(top|right|bottom|left))?|border(-(top|right|bottom|left|color|style|width|radius|collapse|spacing))*|display|list-style(-type)?|word-break|overflow-wrap)$/;
function safeStyle(x: string): string {
  if (/[\\<>{}@]|\/\*/.test(x)) return '';
  return x.split(';').flatMap((d) => {
    const i = d.indexOf(':'), k = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim(), bare = v.replace(/\brgba?\([\d\s.,%]*\)/gi, '').replace(/'[^'"()]*'|"[^'"()]*"/g, '');
    return i > 0 && property.test(k) && /^[\w\s#%.,!+-]*$/.test(bare) && v ? [`${k}:${v}`] : [];
  }).join(';');
}
const number = (max: string) => (v: string) => (new RegExp(`^\\d{1,4}(\\.\\d+)?${max}$`).test(v) ? v : null), whole = number(''), size = number('%?'), word = (v: string) => (/^[a-z]+$/i.test(v) ? v : null), color = (v: string) => (/^(#[\da-f]{3,8}|[a-z]+)$/i.test(v) ? v : null);
const attributes: Record<string, (v: string) => string | null> = {
  href: safeLink, src: safePicture, alt: (v) => v, title: (v) => v, width: size, height: size, align: word, valign: word, bgcolor: color, color, border: whole, cellpadding: whole, cellspacing: whole, colspan: whole, rowspan: whole,
  size: (v) => (/^[+-]?\d$/.test(v) ? v : null), face: (v) => (/^[\w ,'-]+$/.test(v) ? v : null), style: (v) => safeStyle(v) || null,
};
const only: Record<string, string> = { href: 'a', src: 'img', alt: 'img', size: 'font', face: 'font' };

/** `allowed` can be a shorter list of tags. */
export function clean(html: string, allowed: Set<string> = tags): string {
  const s = html.replace(/\r\n?/g, '\n').replace(control, ''), out: string[] = [], open: string[] = [];
  const top = () => open[open.length - 1] ?? '', closeTo = (i: number) => { while (open.length > i) out.push(`</${open.pop()}>`); };
  /** Finds an open tag without leaving the table cell (or, for parts of a table, the table) we are in. */
  const find = (names: Set<string>, wall: RegExp) => { for (let i = open.length - 1; i >= 0; i--) { if (names.has(open[i]!)) return i; if (wall.test(open[i]!)) return -1; } return -1; };
  const cell = /^(td|th|table)$/, table = /^table$/, list = /^(ul|ol|td|th|table)$/, end = (n: string, wall = cell) => { const i = find(set(n), wall); if (i >= 0) closeTo(i); };
  /** Words can't stand between the cells of a table, so they get their own cell. */
  const inCell = () => { if (parts.has(top())) { if (top() !== 'tr') { open.push('tr'); out.push('<tr>'); } open.push('td'); out.push('<td>'); } };
  const words = (from: number, to: number) => { if (to > from) { const t = s.slice(from, to); if (/[^ \n\t]/.test(t)) inCell(); out.push(text(t)); } };

  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) { words(i, s.length); break; }
    words(i, lt); i = lt;
    const next = s[i + 1] ?? '', closing = next === '/';
    if (next === '!' && s.startsWith('--', i + 2)) { const e = /--!?>/g; e.lastIndex = i + 2; if (!e.exec(s)) break; i = e.lastIndex; continue; }
    if (!/[a-z]/i.test(closing ? s[i + 2] ?? '' : next)) {
      if (!closing && next !== '!' && next !== '?') { inCell(); out.push('&lt;'); i++; continue; }
      i = s.indexOf('>', i) + 1; if (!i) break; continue;
    }
    const nameAt = /[^\s/>]+/y; nameAt.lastIndex = i + (closing ? 2 : 1);
    const name = nameAt.exec(s)![0].toLowerCase(); i = nameAt.lastIndex;

    if (closing) {
      i = s.indexOf('>', i) + 1; if (!i) break;
      if (tags.has(name) && !empty.has(name)) end(name, /^(td|th|thead|tbody|tr)$/.test(name) ? table : name === 'table' ? /^$/ : cell);
      continue;
    }
    // Attributes. The first of two with the same name counts, as in browsers.
    const found = new Map<string, string>(); let done = false;
    while (i < s.length) {
      while (/[\s/]/.test(s[i] ?? '')) i++;
      if (s[i] === '>') { done = true; i++; break; }
      const key = /=?[^\s/>=]*/y; key.lastIndex = i; const k = key.exec(s)![0].toLowerCase(); i = key.lastIndex;
      while (/\s/.test(s[i] ?? '')) i++;
      let v = '';
      if (s[i] === '=') {
        i++; while (/\s/.test(s[i] ?? '')) i++;
        const q = s[i];
        if (q === '"' || q === "'") { const e = s.indexOf(q, i + 1); if (e < 0) { i = s.length; break; } v = s.slice(i + 1, e); i = e + 1; }
        else if (q !== '>') { const bare = /[^\s>]*/y; bare.lastIndex = i; v = bare.exec(s)![0]; i = bare.lastIndex; }
      }
      if (Object.hasOwn(attributes, k) && !found.has(k) && (!only[k] || only[k] === name)) found.set(k, v);
    }
    if (!done) break;

    if (withContent.has(name)) {
      if ((name === 'svg' || name === 'math') && s[i - 2] === '/') continue;
      const e = new RegExp(`</${name}(?=[\\s/>])[^>]*>`, 'gi'); e.lastIndex = i; if (name === 'plaintext' || !e.exec(s)) break;
      i = e.lastIndex; continue;
    }
    if (!tags.has(name) || !allowed.has(name) || open.length > 96) continue;
    const isPart = /^(thead|tbody|tr|td|th)$/.test(name);
    if (isPart) {
      const t = find(set('table'), /^$/); if (t < 0) continue;
      if (name === 'td' || name === 'th') { const r = find(set('tr'), table); if (r >= 0) closeTo(r + 1); else { open.push('tr'); out.push('<tr>'); } }
      else { const b = name === 'tr' ? find(set('thead tbody'), table) : -1; closeTo(b >= 0 ? b + 1 : t + 1); }
    } else {
      inCell();
      if (name === 'li') end('li', list);
      if (endsP.has(name)) end('p');
      if (heads.has(name) && heads.has(top())) closeTo(open.length - 1);
      if (name === 'a') { end('a'); if (open.includes('a')) continue; }
    }
    let a = '';
    for (const [k, v] of found) { const x = attributes[k]!(k === 'alt' || k === 'title' ? decode(v) : decode(v).replace(control, '')); if (x !== null) a += ` ${k}="${esc(x)}"`; }
    if ((name === 'a' && !a.includes(' href=')) || (name === 'img' && !a.includes(' src='))) continue;
    out.push(`<${name}${a}>`); if (!empty.has(name)) open.push(name);
  }
  closeTo(0);
  return out.join('');
}

const block = 'p|div|table|thead|tbody|tr|td|th|ul|ol|li|h[1-4]|blockquote|hr|center';
/** Removes the empty space between blocks, so the same message always has the same text. */
export const tidy = (html: string) => html.replace(/\s+/g, ' ').replace(new RegExp(` ?(</?(?:${block})(?: [^>]*)?>) ?`, 'g'), '$1').trim();
/** One line for each block, for the HTML view. */
export const pretty = (html: string) => tidy(html).replace(/(<\/(?:p|div|tr|table|ul|ol|li|h[1-4])>|<(?:ul|ol|table|tr)(?: [^>]*)?>)(?=.)/g, '$1\n');

/** The words of cleaned HTML, with lists and links, for the plain copy of an email. */
export function plain(html: string): string {
  const out: string[] = [], lists: number[] = []; let link = '', from = 0;
  for (const [, close, tag, attrs, words] of html.matchAll(/<(\/?)([a-z][a-z\d]*)([^>]*)>|([^<]+)/g)) {
    if (words) { out.push(decode(words).replace(/\s+/g, ' ')); continue; }
    if (tag === 'br') out.push('\n');
    else if (tag === 'li') { if (!close) { const n = lists.length - 1; out.push('\n', lists[n] ? `${lists[n]!++}. ` : '- '); } }
    else if (tag === 'a') { if (!close) { link = decode(/ href="([^"]*)"/.exec(attrs!)?.[1] ?? ''); from = out.length; } else { const t = out.slice(from).join('').trim(), u = link.replace(/^(mailto|tel):/i, ''); if (u && t !== u) out.push(` (${u})`); } }
    else if (tag === 'img') out.push(decode(/ alt="([^"]*)"/.exec(attrs!)?.[1] ?? ''));
    else if (tag === 'ul' || tag === 'ol') { if (close) lists.pop(); else lists.push(tag === 'ol' ? 1 : 0); out.push(lists.length - (close ? 0 : 1) ? '' : '\n\n'); }
    else if (/^(p|h[1-4]|blockquote|table|hr)$/.test(tag!)) out.push('\n\n');
    else if (/^(div|tr|center)$/.test(tag!)) out.push('\n');
    else if (/^t[dh]$/.test(tag!)) out.push(' ');
  }
  return out.join('').replace(/\u200b/g, '').replace(/ {2,}/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
