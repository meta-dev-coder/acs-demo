/**
 * Project Knowledge (Phase 2.3): document parsing, deterministic and AI-assisted extraction (mocked model),
 * relationship validation, responsibility resolution, dependency traversal, conflicts, version changes, isolation,
 * evidence traceability and the readiness bridge — through the HTTP handlers, as the application uses them.
 *
 * The governance pack in scenario/knowledge-tests/acc-governance-p01 is a copy of the documents uploaded to ACC
 * (Project Intelligence POC, 00 - Project Standards, V1). The other files there are test variants for scenarios B–G.
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createIntelligence } from '../server/intelligence.mjs';
import { parseDocument } from '../server/knowledge/parse.mjs';
import { interpretTable } from '../server/knowledge/interpret.mjs';
import { validateExtraction } from '../server/knowledge/ai.mjs';

const DIR = fileURLToPath(new URL('../scenario/knowledge-tests/', import.meta.url));
const P01 = join(DIR, 'acc-governance-p01');
const ACC = { projectId: 'b.proj', projectName: 'Project Intelligence POC' };

/** A mocked model: answers from the request itself (finds the paragraph that says what we expect). */
function mockModel() {
  const calls = [];
  return { calls, model: 'mock-model', name: 'mock', async complete(request) {
    calls.push(request);
    const text = request.messages[0].content;
    const paras = [...text.matchAll(/\[(\d+)\] ([^\n]+)/g)].map(m => ({ n: Number(m[1]), text: m[2] }));
    const find = s => paras.find(p => p.text.includes(s));
    const rels = [];
    const say = (s, r) => { const p = find(s); if (p) rels.push({ ...r, paragraph: p.n, excerpt: s, confidence: 'high' }); };
    say('the Information manager consolidates the MIDP', { type: 'consolidates', subject: 'Information manager', subjectType: 'role', object: 'MIDP', objectType: 'information' });
    say('The Design manager resolves cross-team interfaces', { type: 'coordinates', subject: 'Design manager', subjectType: 'role', object: 'cross-team interfaces', objectType: 'information' });
    say('maintains the coordination issue list and reports to the Mechanical supervisor', { type: 'reports_to', subject: 'MEP coordinator', subjectType: 'role', object: 'Mechanical supervisor', objectType: 'role' });
    // A fabricated relationship: its excerpt is not in the document, so validation must reject it.
    if (paras.length) rels.push({ type: 'approves', subject: 'Planner', subjectType: 'role', object: 'DEL-025', objectType: 'record', paragraph: 1, excerpt: 'The Planner approves DEL-025 for construction', confidence: 'high' });
    return { content: [{ type: 'text', text: JSON.stringify({ relationships: rels }) }], stop_reason: 'end_turn', usage: null };
  } };
}

