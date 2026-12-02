// Electrical intelligence (src/ifcSpatial/electrical/loadAnalysis.js) on a small synthetic network: units, power
// factor, capacity with provenance, overload scenarios, load transfer in both directions and under each scenario,
// restoration categories, backup strategies, simulation and comparison. No real project data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNetwork } from '../src/seagirt/electricalGraph.js';
import { networkState } from '../src/ifcSpatial/networkTwin.js';
import { createTwinTools } from '../src/ifcSpatial/converse/twinTools.js';
import { apparentPower, assessLoad, createLoadAnalysis, fmtPower, parseRating, ROUTE_STATUS, toBase, TRANSFER_SCENARIO } from '../src/ifcSpatial/electrical/loadAnalysis.js';

/**
 *   UTIL-A ─ TX-A ─ BUS-A ─ F1 ─ L1 (400 kW)            UTIL-B ─ TX-B ─ BUS-B ─ L3 (500 kW)
 *                     │      └─ L1b (100 kW, same circuit, two cables)       └─ L4 (no demand)
 *                     ├─ F2 ─ L2 (300 kW) ── T2 (open) ── BUS-B
 *                     ├─ L5 (200 kW, reported no power)
 *                     └── T1 (open bus tie) ── BUS-B
 * TX-A, TX-B: 1.2 MVA, 1000 kW recorded capacity.
 */
function twin({ capB = 1000, demandL4 = null, statusOf = () => null, reportedL5 = true } = {}) {
  const A = (id, assetType, more = {}) => ({ id, assetType, name: id, voltageLevel: '13.8 kV', ...more });
  const assets = [
    A('UTIL-A', 'UTILITY_SUPPLY', { voltageLevel: '34.5 kV' }), A('UTIL-B', 'UTILITY_SUPPLY', { voltageLevel: '34.5 kV' }),
    A('TX-A', 'TRANSFORMER', { ratingText: '34.5/13.8 kV, 1.2 MVA', capacityKw: 1000 }), A('TX-B', 'TRANSFORMER', { ratingText: '34.5/13.8 kV, 1.2 MVA', capacityKw: capB }),
    A('BUS-A', 'SWITCHGEAR'), A('BUS-B', 'SWITCHGEAR'), A('F1', 'FEEDER'), A('F1b', 'FEEDER'), A('F2', 'FEEDER'),
    A('L1', 'CRANE', { demandKw: 400 }), A('L1b', 'OTHER_LOAD', { demandKw: 100 }), A('L2', 'BUILDING', { demandKw: 300 }), A('L3', 'CRANE', { demandKw: 500 }),
    A('L4', 'OTHER_LOAD', { demandKw: demandL4 }), A('L5', 'LIGHTING_CIRCUIT', { demandKw: 200, ...(reportedL5 ? { reportedPower: 'NO_POWER' } : {}) }),
    A('T1', 'CIRCUIT_BREAKER', { normalState: 'OPEN' }), A('T2', 'SWITCH', { normalState: 'OPEN' }),
  ];
  const e = (from, to, both = false) => [{ id: `${from}>${to}`, fromAssetId: from, toAssetId: to }, ...(both ? [{ id: `${to}>${from}`, fromAssetId: to, toAssetId: from }] : [])];
  const edges = [
    ...e('UTIL-A', 'TX-A'), ...e('TX-A', 'BUS-A'), ...e('BUS-A', 'F1'), ...e('F1', 'L1'), ...e('BUS-A', 'F1b'), ...e('F1b', 'L1'), ...e('F1', 'L1b'),
    ...e('BUS-A', 'F2'), ...e('F2', 'L2'), ...e('BUS-A', 'L5'),
    ...e('UTIL-B', 'TX-B'), ...e('TX-B', 'BUS-B'), ...e('BUS-B', 'L3'), ...e('BUS-B', 'L4'),
    ...e('BUS-A', 'T1', true), ...e('T1', 'BUS-B', true), ...e('F2', 'T2', true), ...e('T2', 'BUS-B', true),
  ];
  const network = createNetwork({ assets, edges });
  return Object.assign(createLoadAnalysis({ network, networkState, statusOf }), { network });
}

