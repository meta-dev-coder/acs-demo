/**
 * Project Overview: what is happening across the project, with the federated model as the primary visual.
 *
 *   compact header (project · assessment · window · demo tag; Open look-ahead; administrative actions under More)
 *   ONE assessment and filter toolbar (date, horizon, discipline, floor, readiness; zone and owner under More filters),
 *   active filters with individual removal, Reset all and the filtered scope ("1 of 24 activities")
 *   four KPIs (of the filtered activities) · viewer (≈65 %) · Needs attention + weekly readiness (≈35 %) · sources footer
 *
 * The model is LINKED to the dashboard filters by default (Project Manager): discipline → the discipline's models (others
 * as translucent context); floor → a section above the reference model's storey of that name (other models are cut
 * geometrically, never matched by storey name unless it is the same name; elevation-only matches are disclosed as
 * unconfirmed); readiness filters → the CONFIRMED elements of the matching activities, coloured by status (≤ 12
 * activities, otherwise the user narrows or locates one). FREE view leaves the model to the user; any manual model change
 * in linked view switches to free view and says so; "Sync with dashboard" links it again. Nothing here changes readiness:
 * every number comes from /intel/overview, every element from the confirmed activity mappings.
 */
import { piRequest } from '../ui/api.js';
import { ago, esc, icon } from '../ui/dom.js';
import { STATUS_COLOR, STATUS_TONE, day, dayShort, emptyState, errorState, loadingState, prioritise, readinessKpis, statusPill } from '../ui/components.js';
import { STATUS_LABEL } from '../model/rules.js';
import { asOfText, mountAssessmentToolbar, windowText } from '../ui/assessmentContext.js';
import { mountViewerPanel, levelLabel } from '../ui/viewerPanel.js';
import { sharedViewer } from '../viewer/sharedViewer.js';
import { mountWorkspace } from './workspace.js';
import { forgetWorkspace } from '../ui/investigationModal.js';
import './views.css';
import './overview.css';
import { floorMatch as sharedFloorMatch } from '../model/floors.js';

const KIND_TAG = { demo: 'Demo scenario', test: 'Test dataset' };
const FILTER_NAME = { discipline: 'Discipline', level: 'Floor', status: 'Readiness', zone: 'Zone', owner: 'Owner' };
/** Dashboard discipline → model disciplines (matched on the project's own model metadata, any codes). */
const DISC_RE = [[/electric/i, /electric|^ele$/i], [/hvac|mechanical|ventilation/i, /hvac|mechanical|ventilation/i], [/plumb|drain|water/i, /plumb|drain|water|sanit/i], [/fire|sprinkler/i, /fire|sprinkler/i], [/architect/i, /architect|^ark$|^arc$/i], [/struct/i, /struct/i]];
const LIST_LIMIT = 6, HIGHLIGHT_LIMIT = 12;
const MODE_KEY = id => `pi.ov.viewMode.${id}`;

