/**
 * Information Dependency Explorer (Project Knowledge › Information Dependencies, and Information Delivery › Dependencies):
 * "If this information is missing or late, what other information and construction work could be affected?"
 *
 *   a searchable record picker (ID, name, type, discipline), a large interactive graph (layered by dependency depth,
 *   branching, pan / zoom / fit / reset / full screen), direction and validation filters, a few metrics, a short
 *   source-backed explanation, and on-demand detail of a node or a relationship (no permanent side panel).
 *
 * Everything comes from /intel/knowledge/dependencies (the existing graph and traversal): solid = relationships the
 * engines use (confirmed, documented, imported register); dashed = suggestions (AI-suggested, inferred, pending), shown
 * but never used, never counted as blockers. "Mandatory" is the readiness gate an activity's prerequisite carries.
 * No delay is calculated. Records open in the shared investigation modal (My Workspace's), never a second one.
 */
import { piRequest } from '../ui/api.js';
import { esc, icon } from '../ui/dom.js';
import { createDrawer, errorState, loadingState, pill } from '../ui/components.js';
import { evidenceList, openDraftEditor, STATUS_PILL } from './knowledge.js';
import { mountWorkspace } from './workspace.js';

const VALIDATED = new Set(['confirmed', 'documented', 'imported', 'register', 'register field', 'routing rule']);
const KIND = { designInput: 'Design input', deliverable: 'Deliverable', review: 'Review', activity: 'Construction activity', issue: 'Coordination finding', procurement: 'Procurement', auditFinding: 'Model finding', modellingTask: 'Modelling task', calculation: 'Calculation', reference: 'Not a project record', ifc: 'Model element' };
const recTone = s => (/missing|rejected|not submitted|overdue|blocked/i.test(s ?? '') ? 'bad' : /incomplete|pending|submitted|draft|open|at risk|review/i.test(s ?? '') ? 'warn' : /accepted|approved|complete|closed|delivered|available|passes/i.test(s ?? '') ? 'ok' : 'unk');
const wrap = (text, n) => { const words = String(text ?? '').split(/\s+/); const lines = ['']; for (const w of words) { if ((`${lines.at(-1)} ${w}`).trim().length > n && lines.at(-1)) { if (lines.length === 2) { lines[1] = `${lines[1].slice(0, n - 1)}…`; break; } lines.push(w); } else lines[lines.length - 1] = `${lines.at(-1)} ${w}`.trim(); } return lines.filter(Boolean); };
const mandatory = e => /^mandatory/i.test(e.label ?? '');

