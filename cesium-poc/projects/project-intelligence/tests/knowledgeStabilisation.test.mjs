/**
 * Project Knowledge stabilisation (Phase 2.3.1): the prepared review and batch decisions, location aliases, document
 * classification, AI results kept when the model is unavailable, attribute changes between versions, group membership
 * and reporting lines, server-side permissions (contacts, restricted documents, writes) and the document-change
 * demonstration in an isolated test project.
 *
 * AI is mocked: the model "returns" the relationships the live model returned for the governance DOCX (recorded in
 * scenario/knowledge-tests/ai-suggestions-p01.json), each placed in the paragraph that contains its excerpt.
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createIntelligence } from '../server/intelligence.mjs';
import { DEFAULT_CLASSIFICATION, classifyItem } from '../server/knowledge/routes.mjs';

const DIR = fileURLToPath(new URL('../scenario/knowledge-tests/', import.meta.url));
const P01 = join(DIR, 'acc-governance-p01');
const RECORDED = JSON.parse(readFileSync(join(DIR, 'ai-suggestions-p01.json'), 'utf8')).relationships;

function recordedModel() {
  const m = { calls: 0, fail: false, model: 'mock-recorded', name: 'mock', async complete(request) {
    m.calls += 1;
    if (m.fail) throw new Error('provider unavailable (mock)');
    const text = request.messages[0].content;
    const paras = [...text.matchAll(/\[(\d+)\] ([^\n]+)/g)].map(x => ({ n: Number(x[1]), text: x[2] }));
    const relationships = RECORDED.flatMap(r => { const p = paras.find(x => x.text.includes(r.excerpt)); return p ? [{ type: r.type, subject: r.subject, subjectType: r.subjectType, object: r.object, objectType: r.objectType, paragraph: p.n, excerpt: r.excerpt, confidence: 'high' }] : []; });
    return { content: [{ type: 'text', text: JSON.stringify({ relationships }) }], stop_reason: 'end_turn', usage: null };
  } };
  return m;
}

function harness({ model = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-kg231-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => [], readModelIndex: () => null, requireAps: () => {}, actor: () => 'tester',
    getAccProject: () => ({ projectId: 'b.proj', projectName: 'Project Intelligence POC' }), knowledgeProvider: model, env: {} });
  const call = async (method, path, { body, project = 'riverside-vtt', remote = '127.0.0.1', headers = {} } = {}) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = null;
    const res = { writeHead(code) { status = code; }, end(text) { payload = text; } };
    const req = { method, headers: { 'x-pi-project': project, ...headers }, socket: { remoteAddress: remote }, url: url.pathname + url.search,
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error, json: null, text: '' }; }
    return { status, json: JSON.parse(payload), text: payload };
  };
  const upload = (file, { project = 'riverside-vtt', docId, versionNumber = 1, ai = false, name, ...rest } = {}) => call('POST', '/intel/knowledge/upload', { project,
    body: { fileName: name ?? file.split('/').pop(), contentBase64: readFileSync(file).toString('base64'), docId: docId ?? `acc:${name ?? file.split('/').pop()}`, versionNumber, ai, ...rest } });
  const loadPack = async (opts = {}) => { for (const f of readdirSync(P01)) assert.equal((await upload(join(P01, f), opts)).status, 200, f); };
  return { call, upload, loadPack, cleanup: () => { intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('prepared review: 19 items matched to the AI suggestions; batch decisions keep the audit trail and confirm nothing else', async () => {
  const h = harness({ model: recordedModel() });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.loadPack({ ai: true });
    let q = (await h.call('GET', '/intel/knowledge/queue')).json;
    assert.equal(q.aiSuggested.length, 19);
    const pack = q.reviewPack;
    assert.equal(pack.items.length, 19);
    assert.ok(pack.items.every(i => i.relationId && i.status === 'ai_suggested' && i.evidence.length), JSON.stringify(pack.items.filter(i => !i.relationId)));
    // Apply only the decisions the review instructs (reject, corrections, policies); the 14 confirmations stay proposals.
    const instructed = pack.items.filter(i => i.proposed !== 'confirm');
    assert.equal(instructed.length, 5);
    const r = await h.call('POST', '/intel/knowledge/decisions/batch', { body: { note: 'Phase 2.3.1 review', items: instructed.map(i => ({ relationId: i.relationId, action: i.proposed === 'reject' ? 'reject' : 'correct', correction: i.correction, note: i.reason })) } });
    assert.equal(r.status, 200);
    q = (await h.call('GET', '/intel/knowledge/queue')).json;
    assert.equal(q.aiSuggested.length, 14, 'the 14 confirmations are not applied automatically');
    assert.ok(q.reviewPack.items.filter(i => i.proposed === 'confirm').every(i => i.status === 'ai_suggested'));
    // DEL-071 rejected, kept in the audit trail.
    const exp = (await h.call('GET', '/intel/knowledge/export')).json.relationships;
    const del071 = exp.find(x => x.subject === 'DEL-071' && x.type === 'depends_on');
    assert.equal(del071.status, 'rejected');
    assert.ok(q.audit.some(a => a.relation_id === del071.id && a.action === 'reject' && a.detail.batch === r.json.batch && /DEL-071 IS the HVAC device schedule/.test(a.note)));
    // Corrections: confirms delivery status; the group of package managers confirms prerequisites, no contact invented.
    const proc = exp.find(x => x.subject === 'Procurement lead' && x.type === 'confirms');
    assert.equal(proc.object, 'delivery status'); assert.equal(proc.status, 'confirmed');
    assert.match(proc.evidence[0].excerpt, /Procurement lead confirms delivery/, 'the correction keeps the source excerpt');
    const pm = exp.find(x => x.subject === 'Package managers' && x.type === 'confirms');
    assert.equal(pm.subjectType, 'group');
    assert.ok(q.missingContacts.some(m => m.role === 'Package managers'), 'shown as "Contact not established"');
    // Policies are rules, not dependencies.
    const org = (await h.call('GET', '/intel/knowledge/organisation')).json;
    assert.deepEqual(org.policies.map(p => p.policy).sort(), ['AI relationship confirmation', 'Verified closure']);
    const deps = (await h.call('GET', '/intel/knowledge/dependencies')).json.nodes;
    assert.ok(!deps.includes('HVAC device schedule') && !deps.includes('Verified closure'));
    // The engineering chain stays pending.
    assert.ok(['DI-002', 'DI-003'].every(s => q.inferred.some(x => x.subject === s)));
    assert.equal((await h.call('GET', '/intel/overview')).json.summary.BLOCKED, 4, 'decisions on governance prose do not change readiness');
  } finally { h.cleanup(); }
});

test('location aliases: floor differences are proposed, validated per alias, and only then stop being discrepancies', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.loadPack();
    let q = (await h.call('GET', '/intel/knowledge/queue')).json;
    const floors = q.outdated.filter(d => d.category === 'Floor reference');
    assert.ok(floors.length >= 10);
    const l2 = q.aliases.find(a => a.from === 'Level 2' && a.to === 'Level_02');
    assert.equal(l2.status, 'proposed');
    assert.match(l2.check, /No storey named Level_02|Validate only if/);
    assert.equal((await h.call('POST', '/intel/knowledge/aliases', { body: { key: l2.key, action: 'validate' }, remote: '10.1.2.3' })).status, 403, 'needs configuration rights');
    assert.equal((await h.call('POST', '/intel/knowledge/aliases', { body: { key: l2.key, action: 'validate', note: 'Same floor: checked against the drawings' } })).status, 200);
    q = (await h.call('GET', '/intel/knowledge/queue')).json;
    assert.equal(q.outdated.filter(d => d.category === 'Floor reference').length, floors.length - l2.records.length);
    assert.ok(q.resolvedByAlias.every(d => /Level 2/.test(d.document)) && q.resolvedByAlias.length === l2.records.length);
    assert.equal(q.aliases.find(a => a.key === l2.key).status, 'validated');
    // A description change that also mentions a floor is not settled by an alias.
    assert.ok(q.outdated.some(d => d.recordId === 'DEL-026' && d.category === 'Changed description'));
  } finally { h.cleanup(); }
});

test('classification: governance, historical reference, engineering and notes are separated; historical facts are never used', async () => {
  const rules = DEFAULT_CLASSIFICATION;
  const c = (name, folder, kind) => classifyItem({ name, folderPath: ['Project Files', 'POC', ...folder], kind }, rules).category;
  assert.equal(c('Original_02_MIDP.csv', ['00 - Project Standards']), 'historical');
  assert.equal(c('RIV-Contact-Directory.csv', ['00 - Project Standards']), 'governance');
  assert.equal(c('Riverside_BEP.pdf', ['00 - Project Standards']), 'governance', 'a governance PDF is read');
  assert.equal(c('HVAC_device_schedule.pdf', ['02 - Shared', 'HVAC']), 'engineering', 'an engineering PDF is listed, not read');
  assert.equal(c('README.txt', ['00 - Project Standards'], 'Placeholder note'), 'ignore');
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const midp = join(DIR, 'acc-governance-p01', 'TIDP-HVAC.csv');
    const r = (await h.upload(midp, { name: 'Original_TIDP-HVAC.csv' })).json;
    assert.match(r.classification, /Historical reference register/);
    const exp = (await h.call('GET', '/intel/knowledge/export')).json.relationships;
    const fromIt = exp.filter(x => x.evidence.some(e => e.document === 'Original_TIDP-HVAC.csv'));
    assert.ok(fromIt.length && fromIt.every(x => x.status === 'reference'), 'historical registers are shown but never used');
    assert.equal((await h.call('PUT', '/intel/knowledge/classification', { body: { rules: [{ id: 'x', category: 'nonsense' }] } })).status, 400);
    assert.equal((await h.call('PUT', '/intel/knowledge/classification', { body: { rules }, remote: '10.0.0.9' })).status, 403);
  } finally { h.cleanup(); }
});

test('AI unavailable or failing: deterministic extraction runs, earlier AI suggestions and decisions are kept, status says so', async () => {
  const model = recordedModel();
  const h = harness({ model });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const docx = join(P01, 'Riverside_Project_Governance_P01.docx');
    await h.upload(docx, { ai: true });
    const before = (await h.call('GET', '/intel/knowledge/queue')).json.aiSuggested.length;
    assert.equal(before, 19);
    // Tables-only reprocessing of the same version keeps the AI suggestions.
    await h.upload(docx, { ai: false });
    let doc = (await h.call('GET', '/intel/knowledge/documents')).json.documents.find(d => d.file_name.endsWith('.docx'));
    assert.match(doc.stats.ai.status, /not requested: 19 earlier AI suggestion\(s\) of this version kept/);
    assert.equal((await h.call('GET', '/intel/knowledge/queue')).json.aiSuggested.length, 19);
    // The provider fails: nothing invented, earlier results kept, failure shown.
    model.fail = true; model.model = 'mock-recorded-2';
    await h.upload(docx, { ai: true });
    doc = (await h.call('GET', '/intel/knowledge/documents')).json.documents.find(d => d.file_name.endsWith('.docx'));
    assert.match(doc.stats.ai.status, /^error: provider unavailable \(mock\): 19 earlier/);
    const q = (await h.call('GET', '/intel/knowledge/queue')).json;
    assert.equal(q.aiSuggested.length, 19);
    assert.ok((await h.call('GET', '/intel/knowledge/summary')).json.byStatus.documented > 0, 'tables are still read');
  } finally { h.cleanup(); }
});

test('reporting lines: technical and coordination kept apart; group membership must be established before anything is inherited', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.loadPack();
    let role = (await h.call('GET', `/intel/knowledge/roles/${encodeURIComponent('Mechanical design lead')}`)).json;
    assert.equal(role.reporting.unknown, true);
    assert.match(role.reporting.note, /Reporting line not established.*"discipline design leads".*not established/);
    const bim = (await h.call('GET', `/intel/knowledge/roles/${encodeURIComponent('BIM coordinator (SuperDNA)')}`)).json.reporting;
    assert.deepEqual([bim.technical.map(x => x.to), bim.coordination.map(x => x.to)], [['discipline design lead'], ['BIM manager']]);
    const q = (await h.call('GET', '/intel/knowledge/queue')).json;
    const m = q.memberships.find(x => x.subject === 'Mechanical design lead' && x.object === 'discipline design leads');
    assert.ok(m, 'proposed as a candidate membership');
    await h.call('POST', `/intel/knowledge/relations/${m.relationId}/decision`, { body: { action: 'confirm', note: 'The Mechanical design lead is one of the discipline design leads' } });
    role = (await h.call('GET', `/intel/knowledge/roles/${encodeURIComponent('Mechanical design lead')}`)).json;
    assert.equal(role.reporting.unknown, false);
    assert.deepEqual(role.reporting.notStated.map(x => [x.to, x.via]), [['Design manager', 'discipline design leads']]);
  } finally { h.cleanup(); }
});

test('permissions: server-side checks; contacts removed from every response; restricted documents hidden; role selector ignored', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.loadPack();
    await h.upload(join(DIR, 'F-northgate', 'NG-Staff-List.csv'), { name: 'Restricted-Staff-List.csv', restricted: true });
    const remote = { remote: '203.0.113.7', headers: { 'x-pi-role': 'administrator' } };
    for (const path of ['/documents', '/summary', '/organisation', '/queue', '/dependencies?node=DI-001', `/roles/${encodeURIComponent('Mechanical design lead')}`, '/resolve/DI-001', '/draft?record=DI-001&activity=ACT-105']) {
      const r = await h.call('GET', `/intel/knowledge${path}`, remote);
      assert.equal(r.status, 200, path);
      assert.ok(!/@/.test(r.text.replace(/\[contact hidden\]/g, '')), `${path} leaks an e-mail address`);
      assert.ok(!/Restricted-Staff-List/.test(r.text), `${path} exposes a restricted document`);
    }
    const act = await h.call('GET', '/intel/activities/ACT-105?role=administrator', remote);
    assert.ok(act.status === 200 && !/riverside\.example/.test(act.text), 'the activity investigation hides contacts too');
    for (const [method, path, body] of [['GET', '/export'], ['POST', '/sync', {}], ['POST', '/upload', { fileName: 'x.csv', contentBase64: 'eA==' }], ['POST', '/decisions/batch', { items: [] }],
      ['POST', '/aliases', { key: 'x', action: 'validate' }], ['PUT', '/classification', { reset: true }], ['POST', '/relations/0123456789abcdef/decision', { action: 'confirm' }], ['POST', '/versions/x/decision', { action: 'accept' }]]) {
      assert.equal((await h.call(method, `/intel/knowledge${path}`, { ...remote, body })).status, 403, `${method} ${path}`);
    }
    // The administrator sees contacts and the restricted document.
    const admin = await h.call('GET', '/intel/knowledge/organisation');
    assert.match(admin.text, /riverside\.example/);
    assert.ok((await h.call('GET', '/intel/knowledge/documents')).json.documents.some(d => d.file_name === 'Restricted-Staff-List.csv'));
  } finally { h.cleanup(); }
});

test('document-change demonstration (isolated test project): new person, new dependency and new deadline → proposed changes → validated → resolution and readiness update', async () => {
  const h = harness();
  const P = { project: 'riverside-kg-test' };
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('POST', '/intel/fixtures/vtt-kg-test/load');
    for (const f of readdirSync(P01)) assert.equal((await h.upload(join(P01, f), P)).status, 200);
    const before = (await h.call('GET', '/intel/activities/ACT-116', P)).json.activity;
    const resolveBefore = (await h.call('GET', '/intel/knowledge/resolve/DI-001', P)).json;
    assert.equal(resolveBefore.providers[0].contact.people[0].name, 'Demo contact 22');
    assert.equal(resolveBefore.receivers.find(r => r.receiverRecord === 'DI-002')?.requiredBy ?? resolveBefore.receivers[0].requiredBy, '2026-12-01');
    // Version 2 of two documents.
    await h.upload(join(DIR, 'B-RIV-Contact-Directory_P02.csv'), { ...P, docId: 'acc:RIV-Contact-Directory.csv', versionNumber: 2, name: 'RIV-Contact-Directory.csv' });
    await h.upload(join(DIR, 'H-RIV-Design-Interface-Matrix_P02_dependency-and-deadline.csv'), { ...P, docId: 'acc:RIV-Design-Interface-Matrix.csv', versionNumber: 2, name: 'RIV-Design-Interface-Matrix.csv' });
    const q = (await h.call('GET', '/intel/knowledge/queue', P)).json;
    const contact = q.versionChanges.find(c => c.fileName === 'RIV-Contact-Directory.csv');
    const matrix = q.versionChanges.find(c => c.fileName === 'RIV-Design-Interface-Matrix.csv');
    assert.ok(contact.addedRelations.some(r => r.type === 'performs' && r.subject === 'Demo contact 30' && r.object === 'Mechanical design lead'));
    assert.ok(matrix.addedRelations.some(r => r.type === 'depends_on' && r.subject === 'ACT-116' && r.object === 'DI-001'));
    assert.ok(matrix.changedAttributes.some(c => c.attr === 'requiredBy' && c.from === '2026-12-01' && c.to === '2026-11-24'));
    // Nothing changes before validation.
    const pending = (await h.call('GET', '/intel/knowledge/resolve/DI-001', P)).json;
    assert.equal(pending.providers[0].contact.people[0].name, 'Demo contact 22');
    assert.deepEqual(pending.providers[0].contact.pendingChange.map(x => x.name), ['Demo contact 30']);
    assert.equal(pending.receivers.find(r => r.role === 'Electrical design engineer').requiredBy, '2026-12-01');
    assert.equal((await h.call('GET', '/intel/activities/ACT-116', P)).json.activity.status, before.status);
    // Validation by an authorised person.
    for (const c of [contact, matrix]) assert.equal((await h.call('POST', `/intel/knowledge/versions/${encodeURIComponent(c.docId)}/decision`, { ...P, body: { action: 'accept', version: c.toVersion } })).status, 200);
    const dep = matrix.addedRelations.find(r => r.type === 'depends_on' && r.subject === 'ACT-116');
    await h.call('POST', `/intel/knowledge/relations/${dep.relationId}/decision`, { ...P, body: { action: 'confirm', gate: 'Mandatory', note: 'Engineer confirmed: AHU ratings needed before installation' } });
    const after = (await h.call('GET', '/intel/knowledge/resolve/DI-001', P)).json;
    assert.equal(after.providers[0].contact.people[0].name, 'Demo contact 30');
    assert.equal(after.receivers.find(r => r.role === 'Electrical design engineer').requiredBy, '2026-11-24');
    const act = (await h.call('GET', '/intel/activities/ACT-116', P)).json.activity;
    assert.ok(act.prerequisites.some(p => p.refId === 'DI-001' && p.gate === 'Mandatory'), 'the confirmed dependency is a prerequisite');
    assert.notEqual(act.status, 'PASSES', `ACT-116 is no longer ready (was ${before.status})`);
    // The Riverside · VTT project is untouched.
    const vtt = (await h.call('GET', '/intel/knowledge/summary')).json;
    assert.equal(vtt.documentVersions, 0, 'no document reached the Riverside · VTT project');
    assert.ok(Object.keys(vtt.byStatus).every(k => k === 'inferred'), 'only its own register inferences');
  } finally { h.cleanup(); }
});

test('ACC sync: a governance PDF is downloaded and read; an engineering PDF is listed but never downloaded; unchanged versions are skipped', async () => {
  const PDFDocument = (await import('pdfkit')).default;
  const pdf = await new Promise(resolve => { const d = new PDFDocument(); const parts = []; d.on('data', c => parts.push(c)); d.on('end', () => resolve(Buffer.concat(parts)));
    d.text('Riverside BIM Execution Plan (demonstration)'); d.moveDown(); d.text('Information delivery. Each discipline lead maintains its TIDP, and the Information manager consolidates the MIDP.'); d.end(); });
  const item = (itemId, name, folder) => ({ itemId, name, kind: 'Document', folderPath: ['Project Files', 'Project Intelligence POC', ...folder], latestVersion: { versionId: `${itemId}?v=1`, versionNumber: 1, createUserName: 'Uploader Name' } });
  const items = [item('urn:bep', 'Riverside_BEP.pdf', ['00 - Project Standards']), item('urn:eng', 'HVAC_Device_Schedule.pdf', ['01 - Work in Progress', 'HVAC'])];
  const reads = [];
  const model = { model: 'mock-pdf', name: 'mock', async complete(request) {
    const p = [...request.messages[0].content.matchAll(/\[(\d+)\] ([^\n]+)/g)].find(m => m[2].includes('consolidates the MIDP'));
    return { content: [{ type: 'text', text: JSON.stringify({ relationships: p ? [{ type: 'consolidates', subject: 'Information manager', subjectType: 'role', object: 'MIDP', objectType: 'information', paragraph: Number(p[1]), excerpt: 'the Information manager consolidates the MIDP', confidence: 'high' }] : [] }) }], stop_reason: 'end_turn' };
  } };
  const dir = mkdtempSync(join(tmpdir(), 'pi-kgpdf-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items }), getReadyModels: () => [], readModelIndex: () => null, requireAps: () => {}, actor: () => 'tester',
    getAccProject: () => ({ projectId: 'b.proj', projectName: 'Project Intelligence POC' }), knowledgeProvider: model, env: {}, readAccFile: async (req, itemId) => { reads.push(itemId); return pdf; } });
  const call = async (method, path, body) => { const url = new URL(`http://x/api/project-intelligence${path}`); let status = 200, payload = null;
    const req = { method, headers: { 'x-pi-project': 'riverside-vtt' }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    await intel.handle(req, { writeHead(c) { status = c; }, end(t) { payload = t; } }, url.pathname.replace('/api/project-intelligence', ''), url, method); return { status, json: JSON.parse(payload) }; };
  try {
    await call('POST', '/intel/fixtures/vtt/load');
    const r = (await call('POST', '/intel/knowledge/sync', { ai: true })).json.results;
    assert.deepEqual(reads, ['urn:bep'], 'only the governance PDF is downloaded');
    assert.equal(r[0].category, 'governance');
    const docs = (await call('GET', '/intel/knowledge/documents')).json;
    const bep = docs.documents.find(d => d.file_name === 'Riverside_BEP.pdf');
    assert.equal(bep.format, 'pdf');
    assert.equal(bep.stats.uploadedBy, 'Uploader Name');
    assert.ok(docs.notRead.some(d => d.fileName === 'HVAC_Device_Schedule.pdf' && d.category === 'engineering'));
    const q = (await call('GET', '/intel/knowledge/queue')).json;
    assert.ok(q.aiSuggested.some(x => x.subject === 'Information manager' && x.object === 'MIDP' && x.evidence[0].document === 'Riverside_BEP.pdf'));
    await call('POST', '/intel/knowledge/sync', { ai: true });
    assert.equal(reads.length, 1, 'an unchanged version is not downloaded again');
  } finally { intel.root.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a historical register read after the current documents does not change what they say about a record', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.loadPack();
    const before = (await h.call('GET', '/intel/knowledge/queue')).json.outdated.map(d => `${d.category}|${d.recordId}`).sort();
    const tidp = readFileSync(join(P01, 'TIDP-HVAC.csv'), 'utf8').replace('Roof plant layout', 'Roof plant layout (historical wording)').replace('Level 2 HVAC model update', 'Level 2 HVAC model (old)');
    await h.call('POST', '/intel/knowledge/upload', { body: { fileName: 'Original_TIDP-HVAC.csv', contentBase64: Buffer.from(tidp).toString('base64'), docId: 'acc:Original_TIDP-HVAC.csv' } });
    const after = (await h.call('GET', '/intel/knowledge/queue')).json.outdated.map(d => `${d.category}|${d.recordId}`).sort();
    assert.deepEqual(after, before);
  } finally { h.cleanup(); }
});
