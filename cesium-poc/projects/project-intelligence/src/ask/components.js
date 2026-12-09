/**
 * Ask the Twin (Phase 5.3): renders the server's VALIDATED visual components as HTML/SVG built here, from data only.
 * No markup, script or SVG from the model is ever rendered: every string is escaped and every number is checked.
 *
 * Interactions stay inside the answer: sort / filter / page a table, click a bar or a readiness segment to filter the
 * answer's own table (exact ids from the server), click a row to focus its element or open its record, click a graph
 * node to open the record or an edge to read its relationship, type and validation state.
 *
 * Status is never colour alone: every status has a text label (and an icon in tables), and charts carry values.
 */
import { esc } from '../ui/dom.js';

const PAGE = 8;
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fmt = v => (typeof v === 'number' ? v.toLocaleString() : esc(String(v ?? '—')));
const STATUS = {
  BLOCKED: ['bad', '■', 'Blocked'], AT_RISK: ['warn', '▲', 'At risk'], INSUFFICIENT_EVIDENCE: ['info', '?', 'Insufficient evidence'], PASSES: ['ok', '✓', 'Passes'],
  fail: ['bad', '✕', 'Failed'], pass: ['ok', '✓', 'Passed'], review: ['warn', '!', 'Review'], draft: ['info', '◇', 'Draft'], blocker: ['bad', '■', 'Blocking'], risk: ['warn', '▲', 'At risk'], unknown: ['info', '?', 'Unknown'],
  unreviewed: ['warn', '!', 'Not reviewed'], late: ['bad', '■', 'Late'], at_risk: ['warn', '▲', 'At risk'], on_track: ['ok', '✓', 'On track'], complete: ['ok', '✓', 'Complete'],
};
const chip = s => { const t = STATUS[s]; return t ? `<span class="ask-st t-${t[0]}" title="${esc(t[2])}"><i aria-hidden="true">${t[1]}</i></span>` : ''; };

/** UI state per rendered component (sorting, text filter, page, category filter). */
const ui = new Map();
const stateOf = key => { if (!ui.has(key)) ui.set(key, { sort: null, desc: false, q: '', page: 0, cat: null, status: null }); return ui.get(key); };

// ---------------------------------------------------------------- components
function metricGroup(c) {
  return `<div class="ask-c-metrics">${c.metrics.map(m => `<div class="ask-metric"><b>${fmt(m.value)}${m.unit ? ` <small>${esc(m.unit)}</small>` : ''}</b><span>${esc(m.label)}</span></div>`).join('')}</div>`;
}

function distribution(c, key) {
  const s = stateOf(key);
  const total = Math.max(1, c.total);
  return `<div class="ask-dist" role="group" aria-label="${esc(c.title)}">${c.segments.filter(g => g.count).map(g => `<button type="button" class="ask-dist-seg ${s.cat === g.status ? 'on' : ''}" style="flex:${g.count / total};background:${esc(g.color)}" data-cmp="${key}" data-cat="${esc(g.status)}" aria-pressed="${s.cat === g.status}" title="${esc(g.label)}: ${g.count}"><span>${g.count}</span></button>`).join('')}</div>
    <ul class="ask-dist-legend">${c.segments.map(g => `<li><button type="button" class="ask-linkish ${s.cat === g.status ? 'on' : ''}" data-cmp="${key}" data-cat="${esc(g.status)}"><i style="background:${esc(g.color)}"></i>${esc(g.label)} <b>${g.count}</b></button></li>`).join('')}</ul>`;
}

