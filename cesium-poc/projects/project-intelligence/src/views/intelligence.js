/**
 * Project Intelligence workspace: Construction Look-ahead and Activity Investigation.
 * Information Delivery has its own page (delivery.js); Data & Mapping is under Administration (admin.js).
 *
 * Everything shown is the readiness engine's assessment for the shared assessment context (period, as-of date and
 * filters, applied by the server). This module only searches within the result and lays it out.
 */
import { piRequest } from '../ui/api.js';
import { esc, icon } from '../ui/dom.js';
import { asOfText, mountAssessmentToolbar, windowText } from '../ui/assessmentContext.js';
import { appendEvidence } from '../ui/evidence.js';
import { contactText, evidenceList, openDraftEditor, statusPill as kgStatus } from './knowledge.js';
import { STATUS_LABEL } from '../model/rules.js';
import {
  STATUS_TONE, classPill, createDrawer, day, dayShort, dependencyChain, distributionBar, emptyState, errorState, evidenceBody, ganttCell, ganttHead,
  loadingState, pill, prioritise, readinessKpis, segmented, sourceChip, statusPill, subtabs, STATUS_COLOR,
} from '../ui/components.js';
import { levelLabel, mountViewerPanel } from '../ui/viewerPanel.js';
import { resetFailedViewer } from '../viewer/sharedViewer.js';
import { floorMatch, referenceOf } from '../model/floors.js';
import { mountDependencyExplorer } from './dependencyExplorer.js';
import { mountWorkspace } from './workspace.js';
import { openGenerateDialog } from '../reports/reportPreview.js';
import './views.css';

export const WORKSPACE_TABS = Object.freeze([['lookahead', 'Construction look-ahead', 'calendar'], ['investigation', 'Activity investigation', 'search']]);
const KIND_ICON = { review: 'assignment', deliverable: 'cube', issue: 'hub', procurement: 'cart', designInput: 'insights', auditFinding: 'check', modellingTask: 'layers', activity: 'calendar' };

