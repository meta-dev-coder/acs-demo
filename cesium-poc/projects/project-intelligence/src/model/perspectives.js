/**
 * Phase 3 preparation: the seven role perspectives as filtered views of the SAME records and the SAME readiness
 * assessment. No perspective computes readiness; each only selects and orders what assessReadiness() and
 * deliveryState() already produced, so every role sees identical counts for the same activity.
 */
import { STATUS } from './rules.js';
import { DELIVERY_STATE } from './reconcile.js';

const byStart = (a, b) => (a.plannedStart ?? '').localeCompare(b.plannedStart ?? '');
const linksTo = (assessment, kind, id) => assessment.activities.filter(a => a.prerequisites.some(p => p.kind === kind && p.refId === id)).map(a => a.activityId);

export const PERSPECTIVES = Object.freeze({
  'project-manager': ({ assessment }) => ({
    activities: assessment.activities.filter(a => a.status !== STATUS.PASSES).sort(byStart)
      .map(a => ({ activityId: a.activityId, name: a.name, status: a.status, directBlockerCount: a.directBlockerCount, riskCount: a.riskCount, requiredBy: a.requiredBy,
        exposedMilestones: (a.affectedSuccessors ?? []).filter(s => s.milestone).map(s => s.activityId), totalFloatDays: a.totalFloatDays })),
  }),
  'bim-manager': ({ db, assessment }) => ({
    findings: [...db.auditFinding.values()].map(f => ({ id: f.id, requirementId: f.requirementId, model: f.model, revision: f.revision, status: f.status,
      blocks: linksTo(assessment, 'auditFinding', f.id) })),
    modelDeliverables: [...db.deliverable.values()].filter(d => d.type === 'Model').map(d => ({ id: d.id, title: d.title, acceptance: d.acceptance })),
  }),
  'information-manager': ({ delivery, assessment }) => ({
    deliverables: delivery.filter(d => d.state !== DELIVERY_STATE.AUTHORISED).map(d => ({ id: d.id, title: d.title, state: d.state, progress: d.progress,
      dueDate: d.dueDate, siteNeedDate: d.siteNeedDate, promisedDate: d.promisedDate, threatens: linksTo(assessment, 'deliverable', d.id) })),
  }),
  'bim-coordinator': ({ db, assessment }) => ({
    issues: [...db.issue.values()].filter(i => i.status !== 'Verified closed').map(i => {
      const needed = assessment.activities.filter(a => a.prerequisites.some(p => p.kind === 'issue' && p.refId === i.id)).sort(byStart);
      return { id: i.id, title: i.title, severity: i.severity, status: i.status, evidenceStatus: i.evidenceStatus, firstNeededBy: needed[0]?.plannedStart ?? null, activities: needed.map(a => a.activityId) };
    }).sort((a, b) => (a.firstNeededBy ?? '9999').localeCompare(b.firstNeededBy ?? '9999') || ['High', 'Medium', 'Low'].indexOf(a.severity) - ['High', 'Medium', 'Low'].indexOf(b.severity)),
  }),
  'document-controller': ({ db, assessment }) => ({
    reviewQueue: [...db.review.values()].filter(r => ['Pending approval', 'Not started', 'Returned'].includes(r.status))
      .map(r => ({ id: r.id, documentNumber: r.documentNumber, revision: r.revision, status: r.status, reviewer: r.reviewer, requiredBy: r.requiredBy, blocks: linksTo(assessment, 'review', r.id) })),
    acknowledgementsMissing: [...db.review.values()].filter(r => r.acknowledgement === 'No').map(r => ({ id: r.id, documentNumber: r.documentNumber, revision: r.revision, supersededRecipients: r.supersededRecipients })),
  }),
  'design-engineer': ({ db }) => ({
    inputs: [...db.designInput.values()].filter(d => d.status !== 'Approved').map(d => ({ id: d.id, title: d.title, status: d.status, dependsOn: d.dependsOn ?? [],
      feeds: [...db.designInput.values(), ...db.deliverable.values()].filter(x => (x.dependsOn ?? []).includes(d.id)).map(x => x.id), approver: d.approver ?? null })),
  }),
  'bim-modeller': ({ db }) => {
    const satisfied = id => {
      const r = db.designInput.get(id) ?? db.issue.get(id) ?? db.review.get(id) ?? db.auditFinding.get(id);
      return Boolean(r) && (r.status === 'Approved' || r.status === 'Verified closed' || r.status === 'Cleared' || r.status?.startsWith('Approved'));
    };
    const tasks = [...db.modellingTask.values()].map(t => ({ id: t.id, title: t.title, status: t.status, waitingFor: (t.waitingFor ?? []).filter(id => !satisfied(id)) }));
    return { ready: tasks.filter(t => !t.waitingFor.length && !['Complete', 'Validated'].includes(t.status)), blocked: tasks.filter(t => t.waitingFor.length) };
  },
});