test('units: W/kW/MW and VA/kVA/MVA normalised; MW is never compared with MVA; ratings parsed', () => {
  assert.deepEqual(toBase(12, 'MVA'), { va: 12e6 });
  assert.deepEqual(toBase(1500, 'kVA'), { va: 1.5e6 });
  assert.deepEqual(toBase(11, 'MW'), { w: 11e6 });
  assert.deepEqual(toBase(936, 'kW'), { w: 936e3 });
  assert.throws(() => toBase(5, 'horsepower'), RangeError);
  assert.equal(fmtPower(12e6, 'va'), '12 MVA');
  assert.equal(fmtPower(6948e3), '6.95 MW');
  assert.equal(fmtPower(936e3), '936 kW');
  assert.deepEqual(parseRating('34.5/13.8 kV, 12 MVA'), { primaryV: 34500, secondaryV: 13800, apparentVA: 12e6, activeW: null });
  assert.deepEqual(parseRating('13.8 kV/480 V, 1500 kVA'), { primaryV: 13800, secondaryV: 480, apparentVA: 1.5e6, activeW: null });
  assert.deepEqual(parseRating('400 kW'), { primaryV: null, secondaryV: null, apparentVA: null, activeW: 400e3 });
});

test('apparent power: √(P²+Q²), or P/PF with a valid power factor; never PF 1 by default', () => {
  assert.equal(apparentPower({ w: 3e6, varr: 4e6 }).va, 5e6);
  assert.equal(apparentPower({ w: 9e6, pf: 0.9 }).va, 10e6);
  assert.equal(apparentPower({ w: 9e6 }), null);
  assert.equal(apparentPower({ w: 9e6, pf: 0 }), null);
  assert.equal(apparentPower({ w: 9e6, pf: 1.2 }), null);
});

test('capacity: rating, recorded capacity and demand kept apart with provenance; no live load; PF sensitivity when none is given', () => {
  const la = twin();
  const c = la.capacity('TX-A');
  assert.equal(c.rated.text, '1.2 MVA');
  assert.equal(c.rated.kind, 'model');
  assert.equal(c.recordedCapacity.text, '1 MW');
  assert.equal(c.voltages.primary.text, '34.5 kV');
  assert.equal(c.voltages.secondary.text, '13.8 kV');
  assert.equal(c.measuredLoad.kind, 'unavailable');
  // L1 fed over two cables: counted once. L5 reports no power: not in the demand, said apart.
  assert.equal(c.demand.consumers, 3);
  assert.equal(c.demand.value, 800e3);
  assert.deepEqual(c.demand.alreadyWithoutPower, ['L5']);
  assert.equal(c.utilisation.active.pct, 80);
  assert.equal(c.utilisation.apparent.kind, 'sensitivity');
  assert.deepEqual(c.utilisation.apparent.points.map(p => p.pf), [0.85, 0.9, 0.95]);
  assert.equal(c.impliedPf.value, 0.833);
  assert.equal(c.impliedPf.kind, 'derived');
  assert.equal(c.headroom.text, '200 kW');
  // With the user's power factor: apparent utilisation, labelled as theirs.
  const u = twin().capacity('TX-A', { pf: 0.8 }).utilisation.apparent;
  assert.deepEqual([u.kind, u.pct], ['user', 83.3]);
});

test('capacity: partial demand coverage is reported, not hidden', () => {
  const c = twin().capacity('TX-B');
  assert.equal(c.demand.consumers, 2);
  assert.equal(c.demand.withDemand, 1);
  assert.deepEqual(c.demand.missing, ['L4']);
  assert.equal(c.utilisation.active.complete, false);
  assert.match(c.notes.join(' '), /1 supplied consumer has no recorded demand/);
});

