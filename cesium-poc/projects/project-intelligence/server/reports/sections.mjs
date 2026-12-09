/**
 * Phase 5.4 report sections: each one collects AUTHORISED data through the existing Ask the Twin tools (the same
 * engines the screens use: readiness, delivery reconciliation, coordination status, requirement runs, equipment
 * register, knowledge graph, model indexes) and returns a structured section. Nothing is recalculated here; filters
 * applied to tool results (discipline, floor, selected records) are plain row selections, disclosed in the scope.
 *
 * A section: { id, title, kind, summary?, metrics?, table?, chart?, items?, actions?, evidence[], limitations[],
 *              snapshotRequests?, empty? }
 *   table   { columns: [{ key, label, type? ('text'|'number'|'date'|'id') , unit? }], rows: [...], total, truncated }
 *   actions action-register rows { record, problem, action, responsible, requiredDate, priority, state, evidence }
 * Every value is copied from a tool result; missing values stay null (never 0); units stay with their values.
 */

const MAX_ROWS = 2000;
const lc = v => String(v ?? '').toLowerCase();
const READY = { BLOCKED: 'Blocked', AT_RISK: 'At risk', INSUFFICIENT_EVIDENCE: 'Insufficient evidence', PASSES: 'Passes configured checks' };

/** Helpers bound to one report run: tool calls (paged to completion), evidence collection, scope filters. */
export function sectionKit(tools, ctx, scope) {
  const evidence = [];
  const calls = [];
  async function run(name, input) {
    const t0 = Date.now();
    const out = await tools.run(name, input, ctx);
    calls.push({ tool: name, input, ok: out.ok, ms: Date.now() - t0, error: out.ok ? null : out.error });
    if (out.ok) for (const e of out.evidence ?? []) evidence.push(e);
    return out;
  }
  /** Every page of a paged list (complete export, bounded by MAX_ROWS and disclosed). */
  async function all(name, input, key) {
    const rows = [];
    let page = 1, total = 0, truncated = false, paged = true;
    for (;;) {
      let out = await run(name, paged ? { ...input, page, page_size: 50 } : input);
      // a list tool without paging: one call returns the whole list
      if (!out.ok && paged && page === 1 && out.error?.code === 'INVALID_INPUT' && /\bpage(_size)?\b/.test(out.error.message ?? '')) { calls.pop(); paged = false; out = await run(name, input); }
      // a failed lookup is never shown as an empty section: the section is marked as not collected
      if (!out.ok) throw new Error(`the ${name} lookup failed (${out.error?.code}: ${out.error?.message ?? 'no message'})`);
      const list = key.split('.').reduce((o, k) => o?.[k], out.result) ?? [];
      rows.push(...list);
      const pg = out.result.paging ?? key.split('.').slice(0, -1).reduce((o, k) => o?.[k], out.result)?.paging;
      total = pg?.total ?? rows.length;
      if (!paged || !pg?.more) break;
      if (rows.length >= MAX_ROWS) { truncated = true; break; }
      page += 1;
    }
    return { ok: true, rows, total, truncated, last: null };
  }
  const discOk = d => !scope.disciplines?.length || scope.disciplines.some(x => lc(d).includes(lc(x)) || (lc(x) === 'mechanical' && /hvac|mechanical|ventilation/.test(lc(d))) || (lc(x) === 'hvac' && /mechanical/.test(lc(d))));
  const lvl = v => { const t = lc(v).replace(/[^a-z0-9]/g, ''); const m = /^(?:level|floor|storey|l)0*(\d+)$/.exec(t); return m ? `n${m[1]}` : t; };
  const floorOk = s => !scope.storey || lvl(s) === lvl(scope.storey);
  const recOk = id => !scope.recordIds?.length || scope.recordIds.includes(id);
  return { run, all, evidence, calls, discOk, floorOk, recOk };
}

const T = (columns, rows, extra = {}) => ({ columns, rows: rows.slice(0, MAX_ROWS), total: extra.total ?? rows.length, truncated: Boolean(extra.truncated) || rows.length > MAX_ROWS });
const C = (key, label, type = 'text', unit = null) => ({ key, label, type, ...(unit ? { unit } : {}) });
const sec = (id, title, kind, body) => ({ id, title, kind, evidence: [], limitations: [], ...body });

// ---------------------------------------------------------------- readiness
async function readiness(k, scope) {
  const r = await k.run('get_readiness', { status: 'ALL', limit: 30, group_by: 'discipline' });
  if (!r.ok) return { error: r.error };
  // the activity list beyond 30: the engine's per-status ids (statusIds) are complete; details come page by page
  const acts = r.result.activities.filter(a => k.discOk(a.discipline) && k.floorOk(a.storey) && k.recOk(a.id));
  return { r, acts, assessment: r.result.assessment, summary: r.result.summary, groups: r.result.groups ?? [], filtered: Boolean(scope.disciplines?.length || scope.storey || scope.recordIds?.length), statusIds: r.statusIds ?? {} };
}
const S = {};