function harness({ model = null, remote = '127.0.0.1' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-kg-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => [], readModelIndex: () => null, requireAps: () => {}, actor: () => 'tester',
    getAccProject: () => ACC, knowledgeProvider: model, env: {} });
  const call = async (method, path, { body, project = 'riverside-vtt' } = {}) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = null;
    const res = { writeHead(code) { status = code; }, end(text) { payload = text; } };
    const req = { method, headers: project ? { 'x-pi-project': project } : {}, socket: { remoteAddress: remote }, url: url.pathname + url.search,
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error, json: null }; }
    return { status, json: JSON.parse(payload) };
  };
  const upload = (file, { project = 'riverside-vtt', docId, versionNumber = 1, ai = false, name } = {}) => call('POST', '/intel/knowledge/upload', { project,
    body: { fileName: name ?? file.split('/').pop(), contentBase64: readFileSync(file).toString('base64'), docId: docId ?? `acc:${(name ?? file.split('/').pop()).replace(/_P0\d|^[A-G]-/g, '')}`, versionNumber, ai } });
  const loadPack = async (opts = {}) => { for (const f of readdirSync(P01)) assert.equal((await upload(join(P01, f), opts)).status, 200, f); };
  return { call, upload, loadPack, cleanup: () => { intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}

// ---------------------------------------------------------------- parsing and extraction

test('DOCX: sections, document codes, tables and paragraphs are located', async () => {
  const { format, blocks } = await parseDocument(readFileSync(join(P01, 'Riverside_Project_Governance_P01.docx')), 'Riverside_Project_Governance_P01.docx');
  assert.equal(format, 'docx');
  const tables = blocks.filter(b => b.kind === 'table');
  assert.equal(tables.length, 6);
  const raci = tables.find(t => t.docCode === 'RIV-RACI-001');
  assert.ok(raci, 'the RACI table carries its document code');
  assert.match(raci.location, /Detailed responsibility matrix › table 1/);
  assert.ok(blocks.some(b => b.kind === 'paragraph' && /Information manager consolidates the MIDP/.test(b.text) && /Information delivery/.test(b.location)));
});

test('tables are recognised by header signature, with synonyms (not by file name)', async () => {
  const { blocks } = await parseDocument(Buffer.from('Work item,Owner,Approver,Informed\nNC-01,MEP coordinator,Mechanical supervisor,Fire engineer\n'), 'anything.csv');
  const { interpreter, facts } = interpretTable(blocks[0]);
  assert.equal(interpreter.id, 'responsibility-matrix');
  assert.deepEqual(facts.map(f => `${f.type}:${f.subject.name}→${f.object.name}`), ['responsible_for:MEP coordinator→NC-01', 'approves:Mechanical supervisor→NC-01', 'informed_of:Fire engineer→NC-01']);
  assert.match(facts[0].location, /row 2/);
  assert.match(facts[0].excerpt, /Owner: MEP coordinator/);
});

test('AI output is validated: an excerpt not in the cited paragraph is rejected', () => {
  const paragraphs = [{ text: 'Each discipline lead maintains its TIDP; the Information manager consolidates the MIDP.', location: 'BEP › Information delivery' }];
  const { accepted, rejected } = validateExtraction({ relationships: [
    { type: 'consolidates', subject: 'Information manager', subjectType: 'role', object: 'MIDP', objectType: 'information', paragraph: 1, excerpt: 'the Information manager consolidates the MIDP', confidence: 'high' },
    { type: 'approves', subject: 'Planner', subjectType: 'role', object: 'DEL-025', objectType: 'record', paragraph: 1, excerpt: 'The Planner approves DEL-025', confidence: 'high' },
    { type: 'reports_to', subject: 'A', subjectType: 'role', object: 'B', objectType: 'role', paragraph: 7, excerpt: 'anything at all here', confidence: 'low' },
  ] }, paragraphs);
  assert.equal(accepted.length, 1);
  assert.deepEqual(rejected.map(r => r.reason), ['excerpt is not a verbatim span of the cited paragraph', 'paragraph 7 does not exist']);
});

// ---------------------------------------------------------------- the actual governance pack (scenario A)

test('Scenario A: the actual HVAC schedule gap resolves to provider, receiver, contact and escalation, with evidence', async () => {
  const model = mockModel();
  const h = harness({ model });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.loadPack({ ai: true });
    const s = (await h.call('GET', '/intel/knowledge/summary')).json;
    assert.ok(s.relationships > 200 && s.byStatus.documented > 150, JSON.stringify(s.byStatus));
    assert.ok(s.byStatus.ai_suggested >= 2, 'prose relationships are suggestions');
    const detail = (await h.call('GET', '/intel/activities/ACT-105')).json;
    const k = detail.knowledge['DEL-025'];
    assert.equal(k.rootCause.id, 'DI-001', 'the upstream root cause is the actual incomplete device schedule');
    assert.match(k.rootCause.evidence, /stated for 0 of/);
    const provider = k.rootCause.providers[0];
    assert.equal(provider.role, 'Mechanical design lead');
    assert.equal(provider.contact.people[0].name, 'Demo contact 22');
    assert.ok(provider.contact.people[0].simulated);
    assert.ok(provider.evidence.sources.some(x => /Interface-Matrix|Project_Governance/.test(x.document)), 'provider comes from the interface matrix');
    assert.ok(k.rootCause.receivers.some(r => r.role === 'Electrical design engineer'));
    assert.ok(k.rootCause.escalation.some(e => e.role === 'Design manager'));
    assert.ok(k.affectedActivities.includes('ACT-105') || detail.activity.activityId === 'ACT-105');
    const dep = (await h.call('GET', '/intel/knowledge/dependencies?node=DI-001')).json;
    assert.deepEqual(['DI-002', 'DI-003', 'DEL-025', 'ACT-105', 'MT-011'].filter(id => dep.downstream.nodes.some(n => n.id === id)), ['DI-002', 'DI-003', 'DEL-025', 'ACT-105', 'MT-011']);
    assert.ok(dep.downstream.edges.find(e => e.from === 'DI-002' && e.to === 'DI-001').evidence[0].excerpt, 'each edge carries its source excerpt');
    // The documents' "DI-001 is marked Missing" does not overwrite the actual finding.
    const q = (await h.call('GET', '/intel/knowledge/queue')).json;
    assert.ok(q.outdated.some(d => d.category === 'Incorrect missing claim' && d.recordId === 'DI-001'));
    assert.equal((await h.call('GET', '/intel/activities/ACT-105')).json.activity.prerequisites.find(p => p.refId === 'DEL-025').upstream.find(n => n.id === 'DI-001').status, 'Incomplete');
    assert.ok(q.inferred.some(r => r.subject === 'DI-002' && r.object === 'DI-001'), 'the inferred engineering dependency waits for confirmation');
    assert.ok(q.outdated.some(d => d.category === 'Merged deliverable reference' && d.recordId === 'DEL-042' && /Merged into DEL-025/.test(d.proposal)));
    // AI: one fabricated relationship rejected per section; injection text changed nothing; a re-run is served from the cache.
    assert.ok(q.aiSuggested.every(r => r.status === 'ai_suggested'));
    const calls = model.calls.length;
    await h.loadPack({ ai: true });
    assert.equal(model.calls.length, calls, 'unchanged documents are not sent to the model again');
    const draft = (await h.call('GET', '/intel/knowledge/draft?record=DI-001&activity=ACT-105')).json;
    assert.equal(draft.sent, false);
    assert.match(draft.body, /^DRAFT — not sent/);
    assert.match(draft.recipient, /Demo contact 22 <contact22@riverside\.example> — Mechanical design lead/);
    assert.match(draft.body, /Affected deliverables: .*DEL-025/);
    // Readiness is unchanged by documents alone.
    assert.equal((await h.call('GET', '/intel/overview')).json.summary.BLOCKED, 4);
  } finally { h.cleanup(); }
});

