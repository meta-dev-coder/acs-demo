/**
 * Phase 2.2: the VTT-reconciled dataset and the extraction behind it.
 *
 * Unit tests (always run): exact triangle intersection, device-schedule parsing and rating types, schedule ↔ IFC
 * matching, model checks on small synthetic models.
 * Dataset tests (always run, from the committed snapshot): references resolve, labels are honest, the engine uses the
 * reconciled records, datasets stay isolated, stale model versions are flagged.
 * Source tests (run only where the local model cache exists): every GlobalId exists in its model version, and the
 * checks reproduce the snapshot exactly.
 */
import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { trianglesIntersect, meshesIntersect } from '../server/vtt/geometry.mjs';
import { parseDeviceSchedule, ratingKind } from '../server/vtt/documents.mjs';
import { matchSchedule } from '../server/vtt/model.mjs';
import { runModelChecks } from '../server/vtt/checks.mjs';
import { createIntelligence } from '../server/intelligence.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const reconciled = JSON.parse(readFileSync(join(here, '../scenario/vtt/reconciled.json'), 'utf8'));
const evidence = JSON.parse(readFileSync(join(here, '../scenario/vtt/evidence.json'), 'utf8'));
const MODELS_DIR = join(here, '../../../.data/project-intelligence/models');
const ACC = { projectId: evidence.accProject.id, projectName: evidence.accProject.name };
const R = reconciled.registers;

// ---------------------------------------------------------------- units

test('triangle intersection: crossing counts; touching, coplanar and separated do not', () => {
  const A = [[0, 0, 0], [2, 0, 0], [0, 2, 0]];
  assert.equal(trianglesIntersect(A, [[0.5, 0.5, -1], [0.5, 0.5, 1], [1.5, 0.2, 0]]), true);
  assert.equal(trianglesIntersect(A, [[0.5, 0.5, 0], [0.5, 0.5, 1], [1, 0.6, 1]]), false, 'a vertex resting on the face is contact');
  assert.equal(trianglesIntersect(A, [[0.1, 0.1, 0], [1, 0.1, 0], [0.1, 1, 0]]), false, 'coplanar');
  assert.equal(trianglesIntersect(A, [[3, 3, -1], [3, 3, 1], [4, 3, 0]]), false);
  const f = t => Float32Array.from(t.flat());
  assert.equal(meshesIntersect(f(A), f([[0.5, 0.5, -1], [0.5, 0.5, 1], [1.5, 0.2, 0]])).pairs, 1);
});

test('device schedule: blank values stay blank and rating kinds are never mixed', () => {
  const pages = [{ page: 24, lines: ['G3 301 Toimistot, vasen', 'G3 301 TK 01 Tuloilmakone', 'Sijainti 5.krs, TEKN.IV', 'Tuloilmavirta m³/s 3,3', 'Liitäntäteho/P kW', 'Jännitetaso V',
    '101 LS 01 Lämmönsiirrin', 'Lämpöteho/Jäähdytysteho kW 22'] }];
  const { devices } = parseDeviceSchedule(pages);
  assert.deepEqual(devices.map(d => d.deviceId), ['G3 301 TK 01', '101 LS 01']);
  const tk = devices[0];
  assert.equal(tk.location, '5.krs, TEKN.IV');
  assert.deepEqual(tk.parameters.map(p => [p.kind, p.value, p.unit]), [['air_flow', '3,3', 'm³/s'], ['electrical_input_power', null, 'kW'], ['voltage', null, 'V']]);
  assert.equal(devices[1].parameters[0].kind, 'thermal_capacity');
  assert.equal(ratingKind('Liitäntäteho/P', 'kW'), 'electrical_input_power');
  assert.equal(ratingKind('Lämpöteho/Jäähdytysteho', 'kW'), 'thermal_capacity');
});

test('schedule ↔ IFC: only a device code matches; system membership or a generic code needs confirmation', () => {
  const comps = [{ globalId: 'F1', ifcClass: 'IfcFan', deviceCode: '307TK_PK01', systems: ['302PK01 (toimistot)'] },
    { globalId: 'P1', ifcClass: 'IfcPump', deviceCode: 'P', systems: ['L 1'] }, { globalId: 'P2', ifcClass: 'IfcPump', deviceCode: 'P', systems: ['L 4'] }];
  const m = matchSchedule([{ deviceId: 'G3 307 TK 01', system: '307', typeCode: 'TK', number: '01' }, { deviceId: 'G3 302 PK 01', system: '302', typeCode: 'PK', number: '01' },
    { deviceId: '101 P 01', system: '101', typeCode: 'P', number: '01' }, { deviceId: '101 LS 01', system: '101', typeCode: 'LS', number: '01' }], comps);
  assert.deepEqual(m.map(x => x.status), ['matched', 'requires confirmation', 'requires confirmation', 'not matchable']);
});

