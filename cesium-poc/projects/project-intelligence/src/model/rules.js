/**
 * Configured readiness rules. The engine (readiness.js) applies these and nothing else; changing a rule here changes
 * every assessment, every role view and every report consistently.
 *
 * Prerequisite result: PASSED · FAILED · PENDING · UNKNOWN · NOT_APPLICABLE.
 *   - PASSED needs positive evidence (an approval, an acceptance, a confirmed delivery, a verified closure).
 *   - A missing record or a missing status is UNKNOWN, never PASSED.
 * Classification of an outstanding (FAILED or PENDING) prerequisite:
 *   - BLOCKER: the gate is Mandatory and there is no committed recovery date that lands at least
 *     `recoveryMarginDays` before the required-by date (or the promised date has already passed).
 *   - RISK: the gate is Advisory, or a Mandatory prerequisite has a credible recovery path before its required-by date.
 * Activity: BLOCKED if any blocker · INSUFFICIENT_EVIDENCE if any unknown (or no configured checks) ·
 *   AT_RISK if any risk · PASSES (configured checks only — not permission to start work).
 */
export const PREREQ = Object.freeze({ PASSED: 'PASSED', FAILED: 'FAILED', PENDING: 'PENDING', UNKNOWN: 'UNKNOWN', NOT_APPLICABLE: 'NOT_APPLICABLE' });
export const CLASS = Object.freeze({ PASSED: 'passed', BLOCKER: 'blocker', RISK: 'risk', UNKNOWN: 'unknown', NOT_APPLICABLE: 'not_applicable' });
export const STATUS = Object.freeze({ PASSES: 'PASSES', AT_RISK: 'AT_RISK', BLOCKED: 'BLOCKED', INSUFFICIENT_EVIDENCE: 'INSUFFICIENT_EVIDENCE' });

export const STATUS_LABEL = Object.freeze({
  PASSES: 'Checks passed', AT_RISK: 'At risk', BLOCKED: 'Blocked', INSUFFICIENT_EVIDENCE: 'Insufficient evidence',
});

/**
 * Requirement categories. A Mandatory prerequisite in a PROTECTED category (contractual, engineering, safety) can never
 * be made advisory or out of scope by configuration: the engine keeps it Mandatory whatever a rule set says, and a
 * rule set that tries is refused when saved. Changing such a requirement means changing the source register itself.
 */
export const CATEGORIES = Object.freeze(['contractual', 'engineering', 'safety', 'quality', 'logistics', 'production', 'sequence']);
export const PROTECTED_CATEGORIES = Object.freeze(['contractual', 'engineering', 'safety']);

/**
 * Per prerequisite kind: its default category, the record states that count as positive evidence (`passStates`, the
 * project's choice) and the most a project may accept (`passCeiling`: configuration may tighten, never loosen beyond
 * it; "Unknown" is never in a ceiling), and the role answerable when a record names no owner.
 */
export const KIND_DEFAULTS = Object.freeze({
  review: Object.freeze({ category: 'contractual', passCeiling: Object.freeze(['Approved', 'Approved with comments']), responsibleRole: 'Document controller', team: 'Design team' }),
  deliverable: Object.freeze({ category: 'contractual', passCeiling: Object.freeze(['Accepted']), responsibleRole: 'Information manager', team: 'Design team' }),
  issue: Object.freeze({ category: 'engineering', passCeiling: Object.freeze(['Verified closed']), responsibleRole: 'BIM coordinator', team: 'BIM coordination' }),
  procurement: Object.freeze({ category: 'logistics', passCeiling: Object.freeze(['Delivered']), responsibleRole: 'Procurement lead', team: 'Procurement' }),
  designInput: Object.freeze({ category: 'engineering', passCeiling: Object.freeze(['Approved']), responsibleRole: 'Engineer of record', team: 'Engineering' }),
  auditFinding: Object.freeze({ category: 'quality', passCeiling: Object.freeze(['Cleared']), responsibleRole: 'BIM manager', team: 'BIM management' }),
  modellingTask: Object.freeze({ category: 'production', passCeiling: Object.freeze(['Validated', 'Complete']), responsibleRole: 'BIM manager', team: 'BIM production' }),
  activity: Object.freeze({ category: 'sequence', passCeiling: Object.freeze(['Checks passed']), responsibleRole: 'Project manager', team: 'Site management' }),
});
const DEFAULT_PASS = { review: ['Approved', 'Approved with comments'], deliverable: ['Accepted'], issue: ['Verified closed'], procurement: ['Delivered'], designInput: ['Approved'],
  auditFinding: ['Cleared'], modellingTask: ['Validated'], activity: ['Checks passed'] };

