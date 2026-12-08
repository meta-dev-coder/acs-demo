/**
 * Executable model rules (Phase 2.5.1): a versioned, DECLARATIVE schema with allowlisted operators, a server-side
 * validator, and a deterministic engine. Nothing here evaluates code or expressions: a rule is data, checked against
 * this schema before it is stored, and executed by the functions below only.
 *
 * Rule (schema "pi-rule/1"):
 *   { schema, id, version, title, requirementId, severity: mandatory|advisory,
 *     scope:  { models?: [code], disciplines?: [name] },
 *     select: { entities: [IfcClass | '*'], excludeEntities?: [IfcClass], conditions?: Condition, unknownCondition: insufficient|not_applicable },
 *     checks: [ Check ] (all must pass), clarifications?: [text], notes? }
 *   Target:    {kind:'property', level: instance|type|any, pset, name}   pset may contain one '*' (e.g. Pset_*Common)
 *              {kind:'quantity', qset, name} · {kind:'attribute', name: Name|LongName|ObjectType|Tag|Description|PredefinedType}
 *              {kind:'mapping', mapping: id} (a project property mapping) · {kind:'material'} · {kind:'classification'} · {kind:'entity'}
 *   Check:     {target, operator, value?, values?, min?, max?, unit?, tolerance?, uniqueScope?: model|project, pattern?,
 *               system?, dataTypes?, caseSensitive?, missing: fail|insufficient}
 *   Condition: {all: [Condition]} | {any: [Condition]} | {target, operator, value?, values?}   (depth ≤ 3, ≤ 12 leaves)
 *
 * Element results: pass · fail · insufficient (evidence missing: data not extracted, unit unknown, applicability unknown,
 * mapping not configured) · not_applicable (selected class, condition false) · error (e.g. incompatible units).
 * A missing property is a FAIL when an approved rule requires it (missing: 'fail', the default); missing SOURCE DATA
 * (no metadata extraction for a check that needs it, a model not converted) is insufficient evidence.
 */
export const RULE_SCHEMA = 'pi-rule/1';
export const OPERATORS = Object.freeze({
  exists: 'Property exists', not_empty: 'Property is not empty', equals: 'Equals', not_equals: 'Does not equal', in: 'One of the allowed values', not_in: 'None of the disallowed values',
  gt: 'Greater than', gte: 'Greater than or equal to', lt: 'Less than', lte: 'Less than or equal to', range: 'Within a range', unique: 'Unique within a scope', pattern: 'Matches a naming pattern',
  has_classification: 'Has a classification reference', has_material: 'Has material information', entity_type: 'Is one of the IFC entity types', data_type: 'Has one of the property data types',
});
const VALUE_OPS = ['exists', 'not_empty', 'equals', 'not_equals', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'range', 'unique', 'pattern', 'data_type'];
const COND_OPS = ['exists', 'not_exists', 'not_empty', 'equals', 'not_equals', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'pattern', 'has_material', 'has_classification'];
const ATTRIBUTES = ['Name', 'LongName', 'ObjectType', 'Tag', 'Description', 'PredefinedType'];
const NEEDS_METADATA_ATTR = new Set(['LongName']);
export const UNITS = Object.freeze({ m: ['length', 1], mm: ['length', 1e-3], cm: ['length', 1e-2], km: ['length', 1e3], ft: ['length', 0.3048], in: ['length', 0.0254],
  m2: ['area', 1], mm2: ['area', 1e-6], m3: ['volume', 1], l: ['volume', 1e-3], W: ['power', 1], kW: ['power', 1e3], MW: ['power', 1e6], A: ['current', 1], mA: ['current', 1e-3],
  V: ['voltage', 1], kV: ['voltage', 1e3], 'm3/s': ['flow', 1], 'l/s': ['flow', 1e-3], 'm3/h': ['flow', 1 / 3600], s: ['time', 1], min: ['time', 60], h: ['time', 3600],
  kg: ['mass', 1], g: ['mass', 1e-3], t: ['mass', 1e3], Pa: ['pressure', 1], kPa: ['pressure', 1e3], N: ['force', 1], kN: ['force', 1e3], Hz: ['frequency', 1], '°C': ['temperature', 1],
  // Phase 2.5.2 (equipment schedules). Apparent power (VA) is its own dimension: kW ↔ kVA needs a power factor, never assumed.
  'dm3/s': ['flow', 1e-3], 'l/min': ['flow', 1 / 60000], 'm3/min': ['flow', 1 / 60], MPa: ['pressure', 1e6], bar: ['pressure', 1e5], mbar: ['pressure', 100],
  VA: ['apparent_power', 1], kVA: ['apparent_power', 1e3], '%': ['ratio', 0.01], lm: ['luminous_flux', 1], K: ['temperature_kelvin', 1], rpm: ['rotational_speed', 1] });
