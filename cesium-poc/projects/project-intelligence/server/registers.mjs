/**
 * Register files (Excel .xlsx or CSV): reading, validation, preview and writing.
 *
 * A register file has one data sheet (header row + one row per record) and, for files this project writes, an "About"
 * sheet stating the register and the provenance of its rows. Validation reports every problem with its row number:
 * missing or unknown columns, required values, dates, numbers, enumerations, duplicate IDs inside the file and
 * references to records that do not exist (so an activity-to-prerequisite mapping to an unknown record is rejected).
 * Import is an upsert by stable ID: re-importing the same file creates nothing new.
 */
import { createHash } from 'node:crypto';
import ExcelJS from 'exceljs';
import { REGISTERS, registerById } from '../src/model/schema.js';
import { PROVENANCE, isProvenance } from '../src/model/provenance.js';

export class RegisterError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

/** The order registers must be imported in for their cross-references to resolve. */
export const IMPORT_ORDER = Object.freeze(['schedule', 'designInputs', 'midp', 'reviews', 'issues', 'procurement', 'modelAudit', 'modellingTasks', 'prerequisites']);

const cellText = value => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) return value.richText.map(part => part.text).join('');
    if ('result' in value) return cellText(value.result);
    if ('text' in value) return String(value.text);
    if ('error' in value) return '';
  }
  return String(value);
};

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { field += '"'; i += 1; } else if (ch === '"') quoted = false; else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i += 1; row.push(field); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

/** `{ headers, rows: [{ row, cells: {header: text} }], about }` from xlsx or csv bytes. */
export async function readRegisterFile(bytes, fileName) {
  const ext = String(fileName ?? '').toLowerCase().split('.').pop();
  let table = [], about = {};
  if (ext === 'csv') table = parseCsv(Buffer.from(bytes).toString('utf8'));
  else if (ext === 'xlsx') {
    const workbook = new ExcelJS.Workbook();
    try { await workbook.xlsx.load(bytes); } catch (error) { throw new RegisterError('UNREADABLE_FILE', `The workbook could not be read: ${error.message}`); }
    const aboutSheet = workbook.worksheets.find(ws => ws.name.toLowerCase() === 'about');
    aboutSheet?.eachRow(row => { const [k, v] = [cellText(row.getCell(1).value).trim(), cellText(row.getCell(2).value).trim()]; if (k) about[k.toLowerCase()] = v; });
    const sheet = workbook.worksheets.find(ws => !['about', 'instructions'].includes(ws.name.toLowerCase()));
    if (!sheet) throw new RegisterError('NO_DATA_SHEET', 'The workbook has no data sheet.');
    sheet.eachRow({ includeEmpty: false }, (row, number) => {
      const cells = [];
      for (let c = 1; c <= Math.max(row.cellCount, sheet.columnCount); c += 1) cells.push(cellText(row.getCell(c).value));
      table.push(Object.assign(cells, { number }));
    });
  } else throw new RegisterError('UNSUPPORTED_FILE', 'Upload an .xlsx or .csv file.');
  if (!table.length) throw new RegisterError('EMPTY_FILE', 'The file has no rows.');
  const headers = table[0].map(h => String(h).trim());
  const rows = table.slice(1).map((cells, i) => ({ row: cells.number ?? i + 2, cells: Object.fromEntries(headers.map((h, c) => [h, String(cells[c] ?? '').trim()])) }))
    .filter(r => Object.values(r.cells).some(Boolean));
  return { headers, rows, about };
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const year4 = y => (y.length === 2 ? `20${y}` : y);
const pad = v => String(v).padStart(2, '0');
const DATE_PATTERNS = [
  [/^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/, m => [m[1], m[2], m[3]]],
  [/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:\s.*)?$/, m => [m[3], pad(m[2]), pad(m[1])]],
  // "01-Mar-27", "1 Mar 2027", "01-Mar-27 08:00" (Primavera P6 and MS Project exports)
  [/^(\d{1,2})[-\s]([A-Za-z]{3,4})[-\s](\d{2}|\d{4})(?:\s.*)?$/, m => (MONTHS[m[2].toLowerCase()] ? [year4(m[3]), pad(MONTHS[m[2].toLowerCase()]), pad(m[1])] : [0, 0, 0])],
];
/** Explicit formats for files whose day/month order is not the default (day first). */
export const DATE_FORMATS = Object.freeze({
  auto: null,
  'YYYY-MM-DD': [/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/, m => [m[1], pad(m[2]), pad(m[3])]],
  'DD/MM/YYYY': [/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})(?:\s.*)?$/, m => [year4(m[3]), pad(m[2]), pad(m[1])]],
  'MM/DD/YYYY': [/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})(?:\s.*)?$/, m => [year4(m[3]), pad(m[1]), pad(m[2])]],
  'DD-MMM-YY': DATE_PATTERNS[2],
});
export function parseDate(text, format = 'auto') {
  for (const [pattern, pick] of (DATE_FORMATS[format] ? [DATE_FORMATS[format]] : DATE_PATTERNS)) {
    const m = pattern.exec(text);
    if (m) {
      const [y, mo, d] = pick(m);
      const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
      if (date.getUTCMonth() === Number(mo) - 1 && date.getUTCDate() === Number(d)) return `${y}-${mo}-${d}`;
    }
  }
  return null;
}

