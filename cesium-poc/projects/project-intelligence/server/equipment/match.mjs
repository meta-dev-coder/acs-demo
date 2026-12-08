/**
 * Schedule ↔ IFC equipment MATCHING and property COMPARISON (Phase 2.5.2).
 *
 * Matching proposes, people confirm. Evidence is an identifier the element carries (IFC Tag, Name, or a configured
 * identifier property), compared exactly and then on a normalised key ("AHU-01" = "AHU 1"); the IFC class is checked
 * against the record's equipment category. Fuzzy similarity is never used. A GlobalId is never an identifier.
 *   proposed     one element, exact (high) or normalised (medium) identifier match, class compatible
 *   ambiguous    several elements carry the identifier, or the schedule repeats it: a person chooses (one or several)
 *   unmatched    no element carries it
 * A schedule row may stand for several elements (one-to-many) and an element may appear in several documents.
 *
 * Comparison runs on CONFIRMED matches and APPROVED property comparisons only; units are converted deterministically,
 * an approved tolerance applies, and a disagreement is a discrepancy: neither source is assumed right unless the
 * project's governance or an authorised decision sets precedence.
 */
import { categoryById, CATEGORIES, propertyById } from './catalogue.mjs';
import { identifierKey } from './records.mjs';
import { convert, dimensionOf } from './units.mjs';
import { valueFor } from '../requirements/rules.mjs';

const text = v => String(v ?? '').replace(/\s+/g, ' ').trim();
export const EQUIPMENT_CLASSES = new Set(CATEGORIES.flatMap(c => c.ifc));

/** Identifier evidence of an element: [{source, value}] from its attributes and the configured identifier properties. */
export function elementIdentifiers(el, md, sources) {
  const out = [];
  for (const s of sources) {
    if (s.kind === 'attribute') { const v = s.name === 'Tag' ? el.tag : s.name === 'Name' ? el.name : null; if (text(v)) out.push({ source: `IFC ${s.name}`, value: text(v) }); }
    if (s.kind === 'property') { const r = valueFor({ kind: 'property', level: 'any', pset: s.pset, name: s.name }, el, md, {}); if (r.state === 'value' && text(r.v)) out.push({ source: `${s.pset}.${s.name}`, value: text(r.v) }); }
  }
  return out;
}

/**
 * Proposals for every identifier group of the records. `models`: [{code, versionId, versionNumber, elements, metadata}].
 * `decisions`: Map(identifierKey → {status, elements:[{model, globalId}], …}) of confirmed / rejected matches.
 */
export function proposeMatches(records, models, { sources = [{ kind: 'attribute', name: 'Tag' }, { kind: 'attribute', name: 'Name' }], decisions = new Map() } = {}) {
  const index = new Map(); // identifier key → [{model, el, evidence}]
  const exact = new Map();
  for (const m of models) for (const el of m.elements) {
    if (!el.globalId) continue;
    const md = m.metadata?.elements?.[el.globalId] ?? null;
    for (const e of elementIdentifiers(el, md, sources)) {
      const k = identifierKey(e.value);
      if (!k) continue;
      const entry = { model: m.code, versionId: m.versionId, versionNumber: m.versionNumber, globalId: el.globalId, name: el.name, tag: el.tag ?? null, ifcClass: el.ifcClass, evidence: e, hasGeometry: Boolean(el.bbox) };
      (index.get(k) ?? index.set(k, []).get(k)).push(entry);
      (exact.get(e.value.toUpperCase()) ?? exact.set(e.value.toUpperCase(), []).get(e.value.toUpperCase())).push(entry);
    }
  }
  const groups = new Map();
  for (const r of records) if (r.identifierKey) (groups.get(r.identifierKey) ?? groups.set(r.identifierKey, []).get(r.identifierKey)).push(r);
  const out = [];
  for (const [key, recs] of groups) {
    const dedupe = list => [...new Map(list.map(c => [`${c.model}|${c.globalId}`, c])).values()];
    const exactC = dedupe(recs.flatMap(r => exact.get(String(r.identifier).toUpperCase()) ?? []));
    const normC = dedupe(index.get(key) ?? []);
    const cands = (exactC.length ? exactC : normC).map(c => {
      const cats = [...new Set(recs.map(r => r.category).filter(Boolean))];
      const compatible = !cats.length || cats.some(cat => !categoryById(cat)?.ifc.length || categoryById(cat).ifc.includes(c.ifcClass));
      return { ...c, basis: exactC.length ? 'exact identifier' : 'normalised identifier', classCompatible: compatible };
    });
    const dupInDoc = Object.values(recs.reduce((o, r) => ({ ...o, [r.source.docId]: (o[r.source.docId] ?? 0) + 1 }), {})).some(n => n > 1);
    const decision = decisions.get(key) ?? null;
    let status, reason;
    if (dupInDoc) { status = 'ambiguous'; reason = `the identifier ${recs[0].identifier} appears on ${recs.length} rows of the same schedule: which row is which element needs a decision`; }
    else if (!cands.length) { status = 'unmatched'; reason = 'no IFC element carries this identifier (Tag, Name or a configured identifier property)'; }
    else if (cands.length > 1) { status = 'ambiguous'; reason = `${cands.length} IFC elements carry this identifier: choose the element(s) the record describes`; }
    else if (!cands[0].classCompatible) { status = 'ambiguous'; reason = `the only element carrying it is an ${cands[0].ifcClass}, not a class expected for ${recs[0].categoryLabel}`; }
    else { status = 'proposed'; reason = `${cands[0].basis} (${cands[0].evidence.source} = "${cands[0].evidence.value}")`; }
    const f = recs.map(r => r.identifier), size = d => records.filter(r => r.source.docId === d).length;
    const common = [...new Set(f)].sort((a, b) => f.filter(x => x === b).length - f.filter(x => x === a).length || Math.max(...recs.filter(r => r.identifier === b).map(r => size(r.source.docId))) - Math.max(...recs.filter(r => r.identifier === a).map(r => size(r.source.docId))) || a.localeCompare(b))[0];
    out.push({ key, identifier: common, category: recs[0].category, records: recs.map(r => ({ id: r.id, docId: r.source.docId, fileName: r.source.fileName, ref: r.source.ref })),
      candidates: cands, status, confidence: status === 'proposed' ? (cands[0].basis === 'exact identifier' ? 'high' : 'medium') : null, reason, decision: decision ? revalidate(decision, models, index.get(key) ?? []) : null });
  }
  return out;
}

