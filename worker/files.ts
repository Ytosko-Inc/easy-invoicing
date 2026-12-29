import type { Env } from './env';
import { Oops } from './http';

const types: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
const starts = (b: Uint8Array, ...x: number[]) => x.every((v, i) => b[i] === v);
function isPicture(b: Uint8Array, type: string) {
  if (type === 'image/png') return starts(b, 0x89, 0x50, 0x4e, 0x47);
  if (type === 'image/jpeg') return starts(b, 0xff, 0xd8, 0xff);
  if (type === 'image/webp') return starts(b, 0x52, 0x49, 0x46, 0x46) && b[8] === 0x57;
  return /<svg[\s>]/i.test(new TextDecoder().decode(b.slice(0, 2000)));
}

/** Saves a logo or picture and returns its address. The name is random, so it can't be guessed. */
export async function savePicture(env: Env, req: Request): Promise<string> {
  const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim(), ext = types[type];
  if (!ext) throw new Oops('Choose a PNG, JPG, WebP or SVG picture');
  const b = new Uint8Array(await req.arrayBuffer());
  if (b.length > 2_000_000) throw new Oops('The picture must be under 2 MB');
  if (!isPicture(b, type)) throw new Oops('This file is not a picture');
  const key = `${crypto.randomUUID()}.${ext}`;
  await env.FILES.put(`pictures/${key}`, b, { httpMetadata: { contentType: type } });
  return `/files/${key}`;
}

/** A script inside an SVG never runs: it is served as an image only, in a sandbox. */
export async function servePicture(env: Env, key: string): Promise<Response> {
  const f = /^[\w-]+\.(png|jpg|webp|svg)$/.test(key) ? await env.FILES.get(`pictures/${key}`) : null;
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(f.body, { headers: {
    'content-type': f.httpMetadata?.contentType ?? 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'access-control-allow-origin': '*' } });
}