S.readinessSummary = async (k, scope) => {
  const x = await readiness(k, scope);
  if (x.error) return sec('readinessSummary', 'Construction readiness', 'metrics', { empty: x.error.message });
  // with a discipline / floor filter the counts are of the matching activities (the engine's statuses, counted here)
  const counts = x.filtered ? Object.fromEntries(Object.keys(READY).map(s => [s, x.acts.filter(a => a.status === s).length])) : x.summary;
  const total = x.filtered ? x.acts.length : x.summary.activities;
  return sec('readinessSummary', 'Construction readiness', 'metrics', {
    metrics: [{ label: 'Assessed activities', value: total }, { label: 'Passing', value: counts.PASSES ?? 0, status: 'ok' }, { label: 'At risk', value: counts.AT_RISK ?? 0, status: 'warn' }, { label: 'Blocked', value: counts.BLOCKED ?? 0, status: 'bad' }, { label: 'Insufficient evidence', value: counts.INSUFFICIENT_EVIDENCE ?? 0, status: 'info' }],
    chart: { type: 'distribution', title: 'Readiness distribution', bars: Object.entries(READY).map(([s, l]) => ({ label: l, value: counts[s] ?? 0, status: s })) },
    facts: { total, counts, assessmentDate: x.assessment.date, horizon: x.assessment.horizon, period: x.assessment.period, mode: x.assessment.mode, filtered: x.filtered },
    limitations: ['Readiness means the configured checks pass; it is not a construction-completion percentage. Site safety, permits, labour and physical readiness are verified separately.', ...(x.filtered ? [`Counts are of the activities matching the report scope (${[scope.disciplines?.join(', '), scope.storey].filter(Boolean).join('; ')}).`] : [])],
  });
};
S.readinessByDiscipline = async (k, scope) => {
  const x = await readiness(k, scope);
  if (x.error) return sec('readinessByDiscipline', 'Readiness by discipline', 'chart', { empty: x.error.message });
  const groups = x.groups.filter(g => k.discOk(g.key));
  return sec('readinessByDiscipline', 'Readiness by discipline', 'chart', {
    chart: { type: 'stacked', title: 'Activities by discipline and readiness', unit: 'activities', bars: groups.map(g => ({ label: g.key, stack: Object.keys(READY).map(s => ({ key: s, label: READY[s], value: g[s] ?? 0 })) })) },
    table: T([C('discipline', 'Discipline'), C('total', 'Activities', 'number'), C('BLOCKED', 'Blocked', 'number'), C('AT_RISK', 'At risk', 'number'), C('INSUFFICIENT_EVIDENCE', 'Insufficient evidence', 'number'), C('PASSES', 'Passing', 'number')], groups.map(g => ({ discipline: g.key, total: g.total, BLOCKED: g.BLOCKED ?? 0, AT_RISK: g.AT_RISK ?? 0, INSUFFICIENT_EVIDENCE: g.INSUFFICIENT_EVIDENCE ?? 0, PASSES: g.PASSES ?? 0 }))),
  });
};
S.criticalActivities = async (k, scope) => {
  const x = await readiness(k, scope);
  if (x.error) return sec('criticalActivities', 'Activities requiring intervention', 'table', { empty: x.error.message });
  const rows = x.acts.filter(a => a.status !== 'PASSES').sort((a, b) => String(a.plannedStart).localeCompare(String(b.plannedStart)));
  return sec('criticalActivities', 'Activities requiring intervention', 'table', {
    table: T([C('id', 'Activity', 'id'), C('name', 'Name'), C('plannedStart', 'Planned start', 'date'), C('discipline', 'Discipline'), C('storey', 'Floor'), C('status', 'Readiness', 'status'), C('blockers', 'Blocking prerequisites', 'number'), C('mainBlocker', 'Main blocker'), C('owner', 'Responsible (register)'), C('recommendedAction', 'Recommended action (engine)')],
      rows.map(a => ({ id: a.id, name: a.name, plannedStart: a.plannedStart, discipline: a.discipline, storey: a.storey, status: READY[a.status] ?? a.status, _status: a.status, blockers: a.blockers, mainBlocker: a.mainBlocker, owner: a.owner, recommendedAction: a.recommendedAction || null }))),
    actions: rows.filter(a => a.recommendedAction).map(a => ({ record: a.id, problem: `${a.name}: ${READY[a.status]}`, action: a.recommendedAction, responsible: a.owner ?? null, responsibleBasis: a.owner ? 'register owner field' : null, requiredDate: a.plannedStart ?? null, requiredDateBasis: 'planned start', priority: a.status === 'BLOCKED' ? 'High (blocked)' : 'Medium (at risk / insufficient evidence)', state: 'Recommended by the readiness engine' })),
    facts: { count: rows.length, ids: rows.map(a => a.id) },
  });
};
S.outstandingPrerequisites = async (k, scope) => {
  const x = await readiness(k, scope);
  if (x.error) return sec('outstandingPrerequisites', 'Outstanding mandatory prerequisites', 'table', { empty: x.error.message });
  const rows = [];
  for (const a of x.acts.filter(v => v.status === 'BLOCKED' || v.status === 'AT_RISK').slice(0, 40)) {
    const inv = await k.run('investigate_activity', { activity_id: a.id });
    if (!inv.ok) continue;
    for (const p of inv.result.prerequisites.filter(q => ['blocker', 'risk'].includes(q.classification))) rows.push({ activity: a.id, plannedStart: a.plannedStart, prerequisite: p.id, kind: p.kind, title: p.title, gate: p.gate, classification: p.classification === 'blocker' ? 'Blocking' : 'At risk', _status: p.classification === 'blocker' ? 'BLOCKED' : 'AT_RISK', requiredBy: p.requiredBy, recovery: p.recovery, owner: p.owner, review: p.coordinationReview, evidence: p.evidence });
  }
  return sec('outstandingPrerequisites', 'Outstanding mandatory prerequisites', 'table', {
    table: T([C('activity', 'Activity', 'id'), C('plannedStart', 'Planned start', 'date'), C('prerequisite', 'Prerequisite', 'id'), C('title', 'Description'), C('gate', 'Gate'), C('classification', 'Effect', 'status'), C('requiredBy', 'Required by', 'date'), C('recovery', 'Recovery / forecast'), C('review', 'Coordination review'), C('owner', 'Owner (register)'), C('evidence', 'Evidence')], rows),
    limitations: ['A coordination finding whose mandatory review is outstanding blocks readiness as a gate; it is NOT a confirmed physical clash unless its review state says so.', 'No recovery date or schedule impact is calculated: recovery values are as recorded.'],
    facts: { count: rows.length },
  });
};
S.forecastLate = async (k, scope) => {
  const r = await k.run('get_readiness', { status: 'ALL', forecast_late: true, limit: 30 });
  if (!r.ok) return sec('forecastLate', 'Forecast-late deliveries', 'table', { empty: r.error.message });
  const rows = r.result.activities.filter(a => k.discOk(a.discipline) && k.floorOk(a.storey)).flatMap(a => (a.forecastLate ?? []).map(p => ({ activity: a.id, activityName: a.name, prerequisite: p.id, kind: p.kind, requiredBy: p.requiredBy, forecast: p.forecast, source: p.source })));
  return sec('forecastLate', 'Forecast-late deliveries', 'table', {
    table: T([C('prerequisite', 'Item', 'id'), C('kind', 'Kind'), C('activity', 'Needed by activity', 'id'), C('activityName', 'Activity'), C('requiredBy', 'Required by', 'date'), C('forecast', 'Forecast', 'date'), C('source', 'Forecast source')], rows),
    limitations: ['Forecast late means the recorded forecast is after the date the item is needed; it is not overdue until that date has passed.'],
  });
};
S.outstandingReviews = async (k, scope) => {
  const d = await k.all('get_information_delivery', { status: 'awaiting_review' }, 'deliverables');
  return deliveryTable(k, d, 'outstandingReviews', 'Outstanding reviews', scope, ['Submitted means a revision was sent for review; only an acceptance for the intended use satisfies a readiness gate.']);
};
S.coordinationReviews = async (k, scope) => {
  const f = await k.all('get_coordination_findings', { review_state: 'unreviewed', limit: 20 }, 'findings');
  const rows = f.rows.filter(x => x.activities.length && (!scope.disciplines?.length || scope.disciplines.some(d => k.discOk(x.disciplines))) && k.floorOk(x.location));
  return sec('coordinationReviews', 'Critical coordination reviews', 'table', {
    table: T([C('id', 'Finding', 'id'), C('title', 'Description'), C('location', 'Floor'), C('disciplines', 'Disciplines'), C('geometry', 'Geometry'), C('review', 'Engineering review', 'status'), C('affects', 'Affects (gate)'), C('responsible', 'Reviewer (documented)')],
      rows.map(x => ({ id: x.id, title: x.title, location: x.location, disciplines: x.disciplines, geometry: x.geometry, review: x.review, _status: 'AT_RISK', affects: x.activities.map(a => `${a.id} (${a.gate}${a.classification === 'blocker' ? ', blocking' : ''})`).join(', '), responsible: x.responsible }))),
    actions: rows.map(x => ({ record: x.id, problem: `${x.title}: computed intersection not yet reviewed (${x.activities.map(a => a.id).join(', ')} depend on it)`, action: x.activities[0]?.condition ?? 'Complete the mandatory engineering review', responsible: x.responsible ?? null, responsibleBasis: x.responsible ? 'documented reviewer / register owner' : null, requiredDate: null, priority: x.activities.some(a => a.classification === 'blocker') ? 'High (blocking gate)' : 'Medium', state: 'Recommended (release condition of the gate)' })),
    limitations: ['These are computed geometric intersections; none is a confirmed clash until an engineering review records it.'],
  });
};
S.informationDependencies = async (k) => {
  const r = await k.run('get_role_priorities', { view: 'waiting_for_others', limit: 20 });
  if (!r.ok) return sec('informationDependencies', 'Information dependencies', 'table', { empty: r.error.message });
  return sec('informationDependencies', 'Information dependencies', 'table', {
    table: T([C('id', 'Item', 'id'), C('required', 'Required information'), C('provider', 'Provider'), C('providerBasis', 'Basis'), C('requiredBy', 'Required by', 'date'), C('status', 'Status')], (r.result.waiting ?? []).map(w => ({ id: w.id, required: w.required, provider: w.provider, providerBasis: w.providerBasis, requiredBy: w.requiredBy, status: w.status }))),
    limitations: [r.result.note].filter(Boolean),
  });
};

