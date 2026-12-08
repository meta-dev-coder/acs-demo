/**
 * Administration: Data & Mapping (Connections · Register Imports · Deliverable Mapping · Model Mapping · Data Quality)
 * and Settings. Technical integration detail lives here, never on the management screens.
 */
import { renderRoleMapping } from './roleMapping.js';
import { PI_API, piRequest } from '../ui/api.js';
import { esc, fmtTime, icon } from '../ui/dom.js';
import { createDrawer, day, emptyState, errorState, loadingState, panel, pill, sourceChip, subtabs } from '../ui/components.js';
import { mountAccSetup } from './accSetup.js';
import { renderReconciliation } from './reconciliation.js';
import './views.css';

const TABS = [['connections', 'Connections', 'cloud'], ['imports', 'Register imports', 'upload'], ['deliverables', 'Deliverable mapping', 'link'], ['model', 'Model mapping', 'cube'], ['quality', 'Data quality', 'check'], ['reconciliation', 'Reconciliation', 'clipboard'], ['personas', 'Role mapping', 'person']];
const DELIVERY_TONE = { authorised: 'ok', under_review: 'warn', submitted: 'warn', expected: 'bad', returned: 'bad', superseded: 'unk', authorisation_unknown: 'unk' };
const readFileB64 = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = reject; r.readAsDataURL(file); });

