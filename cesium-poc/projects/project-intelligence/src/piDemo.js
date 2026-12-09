/**
 * SuperDNA Project Intelligence — the page module (`?demo=project-intelligence`).
 *
 * Like the other projects' page modules it owns `document.body` and exports nothing; one project runs per page load
 * (shared/src/projects.js), so nothing here is shared with Seagirt, I-595 or Construction at run time.
 *
 * Shell: navy top bar (brand, ACC status, role), a navigation rail with an Administration group that is icon-only by
 * default and opens like Seagirt's (the choice is remembered per browser), and one content area. Each section is a view
 * module with mount/destroy.
 *
 * The page works on one Project Intelligence PROJECT: `?project=` if given, else this browser's last choice, else the
 * server's default. Nothing in the shell is specific to a dataset; the project's name, time zone, assessment defaults,
 * saved views and disclosure come from the server. Projects are switched in Settings (the page reloads on the new one).
 */
import { ROLES, roleById, sectionById } from './model/roles.js';
import { ADMIN_SECTIONS, ENTRIES, HUBS, LANDING, entryById, entryLabel, inNavigation, lensFor, matchDiscipline, navigationFor, resolveSection } from './model/navigation.js';
import { mountHub } from './views/hub.js';
import { mountAskTwin } from './ask/askTwin.js';
import { PROVENANCE_INFO } from './model/provenance.js';
import { piRequest, setActiveProject } from './ui/api.js';
import { createAssessmentContext } from './ui/assessmentContext.js';
import { esc, fmtTime, icon } from './ui/dom.js';
import { mountOverview } from './views/overview.js';
import { mountModels } from './views/models.js';
import { mountPlanned, mountNotice } from './views/planned.js';
import { mountIntelligence } from './views/intelligence.js';
import { mountDelivery } from './views/delivery.js';
import { mountAdmin } from './views/admin.js';
import { mountKnowledge } from './views/knowledge.js';
import { mountRequirements } from './views/requirements.js';
import { mountWorkspace } from './views/workspace.js';
import { mountSettings } from './views/settings.js';
import { mountSetup } from './views/setup.js';
import { mountPreferences } from './views/preferences.js';
import './pi.css';

document.title = 'Project Intelligence';
const bootLoader = document.querySelector('#i595-boot-loader');
document.body.innerHTML = '';
document.body.dataset.project = 'project-intelligence';

const params = new URLSearchParams(location.search);
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* not kept */ } } };
const state = {
  /** The navigation ENTRY (src/model/navigation.js); older screen ids resolve through their aliases. */
  section: HUBS[params.get('section')] ? params.get('section') : entryById(params.get('section'))?.id ?? LANDING,
  sub: params.get('sub'),
  role: roleById(params.get('role') ?? store.get('pi.role')).id,
  status: null,
  project: null,
  projects: [],
  /** Configuration rights as the SERVER reports them (GET /intel/projects); the role never sets this. */
  canConfigure: false,
  /** Role preview: hide Administration to show the normal end-user experience (changes no server permission). */
  preview: store.get('pi.rolePreview') === 'true',
};
const PARAM_KEYS = ['tab', 'activity', 'highlight', 'show', 'view', 'focus', 'from', 'to', 'node', 'krole', 'item', 'wsview', 'eq', 'eqtab', 'rule', 'sub'];

const LOGO = `<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><path d="M16 2 28 9v14l-12 7L4 23V9z" fill="#2f7ae5"/><path d="M16 2 28 9l-12 7L4 9z" fill="#6fb1ff"/><path d="M16 16v14L4 23V9z" fill="#1f5fc4"/></svg>`;
const navButton = (item, cls = '') => `<button type="button" class="pi-nav-item ${cls}" data-section="${item.id}" data-tip="${esc(entryLabel(item))}" aria-label="${esc(entryLabel(item))}">${icon(item.icon)}<span class="pi-nav-text">${esc(item.label)}</span></button>`;

