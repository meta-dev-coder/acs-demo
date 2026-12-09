/**
 * Ask the Twin, Phase 5.3: visual response components, visual actions and result sets, built ONLY from tool results.
 *
 * Components (validated schemas below) carry the data the panel draws: metric groups, a readiness distribution, compact
 * interactive tables, bar charts, timelines, dependency graphs, property comparisons, model selections and version
 * histories. The model never writes component data: tools build components and give them ids (V1, V2 …); the model may
 * only choose ids, exactly like actions. Direct lookup mode uses the same components.
 *
 * Visual actions extend the Phase 5.1 action contract: every action names its type, the project, the authorised
 * target (records, models with their version ids, element GlobalIds), the permission it needs and whether it may run
 * automatically (only after an explicit visual command, decided by the server from the question, never by the model).
 * The browser re-validates against the loaded models before it executes and reports what actually happened.
 *
 * Result sets are the conversation's visual memory ("these", "only those", "the first one"): the items a lookup
 * returned (elements or records), stored server-side in the conversation with the project and permission level, and
 * refined later by deterministic filters (refine_result_set), never by the model.
 */

/** Semantic colours (Phase 5.3 §8). Status is never shown by colour alone: every layer has a label in the legend. */
export const COLORS = Object.freeze({
  selected: '#00b8d9', gap: '#f59e0b', review: '#f59e0b', failed: '#d92d20', passed: '#16a34a', preview: '#8b5cf6', context: '#9aa4b2',
  match: '#00b8d9', disciplineA: '#f2b705', disciplineB: '#2f80ed', superseded: '#9aa4b2',
});
/** Distinct, legible colours for discipline layers (two-discipline coordination views). */
const DISCIPLINE_COLORS = [[/electric|^ele/i, '#f2b705'], [/hvac|mechanical|ventilation/i, '#2f80ed'], [/plumb|drain|water/i, '#1aa39a'], [/struct/i, '#6b7280'], [/architect|^ar/i, '#a16207'], [/mep|services/i, '#7b5cd6'], [/fire|sprinkler/i, '#e0453a']];
export const disciplineColor = (label, i = 0) => DISCIPLINE_COLORS.find(([re]) => re.test(label ?? ''))?.[1] ?? ['#f2b705', '#2f80ed', '#16a34a', '#7b5cd6'][i % 4];

export const LIMITS = Object.freeze({ elementsPerSet: 3000, recordsPerSet: 500, setsPerConversation: 12, tableRows: 200, chartBars: 24, graphNodes: 40, graphEdges: 60, timelineItems: 60, elementsPerAction: 3000 });

// ---------------------------------------------------------------- component schemas
const str = (v, n = 200) => typeof v === 'string' && v.length <= n;
const num = v => typeof v === 'number' && Number.isFinite(v);
const arr = (v, n) => Array.isArray(v) && v.length <= n;
const SCHEMAS = {
  metric_group: c => arr(c.metrics, 8) && c.metrics.every(m => str(m.label, 60) && (num(m.value) || str(m.value, 40)) && (m.unit === undefined || m.unit === null || str(m.unit, 20))),
  readiness_distribution: c => arr(c.segments, 6) && c.segments.every(s => str(s.status, 30) && num(s.count) && arr(s.ids ?? [], 200)) && num(c.total),
  table: c => arr(c.columns, 8) && c.columns.every(k => str(k.key, 40) && str(k.label, 40)) && arr(c.rows, LIMITS.tableRows) && num(c.total),
  bar_chart: c => arr(c.bars, LIMITS.chartBars) && c.bars.every(b => str(b.label, 80) && (num(b.value) || (arr(b.stack, 6) && b.stack.every(x => str(x.key, 30) && num(x.value))))) && (c.unit === null || str(c.unit, 20)),
  timeline: c => arr(c.items, LIMITS.timelineItems) && c.items.every(i => str(i.label, 160) && arr(i.dates, 6) && i.dates.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && str(d.kind, 20))),
  dependency_graph: c => arr(c.nodes, LIMITS.graphNodes) && arr(c.edges, LIMITS.graphEdges) && c.edges.every(e => c.nodes.some(n => n.id === e.from) && c.nodes.some(n => n.id === e.to) && str(e.validation, 200)),
  property_comparison: c => arr(c.rows, LIMITS.tableRows) && c.rows.every(r => str(r.element, 160) && str(r.status, 30)),
  model_selection: c => num(c.total) && num(c.withGeometry) && str(c.resultSet ?? '', 20),
  version_history: c => arr(c.versions, 30),
  property_inspector: c => str(c.element?.ifcClass ?? '', 80) && arr(c.relevant, 30) && arr(c.all, 300),
  // Phase 5.4: a generated report (preview, downloads, edit, draft) and a communication draft
  report_card: c => str(c.reportId, 40) && num(c.revision) && str(c.summary ?? '', 4000) && arr(c.files ?? [], 10) && arr(c.sections ?? [], 40),
  comm_draft: c => str(c.draftId, 40) && str(c.subject ?? '', 300) && str(c.recipientNote ?? '', 600) && arr(c.attachments ?? [], 10),
  legend: c => arr(c.entries, 8) && c.entries.every(e => str(e.label, 80) && /^#[0-9a-f]{6}$/i.test(e.color)),
};
export const COMPONENT_TYPES = Object.freeze(Object.keys(SCHEMAS));
/** → [] when valid, else the problems. Unknown types are refused (the panel then shows the text answer). */
export function validateComponent(c) {
  if (!c || typeof c !== 'object' || !SCHEMAS[c.type]) return [`unknown component type ${c?.type}`];
  if (!str(c.title ?? '', 160)) return ['title too long'];
  try { return SCHEMAS[c.type](c) ? [] : [`invalid ${c.type}`]; } catch (e) { return [`invalid ${c.type}: ${e.message}`]; }
}