const IFC_CLASS = /^Ifc[A-Za-z0-9]{2,60}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** Equipment schedule targets (Phase 2.5.2): catalogue property ids and equipment category ids. */
const EQ_ID = /^[a-z][a-z0-9_]{1,63}$/;

// ---------------------------------------------------------------- safe patterns

/** A restricted regular expression: bounded length, no backreferences, look-arounds or nested quantifiers. */
export function safePattern(source) {
  const s = String(source ?? '');
  if (!s || s.length > 120) throw new RuleError('a pattern is 1–120 characters');
  if (/\\[1-9]|\(\?<?[=!]|\(\?<[A-Za-z]/.test(s)) throw new RuleError('backreferences and look-arounds are not allowed in patterns');
  if (/\([^()]*[*+}][^()]*\)\s*[*+{?]/.test(s)) throw new RuleError('nested quantifiers are not allowed in patterns');
  try { return new RegExp(s); } catch (error) { throw new RuleError(`invalid pattern: ${error.message}`); }
}
export class RuleError extends Error { constructor(message) { super(message); this.code = 'INVALID_RULE'; this.status = 400; } }

// ---------------------------------------------------------------- validation

function validTarget(t, where) {
  if (!t || typeof t !== 'object') throw new RuleError(`${where}: a target is required`);
  const s = (v, n = 120) => typeof v === 'string' && v.trim() && v.length <= n;
  if (t.kind === 'property') {
    if (!['instance', 'type', 'any'].includes(t.level ?? 'any')) throw new RuleError(`${where}: level is instance, type or any`);
    if (!s(t.pset) || !s(t.name) || (t.pset.match(/\*/g) ?? []).length > 1) throw new RuleError(`${where}: a property needs a property set (at most one *) and a name`);
    return { kind: 'property', level: t.level ?? 'any', pset: t.pset.trim(), name: t.name.trim() };
  }
  if (t.kind === 'quantity') { if (!s(t.qset) || !s(t.name)) throw new RuleError(`${where}: a quantity needs a quantity set and a name`); return { kind: 'quantity', qset: t.qset.trim(), name: t.name.trim() }; }
  if (t.kind === 'attribute') { if (!ATTRIBUTES.includes(t.name)) throw new RuleError(`${where}: attribute is one of ${ATTRIBUTES.join(', ')}`); return { kind: 'attribute', name: t.name }; }
  if (t.kind === 'mapping') { if (!ID.test(t.mapping ?? '')) throw new RuleError(`${where}: a mapping id is required`); return { kind: 'mapping', mapping: t.mapping }; }
  if (['material', 'classification', 'entity'].includes(t.kind)) return { kind: t.kind };
  if (t.kind === 'equipment') { if (!EQ_ID.test(t.property ?? '')) throw new RuleError(`${where}: an equipment property id is required`); return { kind: 'equipment', property: t.property }; }
  throw new RuleError(`${where}: unknown target kind "${t.kind}"`);
}
const numberOrNull = (v, where) => { if (v === undefined || v === null || v === '') return undefined; const n = Number(v); if (!Number.isFinite(n)) throw new RuleError(`${where}: not a number`); return n; };
const valueOf = v => (typeof v === 'boolean' || typeof v === 'number' ? v : v === null || v === undefined ? undefined : String(v).slice(0, 200));

function validCheck(c, i) {
  const where = `check ${i + 1}`;
  if (!OPERATORS[c?.operator]) throw new RuleError(`${where}: operator "${c?.operator}" is not supported`);
  const target = validTarget(c.target, where);
  const op = c.operator;
  const allowed = target.kind === 'material' ? ['has_material'] : target.kind === 'classification' ? ['has_classification'] : target.kind === 'entity' ? ['entity_type'] : VALUE_OPS;
  if (!allowed.includes(op)) throw new RuleError(`${where}: "${op}" cannot be used on a ${target.kind} target`);
  const out = { target, operator: op, missing: c.missing === 'insufficient' ? 'insufficient' : 'fail' };
  if (['equals', 'not_equals'].includes(op)) { const v = valueOf(c.value); if (v === undefined) throw new RuleError(`${where}: a value is required`); out.value = v; }
  if (['in', 'not_in', 'entity_type', 'data_type'].includes(op)) {
    // A single `value` is read as a one-item list (a common way to write it); anything else must be an array.
    const list = Array.isArray(c.values) ? c.values : op === 'data_type' && Array.isArray(c.dataTypes) ? c.dataTypes : c.value !== undefined && c.value !== null && !Array.isArray(c.value) && typeof c.value !== 'object' ? [c.value] : [];
    const vs = list.map(valueOf).filter(v => v !== undefined).slice(0, 100);
    if (!vs.length) throw new RuleError(`${where}: at least one value is required`);
    if (op === 'entity_type' && !vs.every(v => IFC_CLASS.test(v))) throw new RuleError(`${where}: values are IFC entity names`);
    out.values = vs;
  }
  if (['gt', 'gte', 'lt', 'lte'].includes(op)) { const v = numberOrNull(c.value, where); if (v === undefined) throw new RuleError(`${where}: a number is required`); out.value = v; }
  if (op === 'range') { out.min = numberOrNull(c.min, where); out.max = numberOrNull(c.max, where); if (out.min === undefined && out.max === undefined) throw new RuleError(`${where}: a range needs a minimum or a maximum`); if (out.min !== undefined && out.max !== undefined && out.min > out.max) throw new RuleError(`${where}: minimum above maximum`); }
  if (['gt', 'gte', 'lt', 'lte', 'range', 'equals', 'not_equals'].includes(op)) {
    if (c.unit !== undefined && c.unit !== null && c.unit !== '') { if (!UNITS[c.unit]) throw new RuleError(`${where}: unit "${c.unit}" is not supported (${Object.keys(UNITS).join(', ')})`); out.unit = c.unit; }
    const tol = numberOrNull(c.tolerance, where); if (tol !== undefined) { if (tol < 0) throw new RuleError(`${where}: tolerance is not negative`); out.tolerance = tol; }
  }
  if (op === 'unique') out.uniqueScope = c.uniqueScope === 'project' ? 'project' : 'model';
  if (op === 'pattern') { safePattern(c.pattern); out.pattern = String(c.pattern); }
  if (op === 'has_classification') { if (c.system) out.system = String(c.system).slice(0, 80); if (c.pattern) { safePattern(c.pattern); out.pattern = String(c.pattern); } }
  if (op === 'has_material' && c.pattern) { safePattern(c.pattern); out.pattern = String(c.pattern); }
  if (c.caseSensitive === false) out.caseSensitive = false;
  return out;
}
function validCondition(c, depth = 0, count = { n: 0 }) {
  if (depth > 3) throw new RuleError('conditions are nested at most 3 deep');
  if (c?.all || c?.any) {
    const list = c.all ?? c.any;
    if (!Array.isArray(list) || !list.length || list.length > 12) throw new RuleError('a condition group has 1–12 parts');
    return { [c.all ? 'all' : 'any']: list.map(x => validCondition(x, depth + 1, count)) };
  }
  count.n += 1;
  if (count.n > 12) throw new RuleError('at most 12 conditions');
  if (!COND_OPS.includes(c?.operator)) throw new RuleError(`condition operator "${c?.operator}" is not supported`);
  const target = validTarget(c.target, 'condition');
  const out = { target, operator: c.operator };
  if (['equals', 'not_equals'].includes(c.operator)) { const v = valueOf(c.value); if (v === undefined) throw new RuleError('condition: a value is required'); out.value = v; }
  if (['in', 'not_in'].includes(c.operator)) { out.values = (c.values ?? []).map(valueOf).filter(v => v !== undefined).slice(0, 100); if (!out.values.length) throw new RuleError('condition: values are required'); }
  if (['gt', 'gte', 'lt', 'lte'].includes(c.operator)) { out.value = numberOrNull(c.value, 'condition'); if (out.value === undefined) throw new RuleError('condition: a number is required'); if (c.unit) { if (!UNITS[c.unit]) throw new RuleError(`condition: unit "${c.unit}" is not supported`); out.unit = c.unit; } }
  if (c.operator === 'pattern') { safePattern(c.pattern); out.pattern = String(c.pattern); }
  if (c.operator === 'has_classification' && c.system) out.system = String(c.system).slice(0, 80);
  return out;
}

/** The rule, normalised, or a RuleError naming what is wrong. Unknown fields are dropped. */
export function validateRule(input) {
  if (!input || typeof input !== 'object') throw new RuleError('a rule is an object');
  const title = String(input.title ?? '').trim();
  if (!title || title.length > 200) throw new RuleError('a title (1–200 characters) is required');
  // The validation target: IFC model elements (default) or equipment schedule records (Phase 2.5.2), never mixed.
  const target = input.select?.target === 'equipment' ? 'equipment' : 'ifc';
  const NAME = target === 'equipment' ? EQ_ID : IFC_CLASS;
  const entities = (input.select?.entities ?? []).map(String);
  if (!entities.length || entities.length > 30 || !entities.every(e => e === '*' || NAME.test(e))) throw new RuleError(target === 'equipment' ? 'select.entities lists 1–30 equipment categories (or *)' : 'select.entities lists 1–30 IFC entity names (or *)');
  const exclude = (input.select?.excludeEntities ?? []).map(String);
  if (!exclude.every(e => NAME.test(e))) throw new RuleError(target === 'equipment' ? 'select.excludeEntities lists equipment categories' : 'select.excludeEntities lists IFC entity names');
  const checks = Array.isArray(input.checks) ? input.checks : input.check ? [input.check] : [];
  if (!checks.length || checks.length > 10) throw new RuleError('a rule has 1–10 checks');
  const kinds = [...checks.map(c => c?.target?.kind), ...conditionTargets(input.select?.conditions ?? null).map(t => t?.kind)];
  if (target === 'equipment' && kinds.some(k => k !== 'equipment')) throw new RuleError('an equipment-schedule rule checks equipment properties only');
  if (target === 'ifc' && kinds.includes('equipment')) throw new RuleError('equipment properties are checked by an equipment-schedule rule (select.target "equipment")');
  const scope = { models: (input.scope?.models ?? []).map(String).filter(Boolean).slice(0, 40), disciplines: (input.scope?.disciplines ?? []).map(String).filter(Boolean).slice(0, 20) };
  return { schema: RULE_SCHEMA, title, requirementId: input.requirementId ? String(input.requirementId).slice(0, 80) : null, severity: input.severity === 'advisory' ? 'advisory' : 'mandatory', scope,
    select: { ...(target === 'equipment' ? { target } : {}), entities, ...(exclude.length ? { excludeEntities: exclude } : {}), ...(input.select?.conditions ? { conditions: validCondition(input.select.conditions) } : {}), unknownCondition: input.select?.unknownCondition === 'not_applicable' ? 'not_applicable' : 'insufficient' },
    checks: checks.map(validCheck), clarifications: (input.clarifications ?? []).map(x => String(x).slice(0, 1000)).filter(Boolean).slice(0, 10), notes: input.notes ? String(input.notes).slice(0, 1000) : null };
}

/** Whether a rule needs the separate metadata extraction (type-level properties, units, materials, classifications …). */
export function needsMetadata(rule) {
  const t = [...rule.checks.map(c => c.target), ...conditionTargets(rule.select.conditions)];
  return t.some(x => (x.kind === 'property' && x.level !== 'any') || ['quantity', 'material', 'classification'].includes(x.kind) || (x.kind === 'attribute' && NEEDS_METADATA_ATTR.has(x.name)))
    || rule.checks.some(c => c.unit || c.operator === 'data_type') || hasUnitCondition(rule.select.conditions);
}
const conditionTargets = c => (!c ? [] : c.all || c.any ? (c.all ?? c.any).flatMap(conditionTargets) : [c.target]);
const hasUnitCondition = c => (!c ? false : c.all || c.any ? (c.all ?? c.any).some(hasUnitCondition) : Boolean(c.unit));
export const ruleTargets = rule => [...rule.checks.map(c => c.target), ...conditionTargets(rule.select.conditions)];

// ---------------------------------------------------------------- execution

const MISSING = { state: 'missing' }, NO_DATA = { state: 'no_data' };
const isEmpty = v => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const psetMatch = (pattern, name) => (pattern.includes('*') ? new RegExp(`^${pattern.split('*').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(name) : pattern === name);
function fromSets(sets, pset, name) {
  for (const [k, props] of Object.entries(sets ?? {})) if (psetMatch(pset, k) && Object.prototype.hasOwnProperty.call(props, name)) { const p = props[name]; return p && typeof p === 'object' && 'v' in p ? { state: 'value', ...p } : { state: 'value', v: p, t: null, u: null, f: null }; }
  return null;
}

/** The value a target has on an element (with its source: instance or type), or why there is none. */
export function valueFor(target, el, md, ctx) {
  if (target.kind === 'mapping') {
    const m = ctx.mappings?.[target.mapping];
    const source = m?.sources?.find(s => s.models?.includes(ctx.code)) ?? m?.sources?.find(s => !s.models?.length);
    if (!source) return { state: 'unmapped' };
    return valueFor(source.target, el, md, ctx);
  }
  if (target.kind === 'attribute') {
    if (NEEDS_METADATA_ATTR.has(target.name)) { if (!md) return NO_DATA; const v = md.attributes?.[target.name]; return v === null || v === undefined ? MISSING : { state: 'value', v, source: 'attribute' }; }
    const key = { Name: 'name', ObjectType: 'objectType', Tag: 'tag', Description: 'description', PredefinedType: 'predefinedType' }[target.name];
    const v = el[key];
    return v === null || v === undefined ? MISSING : { state: 'value', v, source: 'attribute' };
  }
  if (target.kind === 'property') {
    if (target.level === 'any' && !md) { const r = fromSets(el.properties, target.pset, target.name); return r ? { ...r, source: 'merged (instance over type)' } : MISSING; }
    if (!md) return NO_DATA;
    if (target.level !== 'type') { const r = fromSets(md.instance, target.pset, target.name); if (r) return { ...r, source: 'instance' }; }
    if (target.level !== 'instance') { const r = fromSets(md.type?.props, target.pset, target.name); if (r) return { ...r, source: `type ${md.type.name ?? ''}`.trim() }; }
    return MISSING;
  }
  if (target.kind === 'quantity') { if (!md) return NO_DATA; const r = fromSets(md.quantities, target.qset, target.name); return r ? { ...r, source: 'quantity' } : MISSING; }
  if (target.kind === 'material') return md ? { state: 'value', v: md.materials ?? [] } : NO_DATA;
  if (target.kind === 'classification') return md ? { state: 'value', v: md.classifications ?? [] } : NO_DATA;
  if (target.kind === 'entity') return { state: 'value', v: el.ifcClass };
  if (target.kind === 'equipment') {
    // Equipment records carry their normalised properties as metadata ({v, u, t}); an unconfirmed column mapping is not evidence.
    if (!md) return NO_DATA;
    if (md.unconfirmed?.includes(target.property)) return { state: 'unconfirmed_mapping' };
    if (md.conflicting?.includes(target.property)) return { state: 'conflicting' };
    const p = md.instance?.Equipment?.[target.property];
    if (p === undefined) return MISSING;
    return { state: 'value', ...p, source: p.source ?? 'schedule' };
  }
  return MISSING;
}

const toBool = v => (typeof v === 'boolean' ? v : /^(true|\.t\.|yes|1)$/i.test(String(v)) ? true : /^(false|\.f\.|no|0)$/i.test(String(v)) ? false : v);
const same = (a, b, caseSensitive = true) => { if (typeof b === 'boolean' || typeof a === 'boolean') return toBool(a) === toBool(b); if (typeof b === 'number' && Number.isFinite(Number(a))) return Number(a) === b; return caseSensitive ? String(a) === String(b) : String(a).toLowerCase() === String(b).toLowerCase(); };
/** The numeric value in the rule's unit, or why it cannot be compared. */
function numeric(r, unit) {
  const n = typeof r.v === 'number' ? r.v : typeof r.v === 'string' && r.v.trim() !== '' && Number.isFinite(Number(r.v)) ? Number(r.v) : NaN;
  if (!Number.isFinite(n)) return { error: 'invalid', detail: `"${r.v}" is not a number` };
  if (!unit) return { n };
  const [dim, f] = UNITS[unit];
  if (!r.u) return { insufficient: `the model states no unit for ${n} (rule expects ${unit})` };
  const actual = UNITS[r.u] ?? (r.f ? null : null);
  const actualDim = UNITS[r.u]?.[0];
  if (actual && actualDim !== dim) return { mismatch: `unit ${r.u} (${actualDim}) cannot be compared with ${unit} (${dim})` };
  const factor = actual ? actual[1] : r.f;
  if (!factor) return { insufficient: `unit ${r.u} is not supported for conversion` };
  return { n: (n * factor) / f, shown: `${n} ${r.u}` };
}

function evalCheck(c, r, md, ctx) {
  if (r.state === 'no_data') return { result: 'insufficient', reason: 'the data this check needs has not been extracted from the model (run metadata extraction)' };
  if (r.state === 'unmapped') return { result: 'insufficient', reason: 'the property mapping is not configured for this model' };
  if (r.state === 'unconfirmed_mapping') return { result: 'insufficient', reason: 'the schedule column that holds this property has an unconfirmed (ambiguous or proposed) mapping' };
  if (r.state === 'conflicting') return { result: 'insufficient', reason: 'the schedules state different values for this property (a discrepancy to resolve; neither value is assumed)' };
  if (c.operator === 'has_material') {
    const ms = (r.v ?? []).filter(m => m.name);
    if (!ms.length) return { result: 'fail', reason: 'no material associated', actual: null };
    if (c.pattern) { const re = safePattern(c.pattern); if (!ms.some(m => re.test(String(m.name).slice(0, 500)))) return { result: 'fail', reason: 'no material name matches', actual: ms.map(m => m.name).join('; ') }; }
    return { result: 'pass', actual: ms.map(m => `${m.name}${m.via === 'type' ? ' (type)' : ''}`).join('; ') };
  }
  if (c.operator === 'has_classification') {
    const cs = r.v ?? [];
    const sys = c.system?.toLowerCase();
    const hits = cs.filter(x => (!sys || String(x.system ?? '').toLowerCase().includes(sys)) && (!c.pattern || safePattern(c.pattern).test(String(x.identification ?? '').slice(0, 200))));
    const shown = cs.map(x => `${x.system ?? '?'} ${x.identification ?? ''}`.trim()).join('; ') || null;
    const mats = (md?.materials ?? []).filter(m => m.name).map(m => m.name);
    return hits.length ? { result: 'pass', actual: shown } : { result: 'fail', reason: cs.length ? `classified only as ${shown}` : `no classification reference${mats.length ? ` (a material name "${mats[0]}" is not a classification)` : ''}`, actual: shown };
  }
  if (c.operator === 'entity_type') return c.values.some(v => v.toLowerCase() === String(r.v).toLowerCase()) ? { result: 'pass', actual: r.v } : { result: 'fail', reason: 'not one of the required entity types', actual: r.v };
  if (r.state === 'missing') return c.missing === 'insufficient' ? { result: 'insufficient', reason: 'property not present (rule treats this as missing evidence)' } : { result: 'fail', reason: 'property missing', actual: null };
  const v = r.v;
  if (c.operator === 'exists') return { result: 'pass', actual: v };
  if (c.operator === 'not_empty') return isEmpty(v) ? { result: 'fail', reason: v === '' || (typeof v === 'string') ? 'empty value' : 'no value', actual: v } : { result: 'pass', actual: v };
  if (isEmpty(v)) return { result: 'fail', reason: 'no value', actual: v };
  if (c.operator === 'data_type') return c.values.some(t => String(t).toUpperCase() === String(r.t).toUpperCase()) ? { result: 'pass', actual: `${v} (${r.t})` } : { result: 'fail', reason: `data type ${r.t ?? 'unknown'}`, actual: v };
  if (c.operator === 'pattern') return safePattern(c.pattern).test(String(v).slice(0, 500)) ? { result: 'pass', actual: v } : { result: 'fail', reason: 'does not match the pattern', actual: v };
  if (c.operator === 'in' || c.operator === 'not_in') { const hit = c.values.some(x => same(v, x, c.caseSensitive !== false)); return hit === (c.operator === 'in') ? { result: 'pass', actual: v } : { result: 'fail', reason: c.operator === 'in' ? 'not an allowed value' : 'a disallowed value', actual: v }; }
  if (['equals', 'not_equals'].includes(c.operator) && typeof c.value !== 'number') { const eq = same(v, c.value, c.caseSensitive !== false); return eq === (c.operator === 'equals') ? { result: 'pass', actual: v } : { result: 'fail', reason: c.operator === 'equals' ? 'different value' : 'equals the excluded value', actual: v }; }
  if (c.operator === 'unique') { const key = String(v).trim().toLowerCase(); const seen = ctx.unique.get(key) ?? []; return seen.length > 1 ? { result: 'fail', reason: `duplicate: also on ${seen.filter(x => x !== ctx.el.globalId).length} other element(s)`, actual: v } : { result: 'pass', actual: v }; }
  const num = numeric(r, c.unit);
  if (num.error) return { result: 'fail', reason: num.detail, actual: v };
  if (num.insufficient) return { result: 'insufficient', reason: num.insufficient, actual: v };
  if (num.mismatch) return { result: 'error', reason: num.mismatch, actual: `${v} ${r.u}` };
  const x = num.n, tol = c.tolerance ?? 0, shown = num.shown ?? v;
  const ok = c.operator === 'equals' ? Math.abs(x - c.value) <= tol : c.operator === 'not_equals' ? Math.abs(x - c.value) > tol : c.operator === 'gt' ? x > c.value - tol : c.operator === 'gte' ? x >= c.value - tol : c.operator === 'lt' ? x < c.value + tol : c.operator === 'lte' ? x <= c.value + tol
    : (c.min === undefined || x >= c.min - tol) && (c.max === undefined || x <= c.max + tol);
  return ok ? { result: 'pass', actual: shown } : { result: 'fail', reason: 'outside the accepted value', actual: shown };
}

/** true / false / null (unknown: a property the condition reads is missing or not extracted). */
function condition(c, el, md, ctx) {
  if (!c) return true;
  if (c.all) { let unknown = false; for (const x of c.all) { const r = condition(x, el, md, ctx); if (r === false) return false; if (r === null) unknown = true; } return unknown ? null : true; }
  if (c.any) { let unknown = false; for (const x of c.any) { const r = condition(x, el, md, ctx); if (r === true) return true; if (r === null) unknown = true; } return unknown ? null : false; }
  const r = valueFor(c.target, el, md, ctx);
  if (r.state === 'no_data' || r.state === 'unmapped' || r.state === 'unconfirmed_mapping' || r.state === 'conflicting') return null;
  if (c.operator === 'exists') return r.state === 'value';
  if (c.operator === 'not_exists') return r.state !== 'value';
  if (r.state !== 'value') return null;
  const res = evalCheck({ ...c, missing: 'fail' }, r, md, { ...ctx, unique: new Map() });
  return res.result === 'pass' ? true : res.result === 'fail' ? false : null;
}

const expectedText = c => {
  const t = c.target.kind === 'equipment' ? `${c.target.property.replace(/_/g, ' ')}` : c.target.kind === 'property' ? `${c.target.pset}.${c.target.name}${c.target.level !== 'any' ? ` (${c.target.level})` : ''}` : c.target.kind === 'attribute' ? c.target.name : c.target.kind === 'mapping' ? `mapping ${c.target.mapping}` : c.target.kind === 'quantity' ? `${c.target.qset}.${c.target.name}` : c.target.kind;
  const v = c.value !== undefined ? ` ${c.value}${c.unit ? ` ${c.unit}` : ''}` : c.values ? ` [${c.values.join(', ')}]` : c.min !== undefined || c.max !== undefined ? ` ${c.min ?? '−∞'}…${c.max ?? '∞'}${c.unit ? ` ${c.unit}` : ''}` : c.pattern ? ` /${c.pattern}/` : c.system ? ` ${c.system}` : c.uniqueScope ? ` (unique per ${c.uniqueScope})` : '';
  return `${t} ${OPERATORS[c.operator].toLowerCase()}${v}`;
};

/**
 * Executes one rule on the given models: [{code, discipline, versionId, versionNumber, elements, metadata|null}].
 * Deterministic: the same models, rule and mappings give the same results.
 */
export function executeRule(rule, models, { mappings = {} } = {}) {
  const started = Date.now();
  const inScope = models.filter(m => (!rule.scope.models.length || rule.scope.models.includes(m.code)) && (!rule.scope.disciplines.length || rule.scope.disciplines.some(d => String(m.discipline).toLowerCase() === d.toLowerCase())));
  const ents = new Set(rule.select.entities.map(e => e.toLowerCase())), excl = new Set((rule.select.excludeEntities ?? []).map(e => e.toLowerCase()));
  const metaNeeded = needsMetadata(rule);
  const selected = inScope.map(m => ({ m, els: m.elements.filter(e => (ents.has('*') || ents.has(String(e.ifcClass).toLowerCase())) && !excl.has(String(e.ifcClass).toLowerCase()) && e.globalId) }));
  // Uniqueness: values of applicable elements, per model or across the models in scope.
  const uniqueIndex = new Map();
  const results = [];
  const applicability = new Map();
  for (const { m, els } of selected) for (const el of els) {
    const md = m.metadata?.elements?.[el.globalId] ?? null;
    const ctx = { mappings, code: m.code };
    const a = condition(rule.select.conditions, el, md, ctx);
    applicability.set(`${m.code}|${el.globalId}`, a);
    if (a !== true) continue;
    rule.checks.forEach((c, i) => {
      if (c.operator !== 'unique') return;
      const r = valueFor(c.target, el, md, ctx);
      if (r.state !== 'value' || isEmpty(r.v)) return;
      const key = `${i}|${c.uniqueScope === 'project' ? '*' : m.code}|${String(r.v).trim().toLowerCase()}`;
      uniqueIndex.set(key, [...(uniqueIndex.get(key) ?? []), el.globalId]);
    });
  }
  const perModel = [];
  for (const { m, els } of selected) {
    const counts = { pass: 0, fail: 0, insufficient: 0, not_applicable: 0, error: 0 };
    for (const el of els) {
      const md = m.metadata?.elements?.[el.globalId] ?? null;
      const a = applicability.get(`${m.code}|${el.globalId}`);
      let out;
      if (a === false) out = { result: 'not_applicable', reason: 'applicability conditions not met' };
      else if (a === null) out = rule.select.unknownCondition === 'not_applicable' ? { result: 'not_applicable', reason: 'applicability could not be determined (treated as not applicable by the rule)' } : { result: 'insufficient', reason: 'applicability could not be determined: a property the conditions read is missing or not extracted' };
      else {
        const parts = rule.checks.map((c, i) => {
          const r = valueFor(c.target, el, md, { mappings, code: m.code });
          const unique = new Map(); if (c.operator === 'unique' && r.state === 'value' && !isEmpty(r.v)) unique.set(String(r.v).trim().toLowerCase(), uniqueIndex.get(`${i}|${c.uniqueScope === 'project' ? '*' : m.code}|${String(r.v).trim().toLowerCase()}`) ?? []);
          try { return { ...evalCheck(c, r, md, { mappings, code: m.code, unique, el }), source: r.source ?? null, expected: expectedText(c) }; } catch (error) { return { result: 'error', reason: error.message, expected: expectedText(c) }; }
        });
        const worst = ['error', 'fail', 'insufficient'].find(k => parts.some(p => p.result === k)) ?? 'pass';
        const p = parts.find(x => x.result === worst) ?? parts[0];
        out = { result: worst, reason: p.reason ?? null, actual: parts.map(x => x.actual).filter(x => x !== undefined && x !== null).map(String).join(' | ') || null, expected: parts.map(x => x.expected).join(' AND '), source: parts.map(x => x.source).filter(Boolean).join(', ') || null };
      }
      counts[out.result] += 1;
      results.push({ code: m.code, globalId: el.globalId, name: el.name ?? null, ifcClass: el.ifcClass, ...out });
    }
    const applicable = counts.pass + counts.fail + counts.insufficient + counts.error;
    perModel.push({ code: m.code, discipline: m.discipline, versionId: m.versionId, versionNumber: m.versionNumber, metadata: m.metadata ? `v${m.metadata.metadataVersion}` : null, selected: els.length, applicable, passed: counts.pass, failed: counts.fail,
      insufficient: counts.insufficient, notApplicable: counts.not_applicable, errors: counts.error,
      status: !els.length ? 'no_selected_elements' : !applicable ? 'no_applicable_elements' : counts.error ? 'error' : counts.fail ? 'fail' : counts.insufficient ? 'insufficient' : 'pass' });
  }
  const sum = k => perModel.reduce((s, p) => s + p[k], 0);
  const totals = { applicable: sum('applicable'), passed: sum('passed'), failed: sum('failed'), insufficient: sum('insufficient'), notApplicable: sum('notApplicable'), errors: sum('errors') };
  const status = !inScope.length ? 'no_models_in_scope' : !totals.applicable ? 'no_applicable_elements' : totals.errors ? 'error' : totals.failed ? 'fail' : totals.insufficient ? 'insufficient' : 'pass';
  return { status, totals, perModel, results, metadataNeeded: metaNeeded, metadataMissing: metaNeeded ? inScope.filter(m => !m.metadata).map(m => m.code) : [], durationMs: Date.now() - started };
}
