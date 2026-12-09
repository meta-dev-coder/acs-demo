/**
 * The PRIORITY PROJECTION service (Phase 3): one set of work items derived from the project's existing records, the
 * readiness assessment, the knowledge graph (responsibilities, exchanges, validation state) and the computed findings.
 * Nothing here stores, recalculates readiness or invents a score: a work item is a view of a source record, and its
 * priority is an ordered list of REASONS taken from documented dates, validated mandatory links and statuses.
 *
 * Role workspaces (perspectives) then SELECT and annotate the same items: an item can appear for several roles with a
 * different relevance and action, but its status, dates, evidence and responsibility are the same everywhere.
 *
 * Project independence: role and discipline matching works on the role names and disciplines the project's own
 * documents and registers use (patterns below are generic defaults, overridable per project); no project, file,
 * person, record id or dependency chain is named here.
 */
import { resolveRecord, traverse, dependencyEdges, peopleFor } from '../knowledge/service.mjs';

// ---------------------------------------------------------------- roles, personas, disciplines

/** Default mapping from a perspective to the project role names it acts for (overridable: project setting workspace.personas). */
export const PERSONA_PATTERNS = Object.freeze({
  'project-manager': /\b(project manager|project director|package manager|construction manager|delivery manager)\b/i,
  'bim-manager': /\bbim manager\b/i,
  'information-manager': /\binformation manager\b/i,
  'bim-coordinator': /\bcoordinator\b/i,
  'document-controller': /\bdocument control/i,
  'design-engineer': /^(?!.*\b(bim|modell?er|coordinator|package|project|procurement|site|document|information)\b).*\b(design|engineer|engineering)\b/i,
  'bim-modeller': /\bmodell?er\b|\bbim lead\b/i,
});
export { DISCIPLINES, disciplineOf } from '../../src/model/disciplines.js';
import { disciplineOf } from '../../src/model/disciplines.js';

const DONE = { designInput: s => /^approved/i.test(s ?? ''), review: s => ['Approved', 'Approved with comments', 'Superseded'].includes(s), issue: s => s === 'Verified closed', auditFinding: s => s === 'Cleared',
  modellingTask: s => ['Complete', 'Validated'].includes(s), procurement: s => ['Delivered', 'On site', 'Installed'].includes(s), deliverable: s => ['Accepted'].includes(s) };
export const isDone = r => (DONE[r.kind] ? DONE[r.kind](r.kind === 'deliverable' ? r.acceptance : r.status) : false);
const statusOf = r => (r.kind === 'deliverable' ? r.acceptance ?? r.status ?? null : r.status ?? null);
const dueOf = r => r.dueDate ?? r.requiredBy ?? r.correctionDate ?? r.requiredOnSite ?? r.siteNeedDate ?? null;
const titleOf = r => r.title ?? r.name ?? r.item ?? r.description ?? r.id;
const days = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

/** All role names the project's records and knowledge graph use (owners, assignees, reviewers, providers …). */
export function projectRoleNames(records, st) {
  const out = new Set();
  for (const r of records) for (const k of ['owner', 'assignee', 'reviewer', 'approver', 'acceptedBy', 'responsibleTeam']) if (typeof r[k] === 'string' && r[k].trim() && r[k].length < 80) out.add(r[k].trim());
  for (const n of st?.nodes?.values?.() ?? []) if (['role', 'group'].includes(n.type)) out.add(n.name);
  return [...out].sort();
}
/** The project roles a perspective acts for, optionally within a discipline (a project's own mapping wins). */
export function personaRoles(role, discipline, names, override = null) {
  const base = override?.[role]?.length ? names.filter(n => override[role].includes(n)) : names.filter(n => PERSONA_PATTERNS[role]?.test(n));
  return discipline ? base.filter(n => disciplineOf(n) === discipline) : base;
}

// ---------------------------------------------------------------- statuses, dates, titles (shared by every view)

/**
 * Coordination findings carry two separate facts: the GEOMETRY (was an intersection computed, and from what) and the
 * REVIEW (has a person decided what it is). A generic "Open" status is not evidence of review, and "unverified" is not
 * "verified". → { geometry, review: { key, label, tone }, done }
 */
export function coordinationState(rec) {
  const ev = String(rec.evidenceStatus ?? ''), st = String(rec.status ?? ''), cat = String(rec.findingCategory ?? ''), tool = String(rec.sourceTool ?? '');
  const negated = /\bun(verified|reviewed|confirmed)\b|\bnot (yet )?(verified|reviewed|confirmed)\b/i.test(ev);
  const geometry = rec.detectionMethod || /computed|geometric/i.test(`${ev} ${tool}`)
    ? (/\bverified geometric intersection\b/i.test(cat) ? 'Computed intersection (geometry verified)' : 'Computed intersection')
    : /synthetic|not yet imported/i.test(`${ev} ${tool}`) ? 'Not computed (demonstration record)' : tool ? `Imported (${tool})` : 'Source not stated';
  const R = (key, label, tone) => ({ key, label, tone });
  let review;
  if (st === 'Verified closed') review = R('verified_resolved', 'Verified resolved', 'ok');
  else if (/resolved|pending verification|awaiting verification/i.test(st)) review = R('awaiting_verification', 'Awaiting resolution verification', 'warn');
  else if (/correction/i.test(st)) review = R('correction_requested', 'Correction requested', 'warn');
  else if (/intentional|as designed|not a clash/i.test(`${st} ${ev}`)) review = R('intentional', 'Intentional intersection', 'info');
  else if (!negated && /\b(verified|confirmed|reviewed)\b/i.test(ev)) review = R('confirmed', 'Confirmed actionable clash', 'bad');
  else review = R('unreviewed', /computed/i.test(ev) ? 'Computed – unreviewed' : /synthetic|demo/i.test(ev) ? 'Unreviewed (demonstration record)' : 'Unreviewed', 'warn');
  return { geometry, review, done: review.key === 'verified_resolved' };
}

/** What a record's date means (the label shown next to it). */
export const DUE_LABEL = Object.freeze({ deliverable: 'Submission due', review: 'Review due', designInput: 'Required by', procurement: 'Required on site', issue: 'Target resolution', auditFinding: 'Correction due', modellingTask: 'Due', activity: 'Starts' });

/** A display title that does not claim what has not happened (the register text stays in the evidence). */
function displayTitle(rec) {
  const t = String(titleOf(rec));
  if (rec.kind === 'deliverable' && !isDone(rec)) {
    const m = /^(.*?)(?:\s*\((?:accepted|approved)[^)]*\)|,\s*(?:accepted|approved)\b.*)$/i.exec(t);
    if (m && m[1].trim()) return `${m[1].trim()} — acceptance required`;
  }
  if (rec.kind === 'issue' && t.length > 48 && / vs /i.test(t)) return `${rec.type ?? 'Clash'} · ${String(rec.disciplines ?? '').replace(/\s*\/\s*/g, ' × ') || 'disciplines not stated'}${rec.storey ? ` · ${rec.storey}` : ''}`;
  if (rec.kind === 'auditFinding' && t.length > 60 && t.includes(':')) return t.slice(0, t.indexOf(':')).trim();
  return t;
}