export function mountDependencyExplorer(host, { app, node = null, onNode = () => {} } = {}) {
  const st = { node, items: [], g: null, dir: 'both', show: { validated: true, suggested: true }, sel: null, view: { x: 0, y: 0, k: 1 }, size: null, ws: null, disposed: false, seq: 0 };
  const drawer = createDrawer();
  host.innerHTML = `<div class="dx">
    <div class="dx-bar">
      <div class="dx-pick"><span>${icon('search', 16)}</span><input type="search" data-dx="q" placeholder="Find a record: name, ID, discipline or type (e.g. mechanical equipment schedule)" aria-label="Find a record" autocomplete="off"><div class="dx-list" data-dx="list" hidden></div></div>
      <div class="pi-seg pi-seg-sm" role="radiogroup" aria-label="Direction">${[['up', 'Upstream'], ['down', 'Downstream'], ['both', 'Both']].map(([k, l]) => `<button type="button" data-dir="${k}" aria-pressed="${k === 'both'}">${l}</button>`).join('')}</div>
      <label class="dx-chk"><input type="checkbox" data-show="validated" checked> <i class="dx-ln solid"></i>Used relationships</label><label class="dx-chk"><input type="checkbox" data-show="suggested" checked> <i class="dx-ln dashed"></i>Suggestions</label>
      <span class="dx-tools"><button type="button" class="pi-icon-btn" data-zoom="out" title="Zoom out" aria-label="Zoom out">−</button><button type="button" class="pi-icon-btn" data-zoom="in" title="Zoom in" aria-label="Zoom in">+</button><button type="button" class="pi-icon-btn" data-zoom="fit" title="Fit graph" aria-label="Fit graph">${icon('expand', 15)}</button><button type="button" class="pi-icon-btn" data-zoom="reset" title="Reset (100 %, all relationships, both directions)" aria-label="Reset">${icon('sync', 15)}</button><button type="button" class="pi-icon-btn" data-zoom="full" title="Full-screen graph" aria-label="Full-screen graph">${icon('open', 15)}</button></span>
    </div>
    <div class="dx-sum" data-dx="sum"></div>
    <div class="dx-stage" data-dx="stage">${loadingState()}</div>
    <div class="dx-detail" data-dx="detail" hidden></div>
    <p class="pi-small pi-muted dx-legend"><i class="dx-ln solid"></i> used by the engines (confirmed, documented, imported register) · <i class="dx-ln dashed"></i> suggestion (AI-suggested, inferred, pending): shown, never used · <b>M</b> mandatory readiness gate · arrows run from what is needed to what needs it · no delay is calculated</p>
  </div>`;
  const $ = s => host.querySelector(s);

  async function loadList() {
    try { st.items = (await piRequest('/intel/knowledge/dependencies?list=1')).items ?? []; } catch { st.items = []; }
    if (!st.node) { const pick = st.items.find(x => x.kind === 'designInput' && /missing/i.test(x.status ?? '')) ?? st.items.find(x => x.kind === 'deliverable' && /not submitted/i.test(x.status ?? '')) ?? st.items[0]; st.node = pick?.id ?? null; }
    if (st.node) await focus(st.node, { push: false }); else $('[data-dx="stage"]').innerHTML = '<p class="pi-muted dx-empty">No documented information dependencies in this project.</p>';
  }
  async function focus(id, { push = true } = {}) {
    const mine = ++st.seq;
    st.node = id; st.sel = null; if (push) onNode(id);
    const it = st.items.find(x => x.id === id);
    $('[data-dx="q"]').value = it ? `${it.title ?? it.id} · ${it.id}` : id;
    $('[data-dx="stage"]').innerHTML = loadingState();
    let g;
    try { g = await piRequest(`/intel/knowledge/dependencies?node=${encodeURIComponent(id)}`); } catch (error) { if (mine === st.seq) $('[data-dx="stage"]').innerHTML = errorState(error); return; }
    if (st.disposed || mine !== st.seq) return;
    st.g = g; st.view = { x: 0, y: 0, k: 1 };
    draw({ fit: true }); summary(); detail();
  }

  /** Visible edges and nodes for the direction and validation filters (bounded by the server's traversal depth). */
  function visible() {
    const g = st.g;
    const sides = [...(st.dir !== 'down' ? [['up', g.upstream]] : []), ...(st.dir !== 'up' ? [['down', g.downstream]] : [])];
    const edges = [];
    for (const [side, part] of sides) for (const e of part.edges) {
      const used = VALIDATED.has(e.status);
      if ((used && !st.show.validated) || (!used && !st.show.suggested)) continue;
      if (!edges.some(x => x.from === e.from && x.to === e.to)) edges.push({ ...e, side, used });
    }
    // keep only nodes still connected to the focus through the visible edges
    const keep = new Set([g.start.id]); let grew = true;
    while (grew) { grew = false; for (const e of edges) { if (keep.has(e.to) && !keep.has(e.from) && e.side === 'down') { keep.add(e.from); grew = true; } if (keep.has(e.from) && !keep.has(e.to) && e.side === 'up') { keep.add(e.to); grew = true; } } }
    return { edges: edges.filter(e => keep.has(e.from) && keep.has(e.to)), keep };
  }
  function draw({ fit = false } = {}) {
    const g = st.g, { edges, keep } = visible();
    const info = new Map([g.start, ...g.upstream.nodes, ...g.downstream.nodes].map(n => [n.id, n]));
    // layered layout: column = signed dependency depth (upstream left, downstream right); rows spread per column
    const col = new Map([[g.start.id, 0]]);
    for (let pass = 0; pass < 6; pass += 1) for (const e of edges) {
      if (e.side === 'down' && col.has(e.to) && keep.has(e.from)) col.set(e.from, Math.max(col.get(e.from) ?? -Infinity, col.get(e.to) + 1));
      if (e.side === 'up' && col.has(e.from) && keep.has(e.to)) col.set(e.to, Math.min(col.get(e.to) ?? Infinity, col.get(e.from) - 1));
    }
    const cols = new Map(); for (const [n, c] of col) { if (!keep.has(n)) continue; (cols.get(c) ?? cols.set(c, []).get(c)).push(n); }
    const keys = [...cols.keys()].sort((a, b) => a - b);
    const W = 214, H = 92, GX = 64, GY = 22, top = 34;
    const maxRows = Math.max(1, ...[...cols.values()].map(c => c.length));
    const pos = new Map();
    keys.forEach((k, ci) => cols.get(k).forEach((n, ri) => pos.set(n, { x: 16 + ci * (W + GX), y: top + ri * (H + GY) + ((maxRows - cols.get(k).length) * (H + GY)) / 2 })));
    const width = 32 + keys.length * (W + GX) - GX, height = top + 12 + maxRows * (H + GY);
    st.size = { width, height };
    const path = (a, b) => { const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, mx = (x1 + x2) / 2; return `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 3},${y2}`; };
    const colTitle = k => (k === 0 ? 'Selected' : k < 0 ? `Needs · ${-k} up` : `Needed by · ${k} down`);
    st.edges = edges;
    $('[data-dx="stage"]').innerHTML = `<svg class="dx-svg" role="img" aria-label="Dependencies of ${esc(g.start.id)}"><defs>${['val', 'sug'].map(k => `<marker id="dx-arrow-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="kg-arrow-${k}"/></marker>`).join('')}</defs>
      <g data-dx="world">${keys.map((k, ci) => `<text x="${16 + ci * (W + GX) + W / 2}" y="18" text-anchor="middle" class="kg-colh">${esc(colTitle(k))}</text>`).join('')}
      ${edges.map((e, i) => { const a = pos.get(e.to), b = pos.get(e.from); if (!a || !b) return ''; const m = mandatory(e), mid = { x: (a.x + W + b.x) / 2, y: (a.y + b.y) / 2 + H / 2 };
        return `<g class="kg-edge ${esc(e.status)} ${e.used ? 'validated' : 'suggestion'} ${st.sel?.edge === i ? 'sel' : ''}" data-e="${i}" tabindex="0"><path d="${path(a, b)}" class="kg-hit"/><path d="${path(a, b)}" class="kg-line" marker-end="url(#dx-arrow-${e.used ? 'val' : 'sug'})"/>${m ? `<g transform="translate(${mid.x - 9},${mid.y - 9})"><rect width="18" height="18" rx="9" class="dx-m"/><text x="9" y="13" text-anchor="middle" class="dx-mt">M</text></g>` : ''}<title>${esc(e.to)} is needed by ${esc(e.from)} · ${esc(e.label ?? '')} · ${esc(STATUS_PILL[e.status]?.[1] ?? e.status)}${e.used ? '' : ' (suggestion, not used)'}</title></g>`; }).join('')}
      ${[...pos].map(([id, p]) => { const n = info.get(id) ?? { id }; const title = wrap(n.title ?? '', 27); const owner = n.owner?.role ?? (n.exists === false ? 'Not a project record' : 'Responsible: not established');
        return `<g class="kg-node dx-node ${id === g.start.id ? 'start' : ''} ${st.sel?.node === id ? 'sel' : ''} ${n.exists === false ? 'missing' : ''} kind-${esc(n.kind ?? '')}" data-n="${esc(id)}" tabindex="0" transform="translate(${p.x},${p.y})">
          <rect width="${W}" height="${H}" rx="9"/><rect width="5" height="${H}" rx="2" class="kg-tone ${recTone(n.status)}"/>
          <text x="14" y="19" class="kg-id">${esc(id.length > 18 ? `${id.slice(0, 17)}…` : id)}<tspan class="kg-st ${recTone(n.status)}" dx="8">${esc(String(n.status ?? (n.kind === 'activity' ? 'Activity' : '')).slice(0, 16))}</tspan></text>
          ${title.map((t, i) => `<text x="14" y="${38 + i * 15}" class="kg-sub">${esc(t)}</text>`).join('')}
          <text x="14" y="${H - 9}" class="kg-owner">${esc(owner.length > 30 ? `${owner.slice(0, 29)}…` : owner)}</text><title>${esc(`${id} · ${KIND[n.kind] ?? n.kind ?? ''}${n.title ? ` — ${n.title}` : ''}${n.status ? ` · ${n.status}` : ''} · ${owner}`)}</title></g>`; }).join('')}</g></svg>`;
    wire();
    if (fit) zoom('fit'); else apply();
  }
  const apply = () => { const w = host.querySelector('[data-dx="world"]'); if (w) w.setAttribute('transform', `translate(${st.view.x},${st.view.y}) scale(${st.view.k})`); };
  function zoom(how) {
    const svg = host.querySelector('.dx-svg'); if (!svg || !st.size) return;
    const r = svg.getBoundingClientRect();
    if (how === 'fit') {
      const stage = host.querySelector('[data-dx="stage"]'), full = Boolean(document.fullscreenElement);
      const kw = (r.width - 24) / st.size.width;
      // the stage takes the height the graph needs at its width (bounded), so a short chain leaves no empty band
      if (!full) stage.style.height = `${Math.round(Math.max(260, Math.min(window.innerHeight * 0.62, st.size.height * Math.min(1.25, Math.max(0.55, kw)) + 30)))}px`;
      const r2 = svg.getBoundingClientRect();
      const k = Math.min(1.25, Math.max(0.12, Math.min((r2.width - 24) / st.size.width, (r2.height - 20) / st.size.height))); // the whole graph fits; zoom in for detail
      st.view = { k, x: (r2.width - st.size.width * k) / 2, y: Math.max(6, (r2.height - st.size.height * k) / 2) };
    }
    if (how === 'in' || how === 'out') { const f = how === 'in' ? 1.2 : 1 / 1.2, cx = r.width / 2, cy = r.height / 2; st.view = { k: st.view.k * f, x: cx - (cx - st.view.x) * f, y: cy - (cy - st.view.y) * f }; }
    apply();
  }
  function wire() {
    const svg = host.querySelector('.dx-svg'); if (!svg) return;
    let drag = null;
    svg.addEventListener('pointerdown', e => { if (e.target.closest('[data-n], [data-e]')) return; drag = { x: e.clientX, y: e.clientY, vx: st.view.x, vy: st.view.y }; svg.setPointerCapture?.(e.pointerId); svg.classList.add('panning'); });
    svg.addEventListener('pointermove', e => { if (!drag) return; st.view.x = drag.vx + e.clientX - drag.x; st.view.y = drag.vy + e.clientY - drag.y; apply(); });
    svg.addEventListener('pointerup', () => { drag = null; svg.classList.remove('panning'); });
    svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(), f = e.deltaY < 0 ? 1.12 : 1 / 1.12, cx = e.clientX - r.left, cy = e.clientY - r.top; st.view = { k: Math.min(3, Math.max(0.25, st.view.k * f)), x: cx - (cx - st.view.x) * f, y: cy - (cy - st.view.y) * f }; apply(); }, { passive: false });
  }

  function summary() {
    const g = st.g, down = g.downstream, start = g.start;
    const used = down.edges.filter(e => VALIDATED.has(e.status)), sugg = [...down.edges, ...g.upstream.edges].filter(e => !VALIDATED.has(e.status));
    const direct = down.edges.filter(e => e.to === start.id);
    const acts = down.nodes.filter(n => n.kind === 'activity');
    const mand = used.filter(e => mandatory(e) && acts.some(a => a.id === e.from));
    const metric = (label, value, tone = '') => `<div class="dx-metric ${tone}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
    const r = g.responsibility;
    const providers = [...new Set([...(r?.providers ?? []), ...(r?.responsible ?? [])].map(x => x.role))].slice(0, 2);
    const receivers = [...new Set((r?.receivers ?? []).map(x => x.role))].slice(0, 3);
    const needers = direct.map(e => down.nodes.find(n => n.id === e.from)).filter(Boolean);
    $('[data-dx="sum"]').innerHTML = `<div class="dx-head"><b>${esc(start.id)}</b> ${esc(start.title ?? '')} <span class="pi-small pi-muted">${esc(KIND[start.kind] ?? start.kind)}</span></div>
      <div class="dx-metrics">${metric('Status', start.status ?? 'not recorded', recTone(start.status))}${metric('Direct downstream', direct.length)}${metric('All downstream (bounded)', down.nodes.length)}${metric('Construction activities', acts.length)}${metric('Mandatory blockers (used links)', mand.length, mand.length ? 'bad' : '')}${metric('Need confirmation', sugg.length, sugg.length ? 'warn' : '')}</div>
      <p class="dx-explain">${esc(start.title ?? start.id)} is <b>${esc(String(start.status ?? 'of unknown status').toLowerCase())}</b>.
        ${providers.length ? `Expected from ${esc(providers.join(' / '))}.` : 'No provider is established by the project documents.'}
        ${needers.length ? `Needed directly by ${esc(needers.map(n => `${n.id}${n.title ? ` (${n.title})` : ''}`).slice(0, 3).join(', '))}${receivers.length ? `; receivers ${esc(receivers.join(', '))}` : ''}.` : 'Nothing documented depends on it directly.'}
        ${acts.length ? `Downstream construction work: ${esc(acts.map(a => a.id).join(', '))}${mand.length ? ` (${mand.length} through a mandatory readiness gate)` : ''}; no delay is calculated.` : ''}
        ${sugg.length ? `<span class="pi-text-warn">${sugg.length} relationship${sugg.length === 1 ? '' : 's'} on this path ${sugg.length === 1 ? 'is a suggestion' : 'are suggestions'}, awaiting confirmation: not treated as dependencies.</span>` : 'Every relationship shown is a used (documented, imported or confirmed) relationship.'}</p>`;
  }
  function detail() {
    const el = $('[data-dx="detail"]');
    if (!st.sel) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    if (st.sel.edge !== undefined) {
      const e = st.edges[st.sel.edge];
      el.innerHTML = `<div class="dx-dhead"><b>${esc(e.to)} → ${esc(e.from)}</b><span class="pi-small pi-muted">${esc(e.to)} is needed by ${esc(e.from)}</span><button type="button" class="pi-icon-btn" data-dx-close aria-label="Close">${icon('close', 15)}</button></div>
        <dl class="pi-dl dx-dl"><dt>Relationship</dt><dd>${esc(e.label ?? 'depends on')}</dd><dt>Validation</dt><dd>${pill(e.used ? 'ok' : 'warn', STATUS_PILL[e.status]?.[1] ?? e.status)} ${e.used ? 'used by the engines' : 'suggestion: shown, never used'}</dd><dt>Source</dt><dd>${esc(e.source ?? '—')}</dd>
          <dt>Mandatory for readiness</dt><dd>${mandatory(e) ? 'Yes: a mandatory gate of the activity\'s prerequisites' : 'No (not a readiness gate)'}</dd></dl>
        ${e.evidence?.length ? `<details class="kg-fold"><summary>Source evidence (${e.evidence.length})</summary>${evidenceList(e.evidence)}</details>` : '<p class="pi-small pi-muted">No document excerpt is stored for this relationship (register field or engine link).</p>'}`;
      return;
    }
    const g = st.g, id = st.sel.node;
    const n = [g.start, ...g.upstream.nodes, ...g.downstream.nodes].find(x => x.id === id) ?? { id };
    el.innerHTML = `<div class="dx-dhead"><b>${esc(id)}</b><span>${esc(n.title ?? '')}</span>${n.status ? pill(recTone(n.status), n.status) : ''}<span class="pi-small pi-muted">${esc(KIND[n.kind] ?? '')}${n.owner?.role ? ` · ${esc(n.owner.role)}` : ''}</span><button type="button" class="pi-icon-btn" data-dx-close aria-label="Close">${icon('close', 15)}</button></div>
      <div class="pi-actions">${id !== g.start.id ? `<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-refocus="${esc(id)}">${icon('graph', 14)} Refocus on ${esc(id)}</button>` : ''}
        ${n.exists !== false ? `<button type="button" class="pi-btn pi-btn-sm" data-inv="${esc(id)}">${icon('search', 14)} Investigate</button>` : ''}
        ${['designInput', 'deliverable', 'review'].includes(n.kind) ? `<button type="button" class="pi-btn pi-btn-sm" data-dx-draft="${esc(id)}">${icon('mail', 14)} Draft information request</button>` : ''}
        <button type="button" class="pi-btn pi-btn-sm" data-ask="${esc(id)}">${icon('spark', 14)} Ask the Twin</button></div>`;
  }

  async function investigate(id) {
    const n = [st.g.start, ...st.g.upstream.nodes, ...st.g.downstream.nodes].find(x => x.id === id);
    st.ws ??= mountWorkspace({ host: document.createElement('div'), app, headless: true, returnSection: new URLSearchParams(location.search).get('section') ?? 'knowledge' });
    const ok = n?.kind ? await st.ws.investigate(`WI-${n.kind}-${id}`) : false;
    if (!ok) { if (n?.kind === 'activity') app.go('readiness', { tab: 'investigation', activity: id }); else drawer.open({ title: id, body: `<p class="pi-small">${esc(n?.title ?? '')}</p><p class="pi-small pi-muted">This record is not a work item of this perspective (nothing outstanding for it).</p>` }); }
  }

  // ---------------------------------------------------------------- events
  const listEl = () => $('[data-dx="list"]');
  function search(q) {
    const s = q.trim().toLowerCase();
    const hits = st.items.filter(x => !s || `${x.id} ${x.title ?? ''} ${x.discipline ?? ''} ${x.type ?? ''} ${KIND[x.kind] ?? x.kind}`.toLowerCase().includes(s))
      .sort((a, b) => (/missing|not submitted|incomplete/i.test(b.status ?? '') - /missing|not submitted|incomplete/i.test(a.status ?? '')) || a.id.localeCompare(b.id)).slice(0, 12);
    listEl().innerHTML = hits.length ? hits.map(x => `<button type="button" data-pick="${esc(x.id)}"><b>${esc(x.title ?? x.id)}</b><small>${esc(x.id)} · ${esc(KIND[x.kind] ?? x.kind)}${x.discipline ? ` · ${esc(x.discipline)}` : ''}${x.status ? ` · ${esc(x.status)}` : ''}</small></button>`).join('') : '<p class="pi-small pi-muted">No matching record.</p>';
    listEl().hidden = false;
  }
  host.addEventListener('input', e => { if (e.target.matches('[data-dx="q"]')) search(e.target.value); });
  host.addEventListener('focusin', e => { if (e.target.matches('[data-dx="q"]')) { e.target.select(); search(''); } });
  host.addEventListener('keydown', e => {
    if (e.target.matches('[data-dx="q"]') && e.key === 'Enter') { const b = listEl().querySelector('[data-pick]'); if (b) b.click(); }
    if (e.target.matches('[data-dx="q"]') && e.key === 'Escape') listEl().hidden = true;
    const n = e.target.closest?.('[data-n], [data-e]'); if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); n.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });
  document.addEventListener('mousedown', outside);
  function outside(e) { if (!host.querySelector('.dx-pick')?.contains(e.target)) { const l = listEl(); if (l) l.hidden = true; } }
  host.addEventListener('click', e => {
    const t = e.target.closest('button, [data-n], [data-e], input');
    if (!t) return;
    if (t.dataset.pick) { listEl().hidden = true; return void focus(t.dataset.pick); }
    if (t.dataset.dir) { st.dir = t.dataset.dir; host.querySelectorAll('[data-dir]').forEach(b => b.setAttribute('aria-pressed', String(b === t))); st.sel = null; draw({ fit: true }); return detail(); }
    if (t.dataset.show) { st.show[t.dataset.show] = t.checked; st.sel = null; draw({ fit: true }); return detail(); }
    if (t.dataset.zoom) {
      if (t.dataset.zoom === 'reset') { st.dir = 'both'; st.show = { validated: true, suggested: true }; host.querySelectorAll('[data-dir]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dir === 'both'))); host.querySelectorAll('[data-show]').forEach(c => { c.checked = true; }); st.view = { x: 0, y: 0, k: 1 }; st.sel = null; draw(); return detail(); }
      if (t.dataset.zoom === 'full') { const box = host.querySelector('.dx'); if (document.fullscreenElement) void document.exitFullscreen(); else void box.requestFullscreen?.().then(() => setTimeout(() => zoom('fit'), 150)); return; }
      return zoom(t.dataset.zoom);
    }
    if (t.dataset.n) { st.sel = { node: t.dataset.n }; draw(); return detail(); }
    if (t.dataset.e !== undefined) { st.sel = { edge: Number(t.dataset.e) }; draw(); return detail(); }
    if (t.dataset.dxClose !== undefined) { st.sel = null; draw(); return detail(); }
    if (t.dataset.refocus) return void focus(t.dataset.refocus);
    if (t.dataset.inv) return void investigate(t.dataset.inv);
    if (t.dataset.dxDraft) return void openDraftEditor(drawer, t.dataset.dxDraft);
    if (t.dataset.ask) { app.askTwin?.open(); return void app.askTwin?.ask(`What depends on ${t.dataset.ask}, and which of those relationships are not yet confirmed?`); }
    return undefined;
  });
  const onFull = () => setTimeout(() => zoom('fit'), 150);
  document.addEventListener('fullscreenchange', onFull);
  void loadList();
  return { focus: id => focus(id), destroy() { st.disposed = true; drawer.close(); st.ws?.destroy(); document.removeEventListener('mousedown', outside); document.removeEventListener('fullscreenchange', onFull); } };
}
