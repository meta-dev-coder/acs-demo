/**
 * Generic equipment-schedule EXTRACTION (Phase 2.5.2): document → tables of original cells with source locations.
 * No project-specific parsing: structure is found from the document itself (headers, units, blank rows, column
 * positions) or, for record-oriented documents, from a declarative LAYOUT PROFILE that is project configuration
 * (validated, bounded patterns; proposed by a person or by AI, approved by an authorised user).
 *
 *   Excel   every worksheet; several tables per sheet (blank rows / titles); merged and multi-row headers; unit rows;
 *           notes and empty rows kept apart; numbers stay numbers
 *   CSV     one table (same header logic)
 *   DOCX    the tables the shared parser reads
 *   PDF     text PDFs: lines and cells from text positions, columns from the header, repeated headers across pages,
 *           several tables, missing cells left empty. A PDF without text (scanned) is reported, never guessed.
 *
 * Result: { format, tables: [{ id, name, location, header: [{index, label, unit, unitText, ambiguousUnit}], signature,
 *   numberFormat, rows: [{ ref: {sheet?, row?, page?, line?}, cells: [raw…] }], notes: [{ref, text}], skippedHeaders }],
 *   limitations: [text] }. Values are never invented: an absent cell is ''.
 */
import { ApsError } from '../../../../shared/server/aps/oauth.mjs';
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { parseCsv } from '../registers.mjs';
import { parseDocument } from '../knowledge/parse.mjs';
import { pdfPageItems } from '../pdfText.mjs';
import { safePattern } from '../requirements/rules.mjs';
import { headerUnit, numberFormat, parseNumber, unitOf } from './units.mjs';

const text = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const isNum = v => typeof v === 'number' || parseNumber(v).n !== undefined;
const filled = row => row.filter(c => text(c) !== '');
const sha = s => createHash('sha256').update(s).digest('hex');
export const signatureOf = header => sha(header.map(h => `${h.label.toLowerCase()}|${h.unit ?? h.unitText ?? ''}`).join('¦')).slice(0, 16);

/** Is a row a header? ≥2 filled cells, mostly text, not unit tokens. */
function headerLike(row) {
  const f = filled(row);
  if (f.length < 2) return false;
  if (f.some(c => typeof c === 'string' && /^[A-Za-z]{1,5}[\s._-]?\d{1,4}[A-Za-z]?$/.test(text(c)))) return false; // an equipment identifier: a data row
  const textual = f.filter(c => typeof c !== 'number' && !isNum(c) && !unitOf(text(c))?.unit).length;
  return textual / f.length >= 0.7;
}
const unitsRow = row => { const f = filled(row); return f.length >= 1 && f.filter(c => unitOf(text(c).replace(/^[([]|[)\]]$/g, ''))?.unit || unitOf(text(c).replace(/^[([]|[)\]]$/g, ''))?.ambiguous).length / f.length >= 0.6; };

/**
 * Tables in a grid of rows (Excel sheet or CSV). `grid`: [{rowNo, cells: [raw], merged: Set(colIndex continuing a horizontal merge)}].
 */
