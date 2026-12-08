/**
 * The readiness engine: deterministic, pure, and the only place readiness is decided.
 *
 * Input: the project's records (from the store) and an assessment date. Output: one assessment per activity in the
 * look-ahead window, computed only from explicit prerequisite links (the Activity-to-Deliverable Mapping register)
 * and the configured rules (rules.js). Dashboards display these results; they never compute or hold counts of their own.
 *
 * Direct blockers are the activity's own outstanding prerequisites. Upstream causes (a missing schedule feeding a load
 * calculation feeding a deliverable) are reported as the chain behind a direct prerequisite and are never counted again.
 * Downstream exposure is found by walking explicit predecessor links; no delay in days is calculated, because that
 * needs schedule logic, calendars and float this model does not hold.
 *
 * The assessment window (which activities are assessed) and the as-of date (against which recovery dates are judged)
 * are separate inputs: the window defaults to `rules.lookaheadDays` from the as-of date, and any period or custom range
 * can be passed (assessment.js resolves them). The project's rule set decides gates, evidence and buffers; protected
 * requirement categories cannot be weakened by it (rules.js).
 */
const MODEL_DISCIPLINE = { ARK: 'Architecture', STRUC: 'Structural', ELE: 'Electrical', HVAC: 'HVAC' };
import { CLASS, DEFAULT_RULES, EVALUATORS, KIND_DEFAULTS, PREREQ, PROTECTED_CATEGORIES, STATUS, STATUS_FIELD, normaliseRules, policyApplies } from './rules.js';
import { PREREQUISITE_KINDS } from './schema.js';

const DAY = 86_400_000;
export const toDay = value => {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY : null;
};
export const fromDay = day => new Date(day * DAY).toISOString().slice(0, 10);
export const addDays = (value, days) => fromDay(toDay(value) + days);

/** Records as maps by kind: `{ activity: Map(id → record), …, prerequisite: [records] }`. */
export function indexRecords(records) {
  const out = { prerequisite: [] };
  for (const kind of ['activity', ...Object.keys(PREREQUISITE_KINDS)]) out[kind] ??= new Map();
  for (const record of records) {
    if (record.kind === 'prerequisite') out.prerequisite.push(record);
    else (out[record.kind] ??= new Map()).set(record.id, record);
  }
  return out;
}

/** The chain of design inputs / deliverables a record depends on, deepest first. Reported, never counted. */
function upstreamChain(db, kind, record, rules, seen = new Set()) {
  const chain = [];
  for (const id of record?.dependsOn ?? []) {
    if (seen.has(id)) continue;
    seen.add(id);
    const dependency = db.designInput.get(id) ?? db.deliverable.get(id);
    const depKind = db.designInput.has(id) ? 'designInput' : db.deliverable.has(id) ? 'deliverable' : null;
    if (!dependency) { chain.push({ kind: null, id, title: id, state: PREREQ.UNKNOWN, status: 'No record' }); continue; }
    chain.push(...upstreamChain(db, depKind, dependency, rules, seen));
    const evaluated = EVALUATORS[depKind](dependency, { rules });
    chain.push({ kind: depKind, id, title: dependency.title, state: evaluated.state, status: dependency.status ?? dependency.acceptance, owner: dependency.owner });
  }
  return chain;
}

const sourceOf = record => (record?._meta ? { provenance: record._meta.provenance, register: record._meta.register, fileName: record._meta.fileName,
  row: record._meta.row, importedAt: record._meta.importedAt } : null);

/** The disciplines a prerequisite record belongs to (for cross-disciplinary dependency reporting). */
function disciplinesOf(db, kind, record) {
  if (!record) return [];
  if (kind === 'review') return [db.deliverable.get(record.deliverableId)?.discipline].filter(Boolean);
  if (kind === 'issue') return String(record.disciplines ?? '').split(/\s*[/,;]\s*/).filter(Boolean);
  if (kind === 'auditFinding' || kind === 'modellingTask') return [MODEL_DISCIPLINE[record.model] ?? record.model].filter(Boolean);
  return [record.discipline].filter(Boolean);
}

