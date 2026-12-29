import { kindName } from '../../shared/mail/texts';
import type { MailKind } from '../../shared/types';
import { writeMail } from '../gemini';
import { body, Oops, routes, str } from '../http';
import { readSecret } from '../secrets';

const r = routes();
r.post('/api/write', async (c) => {
  const b = await body(c), wish = str(b.wish, 500);
  if (typeof b.kind !== 'string' || !Object.hasOwn(kindName, b.kind)) throw new Oops('This kind of email is not known');
  if (!wish) throw new Oops('Write what the email should say');
  const key = await readSecret(c.env, c.var.db, 'gemini');
  if (!key) throw new Oops('Add your Gemini key in Settings, Sending first.', 409);
  return c.json(await writeMail(key, b.kind as MailKind, wish));
});
export default r;
