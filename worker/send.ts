import type { Content, Invoice, People, Texts } from '../shared/types';
import type { Db } from './db';
import type { Env } from './env';
import { Oops, type Ctx } from './http';

/** What "Correct and send again" changes on an unpaid invoice. The number stays. */
export type Correction = { people: People; content: Content; texts: Texts };

/**
 * Does what the invoice's `mode` says: send now, schedule, start recurring, or finish without email. With `correction`
 * it changes a sent, unpaid invoice and sends it again under the same number. A second call for the same thing changes nothing.
 */
export async function sendInvoice(_db: Db, _env: Env, _id: string, _x: { correction?: Correction; mode?: Invoice['mode'] } = {}): Promise<Invoice> { throw new Oops('Sending is not ready yet'); }

/** Works through the waiting emails after the answer went out. Call it after every `queueMail`. */
export function kick(_c: Ctx): void {}
