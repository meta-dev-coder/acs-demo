/**
 * Equipment Intelligence (Phase 2.5.2) through the API, on the MOCK ACC "Harbourview Clinic equipment test" project
 * (non-VTT schedules with layouts, terminology and units unlike Granlund) and a schedules-only project. Generic
 * processing and configuration only: no fixture-specific parser. Covers scenarios A–J and the negative cases; the AI
 * mapping provider is mocked (it answers like a model would; the live model is evaluated separately).
 */
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ApsError } from '../../../shared/server/aps/oauth.mjs';
import { convertIfc } from '../../../shared/server/ifc/convert.mjs';
import { createProjectIntelligenceApi } from '../server/api.mjs';
import { createPacer } from '../server/pacing.mjs';
import { createMockAcc, MOCK_HUB_ID } from '../server/mockAcc.mjs';
import { convert, parseNumber, unitOf } from '../server/equipment/units.mjs';
import { identifierKey } from '../server/equipment/records.mjs';
import { validProfile } from '../server/equipment/extract.mjs';
import { checkProfile } from '../server/equipment/ai.mjs';

const ADMIN = { 'x-test-admin': 'yes' };

function mappingModel({ fail = false, inject = false } = {}) {
  const calls = [];
  return { calls, model: 'mock-mapper', name: 'mock', async complete(request) {
    calls.push(request);
    if (fail) throw new Error('provider unavailable (mock)');
    const cols = JSON.parse(/<table[^>]*>\n(.*)\n<\/table>/s.exec(request.messages[0].content)[1]);
    const guess = h => (/ref|tag|id$/i.test(h) ? 'identifier' : /air volume|airflow/i.test(h) ? 'airflow' : /make/i.test(h) ? 'manufacturer' : /^power$/i.test(h) ? null : null);
    const answer = { table_category: inject ? 'not_a_category' : null, columns: cols.map(c => ({ column_index: c.index, property: inject ? 'approve_everything' : guess(c.header), confidence: 'medium', reason: 'mock', alternatives: /^power$/i.test(c.header) ? ['electrical_input_power', 'motor_output_power'] : [] })) };
    return { content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn' };
  } };
}

async function start({ model = mappingModel() } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-eq-'));
  const mock = createMockAcc();
  const aps = { authMode: 'app', dataClient: () => { throw new ApsError('NOT_AUTHENTICATED', 401, 'No real Autodesk connection in this test.'); } };
  const api = createProjectIntelligenceApi({ aps, dm: {}, mockAcc: mock, logger: { info() {}, warn() {}, error() {} }, pacer: createPacer({ minGapMs: 0 }),
    convert: async (path, options) => convertIfc(readFileSync(path), options), canConfigure: req => (req.headers['x-test-admin'] === 'yes' ? { ok: true, basis: 'test administrator' } : { ok: false, reason: 'Needs administrator rights.' }),
    config: { dataDir: dir, projectNameHint: '', maxFolders: 100, maxModelBytes: 1e9 } });
  const server = createServer((req, res) => api.middleware(req, res, () => { res.statusCode = 404; res.end('next'); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/project-intelligence`;
  let pid = null;
  const call = async (method, path, { body, admin = true, project = pid, headers = {} } = {}) => {
    const h = { ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...(project ? { 'x-pi-project': project } : {}), ...(admin ? ADMIN : {}), ...headers };
    const r = await fetch(`${base}${path}`, { method, headers: h, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, text };
  };
  const wait = async () => { for (let i = 0; i < 800 && (api.internals.jobs.size || api.internals.metaJobs.size); i += 1) await new Promise(r => setTimeout(r, 25)); };
  const t = { call, api, mock, dir, wait, setProject: p => { pid = p; }, close: () => { server.close(); api.internals.intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
  api.internals.intel.equipment.setProvider(model);
  return t;
}
async function onboard(t, accProjectId, name) {
  const pid = (await t.call('POST', '/intel/projects', { body: { name }, project: null })).json.project.id;
  t.setProject(pid);
  await t.call('PUT', '/acc/connection', { body: { hubId: MOCK_HUB_ID, projectId: accProjectId } });
  await t.call('POST', '/acc/sync');
  const c = (await t.call('GET', '/models')).json.candidates;
  if (c.length) {
    await t.call('PUT', '/models', { body: { models: c.map((x, i) => ({ itemId: x.itemId, code: x.suggestion.code, name: x.suggestion.name, discipline: x.suggestion.discipline, reference: i === 0 })) } });
    for (const x of c) await t.call('POST', `/models/${x.suggestion.code}/prepare`);
    await t.wait();
    await t.call('POST', '/intel/requirements/metadata', { body: {} }); await t.wait();
  }
  return pid;
}
/** Approves every table's mapping as proposed, with explicit decisions for the ambiguous columns (fixture evidence noted in the report). */
async function approveAll(t, decisions = {}) {
  const docs = (await t.call('GET', '/intel/equipment/documents')).json.documents;
  for (const d of docs.filter(x => x.current)) {
    const detail = (await t.call('GET', `/intel/equipment/documents/${encodeURIComponent(d.docId)}`)).json;
    for (const tb of detail.tables) {
      const cols = tb.proposal.columns.map(c => ({ index: c.index, property: decisions[`${tb.name}|${c.label}`] ?? (c.status === 'proposed' ? c.proposal : null) }));
      const r = await t.call('PUT', `/intel/equipment/mappings/${encodeURIComponent(d.docId)}/${tb.id}`, { body: { columns: cols, category: tb.proposal.category.category, typeColumn: null } });
      assert.equal(r.status, 200, `${d.fileName} ${tb.name}: ${r.text}`);
    }
  }
  return docs;
}

test('units, numbers and identifiers: deterministic, dimension-checked, nothing guessed', () => {
  assert.equal(convert(2500, 'l/s', 'm3/h').n, 9000, 'D: 2,500 l/s = 9,000 m³/h');
  assert.equal(convert(252, 'l/min', 'l/s').n, 4.2);
  assert.match(convert(6.4, 'kW', 'kVA').incompatible, /power factor/, 'kW ↔ kVA needs a power factor');
  assert.match(convert(150, 'kPa', 'm').incompatible, /cannot be converted/, 'pump head in m vs kPa needs a density');
  assert.equal(unitOf('m³/h').unit, 'm3/h'); assert.equal(unitOf('L/s').unit, 'l/s'); assert.equal(unitOf('dm³/s').unit, 'dm3/s');
  assert.ok(unitOf('hp').ambiguous && unitOf('gpm').ambiguous, 'hp and gpm are ambiguous');
  assert.ok(unitOf('furlongs').unknown);
  assert.equal(parseNumber('0').n, 0, 'a legitimate zero'); assert.equal(parseNumber(0).n, 0);
  assert.equal(parseNumber('TBC').empty, 'to_be_confirmed'); assert.equal(parseNumber('-').empty, 'dash'); assert.equal(parseNumber('').empty, 'blank');
  assert.ok(parseNumber('abc').invalid); assert.match(parseNumber('10-20').invalid, /range/); assert.match(parseNumber('>5').invalid, /bound/);
  assert.ok(parseNumber('2,500').invalid && parseNumber('2,500').ambiguous, '2,500 is ambiguous without a number format');
  assert.equal(parseNumber('2,500', 'point').n, 2500); assert.equal(parseNumber('0,9', 'comma').n, 0.9);
  assert.equal(identifierKey('AHU-01'), identifierKey('ahu 1')); assert.notEqual(identifierKey('AHU-01'), identifierKey('AHU-10'));
  assert.throws(() => validProfile({ layout: 'records', recordStart: { pattern: '(a+)+$', idGroups: [1] } }), /nested quantifiers/);
  // an AI layout proposal is validated like a hand-written profile; an unsafe pattern or a non-records answer is refused
  const okP = checkProfile({ layout: 'records', record_start_pattern: '^([0-9]{3}) ([A-Z]{1,4}) ([0-9]{2})( .+|)$', id_groups: [1, 2, 3], name_group: 4, section_pattern: null, ignore_patterns: [], attribute_labels: ['Location'], units: ['kW'], reason: 'blocks' });
  assert.equal(okP.profile.layout, 'records');
  assert.match(checkProfile({ layout: 'records', record_start_pattern: '(a+)+$', id_groups: [1], name_group: null, section_pattern: null, ignore_patterns: [], attribute_labels: [], units: [], reason: '' }).error, /nested quantifiers/);
  assert.match(checkProfile({ layout: 'unsupported', reason: 'scanned image' }).error, /scanned image/);
  assert.equal(parseNumber('(preliminary) 0,9', 'comma').n, 0.9); assert.equal(parseNumber('(preliminary) 0,9', 'comma').qualifier, 'preliminary');
});

test('scenarios A–I: extraction, mapping, validation, matching, comparison and versions on the Harbourview equipment project', async () => {
  const t = await start();
  try {
    await onboard(t, 'b.mock-harbourview-eq', 'Harbourview equipment test');
    // Governance and registers (responsibility and readiness links): read and imported through the existing paths.
    await t.call('POST', '/intel/knowledge/sync', { body: {} });
    const files = (await t.call('GET', '/acc/files')).json.files;
    for (const [reg, name] of [['schedule', 'HC-P6-export.csv'], ['midp', 'HC-MIDP.csv'], ['prerequisites', 'HC-Activity-Prerequisites.csv']]) {
      const accItemId = files.find(f => f.name === name).itemId;
      const sug = (await t.call('POST', `/intel/registers/${reg}/suggest`, { body: { accItemId } })).json;
      const imp = (await t.call('POST', `/intel/registers/${reg}/import`, { body: { accItemId, mapping: sug.suggestion } })).json;
      assert.ok(imp.committed?.created >= 1, `${name}: ${JSON.stringify(imp).slice(0, 300)}`);
    }
    const docs0 = (await t.call('GET', '/intel/equipment/documents')).json;
    assert.deepEqual(docs0.candidates.map(c => c.name).sort(), ['HC-Electrical-Load-Schedule.csv', 'HC-Mechanical-Equipment-Schedule.xlsx', 'HC-Plant-Equipment-Schedule.pdf']);
    assert.equal((await t.call('POST', '/intel/equipment/process', { admin: false, body: {} })).status, 403, 'processing needs rights');
    const processed = (await t.call('POST', '/intel/equipment/process', { body: {} })).json.results;
    assert.ok(processed.every(p => !p.error), JSON.stringify(processed));
    const docs = (await t.call('GET', '/intel/equipment/documents')).json.documents;
    const doc = n => docs.find(d => d.fileName === n);
    const detail = async n => (await t.call('GET', `/intel/equipment/documents/${encodeURIComponent(doc(n).docId)}`)).json;
    // A: Excel, 3 worksheets, 4 tables; merged two-row header + units row; units in headers; two tables on one sheet.
    const xl = await detail('HC-Mechanical-Equipment-Schedule.xlsx');
    assert.deepEqual(xl.tables.map(x => [x.name, x.rows]), [['Air Handling Units', 3], ['Pumps', 2], ['Extract fans', 1], ['Fan coil units', 3]]);
    assert.deepEqual(xl.tables[0].header.map(h => `${h.label}|${h.unit ?? ''}`), ['Unit Ref|', 'Location|', 'Supply Air – Airflow|l/s', 'Supply Air – ESP|Pa', 'Fan Motor – Motor Output|kW', 'Make|', 'Model|', 'Weight|kg']);
    const prop = (tb, label) => tb.proposal.columns.find(c => c.label === label);
    assert.equal(prop(xl.tables[1], 'Supplier').proposal, 'supplier', 'supplier is not manufacturer');
    assert.equal(prop(xl.tables[1], 'Make').proposal, 'manufacturer');
    assert.equal(prop(xl.tables[1], 'Motor Rating').proposal, 'motor_output_power');
    assert.equal(prop(xl.tables[2], 'Power').status, 'ambiguous', 'E: a bare "Power (kW)" is ambiguous');
    // B: PDF, two tables, the pump table continues on page 2 under a repeated header; a missing value stays missing.
    const pdf = await detail('HC-Plant-Equipment-Schedule.pdf');
    assert.deepEqual(pdf.tables.map(x => [x.name, x.rows, x.skippedHeaders]), [['Air handling units design data', 3, 0], ['Pumps', 2, 1]]);
    assert.equal(pdf.tables[0].sample[2].cells[3], '', 'AHU-03 electrical input left empty, not invented');
    // C: CSV with another identifier format.
    const csv = await detail('HC-Electrical-Load-Schedule.csv');
    assert.equal(csv.tables[0].proposal.columns.find(c => c.label === 'Equipment Tag').proposal, 'identifier');
    // Records are not built from unapproved mappings: original cells only.
    const reg0 = (await t.call('GET', '/intel/equipment/register')).json.equipment;
    assert.ok(reg0.every(e => e.mapping === 'unconfirmed'));
    // AI mapping: a validated proposal, never approved by itself; prompt-injection output is rejected.
    const aiR = await t.call('POST', `/intel/equipment/mappings/${encodeURIComponent(doc('HC-Mechanical-Equipment-Schedule.xlsx').docId)}/T3/ai`);
    assert.equal(aiR.status, 200); assert.match(aiR.json.note, /AI proposal only/);
    const req0 = (await t.call('GET', `/intel/equipment/documents/${encodeURIComponent(doc('HC-Mechanical-Equipment-Schedule.xlsx').docId)}`)).json.tables[2];
    assert.equal(req0.mapping.status, 'proposed', 'the AI cannot approve a mapping');
    // Approve the mappings (test reviewer; the ambiguous extract-fan "Power (kW)" is electrical input: the load schedule states the same 0.55 kW for EF-01 as input power).
    assert.equal((await t.call('PUT', `/intel/equipment/mappings/${encodeURIComponent(doc('HC-Mechanical-Equipment-Schedule.xlsx').docId)}/T1`, { admin: false, body: { columns: [] } })).status, 403);
    const bad = await t.call('PUT', `/intel/equipment/mappings/${encodeURIComponent(doc('HC-Mechanical-Equipment-Schedule.xlsx').docId)}/T1`, { body: { columns: [{ index: 0, property: 'identifier' }, { index: 2, property: 'electrical_input_power' }] } });
    assert.equal(bad.status, 400, 'an l/s column cannot be mapped to a power property'); assert.match(bad.json.error.message, /flow/);
    await approveAll(t, { 'Extract fans|Power': 'electrical_input_power' });
    const reg = (await t.call('GET', '/intel/equipment/register')).json.equipment;
    assert.ok(['AHU-01', 'AHU-02', 'AHU-03', 'P-01', 'P-02', 'EF-01', 'FCU-01', 'FCU-02'].every(id => reg.some(e => e.key === identifierKey(id))), JSON.stringify(reg.map(e => e.identifier)));
    assert.deepEqual(reg.find(e => e.key === identifierKey('AHU-01')).spellings.sort(), ['AHU 01', 'AHU-01'], 'both spellings kept; the common one shown');
    // Cross-document identity: proposed from identifiers, confirmed by a person.
    const links = (await t.call('GET', '/intel/equipment/links')).json.links;
    assert.match(links.find(l => l.key === identifierKey('AHU-01')).basis, /normalised identifier \(.*AHU 01/, 'AHU-01 / AHU 01: a normalised-identifier proposal');
    for (const l of links) await t.call('PUT', `/intel/equipment/links/${l.key}`, { body: { action: 'confirm', note: 'same tag (test reviewer)' } });
    const ahu1 = (await t.call('GET', `/intel/equipment/equipment/${identifierKey('AHU-01')}`)).json;
    // D: 2,500 l/s (Excel) and 9,000 m³/h (PDF) are equivalent.
    const air = ahu1.crossDocument.comparisons.find(c => c.property === 'airflow');
    assert.equal(air.status, 'equivalent', JSON.stringify(air));
    // E: motor output (Excel) and electrical input (PDF, CSV) are never compared or substituted.
    assert.ok(ahu1.crossDocument.separate.some(s => s.properties.includes('motor_output_power') && s.properties.includes('electrical_input_power')));
    assert.equal(ahu1.crossDocument.comparisons.find(c => c.property === 'electrical_input_power').status, 'match');
    assert.ok(!ahu1.crossDocument.comparisons.some(c => c.property === 'motor_output_power' && c.values.length > 1));
    // Responsibility from governance (documented), deliverable and activity from the registers.
    assert.equal(ahu1.delivery[0].docNumber, 'HC-MEP-SCH-0001');
    assert.equal(ahu1.delivery[0].responsible?.role, 'Building services engineer', 'responsibility from the governance document, not from the discipline');
    assert.deepEqual(ahu1.delivery[0].activities.map(a => a.id), ['HC-1010'], 'the activity link comes from the prerequisite register');
    assert.ok(ahu1.crossDocument.comparisons.every(c => c.property !== 'description' || c.status !== 'conflict'), 'differently worded descriptions are not conflicts');
    // F: requirements make properties mandatory; others stay observations.
    await t.call('POST', '/intel/requirements/extract', { body: {} });
    const rqs = (await t.call('GET', '/intel/requirements/list')).json.requirements;
    const ahuReq = rqs.find(r => /air handling unit in the equipment schedule/.test(r.text ?? '')), pumpReq = rqs.find(r => /pump in the equipment schedule/.test(r.text ?? ''));
    assert.ok(ahuReq && pumpReq, 'equipment requirements extracted');
    assert.equal(rqs.find(r => /weight should be stated/.test(r.text ?? '')).statementType, 'recommendation');
    const gaps0 = (await t.call('GET', '/intel/equipment/gaps')).json;
    assert.equal(gaps0.confirmed.length, 0, 'no approved requirement: no confirmed gap');
    assert.ok(gaps0.unconfirmed.length >= 2);
    assert.ok(gaps0.observations.some(o => o.identifier === 'AHU-02' && o.property === 'weight' && /observation/.test(o.note)), 'a missing optional weight (TBC) is an observation');
    const rule = async (requirementId, title, entities, props) => {
      const r = (await t.call('POST', '/intel/requirements/rules', { body: { requirementId, rule: { title, select: { target: 'equipment', entities }, checks: props.map(p => ({ target: { kind: 'equipment', property: p }, operator: 'not_empty' })) } } })).json.rule;
      assert.ok(r, `rule ${title}`);
      assert.equal((await t.call('POST', `/intel/requirements/rules/${r.id}/approve`, { body: { note: 'TEST approval (fictional fixture)' } })).json.rule.status, 'approved');
      return r;
    };
    // an IFC rule cannot check equipment properties, and vice versa
    assert.equal((await t.call('POST', '/intel/requirements/rules', { body: { rule: { title: 'x', select: { entities: ['IfcPump'] }, checks: [{ target: { kind: 'equipment', property: 'airflow' }, operator: 'not_empty' }] } } })).status, 400);
    const rA = await rule(ahuReq.id, 'AHUs state manufacturer, airflow and electrical input', ['air_handling_unit'], ['manufacturer', 'airflow', 'electrical_input_power']);
    await rule(pumpReq.id, 'Pumps state design flow and pump head', ['pump'], ['water_flow', 'pump_head']);
    await t.call('POST', '/intel/requirements/runs', { body: {} });
    const gaps = (await t.call('GET', '/intel/equipment/gaps')).json;
    const conf = gaps.confirmed.map(g => `${g.identifier}:${g.ruleTitle.slice(0, 4)}`).sort();
    assert.deepEqual(conf, ['AHU-03:AHUs', 'P-02:Pump'], `confirmed gaps: ${JSON.stringify(gaps.confirmed.map(g => [g.identifier, g.expected, g.actual, g.reason]))}`);
    assert.ok(gaps.confirmed.find(g => g.identifier === 'AHU-03').combined, 'validated across the linked schedules');
    assert.deepEqual(gaps.confirmed.find(g => g.identifier === 'AHU-03').missing.map(m => m.property), ['electrical_input_power'], 'the gap names exactly what is missing');
    assert.ok(!gaps.observations.some(o => o.identifier === 'P-02' && o.property === 'pump_head'), 'a required property is a gap, not an observation');
    assert.ok(gaps.observations.some(o => o.property === 'weight'), 'weight stays an observation');
    // AHU-02: airflow 2,000 l/s (Excel) vs 7,200 m³/h (PDF) = 2.0 m³/s: equivalent; nothing conflicting.
    // H: duplicate tag FCU-01 in one schedule and two IFC elements tagged FCU-01: a person must choose.
    const matches = (await t.call('GET', '/intel/equipment/matches')).json;
    const mk = id => matches.matches.find(m => m.key === identifierKey(id));
    assert.equal(mk('FCU-01').status, 'ambiguous');
    assert.equal(mk('AHU-01').status, 'proposed'); assert.equal(mk('AHU-01').confidence, 'high');
    assert.equal(mk('AHU-03').status, 'proposed'); assert.match(mk('AHU-03').reason, /exact identifier \(IFC Tag = "AHU 03"\)/, 'the load schedule writes "AHU 03" exactly as the IFC tag');
    assert.ok(matches.unmatchedElements.some(e => e.tag === 'P-03'), 'an IFC pump with no schedule row is listed');
    assert.equal((await t.call('PUT', `/intel/equipment/matches/${identifierKey('FCU-01')}`, { body: { action: 'confirm' } })).status, 409, 'an ambiguous match is not confirmed without a choice');
    assert.equal((await t.call('PUT', `/intel/equipment/matches/${identifierKey('AHU-01')}`, { body: { action: 'confirm', elements: [{ model: 'MEP', globalId: 'not-a-candidate' }] } })).status, 400);
    for (const id of ['AHU-01', 'AHU-02', 'AHU-03', 'P-01', 'P-02']) assert.equal((await t.call('PUT', `/intel/equipment/matches/${identifierKey(id)}`, { body: { action: 'confirm', note: 'TEST: tag on the element' } })).status, 200, id);
    // G: schedule vs model on confirmed matches, with approved comparisons.
    const cmp0 = (await t.call('GET', '/intel/equipment/comparison')).json;
    const cfg = p => cmp0.config.find(c => c.property === p);
    for (const p of ['airflow', 'electrical_input_power', 'manufacturer', 'water_flow', 'pump_head']) {
      assert.ok(cfg(p)?.target, `proposal for ${p}: ${JSON.stringify(cfg(p))}`);
      await t.call('PUT', `/intel/equipment/comparison/${p}`, { body: { target: cfg(p).target, tolerance: null, approve: true } });
    }
    const cmp = (await t.call('GET', '/intel/equipment/comparison')).json;
    const st = (id, p) => cmp.rows.find(r => r.identifier === id || r.key === identifierKey(id))?.results.filter(x => x.property === p).map(x => x.status);
    assert.ok(st('AHU-01', 'airflow').every(s => s === 'equivalent'), `AHU-01 airflow ${st('AHU-01', 'airflow')}`);
    assert.ok(st('AHU-02', 'airflow').includes('conflict'), 'AHU-02: schedules 2.0 m³/s vs model 1.6 m³/s');
    assert.ok(st('AHU-03', 'airflow').includes('missing_model'), 'AHU-03 has no airflow property in the model');
    assert.ok(st('AHU-03', 'manufacturer').includes('conflict'), 'Northwind Air vs Coolbreeze');
    assert.ok(st('P-01', 'water_flow').every(s => s === 'equivalent'), '252 l/min = 4.2 l/s = 0.0042 m³/s');
    assert.equal(cmp.precedence, 'not_established');
    // Precedence needs a basis.
    assert.equal((await t.call('PUT', '/intel/equipment/settings', { body: { precedence: 'schedule' } })).status, 400);
    // Readiness: equipment findings join only as computed records; the activity link comes from the prerequisite register.
    const ov = (await t.call('GET', '/intel/perspectives/bim-manager')).json;
    assert.ok((ov.findings ?? []).some(f => f.id === `VF-${rA.id}-Equipment schedules`));
    // I: a corrected schedule version.
    await t.call('POST', '/acc/mock/versions', { body: { name: 'HC-Mechanical-Equipment-Schedule.xlsx', label: 'RevB' } });
    await t.call('POST', '/acc/sync');
    const staleBefore = (await t.call('GET', '/intel/requirements/results')).json.results.find(x => x.rule.id === rA.id);
    assert.ok(staleBefore.stale.some(s => /newer schedule version is in ACC, not read yet/.test(s)), `stale as soon as ACC lists the new version: ${staleBefore.stale}`);
    const p2 = (await t.call('POST', '/intel/equipment/process', { body: {} })).json.results.find(r => r.fileName === 'HC-Mechanical-Equipment-Schedule.xlsx');
    assert.deepEqual(p2.changes.added.sort(), ['EF-02', 'FCU-03']);
    assert.deepEqual(p2.changes.removed.sort(), ['FCU-01 (row 2 with this identifier)', 'FCU-02']);
    assert.deepEqual(p2.changes.awaitingMapping, ['EF-01'], 'records of a table whose mapping must be approved again are not reported as emptied');
    assert.equal(p2.changes.newlyEmpty.length, 0);
    assert.ok(p2.changes.changed.some(c => c.identifier === 'AHU-02' && c.property === 'airflow'));
    assert.ok(p2.changes.newlyPopulated.some(c => c.identifier === 'P-02' && c.property === 'pump_head'));
    assert.deepEqual(p2.changes.mappingsToRevalidate, ['Extract fans'], 'a renamed column: that table mapping needs approval again');
    const stale = (await t.call('GET', '/intel/requirements/results')).json.results.find(x => x.rule.id === rA.id);
    assert.ok(stale.stale.some(s => /equipment schedules changed/.test(s)), JSON.stringify(stale.stale));
    await t.call('POST', '/intel/requirements/runs', { body: {} });
    const gaps2 = (await t.call('GET', '/intel/equipment/gaps')).json;
    assert.ok(!gaps2.confirmed.some(g => g.identifier === 'P-02'), 'P-02 head now stated: the gap is gone');
    const hist = (await t.call('GET', '/intel/equipment/history')).json.versions.filter(v => v.fileName === 'HC-Mechanical-Equipment-Schedule.xlsx');
    assert.equal(hist.length, 2, 'the previous version is kept'); assert.ok(staleBefore);
    // Restricted schedules: hidden from users without rights, including derived values.
    await t.call('PUT', `/intel/equipment/documents/${encodeURIComponent(doc('HC-Plant-Equipment-Schedule.pdf').docId)}`, { body: { restricted: true } });
    const pub = (await t.call('GET', '/intel/equipment/equipment/' + identifierKey('AHU-01'), { admin: false })).json;
    assert.ok(!JSON.stringify(pub).includes('HC-Plant-Equipment-Schedule.pdf') && !JSON.stringify(pub).includes('9000'));
    assert.equal((await t.call('GET', `/intel/equipment/documents/${encodeURIComponent(doc('HC-Plant-Equipment-Schedule.pdf').docId)}`, { admin: false })).status, 404);
    // Role switching grants nothing: rights are server-side.
    assert.equal((await t.call('PUT', '/intel/equipment/settings', { admin: false, headers: { 'x-pi-role': 'administrator' }, body: { precedence: 'not_established' } })).status, 403);
    // Cross-project isolation.
    const other = (await t.call('POST', '/intel/projects', { body: { name: 'Other' }, project: null })).json.project.id;
    assert.equal((await t.call('GET', '/intel/equipment/register', { project: other })).json.equipment.length, 0);
    assert.equal((await t.call('GET', `/intel/equipment/documents/${encodeURIComponent(doc('HC-Mechanical-Equipment-Schedule.xlsx').docId)}`, { project: other })).status, 404);
  } finally { t.close(); }
});

test('J: schedules without IFC models — register and schedule validation work, model comparison is unavailable', async () => {
  const t = await start();
  try {
    await onboard(t, 'b.mock-harbourview-eq-schedules', 'Schedules only');
    await t.call('POST', '/intel/equipment/process', { body: {} });
    await approveAll(t, { 'Extract fans|Power': 'electrical_input_power' });
    const reg = (await t.call('GET', '/intel/equipment/register')).json;
    assert.equal(reg.models, 0); assert.equal(reg.equipment.length, 8, 'AHU-01..03, P-01, P-02, EF-01, FCU-01 (two rows), FCU-02');
    assert.ok(reg.equipment.every(e => e.ifc === 'no model'));
    const cmp = (await t.call('GET', '/intel/equipment/comparison')).json;
    assert.equal(cmp.available, false); assert.match(cmp.note, /unavailable/);
    assert.ok((await t.call('GET', '/intel/equipment/matches')).json.matches.every(m => !m.candidates.length), 'no model: no candidate is ever proposed');
  } finally { t.close(); }
});

test('negative: AI failure, prompt injection, invalid values, mock endpoint outside mock environments', async () => {
  const t = await start({ model: mappingModel({ inject: true }) });
  try {
    await onboard(t, 'b.mock-harbourview-eq-schedules', 'Negative');
    await t.call('POST', '/intel/equipment/process', { body: {} });
    const docs = (await t.call('GET', '/intel/equipment/documents')).json.documents;
    const xl = docs.find(d => /Mechanical/.test(d.fileName));
    const inj = (await t.call('POST', `/intel/equipment/mappings/${encodeURIComponent(xl.docId)}/T1/ai`)).json.ai;
    assert.ok(inj.rejected.some(r => /not a catalogue property/.test(r)) && inj.columns.every(c => c.property === null) && inj.category === null, 'injected / invented output is dropped');
    t.api.internals.intel.equipment.setProvider(mappingModel({ fail: true }));
    const failed = await t.call('POST', `/intel/equipment/mappings/${encodeURIComponent(xl.docId)}/T2/ai`);
    assert.equal(failed.status, 502); assert.match(failed.json.error.message, /map the columns by hand/);
    t.api.internals.intel.equipment.setProvider(null);
    assert.equal((await t.call('POST', `/intel/equipment/mappings/${encodeURIComponent(xl.docId)}/T2/ai`)).status, 503, 'AI unavailable: manual mapping remains');
    await approveAll(t, { 'Extract fans|Power': 'electrical_input_power' });
    // an invalid numeric value is reported as such (P-02 FLC "abc"), a legitimate zero is a value (FCU ESP 0 Pa)
    const reg = (await t.call('GET', '/intel/equipment/register')).json.equipment;
    const p2 = (await t.call('GET', `/intel/equipment/equipment/${reg.find(e => e.identifier === 'P-02' || e.identifier === 'P 02').key}`)).json;
    assert.ok(p2.records.some(r => r.props.current?.state === 'invalid'));
    const fcu = (await t.call('GET', `/intel/equipment/equipment/${identifierKey('FCU-02')}`)).json;
    assert.equal(fcu.records.find(r => r.props.external_static_pressure).props.external_static_pressure.v, 30);
    const fcu1 = (await t.call('GET', `/intel/equipment/equipment/${identifierKey('FCU-01')}`)).json;
    assert.ok(fcu1.records.every(r => r.props.external_static_pressure.state === 'value' && r.props.external_static_pressure.v === 0), 'ESP 0 Pa is a value, not missing');
  } finally { t.close(); }
  // The mock version endpoint does not exist without the mock test integration.
  const dir = mkdtempSync(join(tmpdir(), 'pi-eq-nomock-'));
  const api = createProjectIntelligenceApi({ aps: { authMode: 'app', dataClient: () => { throw new ApsError('NOT_AUTHENTICATED', 401, 'x'); } }, dm: {}, mockAcc: null, logger: { info() {}, warn() {}, error() {} }, pacer: createPacer({ minGapMs: 0 }),
    canConfigure: () => ({ ok: true, basis: 'test' }), config: { dataDir: dir, projectNameHint: '', maxFolders: 100, maxModelBytes: 1e9 } });
  const server = createServer((req, res) => api.middleware(req, res, () => { res.statusCode = 404; res.end('next'); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/project-intelligence`;
    const pid = (await (await fetch(`${base}/intel/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'No mock test' }) })).json()).project.id;
    const r = await fetch(`${base}/acc/mock/versions`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pi-project': pid }, body: JSON.stringify({ name: 'HC-MEP-RQ.ifc', label: 'V2' }) });
    assert.equal(r.status, 404, 'no mock: the endpoint answers not found');
    assert.equal((await fetch(`${base}/intel/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x' }) })).status, 400, 'an unusable project name is a 400, not a server error');
  } finally { server.close(); api.internals.intel.root.close(); rmSync(dir, { recursive: true, force: true }); }
});