test('overload: 13.5 MVA on 12 MVA is 112.5% with 1.5 MVA excess; exactly rated is at limit; a documented limit is assessed apart', () => {
  const a = assessLoad(13.5e6, 12e6);
  assert.deepEqual([a.pct, a.excessText, a.marginText, a.reductionText, a.status], [112.5, '1.5 MVA', '0 VA', '1.5 MVA', 'EXCEEDED']);
  assert.equal(assessLoad(12e6, 12e6).status, 'AT_LIMIT');
  assert.equal(assessLoad(11e6, 12e6).marginText, '1 MVA');
  const la = twin();
  const o = la.overload('TX-A', { load: { value: 1.1, unit: 'MVA' }, limit: { value: 0.96, unit: 'MVA', source: 'TX-A inspection p.3' } });
  assert.equal(o.vsRating.status, 'WITHIN');
  assert.equal(o.vsLimit.status, 'EXCEEDED');
  assert.equal(o.vsLimit.kind, 'documented');
  assert.deepEqual(o.risks, []);
  assert.match(o.notes.join(' '), /not a validated thermal simulation/);
  // Above the rating: the risks, stated without predictions.
  assert.deepEqual(la.overload('TX-A', { load: { value: 1.35, unit: 'MVA' } }).risks, ['Increased thermal stress', 'Accelerated insulation ageing', 'Possible protective operation']);
  // MW without a power factor: no apparent comparison (compared with the kW capacity instead).
  const mw = la.overload('TX-A', { load: { value: 1.1, unit: 'MW' } });
  assert.equal(mw.loadVA.kind, 'unavailable');
  assert.equal(mw.vsRating, null);
  assert.equal(mw.vsRecordedCapacity.status, 'EXCEEDED');
  assert.equal(la.overload('TX-A', { load: { value: 1.08, unit: 'MW' }, pf: 0.9 }).vsRating.pct, 100);
});

test('transfer: both directions; preventive transfer is not an outage and flags paralleling and group isolation; the receiving overload is found', () => {
  const la = twin({ capB: 700 });
  const t = la.transferBetween('TX-A', 'TX-B');
  assert.equal(t.scenario, TRANSFER_SCENARIO.BOTH_OPERATIONAL);
  assert.deepEqual(t.directions.map(d => [d.from, d.to]), [['TX-A', 'TX-B'], ['TX-B', 'TX-A']]);
  assert.equal(t.connectivity, true);
  assert.equal(t.feasibilityEstablished, false);
  const ab = t.directions[0].routes;
  const t1 = ab.find(r => r.routeId === 'T1'), t2 = ab.find(r => r.routeId === 'T2');
  // T1 moves the whole bus (L1, L1b, L2); T2 only L2's feeder.
  assert.deepEqual(t1.consumers.sort(), ['L1', 'L1b', 'L2']);
  assert.deepEqual(t2.consumers, ['L2']);
  // The known demand alone exceeds TX-B: an overload, although L4 (on TX-B) has no recorded demand.
  assert.equal(t1.capacityStatus, ROUTE_STATUS.OVERLOAD);
  assert.ok(t1.flags.some(f => f.code === 'RECEIVER_DEMAND_MISSING'));
  // Within the known demand, but with L4's demand unknown: not established.
  assert.equal(twin({ capB: 1000 }).transfer('TX-A', 'TX-B', { scenario: TRANSFER_SCENARIO.FAILURE }).routes.find(r => r.routeId === 'T2').capacityStatus, ROUTE_STATUS.UNVERIFIED);
  assert.ok(t1.flags.some(f => f.code === 'PARALLEL_OPERATION'));
  assert.ok(t1.flags.some(f => f.code === 'GROUP_ISOLATION'));
  assert.match(t.headline, /no transfer is verified as feasible/);
  // The same pair in an outage: no paralleling (the source is out).
  const out = twin({ capB: 1000, demandL4: 100 }).transfer('TX-A', 'TX-B', { scenario: TRANSFER_SCENARIO.FAILURE });
  const o1 = out.routes.find(r => r.routeId === 'T1');
  assert.ok(!o1.flags.some(f => f.code === 'PARALLEL_OPERATION'));
  assert.equal(o1.capacityStatus, ROUTE_STATUS.OVERLOAD); // 600 + 800 kW on 1000 kW
  assert.equal(o1.receiving.afterW, 1400e3);
  assert.equal(o1.receiving.afterPct, 140);
  assert.equal(out.routes.find(r => r.routeId === 'T2').status, ROUTE_STATUS.WITHIN); // 600 + 300 kW on 1000 kW
  assert.equal(out.routes[0].routeId, 'T2'); // within limits first
});

