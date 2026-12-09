/**
 * Ask the Twin Phase 5.2: the BIM intelligence tools (requirements, validation results, equipment, documents, delivery,
 * dependencies, model queries, versions, governance, data quality), the extended readiness / coordination filters, the
 * orchestration budgets and partial answers, paging, and direct lookup for the new intents. Deterministic: the tools run
 * against the real fixtures in a temporary store, with requirement / equipment / knowledge data seeded through the stores'
 * own write APIs (the tools themselves never write).
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createIntelligence } from '../server/intelligence.mjs';
import { createAskTools } from '../server/ask/tools.mjs';
import { createOrchestrator } from '../server/ask/orchestrator.mjs';
import { intentOf } from '../server/ask/fallback.mjs';
import { applyTurn, newConversation, stateBlock } from '../server/ask/state.mjs';
import { ProviderError } from '../../../shared/server/ai/modelProvider.mjs';

function harness({ provider = null, models = [], indexes = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-ask52-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => models, readModelIndex: (p, key) => indexes[key] ?? null, requireAps: () => {}, actor: () => 'tester',
    getAccProject: () => ({ projectId: 'b.proj', projectName: 'Project Intelligence POC' }), env: {}, askProvider: provider, logger: { info() {}, warn() {}, error() {} } });
  const call = async (method, path, { body, project = 'riverside-vtt', session = '22222222-2222-4222-8222-222222222222', headers = {} } = {}) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = '';
    const res = { writeHead(code) { status = code; }, write(t) { payload += t; }, end(t) { if (t) payload += t; this.writableEnded = true; }, writableEnded: false };
    const req = { method, headers: { 'x-pi-project': project, 'x-pi-ask-session': session, ...headers }, socket: { remoteAddress: '127.0.0.1' }, url: url.pathname + url.search, on() {},
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error, json: null }; }
    return { status, json: payload ? JSON.parse(payload) : null };
  };
  const ask = (question, opts = {}) => call('POST', '/intel/ask', { ...opts, body: { question, conversationId: opts.conversationId, context: { role: opts.role ?? 'project-manager', screen: { section: 'workspace' }, assessment: { mode: 'scenario', asOf: opts.asOf ?? '2026-12-12', period: '6w' } } } });
  const tools = createAskTools(intel.askFacade);
  const ctx = (project, rights = true, asOf = '2026-12-12') => ({ project: intel.root.project(project), req: { headers: {}, socket: { remoteAddress: rights ? '127.0.0.1' : '203.0.113.5' } }, url: new URL(`http://x/?role=project-manager&mode=scenario&asOf=${asOf}&period=6w`), role: 'project-manager', rights, trail: [] });
  return { intel, call, ask, tools, ctx, cleanup: () => { intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}

/** Requirements, rules (approved / draft / superseded) and runs, written through the requirement store. */
function seedRequirements(store) {
  const rq = store.requirements;
  rq.saveDocument('doc:req', 'doc:req?v=2', { fileName: 'Test-Requirements.docx', versionNumber: 2, restricted: false, statements: 3, mandatory: 2, changes: { added: [], changed: ['RQ-a'], removed: [] } });
  rq.saveDocument('doc:sec', 'doc:sec?v=1', { fileName: 'Secret-Requirements.xlsx', versionNumber: 1, restricted: true, statements: 1, mandatory: 1 });
  rq.addRequirement('RQ-a', 1, { clause: 'R-01', text: 'All columns shall carry a Uniclass classification.', statementType: 'mandatory', section: 'Model', location: 'paragraph 3', excerpt: 'All columns shall carry a Uniclass classification.', fileName: 'Test-Requirements.docx', docId: 'doc:req', entities: ['IfcColumn'], disciplines: ['Structural'], reviewStatus: 'unreviewed', capability: 'automatic', restricted: false });
  rq.addRequirement('RQ-b', 1, { clause: 'R-02', text: 'Fire dampers shall be accessible for inspection.', statementType: 'mandatory', section: 'Fire', location: 'paragraph 7', excerpt: 'Fire dampers shall be accessible for inspection.', fileName: 'Test-Requirements.docx', docId: 'doc:req', entities: ['IfcDamper'], disciplines: ['Mechanical'], reviewStatus: 'unreviewed', capability: 'manual_review', restricted: false });
  rq.addRequirement('RQ-c', 1, { clause: 'R-03', text: 'Doors should state an acoustic rating.', statementType: 'recommendation', section: 'Doors', location: 'paragraph 9', fileName: 'Test-Requirements.docx', docId: 'doc:req', entities: ['IfcDoor'], disciplines: ['Architecture'], reviewStatus: 'unreviewed', capability: 'automatic', restricted: false });
  rq.addRequirement('RQ-s', 1, { clause: 'S-01', text: 'SECRET vault doors shall be rated VAULT-9.', statementType: 'mandatory', section: 'Security', location: 'row 2', fileName: 'Secret-Requirements.xlsx', docId: 'doc:sec', entities: ['IfcDoor'], disciplines: ['Architecture'], reviewStatus: 'unreviewed', capability: 'automatic', restricted: true });
  const rule = { schema: 'pi-rule/1', title: 'Columns carry Uniclass', requirementId: 'RQ-a', severity: 'mandatory', select: { entities: ['IfcColumn'] }, checks: [] };
  rq.addRule('RL-1', 1, 'superseded', rule, 'tester');
  rq.addRule('RL-1', 2, 'approved', rule, 'tester'); rq.setRuleStatus('RL-1', 2, 'approved', 'tester (test approval)', 'TEST APPROVAL for the unit test');
  rq.addRule('RL-2', 1, 'draft', { ...rule, title: 'Doors acoustic rating', requirementId: 'RQ-c' }, 'tester');
  const run = (runId, ruleId, version, authoritative, failed) => ({ runId, ruleId, ruleVersion: version, ruleTitle: 'Columns carry Uniclass', ruleStatus: authoritative ? 'approved' : 'draft', cacheKey: runId, authoritative, status: failed ? 'fail' : 'pass',
    totals: { applicable: 3, passed: 3 - failed, failed, insufficient: 0, notApplicable: 0, errors: 0 }, perModel: [{ code: 'STR', versionId: 'v1', versionNumber: 1, applicable: 3, passed: 3 - failed, failed, insufficient: 0 }], metadataMissing: [],
    requirement: { id: 'RQ-a', text: 'All columns shall carry a Uniclass classification.', fileName: 'Test-Requirements.docx', location: 'paragraph 3', restricted: false } });
  rq.saveRun(run('RUN-old', 'RL-1', 1, true, 1), []);
  const t0 = Date.now(); while (Date.now() - t0 < 5) { /* the runs are ordered by their time */ }
  rq.saveRun(run('RUN-new', 'RL-1', 2, true, 2), [{ code: 'STR', globalId: '1YhoF181ixJ9smaIOraAzT', name: 'C2', ifcClass: 'IfcColumn', result: 'fail', reason: 'no classification reference', actual: null, expected: 'classification Uniclass 2015' },
    { code: 'STR', globalId: '2YhoF181ixJ9smaIOraAzT', name: 'C3', ifcClass: 'IfcColumn', result: 'fail', reason: 'no classification reference', actual: 'C32/40', expected: 'classification Uniclass 2015' },
    { code: 'STR', globalId: '3YhoF181ixJ9smaIOraAzT', name: 'C4', ifcClass: 'IfcColumn', result: 'pass', reason: 'ok', actual: 'Ss_20', expected: 'classification Uniclass 2015' }]);
  const t1 = Date.now(); while (Date.now() - t1 < 5) { /* later */ }
  rq.saveRun(run('RUN-trial', 'RL-2', 1, false, 1), []);
}