const root = document.createElement('div');
root.className = 'pi-app';
root.innerHTML = `
  <header class="pi-topbar">
    <a class="pi-brand" href="?demo=project-intelligence&section=workspace" aria-label="SuperDNA Project Intelligence">${LOGO}<b>SuperDNA</b><span class="pi-brand-app">Project Intelligence</span></a>
    <label class="pi-project-pick" title="Active project" hidden>${icon('home', 18)}<select aria-label="Active project"></select></label>
    <span class="pi-data-chip" hidden></span>
    <button type="button" class="pi-status-ind" data-act="acc" title="ACC connection"><i></i><span>ACC …</span></button>
    <div class="pi-ask-slot" aria-hidden="true"></div>
    <div class="pi-topbar-tools">
      <button type="button" class="pi-preview-chip" data-act="exit-preview" hidden title="Role preview: Administration is hidden to show the normal end-user experience. Server permissions are unchanged. Click to leave the preview.">Role preview ✕</button>
      <label class="pi-role"><span>Role</span><select aria-label="Role">${ROLES.map(role => `<option value="${role.id}">${esc(role.label)}</option>`).join('')}</select></label>
      <div class="pi-menu-wrap"><button type="button" class="pi-hdr-btn" data-act="settings-menu" aria-label="Administration" title="Administration" aria-haspopup="menu" aria-expanded="false" hidden>${icon('settings', 20)}</button>
        <div class="pi-menu" data-menu="settings" role="menu" hidden></div></div>
      <div class="pi-menu-wrap"><button type="button" class="pi-profile" data-act="profile" aria-label="Profile" title="Profile" aria-haspopup="menu" aria-expanded="false">${icon('person', 20)}</button>
        <div class="pi-menu" data-menu="profile" role="menu" hidden></div></div>
    </div>
  </header>
  <div class="pi-shell">
    <aside class="pi-nav" aria-label="Project Intelligence navigation">
      <div class="pi-nav-menus"></div>
      <button type="button" class="pi-nav-toggle" data-act="collapse" aria-label="Expand sidebar"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
    </aside>
    <div class="pi-main"><div class="pi-toast" role="status" aria-live="polite" hidden></div><main class="pi-content" tabindex="-1"></main></div>
  </div>`;
document.body.append(root);
bootLoader?.remove();

const content = root.querySelector('.pi-content');
const roleSelect = root.querySelector('.pi-role select');
roleSelect.value = state.role;
const projectSelect = root.querySelector('.pi-project-pick select');
const accInd = root.querySelector('.pi-status-ind');

function setUrl() {
  const next = new URLSearchParams(location.search);
  next.set('section', state.section);
  if (HUBS[state.section] && state.sub) next.set('sub', state.sub); else if (!HUBS[state.section]) next.delete('sub');
  next.set('role', state.role);
  if (state.project) next.set('project', state.project.id); else next.delete('project');
  history.replaceState(null, '', `?${next.toString()}`);
}

let current = null;
const menus = root.querySelector('.pi-nav-menus');
const rights = () => ({ canConfigure: state.canConfigure, preview: state.preview });

/**
 * The sidebar for the selected role (src/model/navigation.js): primary entries, the supporting ones under "More",
 * Administration only with server-reported configuration rights (and not in role preview), Personal settings for
 * everyone. A shared screen opened by a link outside the role's menus is shown as a temporary entry.
 */