test('restoration: newly interrupted apart from already without power; reconnectable split by modeled limits; routes not combined', () => {
  const r = twin({ capB: 1000, demandL4: 100 }).restoration('TX-A');
  assert.deepEqual(r.newlyInterrupted.sort(), ['L1', 'L1b', 'L2']);
  assert.deepEqual(r.alreadyWithoutPower, ['L5']);
  assert.deepEqual(r.segments.restorableWithinLimits, ['L2']);
  assert.deepEqual(r.segments.reconnectableNeedsValidation.sort(), ['L1', 'L1b']);
  assert.deepEqual(r.segments.notReconnectable, []);
  assert.equal(r.interruptedDemand.text, '800 kW');
  assert.match(r.notes.join(' '), /routes are not combined/);
  // A consumer that recovers its supply is not counted as already without power once its report clears.
  assert.deepEqual(twin({ reportedL5: false }).restoration('TX-A').alreadyWithoutPower, []);
});

test('backup: preventive redistribution (source in service) and emergency restoration are separate strategies', () => {
  const b = twin({ capB: 1000, demandL4: 100 }).backup('TX-A');
  assert.deepEqual(b.preventive.receivers, ['TX-B']);
  assert.deepEqual(b.preventive.withinLimits, ['T2']);
  assert.ok(b.preventive.blockers.includes('PARALLEL_OPERATION'));
  assert.equal(b.emergency.kind, 'RESTORATION');
  assert.deepEqual(b.emergency.segments.restorableWithinLimits, ['L2']);
});

test('simulate: before and after on one route; whole groups only; a hypothetical MVA load needs a power factor; virtual only', () => {
  const la = twin({ capB: 1000, demandL4: 100 });
  const s = la.simulate('TX-A', 'TX-B', 'T2', { sourceLoad: { value: 1.2, unit: 'MW' } });
  assert.equal(s.valid, true);
  assert.deepEqual([s.source.beforeW, s.source.afterW, s.source.beforeKind], [1.2e6, 0.9e6, 'user']);
  assert.deepEqual([s.source.beforePct, s.source.afterPct], [120, 90]);
  assert.deepEqual([s.receiving.beforeW, s.receiving.afterW, s.receiving.afterPct], [600e3, 900e3, 90]);
  assert.deepEqual(s.transferred.consumers, ['L2']);
  assert.match(s.notes.join(' '), /nothing is sent to SCADA/);
  const needsPf = la.simulate('TX-A', 'TX-B', 'T2', { sourceLoad: { value: 1.35, unit: 'MVA' } });
  assert.deepEqual([needsPf.valid, needsPf.needs], [false, 'powerFactor']);
  assert.equal(la.simulate('TX-A', 'TX-B', 'T2', { sourceLoad: { value: 1.35, unit: 'MVA' }, pf: 0.8 }).source.beforeW, 1.08e6);
  const bad = la.simulate('TX-A', 'TX-B', 'NOPE');
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.routes.sort(), ['T1', 'T2']);
  // Over the limit after the transfer: a violation, whatever else holds.
  assert.equal(la.simulate('TX-A', 'TX-B', 'T1').violations[0].id, 'TX-B');
});

