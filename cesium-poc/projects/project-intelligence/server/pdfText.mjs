/**
 * Generic PDF text extraction (pdf.js): the text of each page, lines rebuilt from text positions. Used by document
 * parsing for every project; nothing dataset-specific.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** [{page, lines[]}] for a PDF buffer. */
export async function pdfPages(buffer) {
  const pdfjs = await import(require.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const content = await (await doc.getPage(p)).getTextContent();
    const rows = new Map();
    for (const it of content.items) { const y = Math.round(it.transform[5]); if (!rows.has(y)) rows.set(y, []); rows.get(y).push([it.transform[4], it.str]); }
    const lines = [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([, xs]) => xs.sort((a, b) => a[0] - b[0]).map(x => x[1]).join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    pages.push({ page: p, lines });
  }
  await doc.destroy();
  return pages;
}


/**
 * [{page, items: [{x, y, w, str}]}]: the text items of each page with their positions (PDF units, y up), for table
 * extraction by column positions (Phase 2.5.2). Empty items are dropped.
 */
export async function pdfPageItems(buffer) {
  const pdfjs = await import(require.resolve('pdfjs-dist/legacy/build/pdf.mjs'));
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const content = await (await doc.getPage(p)).getTextContent();
    pages.push({ page: p, items: content.items.filter(it => String(it.str ?? '').trim()).map(it => ({ x: it.transform[4], y: it.transform[5], w: it.width ?? 0, str: String(it.str) })) });
  }
  await doc.destroy();
  return pages;
}
