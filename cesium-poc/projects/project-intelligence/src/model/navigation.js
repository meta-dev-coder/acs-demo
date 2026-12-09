/**
 * Role-based navigation (Phase 3.1, simplified): ONE central configuration.
 *
 *   ENTRIES   every route the application has (`?section=<id>`): a screen, the tab / view / register it opens on, its
 *             default filters and the permission it needs. All Phase 3.1 routes are kept, so old deep links still open.
 *   HUBS      consolidated parent workspaces (Construction Readiness, Information Delivery, BIM Quality, BIM Coordination,
 *             Project Knowledge, Document Management, Engineering, Modelling): a tab bar over existing ENTRIES, per role
 *             where the role's work differs. A hub tab mounts the existing screen; nothing is duplicated.
 *   NAVIGATION  2–5 sidebar items per role. No "More": supporting functions are hub tabs, contextual actions, KPIs,
 *             record links and deep links. Administration and Personal settings live in the header.
 *
 * Presentation only: the server decides what anyone may read or change, whatever role is selected. Entries whose
 * capability is not built yet (`available: false`) are never shown.
 */
import { disciplineOf } from './disciplines.js';

const E = (id, label, icon, screen, extra = {}) => Object.freeze({ id, label, icon, screen, query: {}, ...extra });
/** Every route. `query`: the screen's own URL parameters; `filters`: shared assessment filters; `register`: a work register. */
export const ENTRIES = Object.freeze(Object.fromEntries([
  E('workspace', 'My Workspace', 'home', 'workspace'),
  E('overview', 'Project Overview', 'dashboard', 'overview', { aliases: ['bim-overview', 'information-overview'] }),
  // construction readiness
  E('lookahead', 'Look-ahead', 'calendar', 'intelligence', { query: { tab: 'lookahead' }, aliases: ['intelligence'] }),
  E('investigation', 'Activity Investigation', 'search', 'intelligence', { query: { tab: 'investigation' } }),
  E('issues', 'Issues & Risks', 'warning', 'register', { register: 'issues-risks' }),
  // information delivery
  E('midp', 'MIDP / TIDP', 'assignment', 'delivery', { query: { view: 'all' } }),
  E('critical-deliverables', 'Critical Deliverables', 'warning', 'register', { register: 'critical-deliverables' }),
  E('model-deliverables', 'Model Deliverables', 'cube', 'register', { register: 'model-deliverables' }),
  E('design-deliverables', 'Design Deliverables', 'assignment', 'delivery', { query: { view: 'all' }, filters: { discipline: 'workspace' } }),
  E('exchanges', 'Information Exchanges', 'sync', 'register', { register: 'exchanges' }),
  E('submissions', 'Submissions & Reviews', 'clipboard', 'register', { register: 'submissions' }),
  E('acknowledgements', 'Acknowledgements', 'mail', 'register', { register: 'acknowledgements' }),
  E('design-inputs', 'Design Inputs', 'sync', 'register', { register: 'design-inputs', discipline: true }),
  // coordination and model quality
  E('coordination-findings', 'Coordination Findings', 'hub', 'register', { register: 'coordination' }),
  E('issue-resolution', 'Issue Resolution', 'check', 'register', { register: 'issue-resolution' }),
  E('model-quality', 'Model Findings', 'check', 'register', { register: 'model-quality' }),
  E('modelling-tasks', 'My Modelling Tasks', 'cube', 'register', { register: 'modelling-tasks', discipline: true }),
  E('model-corrections', 'Model Corrections', 'filter', 'register', { register: 'model-corrections', discipline: true }),
  // requirements (one screen, its own tabs)
  E('requirements', 'Requirements', 'clipboard', 'requirements', { full: 'Requirement Intelligence', query: { tab: 'requirements' } }),
  E('rules', 'Rule Library', 'settings', 'requirements', { query: { tab: 'rules' } }),
  E('results', 'Validation Results', 'check', 'requirements', { query: { tab: 'results' } }),
  E('run-history', 'Run History', 'history', 'requirements', { query: { tab: 'history' } }),
  // models, documents and knowledge
  E('models', 'Models & Documents', 'layers', 'models'),
  E('document-register', 'Document Register', 'folder', 'models', { query: { tab: 'documents' } }),
  E('equipment', 'Equipment Intelligence', 'settings', 'models', { query: { tab: 'equipment' } }),
  E('knowledge-documents', 'Documents', 'folder', 'knowledge', { query: { tab: 'documents' } }),
  E('knowledge-organisation', 'Organisation & Responsibilities', 'hub', 'knowledge', { query: { tab: 'organisation' } }),
  E('knowledge-dependencies', 'Dependencies', 'graph', 'knowledge', { query: { tab: 'dependencies' } }),
  E('knowledge-queue', 'Validation Queue', 'check', 'knowledge', { query: { tab: 'queue' } }),
  // reports are Phase 5 (contextual, through Ask the Twin): configured, never shown
  E('reports', 'Weekly Reports', 'event', 'reports', { available: false, phase: 5 }),
  E('coordination-reports', 'Coordination Reports', 'event', 'reports', { available: false, phase: 5 }),
  E('document-reports', 'Document Reports', 'event', 'reports', { available: false, phase: 5 }),
  // header: administration (settings menu, with rights) and personal settings (profile menu)
  E('setup', 'Project setup', 'cloud', 'setup', { permission: 'configure', group: 'admin' }),
  E('data', 'Data & Mapping', 'link', 'data', { permission: 'configure', group: 'admin' }),
  E('settings', 'Project settings', 'tune', 'settings', { permission: 'configure', group: 'admin' }),
  E('preferences', 'Personal settings', 'person', 'preferences', { group: 'personal' }),
].map(e => [e.id, e])));