/** A record's evidence currency: current, simulated workflow, synthetic, unverified or superseded by a reconciliation. */
const REG_KIND = { '01': 'activity', '02': 'deliverable', '03': 'review', '04': 'issue', '05': 'procurement', '06': 'designInput', '07': 'auditFinding', '08': 'modellingTask' };
export function reconciliationIndex(report) {
  const m = new Map();
  for (const e of report ?? []) { const kind = REG_KIND[String(e.register ?? '').slice(0, 2)]; if (kind && e.recordId) m.set(`${kind}|${e.recordId}`, e); }
  return m;
}
function currencyOf(rec, recon) {
  const e = recon?.get(`${rec.kind}|${rec.id}`);
  if (e && /^(removed|replaced|merged)/i.test(e.correction ?? '')) {
    // why it was superseded, from the reconciliation's own wording (never inferred beyond it)
    const corr = e.correction ?? '', cls = e.classification ?? '';
    const kind = /unverified|cannot be verified/i.test(`${cls} ${corr}`) ? 'unverifiable' : /^removed: the actual check passes/i.test(corr) ? 'incorrect' : /^replaced|^merged/i.test(corr) ? 'replaced' : 'unknown';
    const replacementId = /\b(?:replaced by|merged into)\s+((?:AF|CL|DEL|RV|PO|DI|MT|ACT)-\d+)/i.exec(corr)?.[1] ?? (kind === 'replaced' && rec.kind === 'issue' ? rec.id : null);
    return { state: 'superseded', label: 'Superseded by a later reconciliation', note: `${e.discrepancy ?? ''} ${corr}`.trim(), source: e.actualSource ?? null, kind, classification: cls, discrepancy: e.discrepancy ?? null, correction: corr, replacementId,
      caveat: 'The later check may test a different property than the original requirement: compare them before relying on either.' };
  }
  if (e && /unverified/i.test(e.classification ?? '')) return { state: 'unverified', label: 'Unverified (evidence unavailable)', note: `${e.discrepancy ?? ''} ${e.correction ?? ''}`.trim(), source: e.actualSource ?? null };
  const prov = PROV(rec);
  if (prov === 'SYNTHETIC_DEMO') return { state: 'synthetic', label: 'Synthetic demonstration record (unverified)', note: e ? `${e.classification}: ${e.correction ?? ''}` : null };
  if (prov === 'SIMULATED_WORKFLOW') return { state: 'simulated', label: 'Simulated workflow record', note: null };
  if (prov === 'COMPUTED_FINDING') return { state: 'current', label: 'Computed from the current model / documents', note: null };
  return { state: 'current', label: prov === 'LIVE_ACC' ? 'From ACC' : 'Imported', note: null };
}

// ---------------------------------------------------------------- work items

const KIND_TYPE = { designInput: 'information_input', deliverable: 'deliverable', review: 'document_review', issue: 'coordination', auditFinding: 'model_finding', modellingTask: 'modelling_task', procurement: 'procurement', activity: 'activity_readiness' };
const PROV = r => r._meta?.provenance ?? r.recordProvenance ?? 'UNKNOWN';

/**
 * Work items of a project. `facts`: { project, records, assessment (full, the look-ahead window), assessmentDate,
 * windowEnd, delivery, st (knowledge state), engineeringPending: Set(relationId), equipmentGaps, governance }.
 */
