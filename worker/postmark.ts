import { Oops } from './http';

/** A small client for Postmark (postmarkapp.com/developer). */
const base = 'https://api.postmarkapp.com', limit = 15_000;
type Answer = { status: number; data: Record<string, unknown> & { ErrorCode?: number; Message?: string } };

async function call(path: string, header: 'Server' | 'Account', token: string, method = 'GET', json?: unknown): Promise<Answer> {
  const r = await fetch(base + path, { method, signal: AbortSignal.timeout(limit), headers: { accept: 'application/json', 'content-type': 'application/json', [`x-postmark-${header.toLowerCase()}-token`]: token }, body: json === undefined ? undefined : JSON.stringify(json) });
  return { status: r.status, data: (await r.json().catch(() => ({}))) as Answer['data'] };
}
/** For everything except sending: an answer, or an error the owner can read. */
async function ask(...x: Parameters<typeof call>): Promise<Answer['data']> {
  let a: Answer; try { a = await call(...x); } catch { throw new Oops('Postmark did not answer. Please try again.', 502); }
  if (a.status === 401) throw new Oops(`Postmark does not accept this ${x[1].toLowerCase()} token`, 422);
  if (a.status !== 200) throw new Oops(`Postmark answered: ${a.data.Message ?? a.status}`, 502);
  return a.data;
}

export async function checkServer(token: string): Promise<{ name: string; sandbox: boolean }> {
  const s = await ask('/server', 'Server', token); return { name: String(s.Name), sandbox: s.DeliveryType === 'Sandbox' };
}
/** Domains that Postmark may send from (DKIM is set up). */
export async function verifiedDomains(accountToken: string): Promise<string[]> {
  const d = await ask('/domains?count=500&offset=0', 'Account', accountToken);
  return ((d.Domains ?? []) as { Name: string; DKIMVerified: boolean }[]).filter((x) => x.DKIMVerified).map((x) => x.Name).sort();
}
/** Tells Postmark where to report deliveries, bounces, spam complaints and opens. Changes ours when it is there already. Postmark calls the address first, and it must answer 200. */
export async function makeWebhook(serverToken: string, url: string): Promise<void> {
  const on = { Enabled: true }, ours = `${new URL(url).origin}/api/postmark/`;
  const Triggers = { Delivery: on, Bounce: { ...on, IncludeContent: false }, SpamComplaint: { ...on, IncludeContent: false }, Open: { ...on, PostFirstOpenOnly: true } };
  const { Webhooks } = await ask('/webhooks?MessageStream=outbound', 'Server', serverToken), old = ((Webhooks ?? []) as { ID: number; Url: string }[]).find((w) => w.Url.startsWith(ours));
  if (old) await ask(`/webhooks/${old.ID}`, 'Server', serverToken, 'PUT', { Url: url, Triggers });
  else await ask('/webhooks', 'Server', serverToken, 'POST', { Url: url, MessageStream: 'outbound', Triggers });
}

export type Message = {
  from: string; to: string[]; cc?: string[]; bcc?: string[]; replyTo?: string; subject: string; html: string; text: string;
  /** For example Message-ID or In-Reply-To. */ headers?: Record<string, string>;
  /** Comes back in every webhook. Names up to 20 characters, values up to 80. */ metadata?: Record<string, string>;
  attachments?: { name: string; type: string; content: Uint8Array }[];
};
export type SendResult = { result: 'sent'; id: string; /** Set when Postmark left somebody out. */ note?: string } | { result: 'rejected'; reason: string; retry: boolean } | { result: 'unknown' };

/** "Robin Sample" <billing@example.com>, safe with any name. */
export const address = (name: string, email: string) => { const n = name.replace(/[\u0000-\u001f\u007f"\\<>]/g, ' ').replace(/\s+/g, ' ').trim(); return n ? `"${n}" <${email}>` : email; };

const reasons: Record<number, string> = {
  10: 'Postmark does not accept the server token. Check it in Settings, Sending.', 400: 'The sending address is not set up in Postmark. Check the domain in Settings, Sending.', 401: 'The sending address is not confirmed in Postmark. Check the domain in Settings, Sending.',
  405: 'Your Postmark account has no emails left this month', 406: 'Postmark stopped this address because an earlier email to it bounced or was marked as spam. Turn it on again in Postmark, or use another address.',
  412: 'Postmark has not approved your account yet, so it only sends to your own domain', 413: 'Postmark has not approved your account for sending yet',
};
/** Sends one email. `unknown` means the answer was lost: it may have gone out, so never send it again by itself. */
export async function send(token: string, m: Message): Promise<SendResult> {
  let a: Answer;
  try {
    a = await call('/email', 'Server', token, 'POST', {
      From: m.from, To: m.to.join(', '), Cc: m.cc?.join(', ') || undefined, Bcc: m.bcc?.join(', ') || undefined, ReplyTo: m.replyTo || undefined, Subject: m.subject, HtmlBody: m.html, TextBody: m.text, MessageStream: 'outbound', TrackOpens: true, TrackLinks: 'None',
      Headers: Object.entries(m.headers ?? {}).map(([Name, Value]) => ({ Name, Value })), Metadata: m.metadata,
      Attachments: m.attachments?.map((f) => ({ Name: f.name, ContentType: f.type, Content: Buffer.from(f.content).toString('base64') })),
    });
  } catch { return { result: 'unknown' }; }
  const { ErrorCode: code, MessageID: id, Message: text } = a.data;
  if (a.status === 200 && code === 0 && typeof id === 'string') return { result: 'sent', id, ...(text && text !== 'OK' ? { note: text } : {}) };
  if (a.status === 429) return { result: 'rejected', reason: 'Postmark is busy', retry: true };
  if (a.status < 400 || a.status === 408 || a.status >= 500) return { result: 'unknown' };
  return { result: 'rejected', reason: reasons[code ?? -1] ?? (a.status === 413 ? 'The email is too big for Postmark (10 MB)' : `Postmark did not take the email: ${text ?? a.status}`), retry: false };
}
