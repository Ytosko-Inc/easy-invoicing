import { brand } from '../../brand';
import type { Signature } from '../types';
import { esc, safeLink, safePicture } from './clean';

const F = 'font-family:Arial,Helvetica,sans-serif;', T = '<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">';
const strong = 'style="color:#0284C7;text-decoration:none;font-weight:bold;"', ink = 'style="color:#0F172A;text-decoration:none;"';
const row = (label: string, html: string) => `<tr><td style="padding:2px 12px 2px 0;${F}font-size:10px;line-height:15px;font-weight:bold;letter-spacing:1.5px;color:#64748B;white-space:nowrap;vertical-align:baseline">${esc(label)}</td><td style="padding:2px 0;${F}font-size:13px;line-height:15px;color:#0F172A;white-space:nowrap;vertical-align:baseline">${html}</td></tr>`;
const linked = (url: string | null, inside: string) => (url ? `<a href="${esc(url)}">${inside}</a>` : inside);
const phones = (g: Signature) => g.phones.filter((p) => p.number.trim());

/**
 * The owner's signature. With every part filled in, the result is byte for byte the owner's own signature file, so don't tidy it up.
 * Parts that are empty are left out. `appUrl` makes the address of an uploaded picture complete.
 */
export function signatureHtml(g: Signature, appUrl = ''): string {
  const image = (x: string) => (/^\/[\w./-]+$/.test(x) ? appUrl + x : safePicture(x));
  const picture = image(g.picture), site = safeLink(g.website.url), booking = safeLink(g.booking.url), icons = g.icons.flatMap((i) => { const src = image(i.picture), url = safeLink(i.url); return i.on && src && url ? [{ name: i.name, src, url }] : []; });
  const rows: (typeof icons)[] = []; for (let i = 0; i < icons.length; i += 4) rows.push(icons.slice(i, i + 4));
  const iconTable = rows.length ? `${T}${rows.map((r, i) => `<tr>${r.map((x, k) => `<td style="padding:${i ? 4 : 0}px ${k === 3 ? 0 : 4}px 0 0"><a href="${esc(x.url)}"><img src="${esc(x.src)}" width="19" height="19" alt="${esc(x.name)}" title="${esc(x.name)}" style="display:block;border:0;width:19px;height:19px"></a></td>`).join('')}</tr>`).join('')}</table>` : '';
  const pictureHtml = picture ? linked(site, `<img src="${esc(picture)}" width="88" height="88" alt="${esc(brand.name)}" style="display:block;border:0;width:88px;height:88px">`) : '';
  const contacts = [g.email && row('EMAIL', `<a href="mailto:${esc(g.email)}" ${ink}>${esc(g.email)}</a>`), ...phones(g).map((p) => row(p.label.toUpperCase(), `<a href="tel:${p.number.replace(/[^\d+]/g, '')}" ${ink}>${esc(p.number)}</a>${p.note ? `<span style="font-size:11px;color:#64748B"> &middot; ${esc(p.note)}</span>` : ''}`))].filter(Boolean);
  const links = [booking && `<a href="${esc(booking)}" ${strong}>${esc(g.booking.text || booking)} &rarr;</a>`, site && `<a href="${esc(site)}" ${strong}>${esc(g.website.text || site)}</a>`].filter(Boolean);
  const words = [
    g.name && `${T}<tr><td style="padding:0 0 4px;${F}font-size:18px;line-height:22px;font-weight:bold;color:#0F172A;border-bottom:3px solid #0284C7;white-space:nowrap">${esc(g.name)}</td></tr></table>`,
    g.line && `<div style="padding:6px 0 10px;${F}font-size:10px;line-height:14px;font-weight:bold;letter-spacing:2px;color:#64748B;white-space:nowrap">${esc(g.line).replace(/ · /g, ' &nbsp;&middot;&nbsp; ')}</div>`,
    contacts.length && `${T}\n${contacts.join('\n')}\n</table>`,
    links.length && `<div style="padding:12px 0 0;${F}font-size:13px;line-height:16px;font-weight:bold;white-space:nowrap">${links.join('<span style="color:#CBD5E1">&nbsp; | &nbsp;</span>')}</div>`,
  ].filter(Boolean).join('\n'), left = pictureHtml || iconTable, both = pictureHtml && iconTable;
  if (!words && !left) return '';
  return `${T}
<tr>
${left ? `<td valign="top" style="padding:0 18px 0 0;vertical-align:top">\n${left}\n</td>\n` : ''}<td ${both ? 'rowspan="2" ' : ''}valign="top" style="vertical-align:top">
${words}
</td>
</tr>
${both ? `<tr><td valign="bottom" style="padding:10px 18px 0 0;vertical-align:bottom">\n${iconTable}\n</td></tr>\n` : ''}</table>
`;
}
export function signatureText(g: Signature): string {
  const booking = safeLink(g.booking.url), site = safeLink(g.website.url);
  return [g.name, g.line, g.email, ...phones(g).map((p) => `${p.label ? `${p.label}: ` : ''}${p.number}${p.note ? ` (${p.note})` : ''}`), booking && `${g.booking.text ? `${g.booking.text}: ` : ''}${booking}`, site].filter(Boolean).join('\n');
}