function rowsOf(c, key, siblingFilter) {
  const s = stateOf(key);
  let rows = c.rows.map((r, i) => ({ r, i }));
  if (siblingFilter) rows = rows.filter(({ r }) => siblingFilter(r));
  if (s.status) rows = rows.filter(({ r }) => r.status === s.status || r._status === s.status);
  if (s.q) { const q = s.q.toLowerCase(); rows = rows.filter(({ r }) => Object.entries(r).some(([k, v]) => !k.startsWith('_') && String(v ?? '').toLowerCase().includes(q))); }
  if (s.sort) rows.sort((a, b) => String(a.r[s.sort] ?? '').localeCompare(String(b.r[s.sort] ?? ''), undefined, { numeric: true }) * (s.desc ? -1 : 1));
  return rows;
}
function pager(key, n, s) {
  const pages = Math.ceil(n / PAGE);
  return pages > 1 ? `<div class="ask-pager"><button type="button" class="ask-linkish" data-cmp="${key}" data-page="-1" ${s.page ? '' : 'disabled'} aria-label="Previous page">‹</button><span>${s.page + 1} / ${pages}</span><button type="button" class="ask-linkish" data-cmp="${key}" data-page="1" ${s.page + 1 < pages ? '' : 'disabled'} aria-label="Next page">›</button></div>` : '';
}
function tableC(c, key, siblingFilter, filterLabel) {
  const s = stateOf(key);
  const rows = rowsOf(c, key, siblingFilter);
  s.page = Math.min(s.page, Math.max(0, Math.ceil(rows.length / PAGE) - 1));
  const page = rows.slice(s.page * PAGE, s.page * PAGE + PAGE);
  const clickable = r => r._el || r._record;
  return `${filterLabel ? `<p class="ask-filter-line">Filtered: <b>${esc(filterLabel)}</b> · ${rows.length} row${rows.length === 1 ? '' : 's'} <button type="button" class="ask-linkish" data-cmp="${key}" data-cat-reset>Reset</button></p>` : ''}
    ${c.rows.length > PAGE ? `<input class="ask-tfilter" type="search" placeholder="Filter rows" aria-label="Filter ${esc(c.title)}" data-cmp="${key}" data-tq value="${esc(s.q)}">` : ''}
    <div class="ask-table-wrap"><table class="ask-table ask-itable"><thead><tr>${c.columns.map(k => `<th><button type="button" class="ask-th" data-cmp="${key}" data-sort="${esc(k.key)}" aria-sort="${s.sort === k.key ? (s.desc ? 'descending' : 'ascending') : 'none'}">${esc(k.label)}${s.sort === k.key ? (s.desc ? ' ↓' : ' ↑') : ''}</button></th>`).join('')}</tr></thead>
    <tbody>${page.map(({ r, i }) => `<tr ${clickable(r) ? `class="ask-row" tabindex="0" data-cmp="${key}" data-row="${i}" title="${r._el ? (r._el.geo ? 'Focus this element on the model' : 'No geometry: inspect only') : 'Open the record'}"` : ''}>${c.columns.map((k, j) => `<td>${j === 0 ? chip(r._status) : ''}${fmt(r[k.key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${pager(key, rows.length, s)}${c.total > c.rows.length ? `<p class="ask-c-note">${c.rows.length} of ${c.total.toLocaleString()} rows are in this answer.</p>` : ''}`;
}

function barChartC(c, key) {
  const s = stateOf(key);
  const vals = c.bars.map(b => (num(b.value) ?? (b.stack ?? []).reduce((t, x) => t + x.value, 0)));
  const max = Math.max(1, ...vals);
  const colorOfKey = k => c.legend?.find(l => l.key === k)?.color ?? '#2f80ed';
  return `<div class="ask-bars" role="list">${c.bars.map((b, i) => `<button type="button" role="listitem" class="ask-bar ${s.cat === b.label ? 'on' : ''}" data-cmp="${key}" data-cat="${esc(b.label)}" aria-pressed="${s.cat === b.label}" aria-label="${esc(b.label)}: ${vals[i]}${c.unit ? ` ${esc(c.unit)}` : ''}">
      <span class="ask-bar-l">${esc(b.label)}</span><span class="ask-bar-t">${b.stack ? b.stack.map(x => `<i style="width:${(x.value / max) * 100}%;background:${esc(colorOfKey(x.key))}" title="${esc(c.legend?.find(l => l.key === x.key)?.label ?? x.key)}: ${x.value}"></i>`).join('') : `<i style="width:${(vals[i] / max) * 100}%"></i>`}</span><span class="ask-bar-v">${vals[i].toLocaleString()}</span></button>`).join('')}</div>
    ${c.legend ? `<ul class="ask-dist-legend">${c.legend.map(l => `<li><i style="background:${esc(l.color)}"></i>${esc(l.label)}</li>`).join('')}</ul>` : ''}${c.truncated ? `<p class="ask-c-note">${c.truncated} more categories not drawn.</p>` : ''}`;
}

const KIND_MARK = { planned: ['◇', 'Planned'], required: ['▲', 'Required (site need)'], forecast: ['○', 'Forecast / promised'], actual: ['●', 'Actual'] };
function timelineC(c, key) {
  const dates = c.items.flatMap(i => i.dates.map(d => d.date)).concat(c.assessmentDate ? [c.assessmentDate] : []).sort();
  if (!dates.length) return '<p class="ask-c-note">No dated items.</p>';
  const t0 = Date.parse(dates[0]), t1 = Math.max(Date.parse(dates.at(-1)), t0 + 86400000);
  const x = d => ((Date.parse(d) - t0) / (t1 - t0)) * 100;
  const s = stateOf(key);
  const items = c.items.slice(s.page * PAGE, s.page * PAGE + PAGE);
  return `<div class="ask-tl"><div class="ask-tl-axis"><span>${esc(dates[0])}</span>${c.assessmentDate ? `<span class="ask-tl-now" style="left:${x(c.assessmentDate)}%">assessment ${esc(c.assessmentDate)}</span>` : ''}<span>${esc(dates.at(-1))}</span></div>
    ${items.map((it, i) => `<div class="ask-tl-row"><button type="button" class="ask-linkish ask-tl-label" ${it.record ? `data-cmp="${key}" data-rec="${s.page * PAGE + i}"` : 'disabled'} title="${esc(it.label)}">${chip(it.status)}${esc(it.label)}${it.flag ? ` <em class="t-warn">${esc(it.flag)}</em>` : ''}</button>
      <div class="ask-tl-track">${c.assessmentDate ? `<i class="ask-tl-nowline" style="left:${x(c.assessmentDate)}%"></i>` : ''}${it.dates.map(d => `<span class="ask-tl-mark k-${esc(d.kind)}" style="left:${x(d.date)}%" title="${esc(d.label ?? KIND_MARK[d.kind]?.[1] ?? d.kind)}: ${esc(d.date)}">${KIND_MARK[d.kind]?.[0] ?? '•'}</span>`).join('')}</div></div>`).join('')}
    <ul class="ask-dist-legend">${Object.values(KIND_MARK).map(([m, l]) => `<li><b>${m}</b> ${l}</li>`).join('')}${c.assessmentDate ? '<li><b>│</b> assessment date</li>' : ''}</ul></div>${pager(key, c.items.length, s)}`;
}

function graphC(c, key) {
  const start = c.nodes.find(n => n.role === 'start') ?? c.nodes[0];
  // layered layout: upstream left by depth, the start in the middle, downstream right by depth
  const depthOf = new Map([[start.id, 0]]);
  for (let pass = 0; pass < 8; pass += 1) for (const e of c.edges) {
    const nf = c.nodes.find(n => n.id === e.from), nt = c.nodes.find(n => n.id === e.to);
    if (nt?.role === 'upstream' && depthOf.has(e.from) && !depthOf.has(e.to)) depthOf.set(e.to, depthOf.get(e.from) - 1);
    if (nf?.role === 'downstream' && depthOf.has(e.to) && !depthOf.has(e.from)) depthOf.set(e.from, depthOf.get(e.to) + 1);
  }
  for (const n of c.nodes) if (!depthOf.has(n.id)) depthOf.set(n.id, n.role === 'upstream' ? -1 : 1);
  const cols = [...new Set([...depthOf.values()])].sort((a, b) => a - b);
  const W = 170, H = 46, GX = 96, GY = 14;
  const pos = new Map();
  cols.forEach((d, ci) => c.nodes.filter(n => depthOf.get(n.id) === d).forEach((n, ri) => pos.set(n.id, { x: 10 + ci * (W + GX), y: 10 + ri * (H + GY) })));
  const width = 20 + cols.length * (W + GX) - GX, height = 20 + Math.max(...cols.map(d => c.nodes.filter(n => depthOf.get(n.id) === d).length)) * (H + GY) - GY;
  const s = stateOf(key);
  const edge = (e, i) => {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) return '';
    // arrows point from the prerequisite / provider to what depends on it (upstream → start → downstream)
    const [p, q] = a.x <= b.x ? [b, a] : [a, b];
    const x1 = q.x + W, y1 = q.y + H / 2, x2 = p.x, y2 = p.y + H / 2;
    const flip = a.x <= b.x;
    const [sx, sy, ex, ey] = flip ? [x2, y2, x1, y1] : [x1, y1, x2, y2];
    return `<g class="ask-g-edge ${e.unconfirmed ? 'unconf' : ''} ${s.edge === i ? 'on' : ''}" data-cmp="${key}" data-edge="${i}" tabindex="0" role="button" aria-label="${esc(e.from)} ${esc(e.type)} ${esc(e.to)}, ${esc(e.validation)}"><path d="M${ex},${ey} C${(ex + sx) / 2},${ey} ${(ex + sx) / 2},${sy} ${sx},${sy}" marker-end="url(#ask-arrow-${key.replace(/[^\w]/g, '')})"/><text x="${(ex + sx) / 2}" y="${(ey + sy) / 2 - 3}">${esc(e.type.split(' ')[0])}</text></g>`;
  };
  const node = n => { const p = pos.get(n.id); return `<g class="ask-g-node r-${esc(n.role)}" data-cmp="${key}" data-node="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.id)} ${esc(n.title)}"><rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="7"/><text x="${p.x + 8}" y="${p.y + 17}" class="id">${esc(n.id.length > 24 ? `${n.id.slice(0, 23)}…` : n.id)}${n.status ? ` · ${esc(String(n.status).replace(/_/g, ' ').toLowerCase())}` : ''}</text><text x="${p.x + 8}" y="${p.y + 34}">${esc(n.title.length > 26 ? `${n.title.slice(0, 25)}…` : n.title)}</text></g>`; };
  const sel = s.edge !== null && s.edge !== undefined ? c.edges[s.edge] : null;
  const aid = `ask-arrow-${key.replace(/[^\w]/g, '')}`;
  return `<div class="ask-graph-wrap"><svg class="ask-graph" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(c.title)}"><defs><marker id="${aid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>${c.edges.map(edge).join('')}${c.nodes.map(node).join('')}</svg></div>
    ${sel ? `<dl class="ask-edge-info"><dt>Relationship</dt><dd>${esc(sel.from)} → ${esc(sel.to)}: ${esc(sel.relation)} (${esc(sel.type)})</dd><dt>Validation</dt><dd>${esc(sel.validation)}${sel.unconfirmed ? ' — <b>unconfirmed</b>: not a confirmed dependency; it does not change readiness' : ''}</dd><dt>Source</dt><dd>${esc(sel.source)}${sel.evidence ? ` · ${esc(sel.evidence.file)} (${esc(sel.evidence.location)}): “${esc(sel.evidence.excerpt)}”` : ''}</dd><dt>Limitation</dt><dd>${sel.type === 'mandatory prerequisite' ? 'A mandatory gate of the readiness rules.' : 'Documented relationship: not automatically a mandatory construction dependency.'}</dd></dl>` : '<p class="ask-c-note">Click a box to open the record, a line to read the relationship.</p>'}
    <ul class="ask-dist-legend"><li><b>—</b> register / documented / confirmed</li><li><b>- -</b> suggested or unconfirmed</li><li><b>→</b> from what is needed to what needs it</li></ul>${c.truncated ? '<p class="ask-c-note">Bounded view: further relationships exist; ask to expand a node.</p>' : ''}`;
}

function comparisonC(c, key) {
  const s = stateOf(key);
  const statuses = [...new Set(c.rows.map(r => r.status))];
  const cols = c.columns ?? { element: 'Element', expected: 'Expected', actual: 'Actual' };
  const t = { columns: [{ key: 'element', label: cols.element }, { key: 'expected', label: cols.expected }, { key: 'actual', label: cols.actual }, { key: 'status', label: 'Status' }], rows: c.rows.map(r => ({ ...r, _status: { Failed: 'fail', Passed: 'pass', 'Manual review': 'review', Preview: 'draft' }[r.status] ?? null })), total: c.total ?? c.rows.length, title: c.title };
  return `${c.scope ? `<p class="ask-c-note">${esc(c.scope)}</p>` : ''}${c.requirement ? `<p class="ask-c-note"><b>Requirement:</b> ${esc(c.requirement)}</p>` : ''}
    ${statuses.length > 1 ? `<div class="ask-chips">${statuses.map(st => `<button type="button" class="ask-chip ${s.status === st ? 'on' : ''}" data-cmp="${key}" data-status="${esc(st)}" aria-pressed="${s.status === st}">${esc(st)} (${c.rows.filter(r => r.status === st).length})</button>`).join('')}</div>` : ''}${tableC(t, key)}`;
}

function selectionC(c) {
  return `<dl class="ask-sel"><dt>Matching</dt><dd>${c.total.toLocaleString()}</dd><dt>With geometry</dt><dd>${c.withGeometry.toLocaleString()}${c.listed < c.total ? ` (of the ${c.listed.toLocaleString()} kept)` : ''}</dd>${c.withoutGeometry ? `<dt>Metadata only</dt><dd>${c.withoutGeometry.toLocaleString()} (cannot be highlighted)</dd>` : ''}
    ${c.models?.length ? `<dt>Models</dt><dd>${c.models.map(m => esc(m.code)).join(', ')}</dd>` : ''}<dt>Shown on the model</dt><dd data-sel-result="${esc(c.resultSet)}">${c.resultSet ? 'not yet' : '—'}</dd></dl>
    ${c.notResolved?.length ? `<p class="ask-c-note t-warn">Not covered: ${c.notResolved.map(m => `${esc(m.model)} (storeys ${esc(m.storeys.slice(0, 6).join(', '))})`).join('; ')} — no storey with that name, level number or elevation.</p>` : ''}
    ${c.basis ? `<p class="ask-c-note">${esc(c.basis)}</p>` : ''}${c.legend?.length ? `<ul class="ask-dist-legend">${c.legend.map(l => `<li><i style="background:${esc(l.color)}"></i>${esc(l.label)}</li>`).join('')}</ul>` : ''}${c.note ? `<p class="ask-c-note">${esc(c.note)}</p>` : ''}`;
}

function versionsC(c) {
  return `<div class="ask-table-wrap"><table class="ask-table"><thead><tr><th>Item</th><th>Processed</th><th>Latest in ACC</th><th>State</th><th>Changes</th></tr></thead><tbody>${c.versions.map(v => `<tr><td>${esc(v.item)}</td><td>V${esc(v.processed ?? '?')}</td><td>${v.latest ? `V${esc(v.latest)}` : '—'}</td><td>${chip(v.state === 'current' ? 'pass' : 'review')}${esc(v.state)}</td><td>${v.changes ? esc(Array.isArray(v.changes.added) ? [v.changes.added.length && `added ${v.changes.added.join(', ')}`, v.changes.removed.length && `removed ${v.changes.removed.join(', ')}`, ...v.changes.changed].filter(Boolean).join(' · ') : `${v.changes.added} added, ${v.changes.changed} changed, ${v.changes.removed} removed`) : '—'}</td></tr>`).join('')}</tbody></table></div>${c.note ? `<p class="ask-c-note">${esc(c.note)}</p>` : ''}`;
}

function inspectorC(c) {
  const e = c.element;
  const groups = {}; for (const p of c.all) (groups[p.pset] ??= []).push(p);
  return `<dl class="ask-sel"><dt>Class</dt><dd>${esc(e.ifcClass)}</dd><dt>Model</dt><dd>${esc(e.model)}${e.version ? ` V${esc(e.version)}` : ''}${e.discipline ? ` · ${esc(e.discipline)}` : ''}</dd><dt>Storey</dt><dd>${esc(e.storey ?? 'not stated')}</dd><dt>Geometry</dt><dd>${e.hasGeometry ? 'yes' : 'no (metadata only: cannot be highlighted)'}</dd></dl>
    ${c.relevant.length ? `<p class="ask-c-sub">Asked about${c.relevantBasis ? ` <small>(${esc(c.relevantBasis)})</small>` : ''}</p><dl class="ask-sel ask-rel">${c.relevant.map(p => `<dt>${esc(p.pset)}.${esc(p.name)}</dt><dd><b>${p.value === null || p.value === '' ? 'no value' : esc(p.value)}</b>${Number(p.value) === 0 ? ' <small>(stated as 0)</small>' : ''}</dd>`).join('')}</dl>` : c.missing ? `<p class="ask-c-note t-warn">${esc(c.missing)}</p>` : ''}
    ${c.related?.length ? `<p class="ask-c-note">Referenced by ${c.related.map(r => esc(r.id)).join(', ')}.</p>` : ''}
    <details class="ask-allprops"><summary>All properties (${c.all.length})</summary>${Object.entries(groups).map(([ps, list]) => `<p class="ask-c-sub">${esc(ps)}</p><dl class="ask-sel">${list.map(p => `<dt>${esc(p.name)}</dt><dd>${esc(p.value ?? '—')}</dd>`).join('')}</dl>`).join('')}</details>
    <details class="ask-allprops"><summary>Technical details</summary><dl class="ask-sel"><dt>GlobalId</dt><dd class="pi-mono">${esc(e.globalId)}</dd>${e.tag ? `<dt>Tag</dt><dd>${esc(e.tag)}</dd>` : ''}</dl></details>`;
}

/** Phase 5.4: a generated report (summary, downloads, preview, draft) and a communication draft (never sent from here). */
const fmtKB = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
function reportCardC(c) {
  return `<div class="ask-report"><p class="ask-report-meta">${esc(c.project)}${c.assessmentDate ? ` · assessment ${esc(c.assessmentDate)}` : ''}${c.period ? ` · ${esc(c.period)}` : ''} · revision ${c.revision}${c.reason && c.revision > 1 ? ` · ${esc(c.reason)}` : ''}</p>
    <p class="ask-report-mode">${c.summaryMode === 'user-edited' ? 'Summary edited by the user' : c.summaryMode === 'ai-assisted' ? 'AI-written summary (numbers checked against the facts)' : 'Deterministic summary (no AI)'}${c.demoData ? ' · demonstration data' : ''}</p>
    <p class="ask-report-sum">${esc(c.summary)}</p>
    <p class="ask-report-secs">${c.sections.map(s => `<span${s.empty ? ' class="empty"' : ''}>${esc(s.title)}${s.rows !== null && s.rows !== undefined ? ` (${s.rows})` : ''}</span>`).join('')}</p>
    ${c.comparison && !c.comparison.available ? `<p class="ask-c-note">${esc(c.comparison.message)}</p>` : ''}
    <div class="ask-report-acts"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-rp-open="${esc(c.reportId)}" data-rp-rev="${c.revision}">Preview &amp; edit</button>
      ${c.files.map(f => `<a class="pi-btn pi-btn-sm" href="${esc(f.url)}" download>${f.format === 'xlsx' ? 'Excel' : f.format === 'docx' ? 'Word' : 'PDF'} <small>${fmtKB(f.bytes)}</small></a>`).join('')}
      ${c.files.length < 3 ? `<button type="button" class="pi-btn pi-btn-sm" data-rp-export="${esc(c.reportId)}">Export…</button>` : ''}<button type="button" class="pi-btn pi-btn-sm" data-rp-draft="${esc(c.reportId)}" data-rp-rev="${c.revision}">Draft email</button></div></div>`;
}
const commDraftC = c => `<div class="ask-cdraft"><p><b>${esc(c.subject)}</b></p><p class="ask-c-note">${esc(c.recipientNote)}</p>${c.attachments.length ? `<p class="ask-c-note">Attached: ${c.attachments.map(a => esc(a.fileName)).join(', ')}</p>` : ''}
  <div class="ask-report-acts"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-cd-open="${esc(c.draftId)}">Open draft</button><span class="ask-c-note">Not sent: you check it and send it from your Gmail, or copy / download it.</span></div></div>`;

const RENDER = { metric_group: metricGroup, readiness_distribution: distribution, table: tableC, bar_chart: barChartC, timeline: timelineC, dependency_graph: graphC, property_comparison: comparisonC, model_selection: selectionC, version_history: versionsC, property_inspector: inspectorC,
  report_card: reportCardC, comm_draft: commDraftC,
  legend: c => `<ul class="ask-dist-legend">${c.entries.map(l => `<li><i style="background:${esc(l.color)}"></i>${esc(l.label)}</li>`).join('')}</ul>` };

/**
 * The components of one answer (turn i). A category chosen in a chart or the distribution filters the answer's table
 * by the exact ids or categories the server provided, never by text matching.
 */
export function renderComponents(components, i) {
  if (!components?.length) return '';
  const tableK = components.findIndex(c => c.type === 'table');
  return `<div class="ask-comps">${components.map((c, k) => {
    const key = `${i}:${k}`;
    let body;
    try {
      if (c.type === 'table' && tableK === k) {
        const src = components.map((x, j) => ({ x, s: stateOf(`${i}:${j}`) })).find(({ x, s }) => s.cat && (x.type === 'readiness_distribution' || x.type === 'bar_chart'));
        let filter = null, label = null;
        if (src?.x.type === 'readiness_distribution') { const ids = new Set(src.x.segments.find(g => g.status === src.s.cat)?.ids ?? []); filter = r => ids.has(r._record?.id); label = src.x.segments.find(g => g.status === src.s.cat)?.label; }
        if (src?.x.type === 'bar_chart') { const bar = src.x.bars.find(b => b.label === src.s.cat); const ids = bar?.ids ? new Set(Object.values(bar.ids).flat()) : null; filter = ids ? r => ids.has(r._record?.id) : r => r._cat === src.s.cat || (bar?.filter && String(r[bar.filter.column]) === bar.filter.value); label = src.s.cat; }
        body = tableC(c, key, filter, label);
      } else body = RENDER[c.type](c, key);
    } catch { body = '<p class="ask-c-note">This visual could not be drawn; the text answer above is complete.</p>'; }
    return `<section class="ask-comp ask-c-${esc(c.type)}" data-comp="${key}"><header><b>${esc(c.title ?? '')}</b>${c.scope && c.type !== 'property_comparison' ? `<small>${esc(c.scope)}</small>` : ''}</header>${body}${c.note && !['model_selection', 'version_history'].includes(c.type) ? `<p class="ask-c-note">${esc(c.note)}</p>` : ''}</section>`;
  }).join('')}</div>`;
}

/**
 * Handles an interaction inside rendered components. Returns { rerender: true } to redraw the answer, or a request
 * for the panel: { focus: { model, globalId, geo } } · { record: { kind, id } } · { node: id } · null.
 */
export function onComponentEvent(target, components, i, type) {
  const el = target.closest('[data-cmp]');
  if (!el) return null;
  const key = el.dataset.cmp, k = Number(key.split(':')[1]);
  const c = components?.[k];
  if (!c) return null;
  const s = stateOf(key);
  if (type === 'input' && el.dataset.tq !== undefined) { s.q = el.value; s.page = 0; return { rerender: true, refocus: key }; }
  if (type !== 'click' && type !== 'key') return null;
  if (el.dataset.sort) { s.desc = s.sort === el.dataset.sort ? !s.desc : false; s.sort = el.dataset.sort; return { rerender: true }; }
  if (el.dataset.page) { s.page = Math.max(0, s.page + Number(el.dataset.page)); return { rerender: true }; }
  if (el.dataset.catReset !== undefined) { for (let j = 0; j < components.length; j += 1) stateOf(`${i}:${j}`).cat = null; return { rerender: true }; }
  if (el.dataset.cat) { const next = s.cat === el.dataset.cat ? null : el.dataset.cat; for (let j = 0; j < components.length; j += 1) stateOf(`${i}:${j}`).cat = null; s.cat = next; return { rerender: true }; }
  if (el.dataset.status) { s.status = s.status === el.dataset.status ? null : el.dataset.status; s.page = 0; return { rerender: true }; }
  if (el.dataset.edge) { s.edge = s.edge === Number(el.dataset.edge) ? null : Number(el.dataset.edge); return { rerender: true }; }
  if (el.dataset.node) { const n = c.nodes.find(x => x.id === el.dataset.node); return n && !String(n.id).startsWith('IFC') ? { record: { kind: n.kind, id: n.id } } : null; }
  if (el.dataset.rec) { const it = c.items[Number(el.dataset.rec)]; return it?.record ? { record: it.record } : null; }
  if (el.dataset.row) {
    const r = (c.type === 'property_comparison' ? c.rows : c.rows)[Number(el.dataset.row)];
    if (r?._el) return { focus: r._el };
    if (r?._record) return { record: r._record };
  }
  return null;
}
export const resetComponentState = () => ui.clear();