export function projectWorkItems(facts) {
  const { project, records, assessment, assessmentDate, windowEnd, st } = facts;
  const recs = records;
  const byId = new Map(recs.map(r => [`${r.kind}|${r.id}`, r]));
  const anyId = id => recs.find(r => r.id === id) ?? null;
  const edges = st ? dependencyEdges(st, recs) : [];
  const pendingEng = facts.engineeringPending ?? new Set();
  const acts = assessment?.activities ?? [];
  const linksOf = id => acts.flatMap(a => a.prerequisites.filter(p => p.refId === id).map(p => ({ activity: a, prerequisite: p })));
  const deliveryState = new Map((facts.delivery ?? []).map(d => [d.id, d]));
  const items = [];

  const responsibility = rec => {
    const res = st ? resolveRecord(st, recs, rec.id, { showContacts: facts.showContacts }) : { responsible: [], providers: [], receivers: [], accountable: [] };
    const doc = [...res.providers, ...res.responsible].find(x => x.status === 'documented' || x.status === 'validated') ?? null;
    const reg = rec.owner ?? rec.assignee ?? rec.reviewer ?? null;
    const resp = doc ? { role: doc.role, basis: 'documented', evidence: doc.evidence?.sources ?? [], contact: doc.contact ?? null }
      : [...res.providers, ...res.responsible][0] ? { role: [...res.providers, ...res.responsible][0].role, basis: [...res.providers, ...res.responsible][0].status, evidence: [...res.providers, ...res.responsible][0].evidence?.sources ?? [], contact: [...res.providers, ...res.responsible][0].contact ?? null }
        : reg ? { role: reg, basis: 'register field', evidence: [{ document: rec._meta?.fileName ?? 'project register', location: rec.id }], contact: null }
          : null;
    return { responsible: resp, receivers: res.receivers.map(r => ({ role: r.role, status: r.status, requiredBy: r.requiredBy ?? null, exchange: r.exchange ?? null })), accountable: res.accountable.map(a => a.role), procedure: res.procedure ?? null };
  };
  const exposure = id => {
    const t = traverse(edges, id, { depth: 4 });
    const down = t.downstream.nodes.map(anyId).filter(Boolean);
    const up = t.upstream.nodes.map(anyId).filter(Boolean);
    const edgeState = e => (pendingEng.has(e.relationId) ? 'awaiting engineering confirmation' : e.status === 'ai_suggested' ? 'AI suggestion (unconfirmed)' : e.status);
    const node = (r, list) => { const e = list.find(x => x.from === r.id || x.to === r.id) ?? {}; return { id: r.id, kind: r.kind, title: titleOf(r), status: statusOf(r), done: isDone(r), owner: r.owner ?? r.assignee ?? null, depth: e.depth ?? null, link: edgeState(e), linkLabel: e.label ?? null }; };
    return {
      upstream: up.map(r => node(r, t.upstream.edges)),
      downstream: down.map(r => node(r, t.downstream.edges)),
      unconfirmed: [...t.downstream.edges, ...t.upstream.edges].some(e => pendingEng.has(e.relationId) || e.status === 'ai_suggested'),
    };
  };

  /** Priority = ordered reasons (no score): blocks an upcoming activity > overdue > puts at risk > due in window > other. */
  const priority = (rec, due, links, exp) => {
    const reasons = [];
    let tier = 5;
    const blocks = links.filter(l => l.prerequisite.classification === 'blocker');
    const risks = links.filter(l => l.prerequisite.classification === 'risk' || l.prerequisite.classification === 'unknown');
    const review = rec.kind === 'issue' ? coordinationState(rec).review : null;
    const acts = list => list.map(l => `${l.activity.activityId} (${l.prerequisite.gate}, starts ${l.activity.plannedStart})`).join(', ');
    if (blocks.length) {
      tier = 1;
      // an unreviewed finding blocks through its MANDATORY REVIEW (the release condition), not as a confirmed physical clash
      reasons.push(review?.key === 'unreviewed' ? `mandatory coordination review outstanding for ${acts(blocks)}; the intersection is not confirmed as a physical clash` : `blocks ${acts(blocks)}`);
    }
    if (rec.forecastDelivery && rec.requiredOnSite && rec.forecastDelivery > rec.requiredOnSite) reasons.push(`forecast delivery ${rec.forecastDelivery} is after the required-on-site date ${rec.requiredOnSite}`);
    if (due && days(due, assessmentDate) < 0) { tier = Math.min(tier, 2); reasons.push(`overdue by ${-days(due, assessmentDate)} day${days(due, assessmentDate) === -1 ? '' : 's'} (due ${due})`); }
    if (risks.length) { tier = Math.min(tier, 3); reasons.push(`puts ${risks.map(l => l.activity.activityId).join(', ')} at risk`); }
    if (due && days(due, assessmentDate) >= 0 && (!windowEnd || due <= windowEnd)) { tier = Math.min(tier, 4); reasons.push(`due ${due} (${days(due, assessmentDate) === 0 ? 'on the assessment date' : `in ${days(due, assessmentDate)} day${days(due, assessmentDate) === 1 ? '' : 's'}`})`); }
    if (!links.length && exp?.downstream.some(d => d.kind === 'activity' && !d.done)) reasons.push(`may affect ${exp.downstream.filter(d => d.kind === 'activity').map(d => d.id).join(', ')}${exp.unconfirmed ? ' through a dependency awaiting confirmation' : ''}`);
    if (rec.severity === 'High') reasons.push('high severity');
    const firstDate = [due, ...links.map(l => l.activity.plannedStart)].filter(Boolean).sort()[0] ?? '9999-12-31';
    return { tier, reasons, sortKey: `${tier}|${firstDate}|${rec.id}` };
  };

  for (const rec of recs) {
    const type = KIND_TYPE[rec.kind];
    if (!type || type === 'activity_readiness') continue;
    if (isDone(rec) && !facts.alsoInclude?.has(rec.id)) continue; // a done record is projected only when it is asked for by id (an investigation from a complete register)
    if (rec.kind === 'review' && !['Pending approval', 'Not started', 'Returned', 'Rejected', 'In review'].includes(rec.status) && rec.acknowledgement !== 'No') continue;
    const due = dueOf(rec);
    const links = linksOf(rec.id);
    const exp = st ? exposure(rec.id) : { upstream: [], downstream: [], unconfirmed: false };
    const resp = responsibility(rec);
    let pr = priority(rec, due, links, exp);
    const currency = currencyOf(rec, facts.reconciliation);
    if (currency.state === 'superseded') pr = { tier: 6, reasons: ['superseded by a later reconciliation: not current evidence', ...pr.reasons], sortKey: `6|${pr.sortKey}` };
    const d = deliveryState.get(rec.id);
    const disciplines = [...new Set([rec.discipline, ...(String(rec.disciplines ?? '').split(/\s*\/\s*/)), rec.model ? disciplineOf(rec.model) : null, disciplineOf(resp.responsible?.role)].map(x => (x ? disciplineOf(x) ?? x : null)).filter(Boolean))];
    items.push({
      id: `WI-${rec.kind}-${rec.id}`, projectId: project.id, sourceKind: rec.kind, sourceId: rec.id, type, title: displayTitle(rec), status: statusOf(rec), deliveryState: d?.state ?? null, dueLabel: DUE_LABEL[rec.kind] ?? 'Due',
      due, overdue: Boolean(due && days(due, assessmentDate) < 0), disciplines,
      responsible: resp.responsible, receivers: resp.receivers, accountable: resp.accountable, procedure: resp.procedure,
      activities: links.map(l => ({ id: l.activity.activityId, name: l.activity.name, start: l.activity.plannedStart, status: l.activity.status, gate: l.prerequisite.gate, classification: l.prerequisite.classification, mappingSource: l.prerequisite.mappingSource?.provenance ?? null,
        condition: l.prerequisite.condition ?? null, requiredBy: l.prerequisite.requiredBy ?? null, recoveryDate: l.prerequisite.recoveryDate ?? null, recoverySource: l.prerequisite.recoverySource ?? null, why: l.prerequisite.why ?? null })),
      upstream: exp.upstream, downstream: exp.downstream, unconfirmedLinks: exp.unconfirmed,
      priority: pr, evidence: { provenance: PROV(rec), validation: rec.evidenceStatus ?? (PROV(rec) === 'COMPUTED_FINDING' ? 'computed' : PROV(rec) === 'SIMULATED_WORKFLOW' ? 'simulated workflow record' : 'imported'),
        source: rec.sourceDocument ?? rec.requirementSource ?? rec._meta?.fileName ?? null, detail: rec.evidence ?? rec.description ?? rec.explanation ?? null, refs: rec.sourceRefs ?? null, updated: rec._meta?.importedAt ?? null,
        currency, registerTitle: titleOf(rec) !== displayTitle(rec) ? titleOf(rec) : null },
      model: rec.elementGuids?.length || rec.ifcGlobalIds?.length || rec.affectedGlobalIds?.length ? { kind: rec.kind, globalIds: rec.elementGuids ?? rec.ifcGlobalIds ?? rec.affectedGlobalIds, model: rec.model ?? null, revisions: rec.sourceRevisions ?? (rec.revision ? [rec.revision] : []) } : null,
      fields: { severity: rec.severity ?? null, evidenceStatus: rec.evidenceStatus ?? null, requirementId: rec.requirementId ?? null, documentNumber: rec.documentNumber ?? null, revision: rec.revision ?? null, requiredRevision: rec.requiredRevision ?? null,
        waitingFor: rec.waitingFor ?? null, dependsOn: rec.dependsOn ?? null, dependencyBasis: rec.dependencyBasis ?? null, approver: rec.approver ?? null, acknowledgement: rec.acknowledgement ?? null, team: rec.team ?? null, storey: rec.storey ?? null, checkResult: rec.checkResult ?? null,
        model: rec.model ?? null, expected: rec.expected ?? null, actual: rec.actual ?? null, failing: rec.failing ?? rec.failingElements ?? null, applicable: rec.applicable ?? rec.applicableElements ?? null, elementTypes: rec.elementTypes ?? rec.applicableElementTypes ?? null, checkTool: rec.checkTool ?? null,
        reviewer: rec.reviewer ?? null, submittedOn: rec.submittedOn ?? null, decidedOn: rec.decidedOn ?? null, intendedUse: rec.intendedUse ?? null, deliverableId: rec.deliverableId ?? null, siteNeedDate: rec.siteNeedDate ?? null,
        requiredOnSite: rec.requiredOnSite ?? null, forecastDelivery: rec.forecastDelivery ?? null, supplier: rec.supplier ?? null, correction: rec.agreedCorrection ?? null, relatedFinding: rec.relatedFinding ?? null, assignee: rec.assignee ?? null,
        location: rec.storey ?? rec.level ?? null, issueType: rec.type ?? null, coordinationDisciplines: rec.kind === 'issue' ? rec.disciplines ?? null : null, findingDetail: rec.kind === 'auditFinding' ? rec.description ?? null : null,
        coordination: rec.kind === 'issue' ? coordinationState(rec) : null, registerStatus: rec.status ?? null },
    });
  }
  // Activities needing intervention (from the same assessment: no readiness is recomputed here).
  for (const a of acts.filter(x => x.status !== 'PASSES')) {
    const blockers = a.prerequisites.filter(p => p.classification === 'blocker');
    const outstanding = a.prerequisites.filter(p => ['blocker', 'risk', 'unknown'].includes(p.classification)).map(p => {
      const r = byId.get(`${p.kind}|${p.refId}`) ?? null;
      return { refId: p.refId, kind: p.kind, title: r ? displayTitle(r) : p.title ?? p.refId, classification: p.classification, gate: p.gate, condition: p.condition ?? null, requiredBy: p.requiredBy ?? null,
        recoveryDate: p.recoveryDate ?? null, recoverySource: p.recoverySource ?? null, why: p.why ?? p.explanation ?? null, owner: r?.owner ?? r?.assignee ?? null, review: r?.kind === 'issue' ? coordinationState(r).review : null,
        currency: r ? currencyOf(r, facts.reconciliation).state : null };
    });
    items.push({ id: `WI-activity-${a.activityId}`, projectId: project.id, sourceKind: 'activity', sourceId: a.activityId, type: 'activity_readiness', title: a.name, status: a.status, due: a.plannedStart, dueLabel: 'Starts', overdue: false,
      disciplines: [disciplineOf(a.discipline) ?? a.discipline].filter(Boolean), responsible: a.responsibleOwner ? { role: a.responsibleOwner, basis: 'register field', evidence: [] } : null, receivers: [], accountable: [],
      activities: [{ id: a.activityId, name: a.name, start: a.plannedStart, status: a.status }], upstream: blockers.map(p => ({ id: p.refId, kind: p.kind, title: p.title ?? p.refId, status: p.recordStatus ?? p.state, done: false, link: `${p.gate} prerequisite` })),
      downstream: (a.affectedSuccessors ?? []).map(s => ({ id: s.activityId, kind: 'activity', title: s.name ?? s.activityId, status: null, done: false, link: s.milestone ? 'milestone successor' : 'successor' })),
      priority: { tier: a.status === 'BLOCKED' ? 1 : a.status === 'AT_RISK' ? 3 : 4, reasons: [a.status === 'BLOCKED' ? `${a.directBlockerCount} mandatory prerequisite(s) not met` : a.status === 'AT_RISK' ? `${a.riskCount} prerequisite(s) at risk` : 'evidence is insufficient to confirm readiness', `starts ${a.plannedStart}`, ...((a.affectedSuccessors ?? []).some(s => s.milestone) ? ['a milestone successor is exposed'] : [])],
        sortKey: `${a.status === 'BLOCKED' ? 1 : a.status === 'AT_RISK' ? 3 : 4}|${a.plannedStart}|${a.activityId}` },
      evidence: { provenance: a.provenance ?? 'UNKNOWN', validation: 'readiness assessment', source: 'Construction look-ahead', detail: a.explanation, refs: null, updated: a.lastUpdated ?? null },
      model: null, fields: { blockers: blockers.length, risks: a.riskCount, unknown: a.unknownCount, team: a.team, storey: a.storey, requiredAction: a.requiredAction, outstanding, plannedEnd: a.plannedFinish ?? a.plannedEnd ?? null,
        successors: (a.affectedSuccessors ?? []).map(x => x.activityId) } });
  }
  // Equipment information gaps (approved equipment requirements), if the project has them.
  for (const g of facts.equipmentGaps ?? []) {
    items.push({ id: `WI-equipment-${g.key}-${g.rule}`, projectId: project.id, sourceKind: 'equipmentGap', sourceId: g.key, type: 'information_gap', title: `${g.identifier}: ${g.expected}`, status: 'Confirmed gap', due: null, overdue: false,
      disciplines: [disciplineOf(g.category) ?? 'Mechanical'].filter(Boolean), responsible: g.delivery?.responsible ? { role: g.delivery.responsible.role, basis: g.delivery.responsible.status, evidence: g.delivery.responsible.evidence?.sources ?? [] } : null, receivers: [], accountable: [],
      activities: (g.delivery?.activities ?? []).map(a => ({ id: a.id, name: a.name, gate: a.gate, classification: null })), upstream: [], downstream: [], priority: { tier: 4, reasons: [`required by an approved requirement (${g.rule})`], sortKey: `4|9999|${g.key}` },
      evidence: { provenance: 'COMPUTED_FINDING', validation: 'approved rule', source: g.fileName, detail: g.reason, refs: g.ref, updated: null }, model: null, fields: { requirement: g.requirement?.text ?? null } });
  }
  // Governance items that need a person (pending validation: nothing is confirmed here).
  for (const gv of facts.governance ?? []) items.push({ id: `WI-governance-${gv.category}`, projectId: project.id, sourceKind: 'governance', sourceId: gv.category, type: 'governance_review', title: `${gv.label}: ${gv.count}`, status: 'Awaiting review', due: null, overdue: false,
    disciplines: [], responsible: null, receivers: [], accountable: [], activities: [], upstream: [], downstream: [], priority: { tier: 5, reasons: [gv.why], sortKey: `5|9999|${gv.category}` },
    evidence: { provenance: 'PROJECT_KNOWLEDGE', validation: 'pending validation', source: gv.source ?? 'Project Knowledge validation queue', detail: gv.why, refs: null, updated: null }, model: null, fields: {} });
  for (const i of items) { i.display = displayOf(i, assessmentDate); i.evidence.currency ??= { state: 'current', label: i.evidence.provenance, note: null }; }
  return items.sort((a, b) => a.priority.sortKey.localeCompare(b.priority.sortKey));
}