function renderNav() {
  const n = navigationFor(state.role, rights());
  // a tab of a screen the role already has (Models & Documents › Equipment) lights that item: no extra sidebar entry
  const owner = n.primary.includes(state.section) ? null : n.primary.find(id => !HUBS[id] && entryById(id)?.screen && entryById(id).screen === entryById(state.section)?.screen) ?? null;
  const temp = n.primary.includes(state.section) || owner ? null : entryById(state.section);
  menus.innerHTML = `<nav class="pi-nav-list pi-nav-primary">${n.primary.map(id => navButton(entryById(id))).join('')}</nav>${temp && !temp.group ? `<nav class="pi-nav-list">${navButton(temp, 'pi-nav-temp')}</nav>` : ''}`;
  const open = root.classList.contains('pi-nav-open');
  for (const button of menus.querySelectorAll('.pi-nav-item[data-section]')) {
    const active = button.dataset.section === (owner ?? state.section);
    button.classList.toggle('active', active);
    button.setAttribute('aria-current', active ? 'page' : 'false');
    const e = entryById(button.dataset.section);
    if (open && e?.full) button.title = e.full; else button.removeAttribute('title');
  }
  if (temp && !temp.group) menus.querySelector('.pi-nav-temp').title = `${temp.label}: opened from a link (not in the ${roleById(state.role).label} menus)`;
  renderHeaderMenus();
}
/** Header: Administration (settings menu, only with server-reported rights and not in role preview); profile menu. */
function renderHeaderMenus() {
  const admin = state.canConfigure && !state.preview;
  const btn = root.querySelector('[data-act="settings-menu"]');
  btn.hidden = !admin;
  root.querySelector('[data-menu="settings"]').innerHTML = `<div class="pi-menu-h">Administration</div>${ADMIN_SECTIONS.map(id => `<button type="button" role="menuitem" data-go="${id}" class="${state.section === id ? 'active' : ''}">${icon(ENTRIES[id].icon, 16)}${esc(ENTRIES[id].label)}</button>`).join('')}
    <div class="pi-menu-sep"></div><button type="button" role="menuitem" data-act="preview-on">${icon('eye', 16)}Role preview (hide administration)</button>`;
  root.querySelector('[data-menu="profile"]').innerHTML = `<div class="pi-menu-h">${esc(roleById(state.role).label)} perspective</div><button type="button" role="menuitem" data-go="preferences">${icon('person', 16)}Personal settings</button>
    ${state.canConfigure ? `<button type="button" role="menuitem" data-act="${state.preview ? 'exit-preview' : 'preview-on'}">${icon('eye', 16)}${state.preview ? 'Leave role preview' : 'Role preview (hide administration)'}</button>` : ''}`;
  root.querySelector('.pi-preview-chip').hidden = !(state.preview && state.canConfigure);
}
function closeMenus() { for (const m of root.querySelectorAll('.pi-menu')) m.hidden = true; for (const b of root.querySelectorAll('[aria-haspopup="menu"]')) b.setAttribute('aria-expanded', 'false'); }

let toastTimer = null;
function toast(text) {
  const el = root.querySelector('.pi-toast');
  el.textContent = text; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 7000);
}

/** The entry's default tab / view (only when the link names none) and default filters (shared assessment filters). */
async function applyEntryDefaults(entry) {
  const p = new URLSearchParams(location.search);
  const keys = Object.keys(entry.query ?? {});
  if (keys.length && !keys.some(k => p.has(k))) { for (const [k, v] of Object.entries(entry.query)) p.set(k, v); history.replaceState(null, '', `?${p}`); }
  if (entry.filters?.discipline === 'workspace' && app.assessment) {
    // the discipline the workspace uses for this role, matched to the project's own value (Mechanical ↔ HVAC)
    const wanted = new URLSearchParams(location.search).get('discipline') ?? store.get(`pi.ws.discipline.${state.role}`) ?? '';
    let value = '';
    if (wanted) { try { value = matchDiscipline(wanted, (await piRequest('/intel/delivery')).facets?.discipline ?? []) ?? ''; } catch { value = ''; } }
    if ((app.assessment.state.filters.discipline ?? '') !== value) app.assessment.setFilter('discipline', value);
  }
}
function lensBar(lens) {
  if (!lens) return '';
  const role = roleById(state.role);
  return `<div class="pi-lens" role="note"><span class="pi-lens-who">${icon('person', 16)}<b>${esc(role.label)}</b></span><span class="pi-lens-focus">${esc(lens.focus)}</span>
    ${lens.actions.length ? `<span class="pi-lens-actions">${lens.actions.map((a, i) => `<button type="button" class="pi-chip-btn" data-lens="${i}">${esc(a.label)}</button>`).join('')}</span>` : ''}</div>`;
}

const SCREENS = { workspace: mountWorkspace, register: mountWorkspace, overview: mountOverview, models: mountModels, intelligence: mountIntelligence, delivery: mountDelivery, knowledge: mountKnowledge,
  requirements: mountRequirements, data: mountAdmin, settings: mountSettings, setup: mountSetup, preferences: mountPreferences };
