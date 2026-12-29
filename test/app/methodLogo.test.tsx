import { fireEvent, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { banks, foreign, ownFirst, sites, wallets } from '../../shared/banks';
import { config } from '../../app/session';
import { MethodLogo } from '../../app/ui/ui';

afterEach(() => { config.brandfetchId = ''; });
const src = (c: HTMLElement) => c.querySelector('img')?.getAttribute('src') ?? c.textContent;

test('Brandfetch first, then our own picture, then the first letters', () => {
  config.brandfetchId = 'my id';
  const { container: c, rerender } = render(<MethodLogo method={{ name: 'BRAC Bank', type: 'bank' }} size={48} />);
  expect(src(c)).toBe('https://cdn.brandfetch.io/domain/bracbank.com/w/144/h/144/fallback/404/icon?c=my%20id');
  expect(c.querySelector('img')!.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
  fireEvent.error(c.querySelector('img')!); expect(src(c)).toMatch(/^\/banks\/brac-bank\.webp/);
  fireEvent.error(c.querySelector('img')!); expect(src(c)).toBe('B');
  rerender(<MethodLogo method={{ name: 'City Bank', type: 'bank' }} size={48} />); expect(src(c)).toContain('citybankplc.com');
});
test('without a client ID, or for a bank typed by hand, only our own picture is asked for', () => {
  expect(src(render(<MethodLogo method={{ name: 'BRAC Bank', type: 'bank' }} />).container)).toMatch(/^\/banks\//);
  config.brandfetchId = 'x'; expect(src(render(<MethodLogo method={{ name: 'constructor', type: 'bank' }} />).container)).toMatch(/^\/banks\//);
});
test('our own picture first where Brandfetch has one that is hard to read', () => {
  config.brandfetchId = 'x'; const { container: c } = render(<MethodLogo method={{ name: 'Pubali Bank', type: 'bank' }} />);
  expect(src(c)).toMatch(/^\/banks\/pubali-bank/); fireEvent.error(c.querySelector('img')!); expect(src(c)).toContain('pubalibangla.com');
});
test('every address belongs to a bank or wallet in the lists', () => { for (const n of [...Object.keys(sites), ...ownFirst]) expect([...banks, ...foreign, ...wallets]).toContain(n); });
