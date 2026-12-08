/**
 * MIDP ↔ ACC reconciliation: what state each expected deliverable is in, from evidence only.
 *
 * Authorisation is never inferred from a file existing in ACC, from the folder it is in, or from it being the latest
 * version. It comes from a review record that authorises a revision for its intended use, or from a recorded
 * acceptance in the MIDP. A file in ACC without either is "Authorisation unknown".
 */
import { DEFAULT_RULES } from './rules.js';
import { toDay } from './readiness.js';

export const DELIVERY_STATE = Object.freeze({
  EXPECTED: 'expected', SUBMITTED: 'submitted', UNDER_REVIEW: 'under_review', RETURNED: 'returned',
  AUTHORISED: 'authorised', SUPERSEDED: 'superseded', AUTHORISATION_UNKNOWN: 'authorisation_unknown',
});
export const DELIVERY_LABEL = Object.freeze({
  expected: 'Expected – not submitted', submitted: 'Submitted', under_review: 'Under review', returned: 'Returned',
  authorised: 'Authorised for intended use', superseded: 'Superseded', authorisation_unknown: 'Authorisation unknown',
});

const revisionOrder = rev => { const m = /(\d+)/.exec(String(rev ?? '')); return m ? Number(m[1]) : 0; };

/** The delivery state of one deliverable, with the evidence it rests on. */
export function deliveryState(deliverable, reviews, fileMapping, { rules = DEFAULT_RULES } = {}) {
  const own = reviews.filter(r => r.deliverableId === deliverable.id).sort((a, b) => revisionOrder(b.revision) - revisionOrder(a.revision));
  const current = own.find(r => r.status !== 'Superseded') ?? own[0] ?? null;
  const evidence = [];
  if (current) evidence.push({ kind: 'review', id: current.id, text: `${current.documentNumber} ${current.revision}: ${current.status}`, provenance: current._meta?.provenance });
  if (deliverable.acceptance && deliverable.acceptance !== 'Unknown') evidence.push({ kind: 'midp', id: deliverable.id, text: `MIDP acceptance: ${deliverable.acceptance}`, provenance: deliverable._meta?.provenance });
  if (fileMapping) evidence.push({ kind: 'acc', id: fileMapping.itemId, text: `ACC file ${fileMapping.itemName} V${fileMapping.versionNumber ?? '?'} (exists in ACC; not evidence of authorisation)`, provenance: 'LIVE_ACC' });

  let state;
  if (current && rules.authorisingReviewStatuses.includes(current.status)) state = DELIVERY_STATE.AUTHORISED;
  else if (current?.status === 'Superseded') state = DELIVERY_STATE.SUPERSEDED;
  else if (current?.status === 'Returned') state = DELIVERY_STATE.RETURNED;
  else if (current?.status === 'Pending approval') state = DELIVERY_STATE.UNDER_REVIEW;
  else if (current?.status === 'Not started') state = DELIVERY_STATE.SUBMITTED;
  else if (deliverable.acceptance === 'Accepted') state = DELIVERY_STATE.AUTHORISED;
  else if (deliverable.acceptance === 'Rejected') state = DELIVERY_STATE.RETURNED;
  else if (deliverable.acceptance === 'Submitted') state = DELIVERY_STATE.SUBMITTED;
  else if (deliverable.acceptance === 'Not submitted') state = DELIVERY_STATE.EXPECTED;
  else state = fileMapping ? DELIVERY_STATE.AUTHORISATION_UNKNOWN : DELIVERY_STATE.EXPECTED;

  const note = state === DELIVERY_STATE.EXPECTED && fileMapping
    ? `A working file exists in ACC (${fileMapping.cdeState ?? 'folder unknown'}), but no submission or acceptance is recorded.` : null;
  return { state, label: DELIVERY_LABEL[state], currentReview: current ? { id: current.id, revision: current.revision, status: current.status, reviewer: current.reviewer,
    promisedDecisionDate: current.promisedDecisionDate ?? null, acknowledgement: current.acknowledgement ?? null, supersededRecipients: current.supersededRecipients ?? null } : null,
  evidence, note };
}

/**
 * Plan versus actual, per deliverable: complete (authorised), late (not submitted or returned past its due date),
 * at risk (outstanding with a site need inside the assessment window and no recovery date that meets it), on track, or unknown.
 */
export function deliveryProgress(deliverable, state, { assessmentDate, windowEnd = null, rules = DEFAULT_RULES }) {
  const today = toDay(assessmentDate);
  const horizon = windowEnd ? toDay(windowEnd) + 1 : today + rules.lookaheadDays;
  if (state === DELIVERY_STATE.AUTHORISED) return 'complete';
  if (state === DELIVERY_STATE.AUTHORISATION_UNKNOWN) return 'unknown';
  const due = toDay(deliverable.dueDate), need = toDay(deliverable.siteNeedDate), promised = toDay(deliverable.promisedDate);
  if ([DELIVERY_STATE.EXPECTED, DELIVERY_STATE.RETURNED, DELIVERY_STATE.SUPERSEDED].includes(state) && due !== null && due < today) return 'late';
  if (need !== null && need < horizon && (promised === null || promised > need - rules.recoveryMarginDays)) return 'at_risk';
  return 'on_track';
}

/** Suggested ACC files for a deliverable: exact expected file name first, then the discipline's model for model deliverables. */
export function suggestFiles(deliverable, items) {
  const engineering = items.filter(item => item.kind !== 'Placeholder note');
  const out = [];
  if (deliverable.expectedFileName) {
    for (const item of engineering.filter(i => i.name.toLowerCase() === deliverable.expectedFileName.toLowerCase())) out.push({ item, basis: 'Exact expected file name', confidence: 'high' });
  }
  if (deliverable.type === 'Model') {
    for (const item of engineering.filter(i => i.kind === 'IFC model' && i.discipline === deliverable.discipline && i.primaryModel)) {
      if (!out.some(s => s.item.itemId === item.itemId)) out.push({ item, basis: `${deliverable.discipline} discipline model (whole building, not level-specific)`, confidence: 'possible' });
    }
  }
  return out;
}