/** `group`: tabs sharing one primary tab (shown as a compact secondary switcher); each keeps its own id, so deep links still open it. */
const T = (id, entry, label = null, group = null) => Object.freeze({ id, entry, label, group });
/**
 * Consolidated parent workspaces. `tabs` (default) and `byRole` (a role's own tab set). A tab opens an existing ENTRY;
 * `label` overrides the entry's label within the hub ("MIDP / TIDP", "Applicable Requirements" …).
 */
export const HUBS = Object.freeze({
  readiness: { label: 'Construction Readiness', icon: 'insights', aliases: ['intelligence-hub'], tabs: [T('lookahead', 'lookahead'), T('investigation', 'investigation'), T('issues', 'issues')] },
  // `legacy`: the entry an OLD link (?section=delivery, no tab) meant; a sidebar click opens the first tab
  delivery: { label: 'Information Delivery', icon: 'assignment', legacy: 'midp',
    tabs: [T('status', 'midp', 'Delivery Status'), T('submissions', 'submissions'), T('exchanges', 'exchanges')],
    byRole: {
      'project-manager': [T('critical', 'critical-deliverables'), T('status', 'midp', 'Delivery Status'), T('dependencies', 'knowledge-dependencies')],
      'bim-manager': [T('models', 'model-deliverables', 'Model Deliverables'), T('status', 'midp', 'Delivery Status')],
      'information-manager': [T('midp', 'midp', 'MIDP / TIDP'), T('exchanges', 'exchanges'), T('status', 'submissions', 'Delivery Status')],
    } },
  'bim-quality': { label: 'BIM Quality', icon: 'check', tabs: [T('findings', 'model-quality', 'Findings'), T('requirements', 'requirements', 'Requirements', 'Requirements & Rules'), T('rules', 'rules', 'Rule Library', 'Requirements & Rules'),
    T('results', 'results', 'Current results', 'Validation'), T('history', 'run-history', 'Run History', 'Validation')] },
  coordination: { label: 'BIM Coordination', icon: 'hub', tabs: [T('findings', 'coordination-findings'), T('resolution', 'issue-resolution')],
    byRole: { 'bim-coordinator': [T('findings', 'coordination-findings'), T('resolution', 'issue-resolution'), T('requirements', 'requirements', 'Applicable Requirements')] } },
  knowledge: { label: 'Project Knowledge', icon: 'graph', tabs: [T('documents', 'knowledge-documents'), T('organisation', 'knowledge-organisation'), T('dependencies', 'knowledge-dependencies'), T('requirements', 'requirements'), T('queue', 'knowledge-queue')] },
  'document-management': { label: 'Document Management', icon: 'folder',
    tabs: [T('register', 'document-register'), T('submissions', 'submissions'), T('deadlines', 'midp', 'Delivery Deadlines'), T('acknowledgements', 'acknowledgements'), T('versions', 'knowledge-documents', 'Versions')] },
  engineering: { label: 'Engineering', icon: 'insights', tabs: [T('inputs', 'design-inputs'), T('deliverables', 'design-deliverables'), T('equipment', 'equipment'), T('requirements', 'requirements')] },
  modelling: { label: 'Modelling', icon: 'cube', tabs: [T('tasks', 'modelling-tasks'), T('corrections', 'model-corrections'), T('coordination', 'coordination-findings', 'Coordination Issues'), T('requirements', 'requirements', 'Applicable Requirements')] },
});
/** 2–5 sidebar items per role (entry or hub ids, in order). */
export const NAVIGATION = Object.freeze({
  'project-manager': ['workspace', 'overview', 'readiness', 'delivery'],
  'bim-manager': ['workspace', 'bim-quality', 'coordination', 'delivery', 'models'],
  'information-manager': ['workspace', 'delivery', 'knowledge', 'models'],
  'bim-coordinator': ['workspace', 'coordination', 'models'],
  'document-controller': ['workspace', 'document-management'],
  'design-engineer': ['workspace', 'engineering', 'coordination', 'models'],
  'bim-modeller': ['workspace', 'modelling', 'models'],
});
/** Contextual links My Workspace offers to screens a role does not have in its sidebar (not a menu). */
export const RELATED = Object.freeze({
  'bim-manager': ['overview', 'readiness'], 'information-manager': ['overview', 'readiness', 'coordination'], 'bim-coordinator': ['overview', 'readiness'],
  'document-controller': ['overview'], 'design-engineer': ['readiness'], 'bim-modeller': ['readiness'], 'project-manager': [],
});
export const ADMIN_SECTIONS = Object.freeze(Object.values(ENTRIES).filter(e => e.permission === 'configure').map(e => e.id));
export const PERSONAL_SECTIONS = Object.freeze(['preferences']);
export const LANDING = 'workspace';

