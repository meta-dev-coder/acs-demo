/**
 * `node --max-old-space-size=8192 tools/pi-vtt-migration-assessment.mjs [--metadata ARK,STRUC,ELE,HVAC] [--out <file.json>]`
 *
 * Phase 2.5.1 VTT migration assessment and performance measurement. READ-ONLY: it reads the Riverside · VTT models
 * already converted in this server's data directory (elements.json, source.ifc) and the existing VTT adapter results
 * (scenario/vtt/evidence.json). It creates no rule, run, finding or metadata file in any project, approves nothing and
 * does not change Riverside readiness. Each generic rule goes through the product's validator and engine
 * (server/requirements/rules.mjs) exactly as a PREVIEW does; nothing is sent to an AI provider.
 *
 *   --metadata  models whose metadata (types, materials, classifications, units) is extracted in memory for the
 *               rules that need it, and timed (default ARK,STRUC; HVAC is a 344 MB IFC)
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { executeRule, validateRule } from '../projects/project-intelligence/server/requirements/rules.mjs';
import { extractMetadata } from '../projects/project-intelligence/server/requirements/metadata.mjs';
import { buildCatalogue } from '../projects/project-intelligence/server/requirements/catalogue.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MODELS = join(ROOT, '.data/project-intelligence/projects/riverside-vtt/models');
const EVIDENCE = JSON.parse(readFileSync(join(ROOT, 'projects/project-intelligence/scenario/vtt/evidence.json'), 'utf8'));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const META = arg('--metadata', 'ARK,STRUC').split(',').filter(Boolean);
const OUT = arg('--out', null);

const mb = n => Math.round(n / 1e5) / 10;
let peakRss = 0;
const sampler = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 50);
const timed = async (fn) => { const t = performance.now(); const r0 = process.memoryUsage().rss; const v = await fn(); peakRss = Math.max(peakRss, process.memoryUsage().rss); return { v, ms: Math.round(performance.now() - t), rssDeltaMb: mb(process.memoryUsage().rss - r0) }; };

// ---------------------------------------------------------------- load (as the server's data cache does)
const perf = { models: {}, metadata: {}, rules: {} };
const models = [];
for (const key of readdirSync(MODELS)) {
  const dir = join(MODELS, key);
  if (!existsSync(join(dir, 'meta.json'))) continue;
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const { v, ms, rssDeltaMb } = await timed(() => JSON.parse(readFileSync(join(dir, 'elements.json'), 'utf8')));
  perf.models[meta.code] = { elements: v.elements.length, elementsJsonMb: mb(statSync(join(dir, 'elements.json')).size), sourceIfcMb: mb(statSync(join(dir, 'source.ifc')).size), loadMs: ms, rssDeltaMb };
  models.push({ code: meta.code, discipline: meta.discipline, versionId: meta.versionId, versionNumber: meta.versionNumber, elements: v.elements, metadata: null, dir });
}
const byCode = Object.fromEntries(models.map(m => [m.code, m]));
const total = models.reduce((n, m) => n + m.elements.length, 0);
console.log(`loaded ${models.length} models, ${total} elements`);

// ---------------------------------------------------------------- metadata (property indexing incl. types/materials/classifications)
for (const code of META) {
  const m = byCode[code];
  if (!m) continue;
  try {
    const bytes = readFileSync(join(m.dir, 'source.ifc'));
    const { v, ms, rssDeltaMb } = await timed(() => extractMetadata(bytes));
    m.metadata = v;
    const els = Object.values(v.elements);
    perf.metadata[code] = { ms, rssDeltaMb, elements: v.elementCount, withType: els.filter(e => e.type).length, withMaterial: els.filter(e => e.materials?.length).length, withClassification: els.filter(e => e.classifications?.length).length,
      classificationSystems: [...new Set(els.flatMap(e => (e.classifications ?? []).map(c => c.system ?? c.source ?? '?')))].slice(0, 10), units: v.units };
    console.log(`metadata ${code}: ${ms} ms`, JSON.stringify(perf.metadata[code]).slice(0, 300));
  } catch (error) { perf.metadata[code] = { error: String(error.message ?? error).slice(0, 300) }; console.log(`metadata ${code} failed: ${error.message}`); }
}

{ const { ms, rssDeltaMb, v } = await timed(() => buildCatalogue(models)); perf.catalogue = { ms, rssDeltaMb, properties: v.models.reduce((n, m) => n + m.properties.length, 0) }; }

// ---------------------------------------------------------------- the 22 VTT requirements, assessed
const req = id => EVIDENCE.requirements.find(r => r.id === `VTT-${id}`);
const vttCheck = id => EVIDENCE.checks.find(c => c.requirementId === `VTT-${id}`);
const MEP_SKIP = ['IfcBuildingStorey', 'IfcSite', 'IfcBuilding', 'IfcBuildingElementProxy'];
const p = (pset, name, level = 'any') => ({ kind: 'property', level, pset, name });
const FI = req('ELE-04').properties;
const rule = (code, title, select, checks) => ({ title, scope: { models: [code], disciplines: [] }, select: { unknownCondition: 'insufficient', ...select }, checks });

const MODEL_LEVEL = 'Model-level check (IFC header, storeys with elevation tolerance, georeferencing): the generic rule engine checks elements; these stay in the VTT adapter until a model-level rule type exists.';
const ASSESS = [
  ...['ARK', 'ELE', 'HVAC', 'STRUC'].map(c => ({ id: `${c}-01`, cls: 'specialised', why: MODEL_LEVEL })),
  ...['ARK', 'ELE', 'HVAC', 'STRUC'].map(c => ({ id: `${c}-02`, cls: 'specialised', why: `${MODEL_LEVEL} Storey NAMES alone could be a generic "in" rule on IfcBuildingStorey; the ±5 mm elevation comparison per name cannot.` })),
  ...['ARK', 'STRUC'].map(c => ({ id: `${c}-03`, cls: 'specialised', why: MODEL_LEVEL })),
  { id: 'ARK-04', cls: 'manual', why: 'Which elements form the outer envelope is a design judgement (TRUE outside, FALSE or empty inside): the generic preview reports the value distribution only.',
    rule: rule('ARK', 'IsExternal recorded (information)', { entities: req('ARK-04').elementTypes }, [{ target: p('Pset_*Common', 'IsExternal'), operator: 'in', values: [true, false], missing: 'insufficient' }]) },
  { id: 'ARK-05', cls: 'manual', why: 'FALSE or empty is allowed; whether an element is load-bearing is a structural judgement. Preview: value distribution.',
    rule: rule('ARK', 'LoadBearing recorded (information)', { entities: req('ARK-05').elementTypes }, [{ target: p('Pset_*Common', 'LoadBearing'), operator: 'in', values: [true, false], missing: 'insufficient' }]) },
  { id: 'ARK-06', cls: 'after_configuration', why: 'A generic has_classification rule (system Talo2000), once the metadata extraction (classifications) is run for the model. The preview shows the model carries no Talo2000 reference (only Uniformat, on 344 elements) and no Talo2000 property: the information is missing from the model.',
    rule: rule('ARK', 'Elements classified in Talo2000', { entities: ['*'], excludeEntities: ['IfcSpace', 'IfcOpeningElement', 'IfcBuildingStorey', 'IfcSite', 'IfcBuilding', 'IfcAnnotation', 'IfcGrid', 'IfcVirtualElement'] }, [{ target: { kind: 'classification' }, operator: 'has_classification', system: 'Talo2000', missing: 'fail' }]) },
  { id: 'ARK-07', cls: 'manual', why: 'Presence of the covering properties is a generic not_empty rule (after the property is mapped); whether the text matches the attached materials workbook is a manual comparison.',
    rule: rule('ARK', 'Space wall covering stated', { entities: ['IfcSpace'] }, [{ target: p('Pset_*Common', 'WallCovering'), operator: 'not_empty', missing: 'fail' }]) },
  { id: 'ELE-04', cls: 'supported', why: 'Five not_empty checks on FI_Komponentti over every component (all classes except spatial structure and proxies).',
    rule: rule('ELE', 'FI_Komponentti 01–05 populated', { entities: ['*'], excludeEntities: MEP_SKIP }, FI.map(n => ({ target: p('FI_Komponentti', n), operator: 'not_empty', missing: 'fail' }))) },
  { id: 'HVAC-04', cls: 'supported', why: 'Same generic rule as ELE-04 on the HVAC model.',
    rule: rule('HVAC', 'FI_Komponentti 01–05 populated', { entities: ['*'], excludeEntities: MEP_SKIP }, FI.map(n => ({ target: p('FI_Komponentti', n), operator: 'not_empty', missing: 'fail' }))) },
  ...['ELE', 'HVAC'].map(c => ({ id: `${c}-05`, cls: 'additional_data', why: 'FI_Järjestelmä is a property of IfcSystem objects, which the element extraction does not include: needs system objects extracted (additional IFC data in the platform) before a generic rule can read them.' })),
  { id: 'STRUC-04', cls: 'supported', why: 'Generic "in [TRUE, FALSE]" on Pset_*Common.IsExternal; a missing value fails.',
    rule: rule('STRUC', 'IsExternal recorded (TRUE or FALSE)', { entities: req('STRUC-04').elementTypes }, [{ target: p('Pset_*Common', 'IsExternal'), operator: 'in', values: [true, false], missing: 'fail' }]) },
  { id: 'STRUC-05', cls: 'manual', why: 'As ARK-05.',
    rule: rule('STRUC', 'LoadBearing recorded (information)', { entities: req('STRUC-05').elementTypes }, [{ target: p('Pset_*Common', 'LoadBearing'), operator: 'in', values: [true, false], missing: 'insufficient' }]) },
  { id: 'STRUC-06', cls: 'supported', why: 'Generic "in" on the IFC Name attribute with the class / name table from the specification (configured values).',
    rule: rule('STRUC', 'Element names in the Tekla class / name table', { entities: req('STRUC-06').elementTypes }, [{ target: { kind: 'attribute', name: 'Name' }, operator: 'in', values: req('STRUC-06').names.map(n => n.name), missing: 'fail' }]) },
  { id: 'STRUC-07', cls: 'after_configuration', why: 'The specification places Reference "?" on the assembly type. In the model the only IfcElementAssemblyType carries no property sets; every occurrence carries a Tekla placeholder such as "O-0(?)". Exact "?" (as written) passes none; the placeholder pattern "(?)" matches all. Which reading the specification means is a reviewer decision (clarification), and the check is phase-dependent ("until production").',
    rule: rule('STRUC', 'Assembly Reference is "?" (as written)', { entities: ['IfcElementAssembly'] }, [{ target: p('Pset_ElementAssemblyCommon', 'Reference'), operator: 'equals', value: '?', missing: 'fail' }]),
    alt: rule('STRUC', 'Assembly Reference is a "(?)" placeholder', { entities: ['IfcElementAssembly'] }, [{ target: p('Pset_ElementAssemblyCommon', 'Reference'), operator: 'pattern', pattern: '\\(\\?\\)$', missing: 'fail' }]) },
];
if (ASSESS.length !== 22 || new Set(ASSESS.map(a => a.id)).size !== 22 || !ASSESS.every(a => req(a.id))) throw new Error('the assessment must cover the 22 VTT requirements exactly');

const rows = [];
for (const a of ASSESS) {
  const r = req(a.id), v = vttCheck(a.id);
  const row = { id: `VTT-${a.id}`, title: r.title, model: r.model, vttCheckable: r.checkable, classification: a.cls, why: a.why,
    vtt: v ? { result: v.result, applicable: v.applicable, passing: v.passing, failing: v.failing, actual: v.actual, method: v.method } : null, generic: null };
  if (a.rule) {
    const valid = validateRule(a.rule);
    const m = byCode[r.model];
    // uncached = the data load is included (from the measurement above); warm = elements already in memory (server LRU)
    const t0 = performance.now();
    const out = executeRule(valid, [m], { mappings: {} });
    const ms = Math.round(performance.now() - t0);
    const t1 = performance.now(); executeRule(valid, [m], { mappings: {} }); const warmMs = Math.round(performance.now() - t1);
    const dist = {};
    if (valid.checks[0].operator === 'in') for (const x of out.results) { const k = x.result === 'pass' ? `value ${x.actual}` : x.result; dist[k] = (dist[k] ?? 0) + 1; }
    const failNames = [...new Set(out.results.filter(x => x.result === 'fail').map(x => x.actual ?? x.reason))].slice(0, 8);
    row.generic = { status: out.status, ...out.totals, ms, warmMs, metadata: Boolean(m.metadata), distribution: Object.keys(dist).length ? dist : undefined, failExamples: failNames, rule: valid };
    if (a.alt) { const alt = executeRule(validateRule(a.alt), [m], { mappings: {} }); row.genericAlternative = { title: a.alt.title, status: alt.status, ...alt.totals, rule: validateRule(a.alt) }; }
    perf.rules[a.id] = { elementsScanned: m.elements.length, selected: out.perModel[0]?.selected, ms, warmMs };
  }
  rows.push(row);
  console.log(row.id.padEnd(15), a.cls.padEnd(20), 'VTT', v ? `${v.result} ${v.applicable}/${v.passing}/${v.failing}` : '—', '| generic', row.generic ? `${row.generic.status} app ${row.generic.applicable} pass ${row.generic.passed} fail ${row.generic.failed} insuff ${row.generic.insufficient} (${row.generic.ms} ms)` : '—');
}

// All supported/after-configuration rules together, on the federated set, twice (cold-ish and warm).
const all = ASSESS.filter(a => a.rule).map(a => validateRule(a.rule));
const tAll = performance.now(); for (const r of all) executeRule(r, models, { mappings: {} }); const allMs = Math.round(performance.now() - tAll);
const tAll2 = performance.now(); for (const r of all) executeRule(r, models, { mappings: {} }); const allWarmMs = Math.round(performance.now() - tAll2);
perf.multi = { rules: all.length, federatedElements: total, ms: allMs, warmMs: allWarmMs };
clearInterval(sampler);
perf.peakRssMb = mb(peakRss); perf.heapUsedMb = mb(process.memoryUsage().heapUsed); perf.node = process.version;
const counts = rows.reduce((o, r) => ({ ...o, [r.classification]: (o[r.classification] ?? 0) + 1 }), {});
console.log('classification', counts);
console.log('perf', JSON.stringify(perf, null, 1));
if (OUT) writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), readOnly: true, federatedElements: total, classification: counts, rows, perf }, null, 2));