/** One status label per item, used by the list, the selected item, the KPIs and reports alike. → { label, tone } */
export function displayOf(i, assessmentDate) {
  const D = (label, tone) => ({ label, tone });
  if (i.evidence?.currency?.state === 'superseded') return D('Superseded', 'unk');
  if (i.type === 'activity_readiness') return { BLOCKED: D('Blocked', 'bad'), AT_RISK: D('At risk', 'warn'), INSUFFICIENT_EVIDENCE: D('Insufficient evidence', 'unk') }[i.status] ?? D(i.status, 'unk');
  if (i.type === 'governance_review') return D('Awaiting review', 'warn');
  const review = i.fields?.coordination?.review;
  if (i.priority.tier === 1) return review?.key === 'unreviewed' ? D('Blocked — review outstanding', 'bad') : D('Blocks work', 'bad');
  // a deliverable: past its submission date is "submission overdue" only while it is not submitted; once submitted the
  // outstanding step is review / acceptance (the overdue flag and its counts are unchanged)
  if (i.overdue && i.type === 'deliverable' && /submitted|review/i.test(`${i.deliveryState ?? ''} ${i.status ?? ''}`) && !/not submitted/i.test(i.status ?? '')) return D('Submitted · acceptance outstanding', 'warn');
  if (i.overdue) { const n = -days(i.due, assessmentDate); return D(`${i.type === 'deliverable' ? 'Submission overdue' : 'Overdue'} ${n} day${n === 1 ? '' : 's'}`, 'bad'); }
  if (i.fields?.forecastDelivery && i.fields?.requiredOnSite && i.fields.forecastDelivery > i.fields.requiredOnSite) return D('Forecast late', 'warn');
  if (i.priority.tier === 3) return D('At risk', 'warn');
  if (review) return D(review.label, review.tone === 'bad' ? 'bad' : 'warn');
  if (i.priority.tier === 4) return D('Due soon', 'info');
  return D(i.status ?? 'Open', 'unk');
}