/** Gate policies: keep the register's gate, raise it to Mandatory, or lower a non-protected Mandatory gate to Advisory. */
export const GATE_POLICIES = Object.freeze(['as-mapped', 'Mandatory', 'Advisory']);
export const UNKNOWN_POLICIES = Object.freeze({ insufficient: 'Unknown evidence shows as insufficient evidence', block: 'Unknown evidence on a mandatory gate is a blocker' });
export const ALL_VERIFICATION_FIELDS = Object.freeze(['agreedCorrection', 'revisedModelRef', 'rerunResult', 'verifiedBy', 'verifiedOn']);
export const MIN_VERIFICATION_FIELDS = Object.freeze(['rerunResult', 'verifiedBy', 'verifiedOn']);

const defaultPolicies = () => Object.fromEntries(Object.keys(KIND_DEFAULTS).map(kind => [kind, {
  gate: 'as-mapped', disciplines: [], activityTypes: [], passStates: [...DEFAULT_PASS[kind]], responsibleRole: KIND_DEFAULTS[kind].responsibleRole, team: KIND_DEFAULTS[kind].team }]));

const list = v => (Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : []);

/** The platform's default rule set. A project's own rule set (versioned in the store) is normalised over it. */
export const DEFAULT_RULES = deepFreeze(normaliseRules({ id: 'platform-default', version: 0 }));

function deepFreeze(o) { for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v); return Object.freeze(o); }

/** A complete rule set from a partial one: defaults filled in, derived fields set. Does not validate (see validateRules). */
export function normaliseRules(input = {}) {
  const policies = defaultPolicies();
  for (const [kind, p] of Object.entries(input.policies ?? {})) {
    if (!policies[kind] || !p) continue;
    const d = policies[kind];
    policies[kind] = { gate: p.gate ?? d.gate, disciplines: list(p.disciplines ?? d.disciplines), activityTypes: list(p.activityTypes ?? d.activityTypes),
      passStates: p.passStates ? list(p.passStates) : d.passStates, responsibleRole: String(p.responsibleRole ?? d.responsibleRole).trim(), team: String(p.team ?? d.team).trim() };
  }
  const verificationFields = input.verificationFields ? list(input.verificationFields) : [...ALL_VERIFICATION_FIELDS];
  return {
    id: input.id ?? 'platform-default', version: input.version ?? 0,
    /** Default look-ahead length; the assessment context may choose another period. */
    lookaheadDays: Number.isInteger(input.lookaheadDays) ? input.lookaheadDays : 42,
    /** Recovery buffer: a recovery date must land at least this many days before the required-by date to count as credible. */
    recoveryMarginDays: Number.isInteger(input.recoveryMarginDays) ? input.recoveryMarginDays : 1,
    unknownEvidence: input.unknownEvidence ?? 'insufficient',
    /** The fields that must all be present before a "Verified closed" issue counts as verified. */
    verificationFields,
    policies,
    /** Review statuses that authorise a revision for its intended use (the review policy's pass states). */
    authorisingReviewStatuses: policies.review.passStates,
    notice: 'Passing configured checks is not authorisation to start construction. Site safety, permits, labour and physical readiness are verified separately.',
  };
}

/** Errors in a rule set ([] when valid). Refuses anything that would loosen evidence or bypass a protected requirement. */
export function validateRules(rules) {
  const errors = [];
  if (!Number.isInteger(rules.recoveryMarginDays) || rules.recoveryMarginDays < 0 || rules.recoveryMarginDays > 30) errors.push('The recovery buffer must be a whole number of days from 0 to 30.');
  if (!Number.isInteger(rules.lookaheadDays) || rules.lookaheadDays < 1 || rules.lookaheadDays > 366) errors.push('The default look-ahead must be 1 to 366 days.');
  if (!UNKNOWN_POLICIES[rules.unknownEvidence]) errors.push(`Unknown-evidence policy must be one of: ${Object.keys(UNKNOWN_POLICIES).join(', ')}.`);
  const fields = new Set(rules.verificationFields);
  for (const f of rules.verificationFields) if (!ALL_VERIFICATION_FIELDS.includes(f)) errors.push(`"${f}" is not a verification evidence field.`);
  for (const f of MIN_VERIFICATION_FIELDS) if (!fields.has(f)) errors.push(`Verified closure always needs ${f}; it cannot be removed.`);
  for (const [kind, p] of Object.entries(rules.policies)) {
    const d = KIND_DEFAULTS[kind];
    if (!GATE_POLICIES.includes(p.gate)) errors.push(`${kind}: gate must be one of ${GATE_POLICIES.join(', ')}.`);
    if (p.gate === 'Advisory' && PROTECTED_CATEGORIES.includes(d.category)) errors.push(`${kind}: ${d.category} requirements are protected; a mandatory ${kind} prerequisite cannot be made advisory.`);
    if (!p.passStates.length) errors.push(`${kind}: at least one passing evidence state is required.`);
    for (const s of p.passStates) if (!d.passCeiling.includes(s)) errors.push(`${kind}: "${s}" is not positive evidence (allowed: ${d.passCeiling.join(', ')}).`);
    if (!p.responsibleRole) errors.push(`${kind}: a responsible role is required.`);
  }
  return errors;
}