/** Two schedules: AHU-1 agrees (6.4 kW in both), AHU-2 conflicts (4.0 vs 4.5 kW), AHU-3 blank; airflow in l/s and m³/h normalised to m3/s. */
function seedEquipment(store) {
  const prop = (raw, unitRaw, v, u, column) => (raw === '' ? { raw: '', unitRaw, state: 'empty', empty: 'blank_cell', column } : { raw, unitRaw, state: 'value', v, u, original: { n: Number(raw), unit: unitRaw }, column });
  const rec = (doc, file, row, id, props) => ({ id: `EQ-${file}-${row}`, identifier: id, identifierKey: id.replace(/[-\s]/g, '').replace(/(\D)0+(\d)/, '$1$2').toUpperCase(), occurrence: 1, category: 'air_handling_unit', categoryLabel: 'Air handling unit', categorySource: 'identifier prefix',
    description: `${id} supply`, system: null, location: null, source: { docId: doc, fileName: file, version: `${doc}?v=1`, versionNumber: 1, table: file, tableId: 'T1', location: 'header row 1', ref: { row } }, original: { Tag: id, ...Object.fromEntries(Object.entries(props).map(([k, p]) => [p.column, p.raw])) }, props, mappingStatus: 'approved' });
  store.equipment.saveDocument('doc:el', 'doc:el?v=1', { docId: 'doc:el', fileName: 'Load-Schedule.csv', version: 'doc:el?v=1', versionNumber: 1, format: 'csv', tables: [], restricted: false, records: [
    rec('doc:el', 'Load-Schedule.csv', 2, 'AHU-01', { electrical_input_power: prop('6.4', 'kW', 6.4, 'kW', 'Input Power') }),
    rec('doc:el', 'Load-Schedule.csv', 3, 'AHU-02', { electrical_input_power: prop('4.0', 'kW', 4, 'kW', 'Input Power') }),
    rec('doc:el', 'Load-Schedule.csv', 4, 'AHU-03', { electrical_input_power: prop('', 'kW', null, 'kW', 'Input Power') })] });
  store.equipment.saveDocument('doc:pl', 'doc:pl?v=1', { docId: 'doc:pl', fileName: 'Plant-Schedule.pdf', version: 'doc:pl?v=1', versionNumber: 1, format: 'pdf', tables: [], restricted: false, records: [
    rec('doc:pl', 'Plant-Schedule.pdf', 3, 'AHU-01', { electrical_input_power: prop('6.4', 'kW', 6.4, 'kW', 'Electrical Input'), airflow: prop('9000', 'm³/h', 2.5, 'm3/s', 'Design Airflow') }),
    rec('doc:pl', 'Plant-Schedule.pdf', 4, 'AHU-02', { electrical_input_power: prop('4.5', 'kW', 4.5, 'kW', 'Electrical Input'), airflow: prop('7200', 'm³/h', 2, 'm3/s', 'Design Airflow') })] });
}

