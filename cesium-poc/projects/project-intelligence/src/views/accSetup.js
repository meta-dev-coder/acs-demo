/**
 * ACC setup (Data & Mapping): the Autodesk connection, choosing the ACC project, manual refresh, and the read-only
 * capability audit. Technical configuration, kept off the management Overview.
 */
import { piRequest } from '../ui/api.js';
import { AVAILABILITY, NOT_PROBED, availabilityOf } from '../../server/capabilities.mjs';
import { ago, esc, fmtTime, icon, provenanceChip } from '../ui/dom.js';

const CAUSE = { none: 'Works', rate_limit: 'Rate limit (temporary)', token_type: 'Needs a signed-in user token', scope: 'App scope not granted', permission_or_entitlement: 'Permission or product entitlement (Autodesk does not say which)', not_enabled: 'Not enabled / no data', auth: 'Not signed in', other: 'Other' };
const STATUS_TONE = { available: 'ok', forbidden: 'bad', not_available: 'muted', unsupported_context: 'warn', throttled: 'warn', scope_missing: 'bad', not_signed_in: 'warn', user_token_required: 'warn', error: 'bad' };
const STATUS_LABEL = { available: 'Available', forbidden: 'Forbidden', not_available: 'Not available', unsupported_context: 'Needs user sign-in', throttled: 'Throttled, retry', scope_missing: 'Scope missing', not_signed_in: 'Not signed in', user_token_required: 'Needs user sign-in', error: 'Error' };

