/**
 * Ask the Twin Phase 5.3: visual components, result sets and visual actions. Deterministic: tools run against the
 * fixtures in a temporary store, with small synthetic model indexes / element metadata for the model cases. The viewer's
 * own execution (highlight, isolate, fly-to, restore, stale protection) is asserted in the live browser test
 * (e2e/askVisual.live.spec.ts), not here.
 */
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createIntelligence } from '../server/intelligence.mjs';
import { createAskTools } from '../server/ask/tools.mjs';
import { createOrchestrator } from '../server/ask/orchestrator.mjs';
import { COMPONENT_TYPES, getResultSet, isVisualCommand, validateComponent } from '../server/ask/visuals.mjs';
import { resolveProperty } from '../server/ask/visualTools.mjs';
import { intentOf } from '../server/ask/fallback.mjs';
import { newConversation, applyTurn, stateBlock } from '../server/ask/state.mjs';

// two models: ARK names its floor Level_02, ELE names the same floor 02_Kerros at the same IFC elevation; a third (STR) has no such floor
const idx = (code, discipline, storeys, els) => ({ code, discipline, storeys, elementStorey: Object.fromEntries(els.filter(e => e.geo !== false).map(e => [e.g, e.s])), elementClass: Object.fromEntries(els.filter(e => e.geo !== false).map(e => [e.g, e.c])), elements: els.length, withGeometry: els.filter(e => e.geo !== false).length });
const G = n => `${n}`.padEnd(22, 'x');
const ELE_ELS = [
  { g: G('e1'), s: 'e2', c: 'IfcElectricDistributionBoard', p: { FI_Tekninen: { Nimellisvirta: 63 } }, name: 'RK1' },
  { g: G('e2'), s: 'e2', c: 'IfcElectricDistributionBoard', p: { FI_Tekninen: { Nimellisvirta: 0 } }, name: 'RK2' },
  { g: G('e3'), s: 'e2', c: 'IfcElectricDistributionBoard', p: { FI_Tekninen: {} }, name: 'RK3' },
  { g: G('e4'), s: 'e3', c: 'IfcElectricDistributionBoard', p: { FI_Tekninen: { Nimellisvirta: 25 } }, name: 'RK4' },
  { g: G('e5'), s: 'e2', c: 'IfcElementAssembly', p: {}, name: 'ASM', geo: false },
];
const INDEXES = {
  kA: idx('ARK', 'Architecture', [{ globalId: 'a2', name: 'Level_02', elevation: 59.7 }, { globalId: 'a3', name: 'Level_03', elevation: 63.65 }], [{ g: G('a1'), s: 'a2', c: 'IfcWall' }]),
  kE: idx('ELE', 'Electrical', [{ globalId: 'e2', name: '02_Kerros', elevation: 59.7 }, { globalId: 'e3', name: '03_Kerros', elevation: 63.65 }], ELE_ELS),
  kS: idx('STR', 'Structural', [{ globalId: 's0', name: 'Unknown', elevation: 0 }], [{ g: G('s1'), s: 's0', c: 'IfcColumn' }]),
};
const ELEMENTS = { kE: ELE_ELS.map(e => ({ globalId: e.g, ifcClass: e.c, name: e.name, properties: e.p, ...(e.geo === false ? {} : { bbox: { min: [0, 0, 0], max: [1, 1, 1] } }) })), kA: [{ globalId: G('a1'), ifcClass: 'IfcWall', name: 'W', properties: {}, bbox: { min: [0, 0, 0], max: [1, 1, 1] } }], kS: [{ globalId: G('s1'), ifcClass: 'IfcColumn', name: 'C', properties: {}, bbox: { min: [0, 0, 0], max: [1, 1, 1] } }] };
const MODELS = [{ key: 'kA', code: 'ARK', versionId: 'vA', versionNumber: 1, discipline: 'Architecture' }, { key: 'kE', code: 'ELE', versionId: 'vE', versionNumber: 2, discipline: 'Electrical' }, { key: 'kS', code: 'STR', versionId: 'vS', versionNumber: 1, discipline: 'Structural' }];