// ---------------------------------------------------------------- perspectives (selection + annotation)

const matchesAny = (role, list) => Boolean(role) && list.some(n => n.toLowerCase() === String(role).toLowerCase());
/** A role's relevance, action and whether the item is the persona's own work, waiting for others, or awaited from them. */
export function annotate(item, role, persona, discipline) {
  const mine = matchesAny(item.responsible?.role, persona);
  const receiving = item.receivers.some(r => matchesAny(r.role, persona)) || (item.sourceKind === 'modellingTask' && mine);
  const inDiscipline = !discipline || item.disciplines.includes(discipline) || disciplineOf(item.responsible?.role) === discipline;
  const t = item.type, f = item.fields ?? {};
  const A = (label, kind, extra = {}) => ({ label, kind, ...extra });
  const neverSubmitted = t === 'deliverable' && (/not submitted|expected|missing/i.test(`${item.status} ${item.deliveryState}`) || item.deliveryState === 'expected');
  const returned = /returned|rejected/i.test(`${item.status} ${item.deliveryState}`);
  const reviewKey = f.coordination?.review?.key ?? null;
  let relevant = false, relevance = null, actions = [];
  switch (role) {
    case 'project-manager':
      relevant = t === 'activity_readiness' || (t === 'procurement' && item.priority.tier <= 3) || (item.activities.some(a => a.classification === 'blocker') && item.overdue);
      relevance = t === 'activity_readiness' ? 'upcoming activity needing intervention'
        : item.overdue ? 'overdue prerequisite of an upcoming activity' : item.priority.tier === 1 ? 'mandatory prerequisite of an upcoming activity, not met' : 'prerequisite that puts an upcoming activity at risk';
      actions = t === 'activity_readiness' ? [A('Investigate activity', 'navigate'), A('Draft recovery request', 'draft', { draftType: 'recovery', primary: true }), A('Draft escalation', 'draft', { draftType: 'escalation' })]
        : [A('Draft recovery request', 'draft', { draftType: 'recovery', primary: true }), A('View root blocker', 'navigate'), A('Draft escalation', 'draft', { draftType: 'escalation' })];
      break;
    case 'bim-manager':
      relevant = t === 'model_finding' || (t === 'deliverable' && /model|ifc/i.test(`${item.title} ${f.registerTitle ?? ''}`)) || t === 'information_gap';
      relevance = t === 'model_finding' ? (item.evidence.provenance === 'COMPUTED_FINDING' ? 'computed model finding (approved rule)' : 'model check against a specification requirement')
        : t === 'information_gap' ? 'information quality: required equipment data missing' : neverSubmitted ? 'model submission outstanding' : 'model deliverable awaiting acceptance';
      // a model that was never submitted needs the submission, not a finding decision
      actions = t === 'deliverable' ? (neverSubmitted ? [A('Draft submission reminder', 'draft', { draftType: 'submission', primary: true }), A('Investigate deliverable', 'navigate')] : [A('Investigate deliverable', 'navigate', { primary: true }), A('Draft correction request', 'draft', { draftType: 'correction' })])
        : t === 'information_gap' ? [A('View equipment information', 'navigate', { primary: true })]
          : [A('Draft correction request', 'draft', { draftType: 'correction', primary: true }), A('Inspect finding', 'navigate'), A('View affected elements', 'model')];
      break;
    case 'information-manager':
      relevant = t === 'deliverable' || t === 'information_input' || t === 'governance_review' || t === 'information_gap';
      relevance = t === 'deliverable' ? (neverSubmitted ? 'deliverable not yet submitted (MIDP/TIDP)' : 'information delivery (MIDP/TIDP)') : t === 'information_input' ? 'cross-team information exchange' : t === 'governance_review' ? 'governance item awaiting validation' : 'information requirement not met';
      actions = t === 'governance_review' ? [A('Open validation queue', 'navigate', { primary: true })]
        : t === 'information_input' ? [A('Draft information request', 'draft', { draftType: 'information', primary: true }), A('View information dependency', 'navigate'), A('Review source requirement', 'navigate')]
          : neverSubmitted ? [A('Draft submission reminder', 'draft', { draftType: 'submission', primary: true }), A('Investigate deliverable', 'navigate'), A('View information dependency', 'navigate')]
            : [A('Investigate deliverable', 'navigate', { primary: true }), A('Draft review reminder', 'draft', { draftType: 'review_reminder' }), A('View information dependency', 'navigate')];
      break;
    case 'bim-coordinator':
      relevant = t === 'coordination' || (t === 'modelling_task' && (f.waitingFor ?? []).some(w => /^CL-|issue/i.test(w)));
      relevance = t === 'coordination' ? `coordination finding · ${f.coordination?.review?.label ?? 'review state not stated'}` : 'modelling task waiting on a coordination finding';
      actions = [A(reviewKey === 'unreviewed' ? 'Review in the model' : 'Highlight both elements', 'model', { primary: true }), A('Draft coordination request', 'draft', { draftType: 'coordination' }), A('Inspect finding', 'navigate')];
      break;
    case 'document-controller':
      relevant = t === 'document_review' || (t === 'deliverable' && (item.overdue || neverSubmitted || returned || /submi|revision/i.test(`${item.status} ${item.deliveryState}`)));
      // project-wide document workflow: not personal work unless a document names this role
      relevance = t === 'document_review' ? (f.acknowledgement === 'No' ? 'acknowledgement missing' : 'review in progress') : neverSubmitted ? 'submission outstanding (never submitted)' : returned ? 'returned or rejected: resubmission needed' : 'submission in the workflow';
      actions = t === 'document_review'
        ? [A(f.acknowledgement === 'No' ? 'Draft acknowledgement request' : 'Draft review reminder', 'draft', { draftType: f.acknowledgement === 'No' ? 'acknowledgement' : 'review_reminder', primary: true }), A('Open document', 'navigate'), A('Investigate submission', 'navigate')]
        : [A(neverSubmitted ? 'Draft submission reminder' : returned ? 'Draft resubmission request' : 'Draft review reminder', 'draft', { draftType: neverSubmitted ? 'submission' : returned ? 'resubmission' : 'review_reminder', primary: true }), A('Investigate submission', 'navigate'), A('Open document', 'navigate')];
      break;
    case 'design-engineer':
      relevant = (t === 'information_input' && (mine || receiving || (inDiscipline && discipline))) || (t === 'document_review' && matchesAny(item.responsible?.role, persona)) || (t === 'information_gap' && inDiscipline)
        || (t === 'coordination' && discipline && inDiscipline && item.priority.tier <= 3) || (t === 'deliverable' && mine);
      relevance = mine ? 'your responsibility (documented)' : receiving ? 'input you are waiting for' : t === 'document_review' ? 'technical review' : t === 'coordination' ? 'coordination finding needing an engineering decision' : 'discipline information';
      actions = t === 'information_input' ? [A(mine ? 'Investigate dependency' : 'Draft information request', mine ? 'navigate' : 'draft', mine ? { primary: true } : { draftType: 'information', primary: true }), ...(mine ? [A('Draft information request', 'draft', { draftType: 'information' })] : [A('Investigate dependency', 'navigate')]),
        A('View equipment information', 'navigate'), A('Inspect source document', 'navigate')]
        : t === 'information_gap' ? [A('View equipment information', 'navigate', { primary: true }), A('Compare schedule and model', 'navigate')]
          : t === 'coordination' ? [A('Review in the model', 'model', { primary: true }), A('Draft coordination request', 'draft', { draftType: 'coordination' })]
            : [A(t === 'document_review' ? 'Complete the review' : 'Investigate deliverable', 'navigate', { primary: true }), A('Draft information request', 'draft', { draftType: 'information' })];
      break;
    case 'bim-modeller':
      relevant = (t === 'modelling_task' && (mine || (!persona.length && inDiscipline))) || (t === 'model_finding' && inDiscipline);
      relevance = t === 'modelling_task' ? (mine ? 'assigned modelling task' : 'modelling task (assignee not established)') : mine ? 'model correction assigned to you' : 'model finding (not assigned to a modeller)';
      actions = [A('View affected elements', 'model', { primary: true }), A('Open applicable requirement', 'navigate'), A('Draft clarification request', 'draft', { draftType: 'clarification' })];
      break;
    default: break;
  }
  if (['design-engineer', 'bim-modeller'].includes(role) && discipline && !inDiscipline && !mine && !receiving) relevant = false;
  // a superseded record is shown, not acted on: no message is drafted from it; the first action is to check the evidence
  if (item.evidence?.currency?.state === 'superseded') {
    actions = actions.filter(a => a.kind !== 'draft').map(({ primary, ...a }) => a);
    if (actions[0]) actions[0] = { ...actions[0], primary: true };
    relevance = `${relevance} · superseded record`;
  }
  return relevant ? { ...item, role: { id: role, relevance, mine, receiving, actions } } : null;
}