/**
 * Validates parsed rows against a register. `knownIds(kind)` returns the IDs already in the store for a kind.
 * Returns `{ valid: [{row, data}], errors: [{row, column, message}], fileErrors, warnings }`.
 */
export function validateRegister(register, parsed, { knownIds = () => new Set() } = {}) {
  const byHeader = new Map(register.columns.flatMap(col => [[col.header.toLowerCase(), col], [col.key.toLowerCase(), col]]));
  const columnFor = new Map();
  const unknownHeaders = [];
  for (const header of parsed.headers) {
    if (!header) continue;
    const col = byHeader.get(header.toLowerCase());
    if (col) columnFor.set(header, col); else unknownHeaders.push(header);
  }
  const present = new Set([...columnFor.values()].map(col => col.key));
  const fileErrors = register.columns.filter(col => col.required && !present.has(col.key)).map(col => `Missing required column "${col.header}".`);
  const warnings = unknownHeaders.length ? [`Ignored unknown columns: ${unknownHeaders.join(', ')}.`] : [];
  if (fileErrors.length) return { valid: [], errors: [], fileErrors, warnings };

  const errors = [];
  const valid = [];
  const seen = new Map();
  const idCol = register.columns.find(col => col.id);
  const batchIds = new Set(parsed.rows.map(r => r.cells[[...columnFor].find(([, c]) => c === idCol)?.[0]]).filter(Boolean));
  const exists = (kind, id) => knownIds(kind).has(id) || (kind === register.kind && batchIds.has(id));

  for (const { row, cells } of parsed.rows) {
    const data = {};
    const rowErrors = [];
    const err = (col, message) => rowErrors.push({ row, column: col.header, message });
    for (const [header, col] of columnFor) {
      const raw = cells[header] ?? '';
      if (!raw) { if (col.required) err(col, 'Required value is empty.'); continue; }
      if (col.type === 'date') { const d = parseDate(raw); if (d) data[col.key] = d; else err(col, `"${raw}" is not a date (use YYYY-MM-DD).`); }
      else if (col.type === 'number') { const n = Number(raw); if (Number.isFinite(n) && (col.min === undefined || n >= col.min)) data[col.key] = n; else err(col, `"${raw}" is not a valid number.`); }
      else if (col.type === 'enum') { const match = col.values.find(v => v.toLowerCase() === raw.toLowerCase()); if (match) data[col.key] = match; else err(col, `"${raw}" is not one of: ${col.values.join(', ')}.`); }
      else if (col.type === 'list') data[col.key] = raw.split(/[;,]/).map(v => v.trim()).filter(Boolean);
      else { if (col.pattern && !col.pattern.test(raw)) err(col, `"${raw}" does not match the expected ID format.`); else data[col.key] = raw; }
    }
    if (data.id) {
      if (seen.has(data.id)) err(idCol, `Duplicate ID "${data.id}" (also on row ${seen.get(data.id)}).`);
      else seen.set(data.id, row);
    }
    // References: every referenced record must exist (in the store, or in this file for the register's own kind).
    for (const col of register.columns.filter(c => c.ref)) {
      for (const ref of [].concat(data[col.key] ?? [])) if (!exists(col.ref, ref)) err(col, `"${ref}" does not exist (${col.ref}).`);
    }
    if (register.kind === 'prerequisite' && data.prerequisiteKind && data.prerequisiteId && !exists(data.prerequisiteKind, data.prerequisiteId)) {
      err(register.columns.find(c => c.key === 'prerequisiteId'), `No ${data.prerequisiteKind} record "${data.prerequisiteId}" exists; the mapping is rejected.`);
    }
    if (register.kind === 'prerequisite' && data.prerequisiteKind === 'activity' && data.prerequisiteId === data.activityId) {
      err(register.columns.find(c => c.key === 'prerequisiteId'), 'An activity cannot be its own prerequisite.');
    }
    if (rowErrors.length) errors.push(...rowErrors); else valid.push({ row, data });
  }
  return { valid, errors, fileErrors, warnings };
}

