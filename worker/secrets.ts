import type { Db } from './db';
import type { Env } from './env';

/** Stand-in until Settings is joined: that part writes the real file with this signature. */
export const readSecret = async (_env: Env, _db: Db, _name: 'server' | 'account' | 'gemini'): Promise<string | null> => null;
