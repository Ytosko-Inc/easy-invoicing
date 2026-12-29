import { brand } from '../../brand';
import { isRounded, lineTotal, money, totals } from '../money';
import { statusName } from '../status';
import type { Mail, MailKind, PaperData, Signature } from '../types';
import { clean, esc, plain } from './clean';
import { signatureHtml, signatureText } from './signature';
import { fill, type Values } from './values';

/** `paper` as the client may see it (`forClient`), `values` from `mailValues`, `appUrl` such as https://app.example.com. */
export type MailData = { mail: Mail; kind: MailKind; paper: PaperData; values: Values; signature: Signature; appUrl: string };

const { ink } = brand.colors, F = 'font-family:Arial,Helvetica,sans-serif;', T = 'role="presentation" cellpadding="0" cellspacing="0" border="0"', soft = '#475569';
const colors = { unpaid: '#E00000', overdue: '#8B0000', part: '#B45309', paid: '#047857', cancelled: '#660000' };

/** Everything both copies (HTML and plain text) say around the message. */
function facts({ kind, paper: p, values: v }: MailData) {
  const t = totals(p), left = Math.max(0, t.total - p.received), paid = kind === 'pre' || kind === 'paid', cancelled = kind === 'cancelled';
  const status: keyof typeof colors = paid ? 'paid' : cancelled ? 'cancelled' : kind === 'part' ? 'part' : p.status === 'overdue' || p.status === 'part' ? p.status : 'unpaid', open = !paid && !cancelled, some = open && p.received > 0;
  const side = paid ? v.paid_date ?? '' : cancelled ? 'Nothing to pay' : kind === 'part' ? `${money(left, p.currency)} left` : v.due_date ? `${status === 'overdue' ? 'Was due' : 'Due'} ${v.due_date}` : '';
  const named = p.lines.filter((l) => l.name.trim()), rows: { name: string; qty?: number; amount?: number }[] = named.slice(0, named.length === 6 ? 6 : 5).map((l) => ({ name: l.name, qty: l.qty, amount: lineTotal(l) }));
  if (named.length > 6) rows.push({ name: `and ${named.length - 5} more, all in the PDF` });
  if (isRounded(p)) rows.push({ name: 'The total counts each amount rounded up' });
  if (t.discount) rows.push({ name: `Discount${p.discount?.kind === 'percent' ? ` ${p.discount.value}%` : ''}`, amount: -t.discount });
  if (p.tax) rows.push({ name: `${p.tax.name} ${p.tax.percent}%`, amount: t.tax });
  if (some) rows.push({ name: 'Received', amount: -p.received });
  return {
    status, side, rows, cancelled, percent: paid ? 100 : some ? Math.max(3, Math.min(97, Math.round((p.received / t.total) * 100) || 3)) : 3, label: some ? 'Left to pay' : paid ? 'Paid' : 'Total', amount: money(some ? left : t.total, p.currency),
    button: paid ? 'View paid invoice' : 'View invoice',
    first: paid ? `${v.amount} received${v.paid_date ? ` on ${v.paid_date}` : ''}. The paid invoice is attached.` : cancelled ? `Invoice ${p.number} is cancelled. There is nothing to pay.` : `${money(left, p.currency)} ${kind === 'part' ? 'left to pay' : status === 'overdue' ? 'was due' : 'is due'}${v.due_date ? `${kind === 'part' ? ', due' : ''} on ${v.due_date}` : ''}. Invoice ${p.number}.`,
  };
}
export const mailSubject = (mail: Pick<Mail, 'subject'>, values: Values) => fill(mail.subject, values).replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim();

