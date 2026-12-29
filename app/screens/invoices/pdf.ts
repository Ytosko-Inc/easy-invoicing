import { Zip, ZipPassThrough } from 'fflate';
import { ApiError, api } from '../../api';

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** No more PDFs can be made today. */
export const isDayOver = (e: unknown) => e instanceof ApiError && e.status === 503 && e.wait > 60;
/** One saved PDF. A new one has to be made first, and only one can be made every 10 seconds, so this waits for its turn. */
export async function getPdf(id: string, stopped = () => false): Promise<Blob | null> {
  for (let tries = 0; ; tries++) {
    if (stopped()) return null;
    try { return await api<Blob>(`/invoices/${id}/pdf`); } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 503 || !e.wait || isDayOver(e) || tries >= 12) throw e;
      for (let s = 0; s < e.wait && !stopped(); s++) await sleep(1000);
    }
  }
}
export function saveFile(b: Blob, name: string) {
  const a = document.createElement('a'), url = URL.createObjectURL(b); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export async function downloadPdf(v: { id: string; number: string | null }) { const b = await getPdf(v.id); if (b) saveFile(b, `${v.number}.pdf`); }
/** PDFs are small already, so they are only put together, not packed again. */
export async function zipOf(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const parts: BlobPart[] = [];
  const z = new Zip((e, b) => { if (e) throw e; parts.push(b as Uint8Array<ArrayBuffer>); });
  for (const f of files) { const x = new ZipPassThrough(f.name); z.add(x); x.push(new Uint8Array(await f.blob.arrayBuffer()), true); }
  z.end(); return new Blob(parts, { type: 'application/zip' });
}
