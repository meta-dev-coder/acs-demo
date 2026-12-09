/**
 * Information Delivery: the one canonical MIDP view.
 *
 * Five definitions at the top (calculated from the reconciliation, each a filter), a delivery progress bar, focused
 * views, and a table of deliverables with site need date, owner, delivery status and affected activities. Revision
 * history, provenance, ACC links and recovery details open in the detail drawer.
 */
import { piRequest } from '../ui/api.js';
import { esc, fmtTime, icon } from '../ui/dom.js';
import { mountAssessmentToolbar, windowText } from '../ui/assessmentContext.js';
import { appendEvidence } from '../ui/evidence.js';
import { createDrawer, day, dayShort, distributionBar, emptyState, errorState, kpiCards, loadingState, pill, segmented, sourceChip } from '../ui/components.js';
import { health as healthOf, lifecycle as lifecycleOf, dimPill } from '../ui/deliveryDims.js';
import { mountWorkspace } from './workspace.js';
import './views.css';
import './overview.css';

const TONE = { authorised: 'ok', under_review: 'warn', submitted: 'warn', expected: 'bad', returned: 'bad', superseded: 'unk', authorisation_unknown: 'unk' };
const PROGRESS = [['complete', 'Authorised', '#3a9d55'], ['on_track', 'On track', '#5b8def'], ['at_risk', 'At risk', '#e3a008'], ['late', 'Missing / late', '#d93a32'], ['unknown', 'Authorisation unknown', '#9aa3ad']];
const VIEWS = [
  ['all', 'All', () => true],
  ['missing', 'Missing', d => d.state === 'expected' || d.state === 'returned'],
  ['pending', 'Pending review', d => d.state === 'under_review' || d.state === 'submitted'],
  ['authorised', 'Authorised', d => d.state === 'authorised'],
  ['unknown', 'Unknown', d => d.state === 'authorisation_unknown' || d.state === 'superseded'],
];