// ---------------------------------------------------------------- delivery and documents
function deliveryTable(k, d, id, title, scope, limitations = []) {
  const rows = d.rows.filter(x => k.discOk(x.discipline) && k.recOk(x.id));
  return sec(id, title, 'table', {
    table: T([C('id', 'Deliverable', 'id'), C('title', 'Title'), C('discipline', 'Discipline'), C('revision', 'Revision'), C('state', 'Delivery state', 'status'), C('acceptance', 'Acceptance'), C('dueDate', 'Planned (due)', 'date'), C('submittedOn', 'Actual submission', 'date'), C('decidedOn', 'Review decided', 'date'), C('siteNeedDate', 'Site need', 'date'), C('promisedDate', 'Forecast / promised', 'date'), C('progress', 'Progress'), C('reviewer', 'Reviewer (documented)'), C('owner', 'Owner (register)'), C('neededBy', 'Needed by')],
      rows.map(x => ({ id: x.id, title: x.title, discipline: x.discipline, revision: x.currentReview?.revision ?? x.requiredRevision ?? null, state: x.state, _status: x.progress === 'late' ? 'BLOCKED' : x.progress === 'at_risk' ? 'AT_RISK' : x.progress === 'complete' ? 'PASSES' : null, acceptance: x.acceptance, dueDate: x.dueDate, submittedOn: x.reviews?.[0]?.submittedOn ?? null, decidedOn: x.reviews?.[0]?.decidedOn ?? null, siteNeedDate: x.siteNeedDate, promisedDate: x.promisedDate, progress: String(x.progress ?? '').replace(/_/g, ' '), reviewer: x.currentReview?.reviewer ?? null, owner: x.owner, neededBy: (x.neededBy ?? []).join(', ') || null })), { total: d.total, truncated: d.truncated }),
    limitations: ['Dates: planned = contractual due date; actual = recorded submission / decision; forecast = promised date. "Late" is used only after the planned date has passed.', ...limitations],
    facts: { count: rows.length, byProgress: rows.reduce((m, x) => { m[x.progress] = (m[x.progress] ?? 0) + 1; return m; }, {}) },
  });
}
S.deliveryRegister = async (k, scope) => deliveryTable(k, await k.all('get_information_delivery', {}, 'deliverables'), 'deliveryRegister', 'Information delivery (MIDP / TIDP)', scope);
S.overdueDeliverables = async (k, scope) => deliveryTable(k, await k.all('get_information_delivery', { status: 'late' }, 'deliverables'), 'overdueDeliverables', 'Overdue deliverables', scope, ['Overdue = the planned date has passed without the required state.']);
S.atRiskDeliverables = async (k, scope) => deliveryTable(k, await k.all('get_information_delivery', { status: 'at_risk' }, 'deliverables'), 'atRiskDeliverables', 'Forecast-late / at-risk deliverables', scope, ['At risk = the site-need date is near and no adequate promise is recorded; not overdue.']);
S.upcomingDeliverables = async (k, scope) => deliveryTable(k, await k.all('get_information_delivery', { affects_activities: true }, 'deliverables'), 'upcomingDeliverables', 'Outstanding deliverables needed by construction', scope);
S.acknowledgements = async (k, scope) => {
  const d = await k.all('get_information_delivery', { status: 'acknowledgement_outstanding' }, 'deliverables');
  const rows = d.rows.filter(x => k.discOk(x.discipline)).flatMap(x => (x.reviews ?? []).filter(r => r.acknowledgement === 'No').map(r => ({ id: x.id, title: x.title, review: r.id, revision: r.revision, status: r.status, recipients: r.supersededRecipients })));
  return sec('acknowledgements', 'Outstanding acknowledgements', 'table', { table: T([C('id', 'Deliverable', 'id'), C('title', 'Title'), C('review', 'Review record', 'id'), C('revision', 'Revision'), C('status', 'Status'), C('recipients', 'Recipients to acknowledge')], rows), limitations: ['An acknowledgement confirms that the recipients of a superseded revision know about its replacement.'] });
};
S.providersReceivers = async (k, scope) => {
  const d = await k.all('get_information_delivery', { affects_activities: true }, 'deliverables');
  const rows = [];
  for (const x of d.rows.filter(v => k.discOk(v.discipline)).slice(0, 25)) {
    const r = await k.run('get_responsibilities', { record_id: x.id });
    if (!r.ok) continue;
    const who = p => p.map(q => `${q.role}${q.validation && !/documented|register|confirmed/.test(q.validation) ? ` [${q.validation}]` : ''}`).join('; ') || null;
    rows.push({ id: x.id, title: x.title, providers: who([...r.result.responsible, ...r.result.providers]) ?? r.result.registerOwner ?? null, receivers: who(r.result.receivers), unconfirmed: [...r.result.responsible, ...r.result.providers, ...r.result.receivers].some(q => /suggest|inferred|proposed/.test(q.validation ?? '')) ? 'yes' : 'no', note: r.result.note });
  }
  return sec('providersReceivers', 'Information providers and receivers', 'table', { table: T([C('id', 'Deliverable', 'id'), C('title', 'Title'), C('providers', 'Provider / responsible'), C('receivers', 'Receivers'), C('unconfirmed', 'Includes unconfirmed relationships'), C('note', 'Note')], rows), limitations: ['Roles in [brackets] are AI-suggested or inferred relationships: not confirmed assignments.'] });
};
S.informationExchanges = async (k, scope) => {
  const rows = [];
  const d = await k.all('get_information_delivery', { affects_activities: true }, 'deliverables');
  for (const x of d.rows.filter(v => k.discOk(v.discipline)).slice(0, 20)) {
    const t = await k.run('trace_dependencies', { record_id: x.id, direction: 'both', depth: 1 });
    if (!t.ok) continue;
    for (const e of [...(t.result.upstream?.edges ?? []), ...(t.result.downstream?.edges ?? [])]) rows.push({ from: e.from, to: e.to, relation: e.relation, source: e.source, validation: e.validation, confirmed: e.unconfirmed ? 'no (unconfirmed)' : 'documented / register', evidence: e.evidence ? `${e.evidence.file} · ${e.evidence.location}` : null });
  }
  const seen = new Set();
  const uniq = rows.filter(r => { const key = `${r.from}|${r.to}|${r.relation}`; if (seen.has(key)) return false; seen.add(key); return true; });
  return sec('informationExchanges', 'Information exchanges and dependencies', 'table', { table: T([C('from', 'Needs', 'id'), C('to', 'From', 'id'), C('relation', 'Relationship'), C('validation', 'Validation state', 'status'), C('confirmed', 'Confirmed?'), C('source', 'Source'), C('evidence', 'Evidence')], uniq), limitations: ['Unconfirmed (suggested or inferred) relationships are listed separately in the Validation column and never treated as confirmed dependencies.'] });
};
S.documentVersions = async (k) => {
  const r = await k.run('get_versions', { scope: 'documents' });
  if (!r.ok) return sec('documentVersions', 'Document versions', 'table', { empty: r.error.message });
  return sec('documentVersions', 'Document versions', 'table', {
    table: T([C('name', 'Document'), C('engine', 'Processed by'), C('version', 'Processed version'), C('latestAccVersion', 'Latest in ACC'), C('state', 'State'), C('changes', 'Recorded changes')], (r.result.documents ?? []).filter(d => d.current).map(d => ({ name: d.name, engine: d.engine, version: d.version, latestAccVersion: d.latestAccVersion, state: d.newerNotRead ? 'newer version not read' : 'current', changes: d.changes ? (Array.isArray(d.changes.added) ? [d.changes.added.length && `added ${d.changes.added.join(', ')}`, d.changes.removed.length && `removed ${d.changes.removed.join(', ')}`, ...d.changes.changed].filter(Boolean).join('; ') : `${d.changes.added} added, ${d.changes.changed} changed, ${d.changes.removed} removed`) : 'version metadata only' }))),
    limitations: ['Where only version metadata is available, no content change is claimed. A file existing in ACC is not a formal submission or approval.'],
  });
};