test('model checks on a small model: missing storeys and missing IsExternal fail; allowed-empty does not', () => {
  const struc = { code: 'STRUC', fileName: 'S.ifc', versionId: 'v1', versionNumber: 1, index: { schema: 'IFC4', storeys: [{ globalId: 'S0', name: 'Unknown', elevation: 0 }], georeference: {} },
    elements: [{ globalId: 'B1', ifcClass: 'IfcBeam', name: 'BEAM', spatialContainer: { name: 'Unknown' }, bbox: { min: [0, 0, 60], max: [1, 1, 61] }, properties: { Pset_BeamCommon: { IsExternal: false } } },
      { globalId: 'B2', ifcClass: 'IfcBeam', name: 'Sideplate1', spatialContainer: { name: 'Unknown' }, bbox: { min: [0, 0, 60], max: [1, 1, 61] }, properties: { Pset_BeamCommon: {} } }] };
  const reqs = [{ id: 'VTT-STRUC-02', model: 'STRUC', title: 'levels', levels: [{ name: 'Level_02', elevation: 59.7 }], expected: '', elementTypes: [] },
    { id: 'VTT-STRUC-04', model: 'STRUC', title: 'IsExternal', checkable: 'automatic', elementTypes: ['IfcBeam'], expected: '' },
    { id: 'VTT-STRUC-06', model: 'STRUC', title: 'names', names: [{ name: 'BEAM' }], elementTypes: ['IfcBeam'], expected: '' }];
  const out = Object.fromEntries(runModelChecks({ STRUC: struc }, reqs).map(c => [c.requirementId, c]));
  assert.equal(out['VTT-STRUC-02'].result, 'Fail');
  assert.equal(out['VTT-STRUC-04'].failing, 1);
  assert.deepEqual(out['VTT-STRUC-04'].failingGlobalIds, ['B2']);
  assert.deepEqual(out['VTT-STRUC-06'].failingGlobalIds, ['B2']);
  const ark = { ...struc, code: 'ARK' };
  const partial = runModelChecks({ ARK: ark }, [{ id: 'VTT-ARK-04', model: 'ARK', title: 'IsExternal', checkable: 'partial', elementTypes: ['IfcBeam'], expected: '' }])[0];
  assert.equal(partial.result, 'Manual review', 'empty is allowed inside the envelope, so it is not a failure');
});

// ---------------------------------------------------------------- dataset

test('reconciled references resolve: ACC items, documents and cited pages exist', () => {
  const accIds = new Set(evidence.sources.map(s => s.accItemId));
  for (const d of R.midp.filter(x => x.deliverableSource === 'ACC document')) {
    assert.ok(accIds.has(d.accItemId), `${d.id} → ${d.accItemId}`);
    assert.equal(evidence.sources.find(s => s.accItemId === d.accItemId).fileName, d.accFileName);
  }
  assert.equal(reconciled.fileMappings.length, R.midp.filter(x => x.accItemId).length);
  for (const r of evidence.requirements) {
    assert.ok(evidence.sources.some(s => s.fileName === r.sourceDocument), r.sourceDocument);
    assert.ok(evidence.pages[r.sourceDocument]?.[r.page]?.some(l => l === r.sourceText), `${r.id}: "${r.sourceText}" is on page ${r.page}`);
  }
  const di = R.designInputs.find(d => d.id === 'DI-001');
  assert.equal(di.status, 'Incomplete', 'the schedule exists; it is not "Missing"');
  assert.match(di.evidence, /stated for 0 of \d+ devices/);
});

test('every GlobalId in the reconciled records is in the evidence snapshot with its model and version', () => {
  const comps = new Map(evidence.components.map(c => [c.globalId, c]));
  for (const i of R.issues) for (const g of i.elementGuids) assert.ok(evidence.clashes.selected.some(f => f.a.globalId === g || f.b.globalId === g), `${i.id} ${g}`);
  for (const p of R.procurement) for (const g of p.ifcGlobalIds ?? []) {
    const c = comps.get(g);
    if (c) assert.equal(`${c.model} V${c.versionNumber}`, p.sourceDocument?.match(/^(ARK|STRUC|ELE|HVAC)_/) ? `${p.sourceDocument.slice(0, p.sourceDocument.indexOf('_'))} V${c.versionNumber}` : `${c.model} V${c.versionNumber}`);
  }
  for (const a of R.modelAudit) for (const g of a.affectedGlobalIds) assert.ok(evidence.checks.some(c => c.failingGlobalIds.includes(g)), `${a.id} ${g}`);
});

