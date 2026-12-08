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
import './views.css';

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
  const st = { view: VIEWS.some(v => v[0] === params.get('view')) ? params.get('view') : 'all', data: null, q: '', disposed: false, seq: 0 };
  const ctx = app.assessment;
  const drawer = createDrawer();
  host.innerHTML = `<section class="pi-page pi-page-fill del">
    <header class="pi-pagehead"><div><h1>Information Delivery</h1><div class="pi-pagehead-meta" data-del="meta">MIDP deliverables against site need dates</div></div>
      <div class="pi-pagehead-actions"><button type="button" class="pi-btn" data-go-map>${icon('link', 17)} Deliverable mapping</button></div></header>
    <div class="pi-ctxbar-host" data-del="ctx"></div>
    <div data-del="kpis"></div>
    <section class="pi-panel del-progress"><div class="pi-panel-body" style="padding:12px 16px" data-del="progress"></div></section>
    <section class="pi-panel del-table"><header class="pi-panel-head"><div data-del="views"></div>
      <div class="pi-panel-actions"><label class="pi-search">${icon('search', 16)}<input type="search" placeholder="Search deliverables" data-ctl="q"></label></div></header>
      <div class="pi-panel-body flush pi-panel-scroll" data-del="rows">${loadingState()}</div></section>
  </section>`;
  const $ = sel => host.querySelector(sel);
  // Deliverables have a discipline but no level, zone, owner or activity status: only the discipline filter applies here.
  const toolbar = ctx ? mountAssessmentToolbar($('[data-del="ctx"]'), ctx, { filters: ['discipline'] }) : null;

  function counts(d) { return Object.fromEntries(VIEWS.map(([id, , fn]) => [id, d.deliverables.filter(fn).length])); }
  function renderTop() {
    const d = st.data, c = counts(d);
    $('[data-del="meta"]').textContent = `${d.total} MIDP deliverables${d.context.filters?.discipline ? ` (${d.context.filters.discipline})` : ''} · ${windowText(d.context)} · as of ${day(d.assessmentDate)} · ${d.acc?.linked ? `ACC inventory read ${fmtTime(d.inventoryAt)}` : 'no ACC project linked'}`;
    $('[data-del="kpis"]').innerHTML = kpiCards([
      { label: 'Expected deliverables', value: d.total, icon: 'assignment', tip: 'Every deliverable in the imported MIDP.', action: 'all', pressed: st.view === 'all' },
      { label: 'Missing submissions', value: c.missing, tone: 'bad', icon: 'block', tip: 'Not submitted, or returned by the reviewer.', action: 'missing', pressed: st.view === 'missing' },
      { label: 'Pending approvals', value: c.pending, tone: 'warn', icon: 'warning', tip: 'Submitted or under review; no decision recorded yet.', action: 'pending', pressed: st.view === 'pending' },
      { label: 'Authorised', value: c.authorised, tone: 'ok', icon: 'check', tip: 'Approved by a reviewer, or accepted in the MIDP, for the intended use.', action: 'authorised', pressed: st.view === 'authorised' },
      { label: 'Unknown authorisation', value: c.unknown, tone: 'unk', icon: 'info', tip: 'A file exists in ACC or a revision is superseded, but no review or acceptance evidence. Never treated as authorised.', action: 'unknown', pressed: st.view === 'unknown' },
    ], { compact: true });
    $('[data-del="progress"]').innerHTML = `<div class="pi-row"><b class="pi-small" style="white-space:nowrap">Delivery progress</b><div class="pi-grow">${distributionBar(PROGRESS.map(([k, label, color]) => ({ value: d.progress[k] ?? 0, color, label })))}</div></div>`;
    $('[data-del="views"]').innerHTML = segmented(VIEWS.map(([id, label]) => [id, label, c[id]]), st.view, 'data-view');
  }
  function renderRows() {
    const fn = VIEWS.find(v => v[0] === st.view)[2];
    const rows = st.data.deliverables.filter(fn).filter(d => !st.q || `${d.id} ${d.title} ${d.documentNumber ?? ''} ${d.owner ?? ''} ${d.team}`.toLowerCase().includes(st.q));
    $('[data-del="rows"]').innerHTML = rows.length ? `<table class="pi-table pi-table-click"><thead><tr><th>Deliverable</th><th>Discipline</th><th>Site need</th><th>Owner</th><th>Delivery status</th><th>Affected activities</th></tr></thead><tbody>
      ${rows.map(d => `<tr data-deliverable="${esc(d.id)}" class="${TONE[d.state] === 'bad' ? 'row-bad' : TONE[d.state] === 'warn' ? 'row-warn' : ''}">
        <td><div class="pi-cell-2"><span><span class="pi-id">${esc(d.id)}</span> ${esc(d.title)}</span><small>${esc([d.documentNumber, d.requiredRevision].filter(Boolean).join(' ') || d.type)}</small></div></td>
        <td>${esc(d.discipline)}</td><td>${day(d.siteNeedDate)}</td><td class="pi-ellipsis" title="${esc(d.owner ?? d.team)}">${esc(d.owner ?? d.team)}</td>
        <td>${pill(TONE[d.state] ?? 'unk', d.label)}</td>
        <td>${d.relatedActivities.map(id => `<button type="button" class="pi-btn pi-btn-sm del-act" data-activity="${esc(id)}">${esc(id)}</button>`).join(' ') || '<span class="pi-muted">—</span>'}</td></tr>`).join('')}</tbody></table>`
      : emptyState({ icon: 'check', title: 'Nothing in this view', text: st.q ? 'No deliverable matches the search.' : 'No deliverables are in this state.' });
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
  host.addEventListener('click', event => {
    const t = event.target.closest('button, tr[data-deliverable]');
    if (!t) return;
    if (t.dataset.view) return setView(t.dataset.view);
    if (t.dataset.kpi) return setView(t.dataset.kpi);
    if (t.dataset.activity) { event.stopPropagation(); return app.go('intelligence', { tab: 'investigation', activity: t.dataset.activity }); }
    if (t.dataset.deliverable) return open(st.data.deliverables.find(d => d.id === t.dataset.deliverable));
    if (t.dataset.goMap !== undefined) return app.go('data', { tab: 'deliverables', focus: t.dataset.goMap ? `del-${t.dataset.goMap}` : undefined });
    if (t.dataset.goImports !== undefined) return app.go('data', { tab: 'imports' });
  });
  document.addEventListener('click', drawerClick);
  function drawerClick(event) {
    const t = event.target.closest('.pi-drawer [data-go-map]');
    if (t) { drawer.close(); app.go('data', { tab: 'deliverables', focus: `del-${t.dataset.goMap}` }); }
  }
  host.addEventListener('input', event => { if (event.target.dataset.ctl === 'q') { st.q = event.target.value.toLowerCase(); renderRows(); } });
  return { destroy() { st.disposed = true; off(); toolbar?.destroy(); drawer.close(); document.removeEventListener('click', drawerClick); } };
}