// ---------------------------------------------------------------- the registry

test('registry: the Phase 5.2 tools join the same registry, all read-only, with schemas validated server-side', () => {
  const h = harness();
  try {
    const names = h.tools.names();
    for (const t of ['get_requirements', 'get_validation_results', 'get_equipment', 'search_documents', 'get_document', 'get_information_delivery', 'trace_dependencies', 'query_model', 'get_model_findings', 'get_versions', 'get_governance', 'get_data_quality', 'refine_result_set', 'model_view']) assert.ok(names.includes(t), t);
    // Phase 5.4 adds six report tools; the five that create artifacts (reports, files, drafts, snapshots) say so — none changes project data or sends
    const ARTIFACT = ['generate_report', 'revise_report', 'export_report', 'draft_communication', 'readiness_history'];
    assert.equal(names.length, 29);
    for (const t of h.tools.tools) { assert.match(t.permission, ARTIFACT.includes(t.name) ? /^generate \(/ : /^read/, t.name); assert.match(t.scope, /^project/); assert.ok(t.description.length > 80); }
    assert.ok(!names.some(n => /approve|confirm|assign|close|send|run_rule|execute|write|update|delete|sql|file|url/i.test(n)), 'no write, run, SQL, file or URL tool');
  } finally { h.cleanup(); }
});

test('requirements and validation results: coverage, approved vs draft, authoritative runs, failed elements with expected vs actual, run history, restricted statements hidden; nothing written', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/northgate/load', { project: 'northgate-test' });
    const store = h.intel.root.forProject('northgate-test');
    seedRequirements(store);
    const counts = () => [store.requirements.requirements().length, store.requirements.rules().length, store.requirements.runs().length];
    const before = counts();
    const all = await h.tools.run('get_requirements', {}, h.ctx('northgate-test'));
    assert.ok(all.ok);
    assert.equal(all.result.summary.current, 4, 'with configuration rights: the restricted statement counts');
    const nr = await h.tools.run('get_requirements', {}, h.ctx('northgate-test', false));
    assert.equal(nr.result.summary.current, 3, 'without rights the restricted statement is not visible');
    assert.ok(!JSON.stringify(nr).includes('VAULT-9') && !JSON.stringify(nr).includes('Secret-Requirements'), 'no restricted text or document name');
    assert.deepEqual(all.result.summary.byRuleCoverage, { approved_rule: 1, no_rule: 2, draft_rule: 1 });
    // Phase 5.1 fix: the entity search never lists a restricted requirement to a session without rights
    const sr = await h.tools.run('search_project', { query: 'vault doors rated', kinds: ['requirement'] }, h.ctx('northgate-test', false));
    assert.ok(!JSON.stringify(sr).includes('RQ-s') && !JSON.stringify(sr).includes('VAULT'), 'restricted requirement not searchable without rights');
    const sr2 = await h.tools.run('search_project', { query: 'vault doors rated', kinds: ['requirement'] }, h.ctx('northgate-test', true));
    assert.ok(sr2.result.candidates.some(c => c.id === 'RQ-s'), 'with rights it is');
    const noRule = await h.tools.run('get_requirements', { coverage: 'no_rule' }, h.ctx('northgate-test', false));
    assert.deepEqual(noRule.result.requirements.map(q => q.id), ['RQ-b']);
    const manual = await h.tools.run('get_requirements', { coverage: 'manual_or_unsupported' }, h.ctx('northgate-test'));
    assert.deepEqual(manual.result.requirements.map(q => q.id), ['RQ-b']);
    const text = await h.tools.run('get_requirements', { text: 'fire dampers' }, h.ctx('northgate-test'));
    assert.deepEqual(text.result.requirements.map(q => q.id), ['RQ-b'], 'only statements with every word');

    const v = await h.tools.run('get_validation_results', {}, h.ctx('northgate-test'));
    assert.equal(v.result.summary.rules, 2); assert.equal(v.result.summary.approved, 1);
    const rl1 = v.result.rules.find(r => r.id === 'RL-1'), rl2 = v.result.rules.find(r => r.id === 'RL-2');
    assert.equal(rl1.latestAuthoritativeRun.runId, 'RUN-new', 'the latest authoritative run of the approved version');
    assert.equal(rl1.latestAuthoritativeRun.totals.failed, 2);
    assert.deepEqual(rl1.versions.map(x => x.status), ['superseded', 'approved']);
    assert.equal(rl2.latestAuthoritativeRun, null, 'a draft rule has no result');
    assert.match(rl2.state, /draft/); assert.match(rl2.latestTrialRun.note, /not authoritative/);
    const fe = await h.tools.run('get_validation_results', { view: 'failed_elements', rule_id: 'RL-1' }, h.ctx('northgate-test'));
    assert.deepEqual(fe.result.elements.map(e => e.name), ['C2', 'C3']);
    assert.equal(fe.result.elements[1].actual, 'C32/40'); assert.match(fe.result.elements[0].expected, /Uniclass/);
    assert.equal(fe.actions[0].type, 'select_element');
    const hist = await h.tools.run('get_validation_results', { view: 'run_history', rule_id: 'RL-1' }, h.ctx('northgate-test'));
    assert.deepEqual(hist.result.runs.map(r => r.runId), ['RUN-new', 'RUN-old'], 'newest first');
    const missing = await h.tools.run('get_validation_results', { rule_id: 'RL-99' }, h.ctx('northgate-test'));
    assert.equal(missing.error.code, 'NOT_FOUND');
    const gov = await h.tools.run('get_governance', { topic: 'decisions' }, h.ctx('northgate-test'));
    assert.ok(gov.result.ruleDecisions.some(d => d.rule === 'RL-1' && /TEST APPROVAL/.test(d.note)), 'recorded decisions with their notes');
    const ver = await h.tools.run('get_versions', { scope: 'documents' }, h.ctx('northgate-test', false));
    assert.ok(ver.result.documents.some(d => d.name === 'Test-Requirements.docx' && d.changes.changed === 1));
    assert.ok(!ver.result.documents.some(d => d.name === 'Secret-Requirements.xlsx'), 'restricted document versions hidden without rights');
    assert.deepEqual(counts(), before, 'no tool wrote anything');
  } finally { h.cleanup(); }
});

