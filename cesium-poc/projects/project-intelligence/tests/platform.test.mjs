/**
 * Project Intelligence as a configurable platform: two projects (the Riverside demonstration and the Northgate test
 * dataset) in one store, through the HTTP handlers, with no project-specific code. Covers assessment periods, custom
 * ranges, live mode in the project's time zone, rule configuration and its limits, unknown-evidence policy, filters that
 * keep cross-disciplinary dependencies, persistence across restarts, project isolation, and the Riverside regression.
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createIntelligence } from '../server/intelligence.mjs';
import { resolveAssessment } from '../src/model/assessment.js';
import { normaliseRules, validateRules } from '../src/model/rules.js';

const ACC = { projectId: 'b.proj', projectName: 'Project Intelligence POC' };
const ITEMS = [{ itemId: 'acc-ele', name: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc', kind: 'IFC model', discipline: 'Electrical', primaryModel: 'ELE', cdeState: 'WIP', latestVersion: { versionNumber: 1, versionId: 'v1' } }];

function harness({ dir = mkdtempSync(join(tmpdir(), 'pi-platform-')), acc = () => ACC, clock = () => new Date('2027-03-02T03:00:00Z'), remote = '127.0.0.1', env } = {}) {
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: ITEMS, retrievedAt: '2026-12-04T04:05:00Z' }), getReadyModels: () => [], readModelIndex: () => null,
    requireAps: () => {}, actor: () => 'tester', getAccProject: project => (project ? project.acc ?? null : acc()), clock,
    ...(env ? { canConfigure: req => (req.headers['x-pi-admin-key'] === env.key ? { ok: true, basis: 'administrator key' } : { ok: false, reason: 'Needs the administrator key.' }) } : {}) });
  const call = async (method, path, { body, project, headers = {} } = {}) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = null;
    const res = { writeHead(code) { status = code; }, end(text) { payload = text; } };
    const req = { method, headers: { ...(project ? { 'x-pi-project': project } : {}), ...headers }, socket: { remoteAddress: remote }, url: url.pathname + url.search,
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error, json: null }; }
    return { status, json: JSON.parse(payload) };
  };
  return { intel, call, dir, close: () => intel.root.close(), cleanup: () => { intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}
const NG = 'northgate-test';
const counts = s => [s.activities, s.PASSES, s.AT_RISK, s.BLOCKED, s.INSUFFICIENT_EVIDENCE];
const statusOf = (overview, id) => overview.activities.find(a => a.activityId === id)?.status;

test('Riverside regression: the original configuration still gives 24 / 16 / 5 / 3 and seven ACT-105 blockers', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/riverside/load');
    const o = (await h.call('GET', '/intel/overview', { project: 'riverside' })).json;
    assert.deepEqual(counts(o.summary), [24, 16, 5, 3, 0]);
    assert.equal(o.context.assessmentDate, '2026-12-12');
    assert.equal(o.context.period, '6w');
    assert.equal(o.context.windowEnd, '2027-01-22');
    assert.equal(o.project.name, 'Riverside Commercial Building');
    assert.equal(o.project.savedViews.overviewCut.storey, 'Level 2', 'the Level 2 cut is a saved demo view, not code');
    const a = (await h.call('GET', '/intel/activities/ACT-105', { project: 'riverside' })).json.activity;
    assert.equal(a.directBlockerCount, 7);
    assert.equal(a.status, 'BLOCKED');
  } finally { h.cleanup(); }
});

test('assessment periods and custom ranges recalculate the population and the KPIs (Northgate)', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/northgate/load');
    const get = async q => (await h.call('GET', `/intel/overview?${q}`, { project: NG })).json;
    assert.deepEqual(counts((await get('')).summary), [9, 2, 3, 3, 1], 'the project default is 4 weeks');
    assert.deepEqual(counts((await get('period=7d')).summary), [3, 2, 1, 0, 0]);
    assert.deepEqual(counts((await get('period=2w')).summary), [6, 2, 2, 1, 1]);
    assert.deepEqual(counts((await get('period=6w')).summary), [11, 2, 5, 3, 1]);
    const eight = await get('period=8w');
    assert.deepEqual(counts(eight.summary), [12, 2, 5, 4, 1]);
    assert.equal(eight.context.windowEnd, '2027-04-25');
    const custom = await get('period=custom&start=2027-03-08&end=2027-03-17');
    assert.deepEqual(custom.activities.map(x => x.activityId), ['NG-204', 'NG-205', 'NG-206', 'NG-207', 'NG-208']);
    assert.deepEqual(counts(custom.summary), [5, 0, 2, 2, 1]);
    assert.equal(custom.context.periodLabel, 'Custom 2027-03-08 – 2027-03-17');
    // A later as-of date moves the window and the judgement of recovery dates.
    const later = await get('asOf=2027-03-15&period=2w');
    assert.deepEqual(later.activities.map(x => x.activityId), ['NG-207', 'NG-208', 'NG-209']);
    assert.equal((await h.call('GET', '/intel/overview?period=custom&start=2027-03-10&end=2027-03-01', { project: NG })).status, 400, 'an end before the start is refused');
    assert.equal((await h.call('GET', '/intel/overview?period=custom&start=2027-03-10', { project: NG })).status, 400, 'a custom range needs both dates');
    assert.equal((await h.call('GET', '/intel/overview?period=5w', { project: NG })).status, 400);
    assert.equal((await h.call('GET', '/intel/overview?asOf=2027-02-30', { project: NG })).status, 400, 'an impossible date is refused');
  } finally { h.cleanup(); }
});

test('live mode uses the project local date, not the server date', async () => {
  // 2027-03-02 03:00 UTC is still 1 March in Chicago (Northgate) and already 2 March in London (Riverside).
  const h = harness({ clock: () => new Date('2027-03-02T03:00:00Z') });
  try {
    await h.call('POST', '/intel/fixtures/northgate/load');
    await h.call('POST', '/intel/fixtures/riverside/load');
    assert.equal((await h.call('GET', '/intel/overview?mode=live', { project: NG })).json.context.assessmentDate, '2027-03-01');
    assert.equal((await h.call('GET', '/intel/overview?mode=live&asOf=2020-01-01', { project: 'riverside' })).json.context.assessmentDate, '2027-03-02', 'live ignores a scenario date');
  } finally { h.cleanup(); }
  assert.equal(resolveAssessment({ mode: 'live' }, { timezone: 'Pacific/Auckland' }, new Date('2027-03-01T12:00:00Z')).assessmentDate, '2027-03-02');
});

test('filters narrow the population but keep cross-disciplinary dependencies', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/northgate/load');
    const mech = (await h.call('GET', '/intel/overview?period=6w&discipline=Mechanical', { project: NG })).json;
    assert.deepEqual(counts(mech.summary), [2, 0, 0, 2, 0]);
    assert.deepEqual(counts(mech.unfilteredSummary), [11, 2, 5, 3, 1]);
    const ng204 = mech.activities.find(a => a.activityId === 'NG-204');
    assert.equal(ng204.status, 'BLOCKED', 'still blocked by the Fire Protection clash when filtered to Mechanical');
    assert.ok(ng204.prerequisites.some(p => p.refId === 'NC-01' && p.crossDiscipline && p.classification === 'blocker'));
    assert.equal(mech.crossDisciplinary.count, 1);
    assert.ok(mech.facets.discipline.includes('Fire Protection'), 'facets list every discipline in the window');
    const plumbing = (await h.call('GET', '/intel/overview?period=6w&discipline=Plumbing', { project: NG })).json;
    const ng206 = plumbing.activities.find(a => a.activityId === 'NG-206');
    assert.equal(ng206.status, 'AT_RISK');
    assert.ok(ng206.prerequisites.some(p => p.refId === 'NG-203' && p.crossDiscipline), 'the Fire Protection predecessor stays');
    const zone = (await h.call('GET', '/intel/overview?period=6w&level=Level%2002&zone=Zone%20B', { project: NG })).json;
    assert.deepEqual(zone.activities.map(a => a.activityId), ['NG-208', 'NG-209']);
    const blocked = (await h.call('GET', '/intel/overview?period=6w&status=BLOCKED&owner=Mechanical%20supervisor', { project: NG })).json;
    assert.deepEqual(blocked.activities.map(a => a.activityId), ['NG-204', 'NG-209']);
    const delivery = (await h.call('GET', '/intel/delivery?discipline=Fire%20Protection', { project: NG })).json;
    assert.deepEqual(delivery.deliverables.map(d => d.id).sort(), ['ND-03', 'ND-12']);
  } finally { h.cleanup(); }
});

test('configuration changes the applicable rules; every save is a new version', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/northgate/load');
    const six = async () => (await h.call('GET', '/intel/overview?period=6w', { project: NG })).json;
    const eight = async () => (await h.call('GET', '/intel/overview?period=8w', { project: NG })).json;
    const save = (rules, note) => h.call('PUT', '/intel/config', { project: NG, body: { rules, note } });
    // Procurement (logistics) made advisory: the AHU no longer blocks; the SAFETY fire-stopping material still does.
    let r = await save({ policies: { procurement: { gate: 'Advisory' } } }, 'Procurement advisory for this project');
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.version, 2);
    let o = await eight();
    assert.equal(statusOf(o, 'NG-209'), 'AT_RISK');
    assert.equal(statusOf(o, 'NG-212'), 'BLOCKED');
    const np04 = o.activities.find(a => a.activityId === 'NG-212').prerequisites.find(p => p.refId === 'NP-04');
    assert.equal(np04.gate, 'Mandatory');
    assert.equal(np04.policyRefused, true);
    // Recovery buffer 3 days: ND-03's promised 2 March no longer recovers before 4 March.
    await save({ recoveryMarginDays: 3 }, 'Three-day buffer');
    assert.equal(statusOf(await six(), 'NG-203'), 'BLOCKED');
    // Predecessors mandatory for Interiors only: the ceiling close-up becomes blocked; other disciplines unchanged.
    await save({ recoveryMarginDays: 1, policies: { activity: { gate: 'Mandatory', disciplines: ['Interiors'] } } }, 'Interiors predecessors mandatory');
    o = await six();
    assert.equal(statusOf(o, 'NG-210'), 'BLOCKED');
    assert.equal(statusOf(o, 'NG-206'), 'AT_RISK', 'Plumbing is outside the rule scope');
    // Evidence states: an accepted "Complete" modelling task now passes (production; within its ceiling).
    await save({ policies: { modellingTask: { passStates: ['Validated', 'Complete'] } } }, 'Complete tasks pass');
    assert.equal(statusOf(await six(), 'NG-211'), 'PASSES');
    // Responsible role per kind.
    await save({ policies: { designInput: { responsibleRole: 'Fire engineer of record' } } }, 'Role');
    const config = (await h.call('GET', '/intel/config', { project: NG })).json;
    assert.equal(config.version, 6);
    assert.deepEqual(config.history.map(v => v.version), [6, 5, 4, 3, 2, 1]);
    assert.equal(config.history[0].note, 'Role');
    assert.equal(config.history.at(-1).changedBy, 'fixture');
    assert.equal(config.rules.policies.designInput.responsibleRole, 'Fire engineer of record');
    assert.equal(config.rules.policies.procurement.gate, 'Advisory', 'earlier changes are kept');
    // Riverside's rules are untouched by Northgate's configuration.
    await h.call('POST', '/intel/fixtures/riverside/load');
    assert.deepEqual(counts((await h.call('GET', '/intel/overview', { project: 'riverside' })).json.summary), [24, 16, 5, 3, 0]);
  } finally { h.cleanup(); }
});

test('configuration cannot bypass protected requirements, loosen evidence or be changed without rights', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/northgate/load');
    const save = rules => h.call('PUT', '/intel/config', { project: NG, body: { rules, note: 'x' } });
    for (const [rules, pattern] of [
      [{ policies: { review: { gate: 'Advisory' } } }, /contractual requirements are protected/],
      [{ policies: { designInput: { gate: 'Advisory' } } }, /engineering requirements are protected/],
      [{ policies: { issue: { gate: 'Advisory' } } }, /protected/],
      [{ policies: { deliverable: { passStates: ['Accepted', 'Submitted'] } } }, /"Submitted" is not positive evidence/],
      [{ policies: { deliverable: { passStates: ['Unknown'] } } }, /"Unknown" is not positive evidence/],
      [{ verificationFields: ['agreedCorrection'] }, /cannot be removed/],
      [{ recoveryMarginDays: -2 }, /recovery buffer/],
      [{ unknownEvidence: 'pass' }, /Unknown-evidence policy/],
    ]) {
      const r = await save(rules);
      assert.equal(r.status, 400, JSON.stringify(rules));
      assert.match(r.json.error.errors.join(' '), pattern);
    }
    assert.equal((await h.call('GET', '/intel/config', { project: NG })).json.version, 1, 'nothing invalid was saved');
    assert.deepEqual(validateRules(normaliseRules({})), []);
  } finally { h.cleanup(); }
  const remote = harness({ remote: '203.0.113.9' });
  try {
    await remote.call('POST', '/intel/fixtures/northgate/load');
    const config = (await remote.call('GET', '/intel/config', { project: NG })).json;
    assert.equal(config.canEdit, false);
    assert.match(config.editReason, /administrator/);
    assert.equal((await remote.call('PUT', '/intel/config', { project: NG, body: { rules: { recoveryMarginDays: 0 } } })).status, 403);
    assert.equal((await remote.call('POST', '/intel/projects', { body: { name: 'X' } })).status, 403);
  } finally { remote.cleanup(); }
  const keyed = harness({ env: { key: 'k-123' } });
  try {
    await keyed.call('POST', '/intel/fixtures/northgate/load');
    assert.equal((await keyed.call('PUT', '/intel/config', { project: NG, body: { rules: { recoveryMarginDays: 2 } } })).status, 403);
    assert.equal((await keyed.call('PUT', '/intel/config', { project: NG, headers: { 'x-pi-admin-key': 'k-123' }, body: { rules: { recoveryMarginDays: 2 } } })).status, 200);
  } finally { keyed.cleanup(); }
});

test('unknown evidence stays unknown, or blocks when the project policy says so; it never passes', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/northgate/load');
    let a = (await h.call('GET', '/intel/activities/NG-205', { project: NG })).json.activity;
    assert.equal(a.status, 'INSUFFICIENT_EVIDENCE');
    assert.equal(a.prerequisites[0].classification, 'unknown');
    await h.call('PUT', '/intel/config', { project: NG, body: { rules: { unknownEvidence: 'block' }, note: 'Unknown blocks' } });
    a = (await h.call('GET', '/intel/activities/NG-205', { project: NG })).json.activity;
    assert.equal(a.status, 'BLOCKED');
    assert.equal(a.prerequisites[0].state, 'UNKNOWN', 'the evidence is still recorded as unknown');
    assert.match(a.prerequisites[0].why, /Unknown evidence on a mandatory gate/);
  } finally { h.cleanup(); }
});

test('settings and configuration persist across a restart', async () => {
  const first = harness();
  await first.call('POST', '/intel/fixtures/northgate/load');
  await first.call('PUT', '/intel/config', { project: NG, body: { rules: { recoveryMarginDays: 2 }, assessment: { mode: 'scenario', asOf: '2027-03-08', period: '2w' }, note: 'Persist' } });
  first.close();
  const second = harness({ dir: first.dir });
  try {
    const config = (await second.call('GET', '/intel/config', { project: NG })).json;
    assert.equal(config.rules.recoveryMarginDays, 2);
    assert.equal(config.version, 2);
    const o = (await second.call('GET', '/intel/overview', { project: NG })).json;
    assert.equal(o.context.assessmentDate, '2027-03-08');
    assert.equal(o.context.period, '2w');
  } finally { second.cleanup(); }
});

test('projects are isolated: records, mappings and ACC files never cross projects', async () => {
  let acc = ACC;
  const h = harness({ acc: () => acc });
  try {
    await h.call('POST', '/intel/fixtures/riverside/load');
    await h.call('POST', '/intel/fixtures/northgate/load');
    const projects = (await h.call('GET', '/intel/projects')).json.projects;
    assert.deepEqual(projects.map(p => [p.id, p.kind, p.acc.state]), [['riverside', 'demo', 'linked'], [NG, 'test', 'not_linked']]);
    const ng = (await h.call('GET', '/intel/overview', { project: NG })).json;
    assert.ok(ng.activities.every(a => a.activityId.startsWith('NG-')));
    assert.equal((await h.call('GET', '/intel/activities/ACT-105', { project: NG })).status, 404);
    assert.equal((await h.call('GET', '/intel/activities/NG-204', { project: 'riverside' })).status, 404);
    const ngData = (await h.call('GET', '/intel/data', { project: NG })).json;
    assert.equal(ngData.provenance.accFiles, 0, 'a project not linked to ACC sees no ACC files');
    assert.equal((await h.call('PUT', '/intel/file-mappings/ND-01', { project: NG, body: { itemId: 'acc-ele' } })).status, 409);
    // Riverside maps a file; Northgate is unaffected.
    assert.equal((await h.call('PUT', '/intel/file-mappings/DEL-025', { project: 'riverside', body: { itemId: 'acc-ele' } })).status, 200);
    assert.equal((await h.call('GET', '/intel/data', { project: NG })).json.coverage.find(c => c.kind === 'fileMapping').count, 0);
    // Each project has its OWN ACC connection (Phase 2.4): disconnecting Riverside stops it using ACC files and says why,
    // and nothing about Northgate changes.
    assert.equal((await h.call('PUT', '/intel/projects/riverside', { body: { linkAcc: false } })).status, 200);
    const riverside = (await h.call('GET', '/intel/delivery', { project: 'riverside' })).json;
    assert.equal(riverside.acc.state, 'not_linked');
    assert.ok(riverside.deliverables.every(d => !d.suggestions.length), 'no ACC files are suggested once disconnected');
    assert.equal(riverside.deliverables.find(d => d.id === 'DEL-025').fileMapping.missingFromInventory, true);
    assert.equal((await h.call('PUT', '/intel/file-mappings/DEL-021', { project: 'riverside', body: { itemId: 'acc-ele' } })).status, 409);
    // Removing a project removes only its data.
    assert.equal((await h.call('DELETE', `/intel/projects/${NG}`)).status, 200);
    assert.deepEqual(counts((await h.call('GET', '/intel/overview', { project: 'riverside' })).json.summary), [24, 16, 5, 3, 0]);
    assert.equal((await h.call('GET', '/intel/overview', { project: NG })).status, 404);
  } finally { h.cleanup(); }
});

test('a store written before projects existed is migrated into its own project', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-legacy-'));
  const db = new DatabaseSync(join(dir, 'pi.sqlite'));
  db.exec(`CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, provenance TEXT NOT NULL, register TEXT, file_name TEXT, row INTEGER, row_hash TEXT NOT NULL, import_id INTEGER, imported_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (kind, id));
    CREATE TABLE mappings (kind TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, confirmed_by TEXT, confirmed_at TEXT NOT NULL, PRIMARY KEY (kind, key));
    INSERT INTO records VALUES ('activity', 'ACT-900', '{"name":"Legacy activity","discipline":"Electrical","storey":"Level 2","plannedStart":"2026-12-14","durationDays":2,"team":"E"}', 'SYNTHETIC_DEMO', 'schedule', 'x.xlsx', 2, 'h', 1, '2026-12-01', '2026-12-01');
    INSERT INTO mappings VALUES ('file', 'DEL-1', '{"itemId":"i"}', 'u', '2026-12-01');`);
  db.close();
  const h = harness({ dir });
  try {
    const projects = (await h.call('GET', '/intel/projects')).json;
    assert.equal(projects.defaultProject, 'riverside');
    const o = (await h.call('GET', '/intel/overview?period=custom&start=2026-12-01&end=2026-12-31')).json;
    assert.deepEqual(o.activities.map(a => a.activityId), ['ACT-900']);
    assert.equal(h.intel.root.forProject('riverside').mapping('file', 'DEL-1').itemId, 'i');
  } finally { h.cleanup(); }
});
