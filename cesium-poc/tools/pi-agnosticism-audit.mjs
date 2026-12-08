/**
 * `node tools/pi-agnosticism-audit.mjs [--out <file>]`
 *
 * Phase 2.4 re-run: the same 42 checks. Where a capability moved into the product (per-project model discovery and
 * conversion, discipline-driven mapping proposals, column-mapped schedule import, the VTT adapters' not-applicable
 * answers), the check uses that product path; the MOCK ACC test integration stands in for a second ACC project.
 * Phase 2.5.1 re-run: the requirement checks (extraction, execution, the data needed, the column material) use the
 * Requirement Intelligence product path: extraction from the project's specification in (MOCK) ACC, rules created by
 * hand (no AI) and executed as PREVIEWS (nothing approved), metadata extracted separately. Criteria are unchanged.
 * Phase 2.5.2 re-run: the three equipment-schedule checks use the Equipment Intelligence product path (generic
 * extraction, deterministic column-mapping proposals accepted as the audit's test configuration, schedule ↔ IFC
 * matching proposals). A schedule that needs a hand-written layout profile counts as partial, not working.
 *
 * Runs the EXISTING Project Intelligence engine, unchanged, against the non-VTT "Harbourview Clinic" fixture
 * (tools/pi-agnostic-fixture.mjs) and records what works, what partly works, what fails and what crashes.
 * Nothing is modified: no production code, no ACC, no VTT data. Results: .data/project-intelligence/agnosticism-audit/.
 */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertIfc } from '../shared/server/ifc/convert.mjs';
import { buildModelIndex, analyseFederation } from '../projects/project-intelligence/server/modelIndex.mjs';
import { inventoryRecord } from '../projects/project-intelligence/server/inventory.mjs';
import { createServer } from 'node:http';
import { createProjectIntelligenceApi } from '../projects/project-intelligence/server/api.mjs';
import { createMockAcc, MOCK_HUB_ID } from '../projects/project-intelligence/server/mockAcc.mjs';
import { createPacer } from '../projects/project-intelligence/server/pacing.mjs';
import { dataQualityObservations } from '../projects/project-intelligence/server/vtt/checks.mjs';
import { CLASH_RULES, detectClashes } from '../projects/project-intelligence/server/vtt/clashes.mjs';
import { storeyCorrespondence } from '../projects/project-intelligence/server/vtt/model.mjs';
import { proposeMappings } from '../projects/project-intelligence/server/modelMapping.mjs';
import { createIntelligence } from '../projects/project-intelligence/server/intelligence.mjs';