/** A stored decision checked against the current models: still valid, or needing revalidation (element gone / identifier changed). */
function revalidate(decision, models, current) {
  if (decision.status !== 'confirmed') return decision;
  const problems = [];
  for (const e of decision.elements) {
    const m = models.find(x => x.code === e.model);
    if (!m) { problems.push(`model ${e.model} is not loaded`); continue; }
    if (!m.elements.some(x => x.globalId === e.globalId)) problems.push(`${e.globalId} is not in ${e.model} V${m.versionNumber}`);
    else if (!current.some(c => c.globalId === e.globalId && c.model === e.model)) problems.push(`${e.globalId} no longer carries the identifier in ${e.model} V${m.versionNumber}`);
  }
  const changedVersion = decision.elements.some(e => { const m = models.find(x => x.code === e.model); return m && e.versionId && m.versionId !== e.versionId; });
  return { ...decision, state: problems.length ? 'requires_revalidation' : changedVersion ? 're-evaluated on a newer model version: still carries the identifier' : 'valid', problems };
}

// ---------------------------------------------------------------- comparison

/** IFC property name hints per catalogue property: proposals for the schedule ↔ model property comparison (to approve). */
export const IFC_HINTS = { airflow: /air.?flow|airflowrate|nominal.?air/i, water_flow: /water.?flow|flow.?rate|nominal.?flow/i, electrical_input_power: /power.?consumption|input.?power|electrical.?power|absorbed/i,
  motor_output_power: /motor.?power|shaft.?power|motor.?output|nominal.?output/i, voltage: /voltage/i, current: /current|flc/i, manufacturer: /^manufacturer$/i, model_number: /model.?(label|reference|number)/i,
  heating_capacity: /heating.?capacity|heat.?output/i, cooling_capacity: /cooling.?capacity/i, pump_head: /head|pump.?pressure/i, external_static_pressure: /static.?pressure|esp/i, weight: /weight|mass/i, frequency: /frequency/i };