/** Register views (project-wide lists behind a navigation entry): every item of the types, with the role's actions where it has them. */
export const WORK_REGISTERS = Object.freeze({
  'issues-risks': { title: 'Issues & Risks', subtitle: 'Blockers, risks and outstanding prerequisites of the activities in the look-ahead', types: ['activity_readiness', 'procurement', 'deliverable', 'document_review', 'coordination', 'information_input', 'model_finding', 'modelling_task'], filter: i => i.type === 'activity_readiness' || (i.activities.length > 0 && i.priority.tier <= 3) },
  coordination: { title: 'Coordination Findings', subtitle: 'Coordination findings, their geometry and review state, and the activities they affect', types: ['coordination'] },
  'issue-resolution': { title: 'Issue Resolution', subtitle: 'What each coordination finding needs next', types: ['coordination'], limitation: 'Assignment, correction, verification and closure are not tracked here yet (Phase 4). Decisions are recorded in the coordination register; this view reads it.' },
  'model-quality': { title: 'Model Findings', subtitle: 'Model audit findings and failed approved-rule checks, by model and discipline', types: ['model_finding', 'information_gap'] },
  exchanges: { title: 'Information Exchanges', subtitle: 'Information providers, receivers, deadlines, delivery and validation state', types: ['information_input'] },
  'design-inputs': { title: 'Design Inputs', subtitle: 'Engineering inputs: what is required, who provides it, who waits for it', types: ['information_input', 'information_gap'], discipline: true },
  submissions: { title: 'Submissions & Reviews', subtitle: 'Submissions, reviews, approvals and acknowledgements', types: ['document_review', 'deliverable'], filter: i => i.type === 'document_review' || i.deliveryState !== 'authorised' },
  'modelling-tasks': { title: 'My Modelling Tasks', subtitle: 'Modelling tasks, what they wait for and when they are due', types: ['modelling_task'], discipline: true },
  'critical-deliverables': { title: 'Critical Deliverables', subtitle: 'Deliverables that block or put upcoming activities at risk, or are overdue', types: ['deliverable'], filter: i => i.overdue || (i.activities.length > 0 && i.priority.tier <= 3) },
  'model-deliverables': { title: 'Model Deliverables', subtitle: 'Model deliverables and their acceptance status', types: ['deliverable'], filter: i => /model|ifc/i.test(`${i.title} ${i.evidence?.registerTitle ?? ''} ${i.fields?.documentNumber ?? ''}`) },
  acknowledgements: { title: 'Acknowledgements', subtitle: 'Document reviews and whether their recipients have acknowledged them', types: ['document_review'], filter: i => i.fields?.acknowledgement !== null && i.fields?.acknowledgement !== undefined },
  'model-corrections': { title: 'Model Corrections', subtitle: 'Model audit findings and failed requirement checks with their affected elements. Nothing is assigned automatically.', types: ['model_finding'], discipline: true },
});
/** The items of a register (project-wide), each annotated for the role when it has actions there, else with a navigation action. */
export function registerItems(id, items, role, persona, discipline) {
  const def = WORK_REGISTERS[id];
  if (!def) return null;
  const inDisc = i => !def.discipline || !discipline || i.disciplines.includes(discipline) || disciplineOf(i.responsible?.role) === discipline || i.receivers.some(r => disciplineOf(r.role) === discipline);
  return items.filter(i => def.types.includes(i.type) && (!def.filter || def.filter(i)) && inDisc(i))
    .map(i => annotate(i, role, persona, null) ?? { ...i, role: { id: role, relevance: 'project register', mine: false, receiving: false, actions: [{ label: 'Investigate', kind: 'navigate', primary: true }, ...(i.model || ['coordination', 'model_finding'].includes(i.type) ? [{ label: 'View affected elements', kind: 'model' }] : [])] } });
}

