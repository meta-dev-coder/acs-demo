/**
 * The readiness engine over the Riverside sample records (the same rows the sample registers carry), and over small
 * variations of them. Covers the Phase 2 acceptance checks for counts, ACT-105, upstream double counting, unknown
 * evidence, recalculation and the Phase 4 CL-042 closure fixture.
 */
import { strict as assert } from 'node:assert';
import test from 'node:test';
import { REGISTERS } from '../src/model/schema.js';
import { assessReadiness } from '../src/model/readiness.js';
import { PERSPECTIVES } from '../src/model/perspectives.js';
import { indexRecords } from '../src/model/readiness.js';
import { deliveryProgress, deliveryState } from '../src/model/reconcile.js';
import { SAMPLE_ROWS } from '../scenario/riverside.mjs';

const baseline = (patch = rows => rows) => REGISTERS.flatMap(register => patch(structuredClone(SAMPLE_ROWS[register.id]), register.id)
  .map(row => ({ ...row, kind: register.kind, _meta: { provenance: 'SYNTHETIC_DEMO', register: register.id, importedAt: '2026-12-12T08:00:00Z' } })));
const assess = records => assessReadiness(records, { assessmentDate: '2026-12-12' });
const act = (result, id) => result.activities.find(a => a.activityId === id);
const withRow = (registerId, id, change) => baseline((rows, reg) => (reg === registerId ? rows.map(r => (r.id === id ? { ...r, ...change } : r)) : rows));

