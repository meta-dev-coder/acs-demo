/**
 * Role-based navigation: the menus of all seven roles, in order; supporting menus; Administration only with
 * server-reported rights; Personal settings for everyone; landing screen; role-switch and direct-URL resolution;
 * lenses pointing at real screens and tabs; and the server refusing the administration APIs without rights whatever
 * role is claimed (the navigation is presentation only).
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ADMIN_SECTIONS, ENTRIES, HUBS, LANDING, LENSES, NAVIGATION, RELATED, entryById, entryLabel, hubTabs, inNavigation, itemById, lensFor, matchDiscipline, navigationFor, reachable, resolveSection } from '../src/model/navigation.js';
import { ROLES } from '../src/model/roles.js';
import { WORK_REGISTERS } from '../server/workspace/projection.mjs';
import { createIntelligence } from '../server/intelligence.mjs';
import { createServer } from 'node:http';
import { ApsError } from '../../../shared/server/aps/oauth.mjs';
import { createProjectIntelligenceApi } from '../server/api.mjs';
import { createPacer } from '../server/pacing.mjs';
import { createMockAcc } from '../server/mockAcc.mjs';

const label = id => itemById(id).label;
const R = ROLES.map(r => r.id);
/** As specified (final simplification). */
const EXPECTED = {
  'project-manager': [['My Workspace', 'Project Overview', 'Construction Readiness', 'Information Delivery'], { readiness: ['Look-ahead', 'Activity Investigation', 'Issues & Risks'], delivery: ['Critical Deliverables', 'Delivery Status', 'Dependencies'] }],
  'bim-manager': [['My Workspace', 'BIM Quality', 'BIM Coordination', 'Information Delivery', 'Models & Documents'], { 'bim-quality': ['Model Findings', 'Requirements', 'Rule Library', 'Validation Results', 'Run History'], coordination: ['Coordination Findings', 'Issue Resolution'], delivery: ['Model Deliverables', 'Delivery Status'] }],
  'information-manager': [['My Workspace', 'Information Delivery', 'Project Knowledge', 'Models & Documents'], { delivery: ['MIDP / TIDP', 'Information Exchanges', 'Delivery Status'], knowledge: ['Documents', 'Organisation & Responsibilities', 'Dependencies', 'Requirements', 'Validation Queue'] }],
  'bim-coordinator': [['My Workspace', 'BIM Coordination', 'Models & Documents'], { coordination: ['Coordination Findings', 'Issue Resolution', 'Applicable Requirements'] }],
  'document-controller': [['My Workspace', 'Document Management'], { 'document-management': ['Document Register', 'Submissions & Reviews', 'Delivery Deadlines', 'Acknowledgements', 'Versions'] }],
  'design-engineer': [['My Workspace', 'Engineering', 'BIM Coordination', 'Models & Documents'], { engineering: ['Design Inputs', 'Design Deliverables', 'Equipment Intelligence', 'Requirements'], coordination: ['Coordination Findings', 'Issue Resolution'] }],
  'bim-modeller': [['My Workspace', 'Modelling', 'Models & Documents'], { modelling: ['My Modelling Tasks', 'Model Corrections', 'Coordination Issues', 'Applicable Requirements'] }],
};
const SCREENS = ['workspace', 'register', 'overview', 'intelligence', 'delivery', 'models', 'knowledge', 'requirements', 'reports', 'setup', 'data', 'settings', 'preferences'];
/** Every Phase 3.1 sidebar entry id: each must still open (directly, as a hub tab, or through an alias). */
const PHASE31_ENTRIES = ['workspace', 'overview', 'bim-overview', 'information-overview', 'readiness', 'issues', 'delivery', 'design-deliverables', 'exchanges', 'design-inputs', 'coordination', 'issue-resolution', 'model-quality',
  'modelling-tasks', 'model-corrections', 'models', 'document-register', 'submissions', 'equipment', 'knowledge', 'requirements', 'setup', 'data', 'settings', 'preferences', 'intelligence'];