const isDoneStatus = it => /^(approved|accepted|verified closed|cleared|complete|validated)/i.test(it.status ?? '');
/** Waiting for others / others waiting for me, from documented responsibilities and exchanges (not from role names alone). */
export function waitingViews(items, persona) {
  const forOthers = [], forMe = [];
  if (!persona.length) return { forOthers, forMe, note: 'No project role matches this perspective: waiting lists need documented responsibilities.' };
  for (const it of items) {
    if (['activity_readiness', 'governance_review'].includes(it.type)) continue;
    const prov = it.responsible?.role, provMine = matchesAny(prov, persona);
    const recv = it.receivers.filter(r => matchesAny(r.role, persona));
    const dependents = it.downstream.filter(d => !d.done && d.kind !== 'activity');
    // the persona waits when a documented exchange names it as receiver, or when its own record DIRECTLY depends on this one
    const myDependents = dependents.filter(d => d.depth === 1 && matchesAny(d.owner, persona));
    if (!provMine && !isDoneStatus(it) && (recv.length || myDependents.length)) forOthers.push({ via: recv.length ? 'documented exchange' : `your ${myDependents.map(d => d.id).join(', ')} depends on it`, item: it.id, required: it.title, provider: prov ?? 'not established', providerBasis: it.responsible?.basis ?? null, contact: it.responsible?.contact ?? null,
      requiredBy: recv[0]?.requiredBy ?? it.due, status: it.status, affected: it.downstream.filter(d => d.kind === 'deliverable').map(d => d.id), impact: it.activities.map(a => a.id).concat(it.downstream.filter(d => d.kind === 'activity').map(d => d.id)),
      validation: recv[0]?.status ?? 'documented', operational: it.unconfirmedLinks ? 'applicability awaiting engineering confirmation' : null, action: 'Draft information request' });
    if (provMine && (it.receivers.length || dependents.length)) forMe.push({ item: it.id, expected: it.title, receivers: [...new Set([...it.receivers.map(r => r.role), ...dependents.map(d => `${d.id} ${d.title}`)])], requiredBy: it.receivers[0]?.requiredBy ?? it.due, status: it.status,
      exposure: it.activities.map(a => a.id).concat(it.downstream.filter(d => d.kind === 'activity').map(d => d.id)), validation: it.receivers[0]?.status ?? 'register', operational: it.unconfirmedLinks ? 'applicability awaiting engineering confirmation' : null, action: 'Provide the information or agree a date' });
  }
  return { forOthers, forMe, note: null };
}