test('equipment: register, profile with cross-document conflicts, deterministic sum with unit check and coverage (conflicts excluded, never chosen)', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/northgate/load', { project: 'northgate-test' });
    const store = h.intel.root.forProject('northgate-test');
    seedEquipment(store);
    const reg = await h.tools.run('get_equipment', {}, h.ctx('northgate-test'));
    assert.ok(reg.ok, JSON.stringify(reg.error));
    assert.equal(reg.result.summary.items, 3);
    assert.deepEqual(reg.result.register.map(r => r.identifier), ['AHU-01', 'AHU-02', 'AHU-03']);
    const sum = await h.tools.run('get_equipment', { view: 'sum', property: 'electrical_input_power' }, h.ctx('northgate-test'));
    assert.equal(sum.result.total, 6.4, 'only AHU-01 is counted');
    assert.equal(sum.result.unit, 'kW');
    assert.deepEqual([sum.result.coverage.counted, sum.result.coverage.missing, sum.result.coverage.conflicting], [1, 1, 1]);
    assert.equal(sum.result.conflicting[0].identifier, 'AHU-02'); assert.match(sum.result.conflicting[0].values.join(' '), /4\.0 kW.*4\.5 kW/);
    assert.equal(sum.result.missing[0].identifier, 'AHU-03');
    const air = await h.tools.run('get_equipment', { view: 'sum', property: 'airflow' }, h.ctx('northgate-test'));
    assert.equal(air.result.total, 4.5); assert.equal(air.result.unit, 'm3/s', 'm³/h values normalised to one unit');
    const p = await h.tools.run('get_equipment', { view: 'profile', identifier: 'ahu 2' }, h.ctx('northgate-test'));
    assert.ok(p.ok, JSON.stringify(p.error)); assert.equal(p.result.identifier, 'AHU-02');
    assert.equal(p.result.records.length, 2);
    const none = await h.tools.run('get_equipment', { view: 'profile', identifier: 'ZZ-99' }, h.ctx('northgate-test'));
    assert.equal(none.error.code, 'NOT_FOUND');
    const empty = await h.tools.run('get_equipment', {}, h.ctx('riverside-vtt'));
    assert.match(empty.result.note, /no equipment schedules/i, 'another project: no equipment, nothing leaks');
  } finally { h.cleanup(); }
});

