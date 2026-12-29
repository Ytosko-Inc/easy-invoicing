import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';

const html = readFileSync('index.html', 'utf8'), headers = readFileSync('public/_headers', 'utf8');

test('the front page script is allowed by the Content-Security-Policy in public/_headers', () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`);
  expect(scripts).toHaveLength(1);
  expect(headers).toContain(scripts[0]);
});
test('search engines: the facts for them are valid, and private pages are blocked', () => {
  const data = JSON.parse(/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]!);
  expect(data['@graph'].map((x: { '@type': string | string[] }) => String(x['@type']))).toContain('SoftwareApplication,WebApplication');
  const robots = readFileSync('site/robots.txt', 'utf8');
  for (const p of ['/api/', '/i/', '/print/', '/overview', '/invoices', '/organizations', '/payment-methods', '/settings']) expect(robots).toContain(`Disallow: ${p}\n`);
  expect(readFileSync('app.html', 'utf8')).toContain('noindex');
});
test('every icon in the manifest is there, and nothing in site/ has an address written into it', () => {
  const m = JSON.parse(readFileSync('site/site.webmanifest', 'utf8')) as { icons: { src: string }[] };
  for (const i of m.icons) expect(readFileSync(`public${i.src}`).length).toBeGreaterThan(1000);
  for (const f of readdirSync('site')) expect(readFileSync(`site/${f}`, 'utf8')).not.toContain('inv.ytosko.dev');
});
