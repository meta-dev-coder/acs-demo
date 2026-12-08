/**
 * Equipment RECORDS from an extracted table and its mapping (Phase 2.5.2).
 *
 * A record keeps the row's ORIGINAL cells (every column, mapped or not) and its source location, and adds normalised
 * properties for APPROVED column mappings only. A value is normalised deterministically (units.mjs): the original text
 * and unit are kept beside it. Each property value has a state:
 *   value · empty (blank, "-", "TBC", "N/A": kept as written) · invalid (not a number, a range, an ambiguous separator)
 *   · unit_missing · ambiguous_unit · incompatible_unit (e.g. pump head in m for a pressure property) · unconfirmed (mapping not approved)
 * Records are not required to have every field. Nothing is filled in that the document does not state.
 */
import { createHash } from 'node:crypto';
import { categoryById, categoryFromIdentifier, categoryFromText, propertyById } from './catalogue.mjs';
import { convert, dimensionOf, parseNumber } from './units.mjs';

const text = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const sha = s => createHash('sha256').update(s).digest('hex');
/** Identifier comparison key: case, spaces and separators ignored, leading zeros of numbers dropped ("AHU-01" = "ahu 1"). */
export const identifierKey = id => (text(id) ? text(id).toUpperCase().replace(/[\s._/\\-]+/g, '').replace(/(^|\D)0+(?=\d)/g, '$1') : null);

/** One property value → {state, v?, u?, raw, unitRaw, reason?}. */
export function normaliseValue(raw, prop, column, numberFmt) {
  const out = { raw: typeof raw === 'number' ? raw : text(raw), unitRaw: column.unitText ?? null };
  if (prop.text || !prop.dimension) {
    const s = text(raw);
    const p = parseNumber(raw, numberFmt);
    if (p.empty) return { ...out, state: 'empty', empty: p.empty };
    if (prop.kind === 'count' || prop.kind === 'phase') return p.n !== undefined ? { ...out, state: 'value', v: p.n } : { ...out, state: 'invalid', reason: `"${s}" is not a number` };
    return { ...out, state: 'value', v: s };
  }
  const p = parseNumber(raw, numberFmt);
  if (p.empty) return { ...out, state: 'empty', empty: p.empty };
  if (p.n === undefined) return { ...out, state: 'invalid', reason: p.invalid };
  if (column.ambiguousUnit) return { ...out, state: 'ambiguous_unit', n: p.n, reason: column.ambiguousUnit };
  if (!column.unit) return { ...out, state: 'unit_missing', n: p.n, reason: 'the schedule states no unit for this column' };
  if (dimensionOf(column.unit) !== prop.dimension) return { ...out, state: 'incompatible_unit', n: p.n, reason: `${column.unitText ?? column.unit} is not a ${prop.dimension.replace('_', ' ')}` };
  const c = convert(p.n, column.unit, prop.unit);
  return c.n === undefined ? { ...out, state: 'incompatible_unit', n: p.n, reason: c.incompatible } : { ...out, state: 'value', v: c.n, u: prop.unit, original: { n: p.n, unit: column.unit }, ...(p.qualifier ? { qualifier: p.qualifier } : {}) };
}

/**
 * Records of a table. `mapping`: {columns: [{index, property}], category, typeColumn, status: 'approved'|'proposed'…}.
 * `doc`: {docId, fileName, version, versionNumber}. Unapproved mappings give records with original cells only.
 */