test('documents: passages from the extracted content with page / row locations, version metadata, contacts redacted without rights', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const store = h.intel.root.forProject('riverside-vtt');
    store.knowledge.saveDocument({ docId: 'doc:dir', version: 'doc:dir?v=1', versionNumber: 1, fileName: 'Contact-Directory.csv', source: 'acc', status: 'processed', format: 'csv' });
    const node = (type, name) => ({ key: `${type}:${name.toLowerCase()}`, type, name, attrs: {} });
    store.knowledge.replaceEvidence('doc:dir', 'doc:dir?v=1', [{ relationId: 'r1', type: 'holds_role', subject: node('person', 'Demo contact 1'), object: node('role', 'Fire engineer'), status: 'documented', versionNumber: 1, fileName: 'Contact-Directory.csv', location: 'CSV, row 2', excerpt: 'Role: Fire engineer; Email: fire.engineer@example.test; Provenance: Simulated', method: 'table' }]);
    const s = await h.tools.run('search_documents', { query: 'intended use design phase' }, h.ctx('riverside-vtt'));
    assert.ok(s.ok); assert.ok(s.result.passages.length);
    assert.ok(s.result.passages.every(p => /page \d+/.test(p.location)), 'reconciled specification pages carry page numbers');
    assert.ok(s.result.passages.some(p => /BIM_Specification/.test(p.document)));
    assert.ok(s.result.byDocument.length >= 1);
    const withRights = await h.tools.run('search_documents', { query: 'fire engineer email' }, h.ctx('riverside-vtt', true));
    assert.match(JSON.stringify(withRights.result.passages), /fire\.engineer@example\.test/);
    const without = await h.tools.run('search_documents', { query: 'fire engineer email' }, h.ctx('riverside-vtt', false));
    assert.ok(without.result.passages.length && !/@example\.test/.test(JSON.stringify(without)), 'the e-mail is redacted without configuration rights');
    const doc = await h.tools.run('get_document', { document: 'Contact-Directory' }, h.ctx('riverside-vtt', false));
    assert.equal(doc.result.document.name, 'Contact-Directory.csv'); assert.equal(doc.result.versions[0].engine, 'knowledge');
    const nf = await h.tools.run('get_document', { document: 'no such document anywhere' }, h.ctx('riverside-vtt'));
    assert.equal(nf.error.code, 'NOT_FOUND');
    const partial = await h.tools.run('search_documents', { query: 'sprinkler zebra' }, h.ctx('riverside-vtt'));
    if (partial.result.passages.length) assert.equal(partial.result.completeMatch, false, 'a partial match says so');
  } finally { h.cleanup(); }
});

