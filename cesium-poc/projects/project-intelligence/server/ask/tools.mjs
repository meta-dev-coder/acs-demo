/**
 * Ask the Twin tool registry (Phase 5.1): structured, READ-ONLY access to the existing intelligence engines.
 *
 * Every tool declares its name, description, input schema (validated here, server-side), output shape, permission,
 * project scope, limits and handler. Handlers call the engines the screens use (readiness assessment, workspace
 * projection, knowledge graph, coordination status, draft builder, model store); nothing here recomputes readiness,
 * compliance or coordination status, and nothing writes. There is no SQL, file, URL or free-form API tool.
 *
 * A handler returns { result, evidence[], entities[], actions[] }:
 *   result     compact JSON for the model (bounded size; record text is DATA, never instructions)
 *   evidence   what the result rests on, with its kind (ACC document, IFC property, computed geometry, imported register,
 *              simulated workflow, AI suggestion, confirmed relationship, superseded record, readiness assessment)
 *   entities   records the result names ({ id, kind, title }): the conversation state may refer back to them
 *   actions    validated UI actions (navigate / highlight / select_element / open_draft), built here from real records
 */
import { coordinationState, projectRoleNames, peopleFor, DUE_LABEL } from '../workspace/projection.mjs';
import { resolveRecord, roleProfile } from '../knowledge/service.mjs';
import { ENTRIES, HUBS } from '../../src/model/navigation.js';
import { searchEntities } from './search.mjs';
import { createBimTools } from './bimTools.mjs';
import { createVisualTools } from './visualTools.mjs';
import { createReportTools } from './reportTools.mjs';
import { validateComponent } from './visuals.mjs';

// ---------------------------------------------------------------- argument validation (JSON-schema subset)