/* Outlook and Gmail have their own ideas about spacing, so every block says its own. What the owner wrote in a style comes after and wins. */
const spacing: Record<string, string> = { p: 'margin:0 0 14px', ul: 'margin:0 0 14px;padding-left:24px', ol: 'margin:0 0 14px;padding-left:24px', li: 'margin:0 0 4px', blockquote: 'margin:0 0 14px;padding-left:14px;border-left:3px solid #CBD5E1', a: 'color:#0369A1', img: 'max-width:100%;border:0', h1: 'margin:0 0 12px;font-size:22px;line-height:28px', h2: 'margin:0 0 12px;font-size:19px;line-height:25px', h3: 'margin:0 0 10px;font-size:17px;line-height:23px', h4: 'margin:0 0 10px;font-size:15px;line-height:21px' };
const spaced = (html: string) => html.replace(/<(p|ul|ol|li|blockquote|a|img|h[1-4])((?: [^>]*)?)>/g, (_, t: string, a: string) => (a.includes(' style="') ? `<${t}${a.replace(' style="', ` style="${spacing[t]};`)}>` : `<${t}${a} style="${spacing[t]}">`));

/** The whole email. Tables and inline styles, because Outlook for Windows draws with Word and some Gmail accounts drop the <style> part. */
export function mailHtml(x: MailData): string {
  const { mail, paper: p, values: v, appUrl } = x, f = facts(x), color = colors[f.status], message = spaced(clean(mail.body)), logo = esc(appUrl + brand.logoPng), signature = mail.show.signature ? signatureHtml({ ...x.signature, name: x.signature.name || v.my_name || '' }, appUrl) : '';
  const cell = `${F}font-size:14px;line-height:20px;padding:9px 0;border-bottom:1px solid #DDE5ED`;
  const frame = !mail.show.frame ? '' : `<tr><td class="pad" style="padding:26px 28px 0">
<table ${T} width="100%"><tr><td><img class="logo" src="${logo}" height="28" alt="${esc(brand.name)}" style="display:block;height:28px;border:0;background:#FFFFFF linear-gradient(#FFFFFF,#FFFFFF);${F}font-size:18px;font-weight:bold;color:${ink}"></td><td align="right" style="${F}font-size:13px;line-height:18px;color:${soft}">${esc(p.number)}</td></tr></table>
<table ${T} width="100%" style="margin-top:20px;border-collapse:collapse"><tr><td width="${f.percent}%" bgcolor="${color}" style="height:4px;line-height:4px;font-size:0;mso-line-height-rule:exactly;background:${color}">&nbsp;</td>${f.percent < 100 ? '<td bgcolor="#E2E8F0" style="height:4px;line-height:4px;font-size:0;mso-line-height-rule:exactly;background:#E2E8F0">&nbsp;</td>' : ''}</tr></table>
<table ${T} width="100%"><tr><td style="${F}font-size:13px;line-height:18px;font-weight:bold;color:${color};padding-top:8px">${statusName[f.status]}</td><td align="right" style="${F}font-size:13px;line-height:18px;color:${soft};padding-top:8px">${esc(f.side)}</td></tr></table>
</td></tr>`;
  const items = !mail.show.items ? '' : `<tr><td class="pad" style="padding:8px 28px 0">
<table ${T} class="items" width="100%" bgcolor="#F1F6FA" style="background:#F1F6FA;border-radius:10px"><tr><td style="padding:12px 20px 18px"><table ${T} width="100%">${f.rows.map((r) => (r.amount === undefined ? `<tr><td colspan="2" style="${cell};color:${soft}">${esc(r.name)}</td></tr>`
    : `<tr><td style="${cell};color:${ink};word-break:break-word">${esc(r.name)}${r.qty !== undefined && r.qty !== 1 ? ` <span style="color:${soft}">x ${r.qty}</span>` : ''}</td><td align="right" valign="top" style="${cell};padding-left:16px;color:${ink};white-space:nowrap">${money(r.amount, p.currency)}</td></tr>`)).join('')}</table>
<table ${T} width="100%"><tr><td style="${F}font-size:15px;line-height:26px;font-weight:bold;color:${ink};padding-top:14px">${f.label}</td><td align="right" style="${F}font-size:22px;line-height:26px;font-weight:bold;color:${f.cancelled ? `${soft};text-decoration:line-through` : ink};padding:14px 0 0 16px;white-space:nowrap">${f.amount}</td></tr></table></td></tr></table>
</td></tr>`;
  const button = !mail.show.frame ? '' : `<tr><td class="pad" style="padding:20px 28px 26px"><table ${T}><tr><td bgcolor="${ink}" style="background:${ink};border-radius:8px;mso-padding-alt:12px 22px"><a href="${esc(p.link)}" style="display:inline-block;padding:12px 22px;${F}font-size:15px;line-height:20px;font-weight:bold;color:#FFFFFF;text-decoration:none">${f.button}</a></td></tr></table></td></tr>`;

  return `<!DOCTYPE html>
<html lang="${/[\u0980-\u09ff]/.test(mail.body) ? 'bn' : 'en'}" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${esc(mailSubject(mail, v))}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
:root{color-scheme:light only}
body{margin:0;padding:0;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
@media (max-width:440px){
.edge{padding:0!important}
.pad{padding-left:18px!important;padding-right:18px!important}
.sig>table,.sig>table>tbody,.sig>table>tbody>tr,.sig>table>tbody>tr>td{display:block!important}
.sig>table>tbody>tr>td{padding:0 0 14px!important}
.sig td,.sig div{white-space:normal!important}
}
</style>
</head>
<body bgcolor="#EAF0F5" style="margin:0;padding:0;background:#EAF0F5">
<div class="first" style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;color:#EAF0F5;mso-hide:all">${esc(f.first)}${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>
<table ${T} width="100%" bgcolor="#EAF0F5" style="background:#EAF0F5"><tr><td class="edge" align="center" style="padding:32px 0">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table ${T} class="card" align="center" width="100%" bgcolor="#FFFFFF" style="width:100%;max-width:600px;margin:0 auto;background:#FFFFFF;text-align:left">
${frame}
<tr><td class="pad words" style="padding:${mail.show.frame ? 22 : 28}px 28px 0;${F}font-size:15px;line-height:23px;color:${ink};word-break:break-word">${fill(message, v, true)}</td></tr>
${items}
${button}
<tr><td class="pad" style="padding:22px 28px 28px${mail.show.frame ? ';border-top:1px solid #E2E8F0' : ''}">${signature ? `<div class="sig">${signature}</div>` : `<span style="${F}font-size:15px;line-height:20px;font-weight:bold;color:${ink}">${esc(v.my_name ?? '')}</span>`}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}

/** The same email without any design, sent beside the HTML. */
export function mailText(x: MailData): string {
  const { mail, paper: p, values: v } = x, f = facts(x);
  return [
    mail.show.frame && `${brand.name}, invoice ${p.number}\n${statusName[f.status]}${f.side && ` - ${f.side}`}`,
    plain(fill(clean(mail.body), v, true)),
    mail.show.items && [...f.rows.map((r) => (r.amount === undefined ? r.name : `${r.name}${r.qty !== undefined && r.qty !== 1 ? ` x ${r.qty}` : ''}: ${money(r.amount, p.currency)}`)), `${f.label}: ${f.amount}`].join('\n'),
    mail.show.frame && `${f.button}: ${p.link}`,
    (mail.show.signature && signatureText({ ...x.signature, name: x.signature.name || v.my_name || '' })) || v.my_name,
  ].filter(Boolean).join('\n\n');
}
