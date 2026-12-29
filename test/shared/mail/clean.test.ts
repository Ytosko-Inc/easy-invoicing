// @ts-ignore jsdom has no types here
import { JSDOM } from 'jsdom';
import { expect, test } from 'vitest';
import { clean, plain, pretty, tidy } from '../../../shared/mail/clean';

test('keeps ordinary email HTML as it is', () => {
  for (const h of [
    '<p>Hi {{person}},<br>thank you.</p><ul><li><b>One</b></li><li><i>Two</i></li></ul>',
    '<p><a href="https://example.com/?a=1&amp;b=2">Site</a> <a href="mailto:a@example.com">Mail</a> <a href="tel:+100200300">Call</a> <a href="{{link}}">Invoice</a></p>',
    '<table cellpadding="4" width="100%"><tr><td align="right" style="color:#0F172A;padding:4px 8px">A</td></tr></table>',
    '<img src="https://example.com/a.png" alt="A &quot;b&quot;" width="20">', '<img src="data:image/png;base64,iVBORw0KGgo=" alt="">',
    '<p>ধন্যবাদ, &nbsp;আপনার ইনভয়েস 😀</p>', '',
  ]) expect(clean(h)).toBe(h);
});

test('scripts, frames, forms, svg and math never come through', () => {
  const none: [string, string][] = [
    ['<script>alert(1)</script>ok', 'ok'], ['<ScRiPt src=//x.test/a.js></sCrIpT >ok', 'ok'], ['<scr<script>ipt>alert(1)</script>ok', 'ipt&gt;alert(1)ok'], ['<script>alert(1)', ''],
    ['<scr\0ipt>alert(1)</script>ok', 'ok'], ['a<style>p{color:red}</style>b', 'ab'], ['<iframe srcdoc="<script>alert(1)</script>"></iframe>x', 'x'], ['<svg onload=alert(1)><a><text>x</text></a></svg>y', 'y'],
    ['<svg/onload=alert(1)>', ''], ['<math><mi xlink:href="javascript:alert(1)">x</mi></math>y', 'y'], ['<object data="x"><p>no</p></object>y', 'y'], ['<template><img src=x onerror=alert(1)></template>y', 'y'],
    ['<form action="https://x.test"><input name="a"><button>Go</button></form>', 'Go'], ['<base href="https://x.test"><link rel=stylesheet href=x><meta http-equiv=refresh content=0>y', 'y'],
    ['<textarea></textarea><img src=x onerror=alert(1)>', ''], ['<title><p title="</title><img src=x onerror=alert(1)>">', '"&gt;'], ['<noscript><p title="</noscript><img src=x onerror=alert(1)>">', '"&gt;'],
    ['<xmp><p></xmp>a', 'a'], ['<plaintext><p>x', ''], ['<custom-tag onclick=alert(1)>x</custom-tag>', 'x'],
  ];
  for (const [a, b] of none) expect(clean(a), a).toBe(b);
});

test('comments of every shape are gone', () => {
  for (const c of ['<!-- a -->', '<!-->', '<!--->', '<!--[if mso]><script>alert(1)</script><![endif]-->', '<![if !mso]>', '<![endif]>', '<!DOCTYPE html>', '<?xml version="1.0"?>', '</ x>', '<!-- <!-- -->']) expect(clean(`a${c}b`), c).toBe('ab');
  expect(clean('a<!-- never closed <b>b</b>')).toBe('a');
  expect(clean('a<!--><img src=x onerror=alert(1)>-->b')).toBe('a--&gt;b');
  expect(clean('a<!-- x --!><img src=x onerror=alert(1)>b')).toBe('ab');
});

test('only safe attributes stay', () => {
  expect(clean('<p onclick="alert(1)" id=x class="y" data-v="z" align=center>a</p>')).toBe('<p align="center">a</p>');
  expect(clean('<b/onmouseover=alert(1)>a</b>')).toBe('<b>a</b>');
  expect(clean('<p align="left" align="x" ALIGN=right>a</p>')).toBe('<p align="left">a</p>');
  expect(clean('<td width="1e9">x</td>')).toBe('x');
  expect(clean('<img src="https://example.com/a.png" width="40;x" height="50%">')).toBe('<img src="https://example.com/a.png" height="50%">');
  expect(clean('<font color="red" face="Arial, sans-serif" size="+2">x</font>')).toBe('<font color="red" face="Arial, sans-serif" size="+2">x</font>');
  expect(clean('<font color="expression(1)">x</font>')).toBe('<font>x</font>');
  expect(clean(`<img src="https://example.com/a.png" alt='"><script>alert(1)</script>'>`)).toBe('<img src="https://example.com/a.png" alt="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;">');
});