export function mountOverview({ host, app }) {
  const project = app.project;
  if (!project) {
    host.innerHTML = `<section class="pi-page"><header class="pi-pagehead"><div><h1>Project Intelligence</h1></div></header>
      <div class="pi-card">${emptyState({ icon: 'dashboard', title: 'No project yet', text: 'Create a project, or load the demonstration or test dataset, in Settings.',
        actions: '<button type="button" class="pi-btn pi-btn-primary pi-btn-sm" data-go="settings">Open Settings</button>' })}</div></section>`;
    const onClick = e => { if (e.target.closest('[data-go]')) app.go('settings'); };
    host.addEventListener('click', onClick);
    return { destroy() { host.removeEventListener('click', onClick); } };
  }
  const linked = project.acc.linked;
  const tag = KIND_TAG[project.kind];
  const ctx = app.assessment;
  const st = { disposed: false, overview: null, seq: 0, sync: 0, mode: localStorage.getItem(MODE_KEY(project.id)) === 'free' ? 'free' : 'linked', week: null, locate: null, mappings: new Map(), lastSig: null, ws: null, note: '' };

  host.innerHTML = `<section class="pi-page ov ov2">
    <header class="ov-head pi-pagehead">
      <div class="ov-title"><h1>${esc(project.name)}</h1><span class="ov-meta pi-pagehead-meta"><span data-ov="date">—</span><span class="sep"></span><span data-ov="window"></span>${tag ? `<span class="pi-prov pi-prov-synthetic_demo ov-demo" tabindex="0" title="${esc(project.disclosure ?? '')}">${esc(tag)}</span>` : ''}</span></div>
      <div class="ov-head-acts">${app.canConfigure && !app.preview ? `<details class="ov-more"><summary class="pi-btn pi-btn-sm" title="Administrative actions">${icon('more', 16)}</summary><div class="ov-more-menu"><button type="button" data-go="data" data-tab="imports">${icon('upload', 15)} Import registers</button><button type="button" data-go="data" data-tab="connections">${icon('link', 15)} Data sources</button></div></details>` : ''}
        <button type="button" class="pi-btn pi-btn-primary pi-btn-sm" data-go="intelligence" data-tab="lookahead">${icon('calendar', 16)} Open look-ahead</button></div>
    </header>
    <div class="ov-bar"><div class="pi-ctxbar-host" data-ov="ctx"></div><div class="ov-chips" data-ov="chips"></div></div>
    <div data-ov="kpis" class="ov-kpis">${readinessKpis(null, { compact: true })}</div>
    <div class="ov-main">
      <section class="pi-panel ov-model">
        <header class="ov-mhead">${linked ? `<div class="pi-seg pi-seg-sm ov-mode" role="radiogroup" aria-label="Model view mode"><button type="button" data-mode="linked" title="The model follows the dashboard filters">${icon('link', 14)} Linked</button><button type="button" data-mode="free" title="Explore the model independently of the filters">${icon('cube', 14)} Free</button></div>
          <span class="ov-models" data-discs></span><span class="ov-mstate" data-ov="mstate"></span>
          <span class="ov-mtools"><button type="button" class="pi-btn pi-btn-sm ov-fit" data-mt="fit" title="Fit the visible model in the viewer">${icon('expand', 14)} Fit view</button><button type="button" class="pi-icon-btn" data-mt="fitsel" title="Fit the highlighted elements" aria-label="Fit selection">${icon('zoom', 16)}</button><button type="button" class="pi-icon-btn" data-mt="restore" title="Show every model, all levels, no section" aria-label="Restore visibility">${icon('eye', 16)}</button><button type="button" class="pi-icon-btn" data-mt="clearhl" title="Clear highlights" aria-label="Clear highlights">${icon('close', 16)}</button><button type="button" class="pi-icon-btn" data-go="models" title="Open in Models &amp; Documents" aria-label="Open in Models and Documents">${icon('open', 16)}</button></span>` : '<b>Federated BIM model</b>'}</header>
        <div class="ov-mnote" data-ov="mnote" hidden></div>
        <div class="pi-panel-body ov-viewer">${linked ? '' : emptyState({ icon: 'cube', title: 'No BIM models for this project', text: app.accNotice(project) })}</div>
      </section>
      <div class="ov-side">
        <section class="pi-panel ov-attn"><header class="pi-panel-head"><h2>Needs attention</h2><span class="pi-small pi-muted" data-ov="attnScope"></span><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-go="intelligence" data-tab="lookahead">View all ${icon('arrow', 14)}</button></header>
          <div class="pi-panel-body flush" data-ov="priority">${loadingState()}</div></section>
        <section class="pi-panel ov-weekly"><header class="pi-panel-head"><h2>Readiness in the look-ahead</h2><span class="pi-small pi-muted">planned starts · not a history</span></header>
          <div class="pi-panel-body" data-ov="timeline">${loadingState()}</div></section>
      </div>
    </div>
    <footer class="ov-sources" data-ov="sources"></footer>
  </section>`;
  const $ = sel => host.querySelector(sel);
  const toolbar = mountAssessmentToolbar($('[data-ov="ctx"]'), ctx, { filters: ['discipline', 'level', 'status'], more: ['zone', 'owner'], reset: false });
  const panel = linked ? mountViewerPanel($('.ov-viewer'), { levels: true, levelsOpen: false, xray: false, footnote: false, onManual: what => manualChange(what) }) : null;
  /**
   * The canvas follows its container (sidebar, Ask the Twin, window, full screen): on a size change it is resized and,
   * unless the user has moved the camera since the last fit, the current context is framed again (instantly). A user's
   * own camera is kept; a filter or context change fits again (syncModel).
   */
  let roTimer = null;
  const ro = panel ? new ResizeObserver(() => { clearTimeout(roTimer); roTimer = setTimeout(async () => {
    const v = await panel.ready.catch(() => null);
    if (!v || st.disposed) return;
    v.viewer.resize();
    if (!st.userCam) { if (st.refit) void st.refit(true); else v.fitView(); }
  }, 90); }) : null;
  if (ro) { ro.observe($('.ov-viewer')); for (const ev of ['pointerdown', 'wheel']) $('.ov-viewer').addEventListener(ev, e => { if (e.target.closest('canvas')) st.userCam = true; }, { passive: true }); }

  // ---------------------------------------------------------------- data
  async function load() {
    const mine = ++st.seq;
    try { st.overview = await piRequest(`/intel/overview${ctx.query()}`); } catch (error) {
      if (st.disposed || mine !== st.seq) return;
      toolbar.error(error.message); $('[data-ov="priority"]').innerHTML = errorState(error); return;
    }
    if (st.disposed || mine !== st.seq) return;
    toolbar.error(''); toolbar.update(st.overview);
    const o = st.overview, c = o.context;
    $('[data-ov="date"]').textContent = asOfText(c);
    $('[data-ov="window"]').textContent = windowText(c).replace(/^Construction look-ahead · /, '');
    if (st.locate && !o.activities.some(a => a.activityId === st.locate)) st.locate = null;
    chips(); kpis(); attention(); weekly();
    void syncModel();
    const shared = linked ? await sharedViewer().ready.catch(() => sharedViewer()) : null;
    if (!st.disposed && mine === st.seq) sources(shared);
  }
  const filtersOn = () => Object.entries(ctx.state.filters ?? {}).filter(([, v]) => v);
  const scoped = () => (st.week ? st.overview.activities.filter(a => a.plannedStart >= st.week.from && a.plannedStart <= st.week.to) : st.overview.activities);

  function chips() {
    const o = st.overview, f = filtersOn();
    const scope = f.length || st.week ? `${scoped().length} of ${o.unfilteredSummary.activities} activities` : `${o.summary.activities} activities`;
    if (!f.length && !st.week) { $('[data-ov="chips"]').innerHTML = ''; return; } // the Activities card states the scope
    $('[data-ov="chips"]').innerHTML = `<span class="ov-scope">${esc(scope)}</span>${f.map(([k, v]) => `<button type="button" class="ov-chip" data-unfilter="${k}" title="Remove this filter">${esc(FILTER_NAME[k] ?? k)}: ${esc(k === 'status' ? STATUS_LABEL[v] ?? v : v)} ${icon('close', 12)}</button>`).join('')}
      ${st.week ? `<button type="button" class="ov-chip" data-unweek title="Remove the week filter">Week: ${esc(dayShort(st.week.from))} – ${esc(dayShort(st.week.to))} ${icon('close', 12)}</button>` : ''}
      ${f.length || st.week ? '<button type="button" class="pi-link ov-resetall" data-resetall>Reset all</button>' : ''}${o.crossDisciplinary?.count && f.length ? `<span class="pi-small pi-muted">${o.crossDisciplinary.count} cross-disciplinary dependencies kept</span>` : ''}`;
  }
  function kpis() {
    const o = st.overview;
    if (!o.recordCount) { $('[data-ov="kpis"]').innerHTML = readinessKpis(null, { compact: true }); return; }
    const c = o.context, filtered = filtersOn().length;
    $('[data-ov="kpis"]').innerHTML = readinessKpis(o.summary, { compact: true, tip: `Activities planned to start ${day(c.windowStart)} – ${day(c.windowEnd)}${filtered ? ' that match the filters; percentages are of these filtered activities' : '; percentages are of all activities in the look-ahead'}. Readiness reflects configured checks only; it is not permission to start work.` });
  }
  const outstanding = a => [a.directBlockerCount ? `<span class="ov-cnt bad">${a.directBlockerCount} blocker${a.directBlockerCount === 1 ? '' : 's'}</span>` : '', a.riskCount ? `<span class="ov-cnt warn">${a.riskCount} risk${a.riskCount === 1 ? '' : 's'}</span>` : '', a.unknownCount && a.status === 'INSUFFICIENT_EVIDENCE' ? `<span class="ov-cnt">${a.unknownCount} unknown</span>` : ''].filter(Boolean).join('');
  function attention() {
    const o = st.overview;
    const el = $('[data-ov="priority"]');
    if (!o.recordCount) { el.innerHTML = emptyState({ icon: 'upload', title: 'No project records', text: 'Import the schedule, MIDP and other registers for this project.' }); return; }
    const all = prioritise(scoped()), list = all.slice(0, LIST_LIMIT);
    $('[data-ov="attnScope"]').textContent = all.length ? `${list.length} of ${all.length}` : '';
    if (!scoped().length) { el.innerHTML = noMatch(); return; }
    if (!list.length) { el.innerHTML = emptyState({ icon: 'check', title: 'Nothing needs attention', text: 'Every matching activity passes its configured checks.' }); return; }
    el.innerHTML = `<ul class="ov-rows">${list.map(a => `<li class="${st.locate === a.activityId ? 'located' : ''}"><button type="button" class="ov-row" data-view="${esc(a.activityId)}" title="Open the investigation">
        <span class="ov-row-main"><b>${esc(a.name)}</b><small>${esc(a.activityId)} · ${esc(dayShort(a.plannedStart))}${a.storey ? ` · ${esc(a.storey)}` : ''}</small></span>
        <span class="ov-row-side">${statusPill(a.status, { small: true })}<span class="ov-row-cnt">${outstanding(a)}</span></span></button>
        ${linked ? `<button type="button" class="pi-icon-btn ov-locate" data-locate="${esc(a.activityId)}" title="Locate ${esc(a.activityId)} in the model" aria-label="Locate ${esc(a.activityId)} in the model">${icon('cube', 15)}</button>` : ''}</li>`).join('')}</ul>`;
  }
  function noMatch() {
    const f = filtersOn();
    return `<div class="ov-empty"><b>No matching activities</b><p>No scheduled activities in this look-ahead match ${f.length || st.week ? 'the current filters' : 'the assessment window'}${f.length ? ` (${esc(f.map(([k, v]) => `${FILTER_NAME[k]}: ${k === 'status' ? STATUS_LABEL[v] ?? v : v}`).join(' · '))})` : ''}${st.week ? ` in the selected week` : ''}. This says nothing about the building itself: geometry on the floor or in the discipline can exist without scheduled work.</p>
      <div class="pi-actions">${f.map(([k]) => `<button type="button" class="pi-btn pi-btn-sm" data-unfilter="${k}">Remove ${esc(FILTER_NAME[k] ?? k)}</button>`).join('')}${st.week ? '<button type="button" class="pi-btn pi-btn-sm" data-unweek>Remove week</button>' : ''}<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-resetall>Reset all</button></div></div>`;
  }
  function weekly() {
    const o = st.overview, el = $('[data-ov="timeline"]');
    if (!o.recordCount) { el.innerHTML = emptyState({ icon: 'calendar', title: 'No activities', text: 'The readiness timeline appears once a schedule is imported.' }); return; }
    const s = o.summary, keys = ['PASSES', 'AT_RISK', 'BLOCKED', 'INSUFFICIENT_EVIDENCE'].filter(k => k !== 'INSUFFICIENT_EVIDENCE' || s[k] || ctx.state.filters.status === k);
    const total = keys.reduce((n, k) => n + (s[k] ?? 0), 0);
    const statusOn = ctx.state.filters.status;
    const bar = `<div class="ov-dist" role="group" aria-label="Readiness distribution (click to filter)">${keys.filter(k => s[k]).map(k => `<button type="button" class="ov-dseg ${statusOn === k ? 'on' : ''}" data-status="${k}" style="flex:${s[k]};background:${STATUS_COLOR[k]}" title="${esc(STATUS_LABEL[k])}: ${s[k]} — click to filter">${s[k]}</button>`).join('')}</div>
      <div class="ov-legend">${keys.map(k => `<button type="button" class="${statusOn === k ? 'on' : ''}" data-status="${k}"><i style="background:${STATUS_COLOR[k]}"></i>${esc(STATUS_LABEL[k])} <b>${s[k] ?? 0}</b>${total ? ` <span class="pi-muted">${Math.round(((s[k] ?? 0) / total) * 100)}%</span>` : ''}</button>`).join('')}</div>`;
    // weekly columns of planned starts (this look-ahead, as assessed now), clickable to filter the dashboard
    const start = Date.parse(`${o.context.windowStart}T00:00:00Z`), end = Date.parse(`${o.context.windowEnd}T00:00:00Z`), W = 7 * 86400000;
    const weeks = []; for (let t = start; t <= end; t += W) weeks.push({ from: new Date(t).toISOString().slice(0, 10), to: new Date(Math.min(end, t + W - 86400000)).toISOString().slice(0, 10), c: { PASSES: 0, AT_RISK: 0, BLOCKED: 0, INSUFFICIENT_EVIDENCE: 0 }, n: 0 });
    for (const a of o.activities) { const w = weeks.find(x => a.plannedStart >= x.from && a.plannedStart <= x.to); if (w) { w.c[a.status] += 1; w.n += 1; } }
    const max = Math.max(1, ...weeks.map(w => w.n));
    const cols = `<div class="ov-weeks" style="grid-template-columns:repeat(${weeks.length},1fr)">${weeks.map(w => `<button type="button" class="ov-week ${st.week?.from === w.from ? 'on' : ''}" data-week="${w.from}|${w.to}" title="${w.n} activities start ${dayShort(w.from)} – ${dayShort(w.to)} — click to filter">
        <span class="ov-wbar" style="height:${w.n ? Math.max(6, Math.round((w.n / max) * 100)) : 0}%">${['BLOCKED', 'AT_RISK', 'INSUFFICIENT_EVIDENCE', 'PASSES'].map(k => (w.c[k] ? `<i style="flex:${w.c[k]};background:${STATUS_COLOR[k]}"></i>` : '')).join('')}</span><b>${w.n}</b><small>${esc(dayShort(w.from))}</small></button>`).join('')}</div>`;
    el.innerHTML = `${bar}${cols}`;
  }

  function sources(shared) {
    const s = app.status;
    const ready = shared?.models?.filter(m => m.conversion.state === 'ready').length ?? 0, total = shared?.models?.length ?? 0, o = st.overview;
    $('[data-ov="sources"]').innerHTML = `<details class="ov-src"><summary><span><span class="pi-dot ${linked && s?.acc?.state === 'connected' ? 'ok' : 'warn'}"></span>ACC ${linked ? (s?.acc?.state === 'connected' ? 'connected' : esc(s?.acc?.state ?? 'not checked')) : 'not linked'}</span>
        <span><span class="pi-dot unk"></span>Data read ${linked && s?.sync?.lastSuccessfulAt ? esc(ago(s.sync.lastSuccessfulAt)) : 'never'}</span>
        ${linked ? `<span><span class="pi-dot ${ready && ready === total ? 'ok' : 'warn'}"></span>${ready} / ${total} IFC models processed</span>` : ''}
        <span><span class="pi-dot unk"></span>${o?.groundedRecords !== undefined && o.groundedRecords < (o.recordCount ?? 0) ? `${o.recordCount - o.groundedRecords} of ${o.recordCount} records simulated workflow` : `${o?.recordCount ?? 0} records`}</span><span class="pi-link">Details</span></summary>
      <dl class="pi-dl ov-src-dl"><dt>ACC project</dt><dd>${esc(linked ? project.acc.projectName : 'not linked to this project')}${linked && s?.sync?.lastSuccessfulAt ? ` · last successful read ${esc(new Date(s.sync.lastSuccessfulAt).toLocaleString('en-GB'))}` : ''} · a connection does not mean every register is current</dd>
        <dt>Assessment</dt><dd>${esc(asOfText(o?.context))} · ${esc(windowText(o?.context))}</dd>
        <dt>Geometry</dt><dd>${linked ? `${ready} of ${total} IFC models converted from ACC${shared?.federation?.status ? ` · alignment ${esc(shared.federation.status)}` : ''} (actual model geometry)` : 'none'}</dd>
        <dt>Workflow records</dt><dd>${o?.recordCount ?? 0} records${o?.groundedRecords < o?.recordCount ? ` · ${o.recordCount - o.groundedRecords} are simulated workflow / synthetic: they do not report live construction progress` : ''} · rules ${esc(o?.rulesId ?? '—')} v${o?.rulesVersion ?? 0}</dd></dl></details>`;
  }

  // ---------------------------------------------------------------- the model: linked / free
  const models = () => [...(panel?.viewer?.models().values() ?? [])];
  const reference = () => { const ms = models(); return ms.find(e => e.reference) ?? ms.find(e => /architect/i.test(e.discipline ?? '')) ?? ms[0] ?? null; };
  const discModels = disc => { const rule = DISC_RE.find(([d]) => d.test(disc)); return rule ? models().filter(e => rule[1].test(e.discipline ?? '') || rule[1].test(e.code)) : []; };
  /** Per model: its storey for a dashboard floor, and on what basis (only a same-name storey is used to place the floor). */
  const floorMatch = level => sharedFloorMatch(models(), level);
  async function mappingOf(activityId) {
    const key = `${project.id}|${activityId}`;
    if (!st.mappings.has(key)) st.mappings.set(key, piRequest(`/intel/model-mappings/${encodeURIComponent(activityId)}/elements`).catch(() => ({ status: 'unavailable', models: {} })));
    return st.mappings.get(key);
  }
  /** Linked view: the model follows the filters (newest request wins; camera only when the context changed). */
  async function syncModel({ force = false } = {}) {
    if (!panel) return;
    const mine = ++st.sync;
    const v = await panel.ready.catch(() => null);
    if (!v || st.disposed || mine !== st.sync || !st.overview) return;
    if (st.mode === 'free') { renderModelState(); return; }
    const sel = host.querySelector('[data-model]'); if (sel) sel.value = 'all'; // linked: the filters choose the models
    const f = ctx.state.filters, o = st.overview, notes = [];
    // discipline context
    const disc = f.discipline ? discModels(f.discipline) : null;
    if (disc && !disc.length) notes.push(`No ${f.discipline} model in this project: the model shows every discipline.`);
    const visible = disc?.length ? new Set(disc.map(e => e.code)) : null;
    const ref = reference();
    for (const e of models()) panel.setModelVisible(e.code, !visible || visible.has(e.code) || e.code === ref?.code);
    v.setXray(Boolean(visible)); // the reference model as translucent context around the discipline
    // floor context: a section above the reference model's same-name storey
    let floor = null;
    if (f.level) {
      const m = floorMatch(f.level), r = m.find(x => x.code === ref?.code);
      if (r?.storey) {
        floor = { level: f.level, storey: r.storey.name, elevation: r.storey.elevation };
        panel.sectionAt(r.storey.elevation, `${f.level} · ${levelLabel(r.storey.name)}`);
        const other = m.filter(x => x.code !== ref.code && (!visible || visible.has(x.code)));
        const confirmed = other.filter(x => x.storey).map(x => `${x.code} ${x.storey.name}`);
        const unconfirmed = other.filter(x => !x.storey && x.candidate).map(x => `${x.code} ${x.candidate.name}${x.candidate.elevation !== null && Math.abs(x.candidate.elevation - r.storey.elevation) <= 0.02 ? ' (same elevation)' : ''}`);
        const none = other.filter(x => !x.storey && !x.candidate).map(x => x.code);
        notes.push(`Floor from ${ref.code} storey ${r.storey.name}; the model is cut above it.${confirmed.length ? ` Same storey name: ${confirmed.join(', ')}.` : ''}${unconfirmed.length ? ` Not confirmed as ${f.level}: ${unconfirmed.join(', ')} — shown only by the geometric cut, not as ${f.level}.` : ''}${none.length ? ` No storey for ${f.level}: ${none.join(', ')}.` : ''}`);
      } else { panel.sectionAt(null); notes.push(`${f.level}: no storey of that name in the reference model (${ref?.code ?? 'none'}); the floor is not applied to the model.`); }
    } else if (st.savedCut && !st.savedCutCleared) panel.sectionAt(st.savedCut.elevation, st.savedCut.label); // the project's saved view, disclosed and clearable
    else panel.sectionAt(null);
    // activity context: confirmed elements only, coloured by readiness
    const acts = st.locate ? o.activities.filter(a => a.activityId === st.locate) : scoped();
    let layers = [];
    if (!acts.length) notes.push('Geometry exists, but no scheduled activities match these filters: no activity is highlighted.');
    else if (!st.locate && !Object.keys(f).some(k => ['status', 'discipline', 'level', 'owner', 'zone'].includes(k)) && !st.week) { /* no narrowing: discipline context only */ }
    else if (acts.length > HIGHLIGHT_LIMIT) notes.push(`${acts.length} matching activities: narrow the filters or locate one activity to highlight its elements.`);
    else {
      const maps = await Promise.all(acts.map(a => mappingOf(a.activityId).then(m => ({ a, m }))));
      if (st.disposed || mine !== st.sync) return;
      const by = { BLOCKED: {}, AT_RISK: {}, INSUFFICIENT_EVIDENCE: {}, PASSES: {} }, unmapped = [];
      for (const { a, m } of maps) {
        const groups = Object.entries(m.models ?? {}).filter(([, g]) => (g.globalIds ?? []).length);
        if (!groups.length) { unmapped.push(a.activityId); continue; }
        for (const [code, g] of groups) (by[a.status][code] ??= []).push(...g.globalIds);
      }
      layers = Object.entries(by).filter(([, byCode]) => Object.keys(byCode).length).map(([k, byCode]) => ({ key: k.toLowerCase(), label: `${STATUS_LABEL[k]} activities`, color: STATUS_COLOR[k], byCode }));
      const shown = acts.length - unmapped.length;
      notes.push(`${shown} of ${acts.length} matching activit${acts.length === 1 ? 'y has' : 'ies have'} confirmed model elements${shown ? ' (highlighted by readiness)' : ''}.${unmapped.length ? ` No confirmed mapping (nothing shown, no location guessed): ${unmapped.slice(0, 6).join(', ')}${unmapped.length > 6 ? ` +${unmapped.length - 6}` : ''}.` : ''}`);
    }
    if (mine !== st.sync || st.disposed) return;
    v.setLayers(layers.length ? layers : null, { isolate: false, dim: layers.length > 0 });
    // camera: only when what is shown changed
    const sig = JSON.stringify([f.discipline ?? '', floor?.storey ?? '', layers.map(l => [l.key, Object.values(l.byCode).flat().length]), st.locate]);
    if (force || sig !== st.lastSig) {
      st.lastSig = sig;
      const ids = {}; for (const l of layers) for (const [c, g] of Object.entries(l.byCode)) (ids[c] ??= []).push(...g);
      st.lastIds = ids;
      const box = layers.length ? await v.boxOf(ids) : null;
      if (mine !== st.sync || st.disposed) return;
      st.refit = box ? (instant = false) => v.flyToBox(box, { fill: 0.5, padding: 1.4, ...(instant ? { duration: 0 } : {}) }) : () => v.fitView(floor ? { pitch: -32 } : undefined);
      st.userCam = false;
      await st.refit();
    }
    st.note = notes.join(' ');
    renderModelState();
  }
  function renderModelState() {
    if (!panel) return;
    host.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === st.mode)));
    const s = panel.state();
    const shown = models().filter(e => e.visible !== false).map(e => e.code);
    $('[data-ov="mstate"]').innerHTML = `<span title="Models shown">${esc(shown.length === models().length ? 'All models' : shown.join(' · ') || 'No model')}</span><span class="sep"></span><span title="Levels shown">${esc(s.levelsText)}</span>${s.section ? `<span class="ov-cut">${icon('cut', 13)} ${esc(s.section)} <button type="button" class="pi-link" data-mt="clearcut">Clear section</button></span>` : ''}`;
    const note = $('[data-ov="mnote"]');
    note.hidden = st.mode === 'linked' && !st.note && !st.locate; // linked with nothing to disclose: the toggle says it
    note.className = `ov-mnote ${st.mode}`;
    note.innerHTML = st.mode === 'free' ? `${icon('cube', 14)} <span><b>Free view</b> — the model is independent of the dashboard filters; nothing here changes the readiness figures.</span><button type="button" class="pi-btn pi-btn-sm" data-mode="linked">${icon('link', 14)} Sync with dashboard</button>`
      : `${icon('link', 14)} <span>${st.locate ? ` · located ${esc(st.locate)} <button type="button" class="pi-link" data-unlocate>show all matching</button>` : ''}${st.note ? ` — ${esc(st.note)}` : ''}${(() => { const la = st.locate ? st.overview?.activities.find(x => x.activityId === st.locate) : null; return la && la.storey && /\d/.test(la.storey) && !ctx.state.filters.level && /No confirmed mapping/.test(st.note ?? '') ? ` <button type="button" class="pi-link" data-ovfloor="${esc(la.storey)}">show ${esc(la.storey)} context (approximate, not a mapping)</button>` : ''; })()}</span>`;
  }
  /** A manual model change in linked view: the user takes over (free view), said plainly; nothing is lost. */
  function manualChange(what) {
    if (st.mode === 'linked') { setMode('free', { keep: true }); const n = $('[data-ov="mnote"] span'); if (n) n.insertAdjacentHTML('beforeend', ` <i>(switched by your ${esc(what)} change)</i>`); }
    else renderModelState();
  }
  function setMode(mode, { keep = false } = {}) {
    st.mode = mode;
    try { localStorage.setItem(MODE_KEY(project.id), mode); } catch { /* not remembered */ }
    if (mode === 'linked') { st.lastSig = null; void syncModel({ force: true }); } else if (!keep) renderModelState(); else renderModelState();
  }

  // the project's model buttons (free view), once loaded; a saved overview cut becomes a visible, clearable section
  if (panel) void panel.ready.then(() => {
    if (st.disposed) return;
    const el = host.querySelector('[data-discs]');
    const ms = (sharedViewer().models ?? []).filter(m => m.conversion?.state === 'ready');
    if (el) el.innerHTML = `<select data-model aria-label="Models shown (switches to free view)" title="Show one model (free view)"><option value="all">All models</option>${ms.map(m => `<option value="${esc(m.code)}">${esc(m.name && m.name !== m.fileName ? m.name : m.discipline ?? m.code)}</option>`).join('')}</select>`;
    const cut = project.savedViews?.overviewCut;
    if (cut?.storey) { const r = floorMatch(cut.storey).find(x => x.code === reference()?.code); if (r?.storey) st.savedCut = { elevation: r.storey.elevation, label: `above ${levelLabel(r.storey.name)} (saved view)` }; }
    if (st.mode === 'free' && st.savedCut) panel.sectionAt(st.savedCut.elevation, st.savedCut.label);
    renderModelState();
    void syncModel({ force: true });
  }).catch(() => {});

  // ---------------------------------------------------------------- investigation (the shared modal of My Workspace)
  async function investigate(activityId) {
    st.ws ??= mountWorkspace({ host: document.createElement('div'), app, headless: true, returnSection: 'overview' });
    const ok = await st.ws.investigate(`WI-activity-${activityId}`);
    if (!ok) app.go('intelligence', { tab: 'investigation', activity: activityId }); // not in this role's priorities (e.g. a passing activity): the full investigation
  }

  forgetWorkspace(); // back on the Overview: the return chip has done its job
  const off = ctx.onChange(() => { st.week = null; void load(); });
  void load();

  host.addEventListener('click', event => {
    const t = event.target.closest('button, a, summary');
    if (!t) return;
    if (t.dataset.mode) return setMode(t.dataset.mode);
    if (t.dataset.view) return void investigate(t.dataset.view);
    if (t.dataset.locate) { st.locate = st.locate === t.dataset.locate ? null : t.dataset.locate; if (st.mode === 'free') setMode('linked'); else { attention(); void syncModel(); } return; }
    if (t.dataset.unlocate !== undefined) { st.locate = null; attention(); return void syncModel(); }
    // an activity without a confirmed mapping: its schedule floor, explicitly chosen, as approximate context (the floor filter, disclosed as such)
    if (t.dataset.ovfloor) { st.locate = null; ctx.set({ filters: { ...ctx.state.filters, level: t.dataset.ovfloor } }); return undefined; }
    if (t.dataset.unfilter) return ctx.setFilter(t.dataset.unfilter, '');
    if (t.dataset.unweek !== undefined) { st.week = null; chips(); attention(); weekly(); return void syncModel(); }
    if (t.dataset.resetall !== undefined) { st.week = null; st.locate = null; const f = { ...ctx.state }; ctx.set({ ...f, filters: {} }); return; }
    if (t.dataset.status) return ctx.setFilter('status', ctx.state.filters.status === t.dataset.status ? '' : t.dataset.status);
    if (t.dataset.week) { const [from, to] = t.dataset.week.split('|'); st.week = st.week?.from === from ? null : { from, to }; chips(); attention(); weekly(); return void syncModel(); }
    if (t.dataset.mt) {
      const v = panel?.viewer; if (!v) return;
      if (t.dataset.mt === 'fit') v.fitView();
      if (t.dataset.mt === 'fitsel') { if (st.lastIds && Object.keys(st.lastIds).length) void v.boxOf(st.lastIds).then(box => box && v.flyToBox(box, { fill: 0.5, padding: 1.4 })); else v.fitView(); }
      if (t.dataset.mt === 'restore') { st.locate = null; st.savedCutCleared = true; panel.restoreAll(); if (st.mode === 'linked') setMode('free', { keep: true }); else renderModelState(); }
      if (t.dataset.mt === 'clearhl') { v.setLayers(null); st.locate = null; attention(); if (st.mode === 'linked') setMode('free', { keep: true }); else renderModelState(); }
      if (t.dataset.mt === 'clearcut') { panel.sectionAt(null); st.savedCutCleared = true; if (st.mode === 'linked' && ctx.state.filters.level) setMode('free', { keep: true }); else renderModelState(); }
      return;
    }
    if (t.dataset.go) { event.preventDefault(); app.go(t.dataset.go, t.dataset.tab ? { tab: t.dataset.tab } : {}); }
  });
  host.addEventListener('change', event => {
    const t = event.target;
    if (t.matches('[data-model]') && panel?.viewer) {
      if (t.value === 'all') panel.restoreModels(); else panel.isolate(t.value);
      if (st.mode === 'linked') setMode('free', { keep: true }); else renderModelState();
    }
  });

  return { destroy() { st.disposed = true; ro?.disconnect(); clearTimeout(roTimer); off(); toolbar.destroy(); panel?.destroy(); st.ws?.destroy(); } };
}