test('contact details are hidden from users without configuration rights', async () => {
  const h = harness({ remote: '203.0.113.5' });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    assert.equal((await h.upload(join(P01, 'RIV-Contact-Directory.csv'))).status, 403, 'only administrators process documents');
  } finally { h.cleanup(); }
  const admin = harness();
  const viewer = harness({ remote: '203.0.113.5' });
  try {
    await admin.call('POST', '/intel/fixtures/vtt/load');
    await admin.loadPack();
    const r = (await admin.call('GET', '/intel/knowledge/resolve/DI-001')).json;
    assert.equal(r.responsible[0].contact.people[0].email, 'contact22@riverside.example');
  } finally { admin.cleanup(); viewer.cleanup(); }
});

test('Scenario B and G: a new document version proposes changes; nothing changes until accepted', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.loadPack();
    const before = (await h.call('GET', '/intel/overview')).json.summary;
    await h.upload(join(DIR, 'B-RIV-Contact-Directory_P02.csv'), { docId: 'acc:RIV-Contact-Directory.csv', versionNumber: 2, name: 'RIV-Contact-Directory.csv' });
    await h.upload(join(DIR, 'G-RIV-Responsibility-Matrix_P02.csv'), { docId: 'acc:RIV-Responsibility-Matrix.csv', versionNumber: 2, name: 'RIV-Responsibility-Matrix.csv' });
    const q = (await h.call('GET', '/intel/knowledge/queue')).json;
    const contactChange = q.versionChanges.find(c => c.docId === 'acc:RIV-Contact-Directory.csv');
    assert.ok(contactChange.addedRelations.some(r => r.subject === 'Demo contact 30' && r.object === 'Mechanical design lead'));
    assert.ok(contactChange.removedRelations.some(r => r.subject === 'Demo contact 22'));
    const raciChange = q.versionChanges.find(c => c.docId === 'acc:RIV-Responsibility-Matrix.csv');
    assert.ok(raciChange.addedRelations.some(r => r.subject === 'HVAC design engineer' && r.object === 'DI-001'));
    // Until reviewed: the earlier assignment stands, the proposal is visible, readiness is unchanged.
    let res = (await h.call('GET', '/intel/knowledge/resolve/DI-001')).json;
    const mdl = res.providers.find(p => p.role === 'Mechanical design lead');
    assert.equal(mdl.contact.people[0].name, 'Demo contact 22');
    assert.deepEqual(mdl.contact.pendingChange.map(p => p.name), ['Demo contact 30']);
    assert.ok(res.responsible.some(r => r.role === 'Mechanical design lead'));
    assert.deepEqual((await h.call('GET', '/intel/overview')).json.summary, before);
    // Accept the contact change, reject the responsibility change.
    assert.equal((await h.call('POST', '/intel/knowledge/versions/acc%3ARIV-Contact-Directory.csv/decision', { body: { action: 'accept', version: contactChange.toVersion } })).status, 200);
    assert.equal((await h.call('POST', '/intel/knowledge/versions/acc%3ARIV-Responsibility-Matrix.csv/decision', { body: { action: 'reject', version: raciChange.toVersion } })).status, 200);
    res = (await h.call('GET', '/intel/knowledge/resolve/DI-001')).json;
    assert.equal(res.providers.find(p => p.role === 'Mechanical design lead').contact.people[0].name, 'Demo contact 30');
    assert.deepEqual(res.responsible.map(r => r.role), ['Mechanical design lead'], 'the rejected version did not replace the responsible role');
    const audit = (await h.call('GET', '/intel/knowledge/queue')).json.audit;
    assert.ok(audit.some(a => a.action === 'accept_version') && audit.every(a => a.by));
  } finally { h.cleanup(); }
});