/** The tabs of a hub for a role. */
export const hubTabs = (hubId, role) => (HUBS[hubId] ? HUBS[hubId].byRole?.[role] ?? HUBS[hubId].tabs : null);
/** A sidebar / route item: a hub ({ id, label, icon, hub: true }) or an entry. */
export function itemById(id) {
  if (HUBS[id]) return { id, label: HUBS[id].label, icon: HUBS[id].icon, hub: true };
  if (ENTRIES[id]) return ENTRIES[id];
  const alias = Object.values(ENTRIES).find(e => e.aliases?.includes(id));
  return alias ?? null;
}
export const entryById = itemById;
/** The full name of an item (tooltips, titles). */
export const entryLabel = e => e?.full ?? e?.label ?? '';
const shown = id => (HUBS[id] ? true : ENTRIES[id] && ENTRIES[id].available !== false);

/** The sidebar for a role: { primary, admin, personal, unavailable }. Administration is in the header (with rights). */
export function navigationFor(role, { canConfigure = false, preview = false } = {}) {
  const n = NAVIGATION[role] ?? NAVIGATION['project-manager'];
  return { primary: n.filter(shown), admin: canConfigure && !preview ? [...ADMIN_SECTIONS] : [], personal: [...PERSONAL_SECTIONS],
    unavailable: ['reports', 'coordination-reports', 'document-reports'].map(id => ({ id, label: ENTRIES[id].label, phase: ENTRIES[id].phase })) };
}
/** Every entry a role reaches through its sidebar (directly or as a hub tab). */
export function reachable(role, rights = {}) {
  const n = navigationFor(role, rights);
  const out = new Set([...n.admin, ...n.personal]);
  for (const id of n.primary) { out.add(id); for (const t of hubTabs(id, role) ?? []) out.add(t.entry); }
  return out;
}
export function inNavigation(role, id, rights = {}) { const it = itemById(id); return it ? reachable(role, rights).has(it.id) : false; }