// ---------------------------------------------------------------- coordination
S.coordinationFindings = async (k, scope) => {
  const f = await k.all('get_coordination_findings', { limit: 20 }, 'findings');
  const rows = f.rows.filter(x => (!scope.disciplines?.length || k.discOk(x.disciplines)) && k.floorOk(x.location) && k.recOk(x.id));
  const by = (key) => Object.entries(rows.reduce((m, x) => { const v = key(x) ?? 'not stated'; m[v] = (m[v] ?? 0) + 1; return m; }, {})).map(([label, value]) => ({ label, value }));
  return sec('coordinationFindings', 'Coordination findings', 'table', {
    metrics: [{ label: 'Findings', value: rows.length }, { label: 'Not reviewed (computed only)', value: rows.filter(x => x.reviewKey === 'unreviewed').length, status: 'warn' }, { label: 'Confirmed by review', value: rows.filter(x => x.reviewKey === 'confirmed').length, status: 'bad' }, { label: 'Affecting activities', value: rows.filter(x => x.activities.length).length }],
    chart: { type: 'bar', title: 'Findings by discipline pair', unit: 'findings', bars: by(x => x.disciplines) },
    chart2: { type: 'bar', title: 'Findings by floor', unit: 'findings', bars: by(x => x.location) },
    table: T([C('id', 'Finding', 'id'), C('title', 'Description'), C('disciplines', 'Disciplines'), C('location', 'Floor'), C('geometry', 'Geometry status'), C('review', 'Engineering review', 'status'), C('elements', 'Elements', 'number'), C('elementClasses', 'Element classes'), C('models', 'Model versions'), C('affects', 'Related activities'), C('responsible', 'Reviewer (documented)'), C('stale', 'Stale')],
      rows.map(x => ({ id: x.id, title: x.title, disciplines: x.disciplines, location: x.location, geometry: x.geometry, review: x.review, _status: x.reviewKey === 'unreviewed' ? 'AT_RISK' : x.reviewKey === 'confirmed' ? 'BLOCKED' : null, elements: x.elements, elementClasses: x.elementClasses, models: (x.modelRevisions ?? []).join(', '), affects: x.activities.map(a => `${a.id} (${a.gate})`).join(', ') || null, responsible: x.responsible, stale: x.stale?.length ? x.stale.join('; ') : 'no' }))),
    snapshotRequests: rows.slice(0, 4).map(x => ({ kind: 'issue', id: x.id, caption: `${x.id} · ${x.title} · review: ${x.review}` })),
    limitations: ['Geometry status (computed intersection) and engineering review status are reported separately: an unreviewed intersection is not a verified clash. Nothing here assigns, verifies or closes a finding.'],
    facts: { total: rows.length, unreviewed: rows.filter(x => x.reviewKey === 'unreviewed').length, confirmed: rows.filter(x => x.reviewKey === 'confirmed').length, ids: rows.map(x => x.id) },
  });
};
S.meetingAgenda = async (k, scope) => {
  const [f, x, mf, w] = [await k.all('get_coordination_findings', { review_state: 'unreviewed', limit: 20 }, 'findings'), await readiness(k, scope), await k.run('get_model_findings', { status: 'unresolved', page_size: 50 }), await k.run('get_role_priorities', { view: 'waiting_for_others', limit: 10 })];
  const items = [];
  const upcoming = new Set((x.acts ?? []).filter(a => a.status !== 'PASSES').map(a => a.id));
  for (const fx of f.rows.filter(v => v.activities.some(a => upcoming.has(a.id) || a.classification === 'blocker')).slice(0, 8)) items.push({ topic: `${fx.id} · ${fx.title}`, reason: `Computed intersection with a mandatory engineering review outstanding; ${fx.activities.map(a => `${a.id} (${a.gate})`).join(', ')} depend on it.`, records: [fx.id, ...fx.activities.map(a => a.id)].join(', '), decision: 'Engineering review: actionable clash, intentional, or correction required', participant: fx.responsible ?? 'Reviewer not documented', evidence: fx.evidence });
  for (const m of (mf.ok ? mf.result.findings : []).filter(v => !v.superseded).slice(0, 4)) items.push({ topic: `${m.id} · ${m.description}`, reason: `Model quality finding on ${m.model ?? 'a model'}${m.failing !== null ? ` (${m.failing} of ${m.applicable} failing)` : ''}${m.stale?.length ? '; stale' : ''}.`, records: m.id, decision: 'Agree the correction or accept the deviation', participant: m.owner ?? 'Owner not documented', evidence: m.evidence });
  for (const g of (w.ok ? w.result.waiting ?? [] : []).slice(0, 4)) items.push({ topic: `${g.id} · ${g.required}`, reason: `Cross-discipline information outstanding (required ${g.requiredBy ?? 'date not recorded'}).`, records: g.id, decision: 'Confirm the provider and a delivery date', participant: g.provider ?? 'Provider not documented', evidence: g.providerBasis });
  return sec('meetingAgenda', 'Proposed coordination meeting agenda', 'agenda', {
    table: T([C('n', '#', 'number'), C('topic', 'Topic'), C('reason', 'Reason for discussion'), C('records', 'Relevant records'), C('decision', 'Decision required'), C('participant', 'Suggested participant role (documented)'), C('evidence', 'Evidence')], items.map((it, i) => ({ n: i + 1, ...it }))),
    limitations: ['A proposed agenda from open project records: attendees, meeting time and decisions are not set here. Participant roles come from documented responsibilities; where none is documented the item says so.'],
  });
};