test('links: only https, mailto, tel and the invoice link', () => {
  for (const u of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', '\x01javascript:alert(1)', 'javascript&colon;alert(1)', '&#106;avascript:alert(1)', '&#0000106&#0000097vascript:alert(1)', '&#x6A&#x61;vascript:alert(1)',
    'java&Tab;script:alert(1)', 'java&NewLine;script:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x', 'file:///c:/x', 'ftp://x.test', '//x.test', '/settings', '#a', 'x', '', 'https:', 'https://', 'blob:https://x.test/1', '{{organization}}', 'https\u0000evil:x', '{{link}}javascript:'])
    expect(clean(`<a href="${u}">x</a>`), u).toBe('x');
  expect(clean('<a href=" https://example.com ">x</a>')).toBe('<a href="https://example.com">x</a>');
  expect(clean('<a href="http://example.com/a">x</a>')).toBe('<a href="https://example.com/a">x</a>');
  expect(clean('<a href="https://example.com/&quot;onclick=&quot;x">x</a>')).toBe('<a href="https://example.com/%22onclick=%22x">x</a>');
  expect(clean('<a href=https://example.com/{{number}}>x</a>')).toBe('<a href="https://example.com/{{number}}">x</a>');
  expect(clean('<p href="https://example.com">x</p>')).toBe('<p>x</p>');
});