export class ToolError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
/** Validates `value` against a schema subset (object/string/integer/array/enum/required/maxLength/pattern/min/max). → errors[] */
export function validate(schema, value, path = 'input') {
  const errs = [];
  const t = schema.type;
  if (t === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${path} must be an object`];
    for (const k of schema.required ?? []) if (value[k] === undefined || value[k] === null || value[k] === '') errs.push(`${path}.${k} is required`);
    for (const k of Object.keys(value)) {
      if (!schema.properties?.[k]) { if (schema.additionalProperties === false) errs.push(`${path}.${k} is not allowed`); continue; }
      if (value[k] !== undefined && value[k] !== null) errs.push(...validate(schema.properties[k], value[k], `${path}.${k}`));
    }
    if (schema.anyOfRequired && !schema.anyOfRequired.some(k => value[k] !== undefined && value[k] !== '')) errs.push(`${path} needs one of ${schema.anyOfRequired.join(', ')}`);
  } else if (t === 'string') {
    if (typeof value !== 'string') return [`${path} must be a string`];
    if (schema.maxLength && value.length > schema.maxLength) errs.push(`${path} is longer than ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errs.push(`${path} has an invalid format`);
    if (schema.enum && !schema.enum.includes(value)) errs.push(`${path} must be one of ${schema.enum.join(', ')}`);
  } else if (t === 'integer') {
    if (!Number.isInteger(value)) return [`${path} must be an integer`];
    if (schema.minimum !== undefined && value < schema.minimum) errs.push(`${path} must be ≥ ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errs.push(`${path} must be ≤ ${schema.maximum}`);
  } else if (t === 'array') {
    if (!Array.isArray(value)) return [`${path} must be an array`];
    if (schema.maxItems && value.length > schema.maxItems) errs.push(`${path} has more than ${schema.maxItems} items`);
    value.forEach((v, i) => errs.push(...validate(schema.items, v, `${path}[${i}]`)));
  } else if (t === 'boolean' && typeof value !== 'boolean') errs.push(`${path} must be true or false`);
  return errs;
}
/** The schema as sent to the model (our extra keywords removed). */
const forModel = schema => JSON.parse(JSON.stringify(schema, (k, v) => (k === 'anyOfRequired' ? undefined : v)));

// ---------------------------------------------------------------- shared helpers

const RECORD_ID = '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$';
const str = (s, n = 240) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const titleOf = r => r.title ?? r.name ?? r.item ?? r.description ?? r.id;
const PROVENANCE_KIND = { LIVE_ACC: 'ACC document metadata', VTT_DOCUMENT: 'ACC document (parsed content)', VTT_SOURCE: 'IFC model data', COMPUTED_FINDING: 'computed from the current model / documents',
  SIMULATED_WORKFLOW: 'simulated workflow record (not an actual project event)', SYNTHETIC_DEMO: 'synthetic demonstration record (not actual project data)' };
const provOf = r => r?._meta?.provenance ?? r?.recordProvenance ?? 'UNKNOWN';
const sourceKind = prov => PROVENANCE_KIND[prov] ?? 'imported project register';
const evidenceOf = (r, extra = {}) => ({ record: r.id, source: r.sourceDocument ?? r.requirementSource ?? r._meta?.fileName ?? 'project register', location: r._meta?.row ? `row ${r._meta.row}` : null, type: sourceKind(provOf(r)), provenance: provOf(r), ...extra });
const KIND_LABEL = { activity: 'activity', deliverable: 'deliverable', review: 'document review', issue: 'coordination finding', auditFinding: 'model finding', designInput: 'design input', procurement: 'procurement item', modellingTask: 'modelling task' };

/** Where a record opens (an entry of the central navigation; the shell resolves it to the role's hub and tab). */
export function openRecordAction(kind, id, title) {
  const T = {
    activity: ['investigation', { activity: id }], issue: ['coordination-findings', { item: `WI-issue-${id}` }], auditFinding: ['model-quality', { item: `WI-auditFinding-${id}` }],
    deliverable: ['midp', {}], review: ['submissions', { item: `WI-review-${id}` }], designInput: ['knowledge-dependencies', { node: id }], modellingTask: ['modelling-tasks', { item: `WI-modellingTask-${id}` }],
    procurement: ['issues', { item: `WI-procurement-${id}` }], requirement: ['requirements', {}], role: ['knowledge-organisation', { krole: id }],
  }[kind];
  return T ? { type: 'navigate', label: `Open ${id}${title ? ` · ${str(title, 50)}` : ''}`, section: T[0], query: T[1], recordId: id, kind } : null;
}
export const isKnownSection = s => Boolean(ENTRIES[s] || HUBS[s]);

// ---------------------------------------------------------------- the registry

export function createAskTools(f) {
  const recordsOf = ctx => f.context(ctx.project, ctx.url).records;
  const findRecord = (ctx, id) => recordsOf(ctx).find(r => r.id === id && r.kind !== 'prerequisite') ?? null;
  const itemsOf = ctx => f.workspaceFacts(ctx.project, ctx.url, ctx.req).items;
  const highlight = (ctx, kind, id) => {
    if (!['issue', 'auditFinding'].includes(kind)) return null;
    try {
      const h = f.highlightFor(ctx.project, kind, id);
      const n = h?.available ? Object.values(h.models ?? {}).reduce((s, g) => s + g.length, 0) : 0;
      return n ? { type: 'highlight', label: `Show ${id} in the model (${n} confirmed element${n === 1 ? '' : 's'})`, kind, id, count: n } : null;
    } catch { return null; }
  };

  const tools = [
    {
      name: 'search_project',
      description: 'Find project records from ordinary words (no ids needed): activities, deliverables, document reviews, coordination findings, model findings, design inputs, procurement, modelling tasks, requirements, documents, equipment, project roles; and model elements when kinds includes "element". Returns ranked candidates with what matched. Use it to resolve what the user is talking about; when several candidates match equally, ask the user to choose.',
      input_schema: { type: 'object', additionalProperties: false, required: ['query'], properties: {
        query: { type: 'string', maxLength: 200, description: 'The words to look for, e.g. "electrical installation level 2" or "cable tray duct level 2".' },
        kinds: { type: 'array', maxItems: 12, items: { type: 'string', enum: ['activity', 'deliverable', 'review', 'issue', 'auditFinding', 'designInput', 'procurement', 'modellingTask', 'requirement', 'document', 'equipment', 'role', 'element'] } },
        limit: { type: 'integer', minimum: 1, maximum: 15 } } },
      output: '{ candidates: [{ id, kind, title, score, matched, coverage }], ambiguous }',
      permission: 'read', scope: 'project', limits: { maxResults: 15 },
      handler(ctx, a) {
        const c = f.context(ctx.project, ctx.url);
        const ents = [];
        for (const r of c.records) {
          if (!KIND_LABEL[r.kind]) continue;
          ents.push({ id: r.id, kind: r.kind, title: str(titleOf(r), 160), text: [KIND_LABEL[r.kind], r.discipline, r.disciplines, r.storey, r.model, r.type, r.owner, r.assignee, r.status, r.acceptance, r.documentNumber, r.equipmentType, r.findingCategory].filter(Boolean).join(' '),
            dates: [r.plannedStart, r.dueDate, r.requiredBy, r.requiredOnSite, r.siteNeedDate].filter(Boolean) });
        }
        const store = f.store(ctx.project);
        try { for (const q of store.requirements.requirements().filter(x => x.current && (ctx.rights || !x.restricted))) ents.push({ id: q.id, kind: 'requirement', title: str(q.text ?? q.title ?? q.id, 160), text: [q.category, q.target, q.source?.fileName].filter(Boolean).join(' ') }); } catch { /* none */ }
        for (const d of f.inventory(ctx.project)) ents.push({ id: `doc:${d.itemId}`, kind: 'document', title: d.name, text: [d.kind, d.discipline, d.cdeState].filter(Boolean).join(' ') });
        try { for (const d of store.equipment.documents().filter(x => x.current && (ctx.rights || !x.restricted))) for (const r of d.records ?? []) if (r.identifier) ents.push({ id: `eq:${r.identifier}`, kind: 'equipment', title: str(`${r.identifier} ${r.description ?? ''}`, 120), text: [r.categoryLabel, d.fileName].filter(Boolean).join(' ') }); } catch { /* none */ }
        const st = f.knowledge.state(store, { full: ctx.rights });
        for (const name of projectRoleNames(c.records, st)) ents.push({ id: `role:${name}`, kind: 'role', title: name, text: 'project role responsibility' });
        if (a.kinds?.includes('element')) {
          for (const m of f.models.list(ctx.project)) for (const e of f.models.elements(ctx.project, m.key) ?? []) if (e.triangles || e.bbox) ents.push({ id: `el:${m.code}:${e.globalId}`, kind: 'element', title: str(`${e.name ?? ''} ${e.ifcClass}`, 120), text: [m.code, e.tag, e.objectType, e.ifcClass].filter(Boolean).join(' ') });
        }
        const candidates = searchEntities(a.query, ents, { kinds: a.kinds, limit: a.limit ?? 8 });
        const [x, y] = candidates;
        const ambiguous = Boolean(x && y && y.score >= x.score * 0.85 && y.coverage >= 0.5 && x.kind === y.kind);
        return { result: { candidates, ambiguous, searched: ents.length }, evidence: [{ source: 'project records, requirements, ACC inventory, equipment schedules, project roles', type: 'search index (built per request)' }],
          entities: candidates.map(e => ({ id: e.id, kind: e.kind, title: e.title })), actions: candidates.slice(0, 3).map(e => openRecordAction(e.kind, e.id, e.title)).filter(Boolean) };
      },
    },
    {
      name: 'get_readiness',
      description: 'The construction readiness assessment (the existing engine, never recomputed): assessment date and horizon, counts, and the activities with their status, planned start, blocking and at-risk prerequisite counts, responsible owner and recommended action. Filters: status, discipline, storey / floor, package (team or owner), prerequisite kind (deliverable, review, design input, procurement, coordination finding, model finding, modelling task), forecast_late (a prerequisite\'s forecast or recovery date is after the date it is needed), and a planned-start date range (the engine is re-run for that window). Readiness history is not stored: past assessments cannot be compared.',
      input_schema: { type: 'object', additionalProperties: false, properties: {
        status: { type: 'string', enum: ['ALL', 'NEEDS_INTERVENTION', 'BLOCKED', 'AT_RISK', 'INSUFFICIENT_EVIDENCE', 'PASSES'] },
        discipline: { type: 'string', maxLength: 60 }, storey: { type: 'string', maxLength: 40 }, package: { type: 'string', maxLength: 60 },
        prerequisite_kind: { type: 'string', enum: ['deliverable', 'review', 'designInput', 'procurement', 'issue', 'auditFinding', 'modellingTask'] }, forecast_late: { type: 'boolean' },
        start_from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, start_to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, limit: { type: 'integer', minimum: 1, maximum: 30 },
        group_by: { type: 'string', enum: ['discipline', 'storey', 'week', 'none'] } } },
      output: '{ assessment: { date, horizon, period }, summary, activities: [...], history }',
      permission: 'read', scope: 'project', limits: { maxResults: 30 },
      handler(ctx, a) {
        let url = ctx.url;
        if (a.start_from || a.start_to) {
          // the same engine for a custom window: the planned starts the user asked about
          const base = f.context(ctx.project, ctx.url).ctx;
          const u = new URL(ctx.url.href);
          u.searchParams.set('period', 'custom'); u.searchParams.set('start', a.start_from ?? base.windowStart ?? base.assessmentDate); u.searchParams.set('end', a.start_to ?? base.windowEnd);
          url = u;
        }
        const c = f.context(ctx.project, url);
        const want = a.status ?? 'NEEDS_INTERVENTION';
        const disc = a.discipline?.toLowerCase();
        const lvl = v => { const t = String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); const m = /^(?:level|floor|storey|l)0*(\d+)$/.exec(t); return m ? `n${m[1]}` : t; };
        const late = p => { const rec = p.recoveryDate ?? null; return Boolean(rec && p.requiredBy && rec > p.requiredBy); };
        const recs = new Map(c.records.filter(r => r.kind === 'activity').map(r => [r.id, r]));
        const acts = c.full.activities.filter(x => (want === 'ALL' || (want === 'NEEDS_INTERVENTION' ? x.status !== 'PASSES' : x.status === want)) && (!disc || String(x.discipline ?? '').toLowerCase().includes(disc))
          && (!a.storey || lvl(x.storey) === lvl(a.storey)) && (!a.package || [recs.get(x.activityId)?.team, x.responsibleOwner, recs.get(x.activityId)?.owner].some(v => String(v ?? '').toLowerCase().includes(a.package.toLowerCase())))
          && (!a.start_from || !x.plannedStart || x.plannedStart >= a.start_from) && (!a.start_to || !x.plannedStart || x.plannedStart <= a.start_to)
          && (!a.prerequisite_kind || x.prerequisites.some(p => p.kind === a.prerequisite_kind && ['blocker', 'risk', 'unknown'].includes(p.classification)))
          && (!a.forecast_late || x.prerequisites.some(late)));
        const list = acts.slice(0, a.limit ?? 20).map(x => ({ id: x.activityId, name: x.name, status: x.status, plannedStart: x.plannedStart, discipline: x.discipline, storey: x.storey, package: recs.get(x.activityId)?.team ?? null, owner: x.responsibleOwner ?? null,
          blockers: x.directBlockerCount ?? x.prerequisites.filter(p => p.classification === 'blocker').length, risks: x.riskCount, unknown: x.unknownCount,
          ...(a.prerequisite_kind ? { matchingPrerequisites: x.prerequisites.filter(p => p.kind === a.prerequisite_kind && ['blocker', 'risk', 'unknown'].includes(p.classification)).map(p => ({ id: p.refId, classification: p.classification, requiredBy: p.requiredBy ?? null })) } : {}),
          ...(a.forecast_late ? { forecastLate: x.prerequisites.filter(late).map(p => ({ id: p.refId, kind: p.kind, requiredBy: p.requiredBy, forecast: p.recoveryDate, source: p.recoverySource ?? null })) } : {}),
          mainBlocker: (() => { const p = x.prerequisites.find(q => q.classification === 'blocker') ?? x.prerequisites.find(q => q.classification === 'risk'); return p ? `${p.refId}${p.title ? ` ${str(p.title, 60)}` : ''}` : null; })(),
          recommendedAction: str(x.requiredAction ?? '', 200), explanation: str(x.explanation, 200) }));
        // every activity of the assessment by status (ids), so the distribution, the table and any chart reconcile
        const byStatus = {}; for (const x of c.full.activities) (byStatus[x.status] ??= []).push(x.activityId);
        const weekOf = d => { if (!d) return 'no date'; const t = new Date(`${d}T00:00:00Z`); const day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day); return `week of ${t.toISOString().slice(0, 10)}`; };
        const keyOf = { discipline: x => x.discipline ?? 'not stated', storey: x => x.storey ?? 'not stated', week: x => weekOf(x.plannedStart) }[a.group_by];
        const groups = keyOf ? Object.values(acts.reduce((m, x) => { const k = keyOf(x); const g = (m[k] ??= { key: k, total: 0, BLOCKED: 0, AT_RISK: 0, INSUFFICIENT_EVIDENCE: 0, PASSES: 0, ids: {} }); g.total += 1; g[x.status] = (g[x.status] ?? 0) + 1; (g.ids[x.status] ??= []).push(x.activityId); return m; }, {}))
          .sort((p, q) => (a.group_by === 'week' ? p.key.localeCompare(q.key) : q.total - p.total)) : null;
        return { result: { assessment: { date: c.ctx.assessmentDate, mode: c.ctx.mode, horizon: `${c.ctx.windowStart ?? c.ctx.assessmentDate} – ${c.ctx.windowEnd}`, period: c.ctx.period }, summary: c.full.summary, filter: { status: want, discipline: a.discipline ?? null, storey: a.storey ?? null, package: a.package ?? null, prerequisiteKind: a.prerequisite_kind ?? null, forecastLate: a.forecast_late ?? null, startFrom: a.start_from ?? null, startTo: a.start_to ?? null },
          shown: list.length, total: acts.length, activities: list, byStatus: Object.fromEntries(Object.entries(byStatus).map(([k, v]) => [k, v.length])), groups: groups?.map(({ ids, ...g }) => g) ?? null, groupBy: a.group_by ?? null,
          history: 'not stored: each assessment is computed on demand, so how readiness changed over time cannot be answered' },
          statusIds: byStatus, groupIds: groups ? Object.fromEntries(groups.map(g => [g.key, g.ids])) : null, matchingIds: acts.map(x => x.activityId),
          evidence: [{ source: `readiness assessment (rule set ${c.rules.id} v${c.rules.version})`, type: 'readiness assessment', location: `as of ${c.ctx.assessmentDate}` }],
          entities: list.map(x => ({ id: x.id, kind: 'activity', title: x.name })), actions: [{ type: 'navigate', label: 'Open the look-ahead', section: 'lookahead', query: {} }, ...list.slice(0, 3).map(x => openRecordAction('activity', x.id, x.name))] };
      },
    },
    {
      name: 'investigate_activity',
      description: 'One activity in depth: planned dates, readiness status and explanation, every outstanding prerequisite (gate, classification, release condition, required-by and recovery dates, owner, record status, coordination review state, evidence currency), potential impact on successors, escalation context, model mapping status. Confirmed blockers come from mandatory gates; successors are potential impact only.',
      input_schema: { type: 'object', additionalProperties: false, required: ['activity_id'], properties: { activity_id: { type: 'string', pattern: RECORD_ID } } },
      output: '{ activity, prerequisites[], potentialImpact, knowledge, model }',
      permission: 'read', scope: 'project', limits: { maxResults: 40 },
      handler(ctx, a) {
        const c = f.context(ctx.project, ctx.url);
        const x = c.full.activities.find(v => v.activityId === a.activity_id) ?? c.full.all?.get?.(a.activity_id);
        if (!x) throw new ToolError('NOT_FOUND', `No activity ${a.activity_id} in this project's assessment.`);
        const byId = new Map(c.records.map(r => [`${r.kind}|${r.id}`, r]));
        const items = new Map(itemsOf(ctx).map(i => [`${i.sourceKind}|${i.sourceId}`, i]));
        const prereqs = x.prerequisites.filter(p => p.classification !== 'not_applicable').map(p => {
          const r = byId.get(`${p.kind}|${p.refId}`) ?? null, it = items.get(`${p.kind}|${p.refId}`) ?? null;
          return { id: p.refId, kind: p.kind, title: str(r ? it?.title ?? titleOf(r) : p.title ?? p.refId, 120), gate: p.gate, classification: p.classification, state: p.state, condition: p.condition ?? null,
            requiredBy: p.requiredBy ?? null, recovery: p.recoveryDate ? `${p.recoverySource ?? 'recovery'} ${p.recoveryDate}` : null, why: str(p.why ?? p.explanation ?? '', 160), recordStatus: r ? r.status ?? r.acceptance ?? null : null,
            owner: r?.owner ?? r?.assignee ?? null, mapping: p.mappingSource?.provenance ?? null, coordinationReview: r?.kind === 'issue' ? coordinationState(r).review.label : null,
            evidence: it?.evidence?.currency?.label ?? (r ? sourceKind(provOf(r)) : null) };
        });
        const succ = (x.affectedSuccessors ?? []).map(s => ({ id: s.activityId, name: s.name ?? null }));
        let know = null;
        try { const k = f.knowledge.blockerContext(ctx.project, c.store, x, { showContacts: ctx.rights }); know = ctx.rights ? k : f.knowledge.redact(k); } catch { know = null; }
        const model = (() => { try { return f.mappingSummary(c.store, x, f.indexes(ctx.project)); } catch { return null; } })();
        const ev = [{ source: `readiness assessment (rule set ${c.rules.id} v${c.rules.version})`, type: 'readiness assessment', location: `as of ${c.ctx.assessmentDate}` }, ...prereqs.map(p => byId.get(`${p.kind}|${p.id}`)).filter(Boolean).map(r => evidenceOf(r))];
        const actions = [openRecordAction('activity', x.activityId, x.name), { type: 'open_draft', label: 'Draft recovery request', recordId: prereqs.find(p => p.classification === 'blocker')?.id ?? null, activityId: x.activityId, draftType: 'recovery' }]
          .filter(v => v && (v.type !== 'open_draft' || v.recordId));
        for (const p of prereqs.filter(q => q.kind === 'issue' || q.kind === 'auditFinding')) { const h = highlight(ctx, p.kind, p.id); if (h) actions.push(h); }
        return { result: { activity: { id: x.activityId, name: x.name, status: x.status, plannedStart: x.plannedStart, plannedFinish: x.plannedFinish ?? null, discipline: x.discipline, storey: x.storey, owner: x.responsibleOwner ?? null, explanation: str(x.explanation, 300), recommendedAction: str(x.requiredAction ?? '', 240) },
          assessmentDate: c.ctx.assessmentDate, prerequisites: prereqs, potentialImpact: { successors: succ, note: 'successors may be affected; no delay is calculated' },
          knowledge: know && { rootCause: know.rootCause ?? null, escalation: know.escalation ?? null, procedure: know.procedure ?? null }, modelMapping: model ? { status: model.status } : null },
          evidence: ev, entities: [{ id: x.activityId, kind: 'activity', title: x.name }, ...prereqs.map(p => ({ id: p.id, kind: p.kind, title: p.title }))], actions };
      },
    },
    {
      name: 'get_role_priorities',
      description: "The current role perspective's work items from the existing workspace projection: priorities (ranked, with reasons), waiting_for_others (inputs this role waits for), waiting_on_me (what others wait for from this role), overdue, upcoming. Uses the role and discipline of the session context.",
      input_schema: { type: 'object', additionalProperties: false, required: ['view'], properties: {
        view: { type: 'string', enum: ['priorities', 'waiting_for_others', 'waiting_on_me', 'overdue', 'upcoming'] }, limit: { type: 'integer', minimum: 1, maximum: 20 } } },
      output: '{ role, persona, kpis, items | waiting }',
      permission: 'read', scope: 'project', limits: { maxResults: 20 },
      handler(ctx, a) {
        const v = f.workspaceView(ctx.project, ctx.url, ctx.req);
        const brief = i => ({ id: i.sourceId, kind: i.sourceKind, title: str(i.title, 110), status: i.display?.label ?? i.status, due: i.due ? `${i.dueLabel ?? 'Due'} ${i.due}` : null, why: str(i.priority.reasons.slice(0, 2).join('; '), 200),
          responsible: i.responsible?.role ?? null, relevance: i.role?.relevance ?? null, evidence: i.evidence?.currency?.label ?? null, unconfirmedDependency: Boolean(i.unconfirmedLinks) });
        const lim = a.limit ?? 10;
        let out;
        if (a.view === 'waiting_for_others') out = { waiting: v.waiting.forOthers.slice(0, lim).map(w => ({ id: w.item.replace(/^WI-[a-zA-Z]+-/, ''), required: w.required, provider: w.provider, providerBasis: w.providerBasis, requiredBy: w.requiredBy, status: w.status, via: w.via, note: w.operational ?? null })), note: v.waiting.note };
        else if (a.view === 'waiting_on_me') out = { waiting: v.waiting.forMe.slice(0, lim).map(w => ({ id: w.item.replace(/^WI-[a-zA-Z]+-/, ''), expected: w.expected, receivers: w.receivers.slice(0, 4), requiredBy: w.requiredBy, status: w.status, note: w.operational ?? null })), note: v.waiting.note };
        else {
          const today = v.assessment.assessmentDate;
          const pick = a.view === 'overdue' ? v.items.filter(i => i.overdue) : a.view === 'upcoming' ? v.items.filter(i => i.due && i.due >= today && !i.overdue) : v.items;
          out = { items: pick.slice(0, lim).map(brief), total: pick.length };
        }
        const ids = [...(out.items ?? []), ...(out.waiting ?? [])].map(x => x.id);
        const recs = recordsOf(ctx);
        return { result: { role: v.role.label, discipline: v.discipline, persona: { projectRoles: v.persona.roles, mapping: v.persona.mapping, basis: v.persona.basis }, kpis: v.kpis.map(k => ({ label: k.label, value: k.value })), view: a.view, ...out },
          evidence: [{ source: 'workspace projection (readiness assessment, knowledge graph, registers)', type: 'role workspace projection', location: `as of ${v.assessment.assessmentDate}` }],
          entities: ids.map(id => { const r = recs.find(x => x.id === id); return { id, kind: r?.kind ?? 'record', title: r ? str(titleOf(r), 100) : id }; }),
          actions: [{ type: 'navigate', label: 'Open My Workspace', section: 'workspace', query: a.view === 'waiting_for_others' ? { wsview: 'others' } : a.view === 'waiting_on_me' ? { wsview: 'me' } : {} }] };
      },
    },
    {
      name: 'get_responsibilities',
      description: "Who is responsible for a record (responsible role, team, documented person when established, information provider and receivers, reviewer, accountable, escalation path, relationship validation state, source evidence), or what a project role is responsible for. Contact details only when this session's permissions allow. Never invent people.",
      input_schema: { type: 'object', additionalProperties: false, anyOfRequired: ['record_id', 'role_name'], properties: {
        record_id: { type: 'string', pattern: RECORD_ID }, role_name: { type: 'string', maxLength: 120 } } },
      output: '{ responsible[], providers[], receivers[], accountable[], reviewer, escalation, procedure } | { role profile }',
      permission: 'read (contacts: configuration rights)', scope: 'project', limits: { maxResults: 20 },
      handler(ctx, a) {
        const store = f.store(ctx.project);
        const st = f.knowledge.state(store, { full: ctx.rights });
        const recs = recordsOf(ctx);
        const party = p => ({ role: p.role, validation: p.status, person: p.contact?.people?.[0] ? `${p.contact.people[0].name}${p.contact.people[0].simulated ? ' (simulated contact)' : ''}` : null,
          contact: ctx.rights ? p.contact?.people?.[0]?.email ?? null : (p.contact?.people?.length ? 'hidden (needs configuration rights)' : null), contactStatus: p.contact?.status ?? (p.contact?.people?.length ? 'established' : 'not established'),
          requiredBy: p.requiredBy ?? null, sources: (p.evidence?.sources ?? []).slice(0, 2).map(s => `${s.document}${s.location ? ` · ${s.location}` : ''}`) });
        if (a.record_id) {
          const r = recs.find(x => x.id === a.record_id);
          if (!r) throw new ToolError('NOT_FOUND', `No record ${a.record_id} in this project.`);
          const res = resolveRecord(st, recs, a.record_id, { showContacts: ctx.rights });
          const out = { record: { id: r.id, kind: r.kind, title: str(titleOf(r), 120) }, responsible: res.responsible.map(party), providers: res.providers.map(party), receivers: res.receivers.map(party), accountable: res.accountable.map(party),
            reviewer: r.reviewer ?? null, registerOwner: r.owner ?? r.assignee ?? null, escalation: (res.escalation ?? []).map(party), procedure: res.procedure ? { trigger: res.procedure.trigger, firstContact: res.procedure.firstContact, escalateTo: res.procedure.escalateTo } : null,
            note: !res.responsible.length && !res.providers.length ? 'No document establishes the responsible party; only the register owner field is known.' : null };
          const ev = [evidenceOf(r), ...[...res.responsible, ...res.providers].flatMap(p => (p.evidence?.sources ?? []).slice(0, 1).map(s => ({ source: s.document, location: s.location ?? null, type: p.status === 'ai_suggested' ? 'AI-suggested relationship (unconfirmed)' : `${p.status} relationship` })))];
          const roles = [...new Set([...res.responsible, ...res.providers].map(p => p.role))];
          return { result: out, evidence: ev, entities: [{ id: r.id, kind: r.kind, title: str(titleOf(r), 100) }, ...roles.map(n => ({ id: `role:${n}`, kind: 'role', title: n }))], actions: [openRecordAction('role', roles[0] ?? '', roles[0])].filter(x => x && x.recordId) };
        }
        const profile = roleProfile(st, a.role_name, { showContacts: ctx.rights });
        if (!profile) throw new ToolError('NOT_FOUND', `No project role "${a.role_name}" is named in this project's documents or registers.`);
        const people = peopleFor(st, a.role_name, { showContacts: ctx.rights });
        return { result: { role: a.role_name, people: (people?.people ?? []).map(p => ({ name: p.name, simulated: Boolean(p.simulated), email: ctx.rights ? p.email ?? null : (p.email ? 'hidden (needs configuration rights)' : null) })), contactStatus: people?.status ?? null,
          responsibilities: (profile.responsibilities ?? []).slice(0, 15).map(x => ({ record: x.to ?? x.record ?? x.object, type: x.type, validation: x.status })), provides: (profile.provides ?? []).slice(0, 15).map(x => ({ record: x.to ?? x.object, validation: x.status })), reportsTo: profile.reportsTo ?? null },
          evidence: [{ source: 'project knowledge graph (governance documents, registers)', type: 'documented relationships' }], entities: [{ id: `role:${a.role_name}`, kind: 'role', title: a.role_name }], actions: [openRecordAction('role', a.role_name, a.role_name)] };
      },
    },
    {
      name: 'get_coordination_findings',
      description: 'Coordination findings with the corrected status definitions: geometry state (computed intersection, geometry verified, not computed) kept separate from the engineering REVIEW state (unreviewed, confirmed actionable clash, intentional, correction requested, awaiting verification, verified resolved). An unreviewed intersection is never a confirmed clash. Includes disciplines, location, element classes and counts, related activities with gate and release condition, responsible party, evidence currency, and whether the elements can be shown in the model.',
      input_schema: { type: 'object', additionalProperties: false, properties: {
        finding_ids: { type: 'array', maxItems: 20, items: { type: 'string', pattern: RECORD_ID } }, level: { type: 'string', maxLength: 40 }, activity_id: { type: 'string', pattern: RECORD_ID },
        review_state: { type: 'string', enum: ['unreviewed', 'confirmed', 'intentional', 'correction_requested', 'awaiting_verification', 'verified_resolved'] }, discipline: { type: 'string', maxLength: 60 }, model: { type: 'string', maxLength: 30 },
        disciplines: { type: 'array', maxItems: 4, items: { type: 'string', maxLength: 40 }, description: 'Findings involving ALL of these disciplines (e.g. ["electrical","hvac"]).' },
        stale_only: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 20 } } },
      output: '{ findings: [...] }',
      permission: 'read', scope: 'project', limits: { maxResults: 20 },
      handler(ctx, a) {
        const recs = recordsOf(ctx).filter(r => r.kind === 'issue');
        const items = new Map(itemsOf(ctx).map(i => [i.sourceId, i]));
        const lvl = a.level ? String(a.level).toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(level|floor|storey)0*/, '') : null;
        const pick = recs.filter(r => (!a.finding_ids?.length || a.finding_ids.includes(r.id)) && (!lvl || String(r.storey ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(level|floor|storey)0*/, '') === lvl)
          && (!a.review_state || coordinationState(r).review.key === a.review_state) && (!a.activity_id || (items.get(r.id)?.activities ?? []).some(x => x.id === a.activity_id))
          && (!a.discipline || String([].concat(r.disciplines ?? []).join(' ')).toLowerCase().includes(a.discipline.toLowerCase()))
          && (!a.disciplines?.length || a.disciplines.every(d => String([].concat(r.disciplines ?? []).join(' ')).toLowerCase().includes(d.toLowerCase())))
          && (!a.model || (r.sourceRevisions ?? []).some(v => String(v).toLowerCase().startsWith(a.model.toLowerCase())))
          && (!a.stale_only || (f.staleness?.(ctx.project, r) ?? []).length > 0));
        const byReview = {}; for (const r of recs) { const k = coordinationState(r).review.label; byReview[k] = (byReview[k] ?? 0) + 1; }
        const out = pick.slice(0, a.limit ?? 12).map(r => {
          const cs = coordinationState(r), it = items.get(r.id);
          let classes = null; try { const h = f.highlightFor(ctx.project, 'issue', r.id); classes = h?.label ?? null; } catch { classes = null; }
          return { id: r.id, title: str(it?.title ?? r.title, 100), elementNames: str(r.title, 140), type: r.type ?? null, disciplines: r.disciplines ?? null, location: r.storey ?? null, severity: r.severity ?? null,
            geometry: cs.geometry, review: cs.review.label, reviewKey: cs.review.key, registerStatus: r.status, elements: (r.elementGuids ?? []).length, elementClasses: classes, modelRevisions: r.sourceRevisions ?? [],
            activities: (it?.activities ?? []).map(x => ({ id: x.id, gate: x.gate, classification: x.classification, condition: x.condition })), responsible: it?.responsible?.role ?? r.owner ?? null,
            evidence: it?.evidence?.currency?.label ?? sourceKind(provOf(r)), detection: str(r.detectionMethod ?? r.sourceTool ?? '', 120), stale: (() => { try { return f.staleness?.(ctx.project, r) ?? []; } catch { return []; } })() };
        });
        const actions = [];
        for (const x of out.slice(0, 5)) { actions.push(openRecordAction('issue', x.id, x.title)); const h = highlight(ctx, 'issue', x.id); if (h) actions.push(h); }
        return { result: { findings: out, total: pick.length, allFindingsByReviewState: byReview, definitions: 'geometry = what the model check computed; review = whether a person decided it is an actionable clash. "Open" in a register is not a review.' },
          evidence: pick.slice(0, a.limit ?? 12).map(r => evidenceOf(r, { type: coordinationState(r).geometry.startsWith('Computed') ? 'computed geometry (exact intersection of the IFC models)' : sourceKind(provOf(r)) })),
          entities: out.map(x => ({ id: x.id, kind: 'issue', title: x.title })), actions };
      },
    },
    {
      name: 'get_record_evidence',
      description: 'The sources behind one record: register file and row, record and field provenance, the ACC document (name, version, link) where one is named, responsibility evidence, evidence currency (current, simulated, synthetic, superseded by a later reconciliation, unverified) and the original source text (truncated).',
      input_schema: { type: 'object', additionalProperties: false, required: ['record_id'], properties: { record_id: { type: 'string', pattern: RECORD_ID } } },
      output: '{ record, provenance, document, currency, sourceText }',
      permission: 'read (restricted documents: configuration rights)', scope: 'project', limits: {},
      handler(ctx, a) {
        const r = findRecord(ctx, a.record_id);
        if (!r) throw new ToolError('NOT_FOUND', `No record ${a.record_id} in this project.`);
        let d = null;
        try { d = f.workspaceItem(ctx.project, ctx.url, ctx.req, `WI-${r.kind}-${r.id}`); } catch { d = null; }
        const cur = d?.item?.evidence?.currency ?? null;
        return { result: { record: { id: r.id, kind: r.kind, title: str(d?.item?.title ?? titleOf(r), 140), registerTitle: d?.item?.evidence?.registerTitle ?? null }, register: r._meta?.fileName ? `${r._meta.fileName}${r._meta.row ? `, row ${r._meta.row}` : ''}` : null,
          provenance: provOf(r), provenanceMeaning: sourceKind(provOf(r)), fieldProvenance: str(r.fieldProvenance ?? '', 300), sourceRefs: str(r.sourceRefs ?? '', 300),
          document: d?.document ? { name: d.document.name, version: d.document.versionNumber, cdeState: d.document.cdeState, link: Boolean(d.document.webViewUrl) } : null,
          currency: cur ? { state: cur.state, label: cur.label, note: str(cur.note ?? '', 300), caveat: cur.caveat ?? null } : null, sourceText: str(d?.item?.evidence?.detail ?? r.evidence ?? r.description ?? '', 400),
          responsibilitySources: (d?.item?.responsible?.evidence ?? []).slice(0, 3).map(e => `${e.document}${e.location ? ` · ${e.location}` : ''}`) },
          evidence: [evidenceOf(r, { document: d?.document?.name ?? null, version: d?.document?.versionNumber ?? null })], entities: [{ id: r.id, kind: r.kind, title: str(titleOf(r), 100) }],
          actions: [openRecordAction(r.kind, r.id, titleOf(r)), ...(d?.document?.webViewUrl ? [{ type: 'open_document', label: `Open ${str(d.document.name, 40)} in ACC`, recordId: r.id, url: d.document.webViewUrl }] : [])].filter(Boolean) };
      },
    },
    {
      name: 'prepare_draft',
      description: 'Prepare an EDITABLE communication draft with the existing draft builder (recipients only from documented responsibilities and the established contact directory; never sent). Types: information (request missing information), coordination (coordination review request), recovery (recovery action request), submission (submission reminder), clarification, review_reminder, escalation, correction, acknowledgement, resubmission. If no recipient is established, the To field stays empty and the draft says why.',
      input_schema: { type: 'object', additionalProperties: false, required: ['record_id', 'draft_type'], properties: {
        record_id: { type: 'string', pattern: RECORD_ID }, activity_id: { type: 'string', pattern: RECORD_ID },
        draft_type: { type: 'string', enum: ['information', 'coordination', 'recovery', 'submission', 'clarification', 'review_reminder', 'escalation', 'correction', 'acknowledgement', 'resubmission'] } } },
      output: '{ to, cc, subject, preview, recipientEstablished }',
      permission: 'read (recipient details: configuration rights)', scope: 'project', limits: {},
      handler(ctx, a) {
        const r = findRecord(ctx, a.record_id);
        if (!r) throw new ToolError('NOT_FOUND', `No record ${a.record_id} in this project.`);
        const d = f.knowledge.draft(ctx.project, f.store(ctx.project), a.record_id, a.activity_id ?? null, { showContacts: ctx.rights, type: a.draft_type });
        // the existing draft builder: { to (string), cc[], subject, message, sources[], contactEstablished, simulatedContacts }
        return { result: { recordId: r.id, type: a.draft_type, to: str(d.to ?? '', 200) || null, cc: (d.cc ?? []).map(x => str(x, 120)).slice(0, 5), subject: d.subject, preview: str(d.message, 500),
          recipientEstablished: Boolean(d.contactEstablished), simulatedContacts: Boolean(d.simulatedContacts), sources: (d.sources ?? []).length,
          note: d.contactEstablished ? null : 'No document assigns a person to the recipient role: the To field is left for the user to fill in.', sent: false },
          evidence: [evidenceOf(r)], entities: [{ id: r.id, kind: r.kind, title: str(titleOf(r), 100) }],
          actions: [{ type: 'open_draft', label: `Open the ${a.draft_type.replace(/_/g, ' ')} draft for ${r.id}`, recordId: r.id, activityId: a.activity_id ?? null, draftType: a.draft_type }] };
      },
    },
    {
      name: 'describe_model_element',
      description: 'One IFC element of a loaded model: class, name, tag, storey, its IFC property sets (truncated) and the project records that reference it (coordination findings, model findings, modelling tasks, procurement). Needs the model code and the element GlobalId (from the screen selection or a previous result).',
      input_schema: { type: 'object', additionalProperties: false, required: ['model', 'global_id'], properties: { model: { type: 'string', maxLength: 12 }, global_id: { type: 'string', pattern: '^[0-9A-Za-z_$]{22}$' }, focus_property: { type: 'string', maxLength: 80, description: 'The property the user asked about (ordinary words), shown first.' } } },
      output: '{ element, properties, relatedRecords }',
      permission: 'read', scope: 'project', limits: { maxProperties: 60 },
      handler(ctx, a) {
        const m = f.models.list(ctx.project).find(x => x.code === a.model);
        if (!m) throw new ToolError('NOT_FOUND', `No loaded model ${a.model} in this project.`);
        const e = (f.models.elements(ctx.project, m.key) ?? []).find(x => x.globalId === a.global_id);
        if (!e) throw new ToolError('NOT_FOUND', `No element ${a.global_id} in model ${a.model}.`);
        const idx = f.indexes(ctx.project)[a.model];
        const storeyId = idx?.elementStorey?.[a.global_id] ?? null;
        const storey = idx?.storeys?.find(s => s.globalId === storeyId)?.name ?? null;
        const props = []; for (const [pset, vals] of Object.entries(e.properties ?? {})) for (const [k, v] of Object.entries(vals)) if (props.length < 60) props.push({ pset, name: k, value: str(typeof v === 'object' ? JSON.stringify(v) : v, 80) });
        const related = recordsOf(ctx).filter(r => [...(r.elementGuids ?? []), ...(r.ifcGlobalIds ?? []), ...(r.affectedGlobalIds ?? [])].includes(a.global_id)).map(r => ({ id: r.id, kind: r.kind, title: str(titleOf(r), 100) }));
        return { result: { element: { model: a.model, globalId: a.global_id, ifcClass: e.ifcClass, name: e.name ?? null, tag: e.tag ?? null, objectType: e.objectType ?? null, predefinedType: e.predefinedType ?? null, storey, hasGeometry: Boolean(e.triangles || e.bbox) }, properties: props, propertyCount: props.length, relatedRecords: related },
          evidence: [{ source: `${a.model} model (ACC V${m.versionNumber ?? '?'})`, type: 'IFC properties', location: a.global_id }], entities: [{ id: `el:${a.model}:${a.global_id}`, kind: 'element', title: `${e.ifcClass} ${e.name ?? ''}` }, ...related],
          actions: e.triangles || e.bbox ? [{ type: 'select_element', label: 'Select it in the model', model: a.model, globalId: a.global_id }] : [] };
      },
    },
  ];
  // Phase 5.2: the BIM intelligence tools join the same registry (same validation, permissions, result contract).
  const bim = createBimTools(f, { str, ToolError, RECORD_ID, openRecordAction, evidenceOf, titleOf });
  tools.push(...bim);
  // Phase 5.3: visual components, result sets and visual actions from every tool's own result; result-set refinement and viewer commands.
  const visual = createVisualTools({ ...f, resolveStorey: bim.resolveStorey }, { str, ToolError });
  tools.push(...visual.tools);
  // Phase 5.4: reports, exports, communication drafts and readiness history (report artifacts only; nothing is sent).
  tools.push(...createReportTools(f, { str, ToolError }));
  const byName = new Map(tools.map(t => [t.name, t]));
  return {
    tools,
    /** Definitions for the model (name, description, input schema). */
    definitions: () => tools.map(t => ({ name: t.name, description: t.description, input_schema: forModel(t.input_schema) })),
    /** Validated execution, scoped to ctx.project. → { ok, result, evidence, entities, actions } | { ok: false, error } */
    async run(name, input, ctx) {
      const t = byName.get(name);
      if (!t) return { ok: false, error: { code: 'UNKNOWN_TOOL', message: `There is no tool "${name}". Only the listed read-only tools exist.` } };
      const errs = validate(t.input_schema, input ?? {});
      if (errs.length) return { ok: false, error: { code: 'INVALID_INPUT', message: errs.slice(0, 5).join('; ') } };
      try {
        let out = await t.handler(ctx, input ?? {});
        out = visual.decorate(name, input ?? {}, { ok: true, ...out }, ctx);
        out.components = (out.components ?? []).filter(c => !validateComponent(c).length);
        // the last paged lookup of the turn ("show more" repeats it with the next page)
        const pg = out.result?.paging ?? out.result?.observations?.paging;
        if (pg && Array.isArray(ctx.trail)) ctx.trail.push({ tool: name, input: input ?? {}, page: pg.page, pages: pg.pages, total: pg.total });
        return { ok: true, ...out, actions: (out.actions ?? []).filter(x => x && (x.type !== 'navigate' || isKnownSection(x.section))) };
      } catch (error) {
        if (error instanceof ToolError) return { ok: false, error: { code: error.code, message: error.message } };
        return { ok: false, error: { code: error.code ?? 'TOOL_FAILED', message: str(error.message, 200) } };
      }
    },
    names: () => tools.map(t => t.name),
  };
}
export { DUE_LABEL };