function harness({ provider = null, models = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-ask53-'));
  const intel = createIntelligence({ dataDir: dir, getInventory: () => ({ items: [] }), getReadyModels: () => (models ? MODELS : []), readModelIndex: (p, key) => (models ? INDEXES[key] : null), requireAps: () => {}, actor: () => 'tester',
    getAccProject: () => ({ projectId: 'b.proj', projectName: 'Project Intelligence POC' }), env: {}, askProvider: provider, logger: { info() {}, warn() {}, error() {} },
    modelStore: { list: () => (models ? MODELS : []), elements: (p, key) => ELEMENTS[key] ?? [], metadata: () => null, metadataState: () => [], startMetadata: () => {}, cancelMetadata: () => false } });
  const call = async (method, path, { body, project = 'riverside-vtt', session = '55555555-5555-4555-8555-555555555555', headers = {} } = {}) => {
    const url = new URL(`http://x/api/project-intelligence${path}`);
    let status = 200, payload = '';
    const res = { writeHead(code) { status = code; }, write(t) { payload += t; }, end(t) { if (t) payload += t; this.writableEnded = true; }, writableEnded: false };
    const req = { method, headers: { 'x-pi-project': project, 'x-pi-ask-session': session, ...headers }, socket: { remoteAddress: headers.remote ?? '127.0.0.1' }, url: url.pathname + url.search, on() {}, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    try { await intel.handle(req, res, url.pathname.replace('/api/project-intelligence', ''), url, method); } catch (error) { return { status: error.status, error, json: null }; }
    return { status, json: payload ? JSON.parse(payload) : null };
  };
  const ask = (question, opts = {}) => call('POST', '/intel/ask', { ...opts, body: { question, conversationId: opts.conversationId, context: { role: opts.role ?? 'bim-coordinator', screen: { section: 'workspace' }, assessment: { mode: 'scenario', asOf: '2026-12-12', period: '6w' } } } });
  const tools = createAskTools(intel.askFacade);
  const ctx = (project = 'riverside-vtt', { rights = true, question = '', conversation = newConversation(project) } = {}) => ({ project: intel.root.project(project), req: { headers: {}, socket: { remoteAddress: '127.0.0.1' } }, url: new URL('http://x/?role=project-manager&mode=scenario&asOf=2026-12-12&period=6w'), role: 'project-manager', rights, trail: [], sets: [], conversation, question });
  return { intel, call, ask, tools, ctx, cleanup: () => { intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('component schemas: every type validates; unknown types, bad data and oversized lists are refused', () => {
  assert.ok(COMPONENT_TYPES.includes('dependency_graph') && COMPONENT_TYPES.includes('property_comparison'));
  assert.deepEqual(validateComponent({ type: 'metric_group', title: 'x', metrics: [{ label: 'Elements', value: 3 }] }), []);
  assert.ok(validateComponent({ type: 'html', title: 'x', html: '<script>' }).length, 'arbitrary markup is not a component');
  assert.ok(validateComponent({ type: 'bar_chart', title: 'x', bars: [{ label: 'a', value: 'NaN' }], unit: null }).length);
  assert.ok(validateComponent({ type: 'dependency_graph', title: 'g', nodes: [{ id: 'A' }], edges: [{ from: 'A', to: 'B', validation: 'x' }] }).length, 'an edge to an unknown node is refused');
  assert.ok(validateComponent({ type: 'timeline', title: 't', items: [{ label: 'x', dates: [{ date: '15/12/2026', kind: 'planned' }] }] }).length, 'dates must be ISO');
  assert.ok(validateComponent({ type: 'table', title: 't', columns: [{ key: 'a', label: 'A' }], rows: Array.from({ length: 201 }, () => ({ a: 1 })), total: 201 }).length, 'tables are bounded');
});

test('readiness visuals reconcile with the engine: distribution = summary, per-status ids, discipline chart sums, baseline unchanged', async () => {
  const h = harness({ models: false });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('PUT', '/intel/settings', { body: { assessmentDate: '2026-12-12' } });
    const r = await h.tools.run('get_readiness', { status: 'ALL', limit: 30 }, h.ctx());
    const dist = r.components.find(c => c.type === 'readiness_distribution');
    assert.equal(dist.total, 25);
    for (const seg of dist.segments) { assert.equal(seg.count, r.result.summary[seg.status] ?? 0, seg.status); assert.equal(seg.ids.length, seg.count, `${seg.status} ids`); }
    assert.equal(dist.segments.reduce((n, s) => n + s.count, 0), 25);
    assert.deepEqual(Object.fromEntries(dist.segments.map(s => [s.status, s.count])), { BLOCKED: 4, AT_RISK: 6, INSUFFICIENT_EVIDENCE: 2, PASSES: 13 }, 'Riverside · VTT baseline');
    const g = await h.tools.run('get_readiness', { status: 'ALL', group_by: 'discipline', limit: 30 }, h.ctx());
    const chart = g.components.find(c => c.type === 'bar_chart');
    assert.equal(chart.bars.reduce((n, b) => n + b.stack.reduce((m, x) => m + x.value, 0), 0), 25, 'every activity once');
    const elec = chart.bars.find(b => b.label === 'Electrical');
    assert.equal(Object.values(elec.ids).flat().length, elec.stack.reduce((m, x) => m + x.value, 0), 'a bar\'s ids are exactly its activities');
    const table = r.components.find(c => c.type === 'table');
    assert.ok(table.rows.every(x => x._record.kind === 'activity'));
    assert.ok(!JSON.stringify(r.components).match(/complet(e|ion) %|progress %/i), 'no construction-completion percentage');
  } finally { h.cleanup(); }
});

test('result sets: a floor resolved by name or equal IFC elevation (never an alias), property missing vs stated zero, geometry-only, first N; stored in the conversation', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const conv = newConversation('riverside-vtt');
    const c1 = h.ctx('riverside-vtt', { question: 'Show me all electrical distribution boards.', conversation: conv });
    const q = await h.tools.run('query_model', { ifc_class: 'IfcElectricDistributionBoard' }, c1);
    assert.equal(q.result.counts.elements, 4);
    assert.equal(c1.sets.length, 1); assert.equal(c1.sets[0].kind, 'elements');
    const show = q.actions.find(a => a.type === 'show_elements');
    assert.equal(show.auto, true, 'an explicit "show me" runs automatically');
    assert.deepEqual(show.versions, { ELE: 'vE' }, 'the model version the answer used');
    assert.equal(show.project, 'riverside-vtt');
    applyTurn(conv, { question: 'q', answer: { headline: 'h', summary: 's', presentation: 'table', visualSets: c1.sets } });
    assert.match(stateBlock(conv, true), /RS-1 = elements/);
    // "which of these are on Level 2" → ELE 02_Kerros via the same elevation as ARK Level_02
    const c2 = h.ctx('riverside-vtt', { question: 'Which of these are on Level 2?', conversation: conv });
    const r2 = await h.tools.run('refine_result_set', { storey: 'Level 2' }, c2);
    assert.equal(r2.result.before, 4); assert.equal(r2.result.after, 3);
    assert.match(r2.result.applied[0], /same IFC elevation.*not a validated alias/);
    assert.equal(r2.actions[0].auto, false, 'an informational question offers the action, it does not run it');
    applyTurn(conv, { question: 'q', answer: { headline: 'h', summary: 's', presentation: 'status', visualSets: c2.sets } });
    // "which have missing nominal current": 1 missing, 1 stated as 0 (not treated as missing), 1 stated
    const c3 = h.ctx('riverside-vtt', { question: 'Which have missing nominal current?', conversation: conv });
    const r3 = await h.tools.run('refine_result_set', { property: { name: 'nominal current', condition: 'missing' } }, c3);
    assert.deepEqual(r3.result.property.counts, { missing: 1, zero: 1, stated: 1 });
    assert.equal(r3.result.after, 1); assert.match(r3.result.property.basis, /Nimellisvirta/);
    const r3z = await h.tools.run('refine_result_set', { result_set_id: c2.sets[0].id, property: { name: 'nominal current', condition: 'zero' } }, c3);
    assert.equal(r3z.result.after, 1);
    const none = await h.tools.run('refine_result_set', { property: { name: 'colour temperature', condition: 'missing' } }, c3);
    assert.equal(none.error.code, 'NOT_FOUND', 'an unknown property is reported, not guessed');
    const first = await h.tools.run('refine_result_set', { result_set_id: c1.sets[0].id, first: 2 }, c3);
    assert.equal(first.result.after, 2);
    // a storey that resolves in no model
    const bad = await h.tools.run('refine_result_set', { result_set_id: c1.sets[0].id, storey: 'Mezzanine' }, c3);
    assert.equal(bad.result.after, 0); assert.ok(bad.result.notResolved.some(m => m.model === 'ELE'));
  } finally { h.cleanup(); }
});

test('missing geometry and missing mappings are reported, never approximated', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('PUT', '/intel/settings', { body: { assessmentDate: '2026-12-12' } });
    const conv = newConversation('riverside-vtt');
    const c = h.ctx('riverside-vtt', { question: 'Show me the element assemblies.', conversation: conv });
    const q = await h.tools.run('query_model', { ifc_class: 'IfcElementAssembly' }, c);
    assert.equal(q.result.counts.elements, 1, 'a class without geometry is counted from the metadata');
    assert.equal(q.result.counts.withGeometry, 0);
    assert.ok(!q.actions.some(a => a.type === 'show_elements'), 'nothing to highlight');
    applyTurn(conv, { question: 'q', answer: { headline: 'h', summary: 's', presentation: 'table', visualSets: c.sets } });
    const f = await h.tools.run('model_view', { command: 'focus', index: 1 }, h.ctx('riverside-vtt', { question: 'Zoom in on the first one.', conversation: conv }));
    assert.ok(!f.actions.some(a => a.type === 'show_elements'));
    assert.match(f.components[0].note, /no renderable geometry/);
    const inv = await h.tools.run('investigate_activity', { activity_id: 'ACT-105' }, h.ctx());
    const sel = inv.components.find(x => x.type === 'model_selection');
    assert.equal(sel.total, 0); assert.match(sel.note, /no confirmed link to model elements/);
    assert.ok(!inv.actions.some(a => a.type === 'show_elements' && /ACT-105/.test(a.label)), 'no approximate elements for an unmapped activity');
  } finally { h.cleanup(); }
});