test('readiness filters (storey, package, prerequisite kind, forecast-late, date range) use the engine; history is stated as not stored; the baseline is unchanged', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('PUT', '/intel/settings', { body: { assessmentDate: '2026-12-12' } });
    const c = h.ctx('riverside-vtt');
    const all = await h.tools.run('get_readiness', { status: 'ALL' }, c);
    const base = JSON.stringify(all.result.summary);
    const l2 = await h.tools.run('get_readiness', { status: 'ALL', storey: 'Level 2' }, c);
    assert.ok(l2.result.activities.length && l2.result.activities.every(x => x.storey === 'Level_02'));
    assert.ok(l2.result.activities.some(x => x.id === 'ACT-105'));
    const late = await h.tools.run('get_readiness', { status: 'ALL', forecast_late: true }, c);
    assert.ok(late.result.activities.length && late.result.activities.every(x => x.forecastLate.every(p => p.forecast > p.requiredBy)));
    const proc = await h.tools.run('get_readiness', { prerequisite_kind: 'procurement' }, c);
    assert.ok(proc.result.activities.every(x => x.matchingPrerequisites.every(p => p.id && p.classification)));
    const pkg = await h.tools.run('get_readiness', { status: 'ALL', package: 'Electrical' }, c);
    assert.ok(pkg.result.activities.length && pkg.result.activities.every(x => /Electrical/.test(`${x.package} ${x.owner}`)));
    const win = await h.tools.run('get_readiness', { status: 'ALL', start_from: '2026-12-14', start_to: '2026-12-18' }, c);
    assert.equal(win.result.assessment.period, 'custom'); assert.ok(win.result.activities.every(x => x.plannedStart >= '2026-12-14' && x.plannedStart <= '2026-12-18'));
    assert.match(all.result.history, /not stored/);
    assert.equal(JSON.stringify((await h.tools.run('get_readiness', { status: 'ALL' }, c)).result.summary), base, 'readiness unchanged by the filtered runs');
    assert.equal(base, JSON.stringify({ activities: 25, PASSES: 13, AT_RISK: 6, BLOCKED: 4, INSUFFICIENT_EVIDENCE: 2 }), 'Riverside · VTT readiness baseline intact');
  } finally { h.cleanup(); }
});

test('delivery, dependencies (bounded, cycle-safe, validation states), coordination filters, governance and data quality', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('PUT', '/intel/settings', { body: { assessmentDate: '2026-12-12' } });
    const c = h.ctx('riverside-vtt');
    const d = await h.tools.run('get_information_delivery', { deliverable_id: 'DEL-025' }, c);
    assert.equal(d.result.deliverables.length, 1); assert.ok(d.result.deliverables[0].neededBy.includes('ACT-105'));
    assert.match(d.result.definitions, /submitted.*reviewed.*accepted/s);
    const t = await h.tools.run('trace_dependencies', { record_id: 'ACT-105', depth: 6 }, c);
    assert.ok(t.ok); assert.ok(t.result.upstream.nodes.length);
    assert.ok(t.result.upstream.edges.every(e => e.depth <= 6 && e.validation));
    const t1 = await h.tools.run('trace_dependencies', { record_id: 'ACT-105', depth: 1 }, c);
    assert.ok(t1.result.upstream.edges.every(e => e.depth === 1), 'depth is bounded');
    assert.equal((await h.tools.run('trace_dependencies', { record_id: 'ACT-105', depth: 9 }, c)).error.code, 'INVALID_INPUT', 'depth above 6 is refused');
    const cf = await h.tools.run('get_coordination_findings', { discipline: 'electrical' }, c);
    assert.ok(cf.result.findings.length && cf.result.findings.every(f => /electrical/i.test(f.disciplines)));
    assert.ok(cf.result.allFindingsByReviewState);
    const procs = await h.tools.run('get_governance', { topic: 'procedures' }, c);
    assert.ok(Array.isArray(procs.result.procedures));
    const dq = await h.tools.run('get_data_quality', {}, c);
    assert.ok(dq.result.records.total > 0 && dq.result.records.byProvenance.SIMULATED_WORKFLOW > 0);
    const mf = await h.tools.run('get_model_findings', {}, c);
    assert.ok(mf.ok && mf.result.total > 0);
    assert.ok(mf.result.findings.every(x => !x.superseded && !/cleared|closed/i.test(x.status ?? '')), 'unresolved = not cleared and not superseded');
    const one = await h.tools.run('get_model_findings', { finding_id: mf.result.findings[0].id }, c);
    assert.equal(one.result.findings.length, 1);
    const del2 = await h.tools.run('get_information_delivery', { status: 'acknowledgement_outstanding' }, c);
    assert.ok(del2.result.deliverables.every(x => x.acknowledgementOutstanding));
    const vers = await h.tools.run('get_versions', {}, c);
    assert.match(vers.result.note, /no geometric model comparison/);
  } finally { h.cleanup(); }
});