/** CL-042 verified closed WITH the full verification evidence (Phase 4 fixture; not part of the baseline). */
const CL042_VERIFIED = { status: 'Verified closed', evidenceStatus: 'Verified', agreedCorrection: 'Tray dropped 300 mm under duct (approved by electrical design lead)',
  revisedModelRef: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc V2', rerunResult: 'Rerun of Tray vs Duct test: CL-042 not reported', verifiedBy: 'BIM coordinator (SuperDNA)', verifiedOn: '2026-12-13' };

test('baseline: 24 activities in the look-ahead, 16 pass, 5 at risk, 3 blocked — computed, not configured', () => {
  const r = assess(baseline());
  assert.deepEqual(r.summary, { activities: 24, PASSES: 16, AT_RISK: 5, BLOCKED: 3, INSUFFICIENT_EVIDENCE: 0 });
  assert.equal(r.windowStart, '2026-12-12');
  assert.equal(r.windowEnd, '2027-01-22');
  assert.deepEqual(r.activities.filter(a => a.status === 'BLOCKED').map(a => a.activityId).sort(), ['ACT-105', 'ACT-115', 'ACT-118']);
});

test('ACT-105 has exactly the seven direct outstanding prerequisites of the scenario', () => {
  const a = act(assess(baseline()), 'ACT-105');
  assert.equal(a.status, 'BLOCKED');
  assert.equal(a.directBlockerCount, 7);
  assert.deepEqual(a.prerequisites.filter(p => p.classification === 'blocker').map(p => p.refId).sort(), ['CL-042', 'CL-043', 'CL-044', 'DEL-025', 'PO-101', 'RV-021', 'RV-022']);
  for (const field of ['activityId', 'status', 'directBlockerCount', 'riskCount', 'unknownCount', 'explanation', 'requiredAction', 'responsibleOwner', 'requiredBy', 'evidenceSources', 'lastUpdated', 'affectedSuccessors']) {
    assert.ok(a[field] !== undefined, `assessment returns ${field}`);
  }
  assert.equal(a.prerequisites.find(p => p.refId === 'PO-101').recoveryDate, '2026-12-18');
});

test('the upstream chain behind DEL-025 is reported, not counted as extra blockers', () => {
  const a = act(assess(baseline()), 'ACT-105');
  const del = a.prerequisites.find(p => p.refId === 'DEL-025');
  assert.deepEqual(del.upstream.map(n => n.id), ['DI-001', 'DI-002', 'DI-003']);
  assert.equal(a.directBlockerCount, 7, 'missing mechanical schedule, load calculation and equipment selection are not blockers 8–10');
  assert.ok(!a.prerequisites.some(p => p.refId.startsWith('DI-')));
});

test('downstream: the ceiling closure stays exposed while ACT-105 is not ready; no delay in days is invented', () => {
  const r = assess(baseline());
  const a = act(r, 'ACT-105');
  assert.deepEqual(a.affectedSuccessors.map(s => s.activityId), ['ACT-110']);
  assert.equal(a.affectedSuccessors[0].milestone, true);
  assert.equal(act(r, 'ACT-110').status, 'AT_RISK');
  assert.ok(!('delayDays' in a));
});

test('unknown evidence never passes: a missing record or a missing status makes the activity insufficient evidence', () => {
  const noRecord = assess(baseline((rows, reg) => (reg === 'procurement' ? rows.filter(r => r.id !== 'PO-102') : rows)));
  const a = act(noRecord, 'ACT-104');
  assert.equal(a.status, 'INSUFFICIENT_EVIDENCE');
  assert.equal(a.prerequisites[0].classification, 'unknown');
  const noStatus = assess(withRow('reviews', 'RV-012', { status: undefined }));
  assert.equal(act(noStatus, 'ACT-102').status, 'INSUFFICIENT_EVIDENCE');
  const unknownAcceptance = assess(withRow('midp', 'DEL-011', { acceptance: 'Unknown' }));
  assert.equal(act(unknownAcceptance, 'ACT-101').status, 'INSUFFICIENT_EVIDENCE');
});

test('an activity with no configured checks is not passing', () => {
  const r = assess(baseline((rows, reg) => (reg === 'prerequisites' ? rows.filter(r => r.activityId !== 'ACT-108') : rows)));
  assert.equal(act(r, 'ACT-108').status, 'INSUFFICIENT_EVIDENCE');
});

test('changing a prerequisite recalculates the affected activities', () => {
  const delivered = assess(withRow('procurement', 'PO-101', { status: 'Delivered', deliveredOn: '2026-12-12' }));
  assert.equal(act(delivered, 'ACT-105').directBlockerCount, 6);
  const tooLate = assess(withRow('procurement', 'PO-108', { forecastDelivery: '2027-01-14' }));
  assert.equal(act(tooLate, 'ACT-120').status, 'BLOCKED', 'a forecast after the required date less the margin blocks');
  const promised = assess(withRow('reviews', 'RV-021', { promisedDecisionDate: '2026-12-13' }));
  assert.equal(act(promised, 'ACT-105').directBlockerCount, 6);
  assert.equal(act(promised, 'ACT-105').riskCount, 1, 'a credible recovery path turns the blocker into a risk');
});

test('Phase 4 fixture: verified CL-042 closure leaves six blockers; ACT-105 stays blocked and the successor exposed', () => {
  const r = assess(withRow('issues', 'CL-042', CL042_VERIFIED));
  const a = act(r, 'ACT-105');
  assert.equal(a.directBlockerCount, 6);
  assert.equal(a.prerequisites.find(p => p.refId === 'CL-042').classification, 'passed');
  assert.equal(a.prerequisites.find(p => p.refId === 'CL-043').classification, 'blocker');
  assert.equal(a.prerequisites.find(p => p.refId === 'CL-044').classification, 'blocker');
  assert.equal(a.status, 'BLOCKED');
  assert.deepEqual(a.affectedSuccessors.map(s => s.activityId), ['ACT-110']);
});

test('missing verification evidence prevents closure, whatever the status says', () => {
  for (const missing of ['agreedCorrection', 'revisedModelRef', 'rerunResult', 'verifiedBy']) {
    const r = assess(withRow('issues', 'CL-042', { ...CL042_VERIFIED, [missing]: undefined }));
    assert.equal(act(r, 'ACT-105').directBlockerCount, 7, `without ${missing}`);
  }
  const synthetic = assess(withRow('issues', 'CL-042', { ...CL042_VERIFIED, evidenceStatus: 'Synthetic – unverified' }));
  assert.equal(act(synthetic, 'ACT-105').directBlockerCount, 7, 'synthetic evidence is not verified evidence');
});

test('the baseline CL-042 is synthetic and unverified', () => {
  const cl042 = SAMPLE_ROWS.issues.find(i => i.id === 'CL-042');
  assert.equal(cl042.status, 'Open');
  assert.equal(cl042.evidenceStatus, 'Synthetic – unverified');
  assert.equal(cl042.elementGuids, undefined, 'no IFC GUIDs are invented for it');
});

test('the latest ACC version is never authorisation; a review or recorded acceptance is', () => {
  const del071 = SAMPLE_ROWS.midp.find(d => d.id === 'DEL-071');
  const file = { itemId: 'i1', itemName: del071.expectedFileName, versionNumber: 1, cdeState: 'WIP' };
  assert.equal(deliveryState(del071, [], file).state, 'authorisation_unknown');
  assert.equal(deliveryState(del071, [], null).state, 'expected');
  const del025 = SAMPLE_ROWS.midp.find(d => d.id === 'DEL-025');
  const state = deliveryState(del025, [], { itemId: 'ele', itemName: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc', versionNumber: 1, cdeState: 'WIP' });
  assert.equal(state.state, 'expected', 'a working IFC in ACC is not DEL-025 delivered');
  assert.match(state.note, /not.*submission|no submission/i);
  const reviews = SAMPLE_ROWS.reviews.map(r => ({ ...r }));
  assert.equal(deliveryState(SAMPLE_ROWS.midp.find(d => d.id === 'DEL-021'), reviews, null).state, 'under_review');
  assert.equal(deliveryState(SAMPLE_ROWS.midp.find(d => d.id === 'DEL-013'), reviews, null).state, 'authorised', 'P05 approved; superseded P04 ignored');
  assert.equal(deliveryProgress(del025, 'expected', { assessmentDate: '2026-12-12' }), 'late');
});

test('the seven role perspectives read the same assessment', () => {
  const records = baseline();
  const assessment = assess(records);
  const db = indexRecords(records);
  const delivery = [...db.deliverable.values()].map(d => ({ ...d, ...deliveryState(d, [...db.review.values()], null), progress: 'on_track' }));
  const views = Object.fromEntries(Object.entries(PERSPECTIVES).map(([role, fn]) => [role, fn({ db, assessment, delivery })]));
  assert.equal(Object.keys(views).length, 7);
  assert.equal(views['project-manager'].activities.find(a => a.activityId === 'ACT-105').directBlockerCount, 7);
  assert.deepEqual(views['project-manager'].activities.find(a => a.activityId === 'ACT-105').exposedMilestones, ['ACT-110']);
  assert.deepEqual(views['bim-coordinator'].issues.slice(0, 3).map(i => i.id), ['CL-042', 'CL-043', 'CL-044']);
  assert.ok(views['document-controller'].reviewQueue.some(r => r.id === 'RV-021' && r.blocks.includes('ACT-105')));
  assert.ok(views['design-engineer'].inputs.find(i => i.id === 'DI-003').feeds.includes('DEL-025'));
  assert.ok(views['bim-modeller'].blocked.some(t => t.id === 'MT-011'));
  assert.ok(views['bim-modeller'].ready.some(t => t.id === 'MT-013'));
  assert.ok(views['information-manager'].deliverables.find(d => d.id === 'DEL-025').threatens.includes('ACT-105'));
  assert.ok(views['bim-manager'].findings.find(f => f.id === 'AF-007').blocks.includes('ACT-118'));
});
