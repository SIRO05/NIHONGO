import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/**
 * PDF reading in the browser (pdf.js): text lines with font sizes, the outline (bookmarks), page images.
 * Nothing is installed on the server — the same code works on a PC and on a phone.
 */
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// Japanese PDFs often use the built-in Adobe-Japan1 CMaps; Vite bundles them as separate files loaded on demand.
const CMAPS = import.meta.glob('/node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;
class CMapFactory {
  async fetch({ name }: { name: string }) {
    const load = CMAPS[`/node_modules/pdfjs-dist/cmaps/${name}.bcmap`];
    if (!load) throw new Error(`CMap ${name} not found`);
    const buf = await fetch(await load()).then((r) => r.arrayBuffer());
    return { cMapData: new Uint8Array(buf), isCompressed: true };
  }
}

export type PdfDoc = pdfjs.PDFDocumentProxy;
export interface Line { text: string; size: number; y: number }
export interface PageText { n: number; lines: Line[]; body: number; chars: number }
export interface OutlineItem { title: string; page: number; depth: number }

export function openPdf(data: ArrayBuffer): Promise<PdfDoc> {
  return pdfjs.getDocument({
    data, cMapUrl: 'bundled/', cMapPacked: true, useWorkerFetch: false,
    CMapReaderFactory: CMapFactory as never, isEvalSupported: false,
  }).promise;
}

/** Visual lines of a page (top to bottom) with their font size; `body` is the median size of the page text. */
export async function pageText(doc: PdfDoc, n: number): Promise<PageText> {
  const page = await doc.getPage(n);
  const tc = await page.getTextContent();
  const items = (tc.items as { str: string; transform: number[] }[]).filter((i) => 'str' in i && i.str.trim());
  const rows: { y: number; size: number; parts: { x: number; s: string }[] }[] = [];
  for (const it of items) {
    const size = Math.hypot(it.transform[2], it.transform[3]) || Math.abs(it.transform[0]);
    const x = it.transform[4], y = it.transform[5];
    const row = rows.find((r) => Math.abs(r.y - y) < Math.max(2, size * 0.45));
    if (row) { row.parts.push({ x, s: it.str }); row.size = Math.max(row.size, size); }
    else rows.push({ y, size, parts: [{ x, s: it.str }] });
  }
  rows.sort((a, b) => b.y - a.y); // PDF y grows upwards
  const lines = rows.map((r) => ({
    y: r.y, size: Math.round(r.size * 10) / 10,
    text: r.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join('').replace(/\s+/g, ' ').trim(),
  })).filter((l) => l.text);
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b);
  page.cleanup();
  return { n, lines, body: sizes[Math.floor(sizes.length / 2)] ?? 0, chars: lines.reduce((a, l) => a + l.text.length, 0) };
}

export async function outline(doc: PdfDoc): Promise<OutlineItem[]> {
  const out: OutlineItem[] = [];
  const walk = async (items: Awaited<ReturnType<PdfDoc['getOutline']>> | null, depth: number) => {
    for (const it of items ?? []) {
      try {
        const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
        if (dest?.[0]) out.push({ title: it.title.trim(), page: (await doc.getPageIndex(dest[0])) + 1, depth });
      } catch { /* broken bookmark */ }
      if (it.items?.length) await walk(it.items, depth + 1);
    }
  };
  await walk(await doc.getOutline().catch(() => null), 0);
  return out;
}

let webpOk: boolean | null = null;
/** Page image; WebP where the browser can encode it (Safari cannot → JPEG; the server detects the type). */
export async function renderPage(doc: PdfDoc, n: number, width: number, type?: 'image/jpeg'): Promise<{ blob: Blob; ratio: number }> {
  const page = await doc.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / vp1.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  page.cleanup();
  const toBlob = (t: string, q: number) => new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('render failed'))), t, q));
  let blob: Blob;
  if (!type && webpOk !== false) {
    blob = await toBlob('image/webp', 0.62);
    webpOk = blob.type === 'image/webp';
    if (!webpOk) blob = await toBlob('image/jpeg', 0.72);
  } else blob = await toBlob(type ?? 'image/jpeg', type ? 0.6 : 0.72);
  canvas.width = canvas.height = 0; // free memory early (phones)
  return { blob, ratio: vp1.height / vp1.width };
}

export async function blobToBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