test('compare: every route simulated; sorted by violations, then consumers; nothing called recommended or safe', () => {
  const c = twin({ capB: 1000, demandL4: 100 }).compare('TX-A', 'TX-B', { scenario: TRANSFER_SCENARIO.FAILURE });
  assert.deepEqual(c.rows.map(r => [r.routeId, r.violations]), [['T2', 0], ['T1', 1]]);
  assert.deepEqual(twin({ capB: 1000, demandL4: 100 }).compare('TX-A', 'TX-B', { scenario: TRANSFER_SCENARIO.FAILURE, sortBy: 'consumers' }).rows.map(r => r.routeId), ['T1', 'T2']);
  assert.doesNotMatch(JSON.stringify(c), /"(recommended|safe)"/i);
  assert.match(c.notes[0], /No option is recommended or called safe/);
});

test('reported status: a degraded transformer is a restriction; feasibility is then not established', () => {
  const t = twin({ demandL4: 100, statusOf: id => (id === 'TX-B' ? { status: 'DEGRADED', flag: 'Overheating', source: 'REPORTED' } : null) }).transferBetween('TX-A', 'TX-B', { scenario: TRANSFER_SCENARIO.PLANNED_OUTAGE });
  assert.deepEqual(t.restrictions.map(r => [r.id, r.status.status]), [['TX-B', 'DEGRADED']]);
  assert.equal(t.feasibilityEstablished, false);
});

// ---- the Claude tools over the engine ----

function tools(o = {}) {
  const la = twin({ capB: 1000, demandL4: 100, ...o });
  const saved = new Map();
  const t = createTwinTools({
    network: la.network, statusOf: () => null, alerts: () => [], zoneOf: () => null, area: () => null, facilities: () => ({ facilities: [], substations: [] }),
    electrical: Object.assign(la, { base: () => null }),
    analyses: { save: x => { const id = `E${saved.size + 1}`; saved.set(id, x); return id; }, has: id => saved.has(id) },
  });
  return { t, saved };
}

test('electrical tools: results come from the engine and are saved for the card; inputs are validated; a transfer is never an outage', async () => {
  const { t, saved } = tools();
  const cap = await t.run('get_transformer_capacity', { assetId: 'TX-A' });
  assert.equal(cap.ok, true, JSON.stringify(cap.error));
  assert.equal(cap.result.analysisId, 'E1');
  assert.equal(cap.result.rated.text, '1.2 MVA');
  assert.equal(saved.get('E1').tool, 'capacity');
  const ov = await t.run('assess_overload', { assetId: 'TX-A', load: { value: 1.35, unit: 'MVA' } });
  assert.equal(ov.result.vsRating.pct, 112.5);
  assert.equal((await t.run('assess_overload', { assetId: 'TX-A', load: { value: 1.35, unit: 'GW' } })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await t.run('assess_overload', { assetId: 'TX-A', load: { value: 1, unit: 'MVA' }, documentedLimit: { value: 1, unit: 'MVA' } })).error.code, 'INVALID_ARGUMENTS');
  assert.equal((await t.run('get_transformer_capacity', { assetId: 'TX-A', powerFactor: 1.4 })).error.code, 'INVALID_ARGUMENTS');
  // Between two transformers: both directions, preventive by default.
  const tr = (await t.run('analyse_load_transfer', { fromId: 'TX-A', toId: 'TX-B' })).result;
  assert.equal(tr.kind, 'LOAD_TRANSFER_ANALYSIS');
  assert.equal(tr.scenario, 'BOTH_OPERATIONAL');
  assert.equal(tr.directions.length, 2);
  assert.equal((await t.run('analyse_load_transfer', { fromId: 'TX-A', toId: 'TX-A' })).error.code, 'SAME_ASSET');
  assert.equal((await t.run('analyse_load_transfer', { fromId: 'TX-A', toId: 'TX-Z' })).error.code, 'UNKNOWN_ASSET');
  const one = (await t.run('analyse_load_transfer', { fromId: 'TX-A', toId: 'TX-B', scenario: 'FAILURE', oneDirection: true })).result;
  assert.equal(one.kind, 'LOAD_TRANSFER_DIRECTION');
  const b = (await t.run('analyse_backup_supply', { assetId: 'TX-A' })).result;
  assert.ok(b.preventive && b.emergency);
  const sim = (await t.run('simulate_load_transfer', { fromId: 'TX-A', toId: 'TX-B', routeId: 'T2', sourceLoad: { value: 1.2, unit: 'MW' } })).result;
  assert.equal(sim.source.afterW, 900e3);
  const cmp = (await t.run('compare_transfer_options', { fromId: 'TX-A', scenario: 'FAILURE' })).result;
  assert.deepEqual(cmp.rows.map(r => r.routeId), ['T2', 'T1']);
  // The final answer keeps a known analysis only.
  assert.equal(t.checkFinal('give_answer', { message: 'x', analysisId: 'E1' }).value.analysisId, 'E1');
  assert.equal(t.checkFinal('give_answer', { message: 'x', analysisId: 'E99' }).value.analysisId, null);
  // Without the engine: said, not invented.
  const none = createTwinTools({ network: twin().network, statusOf: () => null, alerts: () => [], zoneOf: () => null, area: () => null, facilities: () => ({ facilities: [], substations: [] }) });
  assert.equal((await none.run('get_transformer_capacity', { assetId: 'TX-A' })).error.code, 'UNSUPPORTED');
});