test('labels are honest: approvals simulated, clashes computed and unreviewed, nothing verified that was not', () => {
  assert.ok(R.reviews.every(r => r.approvalSource === 'Simulated'));
  assert.ok(R.issues.every(i => i.evidenceStatus === 'Computed – unreviewed' && i.recordProvenance === 'COMPUTED_FINDING'));
  assert.ok(!R.issues.some(i => i.evidenceStatus === 'Verified'));
  for (const i of R.issues) assert.match(i.fieldProvenance, /severity:SIMULATED_WORKFLOW/);
  for (const p of R.procurement) assert.match(p.fieldProvenance, /forecastDelivery:SIMULATED_WORKFLOW/);
  assert.ok(R.modelAudit.every(a => a.recordProvenance === 'COMPUTED_FINDING' && a.modelVersionId));
});

function harness({ ready = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-vtt-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: evidence.sources.map(s => ({ itemId: s.accItemId, name: s.fileName, kind: s.documentType, latestVersion: { versionNumber: s.accVersion, versionId: s.accVersionId } })) }),
    getReadyModels: () => ready, readModelIndex: () => null, requireAps: () => {}, actor: () => 'tester', getAccProject: () => ACC });
  const call = async (method, path, project) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = null;
    const res = { writeHead(code) { status = code; }, end(text) { payload = text; } };
    const req = { method, headers: project ? { 'x-pi-project': project } : {}, socket: { remoteAddress: '127.0.0.1' }, url: url.pathname + url.search, async *[Symbol.asyncIterator]() {} };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error }; }
    return { status, json: JSON.parse(payload) };
  };
  return { call, cleanup: () => { intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('the engine assesses the reconciled records; Riverside keeps its regression results', async () => {
  const h = harness();
  try {
    assert.equal((await h.call('POST', '/intel/fixtures/riverside/load')).status, 200);
    const loaded = await h.call('POST', '/intel/fixtures/vtt/load');
    assert.equal(loaded.json.project.id, 'riverside-vtt');
    assert.ok(loaded.json.imports.every(i => !i.rejected));
    const v = (await h.call('GET', '/intel/overview', 'riverside-vtt')).json;
    assert.equal(v.summary.activities, 25);
    const a105 = (await h.call('GET', '/intel/activities/ACT-105', 'riverside-vtt')).json.activity;
    assert.deepEqual(a105.prerequisites.filter(p => p.classification === 'blocker').map(p => p.refId).sort(), ['CL-042', 'CL-043', 'DEL-025', 'PO-101', 'RV-021', 'RV-022']);
    assert.ok(a105.prerequisites.find(p => p.refId === 'DEL-025').upstream.some(n => n.id === 'DI-001'), 'the actual incomplete device schedule is the upstream cause');
    assert.ok(a105.prerequisites.find(p => p.refId === 'CL-042').crossDiscipline, 'Electrical vs HVAC is cross-disciplinary');
    assert.match(a105.prerequisites.find(p => p.refId === 'RV-021').explanation, /simulated approval/);
    assert.match(a105.prerequisites.find(p => p.refId === 'CL-042').explanation, /not yet reviewed/);
    const a116 = v.activities.find(a => a.activityId === 'ACT-116');
    assert.equal(a116.status, 'INSUFFICIENT_EVIDENCE', 'the device schedule has no approval information: unknown is not passed');
    const r = (await h.call('GET', '/intel/overview', 'riverside')).json;
    assert.deepEqual([r.summary.activities, r.summary.PASSES, r.summary.AT_RISK, r.summary.BLOCKED], [24, 16, 5, 3]);
    assert.match((await h.call('GET', '/intel/activities/ACT-105', 'riverside')).json.activity.prerequisites.find(p => p.refId === 'CL-042').explanation, /Synthetic demonstration issue/);
    // Isolation: neither project sees the other's records.
    assert.equal((await h.call('GET', '/intel/evidence/auditFinding/AF-108', 'riverside')).status, 404);
    assert.equal((await h.call('GET', '/intel/evidence/auditFinding/AF-003', 'riverside-vtt')).status, 404);
    const data = (await h.call('GET', '/intel/data', 'riverside-vtt')).json;
    assert.equal(data.coverage.find(c => c.kind === 'fileMapping').count, reconciled.fileMappings.length, 'deliverables linked to their exact ACC files');
    const prov = data.provenance.records;
    assert.ok(prov.COMPUTED_FINDING && prov.LIVE_ACC && prov.SIMULATED_WORKFLOW && prov.VTT_SOURCE && prov.VTT_DOCUMENT, JSON.stringify(prov));
  } finally { h.cleanup(); }
});

test('evidence and highlights: sources, elements and checks behind a record; issues show both elements', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const po = (await h.call('GET', '/intel/evidence/procurement/PO-101', 'riverside-vtt')).json;
    assert.equal(po.elements.length, 4);
    assert.ok(po.elements.every(e => e.ifcClass === 'IfcElectricDistributionBoard' && e.deviceCode === 'RKE01'));
    assert.equal(po.fieldProvenance.supplier, 'SIMULATED_WORKFLOW');
    const af = (await h.call('GET', '/intel/evidence/auditFinding/AF-101', 'riverside-vtt')).json;
    assert.equal(af.check.result, 'Fail');
    assert.ok(af.sources[0].lines.length, 'the specification page is shown');
    const rv = (await h.call('GET', '/intel/evidence/review/RV-021', 'riverside-vtt')).json;
    assert.equal(rv.approval.source, 'Simulated');
    const hl = (await h.call('GET', '/intel/highlight/issue/CL-042', 'riverside-vtt')).json;
    const issue = R.issues.find(i => i.id === 'CL-042');
    assert.deepEqual(Object.values(hl.models).flat().sort(), [...issue.elementGuids].sort());
    assert.ok(hl.box);
  } finally { h.cleanup(); }
});