// ---------------------------------------------------------------- component builders (pure)
export const metricGroup = (title, metrics, extra = {}) => ({ type: 'metric_group', title, metrics, ...extra });
export const table = (title, columns, rows, { total = rows.length, rowAction = null, note = null, primary = false } = {}) => ({ type: 'table', title, columns, rows: rows.slice(0, LIMITS.tableRows), total, rowAction, note, primary });
export const barChart = (title, bars, { unit = null, scope = null, note = null, orientation = 'horizontal', stacked = false, legend = null } = {}) => ({ type: 'bar_chart', title, bars: bars.slice(0, LIMITS.chartBars), unit, scope, note, orientation, stacked, legend, truncated: Math.max(0, bars.length - LIMITS.chartBars) });

/** Readiness status order and labels (the engine's statuses; colours paired with labels). */
export const READINESS = [['BLOCKED', 'Blocked', COLORS.failed], ['AT_RISK', 'At risk', COLORS.gap], ['INSUFFICIENT_EVIDENCE', 'Insufficient evidence', '#6b7280'], ['PASSES', 'Passes configured checks', COLORS.passed]];

// ---------------------------------------------------------------- result sets
/**
 * Registers a result set for this turn (ctx.sets is the turn's buffer; routes.mjs stores it in the conversation).
 * kind 'elements': items { m, g, n, c, s, geo } (model code, GlobalId, name, IFC class, storey, has geometry).
 * kind 'records': items { id, kind, title, f: {field: value} }.
 */
export function newResultSet(ctx, { kind, label, items, source, versions = null, scope = null }) {
  if (!Array.isArray(ctx.sets)) return null;
  const used = new Set([...(ctx.conversation?.visualSets ?? []).map(s => s.id), ...ctx.sets.map(s => s.id)]);
  let n = (ctx.conversation?.visualSetCounter ?? 0) + ctx.sets.length + 1;
  while (used.has(`RS-${n}`)) n += 1;
  const cap = kind === 'elements' ? LIMITS.elementsPerSet : LIMITS.recordsPerSet;
  const set = { id: `RS-${n}`, kind, label: String(label).slice(0, 120), project: ctx.project.id, rights: Boolean(ctx.rights), total: items.length, truncated: Math.max(0, items.length - cap),
    items: items.slice(0, cap), source, versions, scope, filters: [], parent: null, at: new Date().toISOString() };
  ctx.sets.push(set);
  return set;
}
/** A stored set this session may use: same project, and not made with rights this session no longer has. */
export function getResultSet(ctx, id) {
  const all = [...(ctx.sets ?? []), ...(ctx.conversation?.visualSets ?? [])];
  const s = id ? all.find(x => x.id === id) : all.at(-1) ?? null;
  if (!s) return { error: { code: 'NOT_FOUND', message: id ? `No result set ${id} in this conversation.` : 'There is no earlier result in this conversation to refer to.' } };
  if (s.project !== ctx.project.id) return { error: { code: 'NOT_FOUND', message: 'That result belongs to another project.' } };
  if (s.rights && !ctx.rights) return { error: { code: 'FORBIDDEN', message: 'That result was made with permissions this session no longer has.' } };
  return { set: s };
}
export const latestSet = (ctx, kind) => [...(ctx.sets ?? [])].reverse().find(s => !kind || s.kind === kind) ?? [...(ctx.conversation?.visualSets ?? [])].reverse().find(s => !kind || s.kind === kind) ?? null;

