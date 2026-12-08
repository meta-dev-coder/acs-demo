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
  loadingState, prioritise, readinessKpis, sourceChip, statusPill, subtabs, STATUS_COLOR,
} from '../ui/components.js';
import { mountViewerPanel } from '../ui/viewerPanel.js';
import './views.css';

export const WORKSPACE_TABS = Object.freeze([['lookahead', 'Construction look-ahead', 'calendar'], ['investigation', 'Activity investigation', 'search']]);
const KIND_ICON = { review: 'assignment', deliverable: 'cube', issue: 'hub', procurement: 'cart', designInput: 'insights', auditFinding: 'check', modellingTask: 'layers', activity: 'calendar' };

export function mountIntelligence({ host, app, tab: forcedTab = null }) {
  const params = new URLSearchParams(location.search);
  const st = {
    tab: WORKSPACE_TABS.some(([id]) => id === (forcedTab ?? params.get('tab'))) ? (forcedTab ?? params.get('tab')) : 'lookahead',
    activity: params.get('activity'), overview: null, disposed: false, q: '', seq: 0,
    panel: null, detail: null,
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
      <td>${esc(a.storey)}${a.zone ? `<small class="pi-muted"> · ${esc(a.zone)}</small>` : ''}</td><td class="pi-ellipsis" title="${esc(a.responsibleOwner)}">${esc(a.responsibleOwner)}</td><td>${dayShort(a.plannedStart)}</td><td>${statusPill(a.status, { small: true })}</td>
      <td class="num">${a.directBlockerCount || '—'}</td><td class="num">${a.riskCount || '—'}</td>${ganttCell(a, st.overview)}</tr>`).join('')
      || `<tr><td colspan="9">${emptyState({ icon: 'search', title: 'No activities match', text: 'Change or clear the filters.' })}</td></tr>`;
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
        <div class="pi-panel-body flush pi-panel-scroll"><table class="pi-table pi-table-click la-grid"><thead><tr><th>ID</th><th>Activity</th><th>Level</th><th>Responsible</th><th>Start</th><th>Status</th><th class="num">Blockers</th><th class="num">Risks</th>${ganttHead(o)}</tr></thead><tbody data-la="rows"></tbody></table></div>
      </section></div>`;
    lookaheadRows();
  }

  // ------------------------------------------------------------------ investigation
  function renderInvestigationShell() {
    body.innerHTML = `<div class="inv">
      <aside class="pi-panel inv-list"><div class="inv-search"><label class="pi-search">${icon('search', 16)}<input type="search" placeholder="Search activities" data-ctl="act-q"></label></div><ul class="inv-items"></ul></aside>
      <div class="inv-centre">
        <section class="pi-panel inv-summary" data-inv="summary">${loadingState()}</section>
        <section class="pi-panel inv-model"><div class="pi-panel-body inv-viewer"></div></section>
        <section class="pi-panel inv-chain"><header class="pi-panel-head"><h2>Dependency chain</h2><span class="pi-muted pi-small">upstream inputs → prerequisite → activity → exposed successors</span></header><div class="pi-panel-body" data-inv="chain"></div></section>
      </div>
      <aside class="pi-panel inv-right"><header class="pi-panel-head"><h2 data-inv="ptitle">Outstanding prerequisites</h2></header><div class="pi-panel-body flush pi-panel-scroll" data-inv="prereqs"></div></aside>
    </div>`;
    if (project?.acc.linked) st.panel = mountViewerPanel(body.querySelector('.inv-viewer'), { levels: true, levelsOpen: false, xray: false, legend: false, footnote: false, compactTools: true });
    else body.querySelector('.inv-viewer').innerHTML = emptyState({ icon: 'cube', title: 'No BIM models for this project', text: app.accNotice(project) });
    body.querySelector('[data-ctl="act-q"]').oninput = renderActivityList;
  }
  function renderActivityList() {
    const q = body.querySelector('[data-ctl="act-q"]')?.value.toLowerCase() ?? '';
    const ordered = [...prioritise(st.overview.activities), ...st.overview.activities.filter(a => a.status === 'PASSES')];
    body.querySelector('.inv-items').innerHTML = ordered.filter(a => !q || `${a.activityId} ${a.name}`.toLowerCase().includes(q)).map(a => `<li><button type="button" data-select="${esc(a.activityId)}" class="${a.activityId === st.activity ? 'active' : ''}">
      <span class="pi-dot ${STATUS_TONE[a.status]}"></span><span class="pi-grow"><b>${esc(a.activityId)}</b><span class="pi-ellipsis">${esc(a.name)}</span></span>
      <span class="inv-item-meta">${dayShort(a.plannedStart)}<small class="${a.directBlockerCount ? 'pi-text-bad' : a.riskCount ? 'pi-text-warn' : 'pi-muted'}">${a.directBlockerCount ? `${a.directBlockerCount} blk` : a.riskCount ? `${a.riskCount} risk` : a.status === 'PASSES' ? 'ready' : 'unknown'}</small></span></button></li>`).join('');
  }
  async function renderInvestigation() {
    if (!st.activity) st.activity = prioritise(st.overview.activities)[0]?.activityId ?? st.overview.activities[0]?.activityId;
    if (!body.querySelector('.inv')) renderInvestigationShell();
    renderActivityList();
    setUrl();
    let detail;
    try { detail = await piRequest(`/intel/activities/${encodeURIComponent(st.activity)}${ctx.query()}`); } catch (error) { body.querySelector('[data-inv="summary"]').innerHTML = errorState(error); return; }
    if (st.disposed || st.tab !== 'investigation') return;
    st.detail = detail;
    const a = detail.activity;
    const successor = detail.successors[0];
    body.querySelector('[data-inv="summary"]').innerHTML = `<div class="inv-sum">
      <div class="inv-sum-title"><span class="pi-id">${esc(a.activityId)}</span><h2>${esc(a.name)}</h2>${statusPill(a.status)}</div>
      <div class="inv-facts">
        <div><span>Planned start</span><b>${day(a.plannedStart)} → ${dayShort(a.plannedFinish)}</b></div>
        <div><span>Successor</span><b title="${esc(successor?.name ?? '')}">${esc(successor ? `${successor.id} · ${dayShort(successor.plannedStart)}` : '—')}</b></div>
        <div><span>Responsible</span><b title="${esc(a.responsibleOwner)}">${esc(a.responsibleOwner)}</b></div>
        <div><span>Outstanding</span><b><em class="pi-text-bad">${a.directBlockerCount} blocker${a.directBlockerCount === 1 ? '' : 's'}</em> · <em class="pi-text-warn">${a.riskCount} risk${a.riskCount === 1 ? '' : 's'}</em>${a.unknownCount ? ` · ${a.unknownCount} unknown` : ''}</b></div>
      </div><p class="inv-explain">${esc(a.explanation)}</p></div>`;
    // Model: confirmed mapping highlighted; otherwise say so (never a guess).
    const panelRef = st.panel;
    if (panelRef) void panelRef.ready.then(async () => {
      if (st.disposed || st.detail !== detail) return;
      if (detail.model.status === 'mapped') {
        const res = await piRequest(`/intel/model-mappings/${encodeURIComponent(a.activityId)}/elements`);
        const models = Object.fromEntries(Object.entries(res.models).map(([code, m]) => [code, m.globalIds]));
        const summary = Object.entries(res.models).map(([code, m]) => `${code}${m.storey ? ` ${m.storey.name}` : ''}: ${m.globalIds.length.toLocaleString()} elements`).join(' · ');
        panelRef.setHighlight(models, { label: `<b>${esc(a.activityId)}</b> confirmed model mapping · ${esc(summary)}` });
      } else {
        // Frame the level the schedule states for the activity (a documented location, not an element mapping); nothing is highlighted.
        const level = a.storey && /\d/.test(a.storey) ? a.storey : null;
        if (level) panelRef.setLevel(level);
        panelRef.setHighlight(null, { required: true, requiredText: `${a.activityId} has no confirmed link to IFC elements, so nothing is highlighted.${level ? ` Showing ${level}, the level the schedule states.` : ''}` });
        const banner = body.querySelector('.pi-vbanner');
        banner?.insertAdjacentHTML('beforeend', `<button type="button" class="pi-btn pi-btn-sm" data-go-map="${esc(a.activityId)}">Map…</button>`);
      }
    }).catch(() => {});
    // Dependency chain: upstream of the first prerequisite that has one (else the predecessors) → it → the activity → exposed successors.
    const chainSource = a.prerequisites.find(p => p.upstream?.length);
    const tone = state => (state === 'PASSED' ? 'ok' : state === 'PENDING' ? 'warn' : state === 'UNKNOWN' ? 'unk' : 'bad');
    const nodes = chainSource
      ? [...chainSource.upstream.map(n => ({ title: n.title, sub: `${n.id} · ${n.status ?? ''}`, tone: tone(n.state) })),
        { title: chainSource.title, sub: chainSource.refId, tone: chainSource.classification === 'blocker' ? 'bad' : 'warn', action: `prereq:${a.prerequisites.indexOf(chainSource)}` }]
      : a.prerequisites.filter(p => p.kind === 'activity').map(p => ({ title: p.title, sub: p.refId, tone: tone(p.state), action: `act:${p.refId}` }));
    nodes.push({ title: a.activityId, sub: a.name, kind: 'target' });
    for (const s of (a.affectedSuccessors?.length ? a.affectedSuccessors : detail.successors.map(x => ({ activityId: x.id, name: x.name, plannedStart: x.plannedStart }))))
      nodes.push({ title: s.activityId, sub: `${s.name} · ${dayShort(s.plannedStart)}`, kind: a.affectedSuccessors?.length ? 'exposed' : '', action: `act:${s.activityId}` });
    body.querySelector('[data-inv="chain"]').innerHTML = dependencyChain(nodes, {
      note: chainSource ? `Upstream inputs explain ${chainSource.refId}; they are not counted as additional blockers.${a.affectedSuccessors?.length ? ' Exposed successors are at risk while this activity is not ready; no delay in days is calculated.' : ''}` : (a.affectedSuccessors?.length ? 'Exposed successors are at risk while this activity is not ready; no delay in days is calculated.' : ''),
    });
    // Prerequisites, grouped by classification.
    const groups = [['blocker', 'Blockers'], ['risk', 'Risks'], ['unknown', 'Unknown evidence']];
    const outstanding = a.prerequisites.filter(p => ['blocker', 'risk', 'unknown'].includes(p.classification));
    body.querySelector('[data-inv="ptitle"]').textContent = `Outstanding prerequisites (${outstanding.length})`;
    const item = p => `<li><button type="button" class="inv-pr" data-prereq="${a.prerequisites.indexOf(p)}">
      <span class="inv-pr-top">${icon(KIND_ICON[p.kind] ?? 'info', 16)}<b>${esc(p.revision ? `${p.revision} ` : '')}${esc(p.title)}</b>${classPill(p.classification)}</span>
      <span class="inv-pr-meta">${esc(p.refId)} · ${esc(p.owner ?? '—')} · needed ${dayShort(p.requiredBy)}${p.recoveryDate ? ` · recovery ${dayShort(p.recoveryDate)}` : ''}</span>
      <span class="inv-pr-tags"><span class="pi-tag" title="${esc(p.ruleNote ?? (p.mappedGate === p.gate ? 'Gate as mapped' : ''))}">${esc(p.gate)}${p.mappedGate && p.mappedGate !== p.gate ? ` (mapped ${esc(p.mappedGate)})` : ''}</span><span class="pi-tag${p.protected ? ' protected' : ''}" title="${p.protected ? 'Protected requirement: configuration cannot make it advisory' : ''}">${p.protected ? `${icon('lock', 12)} ` : ''}${esc(p.category ?? '')}</span>${p.crossDiscipline ? `<span class="pi-tag cross" title="Dependency on another discipline; kept when the view is filtered">Cross-disciplinary · ${esc((p.disciplines ?? []).join(' / '))}</span>` : ''}</span>
      ${p.classification !== 'passed' && p.action ? `<span class="inv-pr-action">${esc(p.action)}</span>` : ''}${whoLine(detail.knowledge?.[p.refId])}</button></li>`;
    const passed = a.prerequisites.filter(p => p.classification === 'passed');
    body.querySelector('[data-inv="prereqs"]').innerHTML = (outstanding.length ? groups.map(([c, label]) => {
      const list = a.prerequisites.filter(p => p.classification === c);
      return list.length ? `<div class="inv-group"><p class="pi-section-title">${label} · ${list.length}</p><ul class="inv-prs">${list.map(item).join('')}</ul></div>` : '';
    }).join('') : emptyState({ icon: 'check', title: 'No outstanding prerequisites', text: 'Every configured check for this activity passed.' }))
      + (passed.length ? `<details class="inv-group"><summary class="pi-section-title">Passed · ${passed.length}</summary><ul class="inv-prs">${passed.map(item).join('')}</ul></details>` : '')
      + `<p class="inv-notice">${esc(detail.notice)}</p>`;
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
    st.overview = overview;
    toolbar.error('');
    toolbar.update(overview);
    $('[data-pw="date"]').textContent = asOfText(overview.context);
    $('[data-pw="window"]').textContent = windowText(overview.context);
    if (st.tab === 'investigation' && body.querySelector('.inv')) void renderInvestigation(); else render();
  }
  function render() {
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === st.tab));
    st.panel?.destroy(); st.panel = null;
    setUrl();
    if (!st.overview?.recordCount) {
      body.innerHTML = emptyState({ icon: 'upload', title: 'No project records', text: 'The readiness assessment needs the schedule and the other registers. ACC does not provide them for this project, so they are imported.',
        actions: '<button type="button" class="pi-btn pi-btn-primary" data-go-imports>Import registers or load the demo scenario</button>' });
      return;
    }
    if (st.tab === 'lookahead') renderLookahead(); else void renderInvestigation();
  }

  host.addEventListener('click', event => {
    const t = event.target.closest('button, tr[data-activity]');
    if (!t) return;
    if (t.dataset.subtab) { st.tab = t.dataset.subtab; render(); return; }
    if (t.dataset.activity) { st.activity = t.dataset.activity; st.tab = 'investigation'; render(); return; }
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
  host.addEventListener('input', event => { if (event.target.dataset.q !== undefined) { st.q = event.target.value; lookaheadRows(); } });

  const off = ctx ? ctx.onChange(() => { void refresh(); }) : () => {};
  void refresh();
  return { destroy() { st.disposed = true; off(); toolbar?.destroy(); st.panel?.destroy(); drawer.close(); } };
}