export function provenanceOf(about, requested) {
  if (requested && isProvenance(requested)) return requested;
  const stated = String(about?.provenance ?? '').trim().toUpperCase();
  return isProvenance(stated) ? stated : PROVENANCE.IMPORTED_EVIDENCE;
}

export const fileHash = bytes => createHash('sha256').update(bytes).digest('hex');

// ---------------------------------------------------------------- column mapping (Phase 2.4)

/**
 * Header aliases used only to SUGGEST a mapping; the user confirms or changes it. Exact header / key matches come first.
 * These are common names in schedule and register exports, not required names.
 */
const ALIASES = {
  id: ['activity id', 'task id', 'activity code', 'task code', 'id', 'ref', 'reference', 'deliverable id', 'document number', 'doc no', 'mapping id', 'issue id', 'po number', 'input id'],
  name: ['activity name', 'task name', 'activity', 'task', 'description', 'name'],
  title: ['deliverable', 'title', 'document title', 'description', 'name'],
  plannedStart: ['planned start', 'start', 'start date', 'early start', 'baseline start', 'begin'],
  plannedFinish: ['planned finish', 'finish', 'finish date', 'end', 'end date', 'early finish', 'baseline finish'],
  durationDays: ['duration (days)', 'original duration', 'duration', 'planned duration', 'od', 'remaining duration'],
  predecessors: ['predecessors', 'predecessor', 'dependency', 'dependencies', 'depends on'],
  team: ['responsible team', 'team', 'contractor', 'company', 'package', 'organisation', 'organization'],
  owner: ['responsible owner (role)', 'owner', 'responsible', 'assignee', 'resource'],
  discipline: ['discipline', 'trade', 'work type'],
  storey: ['level / zone', 'level', 'floor', 'storey', 'location', 'area'],
  zone: ['zone', 'sub-area'],
  dueDate: ['contractual due date', 'due date', 'due', 'planned date', 'date required'],
  siteNeedDate: ['site need date', 'need date', 'required on site'],
  acceptance: ['acceptance status', 'status', 'state'],
  type: ['type', 'document type'],
  activityId: ['activity id', 'activity', 'task id'],
  prerequisiteId: ['prerequisite id', 'prerequisite', 'requires', 'record id'],
  prerequisiteKind: ['prerequisite type', 'prerequisite kind', 'record type'],
  gate: ['release gate', 'gate'],
  condition: ['release condition', 'condition'],
};
const nkey = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Suggested `{targetKey: {source}}` for a register from a file's headers (suggestions only). */
export function suggestMapping(registerId, headers) {
  const register = registerById(registerId);
  if (!register) throw new RegisterError('UNKNOWN_REGISTER', `Unknown register "${registerId}".`, 404);
  const used = new Set(), out = {};
  const pick = (col, test) => { const h = headers.find(x => x && !used.has(x) && test(nkey(x))); if (h) { used.add(h); out[col.key] = { source: h }; } return Boolean(h); };
  for (const col of register.columns) pick(col, k => k === nkey(col.header) || k === nkey(col.key));
  for (const col of register.columns) if (!out[col.key]) for (const a of ALIASES[col.key] ?? []) if (pick(col, k => k === nkey(a))) break;
  return out;
}