/** The hub (and tab) of the role's sidebar that holds an entry, else any hub that holds it, else null. */
export function hubFor(role, entryId, query = {}) {
  const match = (hubId, tabs) => {
    const hits = tabs.filter(t => t.entry === entryId);
    if (!hits.length) return null;
    // several tabs may open the same entry: prefer the one whose query matches the URL
    return { hub: hubId, tab: (hits.find(t => Object.entries(ENTRIES[t.entry].query).every(([k, v]) => query[k] === undefined || query[k] === v)) ?? hits[0]).id };
  };
  for (const id of NAVIGATION[role] ?? []) if (HUBS[id]) { const m = match(id, hubTabs(id, role)); if (m) return m; }
  return null;
}
/** The tab of a hub that matches the URL parameters (e.g. ?tab=investigation in Construction Readiness), else the first. */
export function tabFor(hubId, role, query = {}, sub = null, { fromNav = false } = {}) {
  const tabs = hubTabs(hubId, role) ?? [];
  if (sub && tabs.some(t => t.id === sub)) return sub;
  if (fromNav) return tabs[0]?.id ?? null;
  const scored = tabs.map(t => { const q = ENTRIES[t.entry].query; const keys = Object.keys(q); return { t, ok: keys.length > 0 && keys.every(k => query[k] === q[k]) }; });
  const legacy = HUBS[hubId]?.legacy ? tabs.find(t => t.entry === HUBS[hubId].legacy) : null;
  return (scored.find(x => x.ok)?.t ?? legacy ?? tabs[0])?.id ?? null;
}

/**
 * Where a request goes → { section, sub, redirected: null | 'admin' | 'role' | 'unavailable' }.
 *  - unknown → the landing screen; an unavailable capability → the landing screen (never an empty placeholder);
 *  - administration without configuration rights (or hidden by role preview) → the landing screen;
 *  - an entry that one of the role's hubs holds → that hub and tab (old deep links open the right parent and tab);
 *  - after a ROLE CHANGE, something the new role cannot reach → the landing screen;
 *  - otherwise a direct link or drill-down to a shared screen still opens it on its own (routes are preserved).
 */
export function resolveSection(role, id, { canConfigure = false, preview = false, roleChanged = false, query = {}, sub = null, fromNav = false } = {}) {
  if (HUBS[id]) return { section: id, sub: tabFor(id, role, query, sub, { fromNav }), redirected: null };
  let e = itemById(id);
  if (!e) return { section: LANDING, sub: null, redirected: null };
  // ?section=requirements&tab=rules → the Rule Library entry of the same screen (older links carry the tab)
  if (query.tab && e.query?.tab !== query.tab) e = Object.values(ENTRIES).find(x => x.screen === e.screen && x.query.tab === query.tab && !x.register && !x.filters) ?? e;
  if (e.available === false) return { section: LANDING, sub: null, redirected: 'unavailable' };
  if (e.permission === 'configure' && (!canConfigure || preview)) return { section: LANDING, sub: null, redirected: 'admin' };
  const h = hubFor(role, e.id, query);
  if (h) return { section: h.hub, sub: h.tab, redirected: null };
  if (roleChanged && !inNavigation(role, e.id, { canConfigure, preview })) return { section: LANDING, sub: null, redirected: 'role' };
  return { section: e.id, sub: null, redirected: null };
}
/** A workspace discipline (e.g. "Mechanical") → the project's own value for it among `values` (e.g. "HVAC"), or null. */
export const matchDiscipline = (discipline, values) => (discipline ? values.find(v => v === discipline) ?? values.find(v => disciplineOf(v) === discipline) ?? null : null);

/** Lenses: a focus line and shortcuts on a STANDALONE shared screen (hubs have their own tab bar). */
const L = (focus, actions = []) => ({ focus, actions });
export const LENSES = Object.freeze({
  // 'project-manager': { overview: L('Construction impact: which upcoming activities need intervention and what blocks them.', [{ label: 'Blocked activities', section: 'lookahead', filter: ['status', 'BLOCKED'] }, { label: 'Issues & Risks', section: 'issues' }]) },  (Project Overview: no lens line; its filters and Needs attention replace these shortcuts)
  // 'bim-manager': { overview: L('Model quality and compliance across the project.', [{ label: 'Model Findings', section: 'model-quality' }]) },  (Project Overview: no lens line; its filters and Needs attention replace these shortcuts)
  // 'information-manager': { overview: L('Information delivery against site need dates.', [{ label: 'Information Exchanges', section: 'exchanges' }]) },  (Project Overview: no lens line; its filters and Needs attention replace these shortcuts)
  'bim-coordinator': { models: L('Coordination investigation in the federated model.', [{ label: 'Coordination Findings', section: 'coordination-findings' }]) },
  'design-engineer': { models: L('Equipment information, model context and source documents.', [{ label: 'Design Inputs', section: 'design-inputs' }]) },
  'bim-modeller': { models: L('Assigned element-level corrections in the federated model.', [{ label: 'Model Corrections', section: 'model-corrections' }]) },
});
export const lensFor = (role, screen) => LENSES[role]?.[screen] ?? null;
