/**
 * Semantic COLUMN MAPPING proposals for equipment tables (Phase 2.5.2). A proposal is evidence for a person to approve,
 * never a decision: header terms, the unit's dimension, the sample values and the table's equipment category are
 * scored per catalogue property. A unit of the wrong dimension rules a property out (a kVA column is never electrical
 * input power); several close candidates make the column AMBIGUOUS and it stays unmapped until someone decides.
 * Motor output power, electrical input power, apparent power and thermal capacity are separate properties.
 */
import { ApsError } from '../../../../shared/server/aps/oauth.mjs';
import { CATEGORIES, PROPERTIES, categoryById, categoryFromIdentifier, categoryFromText, hintScore } from './catalogue.mjs';
import { dimensionOf, parseNumber } from './units.mjs';

const text = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const GENERIC_POWER = /^(power|rating|rated power|capacity|duty|load|kw|output|electrical)$/i;

/** Up to `n` distinct non-empty sample values of a column. */
export const samplesOf = (table, index, n = 5) => [...new Set(table.rows.map(r => text(r.cells[index])).filter(Boolean))].slice(0, n);

/** The table's equipment category: from its name (sheet / title), else from identifier prefixes that agree. */
export function tableCategory(table, idIndex = null) {
  const byName = categoryFromText(table.name);
  if (byName) return { category: byName, from: `table name "${table.name}"`, confidence: 'medium' };
  if (idIndex !== null) {
    const cats = table.rows.map(r => categoryFromIdentifier(r.cells[idIndex])).filter(Boolean);
    const top = Object.entries(cats.reduce((o, c) => ({ ...o, [c]: (o[c] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] / table.rows.length >= 0.8) return { category: top[0], from: `identifier prefixes (${top[1]} of ${table.rows.length} rows)`, confidence: 'low' };
  }
  return { category: null, from: 'not established: map an equipment-type column or choose the category', confidence: null };
}

/** Deterministic proposals for every column: {columns: [{index, label, unit, samples, proposal, candidates, status, reason}], category}. */
export function proposeMapping(table, { custom = [], categoryHint = null } = {}) {
  const props = [...PROPERTIES, ...custom];
  const cols = table.header.map(h => {
    const samples = samplesOf(table, h.index);
    const values = table.rows.map(r => r.cells[h.index]).filter(v => text(v) !== '');
    const numeric = values.filter(v => parseNumber(v, table.numberFormat).n !== undefined).length / Math.max(1, values.length);
    const dim = h.unit ? dimensionOf(h.unit) : null;
    const scored = props.map(p => {
      const hint = hintScore(p, h.label);
      if (!hint) return null;
      if (dim && p.dimension && dim !== p.dimension) return null;            // a unit of another dimension rules it out
      if (dim && !p.dimension && !p.text) return null;
      if (dim && p.text && p.id !== 'identifier') return null;                 // a column with a physical unit is not free text
      if (['count', 'phase'].includes(p.kind) && values.length && numeric < 0.5) return null; // "230/1/50" is three values, not a phase count
      let score = hint * 10, why = [`header "${h.label}" matches "${p.label}"`];
      if (dim && p.dimension === dim) { score += 4; why.push(`unit ${h.unitText ?? h.unit} is a ${dim.replace('_', ' ')}`); }
      if (p.dimension && !h.unit) { score -= 2; why.push('no unit stated'); }
      if (p.text && numeric > 0.8 && p.id !== 'identifier') { score -= 6; why.push('values are numbers'); }
      if (!p.text && p.dimension && values.length && numeric < 0.5) return null; // a physical quantity needs numbers: "E60" is not a current
      if (categoryHint && p.categories.length) { if (p.categories.includes(categoryHint)) { score += 2; why.push(`expected for ${categoryById(categoryHint)?.label}`); } else { score -= 4; why.push(`not usually stated for ${categoryById(categoryHint)?.label}`); } }
      return { property: p.id, score, reason: why.join('; ') };
    }).filter(Boolean).sort((a, b) => b.score - a.score);
    // A bare "Power (kW)" could be input, motor output or thermal: several kinds with no qualifier.
    if (dim === 'power' && GENERIC_POWER.test(h.label.trim())) {
      return { index: h.index, label: h.label, unit: h.unit, unitText: h.unitText, samples, proposal: null, status: 'ambiguous', candidates: props.filter(p => p.dimension === 'power').map(p => ({ property: p.id, score: 0, reason: 'same unit, different meaning' })),
        reason: `"${h.label}" in ${h.unitText ?? h.unit} could be electrical input power, motor output power or a heating / cooling capacity: they are different quantities. Decide which, from the document or its author.` };
    }
    if (h.ambiguousUnit) return { index: h.index, label: h.label, unit: null, unitText: h.unitText, samples, proposal: scored[0]?.property ?? null, status: 'ambiguous', candidates: scored, reason: `ambiguous unit: ${h.ambiguousUnit}` };
    if (!scored.length || scored[0].score < 8) return { index: h.index, label: h.label, unit: h.unit, unitText: h.unitText, samples, proposal: null, status: 'unmapped', candidates: scored, reason: scored.length ? 'weak evidence only' : 'no catalogue property fits: kept as an original (unmapped) column; a custom project property can be defined' };
    const close = scored.filter(s => s.score >= scored[0].score - 3);
    if (close.length > 1) return { index: h.index, label: h.label, unit: h.unit, unitText: h.unitText, samples, proposal: null, status: 'ambiguous', candidates: scored, reason: `several properties fit about equally: ${close.map(c => c.property).join(', ')}` };
    return { index: h.index, label: h.label, unit: h.unit, unitText: h.unitText, samples, proposal: scored[0].property, status: 'proposed', candidates: scored, reason: scored[0].reason };
  });
  // One identifier column: the best identifier candidate whose values are unique and identifier-like.
  const idCols = cols.filter(c => c.proposal === 'identifier' || c.candidates.some(x => x.property === 'identifier'));
  for (const c of cols) if (c.proposal === 'identifier' && idCols.length > 1 && c !== idCols.find(x => x.proposal === 'identifier')) { c.proposal = null; c.status = 'ambiguous'; c.reason = 'another column is proposed as the identifier'; }
  const idIndex = cols.find(c => c.proposal === 'identifier')?.index ?? null;
  const cat = categoryHint ? { category: categoryHint, from: 'given', confidence: 'medium' } : tableCategory(table, idIndex);
  const typeColumn = cols.find(c => c.proposal === 'equipment_type')?.index ?? null;
  return { columns: cols, identifierColumn: idIndex, category: cat, typeColumn };
}

/** Re-scores with the table category once it is known (a category changes which properties are expected). */
export function proposeWithCategory(table, opts = {}) {
  const first = proposeMapping(table, opts);
  return first.category.category && !opts.categoryHint ? { ...proposeMapping(table, { ...opts, categoryHint: first.category.category }), category: first.category } : first;
}

/**
 * Validates a mapping decision from a person (or a stored template) against the table and the catalogue.
 * {columns: [{index, property|null}], category?: id|null, typeColumn?: index|null} → normalised, or an error.
 */
export function validMapping(table, input, { custom = [] } = {}) {
  const err = m => new ApsError('INVALID_MAPPING', 400, `Mapping refused: ${m}`);
  const props = new Map([...PROPERTIES, ...custom].map(p => [p.id, p]));
  const columns = (input?.columns ?? []).map(c => ({ index: Number(c.index), property: c.property ? String(c.property) : null }));
  for (const c of columns) {
    const h = table.header.find(x => x.index === c.index);
    if (!h) throw err(`column ${c.index} does not exist`);
    if (!c.property) continue;
    const p = props.get(c.property);
    if (!p) throw err(`"${c.property}" is not a catalogue or project property`);
    const dim = h.unit ? dimensionOf(h.unit) : null;
    if (dim && p.dimension && dim !== p.dimension) throw err(`column "${h.label}" is in ${h.unitText ?? h.unit} (${dim}); "${p.label}" is a ${p.dimension}`);
  }
  const used = columns.filter(c => c.property).map(c => c.property);
  const dup = used.find((p, i) => used.indexOf(p) !== i);
  if (dup) throw err(`"${dup}" is mapped to more than one column`);
  if (!used.includes('identifier')) throw err('one column must be the equipment identifier');
  const category = input.category ? String(input.category) : null;
  if (category && !CATEGORIES.some(c => c.id === category)) throw err(`unknown equipment category "${category}"`);
  const typeColumn = input.typeColumn === null || input.typeColumn === undefined || input.typeColumn === '' ? null : Number(input.typeColumn);
  if (typeColumn !== null && !table.header.some(h => h.index === typeColumn)) throw err('the type column does not exist');
  return { columns, category, typeColumn };
}