export function buildRecords(table, mapping, doc, { custom = [] } = {}) {
  const approved = mapping?.status === 'approved';
  const cols = (mapping?.columns ?? []).filter(c => c.property);
  const idCol = cols.find(c => c.property === 'identifier')?.index ?? null;
  const seen = new Map();
  return table.rows.map((row, i) => {
    const identifier = idCol !== null ? text(row.cells[table.header.findIndex(h => h.index === idCol)]) || null : null;
    const key = identifierKey(identifier);
    const occurrence = (seen.get(key) ?? 0) + 1; seen.set(key, occurrence);
    const original = Object.fromEntries(table.header.map((h, k) => [h.unitText ? `${h.label} [${h.unitText}]` : h.label, row.cells[k] ?? '']));
    const props = {};
    for (const c of cols) {
      const prop = propertyById(c.property, custom);
      const k = table.header.findIndex(h => h.index === c.index);
      if (!prop || k < 0 || c.property === 'identifier') continue;
      const v = normaliseValue(row.cells[k], prop, table.header[k], table.numberFormat);
      props[c.property] = approved ? { ...v, column: table.header[k].label } : { raw: v.raw, unitRaw: v.unitRaw, state: 'unconfirmed', column: table.header[k].label };
    }
    const typeText = mapping?.typeColumn !== null && mapping?.typeColumn !== undefined ? text(row.cells[table.header.findIndex(h => h.index === mapping.typeColumn)]) : '';
    const category = mapping?.category ?? (typeText ? categoryFromText(typeText) : null) ?? categoryFromIdentifier(identifier);
    const categorySource = mapping?.category ? 'table (approved mapping)' : typeText && categoryFromText(typeText) ? `type "${typeText}"` : categoryFromIdentifier(identifier) ? `identifier prefix of ${identifier}` : 'not established';
    return {
      id: `EQ-${sha(`${doc.docId}|${table.signature}|${key ?? `row${i}`}|${occurrence}`).slice(0, 12)}`,
      identifier, identifierKey: key, occurrence, category: category ?? null, categoryLabel: categoryById(category)?.label ?? null, categorySource,
      description: props.description?.v ?? props.equipment_type?.v ?? null,
      system: props.system?.v ?? null, location: props.location?.v ?? null,
      source: { docId: doc.docId, fileName: doc.fileName, version: doc.version, versionNumber: doc.versionNumber ?? null, table: table.name, tableId: table.id, location: table.location, ref: row.ref },
      original, props, extraction: table.layout === 'records' ? 'record layout profile' : 'table', mappingStatus: approved ? 'approved' : mapping ? 'proposed' : 'not mapped',
    };
  });
}

/** Engine metadata for a record (rule engine valueFor kind 'equipment'): values with units; unconfirmed properties named. */
export function engineMetadata(record) {
  const Equipment = {};
  for (const [k, p] of Object.entries(record.props)) {
    if (p.state === 'value') Equipment[k] = { v: p.v, u: p.u ?? null, t: 'schedule', source: `${record.source.fileName} ${refText(record.source.ref)}` };
    else if (p.state === 'invalid') Equipment[k] = { v: p.raw, u: null, t: 'schedule-invalid', source: `${record.source.fileName} ${refText(record.source.ref)}` };
    else if (['unit_missing', 'ambiguous_unit', 'incompatible_unit'].includes(p.state)) Equipment[k] = { v: p.n, u: null, t: p.state, source: p.reason };
    // empty: absent (the engine reports "missing"); the original marker ("TBC", "-") is kept on the record
  }
  return { instance: { Equipment }, unconfirmed: Object.entries(record.props).filter(([, p]) => p.state === 'unconfirmed').map(([k]) => k) };
}
export const refText = ref => [ref.sheet ? `sheet "${ref.sheet}"` : null, ref.page ? `page ${ref.page}` : null, ref.row ? `row ${ref.row}` : null, ref.line ? `line ${ref.line}` : null].filter(Boolean).join(', ');