test('permissions and project isolation: result sets are scoped to the project and to the rights they were made with', async () => {
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const conv = newConversation('riverside-vtt');
    const c = h.ctx('riverside-vtt', { conversation: conv });
    await h.tools.run('query_model', { ifc_class: 'IfcElectricDistributionBoard' }, c);
    applyTurn(conv, { question: 'q', answer: { headline: 'h', summary: 's', presentation: 'table', visualSets: c.sets } });
    const id = conv.visualSets[0].id;
    assert.equal(getResultSet(h.ctx('riverside-vtt', { conversation: conv, rights: false }), id).error.code, 'FORBIDDEN', 'made with rights, not usable without');
    await h.call('POST', '/intel/fixtures/northgate/load', { project: 'northgate-test' });
    const other = getResultSet({ ...h.ctx('northgate-test', { conversation: conv }), project: h.intel.root.project('northgate-test') }, id);
    assert.equal(other.error.code, 'NOT_FOUND', 'another project never uses this result');
    const v = await h.tools.run('model_view', { command: 'isolate' }, h.ctx('northgate-test'));
    assert.equal(v.error.code, 'NOT_FOUND', 'a new project\'s conversation has no element selection to reuse');
  } finally { h.cleanup(); }
});

test('visual actions: explicit commands only, validated layers, legend labels (an unreviewed intersection is never "confirmed clash"); the model cannot invent component data', async () => {
  for (const [q, want] of [['Show me all distribution boards', true], ['Locate the cable trays on Level 2', true], ['Isolate these elements', true], ['Restore the complete model', true], ['How many distribution boards are on Level 2?', false], ['Why is ACT-105 blocked?', false], ['What is missing?', false]]) assert.equal(isVisualCommand(q), want, q);
  const h = harness({ models: false });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const r = await h.tools.run('get_coordination_findings', { finding_ids: ['CL-042'] }, h.ctx('riverside-vtt', { question: 'Show me CL-042.' }));
    assert.ok(r.components.length);
    assert.ok(!/confirmed clash/i.test(JSON.stringify(r.components).replace(/not confirmed clashes?/gi, '')), 'no "confirmed clash" wording');
    assert.ok(!r.actions.some(a => a.type === 'highlight'), 'the Phase 5.1 highlight is replaced by the validated show action');
    // the orchestrator: unknown component ids are ignored; an explicit command's action runs even if the model did not pick it
    const tools = { definitions: () => [], names: () => ['t'], run: async () => ({ ok: true, result: {}, evidence: [{ source: 's' }], entities: [], actions: [{ type: 'show_elements', label: 'Show', project: 'p', layers: [{ key: 'match', label: 'x', color: '#00b8d9', byCode: { ELE: ['a'] } }], auto: true }], components: [{ type: 'metric_group', title: 'n', metrics: [{ label: 'Elements', value: 4 }], primary: true }] }) };
    let round = 0;
    const model = { name: 'm', model: 'm', async complete() { round += 1; return round === 1 ? { content: [{ type: 'tool_use', id: 'u1', name: 't', input: {} }], stop_reason: 'tool_use', usage: {} } : { content: [{ type: 'tool_use', id: 'r', name: 'respond', input: { presentation: 'short', headline: 'h', summary: 's', refs: ['R1'], focus_entities: [], component_ids: ['V9', 'V1'], action_ids: [] } }], stop_reason: 'tool_use', usage: {} }; } };
    const o = createOrchestrator({ provider: model, tools });
    const a = (await o.run({ question: 'Show me all distribution boards', conversation: newConversation('p'), context: { project: { name: 'P' }, role: { label: 'PM' }, persona: { roles: [], mapping: 'unmapped' }, rights: true, screen: null, assessment: { date: 'd' }, acc: 'x' }, toolCtx: {} })).answer;
    assert.deepEqual(a.components.map(c => c.id), ['V1'], 'only components the lookups produced');
    assert.equal(a.components[0].metrics[0].value, 4, 'data from the tool, never from the model');
    assert.equal(a.actions[0].type, 'show_elements'); assert.equal(a.actions[0].auto, true);
  } finally { h.cleanup(); }
});