export function mountIntelligence({ host, app, tab: forcedTab = null }) {
  const params = new URLSearchParams(location.search);
  const st = {
    tab: WORKSPACE_TABS.some(([id]) => id === (forcedTab ?? params.get('tab'))) ? (forcedTab ?? params.get('tab')) : 'lookahead',
    activity: params.get('activity'), overview: null, disposed: false, q: '', seq: 0,
    panel: null, detail: null, iaSeq: 0, dx: null, ws: null, superseded: null, floorContext: false, laScroll: 0,
  };
  const ctx = app.assessment;
  const project = app.project;
  const drawer = createDrawer();
  host.innerHTML = `<section class="pi-page pi-page-fill pw">
    <header class="pi-pagehead">
      <div><h1>Project Intelligence</h1>
        <div class="pi-pagehead-meta"><span>${esc(project?.name ?? '')}</span><span class="sep"></span><span data-pw="date">—</span><span class="sep"></span><span data-pw="window">Construction look-ahead</span></div></div>
    </header>
    <div class="pi-ctxbar-host" data-pw="ctx"></div>
    ${subtabs(WORKSPACE_TABS, st.tab)}
    <div class="pw-body"></div>
  </section>`;
  const $ = sel => host.querySelector(sel);
  const body = $('.pw-body');
  const toolbar = project ? mountAssessmentToolbar($('[data-pw="ctx"]'), ctx) : null;

  function setUrl() {
    const p = new URLSearchParams(location.search);
    p.set('tab', st.tab);
    if (st.tab === 'investigation' && st.activity) p.set('activity', st.activity); else p.delete('activity');
    if (st.tab === 'investigation' && st.iaTab && st.iaTab !== 'overview') p.set('iatab', st.iaTab); else p.delete('iatab');
    p.delete('from'); p.delete('to');
    history.replaceState(null, '', `?${p}`);
  }

  // ------------------------------------------------------------------ look-ahead
  /** Search within the assessed (and server-filtered) activities. */
  function filtered() {
    const q = st.q.toLowerCase();
    return st.overview.activities.filter(a => !q || `${a.activityId} ${a.name} ${a.team} ${a.responsibleOwner} ${a.storey} ${a.zone ?? ''}`.toLowerCase().includes(q));
  }
  function lookaheadRows() {
    const rows = filtered();
    const o = st.overview;
    $('[data-la="count"]').textContent = `${rows.length} of ${o.unfilteredSummary?.activities ?? o.activities.length}${o.crossDisciplinary?.count && Object.keys(o.context.filters ?? {}).length ? ` · ${o.crossDisciplinary.count} cross-disciplinary dependencies kept` : ''}`;
    $('[data-la="rows"]').innerHTML = rows.map(a => `<tr data-activity="${esc(a.activityId)}" class="${a.status === 'BLOCKED' ? 'row-bad' : a.status === 'AT_RISK' ? 'row-warn' : ''}">
      <td class="pi-id">${esc(a.activityId)}</td><td><div class="pi-cell-2"><span class="pi-ellipsis">${esc(a.name)}</span><small>${esc(a.discipline)} · ${esc(a.team)}${a.milestone ? ' · <b>◆ Milestone</b>' : ''}</small></div></td>
      <td>${esc(a.storey)}${a.zone ? `<small class="pi-muted"> · ${esc(a.zone)}</small>` : ''}</td><td class="pi-ellipsis" title="${esc(a.responsibleOwner)}">${esc(a.responsibleOwner)}</td><td>${dayShort(a.plannedStart)}</td><td>${dayShort(a.plannedFinish)}</td><td>${statusPill(a.status, { small: true })}</td>
      <td class="num">${a.directBlockerCount || '—'}</td><td class="num">${a.riskCount || '—'}</td>${ganttCell(a, st.overview)}</tr>`).join('')
      || `<tr><td colspan="10">${emptyState({ icon: 'search', title: 'No activities match', text: 'Change or clear the filters.' })}</td></tr>`;
  }
  function renderLookahead() {
    const o = st.overview;
    body.innerHTML = `<div class="la">
      <div class="la-top">${readinessKpis(o.summary, { compact: true, noAside: true, tip: `Activities planned to start ${day(o.windowStart)} – ${day(o.windowEnd)}.` })}
        <div class="pi-panel la-dist"><div class="pi-panel-body" style="padding:12px 16px">${distributionBar(['PASSES', 'AT_RISK', 'BLOCKED', 'INSUFFICIENT_EVIDENCE'].map(k => ({ value: o.summary[k], color: STATUS_COLOR[k], label: STATUS_LABEL[k] })).filter(p => p.value || p.label !== STATUS_LABEL.INSUFFICIENT_EVIDENCE))}</div></div></div>
      <section class="pi-panel la-table">
        <header class="pi-panel-head"><h2>Activities</h2><span class="pi-muted pi-small" data-la="count"></span>
          <div class="pi-panel-actions pi-filterbar">
            <label class="pi-search">${icon('search', 16)}<input type="search" placeholder="Search activity, team, owner, level" data-q value="${esc(st.q)}"></label>
            <button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-act="clear">Clear filters</button></div></header>
        <div class="pi-panel-body flush pi-panel-scroll"><table class="pi-table pi-table-click la-grid"><thead><tr><th>ID</th><th>Activity</th><th>Level</th><th>Responsible</th><th>Start</th><th>Finish</th><th>Status</th><th class="num">Blockers</th><th class="num">Risks</th>${ganttHead(o)}</tr></thead><tbody data-la="rows"></tbody></table></div>
      </section></div>`;
    lookaheadRows();
    // the schedule fills the window below its top and scrolls inside its panel (fixed header); the scroll is kept
    sizeWorkspace('.la');
    requestAnimationFrame(() => { sizeWorkspace('.la'); const sc = body.querySelector('.la-table .pi-panel-scroll'); if (sc) sc.scrollTop = st.laScroll ?? 0; });
  }

  // ------------------------------------------------------------------ investigation
  // ------------------------------------------------------------------ activity investigation (PM UX redesign)
  /**
   * A fixed-height workspace: a compact activity navigator (own scroll) and the selected activity's investigation
   * (fixed summary, tabs Overview · Prerequisites · Dependencies · Model · Evidence with their own scroll, a fixed action
   * footer). The model viewer is mounted only on the Model tab or an explicit "Show"; the dependency graph is the shared
   * Dependency Explorer. Everything comes from the readiness engine's result for the activity (no new calculation).
   */
  const IA_TABS = [['overview', 'Overview'], ['prereqs', 'Prerequisites'], ['dependencies', 'Dependencies'], ['model', 'Model'], ['evidence', 'Evidence']];
  const KIND_GROUP = { review: 'Drawing / document reviews', deliverable: 'Model and information delivery', issue: 'Coordination', procurement: 'Procurement', designInput: 'Design inputs', auditFinding: 'Model quality', modellingTask: 'Modelling tasks', activity: 'Predecessor activities' };
  const CLASS_LABEL = { blocker: 'Blocker', risk: 'Risk', unknown: 'Insufficient evidence', passed: 'Passed' };
  st.iaTab = IA_TABS.some(t => t[0] === params.get('iatab')) ? params.get('iatab') : 'overview';
  st.iaFilter = 'all'; st.prFilter = 'outstanding'; st.open = new Set();
  function sizeWorkspace(sel = '.ia') {
    const ia = body.querySelector(sel);
    if (!ia) return;
    const top = ia.getBoundingClientRect().top;
    // the workspace fills the window below its own top (header, hub tabs and toolbar above); a usable minimum on small windows
    ia.style.height = `${Math.max(420, Math.floor(window.innerHeight - top - 24))}px`; // 22 px page padding below
  }
  function renderInvestigationShell() {
    body.innerHTML = `<div class="ia">
      <aside class="pi-panel ia-nav"><div class="ia-nav-head"><label class="pi-search">${icon('search', 16)}<input type="search" placeholder="Search activities" data-ctl="act-q" aria-label="Search activities"></label><div data-ia="filter"></div></div>
        <ul class="ia-items" data-ia="items"></ul></aside>
      <section class="pi-panel ia-main">
        <header class="ia-sum" data-inv="summary">${loadingState()}</header>
        <nav class="ia-tabs" role="tablist">${IA_TABS.map(([k, l]) => `<button type="button" role="tab" data-iatab="${k}" aria-selected="${st.iaTab === k}">${esc(l)}<span data-iacount="${k}"></span></button>`).join('')}</nav>
        <div class="ia-body" data-ia="body"></div>
        <footer class="ia-foot" data-ia="foot"></footer>
      </section>
    </div>`;
    body.querySelector('[data-ctl="act-q"]').oninput = renderActivityList;
    sizeWorkspace();
    requestAnimationFrame(() => sizeWorkspace());
  }
  function renderActivityList() {
    const q = body.querySelector('[data-ctl="act-q"]')?.value.toLowerCase() ?? '';
    const all = [...prioritise(st.overview.activities), ...st.overview.activities.filter(a => a.status === 'PASSES')];
    const FILTERS = [['all', 'All', () => true], ['BLOCKED', 'Blocked', a => a.status === 'BLOCKED'], ['AT_RISK', 'At risk', a => a.status === 'AT_RISK'], ['PASSES', 'Passed', a => a.status === 'PASSES']];
    body.querySelector('[data-ia="filter"]').innerHTML = `<div class="pi-seg pi-seg-sm ia-filter" role="radiogroup" aria-label="Readiness">${FILTERS.map(([k, l, f]) => `<button type="button" data-iaf="${k}" aria-pressed="${st.iaFilter === k}">${l} <span>${all.filter(f).length}</span></button>`).join('')}</div>`;
    const fn = FILTERS.find(f => f[0] === st.iaFilter)[2];
    const rows = all.filter(fn).filter(a => !q || `${a.activityId} ${a.name}`.toLowerCase().includes(q));
    const list = body.querySelector('[data-ia="items"]');
    list.innerHTML = rows.map(a => `<li><button type="button" data-select="${esc(a.activityId)}" class="ia-item ${a.activityId === st.activity ? 'active' : ''}" aria-current="${a.activityId === st.activity}">
      <span class="pi-dot ${STATUS_TONE[a.status]}"></span><span class="ia-item-main"><span class="ia-item-top"><b>${esc(a.activityId)}</b><small>${dayShort(a.plannedStart)}</small></span><span class="ia-item-name">${esc(a.name)}</span></span>
      <small class="ia-item-cnt ${a.directBlockerCount ? 'pi-text-bad' : a.riskCount ? 'pi-text-warn' : 'pi-muted'}">${a.directBlockerCount ? `${a.directBlockerCount} blocker${a.directBlockerCount === 1 ? '' : 's'}` : a.riskCount ? `${a.riskCount} risk${a.riskCount === 1 ? '' : 's'}` : a.status === 'PASSES' ? 'ready' : 'unknown'}</small></button></li>`).join('') || '<li class="pi-muted pi-small ia-none">No activity matches.</li>';
    list.querySelector('.active')?.scrollIntoView({ block: 'nearest' }); // the selected activity stays visible
  }
  /** Superseded coordination / model-quality records (their registers say so): a prerequisite linked to one is reported, never removed. */
  async function supersededIds() {
    if (st.superseded) return st.superseded;
    const q = ctx.query(), sep = q ? '&' : '?';
    const regs = await Promise.all(['coordination', 'model-quality'].map(r => piRequest(`/intel/workspace${q}${sep}role=${encodeURIComponent(app.role.id)}&register=${r}`).catch(() => null)));
    st.superseded = new Set(regs.flatMap(r => (r?.items ?? []).filter(i => i.evidence?.currency?.state === 'superseded').map(i => i.sourceId)));
    return st.superseded;
  }
  async function renderInvestigation() {
    if (!st.activity) st.activity = prioritise(st.overview.activities)[0]?.activityId ?? st.overview.activities[0]?.activityId;
    if (!body.querySelector('.ia')) renderInvestigationShell();
    renderActivityList();
    setUrl();
    const mine = ++st.iaSeq;
    if (st.iaTab === 'model' && st.panel) { st.ctxSeq = (st.ctxSeq ?? 0) + 1; st.panel.setHighlight(null); setStatus(`<span class="pi-grow">Loading ${esc(st.activity)}…</span>`, 'info'); st.panel.busy(`Loading ${st.activity}…`); }
    let detail;
    try { [detail] = await Promise.all([piRequest(`/intel/activities/${encodeURIComponent(st.activity)}${ctx.query()}`), supersededIds()]); } catch (error) { if (mine === st.iaSeq) { body.querySelector('[data-inv="summary"]').innerHTML = errorState(error); st.panel?.busy(null); } return; }
    if (st.disposed || st.tab !== 'investigation' || mine !== st.iaSeq) return; // a newer selection or another tab: never show stale content
    st.detail = detail; st.open = new Set();
    if (st.iaTab !== 'model') dropModel();
    const a = detail.activity;
    const successor = detail.successors[0];
    body.querySelector('[data-inv="summary"]').innerHTML = `<div class="inv-sum ia-sumin">
      <div class="inv-sum-title"><span class="pi-id">${esc(a.activityId)}</span><h2>${esc(a.name)}</h2>${statusPill(a.status)}<button type="button" class="pi-link ia-sum-more" data-iasummore aria-expanded="false">Details</button></div>
      <div class="ia-facts">
        <div><span>Planned</span><b>${day(a.plannedStart)} → ${dayShort(a.plannedFinish)}</b></div>
        <div><span>Responsible</span><b title="${esc(a.responsibleOwner)}">${esc(a.responsibleOwner)}</b></div>
        <div><span>Blockers · risks</span><b><em class="${a.directBlockerCount ? 'pi-text-bad' : ''}">${a.directBlockerCount}</em> · <em class="${a.riskCount ? 'pi-text-warn' : ''}">${a.riskCount}</em>${a.unknownCount ? ` · ${a.unknownCount} unknown` : ''}</b></div>
        <div class="ia-f-succ"><span>Successor</span><b title="${esc(successor?.name ?? '')}">${esc(successor ? `${successor.id} · ${dayShort(successor.plannedStart)}` : '—')}</b></div>
      </div><p class="inv-explain">${esc(a.explanation)}</p></div>`;
    const outstanding = a.prerequisites.filter(p => ['blocker', 'risk', 'unknown'].includes(p.classification));
    body.querySelector('[data-iacount="prereqs"]').textContent = ` (${outstanding.length})`;
    renderFooter();
    renderIaTab();
  }
  function setIaTab(k) {
    if (k !== 'model') setExpanded(false);
    st.iaTab = k; setUrl();
    for (const b of body.querySelectorAll('[data-iatab]')) b.setAttribute('aria-selected', String(b.dataset.iatab === k));
    renderIaTab();
  }
  function renderIaTab() {
    const el = body.querySelector('[data-ia="body"]');
    if (!el || !st.detail) return;
    if (st.iaTab !== 'model') dropModel();
    if (st.iaTab !== 'dependencies') { st.dx?.destroy?.(); st.dx = null; }
    el.scrollTop = 0;
    el.classList.toggle('ia-body-fill', ['dependencies', 'model'].includes(st.iaTab));
    el.classList.toggle('ia-body-model', st.iaTab === 'model');
    body.querySelector('.ia-main')?.classList.toggle('ia-compact', st.iaTab === 'model'); // the Model tab: a compact summary, the viewer takes the rest
    if (st.iaTab === 'model') requestAnimationFrame(() => sizeWorkspace());
    ({ overview: iaOverview, prereqs: iaPrereqs, dependencies: iaDependencies, model: iaModel, evidence: iaEvidence })[st.iaTab](el);
  }
  const prLabel = p => (p.classification === 'blocker' && p.kind === 'issue' && /unreviewed|not computed|computed/i.test(`${p.recordStatus ?? ''} ${p.explanation ?? ''}`) ? 'Blocker · review outstanding' : CLASS_LABEL[p.classification] ?? p.classification);
  /** Overview: why, the main outstanding prerequisites, who, the successor work, the next step. */
  function iaOverview(el) {
    const a = st.detail.activity, out = a.prerequisites.filter(p => ['blocker', 'risk', 'unknown'].includes(p.classification));
    const byKind = Object.entries(out.reduce((m, p) => { (m[p.kind] ??= []).push(p); return m; }, {}));
    const sup = out.filter(p => st.superseded?.has(p.refId));
    const succ = a.affectedSuccessors?.length ? a.affectedSuccessors : st.detail.successors.map(x => ({ activityId: x.id, name: x.name, plannedStart: x.plannedStart }));
    const first = out.find(p => p.classification === 'blocker') ?? out[0];
    el.innerHTML = `${out.length ? `<div class="ia-cats">${byKind.map(([k, ps]) => `<button type="button" class="ia-cat" data-iacat="${esc(k)}"><b>${ps.length}</b><span>${esc(KIND_GROUP[k] ?? k)}</span><small>${ps.filter(p => p.classification === 'blocker').length ? `${ps.filter(p => p.classification === 'blocker').length} blocking` : `${ps.length} at risk / unknown`}</small></button>`).join('')}</div>` : ''}
      <dl class="ws-qa im-qa">
        <dt>Why</dt><dd>${esc(a.explanation)}</dd>
        ${out.length ? `<dt>Most important</dt><dd><ul class="ia-top">${out.filter(p => p.classification === 'blocker').concat(out.filter(p => p.classification !== 'blocker')).slice(0, 4).map(p => `<li><button type="button" class="pi-link" data-iago="${a.prerequisites.indexOf(p)}"><b>${esc(p.refId)}</b> ${esc(p.title)}</button> <span class="pi-muted pi-small">· ${esc(p.owner ?? 'responsible not established')} · needed ${dayShort(p.requiredBy)}</span></li>`).join('')}</ul>${out.length > 4 ? `<button type="button" class="pi-link" data-iatab="prereqs">All ${out.length} outstanding prerequisites ${icon('arrow', 13)}</button>` : ''}</dd>` : '<dt>Prerequisites</dt><dd>Every configured check for this activity passed.</dd>'}
        <dt>Responsible</dt><dd>${esc(a.responsibleOwner)}${first?.owner && first.owner !== a.responsibleOwner ? ` · first blocker owned by ${esc(first.owner)}` : ''}</dd>
        <dt>Successor work</dt><dd>${succ.length ? succ.map(x => `<button type="button" class="pi-link" data-select="${esc(x.activityId)}">${esc(x.activityId)}</button> ${esc(x.name ?? '')} · ${dayShort(x.plannedStart)}`).join('<br>') : 'none in the schedule'}${a.affectedSuccessors?.length ? '<br><span class="pi-small pi-muted">Exposed while this activity is not ready; no delay in days is calculated.</span>' : ''}</dd>
      </dl>
      ${first?.action ? `<div class="im-next">${icon('sync', 15)}<span><b>Next action</b> ${esc(first.action)}</span></div>` : ''}
      ${sup.length ? `<p class="pi-alert pi-tone-warn pi-small">${icon('warning', 14)} <b>Inconsistency reported for review:</b> ${esc(sup.map(p => p.refId).join(', '))} ${sup.length === 1 ? 'is a' : 'are'} superseded record${sup.length === 1 ? '' : 's'} (its register says so) but still ${sup.length === 1 ? 'a mandatory prerequisite' : 'mandatory prerequisites'} here. The readiness result is shown unchanged; an authorised user should remove or re-base the prerequisite.</p>` : ''}
      <p class="inv-notice">${esc(st.detail.notice)}</p>`;
  }
  /** Prerequisites: compact expandable rows, grouped by type, filtered by classification. */
  function iaPrereqs(el) {
    const a = st.detail.activity, ps = a.prerequisites;
    const F = [['outstanding', 'Outstanding', p => p.classification !== 'passed'], ['blocker', 'Blockers', p => p.classification === 'blocker'], ['risk', 'Risks', p => p.classification === 'risk'], ['unknown', 'Insufficient evidence', p => p.classification === 'unknown'], ['passed', 'Passed', p => p.classification === 'passed'], ['all', 'All', () => true]];
    const fn = F.find(f => f[0] === st.prFilter)?.[2] ?? F[0][2];
    const list = ps.filter(fn);
    const groups = Object.entries(list.reduce((m, p) => { (m[p.kind] ??= []).push(p); return m; }, {}));
    const row = p => { const i = ps.indexOf(p), open = st.open.has(i), sup = st.superseded?.has(p.refId); const k = st.detail.knowledge?.[p.refId];
      return `<tr class="ia-pr ${open ? 'open' : ''}" data-iapr="${i}" tabindex="0" aria-expanded="${open}"><td><span class="ia-chev">${icon('arrow', 12)}</span><b>${esc(p.revision ? `${p.revision} ` : '')}${esc(p.title)}</b><br><span class="pi-small pi-muted">${esc(p.refId)} · ${esc(p.kindLabel ?? p.kind)}</span></td>
        <td>${classPill(p.classification)}${p.classification === 'blocker' && prLabel(p) !== 'Blocker' ? `<br><span class="pi-small pi-text-warn">review outstanding</span>` : ''}${sup ? '<br><span class="pi-small pi-text-warn">superseded record</span>' : ''}</td>
        <td class="pi-small">${esc(p.gate)}${p.mappedGate && p.mappedGate !== p.gate ? ` <span class="pi-muted">(mapped ${esc(p.mappedGate)})</span>` : ''}<br><span class="pi-muted">${p.protected ? `${icon('lock', 11)} ` : ''}${esc(p.category ?? '')}</span>${p.crossDiscipline ? `<br><span class="pi-tag cross" title="Dependency on another discipline; kept when the view is filtered">Cross-disciplinary · ${esc((p.disciplines ?? []).join(' / '))}</span>` : ''}</td>
        <td class="pi-small">${esc(p.owner ?? '—')}</td><td class="pi-small">${dayShort(p.requiredBy)}</td><td class="pi-small">${p.recoveryDate ? `${dayShort(p.recoveryDate)}<br><span class="pi-muted">${esc(p.recoverySource ?? '')}</span>` : '<span class="pi-muted">none committed</span>'}</td>
        <td><button type="button" class="pi-btn pi-btn-sm" data-iaview="${i}">View</button></td></tr>
        ${open ? `<tr class="ia-pr-detail"><td colspan="7"><dl class="pi-dl pi-dl-tight">${[['Current state', p.explanation], ['Release condition', p.condition], ['Why it matters', p.why], ['Recommended action', p.classification !== 'passed' ? p.action : null], ['Record status', p.recordStatus], ['Source', p.source?.fileName ? `${p.source.fileName}${p.source.row ? `, row ${p.source.row}` : ''} (${p.provenance ?? ''})` : null]].filter(([, v]) => v).map(([kk, v]) => `<dt>${esc(kk)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
          ${sup ? `<p class="pi-alert pi-tone-warn pi-small">${icon('warning', 14)} ${esc(p.refId)} is superseded in its register but is still a ${esc(p.gate)} prerequisite of ${esc(a.activityId)}: reported for review, not changed.</p>` : ''}
          ${p.kind === 'issue' ? '<p class="pi-small pi-muted">A computed or recorded geometric finding is not a confirmed engineering defect until it is reviewed.</p>' : ''}
          ${whoLine(k)}<div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-prereq="${i}">${icon('folder', 14)} Evidence and responsibility</button>${p.upstream?.length ? `<button type="button" class="pi-btn pi-btn-sm" data-iadx="${esc(p.refId)}">${icon('graph', 14)} Dependencies of ${esc(p.refId)}</button>` : ''}</div></td></tr>` : ''}`; };
    el.innerHTML = `<div class="ia-prbar">${segmented(F.map(([k, l, f]) => [k, l, ps.filter(f).length]), st.prFilter, 'data-prf')}<span class="pi-small pi-muted">Contractual, engineering and logistics prerequisites keep their gate and category as mapped; nothing is reclassified here.</span></div>
      ${list.length ? `<table class="pi-table ia-prtable"><thead><tr><th>Prerequisite</th><th>State</th><th>Gate · category</th><th>Responsible</th><th>Required</th><th>Recovery</th><th></th></tr></thead>
        ${groups.map(([kind, xs]) => `<tbody><tr class="ia-grp"><th colspan="7">${esc(KIND_GROUP[kind] ?? kind)} · ${xs.length}</th></tr>${xs.map(row).join('')}</tbody>`).join('')}</table>` : emptyState({ icon: 'check', title: 'No prerequisite in this group' })}`;
  }
  /** Dependencies: the shared Dependency Explorer, centred on the activity. */
  function iaDependencies(el, node = st.activity) {
    el.innerHTML = `<p class="pi-small pi-muted ia-dxnote">Upstream information inputs explain a prerequisite (e.g. DI-001 → DI-002 → DI-003 behind DEL-025); they are <b>not</b> counted as additional blockers of ${esc(st.activity)}. Validation states are shown as recorded and never confirmed here.</p><div class="ia-dx"></div>`;
    st.dx?.destroy?.();
    st.dx = mountDependencyExplorer(el.querySelector('.ia-dx'), { app, node });
  }
  /**
   * Model: the viewer is shown at once with the best available context, resolved again for every activity while the
   * tab is open (no intermediate click). A — confirmed element mapping: exactly those elements highlighted and fitted.
   * B — reliable floor: the schedule floor has a SAME-NAME storey with geometry in the reference model (the rule the
   * Project Overview uses): that floor across the models, fitted, nothing highlighted. C — otherwise: the whole building
   * with the disclosure. Floor context is never presented as an element mapping; no mapping or alias is confirmed here.
   */
  function iaModel(el) {
    if (!project?.acc.linked) { el.innerHTML = emptyState({ icon: 'cube', title: 'No BIM models for this project', text: app.accNotice(project) }); return; }
    if (st.panel && el.contains(st.panel.host)) { void applyContext(); return; } // same viewer: only the context changes
    dropModel();
    el.innerHTML = `<div class="ia-model"><div class="ia-mbar" data-ia="mbar"></div><div class="ia-viewer"></div></div>`;
    const vhost = el.querySelector('.ia-viewer');
    st.panel = mountViewerPanel(vhost, { levels: false, xray: false, legend: false, footnote: false, compactTools: true, fitPadding: 0.08,
      onRetry: () => { dropModel(); resetFailedViewer(); renderIaTab(); } });
    st.panel.host = vhost; st.mounts = (st.mounts ?? 0) + 1;
    st.ctx = null; // nothing applied to this viewer yet
    renderMbar();
    st.panel.busy(`Loading ${st.activity}…`);
    void applyContext();
  }
  const mapElements = id => { st.mapCache ??= new Map(); if (!st.mapCache.has(id)) st.mapCache.set(id, piRequest(`/intel/model-mappings/${encodeURIComponent(id)}/elements`).catch(e => { st.mapCache.delete(id); throw e; })); return st.mapCache.get(id); };
  /** The context for the selected activity: A (mapped), B (reliable floor), C (location not established). */
  function resolveContext(v, detail) {
    const a = detail.activity, entries = [...v.models().values()];
    if (detail.model?.status === 'mapped') return { kind: 'mapped', id: a.activityId };
    const ref = referenceOf(entries);
    if (!a.storey) return { kind: 'none', id: a.activityId, reason: 'the schedule gives no floor for this activity' };
    const r = floorMatch(entries, a.storey).find(x => x.code === ref?.code);
    if (!r?.storey) return { kind: 'none', id: a.activityId, reason: `${a.storey} has no storey of that name in the reference model (${ref?.code ?? 'none'})${r?.candidate ? `; ${r.candidate.name} has the same number but is not confirmed as ${a.storey}` : ''}` };
    const level = st.panel.levels().find(l => Math.abs(l.elevation - r.storey.elevation) <= 0.01);
    if (!level) return { kind: 'none', id: a.activityId, reason: `${a.storey} (${r.storey.name}) has no floor geometry in the model`, noGeometry: true };
    return { kind: 'floor', id: a.activityId, floor: a.storey, storey: r.storey.name, elevation: level.elevation, refCode: ref.code };
  }
  /** The context status: a compact chip in the viewer's toolbar row (it never covers the canvas or replaces the viewer). */
  function setStatus(html, tone = 'info') { st.status = html ? { html, tone } : null; renderMbar(); }
  async function applyContext({ refit = false } = {}) {
    const panelRef = st.panel, detail = st.detail;
    if (!panelRef || !detail) return;
    const mine = st.ctxSeq = (st.ctxSeq ?? 0) + 1;
    const stale = () => st.disposed || st.panel !== panelRef || st.detail !== detail || mine !== st.ctxSeq;
    let v;
    try { v = await panelRef.ready; } catch { panelRef.busy(null); return; } // the panel shows the error with Retry
    if (stale()) return;
    const a = detail.activity, next = resolveContext(v, detail), prev = st.ctx;
    const review = app.canConfigure && !app.preview ? ` <button type="button" class="pi-btn-text pi-small ia-mreview" data-go-map="${esc(a.activityId)}">Review mapping</button>` : '';
    if (next.kind === 'mapped') {
      setStatus(`<span class="pi-grow"><b>${esc(a.activityId)}</b> · loading the confirmed element mapping…</span>`, 'ok');
      let res;
      try { res = await mapElements(a.activityId); } catch (error) {
        if (stale()) return;
        panelRef.busy(null);
        setStatus(`<span class="pi-grow"><b>${esc(a.activityId)}</b> · the confirmed mapping could not be loaded: ${esc(error.message)}</span> <button type="button" class="pi-btn-text pi-small" data-iactxretry>Retry</button>`, 'bad');
        return;
      }
      if (stale()) return;
      const models = Object.fromEntries(Object.entries(res.models).map(([code, x]) => [code, x.globalIds]));
      const n = Object.values(models).reduce((s2, g) => s2 + g.length, 0);
      st.mapCodes = Object.keys(models);
      st.manual = null; v.showAll(); panelRef.showStorey(null, { fit: false });
      const floors = [...new Set(Object.values(res.models).map(x => x.storey?.name).filter(Boolean))];
      panelRef.setHighlight(models, { label: '' });
      const shown = v.highlightCount?.() ?? n;
      setStatus(`<span class="pi-grow"><b>${esc(a.activityId)}</b> · confirmed element mapping · ${Object.entries(res.models).map(([code, x]) => `${esc(code)} ${x.globalIds.length.toLocaleString()}${x.stale ? ' (older model version)' : ''}`).join(' · ')}${floors.length ? ` · ${esc(floors.map(levelLabel).join(', '))}` : ''} · coverage ${shown} of ${n} with geometry</span>`, 'ok');
      const box = n <= 3000 ? await v.boxOf?.(models) : null;
      if (stale()) return;
      if (box) await v.flyToBox(box); else panelRef.fit({ highlight: true });
      st.ctx = { ...next, key: `mapped:${a.activityId}` };
    } else {
      st.mapCodes = null;
      panelRef.setHighlight(null);
      const key = next.kind === 'floor' ? `floor:${next.elevation}` : 'none';
      // the same floor as the activity before (and the user has not changed the view): keep the viewer as it is
      const same = !refit && prev?.key === key && !st.manual && panelRef.shownStorey() === (next.kind === 'floor' ? next.elevation : null);
      if (!same) { st.manual = null; v.showAll(); panelRef.showStorey(next.kind === 'floor' ? next.elevation : null, { fit: false }); }
      if (next.kind === 'floor') setStatus(`<span class="pi-grow"><b>${esc(next.floor)} context</b> · Exact element mapping pending</span>${review}`, 'warn');
      else setStatus(`<span class="pi-grow" title="${esc(next.reason)}"><b>Activity location not established</b> — showing full building${next.noGeometry ? ` (${esc(next.reason)})` : ''}</span>${review}`, 'unk');
      if (!same) panelRef.fit();
      st.ctx = { ...next, key };
    }
    panelRef.busy(null);
    renderMbar();
  }
  /** The compact viewer toolbar: floor, model (federated by default), Fit, Reset, Expand; Isolate / Restore for a mapping. */
  function renderMbar() {
    const bar = body.querySelector('[data-ia="mbar"]'); if (!bar || !st.panel) return;
    const v = st.panel.viewer, a = st.detail?.activity;
    const levels = st.panel.levels(), shown = st.panel.shownStorey();
    const entries = v ? [...v.models().values()] : [];
    const visible = entries.filter(e => e.visible !== false);
    const model = visible.length === entries.length ? '' : visible.length === 1 ? visible[0].code : '';
    bar.innerHTML = `<span class="ia-xtitle"><b>${esc(a?.activityId ?? '')}</b> ${esc(a?.name ?? '')}</span>
      ${st.status ? `<span class="ia-mstate t-${st.status.tone}" role="status" title="${esc(st.status.html.replace(/<[^>]+>/g, '').replace(/Review mapping/, '').trim())}">${st.status.html}</span>` : ''}
      <select class="ia-msel" data-iamfloor aria-label="Floor" title="Floor shown" ${levels.length ? '' : 'disabled'}><option value="">All floors</option>${levels.map(l => `<option value="${l.elevation}" ${shown === l.elevation ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</select>
      <select class="ia-msel" data-iammodel aria-label="Model" title="Models shown (federated by default)" ${entries.length ? '' : 'disabled'}><option value="">All models</option>${entries.map(e => `<option value="${esc(e.code)}" ${model === e.code ? 'selected' : ''}>${esc(e.discipline ?? e.code)}</option>`).join('')}</select>
      ${st.mapCodes?.length ? '<button type="button" class="pi-btn pi-btn-sm" data-iaiso>Isolate</button><button type="button" class="pi-btn pi-btn-sm" data-iarestore>Restore</button>' : ''}
      <span class="ia-mspacer"></span>
      <button type="button" class="pi-btn pi-btn-sm" data-iafit title="Fit the visible model">Fit model</button>
      <button type="button" class="pi-btn pi-btn-sm" data-iareset title="Back to the activity's context">Reset view</button>
      <button type="button" class="pi-btn pi-btn-sm" data-iaexpand aria-pressed="${st.expanded ? 'true' : 'false'}" title="${st.expanded ? 'Exit expanded view (Esc)' : 'Expand viewer'}">${icon(st.expanded ? 'collapse' : 'expand', 14)} ${st.expanded ? 'Exit expanded view' : 'Expand'}</button>`;
  }
  /** Expanded: the investigation's own viewer fills the application (no second WebGL context); Esc or the button exits. */
  function setExpanded(on) {
    if (Boolean(st.expanded) === on) return;
    st.expanded = on;
    body.querySelector('.ia')?.classList.toggle('ia-expanded', on);
    document.documentElement.classList.toggle('pi-ia-expanded', on);
    renderMbar();
    // the size change refits through the panel's ResizeObserver (unless the user moved the camera)
  }
  const onKey = e => { if (e.key === 'Escape' && st.expanded) { e.stopPropagation(); setExpanded(false); } };
  document.addEventListener('keydown', onKey, true);
  function dropModel() { const p0 = st.panel; st.panel = null; st.ctx = null; st.mapCodes = null; setExpanded(false); if (p0) p0.destroy(); }
  /** Evidence: source registers, documents, references, provenance; technical metadata folded. */
  function iaEvidence(el) {
    const a = st.detail.activity, ps = a.prerequisites;
    const prov = x => (/SYNTHETIC|SIMULATED/.test(x ?? '') ? pill('unk', 'Simulated workflow record') : /ACC|VTT/.test(x ?? '') ? pill('ok', 'Actual ACC data') : pill('unk', x ?? 'unknown'));
    el.innerHTML = `<p class="pi-section-title">Activity</p><dl class="pi-dl pi-dl-tight"><dt>Schedule record</dt><dd>${esc(a.activityId)} · ${esc(a.activityType ?? '')} ${prov(a.provenance)}</dd><dt>Evidence sources</dt><dd>${esc((a.evidenceSources ?? []).join(', ') || '—')}</dd><dt>Last updated</dt><dd>${esc(a.lastUpdated ?? '—')}</dd></dl>
      <p class="pi-section-title">Prerequisite records (${ps.length})</p>
      <table class="pi-table ia-ev"><thead><tr><th>Record</th><th>Register / document</th><th>Validation</th><th>Provenance</th><th></th></tr></thead><tbody>
      ${ps.map((p, i) => `<tr><td><b>${esc(p.refId)}</b> ${esc(p.title)}${p.revision ? `<br><span class="pi-small pi-muted">revision ${esc(p.revision)}${p.documentNumber ? ` · ${esc(p.documentNumber)}` : ''}</span>` : ''}</td><td class="pi-small">${esc(p.source?.fileName ?? p.source?.register ?? '—')}${p.source?.row ? `, row ${esc(p.source.row)}` : ''}</td>
        <td class="pi-small">${esc(p.mappingSource ?? '')}${p.ruleNote ? `<br><span class="pi-muted">${esc(p.ruleNote)}</span>` : ''}</td><td>${prov(p.provenance)}</td><td><button type="button" class="pi-btn pi-btn-sm" data-prereq="${i}">Excerpts</button></td></tr>`).join('')}</tbody></table>
      <details class="kg-fold"><summary>Technical metadata</summary><dl class="pi-dl pi-dl-tight"><dt>Rules</dt><dd>${esc(st.detail.rulesId ?? '')} v${esc(st.detail.rulesVersion ?? '')}</dd><dt>Assessment date</dt><dd>${esc(st.detail.assessmentDate)}</dd><dt>Model mapping</dt><dd>${esc(st.detail.model.status)}</dd><dt>Imported</dt><dd>${esc(ps[0]?.source?.importedAt ?? '—')}</dd></dl></details>
      <p class="inv-notice">${esc(st.detail.notice)}</p>`;
  }
  /** One primary action for the activity's status (recovery only when it is not ready); the rest in a compact row. */
  function renderFooter() {
    const a = st.detail.activity, firstBlocker = a.prerequisites.find(p => p.classification === 'blocker') ?? a.prerequisites.find(p => p.classification === 'risk');
    const deliv = a.prerequisites.find(p => p.kind === 'deliverable' && p.classification !== 'passed');
    const notReady = a.status !== 'PASSES';
    body.querySelector('[data-ia="foot"]').innerHTML = `<span class="ia-foot-l"><button type="button" class="pi-btn pi-btn-sm" data-iaask>${icon('spark', 14)} Ask the Twin</button><button type="button" class="pi-btn pi-btn-sm" data-iareport>${icon('assignment', 14)} Generate report</button>${deliv ? `<button type="button" class="pi-btn pi-btn-sm" data-iaview="${a.prerequisites.indexOf(deliv)}">${icon('cube', 14)} View ${esc(deliv.refId)}</button>` : ''}<button type="button" class="pi-btn pi-btn-sm" data-iatab="dependencies">${icon('graph', 14)} Dependencies</button></span>
      ${notReady && firstBlocker ? `<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-iarecovery="${esc(firstBlocker.refId)}">${icon('mail', 15)} Draft recovery request</button>` : ''}`;
  }
  /** A prerequisite in the shared investigation modal (the My Workspace component); the evidence drawer when it is not a work item. */
  async function viewPrereq(index) {
    const p = st.detail?.activity.prerequisites[index];
    if (!p) return;
    st.ws ??= mountWorkspace({ host: document.createElement('div'), app, headless: true, returnSection: 'readiness' });
    const ok = await st.ws.investigate(`WI-${p.kind}-${p.refId}`).catch(() => false);
    if (!ok) openPrereq(index);
  }

  /** One compact line: who provides what is missing, and whether to escalate (Project Knowledge). */
  function whoLine(k) {
    if (!k) return '';
    const src = k.rootCause?.providers?.[0] ?? k.providers?.[0] ?? k.responsible?.[0];
    if (!src) return '';
    const person = src.contact?.status === 'assigned' ? src.contact.people[0].name : src.contact?.status === 'not_established' ? 'contact not established' : src.contact?.status ?? '';
    const esc1 = (k.rootCause?.escalation ?? k.escalation?.roles ?? []).map(e => e.role).join(', ');
    return `<span class="inv-pr-who">${icon('mail', 12)} ${k.rootCause ? `Needs ${esc(k.rootCause.id)} from ` : ''}${esc(src.role)}${person ? ` · ${esc(person)}` : ''}${k.escalation?.now && esc1 ? ` · <b>escalate to ${esc(esc1)}</b>` : ''}</span>`;
  }

  /** The responsibility section of a prerequisite's drawer: a short summary first, the detail folded away. */
  function knowledgeSection(k, p, activityId) {
    const roleRows = (label, xs) => (xs?.length ? `<dt>${label}</dt><dd>${xs.map(x => `<div>${esc(x.role)} ${kgStatus(x.status)}<br><small>${contactText(x.contact)}</small>${x.requiredBy ? `<br><small class="pi-muted">needed by ${esc(x.requiredBy)}${x.exchange ? ` · ${esc(x.exchange)}` : ''}</small>` : ''}</div>`).join('')}</dd>` : '');
    const rc = k.rootCause;
    const firstEvidence = xs => xs?.flatMap(x => x.evidence?.sources ?? []).slice(0, 4) ?? [];
    const owner = (rc ? rc.providers : k.responsible)?.[0] ?? null;
    const ownerPerson = owner?.contact?.status === 'assigned' ? owner.contact.people[0] : null;
    const proc = rc?.procedure ?? k.procedure;
    const esc1 = rc?.escalation ?? k.escalation?.roles ?? [];
    const impact = [k.affectedDeliverables?.length ? `${k.affectedDeliverables.length} deliverable${k.affectedDeliverables.length === 1 ? '' : 's'} (${k.affectedDeliverables.slice(0, 3).join(', ')}${k.affectedDeliverables.length > 3 ? '…' : ''})` : null,
      k.affectedActivities?.length ? `${k.affectedActivities.length} activit${k.affectedActivities.length === 1 ? 'y' : 'ies'} (${k.affectedActivities.slice(0, 3).join(', ')}${k.affectedActivities.length > 3 ? '…' : ''})` : null].filter(Boolean).join(' · ');
    return `<section class="inv-kg"><h4>Responsibility and information</h4>
      <div class="inv-kg-sum">
        <div><span>Actual finding</span><b>${esc(rc ? `${rc.id} ${rc.title ?? ''} — ${rc.status}` : p.explanation)}</b>${rc?.evidence ? `<small>${esc(String(rc.evidence).slice(0, 180))}${String(rc.evidence).length > 180 ? '…' : ''}</small>` : ''}</div>
        <div><span>Owner (provides it)</span><b>${esc(owner?.role ?? 'Not established')}</b><small>${ownerPerson ? `${esc(ownerPerson.name)}${ownerPerson.simulated ? ' · simulated contact' : ''}` : owner ? 'Contact not established' : 'No document names the provider'}</small></div>
        <div><span>Impact</span><b>${esc(impact || `${activityId} cannot be confirmed ready`)}</b><small>No delay in days is calculated.</small></div>
        <div><span>Recommended action</span><b>${esc(p.action ?? (proc ? `Request it from ${proc.firstContact}` : '—'))}</b>${k.escalation?.now ? `<small class="pi-text-warn">${esc(k.escalation.now)} Escalate to ${esc(esc1.map(e => e.role).join(', '))}.</small>` : ''}</div>
      </div>
      ${k.conflicts?.length ? `<p class="pi-alert pi-tone-bad">Documents disagree: ${k.conflicts.map(c => c.options.map(o => esc(o.value)).join(' vs ')).join('; ')}</p>` : ''}
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-draft-request="${esc(rc?.id ?? p.refId)}" data-draft-activity="${esc(activityId)}">${icon('mail', 15)} Draft information request</button></div>
      <details class="kg-fold"><summary>Who provides it, who is waiting, who is responsible</summary><dl class="pi-dl">
        ${rc?.evidence ? `<dt>Actual finding</dt><dd class="pi-small">${esc(rc.evidence)}${rc.sourceRefs ? `<br><span class="pi-muted">${esc(rc.sourceRefs)}</span>` : ''}</dd>` : ''}
        <dt>Why it matters</dt><dd>${esc(k.why ?? p.condition ?? p.explanation)}</dd>
        ${roleRows(rc ? 'Provides it' : 'Responsible', rc ? rc.providers : k.responsible)}
        ${roleRows('Waiting for it', rc ? rc.receivers : k.receivers)}
        ${rc ? roleRows(`Responsible for ${p.refId}`, k.responsible) : ''}
        ${k.affectedDeliverables?.length ? `<dt>Deliverables affected</dt><dd>${esc(k.affectedDeliverables.join(', '))}</dd>` : ''}
        ${k.affectedActivities?.length ? `<dt>Activities potentially affected</dt><dd>${esc(k.affectedActivities.join(', '))}</dd>` : ''}</dl></details>
      ${proc || esc1.length ? `<details class="kg-fold"><summary>Procedure and escalation</summary><dl class="pi-dl">
        ${proc ? `<dt>Procedure</dt><dd class="pi-small">${esc(proc.trigger)} — first contact ${esc(proc.firstContact)}</dd>` : ''}
        ${esc1.length ? `<dt>Escalation</dt><dd>${esc1.map(e => `${esc(e.role)} <small>${contactText(e.contact)}</small>`).join('<br>')}${k.escalation?.when ? `<br><small class="pi-muted">When: ${esc(k.escalation.when)}</small>` : ''}</dd>` : ''}</dl></details>` : ''}
      <details class="kg-fold"><summary>Document evidence</summary>${evidenceList(firstEvidence([...(rc?.providers ?? []), ...(rc?.receivers ?? []), ...(k.responsible ?? [])]))}</details></section>`;
  }

  const openDraft = (recordId, activityId) => openDraftEditor(drawer, recordId, activityId);

  function openPrereq(index) {
    const a = st.detail?.activity;
    const p = a?.prerequisites[index];
    if (!p) return;
    const k = st.detail?.knowledge?.[p.refId];
    const el = drawer.open({ title: `${p.refId} · ${p.title}`, subtitle: `${p.kindLabel} for ${a.activityId}`, body: `${k ? knowledgeSection(k, p, a.activityId) : ''}${evidenceBody(p, a.activityId)}` });
    el.querySelector('[data-draft-request]')?.addEventListener('click', e => { const b = e.currentTarget; void openDraft(b.dataset.draftRequest, b.dataset.draftActivity); });
    // Datasets with field-level provenance show the actual sources behind the prerequisite.
    if (project?.fixture === 'vtt' && p.kind !== 'activity') void appendEvidence(el.querySelector('.pi-drawer-body') ?? el, p.kind, p.refId);
  }

  // ------------------------------------------------------------------ shell
  async function refresh() {
    if (!project) { body.innerHTML = emptyState({ icon: 'dashboard', title: 'No project yet', text: 'Create a project or load a dataset in Settings.' }); return; }
    const mine = ++st.seq;
    if (!st.overview) body.innerHTML = loadingState();
    let overview;
    try { overview = await piRequest(`/intel/overview${ctx.query()}`); } catch (error) {
      if (st.disposed || mine !== st.seq) return;
      toolbar.error(error.message);
      if (!st.overview) body.innerHTML = errorState(error);
      return;
    }
    if (st.disposed || mine !== st.seq) return;
    st.overview = overview; st.superseded = null;
    toolbar.error('');
    toolbar.update(overview);
    $('[data-pw="date"]').textContent = asOfText(overview.context);
    $('[data-pw="window"]').textContent = windowText(overview.context);
    if (st.tab === 'investigation' && body.querySelector('.ia')) void renderInvestigation(); else render();
  }
  function render() {
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === st.tab));
    dropModel(); st.dx?.destroy?.(); st.dx = null;
    setUrl();
    if (!st.overview?.recordCount) {
      body.innerHTML = emptyState({ icon: 'upload', title: 'No project records', text: 'The readiness assessment needs the schedule and the other registers. ACC does not provide them for this project, so they are imported.',
        actions: '<button type="button" class="pi-btn pi-btn-primary" data-go-imports>Import registers or load the demo scenario</button>' });
      return;
    }
    if (st.tab === 'lookahead') renderLookahead(); else void renderInvestigation();
  }

  host.addEventListener('click', event => {
    if (st.disposed) return;
    const t = event.target.closest('button, tr[data-activity], tr[data-iapr]');
    if (!t) return;
    if (t.dataset.subtab) { if (st.tab === 'lookahead') st.laScroll = body.querySelector('.la-table .pi-panel-scroll')?.scrollTop ?? 0; st.tab = t.dataset.subtab; render(); return; }
    // activity investigation
    if (t.dataset.iaf) { st.iaFilter = t.dataset.iaf; renderActivityList(); return; }
    if (t.dataset.iatab) { setIaTab(t.dataset.iatab); return; }
    if (t.dataset.iacat) { st.prFilter = 'outstanding'; setIaTab('prereqs'); return; }
    if (t.dataset.iago !== undefined) { st.open.add(Number(t.dataset.iago)); setIaTab('prereqs'); return; }
    if (t.dataset.prf) { st.prFilter = t.dataset.prf; renderIaTab(); return; }
    if (t.dataset.iaview !== undefined) { void viewPrereq(Number(t.dataset.iaview)); return; }
    if (t.dataset.iapr !== undefined) { const i = Number(t.dataset.iapr); if (st.open.has(i)) st.open.delete(i); else st.open.add(i); const el = body.querySelector('[data-ia="body"]'), y = el.scrollTop; renderIaTab(); el.scrollTop = y; return; }
    if (t.dataset.iadx) { st.iaTab = 'dependencies'; for (const b of body.querySelectorAll('[data-iatab]')) b.setAttribute('aria-selected', String(b.dataset.iatab === 'dependencies')); setUrl(); dropModel(); iaDependencies(body.querySelector('[data-ia="body"]'), t.dataset.iadx); return; }
    if (t.dataset.iaiso !== undefined) { if (st.mapCodes?.length === 1) { st.manual = 'isolate'; st.panel?.isolate(st.mapCodes[0]); renderMbar(); } return; }
    if (t.dataset.iarestore !== undefined) { st.manual = null; st.panel?.isolate('all'); renderMbar(); return; }
    if (t.dataset.iafit !== undefined) { st.panel?.fit(); return; }
    if (t.dataset.iareset !== undefined) { st.manual = null; void applyContext({ refit: true }); return; }
    if (t.dataset.iaexpand !== undefined) { setExpanded(!st.expanded); return; }
    if (t.dataset.iactxretry !== undefined) { void applyContext({ refit: true }); return; }
    if (t.dataset.iasummore !== undefined) { const sum = body.querySelector('.ia-sum'); const open = !sum.classList.contains('ia-sum-open'); sum.classList.toggle('ia-sum-open', open); t.setAttribute('aria-expanded', String(open)); t.textContent = open ? 'Less' : 'Details'; return; }
    if (t.dataset.iaask !== undefined) { const a = st.detail?.activity; if (!a) return; app.askTwin?.open(); void app.askTwin?.ask(a.status === 'PASSES' ? `Is ${a.activityId} ready to start?` : `Why is ${a.activityId} ${a.status === 'BLOCKED' ? 'blocked' : 'at risk'} and what needs to happen before it can start?`); return; }
    if (t.dataset.iareport !== undefined) { void openGenerateDialog({ anchor: t, hubId: 'readiness', role: app.role.id, visual: window.__piAskVisual ?? null }); return; }
    if (t.dataset.iarecovery) { void openDraftEditor(drawer, t.dataset.iarecovery, st.detail?.activity.activityId ?? null, 'recovery'); return; }
    if (t.dataset.activity) { st.laScroll = body.querySelector('.la-table .pi-panel-scroll')?.scrollTop ?? 0; st.activity = t.dataset.activity; st.tab = 'investigation'; render(); return; }
    if (t.dataset.select) { st.activity = t.dataset.select; void renderInvestigation(); return; }
    if (t.dataset.prereq !== undefined) { openPrereq(Number(t.dataset.prereq)); return; }
    if (t.dataset.chain) {
      const [kind, ref] = t.dataset.chain.split(':');
      if (kind === 'prereq') openPrereq(Number(ref));
      else if (st.overview.activities.some(x => x.activityId === ref)) { st.activity = ref; void renderInvestigation(); }
      return;
    }
    if (t.dataset.goMap !== undefined) { app.go('data', { tab: 'model', focus: `model-${t.dataset.goMap}` }); return; }
    if (t.dataset.goImports !== undefined) { app.go('data', { tab: 'imports' }); return; }
    if (t.dataset.act === 'clear') { st.q = ''; ctx.set({ filters: {} }); }
  });
  host.addEventListener('change', event => {
    const t = event.target;
    if (t.dataset.iamfloor !== undefined && st.panel) { st.manual = 'floor'; st.panel.showStorey(t.value === '' ? null : Number(t.value)); return; }
    if (t.dataset.iammodel !== undefined && st.panel) { st.manual = 'model'; st.panel.isolate(t.value || 'all'); return; }
  });
  host.addEventListener('input', event => { if (event.target.dataset.q !== undefined) { st.q = event.target.value; lookaheadRows(); } });
  host.addEventListener('keydown', event => { const r = event.target.closest('tr[data-iapr]'); if (r && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); r.click(); } });
  const onResize = () => { sizeWorkspace(); sizeWorkspace('.la'); };
  window.addEventListener('resize', onResize);

  const off = ctx ? ctx.onChange(() => { void refresh(); }) : () => {};
  void refresh();
  window.__piIaModel = { state: () => ({ activity: st.activity, tab: st.iaTab, context: st.ctx ? { kind: st.ctx.kind, id: st.ctx.id, floor: st.ctx.floor ?? null, storey: st.ctx.storey ?? null, elevation: st.ctx.elevation ?? null, key: st.ctx.key } : null, mounts: st.mounts ?? 0, expanded: Boolean(st.expanded), manual: st.manual ?? null }) }; // read-only, for checks
  return { destroy() { st.disposed = true; document.removeEventListener('keydown', onKey, true); off(); window.removeEventListener('resize', onResize); toolbar?.destroy(); dropModel(); st.dx?.destroy?.(); st.ws?.destroy?.(); drawer.close(); } };
}
