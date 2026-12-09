/**
 * Phase 5.4 report engine: ONE framework for every template and role.
 *
 *   request  → scope (template, project, role, period / horizon, assessment date, disciplines, floor, selected records,
 *              audience, formats, sections) — missing values come from the current context with documented defaults
 *   collect  → sections.mjs through the existing tools (no recalculation)
 *   assemble → executive summary (deterministic sentences from the facts; optionally an AI-written summary that is
 *              accepted only if every number in it is one of the report's facts), action register, evidence appendix,
 *              limitations, provenance; a readiness snapshot is captured for readiness templates
 *   revise   → a NEW immutable revision of the same report id (scope change re-collects; narrative edits are marked
 *              user-edited and never change a fact)
 *   export   → render/pdf.mjs, render/xlsx.mjs, render/docx.mjs from the same report object
 */
import { createHash, randomBytes } from 'node:crypto';
import { SECTIONS, sectionKit } from './sections.mjs';
import { TEMPLATES, TEMPLATE_VERSION, templateById, templateFromWords, defaultTemplateFor } from './templates.mjs';
import { NO_HISTORY } from './snapshots.mjs';

const READY = { BLOCKED: 'blocked', AT_RISK: 'at risk', INSUFFICIENT_EVIDENCE: 'with insufficient evidence', PASSES: 'pass the configured checks' };
const PERIODS = new Set(['7d', '2w', '4w', '6w']);
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const numbersIn = s => (String(s).match(/\d+(?:[.,]\d+)?/g) ?? []).map(x => Number(x.replace(',', '.')));

export class ReportError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }

