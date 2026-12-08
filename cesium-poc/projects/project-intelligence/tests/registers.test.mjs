/**
 * Register import: the sample workbooks, validation, preview, duplicates, references, re-import idempotency, and the
 * HTTP routes of the shared intelligence layer (with a fake APS sign-in and a fake model index).
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { REGISTERS, registerById } from '../src/model/schema.js';
import { IMPORT_ORDER, parseCsv, parseDate, processRegisterFile, readRegisterFile, toCsv, validateRegister, writeRegisterWorkbook } from '../server/registers.mjs';
import { openStore } from '../server/store.mjs';
import { createIntelligence } from '../server/intelligence.mjs';
import { proposeMappings, resolveMapping } from '../server/modelMapping.mjs';
import { SAMPLE_ROWS } from '../scenario/riverside.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'pi-reg-'));

test('dates and CSV parse the way registers write them', () => {
  assert.equal(parseDate('2026-12-15'), '2026-12-15');
  assert.equal(parseDate('15/12/2026'), '2026-12-15');
  assert.equal(parseDate('31/02/2026'), null);
  assert.deepEqual(parseCsv('a,b\n"x, y","he said ""hi"""\n'), [['a', 'b'], ['x, y', 'he said "hi"']]);
});

test('the sample workbooks round-trip: written rows read back and validate', async () => {
  for (const register of REGISTERS) {
    const bytes = await writeRegisterWorkbook(register, SAMPLE_ROWS[register.id], { provenance: 'SYNTHETIC_DEMO' });
    const parsed = await readRegisterFile(bytes, 'x.xlsx');
    assert.equal(parsed.about.provenance, 'SYNTHETIC_DEMO');
    assert.equal(parsed.rows.length, SAMPLE_ROWS[register.id].length, register.id);
  }
});

test('validation reports required values, enums, dates, duplicates and missing columns per row', () => {
  const register = registerById('procurement');
  const parsed = { headers: ['PO / item ID', 'Item', 'Status', 'Forecast delivery', 'Responsible (role)'], rows: [
    { row: 2, cells: { 'PO / item ID': 'PO-1', Item: 'Panels', Status: 'In transit', 'Forecast delivery': '2026-12-20', 'Responsible (role)': 'Procurement lead' } },
    { row: 3, cells: { 'PO / item ID': 'PO-1', Item: 'Panels', Status: 'Shipped', 'Forecast delivery': 'next week', 'Responsible (role)': '' } },
  ] };
  const result = validateRegister(register, parsed);
  assert.equal(result.valid.length, 1);
  const messages = result.errors.map(e => `${e.row}:${e.column}`);
  assert.ok(messages.includes('3:Status') && messages.includes('3:Forecast delivery') && messages.includes('3:Responsible (role)') && messages.includes('3:PO / item ID'));
  const missing = validateRegister(register, { headers: ['Item'], rows: [] });
  assert.match(missing.fileErrors[0], /Missing required column "PO \/ item ID"/);
});

test('import order resolves references; a mapping to an unknown record is rejected', async () => {
  const dir = tmp();
  const root = openStore(join(dir, 'pi.sqlite'));
  const store = root.forProject('test');
  try {
    const mapping = registerById('prerequisites');
    const early = await processRegisterFile(store, 'prerequisites', { bytes: Buffer.from(toCsv(mapping, SAMPLE_ROWS.prerequisites.slice(0, 3))), fileName: 'map.csv' });
    assert.equal(early.preview.valid, 0, 'nothing resolves before the schedule and the referenced registers exist');
    await assert.rejects(processRegisterFile(store, 'prerequisites', { bytes: Buffer.from(toCsv(mapping, SAMPLE_ROWS.prerequisites.slice(0, 3))), fileName: 'map.csv', commit: true }), { code: 'ROWS_REJECTED' });
    for (const id of IMPORT_ORDER) {
      const register = registerById(id);
      const { committed } = await processRegisterFile(store, id, { bytes: await writeRegisterWorkbook(register, SAMPLE_ROWS[id], { provenance: 'SYNTHETIC_DEMO' }), fileName: `${id}.xlsx`, commit: true });
      assert.equal(committed.created, SAMPLE_ROWS[id].length, id);
    }
    const bad = [{ id: 'MAP-900', activityId: 'ACT-105', prerequisiteKind: 'issue', prerequisiteId: 'CL-999', gate: 'Mandatory' }, { id: 'MAP-901', activityId: 'ACT-999', prerequisiteKind: 'issue', prerequisiteId: 'CL-042', gate: 'Mandatory' },
      { id: 'MAP-902', activityId: 'ACT-105', prerequisiteKind: 'activity', prerequisiteId: 'ACT-105', gate: 'Advisory' }];
    const { preview } = await processRegisterFile(store, 'prerequisites', { bytes: Buffer.from(toCsv(mapping, bad)), fileName: 'bad.csv' });
    assert.equal(preview.valid, 0);
    assert.equal(preview.rejected, 3);
    assert.ok(preview.errors.some(e => /CL-999.*rejected/.test(e.message)));
    assert.ok(preview.errors.some(e => /ACT-999/.test(e.message)));
    assert.ok(preview.errors.some(e => /own prerequisite/.test(e.message)));
  } finally { root.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('re-importing a register creates no duplicates; a changed row is an update, not a new record', async () => {
  const dir = tmp();
  const root = openStore(join(dir, 'pi.sqlite'));
  const store = root.forProject('test');
  try {
    const register = registerById('schedule');
    const bytes = await writeRegisterWorkbook(register, SAMPLE_ROWS.schedule, { provenance: 'SYNTHETIC_DEMO' });
    await processRegisterFile(store, 'schedule', { bytes, fileName: 's.xlsx', commit: true });
    const again = await processRegisterFile(store, 'schedule', { bytes, fileName: 's.xlsx', commit: true });
    assert.deepEqual([again.committed.created, again.committed.updated, again.committed.unchanged], [0, 0, 24]);
    assert.equal(store.records().filter(r => r.kind === 'activity').length, 24);
    const changed = SAMPLE_ROWS.schedule.map(a => (a.id === 'ACT-105' ? { ...a, plannedStart: '2026-12-16' } : a));
    const third = await processRegisterFile(store, 'schedule', { bytes: Buffer.from(toCsv(register, changed)), fileName: 's.csv', provenance: 'SYNTHETIC_DEMO', commit: true });
    assert.deepEqual([third.committed.created, third.committed.updated], [0, 1]);
    assert.equal(store.record('activity', 'ACT-105').plannedStart, '2026-12-16');
    assert.equal(store.record('activity', 'ACT-105')._meta.fileName, 's.csv', 'the source reference follows the latest import');
    assert.equal(store.imports().length, 3);
  } finally { root.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a file for another register is refused; rows with errors need explicit partial import', async () => {
  const dir = tmp();
  const root = openStore(join(dir, 'pi.sqlite'));
  const store = root.forProject('test');
  try {
    const wrong = await writeRegisterWorkbook(registerById('midp'), [], { provenance: 'SYNTHETIC_DEMO' });
    await assert.rejects(processRegisterFile(store, 'schedule', { bytes: wrong, fileName: 'm.xlsx' }), { code: 'WRONG_REGISTER' });
    const register = registerById('procurement');
    const rows = [SAMPLE_ROWS.procurement[0], { ...SAMPLE_ROWS.procurement[1], status: 'Lost' }];
    const csv = Buffer.from(toCsv(register, rows));
    await assert.rejects(processRegisterFile(store, 'procurement', { bytes: csv, fileName: 'p.csv', commit: true }), { code: 'ROWS_REJECTED' });
    const partial = await processRegisterFile(store, 'procurement', { bytes: csv, fileName: 'p.csv', commit: true, acceptPartial: true });
    assert.deepEqual([partial.committed.created, partial.committed.rejected], [1, 1]);
    assert.equal(store.record('procurement', 'PO-101')._meta.provenance, 'IMPORTED_EVIDENCE', 'a CSV without an About sheet is imported evidence, not synthetic');
  } finally { root.close(); rmSync(dir, { recursive: true, force: true }); }
});

/** A small model index with real-shaped data: two storeys, trays and lights. */
const INDEX = {
  code: 'ELE', discipline: 'Electrical',
  storeys: [{ globalId: 'S1', name: '01_Kerros', elevation: 55.5, elementCount: 2 }, { globalId: 'S2', name: '02_Kerros', elevation: 59.7, elementCount: 3 }],
  elementStorey: { T1: 'S2', T2: 'S2', L1: 'S2', L9: 'S1', T9: 'S1' },
  elementClass: { T1: 'IfcCableCarrierSegment', T2: 'IfcCableCarrierFitting', L1: 'IfcLightFixture', L9: 'IfcLightFixture', T9: 'IfcCableCarrierSegment' },
};
const ARK = { code: 'ARK', discipline: 'Architecture', storeys: [{ globalId: 'A2', name: 'Level_02', elevation: 59.7, elementCount: 1 }], elementStorey: { W1: 'A2' }, elementClass: { W1: 'IfcWall' } };