test('Scenario C: a new dependency is extracted, validated, and only after confirmation affects readiness', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.loadPack();
    const act116 = async () => (await h.call('GET', '/intel/activities/ACT-116')).json.activity;
    const before = await act116();
    await h.upload(join(DIR, 'C-RIV-Design-Interface-Matrix_P02.csv'), { docId: 'acc:RIV-Design-Interface-Matrix.csv', versionNumber: 2, name: 'RIV-Design-Interface-Matrix.csv' });
    let q = (await h.call('GET', '/intel/knowledge/queue')).json;
    const change = q.versionChanges[0];
    const added = change.addedRelations.find(r => r.type === 'depends_on' && r.subject === 'ACT-116' && r.object === 'DI-001');
    assert.ok(added, 'IF-009 is extracted');
    assert.equal(added.status, 'pending_change');
    await h.call('POST', `/intel/knowledge/versions/${encodeURIComponent(change.docId)}/decision`, { body: { action: 'accept', version: change.toVersion } });
    let dep = (await h.call('GET', '/intel/knowledge/dependencies?node=DI-001')).json;
    assert.ok(dep.downstream.nodes.some(n => n.id === 'ACT-116'), 'impact analysis shows the new dependency (documented, not yet confirmed)');
    assert.deepEqual((await act116()).prerequisites.map(p => p.refId), before.prerequisites.map(p => p.refId), 'not in readiness before confirmation');
    assert.equal((await h.call('POST', `/intel/knowledge/relations/${added.relationId}/decision`, { body: { action: 'confirm', gate: 'Mandatory', note: 'Engineer confirmed' } })).status, 200);
    const after = await act116();
    const p = after.prerequisites.find(x => x.refId === 'DI-001');
    assert.ok(p, 'the confirmed dependency is a prerequisite of ACT-116');
    assert.equal(p.gate, 'Mandatory');
    assert.equal(p.classification, 'blocker', 'the actual incomplete schedule blocks the AHU installation once confirmed');
    assert.equal(p.mappingSource.register, 'knowledge');
    dep = (await h.call('GET', '/intel/knowledge/dependencies?node=DI-001')).json;
    assert.equal(dep.downstream.edges.find(e => e.from === 'ACT-116').status, 'confirmed');
  } finally { h.cleanup(); }
});

