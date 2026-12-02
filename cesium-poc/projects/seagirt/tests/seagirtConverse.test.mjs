// Seagirt Ask the Twin conversations: the shared tool specs, the server round (validation, limits, budget,
// logging), the page's loop (tool rounds, parallel calls, finals, failures, stop, history) and the twin tools.
// A fake Claude throughout: no network, no key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { apiTools, FINAL_TOOLS, TOOL_NAMES, validateArgs, specOf } from '../src/ifcSpatial/converse/toolSpecs.js';
import { cleanRequest, createConverseApi, LIMITS } from '../server/ifcSpatial/converse.mjs';
import { PROMPT_VERSION, SYSTEM_PROMPT } from '../server/ifcSpatial/conversePrompt.mjs';
import { createConversation } from '../src/ifcSpatial/converse/orchestrator.js';
import { createTwinTools } from '../src/ifcSpatial/converse/twinTools.js';
import { createNetwork } from '../src/seagirt/electricalGraph.js';
import { comparisonDigest, documentDigest, draftDigest, fleetDigest, reportDigest } from '../src/ifcSpatial/converse/digests.js';

// ---- tool specs ----

test('tool specs: every tool has a schema, the finals are known, arguments are validated', () => {
  for (const t of apiTools()) { assert.ok(t.name && t.description && t.input_schema?.type === 'object', t.name); }
  assert.deepEqual([...FINAL_TOOLS].sort(), ['ask_clarification', 'give_answer', 'use_twin_feature']);
  const find = specOf('find_assets').input_schema;
  assert.deepEqual(validateArgs(find, { types: ['CRANE'], statuses: ['NO_POWER'], scope: 'terminal', limit: 10 }), []);
  assert.match(validateArgs(find, { scope: 'everywhere' }).join(), /scope must be one of/);
  assert.match(validateArgs(find, { limit: 500 }).join(), /above 60/);
  assert.match(validateArgs(find, { sql: 'drop table' }).join(), /sql is not allowed/);
  assert.match(validateArgs(specOf('get_asset').input_schema, {}).join(), /assetId is required/);
  assert.match(validateArgs(specOf('show_on_map').input_schema, { action: 'delete' }).join(), /action must be one of/);
  // No tool sends email, runs code or reaches the network.
  for (const name of TOOL_NAMES) assert.doesNotMatch(name, /send|exec|sql|http|shell|file/);
  assert.match(SYSTEM_PROMPT, /never|Never/);
  assert.match(PROMPT_VERSION, /^seagirt-converse-\d+$/);
});

// ---- the server round ----

const user = text => ({ role: 'user', content: text });
const call = (id, name, input = {}) => ({ type: 'tool_use', id, name, input });
const result = (id, content = '{}') => ({ type: 'tool_result', tool_use_id: id, content });

test('server: the request is cleaned; roles, tool names and tool-result pairing are checked', () => {
  const ok = cleanRequest({ conversationId: 'c1', turnId: 't1', messages: [user('hi'), { role: 'assistant', content: [call('u1', 'find_assets', { types: ['CRANE'] })] }, { role: 'user', content: [result('u1')] }] });
  assert.equal(ok.messages.length, 3);
  assert.equal(ok.messages[0].content[0].type, 'text');
  const bad = body => assert.throws(() => cleanRequest(body), /./);
  bad({ conversationId: 'c1', turnId: 't1', messages: [] });
  bad({ conversationId: 'c 1', turnId: 't1', messages: [user('x')] });
  bad({ conversationId: 'c1', turnId: 't1', messages: [{ role: 'assistant', content: 'x' }] });
  bad({ conversationId: 'c1', turnId: 't1', messages: [user('x'), { role: 'assistant', content: [call('u1', 'run_shell', {})] }, { role: 'user', content: [result('u1')] }] });
  bad({ conversationId: 'c1', turnId: 't1', messages: [user('x'), { role: 'assistant', content: [call('u1', 'find_assets', {})] }, { role: 'user', content: [result('zz')] }] });
  bad({ conversationId: 'c1', turnId: 't1', messages: [user('x'), { role: 'assistant', content: [call('u1', 'find_assets', {}), call('u2', 'get_overview', {})] }, { role: 'user', content: [result('u1')] }] });
  bad({ conversationId: 'c1', turnId: 't1', messages: [user('x'), { role: 'assistant', content: [{ type: 'text', text: 'ok' }] }] });
  bad({ conversationId: 'c1', turnId: 't1', messages: [{ role: 'user', content: [{ type: 'image', source: {} }] }] });
  bad({ conversationId: 'c1', turnId: 't1', messages: [user('x'.repeat(LIMITS.text + 1))] });
});

function fakeProvider(script) {
  const calls = [];
  return { model: 'fake-sonnet', name: 'fake', calls,
    async complete(req) { calls.push(req); const next = script.shift(); if (next instanceof Error) throw next; return next ?? { content: [{ type: 'text', text: 'done' }], stop_reason: 'end_turn', usage: {} }; } };
}
async function post(api, body, { cookie = 'session=a' } = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify(body))]);
  Object.assign(req, { method: 'POST', url: '/api/ifc-spatial/converse', headers: { cookie } });
  const out = {};
  await api.handle(req, { writeHead(s) { out.status = s; }, end(t) { out.body = JSON.parse(t); } });
  return out;
}
const quiet = () => { const lines = []; return { lines, logger: { log: l => lines.push(l), warn: l => lines.push(l), error: l => lines.push(l) } }; };

