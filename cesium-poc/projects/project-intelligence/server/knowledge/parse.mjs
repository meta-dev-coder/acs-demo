/**
 * Document parsing for Project Knowledge (Phase 2.3): DOCX, CSV, XLSX, PDF and plain text into located BLOCKS.
 *
 * A block is a unit of evidence: a heading, a paragraph or a table, with where it sits in the document
 * (section title and document code, table number and row, worksheet, page). Tables keep their header and rows, so
 * deterministic interpreters (interpret.mjs) can read them; paragraphs carry their text for AI-assisted extraction
 * (ai.mjs). Nothing here interprets meaning, and document text is never treated as instructions.
 */
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { parseCsv } from '../registers.mjs';
import { pdfPages } from '../pdfText.mjs';

const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const textOf = xml => decode([...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)].map(m => m[1] ?? ' ').join(''));
const DOC_CODE = /\b([A-Z]{2,6}-[A-Z]{2,6}-\d{2,4})\b/;

/** `{format, blocks}` for a document's bytes. */
/**
 * PDF lines → paragraphs. A line that does not end a sentence is joined to the next one (a wrap, not a break), so the
 * text the model quotes can be checked verbatim; a short line without a full stop (a heading) stands alone.
 */
export function pdfParagraphs(lines) {
  const out = [];
  let cur = '';
  for (const raw of lines) {
    const line = String(raw).replace(/\s+/g, ' ').trim();
    if (!line) { if (cur) out.push(cur); cur = ''; continue; }
    const heading = line.length < 60 && !/[.,;:]$/.test(line) && !cur;
    if (heading) { out.push(line); continue; }
    cur = cur ? `${cur.replace(/-$/, '')}${cur.endsWith('-') ? '' : ' '}${line}` : line;
    if (/[.!?:]["')]?$/.test(line)) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  return out;
}

export async function parseDocument(bytes, fileName) {
  const ext = String(fileName).toLowerCase().split('.').pop();
  if (ext === 'docx') return { format: 'docx', blocks: await parseDocx(bytes) };
  if (ext === 'csv') return { format: 'csv', blocks: tableBlocks(parseCsv(Buffer.from(bytes).toString('utf8').replace(/^﻿/, '')), { location: 'CSV', section: fileName }) };
  if (ext === 'xlsx') return { format: 'xlsx', blocks: await parseXlsx(bytes) };
  if (ext === 'pdf') return { format: 'pdf', blocks: (await pdfPages(bytes)).flatMap(p => pdfParagraphs(p.lines).map((text, i) => ({ kind: 'paragraph', section: `Page ${p.page}`, location: `page ${p.page}, paragraph ${i + 1}`, text }))) };
  if (ext === 'txt' || ext === 'md') return { format: 'text', blocks: Buffer.from(bytes).toString('utf8').split(/\n\s*\n/).map((t, i) => ({ kind: 'paragraph', section: fileName, location: `paragraph ${i + 1}`, text: t.trim() })).filter(b => b.text) };
  throw Object.assign(new Error(`Unsupported document type ".${ext}" (supported: DOCX, CSV, XLSX, PDF, TXT).`), { code: 'UNSUPPORTED_DOCUMENT' });
}

/** A table (array of rows of cells) as one block with header and located rows. */
function tableBlocks(table, { location, section, docCode = null }) {
  const rows = table.map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(Boolean));
  if (!rows.length) return [];
  const header = rows[0];
  return [{ kind: 'table', section, docCode, location, header, rows: rows.slice(1).map((cells, i) => ({ row: i + 2, cells: Object.fromEntries(header.map((h, k) => [h, cells[k] ?? ''])) })),
    text: rows.map(r => r.join(' | ')).join('\n') }];
}

async function parseDocx(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml')?.async('string');
  if (!xml) throw Object.assign(new Error('Not a Word document (word/document.xml missing).'), { code: 'UNSUPPORTED_DOCUMENT' });
  const body = xml.slice(xml.indexOf('<w:body>'));
  const blocks = [];
  let section = 'Document', docCode = null, tableNo = 0, para = 0;
  for (const m of body.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const blk = m[0];
    if (blk.startsWith('<w:tbl>')) {
      tableNo += 1;
      const rows = [...blk.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map(r => [...r[0].matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map(c => textOf(c[0]).trim()));
      blocks.push(...tableBlocks(rows, { location: `${section} › table ${tableNo}`, section, docCode }));
      continue;
    }
    const style = /<w:pStyle w:val="([^"]+)"/.exec(blk)?.[1] ?? '';
    const text = textOf(blk).trim();
    if (!text) continue;
    if (/^(Title|Heading1)$/i.test(style)) { section = text; docCode = null; tableNo = 0; para = 0; blocks.push({ kind: 'heading', section, location: section, text }); continue; }
    if (!docCode && DOC_CODE.test(text) && /\|/.test(text)) { docCode = DOC_CODE.exec(text)[1]; blocks.push({ kind: 'meta', section, docCode, location: `${section} › document control`, text }); continue; }
    para += 1;
    const sub = /^Heading[2-6]$/i.test(style);
    blocks.push({ kind: sub ? 'subheading' : 'paragraph', section, docCode, location: `${section}${sub ? '' : ` › paragraph ${para}`}`, text });
  }
  // Attach each subheading to the paragraphs under it, so a paragraph's location names its sub-section.
  let sub = null;
  for (const b of blocks) {
    if (b.kind === 'heading') sub = null;
    else if (b.kind === 'subheading') sub = b.text;
    else if (b.kind === 'paragraph' && sub) b.location = `${b.section} › ${sub}`;
  }
  return blocks;
}

async function parseXlsx(bytes) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const blocks = [];
  for (const ws of wb.worksheets) {
    const rows = [];
    ws.eachRow({ includeEmpty: false }, row => { rows.push((row.values ?? []).slice(1).map(v => (v && typeof v === 'object' ? (v.text ?? v.result ?? (v instanceof Date ? v.toISOString().slice(0, 10) : JSON.stringify(v))) : v))); });
    blocks.push(...tableBlocks(rows, { location: `worksheet "${ws.name}"`, section: ws.name }));
  }
  return blocks;
}