export function tablesFromGrid(grid, { name, location, sheet = null }) {
  const tables = [], notes = [];
  let cur = null, title = null;
  const close = () => { if (cur?.rows.length) tables.push(cur); cur = null; };
  for (let i = 0; i < grid.length; i += 1) {
    const g = grid[i], f = filled(g.cells);
    const ref = { ...(sheet ? { sheet } : {}), row: g.rowNo };
    if (!f.length) { if (cur) cur.blank = (cur.blank ?? 0) + 1; continue; }
    if (f.length === 1 && !(cur && cur.header.length === 1)) {
      // a single cell: a table title (before a header) or a note
      const nextHeader = grid.slice(i + 1, i + 3).some(x => headerLike(x.cells));
      if (nextHeader && text(f[0]).length <= 80) { close(); title = text(f[0]); continue; }
      (cur ? cur.notes : notes).push({ ref, text: text(f[0]) });
      continue;
    }
    if (cur && headerLike(g.cells) && cur.headerKey === g.cells.map(text).join('|').toLowerCase()) { cur.skippedHeaders += 1; continue; }
    const dataNext = grid.slice(i + 1).find(x => filled(x.cells).length >= 2);
    if (headerLike(g.cells) && (!cur || cur.blank || !g.cells.some(isNum)) && dataNext && (!headerLike(dataNext.cells) || unitsRow(dataNext.cells) || grid[i + 1]?.rowNo === g.rowNo + 1)) {
      // a new header (possibly two rows: a group row with merged cells over a sub-header, and/or a units row)
      close();
      let labels = g.cells.map(text), headerRows = [g.rowNo], units = [];
      // carry merged group labels across their span
      for (let k = 1; k < labels.length; k += 1) if (!labels[k] && g.merged?.has(k)) labels[k] = labels[k - 1];
      let j = i + 1;
      const next = grid[j];
      if (next && next.rowNo === g.rowNo + 1 && headerLike(next.cells) && !unitsRow(next.cells) && grid.slice(j + 1).some(x => filled(x.cells).length >= 2 && !headerLike(x.cells))) {
        const sub = next.cells.map(text);
        labels = labels.map((l, k) => (sub[k] && l && l !== sub[k] ? `${l} – ${sub[k]}` : sub[k] || l));
        headerRows.push(next.rowNo); j += 1;
      }
      if (grid[j] && unitsRow(grid[j].cells)) { units = grid[j].cells.map(c => text(c).replace(/^[([]|[)\]]$/g, '')); headerRows.push(grid[j].rowNo); j += 1; }
      // the table's own rows: up to the next blank row (another table on the sheet must not widen this one)
      const own = []; for (let q = j; q < grid.length && filled(grid[q].cells).length; q += 1) own.push(grid[q]);
      const width = Math.max(labels.length, ...own.map(x => x.cells.length));
      const header = Array.from({ length: width }, (_, k) => {
        const h = headerUnit(labels[k] || '');
        const u = units[k] ? unitOf(units[k]) : null;
        return { index: k, label: h.label || `Column ${k + 1}`, unnamed: !labels[k], unit: u?.unit ?? h.unit ?? null, unitText: units[k] || h.unitText || null, ambiguousUnit: u?.ambiguous ?? h.ambiguous ?? (u?.unknown ? `unknown unit "${u.unknown}"` : null) };
      }).filter(h => !h.unnamed || own.some(x => text(x.cells[h.index])));
      cur = { name: title ?? name, location: `${location}${title ? ` › ${title}` : ''} › header row ${headerRows.join('–')}`, sheet, header, headerKey: g.cells.map(text).join('|').toLowerCase(), headerRows, rows: [], notes: [], skippedHeaders: 0 };
      title = null; i = j - 1;
      continue;
    }
    if (!cur) { notes.push({ ref, text: f.map(text).join(' | ') }); continue; }
    cur.blank = 0;
    cur.rows.push({ ref, cells: cur.header.map(h => g.cells[h.index] ?? '') });
  }
  close();
  return { tables: tables.map(({ headerKey, blank, ...t }) => t), notes };
}

// ---------------------------------------------------------------- readers

function cellValue(cell) {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') { if (typeof v.result === 'number') return v.result; if (v.richText) return v.richText.map(r => r.text).join(''); if (v.text) return text(v.text); if (v.result !== undefined) return v.result; return text(cell.text); }
  return v;
}
async function xlsxTables(bytes) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes);
  const out = [], notes = [];
  for (const ws of wb.worksheets) {
    const grid = [];
    for (let r = 1; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r), cells = [], merged = new Set();
      for (let c = 1; c <= Math.max(ws.columnCount, row.cellCount); c += 1) {
        const cell = row.getCell(c);
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) { merged.add(c - 1); cells.push(cell.master.row === r ? '' : cellValue(cell.master)); } // horizontal span: carried as a group label
        else cells.push(cellValue(cell));
      }
      while (cells.length && text(cells.at(-1)) === '') cells.pop();
      grid.push({ rowNo: r, cells, merged });
    }
    const { tables, notes: n } = tablesFromGrid(grid, { name: ws.name, location: `worksheet "${ws.name}"`, sheet: ws.name });
    out.push(...tables); notes.push(...n);
  }
  return { tables: out, notes };
}

