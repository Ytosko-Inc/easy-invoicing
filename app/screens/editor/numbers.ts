import { toMinor } from '../../../shared/money';
import { most } from '../../../shared/ready';

/** Commas only between thousands (1,250 or 1,25,000). "12,50" and "1.250,50" are refused, never guessed. */
const commas = (t: string) => !t.includes(',') || /^\d{1,3}(,\d{2,3})*,\d{3}(\.\d*)?$|^\d{1,3},\d{3}(\.\d*)?$/.test(t);
const tight = (t: string) => t.replace(/\s/g, '');
const decimal = (t: string, places: number, max: number) => { const x = tight(t), n = Number(x.replace(/,/g, '')); return commas(x) && new RegExp(`^(\\d[\\d,]*(\\.\\d{0,${places}})?|\\.\\d{1,${places}})$`).test(x) && n <= max ? n : null; };

/** An empty box is 0. */
export const readMoney = (t: string) => { const x = tight(t); if (!x) return 0; const n = commas(x) ? toMinor(x) : null; return n !== null && n <= most.money ? n : null; };
export const showMoney = (n: number) => (n ? (n / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
export const readQty = (t: string) => decimal(t, 3, most.qty) || null;
export const readPercent = (t: string) => (tight(t) ? decimal(t, 3, 100) : 0);
export const showNumber = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