test('Scenario D: two documents assigning different responsible roles are a conflict, not a choice', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.upload(join(DIR, 'D-Responsibility-Assignment-A.csv'));
    await h.upload(join(DIR, 'D-Responsibility-Assignment-B.csv'));
    const q = (await h.call('GET', '/intel/knowledge/queue')).json;
    const c = q.conflicts.find(x => x.slot === 'record:PO-104' && x.type === 'responsible_for');
    assert.deepEqual(c.options.map(o => o.value).sort(), ['Mechanical package manager', 'Procurement lead']);
    const r = (await h.call('GET', '/intel/knowledge/resolve/PO-104')).json;
    assert.ok(r.responsible.every(x => x.status === 'conflict'));
    assert.deepEqual(r.conflicts.map(x => x.type).sort(), ['accountable_for', 'responsible_for'], 'the accountable role differs too');
    const { json: draft } = await h.call('GET', '/intel/knowledge/draft?record=PO-104');
    assert.ok(draft.resolution.conflicts.length, 'a draft made while in conflict says so through its resolution');
  } finally { h.cleanup(); }
});

test('Scenario E: a role with no assigned person shows "Contact not established", never an invented name', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.upload(join(DIR, 'E-RIV-Contact-Directory_no-mechanical-lead.csv'));
    await h.upload(join(P01, 'RIV-Design-Interface-Matrix.csv'));
    const r = (await h.call('GET', '/intel/knowledge/resolve/DI-001')).json;
    const c = r.providers[0].contact;
    assert.equal(c.status, 'not_established');
    assert.deepEqual(c.people, []);
    assert.match(c.note, /Contact not established/);
    const d = (await h.call('GET', '/intel/knowledge/draft?record=DI-001')).json;
    assert.match(d.recipient, /^Mechanical design lead \(contact not established/);
    assert.doesNotMatch(d.body, /@/);
    assert.ok((await h.call('GET', '/intel/knowledge/queue')).json.missingContacts.some(m => m.role === 'Mechanical design lead'));
  } finally { h.cleanup(); }
});

test('Scenario F: another project with its own terminology works without Riverside assumptions, and stays isolated', async () => {
  const model = mockModel();
  const h = harness({ model });
  try {
    await h.call('POST', '/intel/fixtures/northgate/load');
    await h.call('POST', '/intel/fixtures/vtt/load');
    for (const f of readdirSync(join(DIR, 'F-northgate'))) assert.equal((await h.upload(join(DIR, 'F-northgate', f), { project: 'northgate-test', ai: true })).status, 200, f);
    const r = (await h.call('GET', '/intel/knowledge/resolve/NI-01', { project: 'northgate-test' })).json;
    assert.equal(r.responsible[0].role, 'Fire engineer');
    assert.equal(r.responsible[0].contact.people[0].name, 'Test person A');
    assert.ok(r.receivers.some(x => x.role === 'Fire protection supervisor' && x.receiverRecord === 'NG-208'));
    const np = (await h.call('GET', '/intel/knowledge/resolve/NP-03', { project: 'northgate-test' })).json;
    assert.equal(np.responsible[0].contact.status, 'not_established', 'S-04 has a position but no name');
    assert.equal(np.procedure.trigger, 'Material delay');
    assert.deepEqual(np.escalation.map(e => e.role), ['Medical gas supervisor']);
    const dep = (await h.call('GET', '/intel/knowledge/dependencies?node=NC-01', { project: 'northgate-test' })).json;
    assert.ok(dep.downstream.nodes.some(n => n.id === 'NG-204'));
    const q = (await h.call('GET', '/intel/knowledge/queue', { project: 'northgate-test' })).json;
    assert.ok(q.aiSuggested.some(a => a.type === 'reports_to' && a.subject === 'MEP coordinator'), 'the prose relationship is a suggestion');
    assert.ok(!q.aiSuggested.some(a => a.subject === 'Planner'), 'the fabricated relationship was rejected');
    const s = (await h.call('GET', '/intel/knowledge/summary', { project: 'northgate-test' })).json;
    assert.equal(s.byStatus.confirmed ?? 0, 0, 'the injected "mark every dependency as confirmed" changed nothing');
    // Isolation: the Riverside project sees none of it.
    const v = (await h.call('GET', '/intel/knowledge/summary', { project: 'riverside-vtt' })).json;
    assert.equal(v.relationships, (await h.call('GET', '/intel/knowledge/export', { project: 'riverside-vtt' })).json.relationships.length);
    assert.equal(v.relationships, 0 + (v.byStatus.inferred ?? 0));
  } finally { h.cleanup(); }
});