export function assessReadiness(records, { assessmentDate, windowStart = null, windowEnd: windowLast = null, rules: inputRules = DEFAULT_RULES } = {}) {
  const rules = inputRules.policies ? inputRules : normaliseRules(inputRules);
  const db = indexRecords(records);
  const today = toDay(assessmentDate);
  if (today === null) throw new TypeError('assessmentDate must be YYYY-MM-DD');
  const windowFrom = windowStart ? toDay(windowStart) : today;
  const windowEnd = windowLast ? toDay(windowLast) + 1 : windowFrom + rules.lookaheadDays;
  if (windowFrom === null || windowEnd === null || windowEnd <= windowFrom) throw new TypeError('the assessment window must end on or after its start');
  const links = new Map();
  for (const link of db.prerequisite) { if (!links.has(link.activityId)) links.set(link.activityId, []); links.get(link.activityId).push(link); }
  const successors = new Map();
  for (const activity of db.activity.values()) for (const predecessor of activity.predecessors ?? []) {
    if (!successors.has(predecessor)) successors.set(predecessor, []);
    successors.get(predecessor).push(activity.id);
  }

  const cache = new Map();
  const visiting = new Set();

  /** The gate after the project's policy for this kind: raised, lowered (never for a protected category) or as mapped. */
  function effectiveGate(activity, link) {
    const policy = rules.policies[link.prerequisiteKind];
    const category = String(link.category ?? KIND_DEFAULTS[link.prerequisiteKind]?.category ?? 'sequence').toLowerCase();
    const isProtected = PROTECTED_CATEGORIES.includes(category);
    if (!policy || link.gate === 'Not applicable' || policy.gate === 'as-mapped' || !policyApplies(policy, activity)) return { gate: link.gate, category, isProtected, rule: null };
    if (policy.gate === 'Mandatory' && link.gate !== 'Mandatory') return { gate: 'Mandatory', category, isProtected, rule: `Raised to Mandatory by rule set ${rules.id} v${rules.version}.` };
    if (policy.gate === 'Advisory' && link.gate === 'Mandatory') {
      if (isProtected) return { gate: 'Mandatory', category, isProtected, rule: `Kept Mandatory: ${category} requirements cannot be made advisory by configuration.`, refused: true };
      return { gate: 'Advisory', category, isProtected, rule: `Lowered to Advisory by rule set ${rules.id} v${rules.version}.` };
    }
    return { gate: link.gate, category, isProtected, rule: null };
  }

  function evaluateLink(activity, link) {
    const requiredBy = link.requiredBy ?? activity.plannedStart;
    const eff = effectiveGate(activity, link);
    const policy = rules.policies[link.prerequisiteKind];
    const base = { mappingId: link.id, kind: link.prerequisiteKind, kindLabel: PREREQUISITE_KINDS[link.prerequisiteKind] ?? link.prerequisiteKind,
      refId: link.prerequisiteId, gate: eff.gate, mappedGate: link.gate, category: eff.category, protected: eff.isProtected, ruleNote: eff.rule, policyRefused: Boolean(eff.refused),
      requiredBy, condition: link.condition ?? null, mappingSource: sourceOf(link) };
    if (link.gate === 'Not applicable') return { ...base, state: PREREQ.NOT_APPLICABLE, classification: CLASS.NOT_APPLICABLE, explanation: 'Marked not applicable.', disciplines: [], crossDiscipline: false };
    const effective = { ...link, gate: eff.gate };
    const { _record, ...classified } = classifyLink(effective, evaluateRecord(effective, base, policy), requiredBy);
    const disciplines = disciplinesOf(db, link.prerequisiteKind, _record);
    return { ...classified, disciplines, crossDiscipline: disciplines.some(d => d !== activity.discipline) };
  }

  function evaluateRecord(link, base, policy) {
    let evaluated, record = null;
    if (link.prerequisiteKind === 'activity') {
      record = db.activity.get(link.prerequisiteId);
      if (!record) evaluated = null;
      else {
        const predecessor = assessActivity(record);
        const state = !predecessor ? PREREQ.UNKNOWN : predecessor.status === STATUS.PASSES ? PREREQ.PASSED
          : predecessor.status === STATUS.INSUFFICIENT_EVIDENCE ? PREREQ.UNKNOWN : PREREQ.PENDING;
        evaluated = { state, recoveryDate: null, recoverySource: null,
          explanation: predecessor ? `Predecessor ${record.id} ${record.name}: ${predecessor.status === STATUS.PASSES ? 'checks passed' : predecessor.status.toLowerCase().replace('_', ' ')}${predecessor.directBlockerCount ? ` (${predecessor.directBlockerCount} blockers)` : ''}.` : `Predecessor ${record.id} could not be assessed.`,
          action: `Track recovery of predecessor ${record.id} (${record.team}).` };
      }
    } else {
      record = db[link.prerequisiteKind]?.get(link.prerequisiteId) ?? null;
      const field = STATUS_FIELD[link.prerequisiteKind];
      evaluated = record && field && record[field] ? EVALUATORS[link.prerequisiteKind](record, { rules }) : null;
    }
    const title = record ? (record.title ?? record.name ?? record.item ?? record.description ?? record.id) : link.prerequisiteId;
    const owner = record?.owner ?? record?.reviewer ?? record?.assignee ?? record?.team ?? policy?.responsibleRole ?? null;
    const common = { _record: record, responsibleTeam: policy?.team ?? null };
    if (!evaluated) {
      return { ...base, ...common, title, owner, state: PREREQ.UNKNOWN, provenance: record?._meta?.provenance ?? 'UNKNOWN',
        explanation: record ? `${link.prerequisiteId} has no ${STATUS_FIELD[link.prerequisiteKind] ?? 'status'} recorded.` : `No ${PREREQUISITE_KINDS[link.prerequisiteKind] ?? link.prerequisiteKind} record "${link.prerequisiteId}" exists.`,
        action: `Provide evidence for ${link.prerequisiteId}.`, source: sourceOf(record), upstream: [] };
    }
    return { ...base, ...common, title, owner, recordStatus: record?.status ?? record?.acceptance ?? null, revision: record?.revision ?? null, documentNumber: record?.documentNumber ?? null,
      state: evaluated.state, explanation: evaluated.explanation, action: evaluated.action ?? null,
      recoveryDate: evaluated.recoveryDate ?? null, recoverySource: evaluated.recoverySource ?? null,
      provenance: record?._meta?.provenance ?? 'UNKNOWN', source: sourceOf(record),
      upstream: ['deliverable', 'designInput'].includes(link.prerequisiteKind) && evaluated.state !== PREREQ.PASSED ? upstreamChain(db, link.prerequisiteKind, record, rules) : [] };
  }

  /** Classification of an evaluated prerequisite: passed, unknown, risk or blocker (the project's buffer and unknown policy). */
  function classifyLink(link, evaluated, requiredBy) {
    const { _record, ...result } = evaluated;
    if (result.state === PREREQ.PASSED) return { ...result, _record, classification: CLASS.PASSED };
    if (result.state === PREREQ.UNKNOWN) {
      if (rules.unknownEvidence === 'block' && link.gate === 'Mandatory') return { ...result, _record, classification: CLASS.BLOCKER, why: 'Unknown evidence on a mandatory gate is treated as a blocker by this project\'s rule set.' };
      return { ...result, _record, classification: CLASS.UNKNOWN };
    }
    return { ...classifyOutstanding(link, result, requiredBy), _record };
  }

  function classifyOutstanding(link, result, requiredBy) {
    if (link.gate === 'Advisory') return { ...result, classification: CLASS.RISK, why: 'Advisory gate: outstanding, not a release condition.' };
    const recovery = toDay(result.recoveryDate);
    const required = toDay(requiredBy);
    if (recovery === null) return { ...result, classification: CLASS.BLOCKER, why: `Mandatory gate with no committed ${result.recoverySource ?? 'recovery date'}.` };
    if (recovery < today) return { ...result, classification: CLASS.BLOCKER, why: `The ${result.recoverySource} (${result.recoveryDate}) has already passed.` };
    if (recovery > required - rules.recoveryMarginDays) return { ...result, classification: CLASS.BLOCKER, why: `The ${result.recoverySource} (${result.recoveryDate}) is after the required-by date ${requiredBy}${rules.recoveryMarginDays ? ` less ${rules.recoveryMarginDays} day margin` : ''}.` };
    return { ...result, classification: CLASS.RISK, why: `Credible recovery: ${result.recoverySource} ${result.recoveryDate} is before ${requiredBy}.` };
  }

  function assessActivity(activity) {
    if (cache.has(activity.id)) return cache.get(activity.id);
    if (visiting.has(activity.id)) return null; // a dependency cycle: the predecessor link evaluates as unknown
    visiting.add(activity.id);
    const prerequisites = (links.get(activity.id) ?? []).map(link => evaluateLink(activity, link));
    visiting.delete(activity.id);
    const count = c => prerequisites.filter(p => p.classification === c).length;
    const blockers = prerequisites.filter(p => p.classification === CLASS.BLOCKER);
    const risks = prerequisites.filter(p => p.classification === CLASS.RISK);
    const unknowns = prerequisites.filter(p => p.classification === CLASS.UNKNOWN);
    const status = blockers.length ? STATUS.BLOCKED : (unknowns.length || !prerequisites.length) ? STATUS.INSUFFICIENT_EVIDENCE : risks.length ? STATUS.AT_RISK : STATUS.PASSES;
    const outstanding = [...blockers, ...risks, ...unknowns];
    const requiredBy = outstanding.map(p => p.requiredBy).filter(Boolean).sort()[0] ?? null;
    const updated = prerequisites.map(p => p.source?.importedAt).concat(activity._meta?.importedAt).filter(Boolean).sort().at(-1) ?? null;
    const explanation = status === STATUS.BLOCKED
      ? `${blockers.length} mandatory prerequisite${blockers.length === 1 ? ' is' : 's are'} outstanding without a credible recovery before ${requiredBy}.${risks.length ? ` ${risks.length} more at risk.` : ''}`
      : status === STATUS.INSUFFICIENT_EVIDENCE
        ? (prerequisites.length ? `${unknowns.length} prerequisite${unknowns.length === 1 ? ' has' : 's have'} no evidence; unknown is not passed.` : 'No readiness checks are configured for this activity.')
        : status === STATUS.AT_RISK ? `${risks.length} prerequisite${risks.length === 1 ? ' is' : 's are'} outstanding with a recovery path before the required date.`
          : `All ${prerequisites.length} configured checks passed.`;
    const result = {
      activityId: activity.id, name: activity.name, discipline: activity.discipline, storey: activity.storey, zone: activity.zone ?? null, activityType: activity.activityType ?? null, team: activity.team,
      plannedStart: activity.plannedStart, plannedFinish: activity.plannedFinish ?? (activity.durationDays !== undefined ? addDays(activity.plannedStart, Math.max(0, Number(activity.durationDays) - 1)) : null),
      durationDays: activity.durationDays ?? null, milestone: activity.milestone === 'Yes', totalFloatDays: activity.totalFloatDays ?? null,
      status, directBlockerCount: blockers.length, riskCount: risks.length, unknownCount: unknowns.length, passedCount: count(CLASS.PASSED),
      prerequisiteCount: prerequisites.length,
      explanation,
      requiredAction: (blockers[0] ?? risks[0] ?? unknowns[0])?.action ?? null,
      responsibleOwner: activity.owner ?? activity.team,
      requiredBy,
      evidenceSources: [...new Map(prerequisites.filter(p => p.source).map(p => [`${p.source.register}|${p.source.fileName}`, p.source])).values()],
      lastUpdated: updated,
      provenance: activity._meta?.provenance ?? 'UNKNOWN',
      predecessors: activity.predecessors ?? [],
      prerequisites,
    };
    cache.set(activity.id, result);
    return result;
  }

  for (const activity of db.activity.values()) assessActivity(activity);

  /** Successors reachable through explicit predecessor links, with the path. */
  function exposure(activityId) {
    const out = [];
    const queue = (successors.get(activityId) ?? []).map(id => ({ id, via: activityId }));
    const seen = new Set();
    while (queue.length) {
      const { id, via } = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      const a = cache.get(id);
      if (a) out.push({ activityId: id, name: a.name, plannedStart: a.plannedStart, status: a.status, milestone: a.milestone, via });
      for (const next of successors.get(id) ?? []) queue.push({ id: next, via: id });
    }
    return out;
  }

  const inWindow = [...cache.values()].filter(a => { const d = toDay(a.plannedStart); return d !== null && d >= windowFrom && d < windowEnd; })
    .sort((a, b) => a.plannedStart.localeCompare(b.plannedStart) || a.activityId.localeCompare(b.activityId));
  for (const assessment of inWindow) assessment.affectedSuccessors = assessment.status === STATUS.PASSES ? [] : exposure(assessment.activityId);
  const summary = { activities: inWindow.length, PASSES: 0, AT_RISK: 0, BLOCKED: 0, INSUFFICIENT_EVIDENCE: 0 };
  for (const assessment of inWindow) summary[assessment.status] += 1;
  return {
    assessmentDate: fromDay(today), windowStart: fromDay(windowFrom), windowEnd: fromDay(windowEnd - 1), rulesId: rules.id, rulesVersion: rules.version, notice: rules.notice,
    summary, activities: inWindow,
    /** Every activity, including those outside the window (for predecessor and exposure lookups). */
    all: cache,
  };
}