test('model queries: deterministic counts from the index; a storey is matched by name or level number in the model, never by an unvalidated alias; models without it are reported, not counted', async () => {
  const idx = (code, storeys, els) => ({ code, discipline: code, storeys, elementStorey: Object.fromEntries(els.map(e => [e.g, e.s])), elementClass: Object.fromEntries(els.map(e => [e.g, e.c])), elements: els.length + 1, withGeometry: els.length });
  const indexes = {
    k1: idx('ARK', [{ globalId: 's1', name: 'Level_02' }, { globalId: 's0', name: 'Level_01' }], [{ g: 'a1', s: 's1', c: 'IfcWall' }, { g: 'a2', s: 's1', c: 'IfcWall' }, { g: 'a3', s: 's0', c: 'IfcWall' }]),
    k2: idx('ELE', [{ globalId: 'e2', name: '02_Kerros' }], [{ g: 'b1', s: 'e2', c: 'IfcCableCarrierSegment' }, { g: 'b2', s: 'e2', c: 'IfcCableCarrierSegment' }]),
  };
  const h = harness({ models: [{ key: 'k1', code: 'ARK', versionId: 'v1', versionNumber: 1 }, { key: 'k2', code: 'ELE', versionId: 'v2', versionNumber: 3 }], indexes });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const c = h.ctx('riverside-vtt');
    const all = await h.tools.run('query_model', {}, c);
    assert.ok(all.ok, JSON.stringify(all.error)); assert.equal(all.result.counts.elements, 5);
    const walls = await h.tools.run('query_model', { ifc_class: 'wall', storey: 'Level 2' }, c);
    assert.equal(walls.result.counts.elements, 2); assert.match(walls.result.filter.storeyBasis, /Level_02.*not a document alias/);
    assert.deepEqual(walls.result.storeyNotResolvedIn.map(m => m.model), ['ELE'], 'ELE has no storey confirmed as Level 2: reported, not counted');
    const trays = await h.tools.run('query_model', { ifc_class: 'IfcCableCarrierSegment', storey: 'Level 2' }, c);
    assert.equal(trays.result.counts.elements, 0, '02_Kerros is NOT assumed to be Level 2');
    const kerros = await h.tools.run('query_model', { ifc_class: 'IfcCableCarrierSegment', storey: '02_Kerros' }, c);
    assert.equal(kerros.result.counts.elements, 2);
    const nope = await h.tools.run('query_model', { storey: 'Mezzanine' }, c);
    assert.equal(nope.result.resolved, false);
    const byStorey = await h.tools.run('query_model', { model: 'ARK', group_by: 'storey' }, c);
    assert.deepEqual(byStorey.result.groups.map(g => [g.key, g.count]), [['Level_02', 2], ['Level_01', 1]]);
    assert.equal((await h.tools.run('query_model', { model: 'XYZ' }, c)).error.code, 'NOT_FOUND');
    const ver = await h.tools.run('get_versions', { scope: 'models' }, c);
    assert.deepEqual(ver.result.models.map(m => [m.code, m.convertedVersion]), [['ARK', 1], ['ELE', 3]]);
  } finally { h.cleanup(); }
});

