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

function smallTwin({ area = null } = {}) {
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
    facilities: () => ({ facilities: [{ id: 'MSS', name: 'Main substation', kind: 'Main substation', substation: true, equipment: [{ networkId: 'TX-M1' }, { networkId: 'TX-M2' }] }], substations: [{ id: 'MSS', name: 'Main substation', kind: 'Main substation', substation: true, equipment: [{ networkId: 'TX-M1' }, { networkId: 'TX-M2' }] }] }),
    documentsOf: () => [{ title: 'TX-M2 inspection 2026-08' }],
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