// ---- the cards (electrical/cards.js) and the interpretation note ----
import { analysisSummary, electricalCardHtml, gaugeHtml } from '../src/ifcSpatial/electrical/cards.js';
import { materialRewrite } from '../src/ifcSpatial/askInterpret.js';

test('cards: every analysis renders from the engine result, without undefined or NaN; warnings stay visible; nothing called recommended', () => {
  const la = twin({ capB: 1000, demandL4: 100 });
  const recs = [
    ['capacity', la.capacity('TX-A')], ['capacity', la.capacity('L1')],
    ['overload', la.overload('TX-A', { load: { value: 1.35, unit: 'MVA' } }), { load: { value: 1.35, unit: 'MVA' } }],
    ['transfer', la.transferBetween('TX-A', 'TX-B')], ['transfer', la.transfer('TX-A', null, { scenario: 'FAILURE' })],
    ['backup', la.backup('TX-A')], ['simulation', la.simulate('TX-A', 'TX-B', 'T1')], ['simulation', la.simulate('TX-A', 'TX-B', 'NOPE')],
    ['comparison', la.compare('TX-A', null, { scenario: 'FAILURE' })],
  ].map(([tool, result, params = {}], i) => ({ id: `E${i + 1}`, tool, params, result, ui: {} }));
  for (const rec of recs) {
    const html = electricalCardHtml(rec, { routes: ['T1', 'T2'] });
    assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/, `${rec.result.kind}: ${html.match(/.{40}(undefined|NaN|\[object Object\]).{40}/)?.[0]}`);
    assert.match(html, new RegExp(`data-el-card="${rec.id}"`));
    assert.doesNotMatch(html.replace(/No option is recommended or called safe/g, ''), /\b(recommended|safe to)\b/i);
    assert.ok(analysisSummary(rec).length > 10);
  }
  const [cap, noCap, over, pair, , backup, sim] = recs.map(r => electricalCardHtml(r, { routes: ['T1', 'T2'] }));
  assert.match(cap, /Model-estimated utilisation/);
  assert.match(cap, /Measured load<\/span><b>Unavailable/);
  assert.match(noCap, /tw-el-gauge is-neutral/); // no capacity: a neutral gauge, never 0%
  assert.match(over, /Nameplate rating exceeded/);
  assert.match(over, /data-el-input="load"/);
  assert.match(over, /not a validated thermal simulation/);
  assert.match(pair, /TX-A ⇄ TX-B/);
  assert.match(pair, /data-el-act="scenario" data-scenario="PLANNED_OUTAGE"/);
  assert.match(pair, /would parallel/); // the blocker of the selected route, without opening anything
  assert.match(backup, /A · Prevent overload/);
  assert.match(backup, /B · Restore after failure/);
  assert.match(backup, /not a restoration plan/); // T1 overloads TX-B
  assert.match(sim, /Capacity violations<\/span><b>1/);
  // A value is escaped wherever it comes from.
  const evil = { id: 'E9', tool: 'capacity', params: {}, result: { ...la.capacity('TX-A'), name: '<img src=x onerror=alert(1)>' }, ui: {} };
  assert.doesNotMatch(electricalCardHtml(evil), /<img src=x/);
  assert.match(gaugeHtml({ value: 112.5, label: 'x' }), /is-bad/);
  assert.match(gaugeHtml({ neutral: true, label: 'Live loading unavailable' }), /—/);
});