export function createReportEngine({ f, snapshots, getTools, provider = () => null, now = () => new Date().toISOString(), logger = console }) {
  // ---------------------------------------------------------------- scope
  function scopeOf(ctx, req, base = null) {
    const tpl = templateById(req.template) ?? templateById(base?.template) ?? templateById(templateFromWords(req.words ?? '', ctx.role)) ?? templateById(defaultTemplateFor(ctx.role));
    const prev = base?.scope ?? {};
    const pick = (k, d) => (req[k] !== undefined ? req[k] : prev[k] !== undefined ? prev[k] : d);
    const period = pick('period', null);
    if (period && !PERIODS.has(period)) throw new ReportError('INVALID_PERIOD', `Period must be one of ${[...PERIODS].join(', ')}.`);
    const assessmentDate = pick('assessmentDate', null);
    if (assessmentDate && !/^\d{4}-\d{2}-\d{2}$/.test(assessmentDate)) throw new ReportError('INVALID_DATE', 'Assessment date must be YYYY-MM-DD.');
    const disciplines = (pick('disciplines', []) ?? []).map(String).slice(0, 8);
    const sections = pick('sections', null) ?? [...tpl.sections];
    const known = new Set([...tpl.sections, ...tpl.optional, ...Object.keys(SECTIONS)]);
    const bad = sections.filter(s => !known.has(s) && s !== 'changesSinceSnapshot');
    if (bad.length) throw new ReportError('UNKNOWN_SECTION', `Unknown section(s): ${bad.join(', ')}.`);
    return { template: tpl.id, title: pick('title', tpl.title), role: ctx.role, period, assessmentDate, disciplines, storey: pick('storey', null), recordIds: (pick('recordIds', []) ?? []).slice(0, 200), topic: pick('topic', null),
      audience: pick('audience', tpl.audience), formats: (pick('formats', tpl.formats) ?? tpl.formats).filter(x => tpl.formats.includes(x) || ['pdf', 'xlsx', 'docx'].includes(x)), sections,
      summaryLength: pick('summaryLength', 'standard'), includeCharts: pick('includeCharts', true), includeSnapshots: pick('includeSnapshots', true), includeEvidence: pick('includeEvidence', true), includeAppendices: pick('includeAppendices', true),
      sourceResultSet: pick('sourceResultSet', null) };
  }
  /** The tool context for a report: the session's rights and role, the requested horizon and assessment date. */
  function reportCtx(ctx, scope) {
    const u = new URL(ctx.url.href);
    if (scope.period) { u.searchParams.set('period', scope.period); u.searchParams.delete('start'); u.searchParams.delete('end'); }
    if (scope.assessmentDate) { u.searchParams.set('asOf', scope.assessmentDate); if (!u.searchParams.get('mode')) u.searchParams.set('mode', 'scenario'); }
    return { ...ctx, url: u, sets: [], trail: [], conversation: ctx.conversation ?? null, question: '' };
  }

  // ---------------------------------------------------------------- narrative
  function deterministicSummary(tplId, sections, scope, comparison) {
    const by = id => sections.find(s => s.id === id);
    const out = [];
    const r = by('readinessSummary');
    if (r?.facts) {
      const c = r.facts.counts;
      out.push(`As of ${r.facts.assessmentDate}, ${r.facts.total} activit${r.facts.total === 1 ? 'y' : 'ies'} with a planned start between ${r.facts.horizon.replace(' – ', ' and ')} ${r.facts.total === 1 ? 'was' : 'were'} assessed${r.facts.filtered ? ` (${[scope.disciplines.join(' and '), scope.storey].filter(Boolean).join(', ')} only)` : ''}: ${['BLOCKED', 'AT_RISK', 'INSUFFICIENT_EVIDENCE', 'PASSES'].map(k => `${c[k] ?? 0} ${READY[k]}`).join(', ')}.`);
    }
    const ca = by('criticalActivities');
    if (ca?.table?.rows?.length) { const first = ca.table.rows.filter(x => x._status === 'BLOCKED').slice(0, 3); if (first.length) out.push(`Blocked: ${first.map(x => `${x.id} ${x.name} (starts ${x.plannedStart}${x.mainBlocker ? `; ${clip(x.mainBlocker, 60)}` : ''})`).join('; ')}.`); }
    const op = by('outstandingPrerequisites'); if (op?.table) out.push(`${op.table.rows.length} outstanding prerequisite${op.table.rows.length === 1 ? '' : 's'} block or put the activities at risk.`);
    const fl = by('forecastLate'); if (fl?.table?.rows?.length) out.push(`${fl.table.rows.length} deliver${fl.table.rows.length === 1 ? 'y is' : 'ies are'} forecast after the date the activity needs ${fl.table.rows.length === 1 ? 'it' : 'them'} (not yet overdue).`);
    const cr = by('coordinationReviews'); if (cr?.table?.rows?.length) out.push(`${cr.table.rows.length} coordination finding${cr.table.rows.length === 1 ? '' : 's'} affecting activities still need${cr.table.rows.length === 1 ? 's' : ''} the mandatory engineering review; ${cr.table.rows.length === 1 ? 'it is a computed intersection, not a confirmed clash' : 'they are computed intersections, not confirmed clashes'}.`);
    const cf = by('coordinationFindings'); if (cf?.facts) out.push(`${cf.facts.total} coordination finding${cf.facts.total === 1 ? '' : 's'}: ${cf.facts.unreviewed} not yet reviewed (computed only), ${cf.facts.confirmed} confirmed by an engineering review.`);
    const vs = by('validationSummary'); if (vs?.facts) out.push(`${vs.facts.approved} of ${vs.facts.rules} rule${vs.facts.rules === 1 ? ' is' : 's are'} approved; ${vs.facts.failingRules.length ? `${vs.facts.failingRules.join(', ')} ${vs.facts.failingRules.length === 1 ? 'has' : 'have'} failing elements` : 'none has failing elements'}. Draft rules have no result.`);
    const mf = by('modelFindings'); if (mf?.table?.rows?.length) out.push(`${mf.table.rows.filter(x => x._status).length} unresolved model quality finding(s).`);
    const dr = by('deliveryRegister'); if (dr?.facts) out.push(`${dr.facts.count} deliverables: ${Object.entries(dr.facts.byProgress).map(([k, v]) => `${v} ${String(k).replace(/_/g, ' ')}`).join(', ')}.`);
    const od = by('overdueDeliverables'); if (od?.facts) out.push(od.facts.count ? `${od.facts.count} deliverable(s) are overdue.` : 'No deliverable is overdue.');
    const eg = by('equipmentGaps'); if (eg?.table) out.push(eg.table.rows.length ? `${eg.table.rows.length} equipment item(s) have gaps or conflicting values: ${eg.table.rows.slice(0, 4).map(x => `${x.identifier} (${clip(x.expected, 40)})`).join('; ')}.` : 'No equipment gap against an approved rule.');
    const ag = by('meetingAgenda'); if (ag?.table) out.push(`${ag.table.rows.length} proposed agenda item(s) from open findings, model quality findings and outstanding information.`);
    if (['weekly-readiness', 'readiness-comparison'].includes(tplId)) out.push(comparison?.available ? `Since the previous comparable assessment (captured ${comparison.previous.capturedAt.slice(0, 10)}): ${comparison.transitions.newlyBlocked.length} newly blocked, ${comparison.transitions.newlyAtRisk.length} newly at risk, ${comparison.transitions.becameReady.length} became ready.` : NO_HISTORY);
    if (!out.length) for (const s of sections.slice(0, 5)) {
      if (s.metrics?.length) out.push(`${s.title}: ${s.metrics.slice(0, 4).map(m => `${m.label} ${m.value}`).join(', ')}.`);
      else if (s.table?.rows) out.push(`${s.title}: ${s.table.rows.length} row${s.table.rows.length === 1 ? '' : 's'}.`);
      else if (s.empty) out.push(`${s.title}: ${String(s.empty).replace(/\.$/, '')}.`);
    }
    return out;
  }
  /** Short: the headline counts and the comparison only (the itemised lists stay in the sections). */
  const shorten = (sentences, len) => (len === 'short' ? sentences.filter(x => !/^(Blocked|Since|No comparable)/.test(x)).slice(0, 2).concat(sentences.filter(x => /^(Since|No comparable)/.test(x))) : sentences);
  const audienceText = (s, audience) => (audience === 'management' ? s.replace(/ \(computed only\)/g, '').replace(/\bIfc[A-Za-z]+\b/g, 'model elements') : s);

  /** An AI-written summary is used only if every number it states is one of the report's facts. */
  async function aiSummary(facts, scope) {
    const p = provider();
    if (!p) return null;
    try {
      const res = await p.complete({ system: 'You write the executive summary of a construction project report from FACTS (JSON). Use only those facts; do not add numbers, dates, people or conclusions. Plain prose, at most 5 sentences (2 if asked short). Computed intersections are not confirmed clashes; draft-rule previews are not failures; forecast late is not overdue.',
        messages: [{ role: 'user', content: `Audience: ${scope.audience}. Length: ${scope.summaryLength}.\nFACTS:\n${JSON.stringify(facts).slice(0, 12000)}` }], tools: [], maxTokens: 600 });
      const text = (res.content ?? []).filter(b => b.type === 'text').map(b => b.text).join(' ').trim();
      const allowed = new Set(numbersIn(JSON.stringify(facts)));
      const extra = numbersIn(text).filter(n => !allowed.has(n));
      if (!text || extra.length) { logger.warn?.(`reports: AI summary rejected (${extra.length ? `numbers not in the facts: ${extra.slice(0, 5).join(', ')}` : 'empty'})`); return { rejected: true, reason: extra.length ? 'stated numbers that are not report facts' : 'empty' }; }
      return { text, model: p.model ?? p.name ?? null, usage: res.usage ?? null };
    } catch (error) { return { unavailable: true, reason: String(error.message ?? error).slice(0, 160) }; }
  }

  // ---------------------------------------------------------------- generate
  async function collect(ctx, scope) {
    const rctx = reportCtx(ctx, scope);
    const k = sectionKit(getTools(), rctx, scope);
    const sections = [];
    const t0 = Date.now();
    for (const id of scope.sections) {
      if (id === 'changesSinceSnapshot') { sections.push({ id, title: 'Changes since the previous assessment', kind: 'comparison', deferred: true, evidence: [], limitations: [] }); continue; }
      const t1 = Date.now();
      try { const s = await SECTIONS[id](k, scope); s.ms = Date.now() - t1; sections.push(s); } catch (error) { sections.push({ id, title: id.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()), kind: 'error', empty: `This section could not be collected: ${clip(error.message, 160)}`, evidence: [], limitations: [], ms: Date.now() - t1 }); }
    }
    return { sections, rctx, kit: k, collectMs: Date.now() - t0 };
  }

  function actionRegister(sections) {
    const rows = [];
    for (const s of sections) for (const a of s.actions ?? []) rows.push({ ...a, section: s.title });
    return rows.map((a, i) => ({ ref: `RA-${String(i + 1).padStart(3, '0')}`, record: a.record, problem: clip(a.problem, 240), action: clip(a.action, 240), responsible: a.responsible ?? 'Not established (no documented responsible role or person)', responsibleBasis: a.responsibleBasis ?? null,
      requiredDate: a.requiredDate ?? null, requiredDateBasis: a.requiredDate ? a.requiredDateBasis ?? 'recorded date' : 'no documented required date', priority: a.priority ?? null, state: a.state, section: a.section, validation: /Proposed/.test(a.state) ? 'requires confirmation' : 'from project records / engines' }));
  }

  function limitationsOf(ctx, sections, kit) {
    const out = new Set();
    for (const s of sections) for (const l of s.limitations ?? []) out.add(l);
    return out;
  }

  async function dataQuality(rctx) {
    const tools = getTools();
    const [dq, docs] = [await tools.run('get_data_quality', {}, rctx), await tools.run('search_documents', { view: 'inventory', page_size: 1 }, rctx)];
    const lim = [];
    if (dq.ok && dq.result.records) {
      const p = dq.result.records.byProvenance ?? {};
      const sim = Object.entries(p).filter(([k]) => /SIMULATED|SYNTHETIC/.test(k)).reduce((n, [, v]) => n + v, 0);
      if (sim) lim.push(`${sim} of ${dq.result.records.total} project records are simulated workflow or synthetic demonstration data, not project events.`);
      const ai = dq.result.relationships?.byValidation?.ai_suggested ?? 0, inf = dq.result.relationships?.byValidation?.inferred ?? 0;
      if (ai || inf) lim.push(`${ai} AI-suggested and ${inf} inferred relationships are pending validation and are not treated as confirmed.`);
    }
    if (dq.ok && dq.result.documents) lim.push(`Document content: ${dq.result.documents.withExtractedContent} of ${dq.result.documents.inAcc} ACC documents have searchable extracted text; the others are known by their metadata only.`);
    lim.push('Autodesk access is application-level: the signed-in user-level permission audit is outstanding.');
    return { limitations: lim, demoData: dq.ok ? Object.keys(dq.result.records?.byProvenance ?? {}).some(k => /SIMULATED|SYNTHETIC/.test(k)) : false, docCoverage: dq.ok ? dq.result.documents ?? null : null, inventoryTotal: docs.ok ? docs.result.total : null };
  }

  async function assemble(ctx, scope, { id = null, revision = 1, previousRevision = null, reason = 'generated', reuse = null } = {}) {
    const t0 = Date.now();
    const tpl = templateById(scope.template);
    const { sections, rctx, kit, collectMs } = reuse ?? await collect(ctx, scope);
    // a readiness template captures the current assessment (deduplicated) and compares it with the previous comparable one
    let snapshot = null, comparison = null;
    if (sections.some(s => ['readinessSummary', 'changesSinceSnapshot'].includes(s.id))) {
      try {
        const cap = snapshots.capture(rctx, { trigger: 'report', scope: { disciplines: scope.disciplines }, by: ctx.actor ?? null });
        snapshot = { id: cap.snapshot.id, capturedAt: cap.snapshot.capturedAt, duplicate: cap.duplicate };
        const { previous, incompatible } = snapshots.previousOf(rctx, cap.snapshot);
        comparison = { ...snapshots.compare(previous, cap.snapshot), incompatibleEarlier: incompatible };
      } catch (error) { comparison = { available: false, message: `${NO_HISTORY} (${clip(error.message, 80)})` }; }
    }
    const cmp = sections.find(s => s.id === 'changesSinceSnapshot');
    if (cmp) Object.assign(cmp, comparisonSection(comparison));
    const dq = await dataQuality(rctx);
    const facts = { template: tpl.title, assessment: sections.find(s => s.id === 'readinessSummary')?.facts ?? null, sections: sections.map(s => ({ title: s.title, metrics: s.metrics, rows: s.table?.rows?.length ?? null, facts: s.facts })), comparison: comparison?.available ? { transitions: Object.fromEntries(Object.entries(comparison.transitions).map(([k2, v]) => [k2, Array.isArray(v) ? v.length : v])) } : null };
    let sentences = deterministicSummary(tpl.id, sections, scope, comparison).map(s => audienceText(s, scope.audience));
    let mode = 'deterministic', ai = null;
    const wantAi = scope.useAi !== false;
    if (wantAi) {
      ai = await aiSummary(facts, scope);
      if (ai?.text) mode = 'ai-assisted';
    }
    const summary = { text: mode === 'ai-assisted' ? ai.text : shorten(sentences, scope.summaryLength).join(' '), mode, model: ai?.model ?? null, userEdited: false, note: mode === 'ai-assisted' ? 'Narrative written by the AI model from the report facts; every number was checked against them.' : ai?.rejected ? `Deterministic summary (the AI summary was rejected: ${ai.reason}).` : ai?.unavailable ? `Deterministic summary (AI unavailable: ${ai.reason}).` : 'Deterministic summary assembled from the report facts (no AI).' };
    const evidence = [];
    const seen = new Set();
    for (const e of kit.evidence) { const key = JSON.stringify([e.source, e.location ?? null, e.record ?? null]); if (!seen.has(key)) { seen.add(key); evidence.push({ ref: `E${evidence.length + 1}`, source: e.source, location: e.location ?? null, record: e.record ?? null, type: e.type ?? null, version: e.version ?? null }); } }
    const failedCalls = kit.calls.filter(c => !c.ok);
    const failedSections = sections.filter(x => x.kind === 'error');
    const limitations = [...(failedSections.length || failedCalls.length ? [`Incomplete: ${failedSections.length ? `${failedSections.map(x => x.title).join(', ')} could not be collected` : ''}${failedSections.length && failedCalls.length ? '; ' : ''}${failedCalls.length ? `${failedCalls.length} lookup(s) failed (${[...new Set(failedCalls.map(c => c.tool))].join(', ')})` : ''}. Those parts are not shown as empty results.`] : []), ...limitationsOf(ctx, sections, kit), ...dq.limitations];
    const project = ctx.project;
    const report = {
      id: id ?? `PIR-${now().slice(0, 10).replace(/-/g, '')}-${randomBytes(4).toString('hex')}`, revision, template: tpl.id, templateVersion: `${TEMPLATE_VERSION}#${tpl.id}@${tpl.version}`, title: scope.title, scope,
      project: { id: project.id, name: project.name, demoData: dq.demoData, disclosure: project.disclosure ?? null, accSource: project.acc?.mock ? 'mock ACC fixture' : project.acc ? 'ACC' : 'no ACC link' },
      generatedAt: now(), generatedBy: { actor: ctx.actor ?? 'local session', role: ctx.role, authenticated: false, note: 'role perspective, not an identity: no signed-in user is identified (application access)' },
      mode, executiveSummary: summary, sections: sections.map(s => ({ ...s, narrative: s.narrative ?? null })), actionRegister: actionRegister(sections), evidence, limitations,
      assessment: { date: rctx.url.searchParams.get('asOf') ?? sections.find(s => s.id === 'readinessSummary')?.facts?.assessmentDate ?? null, horizon: sections.find(s => s.id === 'readinessSummary')?.facts?.horizon ?? null, period: scope.period ?? sections.find(s => s.id === 'readinessSummary')?.facts?.period ?? null },
      snapshot, comparison,
      provenance: { reportId: id, revision, previousRevision, reason, templateVersion: `${TEMPLATE_VERSION}#${tpl.id}@${tpl.version}`, generatedAt: now(), dataFreshness: { accInventoryRetrievedAt: (() => { try { return f.inventoryAt(project); } catch { return null; } })(), models: (() => { try { return Object.values(f.indexes(project)).map(m => `${m.code} V${m.versionNumber}`); } catch { return []; } })() },
        filters: { disciplines: scope.disciplines, storey: scope.storey, recordIds: scope.recordIds, period: scope.period, assessmentDate: scope.assessmentDate }, operatingMode: mode === 'ai-assisted' ? 'AI-assisted narrative over deterministic data' : 'deterministic (no AI)', tools: kit.calls.map(c => `${c.tool}${c.ok ? '' : ' (failed)'}`), timings: { collectMs, assembleMs: Date.now() - t0 - (reuse ? 0 : collectMs) }, docCoverage: dq.docCoverage },
      model: (ctx.modelSnapshots ?? []).length ? ctx.modelSnapshots : [], files: [], drafts: [],
    };
    report.provenance.reportId = report.id;
    return report;
  }

  function comparisonSection(cmp) {
    if (!cmp?.available) return { kind: 'comparison', empty: cmp?.message ?? NO_HISTORY, limitations: ['The first captured assessment is the baseline for later comparisons. No earlier values are estimated.'] };
    const t = cmp.transitions;
    const rows = [...t.newlyBlocked.map(x => ({ change: 'Newly blocked', ...x })), ...t.newlyAtRisk.map(x => ({ change: 'Newly at risk', ...x })), ...t.becameReady.map(x => ({ change: 'Became ready', ...x })), ...t.otherChanges.map(x => ({ change: 'Other status change', ...x })),
      ...t.enteredHorizon.map(x => ({ change: `Entered the assessment (${x.note})`, id: x.id, name: x.name, from: null, to: x.status })), ...t.leftHorizon.map(x => ({ change: 'No longer in the horizon', id: x.id, name: x.name, from: x.status, to: null })), ...t.removedFromSource.map(x => ({ change: 'Removed from the source data', id: x.id, name: x.name, from: x.status, to: null }))];
    return { kind: 'comparison',
      metrics: [{ label: 'Previous capture', value: cmp.previous.capturedAt.slice(0, 16).replace('T', ' ') }, { label: 'Newly blocked', value: t.newlyBlocked.length, status: 'bad' }, { label: 'Newly at risk', value: t.newlyAtRisk.length, status: 'warn' }, { label: 'Became ready', value: t.becameReady.length, status: 'ok' }, { label: 'Unchanged', value: t.unchanged }],
      table: { columns: [{ key: 'change', label: 'Change' }, { key: 'id', label: 'Activity', type: 'id' }, { key: 'name', label: 'Name' }, { key: 'from', label: 'Previous', type: 'status' }, { key: 'to', label: 'Current', type: 'status' }], rows, total: rows.length },
      table2: { title: 'Prerequisite, delivery, model and validation changes', columns: [{ key: 'what', label: 'What' }, { key: 'item', label: 'Item', type: 'id' }, { key: 'detail', label: 'Change' }], rows: [...t.newPrerequisites.map(x => ({ what: 'New outstanding prerequisite', item: x.prerequisite, detail: `${x.activity}: ${x.classification}` })), ...t.resolvedPrerequisites.map(x => ({ what: 'No longer outstanding', item: x.prerequisite, detail: `${x.activity}: was ${x.was}` })),
        ...cmp.deliveryChanges.map(x => ({ what: 'Delivery status', item: x.id, detail: `${x.from} → ${x.to}` })), ...cmp.modelChanges.map(x => ({ what: 'Model version', item: x.model, detail: `${x.from} → ${x.to}` })), ...cmp.validationChanges.map(x => ({ what: 'Validation result', item: x.rule, detail: `${x.from} → ${x.to}` }))], total: 0 },
      items: cmp.differences, limitations: ['Changes are between two captured assessments; differences in rules, horizon, scope or source data are listed above the transitions.', ...(cmp.incompatibleEarlier ? [`${cmp.incompatibleEarlier} earlier snapshot(s) used other rules or scope and were not compared.`] : [])] };
  }

  async function generate(ctx, req) {
    const scope = scopeOf(ctx, req);
    const report = await assemble(ctx, scope);
    f.store(ctx.project).reports.save(report, ctx.actor ?? null, ctx.rights);
    return report;
  }
  function get(ctx, id, revision = null) {
    if (!/^PIR-[\w-]{6,40}$/.test(String(id))) throw new ReportError('NOT_FOUND', 'No such report.', 404);
    const r = revision ? f.store(ctx.project).reports.revision(id, revision) : f.store(ctx.project).reports.latest(id);
    if (!r) throw new ReportError('NOT_FOUND', 'No such report in this project.', 404);
    if (r.rights && !ctx.rights) throw new ReportError('FORBIDDEN', 'This report was generated with configuration rights this session does not have.', 403);
    return { ...r, revisions: f.store(ctx.project).reports.revisions(id), files: f.store(ctx.project).reports.files(id, r.revision) };
  }
  /**
   * A new revision. change: { title, sections, addSections, removeSections, order, disciplines, storey, period, assessmentDate, recordIds,
   * audience, summaryLength, narrative: { executiveSummary | <sectionId>: text }, includeEvidence, … }
   */
  async function revise(ctx, id, change = {}) {
    const cur = get(ctx, id);
    const scopeKeys = ['disciplines', 'storey', 'period', 'assessmentDate', 'recordIds', 'topic'];
    const rescope = scopeKeys.some(k2 => change[k2] !== undefined);
    let sections = [...cur.scope.sections];
    for (const s of change.removeSections ?? []) sections = sections.filter(x => x !== s && !(SECTIONS[x] && false));
    for (const s of change.addSections ?? []) if (!sections.includes(s)) sections.push(s);
    if (Array.isArray(change.order)) sections = [...change.order.filter(x => sections.includes(x)), ...sections.filter(x => !change.order.includes(x))];
    const req = { ...change, sections: change.sections ?? sections, template: cur.template };
    const scope = scopeOf(ctx, req, cur);
    const added = scope.sections.filter(s => !cur.scope.sections.includes(s));
    let reuse = null;
    if (!rescope) {
      // nothing in the data scope changed: keep the collected sections, collect only the added ones
      const rctx = reportCtx(ctx, scope);
      const k = sectionKit(getTools(), rctx, scope);
      const keep = new Map(cur.sections.map(s => [s.id, s]));
      const sectionsOut = [];
      for (const sid of scope.sections) sectionsOut.push(keep.get(sid) ?? (sid === 'changesSinceSnapshot' ? { id: sid, title: 'Changes since the previous assessment', kind: 'comparison', evidence: [], limitations: [] } : await SECTIONS[sid](k, scope)));
      for (const e of cur.evidence) k.evidence.push(e);
      reuse = { sections: sectionsOut, rctx, kit: k, collectMs: 0 };
    }
    const reason = [rescope && `scope changed (${scopeKeys.filter(k2 => change[k2] !== undefined).join(', ')})`, added.length && `added ${added.join(', ')}`, cur.scope.sections.filter(s => !scope.sections.includes(s)).length && `removed ${cur.scope.sections.filter(s => !scope.sections.includes(s)).join(', ')}`, change.summaryLength && `summary ${change.summaryLength}`, change.audience && `audience ${change.audience}`, change.narrative && 'narrative edited', change.title && 'title changed', change.modelSnapshot && 'model snapshot added', change.includeEvidence !== undefined && `evidence appendix ${change.includeEvidence ? 'included' : 'removed'}`, change.includeCharts !== undefined && `charts ${change.includeCharts ? 'included' : 'removed'}`, Array.isArray(change.order) && 'sections reordered'].filter(Boolean).join('; ') || 'revised';
    const next = await assemble(ctx, scope, { id, revision: cur.revision + 1, previousRevision: cur.revision, reason, reuse });
    // narrative edits: user text, marked; facts untouched
    if (!change.narrative?.executiveSummary && cur.executiveSummary?.userEdited && !rescope && !change.summaryLength && !change.audience) next.executiveSummary = cur.executiveSummary;
    for (const [sid, text] of Object.entries(change.narrative ?? {})) {
      const clean = clip(text, 6000);
      if (sid === 'executiveSummary') next.executiveSummary = { ...next.executiveSummary, text: clean, userEdited: true, mode: 'user-edited', note: 'Edited by the user: this narrative is the user\'s text, not a verified system conclusion. The tables and figures are unchanged system data.' };
      else { const s = next.sections.find(x => x.id === sid); if (s) s.narrative = { text: clean, userEdited: true }; }
    }
    for (const s of next.sections) { const old = cur.sections.find(x => x.id === s.id); if (old?.narrative?.userEdited && !change.narrative?.[s.id]) s.narrative = old.narrative; }
    next.model = [...(cur.model ?? []), ...(change.modelSnapshot ? [change.modelSnapshot] : [])];
    f.store(ctx.project).reports.save(next, ctx.actor ?? null, ctx.rights);
    return next;
  }
  function list(ctx) {
    const st = f.store(ctx.project);
    return st.reports.list().map(id => st.reports.latest(id)).filter(r => r && (ctx.rights || !r.rights)).map(r => ({ id: r.id, title: r.title, template: r.template, revision: r.revision, generatedAt: r.generatedAt, generatedBy: r.generatedBy?.role ?? null, mode: r.mode, period: r.assessment?.horizon ?? null, assessmentDate: r.assessment?.date ?? null, dataFreshness: r.provenance?.dataFreshness?.accInventoryRetrievedAt ?? null, formats: [...new Set(st.reports.files(r.id).filter(x => x.revision === r.revision && x.format !== 'png').map(x => x.format))] }));
  }
  return { scopeOf, generate, revise, get, list, templates: () => TEMPLATES };
}