test('pictures: only https and small safe data pictures', () => {
  for (const u of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,AAAA', 'data:image/png,<script>', 'x.png', '//x.test/a.png', 'cid:a', '']) expect(clean(`<img src="${u}" onerror="alert(1)">`), u).toBe('');
});

test('styles: a short list of safe properties and values', () => {
  const s = (x: string) => clean(`<p style="${x}">a</p>`), bare = '<p>a</p>';
  for (const x of ['background:url(https://x.test/a.png)', 'background:u\\72l(//x.test)', 'width:expression(alert(1))', 'behavior:url(x)', '-moz-binding:url(x)', 'position:fixed', 'color:/**/red', 'color:red/*', '@import x', 'color:red!important}p{color:blue', 'color:{{organization}}', 'font-family:&quot;a', 'background-image:image-set(x)', 'color:var(--x)', 'width:calc(1px + 2px', '--x:1', 'z-index:9', 'color:<b>', 'content:x']) expect(s(x), x).toBe(bare);
  expect(s('COLOR: Red ; position:fixed; margin : 0 auto')).toBe('<p style="color:Red;margin:0 auto">a</p>');
  expect(s("font-family:'Segoe UI',Arial;color:rgb(1, 2, 3)")).toBe(`<p style="font-family:'Segoe UI',Arial;color:rgb(1, 2, 3)">a</p>`);
  expect(s('font-family:&quot;Segoe UI&quot;')).toBe('<p style="font-family:&quot;Segoe UI&quot;">a</p>');
});

test('the output is always balanced and can not leave the box it is put in', () => {
  const pairs: [string, string][] = [
    ['<b><i>a</b>c</i>', '<b><i>a</i></b>c'], ['<p>a<p>b', '<p>a</p><p>b</p>'], ['</td></tr></table>x', 'x'], ['<td>a</td><tr>b', 'ab'], ['<ul><li>a<li>b</ul>c', '<ul><li>a</li><li>b</li></ul>c'], ['<p>a<ul><li>b</ul>', '<p>a</p><ul><li>b</li></ul>'],
    ['<table><tr><td>a<td>b<tr><td>c</table>d', '<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>d'], ['<table>x<td>y</table>', '<table><tr><td>x</td><td>y</td></tr></table>'],
    ['<table><tr><td><b>a</table>b</b>', '<table><tr><td><b>a</b></td></tr></table>b'], ['<table><tr><td></p></b></div>a</td></tr></table>', '<table><tr><td>a</td></tr></table>'],
    ['<a href="https://a.test">a<a href="https://b.test">b</a>c</a>', '<a href="https://a.test">a</a><a href="https://b.test">b</a>c'], ['<a href="https://a.test"><table><tr><td><a href="https://b.test">b</a></table></a>', '<a href="https://a.test"><table><tr><td>b</td></tr></table></a>'], ['<br/><hr/></br>', '<br><hr>'], ['<h1>a<h2>b', '<h1>a</h1><h2>b</h2>'],
    ['a < b & c > d &amp; &lt;i&gt; &bogus &copy;', 'a &lt; b &amp; c &gt; d &amp; &lt;i&gt; &amp;bogus ©'], ['1<2', '1&lt;2'], ['<', '&lt;'], ['<b', ''], ['<b title="', ''], ['<p title=">a</p>', ''], ["<p title='>a</p>b'>c", '<p title="&gt;a&lt;/p&gt;b">c</p>'],
  ];
  for (const [a, b] of pairs) expect(clean(a), a).toBe(b);
});

test('very long and very deep input stays quick', () => {
  const n = 60_000, t = performance.now();
  for (const x of ['<', '<b>', '</b>', '<b><i>', '<!--', '<a href="', '&', '&#', '<table>', '<td>', '<p title=', '<script>', '<script></script', '<div style="color:red', "'", '<table><tr><td>', '\0', '<svg/>', ' '])
    expect(clean(x.repeat(n)).length).toBeLessThan(n * 10);
  expect(clean('<b>'.repeat(n) + 'x' + '</i>'.repeat(n))).toMatch(/^(<b>){1,100}x(<\/b>)+$/);
  expect(performance.now() - t).toBeLessThan(6000);
});

/** Whatever goes in, a real HTML parser must read the result exactly as written, with nothing outside the lists. */
test('random attacks: a real parser agrees with every result', () => {
  const bits = ['<', '>', '"', "'", '=', '/', ' ', '\0', '\n', '&', ';', '&#106;', '&quot;', '<!--', '-->', '--!>', '<![CDATA[', ']]>', '<script>', '</script>', '<style>', '</style>', '<svg>', '</svg>', '<math>', '<mtext>', '<b>', '</b>', '<p>', '</p>', '<i ', '<a href="https://a.test">', '</a>', '<a href=', 'javascript:alert(1)',
    '<table>', '</table>', '<tr>', '</tr>', '<td>', '</td>', '<th>', '<tbody>', '</tbody>', '<thead>', '<ul>', '</ul>', '<li>', '</li>', '<img src=https://a.test/x', '<img src=x onerror=alert(1)>', ' onclick=x', ' style="', 'color:red', 'url(x)', '<h1>', '</h1>', '<h2>', '<font>', '</font>', '<center>', '<div>', '</div>', '<br>', '<hr>', '<blockquote>', '<textarea>', '</textarea>', '<title>', '<noscript>', '<select>', '<option>', '<form>', '<iframe>', '<small>', 'x', 'ও', '{{link}}', '<span>', '</span>', '`'];
  let seed = 42; const rnd = (k: number) => (seed = (seed * 16807) % 2147483647) % k;
  const doc = new JSDOM('').window.document, ok = /^(a|b|strong|i|em|u|s|p|div|span|br|hr|ul|ol|li|h[1-4]|blockquote|table|thead|tbody|tr|td|th|img|center|font|small)$/;
  for (let i = 0; i < 6000; i++) {
    const x = Array.from({ length: 2 + rnd(18) }, () => bits[rnd(bits.length)]).join(''), y = clean(x), box = doc.createElement('div');
    expect(clean(y), x).toBe(y);
    box.innerHTML = `<table><tbody><tr><td id="in">${y}</td><td id="next"></td></tr></tbody></table>`;
    expect(box.querySelector('#in')!.nextElementSibling?.id, x).toBe('next'); expect(box.childNodes.length, x).toBe(1);
    for (const e of box.querySelectorAll('#in *')) { expect(e.localName, x).toMatch(ok); for (const a of e.attributes) { expect(a.name, x).toMatch(/^(href|src|alt|title|width|height|style|align|valign|bgcolor|color|border|size|face|colspan|rowspan|cellpadding|cellspacing)$/); expect(a.value, x).not.toMatch(/^\s*javascript:/i); } }
    expect(box.querySelector('#in')!.innerHTML.replace(/<\/?tbody>/g, ''), x).toBe(y.replace(/<\/?tbody>/g, ''));
  }
});

test('tidy, pretty and plain', () => {
  const h = '<p>a <b>b</b> <i>c</i></p><ul><li>x</li><li>y</li></ul>';
  expect(pretty(h)).toBe('<p>a <b>b</b> <i>c</i></p>\n<ul>\n<li>x</li>\n<li>y</li>\n</ul>'); expect(tidy(pretty(h))).toBe(h);
  expect(plain('<p>Hi A,<br>there &amp; more</p><ul><li>x</li><li>y</li></ul><p><a href="https://example.com">Site</a> <a href="https://a.test">https://a.test</a>&nbsp;&lt;b&gt;</p>')).toBe('Hi A,\nthere & more\n\n- x\n- y\n\nSite (https://example.com) https://a.test <b>');
  expect(plain('<ol><li>x</li><li>y</li></ol>')).toBe('1. x\n2. y'); expect(plain('<p><br></p><p>&nbsp;</p>')).toBe('');
});
