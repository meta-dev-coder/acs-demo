/**
 * Overview: the executive summary of the construction look-ahead for the active project.
 *
 * Header (project, assessment, window) · assessment toolbar (shared context) · four readiness KPIs · the federated BIM
 * model · prioritised actions · readiness distribution and timeline · one compact sources line.
 * Every number comes from the readiness engine (/intel/overview) for the current assessment context. The project's name,
 * disclosure and any saved model view come from the project; nothing here is specific to a dataset.
 */
import { piRequest } from '../ui/api.js';
import { ago, esc, icon } from '../ui/dom.js';
import { day, emptyState, errorState, loadingState, priorityList, readinessBar, readinessKpis, segmented, weeklyTimeline } from '../ui/components.js';
import { asOfText, mountAssessmentToolbar, windowText } from '../ui/assessmentContext.js';
import { mountViewerPanel } from '../ui/viewerPanel.js';
import { sharedViewer } from '../viewer/sharedViewer.js';
import './views.css';

const KIND_TAG = { demo: 'Demo scenario', test: 'Test dataset' };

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
  host.innerHTML = `<section class="pi-page pi-page-fill ov">
    <header class="pi-pagehead">
      <div><h1>${esc(project.name)}</h1>
        <div class="pi-pagehead-meta"><span data-ov="date">Assessment date —</span><span class="sep"></span><span data-ov="window">Construction look-ahead</span>${tag ? `<span class="sep"></span><span class="pi-prov pi-prov-synthetic_demo ov-demo" tabindex="0" title="${esc(project.disclosure ?? '')}">${esc(tag)}</span>` : ''}</div></div>
      <div class="pi-pagehead-actions"><button type="button" class="pi-btn" data-go="data" data-tab="imports">${icon('upload', 17)} Import registers</button>
        <button type="button" class="pi-btn pi-btn-primary" data-go="intelligence" data-tab="lookahead">${icon('calendar', 17)} Open look-ahead</button></div>
    </header>
    <div class="pi-ctxbar-host" data-ov="ctx"></div>
    <div data-ov="kpis">${readinessKpis(null)}</div>
    <div class="ov-grid">
      <section class="pi-panel ov-model">
        <header class="pi-panel-head"><h2>Federated BIM model</h2><div class="pi-panel-actions">${linked ? `<span data-discs>${segmented([['all', 'All models']], 'all', 'data-disc')}</span>
          <button type="button" class="pi-icon-btn" data-go="models" title="Open in Models &amp; Documents" aria-label="Open in Models and Documents">${icon('open', 18)}</button>` : ''}</div></header>
        <div class="pi-panel-body ov-viewer">${linked ? '' : emptyState({ icon: 'cube', title: 'No BIM models for this project', text: app.accNotice(project) })}</div>
      </section>
      <section class="pi-panel ov-actions"><header class="pi-panel-head"><h2>Needs attention</h2><div class="pi-panel-actions"><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-go="intelligence" data-tab="investigation">All investigations ${icon('arrow', 15)}</button></div></header>
        <div class="pi-panel-body flush pi-panel-scroll" data-ov="priority">${loadingState()}</div></section>
      <section class="pi-panel ov-timeline"><header class="pi-panel-head"><h2>Readiness over the look-ahead</h2><span class="pi-muted pi-small pi-ellipsis" data-ov="filtered"></span></header>
        <div class="pi-panel-body" data-ov="timeline">${loadingState()}</div></section>
    </div>
    <footer class="ov-sources" data-ov="sources"></footer>
  </section>`;
  const $ = sel => host.querySelector(sel);
  let disposed = false, overview = null, seq = 0;
  const ctx = app.assessment;
  const toolbar = mountAssessmentToolbar($('[data-ov="ctx"]'), ctx);
  const panel = linked ? mountViewerPanel($('.ov-viewer'), { levels: true, levelsOpen: false, xray: false }) : null;

  function sources(shared) {
    const s = app.status;
    const ready = shared?.models?.filter(m => m.conversion.state === 'ready').length ?? 0;
    const total = shared?.models?.length ?? 0;
    $('[data-ov="sources"]').innerHTML = `
      <span><span class="pi-dot ${linked && s?.acc?.state === 'connected' ? 'ok' : 'warn'}"></span>ACC ${esc(linked ? project.acc.projectName : 'not linked to this project')}${linked && s?.sync?.lastSuccessfulAt ? ` · synced ${esc(ago(s.sync.lastSuccessfulAt))}` : ''}</span>
      ${linked ? `<span><span class="pi-dot ${ready && ready === total ? 'ok' : 'warn'}"></span>${ready} / ${total} BIM models processed${shared?.federation?.status ? ` · alignment ${esc(shared.federation.status)}` : ''}</span>` : ''}
      <span><span class="pi-dot unk"></span>${overview?.recordCount ?? 0} records${overview?.groundedRecords ? (overview.groundedRecords >= overview.recordCount ? ' (from project sources)' : ` (${overview.groundedRecords} from actual sources, the rest simulated)`) : overview?.scenarioLoaded ? ' (synthetic)' : ''} · rules ${esc(overview?.rulesId ?? '—')} v${overview?.rulesVersion ?? 0}</span>
      <button type="button" class="pi-link" data-go="data" data-tab="connections">Data sources</button>`;
  }

  async function load() {
    const mine = ++seq;
    try { overview = await piRequest(`/intel/overview${ctx.query()}`); } catch (error) {
      if (disposed || mine !== seq) return;
      toolbar.error(error.message);
      $('[data-ov="priority"]').innerHTML = errorState(error);
      return;
    }
    if (disposed || mine !== seq) return;
    toolbar.error('');
    toolbar.update(overview);
    const c = overview.context;
    $('[data-ov="date"]').textContent = asOfText(c);
    $('[data-ov="window"]').textContent = windowText(c);
    const filtered = Object.keys(c.filters ?? {}).length;
    $('[data-ov="filtered"]').textContent = filtered ? `Filtered: ${overview.summary.activities} of ${overview.unfilteredSummary.activities} activities${overview.crossDisciplinary.count ? ` · ${overview.crossDisciplinary.count} cross-disciplinary dependencies kept` : ''}` : '';
    if (!overview.recordCount) {
      $('[data-ov="kpis"]').innerHTML = readinessKpis(null);
      $('[data-ov="priority"]').innerHTML = emptyState({ icon: 'upload', title: 'No project records', text: 'Import the schedule, MIDP and other registers for this project.',
        actions: '<button type="button" class="pi-btn pi-btn-primary pi-btn-sm" data-go="data" data-tab="imports">Import registers</button>' });
      $('[data-ov="timeline"]').innerHTML = emptyState({ icon: 'calendar', title: 'No activities', text: 'The readiness timeline appears once a schedule is imported.' });
    } else {
      $('[data-ov="kpis"]').innerHTML = readinessKpis(overview.summary, { tip: `Activities planned to start ${day(c.windowStart)} – ${day(c.windowEnd)}${filtered ? ' that match the filters' : ''}. Readiness reflects configured checks only; it is not permission to start work.` });
      $('[data-ov="priority"]').innerHTML = overview.activities.length ? priorityList(overview.activities, { limit: 7 })
        : emptyState({ icon: 'calendar', title: 'No activities in this window', text: 'Choose a longer period, another date range or fewer filters.' });
      $('[data-ov="timeline"]').innerHTML = `${readinessBar(overview.summary)}<div class="ov-weeks">${weeklyTimeline(overview, { height: 118 })}</div>`;
    }
    const shared = linked ? await sharedViewer().ready.catch(() => sharedViewer()) : null;
    if (disposed || mine !== seq) return;
    sources(shared);
  }

  // One button per model the project configured (any codes, any number), once the models are loaded.
  if (panel) void panel.ready.then(() => {
    const ms = (sharedViewer().models ?? []).filter(m => m.conversion?.state === 'ready');
    const el = host.querySelector('[data-discs]');
    if (el && !disposed) el.innerHTML = segmented([['all', 'All models'], ...ms.map(m => [m.code, m.name && m.name !== m.fileName ? m.name : m.discipline ?? m.code])], 'all', 'data-disc');
  }).catch(() => {});

  // A saved view of the project (e.g. the Riverside demo's cut above Level 2) is applied once, when the model is ready.
  const cut = project.savedViews?.overviewCut;
  if (panel && cut?.storey) {
    void panel.ready.then(() => {
      if (disposed) return;
      const level = panel.cutAbove(cut.storey);
      if (level) host.querySelector('.ov-model .pi-vfoot').textContent = `Cut above ${level.name} (+${level.elevation.toFixed(2)} m) · saved view`;
    }).catch(() => {});
  }

  const off = ctx.onChange(() => { void load(); });
  void load();

  host.addEventListener('click', event => {
    const t = event.target.closest('button, a');
    if (!t) return;
    if (t.dataset.disc) {
      host.querySelectorAll('[data-disc]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
      panel?.isolate(t.dataset.disc);
      return;
    }
    if (t.dataset.investigate) return app.go('intelligence', { tab: 'investigation', activity: t.dataset.investigate });
    if (t.dataset.weekFrom) { ctx.set({ period: 'custom', start: t.dataset.weekFrom, end: t.dataset.weekTo }); return app.go('intelligence', { tab: 'lookahead' }); }
    if (t.dataset.go) { event.preventDefault(); app.go(t.dataset.go, t.dataset.tab ? { tab: t.dataset.tab } : {}); }
  });

  return { destroy() { disposed = true; off(); toolbar.destroy(); panel?.destroy(); } };
}