/** Role KPIs: counts of the role's own items (each carries the filter that lists them). No value is fixed; superseded records are not counted. */
export function roleKpis(role, items, all, ctx) {
  const k = (id, label, list, hint, value = list.length, tone = null) => ({ id, label, value, ids: list.map(i => i.id), hint, tone });
  const current = x => x.evidence?.currency?.state !== 'superseded';
  const by = f => items.filter(i => current(i) && f(i));
  const rev = i => i.fields?.coordination?.review?.key;
  const neverSubmitted = i => /not submitted|expected|missing/i.test(`${i.status} ${i.deliveryState}`);
  switch (role) {
    case 'project-manager': {
      const acts = all.filter(i => i.type === 'activity_readiness');
      return [k('upcoming', 'Upcoming activities', acts, `${ctx.activities - acts.length} ready · listed: the ones needing intervention`, ctx.activities), k('intervention', 'Activities needing intervention', acts, null, acts.length),
        k('blocked', 'Blocked activities', acts.filter(i => i.status === 'BLOCKED'), null, undefined, 'bad'), k('risk', 'Activities at risk', acts.filter(i => i.status === 'AT_RISK'), null, undefined, 'warn'),
        k('evidence', 'Insufficient evidence', acts.filter(i => i.status === 'INSUFFICIENT_EVIDENCE'))];
    }
    case 'bim-manager': {
      const findings = by(i => i.type === 'model_finding');
      return [k('findings', 'Open model findings', findings), k('failed', 'Corrections requested', by(i => i.type === 'model_finding' && /correction/i.test(i.status)), null, undefined, 'warn'),
        k('manual', 'Manual reviews', by(i => i.type === 'model_finding' && /manual/i.test(`${i.status} ${i.fields.checkResult}`))),
        k('models', 'Models with findings', findings, 'the findings behind the count are listed', new Set(findings.map(i => i.fields.model ?? i.disciplines[0] ?? '—')).size),
        k('deliveries', 'Outstanding model deliveries', by(i => i.type === 'deliverable' || i.type === 'information_gap'), 'model deliverables not accepted, and information-quality gaps', undefined, 'warn')];
    }
    case 'information-manager': return [k('expected', 'Outstanding deliverables', by(i => i.type === 'deliverable')), k('overdue', 'Overdue deliverables', by(i => i.type === 'deliverable' && i.overdue), null, undefined, 'bad'),
      k('exchanges', 'Pending information exchanges', by(i => i.type === 'information_input'), null, undefined, 'warn'),
      k('evidence', 'Insufficient evidence', by(i => i.type === 'deliverable' && /insufficient|unknown|not found/i.test(`${i.deliveryState}`))), k('governance', 'Governance items to review', by(i => i.type === 'governance_review'))];
    case 'bim-coordinator': return [k('open', 'Open coordination issues', by(i => i.type === 'coordination')), k('unreviewed', 'Awaiting review', by(i => rev(i) === 'unreviewed'), 'computed or imported, no decision yet', undefined, 'warn'),
      k('verified', 'Confirmed unresolved clashes', by(i => ['confirmed', 'correction_requested'].includes(rev(i))), 'confirmed by a review, not yet resolved', undefined, 'bad'),
      k('upcoming', 'Linked to upcoming activities', by(i => i.type === 'coordination' && i.activities.length)), k('awaiting', 'Awaiting resolution verification', by(i => rev(i) === 'awaiting_verification'))];
    case 'document-controller': return [k('awaiting', 'Documents awaiting review', by(i => i.type === 'document_review' && /pending|in review|not started/i.test(i.status)), null, undefined, 'warn'), k('overdue', 'Overdue reviews', by(i => i.type === 'document_review' && i.overdue), null, undefined, 'bad'),
      k('submissions', 'Outstanding submissions', by(i => i.type === 'deliverable' && neverSubmitted(i))), k('ack', 'Acknowledgements missing', by(i => i.fields.acknowledgement === 'No'), null, undefined, 'warn'), k('returned', 'Returned or rejected', by(i => /returned|rejected/i.test(`${i.status} ${i.deliveryState}`)), null, undefined, 'bad')];
    case 'design-engineer': return [k('mine', 'My responsibilities', by(i => i.role.mine)), k('inputs', 'Inputs I am waiting for', by(i => i.role.receiving && !i.role.mine), null, undefined, 'warn'), k('overdue', 'Overdue inputs', by(i => i.type === 'information_input' && i.overdue), null, undefined, 'bad'),
      k('deliverables', 'Deliverables waiting on inputs', by(i => i.type === 'information_input' && i.downstream.some(d => d.kind === 'deliverable')), 'the inputs they wait for are listed', new Set(by(i => i.type === 'information_input').flatMap(i => i.downstream.filter(d => d.kind === 'deliverable').map(d => d.id))).size),
      k('reviews', 'Technical reviews pending', by(i => i.type === 'document_review'))];
    case 'bim-modeller': return [k('assigned', 'Assigned modelling tasks', by(i => i.type === 'modelling_task' && i.role.mine)), k('corrections', 'Model corrections', by(i => i.type === 'model_finding' && i.role.mine), null, undefined, 'warn'), k('missing', 'Waiting for information', by(i => i.type === 'modelling_task' && (i.fields.waitingFor ?? []).length), null, undefined, 'warn'),
      k('unassigned', 'Unassigned model findings', by(i => i.type === 'model_finding' && !i.role.mine), 'not assigned to a modeller: never assigned automatically'), k('ready', 'Tasks ready to proceed', by(i => i.type === 'modelling_task' && !(i.fields.waitingFor ?? []).length && i.role.mine))];
    default: return [];
  }
}
/** Register KPIs (project-wide counts of the register's items, by the same status definitions). */
export function registerKpis(id, items) {
  const k = (kid, label, list, tone = null, value = list.length) => ({ id: kid, label, value, ids: list.map(i => i.id), hint: null, tone });
  const cur = items.filter(i => i.evidence?.currency?.state !== 'superseded');
  const rev = key => cur.filter(i => i.fields?.coordination?.review?.key === key);
  switch (id) {
    case 'coordination': case 'issue-resolution': return [k('open', 'Open findings', cur), k('unreviewed', 'Awaiting review', rev('unreviewed'), 'warn'), k('confirmed', 'Confirmed actionable', [...rev('confirmed'), ...rev('correction_requested')], 'bad'),
      k('intentional', 'Intentional', rev('intentional')), k('verify', 'Awaiting verification', rev('awaiting_verification'))];
    case 'model-quality': return [k('findings', 'Open findings', cur.filter(i => i.type === 'model_finding')), k('correction', 'Corrections requested', cur.filter(i => /correction/i.test(i.status)), 'warn'),
      k('blocking', 'Affecting upcoming work', cur.filter(i => i.priority.tier <= 3), 'bad'), k('gaps', 'Information-quality gaps', cur.filter(i => i.type === 'information_gap')), k('superseded', 'Superseded', items.filter(i => i.evidence?.currency?.state === 'superseded'))];
    case 'exchanges': case 'design-inputs': return [k('pending', 'Pending exchanges', cur.filter(i => i.type === 'information_input')), k('overdue', 'Overdue', cur.filter(i => i.overdue), 'bad'),
      k('unconfirmed', 'Dependencies awaiting confirmation', cur.filter(i => i.unconfirmedLinks), 'warn'), k('nocontact', 'Provider contact not established', cur.filter(i => i.responsible && !i.responsible.contact?.people?.length))];
    case 'submissions': return [k('reviews', 'Reviews in progress', cur.filter(i => i.type === 'document_review')), k('outstanding', 'Submissions outstanding', cur.filter(i => i.type === 'deliverable' && /not submitted|expected|missing/i.test(`${i.status} ${i.deliveryState}`))),
      k('overdue', 'Overdue', cur.filter(i => i.overdue), 'bad'), k('ack', 'Acknowledgements missing', cur.filter(i => i.fields.acknowledgement === 'No'), 'warn')];
    case 'modelling-tasks': return [k('tasks', 'Modelling tasks', cur), k('waiting', 'Waiting for information', cur.filter(i => (i.fields.waitingFor ?? []).length), 'warn'), k('due', 'Due in the period', cur.filter(i => i.priority.tier <= 4))];
    case 'model-corrections': return [k('findings', 'Findings', cur), k('elements', 'With affected elements', cur.filter(i => i.model?.globalIds?.length || /^(AF|VF)-/.test(i.sourceId))), k('unassigned', 'Not assigned to a modeller', cur.filter(i => !/modell?er/i.test(i.responsible?.role ?? '')))];
    case 'critical-deliverables': case 'model-deliverables': return [k('outstanding', 'Outstanding', cur), k('overdue', 'Overdue', cur.filter(i => i.overdue), 'bad'), k('blocking', 'Blocking upcoming work', cur.filter(i => i.priority.tier === 1), 'bad'),
      k('notsubmitted', 'Not submitted', cur.filter(i => /not submitted|expected|missing/i.test(`${i.status} ${i.deliveryState}`)), 'warn'), k('review', 'Submitted, awaiting acceptance', cur.filter(i => /submitted|review/i.test(`${i.status} ${i.deliveryState}`) && !/not submitted/i.test(i.status ?? '')))];
    case 'acknowledgements': return [k('reviews', 'Reviews', cur), k('missing', 'Acknowledgement missing', cur.filter(i => i.fields.acknowledgement === 'No'), 'warn'), k('overdue', 'Overdue reviews', cur.filter(i => i.overdue), 'bad')];
    case 'issues-risks': return [k('blocked', 'Blocked activities', cur.filter(i => i.type === 'activity_readiness' && i.status === 'BLOCKED'), 'bad'), k('risk', 'At-risk activities', cur.filter(i => i.type === 'activity_readiness' && i.status === 'AT_RISK'), 'warn'),
      k('blockers', 'Blocking prerequisites', cur.filter(i => i.type !== 'activity_readiness' && i.priority.tier === 1), 'bad'), k('risks', 'Risk prerequisites', cur.filter(i => i.type !== 'activity_readiness' && i.priority.tier === 3)), k('coordination', 'Coordination exposure', cur.filter(i => i.type === 'coordination'))];
    default: return [];
  }
}

export { peopleFor };