/** PDF text items → lines → cells (items separated by a gap wider than `gap` points). */
function pdfLines(pages, { gap = 7 } = {}) {
  const lines = [];
  for (const { page, items } of pages) {
    const rows = [];
    for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const r = rows.find(x => Math.abs(x.y - it.y) <= 2);
      if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
    }
    rows.forEach((r, i) => {
      const its = r.items.sort((a, b) => a.x - b.x), cells = [];
      for (const it of its) {
        const last = cells.at(-1);
        if (last && it.x - (last.x1) <= gap) { last.text += (it.x - last.x1 > 1.5 ? ' ' : '') + it.str; last.x1 = it.x + it.w; }
        else cells.push({ x: it.x, x1: it.x + it.w, text: it.str });
      }
      lines.push({ page, line: i + 1, y: r.y, cells: cells.map(c => ({ ...c, text: text(c.text) })).filter(c => c.text) });
    });
  }
  return lines;
}
function pdfTables(pages, fileName) {
  const lines = pdfLines(pages), tables = [], notes = [];
  let cur = null, title = null;
  const isHeaderLine = l => l.cells.length >= 3 && headerLike(l.cells.map(c => c.text));
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const key = l.cells.map(c => c.text.toLowerCase()).join('|');
    if (cur && key === cur.key) { cur.skippedHeaders += 1; continue; } // a header repeated on a new page
    if (isHeaderLine(l) && lines[i + 1] && lines[i + 1].cells.length >= 2) {
      if (cur?.rows.length) tables.push(cur);
      const centres = l.cells.map(c => (c.x + c.x1) / 2);
      let header = l.cells.map((c, k) => { const h = headerUnit(c.text); return { index: k, label: h.label, unit: h.unit, unitText: h.unitText, ambiguousUnit: h.ambiguous ?? null }; });
      let skip = 0;
      const u = lines[i + 1];
      if (u && unitsRow(u.cells.map(c => c.text))) { // a units line under the header
        for (const c of u.cells) { const k = nearest(centres, (c.x + c.x1) / 2); const unit = unitOf(c.text.replace(/^[([]|[)\]]$/g, '')); header[k] = { ...header[k], unit: unit?.unit ?? header[k].unit, unitText: c.text, ambiguousUnit: unit?.ambiguous ?? null }; }
        skip = 1;
      }
      cur = { name: title ?? `${fileName} table ${tables.length + 1}`, location: `page ${l.page}${title ? ` › ${title}` : ''}`, header, centres, key, rows: [], notes: [], skippedHeaders: 0, pages: new Set([l.page]) };
      title = null; i += skip;
      continue;
    }
    if (l.cells.length === 1) {
      const next = lines[i + 1];
      const nextKey = next ? next.cells.map(c => c.text.toLowerCase()).join('|') : null;
      // before a REPEATED header (a new page of the same table) a single line is a page footer / header, not a new title
      if (next && isHeaderLine(next) && l.cells[0].text.length <= 80 && !(cur && nextKey === cur.key)) { if (cur?.rows.length) tables.push(cur); cur = null; title = l.cells[0].text; continue; }
      (cur ? cur.notes : notes).push({ ref: { page: l.page, line: l.line }, text: l.cells[0].text });
      continue;
    }
    if (!cur) { notes.push({ ref: { page: l.page, line: l.line }, text: l.cells.map(c => c.text).join(' | ') }); continue; }
    const cells = cur.header.map(() => '');
    for (const c of l.cells) { const k = nearest(cur.centres, (c.x + c.x1) / 2); cells[k] = cells[k] ? `${cells[k]} ${c.text}` : c.text; }
    cur.pages.add(l.page);
    cur.rows.push({ ref: { page: l.page, line: l.line }, cells });
  }
  if (cur?.rows.length) tables.push(cur);
  // A table must look like one: most rows fill most columns, and the header is words, not codes. Record-oriented lists
  // (an identifier line, then "label unit value" lines) read as text are rejected here instead of becoming false tables.
  const good = t => {
    const n = t.header.length, full = t.rows.filter(r => r.cells.filter(c => String(c).trim()).length >= Math.max(2, Math.ceil(n * 0.6))).length;
    const wordy = t.header.filter(h => h.label.replace(/[^A-Za-zÀ-ÿ]/g, '').length >= 3).length;
    return full / Math.max(1, t.rows.length) >= 0.5 && wordy / n >= 0.6;
  };
  const rejected = tables.filter(t => !good(t));
  return { tables: tables.filter(good).map(({ centres, key, pages: pg, ...t }) => ({ ...t, location: `${t.location}${pg.size > 1 ? ` (continues to page ${Math.max(...pg)})` : ''}` })), notes, rejected: rejected.length };
}
const nearest = (centres, x) => centres.reduce((best, c, k) => (Math.abs(c - x) < Math.abs(centres[best] - x) ? k : best), 0);

// ---------------------------------------------------------------- record layouts (profile = configuration)