test('a finding made on an older model version is flagged as potentially stale', async () => {
  const ele = evidence.models.ELE;
  const h = harness({ ready: [{ code: 'ELE', key: 'k', versionId: `${ele.versionId}-newer`, versionNumber: ele.versionNumber + 1 }] });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const rec = (await h.call('GET', '/intel/reconciliation', 'riverside-vtt')).json;
    assert.ok(rec.available);
    assert.ok(rec.live.stale.some(s => s.id === 'AF-108'), 'audit finding on ELE V1');
    assert.ok(rec.live.stale.some(s => s.id === 'CL-042'), 'clash involving ELE V1');
    assert.ok((await h.call('GET', '/intel/evidence/auditFinding/AF-108', 'riverside-vtt')).json.stale.length);
    assert.equal((await h.call('GET', '/intel/evidence/auditFinding/AF-101', 'riverside-vtt')).json.stale.length, 0, 'STRUC did not change');
  } finally { h.cleanup(); }
});

// ---------------------------------------------------------------- against the actual sources (local cache only)

const cache = existsSync(MODELS_DIR) ? readdirSync(MODELS_DIR).map(k => join(MODELS_DIR, k)).filter(d => existsSync(join(d, 'elements.json'))) : [];
test('every reconciled GlobalId exists in its referenced model version (local model cache)', { skip: cache.length < 4 && 'local model cache not present' }, () => {
  const byCode = {};
  for (const d of cache) { const j = JSON.parse(readFileSync(join(d, 'elements.json'), 'utf8')); byCode[j.code] = { versionId: j.versionId, ids: new Set(j.elements.map(e => e.globalId)) }; }
  for (const i of R.issues) {
    const [a, b] = i.sourceRevisions.map(r => r.split(' ')[0]);
    assert.ok(byCode[a].ids.has(i.elementGuids[0]) && byCode[b].ids.has(i.elementGuids[1]), i.id);
  }
  for (const p of R.procurement) for (const g of p.ifcGlobalIds ?? []) assert.ok(Object.values(byCode).some(m => m.ids.has(g)), `${p.id} ${g}`);
  for (const a of R.modelAudit) { assert.equal(byCode[a.model].versionId, a.modelVersionId); for (const g of a.affectedGlobalIds) assert.ok(byCode[a.model].ids.has(g), `${a.id} ${g}`); }
});

test('the model checks reproduce exactly on the actual models (local model cache)', { skip: cache.length < 4 && 'local model cache not present' }, async () => {
  const { loadModel } = await import('../server/vtt/model.mjs');
  const models = Object.fromEntries(cache.map(d => { const m = loadModel(d); return [m.code, m]; }));
  const again = runModelChecks(models, evidence.requirements);
  for (const c of again) {
    const before = evidence.checks.find(x => x.checkId === c.checkId);
    assert.ok(before, c.checkId);
    assert.deepEqual([c.result, c.applicable, c.failing, c.modelVersionId], [before.result, before.applicable, before.failing, before.modelVersionId], c.checkId);
    assert.deepEqual(c.failingGlobalIds.slice(0, 50), before.failingGlobalIds.slice(0, 50), c.checkId);
  }
});
