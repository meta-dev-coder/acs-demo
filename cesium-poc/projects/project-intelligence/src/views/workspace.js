/**
 * My Workspace (Phase 3 / 3.1) and the work REGISTERS (Issues & Risks, BIM Coordination, Issue Resolution, Model Quality,
 * Information Exchanges, Design Inputs, Submissions & Reviews, My Modelling Tasks, Model Corrections).
 *
 * One view, one data source (GET /intel/workspace: the server's priority projection over the same records, assessment
 * and knowledge graph), laid out per role:
 *
 *   Project Manager       readiness distribution + critical activities table + selected activity (blocking conditions)
 *   BIM Manager           model quality by model + findings + selected finding (requirement, elements, correction)
 *   Information Manager   delivery timeline + exchanges table (provider, receiver, date, validation) + selected item
 *   BIM Coordinator       issue list + selected issue with the federated model INTEGRATED (highlight, fly, isolate)
 *   Document Controller   document workflow queue table + selected document (workflow action)
 *   Design Engineer       discipline perspective + inputs / gaps / reviews + selected input (provider, evidence)
 *   BIM Modeller          task & correction queue + selected item with the model INTEGRATED
 *
 * The selected item answers: what is the problem, why it matters, who is responsible, when it is required, what to do
 * next (one primary action). Details, dependencies, evidence and the model (when not integrated) are in tabs. Nothing
 * here computes readiness, confirms a relationship or sends anything.
 */
import { piRequest } from '../ui/api.js';
import { esc, icon } from '../ui/dom.js';
import { createDrawer, day, dependencyChain, emptyState, errorState, loadingState, pill, segmented } from '../ui/components.js';
import { mountAssessmentToolbar } from '../ui/assessmentContext.js';
import { mountViewerPanel } from '../ui/viewerPanel.js';
import { openDraftEditor } from './knowledge.js';
import { RELATED, entryById } from '../model/navigation.js';
import './views.css';

const TYPE = { activity_readiness: ['calendar', 'Activity'], information_input: ['sync', 'Information input'], deliverable: ['assignment', 'Deliverable'], document_review: ['clipboard', 'Document review'],
  coordination: ['hub', 'Coordination finding'], model_finding: ['check', 'Model finding'], modelling_task: ['cube', 'Modelling task'], procurement: ['cart', 'Procurement'], information_gap: ['warning', 'Information gap'], governance_review: ['lock', 'Governance review'] };
const ROLE_ICON = { 'project-manager': 'calendar', 'bim-manager': 'check', 'information-manager': 'assignment', 'bim-coordinator': 'hub', 'document-controller': 'clipboard', 'design-engineer': 'insights', 'bim-modeller': 'cube' };
const DISCIPLINE_ROLES = new Set(['design-engineer', 'bim-modeller']);
/** Per role (or register): list presentation, columns, integrated model, summary widget. */
const LAYOUT = {
  'project-manager': { list: 'table', columns: ['item', 'when', 'status', 'outstanding', 'owner'], widget: 'readiness', firstTypes: ['activity_readiness'] },
  'bim-manager': { list: 'cards', widget: 'modelQuality' },
  'information-manager': { list: 'table', columns: ['item', 'provider', 'when', 'status', 'validation'], widget: 'delivery' },
  'bim-coordinator': { list: 'cards', viewer: 'integrated' },
  'document-controller': { list: 'table', columns: ['item', 'reference', 'owner', 'when', 'status'], widget: 'delivery' },
  'design-engineer': { list: 'cards' },
  'bim-modeller': { list: 'cards', viewer: 'integrated' },
};
const REGISTER_LAYOUT = {
  'issues-risks': { list: 'table', columns: ['item', 'type', 'activities', 'when', 'status', 'owner'] },
  coordination: { list: 'table', columns: ['item', 'review', 'activities'], viewer: 'integrated' },
  'issue-resolution': { list: 'table', columns: ['item', 'review', 'next'], viewer: 'integrated' },
  'model-quality': { list: 'table', columns: ['item', 'model', 'elements', 'status', 'owner', 'when'], widget: 'modelQuality' },
  exchanges: { list: 'table', columns: ['item', 'provider', 'receiver', 'when', 'status', 'validation'] },
  'design-inputs': { list: 'table', columns: ['item', 'provider', 'receiver', 'when', 'status', 'validation'] },
  submissions: { list: 'table', columns: ['item', 'reference', 'revision', 'owner', 'reviewer', 'when', 'status'] },
  'modelling-tasks': { list: 'table', columns: ['item', 'waiting', 'when', 'status'], viewer: 'integrated' },
  'critical-deliverables': { list: 'table', columns: ['item', 'activities', 'when', 'status', 'owner'] },
  'model-deliverables': { list: 'table', columns: ['item', 'reference', 'when', 'status', 'owner'] },
  acknowledgements: { list: 'table', columns: ['item', 'reference', 'revision', 'reviewer', 'ack', 'status'] },
  'model-corrections': { list: 'table', columns: ['item', 'model', 'elements', 'when'], viewer: 'integrated' },
};
const COL = { item: 'Item', when: 'Date', status: 'Status', outstanding: 'Outstanding', owner: 'Responsible', provider: 'Provider', receiver: 'Receiver', validation: 'Dependency', reference: 'Reference', revision: 'Revision',
  reviewer: 'Reviewer', ack: 'Acknowledged', type: 'Type', activities: 'Activities', location: 'Location', review: 'Review state', next: 'Needs', model: 'Model', elements: 'Elements', waiting: 'Waiting for' };