test('all seven roles: 2–5 sidebar items, the specified order and hub tabs; no More, no Administration, no Personal settings in the sidebar', () => {
  assert.deepEqual(Object.keys(NAVIGATION).sort(), [...R].sort());
  for (const role of R) {
    const n = navigationFor(role, { canConfigure: true });
    assert.deepEqual(n.primary.map(label), EXPECTED[role][0], role);
    assert.ok(n.primary.length >= 2 && n.primary.length <= 5, `${role}: ${n.primary.length} items`);
    assert.equal(n.primary[0], LANDING);
    assert.equal(n.reference, undefined, 'no More group');
    for (const [hub, tabs] of Object.entries(EXPECTED[role][1])) assert.deepEqual(hubTabs(hub, role).map(t => t.label ?? ENTRIES[t.entry].label), tabs, `${role} ${hub}`);
    assert.ok(!n.primary.some(id => ADMIN_SECTIONS.includes(id) || id === 'preferences'), 'administration and personal settings are in the header');
  }
});

test('central configuration: every route has a label, icon and screen; hub tabs open real entries and registers', () => {
  const TABS = { intelligence: ['lookahead', 'investigation'], knowledge: ['documents', 'organisation', 'dependencies', 'queue'], requirements: ['requirements', 'rules', 'results', 'history'], models: ['model', 'documents', 'equipment'], delivery: ['all', 'missing', 'pending', 'authorised', 'unknown'] };
  for (const e of Object.values(ENTRIES)) {
    assert.ok(e.label && e.icon && SCREENS.includes(e.screen), e.id);
    if (e.register) assert.ok(WORK_REGISTERS[e.register], `${e.id} → register ${e.register}`);
    for (const v of Object.values(e.query)) assert.ok((TABS[e.screen] ?? []).includes(v), `${e.id} ${v}`);
  }
  for (const [id, h] of Object.entries(HUBS)) for (const tabs of [h.tabs, ...Object.values(h.byRole ?? {})]) {
    assert.ok(tabs.length >= 2 && tabs.length <= 5, `${id}: one level of 2–5 tabs`);
    for (const t of tabs) assert.ok(ENTRIES[t.entry] && ENTRIES[t.entry].available !== false, `${id}/${t.id} → ${t.entry}`);
  }
  assert.equal(entryLabel(ENTRIES.requirements), 'Requirement Intelligence');
});

test('every Phase 3.1 navigation entry still opens: old deep links go to the right parent workspace and tab', () => {
  for (const id of PHASE31_ENTRIES) for (const role of R) {
    const r = resolveSection(role, id, { canConfigure: true });
    assert.notEqual(r.section, null, `${role} ${id}`);
    assert.ok(r.redirected === null, `${role} ${id} → ${JSON.stringify(r)}`);
  }
  const at = (role, id, query = {}) => { const r = resolveSection(role, id, { query }); return `${r.section}/${r.sub ?? ''}`; };
  assert.equal(at('project-manager', 'intelligence'), 'readiness/lookahead');
  assert.equal(at('project-manager', 'readiness', { tab: 'investigation' }), 'readiness/investigation', 'old ?section=readiness&tab=investigation');
  assert.equal(at('project-manager', 'issues'), 'readiness/issues');
  assert.equal(at('bim-manager', 'model-quality'), 'bim-quality/findings');
  assert.equal(at('bim-manager', 'requirements', { tab: 'rules' }), 'bim-quality/rules');
  assert.equal(at('bim-manager', 'results'), 'bim-quality/results');
  assert.equal(at('information-manager', 'exchanges'), 'delivery/exchanges');
  assert.equal(at('document-controller', 'document-register'), 'document-management/register');
  assert.equal(at('document-controller', 'submissions'), 'document-management/submissions');
  assert.equal(at('design-engineer', 'equipment'), 'engineering/equipment');
  assert.equal(at('design-engineer', 'design-deliverables'), 'engineering/deliverables');
  assert.equal(at('bim-modeller', 'model-corrections'), 'modelling/corrections');
  assert.equal(at('bim-coordinator', 'issue-resolution'), 'coordination/resolution');
  assert.equal(at('bim-coordinator', 'coordination-findings'), 'coordination/findings');
  assert.equal(at('bim-manager', 'bim-overview'), 'overview/', 'an alias');
  assert.equal(at('project-manager', 'delivery'), 'delivery/status', 'an old ?section=delivery link opens the delivery screen');
  assert.equal(resolveSection('project-manager', 'delivery', { fromNav: true }).sub, 'critical', 'the sidebar opens the first tab');
  // a shared screen a role does not have in a hub still opens on its own (direct link / record drill-down)
  assert.equal(at('document-controller', 'issues'), 'issues/');
  assert.deepEqual(resolveSection('project-manager', 'reports'), { section: 'workspace', sub: null, redirected: 'unavailable' });
});