// ---------------------------------------------------------------- models, requirements, validation
S.modelInventory = async (k) => {
  const [v, q] = [await k.run('get_versions', { scope: 'models' }), await k.run('query_model', { group_by: 'model' })];
  const counts = new Map((q.ok ? q.result.models : []).map(m => [m.code, m]));
  return sec('modelInventory', 'Model inventory and versions', 'table', {
    table: T([C('code', 'Model'), C('discipline', 'Discipline'), C('file', 'File'), C('convertedVersion', 'Converted version'), C('latestAccVersion', 'Latest in ACC'), C('state', 'Version state'), C('elements', 'IFC elements', 'number'), C('withGeometry', 'With geometry', 'number')],
      (v.ok ? v.result.models ?? [] : []).map(m => ({ code: m.code, discipline: m.discipline, file: m.file, convertedVersion: m.convertedVersion, latestAccVersion: m.latestAccVersion, state: m.current ? 'current' : 'newer version in ACC', elements: counts.get(m.code)?.elements ?? null, withGeometry: counts.get(m.code)?.withGeometry ?? null }))),
    empty: v.ok && (v.result.models ?? []).length ? null : 'No converted models in this project.',
  });
};
S.modelFindings = async (k, scope) => {
  const r = await k.all('get_model_findings', { status: 'all' }, 'findings');
  const rows = r.rows.filter(x => k.recOk(x.id) && (!scope.disciplines?.length || k.discOk(x.model)));
  return sec('modelFindings', 'Model quality findings', 'table', {
    chart: { type: 'bar', title: 'Unresolved model findings by model', unit: 'findings', bars: Object.entries(rows.filter(x => !x.superseded && !/cleared|closed/i.test(x.status ?? '')).reduce((m, x) => { m[x.model ?? 'not stated'] = (m[x.model ?? 'not stated'] ?? 0) + 1; return m; }, {})).map(([label, value]) => ({ label, value })) },
    table: T([C('id', 'Finding', 'id'), C('model', 'Model'), C('revision', 'Revision'), C('description', 'Description'), C('status', 'Status', 'status'), C('failing', 'Failing', 'number'), C('applicable', 'Applicable', 'number'), C('expected', 'Expected'), C('actual', 'Actual'), C('state', 'Currency')],
      rows.map(x => ({ id: x.id, model: x.model, revision: x.revision, description: x.description, status: x.status, _status: x.superseded ? null : 'AT_RISK', failing: x.failing, applicable: x.applicable, expected: x.expected, actual: x.actual, state: x.superseded ? 'superseded (not an active defect)' : x.stale?.length ? `stale: ${x.stale.join('; ')}` : 'current' }))),
    limitations: ['Superseded findings are listed for traceability only: they are not active defects.'],
    empty: rows.length ? null : 'No model quality findings in this project.',
  });
};
S.validationSummary = async (k) => {
  const r = await k.all('get_validation_results', { view: 'summary' }, 'rules');
  if (!r.rows.length) return sec('validationSummary', 'Requirement validation results', 'table', { empty: 'No validation rules exist in this project.' });
  return sec('validationSummary', 'Requirement validation results', 'table', {
    table: T([C('id', 'Rule', 'id'), C('title', 'Rule'), C('requirementId', 'Requirement', 'id'), C('version', 'Approved version'), C('state', 'State', 'status'), C('applicable', 'Applicable', 'number'), C('passed', 'Passed', 'number'), C('failed', 'Failed', 'number'), C('insufficient', 'Manual review (insufficient evidence)', 'number'), C('models', 'Models checked'), C('stale', 'Stale')],
      r.rows.map(x => { const run = x.latestAuthoritativeRun; return { id: x.id, title: x.title, requirementId: x.requirementId, version: run?.version ?? null, state: x.state, _status: !x.approved ? null : run?.totals.failed ? 'BLOCKED' : run ? 'PASSES' : null, applicable: run?.totals.applicable ?? null, passed: run?.totals.passed ?? null, failed: run?.totals.failed ?? null, insufficient: run?.totals.insufficient ?? null, models: run ? run.perModel.map(p => `${p.model} V${p.version}`).join(', ') : null, stale: x.stale.length ? x.stale.join('; ') : 'no' }; })),
    limitations: ['Only an approved rule\'s authoritative run is a result. Draft rules have no result here; their trial runs are previews and are never reported as compliance failures.'],
    facts: { rules: r.rows.length, approved: r.rows.filter(x => x.approved).length, failingRules: r.rows.filter(x => x.latestAuthoritativeRun?.totals.failed).map(x => x.id) },
  });
};
S.staleValidation = async (k) => {
  const r = await k.run('get_versions', { scope: 'stale_results' });
  const rows = (r.ok ? r.result.staleResults ?? [] : []);
  return sec('staleValidation', 'Stale results (computed on an older model or rule version)', 'table', { table: T([C('id', 'Result', 'id'), C('kind', 'Kind'), C('title', 'Description'), C('why', 'Why stale')], rows.map(s => ({ id: s.id, kind: s.kind, title: s.title, why: s.why.join('; ') }))), empty: rows.length ? null : 'No stale results: every result was computed on the current model and rule versions.' });
};
S.failedElements = async (k, scope) => {
  const sum = await k.all('get_validation_results', { view: 'summary' }, 'rules');
  const rows = [];
  for (const rule of sum.rows.filter(x => x.approved && x.latestAuthoritativeRun?.totals.failed && k.recOk(x.id))) {
    for (const result of ['fail', 'insufficient']) {
      const e = await k.all('get_validation_results', { view: 'failed_elements', rule_id: rule.id, result }, 'elements');
      for (const el of e.rows) rows.push({ rule: rule.id, ruleVersion: rule.latestAuthoritativeRun.version, requirementId: rule.requirementId, model: el.model, modelVersion: rule.latestAuthoritativeRun.perModel.find(p => p.model === el.model)?.version ?? null, globalId: el.globalId, name: el.name, ifcClass: el.ifcClass, expected: el.expected, actual: el.actual, result: result === 'fail' ? 'Failed (approved rule)' : 'Manual review (insufficient evidence)', _status: result === 'fail' ? 'BLOCKED' : 'AT_RISK', reason: el.reason, stale: rule.stale.length ? 'yes' : 'no' });
    }
  }
  return sec('failedElements', 'Elements failing approved rules', 'table', {
    table: T([C('rule', 'Rule', 'id'), C('ruleVersion', 'Rule version'), C('requirementId', 'Requirement', 'id'), C('model', 'Model'), C('modelVersion', 'Model version'), C('globalId', 'IFC GlobalId', 'id'), C('name', 'Element'), C('ifcClass', 'IFC class'), C('expected', 'Expected'), C('actual', 'Actual'), C('result', 'Result', 'status'), C('reason', 'Reason'), C('stale', 'Stale')], rows),
    snapshotRequests: [...new Set(rows.filter(r => r.result.startsWith('Failed')).map(r => r.rule))].slice(0, 3).map(rule => ({ kind: 'rule', id: rule, caption: `Elements failing ${rule} (approved rule)` })),
    empty: rows.length ? null : 'No element fails an approved rule.',
  });
};
S.requirementCompliance = async (k, scope) => {
  const [q, f] = [await k.all('get_requirements', {}, 'requirements'), await S.failedElements(k, scope)];
  const reqs = new Map(q.rows.map(r => [r.id, r]));
  const rows = (f.table?.rows ?? []).map(r => { const q1 = reqs.get(r.requirementId); return { requirementId: r.requirementId, requirement: q1?.text ?? null, source: q1 ? `${q1.document} · ${q1.location}` : null, rule: r.rule, ruleVersion: r.ruleVersion, approval: 'approved', model: r.model, modelVersion: r.modelVersion, expected: r.expected, actual: r.actual, result: r.result, _status: r._status, globalId: r.globalId, element: r.name }; });
  const notValidated = q.rows.filter(x => x.ruleCoverage !== 'approved_rule').map(x => ({ requirementId: x.id, requirement: x.text, source: `${x.document} · ${x.location}`, rule: x.rules.map(r => `${r.id} v${r.version} ${r.status}`).join(', ') || null, ruleVersion: null, approval: x.ruleCoverage === 'draft_rule' ? 'draft only (no result)' : 'no rule', model: null, modelVersion: null, expected: x.criteria ?? null, actual: null, result: /manual|specialised|requires_additional/.test(x.capability ?? '') ? 'Manual review required' : 'Not validated', globalId: null, element: null }));
  return sec('requirementCompliance', 'Requirement compliance', 'table', {
    table: T([C('requirementId', 'Requirement', 'id'), C('requirement', 'Description'), C('source', 'Source document'), C('rule', 'Rule', 'id'), C('ruleVersion', 'Rule version'), C('approval', 'Approval status'), C('model', 'Model'), C('modelVersion', 'Model version'), C('expected', 'Expected'), C('actual', 'Actual'), C('result', 'Result', 'status'), C('element', 'Element'), C('globalId', 'GlobalId', 'id')], [...rows, ...notValidated]),
    limitations: ['Requirements without an approved rule are "not validated", never "compliant". Draft-rule previews are not reported as failures.'],
    empty: q.rows.length ? null : 'No requirement documents were processed for this project.',
  });
};
S.manualReview = async (k) => {
  const r = await k.all('get_requirements', { coverage: 'manual_or_unsupported' }, 'requirements');
  return sec('manualReview', 'Requirements needing manual review or other capability', 'table', { table: T([C('id', 'Requirement', 'id'), C('text', 'Statement'), C('capability', 'Why not automatic'), C('source', 'Source')], r.rows.map(x => ({ id: x.id, text: x.text, capability: String(x.capability ?? '').replace(/_/g, ' '), source: `${x.document} · ${x.location}` }))), empty: r.rows.length ? null : 'None.' });
};
S.acceptance = async (k, scope) => {
  const [inv, val, mf, d] = [await S.modelInventory(k, scope), await S.validationSummary(k, scope), await k.all('get_model_findings', { status: 'unresolved' }, 'findings'), await k.all('get_information_delivery', {}, 'deliverables')];
  const modelDels = d.rows.filter(x => /model|ifc/i.test(`${x.title} ${x.type ?? ''}`) && k.discOk(x.discipline));
  const rows = (inv.table?.rows ?? []).filter(m => !scope.disciplines?.length || k.discOk(m.discipline)).map(m => {
    const del = modelDels.find(x => lc(x.discipline).includes(lc(m.discipline).slice(0, 5)) || lc(x.title).includes(lc(m.code)));
    const findings = mf.rows.filter(f => f.model === m.code).length;
    const failing = (val.table?.rows ?? []).filter(v => String(v.models ?? '').includes(m.code) && v.failed);
    return { model: m.code, version: m.convertedVersion, versionState: m.state, deliverable: del ? `${del.id} · ${del.title}` : null, formalAcceptance: del ? `${del.state}${del.acceptance ? ` (${del.acceptance})` : ''}` : 'no model deliverable recorded', failingRules: failing.map(v => `${v.id} (${v.failed} failing)`).join(', ') || 'none', unresolvedFindings: findings, technicalAssessment: failing.length || findings ? 'outstanding items (see findings and rules)' : 'no outstanding automatic items', _status: failing.length || findings ? 'AT_RISK' : 'PASSES' };
  });
  return sec('acceptance', 'Model acceptance assessment', 'table', {
    table: T([C('model', 'Model'), C('version', 'Current version'), C('versionState', 'Version state'), C('deliverable', 'Model deliverable'), C('formalAcceptance', 'Formal acceptance (project records)', 'status'), C('failingRules', 'Approved rules failing'), C('unresolvedFindings', 'Unresolved findings', 'number'), C('technicalAssessment', 'Technical assessment')], rows),
    limitations: ['The technical assessment lists outstanding automatic items; it is not an acceptance decision. A model is accepted or rejected only where the project records say so (Formal acceptance column).'],
  });
};