test('interpretation note: shown when the reading resolved an asset, a scope or a number; not for a rephrasing', () => {
  assert.equal(materialRewrite('how loaded is it?', 'How loaded is TX-M1?'), true);
  assert.equal(materialRewrite('what about here', 'Which assets in the selected area are degraded?'), true);
  assert.equal(materialRewrite('what if it goes higher', 'What if TX-M1 reaches 13.5 MVA?'), true);
  assert.equal(materialRewrite('which cranes are broken', 'Which cranes have no power or are degraded?'), false);
  assert.equal(materialRewrite('How much load can TX-M1 handle?', 'What is the capacity of TX-M1?'), false);
});

// ---- reports of an analysis (server/ifcSpatial/reports/electricalSnapshot.mjs and the generators) ----
import ExcelJS from 'exceljs';
import { extractPdfText } from '../server/ifcSpatial/docExtract.mjs';
import { analysisSections, buildElectricalSnapshot, cleanAnalysis } from '../server/ifcSpatial/reports/electricalSnapshot.mjs';
import { renderReportPdf } from '../server/ifcSpatial/reports/pdfReport.mjs';
import { renderRegisterXlsx } from '../server/ifcSpatial/reports/xlsxRegister.mjs';
import { draftEmail } from '../server/ifcSpatial/reports/emailDraft.mjs';
import { validateReportBody } from '../server/ifcSpatial/reports/service.mjs';

const snapOf = (result, { illustrative = false, tool = 'transfer' } = {}) => buildElectricalSnapshot({
  reportId: 'RPT-20261201-aaaaaaaa', request: { question: 'Prepare a report of this analysis', kind: 'ELECTRICAL', types: ['TRANSFORMER'], typeLabels: [], outputs: { pdf: true, xlsx: true, email: true },
    analysis: { analysisId: 'E3', tool, params: {}, result: cleanAnalysis(JSON.parse(JSON.stringify(result))), calculatedAt: '2026-12-01T10:00:00.000Z' }, illustrative },
  project: { id: 'p', name: 'Seagirt Electrical Digital Twin POC' }, model: { fileName: 'seagirt.ifc', versionNumber: 3 }, now: Date.parse('2026-12-01T10:05:00Z') });