test('server: off answers 503; on, one round goes to Claude with the server\'s prompt and tools and comes back filtered', async () => {
  const off = createConverseApi({ env: {}, provider: null, logger: quiet().logger });
  assert.equal((await post(off, { conversationId: 'c', turnId: 't', messages: [user('q')] })).status, 503);
  const fake = fakeProvider([{ content: [{ type: 'thinking', thinking: 'secret' }, { type: 'text', text: 'Looking.' }, call('a1', 'find_assets', { types: ['CRANE'] }), call('a2', 'evil_tool', {})], stop_reason: 'tool_use', usage: { input_tokens: 900, output_tokens: 40 } }]);
  const { lines, logger } = quiet();
  const api = createConverseApi({ env: {}, provider: fake, logger, spend: { record() {}, blocked: () => null, status: () => null } });
  const r = await post(api, { conversationId: 'c1', turnId: 't1', messages: [user('Which machines are not working?')] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.content.map(b => b.type), ['text', 'tool_use']);
  assert.equal(r.body.content[1].name, 'find_assets');
  assert.equal(fake.calls[0].system, SYSTEM_PROMPT);
  assert.deepEqual(fake.calls[0].tools.map(t => t.name), apiTools().map(t => t.name));
  assert.deepEqual(fake.calls[0].toolChoice, { type: 'auto' });
  const log = JSON.parse(lines.find(l => l.includes('seagirt_converse')));
  assert.equal(log.prompt, PROMPT_VERSION);
  assert.deepEqual(log.tools, ['find_assets']);
  assert.doesNotMatch(lines.join('\n'), /machines|not working/);
});

test('server: rounds per turn are counted here; the last round must answer; then the turn is spent', async () => {
  const script = Array.from({ length: LIMITS.rounds }, (_, i) => ({ content: [call(`x${i}`, 'get_overview', {})], stop_reason: 'tool_use', usage: {} }));
  const fake = fakeProvider(script);
  const api = createConverseApi({ env: {}, provider: fake, logger: quiet().logger, spend: { record() {}, blocked: () => null } });
  let messages = [user('q')];
  for (let i = 0; i < LIMITS.rounds; i += 1) {
    const r = await post(api, { conversationId: 'c', turnId: 't', messages });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    messages = [...messages, { role: 'assistant', content: r.body.content }, { role: 'user', content: r.body.content.filter(b => b.type === 'tool_use').map(b => result(b.id)) }];
  }
  assert.deepEqual(fake.calls.at(-1).toolChoice, { type: 'tool', name: 'give_answer' });
  assert.deepEqual(fake.calls[0].toolChoice, { type: 'auto' });
  const spent = await post(api, { conversationId: 'c', turnId: 't', messages });
  assert.equal(spent.status, 429);
  assert.equal(spent.body.error.code, 'TURN_SPENT');
});

test('server: the daily budget and the per-session rate limit refuse; a model failure is a 502 without detail', async () => {
  const budget = createConverseApi({ env: {}, provider: fakeProvider([]), logger: quiet().logger, spend: { record() {}, blocked: () => 'Daily budget reached.' } });
  assert.equal((await post(budget, { conversationId: 'c', turnId: 't', messages: [user('q')] })).body.error.code, 'BUDGET');
  let n = 0;
  const limited = createConverseApi({ env: {}, provider: fakeProvider([]), logger: quiet().logger, spend: { record() {}, blocked: () => null }, limiter: { take: () => (n += 1) <= 1 } });
  assert.equal((await post(limited, { conversationId: 'c', turnId: 't1', messages: [user('q')] })).status, 200);
  assert.equal((await post(limited, { conversationId: 'c', turnId: 't2', messages: [user('q')] })).body.error.code, 'RATE');
  const failing = createConverseApi({ env: {}, provider: fakeProvider([new Error('upstream 500 with sk-ant-secret')]), logger: quiet().logger, spend: { record() {}, blocked: () => null } });
  const f = await post(failing, { conversationId: 'c', turnId: 't', messages: [user('q')] });
  assert.equal(f.status, 502);
  assert.doesNotMatch(JSON.stringify(f.body), /sk-ant/);
});

// ---- the page's loop ----

function scriptedPost(steps) {
  const sent = [];
  return { sent, post: async body => { sent.push(JSON.parse(JSON.stringify(body))); const s = steps.shift(); if (s instanceof Error) throw s; return s; } };
}
const reply = (...content) => ({ content, usage: { in: 100, cached: 50, out: 10 } });

test('loop: tools run (in parallel within a step), results go back, the final answer ends the turn', async () => {
  const p = scriptedPost([
    reply({ type: 'text', text: 'Checking.' }, call('a', 'find_assets', { statuses: ['NO_POWER'] }), call('b', 'get_overview', {})),
    reply(call('c', 'give_answer', { message: 'Two cranes have no power.', assetIds: ['STS-01', 'NOPE-9'] })),
  ]);
  let running = 0, maxRunning = 0;
  const tools = {
    run: async name => { running += 1; maxRunning = Math.max(maxRunning, running); await new Promise(r => setTimeout(r, 20)); running -= 1; return { ok: true, result: { tool: name } }; },
    checkFinal: (name, input) => ({ ok: true, value: { ...input, assetIds: input.assetIds.filter(id => id !== 'NOPE-9') } }),
  };
  const conv = createConversation({ post: p.post, tools, context: () => ({ selectedArea: null }) });
  const out = await conv.ask('Which machines are not working?');
  assert.equal(out.kind, 'answer');
  assert.deepEqual(out.value.assetIds, ['STS-01']);
  assert.equal(maxRunning, 2);
  assert.deepEqual(out.steps.map(s => s.tool), ['find_assets', 'get_overview']);
  assert.match(p.sent[0].messages[0].content[0].text, /^APP CONTEXT/);
  const second = p.sent[1].messages;
  assert.deepEqual(second.at(-1).content.map(b => b.tool_use_id), ['a', 'b']);
  assert.equal(out.usage.rounds, 2);
  // The next turn carries the earlier one as text only.
  const p2 = scriptedPost([reply(call('d', 'give_answer', { message: 'ok' }))]);
  const conv2 = createConversation({ post: async b => (p.sent.push(b), p2.post(b)), tools, context: () => ({}) });
  void conv2;
  assert.deepEqual(conv.history().map(m => m.role), ['user', 'assistant']);
  assert.equal(conv.history()[1].text, 'Two cranes have no power.');
});

test('loop: a malformed final is returned to Claude once; a failing tool is reported as an error result', async () => {
  const p = scriptedPost([
    reply(call('a', 'get_asset', { assetId: 'X' })),
    reply(call('b', 'give_answer', {})),
    reply(call('c', 'give_answer', { message: 'Fixed.' })),
  ]);
  const tools = {
    run: async () => ({ ok: false, error: { code: 'UNKNOWN_ASSET', message: 'X is not an asset.' } }),
    checkFinal: (name, input) => (input.message ? { ok: true, value: input } : { ok: false, problems: ['input.message is required'] }),
  };
  const out = await createConversation({ post: p.post, tools, context: () => ({}) }).ask('q');
  assert.equal(out.kind, 'answer');
  const toolResult = p.sent[1].messages.at(-1).content[0];
  assert.equal(toolResult.is_error, true);
  assert.match(toolResult.content, /UNKNOWN_ASSET/);
  assert.match(p.sent[2].messages.at(-1).content[0].content, /message is required/);
});

test('loop: plain text is an answer; a server error ends the turn as an error; a clarification and a feature hand-off are kept in history', async () => {
  const tools = { run: async () => ({ ok: true, result: {} }), checkFinal: (n, i) => ({ ok: true, value: i }) };
  assert.equal((await createConversation({ post: scriptedPost([reply({ type: 'text', text: 'Hello.' })]).post, tools, context: () => ({}) }).ask('hi')).value.message, 'Hello.');
  const err = await createConversation({ post: scriptedPost([Object.assign(new Error('Too many'), { code: 'RATE' })]).post, tools, context: () => ({}) }).ask('q');
  assert.equal(err.kind, 'error');
  assert.equal(err.code, 'RATE');
  const conv = createConversation({ post: scriptedPost([
    reply(call('a', 'ask_clarification', { question: 'Which transformer?', options: [{ label: 'TX-M1', assetId: 'TX-M1' }] })),
    reply(call('b', 'use_twin_feature', { feature: 'outage', question: 'What happens if TX-M1 goes offline?' })),
  ]).post, tools, context: () => ({}) });
  assert.equal((await conv.ask('What happens if the main transformer fails?')).kind, 'clarification');
  const f = await conv.ask('the first one');
  assert.equal(f.kind, 'feature');
  assert.equal(f.value.question, 'What happens if TX-M1 goes offline?');
  assert.deepEqual(conv.history().map(m => m.text), ['What happens if the main transformer fails?', 'Which transformer?', 'the first one', '(Handed to the twin\'s outage feature as: "What happens if TX-M1 goes offline?")']);
});

test('loop: stop drops the turn; the step limit ends it', async () => {
  let release;
  const conv = createConversation({ post: () => new Promise(r => { release = () => r(reply(call('a', 'give_answer', { message: 'late' }))); }), tools: { run: async () => ({ ok: true }), checkFinal: (n, i) => ({ ok: true, value: i }) }, context: () => ({}) });
  const pending = conv.ask('q');
  await new Promise(r => setTimeout(r, 5));
  conv.stop();
  release();
  assert.equal((await pending).kind, 'stopped');
  assert.equal(conv.history().length, 0);
  const endless = createConversation({ post: async () => reply(call(`k${Math.random().toString(36).slice(2, 8)}`, 'get_overview', {})), tools: { run: async () => ({ ok: true, result: {} }), checkFinal: () => ({ ok: false }) }, context: () => ({}), limits: { rounds: 3, parallel: 2, turnMs: 60_000, historyTurns: 4, resultChars: 1000 } });
  const out = await endless.ask('q');
  assert.equal(out.kind, 'error');
  assert.equal(out.usage.rounds, 3);
});

// ---- the twin tools over a small network ----

function smallTwin({ area = null, reports = undefined, typed = [] } = {}) {
  const assets = [
    { id: 'UTIL-A', name: 'Utility supply', assetType: 'UTILITY_SUPPLY', location: { longitude: -76.54, latitude: 39.25 } },
    { id: 'TX-M1', name: 'Main transformer TX-M1', assetType: 'TRANSFORMER', location: { longitude: -76.541, latitude: 39.251 }, voltageLevel: '13.8 kV' },
    { id: 'TX-M2', name: 'Main transformer TX-M2', assetType: 'TRANSFORMER', location: { longitude: -76.542, latitude: 39.251 } },
    { id: 'STS-05', name: 'Ship-to-shore crane 5', assetType: 'CRANE', location: { longitude: -76.543, latitude: 39.249 } },
    { id: 'STS-06', name: 'Ship-to-shore crane 6', assetType: 'CRANE', location: { longitude: -76.544, latitude: 39.249 } },
    { id: 'AP-05', name: 'Apron cable 5', assetType: 'FEEDER', location: { longitude: null, latitude: null } },
  ];
  const network = createNetwork({ assets, edges: [
    { id: 'e1', fromAssetId: 'UTIL-A', toAssetId: 'TX-M1' }, { id: 'e2', fromAssetId: 'TX-M1', toAssetId: 'AP-05' }, { id: 'e3', fromAssetId: 'AP-05', toAssetId: 'STS-05' },
  ] });
  const status = { 'UTIL-A': 'POWERED', 'TX-M1': 'POWERED', 'TX-M2': 'DEGRADED', 'STS-05': 'POWERED', 'STS-06': 'NO_POWER' };
  const map = [];
  const tools = createTwinTools({
    network,
    statusOf: id => (status[id] ? { id, status: status[id], source: 'REPORTED', monitored: true } : { id, status: 'UNKNOWN', monitored: false }),
    alerts: () => [{ id: 'STS-06', status: 'NO_POWER', source: 'REPORTED' }, { id: 'TX-M2', status: 'DEGRADED' }],
    zoneOf: a => (a.id.startsWith('STS') ? 'Berth Zone W' : 'Main substation'),
    area: () => area,
    supplyOf: id => (id === 'STS-05' ? { primary: { path: ['UTIL-A', 'TX-M1', 'AP-05', 'STS-05'], hops: [{}, {}, {}], inferred: 1 }, logical: [{ id: 'UTIL-A', kind: 'equipment' }, { id: 'TX-M1', kind: 'equipment' }, { id: 'STS-05', kind: 'equipment' }], verification: 'PARTIAL', alternatives: [] } : { primary: null, logical: [], alternatives: [] }),
    relationship: (a, b) => ({ classification: 'MODELED_DIRECTIONAL_PATH', physicalConnectivity: { connected: true, path: [a, b] }, directionalSupply: { onNormalRoute: true, directionStated: false, inferredConnections: 1 }, modeledPath: [a, b], missingEvidence: [] }),
    downstream: id => (id === 'TX-M1' ? ['AP-05', 'STS-05'] : []),
    collection: id => ({ C1: ['STS-05', 'STS-06', 'TX-M2'] }[id] ?? null),
    whatIf: ids => ({ lost: [...ids, 'AP-05', 'STS-05'], consumersLost: ['STS-05'], rerouted: [], uncertain: [], options: [{ switchId: 'TIE-1', restored: ['STS-05'], restoredKw: 800.4, overloads: [{ id: 'TX-M2' }], unmodelled: [] }] }),
    alternate: (failed, target) => ({ lost: ['STS-05'], rerouted: [], options: [{ switchId: 'TIE-1', restored: ['STS-05'], restoredKw: 800, overloads: [], unmodelled: ['STS-05'] }],
      target: target ? { id: target, state: 'dead', path: [], restoredBy: ['TIE-1'] } : null, viaCandidate: [] }),
    docs: { digest: async (id, focus) => ({ assetId: id, analysis: focus, openFindings: [{ item: 'Oil leak', sources: ['TX-M2_2026.pdf p.2'] }] }), fleetDigest: async () => ({ assetsRead: 3, withRecurringFindings: [] }) },
    versions: { compareDigest: async ({ statuses }) => ({ base: 6, target: 7, counts: { MOVED: 1 }, changes: [{ status: 'MOVED', assetId: 'STS-05' }].filter(c => !statuses.length || statuses.includes(c.status)) }) },
    facilities: () => ({ facilities: [{ id: 'MSS', name: 'Main substation', kind: 'Main substation', substation: true, equipment: [{ networkId: 'TX-M1' }, { networkId: 'TX-M2' }] }], substations: [{ id: 'MSS', name: 'Main substation', kind: 'Main substation', substation: true, equipment: [{ networkId: 'TX-M1' }, { networkId: 'TX-M2' }] }] }),
    documentsOf: () => [{ title: 'TX-M2 inspection 2026-08' }],
    ...(reports !== undefined ? { reports } : {}),
    typedByUser: text => typed.some(q => q.toLowerCase().includes(String(text).toLowerCase())),
    map: { highlight: (ids, label) => map.push(['highlight', ids, label]), focus: id => map.push(['focus', id]), frame: ids => map.push(['frame', ids]), supplyPath: id => map.push(['path', id]), clear: () => map.push(['clear']) },
  });
  return { tools, map };
}

test('twin tools: find assets by status, type, loose names and typos; scope and unknown types are said', async () => {
  const { tools } = smallTwin();
  const notWorking = await tools.run('find_assets', { statuses: ['NO_POWER', 'DEGRADED'] });
  assert.deepEqual(notWorking.result.items.map(a => a.id).sort(), ['STS-06', 'TX-M2']);
  assert.deepEqual((await tools.run('find_assets', { text: 'crane five' })).result.items.map(a => a.id), ['STS-05']);
  assert.deepEqual((await tools.run('find_assets', { text: 'main tranformer' })).result.items.map(a => a.id), ['TX-M1', 'TX-M2']);
  assert.deepEqual((await tools.run('find_assets', { text: 'tx m2' })).result.items.map(a => a.id), ['TX-M2']);
  assert.match((await tools.run('find_assets', { types: ['ROBOT'] })).result.note, /no assets of type ROBOT/);
  const noArea = await tools.run('find_assets', { scope: 'selected_area' });
  assert.equal(noArea.ok, false);
  assert.equal(noArea.error.code, 'NO_AREA');
  const inArea = smallTwin({ area: { label: 'Selected area · Berth W', inside: new Set(['STS-05', 'STS-06']), unknown: [] } }).tools;
  assert.deepEqual((await inArea.run('find_assets', { scope: 'selected_area', statuses: ['NO_POWER'] })).result.items.map(a => a.id), ['STS-06']);
});

test('twin tools: overview counts substations from the IFC facilities; status counts leave unmonitored assets out', async () => {
  const { tools } = smallTwin();
  const o = (await tools.run('get_overview', {})).result;
  assert.equal(o.substations.length, 1);
  assert.deepEqual(o.substations[0].equipment, ['TX-M1', 'TX-M2']);
  assert.equal(o.operationalStatus.NO_POWER, 1);
  assert.equal(o.operationalStatus.DEGRADED, 1);
  assert.equal(o.notMonitored, 1);
  assert.equal(o.byType.CRANE, 2);
});

test('twin tools: asset details, supply, relationship and downstream come from the engines; unknown ids are refused', async () => {
  const { tools } = smallTwin();
  const a = (await tools.run('get_asset', { assetId: 'TX-M1' })).result;
  assert.equal(a.type, 'TRANSFORMER');
  assert.deepEqual(a.connections.map(c => c.id).sort(), ['AP-05', 'UTIL-A']);
  assert.equal(a.properties.voltage, '13.8 kV');
  const s = (await tools.run('trace_supply', { assetId: 'STS-05' })).result;
  assert.deepEqual(s.chain, ['UTIL-A', 'TX-M1', 'STS-05']);
  assert.equal(s.connectionsWithoutDirection, 1);
  assert.equal((await tools.run('trace_supply', { assetId: 'STS-06' })).result.found, false);
  assert.equal((await tools.run('check_supply_relationship', { fromId: 'TX-M1', toId: 'STS-05' })).result.directionStatedInIfc, false);
  assert.deepEqual((await tools.run('get_downstream', { assetId: 'TX-M1', types: ['CRANE'] })).result.items.map(x => x.id), ['STS-05']);
  const missing = await tools.run('get_asset', { assetId: 'TX-99' });
  assert.equal(missing.error.code, 'UNKNOWN_ASSET');
  assert.equal((await tools.run('get_asset', { assetId: 'TX-M1', extra: 1 })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await tools.run('give_answer', { message: 'x' })).error.code, 'UNKNOWN_TOOL');
});

test('twin tools: map actions use known ids only; finals drop invented ids', async () => {
  const { tools, map } = smallTwin();
  const r = await tools.run('show_on_map', { action: 'highlight', assetIds: ['STS-06', 'FAKE-1'], label: 'no power' });
  assert.deepEqual(r.result.ignored, ['FAKE-1']);
  assert.deepEqual(map[0], ['highlight', ['STS-06'], 'no power']);
  assert.equal((await tools.run('show_on_map', { action: 'focus', assetIds: ['FAKE-1'] })).error.code, 'NO_ASSETS');
  const fin = tools.checkFinal('give_answer', { message: 'ok', assetIds: ['TX-M2', 'TX-M9'] });
  assert.deepEqual(fin.value.assetIds, ['TX-M2']);
  assert.deepEqual(fin.value.droppedIds, ['TX-M9']);
  assert.deepEqual(tools.checkFinal('ask_clarification', { question: 'Which?', options: [{ label: 'TX-M1', assetId: 'TX-M1' }, { label: 'X', assetId: 'X-1' }] }).value.options.map(o => o.label), ['TX-M1']);
  assert.equal(tools.checkFinal('give_answer', {}).ok, false);
});

test('memory: a collection narrows find_assets ("which of these…"); an unknown collection is refused', async () => {
  const { tools } = smallTwin();
  const r = await tools.run('find_assets', { collectionId: 'C1', statuses: ['NO_POWER'] });
  assert.deepEqual(r.result.items.map(a => a.id), ['STS-06']);
  assert.match(r.result.scope, /collection C1/);
  assert.equal((await tools.run('find_assets', { collectionId: 'C9' })).error.code, 'UNKNOWN_COLLECTION');
});

test('memory: turns answered by the rules are noted in the history between Claude\'s turns', async () => {
  const tools = { run: async () => ({ ok: true, result: {} }), checkFinal: (n, i) => ({ ok: true, value: i }) };
  const p = scriptedPost([reply(call('a', 'give_answer', { message: 'Three substations.' })), reply(call('b', 'give_answer', { message: 'USS-2.' }))]);
  const conv = createConversation({ post: p.post, tools, context: () => ({ collections: [] }) });
  await conv.ask('How many substations are there?');
  conv.note('What supplies STS-05?', '(The twin answered: STS-05 is supplied through TX-M1.)');
  await conv.ask('and the second one?');
  const sent = p.sent[1].messages.map(m => m.content[0].text);
  assert.deepEqual(sent.slice(0, 4), ['How many substations are there?', 'Three substations.', 'What supplies STS-05?', '(The twin answered: STS-05 is supplied through TX-M1.)']);
  assert.match(sent[4], /^APP CONTEXT[\s\S]*USER: and the second one\?$/);
});

// ---- Phase 3: investigation tools ----

test('investigation tools: outage what-if, alternate supply, documents and versions go through the engines; ids are checked', async () => {
  const { tools } = smallTwin();
  const o = (await tools.run('simulate_outage', { assetIds: ['TX-M1'] })).result;
  assert.equal(o.simulated, true);
  assert.deepEqual(o.losesSupply, ['AP-05', 'STS-05']);
  assert.deepEqual(o.restoreBySwitching[0], { close: 'TIE-1', restores: ['STS-05'], restoresKw: 800, overloads: ['TX-M2'], capacityNotModelled: [] });
  assert.match(o.notes.join(' '), /engineering approval/);
  assert.equal((await tools.run('simulate_outage', { assetIds: ['TX-M1', 'NOPE-1'] })).error.code, 'UNKNOWN_ASSET');
  const alt = (await tools.run('find_alternate_supply', { failedId: 'TX-M1', targetId: 'STS-05' })).result;
  assert.deepEqual(alt.target, { id: 'STS-05', keepsPower: false, routeThen: [], restoredByClosing: ['TIE-1'] });
  assert.deepEqual(alt.restoreBySwitching[0].capacityNotModelled, ['STS-05']);
  const d = (await tools.run('analyse_asset_documents', { assetId: 'TX-M2', focus: 'CONDITION_TRENDS' })).result;
  assert.equal(d.analysis, 'CONDITION_TRENDS');
  assert.equal((await tools.run('analyse_asset_documents', { assetId: 'TX-M2', focus: 'GOSSIP' })).error.code, 'INVALID_ARGUMENTS');
  assert.deepEqual((await tools.run('compare_model_versions', { statuses: ['ADDED'] })).result.changes, []);
  assert.equal((await tools.run('find_recurring_inspection_issues', {})).result.assetsRead, 3);
});

test('digests: an older or simpler analysis shape is still condensed (findings, actions, restrictions, specs with citations)', () => {
  const c = (file, page) => ({ fileName: file, page, evidenceText: 'x'.repeat(900) });
  const a = {
    analysisType: 'INSPECTION_HISTORY', modelVersion: 'V7', asset: { id: 'TX-M2' },
    documents: { linked: 3, analysed: 3, unreadable: 0, byType: { INSPECTION: 3 } },
    sources: [{ fileName: 'TX-M2_2026-08.pdf', documentType: 'INSPECTION', inspectionDate: '2026-08-01', version: 2, status: 'EXTRACTED' }],
    inspections: { count: 3, timeline: [{ date: '2025-02-01' }, { date: '2026-08-01', restrictions: [{ text: 'Limit load to 80%', citation: c('TX-M2_2026-08.pdf', 4) }] }], undated: [] },
    review: { counts: { openFindings: 1 }, conditionTrend: { text: 'Worsening since 2025' }, concerns: [{ text: 'Oil leak at the radiator gasket', citations: [c('TX-M2_2026-08.pdf', 2), c('TX-M2_2025-02.pdf', 3)] }],
      components: [{ item: 'Radiator gasket', open: true, severity: 'DEFECT', trend: 'WORSENING_WITH_EVIDENCE', recurring: true, latestNote: 'Leak, larger', observations: [{ citation: c('TX-M2_2026-08.pdf', 2) }] },
        { item: 'Bushings', open: false, observations: [] }],
      nextSteps: [{ text: 'Replace gasket' }], conclusion: { text: 'Not ready for replacement: specs missing.' } },
    outstanding: [{ action: 'Replace radiator gasket', priority: 'High', due: '2026-12-15', closure: { status: 'NOT_DOCUMENTED' }, citation: c('TX-M2_2026-08.pdf', 5) }],
    specifications: { keyFields: [{ label: 'Rated power', value: '2.5 MVA', source: c('TX-M2_datasheet.pdf', 1) }], missing: ['Impedance'], conflicts: [] },
    worsening: [], caveats: [],
  };
  const d = documentDigest(a);
  assert.equal(d.assetId, 'TX-M2');
  assert.deepEqual(d.inspections.dates, ['2025-02-01', '2026-08-01']);
  assert.equal(d.conditionTrend, 'Worsening since 2025');
  assert.deepEqual(d.concerns[0].sources, ['TX-M2_2026-08.pdf p.2', 'TX-M2_2025-02.pdf p.3']);
  assert.deepEqual(d.openFindings.map(f => [f.item, f.recurring, f.sources[0]]), [['Radiator gasket', true, 'TX-M2_2026-08.pdf p.2']]);
  assert.deepEqual(d.actions[0], { action: 'Replace radiator gasket', priority: 'High', due: '2026-12-15', raisedOn: null, closure: 'NOT_DOCUMENTED', sources: ['TX-M2_2026-08.pdf p.5'] });
  assert.deepEqual(d.restrictions[0].sources, ['TX-M2_2026-08.pdf p.4']);
  assert.deepEqual(d.specifications.missing, ['Impedance']);
  assert.equal(d.specifications.documented[0].source, 'TX-M2_datasheet.pdf p.1');
  assert.ok(JSON.stringify(d).length < 6000, 'compact');
  assert.equal(documentDigest(null), null);
  assert.deepEqual(fleetDigest({ assets: [{ assetId: 'TX-1', recurring: [] }, { assetId: 'TX-M2', recurring: [{ item: 'Oil leak', count: 2, citations: [c('a.pdf', 1)] }] }] }).withRecurringFindings,
    [{ assetId: 'TX-M2', inspections: null, recurring: [{ item: 'Oil leak', trend: null, history: null, times: 2, sources: ['a.pdf p.1'] }] }]);
});

test('digests: a version comparison counts every change and lists the kinds asked for', () => {
  const result = { changes: [
    { status: 'ADDED', networkId: 'STS-12', name: 'Crane 12', kind: 'crane' },
    { status: 'MOVED', networkId: 'TX-3', name: 'TX-3', kind: 'transformer', displacement: { distance: 12.34 } },
    { status: 'MODIFIED', networkId: 'CB-1', name: 'CB-1', kind: 'breaker', modifications: [{ label: '2 properties changed' }] },
  ], statusUpdates: [{}, {}], unchanged: 120 };
  const all = comparisonDigest(result, { base: 6, target: 7 });
  assert.deepEqual(all.counts, { ADDED: 1, REMOVED: 0, MOVED: 1, MODIFIED: 1 });
  assert.equal(all.statusUpdates, 2);
  const moved = comparisonDigest(result, { base: 6, target: 7, statuses: ['MOVED'] });
  assert.deepEqual(moved.changes, [{ status: 'MOVED', assetId: 'TX-3', name: 'TX-3', kind: 'transformer', movedM: 12.3 }]);
});

// ---- Phase 4: reports and email drafts ----

function fakeReports() {
  const calls = [];
  const known = new Set(['RPT-20261130-aaaaaaaa']);
  return {
    calls,
    has: id => known.has(id),
    create: async req => { calls.push(['create', req]); known.add('RPT-20261130-bbbbbbbb'); return { reportId: 'RPT-20261130-bbbbbbbb', status: 'COMPLETED' }; },
    get: async id => { calls.push(['get', id]); return { reportId: id, status: 'COMPLETED' }; },
    email: async (id, change) => { calls.push(['email', id, change]); return { reportId: id, sent: false }; },
  };
}

test('report tools: assets from types and statuses, a collection or ids; outputs, filters and revisions are passed; unknowns refused', async () => {
  const reports = fakeReports();
  const { tools } = smallTwin({ reports });
  const r = await tools.run('create_report', { kind: 'MAINTENANCE', request: 'Corrective actions for the degraded transformers', types: ['TRANSFORMER'], statuses: ['DEGRADED'], emailDraft: true, recipientGroup: 'Electrical Maintenance Team' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const [, req] = reports.calls[0];
  assert.deepEqual(req.ids, ['TX-M2']);
  assert.deepEqual(req.outputs, { pdf: true, xlsx: true, email: true });
  assert.equal(req.filters.status, 'DEGRADED');
  assert.equal(req.recipientGroup, 'Electrical Maintenance Team');
  await tools.run('create_report', { kind: 'ASSET_LIST', request: 'Register of these assets', collectionId: 'C1', outputs: ['XLSX'], revisionOf: 'RPT-20261130-aaaaaaaa' });
  assert.deepEqual(reports.calls[1][1].ids, ['STS-05', 'STS-06', 'TX-M2']);
  assert.deepEqual(reports.calls[1][1].outputs, { pdf: false, xlsx: true, email: false });
  assert.equal(reports.calls[1][1].revisionOf, 'RPT-20261130-aaaaaaaa');
  assert.equal((await tools.run('create_report', { kind: 'INSPECTION', request: 'x', assetIds: ['TX-M2', 'TX-99'] })).error.code, 'UNKNOWN_ASSET');
  assert.equal((await tools.run('create_report', { kind: 'INSPECTION', request: 'x', types: ['CRANE'], statuses: ['DEGRADED'] })).error.code, 'NO_ASSETS');
  assert.equal((await tools.run('create_report', { kind: 'INSPECTION', request: 'x' })).error.code, 'NO_ASSETS');
  assert.equal((await tools.run('create_report', { kind: 'INSPECTION', request: 'x', collectionId: 'C9' })).error.code, 'UNKNOWN_COLLECTION');
  assert.equal((await tools.run('create_report', { kind: 'INSPECTION', request: 'x', assetIds: ['TX-M2'], revisionOf: 'RPT-20261130-zzzzzzzz' })).error.code, 'UNKNOWN_REPORT');
  assert.equal((await tools.run('create_report', { kind: 'OUTAGE', request: 'x', assetIds: ['TX-M2'] })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await tools.run('get_report', { reportId: 'RPT-20261130-zzzzzzzz' })).error.code, 'UNKNOWN_REPORT');
  // Without the report engine the tools say so.
  assert.equal((await smallTwin({ reports: null }).tools.run('create_report', { kind: 'INSPECTION', request: 'x', assetIds: ['TX-M2'] })).error.code, 'UNSUPPORTED');
});

test('email tool: drafts only; addresses must be typed by the user; attachments and style are passed; no tool can send', async () => {
  const reports = fakeReports();
  const { tools } = smallTwin({ reports, typed: ['Draft it to ops.lead@seagirt.example please'] });
  const ok = await tools.run('draft_email', { reportId: 'RPT-20261130-aaaaaaaa', style: 'short', attach: ['PDF'], addresses: ['ops.lead@seagirt.example'] });
  assert.equal(ok.ok, true, JSON.stringify(ok.error));
  assert.deepEqual(reports.calls[0], ['email', 'RPT-20261130-aaaaaaaa', { recipientGroup: undefined, style: 'short', attach: ['PDF'], addresses: ['ops.lead@seagirt.example'], rewrite: false }]);
  const invented = await tools.run('draft_email', { reportId: 'RPT-20261130-aaaaaaaa', addresses: ['maintenance@seagirt.example'] });
  assert.equal(invented.error.code, 'ADDRESS_NOT_GIVEN');
  assert.equal((await tools.run('draft_email', { reportId: 'RPT-20261130-aaaaaaaa', addresses: ['not an address'] })).error.code, 'INVALID_ADDRESS');
  assert.equal((await tools.run('draft_email', { reportId: 'RPT-20261130-zzzzzzzz' })).error.code, 'UNKNOWN_REPORT');
  assert.equal((await tools.run('draft_email', { reportId: 'RPT-20261130-aaaaaaaa', send: true })).error.code, 'INVALID_ARGUMENTS');
  assert.equal(reports.calls.length, 1);
  // Nothing in the tool list sends; the report and email features left use_twin_feature.
  assert.ok(!specOf('use_twin_feature').input_schema.properties.feature.enum.includes('email'));
  assert.ok(!specOf('use_twin_feature').input_schema.properties.feature.enum.includes('report'));
  for (const t of apiTools()) assert.doesNotMatch(JSON.stringify(t.input_schema), /"send"/);
  assert.match(SYSTEM_PROMPT, /Send email, or say an email was sent/);
  assert.match(SYSTEM_PROMPT, /Invent or guess an email address/);
  // The final answer keeps a known report and drops an unknown one.
  assert.equal(tools.checkFinal('give_answer', { message: 'Done.', reportId: 'RPT-20261130-aaaaaaaa' }).value.reportId, 'RPT-20261130-aaaaaaaa');
  assert.equal(tools.checkFinal('give_answer', { message: 'Done.', reportId: 'RPT-20261130-zzzzzzzz' }).value.reportId, null);
});

test('digests: a report and its draft by reference: outcome per asset, files with ids, draft preview, never its addresses', () => {
  const r = reportDigest({
    reportId: 'RPT-20261130-aaaaaaaa', revision: 2, revisionOf: 'RPT-20261130-bbbbbbbb', status: 'COMPLETED',
    request: { kind: 'INSPECTION', question: 'Transformers requiring inspection', typeLabels: [{ plural: 'transformers' }], filters: { status: null, recurring: false }, options: { includeSpecs: true } },
    steps: [{ label: 'Reading inspection reports', state: 'done' }],
    summary: { included: 2, selected: 1, inspectionRequired: 1, reviewRecommended: 0, insufficientEvidence: 1, mainReasons: ['Overdue by schedule'] },
    assets: [{ id: 'TX-M2', label: 'Inspection required', priority: 'HIGH', condition: 'Fair 3/5', latestInspection: '2025-08-01', nextDue: '2026-08-01', reason: 'Overdue by 4 months' }, { id: 'TX-M1', label: 'Insufficient evidence' }],
    artifacts: [{ artifactId: 'a1b2c3d4e5f6', type: 'PDF', filename: 'report.pdf', status: 'COMPLETED', url: '/secret/url' }, { artifactId: 'f6e5d4c3b2a1', type: 'XLSX', filename: 'register.xlsx', status: 'FAILED', error: 'boom' }],
    emailDraft: { subject: 'Transformers requiring inspection', recipientGroup: 'Electrical Maintenance Team', to: ['a@b.example'], cc: [], body: 'Hello team,\n\n'.repeat(200), style: 'standard', attachmentIds: ['a1b2c3d4e5f6'], attachments: [{ artifactId: 'a1b2c3d4e5f6', filename: 'report.pdf' }], sendState: 'DRAFT' },
  });
  assert.equal(r.revisionOf, 'RPT-20261130-bbbbbbbb');
  assert.deepEqual(r.filters, {});
  assert.deepEqual(r.options, { includeSpecs: true });
  assert.equal(r.summary.inspectionRequired, 1);
  assert.equal(r.assets[0].outcome, 'Inspection required');
  assert.deepEqual(r.files.map(f => [f.type, f.status]), [['PDF', 'COMPLETED'], ['XLSX', 'FAILED']]);
  assert.ok(!JSON.stringify(r).includes('/secret/url'));
  assert.equal(r.emailDraft.to, 1);
  assert.ok(!JSON.stringify(r).includes('a@b.example'));
  assert.deepEqual(r.emailDraft.attachments, [{ type: 'PDF', filename: 'report.pdf' }]);
  assert.ok(r.emailDraft.bodyPreview.length <= 701);
  assert.equal(r.emailDraft.sent, false);
  assert.equal(draftDigest(null), null);
});

test('find_nearby: straight-line distance from an asset or the area, nearest first, types; unpositioned assets left out', async () => {
  const { tools } = smallTwin({ area: { label: 'Selected area · Berth Zone W', inside: new Set(['STS-05', 'STS-06']), unknown: [] } });
  const near = (await tools.run('find_nearby', { assetId: 'TX-M1', radiusM: 200 })).result;
  assert.deepEqual(near.items.map(x => x.id), ['TX-M2', 'UTIL-A']);
  assert.ok(near.items[0].distanceM > 70 && near.items[0].distanceM < 100, String(near.items[0].distanceM));
  assert.match(near.notes[0], /says nothing about electrical connection/);
  const cranes = (await tools.run('find_nearby', { assetId: 'TX-M1', radiusM: 300, types: ['CRANE'] })).result;
  assert.deepEqual(cranes.items.map(x => x.id), ['STS-05']);
  const fromArea = (await tools.run('find_nearby', { radiusM: 100 })).result;
  assert.match(fromArea.from, /Berth Zone W/);
  assert.deepEqual(fromArea.items.map(x => x.id).sort(), ['STS-05', 'STS-06']);
  assert.equal((await tools.run('find_nearby', { assetId: 'AP-05' })).error.code, 'NO_POSITION');
  assert.equal((await smallTwin().tools.run('find_nearby', {})).error.code, 'NO_AREA');
  assert.equal((await tools.run('find_nearby', { assetId: 'TX-M1', radiusM: 9000 })).error.code, 'INVALID_ARGUMENTS');
});

test('digests: the real document analysis (docIntel over inspection PDFs) is condensed, not failed: findings, trend, actions, specs, next steps', async () => {
  const { extractPdfText } = await import('../server/ifcSpatial/docExtract.mjs');
  const { analyzeAssetDocuments, normalizeDocument } = await import('../server/ifcSpatial/docIntel.mjs');
  const { inspectionReport, specSheet } = await import('./pdfFixtures.mjs');
  const record = f => ({ documentId: `d-${f}`, fileName: f, title: f, version: { versionNumber: 1 }, webViewUrl: null });
  const files = {
    'TX-M2_Transformer.pdf': specSheet({ assetId: 'TX-M2', fields: [['Rating', '34.5/13.8 kV, 12 MVA']] }),
    'TX-M2_Transformer_Inspection-2025-001_2025-06-01.pdf': inspectionReport({ assetId: 'TX-M2', date: '2025-06-01', number: 'M2-25', condition: 'FAIR (3/5)', findings: [['Radiators and cooling fans', 'Attention', 'Seepage.']] }),
    'TX-M2_Transformer_Inspection-2026-001_2026-10-28.pdf': inspectionReport({ assetId: 'TX-M2', date: '2026-10-28', number: 'INS-TXM2-2026-001', condition: 'POOR (2/5)', findings: [['Radiators and cooling fans', 'Defect', 'Leaking, worse.']], actions: [['Replace radiator gasket', 'High', '2026-12-15']] }),
  };
  const docs = [];
  for (const [f, bytes] of Object.entries(files)) docs.push(normalizeDocument(record(f), await extractPdfText(bytes), { assetId: 'TX-M2' }));
  for (const type of ['INSPECTION_HISTORY', 'CONDITION_TRENDS', 'TECHNICAL_SPECIFICATIONS', 'REPLACEMENT_READINESS', 'MAINTENANCE_HISTORY', 'DOCUMENT_SUMMARY']) {
    const d = documentDigest(analyzeAssetDocuments({ asset: { id: 'TX-M2', name: 'Main transformer TX-M2', ifcClass: 'IfcTransformer' }, docs, analysisType: type }), type);
    assert.equal(d.incomplete, undefined, `${type}: ${d.incomplete}`);
    assert.equal(d.latestInspection.date, '2026-10-28', type);
    assert.equal(d.latestInspection.condition, 'Poor (2/5)');
    assert.deepEqual(d.conditionTrend.map(p => [p.date, p.condition]), [['2025-06-01', 'Fair (3/5)'], ['2026-10-28', 'Poor (2/5)']]);
    assert.ok(d.conditionTrend.every(p => /\.pdf p\.\d/.test(p.source)));
    assert.deepEqual(d.openFindings.map(f => [f.item, f.trend, f.recurring]), [['Radiators and cooling fans', 'WORSENING_WITH_EVIDENCE', true]]);
    assert.deepEqual(d.actions.map(x => [x.action, x.priority, x.due, x.closure]), [['Replace radiator gasket', 'High', '2026-12-15', 'NOT_VERIFIED']]);
    assert.match(d.actions[0].sources[0], /INS|Inspection-2026-001.*p\.\d/);
    assert.ok(d.specifications.missing.length > 0);
    assert.ok(d.specifications.documented.every(f => f.value !== 'Not documented'));
    assert.ok(d.nextSteps.length > 0 && d.nextSteps.every(x => typeof x === 'string' && x.length));
    assert.ok(JSON.stringify(d).length < 24_000);
  }
  // A section in an unexpected shape is dropped and said, never the whole digest.
  const odd = documentDigest({ asset: { id: 'X' }, review: { components: 'not a list', nextSteps: 7 }, outstanding: {} });
  assert.equal(odd.assetId, 'X');
  assert.deepEqual(odd.openFindings, []);
});

test('digests: the real comparison shape: moved-and-modified counts as both; distance from displacement.distanceM; unchanged from the summary', () => {
  const d = comparisonDigest({ summary: { unchanged: 170 }, statusUpdates: [{}], changes: [
    { status: 'MOVED', moved: true, modified: true, networkId: 'STS-05', name: 'STS-05', kind: 'crane', displacement: { distanceM: 12.43 }, modifications: [{ label: '2 properties changed' }] },
    { status: 'MOVED', moved: true, modified: false, networkId: 'HM-3', name: 'HM-3', displacement: { distanceM: 3.1 } },
    { status: 'MODIFIED', networkId: 'TX-2', name: 'TX-2', modifications: [{ label: 'Rating changed' }] },
  ] }, { base: 1, target: 2, statuses: ['MODIFIED'] });
  assert.deepEqual(d.counts, { ADDED: 0, REMOVED: 0, MOVED: 2, MODIFIED: 2 });
  assert.equal(d.unchanged, 170);
  assert.deepEqual(d.changes.map(c => [c.assetId, c.movedM ?? null, c.alsoModified ?? false]), [['STS-05', 12.4, true], ['TX-2', null, false]]);
});
