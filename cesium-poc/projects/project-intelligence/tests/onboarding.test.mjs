/**
 * Phase 2.4: generic onboarding of an UNRELATED project through the API, against the MOCK ACC test integration
 * (server/mockAcc.mjs: local Harbourview Clinic files served as an ACC hub; labelled MOCK everywhere). No Autodesk
 * account is used, so nothing here proves live multi-project ACC access; the live Riverside project is tested separately.
 *
 * Harbourview is used as delivered: its P6 export keeps A1010-style IDs and its own headers, mapped by configuration.
 */
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ApsError } from '../../../shared/server/aps/oauth.mjs';
import { convertIfc } from '../../../shared/server/ifc/convert.mjs';
import { createProjectIntelligenceApi, modelCacheKey } from '../server/api.mjs';
import { createPacer } from '../server/pacing.mjs';
import { createMockAcc, MOCK_HUB_ID } from '../server/mockAcc.mjs';
import { storeyCorrespondence } from '../server/vtt/model.mjs';
import { dataQualityObservations } from '../server/vtt/checks.mjs';

const ADMIN = { 'x-test-admin': 'yes' };

async function start({ dir = mkdtempSync(join(tmpdir(), 'pi-onb-')) } = {}) {
  const aps = { authMode: 'app', dataClient: () => { throw new ApsError('NOT_AUTHENTICATED', 401, 'No real Autodesk connection in this test.'); } };
  const api = createProjectIntelligenceApi({ aps, dm: {}, mockAcc: createMockAcc(), logger: { info() {}, warn() {}, error() {} }, pacer: createPacer({ minGapMs: 0 }),
    convert: async (path, options) => convertIfc(readFileSync(path), options),
    canConfigure: req => (req.headers['x-test-admin'] === 'yes' ? { ok: true, basis: 'test administrator' } : { ok: false, reason: 'Needs administrator rights.' }),
    config: { dataDir: dir, projectNameHint: '', maxFolders: 100, maxModelBytes: 1e9 } });
  const server = createServer((req, res) => api.middleware(req, res, () => { res.statusCode = 404; res.end('next'); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/project-intelligence`;
  const call = async (method, path, { body, project, admin = true, headers = {} } = {}) => {
    const h = { ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...(project ? { 'x-pi-project': project } : {}), ...(admin ? ADMIN : {}), ...headers };
    const response = await fetch(`${base}${path}`, { method, headers: h, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
    const text = await response.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: response.status, json, text };
  };
  const waitJobs = async () => { for (let i = 0; i < 400 && api.internals.jobs.size; i += 1) await new Promise(r => setTimeout(r, 25)); };
  return { call, api, dir, waitJobs, close: () => { server.close(); api.internals.intel.root.close(); } };
}

/** Onboard a project through the same routes the wizard uses. Returns its id. */
async function onboard(t, { name, accProjectId }) {
  const created = await t.call('POST', '/intel/projects', { body: { name, timezone: 'Europe/London', type: 'Healthcare', description: 'Phase 2.4 test', assessment: { mode: 'scenario', asOf: '2027-02-20', period: '6w' } } });
  assert.equal(created.status, 201, created.text);
  const pid = created.json.project.id;
  assert.equal((await t.call('PUT', '/acc/connection', { project: pid, body: { hubId: MOCK_HUB_ID, projectId: accProjectId } })).status, 200);
  assert.equal((await t.call('POST', '/acc/sync', { project: pid })).status, 200);
  const m = (await t.call('GET', '/models', { project: pid })).json;
  const models = m.candidates.map((c, i) => ({ itemId: c.itemId, code: c.suggestion.code, name: c.suggestion.name, discipline: c.suggestion.discipline, reference: i === 0 }));
  assert.equal((await t.call('PUT', '/models', { project: pid, body: { models } })).status, 200);
  for (const x of models) assert.equal((await t.call('POST', `/models/${x.code}/prepare`, { project: pid })).status, 202);
  await t.waitJobs();
  return pid;
}

test('Harbourview Clinic is onboarded by configuration: ACC (mock), files, models, federation, schedules with A1010 ids, readiness, organisation', async () => {
  const t = await start();
  try {
    // Step 1–2: project and ACC connection (the mock hub is labelled as such).
    const discovered = (await t.call('GET', '/acc/projects', { project: (await t.call('POST', '/intel/projects', { body: { name: 'Scratch' } })).json.project.id })).json;
    const hub = discovered.hubs.find(h => h.id === MOCK_HUB_ID);
    assert.match(hub.name, /MOCK ACC/);
    assert.deepEqual(hub.projects.map(p => p.name), ['Harbourview Clinic (MOCK ACC)', 'Harbourview Clinic requirements test (MOCK ACC)', 'Harbourview Clinic equipment test (MOCK ACC)', 'Harbourview Clinic schedules only (MOCK ACC)', 'Isolation test project B (MOCK ACC)']);
    const pid = await onboard(t, { name: 'Harbourview Clinic', accProjectId: 'b.mock-harbourview' });
    const folders = (await t.call('GET', `/acc/folders?hubId=${MOCK_HUB_ID}&projectId=b.mock-harbourview`, { project: pid })).json.folders;
    assert.deepEqual(folders.map(f => f.name), ['Project Files']);

    // Step 3: discovered and classified without any VTT file name; a native file is listed with its limitation.
    const files = (await t.call('GET', '/acc/files', { project: pid })).json.files;
    const cat = Object.fromEntries(files.map(f => [f.name, f.category]));
    assert.equal(files.length, 16);
    assert.deepEqual(['HC-ARC-M3-0001.ifc', 'HC-STR-M3-0001.ifc', 'HC-MEP-M3-0001.ifc'].map(n => cat[n]), ['bim_model', 'bim_model', 'bim_model']);
    assert.equal(cat['HC-BIM-Requirements-RevB.pdf'], 'specification');
    assert.equal(cat['HC-Team-Directory.csv'], 'governance');
    assert.equal(cat['HC-MIDP.csv'], 'information_delivery');
    assert.equal(cat['HC-P6-export.csv'], 'construction_schedule');
    assert.equal(cat['HC-Electrical-Panel-Schedule.csv'], 'equipment_schedule');
    assert.equal(cat['HC-ARC-Authoring.rvt'], 'unsupported');
    assert.match(files.find(f => f.name === 'HC-ARC-Authoring.rvt').limitation, /Native authoring file/);
    // A manual override is kept.
    const ahu = files.find(f => f.name === 'HC-AHU-Schedule.pdf');
    await t.call('PUT', '/acc/files', { project: pid, body: { overrides: { [ahu.itemId]: 'equipment_schedule' } } });
    assert.equal((await t.call('GET', '/acc/files', { project: pid })).json.files.find(f => f.name === 'HC-AHU-Schedule.pdf').category, 'equipment_schedule');

    // Step 4–5: models with their own codes and disciplines, converted and federated.
    const models = (await t.call('GET', '/models', { project: pid })).json.models;
    assert.deepEqual(models.map(m => [m.code, m.discipline, m.conversion.state]), [['ARC', 'Architecture', 'ready'], ['STR', 'Structural', 'ready'], ['MEP', 'MEP / Building Services', 'ready']]);
    assert.equal(models[0].provenance, 'MOCK_ACC');
    const fed = (await t.call('GET', '/federation', { project: pid })).json;
    assert.deepEqual(fed.models, ['ARC', 'STR', 'MEP']);
    assert.equal(fed.reference, 'ARC');
    assert.ok(fed.checks.length > 3);
    const idx = await t.call('GET', models[2].conversion.urls['index.json'].replace('/api/project-intelligence', ''), { project: pid });
    assert.deepEqual(idx.json.storeys.map(s => s.name), ['00 Ground', '01 First']);

    // Step 6: the native P6 export, mapped by configuration; A1010 kept; WBS (unmapped) kept as source values.
    const fileOf = name => files.find(f => f.name === name).itemId;
    const sug = (await t.call('POST', '/intel/registers/schedule/suggest', { project: pid, body: { accItemId: fileOf('HC-P6-export.csv') } })).json;
    assert.deepEqual(Object.fromEntries(Object.entries(sug.suggestion.columns).map(([k, v]) => [k, v.source])), { id: 'Activity ID', name: 'Activity Name', plannedStart: 'Start', durationDays: 'Original Duration', plannedFinish: 'Finish', predecessors: 'Predecessors' });
    const scheduleMapping = { columns: { ...sug.suggestion.columns, storey: { source: 'WBS' }, discipline: { value: 'Mechanical' }, team: { value: 'Services contractor' } }, dateFormat: 'auto' };
    const unmapped = await t.call('POST', '/intel/registers/schedule/preview', { project: pid, body: { accItemId: fileOf('HC-P6-export.csv') } });
    assert.equal(unmapped.json.preview.fileErrors.length, 6, 'without a mapping the template columns are missing (as before)');
    const preview = (await t.call('POST', '/intel/registers/schedule/preview', { project: pid, body: { accItemId: fileOf('HC-P6-export.csv'), mapping: scheduleMapping } })).json.preview;
    assert.deepEqual([preview.valid, preview.rejected, preview.fileErrors.length], [2, 0, 0], JSON.stringify(preview.errors));
    assert.deepEqual(preview.rowsPreview.map(r => r.id), ['A1010', 'A1020']);
    assert.deepEqual(preview.unmapped, [], 'every P6 column is mapped (WBS → Level / zone)');
    assert.equal((await t.call('POST', '/intel/registers/schedule/import', { project: pid, admin: false, body: { accItemId: fileOf('HC-P6-export.csv'), mapping: scheduleMapping } })).status, 403, 'importing needs configuration rights');
    const imported = (await t.call('POST', '/intel/registers/schedule/import', { project: pid, body: { accItemId: fileOf('HC-P6-export.csv'), mapping: scheduleMapping } })).json;
    assert.equal(imported.committed.created, 2);
    const rec = t.api.internals.intel.root.forProject(pid).record('activity', 'A1010');
    assert.deepEqual([rec.storey, rec.sourceValues['Original Duration'], rec.sourceValues.WBS], ['HC.MEP.L1', '5', 'HC.MEP.L1'], 'original source values are kept with the record');
    assert.equal((await t.call('POST', '/intel/registers/schedule/import', { project: pid, body: { accItemId: fileOf('HC-P6-export.csv'), mapping: scheduleMapping } })).json.committed.unchanged, 2, 're-import detects unchanged rows');
    await t.call('PUT', '/intel/import-profiles', { project: pid, body: { name: 'P6 CSV export', register: 'schedule', mapping: scheduleMapping } });
    const again = (await t.call('POST', '/intel/registers/schedule/suggest', { project: pid, body: { accItemId: fileOf('HC-P6-export.csv') } })).json;
    assert.equal(again.profile.name, 'P6 CSV export', 'a saved mapping template is offered for a file with the same columns');
    // MIDP and the activity links (the client's own headers, mapped manually).
    const midp = (await t.call('POST', '/intel/registers/midp/suggest', { project: pid, body: { accItemId: fileOf('HC-MIDP.csv') } })).json;
    assert.equal((await t.call('POST', '/intel/registers/midp/import', { project: pid, body: { accItemId: fileOf('HC-MIDP.csv'), mapping: midp.suggestion } })).json.committed.created, 2);
    const links = { columns: { id: { source: 'Link Ref' }, activityId: { source: 'Task ID' }, prerequisiteKind: { source: 'Needs (type)' }, prerequisiteId: { source: 'Needs (ref)' }, gate: { source: 'Gate' }, condition: { source: 'Notes' } } };
    assert.equal((await t.call('POST', '/intel/registers/prerequisites/import', { project: pid, body: { accItemId: fileOf('HC-Activity-Links.csv'), mapping: links } })).json.committed.created, 2);

    // Step 8/12: readiness and evidence-supported actions on the client's own ids.
    const ov = (await t.call('GET', '/intel/overview?mode=scenario&asOf=2027-02-20&period=6w', { project: pid })).json;
    assert.deepEqual([ov.summary.activities, ov.summary.BLOCKED, ov.summary.PASSES], [2, 1, 1]);
    const a = (await t.call('GET', '/intel/activities/A1010?mode=scenario&asOf=2027-02-20', { project: pid })).json.activity;
    assert.equal(a.status, 'BLOCKED');
    assert.match(a.prerequisites.find(p => p.refId === 'HC-MEP-SCH-0001').action, /HC-MEP-SCH-0001/);

    // Step 7: organisation from the governance documents; unsupported structures are reported, nothing invented.
    const sync = (await t.call('POST', '/intel/knowledge/sync', { project: pid, body: {} })).json.results;
    const byName = Object.fromEntries(sync.map(r => [r.fileName, r]));
    assert.match(byName['HC-RASCI.csv'].classification, /RASCI/);
    assert.match(byName['HC-Information-Exchange.csv'].classification, /information-exchange/);
    const org = (await t.call('GET', '/intel/knowledge/organisation', { project: pid })).json;
    assert.equal(org.people.length, 4);
    assert.deepEqual(org.reporting.map(r => r.to), ['Project director', 'Project director']);
    const res = (await t.call('GET', '/intel/knowledge/resolve/HC-MEP-SCH-0001', { project: pid })).json;
    assert.deepEqual(res.responsible, [], 'no responsibility is invented: the RASCI is not read and the MIDP names only a team');
    const sum = (await t.call('GET', '/onboarding/summary', { project: pid })).json;
    assert.deepEqual([sum.models.processed, sum.registers.activities, sum.registers.prerequisites], [3, 2, 2]);
    assert.equal(sum.capabilities.find(c => c.id === 'readiness').state, 'available');
    assert.equal(sum.capabilities.find(c => c.id === 'requirements').state, 'available', 'specifications + processed models: Requirement Intelligence is available');
  } finally { t.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('progressive intelligence: a models-only project gets viewing and alignment, never readiness or responsibilities', async () => {
  const t = await start();
  try {
    const pid = await onboard(t, { name: 'Models only', accProjectId: 'b.mock-harbourview' });
    const sum = (await t.call('GET', '/onboarding/summary', { project: pid })).json;
    const state = Object.fromEntries(sum.capabilities.map(c => [c.id, c.state]));
    assert.deepEqual([state.viewer, state.alignment, state.readiness, state.responsibility, state.requirements], ['available', 'available', 'needs', 'needs', 'available'], 'the ACC project holds a specification and models: requirement validation is available (no registers are needed)');
    const ov = (await t.call('GET', '/intel/overview', { project: pid })).json;
    assert.equal(ov.summary.activities, 0, 'no readiness without a schedule and prerequisites');
    assert.equal((await t.call('GET', '/intel/knowledge/organisation', { project: pid })).json.people.length, 0);
  } finally { t.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('isolation: two projects on two (mock) ACC projects with identical GlobalIds and activity ids never mix; permissions are server-side', async () => {
  const t = await start();
  try {
    const a = await onboard(t, { name: 'Harbourview A', accProjectId: 'b.mock-harbourview' });
    const b = await onboard(t, { name: 'Project B', accProjectId: 'b.mock-project-b' });
    const ma = (await t.call('GET', '/models', { project: a })).json.models, mb = (await t.call('GET', '/models', { project: b })).json.models;
    assert.deepEqual(mb.map(m => m.code), ['MEP']);
    const mepA = ma.find(m => m.code === 'MEP'), mepB = mb[0];
    const ida = (await t.call('GET', mepA.conversion.urls['elements.json'].replace('/api/project-intelligence', ''), { project: a })).json.elements.map(e => e.globalId).sort();
    const idb = (await t.call('GET', mepB.conversion.urls['elements.json'].replace('/api/project-intelligence', ''), { project: b })).json.elements.map(e => e.globalId).sort();
    assert.deepEqual(ida, idb, 'the two projects really share GlobalIds');
    assert.notEqual(mepA.conversion.urls['model.glb'], mepB.conversion.urls['model.glb'], 'stored separately per project');
    assert.ok(existsSync(t.api.internals.modelDir(a, mepA.conversion.key)) && existsSync(t.api.internals.modelDir(b, mepB.conversion.key)));
    // Another project's model key under this project's path is not found; an unknown project is refused.
    assert.equal((await t.call('GET', `/models/cache/${b}/${mepA.conversion.key}/index.json`, { project: b })).status, 404);
    assert.equal((await t.call('GET', '/models', { project: 'no-such-project' })).status, 404);
    // Files: project B cannot read project A's ACC items.
    const itemA = (await t.call('GET', '/acc/files', { project: a })).json.files[0].itemId;
    assert.equal((await t.call('GET', `/acc/items/${encodeURIComponent(itemA)}/versions`, { project: b })).status, 404);
    // Same activity ids in both projects.
    const sched = async pid => {
      const f = (await t.call('GET', '/acc/files', { project: pid })).json.files.find(x => x.name === 'HC-P6-export.csv').itemId;
      const mapping = { columns: { id: { source: 'Activity ID' }, name: { source: 'Activity Name' }, plannedStart: { source: 'Start' }, durationDays: { source: 'Original Duration' }, storey: { source: 'WBS' }, discipline: { value: pid === a ? 'Mechanical' : 'Electrical' }, team: { value: 'T' } } };
      return (await t.call('POST', '/intel/registers/schedule/import', { project: pid, body: { accItemId: f, mapping } })).json.committed.created;
    };
    assert.deepEqual([await sched(a), await sched(b)], [2, 2]);
    const disc = async pid => (await t.call('GET', '/intel/activities/A1010', { project: pid })).json.activity.discipline;
    assert.deepEqual([await disc(a), await disc(b)], ['Mechanical', 'Electrical']);
    // Knowledge is project-scoped.
    await t.call('POST', '/intel/knowledge/sync', { project: a, body: {} });
    assert.equal((await t.call('GET', '/intel/knowledge/organisation', { project: b })).json.people.length, 0);
    // Configuration needs rights, checked on the server for every project (a project switch does not bypass it).
    for (const [method, path, body] of [['PUT', '/acc/connection', { hubId: MOCK_HUB_ID, projectId: 'b.mock-harbourview' }], ['PUT', '/models', { models: [] }], ['PUT', '/acc/files', { overrides: {} }], ['DELETE', '/acc/connection', {}]]) {
      assert.equal((await t.call(method, path, { project: b, admin: false, body })).status, 403, `${method} ${path}`);
    }
  } finally { t.close(); rmSync(t.dir, { recursive: true, force: true }); }
});

test('the pre-2.4 single ACC mapping is migrated into the demo projects without reconverting; VTT adapters do not crash on other projects', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-migrate-'));
  try {
    // A legacy data folder: one mapping, one inventory with the VTT models, one converted model cache.
    const ark = { itemId: 'urn:ark', name: 'ARK_NordicLCA_Office_Concrete_BuildingPermit_Revit.ifc', kind: 'IFC model', cdeState: 'WIP', folderPath: ['Project Files'], latestVersion: { versionId: 'v.ark.1', versionNumber: 1 } };
    writeFileSync(join(dir, 'acc-mapping.json'), JSON.stringify({ hubId: 'b.hub', hubName: 'Hub', projectId: 'b.vtt', projectName: 'Project Intelligence POC' }));
    writeFileSync(join(dir, 'inventory.json'), JSON.stringify({ projectId: 'b.vtt', items: [ark], retrievedAt: '2026-12-01T00:00:00Z' }));
    const legacyCache = join(dir, 'models', modelCacheKey('v.ark.1'));
    mkdirSync(legacyCache, { recursive: true });
    for (const f of ['model.glb', 'elements.json', 'diagnostics.json', 'index.json']) writeFileSync(join(legacyCache, f), f === 'elements.json' ? '{"elements":[]}' : f === 'diagnostics.json' ? '{"glbBytes":10}' : f === 'index.json' ? '{"storeys":[]}' : 'glTF');
    writeFileSync(join(legacyCache, 'meta.json'), JSON.stringify({ code: 'ARK', indexVersion: 9999 }));
    // The demo project as it existed before (linked by ACC project id).
    const first = await start({ dir });
    first.api.internals.intel.root.saveProject({ id: 'riverside-vtt', name: 'Riverside · VTT-reconciled', kind: 'demo', fixture: 'vtt', accProjectId: 'b.vtt', accProjectName: 'Project Intelligence POC', assessment: { mode: 'live', period: '6w' } });
    first.api.internals.intel.root.setMeta('accMigrated', '');
    first.close();
    const t = await start({ dir });
    const p = t.api.internals.intel.root.project('riverside-vtt');
    assert.equal(p.acc.projectId, 'b.vtt');
    const reg = JSON.parse(t.api.internals.intel.root.forProject('riverside-vtt').setting('acc.models'));
    assert.deepEqual(reg.map(m => [m.code, m.discipline, m.provenance]), [['ARK', 'Architecture', 'VTT_SOURCE']]);
    const migrated = t.api.internals.modelDir('riverside-vtt', modelCacheKey('v.ark.1'));
    assert.equal(statSync(join(migrated, 'model.glb')).ino, statSync(join(legacyCache, 'model.glb')).ino, 'hard-linked, not copied or reconverted');
    t.close();
    // The VTT adapter functions return "not applicable" for a project without the VTT models.
    assert.equal(storeyCorrespondence({ ARC: { index: { storeys: [] } } }).status, 'not_applicable');
    assert.equal(dataQualityObservations({ ARC: { elements: [] } }, () => null)[0].result, 'Not applicable');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