test('every capability a role had in its Phase 3.1 sidebar is still reachable: a hub tab, the sidebar, a contextual link or the header', () => {
  const OLD = { 'project-manager': ['overview', 'lookahead', 'midp', 'issues', 'knowledge-dependencies', 'models', 'requirements'],
    'bim-manager': ['overview', 'coordination-findings', 'requirements', 'model-quality', 'midp', 'models', 'knowledge-queue', 'lookahead'],
    'information-manager': ['overview', 'midp', 'exchanges', 'requirements', 'knowledge-documents', 'models', 'lookahead', 'coordination-findings'],
    'bim-coordinator': ['coordination-findings', 'issue-resolution', 'models', 'requirements', 'overview', 'lookahead', 'midp', 'knowledge-documents'],
    'document-controller': ['document-register', 'submissions', 'midp', 'knowledge-documents'],
    'design-engineer': ['design-inputs', 'design-deliverables', 'equipment', 'coordination-findings', 'requirements', 'models', 'lookahead', 'knowledge-dependencies'],
    'bim-modeller': ['modelling-tasks', 'model-corrections', 'coordination-findings', 'models', 'requirements', 'midp', 'lookahead'] };
  const CONTEXTUAL = { midp: 'record links (Investigate deliverable)', 'knowledge-documents': 'record links (Open in Project Knowledge)', 'knowledge-dependencies': 'Investigate dependency / Dependencies tab', models: 'Open in Models', requirements: 'Open applicable requirement', 'knowledge-queue': 'Open validation queue' };
  const missing = [];
  for (const [role, ids] of Object.entries(OLD)) {
    const r = reachable(role);
    const related = new Set((RELATED[role] ?? []).flatMap(id => (HUBS[id] ? hubTabs(id, role).map(t => t.entry) : [id])));
    for (const id of ids) if (!r.has(id) && !related.has(id) && !CONTEXTUAL[id]) missing.push(`${role}: ${id}`);
  }
  assert.deepEqual(missing, []);
});

test('administration needs server-reported rights (header menu); role preview hides it without changing them; role change resolution', () => {
  for (const role of R) {
    assert.deepEqual(navigationFor(role).admin, []);
    assert.deepEqual(navigationFor(role, { canConfigure: true }).admin, ['setup', 'data', 'settings']);
    assert.deepEqual(navigationFor(role, { canConfigure: true, preview: true }).admin, []);
  }
  for (const id of ADMIN_SECTIONS) assert.equal(resolveSection('bim-manager', id).redirected, 'admin');
  assert.equal(resolveSection('bim-manager', 'data', { canConfigure: true, preview: true }).redirected, 'admin');
  assert.equal(resolveSection('document-controller', 'lookahead', { roleChanged: true }).redirected, 'role');
  assert.equal(inNavigation('design-engineer', 'equipment'), true);
  assert.equal(inNavigation('bim-modeller', 'model-corrections'), true);
});

test('disciplines and lenses', () => {
  assert.equal(matchDiscipline('Mechanical', ['Architecture', 'Electrical', 'HVAC']), 'HVAC');
  assert.equal(matchDiscipline('Civil', ['Electrical']), null);
  for (const [role, screens] of Object.entries(LENSES)) for (const lens of Object.values(screens)) for (const a of lens.actions) if (a.section) assert.ok(itemById(a.section), `${role} → ${a.section}`);
  assert.equal(lensFor('project-manager', 'workspace'), null);
  assert.equal(entryById('nonesuch'), null);
});