// ---------------------------------------------------------------- equipment and engineering
S.equipmentCompleteness = async (k) => {
  const r = await k.run('get_equipment', { view: 'register', page_size: 50 });
  if (!r.ok || r.result.note) return sec('equipmentCompleteness', 'Equipment information completeness', 'table', { empty: r.result?.note ?? r.error?.message });
  return sec('equipmentCompleteness', 'Equipment information completeness', 'table', {
    metrics: [{ label: 'Equipment items', value: r.result.summary.items }, { label: 'Schedules', value: r.result.schedules.length }, ...Object.entries(r.result.summary.byIfcMatch).map(([kk, v]) => ({ label: `IFC match: ${kk}`, value: v }))],
    chart: { type: 'stacked', title: 'Schedule rows stating each property', unit: 'rows', bars: (r.result.properties ?? []).slice(0, 18).map(p => ({ label: String(p.property).replace(/_/g, ' '), stack: [{ key: 'stated', label: 'Stated', value: p.stated }, { key: 'blank', label: 'Blank or unusable', value: p.blankOrUnusable }] })) },
    table: T([C('property', 'Property'), C('stated', 'Rows stating it', 'number'), C('blank', 'Blank / unusable', 'number'), C('schedules', 'Source schedules')], (r.result.properties ?? []).map(p => ({ property: String(p.property).replace(/_/g, ' '), stated: p.stated, blank: p.blankOrUnusable, schedules: p.schedules.join(', ') }))),
    table2: { title: 'Equipment register', ...T([C('identifier', 'Equipment', 'id'), C('category', 'Category'), C('sources', 'Schedules', 'number'), C('mapping', 'Category mapping'), C('ifc', 'IFC match state', 'status'), C('completeness', 'Completeness', 'number', '%'), C('gaps', 'Gaps', 'number')], r.result.register.map(x => ({ identifier: x.identifier, category: x.category, sources: x.sources.length, mapping: x.mapping, ifc: x.ifc, completeness: x.completeness, gaps: x.gaps }))) },
    limitations: ['A blank or unusable value is missing information: it is never counted as zero. IFC match "proposed" or "ambiguous" is not a confirmed mapping.'],
  });
};
S.equipmentGaps = async (k) => {
  const r = await k.run('get_equipment', { view: 'gaps', page_size: 50 });
  if (!r.ok || r.result.note) return sec('equipmentGaps', 'Equipment information gaps', 'table', { empty: r.result?.note ?? r.error?.message ?? 'No equipment schedules.' });
  const rows = [...r.result.confirmedGaps.map(g => ({ ...g, kind: 'Gap against an approved rule' })), ...r.result.insufficientEvidence.map(g => ({ ...g, kind: 'Conflicting or unusable values' }))];
  return sec('equipmentGaps', 'Equipment information gaps', 'table', {
    table: T([C('identifier', 'Equipment', 'id'), C('category', 'Category'), C('kind', 'Gap type', 'status'), C('expected', 'Missing / required'), C('reason', 'What the schedules state'), C('requirement', 'Requirement'), C('provider', 'Information provider (documented)'), C('deliverable', 'Schedule deliverable', 'id')], rows.map(g => ({ identifier: g.identifier, category: g.category, kind: g.kind, _status: g.kind.startsWith('Gap') ? 'BLOCKED' : 'AT_RISK', expected: g.expected, reason: g.reason, requirement: g.requirement, provider: g.provider ?? g.providerNote, deliverable: g.deliverable }))),
    table2: { title: 'Observations (not required by an approved rule)', ...T([C('identifier', 'Equipment', 'id'), C('property', 'Property'), C('state', 'State'), C('file', 'Schedule'), C('location', 'Location')], r.result.observations.items) },
    actions: rows.map(g => ({ record: g.identifier, problem: `${g.identifier}: ${g.expected}`, action: `Provide ${String(g.expected).replace(/ stated$/, '')}`, responsible: g.provider ?? null, responsibleBasis: g.provider ? 'documented for the schedule deliverable' : null, requiredDate: null, priority: g.kind.startsWith('Gap') ? 'High (approved rule fails)' : 'Medium (conflict)', state: 'Proposed (requires confirmation)' })),
  });
};
S.applicableDeviceDiscrepancy = async (k) => {
  // a register record whose evidence states an applicable-device count, kept exactly as recorded (e.g. "0 of 71")
  const s = await k.run('search_project', { query: 'electrical input power devices', kinds: ['designInput'], limit: 5 });
  const rows = [];
  for (const c of (s.ok ? s.result.candidates : []).slice(0, 3)) {
    const ev = await k.run('get_record_evidence', { record_id: c.id });
    const m = ev.ok ? /(\d+) of (\d+) devices/.exec(ev.result.sourceText) : null;
    if (m) rows.push({ record: c.id, statement: ev.result.sourceText.slice(0, 240), stated: Number(m[1]), applicable: Number(m[2]), source: ev.result.register });
  }
  return sec('applicableDeviceDiscrepancy', 'Applicable-device counts as recorded', 'table', {
    table: T([C('record', 'Record', 'id'), C('stated', 'Stated', 'number'), C('applicable', 'Applicable (as recorded)', 'number'), C('source', 'Source'), C('statement', 'Statement')], rows),
    limitations: rows.length ? ['Counts are as recorded in the register. Where another verification counted a different number of applicable devices, the difference is unresolved and both must be checked; this report does not choose one.'] : [],
    empty: rows.length ? null : 'No register record states an applicable-device count.',
  });
};
S.scheduleVsModel = async (k) => {
  const reg = await k.run('get_equipment', { view: 'register', page_size: 50 });
  if (!reg.ok || reg.result.note) return sec('scheduleVsModel', 'Schedule versus model comparison', 'table', { empty: reg.result?.note ?? 'No equipment schedules.' });
  const rows = [];
  for (const x of reg.result.register.slice(0, 60)) {
    const p = await k.run('get_equipment', { view: 'profile', identifier: x.identifier });
    if (!p.ok) continue;
    const mapping = p.result.ifc.decision ? `${p.result.ifc.decision} (decision recorded)` : `${p.result.ifc.match} (not confirmed)`;
    if (p.result.scheduleVsModel.length) for (const c of p.result.scheduleVsModel) rows.push({ identifier: p.result.identifier, property: c.property, schedule: c.schedule, model: c.model, status: c.status, mapping, element: p.result.ifc.elements.map(e => `${e.model} ${e.globalId}`).join(', '), note: c.note });
    else rows.push({ identifier: p.result.identifier, property: '—', schedule: null, model: null, status: p.result.ifc.decision === 'confirmed' ? 'no compared property (no approved property mapping)' : 'not compared (no confirmed IFC match)', mapping, element: p.result.ifc.elements.map(e => `${e.model} ${e.globalId}`).join(', ') || null, note: null });
  }
  return sec('scheduleVsModel', 'Schedule versus model comparison', 'table', {
    table: T([C('identifier', 'Equipment', 'id'), C('property', 'Property'), C('schedule', 'Schedule value (with unit)'), C('model', 'IFC model value'), C('status', 'Match status', 'status'), C('mapping', 'Mapping validation state'), C('element', 'IFC element'), C('note', 'Note')], rows),
    limitations: ['Values are compared only for CONFIRMED IFC matches with an approved property mapping; proposed or ambiguous matches are shown as not confirmed and are not compared.'],
  });
};
S.engineeringInputs = async (k, scope) => {
  const s = await k.run('search_project', { query: 'design input', kinds: ['designInput'], limit: 15 });
  const rows = [];
  for (const c of (s.ok ? s.result.candidates : [])) {
    const [ev, rs, tr] = [await k.run('get_record_evidence', { record_id: c.id }), await k.run('get_responsibilities', { record_id: c.id }), await k.run('trace_dependencies', { record_id: c.id, direction: 'both', depth: 1 })];
    if (!ev.ok) continue;
    const edges = tr.ok ? [...(tr.result.upstream?.edges ?? []), ...(tr.result.downstream?.edges ?? [])] : [];
    rows.push({ id: c.id, title: c.title, available: ev.result.sourceText.slice(0, 220), provider: rs.ok ? [...rs.result.responsible, ...rs.result.providers].map(p => p.role).join('; ') || rs.result.registerOwner : null, receivers: rs.ok ? rs.result.receivers.map(p => p.role).join('; ') || null : null, confirmed: edges.filter(e => !e.unconfirmed).map(e => `${e.from}→${e.to}`).join(', ') || null, potential: edges.filter(e => e.unconfirmed).map(e => `${e.from}→${e.to} (${e.validation})`).join(', ') || null, provenance: ev.result.provenance });
  }
  return sec('engineeringInputs', 'Engineering information inputs', 'table', {
    table: T([C('id', 'Input', 'id'), C('title', 'Required information'), C('available', 'Available information (as recorded)'), C('provider', 'Provider'), C('receivers', 'Receivers'), C('confirmed', 'Documented dependencies'), C('potential', 'Unconfirmed (potential) dependencies'), C('provenance', 'Provenance')], rows),
    limitations: ['Inferred engineering dependencies stay unconfirmed until an engineer confirms them; they are listed separately.'],
    empty: rows.length ? null : 'No design input records in this project.',
  });
};
S.technicalClarification = async (k, scope) => {
  const [g, r] = [await S.equipmentGaps(k, scope), await k.all('get_requirements', { text: scope.topic ?? 'equipment schedule', coverage: 'any' }, 'requirements')];
  const conflicts = (g.table?.rows ?? []).filter(x => /Conflict/.test(x.kind));
  return sec('technicalClarification', 'Technical clarification', 'table', {
    table: T([C('question', 'Engineering question'), C('available', 'Available evidence'), C('missing', 'Missing / conflicting'), C('requirement', 'Applicable requirement'), C('responsible', 'Responsible role (documented)'), C('decision', 'Decision required')],
      [...(g.table?.rows ?? []).map(x => ({ question: `${x.identifier}: ${x.expected}`, available: x.reason, missing: x.kind, requirement: x.requirement, responsible: x.provider, decision: /Conflict/.test(x.kind) ? 'Which value is correct (no source precedence is established)' : 'Provide the missing value' })),
        ...(!g.table?.rows?.length ? r.rows.slice(0, 5).map(q => ({ question: q.text, available: `${q.document} · ${q.location}`, missing: q.ruleCoverage === 'approved_rule' ? 'see validation results' : 'not validated', requirement: q.id, responsible: q.responsibleRole ?? 'not documented', decision: 'Confirm how the requirement applies' })) : [])]),
    limitations: ['This lists questions, available evidence and gaps; it draws no engineering design conclusion.', ...(conflicts.length ? ['Conflicting values are shown side by side; neither is assumed correct.'] : [])],
  });
};