test('dependency graph: direction, validation state, an inferred engineering basis stays unconfirmed (DI chain), bounded and cycle-safe', async () => {
  const h = harness({ models: false });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const r = await h.tools.run('trace_dependencies', { record_id: 'DI-002', depth: 3 }, h.ctx());
    const g = r.components.find(c => c.type === 'dependency_graph');
    assert.ok(g && g.nodes.some(n => n.id === 'DI-002' && n.role === 'start'));
    const di = g.edges.find(e => e.from === 'DI-002' && e.to === 'DI-001');
    assert.ok(di, 'DI-002 depends on DI-001 (direction kept)');
    assert.equal(di.unconfirmed, true, 'an inferred engineering dependency is unconfirmed, whatever relation matches it');
    assert.match(di.validation, /inferred/);
    for (const e of g.edges) assert.ok(g.nodes.some(n => n.id === e.from) && g.nodes.some(n => n.id === e.to));
    assert.ok(g.nodes.length <= 40 && g.edges.length <= 60);
    assert.ok(g.edges.some(e => e.type === 'mandatory prerequisite') && g.edges.some(e => e.type !== 'mandatory prerequisite'), 'documented relationships are not all mandatory prerequisites');
    const deep = await h.tools.run('trace_dependencies', { record_id: 'ACT-105', depth: 6 }, h.ctx());
    assert.ok(deep.ok, 'a deep traversal terminates (cycle-safe)');
  } finally { h.cleanup(); }
});