/**
 * A record-layout profile, validated: { layout: 'records', recordStart: {pattern, idGroups: [n], nameGroup?},
 *   section?: {pattern, group}, ignore?: [pattern], attributes?: [label], units?: [unit text] }.
 * Patterns go through the rule engine's safe-pattern check (bounded, no backreferences, look-arounds or nested quantifiers).
 */
export function validProfile(p) {
  const err = m => new ApsError('INVALID_PROFILE', 400, `Layout profile refused: ${m}`);
  if (p?.layout === 'lines') {
    // one record per line: a bounded pattern whose capture groups are the fields (e.g. a free-text PDF list)
    try { safePattern(p.pattern); for (const x of p.ignore ?? []) safePattern(x); } catch (error) { throw err(error.message); }
    const fields = (p.fields ?? []).map(f => ({ group: Number(f.group), label: String(f.label ?? '').slice(0, 60), unit: f.unit ? String(f.unit).slice(0, 12) : null })).filter(f => Number.isInteger(f.group) && f.group >= 1 && f.group <= 20 && f.label);
    if (!fields.length) throw err('a line layout names its fields (capture group, label, unit)');
    return { layout: 'lines', pattern: String(p.pattern), fields, ignore: (p.ignore ?? []).map(String).slice(0, 20), name: p.name ? String(p.name).slice(0, 80) : 'Lines' };
  }
  if (p?.layout !== 'records') throw err('layout must be "records" or "lines"');
  try {
    safePattern(p.recordStart?.pattern);
    if (p.section) safePattern(p.section.pattern);
    for (const x of p.ignore ?? []) safePattern(x);
  } catch (error) { throw err(error.message); }
  const groups = (p.recordStart.idGroups ?? []).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 9);
  if (!groups.length) throw err('recordStart.idGroups names the capture groups that form the identifier');
  const units = (p.units ?? []).map(String).filter(u => u && u.length <= 12).slice(0, 60);
  return { layout: 'records', recordStart: { pattern: String(p.recordStart.pattern), idGroups: groups, nameGroup: Number(p.recordStart.nameGroup) || null },
    section: p.section ? { pattern: String(p.section.pattern), group: Number(p.section.group) || 1 } : null, ignore: (p.ignore ?? []).map(String).slice(0, 20),
    attributes: (p.attributes ?? []).map(String).filter(Boolean).slice(0, 40), units, name: p.name ? String(p.name).slice(0, 80) : 'Records' };
}
/** Lines of a text PDF read with a validated profile → one table whose columns are the field labels (with units). */
export function recordsWithProfile(pageLines, profile, fileName) {
  if (profile.layout === 'lines') {
    const re = new RegExp(profile.pattern), ignore = profile.ignore.map(x => new RegExp(x)), rows = [], notes = [];
    for (const { page, lines } of pageLines) lines.forEach((raw, idx) => {
      const line = text(raw);
      if (!line || ignore.some(r => r.test(line))) return;
      const m = re.exec(line);
      if (m) rows.push({ ref: { page, line: idx + 1 }, cells: profile.fields.map(f => text(m[f.group])) });
      else notes.push({ ref: { page, line: idx + 1 }, text: line });
    });
    return { name: profile.name, location: `${fileName} (line layout)`, header: profile.fields.map((f, i) => ({ index: i, label: f.label, unit: f.unit ? unitOf(f.unit)?.unit ?? null : null, unitText: f.unit })), rows, notes, skippedHeaders: 0, layout: 'lines' };
  }
  const start = new RegExp(profile.recordStart.pattern), section = profile.section ? new RegExp(profile.section.pattern) : null, ignore = profile.ignore.map(x => new RegExp(x));
  const unitAlt = profile.units.slice().sort((a, b) => b.length - a.length);
  const records = [], fields = new Map();
  let cur = null, sectionName = null;
  for (const { page, lines } of pageLines) {
    lines.forEach((raw, idx) => {
      const line = text(raw);
      if (!line || ignore.some(r => r.test(line))) return;
      const m = start.exec(line);
      if (m) { cur = { ref: { page, line: idx + 1 }, id: profile.recordStart.idGroups.map(g => text(m[g])).filter(Boolean).join(' '), name: profile.recordStart.nameGroup ? text(m[profile.recordStart.nameGroup]) : '', section: sectionName, values: {} }; records.push(cur); return; }
      if (section) { const s = section.exec(line); if (s) { sectionName = text(s[profile.section.group]); cur = null; return; } }
      if (!cur) return;
      const attr = profile.attributes.find(a => line === a || line.startsWith(`${a} `));
      let label, unit = null, value;
      if (attr) { label = attr; value = text(line.slice(attr.length)); }
      else {
        const u = unitAlt.find(x => new RegExp(`^(.*?) ${x.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?: (.*))?$`).test(line));
        if (u) { const mm = new RegExp(`^(.*?) ${u.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?: (.*))?$`).exec(line); label = text(mm[1]); unit = u; value = text(mm[2] ?? ''); }
        else return; // a free-text line (a note or a requirement text) is not a field
      }
      const key = unit ? `${label} [${unit}]` : label;
      if (!fields.has(key)) fields.set(key, { label, unitText: unit, unit: unit ? unitOf(unit)?.unit ?? null : null });
      if (!(key in cur.values)) cur.values[key] = value; // the first statement of a field in a record is kept; repeats are kept as notes
    });
  }
  const keys = [...fields.keys()];
  const header = [{ index: 0, label: 'Record identifier', unit: null, unitText: null }, { index: 1, label: 'Record name', unit: null, unitText: null }, { index: 2, label: 'Section', unit: null, unitText: null },
    ...keys.map((k, i) => ({ index: i + 3, label: fields.get(k).label, unit: fields.get(k).unit, unitText: fields.get(k).unitText, ambiguousUnit: fields.get(k).unitText && !fields.get(k).unit ? `unknown unit "${fields.get(k).unitText}"` : null }))];
  return { name: profile.name, location: `${fileName} (record layout)`, header, rows: records.map(r => ({ ref: r.ref, cells: [r.id, r.name, r.section ?? '', ...keys.map(k => r.values[k] ?? '')] })), notes: [], skippedHeaders: 0, layout: 'records' };
}

