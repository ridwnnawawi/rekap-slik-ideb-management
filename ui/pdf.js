// Opens a PDF on this computer, with its password when it has one, and hands its text to the mapper.
import { mapDocument } from './layouts.js';

let lib;
async function engine() {
  if (!lib) { lib = await import('./vendor/pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href; }
  return lib;
}

/** Resolves to {locked: 'need' | 'wrong'}, {error} or {data, notes}. The password is never kept. */
export async function readPdf(bytes, password, progress) {
  const { getDocument } = await engine();
  // The engine takes the bytes over, so it gets a copy and a retry still has them.
  const task = getDocument({ data: bytes.slice(), password, verbosity: 0 });
  try {
    const doc = await task.promise, pages = [];
    if (doc.numPages > 2500) return { error: 'PDF melebihi 2.500 halaman. Pilih laporan per debitur.' };
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n), high = page.getViewport({ scale: 1 }).viewBox[3];
      const { items } = await page.getTextContent();
      pages.push(items.filter(i => i.str).map(i => ({ s: i.str, x: i.transform[4], y: high - i.transform[5], w: i.width, h: i.height || Math.abs(i.transform[3]) || 8 })));
      page.cleanup();
      progress?.(n, doc.numPages);
    }
    return mapDocument(pages);
  } catch (e) {
    if (e?.name === 'PasswordException') return { locked: e.code === 2 ? 'wrong' : 'need' };
    return { error: 'PDF ini rusak atau tidak lengkap, jadi tidak bisa dibuka.' };
  } finally { await task.destroy(); }
}
