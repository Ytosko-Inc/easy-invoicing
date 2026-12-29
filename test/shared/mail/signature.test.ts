import { expect, test } from 'vitest';
import { clean } from '../../../shared/mail/clean';
import { signatureHtml, signatureText } from '../../../shared/mail/signature';
import type { Signature } from '../../../shared/types';

const icon = (name: string, on = true) => ({ name, url: `https://example.com/${name}`, picture: `https://example.com/${name}.png`, on });
const full: Signature = { name: 'Test Owner', line: 'EXAMPLE · GOOD WORK', email: 'owner@example.com', picture: 'https://example.com/tile.png', phones: [{ label: 'Work', number: '+1 (000) 000-0000', note: 'calls only' }, { label: 'x', number: '', note: '' }], booking: { text: 'Book a call', url: 'https://example.com/meet' }, website: { text: 'www.example.com', url: 'https://example.com' }, icons: ['A', 'B', 'C', 'D', 'E'].map((n) => icon(n)) };
const none: Signature = { name: '', line: '', email: '', picture: '', phones: [], booking: { text: '', url: '' }, website: { text: '', url: '' }, icons: [] };

test('a full signature', () => expect(signatureHtml(full)).toMatchInlineSnapshot(`
  "<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
  <tr>
  <td valign="top" style="padding:0 18px 0 0;vertical-align:top">
  <a href="https://example.com"><img src="https://example.com/tile.png" width="88" height="88" alt="Ytosko" style="display:block;border:0;width:88px;height:88px"></a>
  </td>
  <td rowspan="2" valign="top" style="vertical-align:top">
  <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td style="padding:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:22px;font-weight:bold;color:#0F172A;border-bottom:3px solid #0284C7;white-space:nowrap">Test Owner</td></tr></table>
  <div style="padding:6px 0 10px;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:14px;font-weight:bold;letter-spacing:2px;color:#64748B;white-space:nowrap">EXAMPLE &nbsp;&middot;&nbsp; GOOD WORK</div>
  <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
  <tr><td style="padding:2px 12px 2px 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:15px;font-weight:bold;letter-spacing:1.5px;color:#64748B;white-space:nowrap;vertical-align:baseline">EMAIL</td><td style="padding:2px 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:15px;color:#0F172A;white-space:nowrap;vertical-align:baseline"><a href="mailto:owner@example.com" style="color:#0F172A;text-decoration:none;">owner@example.com</a></td></tr>
  <tr><td style="padding:2px 12px 2px 0;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:15px;font-weight:bold;letter-spacing:1.5px;color:#64748B;white-space:nowrap;vertical-align:baseline">WORK</td><td style="padding:2px 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:15px;color:#0F172A;white-space:nowrap;vertical-align:baseline"><a href="tel:+10000000000" style="color:#0F172A;text-decoration:none;">+1 (000) 000-0000</a><span style="font-size:11px;color:#64748B"> &middot; calls only</span></td></tr>
  </table>
  <div style="padding:12px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;white-space:nowrap"><a href="https://example.com/meet" style="color:#0284C7;text-decoration:none;font-weight:bold;">Book a call &rarr;</a><span style="color:#CBD5E1">&nbsp; | &nbsp;</span><a href="https://example.com" style="color:#0284C7;text-decoration:none;font-weight:bold;">www.example.com</a></div>
  </td>
  </tr>
  <tr><td valign="bottom" style="padding:10px 18px 0 0;vertical-align:bottom">
  <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td style="padding:0px 4px 0 0"><a href="https://example.com/A"><img src="https://example.com/A.png" width="19" height="19" alt="A" title="A" style="display:block;border:0;width:19px;height:19px"></a></td><td style="padding:0px 4px 0 0"><a href="https://example.com/B"><img src="https://example.com/B.png" width="19" height="19" alt="B" title="B" style="display:block;border:0;width:19px;height:19px"></a></td><td style="padding:0px 4px 0 0"><a href="https://example.com/C"><img src="https://example.com/C.png" width="19" height="19" alt="C" title="C" style="display:block;border:0;width:19px;height:19px"></a></td><td style="padding:0px 0px 0 0"><a href="https://example.com/D"><img src="https://example.com/D.png" width="19" height="19" alt="D" title="D" style="display:block;border:0;width:19px;height:19px"></a></td></tr><tr><td style="padding:4px 4px 0 0"><a href="https://example.com/E"><img src="https://example.com/E.png" width="19" height="19" alt="E" title="E" style="display:block;border:0;width:19px;height:19px"></a></td></tr></table>
  </td></tr>
  </table>
  "
`));
test('empty parts disappear without leaving gaps', () => {
  const only = (x: Partial<Signature>) => signatureHtml({ ...none, ...x });
  expect(signatureHtml(none)).toBe(''); expect(signatureText(none)).toBe('');
  const name = only({ name: 'A' }); expect(name).toContain('>A</td>'); expect(name).not.toMatch(/<img|rowspan|<div|<a /); expect(name.match(/<table/g)).toHaveLength(2);
  expect(only({ name: 'A', picture: 'https://example.com/a.png' })).not.toMatch(/rowspan|<a /);
  const icons = only({ name: 'A', icons: [icon('X'), icon('Y', false), { ...icon('Z'), url: 'javascript:alert(1)' }] }); expect(icons.match(/<img/g)).toHaveLength(1); expect(icons).not.toContain('rowspan');
  expect(only({ name: 'A', website: { text: '', url: 'https://example.com' } })).toContain('>https://example.com</a>');
  for (const x of [name, icons, signatureHtml(full), only({ email: 'a@example.com' })]) expect((x.match(/<(table|tr|td|div|a|span)\b/g) ?? []).length).toBe((x.match(/<\/(table|tr|td|div|a|span)>/g) ?? []).length);
});
test('nothing typed can become HTML, and uploaded pictures get a full address', () => {
  const x = signatureHtml({ ...full, name: '<script>a</script>', picture: '/files/a.png', booking: { text: '"><b>', url: 'javascript:alert(1)' }, website: { text: 'x', url: 'https://example.com/"onclick="x' } }, 'https://app.example.com');
  expect(x).toContain('&lt;script&gt;'); expect(x).not.toMatch(/<script|javascript:|"onclick/); expect(x).toContain('src="https://app.example.com/files/a.png"');
  expect(clean(x).match(/<img/g)).toHaveLength(6);
});
test('as plain text', () => expect(signatureText(full)).toBe('Test Owner\nEXAMPLE · GOOD WORK\nowner@example.com\nWork: +1 (000) 000-0000 (calls only)\nBook a call: https://example.com/meet\nhttps://example.com'));
