/**
 * My Workspace (Phase 3): the priority projection and the seven role perspectives.
 *
 *  - pure projection tests on synthetic records (no project data): priority order and reasons, resolution, deadline
 *    and period changes, missing contacts, unconfirmed links, empty states, discipline filtering;
 *  - API tests on ISOLATED projects (riverside-kg-test, northgate-test; the Riverside · VTT project is only read):
 *    all roles from the same items, cross-role consistency, waiting views, document-version changes (new person,
 *    new dependency, new deadline) taking effect only after validation, permissions (the role is a perspective, not a
 *    right), drafts (never sent), project independence, and the Riverside · VTT baseline left unchanged.
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createIntelligence } from '../server/intelligence.mjs';
import { annotate, coordinationState, disciplineOf, personaRoles, projectRoleNames, projectWorkItems, reconciliationIndex, registerItems, registerKpis, roleKpis, waitingViews, PERSONA_PATTERNS, WORK_REGISTERS } from '../server/workspace/projection.mjs';
import { ROLES } from '../src/model/roles.js';

const DIR = fileURLToPath(new URL('../scenario/knowledge-tests/', import.meta.url));
const P01 = join(DIR, 'acc-governance-p01');
const ROLE_IDS = ROLES.map(r => r.id);

// ---------------------------------------------------------------- pure projection (synthetic, project-free)

const rec = (kind, id, extra = {}) => ({ kind, id, _meta: { provenance: 'SIMULATED_WORKFLOW', fileName: 'test-register.csv', row: 1 }, ...extra });
const act = (activityId, plannedStart, prerequisites, status = 'BLOCKED') => ({ activityId, name: `Activity ${activityId}`, plannedStart, status, explanation: `${activityId} test`, riskCount: 0, unknownCount: 0, directBlockerCount: prerequisites.filter(p => p.classification === 'blocker').length,
  prerequisites: prerequisites.map(p => ({ gate: 'Mandatory', state: 'PENDING', kind: 'design input', mappingSource: 'EXPLICIT', ...p })) });
function facts(records, activities = [], extra = {}) {
  return { project: { id: 'synthetic' }, records, assessment: { activities }, assessmentDate: '2030-03-10', windowEnd: '2030-04-21', delivery: [], st: null, engineeringPending: new Set(), equipmentGaps: [], governance: [], ...extra };
}

test('priority is an ordered list of reasons: blocks an activity > overdue > puts at risk > due in the period > other; ids are stable', () => {
  const records = [
    rec('designInput', 'X-4', { title: 'Due later in the period', requiredBy: '2030-04-01', owner: 'Structural engineer', status: 'In progress' }),
    rec('designInput', 'X-1', { title: 'Blocks an activity', requiredBy: '2030-03-20', owner: 'Electrical design lead', status: 'In progress' }),
    rec('designInput', 'X-2', { title: 'Overdue', requiredBy: '2030-03-01', owner: 'Mechanical design lead', status: 'In progress' }),
    rec('designInput', 'X-3', { title: 'At risk', requiredBy: '2030-05-30', owner: 'Fire engineer', status: 'In progress' }),
    rec('designInput', 'X-5', { title: 'No date', owner: 'Architect', status: 'In progress' }),
    rec('designInput', 'X-6', { title: 'Approved', owner: 'Architect', status: 'Approved' }),
  ];
  const acts = [act('A-1', '2030-03-15', [{ refId: 'X-1', classification: 'blocker' }]), act('A-2', '2030-03-25', [{ refId: 'X-3', classification: 'risk' }], 'AT_RISK')];
  const items = projectWorkItems(facts(records, acts)).filter(i => i.sourceKind === 'designInput').sort((a, b) => a.priority.sortKey.localeCompare(b.priority.sortKey));
  assert.deepEqual(items.map(i => i.sourceId), ['X-1', 'X-2', 'X-3', 'X-4', 'X-5'], 'approved inputs are not work items');
  assert.deepEqual(items.map(i => i.priority.tier), [1, 2, 3, 4, 5]);
  assert.match(items[0].priority.reasons[0], /^blocks A-1 \(Mandatory, starts 2030-03-15\)/);
  assert.match(items[1].priority.reasons[0], /^overdue by 9 days \(due 2030-03-01\)/);
  assert.match(items[2].priority.reasons[0], /^puts A-2 at risk/);
  assert.match(items[3].priority.reasons[0], /^due 2030-04-01 \(in 22 days\)/);
  assert.deepEqual(items[4].priority.reasons, []);
  assert.ok(items.every(i => i.id === `WI-designInput-${i.sourceId}` && i.priority.reasons.every(r => !/score|probability|%/.test(r))), 'stable ids, no scores');
  // the same facts → the same items (deterministic)
  assert.deepEqual(projectWorkItems(facts(records, acts)).map(i => i.id), projectWorkItems(facts(records, acts)).map(i => i.id));
  // the activities appear as readiness items for the project manager, ranked first when blocked
  const view = projectWorkItems(facts(records, acts)).map(i => annotate(i, 'project-manager', [], null)).filter(Boolean);
  assert.ok(view.some(i => i.sourceId === 'A-1' && i.type === 'activity_readiness' && i.status === 'BLOCKED'));
});

test('dynamic (pure): a resolved finding leaves, a moved deadline re-ranks, the period decides what is "due", a 1-day overdue is singular', () => {
  const base = [rec('issue', 'C-1', { title: 'Clash', status: 'Open', dueDate: '2030-03-12', owner: 'BIM coordinator', severity: 'High' })];
  let [it] = projectWorkItems(facts(base));
  assert.equal(it.priority.tier, 4); assert.ok(it.priority.reasons.includes('high severity'));
  assert.equal(projectWorkItems(facts([{ ...base[0], status: 'Verified closed' }])).length, 0, 'a verified-closed finding is no longer a work item');
  [it] = projectWorkItems(facts([{ ...base[0], dueDate: '2030-03-09' }]));
  assert.equal(it.priority.tier, 2); assert.equal(it.overdue, true); assert.match(it.priority.reasons[0], /^overdue by 1 day \(/);
  // a shorter period: the date falls outside it, so it is no longer "due in the period"
  [it] = projectWorkItems(facts([{ ...base[0], dueDate: '2030-04-10' }], [], { windowEnd: '2030-03-24' }));
  assert.equal(it.priority.tier, 5);
  [it] = projectWorkItems(facts([{ ...base[0], dueDate: '2030-04-10' }], [], { windowEnd: '2030-04-21' }));
  assert.equal(it.priority.tier, 4);
  [it] = projectWorkItems(facts([{ ...base[0], dueDate: '2030-03-10' }]));
  assert.match(it.priority.reasons[0], /on the assessment date/);
});

test('responsibility: register owner without a contact is reported as such; no person is invented; unknown responsibility stays unknown', () => {
  const items = projectWorkItems(facts([rec('designInput', 'X-1', { title: 'Owned', owner: 'Electrical design lead', status: 'Open' }), rec('designInput', 'X-2', { title: 'Unowned', status: 'Open' })]));
  const owned = items.find(i => i.sourceId === 'X-1'), unowned = items.find(i => i.sourceId === 'X-2');
  assert.deepEqual({ role: owned.responsible.role, basis: owned.responsible.basis, contact: owned.responsible.contact }, { role: 'Electrical design lead', basis: 'register field', contact: null });
  assert.equal(unowned.responsible, null);
  const de = annotate(owned, 'design-engineer', ['Electrical design lead'], 'Electrical');
  assert.equal(de.role.mine, true);
  assert.equal(annotate(unowned, 'design-engineer', ['Electrical design lead'], 'Electrical'), null, 'an unowned input is not attributed to anyone');
});

test('personas and disciplines come from the project\'s own role names; a project mapping overrides the defaults', () => {
  const names = projectRoleNames([rec('designInput', 'a', { owner: 'Electrical design lead' }), rec('review', 'b', { reviewer: 'HVAC engineer' }), rec('issue', 'c', { owner: 'BIM coordinator' }), rec('modellingTask', 'd', { assignee: 'ELE BIM modeller' }), rec('deliverable', 'e', { owner: 'Package manager' })], null);
  assert.deepEqual(personaRoles('design-engineer', null, names), ['Electrical design lead', 'HVAC engineer']);
  assert.deepEqual(personaRoles('design-engineer', 'Mechanical', names), ['HVAC engineer']);
  assert.deepEqual(personaRoles('bim-modeller', 'Electrical', names), ['ELE BIM modeller']);
  assert.deepEqual(personaRoles('bim-coordinator', null, names), ['BIM coordinator']);
  assert.deepEqual(personaRoles('project-manager', null, names), ['Package manager']);
  assert.deepEqual(personaRoles('design-engineer', null, names, { 'design-engineer': ['Package manager'] }), ['Package manager'], 'the project mapping wins');
  assert.equal(disciplineOf('Fire protection supervisor'), 'Fire');
  assert.equal(disciplineOf('Planner'), null);
  assert.equal(Object.keys(PERSONA_PATTERNS).length, 7);
});

test('KPIs: every count lists the items behind it; empty projects give zeros and an explained empty waiting view', () => {
  const items = projectWorkItems(facts([rec('designInput', 'X-1', { title: 'I', requiredBy: '2030-03-01', owner: 'Electrical design lead', status: 'Open' })]));
  for (const role of ROLE_IDS) {
    const view = items.map(i => annotate(i, role, ['Electrical design lead'], null)).filter(Boolean);
    const kpis = roleKpis(role, view, items, { activities: 0 });
    assert.ok(kpis.length >= 4 && kpis.length <= 5, `${role}: 4–5 KPIs`);
    const ids = new Set([...view, ...items].map(i => i.id));
    for (const k of kpis) assert.ok(k.ids.every(id => ids.has(id)), `${role} ${k.id}: the KPI lists work items`);
  }
  const empty = projectWorkItems(facts([]));
  assert.deepEqual(empty, []);
  assert.match(waitingViews(empty, []).note, /No project role matches/);
});

// ---------------------------------------------------------------- API (isolated projects)

function harness() {
  const dir = mkdtempSync(join(tmpdir(), 'pi-ws-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => [], readModelIndex: () => null, requireAps: () => {}, actor: () => 'tester',
    getAccProject: () => ({ projectId: 'b.proj', projectName: 'Project Intelligence POC' }), knowledgeProvider: null, env: {} });
  const call = async (method, path, { body, project = 'riverside-kg-test', remote = '127.0.0.1', headers = {} } = {}) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = null;
    const res = { writeHead(code) { status = code; }, end(text) { payload = text; } };
    const req = { method, headers: { 'x-pi-project': project, ...headers }, socket: { remoteAddress: remote }, url: url.pathname + url.search,
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error, json: null, text: '' }; }
    return { status, json: JSON.parse(payload), text: payload };
  };
  const upload = (file, { project = 'riverside-kg-test', docId, versionNumber = 1, name } = {}) => call('POST', '/intel/knowledge/upload', { project,
    body: { fileName: name ?? file.split('/').pop(), contentBase64: readFileSync(file).toString('base64'), docId: docId ?? `acc:${name ?? file.split('/').pop()}`, versionNumber, ai: false } });
  const ws = async (role, q = '', opts = {}) => { const r = await call('GET', `/intel/workspace?role=${role}${q}`, opts); assert.equal(r.status, 200, `${role}: ${r.error?.message ?? ''}`); return r.json; };
  return { call, upload, ws, cleanup: () => { intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}
async function kgProject(h) {
  assert.equal((await h.call('POST', '/intel/fixtures/vtt/load')).status, 200);
  assert.equal((await h.call('POST', '/intel/fixtures/vtt-kg-test/load')).status, 200);
  for (const f of readdirSync(P01)) assert.equal((await h.upload(join(P01, f))).status, 200, f);
}

test('seven perspectives over ONE set of items: an item is identical in every role that shows it; every item has evidence and reasons', async () => {
  const h = harness();
  try {
    await kgProject(h);
    const views = {};
    for (const role of ROLE_IDS) views[role] = await h.ws(role, role === 'design-engineer' || role === 'bim-modeller' ? '&discipline=Electrical' : '');
    for (const role of ROLE_IDS) {
      const v = views[role];
      assert.equal(v.role.id, role);
      assert.ok(v.items.length > 0, `${role} has work items`);
      assert.ok(v.kpis.length >= 4 && v.kpis.length <= 5, `${role}: 4–5 KPIs`);
      const ids = new Set(v.items.map(i => i.id));
      for (const k of v.kpis) assert.ok(k.ids.every(id => ids.has(id)), `${role} ${k.id}: a KPI filters the list`);
      for (const i of v.items) {
        assert.ok(i.evidence.provenance && i.evidence.validation, `${i.id} provenance`);
        assert.ok(i.priority.tier === 5 || i.priority.reasons.length, `${i.id}: a ranked item says why`);
        assert.ok(i.role.relevance && i.role.actions.length, `${i.id}: relevance and actions`);
      }
    }
    // cross-role consistency
    const seen = new Map();
    for (const role of ROLE_IDS) for (const i of views[role].items) {
      const facts = JSON.stringify({ status: i.status, due: i.due, overdue: i.overdue, responsible: i.responsible?.role ?? null, priority: i.priority, evidence: i.evidence, upstream: i.upstream.map(u => u.id), downstream: i.downstream.map(d => d.id) });
      if (seen.has(i.id)) assert.equal(facts, seen.get(i.id).facts, `${i.id} differs between ${seen.get(i.id).role} and ${role}`); else seen.set(i.id, { role, facts });
    }
    const multi = [...seen.keys()].filter(id => ROLE_IDS.filter(r => views[r].items.some(i => i.id === id)).length > 1);
    assert.ok(multi.length >= 5, `items shared between perspectives (${multi.length})`);
    // the KPIs are counts of the projected items, which come from the readiness engine's own summary
    const pm = views['project-manager'], sum = pm.summary;
    assert.equal(pm.kpis.find(k => k.id === 'intervention').value, sum.activities - sum.PASSES);
    assert.equal(pm.kpis.find(k => k.id === 'blocked').value, sum.BLOCKED);
    assert.equal(pm.kpis.find(k => k.id === 'risk').value, sum.AT_RISK);
    assert.equal(pm.kpis.find(k => k.id === 'evidence').value, sum.INSUFFICIENT_EVIDENCE);
  } finally { h.cleanup(); }
});

test('cross-role scenario: the HVAC input is waited for by Electrical, provided by Mechanical, and shown as awaiting confirmation (never a confirmed blocker)', async () => {
  const h = harness();
  try {
    await kgProject(h);
    const ele = await h.ws('design-engineer', '&discipline=Electrical');
    const w = ele.waiting.forOthers.find(x => x.item === 'WI-designInput-DI-001');
    assert.ok(w, JSON.stringify(ele.waiting.forOthers.map(x => x.item)));
    assert.equal(w.provider, 'Mechanical design lead');
    assert.equal(w.operational, 'applicability awaiting engineering confirmation');
    const mech = await h.ws('design-engineer', '&discipline=Mechanical');
    assert.ok(mech.waiting.forMe.some(x => x.item === 'WI-designInput-DI-001'), 'the Mechanical perspective owes it');
    const im = await h.ws('information-manager');
    const di = im.items.find(i => i.id === 'WI-designInput-DI-001');
    assert.ok(di && di.unconfirmedLinks, 'the dependency chain is shown as unconfirmed');
    assert.ok(di.downstream.filter(d => ['DI-002', 'DI-003'].includes(d.id)).every(d => d.link === 'awaiting engineering confirmation'));
    assert.ok(!di.priority.reasons.some(r => /^blocks /.test(r)), 'not presented as blocking an activity');
    // the queue keeps them unconfirmed: the workspace confirmed nothing
    const q = (await h.call('GET', '/intel/knowledge/queue')).json;
    assert.ok(q.inferred.length >= 2);
    // item detail: same facts as the list, record provenance, draftable
    const d = (await h.call('GET', '/intel/workspace/items/WI-designInput-DI-001?role=design-engineer&discipline=Electrical')).json;
    assert.equal(d.item.status, di.status); assert.equal(d.record.id, 'DI-001'); assert.equal(d.draftable, true);
    assert.equal((await h.call('GET', '/intel/workspace/items/WI-designInput-NOPE?role=project-manager')).status, 404);
  } finally { h.cleanup(); }
});

test('dynamic: new person, new deadline and new dependency in document versions change the workspace only after validation', async () => {
  const h = harness();
  try {
    await kgProject(h);
    const item = async () => (await h.ws('information-manager')).items.find(i => i.id === 'WI-designInput-DI-001');
    const waitingEle = async () => (await h.ws('design-engineer', '&discipline=Electrical')).waiting.forOthers.find(x => x.item === 'WI-designInput-DI-001');
    const before = await item();
    assert.equal(before.responsible.contact.people[0].name, 'Demo contact 22');
    assert.equal((await waitingEle()).requiredBy, '2026-12-01');
    const act116 = async () => (await h.ws('project-manager')).items.find(i => i.id === 'WI-activity-ACT-116');
    const pmBefore = await act116();
    await h.upload(join(DIR, 'B-RIV-Contact-Directory_P02.csv'), { docId: 'acc:RIV-Contact-Directory.csv', versionNumber: 2, name: 'RIV-Contact-Directory.csv' });
    await h.upload(join(DIR, 'H-RIV-Design-Interface-Matrix_P02_dependency-and-deadline.csv'), { docId: 'acc:RIV-Design-Interface-Matrix.csv', versionNumber: 2, name: 'RIV-Design-Interface-Matrix.csv' });
    // proposed only: nothing changes
    assert.equal((await item()).responsible.contact.people[0].name, 'Demo contact 22');
    assert.equal((await waitingEle()).requiredBy, '2026-12-01');
    assert.deepEqual(await act116(), pmBefore);
    // the governance review appears for the information manager
    const im = await h.ws('information-manager');
    assert.ok(im.items.some(i => i.type === 'governance_review' && /version/i.test(`${i.title} ${i.fields.category ?? ''} ${i.sourceId}`)), JSON.stringify(im.items.filter(i => i.type === 'governance_review').map(i => i.title)));
    // validation by an authorised person
    const q = (await h.call('GET', '/intel/knowledge/queue')).json;
    for (const c of q.versionChanges) assert.equal((await h.call('POST', `/intel/knowledge/versions/${encodeURIComponent(c.docId)}/decision`, { body: { action: 'accept', version: c.toVersion } })).status, 200);
    const dep = q.versionChanges.find(c => c.fileName === 'RIV-Design-Interface-Matrix.csv').addedRelations.find(r => r.type === 'depends_on' && r.subject === 'ACT-116');
    await h.call('POST', `/intel/knowledge/relations/${dep.relationId}/decision`, { body: { action: 'confirm', gate: 'Mandatory', note: 'test: engineer confirmed' } });
    const after = await item();
    assert.equal(after.responsible.contact.people[0].name, 'Demo contact 30', 'responsibility change');
    assert.equal((await waitingEle()).requiredBy, '2026-11-24', 'deadline change');
    assert.ok(after.activities.some(a => a.id === 'ACT-116' && a.gate === 'Mandatory'), 'the validated dependency links the input to ACT-116');
    assert.ok(after.priority.reasons.some(r => /ACT-116/.test(r)), after.priority.reasons.join(' | '));
    const pmAfter = await act116();
    assert.ok(pmAfter && pmAfter.status !== 'PASSES', 'ACT-116 now needs intervention');
  } finally { h.cleanup(); }
});

test('missing contact: a role with no assigned person says so; the draft never invents a recipient', async () => {
  const h = harness();
  try {
    await kgProject(h);
    await h.upload(join(DIR, 'E-RIV-Contact-Directory_no-mechanical-lead.csv'), { docId: 'acc:RIV-Contact-Directory.csv', versionNumber: 2, name: 'RIV-Contact-Directory.csv' });
    const c = (await h.call('GET', '/intel/knowledge/queue')).json.versionChanges.find(x => x.fileName === 'RIV-Contact-Directory.csv');
    await h.call('POST', `/intel/knowledge/versions/${encodeURIComponent(c.docId)}/decision`, { body: { action: 'accept', version: c.toVersion } });
    const it = (await h.ws('information-manager')).items.find(i => i.id === 'WI-designInput-DI-001');
    assert.equal(it.responsible.role, 'Mechanical design lead');
    assert.ok(!it.responsible.contact?.people?.length, 'no person');
    const d = (await h.call('GET', '/intel/knowledge/draft?record=DI-001&type=information')).json;
    assert.ok(!d.to || /not established/i.test(JSON.stringify(d.to)) || !/@/.test(JSON.stringify(d.to)), JSON.stringify(d.to));
    assert.match(JSON.stringify(d), /not established/i);
  } finally { h.cleanup(); }
});

test('drafts: each type has its own recipient and wording, and is a draft only (no send route exists)', async () => {
  const h = harness();
  try {
    await kgProject(h);
    const types = ['information', 'review_reminder', 'coordination', 'correction', 'clarification', 'resubmission', 'recovery', 'escalation'];
    const subjects = new Set();
    for (const type of types) {
      const r = await h.call('GET', `/intel/knowledge/draft?record=DI-001&activity=ACT-105&type=${type}`);
      assert.equal(r.status, 200, type);
      assert.ok(r.json.subject && r.json.body, type);
      subjects.add(`${r.json.subject}|${r.json.body.split('\n')[0]}`);
    }
    assert.ok(subjects.size >= 6, 'the wording differs by draft type');
    for (const path of ['/intel/knowledge/draft/send', '/intel/workspace/send', '/intel/drafts/send']) assert.notEqual((await h.call('POST', path, { body: {} })).status, 200, path);
  } finally { h.cleanup(); }
});

test('permissions: the role is a perspective, not a right: remote users get no contacts and cannot edit whatever role or header they send', async () => {
  const h = harness();
  try {
    await kgProject(h);
    const remote = { remote: '203.0.113.7', headers: { 'x-pi-role': 'administrator' } };
    for (const role of [...ROLE_IDS, 'administrator']) {
      const r = await h.call('GET', `/intel/workspace?role=${role}`, remote);
      assert.equal(r.status, 200);
      assert.equal(r.json.canEdit, false, role);
      assert.ok(!/@[\w-]+\.example/.test(r.text), `${role}: no e-mail address`);
    }
    const unknown = (await h.call('GET', '/intel/workspace?role=administrator', remote)).json;
    assert.equal(unknown.role.id, 'project-manager', 'an unknown role is not a new perspective');
    const local = (await h.call('GET', '/intel/workspace?role=information-manager')).json;
    const far = (await h.call('GET', '/intel/workspace?role=information-manager', remote)).json;
    assert.deepEqual(far.items.map(i => i.id).filter(id => !/governance/.test(id)), local.items.map(i => i.id).filter(id => !/governance/.test(id)), 'the same work items; only contact details and validation rights differ');
    const item = await h.call('GET', '/intel/workspace/items/WI-designInput-DI-001?role=design-engineer', remote);
    assert.ok(!/@[\w-]+\.example/.test(item.text));
  } finally { h.cleanup(); }
});

test('project independence and isolation: another project with its own terminology gets its own workspace; nothing crosses over', async () => {
  const h = harness();
  try {
    await kgProject(h);
    await h.call('POST', '/intel/fixtures/northgate/load');
    for (const f of readdirSync(join(DIR, 'F-northgate'))) assert.equal((await h.upload(join(DIR, 'F-northgate', f), { project: 'northgate-test' })).status, 200, f);
    const ng = { project: 'northgate-test' };
    for (const role of ROLE_IDS) {
      const v = await h.ws(role, '', ng);
      assert.equal(v.project.id, 'northgate-test');
      assert.ok(!/riverside|DI-001|ACT-105|CL-04\d|Demo contact/i.test(JSON.stringify(v.items)), `${role}: no Riverside data`);
    }
    const de = await h.ws('design-engineer', '', ng);
    assert.ok(de.persona.options.length > 0 && de.persona.options.every(o => !/Electrical design lead|Mechanical design lead/.test(o)), JSON.stringify(de.persona.options));
    assert.ok(de.disciplines.includes('Fire'), JSON.stringify(de.disciplines));
    const kg = await h.ws('project-manager');
    assert.ok(!/northgate|NG-2\d\d|NI-01/i.test(JSON.stringify(kg.items)), 'the Riverside test project sees nothing of Northgate');
  } finally { h.cleanup(); }
});

test('Riverside · VTT: read-only; the look-ahead baseline is unchanged (25 activities: 13 pass, 6 at risk, 4 blocked, 2 insufficient evidence)', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('PUT', '/intel/settings', { project: 'riverside-vtt', body: { assessmentDate: '2026-12-12' } });
    const before = (await h.call('GET', '/intel/knowledge/summary', { project: 'riverside-vtt' })).json;
    for (const role of ROLE_IDS) await h.ws(role, '', { project: 'riverside-vtt' });
    const pm = await h.ws('project-manager', '&mode=scenario&asOf=2026-12-12&period=6w', { project: 'riverside-vtt' });
    const s = pm.summary;
    assert.deepEqual([s.activities, s.PASSES, s.AT_RISK, s.BLOCKED, s.INSUFFICIENT_EVIDENCE], [25, 13, 6, 4, 2], JSON.stringify(s));
    assert.equal(pm.kpis.find(k => k.id === 'intervention').value, 12, 'activities needing intervention = 25 − 13');
    assert.equal(pm.kpis.find(k => k.id === 'upcoming').value, 25);
    assert.deepEqual((await h.call('GET', '/intel/knowledge/summary', { project: 'riverside-vtt' })).json, before, 'the workspace wrote nothing');
    // a shorter period re-evaluates (server-side) and never exceeds the 6-week count
    const two = await h.ws('project-manager', '&mode=scenario&asOf=2026-12-12&period=2w', { project: 'riverside-vtt' });
    assert.ok(two.summary.activities <= 25 && two.assessment.windowEnd < pm.assessment.windowEnd);
  } finally { h.cleanup(); }
});

// ---------------------------------------------------------------- Phase 3.1: statuses, dates, titles, evidence currency

test('coordination status: geometry and review are separate; "unverified" is never "verified"; a generic Open is not a review', () => {
  const st = r => coordinationState({ kind: 'issue', status: 'Open', ...r }).review.key;
  assert.equal(st({ evidenceStatus: 'Synthetic – unverified' }), 'unreviewed', 'the Phase 3 regex counted this as verified');
  assert.equal(st({ evidenceStatus: 'Computed – unreviewed', findingCategory: 'Verified geometric intersection' }), 'unreviewed', 'verified GEOMETRY is not a verified clash');
  assert.equal(st({ evidenceStatus: '' }), 'unreviewed');
  assert.equal(st({ evidenceStatus: 'Verified by BIM coordinator' }), 'confirmed');
  assert.equal(st({ evidenceStatus: 'Not reviewed' }), 'unreviewed');
  assert.equal(st({ status: 'Correction requested' }), 'correction_requested');
  assert.equal(st({ status: 'Resolved – pending verification' }), 'awaiting_verification');
  assert.equal(st({ status: 'Open', evidenceStatus: 'Reviewed: intentional (as designed)' }), 'intentional');
  assert.equal(st({ status: 'Verified closed' }), 'verified_resolved');
  assert.equal(coordinationState({ kind: 'issue', evidenceStatus: 'Computed – unreviewed', findingCategory: 'Verified geometric intersection', detectionMethod: 'triangle test' }).geometry, 'Computed intersection (geometry verified)');
  // KPIs use the same definitions: nothing unverified is counted as a confirmed clash
  const items = projectWorkItems(facts([rec('issue', 'C-1', { title: 'A vs B', status: 'Open', evidenceStatus: 'Synthetic – unverified', owner: 'BIM coordinator' }), rec('issue', 'C-2', { title: 'C vs D', status: 'Open', evidenceStatus: 'Verified by coordinator', owner: 'BIM coordinator' })]));
  const view = items.map(i => annotate(i, 'bim-coordinator', ['BIM coordinator'], null)).filter(Boolean);
  const k = Object.fromEntries(roleKpis('bim-coordinator', view, items, { activities: 0 }).map(x => [x.id, x.value]));
  assert.deepEqual([k.open, k.unreviewed, k.verified], [2, 1, 1]);
});

test('an unreviewed finding that gates an activity is "Blocked — review outstanding", not a confirmed clash; readiness is not changed', () => {
  const acts = [act('A-1', '2030-03-15', [{ refId: 'C-1', classification: 'blocker', kind: 'issue', condition: 'Computed intersection reviewed and resolved' }])];
  const [i] = projectWorkItems(facts([rec('issue', 'C-1', { title: 'Tray vs duct', status: 'Open', evidenceStatus: 'Computed – unreviewed', owner: 'BIM coordinator' })], acts)).filter(x => x.sourceId === 'C-1');
  assert.equal(i.priority.tier, 1);
  assert.match(i.priority.reasons[0], /^mandatory coordination review outstanding for A-1 .*not confirmed as a physical clash/);
  assert.deepEqual(i.display, { label: 'Blocked — review outstanding', tone: 'bad' });
  assert.equal(i.activities[0].condition, 'Computed intersection reviewed and resolved');
  assert.equal(acts[0].status, 'BLOCKED', 'the assessment passed in is not modified');
});

test('dates: a future required date is not "overdue"; a forecast after the need date is "Forecast late"; dates carry their meaning', () => {
  const acts = [act('A-1', '2030-03-15', [{ refId: 'P-1', classification: 'blocker', kind: 'procurement' }])];
  const items = projectWorkItems(facts([rec('procurement', 'P-1', { item: 'Panels', status: 'In production', requiredOnSite: '2030-03-15', forecastDelivery: '2030-03-18', owner: 'Procurement lead' })], acts));
  const p = items.find(x => x.sourceId === 'P-1');
  assert.equal(p.overdue, false); assert.equal(p.dueLabel, 'Required on site');
  assert.ok(!p.priority.reasons.some(r => /overdue/.test(r)), p.priority.reasons.join(' | '));
  assert.ok(p.priority.reasons.includes('forecast delivery 2030-03-18 is after the required-on-site date 2030-03-15'));
  const pm = annotate(p, 'project-manager', [], null);
  assert.equal(pm.role.relevance, 'mandatory prerequisite of an upcoming activity, not met', 'the Phase 3 text called every prerequisite "overdue"');
  const late = projectWorkItems(facts([rec('procurement', 'P-2', { item: 'Ducts', status: 'Ordered', requiredOnSite: '2030-03-20', forecastDelivery: '2030-03-25', owner: 'Procurement lead' })]))[0];
  assert.deepEqual(late.display, { label: 'Forecast late', tone: 'warn' });
  const od = projectWorkItems(facts([rec('deliverable', 'D-1', { title: 'Spec', dueDate: '2030-03-02', acceptance: 'Unknown', owner: 'BIM manager' })]))[0];
  assert.deepEqual([od.dueLabel, od.display.label], ['Submission due', 'Submission overdue 8 days']);
});

test('titles do not claim what has not happened; the register text stays in the evidence', () => {
  const [d] = projectWorkItems(facts([rec('deliverable', 'D-1', { title: 'Level 2 electrical model (accepted delivery)', acceptance: 'Not submitted', dueDate: '2030-03-20', owner: 'Electrical BIM lead' })]));
  assert.equal(d.title, 'Level 2 electrical model — acceptance required');
  assert.equal(d.evidence.registerTitle, 'Level 2 electrical model (accepted delivery)');
  const [e] = projectWorkItems(facts([rec('deliverable', 'D-2', { title: 'Electrical IFC model (whole building), accepted for installation', acceptance: 'Submitted', dueDate: '2030-03-20' })]));
  assert.equal(e.title, 'Electrical IFC model (whole building) — acceptance required');
  assert.equal(projectWorkItems(facts([rec('deliverable', 'D-3', { title: 'Model (accepted delivery)', acceptance: 'Accepted' })])).length, 0, 'an accepted deliverable is not a work item');
  const [c] = projectWorkItems(facts([rec('issue', 'C-9', { title: 'Tikashylly Nollakulma (ELE) vs Pyöreä kanava FeZn (HVAC) · 309TK01 (WC:t vasen)', type: 'Hard clash', disciplines: 'Electrical / HVAC', storey: 'Level_02', status: 'Open' })]));
  assert.equal(c.title, 'Hard clash · Electrical × HVAC · Level_02', 'long raw IFC element names are not the title');
});

test('evidence currency: a later reconciliation marks records superseded or unverified; superseded records leave the KPIs but stay visible', () => {
  const recon = reconciliationIndex([{ register: '07 Model Audit Register', recordId: 'AF-5', classification: 'Inconsistent with source data', correction: 'Removed: the actual check passes', discrepancy: 'All trays carry a system name.', actualSource: 'DQ-ELE-03: system name check' },
    { register: '07 Model Audit Register', recordId: 'AF-7', classification: 'Unverified (evidence unavailable)', correction: 'Kept, labelled unverified', discrepancy: 'Not checkable.' }]);
  const records = [rec('auditFinding', 'AF-5', { description: 'System classification missing on Level 2 cable trays.', status: 'Correction requested', model: 'ELE', owner: 'Electrical BIM lead', correctionDate: '2030-03-14' }),
    rec('auditFinding', 'AF-7', { description: 'Penetrations without fire rating.', status: 'Open', model: 'ELE', owner: 'Electrical BIM lead' }),
    rec('auditFinding', 'AF-8', { description: 'Current finding.', status: 'Open', model: 'ELE', owner: 'Electrical BIM lead', _meta: { provenance: 'COMPUTED_FINDING' } })];
  const items = projectWorkItems(facts(records, [], { reconciliation: recon }));
  const by = id => items.find(i => i.sourceId === id);
  assert.equal(by('AF-5').evidence.currency.state, 'superseded');
  assert.match(by('AF-5').evidence.currency.caveat, /different property/, 'system name vs classification: equivalence is not assumed');
  assert.equal(by('AF-5').display.label, 'Superseded'); assert.equal(by('AF-5').priority.tier, 6);
  assert.equal(by('AF-7').evidence.currency.state, 'unverified');
  assert.equal(by('AF-8').evidence.currency.state, 'current');
  const view = items.map(i => annotate(i, 'bim-manager', ['BIM manager'], null)).filter(Boolean);
  assert.equal(roleKpis('bim-manager', view, items, { activities: 0 }).find(k => k.id === 'findings').value, 2, 'the superseded finding is not counted');
  assert.equal(registerKpis('model-quality', registerItems('model-quality', items, 'bim-manager', ['BIM manager'], null)).find(k => k.id === 'superseded').value, 1, 'but it is shown as superseded');
});

test('registers: project-wide lists by type and discipline; record-type actions (submission vs resubmission); nothing assigned automatically', () => {
  const records = [rec('deliverable', 'D-1', { title: 'Layout', acceptance: 'Not submitted', dueDate: '2030-03-20', discipline: 'Electrical', owner: 'Electrical design lead' }),
    rec('deliverable', 'D-2', { title: 'Schedule', acceptance: 'Returned', dueDate: '2030-03-20', discipline: 'Mechanical', owner: 'Mechanical design lead' }),
    rec('review', 'R-1', { title: 'Layout review', status: 'Pending approval', reviewer: 'Electrical design lead', acknowledgement: 'No' }),
    rec('auditFinding', 'AF-1', { description: 'Missing property.', status: 'Open', model: 'ELE', owner: 'Electrical BIM lead' })];
  const items = projectWorkItems(facts(records));
  const subs = registerItems('submissions', items, 'document-controller', [], null);
  assert.deepEqual(subs.map(i => i.sourceId).sort(), ['D-1', 'D-2', 'R-1']);
  const primary = i => i.role.actions.find(a => a.primary)?.label;
  assert.equal(primary(subs.find(i => i.sourceId === 'D-1')), 'Draft submission reminder', 'never submitted: no resubmission');
  assert.equal(primary(subs.find(i => i.sourceId === 'D-2')), 'Draft resubmission request');
  assert.equal(primary(subs.find(i => i.sourceId === 'R-1')), 'Draft acknowledgement request');
  const corr = registerItems('model-corrections', items, 'bim-modeller', ['ELE BIM modeller'], 'Electrical');
  assert.equal(corr.length, 1); assert.equal(corr[0].role.mine, false, 'an unassigned finding is not made the modeller\'s');
  assert.equal(registerItems('nonesuch', items, 'bim-modeller', [], null), null);
  assert.ok(Object.keys(WORK_REGISTERS).length >= 9);
});

test('role mapping API: suggested → confirmed by an authorised person (with history); unknown roles refused; read-only without rights; isolated per project', async () => {
  const h = harness();
  try {
    await kgProject(h);
    let m = (await h.call('GET', '/intel/workspace/personas')).json;
    const dc = m.perspectives.find(p => p.role === 'document-controller');
    assert.equal(dc.state, 'suggested'); assert.ok(dc.suggested.length);
    assert.equal(m.user.authenticated, null, 'no signed-in user is invented');
    const remote = { remote: '203.0.113.7', headers: { 'x-pi-role': 'administrator' } };
    assert.equal((await h.call('PUT', '/intel/workspace/personas', { ...remote, body: { role: 'document-controller', names: dc.suggested } })).status, 403);
    assert.equal((await h.call('PUT', '/intel/workspace/personas', { body: { role: 'document-controller', names: ['Chief Imaginary Officer'] } })).status, 400, 'no invented project role');
    const ok = await h.call('PUT', '/intel/workspace/personas', { body: { role: 'document-controller', names: [dc.suggested[0]], note: 'test' } });
    assert.equal(ok.status, 200);
    m = ok.json;
    assert.equal(m.perspectives.find(p => p.role === 'document-controller').state, 'confirmed');
    assert.equal(m.history[0].role, 'document-controller');
    const ws = (await h.call('GET', '/intel/workspace?role=document-controller')).json;
    assert.equal(ws.persona.mapping, 'confirmed');
    assert.deepEqual(ws.persona.roles, [dc.suggested[0]]);
    // another project is unaffected
    assert.notEqual((await h.call('GET', '/intel/workspace?role=document-controller', { project: 'riverside-vtt' })).json.persona.mapping, 'confirmed', 'the confirmation stays in its own project');
    // a perspective with no matching role is "unmapped", and the workspace says so
    await h.call('POST', '/intel/fixtures/northgate/load');
    const ng = (await h.call('GET', '/intel/workspace?role=document-controller', { project: 'northgate-test' })).json;
    assert.equal(ng.persona.mapping, 'unmapped');
  } finally { h.cleanup(); }
});

test('registers through the API: each navigation register answers for every role, with its own KPIs; unknown register is 404', async () => {
  const h = harness();
  try {
    await kgProject(h);
    for (const id of Object.keys(WORK_REGISTERS)) for (const role of ['project-manager', 'bim-modeller']) {
      const r = await h.call('GET', `/intel/workspace?role=${role}&register=${id}`);
      assert.equal(r.status, 200, `${id} ${role}`);
      assert.equal(r.json.register.id, id);
      const ids = new Set(r.json.items.map(i => i.id));
      for (const k of r.json.kpis) assert.ok(k.ids.every(x => ids.has(x)), `${id}/${k.id}`);
    }
    assert.equal((await h.call('GET', '/intel/workspace?role=project-manager&register=nonesuch')).status, 404);
  } finally { h.cleanup(); }
});
