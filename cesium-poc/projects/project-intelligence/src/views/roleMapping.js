/**
 * Data & Mapping › Role mapping (Phase 3.1): which of the project's own roles each workspace perspective acts for.
 *
 *   confirmed   an authorised person chose the project roles (saved, with who / when / why)
 *   suggested   matched by role name only (not confirmed; the workspace says so)
 *   unmapped    no project role matches: the workspace shows the project-wide workflow, not personal work
 *
 * Only roles named in the project's documents and registers can be chosen: nothing is invented. Who is signed in is
 * shown separately: the demonstration perspective is never an identity. Saving needs configuration rights (server).
 */
import { piRequest } from '../ui/api.js';
import { esc, icon } from '../ui/dom.js';
import { errorState, loadingState, panel, pill } from '../ui/components.js';

const STATE = { confirmed: ['ok', 'Confirmed mapping'], suggested: ['info', 'Suggested (role-name match, not confirmed)'], unmapped: ['warn', 'Unmapped'] };

export async function renderRoleMapping(body, { app }) {
  body.innerHTML = loadingState();
  let d;
  try { d = await piRequest('/intel/workspace/personas'); } catch (error) { body.innerHTML = errorState(error); return; }
  const can = d.canEdit;
  body.innerHTML = `<div class="rm">
    <div class="rm-who">${panel({ title: 'Who is using this session', iconName: 'person', body: `<dl class="pi-dl"><dt>Authenticated user</dt><dd>${d.user.authenticated ? esc(d.user.authenticated) : '<span class="pi-muted">not identified</span>'}</dd>
      <dt>Demonstration perspective</dt><dd>${esc(app.role.label)} <span class="pi-small pi-muted">(the Role selector: a presentation choice, grants nothing)</span></dd></dl><p class="pi-small pi-muted">${esc(d.user.basis)}</p>` })}</div>
    ${panel({ title: 'Perspectives and project roles', iconName: 'hub', body: `<p class="pi-small pi-muted">A perspective acts for the project roles below. Only roles named in ${esc(d.project.name)}'s documents and registers can be chosen (${d.projectRoles.length} found).${can ? '' : ' Read-only: confirming a mapping needs configuration rights.'}</p>
      <table class="pi-table rm-table"><thead><tr><th>Perspective</th><th>State</th><th>Project roles</th><th>People (from the contact directory)</th>${can ? '<th></th>' : ''}</tr></thead><tbody>
      ${d.perspectives.map(p => { const [tone, label] = STATE[p.state]; const roles = p.confirmed.length ? p.confirmed : p.suggested;
        return `<tr data-role="${esc(p.role)}"><td><b>${esc(p.label)}</b></td><td>${pill(tone, label)}</td><td class="pi-small">${roles.length ? esc(roles.join(', ')) : '<span class="pi-muted">no matching project role</span>'}</td>
          <td class="pi-small">${p.people.flatMap(x => (x.contact?.people ?? []).map(y => `${esc(y.name)}${y.simulated ? ' <span class="pi-muted">(simulated)</span>' : ''}`)).join(', ') || '<span class="pi-muted">not established</span>'}</td>
          ${can ? `<td><button type="button" class="pi-btn pi-btn-sm" data-edit="${esc(p.role)}">${icon('tune', 14)} ${p.state === 'confirmed' ? 'Change' : 'Confirm'}</button></td>` : ''}</tr>`; }).join('')}</tbody></table>
      <div data-rm="editor"></div>` })}
    ${d.history.length ? panel({ title: 'Mapping history', iconName: 'history', body: `<ul class="pi-list">${d.history.map(h => `<li><span><b>${esc(d.perspectives.find(p => p.role === h.role)?.label ?? h.role)}</b> → ${h.names.length ? esc(h.names.join(', ')) : '<i>cleared (back to suggestions)</i>'}<br><span class="pi-small pi-muted">${esc(new Date(h.at).toLocaleString('en-GB'))} · ${esc(h.by ?? '')} (${esc(h.basis ?? '')})${h.note ? ` · ${esc(h.note)}` : ''}</span></span></li>`).join('')}</ul>` }) : ''}
  </div>`;
  body.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.edit) {
      const p = d.perspectives.find(x => x.role === b.dataset.edit);
      const chosen = new Set(p.confirmed.length ? p.confirmed : p.suggested);
      body.querySelector('[data-rm="editor"]').innerHTML = `<form class="rm-editor" data-form="map" data-role="${esc(p.role)}"><h4>${esc(p.label)}: project roles it acts for</h4>
        <div class="rm-roles">${d.projectRoles.map(n => `<label><input type="checkbox" value="${esc(n)}" ${chosen.has(n) ? 'checked' : ''}> ${esc(n)}${p.suggested.includes(n) ? ' <span class="pi-small pi-muted">(suggested)</span>' : ''}</label>`).join('')}</div>
        <label class="pi-field">Reason<input name="note" maxlength="300" placeholder="e.g. confirmed with the project's responsibility matrix" required></label>
        <div class="pi-actions"><button type="submit" class="pi-btn pi-btn-primary pi-btn-sm">Confirm mapping</button><button type="button" class="pi-btn pi-btn-sm" data-clear="${esc(p.role)}">Clear (back to suggestions)</button><span class="pi-small" data-rm="msg"></span></div></form>`;
      return;
    }
    if (b.dataset.clear) return save(b.dataset.clear, [], 'cleared');
  };
  body.onsubmit = e => {
    e.preventDefault();
    const f = e.target;
    void save(f.dataset.role, [...f.querySelectorAll('input[type=checkbox]:checked')].map(x => x.value), f.elements.note.value);
  };
  async function save(role, names, note) {
    try { await piRequest('/intel/workspace/personas', { method: 'PUT', body: { role, names, note } }); await renderRoleMapping(body, { app }); }
    catch (error) { const m = body.querySelector('[data-rm="msg"]'); if (m) m.textContent = error.message; }
  }
}
