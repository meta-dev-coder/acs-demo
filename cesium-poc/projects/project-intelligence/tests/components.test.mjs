/** The reusable UI components format the engine's output; they never compute readiness themselves. */
import { strict as assert } from 'node:assert';
import test from 'node:test';
import { REGISTERS } from '../src/model/schema.js';
import { assessReadiness } from '../src/model/readiness.js';
import { SAMPLE_ROWS } from '../scenario/riverside.mjs';
import { dependencyChain, emptyState, prioritise, priorityList, readinessKpis, statusPill, weeklyTimeline } from '../src/ui/components.js';

const records = REGISTERS.flatMap(r => SAMPLE_ROWS[r.id].map(row => ({ ...row, kind: r.kind, _meta: { provenance: 'SYNTHETIC_DEMO' } })));
const a = assessReadiness(records, { assessmentDate: '2026-12-12' });

test('priorities: blocked first by most blockers, then at risk by risks and date; passing activities excluded', () => {
  const order = prioritise(a.activities).map(x => x.activityId);
  assert.deepEqual(order.slice(0, 3), ['ACT-105', 'ACT-115', 'ACT-118']);
  assert.equal(order.length, 8);
  assert.ok(!order.some(id => a.activities.find(x => x.activityId === id).status === 'PASSES'));
});

test('the priority list focuses ACT-105 with its blockers, owner, next action and exposure', () => {
  const html = priorityList(a.activities);
  assert.match(html, /ACT-105/);
  assert.match(html, /7 blockers/);
  assert.match(html, /Electrical package manager/);
  assert.match(html, /Next action:/);
  assert.match(html, /Exposes:.*Level 2 ceiling closure/);
});

test('the weekly timeline buckets every look-ahead activity exactly once', () => {
  const html = weeklyTimeline(a);
  const totals = [...html.matchAll(/<b>(\d+)<\/b>W\d/g)].map(m => Number(m[1]));
  assert.equal(totals.length, 6);
  assert.equal(totals.reduce((s, n) => s + n, 0), 24);
});

test('KPI cards show the engine summary with shares', () => {
  const html = readinessKpis(a.summary);
  for (const [value, share] of [['16', '66.7%'], ['5', '20.8%'], ['3', '12.5%']]) { assert.match(html, new RegExp(`>${value}<`)); assert.match(html, new RegExp(share.replace('.', '\\.'))); }
  assert.match(readinessKpis(null), />—</, 'no data shows a dash, not zero');
});

test('status, chain and empty states are escaped and labelled', () => {
  assert.match(statusPill('BLOCKED'), /Blocked/);
  assert.match(dependencyChain([{ title: '<x>', kind: 'target' }]), /&lt;x&gt;/);
  assert.match(emptyState({ title: 'Nothing', text: 'a & b' }), /a &amp; b/);
});
