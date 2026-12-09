/**
 * Ask the Twin, Phase 5.3: visual decoration of tool results, and the two conversational visual tools.
 *
 * decorate(name, input, out, ctx) adds to a tool's output, from that output only:
 *   components  validated visual components (visuals.mjs), the first marked `primary`
 *   sets        result sets (elements or records) kept in the conversation for "these" / "only those" / "the first one"
 *   actions     visual actions: show / isolate / focus elements with semantic layers, inspect an element
 * The tools' results for the model are unchanged; components and sets never pass through the model.
 *
 * refine_result_set filters, sorts or limits an earlier result set deterministically (storey by name, level number or
 * equal IFC elevation; model; IFC class; a property present / missing / stated as zero / equal; geometry; a record
 * field; first N). model_view turns an earlier set into a viewer command (show, isolate, surrounding, focus the Nth,
 * restore, clear). Both are read-only.
 */
import { COLORS, LIMITS, READINESS, barChart, byCodeOf, disciplineColor, getResultSet, inspectAction, isVisualCommand, latestSet, metricGroup, modelAction, newResultSet, table, viewerCommand } from './visuals.mjs';
import { identifierKey } from '../equipment/records.mjs';

// ---------------------------------------------------------------- property terms (generic engineering vocabulary)
/**
 * Ordinary words → property names as authored in IFC files, in the languages the converted models use (IFC standard
 * English names, Finnish FI_ property sets, German). Generic terminology, not project data: the tool still reports
 * which property it matched, and lists candidates when nothing matches.
 */
const TERMS = [
  [/nominal current|rated current|current rating/i, ['NominalCurrent', 'RatedCurrent', 'Nimellisvirta', 'Bemessungsstrom', 'Nennstrom']],
  [/voltage/i, ['Voltage', 'NominalVoltage', 'RatedVoltage', 'Jännite', 'Nimellisjännite', 'Spannung']],
  [/phases?/i, ['NumberOfPhases', 'Phases', 'Vaiheiden lukumäärä']],
  [/power|load|kw\b/i, ['NominalPower', 'RatedPower', 'ElectricalInputPower', 'Teho', 'Nimellisteho', 'Leistung']],
  [/airflow|air flow/i, ['AirFlowRate', 'NominalAirFlowRate', 'Ilmavirta', 'Luftvolumenstrom']],
  [/fire rating|fire resistance/i, ['FireRating', 'Palonkestävyys', 'Feuerwiderstand']],
  [/classification|class code/i, ['Classification', 'ClassificationCode', 'Luokitus']],
  [/manufacturer|make\b/i, ['Manufacturer', 'Valmistaja', 'Tuotetyypin valmistaja', 'Hersteller']],
  [/product code|product type/i, ['ProductCode', 'Productcode', 'Tuotekoodi', 'Tuotetyypin nimi']],
  [/system name|system/i, ['SystemName', 'Järjestelmien nimet', 'Järjestelmän nimi']],
  [/tag|equipment id|identifier/i, ['Tag', 'Laitetunnus', 'Laitetunnus, yksilöllinen']],
];
const lc = v => String(v ?? '').toLowerCase();
const plain = v => lc(v).replace(/[^a-z0-9äöå]+/g, '');
/** Property keys ("Pset.Name") of `elements` that a phrase or a property name refers to. */
export function resolveProperty(phrase, elements) {
  const keys = new Map();
  for (const e of elements) for (const [ps, vals] of Object.entries(e?.properties ?? {})) for (const k of Object.keys(vals ?? {})) keys.set(`${ps}.${k}`, { pset: ps, name: k });
  const want = plain(phrase);
  const direct = [...keys.values()].filter(k => plain(k.name) === want || plain(`${k.pset}.${k.name}`) === want);
  if (direct.length) return { matches: direct, basis: 'property name as in the model' };
  const term = TERMS.find(([re]) => re.test(phrase));
  if (term) {
    const names = term[1].map(plain);
    const hit = [...keys.values()].filter(k => names.includes(plain(k.name)));
    if (hit.length) return { matches: hit, basis: `"${phrase}" read as ${hit.map(h => `${h.pset}.${h.name}`).join(', ')} (engineering vocabulary)` };
  }
  const partial = [...keys.values()].filter(k => want.length > 3 && plain(k.name).includes(want));
  if (partial.length) return { matches: partial.slice(0, 3), basis: `property names containing "${phrase}"` };
  return { matches: [], basis: `no property for "${phrase}" in these elements`, candidates: [...keys.keys()].slice(0, 25) };
}