test('server: administration APIs refuse requests without configuration rights whatever role is claimed; shared screens still answer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-nav-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => [], readModelIndex: () => null, requireAps: () => {}, actor: () => 'tester',
    getAccProject: () => ({ projectId: 'b.proj', projectName: 'Project Intelligence POC' }), env: {} });
  const call = async (method, path, { remote = '127.0.0.1', headers = {} } = {}) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = null;
    const res = { writeHead(code) { status = code; }, end(text) { payload = text; } };
    const req = { method, headers: { 'x-pi-project': 'riverside-vtt', ...headers }, socket: { remoteAddress: remote }, url: url.pathname + url.search, async *[Symbol.asyncIterator]() {} };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, text: '' }; }
    return { status, text: payload, json: JSON.parse(payload) };
  };
  try {
    assert.equal((await call('POST', '/intel/fixtures/vtt/load')).status, 200);
    for (const role of [...ROLES.map(r => r.id), 'administrator']) {
      const remote = { remote: '203.0.113.9', headers: { 'x-pi-role': role } };
      for (const path of ['/intel/data', '/intel/reconciliation', '/intel/import-profiles']) assert.equal((await call('GET', path, remote)).status, 403, `${role} ${path}`);
      const projects = await call('GET', '/intel/projects', remote);
      assert.equal(projects.json.canConfigure, false, `${role}: the role grants no rights`);
      for (const path of ['/intel/overview', `/intel/workspace?role=${role}`, '/intel/delivery']) assert.equal((await call('GET', path, remote)).status, 200, `${role} ${path}`);
    }
    // a local administrator session (the server's own rule) has the rights
    assert.equal((await call('GET', '/intel/data')).status, 200);
    assert.equal((await call('GET', '/intel/projects')).json.canConfigure, true);
  } finally { intel.root.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('server: ACC discovery and onboarding (Project setup) need configuration rights; the role header changes nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-nav-api-'));
  const aps = { authMode: 'app', dataClient: () => { throw new ApsError('NOT_AUTHENTICATED', 401, 'No real Autodesk connection in this test.'); } };
  const api = createProjectIntelligenceApi({ aps, dm: {}, mockAcc: createMockAcc(), logger: { info() {}, warn() {}, error() {} }, pacer: createPacer({ minGapMs: 0 }),
    canConfigure: req => (req.headers['x-test-admin'] === 'yes' ? { ok: true, basis: 'test administrator' } : { ok: false, reason: 'Needs administrator rights.' }),
    config: { dataDir: dir, projectNameHint: '', maxFolders: 100, maxModelBytes: 1e9 } });
  const server = createServer((req, res) => api.middleware(req, res, () => { res.statusCode = 404; res.end('next'); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/project-intelligence`;
  try {
    assert.equal((await fetch(`${base}/intel/fixtures/vtt/load`, { method: 'POST', headers: { 'x-test-admin': 'yes', 'content-type': 'application/json' }, body: '{}' })).status, 200);
    const P = { 'x-pi-project': 'riverside-vtt' };
    for (const path of ['/acc/projects', '/acc/folders?hubId=x&projectId=y', '/acc/capabilities', '/onboarding/summary', '/intel/data']) {
      for (const role of ROLES.map(r => r.id)) assert.equal((await fetch(`${base}${path}`, { headers: { ...P, 'x-pi-role': role } })).status, 403, `${role} ${path}`);
      assert.notEqual((await fetch(`${base}${path}`, { headers: { ...P, 'x-test-admin': 'yes' } })).status, 403, `administrator ${path}`);
    }
    assert.equal((await fetch(`${base}/status`, { headers: P })).status, 200, 'the status every screen reads stays open');
  } finally { server.close(); api.internals.intel.root.close(); rmSync(dir, { recursive: true, force: true }); }
});