test('model mappings resolve real elements and reject anything the model does not contain', () => {
  const resolved = resolveMapping(INDEX, { storeyGlobalId: 'S2', ifcClasses: ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'] });
  assert.deepEqual(resolved.globalIds.sort(), ['T1', 'T2']);
  assert.deepEqual(resolveMapping(INDEX, { globalIds: ['L9'] }).globalIds, ['L9']);
  assert.throws(() => resolveMapping(INDEX, { storeyGlobalId: 'NOPE' }), /not in the ELE model/);
  assert.throws(() => resolveMapping(INDEX, { globalIds: ['FAKE-GUID'] }), /not elements with geometry/);
  assert.throws(() => resolveMapping(INDEX, { ifcClasses: ['IfcDuctSegment'] }), /has no IfcDuctSegment/);
  assert.throws(() => resolveMapping(INDEX, {}), /Choose a storey/);
});

test('proposals match the scenario level through the architecture storey name, then by elevation — never assumed', () => {
  const { proposals } = proposeMappings({ id: 'ACT-105', name: 'Level 2 electrical installation', discipline: 'Electrical', storey: 'Level 2' }, { ELE: INDEX, ARK });
  assert.equal(proposals[0].storeyName, '02_Kerros');
  assert.match(proposals[0].basis, /reference model ARK storey "Level_02" by name; ELE storey "02_Kerros" has the same elevation/);
  assert.equal(proposals[0].elementCount, 3);
  assert.equal(proposeMappings({ id: 'X', name: 'Level 2 sprinkler pipework', discipline: 'Fire Protection', storey: 'Level 2' }, { ELE: INDEX, ARK }).proposals.length, 0);
  assert.equal(proposeMappings({ id: 'X', name: 'Level 7 electrical', discipline: 'Electrical', storey: 'Level 7' }, { ELE: INDEX, ARK }).proposals.length, 0);
});

test('the intelligence API: scenario load, assessment, delivery, confirmed mappings and highlight elements', async () => {
  const dir = tmp();
  const items = [{ itemId: 'acc-ele', name: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc', kind: 'IFC model', discipline: 'Electrical', primaryModel: 'ELE', cdeState: 'WIP', latestVersion: { versionNumber: 1, versionId: 'v1' } },
    { itemId: 'acc-readme', name: 'README.txt', kind: 'Placeholder note', cdeState: 'STANDARDS' }];
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items, retrievedAt: '2026-12-04T04:05:00Z' }),
    getReadyModels: () => [{ code: 'ELE', key: 'k-ele', versionId: 'v1', versionNumber: 1 }, { code: 'ARK', key: 'k-ark', versionId: 'a1', versionNumber: 1 }],
    readModelIndex: (project, key) => (key === 'k-ele' ? INDEX : ARK), requireAps: () => {}, actor: () => 'tester', getAccProject: () => ({ projectId: 'b.proj', projectName: 'Project Intelligence POC' }) });
  const call = async (method, path, body) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = null;
    const res = { writeHead(code) { status = code; }, end(text) { payload = text; } };
    const req = { method, headers: {}, socket: { remoteAddress: '127.0.0.1' }, url: url.pathname + url.search, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error }; }
    return { status, json: JSON.parse(payload) };
  };
  try {
    assert.equal((await call('POST', '/intel/scenario/load')).status, 200);
    assert.equal((await call('POST', '/intel/scenario/load')).json.imports.reduce((s, i) => s + i.created, 0), 0, 'reloading the demo creates nothing new');
    const overview = (await call('GET', '/intel/overview')).json;
    assert.deepEqual([overview.summary.PASSES, overview.summary.AT_RISK, overview.summary.BLOCKED], [16, 5, 3]);
    let detail = (await call('GET', '/intel/activities/ACT-105')).json;
    assert.equal(detail.model.status, 'mapping_required');
    assert.equal((await call('GET', '/intel/model-mappings/ACT-105/elements')).json.status, 'mapping_required', 'no highlight without a confirmed mapping');
    const rejected = await call('PUT', '/intel/model-mappings/ACT-105', { code: 'ELE', globalIds: ['NOT-A-GUID'] });
    assert.equal(rejected.status, 400);
    assert.equal((await call('PUT', '/intel/model-mappings/ACT-105', { code: 'ELE', storeyGlobalId: 'S2', ifcClasses: ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'] })).status, 200);
    const highlight = (await call('GET', '/intel/model-mappings/ACT-105/elements')).json;
    assert.deepEqual(highlight.models.ELE.globalIds.sort(), ['T1', 'T2'], 'exactly the confirmed elements are highlighted');
    detail = (await call('GET', '/intel/activities/ACT-105')).json;
    assert.equal(detail.model.status, 'mapped');
    assert.equal(detail.model.confirmed[0].confirmedBy, 'tester');
    const delivery = (await call('GET', '/intel/delivery')).json;
    const del025 = delivery.deliverables.find(d => d.id === 'DEL-025');
    assert.equal(del025.suggestions[0].itemId, 'acc-ele');
    assert.equal((await call('PUT', '/intel/file-mappings/DEL-025', { itemId: 'acc-readme' })).status, 400, 'placeholder notes cannot be mapped');
    assert.equal((await call('PUT', '/intel/file-mappings/DEL-025', { itemId: 'acc-ele' })).status, 200);
    const after = (await call('GET', '/intel/delivery')).json.deliverables.find(d => d.id === 'DEL-025');
    assert.equal(after.state, 'expected', 'mapping the working IFC does not deliver DEL-025');
    assert.equal(after.fileMapping.itemName, 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc');
    const data = (await call('GET', '/intel/data')).json;
    assert.equal(data.provenance.accEngineeringFiles, 1, 'placeholders are excluded from engineering files');
    assert.equal(data.provenance.accPlaceholders, 1);
    assert.equal(data.unmatched.accFilesWithoutMidp.length, 0);
    assert.ok(data.registers.every(r => r.status === 'valid'));
    for (const role of ['project-manager', 'bim-manager', 'information-manager', 'bim-coordinator', 'document-controller', 'design-engineer', 'bim-modeller']) {
      const view = (await call('GET', `/intel/perspectives/${role}`)).json;
      assert.equal(view.summary.BLOCKED, 3, `${role} sees the same assessment`);
    }
    assert.equal((await call('DELETE', '/intel/scenario')).status, 200);
    assert.equal((await call('GET', '/intel/overview')).json.recordCount, 0);
  } finally { intel.root.close(); rmSync(dir, { recursive: true, force: true }); }
});