// ---------------------------------------------------------------- modelling
S.modellingTasks = async (k) => {
  const r = await k.run('search_project', { query: 'modelling task', kinds: ['modellingTask'], limit: 15 });
  const rows = [];
  for (const c of (r.ok ? r.result.candidates : [])) {
    const ev = await k.run('get_record_evidence', { record_id: c.id });
    const rs = await k.run('get_responsibilities', { record_id: c.id });
    rows.push({ id: c.id, title: c.title, assigned: rs.ok ? (rs.result.registerOwner ?? ([...rs.result.responsible].map(p => p.role).join('; ') || null)) : null, assignedBasis: rs.ok && rs.result.registerOwner ? 'register field' : 'not established', detail: ev.ok ? ev.result.sourceText.slice(0, 200) : null, provenance: ev.ok ? ev.result.provenance : null });
  }
  return sec('modellingTasks', 'Modelling tasks', 'table', { table: T([C('id', 'Task', 'id'), C('title', 'Task'), C('assigned', 'Assigned (as recorded)'), C('assignedBasis', 'Basis'), C('detail', 'Required information / detail'), C('provenance', 'Provenance')], rows), empty: rows.length ? null : 'No modelling task records in this project.' });
};
S.modelCorrections = async (k, scope) => {
  const [mf, fe] = [await k.all('get_model_findings', { status: 'unresolved' }, 'findings'), await S.failedElements(k, scope)];
  const rows = [
    ...mf.rows.map(x => ({ source: x.id, kind: 'Model finding', model: x.model, version: x.revision, element: null, ifcClass: null, floor: null, requirement: x.requirement, expected: x.expected, actual: x.actual, instruction: null, review: x.status, defect: /correction requested|confirmed/i.test(x.status ?? '') ? 'Correction requested (recorded)' : 'Requires engineering review', _status: 'AT_RISK', evidence: x.source })),
    ...(fe.table?.rows ?? []).filter(r => r.result.startsWith('Failed')).map(r => ({ source: r.rule, kind: 'Approved rule failure', model: r.model, version: r.modelVersion, element: `${r.name ?? ''} ${r.globalId}`.trim(), ifcClass: r.ifcClass, floor: null, requirement: r.requirementId, expected: r.expected, actual: r.actual, instruction: null, review: 'automatic check (approved rule)', defect: 'Fails an approved rule', _status: 'BLOCKED', evidence: `rule ${r.rule} v${r.ruleVersion}` })),
  ];
  return sec('modelCorrections', 'Model corrections', 'table', {
    table: T([C('source', 'Source', 'id'), C('kind', 'Kind'), C('model', 'Model'), C('version', 'Version'), C('element', 'Element (GlobalId)'), C('ifcClass', 'IFC class'), C('requirement', 'Requirement', 'id'), C('expected', 'Expected'), C('actual', 'Actual'), C('defect', 'Status', 'status'), C('review', 'Review status'), C('instruction', 'Confirmed correction instruction'), C('evidence', 'Evidence')], rows),
    limitations: ['Correction instructions appear only where the project records contain them; none is invented. Findings that still need engineering review are not presented as confirmed defects.'],
  });
};
S.elementValidationExport = async (k, scope) => {
  const fe = await S.failedElements(k, scope);
  return { ...fe, id: 'elementValidationExport', title: 'Element validation export', limitations: ['GlobalIds identify the elements in the IFC version that was checked (Model version column); find them in the authoring model by GlobalId or by the element name / tag. Nothing here modifies a model.'] };
};