/** Added / removed / changed records between two versions of a document (matched by identifier and occurrence). */
export function diffVersions(before, after) {
  const k = r => `${r.identifierKey ?? r.id}#${r.occurrence}`;
  const a = new Map(before.map(r => [k(r), r])), b = new Map(after.map(r => [k(r), r]));
  const out = { added: [], removed: [], changed: [], newlyPopulated: [], newlyEmpty: [], awaitingMapping: [] };
  const label = r => `${r.identifier ?? r.id}${r.occurrence > 1 ? ` (row ${r.occurrence} with this identifier)` : ''}`;
  for (const [key, r] of b) {
    const old = a.get(key);
    if (!old) { out.added.push(label(r)); continue; }
    if (Object.values(r.props).some(p => p.state === 'unconfirmed')) { out.awaitingMapping.push(label(r)); continue; } // values are not compared until the changed mapping is approved
    for (const p of new Set([...Object.keys(old.props), ...Object.keys(r.props)])) {
      const x = old.props[p], y = r.props[p];
      const has = v => v && v.state === 'value';
      if (!has(x) && has(y)) out.newlyPopulated.push({ identifier: r.identifier, property: p, value: y.raw });
      else if (has(x) && !has(y)) out.newlyEmpty.push({ identifier: r.identifier, property: p, was: x.raw });
      else if (has(x) && has(y) && String(x.v) !== String(y.v)) out.changed.push({ identifier: r.identifier, property: p, from: `${x.raw}${x.unitRaw ? ` ${x.unitRaw}` : ''}`, to: `${y.raw}${y.unitRaw ? ` ${y.unitRaw}` : ''}` });
    }
  }
  for (const [key, r] of a) if (!b.has(key)) out.removed.push(label(r));
  return out;
}

/**
 * Equipment ENTITIES for validation: the records of one piece of equipment across schedules, combined only where a
 * person confirmed that they are the same equipment (`linked` keys); otherwise, and for an identifier repeated within
 * one schedule, each record stands alone. A property stated with different values is CONFLICTING (never one chosen).
 */
export function equipmentEntities(records, linked = new Set()) {
  const groups = new Map();
  for (const r of records) { const k = r.identifierKey; (groups.get(k) ?? groups.set(k, []).get(k)).push(r); }
  const out = [];
  for (const [key, rs] of groups) {
    const docs = new Set(rs.map(r => r.source.docId));
    const dupInDoc = docs.size < rs.length;
    if (!key || dupInDoc || (docs.size > 1 && !linked.has(key))) { for (const r of rs) out.push({ id: r.id, key, identifier: r.identifier, category: r.category, records: [r], combined: false, note: !key ? 'no identifier' : dupInDoc ? 'identifier repeated in one schedule' : docs.size > 1 ? 'cross-document link not confirmed: validated per schedule' : null }); continue; }
    out.push({ id: rs.length === 1 ? rs[0].id : `EQK-${key}`, key, identifier: rs[0].identifier, category: rs.find(r => r.category)?.category ?? null, records: rs, combined: rs.length > 1, note: null });
  }
  return out;
}
const same = (a, b) => (typeof a.v === 'number' && typeof b.v === 'number' ? Math.abs(a.v - b.v) <= 1e-6 * Math.max(1, Math.abs(a.v)) : String(a.v).trim().toLowerCase() === String(b.v).trim().toLowerCase());
/** Engine metadata of an entity: one value per property when the schedules agree; conflicting / unconfirmed properties named. */
export function entityMetadata(entity) {
  const metas = entity.records.map(engineMetadata);
  const Equipment = {}, conflicting = new Set(), unconfirmed = new Set(metas.flatMap(m => m.unconfirmed));
  for (const m of metas) for (const [k, v] of Object.entries(m.instance.Equipment)) {
    if (!(k in Equipment)) { Equipment[k] = v; continue; }
    const cur = Equipment[k];
    if (cur.t !== 'schedule' && v.t === 'schedule') { Equipment[k] = v; continue; } // a stated value beats an unusable one
    if (cur.t === 'schedule' && v.t === 'schedule' && !same(cur, v)) conflicting.add(k);
  }
  for (const k of Object.keys(Equipment)) unconfirmed.delete(k);
  return { instance: { Equipment }, unconfirmed: [...unconfirmed], conflicting: [...conflicting] };
}