export function mountAdmin({ host, app, provenance }) {
  const params = new URLSearchParams(location.search);
  const st = { tab: TABS.some(t => t[0] === params.get('tab')) ? params.get('tab') : 'connections', data: null, delivery: null, disposed: false, child: null, pending: null };
  const drawer = createDrawer();
  host.innerHTML = `<section class="pi-page adm">
    <header class="pi-pagehead"><div><h1>Data &amp; Mapping</h1><div class="pi-pagehead-meta">Administration · ${esc(app.project?.name ?? '')} · sources, imports, mappings, data quality and reconciliation</div></div></header>
    ${subtabs(TABS, st.tab)}
    <div class="adm-body"></div></section>`;
  const body = host.querySelector('.adm-body');

  async function load() {
    const [data, delivery] = await Promise.all([piRequest('/intel/data'), piRequest('/intel/delivery')]);
    st.data = data; st.delivery = delivery;
  }

  // ---------------------------------------------------------------- tabs
  async function connections() {
    body.innerHTML = `<div class="adm-conn"><div data-acc></div><div data-models>${loadingState()}</div></div>`;
    st.child = mountAccSetup({ host: body.querySelector('[data-acc]'), app, provenance, onChange: () => {} });
    try {
      const [{ models }, fed] = await Promise.all([piRequest('/models'), piRequest('/federation').catch(() => null)]);
      if (st.disposed || st.tab !== 'connections') return;
      body.querySelector('[data-models]').innerHTML = panel({ title: 'BIM models of this project (configured in Project setup)', iconName: 'cube',
        actions: `<button type="button" class="pi-btn pi-btn-sm" data-go="setup">Configure models</button><button type="button" class="pi-btn pi-btn-sm" data-go="models">Open models</button>`,
        body: `<table class="pi-table"><thead><tr><th>Discipline</th><th>File</th><th>ACC version</th><th>Converted</th><th>Elements</th></tr></thead><tbody>
          ${models.map(m => `<tr><td>${esc(m.discipline)}</td><td class="pi-small"><span class="pi-ellipsis" title="${esc(m.fileName)}" style="display:block;max-width:190px">${esc(m.fileName)}</span></td><td>${m.item?.latestVersion ? `V${m.item.latestVersion.versionNumber}` : '—'}</td>
            <td>${m.conversion.state === 'ready' ? pill('ok', 'Ready') : pill(m.conversion.state === 'failed' ? 'bad' : 'unk', m.conversion.state.replace(/_/g, ' '))}</td><td class="num">${m.conversion.diagnostics?.withGeometry?.toLocaleString() ?? '—'}</td></tr>`).join('')}
          </tbody></table>
          ${fed?.checks ? `<p class="pi-small" style="margin:12px 0 4px"><b>Federation:</b> ${pill(fed.status === 'aligned' ? 'ok' : fed.status === 'misaligned' ? 'bad' : 'warn', fed.status)} ${esc(fed.frame?.description ?? '')}</p>
            <details><summary class="pi-small">${fed.checks.length} alignment checks</summary><ul class="pi-list">${fed.checks.map(c => `<li><span><b>${esc(c.label)}</b><br><span class="pi-small pi-muted">${esc(c.detail)}</span></span>${pill(c.status === 'pass' ? 'ok' : c.status === 'fail' ? 'bad' : c.status === 'review' ? 'warn' : 'unk', c.status)}</li>`).join('')}</ul></details>` : ''}` });
    } catch (error) { body.querySelector('[data-models]').innerHTML = errorState(error); }
  }

  function imports() {
    const d = st.data;
    body.innerHTML = `<div class="adm-stack">
      ${panel({ title: `Registers · ${esc(d.project.name)}`, iconName: 'upload', actions: `${d.scenarioLoaded ? '<button type="button" class="pi-btn pi-btn-sm" data-act="remove-demo">Remove synthetic records</button>' : ''}${d.project.fixture ? `<button type="button" class="pi-btn pi-btn-sm" data-act="load-demo" data-fixture="${esc(d.project.fixture)}">${d.scenarioLoaded ? 'Re-import dataset' : 'Load dataset'}</button>` : ''}`,
        bodyCls: 'flush', body: `<table class="pi-table"><thead><tr><th>Register</th><th class="num">Records</th><th>Last import</th><th>Provenance</th><th>Status</th><th></th></tr></thead><tbody>
        ${d.registers.map(r => `<tr><td><div class="pi-cell-2"><span>${esc(r.label)}</span><small class="pi-ellipsis" style="max-width:420px">${esc(r.lastImport ? `${r.lastImport.fileName} · ${r.lastImport.created} new · ${r.lastImport.updated} updated · ${r.lastImport.unchanged} unchanged` : r.description)}</small></div></td>
          <td class="num">${r.records}</td><td class="pi-small">${esc(fmtTime(r.lastImport?.importedAt))}</td><td>${r.lastImport ? sourceChip(r.lastImport.provenance) : '—'}</td>
          <td>${r.status === 'valid' ? pill('ok', 'Valid') : r.status === 'rows_rejected' ? pill('warn', `${r.lastImport.rejected} rejected`) : r.status === 'computed' ? pill('info', `${r.computed} from approved rules`) : pill('unk', 'Not imported')}${r.status === 'valid' && r.computed ? ` ${pill('info', `+${r.computed} from approved rules`)}` : ''}</td>
          <td class="adm-actions"><label class="pi-btn pi-btn-sm">${icon('upload', 15)} Import<input type="file" accept=".xlsx,.csv" data-import="${esc(r.id)}" hidden></label>
            <a class="pi-btn pi-btn-text pi-btn-sm" href="${PI_API}/intel/registers/${esc(r.id)}/template.xlsx">Template</a><a class="pi-btn pi-btn-text pi-btn-sm" href="${PI_API}/intel/registers/${esc(r.id)}/sample.xlsx">Sample</a></td></tr>`).join('')}
        </tbody></table>` })}
      ${panel({ title: 'Import history', iconName: 'event', bodyCls: 'flush', body: d.imports.length ? `<table class="pi-table"><thead><tr><th>When</th><th>Register</th><th>File</th><th>Provenance</th><th class="num">New</th><th class="num">Updated</th><th class="num">Unchanged</th><th class="num">Rejected</th></tr></thead><tbody>
        ${d.imports.slice(0, 12).map(i => `<tr><td class="pi-small">${esc(fmtTime(i.importedAt))}</td><td>${esc(i.register)}</td><td class="pi-small">${esc(i.fileName)}</td><td>${sourceChip(i.provenance)}</td><td class="num">${i.created}</td><td class="num">${i.updated}</td><td class="num">${i.unchanged}</td><td class="num">${i.rejected}</td></tr>`).join('')}</tbody></table>`
        : emptyState({ icon: 'upload', title: 'No imports yet' }) })}
      <p class="pi-small pi-muted">Imports upsert by stable ID: re-importing a register never duplicates records. Nothing is uploaded to ACC.</p></div>`;
  }

  function deliverables() {
    const rows = st.delivery.deliverables;
    const unmatched = st.data.unmatched.accFilesWithoutMidp;
    body.innerHTML = `<div class="adm-split">
      ${panel({ title: 'MIDP ↔ ACC files', iconName: 'link', bodyCls: 'flush pi-panel-scroll', body: `<table class="pi-table"><thead><tr><th>Deliverable</th><th>Delivery status</th><th>ACC file</th><th></th></tr></thead><tbody>
        ${rows.map(d => `<tr id="del-${esc(d.id)}"><td><div class="pi-cell-2"><span><span class="pi-id">${esc(d.id)}</span> ${esc(d.title)}</span><small>${esc(d.discipline)} · ${esc(d.type)}</small></div></td>
          <td>${pill(DELIVERY_TONE[d.state] ?? 'unk', d.label)}</td>
          <td class="pi-small">${d.fileMapping ? `${icon('link', 14)} ${esc(d.fileMapping.itemName)} <span class="pi-muted">V${esc(d.fileMapping.versionNumber ?? '?')}</span>`
            : d.suggestions.map(s => `<div class="adm-sugg"><span class="pi-ellipsis" title="${esc(s.basis)}">${esc(s.name)} <span class="pi-muted">· ${esc(s.confidence)}</span></span><button type="button" class="pi-btn pi-btn-sm" data-map-file="${esc(d.id)}|${esc(s.itemId)}">Confirm</button></div>`).join('') || '<span class="pi-muted">No matching ACC file</span>'}</td>
          <td>${d.fileMapping ? `<button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-unmap-file="${esc(d.id)}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table>` })}
      ${panel({ title: `ACC engineering files without an MIDP entry (${unmatched.length})`, iconName: 'warning', bodyCls: 'pi-panel-scroll', body: unmatched.length ? `<ul class="pi-list">${unmatched.map(f => `<li><span class="pi-ellipsis" title="${esc(f.name)}">${esc(f.name)}</span><span class="pi-small pi-muted">${esc(f.kind)} · ${esc(f.cdeState ?? '')}</span></li>`).join('')}</ul><p class="pi-small pi-muted">Placeholder README notes are excluded.</p>` : emptyState({ icon: 'check', title: 'Every engineering file is mapped' }) })}
      <p class="pi-small pi-muted adm-note">Confirming a mapping links the file to the deliverable; it does not authorise it. Authorisation needs a review approval or a recorded acceptance.</p></div>`;
  }

  function model() {
    const rows = st.data.modelMappings;
    body.innerHTML = panel({ title: 'Activity ↔ IFC elements', iconName: 'cube', actions: '<span class="pi-small pi-muted">Proposals are never highlighted until confirmed.</span>', bodyCls: 'flush', body: `<table class="pi-table"><thead><tr><th>Activity</th><th>Scope (real IFC storeys and classes)</th><th class="num">Elements</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(m => {
        const c = m.confirmed[0], p = m.proposals[0];
        const scope = c ? `${esc(c.code)} · ${esc(c.storeyName ?? 'selected elements')} · ${esc(c.ifcClasses.join(', ') || 'GlobalIds')}` : p ? `${esc(p.code)} · ${esc(p.storeyName)} · ${esc(p.ifcClasses.join(', '))}` : `<span class="pi-muted">${esc(m.reason ?? '')}</span>`;
        return `<tr id="model-${esc(m.activityId)}"><td><div class="pi-cell-2"><span class="pi-id">${esc(m.activityId)}</span><small>${esc(m.name)}</small></div></td>
          <td class="pi-small"><div class="pi-cell-2"><span>${scope}</span>${!c && p ? `<small>${esc(p.basis)}</small>` : ''}</div></td>
          <td class="num">${c ? m.confirmed.reduce((s, x) => s + x.elementCount, 0).toLocaleString() : p ? p.elementCount.toLocaleString() : '—'}</td>
          <td>${c ? (c.stale ? pill('warn', 'Mapped · older version') : pill('ok', 'Mapped', { iconName: 'check' })) : p ? pill('info', 'Proposed') : pill('warn', 'Mapping required')}</td>
          <td class="adm-actions">${c ? `<a class="pi-btn pi-btn-text pi-btn-sm" href="?demo=project-intelligence&section=intelligence&tab=investigation&activity=${esc(m.activityId)}">View</a><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-unmap-model="${esc(m.activityId)}|${esc(c.code)}">Remove</button>`
            : `${p ? `<button type="button" class="pi-btn pi-btn-sm pi-btn-primary" data-review-proposal="${esc(m.activityId)}">Review &amp; confirm</button>` : ''}<button type="button" class="pi-btn pi-btn-sm" data-map-model="${esc(m.activityId)}">Map…</button>`}</td></tr>`;
      }).join('')}</tbody></table>` });
  }

  function quality() {
    const d = st.data;
    const p = d.provenance;
    body.innerHTML = `<div class="adm-quality">
      ${panel({ title: 'Data coverage', iconName: 'clipboard', body: `<ul class="pi-list">${d.coverage.map(c => `<li><span>${esc(c.label)}</span><b>${c.count}${c.of !== undefined ? ` / ${c.of}` : ''}</b>${(c.of !== undefined ? c.count < c.of : !c.count) ? `<span class="pi-text-warn">${icon('warning', 16)}</span>` : `<span class="pi-text-ok">${icon('check', 16)}</span>`}</li>`).join('')}</ul>` })}
      ${panel({ title: 'Source provenance', iconName: 'info', body: `<ul class="pi-list">
        <li><span>${sourceChip('LIVE_ACC')} ACC files (${p.accEngineeringFiles} engineering, ${p.accPlaceholders} placeholder notes)</span><b>${p.accFiles}</b></li>
        <li><span>${sourceChip(app.project?.fixture === 'vtt' || app.project?.fixture === 'riverside' ? 'VTT_SOURCE' : 'ACC_MODEL')} Converted IFC models</span><b>${p.vttModels}</b></li>
        ${Object.entries(p.records).map(([k, v]) => `<li><span>${sourceChip(k)} Register records</span><b>${v}</b></li>`).join('')}
        <li><span>${sourceChip('USER_CONFIRMED')} Confirmed mappings</span><b>${d.coverage.find(c => c.kind === 'fileMapping').count + d.coverage.find(c => c.kind === 'modelMapping').count}</b></li></ul>` })}
      ${panel({ title: 'Unmatched records', iconName: 'warning', body: `<ul class="pi-list">
        <li><span>MIDP deliverables without an ACC file</span><b>${d.unmatched.midpWithoutFile.length}</b><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-subtab="deliverables">Review</button></li>
        <li><span>ACC engineering files without an MIDP entry</span><b>${d.unmatched.accFilesWithoutMidp.length}</b><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-subtab="deliverables">Review</button></li>
        <li><span>Activities without a confirmed model mapping</span><b>${d.unmatched.activitiesWithoutModel.length}</b><button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-subtab="model">Review</button></li></ul>` })}
      ${panel({ title: `Missing data (${d.missingData.length})`, iconName: 'info', bodyCls: 'pi-panel-scroll', body: d.missingData.length ? `<ul class="pi-list">${d.missingData.map(m => `<li><span><b>${esc(m.ref)}</b> <span class="pi-muted">${esc(m.text)}</span></span></li>`).join('')}</ul>` : emptyState({ icon: 'check', title: 'No gaps found' }) })}
    </div>`;
  }

  async function render() {
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === st.tab));
    st.child?.destroy?.(); st.child = null;
    const p = new URLSearchParams(location.search); p.set('tab', st.tab); history.replaceState(null, '', `?${p}`);
    if (st.tab === 'connections') return connections();
    if (st.tab === 'reconciliation') return renderReconciliation(body, { app, drawer });
    if (st.tab === 'personas') return renderRoleMapping(body, { app });
    body.innerHTML = loadingState();
    try { await load(); } catch (error) { body.innerHTML = errorState(error); return; }
    if (st.disposed) return;
    ({ imports, deliverables, model, quality })[st.tab]();
    const focus = new URLSearchParams(location.search).get('focus');
    if (focus) { const row = body.querySelector(`#${CSS.escape(focus)}`); row?.scrollIntoView({ block: 'center' }); row?.classList.add('selected'); }
  }

  // ---------------------------------------------------------------- actions
  async function preview(registerId, file) {
    const contentBase64 = await readFileB64(file);
    let result;
    try { result = (await piRequest(`/intel/registers/${registerId}/preview`, { method: 'POST', body: { fileName: file.name, contentBase64 } })).preview; } catch (error) {
      drawer.open({ title: 'Import failed', body: `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>` }); return;
    }
    st.pending = { registerId, file: { fileName: file.name, contentBase64 } };
    const ok = !result.fileErrors.length;
    const el = drawer.open({ title: `Import preview · ${result.label}`, subtitle: result.fileName, width: 560, body: `
      <div class="pi-row" style="margin-bottom:10px">Provenance ${sourceChip(result.provenance)}</div>
      <ul class="pi-list"><li><span>Rows read</span><b>${result.rows}</b></li><li><span>New records</span><b>${result.changes.created}</b></li><li><span>Updated records</span><b>${result.changes.updated}</b></li>
        <li><span>Unchanged (no duplicate created)</span><b>${result.changes.unchanged}</b></li><li><span>Rejected rows</span><b class="${result.rejected ? 'pi-text-bad' : ''}">${result.rejected}</b></li></ul>
      ${result.fileErrors.map(e => `<p class="pi-alert pi-tone-bad">${esc(e)}</p>`).join('')}${result.warnings.map(w => `<p class="pi-small pi-muted">${esc(w)}</p>`).join('')}
      ${result.errors.length ? `<h4>Problems</h4><table class="pi-table"><thead><tr><th>Row</th><th>Column</th><th>Problem</th></tr></thead><tbody>${result.errors.slice(0, 100).map(e => `<tr><td>${e.row}</td><td>${esc(e.column)}</td><td class="pi-small">${esc(e.message)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${ok ? `${result.rejected ? '<label class="pi-check" style="margin-top:12px"><input type="checkbox" data-ctl="partial"> Import the valid rows only</label>' : ''}
        <div class="pi-actions"><button type="button" class="pi-btn pi-btn-primary" data-act="commit-import" ${result.rejected ? 'disabled' : ''}>Import ${result.valid} rows</button></div>` : ''}` });
    el.querySelector('[data-ctl="partial"]')?.addEventListener('change', e => { el.querySelector('[data-act="commit-import"]').disabled = !e.target.checked; });
    el.querySelector('[data-act="commit-import"]')?.addEventListener('click', async e => {
      e.target.disabled = true;
      try { await piRequest(`/intel/registers/${st.pending.registerId}/import`, { method: 'POST', body: { ...st.pending.file, acceptPartial: Boolean(el.querySelector('[data-ctl="partial"]')?.checked) } }); } catch (error) {
        el.querySelector('.pi-drawer-body').insertAdjacentHTML('afterbegin', `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>`); return;
      }
      drawer.close(); await render();
    });
  }

  /**
   * A proposed mapping is shown in full (model and version, IFC storey, element types with counts, total, basis) and
   * saved only when the user confirms it here. Until then nothing is highlighted for the activity.
   */
  function reviewProposal(activityId) {
    const row = st.data.modelMappings.find(m => m.activityId === activityId);
    const p = row?.proposals[0];
    if (!p) return;
    const el = drawer.open({ title: `Confirm model mapping · ${activityId}`, subtitle: `${row.name} · ${row.discipline} · schedule level ${row.storey}`, width: 520, body: `
      <p class="pi-alert pi-tone-info">This is a proposal. Nothing is highlighted for ${esc(activityId)} until you confirm it.</p>
      <dl class="pi-dl adm-review">
        <dt>Model</dt><dd><b>${esc(p.code)}</b> · ${esc(p.discipline ?? '')}${p.versionNumber ? ` · version V${esc(p.versionNumber)}` : ''}</dd>
        <dt>IFC storey</dt><dd><b>${esc(p.storeyName)}</b>${p.elevation !== null && p.elevation !== undefined ? ` (+${Number(p.elevation).toFixed(2)} m)` : ''}</dd>
        <dt>Element types</dt><dd><ul class="adm-types">${p.ifcClasses.map(c => `<li><span>${esc(c)}</span><b>${(p.classCounts?.[c] ?? 0).toLocaleString()}</b></li>`).join('')}</ul></dd>
        <dt>Elements</dt><dd><b data-review="count">${p.elementCount.toLocaleString()}</b> real IFC elements</dd>
        <dt>Basis</dt><dd class="pi-small">${esc(p.basis)}</dd></dl>
      <p class="pi-small pi-muted">Confirming stores exactly these elements against this model version, with your confirmation. If the model is updated, the mapping is flagged for review. Every "View on model" for ${esc(activityId)} then highlights these elements only.</p>
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-primary" data-act="confirm-proposal">${icon('check', 16)} Confirm mapping</button><button type="button" class="pi-btn" data-act="adjust-proposal">Adjust…</button><button type="button" class="pi-btn pi-btn-text" data-act="cancel-proposal">Cancel</button></div>` });
    el.querySelector('[data-act="cancel-proposal"]').onclick = () => drawer.close();
    el.querySelector('[data-act="adjust-proposal"]').onclick = () => { drawer.close(); void mapModelDialog(activityId); };
    el.querySelector('[data-act="confirm-proposal"]').onclick = async e => {
      e.currentTarget.disabled = true;
      try { await piRequest(`/intel/model-mappings/${encodeURIComponent(activityId)}`, { method: 'PUT', body: { code: p.code, storeyGlobalId: p.storeyGlobalId, ifcClasses: p.ifcClasses, basis: p.basis } }); } catch (error) {
        el.querySelector('.pi-drawer-body').insertAdjacentHTML('afterbegin', `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>`); e.currentTarget.disabled = false; return;
      }
      drawer.close(); await render();
    };
  }

  async function mapModelDialog(activityId) {
    let catalog;
    try { catalog = (await piRequest('/intel/model-catalog')).models; } catch (error) { drawer.open({ title: 'Model mapping', body: errorState(error) }); return; }
    const row = st.data.modelMappings.find(m => m.activityId === activityId);
    const proposal = row?.proposals[0];
    const el = drawer.open({ title: `Map ${activityId} to the model`, subtitle: `${row?.name ?? ''} · ${row?.discipline ?? ''} · scenario ${row?.storey ?? ''}`, body: `
      <label class="pi-field">Model<select data-mm="code">${catalog.map(m => `<option value="${esc(m.code)}" ${proposal?.code === m.code ? 'selected' : ''}>${esc(m.code)} · ${esc(m.discipline)} (V${esc(m.versionNumber)})</option>`).join('')}</select></label>
      <label class="pi-field">IFC storey (as named in the model)<select data-mm="storey"></select></label>
      <div class="pi-field">IFC classes on that storey<div class="adm-classes" data-mm="classes"></div></div>
      <label class="pi-field">Individual IFC GlobalIds (optional, one per line)<textarea data-mm="guids" rows="3"></textarea></label>
      <p class="pi-small" data-mm="count"></p>
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-primary" data-mm="save">Confirm mapping</button></div>
      <p class="pi-small pi-muted">Only real elements of the converted models can be selected; the server rejects unknown storeys, classes and GlobalIds.</p>` });
    const $m = sel => el.querySelector(sel);
    const current = () => catalog.find(m => m.code === $m('[data-mm="code"]').value);
    const count = () => {
      const storey = current().storeys.find(s => s.globalId === $m('[data-mm="storey"]').value);
      const picked = [...el.querySelectorAll('[data-mm="classes"] input:checked')].map(i => i.value);
      $m('[data-mm="count"]').textContent = storey ? `${picked.reduce((s, k) => s + (storey.classCounts[k] ?? 0), 0).toLocaleString()} elements selected by storey and class.` : 'Choose a storey to see the element count.';
    };
    const classes = () => {
      const model = current();
      const storey = model.storeys.find(s => s.globalId === $m('[data-mm="storey"]').value);
      const counts = storey ? storey.classCounts : model.storeys.reduce((acc, s) => { for (const [k, v] of Object.entries(s.classCounts)) acc[k] = (acc[k] ?? 0) + v; return acc; }, {});
      const pre = new Set(proposal?.code === model.code ? proposal.ifcClasses : []);
      $m('[data-mm="classes"]').innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<label class="pi-check"><input type="checkbox" value="${esc(k)}" ${pre.has(k) ? 'checked' : ''}> ${esc(k)} <span class="pi-muted">${v}</span></label>`).join('');
      count();
    };
    const fill = () => {
      const model = current();
      const pre = proposal?.code === model.code ? proposal.storeyGlobalId : '';
      $m('[data-mm="storey"]').innerHTML = `<option value="">(any storey)</option>${model.storeys.map(s => `<option value="${esc(s.globalId)}" ${s.globalId === pre ? 'selected' : ''}>${esc(s.name)}${s.elevation !== null ? ` (+${s.elevation.toFixed(2)} m)` : ''} · ${s.elementCount}</option>`).join('')}`;
      classes();
    };
    $m('[data-mm="code"]').onchange = fill; $m('[data-mm="storey"]').onchange = classes; $m('[data-mm="classes"]').onchange = count;
    fill();
    $m('[data-mm="save"]').onclick = async () => {
      const payload = { code: $m('[data-mm="code"]').value, storeyGlobalId: $m('[data-mm="storey"]').value || null,
        ifcClasses: [...el.querySelectorAll('[data-mm="classes"] input:checked')].map(i => i.value), globalIds: $m('[data-mm="guids"]').value.split(/\s+/).filter(Boolean) };
      try { await piRequest(`/intel/model-mappings/${encodeURIComponent(activityId)}`, { method: 'PUT', body: payload }); } catch (error) {
        $m('[data-mm="count"]').innerHTML = `<span class="pi-text-bad">${esc(error.message)}</span>`; return;
      }
      drawer.close(); await render();
    };
  }

  host.addEventListener('click', async event => {
    const t = event.target.closest('button, a');
    if (!t) return;
    if (t.dataset.subtab) { st.tab = t.dataset.subtab; const p = new URLSearchParams(location.search); p.delete('focus'); history.replaceState(null, '', `?${p}`); return render(); }
    if (t.dataset.go) return app.go(t.dataset.go);
    const run = async fn => { t.disabled = true; try { await fn(); } catch (error) { drawer.open({ title: 'Action failed', body: `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>` }); t.disabled = false; return; } await render(); };
    if (t.dataset.mapFile) { const [id, itemId] = t.dataset.mapFile.split('|'); return run(() => piRequest(`/intel/file-mappings/${encodeURIComponent(id)}`, { method: 'PUT', body: { itemId } })); }
    if (t.dataset.unmapFile) return run(() => piRequest(`/intel/file-mappings/${encodeURIComponent(t.dataset.unmapFile)}`, { method: 'DELETE' }));
    if (t.dataset.unmapModel) { const [a, c] = t.dataset.unmapModel.split('|'); return run(() => piRequest(`/intel/model-mappings/${encodeURIComponent(a)}/${c}`, { method: 'DELETE' })); }
    if (t.dataset.mapModel) return void mapModelDialog(t.dataset.mapModel);
    if (t.dataset.reviewProposal) return reviewProposal(t.dataset.reviewProposal);
    if (t.dataset.act === 'load-demo') return run(() => piRequest(`/intel/fixtures/${encodeURIComponent(t.dataset.fixture)}/load`, { method: 'POST' }));
    if (t.dataset.act === 'remove-demo' && confirm('Remove every synthetic record of this project? Imported registers with other provenance and ACC data are kept.')) return run(() => piRequest('/intel/scenario', { method: 'DELETE' }));
  });
  host.addEventListener('change', async event => {
    const t = event.target;
    if (t.dataset.import && t.files?.[0]) { await preview(t.dataset.import, t.files[0]); t.value = ''; }
  });

  void render();
  return { destroy() { st.disposed = true; st.child?.destroy?.(); drawer.close(); } };
}