export function createVisualTools(f, h) {
  const { str, ToolError } = h;
  const safe = (fn, d) => { try { return fn(); } catch { return d; } };
  const idx = ctx => safe(() => f.indexes(ctx.project), {});
  const versionsOf = (ctx, codes) => Object.fromEntries([...new Set(codes)].map(c => [c, idx(ctx)[c]?.versionId ?? null]));
  const elCache = new WeakMap();
  /** Element metadata by GlobalId for a model (the model store's own cache; a Map per loaded array). */
  const elementsOf = (ctx, code) => {
    const meta = safe(() => f.models.list(ctx.project).find(m => m.code === code), null);
    const arr = meta ? safe(() => f.models.elements(ctx.project, meta.key), null) : null;
    if (!arr) return new Map();
    if (!elCache.has(arr)) elCache.set(arr, new Map(arr.map(e => [e.globalId, e])));
    return elCache.get(arr);
  };
  const hasGeo = (ctx, code, gid) => Boolean(idx(ctx)[code]?.elementClass?.[gid]);
  const storeyName = (ctx, code, gid) => { const m = idx(ctx)[code]; const s = m?.elementStorey?.[gid]; return s ? m.storeys?.find(x => x.globalId === s)?.name ?? null : null; };
  /** A readable label: the element name, else its authored identifier property, else its IFC tag. */
  const labelOf = (e, it) => {
    const n = it?.n ?? e?.name; if (n && n !== '-' && n !== '') return n;
    // an authored identifier property, skipping template placeholders such as "\"Laitetunnus, yksilöllinen\""
    for (const id of e ? resolveProperty('identifier', [e]).matches : []) { const v = e.properties?.[id.pset]?.[id.name]; if (v !== undefined && v !== null && String(v).trim() && !/^"/.test(String(v))) return String(v); }
    return e?.tag ? `tag ${e.tag}` : it?.g ?? null;
  };
  const nameRows = (ctx, items, n = 50) => items.slice(0, n).map(it => { const e = elementsOf(ctx, it.m).get(it.g); return { ...it, n: labelOf(e, it), tag: e?.tag ?? null }; });
  const explicit = ctx => isVisualCommand(ctx.question);
  const recordSet = (ctx, label, rows, source) => newResultSet(ctx, { kind: 'records', label, items: rows, source });
  const elementSet = (ctx, label, items, source, scope) => newResultSet(ctx, { kind: 'elements', label, items, source, versions: versionsOf(ctx, items.map(i => i.m)), scope });
  const layerFor = set => set.scope?.layer ?? { key: 'match', label: set.label, color: COLORS.match };
  /** Layers of an element set: one per model when the set is a two-discipline view, else the set's semantic layer. */
  function layersOf(ctx, set, items, { geometryOnly = true } = {}) {
    if (set.scope?.byModel) {
      const codes = [...new Set(items.map(i => i.m))];
      return codes.map((c, i) => ({ key: `model:${c}`, label: `${c} (${idx(ctx)[c]?.discipline ?? c}) · ${set.scope.byModelLabel ?? set.label}`, color: disciplineColor(idx(ctx)[c]?.discipline ?? c, i), byCode: byCodeOf(items.filter(x => x.m === c), { geometryOnly }) }));
    }
    const l = layerFor(set);
    return [{ ...l, byCode: byCodeOf(items, { geometryOnly }) }];
  }
  function showAction(ctx, set, items, { label, auto = explicit(ctx), isolate = false, focus = 'fit', section = null, box = null, note = null } = {}) {
    const withGeo = items.filter(i => i.geo);
    const a = modelAction(ctx, { label: label ?? `Show ${withGeo.length.toLocaleString()} element${withGeo.length === 1 ? '' : 's'} on the model`, layers: layersOf(ctx, set, items), versions: set.versions ?? {}, resultSet: set.id, isolate, focus, section, box, total: set.total, auto,
      note: note ?? (items.length - withGeo.length ? `${items.length - withGeo.length} of ${items.length} have IFC metadata but no renderable geometry and cannot be shown` : null) });
    return a;
  }
  const selectionComponent = (set, items, extra = {}) => ({ type: 'model_selection', title: extra.title ?? 'Model selection', total: set.total, listed: items.length, withGeometry: items.filter(i => i.geo).length, withoutGeometry: items.filter(i => !i.geo).length,
    resultSet: set.id, models: Object.entries(set.versions ?? {}).map(([code, v]) => ({ code, versionId: v })), legend: extra.legend ?? null, note: extra.note ?? null, notResolved: extra.notResolved ?? null, basis: extra.basis ?? null });
  const elementTable = (ctx, set, items, title, extraCols = []) => {
    const rows = nameRows(ctx, items);
    return table(title, [{ key: 'name', label: 'Element' }, { key: 'class', label: 'IFC class' }, { key: 'model', label: 'Model' }, { key: 'storey', label: 'Storey' }, ...extraCols.map(c => ({ key: c.key, label: c.label })), { key: 'geo', label: 'Geometry' }],
      rows.map(r => ({ name: r.n && r.n !== '-' ? r.n : r.tag ? `Tag ${r.tag}` : r.g, class: r.c ?? '', model: r.m, storey: r.s ?? '—', geo: r.geo ? 'yes' : 'no (metadata only)', ...Object.fromEntries(extraCols.map(c => [c.key, c.value(r)])),
        _el: { model: r.m, globalId: r.g, geo: r.geo } })), { total: set.total, rowAction: 'focus_element', note: set.total > rows.length ? `The first ${rows.length} of ${set.total.toLocaleString()} are listed; all are in result set ${set.id}.` : null });
  };

  // ---------------------------------------------------------------- per-tool decoration
  const D = {
    get_readiness(input, out, ctx) {
      const r = out.result, s = r.summary;
      const ids = out.statusIds ?? {};
      const comps = [{ type: 'readiness_distribution', title: `Construction readiness · ${r.assessment.horizon}`, total: s.activities, scope: `assessment as of ${r.assessment.date}; ${s.activities} activities with a planned start in the horizon`,
        segments: READINESS.map(([k, label, color]) => ({ status: k, label, color, count: s[k] ?? 0, ids: (ids[k] ?? []).slice(0, 200) })), note: 'Counts of the readiness engine for this horizon: not a construction-completion percentage.', primary: !r.groups && r.filter.status === 'ALL' && !r.filter.storey && !r.filter.discipline }];
      if (r.groups?.length) comps.push(barChart(`Readiness by ${r.groupBy} · ${r.assessment.horizon}`, r.groups.map(g => ({ label: g.key, stack: READINESS.map(([k]) => ({ key: k, value: g[k] ?? 0 })).filter(x => x.value), ids: out.groupIds?.[g.key] ?? {} })),
        { unit: 'activities', stacked: true, scope: `${r.total} activities, assessment as of ${r.assessment.date}`, legend: READINESS.map(([k, label, color]) => ({ key: k, label, color })) }));
      if (r.groups?.length) comps.at(-1).primary = true;
      const set = recordSet(ctx, `activities (${r.filter.status.toLowerCase().replace(/_/g, ' ')})`, r.activities.map(x => ({ id: x.id, kind: 'activity', title: x.name, f: { status: x.status, plannedStart: x.plannedStart, discipline: x.discipline, storey: x.storey, package: x.package, owner: x.owner, mainBlocker: x.mainBlocker } })), { tool: 'get_readiness', input });
      // the column the question is about: forecast-late prerequisites, or the matching prerequisite kind
      const extra = r.filter.forecastLate ? [{ key: 'late', label: 'Forecast after need' }] : r.filter.prerequisiteKind ? [{ key: 'kind', label: `${r.filter.prerequisiteKind} prerequisites` }] : [];
      comps.push(table(`${r.total} activit${r.total === 1 ? 'y' : 'ies'}${r.filter.status !== 'ALL' ? ` · ${r.filter.status.toLowerCase().replace(/_/g, ' ')}` : ''}`, [{ key: 'activity', label: 'Activity' }, { key: 'start', label: 'Planned start' }, { key: 'status', label: 'Readiness' }, ...extra, { key: 'blocker', label: 'Main blocker' }, { key: 'owner', label: 'Responsible' }].slice(0, 8),
        r.activities.map(x => ({ activity: `${x.id} · ${x.name}`, start: x.plannedStart, status: (READINESS.find(([k]) => k === x.status) ?? [, x.status])[1], blocker: x.mainBlocker ?? '—', owner: x.owner ?? '—',
          late: (x.forecastLate ?? []).map(p => `${p.id} forecast ${p.forecast} (needed ${p.requiredBy})`).join('; ') || '—', kind: (x.matchingPrerequisites ?? []).map(p => `${p.id} (${p.classification})`).join(', ') || '—', _record: { kind: 'activity', id: x.id }, _status: x.status })),
        { total: r.total, rowAction: 'open_record', primary: true, note: r.total > r.shown ? `${r.shown} of ${r.total} shown.` : null }));
      comps.at(-1).resultSet = set?.id ?? null;
      return { components: comps };
    },
    investigate_activity(input, out, ctx) {
      const r = out.result;
      const comps = [table(`Outstanding prerequisites of ${r.activity.id}`, [{ key: 'item', label: 'Prerequisite' }, { key: 'gate', label: 'Gate' }, { key: 'state', label: 'Classification' }, { key: 'required', label: 'Required by' }, { key: 'recovery', label: 'Recovery / forecast' }, { key: 'owner', label: 'Owner' }],
        r.prerequisites.filter(p => ['blocker', 'risk', 'unknown'].includes(p.classification)).map(p => ({ item: `${p.id} · ${p.title}`, gate: p.gate ?? '—', state: `${p.classification === 'blocker' ? 'Blocking' : p.classification === 'risk' ? 'At risk' : 'Unknown'}${p.coordinationReview ? ` · review: ${p.coordinationReview}${p.classification === 'blocker' ? ' (mandatory review outstanding, not a confirmed clash)' : ''}` : ''}`, required: p.requiredBy ?? '—', recovery: p.recovery ?? 'none committed', owner: p.owner ?? '—',
          review: p.coordinationReview ?? null, _record: { kind: p.kind, id: p.id }, _status: p.classification })), { rowAction: 'open_record', primary: true })];
      recordSet(ctx, `prerequisites of ${r.activity.id}`, r.prerequisites.map(p => ({ id: p.id, kind: p.kind, title: p.title, f: { classification: p.classification, gate: p.gate, kindLabel: p.kind, requiredBy: p.requiredBy, coordinationReview: p.coordinationReview, owner: p.owner } })), { tool: 'investigate_activity', input });
      const maps = safe(() => f.store(ctx.project).mappings('model').filter(m => m.activityId === r.activity.id), []);
      const actions = [];
      if (maps.length) {
        const items = maps.flatMap(m => (m.globalIds ?? []).map(g => ({ m: m.code, g, n: null, c: null, s: m.storey?.name ?? null, geo: hasGeo(ctx, m.code, g) })));
        const set = elementSet(ctx, `confirmed elements of ${r.activity.id}`, items, { tool: 'investigate_activity', input }, { layer: { key: 'match', label: `${r.activity.id} confirmed mapping`, color: COLORS.match } });
        if (set) { actions.push(showAction(ctx, set, items, { label: `Show ${r.activity.id}'s mapped elements`, auto: false })); comps.push(selectionComponent(set, items, { title: `${r.activity.id} · confirmed model mapping` })); }
      } else comps.push({ type: 'model_selection', title: `${r.activity.id} · model context`, total: 0, listed: 0, withGeometry: 0, withoutGeometry: 0, resultSet: '', models: [], note: `${r.activity.id} has no confirmed link to model elements, so nothing can be highlighted for it. Its storey (${r.activity.storey ?? 'not stated'}) can be shown as context.` });
      return { components: comps, actions };
    },
    get_coordination_findings(input, out, ctx) {
      const r = out.result;
      const comps = [table(`${r.total} coordination finding${r.total === 1 ? '' : 's'}`, [{ key: 'finding', label: 'Finding' }, { key: 'location', label: 'Location' }, { key: 'geometry', label: 'Geometry' }, { key: 'review', label: 'Engineering review' }, { key: 'affects', label: 'Affects' }],
        r.findings.map(x => ({ finding: `${x.id} · ${x.title}`, location: x.location ?? '—', geometry: x.geometry, review: x.review, affects: x.activities.map(a => `${a.id} (${a.gate})`).join(', ') || '—', _record: { kind: 'issue', id: x.id }, _status: x.reviewKey })), { rowAction: 'open_record', primary: r.findings.length > 1 })];
      recordSet(ctx, 'coordination findings', r.findings.map(x => ({ id: x.id, kind: 'issue', title: x.title, f: { location: x.location, review: x.reviewKey, disciplines: x.disciplines, activities: x.activities.map(a => a.id).join(' ') } })), { tool: 'get_coordination_findings', input });
      const actions = [];
      // the elements of the first (or only) findings, one colour per discipline; review state in the legend, never "clash" by colour
      for (const x of r.findings.slice(0, r.findings.length === 1 ? 1 : 3)) {
        const hl = safe(() => f.highlightFor(ctx.project, 'issue', x.id), null);
        if (!hl?.available) continue;
        const items = Object.entries(hl.models).flatMap(([code, ids]) => ids.map(g => ({ m: code, g, n: null, c: idx(ctx)[code]?.elementClass?.[g] ?? null, s: storeyName(ctx, code, g), geo: hasGeo(ctx, code, g) })));
        const set = elementSet(ctx, `elements of ${x.id}`, items, { tool: 'get_coordination_findings', input: { finding_ids: [x.id] } }, { byModel: true, byModelLabel: `${x.id}: computed intersection · ${x.review}`, finding: x.id, box: hl.box ?? null });
        if (!set) continue;
        const a = showAction(ctx, set, items, { label: `Show ${x.id} on the model (${items.length} element${items.length === 1 ? '' : 's'})`, auto: explicit(ctx) && r.findings.length === 1, box: hl.box ?? null, section: hl.box ? hl.box.max[2] + 0.4 : null, focus: 'box',
          note: `${x.geometry}; engineering review: ${x.review}. Colours show the discipline, not a defect.` });
        if (a) actions.push(a);
        if (r.findings.length === 1) comps.unshift({ ...selectionComponent(set, items, { title: `${x.id} · ${x.title}`, legend: layersOf(ctx, set, items).map(l => ({ label: l.label, color: l.color })), note: `${x.geometry}. Engineering review: ${x.review}.${x.activities.length ? ` Affects ${x.activities.map(a => `${a.id} (${a.gate}${a.classification === 'blocker' ? ', blocking' : ''})`).join(', ')}.` : ''}` }), primary: true });
      }
      // the Phase 5.1 "highlight" (Models screen show=) is replaced by the validated show_elements action for the same finding
      const shown = new Set(actions.map(a => a.resultSet && ctx.sets.find(x => x.id === a.resultSet)?.scope?.finding).filter(Boolean));
      out.actions = (out.actions ?? []).filter(a => !(a.type === 'highlight' && shown.has(a.id)));
      return { components: comps, actions };
    },
    get_model_findings(input, out, ctx) {
      const r = out.result;
      const by = Object.entries(r.unresolvedByModel).sort((a, b) => b[1] - a[1]);
      const rows = r.findings.map(x => ({ finding: `${x.id} · ${x.description}`, model: x.model ?? '—', status: x.status ?? '—', failing: x.failing === null ? '—' : `${x.failing} of ${x.applicable}`, state: x.superseded ? 'superseded (not active)' : x.stale.length ? 'stale' : 'current', _record: { kind: 'auditFinding', id: x.id }, _cat: x.model }));
      recordSet(ctx, 'model findings', r.findings.map(x => ({ id: x.id, kind: 'auditFinding', title: x.description, f: { model: x.model, status: x.status, superseded: x.superseded ? 'yes' : 'no', stale: x.stale.length ? 'yes' : 'no' } })), { tool: 'get_model_findings', input });
      return { components: [
        barChart('Unresolved model findings by model', by.map(([k, v]) => ({ label: k, value: v, filter: { column: 'model', value: k } })), { unit: 'findings', scope: `${r.total} findings in total; superseded ones (${r.superseded}) are not counted`, note: r.definitions }),
        table('Model findings', [{ key: 'finding', label: 'Finding' }, { key: 'model', label: 'Model' }, { key: 'status', label: 'Status' }, { key: 'failing', label: 'Failing' }, { key: 'state', label: 'State' }], rows, { total: r.paging.total, rowAction: 'open_record' }),
      ].map((c, i) => ({ ...c, primary: i === 0 && by.length > 1 || (i === 1 && by.length <= 1) })) };
    },
    query_model(input, out, ctx) {
      const r = out.result;
      if (!r.counts) return {};
      const items = out.items ?? [];
      const layer = { key: 'match', label: `${r.filter.ifcClass ?? 'elements'}${r.filter.storey ? ` on ${r.filter.storey}` : ''}`, color: COLORS.match };
      const set = elementSet(ctx, layer.label, items, { tool: 'query_model', input }, { layer, storey: r.filter.storey ?? null, storeyPerModel: out.storeyPerModel ?? null });
      if (set) set.total = out.itemsTotal ?? items.length;
      const comps = [metricGroup(r.filter.ifcClass ? `${r.filter.ifcClass}${r.filter.storey ? ` · ${r.filter.storey}` : ''}` : 'Model elements', [
        { label: 'Elements', value: r.counts.elements }, { label: 'With geometry', value: r.counts.withGeometry }, { label: 'In confirmed activity mappings', value: r.counts.mappedToActivities }],
      { scope: `${r.models.map(m => `${m.code} V${m.version}`).join(', ')}${r.filter.storeyBasis ? ` · ${r.filter.storeyBasis}` : ''}`, note: r.storeyNotResolvedIn ? `Not counted: ${r.storeyNotResolvedIn.map(m => m.model).join(', ')} (no storey at the same name, level number or elevation).` : null, primary: true })];
      if (set) comps.push(selectionComponent(set, items, { notResolved: r.storeyNotResolvedIn ?? null, basis: r.filter.storeyBasis ?? null }));
      if (r.groups?.length > 1) comps.push(barChart(`Elements by ${input.group_by ?? 'class'}`, r.groups.slice(0, 24).map(g => ({ label: g.key, value: g.count })), { unit: 'elements', scope: r.models.map(m => `${m.code} V${m.version}`).join(', ') }));
      if (set && items.length && items.length <= 200) comps.push(elementTable(ctx, set, items, 'Elements'));
      const actions = set && items.some(i => i.geo) ? [showAction(ctx, set, items)] : [];
      return { components: comps, actions };
    },
    get_validation_results(input, out, ctx) {
      const r = out.result;
      if (r.elements) {
        const official = r.run?.authoritative && !/trial|not approved/.test(r.rule?.status ?? '');
        const layer = r.result === 'fail' ? (official ? { key: 'failed', label: `Fails approved rule ${r.rule.id} v${r.rule.version}`, color: COLORS.failed } : { key: 'preview', label: `Draft-rule preview ${r.rule.id} (not an official failure)`, color: COLORS.preview })
          : r.result === 'insufficient' ? { key: 'review', label: `Insufficient evidence for ${r.rule.id}: manual review`, color: COLORS.review } : r.result === 'pass' ? { key: 'passed', label: `Passes ${r.rule.id}`, color: COLORS.passed } : { key: 'review', label: `${r.result} · ${r.rule.id}`, color: COLORS.review };
        const items = r.elements.map(e => ({ m: e.model, g: e.globalId, n: e.name, c: e.ifcClass, s: storeyName(ctx, e.model, e.globalId), geo: hasGeo(ctx, e.model, e.globalId), x: { expected: e.expected, actual: e.actual, reason: e.reason } }));
        const set = elementSet(ctx, `${r.result} elements of ${r.rule.id}`, items, { tool: 'get_validation_results', input }, { layer, rule: r.rule.id, runId: r.run.runId, stale: r.run.stale ?? [] });
        const comps = [{ type: 'property_comparison', title: `${r.rule.id} v${r.rule.version} · ${r.rule.title}`, primary: true, resultSet: set?.id ?? null,
          scope: `run ${r.run.runId}${r.run.authoritative ? ' (authoritative)' : ' (trial run of a draft rule: a preview, not an official result)'}${r.run.stale?.length ? ` · STALE: ${r.run.stale.join('; ')}` : ' · current model version'}`,
          requirement: r.requirement ? `${r.requirement.text} (${r.requirement.source})` : null,
          rows: items.map(it => ({ element: `${it.n ?? it.g}${it.c ? ` · ${it.c}` : ''}`, model: it.m, expected: it.x.expected ?? '—', actual: it.x.actual ?? '(none)', reason: it.x.reason ?? '', status: r.result === 'fail' ? (official ? 'Failed' : 'Preview') : r.result === 'insufficient' ? 'Manual review' : r.result === 'pass' ? 'Passed' : r.result,
            geo: it.geo, _el: { model: it.m, globalId: it.g, geo: it.geo } })), total: r.paging.total, legend: [{ label: layer.label, color: layer.color }] }];
        if (set) comps.push(selectionComponent(set, items, { legend: [{ label: layer.label, color: layer.color }] }));
        return { components: comps, actions: set && items.some(i => i.geo) ? [showAction(ctx, set, items, { label: `Show the ${items.filter(i => i.geo).length} ${r.result === 'fail' ? 'failing' : r.result} element(s) on the model` })] : [] };
      }
      if (r.rules) {
        recordSet(ctx, 'rules', r.rules.map(x => ({ id: x.id, kind: 'rule', title: x.title, f: { state: x.state, approved: x.approved ? 'yes' : 'no', failed: x.latestAuthoritativeRun?.totals?.failed ?? null } })), { tool: 'get_validation_results', input });
        const withRuns = r.rules.filter(x => x.latestAuthoritativeRun);
        return { components: [
          table('Validation results', [{ key: 'rule', label: 'Rule' }, { key: 'state', label: 'State' }, { key: 'applicable', label: 'Applicable' }, { key: 'passed', label: 'Passed' }, { key: 'failed', label: 'Failed' }, { key: 'insufficient', label: 'Manual review' }],
            r.rules.map(x => ({ rule: `${x.id} · ${x.title}`, state: x.state, applicable: x.latestAuthoritativeRun?.totals.applicable ?? '—', passed: x.latestAuthoritativeRun?.totals.passed ?? '—', failed: x.latestAuthoritativeRun?.totals.failed ?? '—', insufficient: x.latestAuthoritativeRun?.totals.insufficient ?? '—', _record: { kind: 'rule', id: x.id }, _status: x.approved ? (x.latestAuthoritativeRun?.totals.failed ? 'fail' : 'pass') : 'draft' })),
            { total: r.paging.total, primary: true, note: 'Only approved rules have results; a draft rule\'s trial run is a preview.' }),
          ...(withRuns.length > 1 ? [barChart('Elements by result, approved rules', withRuns.map(x => ({ label: x.id, stack: [{ key: 'failed', value: x.latestAuthoritativeRun.totals.failed }, { key: 'insufficient', value: x.latestAuthoritativeRun.totals.insufficient }, { key: 'passed', value: x.latestAuthoritativeRun.totals.passed }].filter(y => y.value) })),
            { unit: 'elements', stacked: true, legend: [{ key: 'failed', label: 'Failed', color: COLORS.failed }, { key: 'insufficient', label: 'Manual review (insufficient evidence)', color: COLORS.review }, { key: 'passed', label: 'Passed', color: COLORS.passed }] })] : []),
        ] };
      }
      if (r.runs) return { components: [{ type: 'timeline', title: 'Run history', primary: true, items: r.runs.filter(x => x.at).map(x => ({ label: `${x.runId} · ${x.rule} v${x.ruleVersion}${x.authoritative ? '' : ' (trial)'} · ${x.status}`, dates: [{ date: String(x.at).slice(0, 10), kind: 'actual' }] })), note: 'Dates of the stored runs.' }] };
      return {};
    },
    get_equipment(input, out, ctx) {
      const r = out.result;
      const matches = new Map(safe(() => f.store(ctx.project).equipment.items('match'), []).filter(m => m.status === 'confirmed').map(m => [m.id, m]));
      const confirmedEls = ident => { const m = matches.get(identifierKey(ident)); return m?.state === 'requires_revalidation' ? [] : (m?.elements ?? []); };
      if (r.confirmedGaps) {
        const all = [...r.confirmedGaps.map(g => ({ ...g, kind: 'gap' })), ...r.insufficientEvidence.map(g => ({ ...g, kind: 'insufficient' }))];
        const items = all.flatMap(g => confirmedEls(g.identifier).map(e => ({ m: e.model, g: e.globalId, n: g.identifier, c: idx(ctx)[e.model]?.elementClass?.[e.globalId] ?? null, s: storeyName(ctx, e.model, e.globalId), geo: hasGeo(ctx, e.model, e.globalId) })));
        const set = items.length ? elementSet(ctx, 'equipment with information gaps (confirmed matches)', items, { tool: 'get_equipment', input }, { layer: { key: 'gap', label: 'Equipment information gap (confirmed IFC match)', color: COLORS.gap } }) : null;
        recordSet(ctx, 'equipment gaps', all.map(g => ({ id: `eq:${g.identifier}`, kind: 'equipment', title: g.identifier, f: { gap: g.kind, expected: g.expected, mapped: confirmedEls(g.identifier).length ? 'confirmed' : 'no confirmed match', provider: g.provider ?? g.providerNote, deliverable: g.deliverable } })), { tool: 'get_equipment', input });
        const noMatch = all.filter(g => !confirmedEls(g.identifier).length).map(g => g.identifier);
        const comps = [metricGroup('Equipment information gaps', [{ label: 'Gaps against approved rules', value: r.confirmedGaps.length }, { label: 'Conflicting or unusable values', value: r.insufficientEvidence.length }, { label: 'Observations (not required)', value: r.observations.paging.total }, { label: 'With a confirmed IFC match', value: all.length - noMatch.length }], { primary: true, note: noMatch.length ? `Cannot be highlighted (no confirmed IFC match): ${noMatch.join(', ')}.` : null }),
          table('Equipment gaps', [{ key: 'equipment', label: 'Equipment' }, { key: 'missing', label: 'Missing / unusable' }, { key: 'schedule', label: 'Schedule values' }, { key: 'mapping', label: 'Mapping status' }],
            all.map(g => ({ equipment: `${g.identifier} · ${g.category ?? ''}`, missing: g.expected, schedule: g.reason, mapping: confirmedEls(g.identifier).length ? 'confirmed IFC match' : 'no confirmed IFC match', _status: g.kind === 'gap' ? 'fail' : 'review' })), { primary: false })];
        if (set) comps.push(selectionComponent(set, items, { legend: [{ label: 'Equipment information gap (confirmed IFC match)', color: COLORS.gap }], note: noMatch.length ? `${noMatch.length} item(s) without a confirmed match are not shown: ${noMatch.join(', ')}.` : null }));
        return { components: comps, actions: set ? [showAction(ctx, set, items, { label: `Show the ${items.length} matched element(s) with gaps` })] : [] };
      }
      if (r.total !== undefined && r.coverage) return { components: [metricGroup(`Total ${String(r.property).replace(/_/g, ' ')}${r.category !== 'all' ? ` · ${r.category}` : ''}`, [{ label: 'Total', value: r.total === null ? 'not summed' : r.total, unit: r.unit }, { label: 'Counted', value: r.coverage.counted }, { label: 'Without a stated value', value: r.coverage.missing }, { label: 'Conflicting (excluded)', value: r.coverage.conflicting }], { primary: true, scope: r.coverage.statement, note: r.unitCheck })] };
      if (r.identifier) {
        const els = (r.ifc?.elements ?? []).map(e => ({ m: e.model, g: e.globalId, n: e.name ?? r.identifier, c: e.ifcClass, s: storeyName(ctx, e.model, e.globalId), geo: hasGeo(ctx, e.model, e.globalId) }));
        const set = els.length ? elementSet(ctx, `${r.identifier} (confirmed IFC match)`, els, { tool: 'get_equipment', input }, { layer: { key: 'selected', label: `${r.identifier} confirmed IFC match`, color: COLORS.selected } }) : null;
        const comps = [{ type: 'property_comparison', title: `${r.identifier} · schedule vs model`, primary: true, scope: r.ifc.decision ? `IFC match ${r.ifc.decision}` : `IFC match: ${r.ifc.match} (not confirmed: no model values are compared)`,
          rows: [...r.scheduleVsModel.map(c => ({ element: c.property, expected: c.schedule || '—', actual: c.model || '(not in the model)', status: c.status, reason: c.note })),
            ...r.records.flatMap(rec => rec.values.map(v => ({ element: v.property, expected: v.value === null || v.value === undefined ? `(${v.state})` : String(v.value), actual: '', status: 'schedule only', reason: `${rec.file} v${rec.version} · ${rec.location}` })))].slice(0, 60),
          columns: { element: 'Property', expected: 'Schedule value', actual: 'Model value' }, total: 0 }];
        comps[0].total = comps[0].rows.length;
        if (r.crossDocument.conflicts.length) comps.push(table('Conflicting values between schedules', [{ key: 'property', label: 'Property' }, { key: 'values', label: 'Values' }], r.crossDocument.conflicts.map(c => ({ property: c.property, values: c.values, _status: 'fail' }))));
        return { components: comps, actions: set ? [showAction(ctx, set, els, { label: `Show ${r.identifier} on the model`, focus: 'fly' })] : [] };
      }
      if (r.register) {
        const comps = [];
        if (r.properties?.length) comps.push(barChart('Information completeness by property', r.properties.slice(0, 20).map(p => ({ label: String(p.property).replace(/_/g, ' '), stack: [{ key: 'stated', value: p.stated }, { key: 'blank', value: p.blankOrUnusable }].filter(x => x.value) })),
          { unit: 'schedule rows', stacked: true, scope: `${r.schedules.length} schedules, ${r.schedules.reduce((n, d) => n + d.rows, 0)} rows`, legend: [{ key: 'stated', label: 'Value stated', color: COLORS.passed }, { key: 'blank', label: 'Blank or unusable', color: COLORS.gap }], note: 'A blank value is missing information, never zero.' }));
        comps.push(table(`${r.summary.items} equipment items`, [{ key: 'equipment', label: 'Equipment' }, { key: 'category', label: 'Category' }, { key: 'sources', label: 'Schedules' }, { key: 'ifc', label: 'IFC match' }, { key: 'complete', label: 'Complete' }, { key: 'gaps', label: 'Gaps' }],
          r.register.map(x => ({ equipment: x.identifier, category: x.category ?? '—', sources: x.sources.length, ifc: x.ifc, complete: x.completeness === null ? '—' : `${x.completeness}%`, gaps: x.gaps, _record: { kind: 'equipment', id: x.identifier }, _cat: x.category })), { total: r.paging.total }));
        recordSet(ctx, 'equipment', r.register.map(x => ({ id: `eq:${x.identifier}`, kind: 'equipment', title: x.identifier, f: { category: x.category, ifc: x.ifc, gaps: x.gaps } })), { tool: 'get_equipment', input });
        comps[0].primary = true;
        return { components: comps };
      }
      return {};
    },
    get_information_delivery(input, out, ctx) {
      const r = out.result;
      const late = d => d.promisedDate && d.siteNeedDate && d.promisedDate > d.siteNeedDate;
      recordSet(ctx, 'deliverables', r.deliverables.map(d => ({ id: d.id, kind: 'deliverable', title: d.title, f: { discipline: d.discipline, state: d.state, progress: d.progress, dueDate: d.dueDate, siteNeedDate: d.siteNeedDate, owner: d.owner } })), { tool: 'get_information_delivery', input });
      return { components: [
        { type: 'timeline', title: 'Information delivery timeline', primary: r.deliverables.length > 1, assessmentDate: r.assessmentDate,
          items: r.deliverables.slice(0, 60).map(d => ({ label: `${d.id} · ${d.title}`, status: d.progress, state: d.state, record: { kind: 'deliverable', id: d.id },
            dates: [d.dueDate && { date: d.dueDate, kind: 'planned', label: 'contractual due' }, d.siteNeedDate && { date: d.siteNeedDate, kind: 'required', label: 'site need' }, d.promisedDate && { date: d.promisedDate, kind: 'forecast', label: 'promised / forecast' },
              ...(d.reviews ?? []).slice(0, 1).flatMap(rv => [rv.submittedOn && { date: rv.submittedOn, kind: 'actual', label: `submitted ${rv.revision}` }, rv.decidedOn && { date: rv.decidedOn, kind: 'actual', label: `review decided ${rv.revision}` }])].filter(Boolean).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.date)).slice(0, 6),
            flag: late(d) ? 'forecast after site need' : null })), note: 'Planned (contractual), required (site need), forecast (promised) and actual (submission, review) dates are shown separately; "late" is used only after a date has passed.' },
        table(`${r.paging.total} deliverables`, [{ key: 'deliverable', label: 'Document / deliverable' }, { key: 'revision', label: 'Revision' }, { key: 'state', label: 'Review status' }, { key: 'due', label: 'Deadline' }, { key: 'reviewer', label: 'Reviewer' }],
          r.deliverables.map(d => ({ deliverable: `${d.id} · ${d.title}`, revision: d.currentReview?.revision ?? d.requiredRevision ?? '—', state: d.state, due: d.dueDate ?? '—', reviewer: d.currentReview?.reviewer ?? '—', _record: { kind: 'deliverable', id: d.id }, _status: d.progress, _cat: d.discipline })), { total: r.paging.total, rowAction: 'open_record', primary: r.deliverables.length <= 1 }),
      ] };
    },
    trace_dependencies(input, out) {
      const r = out.result;
      const nodes = new Map([[r.start.id, { ...r.start, role: 'start' }]]);
      const edges = [];
      for (const [dir, w] of [['up', r.upstream], ['down', r.downstream]]) {
        if (!w) continue;
        for (const n of w.nodes) if (!nodes.has(n.id)) nodes.set(n.id, { ...n, role: dir === 'up' ? 'upstream' : 'downstream' });
        for (const e of w.edges) {
          if (!nodes.has(e.from)) nodes.set(e.from, { id: e.from, kind: 'unknown', title: e.from, role: dir === 'up' ? 'upstream' : 'downstream' });
          if (!nodes.has(e.to)) nodes.set(e.to, { id: e.to, kind: String(e.to).startsWith('IFC') ? 'model elements' : 'unknown', title: e.to, role: dir === 'up' ? 'upstream' : 'downstream' });
          edges.push({ from: e.from, to: e.to, depth: e.depth, relation: e.relation ?? 'depends on', type: /mandatory/i.test(e.relation ?? '') ? 'mandatory prerequisite' : /advisory/i.test(e.relation ?? '') ? 'advisory prerequisite' : /exchange|exposure|information/i.test(e.relation ?? '') ? 'information exchange' : /predecessor/i.test(e.relation ?? '') ? 'schedule predecessor' : /element/i.test(e.relation ?? '') ? 'model elements' : 'documented relationship',
            source: e.source, validation: e.validation, unconfirmed: Boolean(e.unconfirmed), evidence: e.evidence ?? null });
        }
      }
      const ns = [...nodes.values()].slice(0, LIMITS.graphNodes), keep = new Set(ns.map(n => n.id));
      const es = edges.filter(e => keep.has(e.from) && keep.has(e.to)).slice(0, LIMITS.graphEdges);
      return { components: [{ type: 'dependency_graph', title: `Dependencies of ${r.start.id}`, primary: true, start: r.start.id, depth: r.depth, nodes: ns.map(n => ({ id: n.id, kind: n.kind, title: str(n.title ?? n.id, 80), status: n.status ?? null, role: n.role })), edges: es,
        note: `${r.note}${r.cycles?.length ? ` Cycles: ${r.cycles.join(', ')}.` : ''}`, truncated: nodes.size > ns.length || edges.length > es.length,
        legend: [{ label: 'Solid: register / documented / confirmed', color: '#475467' }, { label: 'Dashed: suggested or unconfirmed', color: '#98a2b3' }] }] };
    },
    get_versions(input, out) {
      const r = out.result;
      const versions = [...(r.models ?? []).map(m => ({ item: `${m.code} model`, processed: m.convertedVersion, latest: m.latestAccVersion, state: m.current ? 'current' : 'newer version in ACC', changes: null })),
        ...(r.documents ?? []).filter(d => d.current).slice(0, 20).map(d => ({ item: `${d.name} (${d.engine})`, processed: d.version, latest: d.latestAccVersion, state: d.newerNotRead ? 'newer version not read' : 'current', changes: d.changes }))];
      const comps = [{ type: 'version_history', title: 'Versions', primary: true, versions: versions.slice(0, 30), note: r.note }];
      if (r.staleResults?.length) comps.push(table(`${r.staleCount} stale result(s)`, [{ key: 'item', label: 'Result' }, { key: 'kind', label: 'Kind' }, { key: 'why', label: 'Why stale' }], r.staleResults.map(s => ({ item: `${s.id} · ${s.title}`, kind: s.kind, why: s.why.join('; '), _status: 'review' }))));
      return { components: comps };
    },
    describe_model_element(input, out, ctx) {
      const r = out.result;
      const e = elementsOf(ctx, r.element.model).get(r.element.globalId);
      const all = []; for (const [ps, vals] of Object.entries(e?.properties ?? {})) for (const [k, v] of Object.entries(vals ?? {})) if (all.length < 300) all.push({ pset: ps, name: k, value: v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v) });
      const want = String(input.focus_property ?? ctx.question ?? '');
      const hit = want ? resolveProperty(want, e ? [e] : []) : { matches: [] };
      const relevant = hit.matches.length ? hit.matches.map(m => all.find(p => p.pset === m.pset && p.name === m.name)).filter(Boolean) : [];
      const comps = [{ type: 'property_inspector', title: `${r.element.ifcClass} · ${labelOf(e, { g: r.element.globalId })}`, primary: true,
        element: { model: r.element.model, version: idx(ctx)[r.element.model]?.versionNumber ?? null, ifcClass: r.element.ifcClass, name: r.element.name, tag: r.element.tag, storey: r.element.storey, globalId: r.element.globalId, hasGeometry: r.element.hasGeometry, discipline: idx(ctx)[r.element.model]?.discipline ?? null },
        relevant, relevantBasis: hit.matches.length ? hit.basis : null, asked: input.focus_property ?? null, missing: input.focus_property && !hit.matches.length ? `The element has no property for "${input.focus_property}".` : null,
        all, related: r.relatedRecords.slice(0, 10) }];
      const set = elementSet(ctx, `${r.element.ifcClass} ${r.element.name ?? ''}`.trim(), [{ m: r.element.model, g: r.element.globalId, n: r.element.name, c: r.element.ifcClass, s: r.element.storey, geo: r.element.hasGeometry }], { tool: 'describe_model_element', input }, { layer: { key: 'selected', label: 'Selected element', color: COLORS.selected } });
      // inspecting never moves the camera by itself (it was framed when it was chosen); showing it stays one click away
      return { components: comps, actions: set && r.element.hasGeometry ? [showAction(ctx, set, set.items, { label: 'Show it on the model', focus: 'fly', auto: false })] : [] };
    },
    get_requirements(input, out, ctx) {
      const r = out.result;
      recordSet(ctx, 'requirements', r.requirements.map(q => ({ id: q.id, kind: 'requirement', title: q.text, f: { coverage: q.ruleCoverage, type: q.statementType, capability: q.capability, document: q.document } })), { tool: 'get_requirements', input });
      return { components: [table(`${r.paging.total} requirement${r.paging.total === 1 ? '' : 's'}`, [{ key: 'req', label: 'Requirement' }, { key: 'type', label: 'Type' }, { key: 'capability', label: 'Check' }, { key: 'rules', label: 'Rules' }, { key: 'source', label: 'Source' }],
        r.requirements.map(q => ({ req: `${q.clause ? `${q.clause}: ` : ''}${q.text}`, type: q.statementType, capability: String(q.capability ?? '—').replace(/_/g, ' '), rules: q.rules.map(x => `${x.id} v${x.version} ${x.status}`).join(', ') || 'no rule', source: `${q.document} · ${q.location}`, _status: q.ruleCoverage === 'approved_rule' ? 'pass' : q.ruleCoverage === 'draft_rule' ? 'draft' : 'review' })),
        { total: r.paging.total, primary: true })] };
    },
    get_role_priorities(input, out) {
      const r = out.result, list = r.items ?? r.waiting ?? [];
      return { components: [table(`${r.role} · ${String(r.view).replace(/_/g, ' ')}`, [{ key: 'item', label: 'Item' }, { key: 'status', label: 'Status' }, { key: 'due', label: 'Due / required' }, { key: 'who', label: r.view === 'waiting_for_others' ? 'From' : r.view === 'waiting_on_me' ? 'For' : 'Responsible' }],
        list.map(x => ({ item: `${x.id} · ${x.title ?? x.required ?? x.expected ?? ''}`, status: x.status ?? '—', due: x.due ?? x.requiredBy ?? '—', who: x.provider ?? (x.receivers ? x.receivers.join(', ') : x.responsible) ?? '—', _record: { kind: 'record', id: x.id } })), { primary: true, rowAction: 'open_record' })] };
    },
    get_data_quality(input, out) {
      const r = out.result;
      if (!r.records) return {};
      return { components: [barChart('Records by provenance', Object.entries(r.records.byProvenance).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k.replace(/_/g, ' ').toLowerCase(), value: v })), { unit: 'records', scope: `${r.records.total} records`, note: 'Simulated workflow and synthetic records are demonstration data, not project events.' })] };
    },
  };

  /** Adds components, result sets and visual actions to a tool's output (never changes its result). */
  function decorate(name, input, out, ctx) {
    if (!out?.ok || !Array.isArray(ctx.sets)) return out;
    const extra = D[name] ? safe(() => D[name](input, out, ctx), {}) ?? {} : {};
    // the Phase 5.1 "highlight" action (finding → Models screen) becomes the validated show_elements action: one mechanism,
    // discipline layers, the review state in the legend, the viewer's own report
    const actions = (out.actions ?? []).map(a => {
      if (a?.type !== 'highlight') return a;
      const hl = safe(() => f.highlightFor(ctx.project, a.kind, a.id), null);
      if (!hl?.available) return null;
      const items = Object.entries(hl.models).flatMap(([code, ids]) => ids.map(g => ({ m: code, g, n: null, c: idx(ctx)[code]?.elementClass?.[g] ?? null, s: storeyName(ctx, code, g), geo: hasGeo(ctx, code, g) })));
      const set = elementSet(ctx, `elements of ${a.id}`, items, { tool: name, input: { record: a.id } }, a.kind === 'issue' ? { byModel: true, byModelLabel: `${a.id}: computed intersection (see its review state)`, finding: a.id, box: hl.box ?? null } : { layer: { key: 'review', label: `${a.id} model finding`, color: COLORS.review }, finding: a.id, box: hl.box ?? null });
      return set ? showAction(ctx, set, items, { label: `Show ${a.id} on the model (${items.length} element${items.length === 1 ? '' : 's'})`, auto: false, box: hl.box ?? null, section: hl.box ? hl.box.max[2] + 0.4 : null, focus: hl.box ? 'box' : 'fit' }) : null;
    }).filter(Boolean);
    return { ...out, components: [...(out.components ?? []), ...(extra.components ?? [])].filter(Boolean), actions: [...(extra.actions ?? []).filter(Boolean), ...actions] };
  }

  // ---------------------------------------------------------------- refine_result_set
  const refineTool = {
    name: 'refine_result_set',
    description: 'Filter, sort or limit an EARLIER result of this conversation (the elements or records the user calls "these", "those", "them") with deterministic filters, never by reading the list yourself. Element results: storey (name, level number, or a storey at the same IFC elevation in another model), exclude_storey, model, IFC class, property (present / missing / stated as zero / equals / contains; ordinary words like "nominal current" are matched to the authored property names, which are reported), geometry_only, name. Record results: field equals / contains / not / before / after, sort_by, first N. Without result_set_id the latest result is used. Returns the new subset (a new result set), its count before and after, and how each filter was applied.',
    input_schema: { type: 'object', additionalProperties: false, properties: {
      result_set_id: { type: 'string', pattern: '^RS-\\d{1,4}$' }, storey: { type: 'string', maxLength: 60 }, exclude_storey: { type: 'string', maxLength: 60 }, model: { type: 'string', maxLength: 40 }, ifc_class: { type: 'string', maxLength: 60 },
      property: { type: 'object', additionalProperties: false, required: ['name', 'condition'], properties: { name: { type: 'string', maxLength: 80 }, condition: { type: 'string', enum: ['missing', 'exists', 'zero', 'equals', 'contains'] }, value: { type: 'string', maxLength: 80 } } },
      geometry_only: { type: 'boolean' }, name_contains: { type: 'string', maxLength: 60 },
      field: { type: 'object', additionalProperties: false, required: ['name', 'op'], properties: { name: { type: 'string', maxLength: 40 }, op: { type: 'string', enum: ['equals', 'contains', 'not', 'before', 'after'] }, value: { type: 'string', maxLength: 80 } } },
      sort_by: { type: 'string', maxLength: 40 }, descending: { type: 'boolean' }, first: { type: 'integer', minimum: 1, maximum: 500 } } },
    output: '{ resultSet, before, after, applied[], notResolved }',
    permission: 'read', scope: 'project (this conversation)', limits: { elements: LIMITS.elementsPerSet },
    handler(ctx, a) {
      // element-only filters refer to the latest ELEMENT result, record filters to the latest record result
      const wantKind = a.geometry_only || a.property || a.ifc_class || a.exclude_storey ? 'elements' : a.field ? 'records' : null;
      const { set: base, error } = a.result_set_id ? getResultSet(ctx, a.result_set_id) : (() => { const s = latestSet(ctx, wantKind) ?? latestSet(ctx); return s ? getResultSet(ctx, s.id) : getResultSet(ctx, null); })();
      if (error) throw new ToolError(error.code, error.message);
      let items = [...base.items];
      const applied = []; let notResolved = null, propertyInfo = null;
      if (base.kind === 'elements') {
        if (a.storey || a.exclude_storey) {
          const r = f.resolveStorey(ctx, a.storey ?? a.exclude_storey);
          const names = new Map(Object.entries(r.perModel ?? {}).map(([c, p]) => [c, new Set(p.storeys)]));
          const inS = it => names.get(it.m)?.has(it.s);
          const before = items.length;
          items = items.filter(it => (a.storey ? inS(it) : !inS(it)));
          applied.push(`${a.storey ? 'on' : 'not on'} ${a.storey ?? a.exclude_storey}: ${r.basis} (${before} → ${items.length})`);
          const modelsInSet = [...new Set(base.items.map(i => i.m))];
          const missing = modelsInSet.filter(c => !names.has(c));
          if (missing.length) notResolved = missing.map(c => ({ model: c, storeys: (f.indexes(ctx.project)[c]?.storeys ?? []).map(s => s.name) }));
        }
        if (a.model) { const m = lc(a.model); items = items.filter(it => lc(it.m) === m || lc(f.indexes(ctx.project)[it.m]?.discipline).includes(m)); applied.push(`model ${a.model}`); }
        if (a.ifc_class) { const c = lc(a.ifc_class).replace(/^ifc/, ''); items = items.filter(it => lc(it.c).replace(/^ifc/, '').startsWith(c)); applied.push(`class ${a.ifc_class}`); }
        if (a.name_contains) { const w = lc(a.name_contains); items = items.filter(it => lc(it.n).includes(w)); applied.push(`name contains "${a.name_contains}"`); }
        if (a.geometry_only) { items = items.filter(it => it.geo); applied.push('with renderable geometry only'); }
        if (a.property) {
          const els = items.map(it => elementsOf(ctx, it.m).get(it.g)).filter(Boolean);
          const res = resolveProperty(a.property.name, els);
          if (!res.matches.length) throw new ToolError('NOT_FOUND', `${res.basis}. Properties of these elements include: ${(res.candidates ?? []).slice(0, 12).join(', ')}.`);
          const valOf = it => { const e = elementsOf(ctx, it.m).get(it.g); for (const mt of res.matches) { const v = e?.properties?.[mt.pset]?.[mt.name]; if (v !== undefined) return v; } return undefined; };
          const counts = { missing: 0, zero: 0, stated: 0 };
          for (const it of items) { const v = valOf(it); if (v === undefined || v === null || v === '') counts.missing += 1; else if (Number(v) === 0) counts.zero += 1; else counts.stated += 1; }
          const cond = a.property.condition, w = lc(a.property.value);
          items = items.filter(it => { const v = valOf(it); const empty = v === undefined || v === null || v === ''; return cond === 'missing' ? empty : cond === 'exists' ? !empty : cond === 'zero' ? !empty && Number(v) === 0 : cond === 'equals' ? !empty && lc(v) === w : !empty && lc(v).includes(w); })
            .map(it => ({ ...it, v: valOf(it) ?? null }));
          propertyInfo = { property: res.matches.map(m => `${m.pset}.${m.name}`), basis: res.basis, counts, note: counts.zero ? `${counts.zero} element(s) state the value as 0: shown as "stated 0", not treated as missing and not as a valid rating.` : null };
          applied.push(`${a.property.name} ${cond}${a.property.value ? ` "${a.property.value}"` : ''} (${res.basis})`);
        }
      } else {
        if (a.field) {
          const k = a.field.name, w = lc(a.field.value);
          items = items.filter(it => { const v = it.f?.[k] ?? (k === 'id' ? it.id : k === 'title' ? it.title : undefined); const s = lc(v); return a.field.op === 'equals' ? s === w : a.field.op === 'contains' ? s.includes(w) : a.field.op === 'not' ? s !== w && !s.includes(w) : a.field.op === 'before' ? v && String(v) < a.field.value : v && String(v) > a.field.value; });
          applied.push(`${k} ${a.field.op} ${a.field.value ?? ''}`);
        }
        if (a.storey) { const w = lc(a.storey).replace(/[^a-z0-9]/g, '').replace(/^(level|floor)0*/, ''); items = items.filter(it => lc(it.f?.storey).replace(/[^a-z0-9]/g, '').replace(/^(level|floor)0*/, '') === w); applied.push(`storey ${a.storey}`); }
        if (a.name_contains) { const w = lc(a.name_contains); items = items.filter(it => lc(`${it.title} ${Object.values(it.f ?? {}).join(' ')}`).includes(w)); applied.push(`contains "${a.name_contains}"`); }
      }
      if (a.sort_by) { const k = a.sort_by; const val = it => it.f?.[k] ?? it[k] ?? (k === 'name' ? it.n ?? it.title : k === 'storey' ? it.s : null); items.sort((x, y) => String(val(x) ?? '￿').localeCompare(String(val(y) ?? '￿'), undefined, { numeric: true }) * (a.descending ? -1 : 1)); applied.push(`sorted by ${k}${a.descending ? ' (descending)' : ''}`); }
      if (a.first) { items = items.slice(0, a.first); applied.push(`first ${a.first}`); }
      const set = newResultSet(ctx, { kind: base.kind, label: `${base.label} · ${applied.join(' · ') || 'unchanged'}`, items, source: { tool: 'refine_result_set', input: a, parent: base.id }, versions: base.versions, scope: base.scope });
      set.parent = base.id; set.filters = [...(base.filters ?? []), ...applied];
      const result = { resultSet: set.id, parent: base.id, kind: base.kind, before: base.items.length, after: items.length, applied, filterHistory: set.filters, property: propertyInfo, notResolved,
        sample: items.slice(0, 20).map(it => (base.kind === 'elements' ? { model: it.m, name: it.n, ifcClass: it.c, storey: it.s, geometry: it.geo, value: it.v } : { id: it.id, title: str(it.title, 80), ...it.f })),
        note: notResolved ? `No storey of ${notResolved.map(m => m.model).join(', ')} is at the same name, level number or elevation: their elements are not included.` : null };
      const components = [metricGroup(`${set.label}`.slice(0, 150), [{ label: 'Before', value: base.items.length }, { label: 'After', value: items.length }, ...(base.kind === 'elements' ? [{ label: 'With geometry', value: items.filter(i => i.geo).length }] : []), ...(propertyInfo ? [{ label: 'Value missing', value: propertyInfo.counts.missing }, { label: 'Stated as 0', value: propertyInfo.counts.zero }, { label: 'Stated', value: propertyInfo.counts.stated }] : [])],
        { primary: true, scope: `${set.filters.join(' · ')}`, note: [propertyInfo?.basis, propertyInfo?.note, result.note].filter(Boolean).join(' ') || null, filters: set.filters, resultSet: set.id })];
      let actions = [];
      if (base.kind === 'elements') {
        components.push(selectionComponent(set, items, { notResolved, basis: applied.join('; ') }));
        if (items.length <= 200) components.push(elementTable(ctx, set, items, 'Matching elements', propertyInfo ? [{ key: 'value', label: propertyInfo.property[0].split('.').pop(), value: r => (r.v === undefined || r.v === null || r.v === '' ? 'missing' : String(r.v)) }] : []));
        if (items.some(i => i.geo)) actions = [showAction(ctx, set, items)];
      } else components.push(table(`${items.length} of ${base.items.length}`, [{ key: 'item', label: 'Item' }, ...Object.keys(items[0]?.f ?? {}).slice(0, 4).map(k => ({ key: k, label: k }))], items.map(it => ({ item: `${it.id} · ${it.title}`, ...Object.fromEntries(Object.entries(it.f ?? {}).slice(0, 4).map(([k, v]) => [k, v ?? '—'])), _record: { kind: it.kind, id: it.id } })), { rowAction: 'open_record' }));
      return { result, evidence: [{ source: `result set ${base.id} (${base.source?.tool ?? 'earlier lookup'})`, type: 'earlier result, filtered deterministically' }], entities: base.kind === 'records' ? items.slice(0, 30).map(it => ({ id: it.id, kind: it.kind, title: str(it.title, 100) })) : [], actions, components };
    },
  };

  // ---------------------------------------------------------------- model_view
  const viewTool = {
    name: 'model_view',
    description: 'A viewer command on an EARLIER element result of this conversation: show (highlight, fit), isolate (hide everything else), surrounding (show the surrounding model again, dimmed), focus (fly to the Nth element, 1 = first, and inspect it), restore (put the model back as the user had it before the assistant changed it), clear (remove the highlighting). Use it for "isolate these", "zoom in on the first one", "show the surrounding geometry", "restore the complete building", "clear the highlighting". Without result_set_id the latest element result is used. The browser executes it and reports what was shown.',
    input_schema: { type: 'object', additionalProperties: false, required: ['command'], properties: { command: { type: 'string', enum: ['show', 'isolate', 'surrounding', 'focus', 'restore', 'clear'] }, result_set_id: { type: 'string', pattern: '^RS-\\d{1,4}$' }, index: { type: 'integer', minimum: 1, maximum: 3000 } } },
    output: '{ command, resultSet, elements, withGeometry }',
    permission: 'read', scope: 'project (this conversation)', limits: {},
    handler(ctx, a) {
      if (a.command === 'restore' || a.command === 'clear') return { result: { command: a.command, note: a.command === 'restore' ? 'The model returns to how it was before the assistant changed it (visibility, colours, camera).' : 'Highlighting removed; visibility and camera stay.' }, evidence: [], entities: [], actions: [viewerCommand(ctx, a.command, { auto: true })], components: [] };
      const pick = a.result_set_id ? getResultSet(ctx, a.result_set_id) : (() => { const s = latestSet(ctx, 'elements'); return s ? getResultSet(ctx, s.id) : { error: { code: 'NOT_FOUND', message: 'No model elements have been shown in this conversation yet: ask for elements first.' } }; })();
      if (pick.error) throw new ToolError(pick.error.code, pick.error.message);
      const set = pick.set;
      if (set.kind !== 'elements') throw new ToolError('INVALID_INPUT', `${set.id} is a list of records, not model elements.`);
      const items = set.items;
      if (a.command === 'focus') {
        const k = (a.index ?? 1) - 1;
        const it = items[k];
        if (!it) throw new ToolError('NOT_FOUND', `${set.id} has ${items.length} element(s); there is no number ${k + 1}.`);
        const sel = { key: 'selected', label: 'Focused element', color: COLORS.selected, byCode: { [it.m]: [it.g] } };
        const rest = layersOf(ctx, set, items.filter((_, i) => i !== k));
        const action = modelAction(ctx, { label: `Zoom in on ${labelOf(elementsOf(ctx, it.m).get(it.g), it)}`, layers: [sel, ...rest], versions: set.versions, resultSet: set.id, focus: 'fly', total: items.length, auto: true });
        if (action) { action.focusIds = { [it.m]: [it.g] }; action.isolate = 'keep'; } // zooming keeps the user's isolate / surrounding choice
        const e = elementsOf(ctx, it.m).get(it.g);
        const inspect = inspectAction(ctx, it.m, it.g, 'Show its properties');
        return { result: { command: 'focus', resultSet: set.id, index: k + 1, element: { model: it.m, globalId: it.g, name: labelOf(e, it), ifcClass: it.c ?? e?.ifcClass ?? null, storey: it.s, geometry: it.geo } }, evidence: [{ source: `result set ${set.id}`, type: 'earlier result' }],
          entities: [{ id: `el:${it.m}:${it.g}`, kind: 'element', title: `${it.c ?? ''} ${it.n ?? ''}`.trim() }], actions: it.geo ? [action, inspect] : [inspect],
          components: it.geo ? [] : [{ type: 'model_selection', title: 'Cannot be shown', total: 1, listed: 1, withGeometry: 0, withoutGeometry: 1, resultSet: set.id, models: [], note: `${it.n ?? it.g} has IFC metadata but no renderable geometry in ${it.m}, so it cannot be highlighted or framed; its properties can be inspected.`, primary: true }] };
      }
      const action = showAction(ctx, set, items, { label: a.command === 'isolate' ? `Isolate ${items.filter(i => i.geo).length} element(s)` : a.command === 'surrounding' ? 'Show the surrounding model' : undefined, auto: true, isolate: a.command === 'isolate', focus: a.command === 'surrounding' ? 'none' : set.scope?.box ? 'box' : 'fit', box: set.scope?.box ?? null, section: a.command === 'isolate' ? null : set.scope?.box ? set.scope.box.max[2] + 0.4 : null });
      if (action && a.command === 'surrounding') { action.dim = false; action.isolate = false; }
      return { result: { command: a.command, resultSet: set.id, label: set.label, elements: items.length, withGeometry: items.filter(i => i.geo).length, withoutGeometry: items.filter(i => !i.geo).length }, evidence: [{ source: `result set ${set.id}`, type: 'earlier result' }], entities: [],
        actions: action ? [action] : [], components: action ? [] : [{ type: 'model_selection', title: 'Nothing to show', total: items.length, listed: items.length, withGeometry: 0, withoutGeometry: items.length, resultSet: set.id, models: [], note: 'None of these elements has renderable geometry in the loaded models.', primary: true }] };
    },
  };

  return { decorate, tools: [refineTool, viewTool] };
}