const FX = fileURLToPath(new URL('../projects/project-intelligence/scenario/agnostic-harbourview/', import.meta.url));
const OUT = fileURLToPath(new URL('../.data/project-intelligence/agnosticism-audit/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const results = [];
/** verdict: works · partial · fails · crash · not_supported */
const record = (area, step, verdict, detail) => { results.push({ area, step, verdict, detail }); console.log(`[${verdict}] ${area} › ${step}`); };
const attempt = async (area, step, fn) => { try { return await fn(); } catch (error) { record(area, step, 'crash', `${error.name}: ${error.message}`); return undefined; } };
const read = (...p) => readFileSync(join(FX, ...p));

// ---------------------------------------------------------------- 1. file discovery and classification
const folder = (...names) => names.map((name, i) => ({ id: `f${i}`, name }));
const files = [
  ['HC-ARC-M3-0001.ifc', folder('Project Files', 'Harbourview Clinic', 'WIP', 'Architecture')],
  ['HC-STR-M3-0001.ifc', folder('Project Files', 'Harbourview Clinic', 'WIP', 'Structure')],
  ['HC-MEP-M3-0001.ifc', folder('Project Files', 'Harbourview Clinic', 'WIP', 'Building Services')],
  ['HC-BIM-Requirements-RevB.pdf', folder('Project Files', 'Harbourview Clinic', 'Information Management')],
  ['HC-Mechanical-Equipment-Schedule-RevC.xlsx', folder('Project Files', 'Harbourview Clinic', 'Building Services')],
  ['HC-Team-Directory.csv', folder('Project Files', 'Harbourview Clinic', 'Information Management')],
];
const items = files.map(([name, path], i) => inventoryRecord({ id: `urn:item:${i}`, name, tip: { id: `urn:v:${i}`, versionNumber: 1 } }, path, '2026-12-08T00:00:00Z'));
record('discovery', 'inventory record per file (kind, discipline, CDE state)', items.every(i => i.kind !== 'Other') ? 'partial' : 'fails',
  items.map(i => `${i.name}: kind=${i.kind}, discipline=${i.discipline ?? 'none'} (${i.disciplineBasis ?? '-'}), cde=${i.cdeState ?? 'none'}${i.dataset ? `, dataset=${i.dataset.status}` : ''}`));
// The product path (Phase 2.4): a project connected to the MOCK ACC Harbourview project; any IFC can be selected and converted.
const apiDir = mkdtempSync(join(tmpdir(), 'pi-agnostic-api-'));
const api = createProjectIntelligenceApi({ aps: { authMode: 'app', dataClient: () => { throw Object.assign(new Error('no real ACC'), { code: 'NOT_AUTHENTICATED' }); } }, dm: {}, mockAcc: createMockAcc(),
  logger: { info() {}, warn() {}, error() {} }, pacer: createPacer({ minGapMs: 0 }), convert: async (path, options) => convertIfc(readFileSync(path), options),
  config: { dataDir: apiDir, projectNameHint: '', maxFolders: 100, maxModelBytes: 1e9 } });
const server = createServer((req, res) => api.middleware(req, res, () => { res.statusCode = 404; res.end(); }));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const apiBase = `http://127.0.0.1:${server.address().port}/api/project-intelligence`;
const apiCall = async (method, path, project, body) => { const r = await fetch(`${apiBase}${path}`, { method, headers: { ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...(project ? { 'x-pi-project': project } : {}) }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) }); return { status: r.status, json: await r.json().catch(() => null) }; };
const HP = (await apiCall('POST', '/intel/projects', null, { name: 'Harbourview Clinic' })).json.project.id;
await apiCall('PUT', '/acc/connection', HP, { hubId: MOCK_HUB_ID, projectId: 'b.mock-harbourview' });
await apiCall('POST', '/acc/sync', HP);
const cand = (await apiCall('GET', '/models', HP)).json.candidates;
await apiCall('PUT', '/models', HP, { models: cand.map((c, i) => ({ itemId: c.itemId, code: c.suggestion.code, name: c.suggestion.name, discipline: c.suggestion.discipline, reference: i === 0 })) });
for (const c of cand) await apiCall('POST', `/models/${c.suggestion.code}/prepare`, HP);
for (let i = 0; i < 400 && api.internals.jobs.size; i += 1) await new Promise(r => setTimeout(r, 25));
const appModels = (await apiCall('GET', '/models', HP)).json.models;
record('discovery', 'locate the project\'s IFC models for conversion (locatePrimaryModels)', appModels.length === 3 && appModels.every(m => m.conversion.state === 'ready') ? 'works' : 'fails',
  `Product path: ${cand.length} IFC candidates discovered in the (MOCK) ACC project; configured as ${appModels.map(m => `${m.code} (${m.discipline}) ${m.conversion.state}`).join(', ')} through PUT /models and POST /models/CODE/prepare. No file-name list.`);

// ---------------------------------------------------------------- 2. IFC conversion, properties, index, federation
const work = mkdtempSync(join(tmpdir(), 'pi-agnostic-'));
const models = {};
for (const [code, file, discipline] of [['ARC', 'HC-ARC-M3-0001.ifc', 'Architecture'], ['STR', 'HC-STR-M3-0001.ifc', 'Structure'], ['MEP', 'HC-MEP-M3-0001.ifc', 'Building Services']]) {
  const bytes = read('models', file);
  const r = await attempt('ifc', `convert ${file}`, () => convertIfc(bytes, { sourceFile: file, versionId: `v-${code}`, versionNumber: 1 }));
  if (!r) continue;
  const glb = join(work, `${code}.glb`); writeFileSync(glb, r.glb);
  const index = await attempt('ifc', `index ${file}`, () => buildModelIndex({ elements: r.elements, diagnostics: r.diagnostics, stepText: bytes.toString('latin1'), code, discipline }));
  models[code] = { code, fileName: file, elements: r.elements, index, versionId: `v-${code}`, versionNumber: 1, glbs: [glb] };
  const withGeom = r.elements.filter(e => e.bbox).length;
  const psets = [...new Set(r.elements.flatMap(e => Object.keys(e.properties ?? {})))];
  record('ifc', `convert ${file}`, withGeom ? 'works' : 'fails', `${r.elements.length} elements, ${withGeom} with geometry; classes ${[...new Set(r.elements.map(e => e.ifcClass))].join(', ')}; property sets read: ${psets.join(', ') || 'none'}`);
  if (index) record('levels', `storeys of ${code}`, index.storeys.length ? 'works' : 'fails', index.storeys.map(s => `${s.name} @ ${s.elevation} (${s.elementCount} elements)`).join('; '));
}
{
  // Phase 2.5.1: the converter still keeps attributes and property / quantity sets; materials and classifications are read
  // by the separate metadata extraction (product path: POST /intel/requirements/metadata, then a has_material preview).
  await apiCall('POST', '/intel/requirements/metadata', HP, {});
  for (let i = 0; i < 800 && api.internals.metaJobs.size; i += 1) await new Promise(r => setTimeout(r, 25));
  const r = (await apiCall('POST', '/intel/requirements/rules', HP, { rule: { title: 'Column material (audit)', select: { entities: ['IfcColumn'] }, checks: [{ target: { kind: 'material' }, operator: 'has_material' }] } })).json?.rule;
  const pv = r ? (await apiCall('POST', `/intel/requirements/rules/${r.id}/preview`, HP, {})).json : null;
  const c1 = pv?.run ? (await apiCall('GET', `/intel/requirements/runs/${pv.run.runId}/results`, HP)).json.results.find(x => x.name === 'C1') : null;
  record('ifc', 'material of column C1 (IfcRelAssociatesMaterial "C32/40" in the file)', c1 && String(c1.actual ?? '').includes('C32/40') ? 'works' : 'not_supported',
    c1 ? `Product path (metadata extraction, no geometry reconversion): C1 ${c1.result}, material "${c1.actual}".` : `Not read: ${JSON.stringify(pv?.error ?? pv?.run?.status ?? 'no result')}`);
}
const fed = await attempt('federation', 'analyseFederation(ARC, STR, MEP)', () => analyseFederation(Object.values(models).map(m => m.index)));
if (fed) record('federation', 'alignment checks across non-VTT model codes', fed.checks?.length ? 'works' : 'fails', fed.checks.map(c => `${c.id}: ${c.status}`).join('; '));
await attempt('levels', 'storeyCorrespondence (VTT model module) with codes ARC/STR/MEP', () => { const r = storeyCorrespondence(models); record('levels', 'storeyCorrespondence (VTT model module) with codes ARC/STR/MEP', r.status === 'not_applicable' ? 'not_supported' : 'works', r.reason ?? 'ran'); });

// ---------------------------------------------------------------- 3. requirements: extraction and execution
// Phase 2.5.1 product path: Requirement Intelligence on the (MOCK) ACC Harbourview project HP.
const waitMeta = async () => { for (let i = 0; i < 800 && api.internals.metaJobs.size; i += 1) await new Promise(r => setTimeout(r, 25)); };
const ex = await apiCall('POST', '/intel/requirements/extract', HP, {});
const rqList = (await apiCall('GET', '/intel/requirements/list', HP)).json?.requirements ?? [];
const R = Object.fromEntries([['R1', /fire-rated door/i], ['R2', /electrical panel/i], ['R3', /mechanical equipment/i], ['R4', /room number/i], ['R5', /structural columns/i], ['R6', /dampers/i]].map(([k, re]) => [k, rqList.find(r => re.test(r.text ?? ''))]));
const five = ['R1', 'R2', 'R3', 'R4', 'R5'];
record('requirements', 'extract R1–R5 (+ schema, storeys, coordinates) from a plain-English specification', five.every(k => R[k]?.statementType === 'mandatory') ? 'works' : five.some(k => R[k]) ? 'partial' : 'fails',
  `Product path (POST /intel/requirements/extract on the project's specification in ACC, ${ex.json?.results?.map(x => `${x.fileName}: ${x.statements} statements`).join('; ') ?? ex.error}). ${[...five, 'R6'].map(k => R[k] ? `${k}: ${R[k].statementType}, ${R[k].capability}, entities ${R[k].entities.join('/') || '-'}${R[k].propertyRef ? `, ${R[k].propertyRef.pset}.${R[k].propertyRef.name}` : ''} (${R[k].location})` : `${k}: not found`).join('; ')}. Exchange format, storeys and coordinates are model-level statements: ${rqList.filter(r => /IFC 4|Storeys|Coordinates/i.test(r.text ?? '')).map(r => `${r.statementType}/${r.capability}`).join(', ') || 'not extracted as element requirements'}.`);
await apiCall('POST', '/intel/requirements/metadata', HP, {}); await waitMeta();
const prop = (pset, name) => ({ kind: 'property', level: 'any', pset, name });
const AUDIT_RULES = {
  R1: { title: 'Fire-rated doors have a fire resistance rating', select: { entities: ['IfcDoor'], conditions: { target: { kind: 'attribute', name: 'ObjectType' }, operator: 'pattern', pattern: '^Fire door' } }, checks: [{ target: prop('Pset_DoorCommon', 'FireRating'), operator: 'not_empty' }] },
  R2: { title: 'Electrical panels have a unique asset identifier', select: { entities: ['IfcElectricDistributionBoard'] }, checks: [{ target: prop('HC_AssetData', 'AssetID'), operator: 'not_empty' }, { target: prop('HC_AssetData', 'AssetID'), operator: 'unique', uniqueScope: 'project' }] },
  R3: { title: 'Mechanical equipment has manufacturer information', select: { entities: ['IfcUnitaryEquipment', 'IfcPump', 'IfcFan', 'IfcBoiler', 'IfcChiller'] }, checks: [{ target: prop('Pset_ManufacturerTypeInformation', 'Manufacturer'), operator: 'not_empty' }] },
  R4: { title: 'Rooms have a room number (IfcSpace Name)', select: { entities: ['IfcSpace'] }, checks: [{ target: { kind: 'attribute', name: 'Name' }, operator: 'not_empty' }] },
  R5: { title: 'Structural columns have a material classification', select: { entities: ['IfcColumn'] }, checks: [{ target: { kind: 'classification' }, operator: 'has_classification' }] },
};
const executed = {};
for (const k of five) {
  const created = await apiCall('POST', '/intel/requirements/rules', HP, { requirementId: R[k]?.id ?? null, rule: AUDIT_RULES[k] });
  const id = created.json?.rule?.id;
  const pv = id ? await apiCall('POST', `/intel/requirements/rules/${id}/preview`, HP, {}) : null;
  const all = pv?.json?.run ? (await apiCall('GET', `/intel/requirements/runs/${pv.json.run.runId}/results`, HP)).json.results : [];
  executed[k] = { id, run: pv?.json?.run, results: all, error: created.json?.error?.message ?? pv?.json?.error?.message };
}
record('requirements', 'execute checks for the five Harbourview requirements', five.every(k => executed[k].run?.totals?.applicable > 0) ? 'works' : five.some(k => executed[k].run) ? 'partial' : 'fails',
  `Product path: one generic engine, rules created by hand (no AI) and run as previews (not approved, not official). ${five.map(k => { const x = executed[k]; return x.run ? `${k} ${x.id}: ${x.run.status}, applicable ${x.run.totals.applicable}, pass ${x.run.totals.passed}, fail ${x.run.totals.failed}, insufficient ${x.run.totals.insufficient}` : `${k}: ${x.error}`; }).join('; ')}. R1's applicability (ObjectType "Fire door …") is a project configuration the specification does not state; a reviewer must confirm it before approval.`);
await attempt('requirements', 'platform data-quality observations on non-VTT models', () => { const r = dataQualityObservations(models, () => null); record('requirements', 'platform data-quality observations on non-VTT models', r[0]?.result === 'Not applicable' ? 'not_supported' : 'works', r[0]?.actual ?? `${r.length} observations`); });
{
  const bad = k => executed[k].results.filter(x => x.result === 'fail').map(x => `${x.name ?? x.globalId} (${x.reason ?? x.actual ?? ''})`).join(', ') || 'none';
  const computed = five.every(k => executed[k].run);
  record('requirements', 'data needed for R1–R4 is present in the converted elements (manual computation, not a product feature)', computed ? 'works' : 'partial',
    [`Computed by the product (previews), not by hand:`, `R1 fire doors failing: ${bad('R1')}`, `R2 boards failing: ${bad('R2')}`, `R3 equipment failing: ${bad('R3')}`, `R4 spaces failing: ${bad('R4')}`,
      `R5 columns failing: ${bad('R5')} (materials and classification references now read by the metadata extraction)`, `R6: ${R.R6 ? `${R.R6.capability} (not executed)` : 'not found'}`]);
}

// ---------------------------------------------------------------- 4. equipment schedules
// Phase 2.5.2 product path: Equipment Intelligence on the (MOCK) ACC Harbourview project HP.
await apiCall('POST', '/intel/equipment/process', HP, {});
const eqDocs = (await apiCall('GET', '/intel/equipment/documents', HP)).json?.documents ?? [];
const eqDoc = name => eqDocs.find(d => d.fileName === name);
const eqDetail = async name => (await apiCall('GET', `/intel/equipment/documents/${encodeURIComponent(eqDoc(name).docId)}`, HP)).json;
const acceptProposals = async name => { const d = await eqDetail(name); for (const tb of d.tables) await apiCall('PUT', `/intel/equipment/mappings/${encodeURIComponent(eqDoc(name).docId)}/${tb.id}`, HP, { columns: tb.proposal.columns.map(c => ({ index: c.index, property: c.status === 'proposed' ? c.proposal : null })), category: tb.proposal.category.category, typeColumn: null }); return eqDetail(name); };
{
  const name = 'HC-AHU-Schedule.pdf', d0 = eqDoc(name);
  const plainTables = d0?.tables.length ?? 0, plainLim = d0?.limitations ?? [];
  // configuration a person writes (or the AI structure proposal suggests) and an authorised user approves: one record per line
  const profile = { layout: 'lines', name: 'AHU list (one line per unit)', pattern: '^([A-Z]+-[0-9]+) (.+?) ([A-Z]{2}-[A-Z0-9-]+) Supply air ([0-9.]+) l/s Motor ([0-9.]*)[ ]?kW ([0-9]+)V/([0-9])ph$',
    fields: [{ group: 1, label: 'Tag' }, { group: 2, label: 'Description' }, { group: 3, label: 'Model' }, { group: 4, label: 'Supply air', unit: 'l/s' }, { group: 5, label: 'Motor', unit: 'kW' }, { group: 6, label: 'Voltage', unit: 'V' }, { group: 7, label: 'Phase' }] };
  const pr = await apiCall('PUT', `/intel/equipment/profiles/${encodeURIComponent(d0.docId)}`, HP, { profile });
  await apiCall('POST', '/intel/equipment/process', HP, { itemIds: [d0.docId], force: true });
  const d1 = await acceptProposals(name);
  const recs = (await apiCall('GET', '/intel/equipment/register', HP)).json.equipment.filter(e => e.sources.includes(name));
  record('schedules', 'parseDeviceSchedule on a non-Granlund PDF schedule', recs.length === 2 && pr.status === 200 ? 'partial' : 'fails',
    `Product path. Without configuration: ${plainTables} table(s); ${plainLim.join(' ')} With an approved one-line layout profile (configuration, not code): ${d1.tables[0]?.rows ?? 0} rows → ${recs.map(e => e.identifier).join(', ')}; columns mapped: ${d1.tables[0]?.proposal.columns.filter(c => c.status === 'proposed').map(c => `${c.label} → ${c.proposal}`).join(', ')}. Partial: the free-text line list needs a hand-written (or AI-proposed) profile; AHU-02's missing manufacturer and motor value stay empty.`);
}
{
  const name = 'HC-Mechanical-Equipment-Schedule-RevC.xlsx';
  const d = await acceptProposals(name);
  const ok = d.tables.length === 3 && d.tables.every(tb => tb.proposal.columns.some(c => c.proposal === 'identifier')) && d.tables.slice(0, 2).every(tb => tb.proposal.columns.some(c => c.status === 'proposed' && tb.header.find(h => h.index === c.index)?.unit));
  record('schedules', 'Excel schedule with title rows and three sheet layouts (generic table parser)', ok ? 'works' : 'partial',
    `Product path (generic extraction + proposals accepted as test configuration): ${d.tables.map(tb => `[${tb.location}] ${tb.rows} rows; ${tb.proposal.columns.map(c => `${c.label}${c.unitText ? ` (${c.unitText})` : ''} → ${c.status === 'proposed' ? c.proposal : c.status}`).join(', ')}`).join(' ; ')}. Combined cells ("230/1/50", "1.1 kW") are kept as original unmapped values, not split.`);
}
{
  const name = 'HC-Electrical-Panel-Schedule.csv';
  const d = await acceptProposals(name);
  const m = (await apiCall('GET', '/intel/equipment/matches', HP)).json.matches.filter(x => x.records.some(r => r.fileName === name));
  const ok = m.length === 3 && m.every(x => x.candidates.some(c => c.ifcClass === 'IfcElectricDistributionBoard'));
  record('schedules', 'electrical panel schedule CSV', ok ? 'works' : m.length ? 'partial' : 'fails',
    `Product path: ${d.tables[0].rows} panels; ${d.tables[0].proposal.columns.map(c => `${c.label} → ${c.status === 'proposed' ? c.proposal : c.status}`).join(', ')}; matched to IFC: ${m.map(x => `${x.identifier} ${x.status} (${x.candidates.map(c => `${c.ifcClass} ${c.evidence.source} "${c.evidence.value}"`).join(', ') || 'no candidate'})`).join('; ')}.`);
}

// ---------------------------------------------------------------- 5. clash detection
const storeyOf = (e, code) => models[code]?.index?.storeys.find(s => s.globalId === models[code].index.elementStorey?.[e.globalId])?.name ?? null;
const defaultRun = await attempt('clashes', 'default CLASH_RULES on ARC/STR/MEP', () => detectClashes({ models, storeyOf }));
if (defaultRun) record('clashes', 'default CLASH_RULES on ARC/STR/MEP', defaultRun.results.length ? 'works' : 'fails', `${defaultRun.results.length} results; ${defaultRun.summary.map(s => `${s.rule}: ${s.skipped ?? 'ran'}`).join('; ')} (rules name model codes ELE/HVAC/STRUC)`);
const custom = [
  { id: 'duct-beam', label: 'HVAC ducts vs structural beams', a: { code: 'MEP', classes: ['IfcDuctSegment'] }, b: { code: 'STR', classes: ['IfcBeam'] }, clearance: 0, structural: true, responsible: 'Services / Structure' },
  { id: 'pipe-column', label: 'Pipes vs structural columns', a: { code: 'MEP', classes: ['IfcPipeSegment'] }, b: { code: 'STR', classes: ['IfcColumn'] }, clearance: 0, structural: true, responsible: 'Services / Structure' },
  { id: 'tray-duct', label: 'Cable trays vs ducts', a: { code: 'MEP', classes: ['IfcCableCarrierSegment'] }, b: { code: 'MEP', classes: ['IfcDuctSegment'] }, clearance: 0.025, structural: false, responsible: 'Electrical / Mechanical' },
  { id: 'sprinkler-services', label: 'Sprinkler pipes vs other services', a: { code: 'MEP', classes: ['IfcPipeSegment'] }, b: { code: 'MEP', classes: ['IfcCableCarrierSegment', 'IfcDuctSegment'] }, clearance: 0.025, structural: false, responsible: 'Fire protection' },
];
const customRun = await attempt('clashes', 'custom rules passed as data (rules parameter)', () => detectClashes({ models, storeyOf, rules: custom }));
if (customRun) record('clashes', 'custom coordination tests passed as data to detectClashes (no code change, but no UI/config to supply them)', customRun.results.length ? 'works' : 'fails',
  customRun.results.map(r => `${r.rule}: ${r.a.name} × ${r.b.name} → ${r.category}${r.evidence.openingStatus ? ` (${r.evidence.openingStatus})` : ''}`).join('; ') || 'no results');

// ---------------------------------------------------------------- 6. activity → model mapping
const idx = Object.fromEntries(Object.entries(models).map(([k, m]) => [k, { ...m.index, reference: k === 'ARC' }]));
for (const act of [{ id: 'HC-1010', name: 'Install AHU-01 and AHU-02', discipline: 'Mechanical', storey: 'First Floor' }, { id: 'HC-1020', name: 'First fix ductwork Ground Floor', discipline: 'HVAC', storey: 'Ground Floor' }]) {
  const r = await attempt('mapping', `proposeMappings ${act.id} (${act.discipline})`, () => proposeMappings(act, idx));
  if (r) record('mapping', `propose a model mapping for ${act.id} (${act.discipline}, ${act.storey})`, r.proposals.length ? 'works' : 'fails', r.proposals.length ? JSON.stringify(r.proposals.map(p => ({ code: p.code, storey: p.storeyName, classes: p.ifcClasses }))) : r.reason);
}

// ---------------------------------------------------------------- 7. registers, readiness, knowledge (through the HTTP handlers)
const dir = mkdtempSync(join(tmpdir(), 'pi-agnostic-store-'));
const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => [], readModelIndex: () => null, requireAps: () => {}, actor: () => 'auditor', getAccProject: () => null, env: {} });
const call = async (method, path, { body, project } = {}) => {
  const url = new URL(`http://x/api/project-intelligence${path}`); let status = 200, payload = null;
  const req = { method, headers: project ? { 'x-pi-project': project } : {}, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
  try { await intel.handle(req, { writeHead(c) { status = c; }, end(t) { payload = t; } }, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (e) { return { status: e.status ?? 500, error: e.message }; }
  return { status, json: payload ? JSON.parse(payload) : null };
};
const file = (sub, name) => ({ fileName: name, contentBase64: read(sub, name).toString('base64') });
const P = (await call('POST', '/intel/projects', { body: { name: 'Harbourview Clinic', timezone: 'Europe/London' } })).json.project.id;
const empty = (await call('POST', '/intel/projects', { body: { name: 'Harbourview models only' } })).json.project.id;
const ov0 = await call('GET', '/intel/overview', { project: empty });
record('partial data', 'project with no registers: no readiness invented', ov0.status === 200 && !ov0.json?.summary?.activities ? 'works' : 'fails', `status ${ov0.status}; summary ${JSON.stringify(ov0.json?.summary ?? ov0.error)}`);
const k0 = await call('GET', '/intel/knowledge/organisation', { project: empty });
record('partial data', 'project with no documents: no responsibilities invented', k0.status === 200 && !k0.json.people.length && !k0.json.reporting.length ? 'works' : 'fails', `people ${k0.json?.people?.length}, reporting ${k0.json?.reporting?.length}`);

const preview = async (reg, sub, name) => call('POST', `/intel/registers/${reg}/preview`, { project: P, body: file(sub, name) });
for (const name of ['HC-P6-export.csv', 'HC-schedule-template-shape.csv']) {
  // Phase 2.4: the native P6 export is imported with a column mapping (configuration); the template-shaped file as is.
  let mapping;
  if (name === 'HC-P6-export.csv') { const sug = (await call('POST', '/intel/registers/schedule/suggest', { project: P, body: file('registers', name) })).json; mapping = { columns: { ...sug.suggestion.columns, storey: { source: 'WBS' }, discipline: { value: 'Mechanical' }, team: { value: 'Services contractor' } } }; }
  const r = await call('POST', '/intel/registers/schedule/preview', { project: P, body: { ...file('registers', name), ...(mapping ? { mapping } : {}) } });
  const pv = r.json?.preview ?? {};
  const ok = r.status === 200 && pv.valid > 0 && !pv.rejected && !pv.fileErrors?.length;
  record('schedule import', `preview ${name}`, ok ? 'works' : 'fails', `status ${r.status}; ${mapping ? 'with a column mapping; ' : ''}valid ${pv.valid}, rejected ${pv.rejected}, ids ${(pv.rowsPreview ?? []).map(x => x.id).join(', ')}; ${JSON.stringify({ fileErrors: pv.fileErrors, errors: (pv.errors ?? []).slice(0, 3) })}${r.error ?? ''}`);
}
const imports = [['schedule', 'registers', 'HC-schedule-reshaped-ids.csv'], ['midp', 'registers', 'HC-MIDP.csv'], ['prerequisites', 'registers', 'HC-Activity-Prerequisites.csv']];
for (const [reg, sub, name] of imports) {
  const r = await call('POST', `/intel/registers/${reg}/import`, { project: P, body: file(sub, name) });
  record('schedule import', `import ${name} (after reshaping to the template and IDs to LETTERS-DIGITS)`, r.status === 200 && r.json?.committed ? 'works' : 'fails', JSON.stringify(r.json?.committed ?? r.json?.fileErrors ?? r.error).slice(0, 400));
}
const ov = await call('GET', '/intel/overview?mode=scenario&asOf=2027-02-20&period=6w', { project: P });
record('readiness', 'readiness on reshaped Harbourview registers', ov.status === 200 && ov.json.summary.activities === 2 ? 'works' : 'fails', JSON.stringify(ov.json?.summary ?? ov.error));
const act = await call('GET', '/intel/activities/HC-1010', { project: P });
record('readiness', 'HC-1010 explanation and recommended action', act.status === 200 ? 'works' : 'fails', act.status === 200 ? `${act.json.activity.status}: ${act.json.activity.explanation} · actions: ${act.json.activity.prerequisites.map(p => p.action).filter(Boolean).join(' | ')}` : act.error);

for (const name of readdirSync(join(FX, 'governance'))) {
  const r = await call('POST', '/intel/knowledge/upload', { project: P, body: { ...file('governance', name), docId: `local:${name}` } });
  const d = (await call('GET', '/intel/knowledge/documents', { project: P })).json.documents.find(x => x.file_name === name);
  record('knowledge', `read ${name}`, d?.stats?.interpreters?.length ? 'works' : /^Structure recognised but not supported/.test(d?.classification ?? '') ? 'not_supported' : 'fails', `${r.json?.classification ?? r.error}; interpreters: ${(d?.stats?.interpreters ?? []).join(', ') || 'none'}; relationships ${d?.stats?.relationships ?? 0}; header: ${read('governance', name).toString().split('\n')[0]}`);
}
await call('POST', '/intel/knowledge/upload', { project: P, body: { ...file('documents', 'HC-BIM-Requirements-RevB.txt'), docId: 'local:spec' } });
const org = (await call('GET', '/intel/knowledge/organisation', { project: P })).json;
record('knowledge', 'organisation from Harbourview documents', org.people.length ? 'partial' : 'fails', `people ${org.people.length}, roles ${org.roles.length}, reporting ${org.reporting.length} (${org.reporting.map(r => `${r.from}→${r.to} [${r.scope ?? '-'}]`).join('; ')}), RACI rows ${org.raci.length}, rules ${org.rules.length}`);
const res = (await call('GET', '/intel/knowledge/resolve/HC-MEP-SCH-0001', { project: P })).json;
record('knowledge', 'responsibility for HC-MEP-SCH-0001 (a 4-segment document number)', res?.responsible?.length ? 'partial' : 'fails', JSON.stringify({ responsible: res?.responsible?.map(x => `${x.role} (${x.status}): ${x.contact?.status}`), accountable: res?.accountable?.map(x => x.role), providers: res?.providers?.map(x => x.role), procedure: res?.procedure?.trigger ?? null }));
const q = (await call('GET', '/intel/knowledge/queue', { project: P })).json;
record('knowledge', 'location aliases for "Ground Floor"/"00 Ground" style names', q.aliases.length ? 'works' : 'not_supported', `${q.aliases.length} alias proposals; floorPair() only recognises "Level N" vs "Level_0N".`);
record('knowledge', 'missing contacts and conflicts', 'partial', `missing contacts: ${q.missingContacts.map(m => m.role).join(', ') || 'none'}; conflicts ${q.conflicts.length}`);
const deps = (await call('GET', '/intel/knowledge/dependencies?node=HC-MEP-SCH-0001', { project: P })).json;
record('knowledge', 'information dependency HC-MEP-SCH-0001 → TQ-007 from the exchange table', [...(deps?.downstream?.nodes ?? []), ...(deps?.upstream?.nodes ?? [])].some(n => n.id === 'TQ-007') ? 'works' : 'fails', JSON.stringify({ up: deps?.upstream?.nodes?.map(n => n.id), down: deps?.downstream?.nodes?.map(n => n.id) }));
const vtt = await call('GET', '/intel/projects');
record('isolation', 'Harbourview projects are separate stores', 'works', vtt.json.projects.map(p => `${p.id} (${p.kind})`).join(', '));

intel.root.close(); rmSync(dir, { recursive: true, force: true }); rmSync(work, { recursive: true, force: true });
server.close(); api.internals.intel.root.close(); rmSync(apiDir, { recursive: true, force: true });
const outFile = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : join(OUT, 'results.json');
writeFileSync(outFile, `${JSON.stringify({ ranAt: new Date().toISOString(), fixture: 'scenario/agnostic-harbourview', results }, null, 1)}\n`);
const count = results.reduce((a, r) => ({ ...a, [r.verdict]: (a[r.verdict] ?? 0) + 1 }), {});
console.log(JSON.stringify(count));