test('timeline: planned, required, forecast and actual dates exactly as recorded; "forecast after site need" only when it is', async () => {
  const h = harness({ models: false });
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    await h.call('PUT', '/intel/settings', { body: { assessmentDate: '2026-12-12' } });
    const r = await h.tools.run('get_information_delivery', { page_size: 50 }, h.ctx());
    const tl = r.components.find(c => c.type === 'timeline');
    assert.equal(tl.assessmentDate, '2026-12-12');
    for (const it of tl.items) {
      const d = r.result.deliverables.find(x => it.record.id === x.id);
      const planned = it.dates.find(x => x.kind === 'planned'), required = it.dates.find(x => x.kind === 'required'), forecast = it.dates.find(x => x.kind === 'forecast');
      assert.equal(planned?.date ?? null, d.dueDate ?? null); assert.equal(required?.date ?? null, d.siteNeedDate ?? null); assert.equal(forecast?.date ?? null, d.promisedDate ?? null);
      assert.equal(Boolean(it.flag), Boolean(d.promisedDate && d.siteNeedDate && d.promisedDate > d.siteNeedDate));
    }
  } finally { h.cleanup(); }
});

test('direct lookup visual conversation: show → filter by floor → show only those → isolate → focus → restore, without repeating names; property vocabulary', async () => {
  assert.equal(resolveProperty('nominal current', [{ properties: { FI_Tekninen: { Nimellisvirta: 1 } } }]).matches[0].name, 'Nimellisvirta');
  for (const [q, want] of [['Which of these are on Level 2?', 'refine'], ['Show only those.', 'view'], ['Isolate these elements.', 'view'], ['Zoom in on the first one.', 'view'], ['Restore the complete model.', 'view'], ['Clear the highlighting', 'view'], ['Which have missing nominal current?', 'refine'], ['Show me all electrical distribution boards.', 'model']]) assert.equal(intentOf(q), want, q);
  const h = harness();
  try {
    await h.call('POST', '/intel/fixtures/vtt/load');
    const t1 = await h.ask('Show me all electrical distribution boards.');
    const cid = t1.json.conversationId;
    assert.equal(t1.json.answer.mode, 'direct');
    assert.ok(t1.json.answer.actions.some(a => a.type === 'show_elements' && a.auto));
    const t2 = await h.ask('Which of these are on Level 2?', { conversationId: cid });
    assert.match(t2.json.answer.headline, /^3 of 4/);
    const t3 = await h.ask('Show only those.', { conversationId: cid });
    const a3 = t3.json.answer.actions.find(a => a.auto);
    assert.equal(Object.values(a3.layers[0].byCode).flat().length, 3);
    const t4 = await h.ask('Isolate these elements.', { conversationId: cid });
    assert.equal(t4.json.answer.actions.find(a => a.auto).isolate, true);
    const t5 = await h.ask('Zoom in on the first one.', { conversationId: cid });
    const a5 = t5.json.answer.actions.find(a => a.auto);
    assert.equal(a5.focus, 'fly'); assert.equal(a5.isolate, 'keep'); assert.equal(Object.values(a5.focusIds).flat().length, 1);
    const t6 = await h.ask('Restore the complete model.', { conversationId: cid });
    assert.equal(t6.json.answer.actions[0].command, 'restore');
    // persisted: the conversation read back has the result sets
    const conv = await h.call('GET', '/intel/ask/conversation');
    assert.ok(conv.json.conversation.turns.length === 6);
  } finally { h.cleanup(); }
});