export function mountAccSetup({ host, app, provenance, onChange = () => {} }) {
  let disposed = false;
  host.innerHTML = `<div class="pi-acc-setup"><div class="pi-card pi-acc"></div><div class="pi-card pi-caps"></div></div>`;
  const $ = sel => host.querySelector(sel);
  const data = { models: null, federation: null, capabilities: null, projects: null, busy: null, error: null };

  function accCard() {
    const s = app.status;
    const box = $('.pi-acc');
    if (!s) { box.innerHTML = '<h2>ACC connection</h2><p class="pi-muted">Checking…</p>'; return; }
    const err = s.acc.error;
    let body = '';
    if (s.acc.state === 'not_configured' || s.acc.state === 'error') {
      body = `<p class="pi-alert pi-tone-bad">${esc(err?.message ?? 'Unavailable.')}</p>${err?.hint ? `<p class="pi-muted">${esc(err.hint)}</p>` : ''}`;
    } else if (s.acc.state === 'not_signed_in') {
      body = `<p>Sign in with an Autodesk account that is a member of the ACC project. The same sign-in is used by the Seagirt project; tokens stay on the server.</p>
        <a class="pi-btn pi-btn-primary" href="${esc(s.acc.loginUrl)}">Sign in to Autodesk</a>`;
    } else if (!s.mapping || data.projects) {
      body = `<p>Connected (${s.acc.authMode === 'app' ? 'app access' : 'signed in'}). Choose which ACC project holds Project Intelligence.</p>
        ${data.projects ? projectPicker() : `<button type="button" class="pi-btn pi-btn-primary" data-act="discover">Discover ACC projects</button>`}`;
    } else {
      const sync = s.sync;
      body = `<dl class="pi-dl">
          <dt>ACC project</dt><dd><b>${esc(s.mapping.projectName)}</b> ${provenanceChip('USER_CONFIRMED', provenance.USER_CONFIRMED)}</dd>
          <dt>Hub</dt><dd>${esc(s.mapping.hubName)} (${esc(s.mapping.hubRegion ?? '—')})</dd>
          <dt>Access</dt><dd>${s.acc.authMode === 'app' ? 'APS app access (two-legged)' : 'Signed-in Autodesk user'}</dd>
          <dt>Last successful sync</dt><dd>${sync?.lastSuccessfulAt ? `${esc(fmtTime(sync.lastSuccessfulAt))} (${esc(ago(sync.lastSuccessfulAt))})` : 'Never'}</dd>
          ${sync?.lastSuccessfulAt ? `<dt>Read</dt><dd>${sync.files} files in ${sync.foldersWalked} folders${sync.truncated ? ' (stopped at the folder budget)' : ''}${sync.throttled ? ` · ${sync.throttled} ACC capacity refusals waited out` : ''}</dd>` : ''}
        </dl>
        ${sync && !sync.ok && sync.error ? `<p class="pi-alert pi-tone-bad">Last refresh failed ${esc(ago(sync.lastAttemptAt))}: ${esc(sync.error.message)}${sync.error.hint ? ` ${esc(sync.error.hint)}` : ''}</p>` : ''}
        <div class="pi-actions">
          <button type="button" class="pi-btn pi-btn-primary" data-act="sync" ${data.busy ? 'disabled' : ''}>${icon('sync', 18)} ${data.busy === 'sync' ? 'Reading ACC…' : 'Refresh from ACC'}</button>
          <button type="button" class="pi-btn" data-act="remap" ${data.busy ? 'disabled' : ''}>Change project</button>
        </div>`;
    }
    box.innerHTML = `<h2>ACC connection <span class="pi-badge pi-tone-${s.acc.state === 'connected' ? 'ok' : 'warn'}">${esc(s.acc.state.replace(/_/g, ' '))}</span></h2>${body}
      ${data.error ? `<p class="pi-alert pi-tone-bad">${esc(data.error.message)}${data.error.hint ? ` ${esc(data.error.hint)}` : ''}</p>` : ''}`;
  }

  function projectPicker() {
    const rows = data.projects.hubs.flatMap(hub => hub.accessible
      ? hub.projects.map(p => `<label class="pi-radio"><input type="radio" name="pi-project" value="${esc(hub.id)}|${esc(p.id)}" ${p.suggested ? 'checked' : ''}>
          <span><b>${esc(p.name)}</b> <span class="pi-muted">${esc(hub.name)}</span>${p.suggested ? ' <span class="pi-badge pi-badge-muted">matches configured name</span>' : ''}</span></label>`)
      : [`<p class="pi-muted">${esc(hub.name)}: projects could not be read (${esc(hub.error?.code)}).</p>`]).join('');
    return `<div class="pi-picker">${rows}</div><button type="button" class="pi-btn pi-btn-primary" data-act="map">Confirm project</button>`;
  }

  function capsCard() {
    const c = data.capabilities;
    $('.pi-caps').innerHTML = `<h2>ACC capability audit</h2>
      <p class="pi-muted">Read-only probes of which ACC APIs these credentials can use in the mapped project. Runs on request (it spends ACC request quota).</p>
      ${c ? `<p class="pi-muted">Checked ${esc(fmtTime(c.checkedAt))}. ${esc(c.note)}</p>
        <table class="pi-table"><thead><tr><th>Capability</th><th>Needed for</th><th>Result</th><th>Availability</th><th>Detail</th></tr></thead><tbody>
        ${c.probes.map(p => `<tr><td>${esc(p.label)}</td><td>${esc(p.needed)}</td><td><span class="pi-badge pi-tone-${STATUS_TONE[p.status] ?? 'muted'}">${esc(STATUS_LABEL[p.status] ?? p.status)}</span></td><td class="pi-small">${esc(AVAILABILITY[availabilityOf(p)])}<br><span class="pi-muted">${esc(CAUSE[p.cause] ?? '')}</span></td><td class="pi-small">${esc(p.detail)}</td></tr>`).join('')}
        ${(c.notProbed ?? []).map(p => { const np = NOT_PROBED.find(x => x.id === p.id) ?? p; return `<tr><td>${esc(np.label)}</td><td>${esc(np.needed)}</td><td><span class="pi-badge pi-badge-muted">Not probed</span></td><td class="pi-small">${esc(AVAILABILITY[availabilityOf(np)])}</td><td class="pi-small">${esc(np.note)}</td></tr>`; }).join('')}
        </tbody></table>` : ''}
      <div class="pi-actions"><button type="button" class="pi-btn" data-act="audit" ${!app.status?.mapping || data.busy ? 'disabled' : ''}>${data.busy === 'audit' ? 'Probing ACC…' : c ? 'Run audit again' : 'Run capability audit'}</button></div>`;
  }


  function renderAll() { if (disposed) return; accCard(); capsCard(); }

  async function loadData() {
    const s = app.status;
    if (s?.acc.state === 'connected' && s.mapping) {
      data.capabilities = await piRequest('/acc/capabilities').then(r => r.capabilities).catch(() => null);
    }
    renderAll();
  }

  async function run(kind, task) {
    data.busy = kind; data.error = null; renderAll();
    try { await task(); } catch (error) { data.error = error; }
    data.busy = null;
    await app.refreshStatus();
    await loadData();
    onChange();
  }

  host.addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act === 'discover') run('discover', async () => { data.projects = await piRequest('/acc/projects'); });
    if (act === 'map') {
      const value = host.querySelector('input[name="pi-project"]:checked')?.value;
      if (!value) return;
      const [hubId, projectId] = value.split('|');
      run('map', async () => { await piRequest('/acc/mapping', { method: 'PUT', body: { hubId, projectId } }); data.projects = null; await piRequest('/acc/sync', { method: 'POST' }); });
    }
    if (act === 'remap') run('discover', async () => { data.projects = await piRequest('/acc/projects'); });
    if (act === 'sync') run('sync', () => piRequest('/acc/sync', { method: 'POST' }));
    if (act === 'audit') run('audit', async () => { data.capabilities = (await piRequest('/acc/capabilities?refresh=1')).capabilities; });
  });

  renderAll();
  void loadData();
  return { destroy() { disposed = true; } };
}