/** The parsed file re-expressed in the register's own headers, after the user's mapping; original values kept per row. */
export function applyMapping(register, parsed, mapping) {
  const cols = mapping?.columns ?? {};
  const format = DATE_FORMATS[mapping?.dateFormat] !== undefined ? mapping.dateFormat : 'auto';
  const mapped = new Set(Object.values(cols).map(c => c?.source).filter(Boolean));
  const unmapped = parsed.headers.filter(h => h && !mapped.has(h));
  const missingSources = Object.entries(cols).filter(([, c]) => c?.source && !parsed.headers.includes(c.source)).map(([k, c]) => `${k} ← "${c.source}"`);
  const headers = register.columns.filter(col => cols[col.key]?.source || (cols[col.key]?.value ?? '') !== '').map(col => col.header);
  const rows = parsed.rows.map(({ row, cells }) => {
    const out = {};
    for (const col of register.columns) {
      const c = cols[col.key];
      if (!c) continue;
      let v = c.source ? String(cells[c.source] ?? '').trim() : String(c.value ?? '').trim();
      if (v && col.type === 'date') v = parseDate(v, format) ?? v;
      // "A1010: FS", "A1010 FS+2d" → "A1010" (relationship type and lag are kept in the source values).
      if (v && col.type === 'list') v = v.split(/[;,]/).map(x => x.trim().split(/[\s:]/)[0]).filter(Boolean).join(';');
      out[col.header] = v;
    }
    return { row, cells: out, source: cells };
  });
  return { parsed: { headers, rows, about: parsed.about }, unmapped, missingSources, dateFormat: format };
}

/** Preview (no writes) or import of one register file into the store. `mapping`: {columns, dateFormat} (optional). */
export async function processRegisterFile(store, registerId, { bytes, fileName, provenance: requested, commit = false, acceptPartial = false, rowProvenance = false, mapping = null }) {
  const register = registerById(registerId);
  if (!register) throw new RegisterError('UNKNOWN_REGISTER', `Unknown register "${registerId}".`, 404);
  const original = await readRegisterFile(bytes, fileName);
  const applied = mapping ? applyMapping(register, original, mapping) : null;
  if (applied?.missingSources.length) throw new RegisterError('MAPPING_MISMATCH', `The file has no column ${applied.missingSources.join(', ')}.`);
  const parsed = applied ? applied.parsed : original;
  if (parsed.about?.register && parsed.about.register !== register.id && parsed.about.register !== register.label) {
    throw new RegisterError('WRONG_REGISTER', `This file is the "${parsed.about.register}" register, not "${register.label}".`);
  }
  const records = store.records();
  const ids = new Map();
  for (const record of records) { if (!ids.has(record.kind)) ids.set(record.kind, new Set()); ids.get(record.kind).add(record.id); }
  const result = validateRegister(register, parsed, { knownIds: kind => ids.get(kind) ?? new Set() });
  if (applied) {
    // Nothing is silently discarded: every original cell (mapped or not) is kept with the record.
    const sourceOf = new Map(parsed.rows.map(r => [r.row, r.source]));
    for (const v of result.valid) v.data.sourceValues = sourceOf.get(v.row);
    if (applied.unmapped.length) result.warnings.push(`Not mapped (kept with each record as source values): ${applied.unmapped.join(', ')}.`);
  }
  const provenance = provenanceOf(parsed.about, requested);
  const changes = store.diff(register.kind, result.valid);
  const rejectedRows = new Set(result.errors.map(e => e.row)).size;
  const preview = {
    register: register.id, label: register.label, fileName, provenance, rows: parsed.rows.length,
    valid: result.valid.length, rejected: rejectedRows, fileErrors: result.fileErrors, errors: result.errors, warnings: result.warnings,
    sourceHeaders: original.headers, mapping: mapping ?? null, unmapped: applied?.unmapped ?? [],
    changes: { created: changes.filter(c => c.change === 'created').length, updated: changes.filter(c => c.change === 'updated').length, unchanged: changes.filter(c => c.change === 'unchanged').length },
    rowsPreview: result.valid.slice(0, 200).map((r, i) => ({ row: r.row, id: r.data.id, change: changes[i].change, data: Object.fromEntries(Object.entries(r.data).filter(([k]) => k !== 'sourceValues')) })),
  };
  if (!commit) return { preview };
  if (result.fileErrors.length) throw new RegisterError('INVALID_FILE', result.fileErrors.join(' '));
  if (rejectedRows && !acceptPartial) throw new RegisterError('ROWS_REJECTED', `${rejectedRows} row(s) have errors. Fix them, or import the valid rows only.`);
  if (!result.valid.length) throw new RegisterError('NOTHING_TO_IMPORT', 'No valid rows to import.');
  // A dataset with mixed provenance (actual and simulated records in one register) states it per row ("Record provenance").
  const rows = rowProvenance ? result.valid.map(r => ({ ...r, provenance: isProvenance(r.data.recordProvenance) ? r.data.recordProvenance : provenance })) : result.valid;
  const committed = store.commit({ register: register.id, kind: register.kind, fileName, fileSha256: fileHash(bytes), provenance, rows, rejected: rejectedRows, errors: result.errors });
  return { preview, committed };
}