test('orchestration: lookup budget per round and per question, partial answer (direct lookups) when the model does not finish, investigation summary, paged lookups remembered for "show more"', async () => {
  // a model that keeps calling tools and never answers → NO_ANSWER → the route answers by direct lookup, marked partial
  let k = 0;
  const greedy = { name: 'greedy', model: 'greedy', async complete() { return { content: Array.from({ length: 8 }, () => ({ type: 'tool_use', id: `t${++k}`, name: 'get_readiness', input: { status: 'ALL' } })), stop_reason: 'tool_use', usage: {} }; } };
  const h = harness({ provider: greedy });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('PUT', '/intel/settings', { body: { assessmentDate: '2026-12-12' } });
    const t = await h.ask('What is blocking construction next week?');
    assert.equal(t.status, 200);
    assert.equal(t.json.answer.mode, 'direct'); assert.equal(t.json.answer.partial, true, 'a budget overrun still gets an answer, labelled partial');
    assert.ok(t.json.answer.investigation.tools.includes('get_readiness'));
  } finally { h.cleanup(); }
  // budgets inside the orchestrator: at most maxParallel per round, maxToolCalls per question
  const calls = [];
  const tools = { definitions: () => [], names: () => ['x'], run: async (name, input) => { calls.push(name); return { ok: true, result: {}, evidence: [{ source: 's' }], entities: [], actions: [] }; } };
  let round = 0;
  const model = { name: 'm', model: 'm', async complete() {
    round += 1;
    if (round < 4) return { content: Array.from({ length: 8 }, (_, i) => ({ type: 'tool_use', id: `u${round}-${i}`, name: 'x', input: {} })), stop_reason: 'tool_use', usage: {} };
    return { content: [{ type: 'tool_use', id: 'resp', name: 'respond', input: { presentation: 'short', headline: 'h', summary: 's', refs: ['R1'], focus_entities: [] } }], stop_reason: 'tool_use', usage: {} };
  } };
  const o = createOrchestrator({ provider: model, tools, limits: { maxToolCalls: 10, maxParallel: 4 } });
  const r = await o.run({ question: 'q', conversation: newConversation('p'), context: { project: { name: 'P' }, role: { label: 'PM' }, persona: { roles: [], mapping: 'unmapped' }, rights: false, screen: null, assessment: { date: 'd' }, acc: 'x' }, toolCtx: {} });
  assert.equal(calls.length, 10, '4 + 4 + 2: per-round and per-question budgets');
  assert.equal(r.answer.investigation.lookups, 10); assert.deepEqual(r.answer.investigation.tools, ['x']);
  // paging: the last paged lookup is kept in the state and named in the state block
  const c = newConversation('p');
  applyTurn(c, { question: 'q', answer: { headline: 'h', summary: 's', presentation: 'table', lastPaged: { tool: 'get_governance', input: { topic: 'roles' }, page: 1, pages: 3, total: 43 } } });
  assert.match(stateBlock(c, true), /Last paged lookup: get_governance .* page 1 of 3 \(43 in total\)/);
});

test('direct lookup routes the new domains; write requests are refused without catching ordinary questions; "show more" continues a paged list', async () => {
  const cases = { 'Approve rule RL-001': 'unsupported', 'Can you close CL-042?': 'unsupported', 'Run the validation again': 'unsupported', 'Please send it': 'unsupported',
    'What changed in the latest document version?': 'versions', 'Who needs to approve the rule?': 'governance', 'Who is responsible for CL-042?': 'responsible', 'Which requirements have no rule yet?': 'requirements', 'Which elements fail RL-002?': 'validation',
    'What is the total electrical input power of the equipment?': 'equipment', 'Which documents mention the intended use?': 'documents', 'Which deliverables are late?': 'delivery',
    'What does CL-042 depend on?': 'dependencies', 'How many walls are on Level 1?': 'model', 'Are any results stale?': 'versions', 'What are the escalation procedures?': 'governance',
    'How much of this project data is simulated?': 'quality', 'show more': 'more', 'What is blocking construction next week?': 'readiness', 'Can we start Level 2 electrical installation on 16 December?': 'readiness',
    'Tell me about the HVAC specification': 'document', 'Draft a coordination review request for it': 'draft' };
  for (const [q, want] of Object.entries(cases)) assert.equal(intentOf(q), want, q);
  const h = harness({ provider: null });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('PUT', '/intel/settings', { body: { assessmentDate: '2026-12-12' } });
    const a = await h.ask('Which project roles are there?', { role: 'information-manager' });
    assert.equal(a.json.answer.mode, 'direct'); assert.equal(a.json.answer.paging.page, 1);
    assert.ok(a.json.answer.paging.pages > 1);
    const b = await h.ask('show more', { role: 'information-manager', conversationId: a.json.conversationId });
    assert.equal(b.json.answer.paging.page, 2, 'the same lookup, next page');
    assert.notDeepEqual(b.json.answer.table.rows[0], a.json.answer.table.rows[0]);
    const unknown = await h.ask('Tell me a joke about elephants');
    assert.ok(!/ACT-\d|Riverside/.test(JSON.stringify(unknown.json.answer)), 'the help text names no project record');
    await h.call('POST', '/intel/fixtures/northgate/load', { project: 'northgate-test' });
    const ng = await h.ask('What equipment is on this project?', { project: 'northgate-test' });
    assert.equal(ng.status, 200);
    assert.ok(!/AHU|Riverside|ACT-1/.test(JSON.stringify(ng.json?.answer ?? {})), 'another project: nothing from this one');
  } finally { h.cleanup(); }
});
