/**
 * Information Delivery: three SEPARATE dimensions of one deliverable, from the existing engines (labels only, no new
 * calculation). A deliverable can be under review, overdue and blocking construction at the same time.
 *
 *   lifecycle  the MIDP reconciliation state (/intel/delivery `state`, its own label): not submitted, submitted, under
 *              review, returned, authorised, unknown
 *   health     the reconciliation's progress (`progress`: complete, on_track, at_risk, late, unknown), stated with the
 *              dates it rests on: "Overdue N d" only after the planned submission date has passed, "Due today" on it,
 *              "Forecast late" when a promised date is after the site need (not overdue yet)
 *   impact     the readiness engine's prerequisite links (blocks / puts at risk an upcoming activity), else the
 *              documented related activities, else none
 */
import { esc } from './dom.js';
import { pill } from './components.js';

export const LIFECYCLE_TONE = { authorised: 'ok', under_review: 'warn', submitted: 'warn', expected: 'bad', returned: 'bad', superseded: 'unk', authorisation_unknown: 'unk' };
const days = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

export function lifecycle(d) {
  if (!d) return { key: 'unknown', label: 'Not in the MIDP', tone: 'unk' };
  return { key: d.state, label: d.label ?? d.state, tone: LIFECYCLE_TONE[d.state] ?? 'unk' };
}
export function health(d, asOf) {
  if (!d) return { key: 'unknown', label: 'Insufficient evidence', tone: 'unk' };
  const due = d.dueDate, open = d.state !== 'authorised';
  if (d.progress === 'complete') return { key: 'complete', label: 'Complete', tone: 'ok' };
  if (open && due && asOf && due < asOf && ['expected', 'returned'].includes(d.state)) return { key: 'overdue', label: `Overdue ${days(asOf, due)} d`, tone: 'bad' };
  if (open && due && asOf && due === asOf && d.state === 'expected') return { key: 'due_today', label: 'Due today', tone: 'warn' };
  if (open && d.promisedDate && d.siteNeedDate && d.promisedDate > d.siteNeedDate) return { key: 'forecast_late', label: 'Forecast late', tone: 'warn' };
  if (d.progress === 'late') return { key: 'late', label: 'Missing / late', tone: 'bad' };
  if (d.progress === 'at_risk') return { key: 'at_risk', label: 'At risk', tone: 'warn' };
  if (d.progress === 'on_track') return { key: 'on_track', label: 'On track', tone: 'ok' };
  return { key: 'unknown', label: 'Insufficient evidence', tone: 'unk' };
}
/** refId → [{ activityId, name, plannedStart, status, classification, gate }] from the readiness result (overview activities). */
export function impactIndex(activities) {
  const m = new Map();
  for (const a of activities ?? []) for (const p of a.prerequisites ?? []) {
    if (!['blocker', 'risk', 'unknown', 'pass'].includes(p.classification) && !p.refId) continue;
    (m.get(p.refId) ?? m.set(p.refId, []).get(p.refId)).push({ activityId: a.activityId, name: a.name, plannedStart: a.plannedStart, status: a.status, classification: p.classification, gate: p.gate });
  }
  return m;
}
export function impact(id, index, related = []) {
  const links = index?.get(id) ?? [];
  const block = links.filter(l => l.classification === 'blocker'), risk = links.filter(l => l.classification === 'risk' || l.classification === 'unknown');
  if (block.length) return { key: 'blocks', label: `Blocks ${block.map(l => l.activityId).join(', ')}`, tone: 'bad', links };
  if (risk.length) return { key: 'risk', label: `At risk: ${risk.map(l => l.activityId).join(', ')}`, tone: 'warn', links };
  if (links.length || related.length) return { key: 'related', label: `Related to ${[...new Set([...links.map(l => l.activityId), ...related])].join(', ')}`, tone: 'unk', links };
  return { key: 'none', label: 'No confirmed impact', tone: 'unk', links };
}
export const dimPill = x => (x.tone === 'unk' && x.key === 'none' ? `<span class="pi-muted pi-small">${esc(x.label)}</span>` : pill(x.tone, x.label));