const PAGE = 9;
const shortDate = d => (d ? day(d) : '');
const daysBetween = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
const trim = (t, n) => { const s = String(t ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

export function mountWorkspace({ host, app, register = null }) {
  const params = new URLSearchParams(location.search);
  const ctx = app.assessment;
  const role = app.role.id;
  const layout = register ? REGISTER_LAYOUT[register] ?? { list: 'table', columns: ['item', 'when', 'status', 'owner'] } : LAYOUT[role] ?? { list: 'cards' };
  const st = { discipline: params.get('discipline') ?? localStorage.getItem(`pi.ws.discipline.${role}`) ?? '', acting: params.get('acting') ?? '', view: register ? 'priorities' : params.get('wsview') ?? 'priorities',
    kpi: null, type: '', selected: params.get('item') ?? null, data: null, detail: null, tab: 'details', panel: null, panelHost: null, disposed: false, shown: PAGE };
  const drawer = createDrawer();
  host.innerHTML = `<section class="pi-page ws ${register ? `ws-register ws-reg-${register}` : `ws-role-${role}`}">
    <header class="ws-head"><div class="ws-title"><h1 data-ws="title">${register ? '' : 'My Workspace'}</h1><div class="ws-persona" data-ws="persona"></div></div><div data-ws="ctx" class="ws-ctx"></div></header>
    <div class="ws-limit" data-ws="limit" hidden></div>
    <div class="ws-kpis" data-ws="kpis"></div>
    <div class="ws-main ${layout.viewer === 'integrated' ? 'ws-main-viewer' : layout.list === 'table' ? 'ws-main-table' : ''}"><div class="ws-col"><div data-ws="widget"></div><section class="pi-panel ws-list"><header class="pi-panel-head ws-list-head" data-ws="listhead"></header><div class="pi-panel-body flush" data-ws="list"></div></section></div>
      <section class="pi-panel ws-detail" data-ws="detail"><div class="pi-panel-body">${loadingState()}</div></section></div></section>`;
  const $ = s => host.querySelector(s);
  if (ctx) mountAssessmentToolbar($('[data-ws="ctx"]'), ctx, { filters: [] });
  const q = () => { const p = new URLSearchParams((ctx?.query() ?? '').replace(/^\?/, '')); p.set('role', role); if (st.discipline) p.set('discipline', st.discipline); if (st.acting) p.set('acting', st.acting); if (register) p.set('register', register); return `?${p}`; };
  const setUrl = () => { const p = new URLSearchParams(location.search); for (const [k, v] of [['discipline', st.discipline], ['acting', st.acting], ['wsview', st.view === 'priorities' ? '' : st.view], ['item', st.selected]]) if (v) p.set(k, v); else p.delete(k); history.replaceState(null, '', `?${p}`); };

  async function load() {
    try { st.data = await piRequest(`/intel/workspace${q()}`); } catch (error) { $('[data-ws="detail"] .pi-panel-body').innerHTML = errorState(error); return; }
    if (st.disposed) return;
    header(); kpis(); widget(); list();
    const visible = filtered();
    if (!visible.some(i => i.id === st.selected) && !(st.view !== 'priorities' && st.selected)) st.selected = visible[0]?.id ?? null;
    setUrl();
    if (st.selected) void select(st.selected);
    else $('[data-ws="detail"] .pi-panel-body').innerHTML = emptyState({ icon: 'check', title: register ? 'Nothing in this register' : 'Nothing needs your attention', text: register ? 'No record of this kind for the selected period and filters.' : 'No work item in this perspective for the selected period, discipline and roles.' });
  }

  // ---------------------------------------------------------------- header: role perspective, discipline, role mapping
  function header() {
    const d = st.data, r = d.role, reg = d.register;
    $('[data-ws="title"]').textContent = reg ? reg.title : 'My Workspace';
    const mapping = d.persona.mapping;
    const mapChip = mapping === 'confirmed' ? pill('ok', 'role mapping confirmed') : mapping === 'suggested' ? `<span class="pi-status sm info" title="${esc(d.persona.basis)}">suggested mapping</span>` : mapping === 'unmapped' ? pill('warn', 'Role perspective — not mapped') : '';
    const people = d.persona.people.flatMap(p => (p.contact?.people ?? []).map(x => ({ ...x, role: p.role })));
    const canMap = app.canConfigure && !app.preview;
    const discSelect = list2 => `<span class="sep">·</span><select data-ws-discipline aria-label="Discipline"><option value="">All disciplines</option>${list2.map(x => `<option ${x === st.discipline ? 'selected' : ''}>${esc(x)}${d.disciplines.includes(x) ? '' : ' (not used by this project)'}</option>`).join('')}</select>`;
    $('[data-ws="persona"]').innerHTML = `${icon(ROLE_ICON[r.id] ?? 'person', 20)}<b>${esc(r.label)}</b>${reg ? `<span class="pi-muted ws-sub">${esc(reg.subtitle)}</span>` : ''}
      ${!reg && (DISCIPLINE_ROLES.has(r.id) || st.discipline) && d.disciplines.length ? discSelect([...new Set([...d.disciplines, ...(st.discipline ? [st.discipline] : [])])]) : ''}
      ${reg && reg.discipline && d.disciplines.length ? discSelect(d.disciplines).replace('<span class="sep">·</span>', '') : ''}
      ${!reg ? `<span class="sep">·</span>${d.persona.options.length > 1 || st.acting ? `<select data-ws-acting aria-label="Acting as" title="${esc(d.persona.basis)}"><option value="">${esc(d.persona.roles.length === 1 ? d.persona.roles[0] : `${d.persona.roles.length} project roles`)}</option>${d.persona.options.map(o => `<option value="${esc(o)}" ${o === st.acting ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : d.persona.roles.length ? `<span class="ws-acting" title="${esc(d.persona.basis)}">${esc(d.persona.roles[0])}</span>` : ''} ${mapChip}
        ${mapping === 'unmapped' || mapping === 'suggested' ? (canMap ? '<button type="button" class="pi-link" data-map>Map roles</button>' : '<span class="pi-small pi-muted">an administrator confirms role mappings</span>') : ''}
        ${people.length ? `<span class="ws-people pi-small pi-muted">${esc(people.slice(0, 2).map(p => p.name).join(', '))}${people.length > 2 ? ` +${people.length - 2}` : ''}${people.some(p => p.simulated) ? ' (simulated)' : ''}</span>` : ''}` : ''}
      <span class="ws-info" title="${esc(`${r.question} The role is a perspective, not a permission: it changes what is put first, never what you may see or do.`)}">${icon('info', 15)}</span>
      ${!reg && (RELATED[r.id] ?? []).length ? `<span class="ws-related">${(RELATED[r.id]).map(id => `<button type="button" class="pi-link" data-goto="${id}">${esc(entryById(id)?.label ?? id)} ${icon('arrow', 13)}</button>`).join('')}</span>` : ''}`;
    const lim = $('[data-ws="limit"]');
    const note = reg?.limitation ?? (mapping === 'unmapped' && !reg ? `No project role is mapped to the ${r.label} perspective: the items below are the project-wide ${r.label.toLowerCase()} workflow, not work assigned to you.` : null);
    lim.hidden = !note; lim.innerHTML = note ? `${icon('info', 15)} ${esc(note)}` : '';
  }

  function kpis() {
    $('[data-ws="kpis"]').innerHTML = st.data.kpis.map(k => `<button type="button" class="ws-kpi ${k.value ? k.tone ?? '' : ''} ${st.kpi === k.id ? 'active' : ''}" data-kpi="${esc(k.id)}" title="${esc(k.hint ?? 'Show these items')}"><span>${esc(k.label)}</span><b>${k.value}</b></button>`).join('');
  }

  // ---------------------------------------------------------------- summary widgets
  function widget() {
    const el = $('[data-ws="widget"]'), w = st.data.widgets ?? {};
    if (layout.widget === 'readiness' && w.readiness) {
      const s = w.readiness, parts = [['PASSES', 'Ready', 'ok'], ['AT_RISK', 'At risk', 'warn'], ['BLOCKED', 'Blocked', 'bad'], ['INSUFFICIENT_EVIDENCE', 'Insufficient evidence', 'unk']];
      el.innerHTML = `<section class="pi-panel ws-widget"><div class="pi-panel-body"><div class="ws-w-head"><b>Construction readiness</b><span class="pi-small pi-muted">${s.activities} activities in the look-ahead</span><button type="button" class="pi-link" data-goto="readiness">Open the look-ahead ${icon('arrow', 14)}</button></div>
        <div class="ws-bar">${parts.filter(([k]) => s[k]).map(([k, , t]) => `<span class="ws-bar-${t}" style="flex:${s[k]}" title="${s[k]}">${s[k]}</span>`).join('')}</div>
        <div class="ws-legend">${parts.map(([k, l, t]) => `<span><i class="ws-dot-${t}"></i>${l} (${s[k] ?? 0})</span>`).join('')}</div></div></section>`;
    } else if (layout.widget === 'modelQuality' && w.modelQuality?.length) {
      el.innerHTML = `<section class="pi-panel ws-widget"><div class="pi-panel-body"><div class="ws-w-head"><b>Model quality by model</b><span class="pi-small pi-muted">open findings (superseded records not counted)</span></div>
        <table class="pi-table ws-mq"><tbody>${w.modelQuality.map(m => `<tr><td class="ws-mq-ic ${m.findings ? 'warn' : 'ok'}">${m.findings ? icon('warning', 16) : icon('check', 16)}</td><td><b>${esc(m.discipline)}</b> <span class="pi-muted pi-small">${esc(m.code)}${m.model ? '' : ' · model not loaded'}</span></td>
          <td>${m.findings ? `${m.findings} finding${m.findings === 1 ? '' : 's'}` : '<span class="pi-muted">no open findings</span>'}</td><td>${m.blocking ? pill('bad', `${m.blocking} affecting work`) : ''}</td></tr>`).join('')}</tbody></table></div></section>`;
    } else if (layout.widget === 'delivery' && w.delivery) {
      const dl = w.delivery, c = dl.counts, t0 = dl.assessmentDate, t1 = dl.windowEnd ?? t0, span = Math.max(14, daysBetween(t1, t0));
      const x = d => Math.max(0, Math.min(92, ((daysBetween(d, t0) + 14) / (span + 14)) * 100));
      el.innerHTML = `<section class="pi-panel ws-widget"><div class="pi-panel-body"><div class="ws-w-head"><b>Information delivery</b><span class="pi-small pi-muted">${dl.total} deliverables · ${c.authorised ?? 0} authorised · ${(c.expected ?? 0) + (c.returned ?? 0)} missing · ${(c.submitted ?? 0) + (c.under_review ?? 0)} in review · ${c.authorisation_unknown ?? 0} unknown</span><button type="button" class="pi-link" data-goto="delivery">Information Delivery ${icon('arrow', 14)}</button></div>
        <div class="ws-tl"><div class="ws-tl-now" style="left:calc(220px + (100% - 220px) * ${x(t0) / 100})" title="Assessment date ${esc(t0)}"></div>${dl.upcoming.slice(0, 6).map(d => { const date = d.due ?? d.siteNeed; const late = date < t0;
          return `<button type="button" class="ws-tl-row" ${d.item ? `data-item="${esc(d.item)}"` : ''}><span class="ws-tl-label">${esc(d.id)} ${esc(trim(d.title, 34))}</span><span class="ws-tl-track"><span class="ws-tl-mark ${late ? 'bad' : d.state === 'under_review' || d.state === 'submitted' ? 'info' : 'warn'}" style="left:${x(date)}%">${late ? `Overdue ${-daysBetween(date, t0)} d` : `Due ${esc(shortDate(date))}`}</span></span></button>`; }).join('')}</div></div></section>`;
    } else el.innerHTML = '';
  }

  // ---------------------------------------------------------------- list
  const filtered = () => {
    const k = st.kpi ? st.data.kpis.find(x => x.id === st.kpi) : null;
    let out = st.data.items.filter(i => (!k || k.ids.includes(i.id)) && (!st.type || i.type === st.type));
    if (layout.firstTypes) out = [...out.filter(i => layout.firstTypes.includes(i.type)), ...out.filter(i => !layout.firstTypes.includes(i.type))];
    return out;
  };
  function nextNeed(i) {
    const r = i.fields?.coordination?.review?.key;
    return { unreviewed: 'Review decision', confirmed: 'Agreed correction', correction_requested: 'Corrected model', awaiting_verification: 'Verification', intentional: 'Record the decision', verified_resolved: 'Closed' }[r] ?? '';
  }
  const cell = (i, c) => {
    const f = i.fields ?? {};
    switch (c) {
      case 'item': return `<td class="ws-td-item"><div class="ws-td-flex"><span class="ws-ic ${i.display.tone}">${icon(i.display.tone === 'bad' ? 'warning' : TYPE[i.type]?.[0] ?? 'info', 18)}</span><span><b>${esc(i.title)}</b><small>${esc(i.sourceId)}${i.evidence.currency?.state === 'superseded' ? ' · superseded' : i.evidence.currency?.state === 'synthetic' ? ' · synthetic record' : ''}${i.type === 'activity_readiness' && f.storey ? ` · ${esc(f.storey)}` : ''}</small></span></div></td>`;
      case 'when': return `<td class="ws-td-date">${i.due ? `<small>${esc(i.dueLabel ?? 'Due')}</small>${esc(shortDate(i.due))}` : ''}</td>`;
      case 'status': return `<td>${pill(i.display.tone, i.display.label)}</td>`;
      case 'outstanding': return `<td class="pi-small">${i.type === 'activity_readiness' ? `${f.blockers ? `<b class="pi-text-bad">${f.blockers}</b> blocking` : ''}${f.risks ? `${f.blockers ? ' · ' : ''}${f.risks} risk${f.risks === 1 ? '' : 's'}` : ''}` : esc(i.activities.map(a => a.id).join(', '))}</td>`;
      case 'owner': return `<td class="pi-small">${esc(i.responsible?.role ?? '')}</td>`;
      case 'provider': return `<td class="pi-small">${esc(i.responsible?.role ?? 'not established')}</td>`;
      case 'receiver': return `<td class="pi-small">${esc([...new Set(i.receivers.map(r => r.role))].slice(0, 2).join(', '))}</td>`;
      case 'validation': return `<td>${i.unconfirmedLinks ? pill('warn', 'awaiting confirmation') : i.receivers.length ? pill('unk', i.receivers[0].status ?? 'documented') : ''}</td>`;
      case 'reference': return `<td class="pi-small pi-mono">${esc(f.documentNumber ?? '')}</td>`;
      case 'revision': return `<td class="pi-small">${esc(f.revision ?? f.requiredRevision ?? '')}</td>`;
      case 'reviewer': return `<td class="pi-small">${esc(f.reviewer ?? '')}</td>`;
      case 'ack': return `<td>${f.acknowledgement === 'No' ? pill('warn', 'Missing') : f.acknowledgement ? pill('ok', esc(f.acknowledgement)) : ''}</td>`;
      case 'type': return `<td class="pi-small">${esc(TYPE[i.type]?.[1] ?? i.type)}</td>`;
      case 'activities': return `<td class="pi-small">${esc(i.activities.map(a => a.id).join(', '))}</td>`;
      case 'location': return `<td class="pi-small">${esc(f.location ?? '')}${f.coordinationDisciplines ? `<br><span class="pi-muted">${esc(f.coordinationDisciplines)}</span>` : ''}</td>`;
      case 'review': return `<td>${f.coordination ? pill(f.coordination.review.tone === 'bad' ? 'bad' : f.coordination.review.tone === 'ok' ? 'ok' : 'warn', f.coordination.review.label) : ''}</td>`;
      case 'next': return `<td class="pi-small">${esc(nextNeed(i))}</td>`;
      case 'model': return `<td class="pi-small">${esc(f.model ?? '')}${f.location ? ` · ${esc(f.location)}` : ''}</td>`;
      case 'elements': return `<td class="pi-small">${f.failing ? `${esc(f.failing)}${f.applicable ? ` of ${esc(f.applicable)}` : ''}` : i.model?.globalIds?.length ? `${i.model.globalIds.length}` : ''}</td>`;
      case 'waiting': return `<td class="pi-small">${esc((f.waitingFor ?? []).join(', '))}</td>`;
      default: return '<td></td>';
    }
  };
  function list() {
    const d = st.data, items = filtered();
    const types = [...new Set(d.items.map(i => i.type))];
    const views = register ? [] : [['priorities', 'My priorities', d.items.length], ['others', 'Waiting for others', d.waiting.forOthers.length], ['me', 'Waiting on me', d.waiting.forMe.length]];
    $('[data-ws="listhead"]').innerHTML = `${views.length ? segmented(views, st.view, 'data-wsview') : `<h2>${esc(d.register?.title ?? '')} <span class="pi-muted pi-small">${items.length}</span></h2>`}
      ${st.view === 'priorities' && types.length > 1 ? `<select data-ws-type aria-label="Type"><option value="">All types</option>${types.map(t => `<option value="${t}" ${t === st.type ? 'selected' : ''}>${esc(TYPE[t]?.[1] ?? t)}</option>`).join('')}</select>` : ''}${st.kpi ? '<button type="button" class="pi-link" data-kpi-clear>clear filter</button>' : ''}`;
    const body = $('[data-ws="list"]');
    if (st.view === 'others' || st.view === 'me') {
      const rows = st.view === 'others' ? d.waiting.forOthers : d.waiting.forMe;
      body.innerHTML = rows.length ? `<ul class="ws-items">${rows.map(w => `<li><button type="button" class="ws-item ${w.item === st.selected ? 'active' : ''}" data-item="${esc(w.item)}">
        <span class="ws-ic">${icon(st.view === 'others' ? 'sync' : 'hub', 18)}</span><span class="ws-item-main"><b>${esc(st.view === 'others' ? w.required : w.expected)}</b>
        <small>${st.view === 'others' ? `From ${esc(w.provider)}${w.contact?.people?.[0] ? ` (${esc(w.contact.people[0].name)}${w.contact.people[0].simulated ? ', simulated' : ''})` : ''}` : `To ${esc(w.receivers.slice(0, 2).join('; '))}${w.receivers.length > 2 ? ` +${w.receivers.length - 2}` : ''}`}${w.operational ? ` · <span class="pi-text-warn">${esc(w.operational)}</span>` : ''}</small></span>
        <span class="ws-item-side">${pill(w.requiredBy && w.requiredBy < d.assessment.assessmentDate ? 'bad' : 'unk', w.status ?? '')}${w.requiredBy ? `<small>Required ${esc(shortDate(w.requiredBy))}</small>` : ''}</span></button></li>`).join('')}</ul>`
        : emptyState({ icon: 'check', title: st.view === 'others' ? 'Not waiting for anyone' : 'Nobody is waiting on this role', text: d.waiting.note ?? 'Only documented exchanges and dependencies are used: nothing is inferred from role names alone.' });
      return;
    }
    if (!items.length) { body.innerHTML = emptyState({ icon: 'check', title: register ? 'No records' : 'No work items', text: 'Nothing for the selected filters.' }); return; }
    const page = items.slice(0, st.shown), more = items.length - page.length;
    const moreBtn = more > 0 ? `<button type="button" class="ws-more" data-more>Show ${Math.min(more, PAGE * 2)} more of ${more}</button>` : '';
    const sup = i => (i.evidence.currency?.state === 'superseded' ? 'ws-superseded' : '');
    if (layout.list === 'table') {
      const cols = layout.columns;
      body.innerHTML = `<table class="pi-table ws-table"><thead><tr>${cols.map(c => `<th>${COL[c]}</th>`).join('')}</tr></thead><tbody>${page.map(i => `<tr class="ws-row ${i.id === st.selected ? 'active' : ''} ${sup(i)}" data-item="${esc(i.id)}" tabindex="0">${cols.map(c => cell(i, c)).join('')}</tr>`).join('')}</tbody></table>${moreBtn}`;
    } else {
      body.innerHTML = `<ul class="ws-items">${page.map(i => `<li><button type="button" class="ws-item ${i.id === st.selected ? 'active' : ''} ${sup(i)}" data-item="${esc(i.id)}">
        <span class="ws-ic ${i.display.tone}">${icon(i.display.tone === 'bad' ? 'warning' : TYPE[i.type]?.[0] ?? 'info', 18)}</span>
        <span class="ws-item-main"><b>${esc(i.title)}</b><small>${esc(i.sourceId)} · ${esc(i.role.relevance)}${i.responsible ? ` · ${esc(i.responsible.role)}` : ''}</small></span>
        <span class="ws-item-side">${pill(i.display.tone, i.display.label)}${i.due ? `<small>${esc(i.dueLabel ?? 'Due')} ${esc(shortDate(i.due))}</small>` : ''}</span></button></li>`).join('')}</ul>${moreBtn}`;
    }
  }

  // ---------------------------------------------------------------- selected item
  async function select(id) {
    st.selected = id; setUrl();
    for (const b of host.querySelectorAll('[data-item]')) b.classList.toggle('active', b.dataset.item === id);
    const el = $('[data-ws="detail"] .pi-panel-body');
    try { st.detail = await piRequest(`/intel/workspace/items/${encodeURIComponent(id)}${q()}`); } catch (error) { el.innerHTML = errorState(error); return; }
    if (st.disposed || st.selected !== id) return;
    if (st.tab === 'model' && layout.viewer === 'integrated') st.tab = 'details';
    detail();
  }
  const activitiesOf = i => [...i.activities, ...i.downstream.filter(x => x.kind === 'activity').map(x => ({ id: x.id, name: x.title, link: x.link }))];

  function detail() {
    const { item: i, document: doc, model } = st.detail;
    const integrated = layout.viewer === 'integrated';
    const acts = activitiesOf(i), deps = i.upstream.length + i.downstream.length;
    const tabs = [['details', 'Details'], ['dependencies', `Dependencies${deps ? ` (${deps})` : ''}`], ['activities', `Activities${acts.length ? ` (${acts.length})` : ''}`], ['evidence', 'Evidence'], ...(model && !integrated ? [['model', 'Model']] : [])];
    if (!tabs.some(([k]) => k === st.tab)) st.tab = 'details';
    const panelBody = $('[data-ws="detail"] .pi-panel-body');
    // keep the integrated viewer (and its loaded models) across selections
    const keep = integrated && st.panel && model ? panelBody.querySelector('.ws-model') : null;
    if (keep) keep.remove();
    panelBody.innerHTML = `
      <div class="ws-d-head"><span class="ws-ic ${i.display.tone}">${icon(i.display.tone === 'bad' ? 'warning' : TYPE[i.type]?.[0] ?? 'info', 22)}</span><div><h2 class="ws-detail-title">${esc(i.title)}</h2><span class="pi-small pi-muted">${esc(i.sourceId)} · ${esc(TYPE[i.type]?.[1] ?? i.type)}${i.evidence.currency && !['current'].includes(i.evidence.currency.state) ? ` · ${esc(i.evidence.currency.label)}` : ''}</span></div>${pill(i.display.tone, i.display.label)}</div>
      ${integrated ? '<div data-ws="modelslot"></div>' : ''}
      <dl class="ws-qa">${answers(i).map(([k, a]) => `<dt>${k}</dt><dd>${a}</dd>`).join('')}</dl>
      <div class="ws-next"><span class="ws-next-text">${icon('sync', 15)} ${esc(nextText(i))}</span>${actionButtons(i, doc, model)}</div>
      <nav class="ws-tabs">${tabs.map(([k, lab]) => `<button type="button" data-wstab="${k}" aria-selected="${st.tab === k}">${esc(lab)}</button>`).join('')}</nav>
      <div class="ws-tab" data-ws="tab"></div>`;
    if (integrated) {
      const slot = panelBody.querySelector('[data-ws="modelslot"]');
      if (keep) { slot.replaceWith(keep); updateModelBar(model); void highlight(); }
      else { slot.outerHTML = modelBlock(model); if (model) void ensureViewer(panelBody.querySelector('.ws-viewer')); else { st.panel?.destroy?.(); st.panel = null; } }
    }
    tabBody();
  }

  /** The five questions, only with what is established (no dashes; contact notes only where a message would need one). */
  function answers(i) {
    const f = i.fields ?? {}, out = [];
    const today = st.data.assessment.assessmentDate;
    const what = i.type === 'activity_readiness' ? i.evidence.detail
      : i.type === 'coordination' ? `${f.issueType ?? 'Coordination finding'} between ${f.coordinationDisciplines ?? 'disciplines not stated'}${f.location ? ` on ${f.location}` : ''}. ${f.coordination?.geometry ?? ''}; review: ${f.coordination?.review?.label ?? 'not stated'}.`
        : i.type === 'model_finding' ? `${f.findingDetail ?? i.evidence.detail ?? i.title}`
          : i.type === 'deliverable' ? `${f.documentNumber ? `${f.documentNumber} · ` : ''}${i.status ?? 'status not stated'}${i.deliveryState ? ` (delivery: ${i.deliveryState.replace(/_/g, ' ')})` : ''}.`
            : i.type === 'document_review' ? `${f.documentNumber ?? ''} ${f.revision ?? ''}: ${i.status}${f.acknowledgement === 'No' ? '; acknowledgement missing' : ''}.`
              : i.type === 'procurement' ? `${i.status}${f.forecastDelivery ? `; forecast delivery ${f.forecastDelivery}` : ''}${f.requiredOnSite ? `, required on site ${f.requiredOnSite}` : ''}.`
                : i.evidence.detail ?? `${TYPE[i.type]?.[1] ?? 'Item'} ${i.sourceId}: ${i.status ?? 'open'}.`;
    out.push(['Problem', esc(trim(what, 240))]);
    const confirmed = i.priority.reasons.filter(r => !/^may affect/.test(r)), potential = i.priority.reasons.filter(r => /^may affect/.test(r));
    if (i.type === 'activity_readiness') {
      const blockers = (f.outstanding ?? []).filter(p => p.classification === 'blocker');
      if (blockers.length) out.push(['Blocking', `<ul class="ws-blockers">${blockers.slice(0, 4).map(p => `<li><b>${esc(p.refId)}</b> ${esc(trim(p.title, 64))}${p.review?.key === 'unreviewed' ? ' <span class="pi-text-warn">— mandatory coordination review outstanding</span>' : p.currency === 'superseded' ? ' <span class="pi-muted">(superseded record)</span>' : ''}<br><span class="pi-small pi-muted">${esc(trim(p.condition ?? p.why ?? '', 90))}${p.owner ? ` · ${esc(p.owner)}` : ''}${p.recoveryDate ? ` · ${esc(p.recoverySource ?? 'recovery')} ${esc(p.recoveryDate)}` : ' · no committed recovery date'}</span></li>`).join('')}${blockers.length > 4 ? `<li class="pi-small pi-muted">+${blockers.length - 4} more in Details</li>` : ''}</ul>`]);
      if (f.successors?.length) out.push(['Potential impact', `Successors ${esc(f.successors.join(', '))} may be affected (no delay is calculated).`]);
    } else {
      if (confirmed.length) out.push(['Why it matters', esc(confirmed.slice(0, 2).join(' · '))]);
      if (potential.length) out.push(['Potential impact', `<span class="pi-text-warn">${esc(potential.join(' · '))}</span>`]);
    }
    const resp = i.responsible;
    if (i.type === 'activity_readiness') {
      const owners = [...new Set([resp?.role, ...(f.outstanding ?? []).map(p => p.owner)].filter(Boolean))];
      if (owners.length) out.push(['Responsible', esc(owners.slice(0, 4).join(', '))]);
    } else if (resp) {
      const person = resp.contact?.people?.[0];
      const needsContact = (i.role.actions ?? []).some(a => a.kind === 'draft');
      out.push([i.type === 'information_input' ? 'Provider' : 'Responsible', `${esc(resp.role)}${person ? ` · ${esc(person.name)}${person.simulated ? ' <span class="pi-muted">(simulated)</span>' : ''}` : needsContact ? ' · <span class="pi-text-warn">contact not established</span>' : ''}`]);
    } else out.push(['Responsible', '<span class="pi-text-warn">not established by the project\'s documents</span>']);
    if (i.type === 'information_input' && i.receivers.length) out.push(['Receiver', esc([...new Set(i.receivers.map(r => r.role))].join(', '))]);
    if (i.type === 'document_review' && f.reviewer && f.reviewer !== resp?.role) out.push(['Reviewer', esc(f.reviewer)]);
    if (i.due) {
      const n = daysBetween(i.due, today);
      out.push([i.dueLabel ?? 'Due', `${esc(shortDate(i.due))} <span class="pi-small ${n < 0 ? 'pi-text-bad' : 'pi-muted'}">${n < 0 ? `${-n} day${n === -1 ? '' : 's'} overdue` : n === 0 ? 'on the assessment date' : `in ${n} day${n === 1 ? '' : 's'}`}</span>`]);
    }
    if (f.siteNeedDate && f.siteNeedDate !== i.due) out.push(['Site need', esc(shortDate(f.siteNeedDate))]);
    if (f.forecastDelivery) out.push(['Forecast delivery', `${esc(shortDate(f.forecastDelivery))}${f.requiredOnSite && f.forecastDelivery > f.requiredOnSite ? ' <span class="pi-text-warn">after the required-on-site date</span>' : ''}`]);
    return out;
  }
  function nextText(i) {
    const who = i.responsible?.role ?? 'the responsible party (not established)';
    const f = i.fields ?? {}, t = i.type, r = f.coordination?.review?.key;
    if (i.evidence.currency?.state === 'superseded') return 'Superseded by a later reconciliation: check the current evidence before acting on it.';
    if (t === 'activity_readiness') return `Agree recovery owners and dates for ${f.blockers ?? 0} blocking prerequisite${f.blockers === 1 ? '' : 's'}${(f.outstanding ?? []).some(p => p.review?.key === 'unreviewed') ? ', including the outstanding coordination review' : ''}; escalate where the project procedure says so.`;
    if (t === 'coordination') return { unreviewed: 'Review the intersection in the model with the affected disciplines: decide whether it is an actionable clash or intentional.', confirmed: 'Agree the correction with the responsible discipline.', correction_requested: 'Wait for the corrected model version, then re-check.', awaiting_verification: 'Verify the resolution in the revised model.', intentional: 'Record the decision that the intersection is intentional.' }[r] ?? 'No action needed.';
    if (t === 'model_finding') return role === 'bim-modeller' ? `Correct the affected elements${f.expected ? ` (expected: ${trim(f.expected, 80)})` : ''}, or ask ${who} for clarification.` : `Accept the finding or request the correction from ${who}; re-check on the next model version.`;
    if (t === 'deliverable') return /not submitted|expected|missing/i.test(`${i.status} ${i.deliveryState}`) ? `Obtain the submission from ${who}${i.due ? ` (due ${shortDate(i.due)})` : ''}.` : /returned|rejected/i.test(`${i.status} ${i.deliveryState}`) ? `Request the resubmission from ${who}.` : `Confirm the review and acceptance with ${who}.`;
    if (t === 'document_review') return f.acknowledgement === 'No' ? 'Obtain the missing acknowledgement from the recipients.' : `Remind ${who} of the review and confirm the release date.`;
    if (t === 'information_input') return i.role.mine ? `Provide the information, or agree a date with the receiving team${i.receivers.length ? ` (${i.receivers[0].role})` : ''}.` : `Request confirmed information from ${who}${i.unconfirmedLinks ? '; the downstream dependency is awaiting confirmation' : ''}.`;
    if (t === 'modelling_task') return (f.waitingFor ?? []).length ? `Waiting for ${f.waitingFor.join(', ')}: progress independent tasks meanwhile.` : 'Ready to proceed.';
    if (t === 'procurement') return `Confirm the delivery date with ${who}, or agree a recovery plan for the affected activities.`;
    if (t === 'governance_review') return 'Review the items in the validation queue (an authorised decision; nothing is confirmed automatically).';
    if (t === 'information_gap') return 'Review the equipment information and request the missing values.';
    return '';
  }
  function actionButtons(i, doc, model) {
    const out = [];
    let primaryUsed = false;
    for (const [n, a] of i.role.actions.entries()) {
      if (a.kind === 'draft' && !st.detail.draftable) continue;
      if (a.kind === 'model' && (!model || layout.viewer === 'integrated')) continue;
      const primary = a.primary && !primaryUsed; if (primary) primaryUsed = true;
      out.push(`<button type="button" class="pi-btn pi-btn-sm ${primary ? 'pi-btn-primary' : ''}" data-act="${n}">${icon(a.kind === 'draft' ? 'mail' : a.kind === 'model' ? 'cube' : 'search', 15)} ${esc(a.label)}</button>`);
    }
    if (doc?.webViewUrl && !i.role.actions.some(a => /open document|source document/i.test(a.label))) out.push(`<button type="button" class="pi-btn pi-btn-sm" data-act="doc">${icon('folder', 15)} Open source document</button>`);
    if (!primaryUsed && out.length) out[0] = out[0].replace('class="pi-btn pi-btn-sm ', 'class="pi-btn pi-btn-sm pi-btn-primary ');
    return `<div class="ws-actions">${out.join('')}</div>`;
  }

  function tabBody() {
    const { item: i, record: r, document: doc, model } = st.detail;
    const f = i.fields ?? {};
    const el = $('[data-ws="tab"]');
    for (const b of host.querySelectorAll('[data-wstab]')) b.setAttribute('aria-selected', String(b.dataset.wstab === st.tab));
    const rows = pairs => pairs.filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(Array.isArray(v) ? v.join(', ') : v)}</dd>`).join('');
    if (st.tab === 'details') {
      const facts = rows([['Requirement', f.requirementId], ['Model', f.model], ['Location', f.location], ['Disciplines', f.coordinationDisciplines], ['Geometry', f.coordination?.geometry], ['Review state', f.coordination?.review?.label],
        ['Applicable elements', f.applicable], ['Failing elements', f.failing], ['Element types', f.elementTypes], ['Expected', f.expected], ['Found', f.actual], ['Check', f.checkTool], ['Agreed correction', f.correction],
        ['Document', f.documentNumber], ['Revision', f.revision ?? f.requiredRevision], ['Intended use', f.intendedUse], ['Submitted', f.submittedOn], ['Decided', f.decidedOn], ['Acknowledgement', f.acknowledgement],
        ['Supplier', f.supplier], ['Waiting for', f.waitingFor], ['Related finding', f.relatedFinding], ['Assignee', f.assignee], ['Severity', f.severity], ['Register status', f.registerStatus !== i.status ? f.registerStatus : null],
        ['Register title', i.evidence.registerTitle]]);
      const outstanding = i.type === 'activity_readiness' && f.outstanding?.length ? `<table class="pi-table"><thead><tr><th>Prerequisite</th><th>Gate</th><th>Release condition</th><th>Required by</th><th>Recovery</th></tr></thead><tbody>${f.outstanding.map(p => `<tr><td><b>${esc(p.refId)}</b> ${esc(trim(p.title, 60))}<br>${pill(p.classification === 'blocker' ? 'bad' : 'warn', p.classification === 'blocker' ? (p.review?.key === 'unreviewed' ? 'blocked — review outstanding' : 'blocking') : p.classification === 'risk' ? 'risk' : 'unknown')}</td>
        <td class="pi-small">${esc(p.gate ?? '')}</td><td class="pi-small">${esc(p.condition ?? p.why ?? '')}</td><td class="pi-small">${esc(shortDate(p.requiredBy))}</td><td class="pi-small">${p.recoveryDate ? `${esc(p.recoverySource ?? 'recovery')} ${esc(shortDate(p.recoveryDate))}` : '<span class="pi-muted">none committed</span>'}</td></tr>`).join('')}</tbody></table>` : '';
      el.innerHTML = `${facts ? `<dl class="pi-dl ws-facts">${facts}</dl>` : ''}${outstanding}${i.priority.reasons.length ? `<p class="pi-small pi-muted">Prioritised because: ${esc(i.priority.reasons.join(' · '))}</p>` : ''}${!facts && !outstanding && !i.priority.reasons.length ? '<p class="pi-small pi-muted">No further details are recorded.</p>' : ''}`;
    } else if (st.tab === 'dependencies') {
      const row = x => `<li><span><b>${esc(x.id)}</b> ${esc(x.title)} <span class="pi-muted">· ${esc(x.status ?? '')}</span><br><span class="pi-small ${/awaiting|AI/.test(x.link ?? '') ? 'pi-text-warn' : 'pi-muted'}">${esc(x.link ?? '')}${x.owner ? ` · ${esc(x.owner)}` : ''}</span></span></li>`;
      const nodes = [...[...i.upstream].sort((a, b) => b.depth - a.depth).slice(-3).map(u => ({ title: u.id, sub: `${u.title} · ${u.status ?? ''}`, tone: u.done ? 'ok' : 'warn' })),
        { title: i.sourceId, sub: i.title, tone: i.display.tone, kind: 'target' },
        ...i.downstream.slice(0, 3).map(x => ({ title: x.id, sub: `${x.title} · ${/awaiting/.test(x.link ?? '') ? 'awaiting confirmation' : x.status ?? ''}`, tone: /awaiting|AI/.test(x.link ?? '') ? 'unk' : 'warn', kind: 'exposed' }))];
      el.innerHTML = `${nodes.length > 1 ? `<div class="ws-chain">${dependencyChain(nodes, { note: i.unconfirmedLinks ? 'Links marked "awaiting confirmation" are documented but not confirmed by an authorised engineer: dependencies to investigate, not confirmed blockers. No delay is calculated.' : 'No delay is calculated.' })}</div>` : ''}
        <div class="ws-two"><div><p class="pi-section-title">Upstream (${i.upstream.length})</p><ul class="pi-list rq-trail">${i.upstream.map(row).join('') || '<li class="pi-muted pi-small">none established</li>'}</ul></div>
        <div><p class="pi-section-title">Downstream (${i.downstream.length})</p><ul class="pi-list rq-trail">${i.downstream.map(row).join('') || '<li class="pi-muted pi-small">none established</li>'}</ul></div></div>
        <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-act="graph">${icon('graph', 15)} Open in Project Knowledge</button></div>`;
    } else if (st.tab === 'activities') {
      const acts = activitiesOf(i);
      el.innerHTML = acts.length ? `<table class="pi-table"><thead><tr><th>Activity</th><th>Link</th><th>Readiness</th><th></th></tr></thead><tbody>${acts.map(a => `<tr><td><b>${esc(a.id)}</b> ${esc(a.name ?? '')}${a.start ? `<br><span class="pi-small pi-muted">starts ${esc(shortDate(a.start))}</span>` : ''}</td>
        <td class="pi-small">${esc(a.gate ? `${a.gate}${a.condition ? `: ${a.condition}` : ''}` : a.link ?? '')}</td><td>${a.classification ? pill(a.classification === 'blocker' ? 'bad' : a.classification === 'risk' ? 'warn' : 'unk', a.classification === 'blocker' && f.coordination?.review?.key === 'unreviewed' ? 'blocked — review outstanding' : a.classification) : a.status ? pill('unk', a.status) : '<span class="pi-small pi-muted">downstream (no readiness link)</span>'}</td>
        <td><button type="button" class="pi-link" data-goact="${esc(a.id)}">Investigate</button></td></tr>`).join('')}</tbody></table>` : emptyState({ icon: 'calendar', title: 'No activity linked', text: 'No validated prerequisite or dependency links this item to a construction activity.' });
    } else if (st.tab === 'evidence') {
      const cur = i.evidence.currency;
      el.innerHTML = `${doc ? `<div class="ws-doc">${icon('folder', 20)}<span><b>${esc(doc.name)}</b><br><span class="pi-small pi-muted">V${esc(doc.versionNumber ?? '?')}${doc.cdeState ? ` · ${esc(doc.cdeState)}` : ''} · read from ACC (last sync)</span></span>${doc.webViewUrl ? `<a class="pi-btn pi-btn-sm" href="${esc(doc.webViewUrl)}" target="_blank" rel="noopener">${icon('open', 14)} ACC</a>` : ''}</div>` : ''}
        <dl class="pi-dl ws-prov">${rows([['Source', i.evidence.source], ['Register record', r?.file ? `${r.file}${r.row ? `, row ${r.row}` : ''} · ${r.id}` : null], ['Record provenance', `${i.evidence.provenance} · ${i.evidence.validation}`],
          ['Evidence status', cur ? cur.label : null], ['Responsibility basis', i.responsible?.basis], ['Last updated', i.evidence.updated ? new Date(i.evidence.updated).toLocaleString('en-GB') : null]])}</dl>
        ${cur?.note ? `<p class="pi-alert pi-tone-${cur.state === 'superseded' ? 'warn' : 'info'} pi-small">${esc(cur.note)}${cur.source ? `<br>Later source: ${esc(cur.source)}` : ''}${cur.caveat ? `<br><b>${esc(cur.caveat)}</b>` : ''}</p>` : ''}
        ${(i.responsible?.evidence ?? []).length ? `<p class="pi-small pi-muted">Responsibility from: ${i.responsible.evidence.slice(0, 3).map(e => esc(`${e.document}${e.location ? ` · ${e.location}` : ''}`)).join('; ')}</p>` : ''}
        ${i.evidence.detail ? `<details class="kg-fold"><summary>Original source text</summary><blockquote class="pi-small">${esc(i.evidence.detail)}</blockquote></details>` : ''}
        ${r?.fieldProvenance ? `<details class="kg-fold"><summary>Field provenance</summary><p class="pi-small pi-muted">${esc(r.fieldProvenance)}</p></details>` : ''}`;
    } else if (st.tab === 'model') {
      st.panel?.destroy?.(); st.panel = null;
      el.innerHTML = modelBlock(model);
      void ensureViewer(el.querySelector('.ws-viewer'));
    }
  }

  // ---------------------------------------------------------------- model context (only confirmed element references)
  const modelLabel = model => { const n = Object.values(model?.models ?? {}).reduce((s, g) => s + g.length, 0); return `${model?.label ?? `${n} confirmed element${n === 1 ? '' : 's'}`}${model?.unmapped ? ' · model not named by the record' : ''}`; };
  function modelBlock(model) {
    if (!model) return `<div class="ws-nomodel">${icon('cube', 18)} <span>No confirmed model elements are referenced by this record, so nothing is highlighted.</span></div>`;
    return `<div class="ws-model"><div class="ws-viewer inv-viewer"></div>
      <div class="ws-vbar"><span class="pi-small pi-muted" data-ws="mlabel">${esc(modelLabel(model))}</span>
      <span class="ws-vbtns"><button type="button" class="pi-btn pi-btn-sm" data-act="fly">${icon('zoom', 14)} Fly to</button><button type="button" class="pi-btn pi-btn-sm" data-act="isolate">${icon('filter', 14)} Isolate</button><button type="button" class="pi-btn pi-btn-sm" data-act="restore">Restore context</button><button type="button" class="pi-btn pi-btn-sm" data-act="inspect">Properties</button><button type="button" class="pi-btn pi-btn-sm" data-act="models">Open in Models</button></span></div></div>`;
  }
  const updateModelBar = model => { const l = host.querySelector('[data-ws="mlabel"]'); if (l) l.textContent = modelLabel(model); };
  let selection = null;
  async function ensureViewer(hostEl) {
    if (!hostEl) return;
    if (!st.panel || st.panelHost !== hostEl) {
      st.panel?.destroy?.();
      st.panelHost = hostEl;
      st.panel = mountViewerPanel(hostEl, { levels: false, legend: false, footnote: false, compactTools: true, onSelect: sel => { selection = sel; }, onInspect: sel => inspect(sel) });
    }
    await highlight();
  }
  async function highlight() {
    const m = st.detail?.model;
    const v = await st.panel?.ready;
    if (!v || !st.detail || st.disposed) return;
    if (!m?.models || !Object.keys(m.models).length) { st.panel.setHighlight(null, { required: true, requiredText: 'No confirmed element references: nothing is highlighted.' }); return; }
    st.panel.isolate('all');
    const n = Object.values(m.models).reduce((s, g) => s + g.length, 0);
    st.panel.setHighlight(m.models, { label: `<b>${esc(st.detail.item.sourceId)}</b> · ${n} confirmed element${n === 1 ? '' : 's'}` });
    const shown = v.highlightCount?.() ?? n;
    if (shown < n) st.panel.setHighlight(m.models, { label: `<b>${esc(st.detail.item.sourceId)}</b> · ${shown} of ${n} confirmed elements have geometry in the loaded models` });
    const [code, ids] = Object.entries(m.models)[0] ?? [];
    if (n <= 20 && ids?.[0]) { await v.select(code, ids[0]); v.zoomToSelected(); }
  }
  function inspect(sel) {
    const s = sel ?? selection;
    if (!s) { drawer.open({ title: 'Properties', body: '<p class="pi-small">Click an element in the model first (Fly to selects the first affected element).</p>' }); return; }
    const e = s.element ?? {};
    drawer.open({ title: e.name ?? s.globalId, subtitle: `${e.ifcClass ?? ''} · ${s.code ?? ''}`, body: `<dl class="pi-dl"><dt>IFC GlobalId</dt><dd class="pi-mono">${esc(s.globalId)}</dd>${s.storey ? `<dt>Storey</dt><dd>${esc(s.storey.name)}</dd>` : ''}</dl>
      ${Object.entries(e.properties ?? {}).map(([name, props], n) => `<details ${n === 0 ? 'open' : ''}><summary><b>${esc(name)}</b></summary><dl class="pi-dl pi-dl-tight">${Object.entries(props).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : v)}</dd>`).join('')}</dl></details>`).join('') || '<p class="pi-muted pi-small">No property sets loaded for this element.</p>'}` });
  }

  // ---------------------------------------------------------------- actions (existing screens, the draft editor)
  async function act(n) {
    const i = st.detail.item, a = i.role.actions[Number(n)];
    const activity = i.activities[0]?.id ?? null;
    const doc = st.detail.document;
    if (n === 'doc') { if (doc?.webViewUrl) window.open(doc.webViewUrl, '_blank', 'noopener'); return; }
    if (n === 'graph') return app.go('knowledge', { tab: 'dependencies', node: i.sourceId });
    if (n === 'models') return app.go('models', { tab: 'model', show: `${i.sourceKind}:${i.sourceId}` });
    if (n === 'inspect') return inspect(null);
    if (n === 'isolate') { const codes = Object.keys(st.detail.model?.models ?? {}); if (codes.length === 1) st.panel?.isolate(codes[0]); return; }
    if (n === 'restore') { st.panel?.isolate('all'); return highlight(); }
    if (n === 'fly') { const v = await st.panel?.ready; const [code, ids] = Object.entries(st.detail.model?.models ?? {})[0] ?? []; if (v && ids?.[0]) { await v.select(code, ids[0]); v.zoomToSelected(); } return; }
    if (!a) return;
    if (a.kind === 'draft') return openDraftEditor(drawer, i.sourceId, activity, a.draftType ?? 'information');
    if (a.kind === 'model') { if (layout.viewer === 'integrated') return highlight(); st.tab = 'model'; return tabBody(); }
    const L = a.label;
    if (/open document|source document/i.test(L)) return doc?.webViewUrl ? void window.open(doc.webViewUrl, '_blank', 'noopener') : app.go('document-register');
    if (/equipment/i.test(L)) return app.go('equipment', { eqtab: i.type === 'information_gap' ? 'gaps' : 'register' });
    if (/compare schedule/i.test(L)) return app.go('equipment', { eqtab: 'compare' });
    if (/validation queue/i.test(L)) return app.go('knowledge', { tab: 'queue' });
    if (/requirement/i.test(L)) return app.go('requirements', /^VF-/.test(i.sourceId) ? { tab: 'results' } : { tab: 'requirements' });
    if (/responsible engineer/i.test(L)) return app.go('knowledge', { tab: 'organisation' });
    if (/complete the review|investigate submission/i.test(L)) return app.go('submissions', { item: i.id });
    if (i.type === 'activity_readiness' || /root blocker|activity/i.test(L)) return app.go('readiness', { tab: 'investigation', activity: i.type === 'activity_readiness' ? i.sourceId : activity });
    if (/deliverable/i.test(L)) return app.go('delivery');
    if (['coordination', 'model_finding'].includes(i.type) && /inspect|investigate/i.test(L)) return /^VF-/.test(i.sourceId) ? app.go('requirements', { tab: 'results' }) : app.go('models', { tab: 'model', show: `${i.sourceKind}:${i.sourceId}` });
    if (i.type === 'information_gap') return app.go('equipment', { eqtab: 'gaps', eq: i.sourceId });
    return app.go('knowledge', { tab: 'dependencies', node: i.sourceId });
  }

  host.addEventListener('click', e => {
    const t = e.target.closest('button, tr[data-item]');
    if (!t) return;
    if (t.dataset.item) return select(t.dataset.item);
    if (t.dataset.kpi) { st.kpi = st.kpi === t.dataset.kpi ? null : t.dataset.kpi; st.view = 'priorities'; st.shown = PAGE; kpis(); list(); return; }
    if (t.dataset.kpiClear !== undefined) { st.kpi = null; kpis(); list(); return; }
    if (t.dataset.more !== undefined) { st.shown += PAGE * 2; return list(); }
    if (t.dataset.wsview) { st.view = t.dataset.wsview; setUrl(); list(); return; }
    if (t.dataset.wstab) { st.tab = t.dataset.wstab; return tabBody(); }
    if (t.dataset.goact) return app.go('readiness', { tab: 'investigation', activity: t.dataset.goact });
    if (t.dataset.goto) return app.go(t.dataset.goto);
    if (t.dataset.map !== undefined) return app.go('data', { tab: 'personas' });
    if (t.dataset.act !== undefined) return act(t.dataset.act);
  });
  host.addEventListener('keydown', e => { const t = e.target.closest('tr[data-item]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); void select(t.dataset.item); } });
  host.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-ws-discipline]')) { st.discipline = t.value; try { localStorage.setItem(`pi.ws.discipline.${role}`, t.value); } catch { /* not kept */ } st.acting = ''; st.kpi = null; void load(); }
    if (t.matches('[data-ws-acting]')) { st.acting = t.value; st.kpi = null; void load(); }
    if (t.matches('[data-ws-type]')) { st.type = t.value; st.shown = PAGE; list(); }
  });
  const off = ctx?.onChange(() => void load());
  void load();
  return { destroy() { st.disposed = true; off?.(); drawer.close(); st.panel?.destroy?.(); } };
}
