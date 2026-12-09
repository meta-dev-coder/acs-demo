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
import { createInvestigationModal, forgetWorkspace, rememberWorkspace, showReturnChip, takeWorkspace } from '../ui/investigationModal.js';
import { HUB_TEMPLATES, openGenerateDialog } from '../reports/reportPreview.js';
import { dimPill, health, impact, impactIndex, lifecycle } from '../ui/deliveryDims.js';
import { RELATED, entryById } from '../model/navigation.js';
import './views.css';

const TYPE = { activity_readiness: ['calendar', 'Activity'], information_input: ['sync', 'Information input'], deliverable: ['assignment', 'Deliverable'], document_review: ['clipboard', 'Document review'],
  coordination: ['hub', 'Coordination finding'], model_finding: ['check', 'Model finding'], modelling_task: ['cube', 'Modelling task'], procurement: ['cart', 'Procurement'], information_gap: ['warning', 'Information gap'], governance_review: ['lock', 'Governance review'] };
const ROLE_ICON = { 'project-manager': 'calendar', 'bim-manager': 'check', 'information-manager': 'assignment', 'bim-coordinator': 'hub', 'document-controller': 'clipboard', 'design-engineer': 'insights', 'bim-modeller': 'cube' };
const DISCIPLINE_ROLES = new Set(['design-engineer', 'bim-modeller']);
/** Per role (or register): list presentation, columns, integrated model, summary widget. */
const LAYOUT = {
  'project-manager': { list: 'table', columns: ['item', 'when', 'status', 'outstanding', 'owner', 'view'], widget: 'readiness', firstTypes: ['activity_readiness'], hub: 'readiness' },
  'bim-manager': { list: 'table', columns: ['item', 'model', 'status', 'owner', 'when', 'wimpact', 'view'], widget: 'modelHealth', hub: 'bim-quality' },
  'information-manager': { list: 'table', columns: ['item', 'provider', 'when', 'status', 'validation', 'view'], widget: 'delivery', hub: 'delivery' },
  'bim-coordinator': { list: 'table', columns: ['item', 'location', 'review', 'activities', 'view'], hub: 'coordination' },
  'document-controller': { list: 'table', columns: ['item', 'reference', 'owner', 'when', 'status', 'view'], widget: 'delivery', hub: 'document-management' },
  'design-engineer': { list: 'table', columns: ['item', 'provider', 'when', 'status', 'validation', 'view'], hub: 'engineering' },
  'bim-modeller': { list: 'table', columns: ['item', 'model', 'elements', 'when', 'status', 'view'], hub: 'modelling' },
};
const REGISTER_LAYOUT = {
  'issues-risks': { list: 'table', columns: ['item', 'type', 'activities', 'owner', 'when', 'status', 'wimpact', 'view'], hub: 'readiness' },
  coordination: { list: 'table', columns: ['item', 'disciplines', 'level', 'review', 'owner', 'wimpact', 'view'], hub: 'coordination', widget: 'coordCoverage' },
  'issue-resolution': { list: 'table', columns: ['item', 'disciplines', 'stage', 'review', 'owner', 'next', 'view'], hub: 'coordination' },
  'model-quality': { list: 'table', columns: ['item', 'model', 'level', 'ftype', 'fstate', 'owner', 'wimpact', 'view'], widget: 'modelHealth', hub: 'bim-quality' },
  exchanges: { list: 'table', columns: ['item', 'provider', 'receiver', 'when', 'status', 'validation', 'view'] },
  'design-inputs': { list: 'table', columns: ['item', 'provider', 'receiver', 'when', 'status', 'validation', 'view'] },
  submissions: { list: 'table', columns: ['item', 'reference', 'revision', 'owner', 'reviewer', 'when', 'status', 'view'] },
  'modelling-tasks': { list: 'table', columns: ['item', 'waiting', 'when', 'status', 'view'] },
  'critical-deliverables': { list: 'table', columns: ['item', 'discipline', 'due', 'siteneed', 'lifecycle', 'health', 'impact', 'view'], hub: 'delivery' },
  'model-deliverables': { list: 'table', columns: ['item', 'discipline', 'due', 'siteneed', 'lifecycle', 'health', 'impact', 'view'], hub: 'delivery' },
  acknowledgements: { list: 'table', columns: ['item', 'reference', 'revision', 'reviewer', 'ack', 'status', 'view'] },
  'model-corrections': { list: 'table', columns: ['item', 'model', 'elements', 'when', 'view'] },
};
const COL = { item: 'Item', when: 'Date', status: 'Status', outstanding: 'Outstanding', owner: 'Responsible', provider: 'Provider', receiver: 'Receiver', validation: 'Dependency', reference: 'Reference', revision: 'Revision',
  reviewer: 'Reviewer', ack: 'Acknowledged', type: 'Type', activities: 'Activities', location: 'Location', review: 'Review state', next: 'Needs', model: 'Model', elements: 'Elements', waiting: 'Waiting for', view: '', discipline: 'Discipline', due: 'Submission due', siteneed: 'Site need', lifecycle: 'Delivery status', health: 'Health', impact: 'Construction impact',
  disciplines: 'Disciplines', level: 'Level / location', ftype: 'Finding type', fstate: 'Validation / review state', wimpact: 'Project impact', stage: 'Resolution stage' };