/** byCode map of a set's elements (optionally only those with geometry), capped. */
export function byCodeOf(items, { geometryOnly = false, cap = LIMITS.elementsPerAction } = {}) {
  const out = {};
  let n = 0;
  for (const it of items) { if (geometryOnly && !it.geo) continue; if (n >= cap) break; (out[it.m] ??= []).push(it.g); n += 1; }
  return out;
}

// ---------------------------------------------------------------- visual actions
/**
 * A model action. layers: [{ key, label, color, byCode }]. The browser checks each model code and version against
 * what is loaded, executes, and reports requested / renderable / highlighted per layer.
 */
export function modelAction(ctx, { label, layers, versions = {}, resultSet = null, focus = 'fit', isolate = false, dim = true, section = null, box = null, total = null, note = null, auto = false }) {
  const count = layers.reduce((n, l) => n + Object.values(l.byCode).reduce((m, ids) => m + ids.length, 0), 0);
  if (!count) return null;
  return { type: 'show_elements', label, project: ctx.project.id, layers: layers.map(l => ({ key: l.key, label: l.label, color: l.color, byCode: l.byCode })), versions, resultSet, focus, isolate, dim, section, box,
    total: total ?? count, sent: count, note, permission: 'read', auto };
}
export const viewerCommand = (ctx, command, extra = {}) => ({ type: 'viewer', command, project: ctx.project.id, label: extra.label ?? ({ restore: 'Restore the model', clear: 'Clear the highlighting', isolate: 'Isolate these elements', surrounding: 'Show the surrounding model', fit: 'Fit to the selection' })[command] ?? command, permission: 'read', ...extra });
export const inspectAction = (ctx, model, globalId, label) => ({ type: 'inspect_element', label: label ?? 'Inspect its properties', project: ctx.project.id, model, globalId, permission: 'read' });

/** The question is an explicit visual command (show / locate / highlight / isolate / zoom / restore / clear …). */
export function isVisualCommand(q) {
  const s = String(q ?? '').toLowerCase().trim();
  if (/^(how many|why|what|who|which|is|are|does|do|can|when|has|have)\b/.test(s) && !/^(what|which) .*\b(show|highlight)\b/.test(s)) return false;
  return /^(please\s+)?(show|locate|highlight|isolate|zoom|fly|focus|restore|clear|reset|display|select|find|take me|go to|frame)\b/.test(s) || /\b(on|in) the model\b/.test(s) && /^(show|highlight|locate)/.test(s);
}

// ---------------------------------------------------------------- answer-time selection and validation
/**
 * Components chosen for an answer: the model's choice (ids it saw), else the primary components of the lookups the
 * answer cites. Every component is re-validated; an invalid one is dropped (the text answer remains).
 */
export function chooseComponents(byId, chosenIds, citedRefs, refOfComponent) {
  let picked = (chosenIds ?? []).map(id => byId.get(id)).filter(Boolean);
  if (!picked.length) picked = [...byId.values()].filter(c => c.primary && (!citedRefs?.length || citedRefs.includes(refOfComponent.get(c.id))));
  // a generated report or draft is the turn's artifact: its card is always shown (the model may not list it)
  for (const c of byId.values()) if (['report_card', 'comm_draft'].includes(c.type) && !picked.includes(c)) picked.unshift(c);
  const out = [];
  for (const c of picked.slice(0, 4)) if (!validateComponent(c).length) out.push(c);
  return out;
}
