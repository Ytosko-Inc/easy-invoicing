import { Hono, type Context } from 'hono';
import type { Db } from './db';
import type { Env } from './env';

export type App = { Bindings: Env; Variables: { db: Db; /** The owner's sign-in email. */ email: string } };
export type Ctx = Context<App>;
export const routes = () => new Hono<App>();

/** Throw this for anything the owner should read. */
export class Oops extends Error { constructor(message: string, readonly status: 400 | 404 | 409 | 422 | 502 = 400) { super(message); } }
export const need = <T>(x: T | null | undefined, what = 'This'): T => { if (x === null || x === undefined) throw new Oops(`${what} was not found`, 404); return x; };
export async function body<T = Record<string, unknown>>(c: Ctx): Promise<T> { try { const b = await c.req.json(); if (b && typeof b === 'object') return b as T; } catch { /* below */ } throw new Oops('The request was not understood'); }

/** Short text from a form: trimmed, no control characters, not too long. */
export const str = (x: unknown, max = 200) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
export const isEmail = (x: string) => x.length < 255 && /^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$/.test(x);
export const isId = (x: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export const pageOf = (c: Ctx, max = 50) => ({ q: str(c.req.query('q'), 80), page: Math.max(1, Math.min(10000, parseInt(c.req.query('page') ?? '') || 1)), size: Math.max(1, Math.min(max, parseInt(c.req.query('size') ?? '') || 10)) });
