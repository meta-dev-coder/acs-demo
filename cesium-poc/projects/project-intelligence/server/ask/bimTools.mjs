/**
 * Ask the Twin, Phase 5.2: the BIM intelligence tools, added to the same registry as the Phase 5.1 tools (tools.mjs).
 *
 * Every tool is READ-ONLY and project-scoped, validates its input with the same schema validator, and calls the engines
 * the screens already use: the requirement store and rule results (requirements/routes.mjs), the equipment register and
 * profiles (equipment/routes.mjs), the knowledge graph (dependency edges, traversal, procedures), the delivery
 * reconciliation (context().delivery), the converted IFC model indexes, and the ACC inventory. Nothing here recomputes
 * readiness or compliance, approves, runs a validation, or writes.
 *
 * Document content comes from what the existing parsers already stored (knowledge evidence excerpts, requirement
 * statements, equipment schedule rows, and the reconciled VTT page text): a lexical passage index built per request,
 * no embeddings or vector store (the corpus is a few thousand passages; exact page / row citations matter more here
 * than semantic recall).
 *
 * Paging: list tools take page / page_size and return paging { total, page, pages, pageSize, more }.
 */
import { dependencyEdges, traverse } from '../knowledge/service.mjs';
import { projectRoleNames, peopleFor } from '../workspace/projection.mjs';
import { identifierKey } from '../equipment/records.mjs';
import { searchEntities } from './search.mjs';

const PAGING = { page: { type: 'integer', minimum: 1, maximum: 500 }, page_size: { type: 'integer', minimum: 1, maximum: 50 } };
const pageOf = (list, a, def = 10) => {
  const size = Math.min(a.page_size ?? def, 50), pages = Math.max(1, Math.ceil(list.length / size)), page = Math.min(Math.max(1, a.page ?? 1), pages);
  return { items: list.slice((page - 1) * size, page * size), paging: { total: list.length, page, pages, pageSize: size, more: page < pages } };
};
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const lc = s => String(s ?? '').toLowerCase();
/** Storey / level words → a comparable key: "Level 2", "level_02", "L2" → "2"; other names → their letters and digits. */
const levelNo = s => { const m = /^(?:level|floor|storey|l|taso|kerros)[\s_-]*0*(\d+)$/i.exec(String(s ?? '').trim()); return m ? m[1] : null; };
export { levelNo };
const normName = s => lc(s).replace(/[\s_-]+/g, ' ').trim();

/** A compared value ({raw, unit, state} from the equipment engine, or plain text) as text: "7.5 kW", "(empty)", "". */
export const valueText = v => (v === null || v === undefined ? '' : typeof v !== 'object' ? String(v) : v.raw !== undefined && v.raw !== null && v.raw !== '' ? `${v.raw}${v.unit ? ` ${v.unit}` : ''}` : v.state ? `(${String(v.state).replace(/_/g, ' ')})` : '');