/** Information Delivery registers: full width, the shared investigation modal (as My Workspace). */
const DELIVERY_REGISTERS = new Set(['critical-deliverables', 'model-deliverables']);
/** BIM Quality and BIM Coordination registers: the same full-width table and shared modal, with active and historical records apart. */
const BIM_REGISTERS = new Set(['model-quality', 'coordination', 'issue-resolution']);
const MODAL_REGISTERS = new Set([...DELIVERY_REGISTERS, ...BIM_REGISTERS]);
/** A record replaced by a later reconciliation: kept for audit, never an active task, count or correction. */
const isHistorical = i => i?.evidence?.currency?.state === 'superseded';
/** Coordination review state → the stage of the target lifecycle it has reached (only states the data model records). */
const STAGE = { unreviewed: ['Identified', 'warn'], confirmed: ['Reviewed · actionable', 'bad'], intentional: ['Reviewed · intentional', 'unk'], correction_requested: ['Assigned for correction', 'warn'], awaiting_verification: ['Corrected · awaiting verification', 'warn'], verified_resolved: ['Verified', 'ok'] };
const SORTABLE = { item: i => i.title.toLowerCase(), when: i => i.due ?? '9999', status: i => ({ bad: 0, warn: 1, unk: 2, info: 3, ok: 4 }[i.display.tone] ?? 5), owner: i => i.responsible?.role ?? '~', provider: i => i.responsible?.role ?? '~', outstanding: i => -((i.fields?.blockers ?? 0) * 100 + (i.fields?.risks ?? 0)), reference: i => i.fields?.documentNumber ?? '~', due: i => i.due ?? '9999', siteneed: i => i.fields?.siteNeedDate ?? '9999', model: i => i.fields?.model ?? '~', review: i => i.fields?.coordination?.review?.label ?? '~', location: i => i.fields?.location ?? '~', level: i => i.fields?.location ?? i.fields?.storey ?? '~', disciplines: i => i.fields?.coordinationDisciplines ?? i.disciplines.join(', '), stage: i => Object.keys(STAGE).indexOf(i.fields?.coordination?.review?.key ?? ''), wimpact: i => (i.activities.some(a => a.classification === 'blocker') ? 0 : i.activities.some(a => a.classification === 'risk') ? 1 : 2) };
const PAGE = 9;
const shortDate = d => (d ? day(d) : '');
const daysBetween = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
const trim = (t, n) => { const s = String(t ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

/**
 * `headless`: no screen of its own (another view, e.g. the Project Overview, opens records in the shared investigation
 * modal through `investigate(id)`); `returnSection`: where "Return" goes back to after a full investigation.
 */
export function mountWorkspace({ host, app, register = null, headless = false, returnSection = 'workspace' }) {
  const params = new URLSearchParams(location.search);
  const ctx = app.assessment;
  const role = app.role.id;
  const layout = register ? REGISTER_LAYOUT[register] ?? { list: 'table', columns: ['item', 'when', 'status', 'owner'] } : LAYOUT[role] ?? { list: 'table', columns: ['item', 'when', 'status', 'owner', 'view'] };
  /** My Workspace: a full-width overview; the selected record opens in the shared investigation modal (progressive disclosure). */
  // every register and My Workspace: a full-width table; a record opens in the shared investigation modal (no side panel)
  const modalMode = true;
  /** Active and historical (superseded) records apart: the BIM registers, and My Workspace's priorities for every role. */
  const histApplies = !register || BIM_REGISTERS.has(register) || register === 'issues-risks';
  const pageSize = modalMode ? 15 : PAGE;
  const st = { discipline: params.get('discipline') ?? localStorage.getItem(`pi.ws.discipline.${role}`) ?? '', acting: params.get('acting') ?? '', view: register ? 'priorities' : params.get('wsview') ?? 'priorities',
    kpi: null, type: '', selected: params.get('item') ?? null, data: null, detail: null, tab: 'details', panel: null, panelHost: null, disposed: false, shown: modalMode ? 15 : PAGE, sort: null, dl: null, impactIx: null, stack: [], returnTo: null, restore: null, seq: 0, hist: ['active', 'superseded', 'all'].includes(params.get('hist')) ? params.get('hist') : 'active', health: null };
  const drawer = createDrawer();
  host.innerHTML = `<section class="pi-page ws ${register ? `ws-register ws-reg-${register}` : `ws-role-${role}`}">
    <header class="ws-head"><div class="ws-title"><h1 data-ws="title">${register ? '' : 'My Workspace'}</h1><div class="ws-persona" data-ws="persona"></div></div><div data-ws="ctx" class="ws-ctx"></div></header>
    <div class="ws-limit" data-ws="limit" hidden></div>
    <div class="ws-kpis" data-ws="kpis"></div>
    <div class="ws-main ${modalMode ? 'ws-main-full' : layout.viewer === 'integrated' ? 'ws-main-viewer' : layout.list === 'table' ? 'ws-main-table' : ''}"><div class="ws-col"><div data-ws="widget"></div><section class="pi-panel ws-list"><header class="pi-panel-head ws-list-head" data-ws="listhead"></header><div class="pi-panel-body flush" data-ws="list">${modalMode ? loadingState() : ''}</div></section></div>
      ${modalMode ? '' : `<section class="pi-panel ws-detail" data-ws="detail"><div class="pi-panel-body">${loadingState()}</div></section>`}</div></section>`;
  const $ = s => host.querySelector(s);
  const toolbar = ctx ? mountAssessmentToolbar($('[data-ws="ctx"]'), ctx, { filters: [] }) : null;
  const q = () => { const p = new URLSearchParams((ctx?.query() ?? '').replace(/^\?/, '')); p.set('role', role); if (st.discipline) p.set('discipline', st.discipline); if (st.acting) p.set('acting', st.acting); if (register) p.set('register', register); return `?${p}`; };
  const setUrl = () => { const p = new URLSearchParams(location.search); for (const [k, v] of [['discipline', st.discipline], ['acting', st.acting], ['wsview', st.view === 'priorities' ? '' : st.view], ['item', st.selected], ['hist', histApplies && st.hist !== 'active' ? st.hist : '']]) if (v) p.set(k, v); else p.delete(k); history.replaceState(null, '', `?${p}`); };

  /** The MIDP reconciliation and the readiness links for the same assessment (deliverable dimensions; read-only). */
  async function ensureDelivery(force = false) {
    if (st.dl && !force) return;
    const cq = ctx?.query() ?? '';
    const [dl, ov] = await Promise.all([piRequest(`/intel/delivery${cq}`).catch(() => null), piRequest(`/intel/overview${cq}`).catch(() => null)]);
    st.dl = new Map((dl?.deliverables ?? []).map(d => [d.id, d])); st.dlAsOf = dl?.assessmentDate ?? null; st.impactIx = impactIndex(ov?.activities); st.ovActs = ov?.activities ?? [];
  }
  async function load() {
    st.health = null;
    if ((register && DELIVERY_REGISTERS.has(register)) || (!register && role === 'bim-manager')) await ensureDelivery(true); else st.dl = null;
    st.coord = null; // the BIM Manager's coordination card is filled when the model health has read the coordination register
    try { st.data = await piRequest(`/intel/workspace${q()}`); } catch (error) { $(modalMode ? '[data-ws="list"]' : '[data-ws="detail"] .pi-panel-body').innerHTML = errorState(error); return; }
    if (st.disposed) return;
    // the toolbar shows the date the server evaluated (in live mode the day can change while the page is open)
    toolbar?.update?.({ context: st.data.assessment });
    if (modalMode && st.restore) { Object.assign(st, { kpi: st.restore.kpi ?? null, type: st.restore.type ?? '', shown: st.restore.shown ?? st.shown, sort: st.restore.sort ?? null, view: st.restore.view ?? st.view, selected: st.restore.selected ?? st.selected, returnTo: st.restore.origin ?? null }); }
    header(); kpis(); widget(); list();
    if (modalMode) {
      // nothing is selected or opened automatically: the user chooses a record (a returning user gets their table back).
      // A register opened from another screen with ?item= (e.g. "full investigation") opens that record once.
      const deep = register && !st.restore && !st.deepDone && st.selected && st.data.items.some(i => i.id === st.selected) ? st.selected : null;
      st.deepDone = true;
      setUrl();
      if (deep) void investigate(deep);
      if (st.restore) { const y = st.restore.scroll ?? 0; st.restore = null; requestAnimationFrame(() => window.scrollTo(0, y)); host.querySelector(`[data-item="${CSS.escape(st.selected ?? '')}"]`)?.focus({ preventScroll: true }); }
      return;
    }
    const visible = filtered();
    if (!visible.some(i => i.id === st.selected) && !(st.view !== 'priorities' && st.selected)) st.selected = visible[0]?.id ?? null;
    setUrl();
    if (st.selected) void select(st.selected);
    else $('[data-ws="detail"] .pi-panel-body').innerHTML = emptyState({ icon: 'check', title: register ? 'Nothing in this register' : 'Nothing needs your attention', text: register ? 'No record of this kind for the selected period and filters.' : 'No work item in this perspective for the selected period, discipline and roles.' });
  }

  // ---------------------------------------------------------------- header: role perspective, discipline, role mapping
  /** Contextual links of My Workspace: the BIM Manager's own workspaces; other roles keep their related screens. */
  const relatedLinks = id => (id === 'bim-manager' ? [['bim-quality', 'Model health'], ['coordination-findings', 'Coordination assessment'], ['model-deliverables', 'Model deliverables']] : (RELATED[id] ?? []).map(x => [x, entryById(x)?.label ?? x]));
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
    if (reg) $('[data-ws="persona"]').innerHTML = `<span class="pi-muted ws-sub">${esc(reg.subtitle)}</span>`; // the tab says what this is; no repeated role line
    // My Workspace: no role line (the role is chosen in the header); only the discipline choice of discipline roles and the related screens
    else $('[data-ws="persona"]').innerHTML = `${DISCIPLINE_ROLES.has(r.id) && d.disciplines.length ? discSelect([...new Set([...d.disciplines, ...(st.discipline ? [st.discipline] : [])])]).replace('<span class="sep">·</span>', '') : ''}
      <span class="ws-project">${esc(app.project?.name ?? '')}</span>
      ${relatedLinks(r.id).length ? `<span class="ws-related">${relatedLinks(r.id).map(([id, l]) => `<button type="button" class="pi-link" data-goto="${id}">${esc(l)} ${icon('arrow', 13)}</button>`).join('')}</span>` : ''}`;
    const lim = $('[data-ws="limit"]');
    const note = reg?.limitation ?? (mapping === 'unmapped' && !reg ? `No project role is mapped to the ${r.label} perspective: the items below are the project-wide ${r.label.toLowerCase()} workflow, not work assigned to you.` : null);
    lim.hidden = !note; lim.innerHTML = note ? `${icon('info', 15)} ${esc(note)}` : '';
  }

  /**
   * The BIM Manager's daily cards (presentation of the existing projections; nothing recalculated): open quality findings,
   * corrections outstanding, coordination findings needing attention (the coordination register, a card that opens it),
   * outstanding model deliverables and model-related blockers of upcoming work. Superseded records are never counted.
   */
  function bimCards() {
    const by = id => st.data.kpis.find(k => k.id === id) ?? { id, value: 0, ids: [] };
    const active = st.data.items.filter(i => !isHistorical(i));
    const coord = (st.coord?.items ?? []).filter(i => i.type === 'coordination' && !isHistorical(i) && ['unreviewed', 'confirmed', 'correction_requested', 'awaiting_verification'].includes(i.fields?.coordination?.review?.key));
    const blockers = active.filter(i => ['model_finding', 'coordination', 'deliverable', 'information_gap'].includes(i.type) && i.activities.some(a => a.classification === 'blocker'));
    const h = st.health, needs = h ? h.rows.filter(needsVal).length : null;
    const reconFail = h ? h.rows.reduce((n, r) => n + (r.rules ? 0 : r.reconFail.length), 0) : 0;
    const reviews = new Set(mandatoryReviews().map(r => r.refId)).size + coord.length;
    return [{ id: 'needsval', label: 'Models requiring validation', value: needs ?? '…', ids: [], goto: 'bim-quality', tone: needs ? 'warn' : null, sub: h && needs && reconFail ? 'no approved rule run in this project' : null, hint: 'Models no approved rule of this project has checked on their current version' },
      { id: 'qfind', label: 'Quality findings on current models', value: (by('findings').value ?? 0) + reconFail, ids: [], goto: 'bim-quality', tone: (by('findings').value ?? 0) + reconFail ? 'bad' : null, sub: reconFail ? `${reconFail} failing reconciled requirement checks` : null, hint: 'Active findings in this project plus failing reconciliation checks of project requirements on the same model versions (data-quality observations are not counted)' },
      { id: 'coordination', label: 'Coordination reviews needing attention', value: reviews, ids: [], goto: 'coordination-findings', tone: reviews ? 'warn' : null, hint: 'Active findings awaiting a decision, and mandatory coordination reviews construction waits for' },
      { ...by('deliveries'), label: 'Outstanding model deliverables' }, { id: 'blocking', label: 'Model-related blockers of upcoming work', value: blockers.length, ids: blockers.map(i => i.id), tone: 'bad', hint: 'Items that block an upcoming activity in the readiness assessment' }].filter(k => k.id);
  }
  /** BIM Quality › Findings: coverage first, then findings (no row of zero-valued cards). */
  function qualityCards() {
    const h = st.health, rows = h?.rows ?? [], hc = histCounts(), by = id => st.data.kpis.find(k => k.id === id);
    const validated = rows.filter(r => !needsVal(r)).length, reconFail = rows.reduce((n, r) => n + (r.rules ? 0 : r.reconFail.length), 0);
    return [{ id: 'models', label: 'Available models', value: h ? rows.length : '…', ids: [], hint: 'Converted IFC models of this project' },
      { id: 'validated', label: 'Models validated by approved rules', value: h ? validated : '…', ids: [], tone: null, hint: 'Checked on their current version by approved rules of this project' },
      { id: 'needsval', label: 'Models requiring validation', value: h ? rows.length - validated : '…', ids: [], tone: h && rows.length - validated ? 'warn' : null, hint: 'No current result of an approved rule of this project' },
      { ...(by('findings') ?? { id: 'findings', value: 0, ids: [] }), label: 'Active findings', tone: 'bad', sub: reconFail ? `+${reconFail} failing reconciled requirement checks` : null },
      { id: 'historical', label: 'Historical findings', value: hc.superseded, ids: [], hist: 'superseded', hint: 'Superseded records, kept for audit' }];
  }
  /** BIM Coordination: recorded findings, reviews, history and what has been assessed. */
  function coordCards() {
    const cur = st.data.items.filter(i => !isHistorical(i)), hc = histCounts();
    const unrev = cur.filter(i => i.fields?.coordination?.review?.key === 'unreviewed');
    const reviews = new Set(mandatoryReviews().map(r => `${r.refId}|${r.activityId}`)).size;
    const pairs = st.recon?.coordination?.pairs?.length;
    return [{ id: 'open', label: 'Active recorded findings', value: cur.length, ids: cur.map(i => i.id) }, { id: 'unreviewed', label: 'Awaiting engineering review', value: unrev.length, ids: unrev.map(i => i.id), tone: 'warn' },
      { id: 'mandatory', label: 'Mandatory reviews construction waits for', value: st.health ? reviews : '…', ids: [], tone: reviews ? 'warn' : null, hint: 'Coordination prerequisites of upcoming activities in the readiness assessment' },
      { id: 'historical', label: 'Historical findings', value: hc.superseded, ids: [], hist: 'superseded' },
      { id: 'pairs', label: 'Model pairs assessed', value: st.health ? (pairs ?? 'none') : '…', ids: [], hint: 'Pairs with a recorded geometric assessment' }];
  }
  function kpis() {
    const cards = !register && role === 'bim-manager' ? bimCards() : register === 'model-quality' ? qualityCards() : register === 'coordination' || register === 'issue-resolution' ? coordCards() : st.data.kpis;
    $('[data-ws="kpis"]').classList.toggle('ws-kpis-overlap', Boolean(register && DELIVERY_REGISTERS.has(register)));
    $('[data-ws="kpis"]').innerHTML = (register && DELIVERY_REGISTERS.has(register) ? '<p class="ws-kpi-note">Categories overlap: one deliverable can be overdue, not submitted and blocking work at the same time. A card filters the table.</p>' : '') + cards.filter(k => !(histApplies && k.id === 'superseded')).map(k => `<button type="button" class="ws-kpi ${k.value ? k.tone ?? '' : ''} ${st.kpi === k.id ? 'active' : ''}" ${k.goto ? `data-goto="${esc(k.goto)}"` : k.hist ? `data-hist="${esc(k.hist)}"` : `data-kpi="${esc(k.id)}"`} title="${esc(k.hint ?? 'Show these items')}"><span>${esc(k.label)}</span><b>${k.value}</b>${k.sub ? `<small>${esc(k.sub)}</small>` : ''}</button>`).join('');
  }

  // ---------------------------------------------------------------- summary widgets
  function widget() {
    const el = $('[data-ws="widget"]'), w = st.data.widgets ?? {};
    if (layout.widget === 'readiness' && w.readiness) {
      const s = w.readiness, parts = [['PASSES', 'Ready', 'ok'], ['AT_RISK', 'At risk', 'warn'], ['BLOCKED', 'Blocked', 'bad'], ['INSUFFICIENT_EVIDENCE', 'Insufficient evidence', 'unk']];
      el.innerHTML = `<section class="pi-panel ws-widget"><div class="pi-panel-body"><div class="ws-w-head"><b>Construction readiness</b><span class="pi-small pi-muted">${s.activities} activities in the look-ahead</span><button type="button" class="pi-link" data-goto="readiness">Open the look-ahead ${icon('arrow', 14)}</button></div>
        <div class="ws-bar">${parts.filter(([k]) => s[k]).map(([k, , t]) => `<span class="ws-bar-${t}" style="flex:${s[k]}" title="${s[k]}">${s[k]}</span>`).join('')}</div>
        <div class="ws-legend">${parts.map(([k, l, t]) => `<span><i class="ws-dot-${t}"></i>${l} (${s[k] ?? 0})</span>`).join('')}</div></div></section>`;
    } else if (layout.widget === 'modelHealth' || layout.widget === 'coordCoverage') {
      el.innerHTML = !st.health ? `<section class="pi-panel ws-widget"><div class="pi-panel-body"><span class="pi-small pi-muted">Reading the models, validation results and assessments…</span></div></section>`
        : layout.widget === 'coordCoverage' ? coordCoverage() : register ? healthTable(st.health) : healthStrip(st.health);
      if (!st.health) void loadHealth();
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

  /**
   * Model health, model by model, from what is actually recorded: the current ACC version, the latest official results of
   * approved rules (with staleness against that version), active audit findings, active coordination findings and the
   * model deliverable's acceptance. Zero findings is never shown as compliance: a model no approved rule has checked is
   * "Not validated".
   */
  const HEALTH = { reconobs: ['warn', 'Observations (reconciled checks)'], passed: ['ok', 'Passed applicable checks'], findings: ['bad', 'Validated with findings'], recon: ['bad', 'Findings (reconciled checks)'], partial: ['warn', 'Partially validated'], none: ['unk', 'Not validated'], insufficient: ['unk', 'Insufficient evidence'], stale: ['warn', 'Stale validation results'], manual: ['warn', 'Manual review outstanding'] };
  /** Requires validation in THIS project: no current result of an approved rule (reconciliation checks are shown apart, labelled). */
  const needsVal = r => !r.rules || r.stale > 0;
  /**
   * Model validation coverage, model by model, from what is recorded: this project's approved-rule runs (with staleness
   * against the current ACC version), its active audit findings, and (labelled as such) the reconciliation's checks of the
   * same model versions. A model nothing has checked is "Not validated"; zero findings is never shown as compliance.
   */
  async function loadHealth() {
    if (st.healthLoading) return;
    st.healthLoading = true;
    try {
      const cq = ctx?.query() ?? '', sep = cq ? '&' : '?';
      const [models, res, coord, recon, reqs] = await Promise.all([piRequest('/models').catch(() => ({ models: [] })), piRequest('/intel/requirements/results').catch(() => null),
        register === 'coordination' || register === 'issue-resolution' ? Promise.resolve(st.data) : piRequest(`/intel/workspace${cq}${sep}role=${encodeURIComponent(role)}&register=coordination`).catch(() => null),
        piRequest('/intel/reconciliation/evidence').catch(() => null), piRequest('/intel/requirements/list').catch(() => null), ensureDelivery()]);
      if (st.disposed) return;
      if (coord && !st.coord) st.coord = coord;
      st.recon = recon?.available ? recon : null;
      const quality = new Map((st.data.widgets?.modelQuality ?? []).map(m => [m.code, m]));
      const rows = (models.models ?? []).map(m => {
        const version = m.conversion?.versionNumber ?? m.item?.latestVersion?.versionNumber ?? null, versionId = m.item?.latestVersion?.versionId ?? null;
        const runs = (res?.results ?? []).map(x => ({ x, pm: (x.run?.perModel ?? []).find(p => p.code === m.code && p.applicable) })).filter(r => r.pm);
        const stale = runs.filter(r => (r.x.stale?.length) || (versionId && r.pm.versionId && r.pm.versionId !== versionId));
        const fail = runs.filter(r => r.pm.failed > 0), insuff = runs.filter(r => r.pm.insufficient > 0 && !r.pm.failed), pass = runs.filter(r => !r.pm.failed && !r.pm.insufficient);
        const q = quality.get(m.code), findings = q?.findings ?? 0;
        const disc = String(m.discipline ?? '').toLowerCase();
        const applicable = (reqs?.requirements ?? []).filter(r => r.statementType === 'mandatory' && (r.disciplines ?? []).some(d => String(d).toLowerCase() === disc)).length;
        const manual = (res?.manualReview ?? []).filter(r => (r.disciplines ?? []).some(d => String(d).toLowerCase() === disc)).length;
        const rc = st.recon?.models.find(x => x.code === m.code) ?? null;
        // a failing check counts as a compliance failure only when a project requirement establishes it; platform
        // data-quality checks without a requirement are information-quality observations
        const open = rc?.current ? rc.findings.filter(f => !/closed|verified/i.test(f.status ?? '')) : [];
        const isObs = f => /data-quality observation|not a .*requirement/i.test(f.requirementSource ?? '');
        const reconFail = open.filter(f => !isObs(f)), reconObs = open.filter(isObs);
        const last = runs.map(r => r.x.run?.at).filter(Boolean).sort().at(-1) ?? null;
        const state = stale.length ? 'stale' : fail.length || findings ? 'findings' : runs.length ? (insuff.length && pass.length ? 'partial' : insuff.length ? 'insufficient' : manual ? 'manual' : 'passed') : reconFail.length ? 'recon' : reconObs.length ? 'reconobs' : 'none';
        const dels = [...(st.dl?.values() ?? [])].filter(d => /model/i.test(d.type ?? '') && String(d.discipline ?? '').toLowerCase() === disc);
        return { code: m.code, name: m.discipline ?? m.code, reference: m.reference, version, ready: m.conversion?.state === 'ready', rules: runs.length, pass: pass.length, fail: fail.length, insuff: insuff.length, stale: stale.length, findings, blocking: q?.blocking ?? 0, applicable, manual, last, reconFail, reconObs, reconChecked: rc?.current ? rc.checkedVersion : null, dels, state };
      });
      st.health = { rows, rulesApproved: res?.results?.length ?? 0, ran: (res?.results ?? []).some(x => x.run), requirements: reqs?.requirements?.length ?? 0 };
      kpis();
      if (layout.widget) widget();
    } finally { st.healthLoading = false; }
  }
  const reconNote = () => (st.recon ? `${st.recon.sameProject ? 'This project\'s' : `${esc(st.recon.source.name)}'s`} reconciliation of ${esc(new Date(st.recon.generatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))} checked these same model versions: ${st.recon.validation.checks} checks against ${st.recon.validation.requirements} project requirements, ${st.recon.validation.failing} failing, ${st.recon.validation.manual} for manual review${st.recon.sameProject ? '' : ' (recorded in that dataset, not in this project\'s audit register)'}.` : '');
  /** My Workspace: one compact strip (the detailed table is in BIM Quality). */
  function healthStrip(h) {
    return `<section class="pi-panel ws-strip"><div class="ws-strip-in"><b>Validation coverage</b>${h.rows.map(r => `<span class="ws-mchip" title="${esc(r.name)} V${esc(r.version ?? '?')}"><b>${esc(r.code)}</b>${pill(...HEALTH[r.state])}</span>`).join('')}
      <button type="button" class="pi-link ws-strip-go" data-goto="bim-quality">View model health ${icon('arrow', 13)}</button></div>${st.recon ? `<p class="pi-small pi-muted ws-strip-note">${reconNote()}</p>` : ''}</section>`;
  }
  /** BIM Quality: the detailed model health (validation only; submission and acceptance are in Information Delivery). */
  function healthTable(h) {
    const cov = r => (r.rules ? `${r.rules} approved rule${r.rules === 1 ? '' : 's'} run${r.stale ? ` · <span class="pi-text-warn">${r.stale} stale</span>` : ''}${r.applicable ? ` <span class="pi-muted">of ${r.applicable} applicable requirement${r.applicable === 1 ? '' : 's'}</span>` : ' <span class="pi-muted">· coverage unknown</span>'}`
      : r.reconChecked ? `<span>Reconciliation checks (${esc(r.reconChecked)})</span><br><span class="pi-muted">coverage unknown</span>` : '<span class="pi-muted">no approved rule run</span>');
    const checks = r => (r.rules ? `${r.pass} passed · ${r.fail ? `<b class="pi-text-bad">${r.fail} failed</b>` : '0 failed'}${r.insuff ? ` · ${r.insuff} insufficient` : ''}`
      : r.reconFail.length || r.reconObs.length ? `${r.reconFail.length ? `<b class="pi-text-bad">${r.reconFail.length} failing requirement check${r.reconFail.length === 1 ? '' : 's'}</b>` : ''}${r.reconFail.length && r.reconObs.length ? '<br>' : ''}${r.reconObs.length ? `${r.reconObs.length} data-quality observation${r.reconObs.length === 1 ? '' : 's'}` : ''} <span class="pi-muted">(reconciliation)</span>` : '<span class="pi-muted">—</span>');
    const noRuns = !h.ran;
    return `${noRuns ? `<div class="pi-alert pi-tone-warn ws-nocomp">${icon('warning', 16)}<div><b>Model compliance has not been established.</b> No approved validation rules have been executed against the current model versions in this project${h.rulesApproved ? '' : ' (none is approved)'}.
        ${st.recon ? `<br><span class="pi-small">${reconNote()}</span>` : ''}
        <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-goto="requirements">${icon('clipboard', 14)} Review requirements and rules</button>${h.rulesApproved && app.canConfigure && !app.preview ? `<button type="button" class="pi-btn pi-btn-sm" data-goto="results">${icon('check', 14)} Run approved rules</button>` : ''}${st.recon && !st.recon.sameProject ? `<a class="pi-btn pi-btn-sm" href="?demo=project-intelligence&project=${esc(st.recon.source.projectId)}&role=${esc(role)}&section=bim-quality&sub=findings">${icon('open', 14)} Open the reconciled findings</a>` : ''}</div></div></div>` : ''}
      <section class="pi-panel ws-widget ws-health"><div class="pi-panel-body"><div class="ws-w-head"><b>Model health</b><span class="pi-small pi-muted">validation coverage of the current model versions · submission and acceptance are in Information Delivery</span></div>
      <table class="pi-table ws-health-t"><thead><tr><th>Model</th><th>Version</th><th>Applicable requirements</th><th>Validation coverage</th><th>Last validation</th><th>Checks</th><th>Manual review</th><th>State</th></tr></thead><tbody>
      ${h.rows.map(r => `<tr><td><b>${esc(r.name)}</b> <span class="pi-muted pi-small">${esc(r.code)}${r.reference ? ' · reference' : ''}</span>${r.dels.length ? `<br><button type="button" class="pi-link pi-small" data-goto="model-deliverables">${esc(r.dels.map(d => d.id).join(', '))} ${icon('arrow', 12)}</button>` : ''}</td>
        <td class="pi-small">${r.version ? `V${esc(r.version)}` : '<span class="pi-muted">—</span>'}${r.ready ? '' : ' <span class="pi-muted">(not converted)</span>'}</td>
        <td class="pi-small">${r.applicable ? r.applicable : `<span class="pi-muted">${h.requirements ? 'none for this discipline' : 'none extracted in this project'}</span>`}</td><td class="pi-small">${cov(r)}</td>
        <td class="pi-small">${r.last ? esc(new Date(r.last).toLocaleDateString('en-GB')) : r.reconChecked ? `${esc(new Date(st.recon.generatedAt).toLocaleDateString('en-GB'))} <span class="pi-muted">(reconciliation)</span>` : '<span class="pi-muted">never</span>'}</td>
        <td class="pi-small">${checks(r)}</td><td class="pi-small">${r.manual ? `<b>${r.manual}</b> outstanding` : '<span class="pi-muted">none recorded</span>'}</td><td>${pill(...HEALTH[r.state])}</td></tr>`).join('')}</tbody></table></div></section>`;
  }
  /** BIM Coordination: what has been assessed, on which model versions, and the reviews construction is waiting for. */
  function coordCoverage() {
    const rc = st.recon?.coordination, reviews = mandatoryReviews();
    const states = p => [p.findings ? `${p.findings} recorded finding${p.findings === 1 ? '' : 's'}` : '', p.unreviewed ? `${p.unreviewed} awaiting engineering review` : ''].filter(Boolean).join(' · ');
    return `<section class="pi-panel ws-widget ws-coordcov"><div class="pi-panel-body">
      <div class="ws-w-head"><b>Coordination assessment</b><span class="pi-small pi-muted">${rc ? `${st.recon.sameProject ? 'this project' : esc(st.recon.source.name)} · ${esc(new Date(st.recon.generatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))} · ${esc(rc.tool ?? 'geometric check')}` : 'no coordination assessment is recorded for this project'}</span></div>
      ${rc ? `<div class="ws-cc">
        <table class="pi-table ws-cc-pairs"><thead><tr><th>Model pair</th><th>Model versions assessed</th><th>State</th></tr></thead><tbody>${rc.pairs.map(p => `<tr><td><b>${esc(p.pair)}</b></td><td class="pi-small">${esc(p.revisions.join(' · '))}</td><td class="pi-small">${pill('warn', 'Intersections detected')} ${esc(states(p))}</td></tr>`).join('')}</tbody></table>
        <p class="pi-small pi-muted">Model pairs are those with recorded findings in the assessment (${rc.candidates.toLocaleString()} candidate contacts screened: ${rc.verified.toLocaleString()} verified geometric intersections, ${rc.structural.toLocaleString()} structural, ${rc.clearance.toLocaleString()} clearance; ${rc.inRegister} entered in the register). Other pairs are not established as assessed. A geometric intersection is not an engineering defect until reviewed, and no recorded finding does not mean clash-free.</p></div>` : '<p class="pi-small">Not assessed: no geometric intersection assessment of these models is recorded. Zero recorded findings does not mean the models are clash-free.</p>'}
      ${reviews.length ? `<p class="pi-section-title">Construction is waiting for ${reviews.length} mandatory coordination review${reviews.length === 1 ? '' : 's'}</p><table class="pi-table ws-cc-rev"><tbody>${reviews.map(r => { const it = st.data.items.find(x => x.sourceId === r.refId); return `<tr><td><b>${esc(r.refId)}</b> ${esc(r.title)}</td><td class="pi-small">${esc(r.gate)} prerequisite of <b>${esc(r.activityId)}</b> (${esc(String(r.status).replace(/_/g, ' ').toLowerCase())}, starts ${esc(shortDate(r.plannedStart))})</td>
        <td class="pi-small">${it && isHistorical(it) ? `${pill('unk', 'Original record superseded')} replacement: computed intersection awaiting engineering review` : pill('warn', 'Review outstanding')}</td><td>${it ? `<button type="button" class="pi-btn pi-btn-sm" data-view="${esc(it.id)}">View</button>` : ''}</td></tr>`; }).join('')}</tbody></table>
        <p class="pi-small pi-muted">From the readiness assessment: the review gates stay mandatory and actionable. A superseded original record is not reactivated; the readiness relationship is unchanged (see the correction proposed for review).</p>` : ''}</div></section>`;
  }
  /** Mandatory coordination prerequisites the readiness assessment still waits for (one per finding and activity). */
  function mandatoryReviews() {
    const out = [];
    for (const a of st.ovActs ?? []) for (const p of a.prerequisites ?? []) if (p.kind === 'issue' && p.classification !== 'passed') out.push({ refId: p.refId, title: p.title, gate: p.gate, classification: p.classification, activityId: a.activityId, status: a.status, plannedStart: a.plannedStart });
    return out;
  }

  // ---------------------------------------------------------------- list
  /** Active records by default; historical (superseded) ones only when asked for, for audit. */
  const histOk = i => !histApplies || st.hist === 'all' || (st.hist === 'superseded' ? isHistorical(i) : !isHistorical(i));
  const histCounts = () => { const all = st.data.items; const h = all.filter(isHistorical).length; return { active: all.length - h, superseded: h, all: all.length }; };
  const filtered = () => {
    const k = st.kpi ? st.data.kpis.find(x => x.id === st.kpi) : null;
    let out = st.data.items.filter(i => (!k || k.ids.includes(i.id)) && (!st.type || i.type === st.type) && histOk(i));
    if (layout.firstTypes) out = [...out.filter(i => layout.firstTypes.includes(i.type)), ...out.filter(i => !layout.firstTypes.includes(i.type))];
    return out;
  };
  /** The table's order (filters, then the user's sort): previous / next in the modal follow it. */
  const ordered = () => { const items = filtered(); if (st.sort && SORTABLE[st.sort.key]) { const f = SORTABLE[st.sort.key]; items.sort((a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0) * st.sort.dir); } return items; };
  function nextNeed(i) {
    const r = i.fields?.coordination?.review?.key;
    return { unreviewed: 'Review decision', confirmed: 'Agreed correction', correction_requested: 'Corrected model', awaiting_verification: 'Verification', intentional: 'Record the decision', verified_resolved: 'Closed' }[r] ?? '';
  }
  /** "7 blockers · 2 risks · 1 outstanding review": actual counts from the readiness result, no descriptions. */
  const outstandingCounts = f => {
    const reviews = (f.outstanding ?? []).filter(p => p.review?.key === 'unreviewed').length;
    const parts = [f.blockers ? `<span class="ws-cnt bad">${f.blockers} blocker${f.blockers === 1 ? '' : 's'}</span>` : '', f.risks ? `<span class="ws-cnt warn">${f.risks} risk${f.risks === 1 ? '' : 's'}</span>` : '', reviews ? `<span class="ws-cnt">${reviews} review${reviews === 1 ? '' : 's'} outstanding</span>` : ''].filter(Boolean);
    return parts.length ? parts.join('') : '<span class="pi-muted">none</span>';
  };
  const cell = (i, c) => {
    const f = i.fields ?? {};
    switch (c) {
      case 'item': return `<td class="ws-td-item"><div class="ws-td-flex"><span class="ws-ic ${i.display.tone}">${icon(i.display.tone === 'bad' ? 'warning' : TYPE[i.type]?.[0] ?? 'info', 18)}</span><span><b>${esc(i.title)}</b><small>${esc(i.sourceId)}${i.type === 'deliverable' && i.responsible?.role ? ` · ${esc(i.responsible.role)}` : ''}${i.evidence.currency?.state === 'superseded' ? ' · superseded' : i.evidence.currency?.state === 'synthetic' ? ' · synthetic record' : ''}${i.type === 'activity_readiness' && f.storey ? ` · ${esc(f.storey)}` : ''}</small></span></div></td>`;
      case 'when': return `<td class="ws-td-date">${i.due ? `<small>${esc(i.dueLabel ?? 'Due')}</small>${esc(shortDate(i.due))}` : ''}</td>`;
      case 'status': return `<td>${isHistorical(i) ? pill('unk', 'Superseded') : pill(i.display.tone, i.display.label)}</td>`;
      case 'outstanding': return `<td class="ws-td-count">${i.type === 'activity_readiness' ? outstandingCounts(f) : esc(i.activities.map(a => a.id).join(', '))}</td>`;
      case 'discipline': return `<td class="pi-small">${esc(st.dl?.get(i.sourceId)?.discipline ?? f.discipline ?? '')}</td>`;
      case 'due': return `<td class="ws-td-date">${i.due ? esc(shortDate(i.due)) : '<span class="pi-muted">—</span>'}</td>`;
      case 'siteneed': return `<td class="ws-td-date">${f.siteNeedDate ?? st.dl?.get(i.sourceId)?.siteNeedDate ? esc(shortDate(f.siteNeedDate ?? st.dl.get(i.sourceId).siteNeedDate)) : '<span class="pi-muted">—</span>'}</td>`;
      case 'lifecycle': return `<td>${dimPill(lifecycle(st.dl?.get(i.sourceId)))}</td>`;
      case 'health': return `<td>${dimPill(health(st.dl?.get(i.sourceId), st.dlAsOf))}</td>`;
      case 'impact': return `<td class="pi-small">${dimPill(impact(i.sourceId, st.impactIx, st.dl?.get(i.sourceId)?.relatedActivities ?? []))}</td>`;
      case 'view': return `<td class="ws-td-view"><button type="button" class="pi-btn pi-btn-sm ws-view" data-view="${esc(i.id)}" aria-label="View ${esc(i.sourceId)}">View</button></td>`;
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
      case 'review': return `<td>${f.coordination ? (isHistorical(i) ? `<span class="pi-small pi-muted">${esc(f.coordination.review.label)}</span>` : pill(f.coordination.review.tone === 'bad' ? 'bad' : f.coordination.review.tone === 'ok' ? 'ok' : 'warn', f.coordination.review.label)) : ''}</td>`;
      case 'next': return `<td class="pi-small">${esc(nextNeed(i))}</td>`;
      case 'model': return `<td class="pi-small">${esc(f.model ?? (i.type === 'deliverable' ? st.dl?.get(i.sourceId)?.discipline ?? i.disciplines[0] ?? '' : i.disciplines[0] ?? ''))}${f.location && !layout.columns.includes('level') ? ` · ${esc(f.location)}` : ''}</td>`;
      case 'elements': return `<td class="pi-small">${f.failing ? `${esc(f.failing)}${f.applicable ? ` of ${esc(f.applicable)}` : ''}` : i.model?.globalIds?.length ? `${i.model.globalIds.length}` : ''}</td>`;
      case 'waiting': return `<td class="pi-small">${esc((f.waitingFor ?? []).join(', '))}</td>`;
      case 'disciplines': return `<td class="pi-small">${esc(f.coordinationDisciplines ?? i.disciplines.join(', '))}</td>`;
      case 'level': return `<td class="pi-small">${f.location ?? f.storey ? esc(f.location ?? f.storey) : '<span class="pi-muted">not recorded</span>'}</td>`;
      case 'ftype': return `<td class="pi-small">${esc(i.type === 'information_gap' ? 'Information-quality gap' : /^VF-/.test(i.sourceId) ? 'Failed approved rule' : 'Model audit finding')}${f.checkTool ? `<br><span class="pi-muted">${esc(f.checkTool)}</span>` : ''}</td>`;
      case 'fstate': return `<td>${isHistorical(i) ? pill('unk', 'Superseded') : pill(i.display.tone, i.display.label)}</td>`;
      case 'stage': { const g = STAGE[f.coordination?.review?.key]; return `<td>${isHistorical(i) ? pill('unk', 'Superseded') : g ? pill(g[1], g[0]) : '<span class="pi-muted pi-small">not recorded</span>'}</td>`; }
      case 'wimpact': return `<td class="pi-small">${workImpact(i)}</td>`;
      default: return '<td></td>';
    }
  };
  /** An empty table says what the absence means (and what it does not mean), with the way to the historical records. */
  function emptyList() {
    const hc = histCounts(), hist = histApplies && st.hist === 'active' && hc.superseded && !st.kpi && !st.type ? `<div class="pi-actions ws-empty-acts"><button type="button" class="pi-btn pi-btn-sm" data-hist="superseded">${icon('history', 14)} View historical findings (${hc.superseded})</button></div>` : '';
    if (st.kpi || st.type || st.hist !== 'active') return emptyState({ icon: 'check', title: 'No records for this filter', text: 'Nothing matches the selected card, type or history filter.' });
    if (register === 'model-quality') return `${emptyState({ icon: 'check', title: 'No active recorded findings in the current assessment scope.', text: 'Zero recorded findings does not establish that the models comply with the project requirements: it only means no current audit finding or failed approved rule is recorded. See the validation coverage of each model above.' })}${hist}`;
    if (register === 'coordination' || register === 'issue-resolution') return `${emptyState({ icon: 'check', title: 'No active coordination findings in the current assessment scope.', text: 'Only recorded findings are listed: this does not mean the federated model is clash-free. A computed geometric intersection needs an engineering review before it counts as a coordination issue.' })}${hist}`;
    return `${emptyState({ icon: 'check', title: register ? 'No records' : 'No work items', text: 'Nothing for the selected filters.' })}${hist}`;
  }
  /** Construction impact of a work item from its readiness links (a superseded record is not current evidence). */
  function workImpact(i) {
    // an activity's own row: the successor work it exposes (no delay is calculated), not a link to itself
    if (i.type === 'activity_readiness') { const succ = i.downstream.filter(x => x.kind === 'activity').map(x => x.id); return succ.length ? `<span class="pi-small">Exposes ${esc(succ.join(', '))}</span>` : '<span class="pi-muted pi-small">No successor in the window</span>'; }
    if (i.type === 'deliverable' && st.impactIx) return dimPill(impact(i.sourceId, st.impactIx, st.dl?.get(i.sourceId)?.relatedActivities ?? []));
    const block = i.activities.filter(a => a.classification === 'blocker'), risk = i.activities.filter(a => ['risk', 'unknown'].includes(a.classification));
    if (isHistorical(i)) return block.length ? `<span class="pi-small pi-text-warn" title="A superseded record is still a mandatory prerequisite in the readiness assessment: reported for review, not changed">${icon('warning', 13)} Still linked to ${esc(block.map(a => a.id).join(', '))} (review)</span>` : '<span class="pi-muted pi-small">Not current evidence</span>';
    if (block.length) return pill('bad', `Blocks ${block.map(a => a.id).join(', ')}`);
    if (risk.length) return pill('warn', `At risk: ${risk.map(a => a.id).join(', ')}`);
    if (i.activities.length) return `<span class="pi-small pi-muted">Related to ${esc(i.activities.map(a => a.id).join(', '))}</span>`;
    return '<span class="pi-muted pi-small">No confirmed impact</span>';
  }
  function list() {
    const d = st.data, items = ordered();
    const types = [...new Set(d.items.map(i => i.type))];
    const hc = histCounts();
    const views = register ? [] : [['priorities', 'My priorities', histApplies ? hc.active : d.items.length], ['others', 'Waiting for others', d.waiting.forOthers.length], ['me', 'Waiting on me', d.waiting.forMe.length]];
    // historical records are apart: a register switches between them; My Workspace only says how many are left out
    const histSwitch = histApplies && register ? segmented([['active', 'Active', hc.active], ['superseded', 'Superseded', hc.superseded], ['all', 'All', hc.all]], st.hist, 'data-hist') : '';
    const histNote = !(histApplies && !register && hc.superseded && st.view === 'priorities') ? ''
      : st.hist === 'superseded' ? `<span class="pi-small ws-hist-note">${pill('unk', 'Historical')} ${hc.superseded} superseded record${hc.superseded === 1 ? '' : 's'}, for audit: not current work · <button type="button" class="pi-link" data-histback>Back to my priorities</button></span>`
        : `<span class="pi-small pi-muted ws-hist-note">${hc.superseded} superseded record${hc.superseded === 1 ? '' : 's'} not listed (not current work) · <button type="button" class="pi-link" data-histgo>View historical records</button></span>`;
    $('[data-ws="listhead"]').innerHTML = `${views.length ? segmented(views, st.view, 'data-wsview') : `<h2>${esc(d.register?.title ?? '')} <span class="pi-muted pi-small">${items.length}</span></h2>`}${histSwitch}${histNote}
      ${st.view === 'priorities' && types.length > 1 ? `<select data-ws-type aria-label="Type"><option value="">All types</option>${types.map(t => `<option value="${t}" ${t === st.type ? 'selected' : ''}>${esc(TYPE[t]?.[1] ?? t)}</option>`).join('')}</select>` : ''}${st.kpi ? '<button type="button" class="pi-link" data-kpi-clear>clear filter</button>' : ''}
      ${modalMode ? `<span class="ws-head-acts">${st.returnTo ? `<button type="button" class="pi-btn pi-btn-sm" data-reopen="${esc(st.returnTo)}">${icon('arrow', 14)} Back to ${esc(d.items.find(x => x.id === st.returnTo)?.sourceId ?? 'the investigation')}</button>` : ''}${!register && layout.hub && HUB_TEMPLATES[layout.hub] ? `<button type="button" class="pi-btn pi-btn-sm" data-genreport>${icon('assignment', 14)} Generate report</button>` : ''}</span>` : ''}`;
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
    if (!items.length) { body.innerHTML = emptyList(); return; }
    const page = items.slice(0, st.shown), more = items.length - page.length;
    const moreBtn = more > 0 ? `<button type="button" class="ws-more" data-more>Show ${Math.min(more, PAGE * 2)} more of ${more}</button>` : '';
    const sup = i => (i.evidence.currency?.state === 'superseded' ? 'ws-superseded' : '');
    if (layout.list === 'table') {
      const cols = layout.columns;
      const th = c => (modalMode && SORTABLE[c] ? `<th aria-sort="${st.sort?.key === c ? (st.sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="ws-sort" data-sort="${c}">${COL[c]}${st.sort?.key === c ? (st.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>` : `<th${c === 'view' ? ' class="ws-th-view"' : ''}>${COL[c]}</th>`);
      body.innerHTML = `<table class="pi-table ws-table ${modalMode ? 'ws-table-full' : ''}"><thead><tr>${cols.map(th).join('')}</tr></thead><tbody>${page.map(i => `<tr class="ws-row ${i.id === st.selected ? 'active' : ''} ${sup(i)}" data-item="${esc(i.id)}" tabindex="0">${cols.map(c => cell(i, c)).join('')}</tr>`).join('')}</tbody></table>${moreBtn}`;
    } else {
      body.innerHTML = `<ul class="ws-items">${page.map(i => `<li><button type="button" class="ws-item ${i.id === st.selected ? 'active' : ''} ${sup(i)}" data-item="${esc(i.id)}">
        <span class="ws-ic ${i.display.tone}">${icon(i.display.tone === 'bad' ? 'warning' : TYPE[i.type]?.[0] ?? 'info', 18)}</span>
        <span class="ws-item-main"><b>${esc(i.title)}</b><small>${esc(i.sourceId)} · ${esc(i.role.relevance)}${i.responsible ? ` · ${esc(i.responsible.role)}` : ''}</small></span>
        <span class="ws-item-side">${pill(i.display.tone, i.display.label)}${i.due ? `<small>${esc(i.dueLabel ?? 'Due')} ${esc(shortDate(i.due))}</small>` : ''}</span></button></li>`).join('')}</ul>${moreBtn}`;
    }
  }

  // ---------------------------------------------------------------- selected item
  async function select(id, { push = false } = {}) {
    if (modalMode) return investigate(id, { push });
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
    if (i.due && !(i.type === 'deliverable' && i.deliveryState === 'authorised')) {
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
    const R = scope();
    const el = R.querySelector('[data-ws="tab"]');
    if (!el) return;
    for (const b of R.querySelectorAll('[data-wstab]')) b.setAttribute('aria-selected', String(b.dataset.wstab === st.tab));
    if (modalMode && st.tab !== 'model') dropPanel();
    if (modalMode && MODAL_TABS[st.tab]) { el.innerHTML = MODAL_TABS[st.tab](i, r, doc, model); if (st.tab === 'acceptance') void fillAcceptance(i, el); return; }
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
      dropPanel();
      el.innerHTML = modelBlock(model);
      void ensureViewer(el.querySelector('.ws-viewer'));
    }
  }

  // ---------------------------------------------------------------- model context (only confirmed element references)
  const modelLabel = model => { const n = Object.values(model?.models ?? {}).reduce((s, g) => s + g.length, 0); return `${model?.label ?? `${n} confirmed element${n === 1 ? '' : 's'}`}${model?.unmapped ? ' · model not named by the record' : ''}`; };
  /** Distinct colours for the models of one record (e.g. the two sides of a clash), with a legend. */
  const LAYER_COLOURS = ['#f59e0b', '#2563eb', '#db2777', '#059669'];
  const layersOf = model => Object.entries(model?.models ?? {}).map(([code, ids], n) => ({ key: code, label: code, color: LAYER_COLOURS[n % LAYER_COLOURS.length], byCode: { [code]: ids } }));
  function modelBlock(model) {
    if (!model) return `<div class="ws-nomodel">${icon('cube', 18)} <span>Affected elements cannot be located because confirmed IFC references are unavailable, so no model is shown and nothing is highlighted.</span></div>`;
    const i = st.detail?.item, f = i?.fields ?? {};
    const side = i && i.type === 'coordination' && modalMode ? `<aside class="ws-msum"><p class="pi-section-title">Finding</p><dl class="pi-dl pi-dl-tight">${[['Type', f.issueType], ['Disciplines', f.coordinationDisciplines], ['Location', f.location ?? f.storey], ['Geometry', f.coordination?.geometry], ['Review', f.coordination?.review?.label], ['Responsible', i.responsible?.role]].filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        <p class="pi-section-title">Construction impact</p><p class="pi-small">${workImpact(i)}</p><p class="pi-section-title">Next action</p><p class="pi-small">${esc(nextText(i))}</p>
        <p class="pi-small pi-muted">A computed geometric intersection is not an engineering defect until it is reviewed.</p></aside>` : '';
    return `<div class="ws-model ${side ? 'ws-model-side' : ''}"><div class="ws-mstage"><div class="ws-viewer inv-viewer"></div>
      <div class="ws-vlegend" data-ws="legend">${layersOf(model).map(l => `<span><i style="background:${l.color}"></i>${esc(l.label)} · ${l.byCode[l.key].length} element${l.byCode[l.key].length === 1 ? '' : 's'}</span>`).join('')}</div>
      <div class="ws-vbar"><span class="pi-small pi-muted" data-ws="mlabel">${esc(modelLabel(model))}</span>
      <span class="ws-vbtns"><button type="button" class="pi-btn pi-btn-sm" data-act="fly">${icon('zoom', 14)} Fly to</button><button type="button" class="pi-btn pi-btn-sm" data-act="fit">Fit selected</button><button type="button" class="pi-btn pi-btn-sm" data-act="isolate">${icon('filter', 14)} Isolate</button><button type="button" class="pi-btn pi-btn-sm" data-act="restore">Restore visibility</button><button type="button" class="pi-btn pi-btn-sm" data-act="reset">Reset camera</button><button type="button" class="pi-btn pi-btn-sm" data-act="inspect">Properties</button><button type="button" class="pi-btn pi-btn-sm" data-act="models">Open in Models</button></span></div></div>${side}</div>`;
  }
  const updateModelBar = model => { const l = scope().querySelector('[data-ws="mlabel"]'); if (l) l.textContent = modelLabel(model); };
  let selection = null;
  /** Release the shared viewer: this record's colour layers are cleared first, so no other screen inherits them. */
  function dropPanel() {
    const p0 = st.panel;
    if (!p0) return;
    st.panel = null;
    const cut = st.cut; st.cut = false;
    void p0.ready?.then(v => { v?.setLayers?.(null); if (cut) v?.setSection?.(false); }).catch(() => {});
    p0.destroy?.();
  }
  async function ensureViewer(hostEl) {
    if (!hostEl) return;
    if (!st.panel || st.panelHost !== hostEl) {
      dropPanel();
      st.panelHost = hostEl;
      st.panel = mountViewerPanel(hostEl, { levels: false, legend: false, footnote: false, compactTools: true, onSelect: sel => { selection = sel; }, onInspect: sel => inspect(sel) });
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); // the viewer takes the size of its new place (the modal)
    }
    await highlight();
  }
  async function highlight() {
    const m = st.detail?.model;
    const v = await st.panel?.ready;
    if (!v || !st.detail || st.disposed) return;
    v.viewer?.resize?.(); // the canvas takes its place's size (the modal is wider than the old side panel)
    if (!m?.models || !Object.keys(m.models).length) { st.panel.setHighlight(null, { required: true, requiredText: 'No confirmed element references: nothing is highlighted.' }); return; }
    st.panel.isolate('all');
    const n = Object.values(m.models).reduce((s, g) => s + g.length, 0);
    st.panel.setHighlight(m.models, { label: `<b>${esc(st.detail.item.sourceId)}</b> · ${n} confirmed element${n === 1 ? '' : 's'}` });
    const shown = v.highlightCount?.() ?? n;
    if (shown < n) st.panel.setHighlight(m.models, { label: `<b>${esc(st.detail.item.sourceId)}</b> · ${shown} of ${n} confirmed elements have geometry in the loaded models` });
    // each model of the record in its own colour (exact GlobalIds only; nothing else is marked)
    const layers = layersOf(m);
    if (layers.length > 1 || st.detail.item.type === 'coordination') v.setLayers?.(layers, { isolate: false, dim: true }); else v.setLayers?.(null);
    // the camera frames the affected elements, not the building
    const box = n <= 200 ? await v.boxOf?.(m.models) : null;
    if (st.disposed || !st.detail) return;
    // a clash is a few elements inside the building: cut just above them so the floors above do not hide them (as Models does)
    if (box && st.detail.item.type === 'coordination') { v.setSection(true, box.max[2] + 0.4); st.cut = true; }
    if (box) await v.flyToBox(box);
    else { const [code, ids] = Object.entries(m.models)[0] ?? []; if (n <= 20 && ids?.[0]) { await v.select(code, ids[0]); v.zoomToSelected(); } }
  }
  function inspect(sel) {
    const s = sel ?? selection;
    if (!s) { frontDrawer.open({ title: 'Properties', body: '<p class="pi-small">Click an element in the model first (Fly to selects the first affected element).</p>' }); return; }
    const e = s.element ?? {};
    frontDrawer.open({ title: e.name ?? s.globalId, subtitle: `${e.ifcClass ?? ''} · ${s.code ?? ''}`, body: `<dl class="pi-dl"><dt>IFC GlobalId</dt><dd class="pi-mono">${esc(s.globalId)}</dd>${s.storey ? `<dt>Storey</dt><dd>${esc(s.storey.name)}</dd>` : ''}</dl>
      ${Object.entries(e.properties ?? {}).map(([name, props], n) => `<details ${n === 0 ? 'open' : ''}><summary><b>${esc(name)}</b></summary><dl class="pi-dl pi-dl-tight">${Object.entries(props).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : v)}</dd>`).join('')}</dl></details>`).join('') || '<p class="pi-muted pi-small">No property sets loaded for this element.</p>'}` });
  }


  // ---------------------------------------------------------------- the investigation modal (My Workspace)
  const scope = () => (modalMode && st.modal?.isOpen ? st.modal.root : host);
  /** A drawer in front of the modal: the modal steps aside while it is open and comes back unchanged. */
  const frontDrawer = { ...drawer, open: o => { st.modal?.hide(); return drawer.open({ ...o, onClosed: () => { o.onClosed?.(); st.modal?.show(); } }); }, close: () => drawer.close() };
  /** Leaving for another screen: the workspace state is kept and a "Return to My Workspace" chip brings it back. */
  function remember(label) {
    const p = new URLSearchParams(location.search);
    // back to exactly where the user was: the screen (a hub and its tab, or My Workspace) and its record selection
    const here = p.get('section') ?? returnSection;
    const query = Object.fromEntries([...p].filter(([k]) => !['demo', 'project', 'role', 'section'].includes(k)));
    rememberWorkspace({ project: app.project?.id, role, section: here, query, kpi: st.kpi, type: st.type, shown: st.shown, sort: st.sort, view: st.view, selected: st.stack[0] ?? st.selected, origin: st.stack[0] ?? st.detail?.item?.id ?? null, scroll: window.scrollY, label });
  }
  function go(section, query = {}) {
    if (modalMode) { const label = st.detail?.item?.sourceId ?? null; remember(label); st.modal?.close(); showReturnChip(app, label, returnSection); }
    app.go(section, query);
  }
  const ROLE_TABS = {
    activity_readiness: [['overview', 'Overview'], ['blockers', 'Blockers'], ['dependencies', 'Dependencies'], ['evidence', 'Evidence']],
    model_finding: role === 'bim-modeller' ? [['overview', 'Overview'], ['details', 'Properties'], ['model', 'Model'], ['evidence', 'Evidence']] : [['overview', 'Overview'], ['details', 'Validation'], ['affected', 'Affected elements'], ['evidence', 'Evidence']],
    coordination: [['overview', 'Overview'], ['affected', 'Affected elements'], ['model', 'Model'], ['evidence', 'Evidence']],
    modelling_task: [['overview', 'Overview'], ['details', 'Properties'], ['model', 'Model'], ['evidence', 'Evidence']],
    document_review: [['overview', 'Overview'], ['details', 'Review'], ['versions', 'Versions'], ['evidence', 'Evidence']],
    deliverable: role === 'document-controller' ? [['overview', 'Overview'], ['details', 'Review'], ['versions', 'Versions'], ['evidence', 'Evidence']] : [['overview', 'Overview'], ...(role === 'bim-manager' ? [['acceptance', 'Acceptance evidence']] : []), ['versions', 'Review & versions'], ['dependencies', 'Dependencies'], ['affacts', 'Affected activities'], ['evidence', 'Evidence']],
    information_input: role === 'design-engineer' ? [['overview', 'Overview'], ['details', 'Technical data'], ['dependencies', 'Dependencies'], ['evidence', 'Evidence']] : [['overview', 'Overview'], ['responsibilities', 'Responsibilities'], ['dependencies', 'Dependencies'], ['evidence', 'Evidence']],
    information_gap: [['overview', 'Overview'], ['details', 'Technical data'], ['dependencies', 'Dependencies'], ['evidence', 'Evidence']],
  };
  const DEFAULT_TABS = [['overview', 'Overview'], ['details', 'Details'], ['dependencies', 'Dependencies'], ['evidence', 'Evidence']];
  /** Only tabs with content (no placeholder tabs). */
  function tabsFor(i, model, doc) {
    const f = i.fields ?? {};
    // a superseded record: its history and evidence, the elements it named, its remaining readiness links (no work tabs)
    if (isHistorical(i)) return [['history', 'Historical record'], ...(model ? [['model', 'Model']] : []), ...(i.activities.length ? [['affected', 'Readiness links']] : []), ['evidence', 'Original evidence']];
    const has = { blockers: (f.outstanding ?? []).length > 0, dependencies: i.upstream.length + i.downstream.length > 0, model: Boolean(model), affected: Boolean(model) || i.activities.length > 0,
      versions: Boolean(doc || f.revision || f.requiredRevision || f.submittedOn || (i.type === 'deliverable' && st.dl?.get(i.sourceId))), responsibilities: Boolean(i.responsible || i.receivers.length),
      affacts: impact(i.sourceId, st.impactIx, st.dl?.get(i.sourceId)?.relatedActivities ?? []).key !== 'none' || i.activities.length > 0,
      acceptance: i.type === 'deliverable' && /model/i.test(st.dl?.get(i.sourceId)?.type ?? '') };
    return (ROLE_TABS[i.type] ?? DEFAULT_TABS).filter(([k]) => has[k] ?? true).map(([k, l]) => [k, k === 'blockers' ? `${l} (${(f.outstanding ?? []).length})` : k === 'dependencies' ? `${l} (${i.upstream.length + i.downstream.length})` : l]);
  }
  const prereqTone = p => (p.classification === 'blocker' ? 'bad' : p.classification === 'risk' ? 'warn' : 'unk');
  const prereqLabel = p => (p.classification === 'blocker' ? (p.review?.key === 'unreviewed' ? 'Blocking · review outstanding' : 'Blocking') : p.classification === 'risk' ? 'Risk' : p.classification === 'unknown' ? 'Missing evidence' : p.classification);
  const itemFor = sourceId => st.data.items.find(x => x.sourceId === sourceId) ?? null;
  const SUPERSEDED_KIND = { incorrect: 'Incorrect original finding: the actual check passes (not a correction)', unverifiable: 'Not verifiable as recorded: no longer applicable, NOT resolved', replaced: 'Replaced by a finding from an actual check or computation', unknown: 'Supersession reason unknown' };
  /** The finding that replaced a superseded one, when the project records it as its own work item (never guessed). */
  const replacementOf = i => { const src = i.evidence.currency?.source ?? ''; return st.data.items.find(x => x.id !== i.id && !isHistorical(x) && x.sourceId && src.includes(x.sourceId)) ?? null; };
  /**
   * Model acceptance evidence (BIM Manager): what is recorded about the required submission, the actual submission, the
   * model in ACC, the validation of that model against approved rules, its active coordination findings and the formal
   * acceptance. Nothing is inferred: an ACC upload is not acceptance, and no finding is assumed to block acceptance.
   */
  async function fillAcceptance(i, el) {
    const d = st.dl?.get(i.sourceId);
    if (!d) return;
    const seq = st.seq;
    const [models, res, coord] = await Promise.all([st.accModels ??= piRequest('/models').catch(() => ({ models: [] })), st.accResults ??= piRequest('/intel/requirements/results').catch(() => null),
      st.coord ? Promise.resolve(st.coord) : (st.accCoord ??= piRequest(`/intel/workspace${(ctx?.query() ?? '') || '?'}${ctx?.query() ? '&' : ''}role=${encodeURIComponent(role)}&register=coordination`).catch(() => null))]);
    if (st.disposed || seq !== st.seq || st.tab !== 'acceptance' || !el.isConnected) return;
    const disc = String(d.discipline ?? '').toLowerCase();
    const m = (models.models ?? []).find(x => String(x.discipline ?? '').toLowerCase() === disc) ?? null;
    const latest = m?.item?.latestVersion;
    const runs = m ? (res?.results ?? []).filter(x => (x.run?.perModel ?? []).some(p => p.code === m.code && p.applicable)) : [];
    const coordAct = (coord?.items ?? []).filter(x => x.type === 'coordination' && !isHistorical(x) && String(x.fields?.coordinationDisciplines ?? '').toLowerCase().split(/\s*\/\s*/).some(y => y.startsWith(disc)));
    const coordHist = (coord?.items ?? []).filter(x => x.type === 'coordination' && isHistorical(x) && String(x.fields?.coordinationDisciplines ?? '').toLowerCase().includes(disc)).length;
    const sub = d.currentReview?.submittedOn ?? (d.reviews ?? []).find(x => x.submittedOn)?.submittedOn ?? null;
    const imp = impact(i.sourceId, st.impactIx, d.relatedActivities ?? []);
    const row = (k, v) => `<dt>${esc(k)}</dt><dd>${v}</dd>`;
    el.querySelector('[data-acc]').innerHTML = `<div class="im-hist-grid"><section><p class="pi-section-title">Submission</p><dl class="pi-dl pi-dl-tight">
        ${row('Required submission', `${esc(d.title)}${d.dueDate ? ` · due ${esc(shortDate(d.dueDate))}` : ''}${d.requiredRevision ? ` · revision ${esc(d.requiredRevision)}` : ''}`)}
        ${row('Actual submission', sub ? `${esc(shortDate(sub))}${d.currentReview?.revision ? ` · revision ${esc(d.currentReview.revision)}` : ''}` : d.state === 'expected' ? '<span class="pi-text-warn">Not submitted</span>' : `<span class="pi-text-warn">Delivery status "${esc(d.label)}", but no submission date or revision is recorded</span>`)}
        ${row('Current model in ACC', m ? `${esc(m.code)} V${esc(latest?.versionNumber ?? m.conversion?.versionNumber ?? '?')}${latest?.createTime ? ` · uploaded ${esc(shortDate(String(latest.createTime).slice(0, 10)))}` : ''}${m.item?.cdeState ? ` · ${esc(m.item.cdeState)}` : ''}<br><span class="pi-small pi-muted">A file in ACC is not an acceptance; its authorised revision is ${esc(String(m.item?.authorisedRevision?.status ?? 'unknown').toLowerCase())}.</span>` : '<span class="pi-muted">no model of this discipline in the project</span>')}
        ${row('Formal acceptance', `${dimPill(lifecycle(d))}${d.acceptance && d.acceptance !== d.label ? ` <span class="pi-small pi-muted">register: ${esc(d.acceptance)}</span>` : ''}`)}</dl></section>
      <section><p class="pi-section-title">Quality and coordination evidence</p><dl class="pi-dl pi-dl-tight">
        ${row('Validation (approved rules)', runs.length ? runs.map(x => `${esc(x.rule.id)} ${pill(x.run.status === 'pass' ? 'ok' : x.run.status === 'fail' ? 'bad' : 'warn', x.run.status)}${x.stale?.length ? ` ${pill('warn', 'stale')}` : ''}`).join(' ') : `<span class="pi-muted">No approved rule has checked ${esc(m?.code ?? 'this model')}: its quality against the project requirements is not established.</span>`)}
        ${row('Coordination review', coordAct.length ? coordAct.map(x => `<button type="button" class="pi-link" data-goto="coordination-findings">${esc(x.sourceId)}</button> <span class="pi-small">${esc(x.fields?.coordination?.review?.label ?? '')}</span>`).join('<br>') : `<span class="pi-muted">No active coordination finding is recorded for ${esc(d.discipline)}${coordHist ? ` (${coordHist} superseded, historical)` : ''}. This does not establish that the model is clash-free.</span>`)}
        ${row('Construction activities', imp.links.length ? imp.links.map(l => `<b>${esc(l.activityId)}</b> ${esc(l.classification === 'blocker' ? 'blocked by it' : l.classification === 'risk' ? 'at risk' : l.classification)}${l.gate ? ` · ${esc(l.gate)}` : ''}`).join('<br>') : `<span class="pi-muted">${esc(imp.label)}</span>`)}</dl></section></div>
      <p class="pi-section-title">Outstanding acceptance prerequisites</p>
      <p class="pi-alert pi-tone-info pi-small">${icon('info', 14)} Acceptance requirements have not been fully established from available project evidence. No quality or coordination finding is assumed to be an acceptance blocker, and nothing here accepts the model.</p>
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-goto="model-quality">${icon('check', 14)} View model quality</button><button type="button" class="pi-btn pi-btn-sm" data-goto="coordination-findings">${icon('hub', 14)} View coordination findings</button>${st.detail?.draftable ? `<button type="button" class="pi-btn pi-btn-sm" data-act="draft:correction">${icon('mail', 14)} Draft correction request</button>` : ''}</div>`;
  }
  const MODAL_TABS = {
    acceptance() { return `<div data-acc>${loadingState('Reading the model, validation and coordination records…')}</div>`; },
    history(i) {
      const f = i.fields ?? {}, cur = i.evidence.currency ?? {}, rep = replacementOf(i);
      if (st.recon === undefined) { st.recon = null; void piRequest('/intel/reconciliation/evidence').then(r => { st.recon = r?.available ? r : null; if (st.tab === 'history' && st.modal?.isOpen) tabBody(); }).catch(() => {}); }
      const block = i.activities.filter(a => a.classification === 'blocker');
      const original = [['Finding', f.findingDetail ?? f.issueType ?? i.title], ['Disciplines', f.coordinationDisciplines], ['Model', f.model], ['Location', f.location ?? f.storey], ['Requirement', f.requirementId], ['Check', f.checkTool], ['Revision', f.revision],
        ['Recorded geometry', f.coordination?.geometry], ['Recorded review', f.coordination?.review?.label], ['Recorded status', i.status], ['Responsible (recorded)', i.responsible?.role]].filter(([, v]) => v);
      return `<div class="im-hist-banner">${pill('unk', 'Historical record')}<span>${esc(cur.label ?? 'Superseded')}: kept for audit. It is not current evidence, not an active task and not counted in active findings. No correction or escalation is offered.</span></div>
        <div class="im-hist-grid"><section><p class="pi-section-title">Original finding</p><dl class="pi-dl pi-dl-tight">${original.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>
        <section><p class="pi-section-title">Current status</p><dl class="pi-dl pi-dl-tight"><dt>Status</dt><dd>${esc(cur.label ?? 'Superseded')}</dd>
          <dt>Reason for supersession</dt><dd>${cur.note ? esc(cur.note) : '<span class="pi-muted">The reason is not documented in the available records.</span>'}</dd>
          <dt>Latest available evidence</dt><dd>${cur.source ? esc(cur.source) : '<span class="pi-muted">none recorded</span>'}</dd>
          <dt>Kind</dt><dd>${esc(SUPERSEDED_KIND[cur.kind] ?? SUPERSEDED_KIND.unknown)}</dd>
          <dt>Replacement finding</dt><dd>${rep ? `<button type="button" class="pi-link" data-rel="${esc(rep.id)}">${esc(rep.sourceId)} ${esc(rep.title)}</button>`
            : cur.replacementId && st.recon && !st.recon.sameProject ? `<b>${esc(cur.replacementId)}</b> in ${esc(st.recon.source.name)} (the reconciled dataset, same model versions) · <a class="pi-link" href="?demo=project-intelligence&project=${esc(st.recon.source.projectId)}&role=${esc(role)}&section=${i.type === 'coordination' ? 'coordination&sub=findings' : 'bim-quality&sub=findings'}&item=${esc(`WI-${i.sourceKind}-${cur.replacementId}`)}">open it</a>`
              : '<span class="pi-muted">No replacement finding is recorded.</span>'}</dd></dl>
          ${cur.caveat ? `<p class="pi-small pi-muted">${esc(cur.caveat)}</p>` : ''}</section></div>
        <p class="pi-section-title">Current project impact</p>
        ${block.length ? `<div class="pi-alert pi-tone-warn pi-small">${icon('warning', 15)} <b>Inconsistency reported for review:</b> this superseded record is still a ${esc(block.map(a => `${a.gate ?? 'mandatory'} prerequisite of ${a.id}`).join(', '))} in the readiness assessment, so it still contributes to the blocked status of ${esc(block.map(a => a.id).join(', '))}. The readiness relationship was not changed here: an authorised user should decide whether the prerequisite is removed or re-based on the current evidence.</div>`
          : i.activities.length ? `<p class="pi-small">Linked in the readiness assessment to ${esc(i.activities.map(a => `${a.id} (${a.classification})`).join(', '))}; not a current blocker.</p>` : '<p class="pi-small pi-muted">No current project impact is established for this record.</p>'}`;
    },
    overview(i) {
      const f = i.fields ?? {}, qa = answers(i).filter(([k]) => k !== 'Blocking' && !(i.type === 'deliverable' && ['Submission due', 'Site need', 'Responsible'].includes(k)));
      const d = i.type === 'deliverable' ? st.dl?.get(i.sourceId) : null;
      if (d) {
        const imp = impact(i.sourceId, st.impactIx, d.relatedActivities ?? []), top = imp.links.find(l => l.classification === 'blocker') ?? imp.links[0];
        const facts = [['Submission due', d.dueDate ? shortDate(d.dueDate) : 'not recorded'], ['Site need', d.siteNeedDate ? shortDate(d.siteNeedDate) : 'not recorded'], ['Revision', d.currentReview?.revision ?? d.requiredRevision ?? 'none submitted'], ['Responsible', i.responsible?.role ?? d.owner ?? 'not established'], ...(d.currentReview?.reviewer ? [['Reviewer', d.currentReview.reviewer]] : [])];
        return `<div class="im-facts">${facts.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
          ${top ? `<div class="im-impact"><span>${dimPill(imp)}</span><span><b>${esc(top.activityId)}</b> ${esc(top.name ?? '')} · starts ${esc(shortDate(top.plannedStart))} · ${esc(String(top.status ?? '').replace(/_/g, ' ').toLowerCase())}${top.gate ? ` · ${esc(top.gate)} gate` : ''}</span>${imp.links.length > 1 || (d.relatedActivities ?? []).length > 1 ? '<button type="button" class="pi-link" data-wstab="affacts">All affected activities</button>' : ''}</div>` : `<p class="pi-small pi-muted">${esc(imp.label)}.</p>`}
          <dl class="ws-qa im-qa">${qa.map(([k, a]) => `<dt>${k}</dt><dd>${a}</dd>`).join('')}</dl><div class="im-next">${icon('sync', 15)}<span><b>Next action</b> ${esc(nextText(i))}</span></div>`;
      }
      const noRefs = ['coordination', 'model_finding'].includes(i.type) && !st.detail?.model ? `<div class="ws-nomodel">${icon('cube', 18)} <span>Affected elements cannot be located because confirmed IFC references are unavailable. The recorded description, evidence and review information are below.${app.canConfigure && !app.preview ? ' <button type="button" class="pi-link" data-act="review-mapping">Review mapping</button>' : ''}</span></div>` : '';
      const outstanding = f.outstanding ?? [];
      const summary = i.type === 'activity_readiness' && outstanding.length ? `<div class="im-summary"><span>${outstandingCounts(f)}</span><button type="button" class="pi-link" data-wstab="blockers">See all ${outstanding.length} prerequisite${outstanding.length === 1 ? '' : 's'} ${icon('arrow', 13)}</button></div>
        <ul class="im-top">${outstanding.filter(p => p.classification === 'blocker').slice(0, 3).map(p => `<li><b>${esc(p.refId)}</b> ${esc(trim(p.title, 80))}</li>`).join('')}${outstanding.filter(p => p.classification === 'blocker').length > 3 ? `<li class="pi-muted">+${outstanding.filter(p => p.classification === 'blocker').length - 3} more blocking</li>` : ''}</ul>` : '';
      return `${summary}<dl class="ws-qa im-qa">${qa.map(([k, a]) => `<dt>${k}</dt><dd>${a}</dd>`).join('')}</dl><div class="im-next">${icon('sync', 15)}<span><b>Next action</b> ${esc(nextText(i))}</span></div>${noRefs}`;
    },
    blockers(i) {
      const rows = (i.fields?.outstanding ?? []);
      return `<p class="pi-small pi-muted im-note">Blocking prerequisites stop the activity; risks and missing evidence do not. A coordination gate with an outstanding review is not a confirmed clash. Select a row for its detail.</p>
        <table class="pi-table im-table"><thead><tr><th>Prerequisite</th><th>Type</th><th>Status</th><th>Required</th><th>Responsible</th><th>Recovery commitment</th></tr></thead><tbody>${rows.map(p => `
        <tr class="im-row" data-prereq="${esc(p.refId)}" tabindex="0"><td><b>${esc(p.refId)}</b> ${esc(trim(p.title, 70))}</td><td class="pi-small">${esc(p.kindLabel ?? p.kind ?? '')}${p.gate ? ` · ${esc(p.gate)}` : ''}</td><td>${pill(prereqTone(p), prereqLabel(p))}</td>
          <td class="pi-small">${esc(shortDate(p.requiredBy))}</td><td class="pi-small">${esc(p.owner ?? '') || '<span class="pi-muted">not established</span>'}</td><td class="pi-small">${p.recoveryDate ? `${esc(p.recoverySource ?? 'recovery')} ${esc(shortDate(p.recoveryDate))}` : '<span class="pi-muted">none committed</span>'}</td></tr>
        <tr class="im-sub" data-prereq-detail="${esc(p.refId)}" hidden><td colspan="6"><dl class="pi-dl pi-dl-tight">${[['Release condition', p.condition], ['Why', p.why], ['Source', p.source ? `${p.source.fileName ?? ''}${p.source.row ? ` row ${p.source.row}` : ''}` : null], ['Evidence', p.currency === 'superseded' ? 'superseded record' : null]].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
          ${itemFor(p.refId) ? `<button type="button" class="pi-btn pi-btn-sm" data-rel="${esc(itemFor(p.refId).id)}">${icon('arrow', 14)} Investigate ${esc(p.refId)}</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
    },
    affacts(i) {
      const d = st.dl?.get(i.sourceId);
      const imp = impact(i.sourceId, st.impactIx, d?.relatedActivities ?? []);
      const linked = new Set(imp.links.map(l => l.activityId));
      const rows = [...imp.links, ...(d?.relatedActivities ?? []).filter(id => !linked.has(id)).map(id => ({ activityId: id, related: true }))];
      return `<table class="pi-table im-table"><thead><tr><th>Activity</th><th>Planned start</th><th>Readiness</th><th>Relationship</th><th>Mandatory</th><th></th></tr></thead><tbody>${rows.map(l => `<tr><td><b>${esc(l.activityId)}</b> ${esc(l.name ?? '')}</td><td>${esc(l.plannedStart ? shortDate(l.plannedStart) : '—')}</td>
        <td>${l.status ? pill(({ BLOCKED: 'bad', AT_RISK: 'warn', PASSES: 'ok' })[l.status] ?? 'unk', String(l.status).replace(/_/g, ' ').toLowerCase()) : '<span class="pi-muted pi-small">outside the look-ahead</span>'}</td>
        <td class="pi-small">${l.related ? 'documented related activity (no readiness link)' : `${esc(l.classification === 'blocker' ? 'blocks' : l.classification === 'risk' ? 'puts at risk' : l.classification === 'unknown' ? 'insufficient evidence' : 'satisfied prerequisite')}`}</td><td class="pi-small">${l.gate ? esc(l.gate) : '—'}</td>
        <td>${itemFor(l.activityId) ? `<button type="button" class="pi-link" data-rel="${esc(itemFor(l.activityId).id)}">Investigate</button>` : `<button type="button" class="pi-link" data-goact="${esc(l.activityId)}">Open</button>`}</td></tr>`).join('')}</tbody></table>
        <p class="pi-small pi-muted">Readiness links come from the readiness engine for this assessment. No construction delay is calculated.</p>`;
    },
    responsibilities(i) {
      const resp = i.responsible, person = resp?.contact?.people?.[0];
      const rows = [['Responsible / provider', resp ? `${esc(resp.role)}${person ? ` · ${esc(person.name)}${person.simulated ? ' <span class="pi-muted">(simulated)</span>' : ''}` : ''}` : '<span class="pi-text-warn">not established by the project\'s documents</span>'],
        ['Basis', esc(resp?.basis ?? '')], ['Receivers', esc([...new Set(i.receivers.map(r => r.role))].join(', '))], ['Validation', i.unconfirmedLinks ? '<span class="pi-text-warn">documented, awaiting confirmation</span>' : i.receivers.length ? esc(i.receivers[0].status ?? 'documented') : '']].filter(([, v]) => v);
      const acts = activitiesOf(i);
      return `<dl class="ws-qa im-qa">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${acts.length ? `<p class="pi-section-title">Activities (${acts.length})</p><ul class="im-list">${acts.map(a => `<li><b>${esc(a.id)}</b> ${esc(a.name ?? '')} ${itemFor(a.id) ? `<button type="button" class="pi-link" data-rel="${esc(itemFor(a.id).id)}">Investigate</button>` : ''}</li>`).join('')}</ul>` : ''}`;
    },
    affected(i, r, doc, model) {
      const groups = Object.entries(model?.models ?? {});
      const acts = activitiesOf(i);
      return `${groups.length ? `<p class="pi-section-title">Model elements (confirmed references only)</p><table class="pi-table im-table"><thead><tr><th>Model</th><th>Elements</th><th>IFC GlobalIds</th></tr></thead><tbody>${groups.map(([code, ids]) => `<tr><td>${esc(code)}</td><td>${ids.length}</td><td class="pi-mono pi-small">${esc(ids.slice(0, 6).join(', '))}${ids.length > 6 ? ` +${ids.length - 6}` : ''}</td></tr>`).join('')}</tbody></table>
        <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-wstab="model">${icon('cube', 14)} Show in the model</button></div>` : '<p class="pi-small pi-muted">No confirmed model elements are referenced by this record.</p>'}
        ${acts.length ? `<p class="pi-section-title">Affected activities (${acts.length})</p><ul class="im-list">${acts.map(a => `<li><b>${esc(a.id)}</b> ${esc(a.name ?? '')}${a.gate ? ` <span class="pi-muted pi-small">· ${esc(a.gate)}</span>` : ''} ${itemFor(a.id) ? `<button type="button" class="pi-link" data-rel="${esc(itemFor(a.id).id)}">Investigate</button>` : ''}</li>`).join('')}</ul>` : ''}`;
    },
    versions(i, r, doc) {
      const f = i.fields ?? {};
      const d = i.type === 'deliverable' ? st.dl?.get(i.sourceId) : null;
      if (d) {
        const life = lifecycle(d);
        const rows = [['Delivery status', life.label], ['Planned submission', d.dueDate], ['Actual submission', d.currentReview?.submittedOn ?? (d.reviews ?? []).find(x => x.submittedOn)?.submittedOn ?? null], ['Promised / forecast', d.promisedDate], ['Current revision', d.currentReview?.revision ?? null], ['Required revision', d.requiredRevision],
          ['Review status', d.currentReview?.status ?? null], ['Promised decision', d.currentReview?.promisedDecisionDate ?? null], ['Acceptance', d.acceptance], ['Site need', d.siteNeedDate]].filter(([, v]) => v);
        const revs = (d.reviews ?? []);
        return `<dl class="pi-dl ws-facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(/^\d{4}-\d{2}-\d{2}$/.test(v) ? shortDate(v) : v)}</dd>`).join('')}</dl>
          ${revs.length ? `<p class="pi-section-title">Review records (${revs.length})</p><table class="pi-table im-table"><thead><tr><th>Review</th><th>Revision</th><th>Status</th><th>Submitted</th><th>Decided</th><th>Reviewer</th></tr></thead><tbody>${revs.map(x => `<tr><td>${esc(x.id)}</td><td>${esc(x.revision ?? '')}${x.supersedes ? ` <span class="pi-muted pi-small">supersedes ${esc(x.supersedes)}</span>` : ''}</td><td>${esc(x.status ?? '')}</td><td>${esc(x.submittedOn ? shortDate(x.submittedOn) : '—')}</td><td>${esc(x.decidedOn ? shortDate(x.decidedOn) : '—')}</td><td class="pi-small">${esc(x.reviewer ?? '')}</td></tr>`).join('')}</tbody></table>` : '<p class="pi-small pi-muted">No submission or review is recorded for this deliverable.</p>'}
          ${doc ? `<div class="ws-doc">${icon('folder', 20)}<span><b>${esc(doc.name)}</b><br><span class="pi-small pi-muted">ACC version V${esc(doc.versionNumber ?? '?')} (actual ACC metadata)${doc.cdeState ? ` · ${esc(doc.cdeState)}` : ''}</span></span></div>` : `<p class="pi-small pi-muted">No ACC file is mapped to this deliverable${d.fileMapping ? '' : ''}. A file in ACC would not by itself mean acceptance.</p>`}
          <p class="pi-small pi-muted">${/SIMULATED|SYNTHETIC/.test(d.provenance ?? '') ? 'Submission, review and acceptance dates here come from simulated workflow records (demonstration), not from ACC.' : `Source: ${esc(d.provenance ?? 'register')}`}</p>`;
      }
      const rows = [['Document', f.documentNumber], ['Revision', f.revision ?? f.requiredRevision], ['Intended use', f.intendedUse], ['Submitted', f.submittedOn], ['Decided', f.decidedOn], ['Acknowledgement', f.acknowledgement]].filter(([, v]) => v);
      return `${doc ? `<div class="ws-doc">${icon('folder', 20)}<span><b>${esc(doc.name)}</b><br><span class="pi-small pi-muted">ACC version V${esc(doc.versionNumber ?? '?')}${doc.cdeState ? ` · ${esc(doc.cdeState)}` : ''}</span></span>${doc.webViewUrl ? `<a class="pi-btn pi-btn-sm" href="${esc(doc.webViewUrl)}" target="_blank" rel="noopener">${icon('open', 14)} ACC</a>` : ''}</div>` : ''}
        ${rows.length ? `<dl class="pi-dl ws-facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}`;
    },
  };
  /** Opens (or replaces) the investigation of work item `id`; `push` keeps the current one for Back. */
  async function investigate(id, { push = false, keepStack = false } = {}) {
    if (!headless && !st.data.items.some(x => x.id === id) && !st.data.waiting.forOthers.concat(st.data.waiting.forMe).some(w => w.item === id)) return;
    if (push && st.detail?.item && st.detail.item.id !== id) st.stack.push(st.detail.item.id); else if (!push && !keepStack) st.stack = [];
    st.selected = id; setUrl();
    for (const b of host.querySelectorAll('[data-item]')) b.classList.toggle('active', b.dataset.item === id);
    if (!st.modal) {
      st.modal = createInvestigationModal({ label: 'Investigation', onClose: modalClosed, onClick: modalClick });
      st.modal.root.addEventListener('keydown', e => { const r = e.target.closest('tr[data-prereq]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); } });
    }
    const seq = ++st.seq;
    const opening = !st.modal.isOpen;
    st.modal.render({ head: `<div class="im-title"><b>${esc(st.data.items.find(x => x.id === id)?.title ?? 'Loading…')}</b></div><button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`, tabs: '', foot: '' });
    st.modal.body(loadingState());
    if (opening) st.modal.open();
    let detail;
    if (/^WI-deliverable-/.test(id)) await ensureDelivery();
    try { detail = await piRequest(`/intel/workspace/items/${encodeURIComponent(id)}${q()}`); } catch (error) { if (seq === st.seq) st.modal.body(errorState(error)); return; }
    if (st.disposed || seq !== st.seq || !st.modal.isOpen) return; // a newer record was chosen: never show stale content
    // model context only with at least one confirmed element reference (an empty or unavailable mapping is no model)
    if (detail.model && (detail.model.available === false || !Object.values(detail.model.models ?? {}).some(g => g?.length))) detail.model = null;
    st.detail = detail;
    const { item: i, document: doc, model } = detail;
    const tabs = tabsFor(i, model, doc);
    st.tab = i.type === 'coordination' && model && role === 'bim-manager' && !isHistorical(i) ? 'model' : tabs[0]?.[0] ?? 'overview';
    renderModal(tabs);
  }
  function renderModal(tabs = tabsFor(st.detail.item, st.detail.model, st.detail.document)) {
    const { item: i, document: doc, model } = st.detail;
    const list = ordered(), at = list.findIndex(x => x.id === i.id);
    const prev = at > 0 ? list[at - 1] : null, next = at >= 0 && at < list.length - 1 ? list[at + 1] : null;
    const back = st.stack.length ? st.data.items.find(x => x.id === st.stack.at(-1)) : null;
    const primary = primaryAction(i, model);
    st.modal.render({
      head: `<span class="ws-ic ${i.display.tone}">${icon(i.display.tone === 'bad' ? 'warning' : TYPE[i.type]?.[0] ?? 'info', 20)}</span>
        <div class="im-title"><b>${esc(i.title)}</b><span class="pi-small pi-muted">${esc(i.sourceId)} · ${esc(TYPE[i.type]?.[1] ?? i.type)}${i.evidence.currency && i.evidence.currency.state !== 'current' ? ` · ${esc(i.evidence.currency.label)}` : ''}</span></div>
        ${i.type === 'deliverable' && st.dl?.get(i.sourceId) ? `<span class="im-dims">${dimPill(lifecycle(st.dl.get(i.sourceId)))}${dimPill(health(st.dl.get(i.sourceId), st.dlAsOf))}${dimPill(impact(i.sourceId, st.impactIx, st.dl.get(i.sourceId).relatedActivities ?? []))}</span>` : pill(i.display.tone, i.display.label)}<button type="button" class="pi-btn pi-btn-sm pi-btn-text" data-mexpand title="Open the full investigation screen">${icon('expand', 15)} Full investigation</button><button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`,
      tabs: tabs.map(([k, l]) => `<button type="button" role="tab" data-wstab="${k}" aria-selected="${st.tab === k}">${esc(l)}</button>`).join(''),
      foot: `${back ? `<button type="button" class="pi-btn pi-btn-sm" data-mback>${icon('arrow', 14)} Back to ${esc(back.sourceId)}</button>` : ''}
        <span class="im-nav">${at >= 0 ? `<button type="button" class="pi-icon-btn" data-mgo="${esc(prev?.id ?? '')}" ${prev ? '' : 'disabled'} aria-label="Previous record">‹</button><span class="pi-small pi-muted">${at + 1} of ${list.length}</span><button type="button" class="pi-icon-btn" data-mgo="${esc(next?.id ?? '')}" ${next ? '' : 'disabled'} aria-label="Next record">›</button>` : ''}</span>
        <span class="im-acts"><button type="button" class="pi-btn pi-btn-sm" data-mmore aria-haspopup="menu">More ${icon('more', 14)}</button>${primary ? `<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-act="${primary.n}">${icon(primary.icon, 15)} ${esc(primary.label)}</button>` : ''}</span>`,
    });
    st.modal.body('<div class="ws-tab im-tab" data-ws="tab"></div>');
    tabBody();
    void doc;
  }
  /** One primary action (the role's primary, else the first draft); the rest go in the More menu. */
  function primaryAction(i, model) {
    if (isHistorical(i)) return st.tab === 'evidence' ? null : { n: 'hist:evidence', label: 'View evidence', icon: 'folder' }; // never a correction or escalation
    const d = i.type === 'deliverable' ? st.dl?.get(i.sourceId) : null;
    if (d && st.detail.draftable) {
      const ctxDraft = { expected: ['submission', 'Draft submission request'], submitted: ['review_reminder', 'Draft review reminder'], under_review: ['review_reminder', 'Draft review reminder'], returned: ['resubmission', 'Draft correction request'] }[d.state];
      if (ctxDraft) return { n: `draft:${ctxDraft[0]}`, label: ctxDraft[1], icon: 'mail' };
    }
    const usable = i.role.actions.map((a, n) => ({ ...a, n })).filter(a => !(a.kind === 'draft' && !st.detail.draftable) && !(a.kind === 'model' && !model));
    const p = usable.find(a => a.primary) ?? usable.find(a => a.kind === 'draft') ?? usable[0];
    return p ? { n: p.n, label: p.label, icon: p.kind === 'draft' ? 'mail' : p.kind === 'model' ? 'cube' : 'search' } : null;
  }
  function moreItems() {
    const i = st.detail.item, model = st.detail.model, p = primaryAction(i, model);
    if (isHistorical(i)) { const rep = replacementOf(i); return [...(rep ? [{ id: `rel:${rep.id}`, label: `View current finding ${rep.sourceId}`, icon: 'arrow' }] : []), ...(model ? [{ id: 'act:models', label: 'Show the original elements in Models', icon: 'cube' }] : []), { id: 'ask', label: 'Ask the Twin about this', icon: 'spark' }, { id: 'copy', label: 'Copy record reference', icon: 'copy' }]; }
    const roleActs = i.role.actions.map((a, n) => ({ ...a, n })).filter(a => a.n !== p?.n && !(a.kind === 'draft' && !st.detail.draftable) && !(a.kind === 'model' && !model)).map(a => ({ id: `act:${a.n}`, label: a.label, icon: a.kind === 'draft' ? 'mail' : a.kind === 'model' ? 'cube' : 'search' }));
    const extra = [...(['deliverable', 'information_input', 'information_gap'].includes(i.type) ? [{ id: 'deps', label: 'View dependencies', icon: 'graph' }] : []), ...(i.type === 'deliverable' && impact(i.sourceId, st.impactIx, []).links[0] ? [{ id: 'act1', label: `Open ${impact(i.sourceId, st.impactIx, []).links[0].activityId}`, icon: 'calendar' }] : [])];
    return [...roleActs.filter(a => !(i.type === 'deliverable' && /recovery/i.test(a.label) && st.dl?.get(i.sourceId)?.state === 'expected')), ...extra, { id: 'ask', label: 'Ask the Twin about this', icon: 'spark' }, ...(layout.hub && HUB_TEMPLATES[layout.hub] ? [{ id: 'report', label: 'Generate report…', icon: 'assignment' }] : []),
      { id: 'copy', label: 'Copy record reference', icon: 'copy' }, { id: 'full', label: 'Open full investigation', icon: 'expand' }];
  }
  function fullInvestigation() {
    const i = st.detail.item, activity = i.activities[0]?.id ?? null;
    if (i.type === 'activity_readiness') return go('readiness', { tab: 'investigation', activity: i.sourceId });
    if (['coordination', 'model_finding', 'modelling_task'].includes(i.type) && st.detail.model) return go('models', { tab: 'model', show: `${i.sourceKind}:${i.sourceId}` });
    if (i.type === 'model_finding' && /^VF-/.test(i.sourceId)) return go('requirements', { tab: 'results' });
    if (i.type === 'document_review' || i.type === 'deliverable') return go('submissions', { item: i.id });
    if (i.type === 'information_gap') return go('equipment', { eqtab: 'gaps', eq: i.sourceId });
    if (activity && i.type === 'procurement') return go('readiness', { tab: 'investigation', activity });
    return go('knowledge', { tab: 'dependencies', node: i.sourceId });
  }
  function askAbout() {
    const i = st.detail.item;
    st.returnTo = i.id; setUrl();
    st.modal.close();
    list();
    const q = isHistorical(i) ? `Why is ${i.sourceId} superseded, and what is the current evidence?` : i.type === 'activity_readiness' ? `Why is ${i.sourceId} ${i.display.label.toLowerCase()} and what is needed to proceed?` : `Investigate ${i.sourceId}: what is the problem and who is responsible?`;
    app.askTwin?.open(); void app.askTwin?.ask(q);
  }
  function modalClosed() {
    dropPanel(); st.stack = [];
    host.querySelector(`[data-item="${CSS.escape(st.selected ?? '')}"]`)?.focus({ preventScroll: true });
  }
  async function modalClick(e) {
    const t = e.target.closest('button, tr[data-prereq]');
    if (!t) return;
    if (t.dataset.mclose !== undefined) return st.modal.close();
    if (t.dataset.mexpand !== undefined) return fullInvestigation();
    if (t.dataset.mback !== undefined) { const id = st.stack.pop(); st.tab = 'overview'; return investigate(id, { keepStack: true }); }
    if (t.dataset.mgo) { st.stack = []; return investigate(t.dataset.mgo); }
    if (t.dataset.rel) return investigate(t.dataset.rel, { push: true });
    if (t.dataset.prereq) { const d = st.modal.root.querySelector(`[data-prereq-detail="${CSS.escape(t.dataset.prereq)}"]`); if (d) { d.hidden = !d.hidden; t.classList.toggle('open', !d.hidden); } return; }
    if (t.dataset.wstab) { st.tab = t.dataset.wstab; return tabBody(); }
    if (t.dataset.mmore !== undefined) return st.modal.menu(t, moreItems(), id => {
      if (id === 'ask') return askAbout();
      if (id === 'deps') return go('knowledge-dependencies', { node: st.detail.item.sourceId });
      if (id === 'act1') { const a = impact(st.detail.item.sourceId, st.impactIx, []).links[0].activityId; const it = itemFor(a); return it ? investigate(it.id, { push: true }) : go('readiness', { tab: 'investigation', activity: a }); }
      if (id === 'full') return fullInvestigation();
      if (id === 'copy') { const i = st.detail.item; void navigator.clipboard?.writeText(`${i.sourceId} · ${i.title}`).catch(() => {}); return; }
      if (id === 'report') { st.modal.close(); return openGenerateDialog({ anchor: host.querySelector('[data-genreport]') ?? host, hubId: layout.hub, role, visual: window.__piAskVisual ?? null }); }
      if (id.startsWith('act:')) return act(id.slice(4));
      if (id.startsWith('rel:')) return investigate(id.slice(4), { push: true });
      return undefined;
    });
    if (t.dataset.goto) return go(t.dataset.goto);
    if (t.dataset.goact) { const it = itemFor(t.dataset.goact); return it ? investigate(it.id, { push: true }) : go('readiness', { tab: 'investigation', activity: t.dataset.goact }); }
    if (t.dataset.act !== undefined) return act(t.dataset.act);
    return undefined;
  }

  // ---------------------------------------------------------------- actions (existing screens, the draft editor)
  async function act(n) {
    if (n === 'hist:evidence') { st.tab = 'evidence'; renderModal(); return; }
    if (n === 'fit') { const v = await st.panel?.ready; const box = v && st.detail?.model ? await v.boxOf(st.detail.model.models) : null; if (box) await v.flyToBox(box); else v?.fitHighlight?.(); return; }
    if (n === 'reset') { const v = await st.panel?.ready; v?.fitView(); return; }
    if (n === 'review-mapping') return go('data', { tab: 'mapping' });
    if (String(n).startsWith('draft:')) { const i0 = st.detail.item; return openDraftEditor(frontDrawer, i0.sourceId, i0.activities[0]?.id ?? null, String(n).slice(6)); }
    const i = st.detail.item, a = i.role.actions[Number(n)];
    const activity = i.activities[0]?.id ?? null;
    const doc = st.detail.document;
    if (n === 'doc') { if (doc?.webViewUrl) window.open(doc.webViewUrl, '_blank', 'noopener'); return; }
    if (n === 'graph') return go('knowledge', { tab: 'dependencies', node: i.sourceId });
    if (n === 'models') return go('models', { tab: 'model', show: `${i.sourceKind}:${i.sourceId}` });
    if (n === 'inspect') return inspect(null);
    if (n === 'isolate') { const v = await st.panel?.ready; if (v?.layerState?.().layers.length) { v.setIsolate(true); return; } const codes = Object.keys(st.detail.model?.models ?? {}); if (codes.length === 1) st.panel?.isolate(codes[0]); return; }
    if (n === 'restore') { const v = await st.panel?.ready; v?.setIsolate?.(false); if (st.cut) { v?.setSection?.(false); st.cut = false; } st.panel?.isolate('all'); return highlight(); }
    if (n === 'fly') { const v = await st.panel?.ready; const [code, ids] = Object.entries(st.detail.model?.models ?? {})[0] ?? []; if (v && ids?.[0]) { await v.select(code, ids[0]); v.zoomToSelected(); } return; }
    if (!a) return;
    if (a.kind === 'draft') return openDraftEditor(frontDrawer, i.sourceId, activity, a.draftType ?? 'information');
    if (a.kind === 'model') { if (layout.viewer === 'integrated') return highlight(); st.tab = 'model'; return tabBody(); }
    const L = a.label;
    if (/open document|source document/i.test(L)) return doc?.webViewUrl ? void window.open(doc.webViewUrl, '_blank', 'noopener') : go('document-register');
    if (/equipment/i.test(L)) return go('equipment', { eqtab: i.type === 'information_gap' ? 'gaps' : 'register' });
    if (/compare schedule/i.test(L)) return go('equipment', { eqtab: 'compare' });
    if (/validation queue/i.test(L)) return go('knowledge', { tab: 'queue' });
    if (/requirement/i.test(L)) return go('requirements', /^VF-/.test(i.sourceId) ? { tab: 'results' } : { tab: 'requirements' });
    if (/responsible engineer/i.test(L)) return go('knowledge', { tab: 'organisation' });
    if (/complete the review|investigate submission/i.test(L)) return go('submissions', { item: i.id });
    if (i.type === 'activity_readiness' || /root blocker|activity/i.test(L)) return go('readiness', { tab: 'investigation', activity: i.type === 'activity_readiness' ? i.sourceId : activity });
    if (/deliverable/i.test(L)) return go('delivery');
    if (['coordination', 'model_finding'].includes(i.type) && /inspect|investigate/i.test(L)) return /^VF-/.test(i.sourceId) ? go('requirements', { tab: 'results' }) : go('models', { tab: 'model', show: `${i.sourceKind}:${i.sourceId}` });
    if (i.type === 'information_gap') return go('equipment', { eqtab: 'gaps', eq: i.sourceId });
    return go('knowledge', { tab: 'dependencies', node: i.sourceId });
  }

  host.addEventListener('click', e => { if (st.disposed) return;
    const t = e.target.closest('button, tr[data-item]');
    if (!t) return;
    if (t.dataset.view) return select(t.dataset.view);
    if (t.dataset.item) return select(t.dataset.item);
    if (t.dataset.sort) { const k = t.dataset.sort; st.sort = st.sort?.key === k ? (st.sort.dir > 0 ? { key: k, dir: -1 } : null) : { key: k, dir: 1 }; return list(); }
    if (t.dataset.genreport !== undefined) return openGenerateDialog({ anchor: t, hubId: layout.hub, role, visual: window.__piAskVisual ?? null });
    if (t.dataset.reopen) { st.returnTo = null; return select(t.dataset.reopen); }
    if (t.dataset.kpi) { st.kpi = st.kpi === t.dataset.kpi ? null : t.dataset.kpi; st.view = 'priorities'; st.hist = 'active'; st.shown = pageSize; kpis(); list(); return; }
    if (t.dataset.kpiClear !== undefined) { st.kpi = null; kpis(); list(); return; }
    if (t.dataset.more !== undefined) { st.shown += PAGE * 2; return list(); }
    if (t.dataset.wsview) { st.view = t.dataset.wsview; setUrl(); list(); return; }
    if (t.dataset.hist) { st.hist = t.dataset.hist; st.kpi = null; st.shown = pageSize; setUrl(); kpis(); list(); return; }
    if (t.dataset.histgo !== undefined || t.dataset.histback !== undefined) { st.hist = t.dataset.histgo !== undefined ? 'superseded' : 'active'; st.kpi = null; setUrl(); kpis(); list(); return; }
    if (t.dataset.wstab) { st.tab = t.dataset.wstab; return tabBody(); }
    if (t.dataset.goact) return app.go('readiness', { tab: 'investigation', activity: t.dataset.goact });
    if (t.dataset.goto) return go(t.dataset.goto);
    if (t.dataset.map !== undefined) return app.go('data', { tab: 'personas' });
    if (t.dataset.act !== undefined) return act(t.dataset.act);
  });
  host.addEventListener('keydown', e => { if (st.disposed) return; const t = e.target.closest('tr[data-item]'); if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); void select(t.dataset.item); } });
  host.addEventListener('change', e => { if (st.disposed) return;
    const t = e.target;
    if (t.matches('[data-ws-discipline]')) { st.discipline = t.value; try { localStorage.setItem(`pi.ws.discipline.${role}`, t.value); } catch { /* not kept */ } st.acting = ''; st.kpi = null; void load(); }
    if (t.matches('[data-ws-acting]')) { st.acting = t.value; st.kpi = null; void load(); }
    if (t.matches('[data-ws-type]')) { st.type = t.value; st.shown = pageSize; list(); }
  });
  const off = ctx?.onChange(() => { st.modal?.close(); void load(); });
  // only the screen a return point belongs to takes it (and clears it): another register mounted on the way keeps the chip
  if (modalMode && !headless) { const r = takeWorkspace(app.project?.id, role, new URLSearchParams(location.search).get('section') ?? 'workspace'); if (r) { st.restore = r; forgetWorkspace(); } }
  const loaded = load();
  return {
    destroy() { st.disposed = true; off?.(); drawer.close(); st.modal?.close(); dropPanel(); },
    /** Opens work item `id` in the shared investigation modal; false when this role's workspace has no such item. */
    async investigate(id) {
      await loaded;
      if (st.disposed || !st.data) return false;
      // any record the server projects (a complete register's authorised deliverable too); false when there is none
      if (!st.data.items.some(x => x.id === id)) { try { await piRequest(`/intel/workspace/items/${encodeURIComponent(id)}${q()}`); } catch { return false; } }
      await select(id); return true;
    },
  };
}