/** Whether a kind's policy applies to an activity (empty lists = every discipline / activity type). */
export function policyApplies(policy, activity) {
  if (policy.disciplines.length && !policy.disciplines.includes(activity.discipline)) return false;
  if (policy.activityTypes.length && !policy.activityTypes.includes(activity.activityType)) return false;
  return true;
}

/**
 * How each prerequisite kind is evaluated: its PASSED / PENDING / FAILED state, the date it may recover by, and the
 * action that would close it. `record` is the referenced record; `ctx.rules` the rules above.
 */
export const EVALUATORS = Object.freeze({
  review(record, { rules }) {
    const sim = record.approvalSource === 'Simulated' ? ' (simulated approval, not an ACC record)' : '';
    if (record.approvalSource === 'Unavailable via API') return { state: PREREQ.UNKNOWN, explanation: `${record.documentNumber} ${record.revision}: approval information is not available through the ACC API.` };
    if (rules.authorisingReviewStatuses.includes(record.status)) {
      return { state: PREREQ.PASSED, explanation: `${record.documentNumber} ${record.revision} ${record.status.toLowerCase()} for ${record.intendedUse}${record.decidedOn ? ` on ${record.decidedOn}` : ''}${sim}.` };
    }
    if (record.status === 'Superseded') return { state: PREREQ.FAILED, explanation: `${record.documentNumber} ${record.revision} is superseded; the current revision must be reviewed.`, action: `Identify and review the current revision of ${record.documentNumber}.` };
    const returned = record.status === 'Returned';
    return {
      state: returned ? PREREQ.FAILED : PREREQ.PENDING, recoveryDate: record.promisedDecisionDate ?? null, recoverySource: 'promised decision date',
      explanation: `${record.documentNumber} ${record.revision}: ${record.status.toLowerCase()} (${record.reviewer})${sim}.`,
      action: returned ? `Resubmit ${record.documentNumber} and agree a decision date with ${record.reviewer}.` : `Confirm review decision and release date for ${record.documentNumber} ${record.revision} with ${record.reviewer}.`,
    };
  },
  deliverable(record, { rules }) {
    if (record.acceptance === 'Unknown') return { state: PREREQ.UNKNOWN, explanation: `${record.id}: acceptance is not recorded. A file in ACC is not acceptance.` };
    if (rules.policies.deliverable.passStates.includes(record.acceptance)) return { state: PREREQ.PASSED, explanation: `${record.id} accepted${record.acceptedOn ? ` on ${record.acceptedOn}` : ''}${record.acceptedBy ? ` by ${record.acceptedBy}` : ''}.` };
    const submitted = record.acceptance === 'Submitted';
    return {
      state: submitted ? PREREQ.PENDING : PREREQ.FAILED, recoveryDate: record.promisedDate ?? null, recoverySource: 'promised recovery date',
      explanation: submitted ? `${record.id} submitted, not yet accepted for ${record.intendedUse ?? 'use'}.` : `${record.id} ${record.title}: ${record.acceptance === 'Rejected' ? 'delivery rejected' : 'accepted delivery missing'}.`,
      action: record.promisedDate ? `Hold ${record.team} to the promised date ${record.promisedDate} for ${record.id}.` : `Agree a delivery date for ${record.id} with ${record.owner ?? record.team}.`,
    };
  },
  issue(record, { rules }) {
    if (rules.policies.issue.passStates.includes(record.status)) {
      const missing = rules.verificationFields.filter(field => !record[field]);
      if (!missing.length && record.evidenceStatus === 'Verified') return { state: PREREQ.PASSED, explanation: `${record.id} verified closed by ${record.verifiedBy} on ${record.verifiedOn} (rerun: ${record.rerunResult}).` };
      return { state: PREREQ.FAILED, explanation: `${record.id} is marked closed but its verification is incomplete (missing ${missing.length ? missing.join(', ') : 'verified evidence status'}); it is not counted as closed.`,
        action: `Record the agreed correction, revised model, rerun result and coordinator sign-off for ${record.id}.` };
    }
    const pending = record.status === 'Correction agreed' || record.status === 'Resolved – awaiting verification';
    return {
      state: pending ? PREREQ.PENDING : PREREQ.FAILED, recoveryDate: record.targetDate ?? null, recoverySource: 'target resolution date',
      explanation: `${record.id} ${record.title}: ${record.status.toLowerCase()} (${record.severity.toLowerCase()} severity)${record.evidenceStatus === 'Computed – unreviewed' ? `. ${record.findingCategory ?? 'Computed finding'} between actual IFC elements; not yet reviewed by a person` : record.evidenceStatus === 'Synthetic – unverified' ? '. Synthetic demonstration issue, not detected in the models' : ''}.`,
      action: pending ? `Verify the revised model and rerun the check for ${record.id}.` : `Agree a correction for ${record.id} with ${record.owner} and set a verification date.`,
    };
  },
  procurement(record, { rules }) {
    if (rules.policies.procurement.passStates.includes(record.status) && record.deliveredOn) return { state: PREREQ.PASSED, explanation: `${record.id} ${record.item} delivered on ${record.deliveredOn}.` };
    return {
      state: PREREQ.PENDING, recoveryDate: record.forecastDelivery ?? null, recoverySource: 'forecast delivery',
      explanation: `${record.id} ${record.item}: ${record.status.toLowerCase()}${record.forecastDelivery ? `, forecast ${record.forecastDelivery}` : ', no forecast'}${record.submittal === 'Approved' ? ' (submittal approved — not delivery)' : ''}.`,
      action: `Confirm expedited delivery or a recovery plan for ${record.id} with ${record.owner}.`,
    };
  },
  designInput(record, { rules }) {
    if (rules.policies.designInput.passStates.includes(record.status)) return { state: PREREQ.PASSED, explanation: `${record.title} approved${record.approver ? ` by ${record.approver}` : ''}${record.approvedOn ? ` on ${record.approvedOn}` : ''}.` };
    return {
      state: record.status === 'Pending approval' ? PREREQ.PENDING : PREREQ.FAILED, recoveryDate: record.promisedDate ?? null, recoverySource: 'promised date',
      explanation: `${record.title}: ${record.status.toLowerCase()}.`,
      action: `Obtain ${record.status === 'Pending approval' ? `approval of ${record.title} from ${record.approver ?? 'the authorised engineer'}` : `${record.title} from ${record.owner}`}.`,
    };
  },
  auditFinding(record, { rules }) {
    if (rules.policies.auditFinding.passStates.includes(record.status) && record.clearedInRevision) return { state: PREREQ.PASSED, explanation: `${record.id} cleared in ${record.clearedInRevision}.` };
    return {
      state: record.status === 'Correction requested' ? PREREQ.PENDING : PREREQ.FAILED, recoveryDate: record.correctionDate ?? null, recoverySource: 'committed correction date',
      explanation: `${record.id} (${record.requirementId}) on ${record.model} ${record.revision}: ${record.description}`,
      action: `Agree a correction date for ${record.id} with ${record.owner} and rerun ${record.requirementId}.`,
    };
  },
  modellingTask(record, { rules }) {
    if (rules.policies.modellingTask.passStates.includes(record.status)) return { state: PREREQ.PASSED, explanation: `${record.id} ${record.status.toLowerCase()} (${record.validation ?? 'validation recorded'}).` };
    return {
      state: record.status === 'Waiting for input' ? PREREQ.FAILED : PREREQ.PENDING, recoveryDate: record.dueDate ?? null, recoverySource: 'task due date',
      explanation: `${record.id} ${record.title}: ${record.status.toLowerCase()}.`, action: `Complete and validate ${record.id} (${record.assignee}).`,
    };
  },
});

/** Fields that must be present for each kind before it can be evaluated at all (otherwise UNKNOWN). */
export const STATUS_FIELD = Object.freeze({
  review: 'status', deliverable: 'acceptance', issue: 'status', procurement: 'status', designInput: 'status', auditFinding: 'status', modellingTask: 'status',
});