/** Mounts an entry's existing screen into `host` (its default tab / filters first). Used directly and by the hubs. */
async function mountEntry(entry, host) {
  await applyEntryDefaults(entry);
  const ctx = { host, role: roleById(state.role), section: { ...(sectionById(entry.screen) ?? {}), id: entry.screen, label: entryLabel(entry) }, entry, register: entry.register ?? null, app, provenance: PROVENANCE_INFO };
  let mount = SCREENS[entry.screen] ?? mountPlanned;
  // ACC files and BIM models belong to the mapped ACC project: a project not linked to it does not see them.
  if (entry.screen === 'models' && state.project && !state.project.acc.linked) mount = c => mountNotice({ ...c, iconName: 'link', title: 'No ACC project linked', text: accNotice(state.project), action: ['setup', 'Project setup'] });
  return mount(ctx);
}
let renderSeq = 0;
async function render({ roleChanged = false, fromNav = false } = {}) {
  const seq = ++renderSeq;
  const asked = state.section;
  const p = new URLSearchParams(location.search);
  const resolved = resolveSection(state.role, state.section, { ...rights(), roleChanged, fromNav, query: Object.fromEntries(p), sub: state.sub ?? p.get('sub') });
  if (resolved.redirected === 'admin') toast(`${entryLabel(entryById(asked))} needs configuration rights${state.preview && state.canConfigure ? ' (hidden in role preview)' : ''}. My Workspace was opened instead.`);
  if (resolved.redirected === 'unavailable') toast(`${entryLabel(entryById(asked))} is not available yet (Phase ${entryById(asked).phase}). My Workspace was opened instead.`);
  if (resolved.redirected === 'role') {
    toast(`${entryLabel(entryById(asked))} is not part of the ${roleById(state.role).label} workspace: My Workspace was opened. It can still be opened from a link.`);
    for (const key of PARAM_KEYS) p.delete(key); history.replaceState(null, '', `?${p}`);
  }
  state.section = resolved.section; state.sub = resolved.sub;
  renderNav();
  current?.destroy?.(); current = null;
  setUrl();
  if (HUBS[state.section]) {
    content.innerHTML = '<div class="pi-view"></div>';
    content.scrollTop = 0;
    current = mountHub({ host: content.querySelector('.pi-view'), app, hubId: state.section, sub: state.sub, mountEntry, paramKeys: PARAM_KEYS });
    return;
  }
  const entry = ENTRIES[state.section];
  if (seq !== renderSeq) return;
  const lens = lensFor(state.role, entry.screen);
  content.innerHTML = `${lensBar(lens)}<div class="pi-view"></div>`;
  content.scrollTop = 0;
  current = await mountEntry(entry, content.querySelector('.pi-view'));
  setUrl();
}

/**
 * The ACC chip says three different things apart: whether ACC can be reached NOW, when the project's ACC data was last
 * read (the app works on that cached copy; nothing arrives live), and whether the project is linked at all.
 */