/** Writes a register workbook: a data sheet with typed columns, an About sheet and an Instructions sheet. */
export async function writeRegisterWorkbook(register, rows = [], { provenance = null, note = '' } = {}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SuperDNA Project Intelligence';
  const sheet = workbook.addWorksheet(register.label.slice(0, 31));
  sheet.columns = register.columns.map(col => ({ header: col.header, key: col.key, width: Math.max(12, Math.min(44, col.header.length + 4)) }));
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF13243A' } };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const record of rows) {
    sheet.addRow(Object.fromEntries(register.columns.map(col => {
      const v = record[col.key];
      if (v === undefined || v === null) return [col.key, null];
      if (col.type === 'list') return [col.key, [].concat(v).join('; ')];
      if (col.type === 'date') return [col.key, new Date(`${v}T00:00:00Z`)];
      return [col.key, v];
    })));
  }
  register.columns.forEach((col, i) => {
    const column = sheet.getColumn(i + 1);
    if (col.type === 'date') column.numFmt = 'yyyy-mm-dd';
    if (col.type === 'enum') {
      for (let r = 2; r <= Math.max(rows.length + 1, 200); r += 1) {
        sheet.getCell(r, i + 1).dataValidation = { type: 'list', allowBlank: !col.required, formulae: [`"${col.values.join(',')}"`] };
      }
    }
  });
  const about = workbook.addWorksheet('About');
  about.columns = [{ width: 18 }, { width: 90 }];
  for (const pair of [['Register', register.id], ['Title', register.label], ['Provenance', provenance ?? 'Set on import'], ['Description', register.description], ['Note', note]]) about.addRow(pair);
  const help = workbook.addWorksheet('Instructions');
  help.columns = [{ header: 'Column', width: 36 }, { header: 'Required', width: 10 }, { header: 'Type', width: 10 }, { header: 'Allowed values / reference', width: 70 }];
  help.getRow(1).font = { bold: true };
  for (const col of register.columns) {
    help.addRow([col.header, col.required ? 'Yes' : '', col.type, col.values ? col.values.join(', ') : col.ref ? `ID of an existing ${col.ref}` : col.type === 'list' ? 'Separate with ;' : col.type === 'date' ? 'YYYY-MM-DD' : '']);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function toCsv(register, rows) {
  const quote = v => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [register.columns.map(c => quote(c.header)).join(',')];
  for (const record of rows) lines.push(register.columns.map(col => quote(col.type === 'list' ? [].concat(record[col.key] ?? []).join('; ') : String(record[col.key] ?? ''))).join(','));
  return `${lines.join('\n')}\n`;
}

export { REGISTERS };
