import type { Db } from './db';
import type { Env } from './env';

/** Runs every 5 minutes: sends what is due. */
export async function runDue(_db: Db, _env: Env): Promise<void> {}