export function mountDelivery({ host, app }) {
  const params = new URLSearchParams(location.search);
  const st = { view: VIEWS.some(v => v[0] === params.get('view')) ? params.get('view') : 'all', data: null, q: '', disposed: false, seq: 0, health: '', resp: '', type: params.get('ftype') ?? (app.role?.id === 'bim-manager' ? 'Model' : ''), sort: null, ws: null };
  /** The BIM Manager starts on model deliverables (the same register and summaries; every authorised deliverable stays one click away). */
  const modelDefault = app.role?.id === 'bim-manager';
  const ctx = app.assessment;
  const drawer = createDrawer();
  host.innerHTML = `<section class="pi-page pi-page-fill del">
    <header class="pi-pagehead"><div><h1>Information Delivery</h1><div class="pi-pagehead-meta" data-del="meta">MIDP deliverables against site need dates</div></div>
      <div class="pi-pagehead-actions"><button type="button" class="pi-btn pi-btn-sm" data-go-map>${icon('link', 16)} Deliverable mapping</button></div></header>
    <div class="pi-ctxbar-host" data-del="ctx"></div>
    <section class="pi-panel del-summary"><div class="pi-panel-body" data-del="progress"></div></section>
    <section class="pi-panel del-table"><header class="pi-panel-head"><div data-del="views"></div>
      <div class="pi-panel-actions"><label class="pi-search">${icon('search', 16)}<input type="search" placeholder="Search deliverables" data-ctl="q"></label></div></header>
      <div class="pi-panel-body flush pi-panel-scroll" data-del="rows">${loadingState()}</div></section>
  </section>`;
  const $ = sel => host.querySelector(sel);
  // Deliverables have a discipline but no level, zone, owner or activity status: only the discipline filter applies here.
  const toolbar = ctx ? mountAssessmentToolbar($('[data-del="ctx"]'), ctx, { filters: ['discipline'] }) : null;

  function counts(d) { return Object.fromEntries(VIEWS.map(([id, , fn]) => [id, d.deliverables.filter(fn).length])); }
  /** Two SEPARATE summaries of the same deliverables: lifecycle (submitted, reviewed, authorised) and health (available when needed). */
  const LIFE = [['authorised', 'Authorised', '#3a9d55', d => d.state === 'authorised'], ['pending', 'Submitted / under review', '#e3a008', d => d.state === 'under_review' || d.state === 'submitted'], ['missing', 'Not submitted / returned', '#d93a32', d => d.state === 'expected' || d.state === 'returned'], ['unknown', 'Unknown', '#9aa3ad', d => d.state === 'authorisation_unknown' || d.state === 'superseded']];
  const HEALTH = [['complete', 'Complete', '#3a9d55'], ['on_track', 'On track', '#5b8def'], ['due_today', 'Due today', '#e3a008'], ['forecast_late', 'Forecast late', '#e3a008'], ['at_risk', 'At risk', '#e3a008'], ['overdue', 'Overdue', '#d93a32'], ['late', 'Missing / late', '#d93a32'], ['unknown', 'Insufficient evidence', '#9aa3ad']];
  const hk = d => healthOf(d, st.data.assessmentDate).key;
  function renderTop() {
    const d = st.data, n = d.deliverables.length;
    $('[data-del="meta"]').textContent = `${d.total} MIDP deliverables${d.context.filters?.discipline ? ` (${d.context.filters.discipline})` : ''} · ${windowText(d.context)} · as of ${day(d.assessmentDate)} · ${d.acc?.linked ? `ACC inventory read ${fmtTime(d.inventoryAt)}` : 'not linked to ACC'}`;
    const bar = (title, note, parts, attr, on) => `<div class="del-dim"><div class="del-dim-head"><b>${title}</b><span class="pi-small pi-muted">${note}</span></div>
      <div class="del-bar">${parts.filter(p => p.value).map(p => `<button type="button" ${attr}="${p.key}" class="${on === p.key ? 'on' : ''}" style="flex:${p.value};background:${p.color}" title="${esc(p.label)}: ${p.value} — click to filter">${p.value}</button>`).join('')}</div>
      <div class="del-legend">${parts.map(p => `<button type="button" ${attr}="${p.key}" class="${on === p.key ? 'on' : ''}"><i style="background:${p.color}"></i>${esc(p.label)} <b>${p.value}</b></button>`).join('')}</div></div>`;
    const life = LIFE.map(([key, label, color, fn]) => ({ key, label, color, value: d.deliverables.filter(fn).length }));
    const hc = {}; for (const x of d.deliverables) hc[hk(x)] = (hc[hk(x)] ?? 0) + 1;
    const hl = HEALTH.map(([key, label, color]) => ({ key, label, color, value: hc[key] ?? 0 })).filter(p => p.value || ['complete', 'on_track', 'at_risk'].includes(p.key));
    $('[data-del="progress"]').innerHTML = `${bar('Delivery lifecycle', `submitted, reviewed and authorised · of ${n} deliverables`, life, 'data-life', st.view)}${bar('Delivery health', `available when needed · of the same ${n} · dates as of ${day(d.assessmentDate)}`, hl, 'data-health', st.health)}`;
  }
  function renderRows() {
    const d0 = st.data;
    const fn = VIEWS.find(v => v[0] === st.view)?.[2] ?? (() => true);
    const resp = x => x.owner ?? x.team ?? '';
    let rows = d0.deliverables.filter(fn).filter(d => !st.health || hk(d) === st.health).filter(d => !st.resp || resp(d) === st.resp).filter(d => !st.type || d.type === st.type)
      .filter(d => !st.q || `${d.id} ${d.title} ${d.documentNumber ?? ''} ${d.owner ?? ''} ${d.team} ${d.type} ${d.discipline}`.toLowerCase().includes(st.q));
    if (st.sort) { const k = st.sort.key === 'due' ? 'dueDate' : 'siteNeedDate'; rows = [...rows].sort((a, b) => String(a[k] ?? '9999').localeCompare(String(b[k] ?? '9999')) * st.sort.dir); }
    const opts = (vals, cur, label, attr) => `<select ${attr} aria-label="${label}"><option value="">${label}</option>${[...new Set(vals)].filter(Boolean).sort().map(v => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
    $('[data-del="views"]').innerHTML = `${segmented(VIEWS.map(([id, label]) => [id, label, d0.deliverables.filter(VIEWS.find(v => v[0] === id)[2]).length]), st.view, 'data-view')}
      ${opts(d0.deliverables.map(resp), st.resp, 'All responsible roles', 'data-fresp')}${opts(d0.deliverables.map(x => x.type), st.type, 'All information types', 'data-ftype')}
      ${st.health ? `<button type="button" class="ov-chip" data-health="${st.health}">Health: ${esc(HEALTH.find(h => h[0] === st.health)?.[1] ?? st.health)} ${icon('close', 12)}</button>` : ''}<span class="pi-small pi-muted del-scope">${rows.length} of ${d0.deliverables.length}${modelDefault && st.type === 'Model' ? ' · model deliverables (BIM Manager default) · <button type="button" class="pi-link" data-alltypes>Show all deliverables</button>' : ''}</span>`;
    const th = (k, label) => `<th><button type="button" class="ws-sort" data-sort="${k}">${label}${st.sort?.key === k ? (st.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
    $('[data-del="rows"]').innerHTML = rows.length ? `<table class="pi-table pi-table-click del-reg"><thead><tr><th>Deliverable</th><th>Type</th><th>Discipline</th>${th('due', 'Submission due')}${th('site', 'Site need')}<th>Revision</th><th>Delivery status</th><th>Health</th><th>Responsible</th><th></th></tr></thead><tbody>
      ${rows.map(d => `<tr data-deliverable="${esc(d.id)}" tabindex="0">
        <td><div class="pi-cell-2"><span><span class="pi-id">${esc(d.id)}</span> ${esc(d.title)}</span><small>${esc(d.documentNumber ?? '')}</small></div></td>
        <td class="pi-small">${esc(d.type ?? '')}</td><td class="pi-small">${esc(d.discipline ?? '')}</td><td>${d.dueDate ? dayShort(d.dueDate) : '<span class="pi-muted">—</span>'}</td><td>${d.siteNeedDate ? dayShort(d.siteNeedDate) : '<span class="pi-muted">—</span>'}</td>
        <td class="pi-small">${esc(d.currentReview?.revision ?? d.requiredRevision ?? '—')}</td><td>${dimPill(lifecycleOf(d))}</td><td>${dimPill(healthOf(d, d0.assessmentDate))}</td>
        <td class="pi-small pi-ellipsis" title="${esc(resp(d))}">${esc(resp(d))}</td><td class="ws-td-view"><button type="button" class="pi-btn pi-btn-sm" data-dview="${esc(d.id)}" aria-label="View ${esc(d.id)}">View</button></td></tr>`).join('')}</tbody></table>`
      : emptyState({ icon: 'check', title: 'Nothing matches', text: 'No deliverable matches the filters or the search.' });
  }
  /** The shared investigation modal (My Workspace's), for any deliverable of the register. */
  async function investigate(id) {
    st.ws ??= mountWorkspace({ host: document.createElement('div'), app, headless: true, returnSection: 'delivery' });
    const ok = await st.ws.investigate(`WI-deliverable-${id}`);
    if (!ok) open(st.data.deliverables.find(d => d.id === id));
  }
  function open(d) {
    const fm = d.fileMapping;
    const el = drawer.open({ title: `${d.id} · ${d.title}`, subtitle: `${d.type} · ${d.discipline}`, body: `
      <div class="pi-row" style="margin-bottom:12px">${pill(TONE[d.state] ?? 'unk', d.label, { small: false })} ${sourceChip(d.provenance)}</div>
      ${d.note ? `<p class="pi-alert pi-tone-warn">${esc(d.note)}</p>` : ''}
      <dl class="pi-dl"><dt>Responsible</dt><dd>${esc(d.owner ?? d.team)}</dd><dt>Contractual due</dt><dd>${day(d.dueDate)}</dd><dt>Site need</dt><dd>${day(d.siteNeedDate)}</dd>
        <dt>Promised recovery</dt><dd>${d.promisedDate ? day(d.promisedDate) : '<span class="pi-muted">None committed</span>'}</dd><dt>MIDP acceptance</dt><dd>${esc(d.acceptance)}</dd>
        ${d.dependsOn.length ? `<dt>Depends on</dt><dd>${d.dependsOn.map(esc).join(', ')}</dd>` : ''}
        <dt>Affected activities</dt><dd>${d.relatedActivities.map(esc).join(', ') || '—'}</dd></dl>
      <h4>Revision history</h4>
      ${d.reviews?.length ? `<table class="pi-table"><thead><tr><th>Rev</th><th>Status</th><th>Reviewer</th><th>Decided</th></tr></thead><tbody>${d.reviews.map(r => `<tr><td><b>${esc(r.revision)}</b></td><td>${esc(r.status)}</td><td class="pi-small">${esc(r.reviewer)}</td><td class="pi-small">${r.decidedOn ? dayShort(r.decidedOn) : r.promisedDecisionDate ? `promised ${dayShort(r.promisedDecisionDate)}` : '—'}</td></tr>`).join('')}</tbody></table>
        ${d.reviews.filter(r => r.supersededRecipients).map(r => `<p class="pi-small" style="margin:8px 0 0">${esc(r.revision)} supersedes ${esc(r.supersedes ?? '—')}: recipients ${esc(r.supersededRecipients)} · replacement acknowledged: <b>${esc(r.acknowledgement ?? '—')}</b></p>`).join('')}`
        : '<p class="pi-muted">No review record.</p>'}
      <h4>Evidence</h4><ul class="pi-list">${d.evidence.map(e => `<li><span>${esc(e.text)}</span>${sourceChip(e.provenance ?? 'UNKNOWN')}</li>`).join('') || '<li><span class="pi-muted">None</span></li>'}</ul>
      <h4>ACC file</h4>
      ${fm ? `<dl class="pi-dl"><dt>File</dt><dd>${esc(fm.itemName)}</dd><dt>Latest version</dt><dd>V${esc(fm.versionNumber ?? '?')} · ${esc(fm.cdeState ?? '')}</dd><dt>Confirmed</dt><dd>${esc(fm.confirmedBy ?? '—')} · ${esc(fmtTime(fm.confirmedAt))}</dd></dl>
        ${fm.webViewUrl ? `<div class="pi-actions"><a class="pi-btn pi-btn-sm" href="${esc(fm.webViewUrl)}" target="_blank" rel="noopener noreferrer">${icon('open', 16)} Open in ACC</a></div>` : ''}`
        : `<p class="pi-muted pi-small">${d.suggestions.length ? `${d.suggestions.length} possible ACC file match(es), not confirmed.` : 'Not in ACC.'} The latest ACC version is never treated as authorised.</p>`}
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-go-map="${esc(d.id)}">${icon('link', 16)} Manage mapping</button></div>
      <h4>Source</h4><dl class="pi-dl"><dt>Register</dt><dd>${esc(d.source.fileName ?? '—')}${d.source.row ? `, row ${d.source.row}` : ''}</dd><dt>Imported</dt><dd>${esc(fmtTime(d.source.importedAt))}</dd></dl>` });
    if (app.project?.fixture === 'vtt') void appendEvidence(el.querySelector('.pi-drawer-body') ?? el, 'deliverable', d.id);
  }

  async function load() {
    const mine = ++st.seq;
    let data;
    try { data = await piRequest(`/intel/delivery${ctx ? ctx.query({ without: ['level', 'zone', 'owner', 'status'] }) : ''}`); } catch (error) {
      if (st.disposed || mine !== st.seq) return;
      toolbar?.error(error.message);
      $('[data-del="rows"]').innerHTML = errorState(error); return;
    }
    if (st.disposed || mine !== st.seq) return;
    st.data = data;
    toolbar?.error(''); toolbar?.update(data);
    if (!st.data.total) {
      $('[data-del="rows"]').innerHTML = emptyState({ icon: 'upload', title: 'No MIDP imported', text: 'Import the MIDP register to see expected deliverables.', actions: '<button type="button" class="pi-btn pi-btn-primary pi-btn-sm" data-go-imports>Import registers</button>' });
      return;
    }
    renderTop(); renderRows();
  }
  const off = ctx ? ctx.onChange(() => { void load(); }) : () => {};
  void load();

  const setView = view => { st.view = view; const p = new URLSearchParams(location.search); p.set('view', view); history.replaceState(null, '', `?${p}`); renderTop(); renderRows(); };
  host.addEventListener('click', event => { if (st.disposed) return;
    const t = event.target.closest('button, tr[data-deliverable]');
    if (!t) return;
    if (t.dataset.alltypes !== undefined) { st.type = ''; return renderRows(); }
    if (t.dataset.view) return setView(t.dataset.view);
    if (t.dataset.kpi) return setView(t.dataset.kpi);
    if (t.dataset.life) return setView(st.view === t.dataset.life ? 'all' : t.dataset.life);
    if (t.dataset.health) { st.health = st.health === t.dataset.health ? '' : t.dataset.health; renderTop(); return renderRows(); }
    if (t.dataset.sort) { const k = t.dataset.sort; st.sort = st.sort?.key === k ? (st.sort.dir > 0 ? { key: k, dir: -1 } : null) : { key: k, dir: 1 }; return renderRows(); }
    if (t.dataset.dview) { event.stopPropagation(); return void investigate(t.dataset.dview); }
    if (t.dataset.activity) { event.stopPropagation(); return app.go('intelligence', { tab: 'investigation', activity: t.dataset.activity }); }
    if (t.dataset.deliverable) return void investigate(t.dataset.deliverable);
    if (t.dataset.goMap !== undefined) return app.go('data', { tab: 'deliverables', focus: t.dataset.goMap ? `del-${t.dataset.goMap}` : undefined });
    if (t.dataset.goImports !== undefined) return app.go('data', { tab: 'imports' });
  });
  document.addEventListener('click', drawerClick);
  function drawerClick(event) {
    const t = event.target.closest('.pi-drawer [data-go-map]');
    if (t) { drawer.close(); app.go('data', { tab: 'deliverables', focus: `del-${t.dataset.goMap}` }); }
  }
  host.addEventListener('input', event => { if (st.disposed) return; if (event.target.dataset.ctl === 'q') { st.q = event.target.value.toLowerCase(); renderRows(); } });
  host.addEventListener('change', event => { if (st.disposed) return; const t = event.target; if (t.matches('[data-fresp]')) { st.resp = t.value; renderRows(); } if (t.matches('[data-ftype]')) { st.type = t.value; renderRows(); } });
  host.addEventListener('keydown', event => { if (st.disposed) return; const r = event.target.closest('tr[data-deliverable]'); if (r && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); void investigate(r.dataset.deliverable); } });
  return { destroy() { st.disposed = true; off(); toolbar?.destroy(); drawer.close(); st.ws?.destroy(); document.removeEventListener('click', drawerClick); } };
}
