import { commas, toMinor } from '../../../shared/money';
import { most } from '../../../shared/ready';

const tight = (t: string) => t.replace(/\s/g, '');
const decimal = (t: string, places: number, max: number) => { const x = tight(t), n = Number(x.replace(/,/g, '')); return commas(x) && new RegExp(`^(\\d[\\d,]*(\\.\\d{0,${places}})?|\\.\\d{1,${places}})$`).test(x) && n <= max ? n : null; };

/** An empty box is 0. */
export const readMoney = (t: string) => { const x = tight(t); if (!x) return 0; const n = toMinor(x); return n !== null && n <= most.money ? n : null; };
export const showMoney = (n: number) => (n ? (n / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
export const readQty = (t: string) => decimal(t, 3, most.qty) || null;
export const readPercent = (t: string) => (tight(t) ? decimal(t, 3, 100) : 0);
export const showNumber = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