function renderAccIndicator() {
  const s = state.status, linked = state.project?.acc?.linked !== false;
  const last = s?.sync?.lastSuccessfulAt ?? s?.inventory?.retrievedAt ?? null;
  let tone = '', label = 'ACC …', title = 'ACC connection';
  if (s && !linked) { tone = ''; label = 'No ACC project'; title = 'This project is not linked to an ACC project: its records come from the project registers only.'; }
  else if (s?.acc.state === 'connected') { tone = s.sync?.ok === false ? 'warn' : 'ok'; label = last ? 'ACC connected' : 'ACC connected · not read yet';
    title = `ACC can be reached now (${s.acc.authMode === 'app' ? 'app access' : 'signed in'}). The project's ACC data was last read ${last ? fmtTime(last) : 'never'}; it is not updated live — a sync reads it again.`; }
  else if (s?.acc.state === 'not_signed_in') { tone = 'warn'; label = last ? `ACC sign-in needed · cached ${fmtDay(last)}` : 'ACC · sign in'; title = 'Not signed in to Autodesk. Showing the cached ACC data from the last successful sync.'; }
  else if (s) { tone = 'bad'; label = last ? `ACC disconnected · cached ${fmtDay(last)}` : 'ACC unavailable'; title = `ACC cannot be reached. ${last ? `Showing the cached ACC data from ${fmtTime(last)}.` : 'No ACC data has been read.'}`; }
  accInd.className = `pi-status-ind ${tone}`;
  accInd.querySelector('span').textContent = label;
  accInd.title = title;
}
const fmtDay = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
function renderProjectHeader() {
  projectSelect.innerHTML = state.projects.map(p => `<option value="${esc(p.id)}" ${p.id === state.project?.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('') || '<option>No project</option>';
  const chip = root.querySelector('.pi-data-chip'), p = state.project;
  // no "Demo data" tag in the header (the project's disclosure stays on its own pages); the project is chosen by link for now
  chip.hidden = true; void p;
}

function accNotice(project) {
  const a = project.acc;
  if (a.state === 'other_acc_project') return `${project.name} is linked to the ACC project "${a.projectName}". Its files and models are not shown for this project.`;
  if (a.state === 'acc_not_mapped') return `${project.name} is linked to the ACC project "${a.projectName}", which is not connected. Connect it in Data & Mapping.`;
  return `${project.name} is not connected to an ACC project, so it has no ACC files or BIM models. An administrator can connect it in Project setup.`;
}

/** Shared state and actions the views use. */
const app = {
  /** The active project (from the server) and its shared assessment context. */
  get project() { return state.project; },
  get projects() { return state.projects; },
  assessment: null,
  accNotice,
  /** Re-reads the project list (after a configuration change) without leaving the page. */
  async refreshProjects() {
    const list = await piRequest('/intel/projects');
    state.projects = list.projects;
    const fresh = list.projects.find(p => p.id === state.project?.id);
    if (fresh) state.project = fresh;
    renderProjectHeader();
    return list;
  },
  /** Opens another project: the page reloads on it, so no view, viewer or cache carries over. */
  switchProject(id) {
    store.set('pi.project', id);
    const p = new URLSearchParams(location.search);
    p.set('project', id);
    for (const key of [...PARAM_KEYS, 'acting', 'discipline']) p.delete(key);
    location.search = `?${p}`;
  },
  get status() { return state.status; },
  get role() { return roleById(state.role); },
  /** Configuration rights as the server reports them (presentation only: every write is checked again by the server). */
  get canConfigure() { return state.canConfigure; },
  get preview() { return state.preview; },
  /** Role preview on/off (hides Administration; server permissions are unchanged). */
  setPreview(on) {
    state.preview = Boolean(on); store.set('pi.rolePreview', String(state.preview));
    if (ENTRIES[state.section]?.permission && state.preview) return void render();
    renderNav();
    if (state.section === 'preferences') void render();
  },
  /** Re-reads the rights (after the administrator key changes) and redraws the sidebar. → rights */
  async refreshRights() {
    try { state.canConfigure = Boolean((await piRequest('/intel/projects')).canConfigure); } catch { state.canConfigure = false; }
    renderNav();
    return state.canConfigure;
  },
  /** Changes the demonstration role: the sidebar follows; a screen outside the new role's menus gives way to My Workspace. */
  setRole(id) {
    state.role = roleById(id).id; roleSelect.value = state.role;
    store.set('pi.role', state.role);
    // the workspace's persona choices belong to the previous role
    const p = new URLSearchParams(location.search); for (const key of ['item', 'acting', 'discipline', 'wsview']) p.delete(key); history.replaceState(null, '', `?${p}`);
    // a hub the new role does not have: keep the screen if one of its hubs holds it, else My Workspace
    if (HUBS[state.section] && !navigationFor(state.role, rights()).primary.includes(state.section)) {
      const tab = (HUBS[state.section].byRole?.[state.role] ?? HUBS[state.section].tabs).find(t => t.id === state.sub);
      state.section = tab?.entry ?? state.section; state.sub = null;
      if (HUBS[state.section] || !inNavigation(state.role, state.section, rights())) { toast(`${entryLabel(entryById(state.section))} is not part of the ${roleById(state.role).label} workspace: My Workspace was opened.`); state.section = LANDING; }
    }
    void render({ roleChanged: true });
    app.askTwin?.roleChanged();
  },
  setNavOpen(open) { setNav(open); },
  renderNav() { renderNav(); },
  async refreshStatus() {
    try { state.status = await piRequest('/status'); } catch (error) {
      state.status = { acc: { state: 'error', error: { code: error.code, message: error.message, hint: error.hint } }, mapping: null, sync: null, inventory: null };
    }
    renderAccIndicator();
    return state.status;
  },
  /** Navigate to an entry (or an older screen id), optionally setting query parameters (tab, activity, …) first. */
  go(section, query = {}, { fromNav = false } = {}) {
    const p = new URLSearchParams(location.search);
    for (const key of PARAM_KEYS) p.delete(key);
    for (const [k, v] of Object.entries(query)) if (v !== null && v !== undefined) p.set(k, v);
    history.replaceState(null, '', `?${p}`);
    state.section = HUBS[section] ? section : entryById(section)?.id ?? LANDING;
    state.sub = query.sub ?? null;
    void render({ fromNav });
  },
};

// The rail: icon-only by default (as in Seagirt); the open state is remembered per browser.
const navToggle = root.querySelector('[data-act="collapse"]');
function setNav(open, { persist = true } = {}) {
  root.classList.toggle('pi-nav-open', open);
  renderNav();
  navToggle.setAttribute('aria-label', open ? 'Collapse sidebar' : 'Expand sidebar');
  navToggle.setAttribute('aria-expanded', String(open));
  if (persist) store.set('pi.navOpen', String(open));
  window.dispatchEvent(new Event('resize'));
}
setNav(store.get('pi.navOpen') === 'true', { persist: false });
navToggle.onclick = () => setNav(!root.classList.contains('pi-nav-open'));
menus.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.section) app.go(b.dataset.section, {}, { fromNav: true });
});
content.addEventListener('click', e => {
  const b = e.target.closest('[data-lens]');
  if (!b) return;
  const a = lensFor(state.role, ENTRIES[state.section].screen)?.actions[Number(b.dataset.lens)];
  if (!a) return;
  if (a.filter) app.assessment?.setFilter(a.filter[0], a.filter[1]);
  if (a.section || a.query) app.go(a.section ?? state.section, a.query ?? {});
});
roleSelect.onchange = () => app.setRole(roleSelect.value);
projectSelect.onchange = () => app.switchProject(projectSelect.value);
accInd.onclick = () => (state.canConfigure && !state.preview ? app.go('data', { tab: 'connections' }) : toast(accInd.title));
root.querySelector('.pi-topbar').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const menu = b.dataset.act === 'settings-menu' ? 'settings' : b.dataset.act === 'profile' ? 'profile' : null;
  if (menu) { const m = root.querySelector(`[data-menu="${menu}"]`); const open = m.hidden; closeMenus(); m.hidden = !open; b.setAttribute('aria-expanded', String(open)); return; }
  if (b.dataset.go) { closeMenus(); return app.go(b.dataset.go); }
  if (b.dataset.act === 'preview-on') { closeMenus(); return app.setPreview(true); }
  if (b.dataset.act === 'exit-preview') { closeMenus(); return app.setPreview(false); }
});
document.addEventListener('click', e => { if (!e.target.closest('.pi-menu-wrap')) closeMenus(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus(); });

async function loadProjects() {
  let list = { projects: [], defaultProject: null };
  try { list = await piRequest('/intel/projects'); } catch { /* the views show the API error */ }
  state.projects = list.projects ?? [];
  state.canConfigure = Boolean(list.canConfigure);
  const wanted = [params.get('project'), store.get('pi.project'), list.defaultProject].find(id => id && state.projects.some(p => p.id === id));
  state.project = state.projects.find(p => p.id === wanted) ?? state.projects[0] ?? null;
  setActiveProject(state.project?.id ?? null);
  if (state.project) {
    store.set('pi.project', state.project.id);
    app.assessment = createAssessmentContext(state.project);
    document.title = `Project Intelligence · ${state.project.name}`;
  }
  renderProjectHeader();
}

// The status is per project (Phase 2.4): read it after the active project is known.
await loadProjects();
await app.refreshStatus();
await render();
// Ask the Twin: one conversational assistant for every screen (header button; never opens by itself)
app.askTwin = state.project ? mountAskTwin({ root, app }) : null;