export function createBimTools(f, h) {
  const { str, ToolError, RECORD_ID, openRecordAction, evidenceOf, titleOf } = h;
  const rq = ctx => f.store(ctx.project).requirements;
  const eqs = ctx => f.store(ctx.project).equipment;
  const redact = (ctx, s) => (ctx.rights ? s : String(s ?? '').replace(EMAIL, '[contact hidden]'));
  const safe = (fn, dflt) => { try { return fn(); } catch { return dflt; } };

  // ------------------------------------------------------------ shared: document passages (no new parsing)
  function passages(ctx) {
    const out = [];
    const store = f.store(ctx.project);
    // knowledge documents: the excerpts the extractor stored as evidence (one per row / paragraph)
    const seen = new Set();
    for (const e of safe(() => store.knowledge.evidence(), [])) {
      const k = `${e.file_name}|${e.location}`;
      if (seen.has(k) || !e.excerpt) continue;
      seen.add(k);
      out.push({ file: e.file_name, version: e.version_number ?? null, location: e.location, text: redact(ctx, e.excerpt), source: 'knowledge extraction', docId: e.doc_id });
    }
    // requirement documents: the statements (restricted ones only with rights)
    for (const q of safe(() => rq(ctx).requirements().filter(x => x.current && (ctx.rights || !x.restricted)), [])) {
      out.push({ file: q.fileName, version: safe(() => rq(ctx).documents().find(d => d.docId === q.docId && d.current)?.versionNumber, null), location: [q.section, q.location].filter(Boolean).join(' › '), text: q.excerpt ?? q.text, source: 'requirement extraction', requirementId: q.id, docId: q.docId });
    }
    // equipment schedules: one passage per row as written
    for (const d of safe(() => eqs(ctx).documents().filter(x => x.current && (ctx.rights || !x.restricted)), [])) {
      for (const r of d.records ?? []) {
        const ref = r.source?.ref ?? {};
        out.push({ file: d.fileName, version: d.versionNumber, location: [r.source?.table && `table "${r.source.table}"`, ref.sheet && `sheet "${ref.sheet}"`, ref.page && `page ${ref.page}`, ref.row && `row ${ref.row}`].filter(Boolean).join(', '),
          text: Object.entries(r.original ?? {}).map(([k, v]) => `${k}: ${v}`).join('; '), source: 'equipment schedule extraction', docId: d.docId, equipment: r.identifier });
      }
    }
    // reconciled source pages (VTT evidence): page text in chunks of 12 lines
    const ev = safe(() => f.vttEvidence(ctx.project), null);
    if (ev?.pages) {
      for (const [file, pages] of Object.entries(ev.pages)) {
        const src = ev.sources?.find(s => s.fileName === file);
        for (const [page, lines] of Object.entries(pages)) {
          for (let i = 0; i < lines.length; i += 12) out.push({ file, version: src?.accVersion ?? null, location: `page ${page}, lines ${i + 1}–${Math.min(i + 12, lines.length)}`, text: lines.slice(i, i + 12).join(' · '), source: 'reconciled source text (VTT dataset)', docId: src?.accItemId ?? null });
        }
      }
    }
    return out;
  }
  const inventoryOf = ctx => safe(() => f.inventory(ctx.project), []);
  const docAction = (ctx, name) => { const it = inventoryOf(ctx).find(i => i.name === name); return it?.webViewUrl ? { type: 'open_document', label: `Open ${str(name, 40)} in ACC`, url: it.webViewUrl, recordId: `doc:${it.itemId}` } : null; };

  // ------------------------------------------------------------ shared: storey resolution (no unconfirmed alias)
  /**
   * A storey the user names, across the federated models. First by name or level number (resolveStorey0, all models);
   * then other models' storeys at the SAME IFC elevation (±0.02 m) join, with that basis stated per model (model
   * evidence, not a validated document alias). Models with no storey at that elevation are reported, never guessed.
   */
  function resolveStorey(ctx, wanted, codes = null) {
    const idx = f.indexes(ctx.project);
    const r = resolveStorey0(ctx, wanted, null);
    r.perModel = {};
    for (const s of r.storeys) r.perModel[s.model] = { storeys: [s.name], basis: r.basis.startsWith('storey name') ? 'storey name' : r.basis.includes('validated alias') ? 'validated alias' : 'level number' };
    const elevations = [...new Set(r.storeys.map(s => s.elevation).filter(v => v !== null && v !== undefined))];
    if (r.storeys.length && elevations.length === 1) {
      const z = elevations[0];
      for (const m of Object.values(idx)) {
        if (r.perModel[m.code]) continue;
        const at = (m.storeys ?? []).filter(s => s.elevation !== null && s.elevation !== undefined && Math.abs(s.elevation - z) <= 0.02);
        if (at.length === 1) {
          r.storeys.push({ model: m.code, globalId: at[0].globalId, name: at[0].name, elevation: at[0].elevation, elements: at[0].elementCount ?? null });
          r.perModel[m.code] = { storeys: [at[0].name], basis: `same IFC elevation (${z.toFixed(2)} m) as ${r.storeys[0].model} ${r.storeys[0].name}: model evidence, not a validated alias` };
        }
      }
    } else if (r.storeys.length && elevations.length > 1) r.basis += `; the matched storeys are at different elevations (${elevations.join(' / ')} m)`;
    if (codes) { r.storeys = r.storeys.filter(s => codes.includes(s.model)); for (const c of Object.keys(r.perModel)) if (!codes.includes(c)) delete r.perModel[c]; }
    const got = new Set(r.storeys.map(s => s.model));
    r.unresolvedModels = Object.values(idx).filter(m => (!codes || codes.includes(m.code)) && !got.has(m.code)).map(m => ({ model: m.code, storeys: (m.storeys ?? []).map(s => s.name) }));
    if (Object.values(r.perModel).some(p => p.basis.startsWith('same IFC elevation'))) r.basis = `${r.basis}; other models by ${Object.entries(r.perModel).filter(([, p]) => p.basis.startsWith('same IFC')).map(([c, p]) => `${c} ${p.storeys[0]}`).join(', ')} (same IFC elevation, not a validated alias)`;
    return r;
  }
  function resolveStorey0(ctx, wanted, codes) {
    const idx = f.indexes(ctx.project);
    const all = Object.values(idx).filter(m => !codes || codes.includes(m.code)).flatMap(m => (m.storeys ?? []).map(s => ({ model: m.code, globalId: s.globalId, name: s.name, elevation: s.elevation ?? null, elements: s.elementCount ?? null })));
    const exact = all.filter(s => normName(s.name) === normName(wanted));
    if (exact.length) return { storeys: exact, basis: 'storey name as in the model' };
    const no = levelNo(wanted);
    const byNo = no ? all.filter(s => levelNo(s.name) === no) : [];
    const names = [...new Set(byNo.map(s => s.name))];
    if (names.length === 1) return { storeys: byNo, basis: `"${wanted}" read as the model storey ${names[0]} (same level number, as the user typed it; not a document alias)` };
    if (names.length > 1) return { storeys: [], ambiguous: names, basis: `several storeys share level number ${no}: ${names.join(', ')}` };
    // a validated document alias (knowledge decisions) is the only other route
    const dec = safe(() => f.store(ctx.project).knowledge.decisions().filter(d => String(d.relation_id).startsWith('alias:') && d.action === 'validate_alias'), []);
    for (const d of dec) { const [from, to] = d.relation_id.slice(6).split('|'); if (normName(from) === normName(wanted)) { const st = all.filter(s => normName(s.name) === normName(to)); if (st.length) return { storeys: st, basis: `validated alias ${from} → ${to}` }; } }
    return { storeys: [], basis: `no storey called "${wanted}" in the converted models (storeys: ${[...new Set(all.map(s => s.name))].slice(0, 12).join(', ')})` };
  }

  const tools = [
    // ============================================================ requirements
    {
      name: 'get_requirements',
      description: 'Requirement Intelligence: the requirement statements extracted from the project\'s requirement documents (clause, text, mandatory / recommendation, document, section and location, IFC entities, the information required, criteria, review status, capability = whether it can be checked automatically, needs clarification, or needs manual review) and the rules written for each (approved / draft / superseded versions). Filter by id, document, discipline, statement type, review status, rule coverage or words. Read-only: never approves.',
      input_schema: { type: 'object', additionalProperties: false, properties: {
        requirement_id: { type: 'string', pattern: RECORD_ID }, document: { type: 'string', maxLength: 120 }, discipline: { type: 'string', maxLength: 60 }, text: { type: 'string', maxLength: 120 },
        statement_type: { type: 'string', maxLength: 40 }, review_status: { type: 'string', maxLength: 40 }, coverage: { type: 'string', enum: ['any', 'approved_rule', 'draft_rule', 'no_rule', 'manual_or_unsupported'] }, ...PAGING } },
      output: '{ documents[], summary, requirements[], paging }',
      permission: 'read (restricted requirements: configuration rights)', scope: 'project', limits: { pageSize: 50 },
      handler(ctx, a) {
        const store = rq(ctx);
        const docs = safe(() => store.documents(), []).filter(d => ctx.rights || !d.restricted);
        const rules = safe(() => store.rules(), []);
        const all = safe(() => store.requirements(), []).filter(q => q.current && (ctx.rights || !q.restricted));
        const rulesOf = id => rules.filter(r => r.requirementId === id).map(r => ({ id: r.id, version: r.version, status: r.status, title: str(r.title, 100) }));
        const cov = q => { const rs = rulesOf(q.id); return rs.some(r => r.status === 'approved') ? 'approved_rule' : rs.some(r => r.status === 'draft') ? 'draft_rule' : 'no_rule'; };
        const manual = q => /manual|specialised|requires_additional|not_checkable|unsupported/i.test(q.capability ?? '');
        let list = all;
        if (a.requirement_id) list = list.filter(q => q.id === a.requirement_id || q.clause === a.requirement_id);
        if (a.document) list = list.filter(q => lc(q.fileName).includes(lc(a.document)));
        if (a.discipline) list = list.filter(q => (q.disciplines ?? []).some(d => lc(d).includes(lc(a.discipline))));
        if (a.statement_type) list = list.filter(q => lc(q.statementType) === lc(a.statement_type));
        if (a.review_status) list = list.filter(q => lc(q.reviewStatus) === lc(a.review_status));
        if (a.coverage && a.coverage !== 'any') list = list.filter(q => (a.coverage === 'manual_or_unsupported' ? manual(q) : cov(q) === a.coverage));
        if (a.text) {
          const hits = searchEntities(a.text, list.map(q => ({ id: q.id, kind: 'requirement', title: q.text ?? q.title, text: [q.clause, q.information, q.section, q.fileName, (q.entities ?? []).join(' ')].join(' ') })), { limit: 50 });
          const best = Math.max(0, ...hits.map(x => x.coverage)); // the statements that contain the most of the words
          const hit = new Set(hits.filter(x => x.coverage >= best - 0.001 && best >= 0.5).map(x => x.id)); list = list.filter(q => hit.has(q.id));
        }
        if (a.requirement_id && !list.length) throw new ToolError('NOT_FOUND', `No current requirement ${a.requirement_id} in this project.`);
        const count = (xs, k) => xs.reduce((m, x) => { const v = k(x) ?? 'not stated'; m[v] = (m[v] ?? 0) + 1; return m; }, {});
        const { items, paging } = pageOf(list, a, a.requirement_id ? 5 : 12);
        return { result: {
          documents: docs.filter(d => d.current).map(d => ({ file: d.fileName, version: d.versionNumber, statements: d.statements ?? null, mandatory: d.mandatory ?? null, changesFromPrevious: d.changes ? { added: d.changes.added?.length ?? 0, changed: d.changes.changed?.length ?? 0, removed: d.changes.removed?.length ?? 0 } : null })),
          summary: { current: all.length, matching: list.length, byStatementType: count(all, q => q.statementType), byReviewStatus: count(all, q => q.reviewStatus), byCapability: count(all, q => q.capability), byRuleCoverage: count(all, cov) },
          requirements: items.map(q => ({ id: q.id, clause: q.clause ?? null, text: str(q.text, 260), statementType: q.statementType, document: q.fileName, location: [q.section, q.location].filter(Boolean).join(' › '), disciplines: q.disciplines ?? [], entities: q.entities ?? [],
            information: q.information ?? null, criteria: q.criteria ?? null, unit: q.unit ?? null, reviewStatus: q.reviewStatus, capability: q.capability ?? null, capabilityBasis: q.capabilityBasis ?? null, rules: rulesOf(q.id), ruleCoverage: cov(q) })),
          paging, note: all.length ? null : 'This project has no requirement documents processed by Requirement Intelligence.' },
          evidence: items.map(q => ({ source: q.fileName, location: q.location, type: 'requirement statement (extracted from the ACC document)', record: q.id })),
          entities: items.map(q => ({ id: q.id, kind: 'requirement', title: str(q.text, 100) })), actions: [{ type: 'navigate', label: 'Open Requirements', section: 'requirements', query: {} }] };
      },
    },
    {
      name: 'get_validation_results',
      description: 'Validation results of the requirement rules (the existing rule engine; never re-run here): per approved rule the latest AUTHORITATIVE run (applicable / passed / failed / insufficient evidence / errors per model), whether it is stale (newer model version, new rule version, changed requirement) and why; draft rules and their trial runs (not authoritative); run history of a rule; and the failed or insufficient elements with expected vs actual values. view: summary | failed_elements | run_history.',
      input_schema: { type: 'object', additionalProperties: false, properties: {
        view: { type: 'string', enum: ['summary', 'failed_elements', 'run_history'] }, rule_id: { type: 'string', pattern: RECORD_ID }, requirement_id: { type: 'string', pattern: RECORD_ID }, discipline: { type: 'string', maxLength: 40 }, failing_only: { type: 'boolean' },
        result: { type: 'string', enum: ['fail', 'insufficient', 'pass', 'not_applicable', 'error'] }, model: { type: 'string', maxLength: 30 }, ...PAGING } },
      output: '{ rules[] | elements[] | runs[], paging }',
      permission: 'read', scope: 'project', limits: { pageSize: 50 },
      handler(ctx, a) {
        const store = f.store(ctx.project), q = rq(ctx);
        const view = a.view ?? (a.rule_id && a.result ? 'failed_elements' : 'summary');
        const latest = safe(() => f.requirements.latestResults(ctx.project, store), []);
        const allRules = safe(() => q.rules(), []), runs = safe(() => q.runs(), []);
        const reqOk = r => !r?.restricted || ctx.rights;
        let ruleIds = [...new Set(allRules.map(r => r.id))];
        if (a.rule_id) ruleIds = ruleIds.filter(id => id === a.rule_id);
        if (a.requirement_id) ruleIds = ruleIds.filter(id => allRules.some(r => r.id === id && r.requirementId === a.requirement_id));
        if (a.discipline) { const d = lc(a.discipline).slice(0, 6); ruleIds = ruleIds.filter(id => allRules.some(r => r.id === id && [...(r.scope?.disciplines ?? []), ...(r.select?.entities ?? [])].some(x => lc(x).includes(d) || (d === 'struct' && /column|beam|slab|footing|member/i.test(x))))); }
        if (a.failing_only) ruleIds = ruleIds.filter(id => (latest.find(x => x.rule.id === id)?.run?.totals?.failed ?? 0) > 0);
        if ((a.rule_id || a.requirement_id) && !ruleIds.length) throw new ToolError('NOT_FOUND', `No rule ${a.rule_id ?? `for requirement ${a.requirement_id}`} in this project.`);
        const ev = [{ source: 'Requirement Intelligence rule engine (pi-rule/1): stored runs', type: 'validation results (computed against the IFC models)' }];
        if (view === 'run_history') {
          const list = runs.filter(r => ruleIds.includes(r.ruleId)).reverse().map(r => ({ runId: r.runId, rule: r.ruleId, ruleVersion: r.ruleVersion, ruleStatus: r.ruleStatus ?? null, authoritative: r.authoritative, status: r.status, totals: r.totals, at: r.at, executedBy: r.executedBy ?? null,
            models: (r.perModel ?? []).map(p => `${p.code} V${p.versionNumber ?? '?'}`) }));
          const { items, paging } = pageOf(list, a, 10);
          return { result: { runs: items, paging, note: 'Only authoritative runs (approved rule version) count as results; trial runs of draft rules are previews.' }, evidence: ev, entities: [], actions: [{ type: 'navigate', label: 'Open Run History', section: 'run-history', query: {} }] };
        }
        if (view === 'failed_elements') {
          const id = a.rule_id ?? ruleIds[0];
          const lr = latest.find(x => x.rule.id === id);
          const run = lr?.run ?? runs.filter(r => r.ruleId === id).at(-1) ?? null;
          if (!run) return { result: { rule: id, elements: [], note: 'This rule has no run yet: there are no results.' }, evidence: ev, entities: [], actions: [] };
          const want = a.result ?? 'fail';
          let els = safe(() => q.results(run.runId, want), []);
          if (a.model) els = els.filter(e => lc(e.code) === lc(a.model));
          const { items, paging } = pageOf(els, a, 15);
          return { result: { rule: { id, version: run.ruleVersion, title: str(run.ruleTitle, 120), status: lr ? lr.rule.status : 'not approved (trial run)' }, run: { runId: run.runId, authoritative: run.authoritative, at: run.at, stale: lr?.stale ?? [] }, result: want,
            requirement: run.requirement && reqOk(run.requirement) ? { id: run.requirement.id, text: str(run.requirement.text, 200), source: `${run.requirement.fileName} · ${run.requirement.location}` } : null,
            elements: items.map(e => ({ model: e.code, globalId: e.globalId, name: e.name ?? null, ifcClass: e.ifcClass ?? null, expected: str(e.expected, 160), actual: e.actual === null || e.actual === undefined ? null : str(typeof e.actual === 'object' ? JSON.stringify(e.actual) : e.actual, 120), reason: str(e.reason, 200) })), paging },
            evidence: ev.concat(run.requirement && reqOk(run.requirement) ? [{ source: run.requirement.fileName, location: run.requirement.location, type: 'requirement statement' }] : []),
            entities: [{ id, kind: 'rule', title: str(run.ruleTitle, 100) }, ...items.map(e => ({ id: `el:${e.code}:${e.globalId}`, kind: 'element', title: `${e.ifcClass ?? ''} ${e.name ?? ''}`.trim() }))],
            actions: items.slice(0, 3).map(e => ({ type: 'select_element', label: `Select ${str(e.name ?? e.globalId, 30)} in the model`, model: e.code, globalId: e.globalId })) };
        }
        const rules = ruleIds.map(id => {
          const versions = allRules.filter(r => r.id === id).sort((x, y) => x.version - y.version);
          const lr = latest.find(x => x.rule.id === id);
          const trial = runs.filter(r => r.ruleId === id && !r.authoritative).at(-1);
          const head = versions.at(-1);
          return { id, title: str(head.title, 120), requirementId: head.requirementId ?? null, versions: versions.map(v => ({ version: v.version, status: v.status, decidedBy: v.decidedBy ?? null, decidedAt: v.decidedAt ?? null })),
            approved: Boolean(lr), latestAuthoritativeRun: lr?.run ? { runId: lr.run.runId, version: lr.run.ruleVersion, status: lr.run.status, totals: lr.run.totals, at: lr.run.at, perModel: (lr.run.perModel ?? []).map(p => ({ model: p.code, version: p.versionNumber, applicable: p.applicable, passed: p.passed, failed: p.failed, insufficient: p.insufficient })) } : null,
            stale: lr?.stale ?? [], latestTrialRun: !lr && trial ? { runId: trial.runId, status: trial.status, totals: trial.totals, at: trial.at, note: 'trial run of a draft rule: not authoritative' } : null,
            state: !lr ? (versions.some(v => v.status === 'draft') ? 'draft (not approved: no authoritative result)' : `not active (${head.status})`) : !lr.run ? 'approved, not run yet' : lr.stale.length ? 'stale result' : 'current result' };
        });
        const { items, paging } = pageOf(rules, a, 12);
        const tot = latest.filter(x => x.run).reduce((s, x) => ({ applicable: s.applicable + (x.run.totals?.applicable ?? 0), failed: s.failed + (x.run.totals?.failed ?? 0), insufficient: s.insufficient + (x.run.totals?.insufficient ?? 0) }), { applicable: 0, failed: 0, insufficient: 0 });
        return { result: { summary: { rules: new Set(allRules.map(r => r.id)).size, approved: latest.length, withResults: latest.filter(x => x.run).length, stale: latest.filter(x => x.stale.length).length, totalsAcrossApprovedRules: tot },
          rules: items, paging, note: allRules.length ? null : 'No rules exist in this project: no requirement has been turned into a check yet.' },
          evidence: ev, entities: items.map(r => ({ id: r.id, kind: 'rule', title: r.title })), actions: [{ type: 'navigate', label: 'Open Validation Results', section: 'results', query: {} }] };
      },
    },
    // ============================================================ equipment
    {
      name: 'get_equipment',
      description: 'Equipment Intelligence from the processed equipment schedules: register (one row per equipment, all schedules combined: category, location, sources, mapping approved / unconfirmed, IFC match confirmed / proposed / ambiguous, completeness, gaps), profile of one item (every schedule row with values and units, cross-document agreement or conflict, confirmed IFC elements and schedule-vs-model comparisons, gaps, delivery links), gaps (rule failures vs observations), or sum (a deterministic total of one property over a category, with unit check and coverage: counted / missing / conflicting items listed).',
      input_schema: { type: 'object', additionalProperties: false, properties: {
        view: { type: 'string', enum: ['register', 'profile', 'gaps', 'sum'] }, identifier: { type: 'string', maxLength: 60 }, category: { type: 'string', maxLength: 60 }, property: { type: 'string', maxLength: 60 },
        source_file: { type: 'string', maxLength: 120 }, ...PAGING } },
      output: '{ register[] | profile | gaps | sum, paging }',
      permission: 'read (restricted schedules: configuration rights)', scope: 'project', limits: { pageSize: 50 },
      handler(ctx, a) {
        const docs = safe(() => eqs(ctx).documents().filter(d => d.current && (ctx.rights || !d.restricted)), []);
        if (!docs.length) return { result: { view: a.view ?? 'register', note: 'This project has no equipment schedules processed by Equipment Intelligence.', register: [] }, evidence: [], entities: [], actions: [] };
        const reg = f.equipment.register(ctx.project, ctx.rights);
        const ev = docs.map(d => ({ source: d.fileName, version: d.versionNumber, type: 'equipment schedule (extracted from the ACC document)' }));
        const catOk = r => !a.category || lc(r.category).includes(lc(a.category)) || lc(a.category).includes(lc(r.category).replace(/ unit$/, ''));
        const findKey = id => { const k = identifierKey(id); return reg.find(r => r.key === k || (r.spellings ?? []).some(s => identifierKey(s) === k))?.key ?? null; };
        const view = a.view ?? (a.identifier ? 'profile' : a.property ? 'sum' : 'register');
        if (view === 'profile') {
          if (!a.identifier) throw new ToolError('INVALID_INPUT', 'profile needs an identifier (e.g. AHU-01).');
          const key = findKey(a.identifier);
          if (!key) throw new ToolError('NOT_FOUND', `No equipment ${a.identifier} in this project's schedules.`);
          const p = f.equipment.profile(ctx.project, key, ctx.rights);
          const prop = (rec, k) => { const v = rec.props[k]; return v ? { property: v.label ?? k, state: v.state, value: v.state === 'value' ? (v.original ? `${v.original.n} ${v.original.unit}` : v.v) : null, raw: v.raw ?? null } : null; };
          return { result: { identifier: p.identifier, category: p.category, location: p.location, system: p.system,
            records: p.records.map(r => ({ file: r.fileName, version: r.version, location: r.ref, mapping: r.mappingStatus, values: Object.keys(r.props).filter(k => !['description'].includes(k)).map(k => prop(r, k)).filter(Boolean) })),
            crossDocument: { link: p.crossDocument.link?.status ?? null, conflicts: (p.crossDocument.comparisons ?? []).filter(c => c.status === 'conflict').map(c => ({ property: c.label ?? c.property, values: str(JSON.stringify(c.values ?? c.sources ?? c), 240) })) },
            ifc: { match: p.match?.status ?? 'no model', decision: p.match?.decision?.status ?? null, elements: p.elements.map(e => ({ model: e.model, globalId: e.globalId, name: e.name, ifcClass: e.ifcClass })) },
            scheduleVsModel: (p.comparisons ?? []).map(c => ({ property: c.label ?? c.property, status: c.status, schedule: str(valueText(c.schedule ?? c.expected), 80), model: str(valueText(c.model ?? c.actual), 80), normalised: c.normalised ?? null, note: str(c.note ?? c.reason ?? '', 140) })),
            gaps: p.gaps.map(g => ({ expected: g.expected, reason: str(g.reason, 240), stale: g.stale ?? [] })), observations: p.observations.map(o => ({ property: o.label, state: o.state, note: str(o.note, 160) })),
            delivery: p.delivery.map(d => ({ docNumber: d.docNumber, deliverable: d.deliverable, activities: d.activities.map(x => ({ id: x.id, name: x.name, status: x.status, blocker: x.blocker })), responsible: d.responsible?.role ?? null, contactNote: d.contactNote ?? null })),
            precedence: p.precedence, nextAction: p.nextAction },
            evidence: p.records.map(r => ({ source: r.fileName, version: r.version, location: r.ref, type: 'equipment schedule row' })),
            entities: [{ id: `eq:${p.identifier}`, kind: 'equipment', title: p.identifier }, ...p.elements.map(e => ({ id: `el:${e.model}:${e.globalId}`, kind: 'element', title: `${e.ifcClass ?? ''} ${e.name ?? ''}`.trim() }))],
            actions: [{ type: 'navigate', label: `Open ${p.identifier} in Equipment`, section: 'equipment', query: { eq: key } }, ...p.elements.slice(0, 2).map(e => ({ type: 'select_element', label: `Select ${str(e.name ?? e.globalId, 30)} in the model`, model: e.model, globalId: e.globalId }))] };
        }
        if (view === 'gaps') {
          const g = f.equipment.gaps(ctx.project, ctx.rights);
          const brief = x => ({ identifier: x.identifier, category: x.category, provider: x.delivery?.responsible?.role ?? null, providerNote: x.delivery?.responsible ? null : x.delivery?.contactNote ?? 'contact not established', deliverable: x.delivery?.deliverable?.id ?? null, expected: x.expected, reason: str(x.reason, 220), requirement: x.requirement ? `${x.requirement.id}: ${str(x.requirement.text, 120)}` : null, stale: x.stale ?? [] });
          return { result: { confirmedGaps: g.confirmed.map(brief), insufficientEvidence: g.insufficient.map(brief), observations: pageOf(g.observations.map(o => ({ identifier: o.identifier, property: o.label, state: o.state, file: o.fileName, location: o.ref })), a, 15),
            requirementsWithoutApprovedRule: g.unconfirmed.map(u => ({ id: u.id, text: str(u.text, 160), note: u.note })),
            definitions: 'confirmedGaps = an APPROVED equipment rule fails; observations = a value is blank or unusable but no approved requirement makes it mandatory.' },
            evidence: ev, entities: g.confirmed.map(x => ({ id: `eq:${x.identifier}`, kind: 'equipment', title: x.identifier })), actions: [{ type: 'navigate', label: 'Open Equipment', section: 'equipment', query: {} }] };
        }
        if (view === 'sum') {
          if (!a.property) throw new ToolError('INVALID_INPUT', 'sum needs a property (e.g. electrical_input_power, motor_output_power, airflow).');
          const want = lc(a.property).replace(/[\s-]+/g, '_');
          const rows = reg.filter(catOk);
          const counted = [], missing = [], conflicting = [];
          const units = new Set();
          // the schedule rows of each register item, read directly (the same grouping the register uses: identifier key)
          const rowsOf = new Map();
          for (const d of docs) for (const rec of d.records ?? []) { const k = rec.identifierKey ?? rec.id; (rowsOf.get(k) ?? rowsOf.set(k, []).get(k)).push({ fileName: d.fileName, ref: [rec.source?.ref?.sheet && `sheet "${rec.source.ref.sheet}"`, rec.source?.ref?.page && `page ${rec.source.ref.page}`, rec.source?.ref?.line && `line ${rec.source.ref.line}`, rec.source?.ref?.row && `row ${rec.source.ref.row}`].filter(Boolean).join(', '), props: rec.props ?? {} }); }
          for (const r of rows) {
            const vals = (rowsOf.get(r.key) ?? []).filter(x => !a.source_file || lc(x.fileName).includes(lc(a.source_file))).map(x => ({ file: x.fileName, ref: x.ref, v: Object.entries(x.props).find(([k]) => k === want)?.[1] })).filter(x => x.v);
            const stated = vals.filter(x => x.v.state === 'value' && typeof x.v.v === 'number');
            if (!stated.length) { missing.push({ identifier: r.identifier, why: vals.length ? vals.map(x => `${x.v.state.replace(/_/g, ' ')} in ${x.file}`).join('; ') : 'no schedule has this column for it' }); continue; }
            const distinct = [...new Set(stated.map(x => `${x.v.v}|${x.v.u ?? ''}`))];
            if (distinct.length > 1) { conflicting.push({ identifier: r.identifier, values: stated.map(x => `${x.v.raw} ${x.v.unitRaw ?? ''} (${x.file})`.trim()) }); continue; }
            units.add(stated[0].v.u ?? 'no unit');
            counted.push({ identifier: r.identifier, value: stated[0].v.v, unit: stated[0].v.u ?? null, as: stated.map(x => `${x.v.raw} ${x.v.unitRaw ?? ''} · ${x.file} ${x.ref}`.trim()) });
          }
          const unitOk = units.size <= 1;
          const total = unitOk ? Math.round(counted.reduce((s, x) => s + x.value, 0) * 1000) / 1000 : null;
          return { result: { property: a.property, category: a.category ?? 'all', total, unit: unitOk ? [...units][0] ?? null : null, unitCheck: unitOk ? 'one unit (values normalised by the extractor from the units stated in the schedules)' : `mixed units ${[...units].join(', ')}: not summed`,
            coverage: { items: rows.length, counted: counted.length, missing: missing.length, conflicting: conflicting.length, statement: `${counted.length} of ${rows.length} item(s) counted; ${missing.length} without a stated value and ${conflicting.length} with conflicting values are NOT in the total` },
            counted: counted.slice(0, 40), missing: missing.slice(0, 40), conflicting: conflicting.slice(0, 20), method: 'Deterministic sum in code; items stated in several schedules count once when the values agree; conflicting values are excluded, never chosen' },
            evidence: ev, entities: counted.slice(0, 20).map(x => ({ id: `eq:${x.identifier}`, kind: 'equipment', title: x.identifier })), actions: [{ type: 'navigate', label: 'Open Equipment', section: 'equipment', query: {} }] };
        }
        let list = reg.filter(catOk);
        if (a.identifier) list = list.filter(r => r.key === findKey(a.identifier));
        if (a.source_file) list = list.filter(r => r.sources.some(s => lc(s).includes(lc(a.source_file))));
        const count = k => list.reduce((m, r) => { m[r[k] ?? 'not stated'] = (m[r[k] ?? 'not stated'] ?? 0) + 1; return m; }, {});
        const { items, paging } = pageOf(list, a, 15);
        const links = safe(() => eqs(ctx).items('link'), []), matches = safe(() => eqs(ctx).items('match'), []);
        return { result: { schedules: docs.map(d => ({ file: d.fileName, version: d.versionNumber, rows: d.records?.length ?? 0, docNumber: d.docNumber ?? null, changesFromPrevious: d.changes ? { added: d.changes.added?.length ?? 0, removed: d.changes.removed?.length ?? 0, changed: d.changes.changed?.length ?? 0 } : null })),
          summary: { items: list.length, byCategory: count('category'), byMapping: count('mapping'), byIfcMatch: count('ifc'), crossDocumentLinks: { confirmed: links.filter(l => l.status === 'confirmed').length, other: links.filter(l => l.status !== 'confirmed').length }, ifcMatchDecisions: { confirmed: matches.filter(m => m.status === 'confirmed').length, other: matches.filter(m => m.status !== 'confirmed').length } },
          register: items.map(r => ({ identifier: r.identifier, spellings: r.spellings, category: r.category, location: r.location, sources: r.sources, mapping: r.mapping, ifc: r.ifc, completeness: r.completeness, gaps: r.gaps, observations: r.observations })), paging,
          properties: (() => { const m = new Map(); for (const d of docs) for (const rec of d.records ?? []) for (const [k, v] of Object.entries(rec.props ?? {})) { const e = m.get(k) ?? m.set(k, { property: k, stated: 0, blankOrUnusable: 0, schedules: new Set() }).get(k); if (v.state === 'value') e.stated += 1; else e.blankOrUnusable += 1; e.schedules.add(d.fileName); }
            return [...m.values()].map(e => ({ ...e, schedules: [...e.schedules] })).sort((x, y) => y.stated - x.stated); })() },
          evidence: ev, entities: items.map(r => ({ id: `eq:${r.identifier}`, kind: 'equipment', title: r.identifier })), actions: [{ type: 'navigate', label: 'Open Equipment', section: 'equipment', query: {} }] };
      },
    },
    // ============================================================ documents
    {
      name: 'search_documents',
      description: 'Document Intelligence: view=inventory lists the project\'s ACC documents (name, type, folder, CDE state, latest version, and whether any engine has read its content); view=search finds passages in the content the engines already extracted (requirement statements, equipment schedule rows, governance tables and paragraphs, reconciled specification pages) and returns excerpts with document, version and page / section / row. Content of documents no engine processed is not searchable: say so.',
      input_schema: { type: 'object', additionalProperties: false, properties: {
        view: { type: 'string', enum: ['inventory', 'search'] }, query: { type: 'string', maxLength: 200 }, document: { type: 'string', maxLength: 120 }, kind: { type: 'string', maxLength: 40 }, cde_state: { type: 'string', maxLength: 30 }, ...PAGING } },
      output: '{ documents[] | passages[], paging }',
      permission: 'read (restricted content: configuration rights)', scope: 'project', limits: { pageSize: 50 },
      handler(ctx, a) {
        const view = a.view ?? (a.query ? 'search' : 'inventory');
        const ps = passages(ctx);
        const readFiles = new Map(); for (const p of ps) readFiles.set(p.file, [...new Set([...(readFiles.get(p.file) ?? []), p.source])]);
        if (view === 'inventory') {
          let inv = inventoryOf(ctx);
          if (a.document) inv = inv.filter(i => lc(i.name).includes(lc(a.document)));
          if (a.kind) inv = inv.filter(i => lc(i.kind).includes(lc(a.kind)));
          if (a.cde_state) inv = inv.filter(i => lc(i.cdeState) === lc(a.cde_state));
          const count = k => inv.reduce((m, i) => { m[i[k] ?? 'not stated'] = (m[i[k] ?? 'not stated'] ?? 0) + 1; return m; }, {});
          const { items, paging } = pageOf(inv, a, 15);
          return { result: { total: inv.length, byKind: count('kind'), byCdeState: count('cdeState'), documents: items.map(i => ({ name: i.name, kind: i.kind ?? null, folder: (i.folderPath ?? []).slice(-1)[0] ?? null, cdeState: i.cdeState ?? null, discipline: i.discipline ?? null, version: i.latestVersion?.versionNumber ?? null,
            lastModified: i.latestVersion?.lastModifiedTime ?? i.latestVersion?.createTime ?? null, contentRead: readFiles.get(i.name) ?? [] })), paging,
            note: inv.length ? null : 'No ACC inventory is linked to this project.' },
            evidence: [{ source: 'ACC document inventory (metadata)', type: 'ACC document metadata', location: safe(() => f.inventoryAt(ctx.project), null) ? `retrieved ${f.inventoryAt(ctx.project)}` : null }],
            entities: items.map(i => ({ id: `doc:${i.itemId}`, kind: 'document', title: i.name })), actions: [{ type: 'navigate', label: 'Open the Document Register', section: 'document-register', query: {} }] };
        }
        if (!a.query) throw new ToolError('INVALID_INPUT', 'search needs a query.');
        let pool = ps;
        if (a.document) pool = pool.filter(p => lc(p.file).includes(lc(a.document)));
        const hits = searchEntities(a.query, pool.map((p, i) => ({ id: `p${i}`, kind: 'passage', title: p.text, text: `${p.file} ${p.location}` })), { limit: 50 });
        const byId = new Map(pool.map((p, i) => [`p${i}`, p]));
        // the passages that contain the most of the query's words (all of them when any passage does)
        const best = Math.max(0, ...hits.map(x => x.coverage));
        const out = hits.filter(x => x.coverage >= best - 0.001 && best >= 0.5).map(x => ({ ...byId.get(x.id), score: x.score, matched: x.matched }));
        const { items, paging } = pageOf(out, a, 8);
        const byDoc = new Map(); for (const p of out) { const d = byDoc.get(p.file) ?? byDoc.set(p.file, { document: p.file, version: p.version, passages: 0, firstLocation: p.location, excerpt: p.text }).get(p.file); d.passages += 1; }
        return { result: { query: a.query, searchedPassages: pool.length, byDocument: [...byDoc.values()].slice(0, 30).map(d => ({ ...d, excerpt: str(d.excerpt, 200) })), documentsWithContent: [...readFiles.keys()].length, passages: items.map(p => ({ document: p.file, version: p.version, location: p.location, excerpt: str(p.text, 320), extractedBy: p.source, matched: p.matched })), paging,
          completeMatch: best >= 0.999, note: !out.length ? `No extracted passage matches "${a.query}". Only content read by the engines is searchable (${[...readFiles.keys()].length} documents).`
            : best < 0.999 ? `No passage contains every word of "${a.query}"; these contain the most of them (${out[0].matched.join(', ')}). Treat them as partial matches.` : null },
          evidence: items.map(p => ({ source: p.file, version: p.version, location: p.location, type: `document content (${p.source})` })),
          entities: [...new Set(items.map(p => p.file))].map(n => ({ id: `docname:${n}`, kind: 'document', title: n })), actions: [...new Set(items.map(p => p.file))].slice(0, 2).map(n => docAction(ctx, n)).filter(Boolean) };
      },
    },
    {
      name: 'get_document',
      description: 'One document by (part of) its name: ACC metadata (folder, CDE state, latest version), which versions the engines processed and what changed between them (requirement / equipment / knowledge change lists), whether a newer ACC version is not read yet, and its extracted content as passages with page / section / row (paged; filter by page or section words).',
      input_schema: { type: 'object', additionalProperties: false, required: ['document'], properties: { document: { type: 'string', maxLength: 160 }, section: { type: 'string', maxLength: 80 }, ...PAGING } },
      output: '{ document, versions, passages[], paging }',
      permission: 'read (restricted content: configuration rights)', scope: 'project', limits: { pageSize: 30 },
      handler(ctx, a) {
        const inv = inventoryOf(ctx);
        const ps = passages(ctx);
        const names = [...new Set([...inv.map(i => i.name), ...ps.map(p => p.file)])];
        const exact = names.filter(n => lc(n) === lc(a.document));
        const cands = exact.length ? exact : names.filter(n => lc(n).includes(lc(a.document)));
        const ranked = cands.length ? cands : searchEntities(a.document, names.map(n => ({ id: n, kind: 'document', title: n })), { limit: 5 }).filter(x => x.coverage >= 0.6).map(x => x.id);
        if (!ranked.length) throw new ToolError('NOT_FOUND', `No document named like "${a.document}" in this project.`);
        if (ranked.length > 1) return { result: { ambiguous: true, candidates: ranked.slice(0, 10), note: 'Several documents match: ask which one.' }, evidence: [], entities: ranked.slice(0, 10).map(n => ({ id: `docname:${n}`, kind: 'document', title: n })), actions: [] };
        const name = ranked[0];
        const it = inv.find(i => i.name === name) ?? null;
        const store = f.store(ctx.project);
        const versions = [];
        for (const d of safe(() => store.knowledge.documents(), []).filter(d => d.file_name === name)) versions.push({ engine: 'knowledge', version: d.version_number, current: Boolean(d.current), status: d.status, processedAt: d.processed_at, classification: d.classification });
        for (const d of safe(() => rq(ctx).documents(), []).filter(d => d.fileName === name && (ctx.rights || !d.restricted))) versions.push({ engine: 'requirements', version: d.versionNumber, current: d.current, processedAt: d.processedAt ?? d.at, changes: d.changes ? { added: d.changes.added?.length ?? 0, changed: d.changes.changed?.length ?? 0, removed: d.changes.removed?.length ?? 0 } : null });
        for (const d of safe(() => eqs(ctx).documents(), []).filter(d => d.fileName === name && (ctx.rights || !d.restricted))) versions.push({ engine: 'equipment', version: d.versionNumber, current: d.current, processedAt: d.processedAt ?? d.at, changes: d.changes ? { added: d.changes.added ?? [], removed: d.changes.removed ?? [], changed: (d.changes.changed ?? []).map(c => `${c.identifier} ${c.property}: ${c.from} → ${c.to}`) } : null });
        const latestAcc = it?.latestVersion?.versionNumber ?? null;
        const processed = Math.max(0, ...versions.filter(v => v.current).map(v => v.version ?? 0));
        let mine = ps.filter(p => p.file === name);
        if (a.section) { const w = lc(a.section); const pg = /^(?:page|p\.?)\s*(\d+)$/.exec(w)?.[1]; mine = mine.filter(p => (pg ? new RegExp(`\\bpage ${pg}\\b`).test(p.location) : lc(p.location).includes(w) || lc(p.text).includes(w))); }
        const { items, paging } = pageOf(mine, a, 10);
        return { result: { document: { name, kind: it?.kind ?? null, folder: (it?.folderPath ?? []).join(' / ') || null, cdeState: it?.cdeState ?? null, latestAccVersion: latestAcc, inAccInventory: Boolean(it) },
          versions, newerVersionNotRead: Boolean(latestAcc && versions.length && processed && latestAcc > processed), contentAvailable: mine.length > 0 || ps.some(p => p.file === name),
          passages: items.map(p => ({ location: p.location, version: p.version, excerpt: str(p.text, 400), extractedBy: p.source })), paging,
          note: ps.some(p => p.file === name) ? null : 'No engine has extracted this document\'s content: only its ACC metadata is known.' },
          evidence: [{ source: name, version: latestAcc, type: it ? 'ACC document metadata' : 'extracted document content' }, ...items.slice(0, 5).map(p => ({ source: name, version: p.version, location: p.location, type: `document content (${p.source})` }))],
          entities: [{ id: it ? `doc:${it.itemId}` : `docname:${name}`, kind: 'document', title: name }], actions: [docAction(ctx, name)].filter(Boolean) };
      },
    },
    // ============================================================ information delivery
    {
      name: 'get_information_delivery',
      description: 'Information Delivery (MIDP / TIDP deliverables and their reviews): per deliverable the due date, site-need date, required revision, team / owner, the reconciled delivery state (not submitted, submitted awaiting review, returned, accepted / authorised, superseded), the current review (revision, status, reviewer, submitted / decided dates), plan-vs-actual (complete / late / at risk / on track), the ACC file mapped to it, and the activities that need it. affects_activities keeps the outstanding deliverables an activity needs. Submission, review and acceptance are different things: keep them apart. Superseded revisions and whether their recipients acknowledged the replacement are listed per review.',
      input_schema: { type: 'object', additionalProperties: false, properties: {
        deliverable_id: { type: 'string', pattern: RECORD_ID }, status: { type: 'string', enum: ['all', 'late', 'at_risk', 'on_track', 'complete', 'not_submitted', 'awaiting_review', 'returned', 'accepted', 'acknowledgement_outstanding', 'superseded_revisions', 'attention'] },
        discipline: { type: 'string', maxLength: 60 }, team: { type: 'string', maxLength: 60 }, due_before: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, affects_activities: { type: 'boolean' }, ...PAGING } },
      output: '{ summary, deliverables[], paging }',
      permission: 'read', scope: 'project', limits: { pageSize: 50 },
      handler(ctx, a) {
        const c = f.context(ctx.project, ctx.url);
        let list = c.delivery ?? [];
        const stateKey = d => lc(d.state);
        const is = { attention: d => ['late', 'at_risk'].includes(d.progress) || (d.reviews ?? []).some(r => r.acknowledgement === 'No'), acknowledgement_outstanding: d => (d.reviews ?? []).some(r => r.acknowledgement === 'No'), superseded_revisions: d => (d.reviews ?? []).some(r => r.status === 'Superseded'), not_submitted: d => /expected|not.?submitted/.test(stateKey(d)), awaiting_review: d => /submitted|under.?review|awaiting/.test(stateKey(d)), returned: d => /returned|rejected/.test(stateKey(d)), accepted: d => /authori|accepted|complete/.test(stateKey(d)) };
        if (a.deliverable_id) list = list.filter(d => d.id === a.deliverable_id || d.documentNumber === a.deliverable_id);
        if (a.deliverable_id && !list.length) throw new ToolError('NOT_FOUND', `No deliverable ${a.deliverable_id} in this project.`);
        if (a.discipline) list = list.filter(d => lc(d.discipline).includes(lc(a.discipline)));
        if (a.team) list = list.filter(d => lc(d.team).includes(lc(a.team)) || lc(d.owner).includes(lc(a.team)));
        if (a.due_before) list = list.filter(d => d.dueDate && d.dueDate <= a.due_before);
        if (a.status && a.status !== 'all') list = list.filter(d => (is[a.status] ? is[a.status](d) : d.progress === a.status));
        if (a.affects_activities) list = list.filter(d => (d.relatedActivities ?? []).length && d.progress !== 'complete'); // outstanding and needed by an activity
        const count = (xs, k) => xs.reduce((m, x) => { const v = k(x) ?? 'not stated'; m[v] = (m[v] ?? 0) + 1; return m; }, {});
        const { items, paging } = pageOf(list, a, a.deliverable_id ? 3 : 12);
        return { result: { assessmentDate: c.ctx.assessmentDate, summary: { deliverables: (c.delivery ?? []).length, matching: list.length, byState: count(c.delivery ?? [], d => d.label ?? d.state), byProgress: count(c.delivery ?? [], d => d.progress) },
          deliverables: items.map(d => ({ id: d.id, title: str(d.title, 120), documentNumber: d.documentNumber, discipline: d.discipline, team: d.team ?? null, owner: d.owner, dueDate: d.dueDate, siteNeedDate: d.siteNeedDate, promisedDate: d.promisedDate, requiredRevision: d.requiredRevision,
            state: d.label ?? d.state, progress: d.progress, acceptance: d.acceptance ?? null, currentReview: d.currentReview ? { revision: d.currentReview.revision, status: d.currentReview.status, reviewer: d.currentReview.reviewer ?? null } : null,
            reviews: (d.reviews ?? []).slice(0, 4).map(r => ({ id: r.id, revision: r.revision, status: r.status, submittedOn: r.submittedOn, decidedOn: r.decidedOn, intendedUse: r.intendedUse ?? null, acknowledgement: r.acknowledgement ?? null, supersededRecipients: r.supersededRecipients ?? null })),
            acknowledgementOutstanding: (d.reviews ?? []).some(r => r.acknowledgement === 'No'),
            accFile: d.fileMapping ? { name: d.fileMapping.itemName, version: d.fileMapping.versionNumber, cdeState: d.fileMapping.cdeState, missingFromInventory: d.fileMapping.missingFromInventory } : null, fileSuggestions: (d.suggestions ?? []).length,
            neededBy: d.relatedActivities ?? [], dependsOn: d.dependsOn ?? [], provenance: d.provenance })), paging,
          definitions: 'submitted = a revision was sent for review; reviewed = the reviewer decided (status / code); accepted / authorised = the decision allows the intended use. Only the last one satisfies a readiness gate.' },
          evidence: items.map(d => ({ record: d.id, source: d.source?.fileName ?? 'MIDP / delivery register', location: d.source?.row ? `row ${d.source.row}` : null, type: 'imported delivery register (reconciled with reviews and ACC files)' })),
          entities: items.map(d => ({ id: d.id, kind: 'deliverable', title: str(d.title, 100) })), actions: [{ type: 'navigate', label: 'Open the MIDP', section: 'midp', query: {} }, ...items.slice(0, 2).map(d => openRecordAction('deliverable', d.id, d.title)).filter(Boolean)] };
      },
    },
    // ============================================================ dependencies
    {
      name: 'trace_dependencies',
      description: 'Bounded dependency traversal from one record (activity, deliverable, design input, finding, procurement, ...): upstream = what it needs, downstream = what needs it, to a depth of at most 6, cycle-safe. Every edge carries its source (register field, documented knowledge, confirmed mapping) and its validation state (register, documented, confirmed, ai_suggested = UNCONFIRMED). Nodes carry their kind, title and current status / readiness.',
      input_schema: { type: 'object', additionalProperties: false, required: ['record_id'], properties: { record_id: { type: 'string', pattern: RECORD_ID }, direction: { type: 'string', enum: ['upstream', 'downstream', 'both'] }, depth: { type: 'integer', minimum: 1, maximum: 6 }, include_unconfirmed: { type: 'boolean' } } },
      output: '{ start, upstream: { edges, nodes }, downstream: { edges, nodes }, cycles, truncated }',
      permission: 'read', scope: 'project', limits: { maxEdges: 80, maxDepth: 6 },
      handler(ctx, a) {
        const c = f.context(ctx.project, ctx.url);
        const start = c.records.find(r => r.id === a.record_id && r.kind !== 'prerequisite');
        if (!start) throw new ToolError('NOT_FOUND', `No record ${a.record_id} in this project.`);
        const st = f.knowledge.state(c.store, { full: ctx.rights });
        let edges = dependencyEdges(st, c.records, { modelMappings: safe(() => c.store.mappings('model'), []) });
        if (a.include_unconfirmed === false) edges = edges.filter(e => !/suggest|proposed/.test(e.status));
        const t = traverse(edges, a.record_id, { depth: a.depth ?? 3 });
        const recs = new Map(c.records.filter(r => r.kind !== 'prerequisite').map(r => [r.id, r]));
        const acts = new Map(c.full.activities.map(x => [x.activityId, x]));
        const node = id => { const r = recs.get(id); const x = acts.get(id); return { id, kind: r?.kind ?? (String(id).startsWith('IFC') ? 'model elements' : 'unknown'), title: r ? str(titleOf(r), 90) : str(id, 90), status: x?.status ?? r?.status ?? r?.acceptance ?? null }; };
        const dir = a.direction ?? 'both';
        const cap = 40;
        // the documentary evidence of knowledge edges (file, location, excerpt), for "show the evidence for that relationship"
        const evOf = new Map(); for (const ev of safe(() => c.store.knowledge.evidence(), [])) if (!evOf.has(ev.relation_id)) evOf.set(ev.relation_id, { file: ev.file_name, location: ev.location, excerpt: redact(ctx, str(ev.excerpt, 240)) });
        // a register's own dependency basis wins over a matching documented relation: an INFERRED engineering dependency stays unconfirmed
        const basisOf = (from, to) => { const r = recs.get(from); return r && (r.dependsOn ?? []).includes(to) && /infer|awaiting|unconfirm|assum/i.test(r.dependencyBasis ?? '') ? r.dependencyBasis : null; };
        const pack = w => ({ edges: w.edges.slice(0, cap).map(e => { const inferred = basisOf(e.from, e.to);
          return { from: e.from, to: e.to, depth: e.depth, relation: e.label, source: e.source, validation: inferred ? `${e.status}; engineering basis: ${inferred} (unconfirmed)` : e.status, unconfirmed: Boolean(inferred) || /suggest|proposed|inferred/.test(e.status), evidence: e.relationId ? evOf.get(e.relationId) ?? null : null }; }), nodes: w.nodes.slice(0, cap).map(node), more: Math.max(0, w.edges.length - cap) });
        const cycles = [...t.upstream.edges, ...t.downstream.edges].filter(e => e.from === a.record_id && t.downstream.nodes.includes(e.to)).map(e => `${a.record_id} ↔ ${e.to}`);
        const out = { start: node(a.record_id), depth: a.depth ?? 3, ...(dir !== 'downstream' ? { upstream: pack(t.upstream) } : {}), ...(dir !== 'upstream' ? { downstream: pack(t.downstream) } : {}), cycles,
          note: 'Downstream records may be affected; no delay is calculated. Unconfirmed (AI-suggested) edges are not confirmed dependencies and do not change readiness.' };
        const ids = [...(out.upstream?.nodes ?? []), ...(out.downstream?.nodes ?? [])].filter(n => recs.has(n.id));
        return { result: out, evidence: [{ source: 'project registers (dependsOn, predecessors, prerequisite links), knowledge graph relations, confirmed model mappings', type: 'dependency graph (bounded traversal)' }],
          entities: [{ id: start.id, kind: start.kind, title: str(titleOf(start), 100) }, ...ids.map(n => ({ id: n.id, kind: n.kind, title: n.title }))], actions: [{ type: 'navigate', label: 'Open Dependencies', section: 'knowledge-dependencies', query: { record: a.record_id } }] };
      },
    },
    // ============================================================ model
    {
      name: 'query_model',
      description: 'Model Intelligence over the converted IFC models (deterministic counts, never estimated): elements by model, IFC class and storey; elements with a property present / missing / equal to / containing a value; a paged element list. Distinguishes metadata elements (in the IFC), elements with geometry, and elements mapped to activities (confirmed mappings). "Visible" depends on the viewer\'s current filters and is not counted. A storey the user names is matched to model storey names; a document alias is used only when validated.',
      input_schema: { type: 'object', additionalProperties: false, properties: {
        model: { type: 'string', maxLength: 30 }, ifc_class: { type: 'string', maxLength: 60 }, storey: { type: 'string', maxLength: 60 }, name_contains: { type: 'string', maxLength: 60 },
        property: { type: 'object', additionalProperties: false, required: ['name', 'condition'], properties: { pset: { type: 'string', maxLength: 80 }, name: { type: 'string', maxLength: 80 }, condition: { type: 'string', enum: ['exists', 'missing', 'equals', 'contains'] }, value: { type: 'string', maxLength: 80 } } },
        group_by: { type: 'string', enum: ['class', 'storey', 'model', 'none'] }, list: { type: 'boolean' }, ...PAGING } },
      output: '{ models[], filter, counts, groups[], elements[], paging }',
      permission: 'read', scope: 'project', limits: { pageSize: 50 },
      handler(ctx, a) {
        const idx = f.indexes(ctx.project);
        let codes = Object.keys(idx);
        if (!codes.length) return { result: { models: [], note: 'No converted BIM models are available to this project.' }, evidence: [], entities: [], actions: [] };
        if (a.model) { codes = codes.filter(c => lc(c) === lc(a.model) || lc(idx[c].discipline).includes(lc(a.model))); if (!codes.length) throw new ToolError('NOT_FOUND', `No converted model ${a.model}. Models: ${Object.keys(idx).join(', ')}.`); }
        let storeyIds = null, storeyBasis = null, storeyGaps = [], storeyPerModel = null;
        const found = [];
        if (a.storey) {
          const r = resolveStorey(ctx, a.storey, codes);
          if (!r.storeys.length) return { result: { storey: a.storey, resolved: false, ambiguous: r.ambiguous ?? null, note: r.basis, modelStoreys: r.unresolvedModels }, evidence: [], entities: [], actions: [] };
          storeyIds = new Set(r.storeys.map(s => s.globalId)); storeyBasis = r.basis; storeyPerModel = r.perModel;
          storeyGaps = r.unresolvedModels;
          codes = codes.filter(c => r.storeys.some(s => s.model === c));
        }
        const cls = a.ifc_class ? lc(a.ifc_class).replace(/^ifc/, '') : null;
        const classOk = k => !cls || lc(k).replace(/^ifc/, '') === cls || lc(k).replace(/^ifc/, '').startsWith(cls);
        const mapped = new Set(safe(() => f.store(ctx.project).mappings('model'), []).flatMap(m => m.globalIds ?? []));
        // a class with no geometry is absent from the index: count it from the model metadata instead (metadata-only elements)
        const classInIndex = !cls || codes.some(c => Object.keys(idx[c].classCounts ?? Object.fromEntries(Object.values(idx[c].elementClass ?? {}).map(k => [k, 1]))).some(k => classOk(k)));
        const needEls = Boolean(a.property || a.name_contains || a.list || !classInIndex);
        const rows = [];
        const groups = new Map();
        const models = [];
        for (const code of codes) {
          const m = idx[code];
          const stName = new Map((m.storeys ?? []).map(s => [s.globalId, s.name]));
          models.push({ code, discipline: m.discipline, version: m.versionNumber, elements: m.elements, withGeometry: m.withGeometry, storeys: (m.storeys ?? []).length });
          const pass = gid => classOk(m.elementClass?.[gid] ?? '') && (!storeyIds || storeyIds.has(m.elementStorey?.[gid]));
          let els;
          if (needEls) {
            const meta = f.models.list(ctx.project).find(x => x.code === code);
            // metadata path: the element's own class (elements without geometry are not in the index's class map)
            els = (meta ? f.models.elements(ctx.project, meta.key) ?? [] : []).filter(e => classOk(e.ifcClass ?? m.elementClass?.[e.globalId] ?? '') && (!storeyIds || storeyIds.has(m.elementStorey?.[e.globalId])));
            if (a.name_contains) els = els.filter(e => lc(`${e.name ?? ''} ${e.tag ?? ''} ${e.objectType ?? ''}`).includes(lc(a.name_contains)));
            if (a.property) {
              const pp = a.property;
              const val = e => { for (const [ps, vals] of Object.entries(e.properties ?? {})) { if (pp.pset && lc(ps) !== lc(pp.pset)) continue; for (const [k, v] of Object.entries(vals)) if (lc(k) === lc(pp.name)) return { found: true, v }; } return { found: false }; };
              els = els.filter(e => { const r = val(e); const s = lc(typeof r.v === 'object' ? JSON.stringify(r.v) : r.v);
                return pp.condition === 'exists' ? r.found && s !== '' : pp.condition === 'missing' ? !r.found || s === '' : pp.condition === 'equals' ? r.found && s === lc(pp.value) : r.found && s.includes(lc(pp.value)); });
            }
          } else els = Object.keys(m.elementClass ?? {}).filter(pass).map(g => ({ globalId: g, ifcClass: m.elementClass[g] }));
          for (const e of els) {
            const k = a.group_by === 'storey' ? stName.get(m.elementStorey?.[e.globalId]) ?? 'no storey' : a.group_by === 'model' ? code : a.group_by === 'none' ? 'all' : e.ifcClass ?? m.elementClass?.[e.globalId] ?? 'unknown';
            const g = groups.get(k) ?? groups.set(k, { key: k, count: 0, withGeometry: 0, mapped: 0 }).get(k);
            g.count += 1; if (!needEls || e.triangles || e.bbox) g.withGeometry += 1; if (mapped.has(e.globalId)) g.mapped += 1;
            if (a.list) rows.push({ model: code, globalId: e.globalId, ifcClass: e.ifcClass, name: e.name ?? null, tag: e.tag ?? null, storey: stName.get(m.elementStorey?.[e.globalId]) ?? null, hasGeometry: Boolean(e.triangles || e.bbox) });
            if (found.length < 3000) found.push({ m: code, g: e.globalId, n: e.name ?? null, c: e.ifcClass ?? m.elementClass?.[e.globalId] ?? null, s: stName.get(m.elementStorey?.[e.globalId]) ?? null, geo: needEls ? Boolean(m.elementClass?.[e.globalId]) : true });
          }
        }
        const total = [...groups.values()].reduce((s, g) => s + g.count, 0);
        const gl = [...groups.values()].sort((x, y) => y.count - x.count);
        const { items, paging } = pageOf(rows, a, 15);
        return { items: found, itemsTotal: total, storeyPerModel, result: { models, filter: { model: a.model ?? null, ifcClass: a.ifc_class ?? null, storey: a.storey ?? null, storeyBasis, property: a.property ?? null, nameContains: a.name_contains ?? null },
          counts: { elements: total, withGeometry: gl.reduce((s, g) => s + g.withGeometry, 0), mappedToActivities: gl.reduce((s, g) => s + g.mapped, 0),
            countedFrom: needEls ? 'all IFC elements of the model metadata (with and without geometry)' : 'the model index, which lists elements WITH geometry only (models[].elements - models[].withGeometry elements have no shape and are not in these counts)' },
          ...(storeyGaps.length ? { storeyNotResolvedIn: storeyGaps.map(m => ({ model: m.model, storeys: m.storeys.slice(0, 12), note: `no storey of ${m.model} is confirmed as "${a.storey}": its elements are NOT counted` })) } : {}),
          groups: gl.slice(0, 30), moreGroups: Math.max(0, gl.length - 30), ...(a.list ? { elements: items, paging } : {}),
          definitions: 'elements = IFC elements in the converted model metadata; withGeometry = elements with a shape the viewer can draw; mappedToActivities = in a CONFIRMED activity mapping. Visibility depends on the viewer filters.' },
          evidence: codes.map(c => ({ source: `${c} model (ACC V${idx[c].versionNumber ?? '?'})`, type: 'IFC model data (converted index)' })),
          entities: items.slice(0, 10).map(e => ({ id: `el:${e.model}:${e.globalId}`, kind: 'element', title: `${e.ifcClass} ${e.name ?? ''}`.trim() })),
          actions: [{ type: 'navigate', label: 'Open Models', section: 'models', query: {} }, ...items.slice(0, 2).filter(e => e.hasGeometry).map(e => ({ type: 'select_element', label: `Select ${str(e.name ?? e.globalId, 30)} in the model`, model: e.model, globalId: e.globalId }))] };
      },
    },
    // ============================================================ model quality findings
    {
      name: 'get_model_findings',
      description: 'Model quality findings (Model Audit register records and the findings derived from approved requirement rules): model and revision checked, what failed (expected vs actual), applicable / failing counts, register status (open, correction requested, cleared), the requirement and its source, the owner, whether the finding is stale (made on an older model version) and whether a later reconciliation superseded it (then it is NOT an active defect). Filter by model or status; summary per model of unresolved findings.',
      input_schema: { type: 'object', additionalProperties: false, properties: { model: { type: 'string', maxLength: 30 }, status: { type: 'string', enum: ['unresolved', 'all', 'cleared', 'superseded'] }, finding_id: { type: 'string', pattern: RECORD_ID }, ...PAGING } },
      output: '{ byModel, findings[], paging }',
      permission: 'read', scope: 'project', limits: { pageSize: 50 },
      handler(ctx, a) {
        const c = f.context(ctx.project, ctx.url);
        const items = new Map(safe(() => f.workspaceFacts(ctx.project, ctx.url, ctx.req).items, []).map(i => [i.sourceId, i]));
        // findings derived from a rule on a restricted requirement are hidden without configuration rights
        const restrictedReq = new Set(safe(() => rq(ctx).requirements().filter(q => q.restricted).map(q => q.id), []));
        const all = c.records.filter(r => r.kind === 'auditFinding' && (ctx.rights || !restrictedReq.has(r.requirementId))).map(r => {
          const cur = items.get(r.id)?.evidence?.currency ?? null;
          const superseded = /supersed/i.test(`${cur?.state ?? ''} ${cur?.label ?? ''}`);
          return { r, superseded, stale: safe(() => f.staleness(ctx.project, r), []), cur, cleared: /cleared|closed|resolved|verified/i.test(r.status ?? '') };
        });
        let list = all;
        if (a.finding_id) list = list.filter(x => x.r.id === a.finding_id);
        if (a.finding_id && !list.length) throw new ToolError('NOT_FOUND', `No model finding ${a.finding_id} in this project.`);
        if (a.model) list = list.filter(x => lc(x.r.model).includes(lc(a.model)));
        const st = a.status ?? (a.finding_id ? 'all' : 'unresolved');
        if (st === 'unresolved') list = list.filter(x => !x.cleared && !x.superseded);
        else if (st === 'cleared') list = list.filter(x => x.cleared);
        else if (st === 'superseded') list = list.filter(x => x.superseded);
        const byModel = {}; for (const x of all.filter(y => !y.cleared && !y.superseded)) byModel[x.r.model ?? 'not stated'] = (byModel[x.r.model ?? 'not stated'] ?? 0) + 1;
        const { items: page, paging } = pageOf(list, a, 12);
        return { result: { unresolvedByModel: byModel, total: all.length, superseded: all.filter(x => x.superseded).length, filter: st,
          findings: page.map(({ r, superseded, stale, cur }) => ({ id: r.id, model: r.model ?? null, revision: r.revision ?? null, description: str(r.description, 220), status: r.status ?? null, checkResult: r.checkResult ?? null, applicable: r.applicable ?? null, failing: r.failing ?? null,
            expected: r.expected ? str(r.expected, 120) : null, actual: r.actual ? str(r.actual, 160) : null, requirement: r.requirementId ?? null, source: r.requirementSource ? `${r.requirementSource}${r.sourcePage ? ` · ${r.sourcePage}` : ''}` : null, owner: r.owner ?? null,
            stale, superseded, evidence: cur?.label ?? null, provenance: r._meta?.provenance ?? r.recordProvenance ?? null })), paging,
          definitions: 'unresolved = not cleared and not superseded by a later reconciliation; a superseded finding is not an active defect; a stale finding was made on an earlier model version.' },
          evidence: page.map(({ r }) => evidenceOf(r)), entities: page.map(({ r }) => ({ id: r.id, kind: 'auditFinding', title: str(r.description, 100) })),
          actions: [{ type: 'navigate', label: 'Open Model Findings', section: 'model-quality', query: {} }, ...page.slice(0, 2).map(({ r }) => openRecordAction('auditFinding', r.id, r.description)).filter(Boolean)] };
      },
    },
    // ============================================================ versions
    {
      name: 'get_versions',
      description: 'Version Intelligence (metadata; no geometry diff): the converted model versions vs the latest version in ACC, processed document versions vs ACC (newer version not read yet), the recorded change lists between processed versions (requirements added / changed / removed, equipment rows added / removed / changed values, knowledge relations added / dropped), and results that are stale because a model or rule changed after they were computed (validation runs, coordination and model findings).',
      input_schema: { type: 'object', additionalProperties: false, properties: { scope: { type: 'string', enum: ['all', 'models', 'documents', 'stale_results'] }, name: { type: 'string', maxLength: 120 } } },
      output: '{ models[], documents[], changes[], staleResults[] }',
      permission: 'read', scope: 'project', limits: { maxResults: 40 },
      handler(ctx, a) {
        const scope = a.scope ?? 'all';
        const out = {};
        const inv = inventoryOf(ctx);
        const norm = v => lc(v).replace(/[^a-z0-9]+/g, ' ').trim();
        const nameOk = n => !a.name || norm(n).includes(norm(a.name)) || norm(a.name).split(' ').filter(w => w.length > 2).every(w => norm(n).includes(w));
        if (scope === 'all' || scope === 'models') {
          out.models = Object.values(f.indexes(ctx.project)).filter(m => nameOk(m.code) || nameOk(m.discipline)).map(m => { const it = inv.find(i => i.latestVersion?.versionId === m.versionId); return { code: m.code, discipline: m.discipline ?? null, file: it?.name ?? null, convertedVersion: m.versionNumber ?? null, latestAccVersion: it?.latestVersion?.versionNumber ?? null,
            current: !it?.latestVersion?.versionNumber || it.latestVersion.versionNumber === m.versionNumber }; });
          if (!out.models.length) out.modelsNote = 'No converted models in this project.';
        }
        if (scope === 'all' || scope === 'documents') {
          const store = f.store(ctx.project);
          const docs = [];
          const push = (engine, name, version, current, changes) => { if (!nameOk(name)) return; const it = inv.find(i => i.name === name); docs.push({ engine, name, version, current, latestAccVersion: it?.latestVersion?.versionNumber ?? null, newerNotRead: Boolean(current && it?.latestVersion?.versionNumber && it.latestVersion.versionNumber > version), changes }); };
          for (const d of safe(() => rq(ctx).documents(), []).filter(d => ctx.rights || !d.restricted)) push('requirements', d.fileName, d.versionNumber, d.current, d.changes && d.versionNumber > 1 ? { added: d.changes.added?.length ?? 0, changed: d.changes.changed?.length ?? 0, removed: d.changes.removed?.length ?? 0 } : null);
          for (const d of safe(() => eqs(ctx).documents(), []).filter(d => ctx.rights || !d.restricted)) push('equipment', d.fileName, d.versionNumber, d.current, d.changes ? { added: d.changes.added ?? [], removed: d.changes.removed ?? [], changed: (d.changes.changed ?? []).map(c => `${c.identifier} ${c.property}: ${c.from} → ${c.to}`) } : null);
          const st = safe(() => f.knowledge.state(store, { full: ctx.rights }), null);
          for (const d of safe(() => store.knowledge.documents(), [])) push('knowledge', d.file_name, d.version_number, Boolean(d.current), null);
          out.documents = docs.slice(0, 40);
          out.knowledgeChanges = (st?.changes ?? []).filter(c => nameOk(c.fileName ?? '')).slice(0, 10).map(c => ({ document: c.fileName ?? null, from: c.from ?? null, to: c.to ?? null, added: (c.added ?? []).length, removed: (c.removed ?? []).length, changed: (c.changed ?? []).length, accepted: Boolean(c.accepted) }));
        }
        if (scope === 'all' || scope === 'stale_results') {
          const stale = [];
          for (const x of safe(() => f.requirements.latestResults(ctx.project, f.store(ctx.project)), [])) if (x.stale?.length) stale.push({ kind: 'validation result', id: x.rule.id, title: str(x.rule.title, 100), why: x.stale });
          const c = f.context(ctx.project, ctx.url);
          for (const r of c.records.filter(r => ['auditFinding', 'issue'].includes(r.kind))) { const s = safe(() => f.staleness(ctx.project, r), []); if (s.length) stale.push({ kind: r.kind === 'issue' ? 'coordination finding' : 'model finding', id: r.id, title: str(titleOf(r), 100), why: s }); }
          out.staleResults = stale.slice(0, 40);
          out.staleCount = stale.length;
        }
        out.note = 'Comparison is limited to the recorded change lists and version numbers; no geometric model comparison exists.';
        return { result: out, evidence: [{ source: 'ACC inventory versions, processed document versions, rule runs, finding model revisions', type: 'version metadata' }], entities: (out.staleResults ?? []).slice(0, 10).map(s => ({ id: s.id, kind: s.kind === 'validation result' ? 'rule' : s.kind === 'coordination finding' ? 'issue' : 'auditFinding', title: s.title })),
          actions: [{ type: 'navigate', label: 'Open Models', section: 'models', query: {} }] };
      },
    },
    // ============================================================ governance
    {
      name: 'get_governance',
      description: 'Responsibility and governance: topic=roles (project roles named in documents and registers, with people status), procedures (the communication / escalation rules: trigger, first contact, escalation), persona_mappings (which project roles each workspace perspective represents: confirmed or suggested), decisions (who approved rules, confirmed equipment links and matches, validated or rejected knowledge relations, with dates and notes). Read-only; contact details only with configuration rights.',
      input_schema: { type: 'object', additionalProperties: false, required: ['topic'], properties: { topic: { type: 'string', enum: ['roles', 'procedures', 'persona_mappings', 'decisions'] }, role_name: { type: 'string', maxLength: 120 }, ...PAGING } },
      output: '{ roles[] | procedures[] | perspectives[] | decisions }',
      permission: 'read (contacts: configuration rights)', scope: 'project', limits: { pageSize: 50 },
      handler(ctx, a) {
        const c = f.context(ctx.project, ctx.url);
        const st = f.knowledge.state(c.store, { full: ctx.rights });
        const ev = [{ source: 'project knowledge graph (governance documents, registers)', type: 'documented relationships' }];
        if (a.topic === 'roles') {
          let names = projectRoleNames(c.records, st);
          if (a.role_name) names = names.filter(n => lc(n).includes(lc(a.role_name)));
          const { items, paging } = pageOf(names, a, 20);
          return { result: { roles: items.map(n => { const p = safe(() => peopleFor(st, n, { showContacts: ctx.rights }), null); return { role: n, contactStatus: p?.status ?? 'not established', people: (p?.people ?? []).length, simulated: (p?.people ?? []).some(x => x.simulated) }; }), paging }, evidence: ev, entities: items.map(n => ({ id: `role:${n}`, kind: 'role', title: n })), actions: [{ type: 'navigate', label: 'Open Organisation', section: 'knowledge-organisation', query: {} }] };
        }
        if (a.topic === 'procedures') {
          const rules = [...st.nodes.values()].filter(n => n.type === 'rule');
          return { result: { procedures: rules.slice(0, 30).map(r => ({ name: r.name, trigger: str(r.attrs?.trigger, 160), firstContact: redact(ctx, str(r.attrs?.firstContact, 160)), escalation: redact(ctx, str(r.attrs?.escalation, 160)), when: str(r.attrs?.when, 100) })),
            note: rules.length ? null : 'No communication or escalation procedure is documented in this project.' }, evidence: ev, entities: [], actions: [] };
        }
        if (a.topic === 'persona_mappings') {
          const p = f.personas(ctx.project, ctx.url, ctx.req);
          return { result: { perspectives: p.perspectives.map(x => ({ perspective: x.label, state: x.state, confirmed: x.confirmed, suggested: x.suggested })), user: p.user?.basis ?? null, history: (p.history ?? []).slice(0, 5).map(h => ({ at: h.at, role: h.role, names: h.names })) },
            evidence: [{ source: 'workspace perspective mapping (project settings)', type: 'project configuration' }], entities: [], actions: [{ type: 'navigate', label: 'Open Project settings', section: 'settings', query: {} }] };
        }
        const rules = safe(() => rq(ctx).rules(), []).filter(r => r.decidedAt);
        const items = (k) => safe(() => eqs(ctx).items(k), []).filter(i => i.by || i.at);
        const kd = safe(() => c.store.knowledge.decisions(), []);
        const byAction = kd.reduce((m, d) => { m[d.action] = (m[d.action] ?? 0) + 1; return m; }, {});
        return { result: { ruleDecisions: rules.slice(-20).map(r => ({ rule: r.id, version: r.version, status: r.status, by: r.decidedBy, at: r.decidedAt, note: str(r.note, 200) })),
          equipmentDecisions: ['link', 'match', 'comparison', 'template'].flatMap(k => items(k).map(i => ({ kind: k, id: i.id, status: i.status, by: i.by ?? null, at: i.at, note: str(i.note, 200) }))).slice(0, 30),
          knowledgeDecisions: byAction, note: 'Decisions are shown as recorded, including test approvals and their notes; Ask the Twin cannot make or change a decision.' },
          evidence: [{ source: 'decision logs (rules, equipment, knowledge)', type: 'recorded decisions' }], entities: [], actions: [] };
      },
    },
    // ============================================================ data quality
    {
      name: 'get_data_quality',
      description: 'Data quality and evidence: how much of the project data is from ACC documents / IFC models vs simulated workflow or synthetic registers (record provenance counts), activities without a confirmed model mapping, unconfirmed (AI-suggested) relationships, knowledge conflicts, proposed location aliases, requirements not reviewed, draft rules, unconfirmed equipment mappings, documents with no extracted content, and stale results. Use it to state how far an answer can be trusted.',
      input_schema: { type: 'object', additionalProperties: false, properties: { area: { type: 'string', enum: ['all', 'records', 'relationships', 'requirements', 'equipment', 'documents', 'models'] } } },
      output: '{ provenance, mapping, relationships, requirements, equipment, documents }',
      permission: 'read', scope: 'project', limits: {},
      handler(ctx, a) {
        const area = a.area ?? 'all';
        const c = f.context(ctx.project, ctx.url);
        const st = f.knowledge.state(c.store, { full: ctx.rights });
        const out = {};
        const count = (xs, k) => xs.reduce((m, x) => { const v = k(x) ?? 'not stated'; m[v] = (m[v] ?? 0) + 1; return m; }, {});
        if (area === 'all' || area === 'records') {
          const recs = c.records.filter(r => r.kind !== 'prerequisite');
          out.records = { total: recs.length, byProvenance: count(recs, r => r._meta?.provenance ?? r.recordProvenance), byKind: count(recs, r => r.kind) };
        }
        if (area === 'all' || area === 'models') {
          const idx = f.indexes(ctx.project);
          const acts = c.full.activities;
          const mapped = acts.filter(x => safe(() => c.store.mappings('model').some(m => m.activityId === x.activityId), false));
          out.models = { converted: Object.keys(idx).length, activities: acts.length, activitiesWithConfirmedModelMapping: mapped.length, withoutConfirmedMapping: acts.filter(x => !mapped.includes(x)).slice(0, 15).map(x => x.activityId) };
        }
        if (area === 'all' || area === 'relationships') {
          out.relationships = { byValidation: count(st.relations, r => r.status), conflicts: (st.conflicts ?? []).length, pendingVersionChanges: (st.changes ?? []).filter(x => !x.accepted).length };
        }
        if (area === 'all' || area === 'requirements') {
          const qs = safe(() => rq(ctx).requirements().filter(q => q.current && (ctx.rights || !q.restricted)), []);
          const rules = safe(() => rq(ctx).rules(), []);
          out.requirements = { current: qs.length, byReviewStatus: count(qs, q => q.reviewStatus), rulesByStatus: count(rules, r => r.status) };
        }
        if (area === 'all' || area === 'equipment') {
          const recs = safe(() => eqs(ctx).documents().filter(d => d.current && (ctx.rights || !d.restricted)).flatMap(d => d.records ?? []), []);
          out.equipment = { rows: recs.length, byMappingStatus: count(recs, r => r.mappingStatus), ifcMatches: count(safe(() => eqs(ctx).items('match'), []), m => m.status) };
        }
        if (area === 'all' || area === 'documents') {
          const ps = passages(ctx); const read = new Set(ps.map(p => p.file));
          const inv = inventoryOf(ctx);
          out.documents = { inAcc: inv.length, withExtractedContent: inv.filter(i => read.has(i.name)).length, metadataOnly: inv.filter(i => !read.has(i.name)).length };
        }
        return { result: { ...out, note: 'Counts come from the stored records and engines; simulated / synthetic provenance means the value is demonstration data, not a project fact.' },
          evidence: [{ source: 'record provenance, knowledge graph, requirement and equipment stores, ACC inventory', type: 'data quality summary' }], entities: [], actions: [{ type: 'navigate', label: 'Open Data', section: 'data', query: {} }] };
      },
    },
  ];
  tools.resolveStorey = resolveStorey; // shared with the visual tools (refine_result_set)
  return tools;
}