test('electrical report: the snapshot keeps the analysis as calculated; PDF, workbook and email are drawn from the same sections', async () => {
  const la = twin({ capB: 1000, demandL4: 100 });
  const snap = snapOf(la.transferBetween('TX-A', 'TX-B'), { illustrative: true });
  assert.equal(snap.kind, 'ELECTRICAL');
  assert.equal(snap.names.reportTitle, 'TX-A and TX-B Load Transfer Analysis');
  assert.match(snap.electrical.headline, /^Transfer routes exist between TX-A and TX-B/);
  assert.deepEqual(snap.electrical.assetIds.sort(), ['TX-A', 'TX-B']);
  assert.ok(snap.electrical.sections.some(s => s.title === 'Transfer routes TX-A → TX-B' && s.rows.some(r => r[0] === 'T1' && r[5] === 'Overload')));
  const pdf = (await extractPdfText(await renderReportPdf(snap))).pages.flatMap(p => p.lines.map(l => l.cells.map(c => c.text).join(' '))).join('\n');
  assert.match(pdf, /Load Transfer Analysis/);
  assert.match(pdf, /ILLUSTRATIVE REPORT/);
  assert.match(pdf, /illustrative demonstration model/);
  assert.match(pdf, /Transfer routes TX-A → TX-B|Transfer routes TX-A/);
  assert.match(pdf, /Engineering validation/);
  assert.match(pdf, /Required/);
  assert.match(pdf, /No live \(SCADA\) measurements/);
  assert.match(pdf, /not recalculated/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await renderRegisterXlsx(snap));
  assert.deepEqual(wb.worksheets.map(w => w.name).slice(0, 2), ['Summary', 'Key Figures']);
  assert.ok(wb.worksheets.some(w => /^Transfer routes TX-A to TX-B/.test(w.name)));
  assert.ok(wb.getWorksheet('Notes').rowCount > 3);
  const mail = draftEmail(snap, { recipientGroup: 'Electrical Maintenance Team', attachments: [{ artifactId: 'a1', filename: 'x.pdf' }] });
  assert.match(mail.subject, /Load Transfer Analysis/);
  assert.match(mail.body, /Transfer routes exist between TX-A and TX-B/);
  assert.match(mail.body, /need engineering validation/);
  assert.match(mail.body, /illustrative demonstration model/);
  assert.doesNotMatch(mail.body, /inspection records/);
  assert.deepEqual(mail.to, []); // no address invented for the group
  const short = draftEmail(snap, { style: 'short' });
  assert.ok(short.body.length < mail.body.length);
});

test('electrical report: every analysis kind has sections and renders; the request is validated and bounded', async () => {
  const la = twin({ capB: 1000, demandL4: 100 });
  for (const r of [la.capacity('TX-A'), la.overload('TX-A', { load: { value: 1.35, unit: 'MVA' } }), la.backup('TX-A'), la.simulate('TX-A', 'TX-B', 'T2'), la.compare('TX-A', null, { scenario: 'FAILURE' }), la.transfer('TX-A', null)]) {
    const snap = snapOf(r);
    assert.ok(analysisSections(snap.electrical.result).length >= 1, r.kind);
    const pdf = await renderReportPdf(snap);
    assert.ok(pdf.length > 1000, r.kind);
    assert.ok((await renderRegisterXlsx(snap)).length > 1000, r.kind);
    assert.doesNotMatch(JSON.stringify(snap.electrical.sections), /undefined|NaN/, r.kind);
  }
  const ok = validateReportBody({ request: { kind: 'ELECTRICAL', types: ['TRANSFORMER'], outputs: { pdf: true }, analysis: { analysisId: 'E1', tool: 'capacity', params: {}, result: la.capacity('TX-A') } }, assets: [] });
  assert.equal(ok.request.kind, 'ELECTRICAL');
  assert.equal(ok.request.analysis.result.kind, 'TRANSFORMER_CAPACITY');
  assert.throws(() => validateReportBody({ request: { kind: 'ELECTRICAL', types: ['TRANSFORMER'] }, assets: [] }), /needs the analysis/);
  assert.throws(() => validateReportBody({ request: { kind: 'ELECTRICAL', types: ['TRANSFORMER'], analysis: { result: { kind: 'SOMETHING' } } }, assets: [] }), /needs the analysis/);
  assert.throws(() => validateReportBody({ request: { kind: 'ELECTRICAL', types: ['TRANSFORMER'], analysis: { result: { kind: 'TRANSFORMER_CAPACITY', blob: 'x'.repeat(500_000) } } }, assets: [] }), /too large/);
  // Only plain data survives: functions, odd keys, long strings and deep nesting are dropped or cut.
  const c = cleanAnalysis({ a: 'x'.repeat(1000), 'bad key': 1, f: () => 1, n: Infinity, deep: { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: 1 } } } } } } } } } } });
  assert.equal(c.a.length, 400);
  assert.equal(c['bad key'], undefined);
  assert.equal(c.f, null);
  assert.equal(c.n, null);
});