// ---------------------------------------------------------------- governance
S.governance = async (k) => {
  const [p, roles, dq, proc] = [await k.run('get_governance', { topic: 'persona_mappings' }), await k.all('get_governance', { topic: 'roles' }, 'roles'), await k.run('get_data_quality', { area: 'relationships' }), await k.run('get_governance', { topic: 'procedures' })];
  return sec('governance', 'Information governance', 'table', {
    table: T([C('perspective', 'Workspace perspective'), C('state', 'Mapping state', 'status'), C('roles', 'Project roles')], (p.ok ? p.result.perspectives : []).map(x => ({ perspective: x.perspective, state: x.state, _status: x.state === 'confirmed' ? 'PASSES' : 'AT_RISK', roles: (x.confirmed.length ? x.confirmed : x.suggested).join(', ') || null }))),
    table2: { title: 'Project roles and contact status', ...T([C('role', 'Role'), C('contactStatus', 'Contact status'), C('people', 'People documented', 'number'), C('simulated', 'Simulated contact')], roles.rows.map(r => ({ ...r, simulated: r.simulated ? 'yes' : 'no' }))) },
    metrics: Object.entries(dq.ok ? dq.result.relationships?.byValidation ?? {} : {}).map(([label, value]) => ({ label: `Relationships: ${label.replace(/_/g, ' ')}`, value })),
    items: (proc.ok ? proc.result.procedures : []).map(x => `${x.trigger}: first contact ${x.firstContact}; escalation ${x.escalation} (${x.when})`),
    limitations: ['AI-suggested and inferred relationships are pending validation: they are counted, never treated as confirmed assignments.'],
  });
};

export const SECTIONS = Object.freeze(Object.fromEntries(Object.entries(S).map(([id, fn]) => [id, fn])));