// ---------------------------------------------------------------- entry point

export async function extractTables(bytes, fileName, { profile = null } = {}) {
  const ext = String(fileName).toLowerCase().split('.').pop();
  const limitations = [];
  let tables = [], notes = [], format = ext;
  if (ext === 'xlsx') ({ tables, notes } = await xlsxTables(bytes));
  else if (ext === 'csv') {
    const rows = parseCsv(Buffer.from(bytes).toString('utf8').replace(/^﻿/, ''));
    ({ tables, notes } = tablesFromGrid(rows.map((cells, i) => ({ rowNo: i + 1, cells })), { name: fileName, location: 'CSV' }));
  } else if (ext === 'docx') {
    const doc = await parseDocument(bytes, fileName);
    for (const b of doc.blocks.filter(x => x.kind === 'table')) {
      const grid = [{ rowNo: 1, cells: b.header }, ...b.rows.map(r => ({ rowNo: r.row, cells: b.header.map(h => r.cells[h]) }))];
      const t = tablesFromGrid(grid, { name: b.location, location: b.location });
      tables.push(...t.tables);
    }
    if (!tables.length) limitations.push('No table in the Word document has a recognisable header row.');
  } else if (ext === 'pdf') {
    const pages = await pdfPageItems(bytes);
    if (!pages.some(p => p.items.length)) return { format, tables: [], notes: [], limitations: ['The PDF has no text layer (scanned or image-only): it cannot be read without OCR, which is not supported. Nothing was extracted.'] };
    if (profile) {
      const lines = pdfLines(pages, { gap: 3 });
      const byPage = [...new Set(lines.map(l => l.page))].map(p => ({ page: p, lines: lines.filter(l => l.page === p).map(l => l.cells.map(c => c.text).join(' ')) }));
      tables = [recordsWithProfile(byPage, validProfile(profile), fileName)];
    } else { let rejected; ({ tables, notes, rejected } = pdfTables(pages, fileName)); if (rejected) limitations.push(`${rejected} text block(s) looked like tables but did not hold together as rows and columns: not read as tables.`); }
    if (!tables.length) limitations.push('No table with a header row was recognised in the PDF text. If the document lists one record per block (label / unit / value lines), a record-layout profile can describe it.');
  } else throw new ApsError('UNSUPPORTED_DOCUMENT', 415, `Unsupported schedule type ".${ext}" (supported: XLSX, CSV, DOCX, PDF).`);
  tables = tables.map((t, i) => {
    const fmt = numberFormat(t.rows.flatMap(r => r.cells));
    for (const h of t.header) if (h.ambiguousUnit) limitations.push(`${t.name}: column "${h.label}" has an ambiguous unit (${h.ambiguousUnit}); its values are not converted until it is clarified.`);
    return { id: `T${i + 1}`, ...t, signature: signatureOf(t.header), numberFormat: fmt };
  });
  return { format, tables, notes, limitations };
}