/** One property of one record against one element: {status, schedule, model, normalised, tolerance, reason}. */
export function compareValue(record, el, md, cmp, { custom = [] } = {}) {
  const prop = propertyById(cmp.property, custom);
  const s = record.props[cmp.property];
  const schedule = s ? { raw: s.raw, unit: s.unitRaw, state: s.state } : null;
  const r = valueFor(cmp.target, el, md, {});
  const model = r.state === 'value' ? { raw: r.v, unit: r.u ?? null, source: r.source } : { state: r.state };
  const base = { property: cmp.property, label: prop?.label ?? cmp.property, schedule, model, tolerance: cmp.tolerance ?? null };
  if (cmp.status !== 'approved') return { ...base, status: 'mapping_unconfirmed', reason: 'the schedule ↔ model property comparison is not approved' };
  if (!s || s.state === 'empty') return { ...base, status: r.state === 'value' ? 'missing_schedule' : 'missing_both', reason: s?.state === 'empty' ? `the schedule leaves it ${s.empty === 'to_be_confirmed' ? 'to be confirmed' : 'empty'}` : 'not stated in the schedule' };
  if (s.state === 'unconfirmed') return { ...base, status: 'mapping_unconfirmed', reason: 'the schedule column mapping is not approved' };
  if (r.state === 'no_data') return { ...base, status: 'insufficient', reason: 'model metadata has not been extracted' };
  if (r.state !== 'value') return { ...base, status: 'missing_model', reason: `${cmp.target.pset ?? cmp.target.name}.${cmp.target.name} is not on the element` };
  if (s.state !== 'value') return { ...base, status: s.state === 'invalid' ? 'insufficient' : 'incompatible_units', reason: s.reason ?? s.state };
  if (prop?.text || !prop?.dimension) {
    const same = text(s.v).toLowerCase() === text(r.v).toLowerCase();
    return { ...base, status: same ? 'match' : 'conflict', reason: same ? 'same text' : 'different text' };
  }
  if (!r.u) return { ...base, status: 'insufficient', reason: 'the model value has no unit' };
  if (dimensionOf(r.u) !== prop.dimension) return { ...base, status: 'incompatible_units', reason: `model unit ${r.u} is not a ${prop.dimension}` };
  const m = convert(Number(r.v), r.u, prop.unit);
  if (m.n === undefined) return { ...base, status: 'incompatible_units', reason: m.incompatible };
  const tol = cmp.tolerance ?? {};
  const diff = Math.abs(m.n - s.v), allowed = Math.max(tol.abs ?? 0, ((tol.rel ?? 0) / 100) * Math.max(Math.abs(s.v), Math.abs(m.n)), 1e-9 * Math.max(1, Math.abs(s.v)));
  const normalised = { schedule: `${s.v} ${prop.unit}`, model: `${m.n} ${prop.unit}` };
  if (diff <= allowed) return { ...base, normalised, status: s.original?.unit === r.u ? 'match' : 'equivalent', reason: s.original?.unit === r.u ? 'same value' : `equal after conversion (${s.raw} ${s.unitRaw} = ${r.v} ${r.u})` };
  return { ...base, normalised, status: 'conflict', reason: `differ by ${Math.round(diff * 1000) / 1000} ${prop.unit}${tol.abs || tol.rel ? ` (tolerance ${tol.abs ? `${tol.abs} ${prop.unit}` : ''}${tol.rel ? `${tol.rel}%` : ''})` : ''}` };
}

/** Same equipment in several documents: same property compared across them; different quantities never compared. */
export function crossDocument(records, { custom = [] } = {}) {
  const byProp = {};
  for (const r of records) for (const [k, p] of Object.entries(r.props)) if (p.state === 'value') (byProp[k] ??= []).push({ record: r, p });
  const out = [];
  for (const [k, list] of Object.entries(byProp)) {
    const docs = new Set(list.map(x => x.record.source.docId));
    if (docs.size < 2) continue;
    const prop = propertyById(k, custom);
    const vals = list.map(x => ({ fileName: x.record.source.fileName, ref: x.record.source.ref, raw: x.p.raw, unit: x.p.unitRaw, v: x.p.v }));
    const agree = vals.every(v => (prop?.dimension ? Math.abs(Number(v.v) - Number(vals[0].v)) <= 1e-6 * Math.max(1, Math.abs(Number(vals[0].v))) : text(v.v).toLowerCase() === text(vals[0].v).toLowerCase()));
    const sameUnits = new Set(vals.map(v => v.unit)).size === 1;
    // free text that documents word differently (descriptions) is shown side by side, not reported as a conflict
    const wording = ['description', 'equipment_type'].includes(k);
    out.push({ property: k, label: prop?.label ?? k, values: vals, status: agree ? (sameUnits ? 'match' : 'equivalent') : wording ? 'different_wording' : 'conflict' });
  }
  // quantities that share a unit but are different properties (e.g. motor output vs electrical input) are listed, not compared
  const power = Object.keys(byProp).filter(k => propertyById(k, custom)?.dimension === 'power');
  const separate = power.length > 1 ? [{ properties: power, note: `${power.map(p => propertyById(p, custom)?.label).join(', ')} are different quantities: shown side by side, never compared or substituted.` }] : [];
  return { comparisons: out, separate };
}
