/**
 * Personal settings: choices that belong to this browser and person, not to the project. Available to everyone.
 *
 *   Perspective      the demonstration role (same as the top bar) and the discipline My Workspace opens with
 *   Project          which project this browser opens (switching reloads the page on it)
 *   Sidebar          labels shown or icon-only
 *   Assessment       reset this browser's saved assessment date, period and filters to the project's defaults
 *   Administrator    enter the administrator key for this browser session; the server decides what it allows
 *
 * Project-level configuration (readiness rules, project details, datasets) is in Administration › Project settings,
 * which needs configuration rights. Nothing here changes what the server allows.
 */
import { piRequest, setAdminKey } from '../ui/api.js';
import { esc, icon } from '../ui/dom.js';
import { errorState, loadingState, panel, pill } from '../ui/components.js';
import { ROLES } from '../model/roles.js';
import './views.css';

const DISCIPLINES = ['Architecture', 'Structural', 'Electrical', 'Mechanical', 'Plumbing', 'Fire', 'Civil'];
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v === null || v === '') localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* not kept */ } } };

export function mountPreferences({ host, app }) {
  const st = { projects: null, disposed: false, msg: '' };
  host.innerHTML = `<section class="pi-page pref">
    <header class="pi-pagehead"><div><h1>Personal settings</h1><div class="pi-pagehead-meta">This browser · ${esc(app.project?.name ?? 'no project')}</div></div></header>
    <div class="pref-body">${loadingState()}</div></section>`;
  const body = host.querySelector('.pref-body');

  async function load() {
    try { st.projects = await piRequest('/intel/projects'); } catch (error) { body.innerHTML = errorState(error); return; }
    if (!st.disposed) render();
  }
  function render() {
    const role = app.role, can = Boolean(st.projects?.canConfigure);
    const disc = store.get(`pi.ws.discipline.${role.id}`) ?? '';
    body.innerHTML = `<div class="set-grid">
      ${panel({ title: 'Perspective', iconName: 'person', body: `<p class="pi-small pi-muted">The role chooses what is shown first and which menus appear. It is a perspective, not a permission: it never changes what the server lets you see or do.</p>
        <label class="pref-row"><span>Role</span><select data-pref="role">${ROLES.map(r => `<option value="${r.id}" ${r.id === role.id ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
        <label class="pref-row"><span>My Workspace discipline</span><select data-pref="discipline"><option value="">All disciplines</option>${DISCIPLINES.map(d => `<option ${d === disc ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <p class="pi-small pi-muted">The discipline is remembered for the ${esc(role.label)} perspective in this browser.</p>` })}
      ${panel({ title: 'Project', iconName: 'home', body: `<p class="pi-small pi-muted">The project this browser opens. Switching reloads the page on it.</p>
        <ul class="pi-list">${(st.projects?.projects ?? []).map(p => `<li><span><b>${esc(p.name)}</b>${p.id === app.project?.id ? ` ${pill('ok', 'open')}` : ''}</span>${p.id === app.project?.id ? '' : `<button type="button" class="pi-btn pi-btn-sm" data-open="${esc(p.id)}">Open</button>`}</li>`).join('') || '<li class="pi-muted pi-small">No project available.</li>'}</ul>` })}
      ${panel({ title: 'Sidebar', iconName: 'menu', body: `
        <label class="pref-check"><input type="checkbox" data-pref="navOpen" ${store.get('pi.navOpen') === 'true' ? 'checked' : ''}> Show menu labels (otherwise icons with tooltips)</label>` })}
      ${panel({ title: 'Assessment view', iconName: 'calendar', body: `<p class="pi-small pi-muted">The assessment date, period and filters you last chose are remembered in this browser for each project.</p>
        <button type="button" class="pi-btn pi-btn-sm" data-act="resetCtx">Reset to the project's defaults</button>` })}
      ${panel({ title: 'Administrator access', iconName: 'lock', body: `<p class="pi-small">${can ? `${pill('ok', 'Configuration rights')} The server allows this session to change project configuration. Administration appears in the sidebar.` : `${pill('unk', 'No configuration rights')} Project setup, Data &amp; Mapping and Project settings are not shown.`}</p>
        <p class="pi-small pi-muted">Rights are decided by the server (administrator key or a local administrator session), never by the role.</p>
        ${can ? `<label class="pref-check"><input type="checkbox" data-pref="preview" ${app.preview ? 'checked' : ''}> Role preview: hide Administration to show the normal end-user experience (server permissions are unchanged)</label>` : ''}
        <form class="set-key" data-form="key"><input type="password" autocomplete="off" placeholder="Administrator key" aria-label="Administrator key"><button type="submit" class="pi-btn pi-btn-sm">Unlock</button>${sessionHasKey() ? '<button type="button" class="pi-btn pi-btn-sm" data-act="lock">Remove key from this session</button>' : ''}</form>
        <p class="pi-small" data-msg>${esc(st.msg)}</p>` })}
    </div>`;
  }
  const sessionHasKey = () => { try { return Boolean(sessionStorage.getItem('pi.adminKey')); } catch { return false; } };

  host.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.pref === 'role') return app.setRole(t.value);
    if (t.dataset.pref === 'discipline') { store.set(`pi.ws.discipline.${app.role.id}`, t.value); return; }
    if (t.dataset.pref === 'preview') return app.setPreview(t.checked);
    if (t.dataset.pref === 'navOpen') return app.setNavOpen(t.checked);
  });
  host.addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.open) return app.switchProject(t.dataset.open);
    if (t.dataset.act === 'resetCtx') { app.assessment?.reset(); st.msg = ''; t.textContent = 'Reset'; return; }
    if (t.dataset.act === 'lock') { setAdminKey(null); st.msg = 'The key was removed from this session.'; await app.refreshRights(); return load(); }
  });
  host.addEventListener('submit', async e => {
    e.preventDefault();
    setAdminKey(e.target.querySelector('input').value);
    const rights = await app.refreshRights();
    st.msg = rights ? 'The server grants this session configuration rights.' : 'The server did not accept the key: no rights were granted.';
    if (!rights) setAdminKey(null);
    await load();
  });
  void load();
  return { destroy() { st.disposed = true; } };
}
