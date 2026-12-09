/**
 * Models & Documents: the BIM viewer workspace (collapsible model tree, large viewer, level selector, contextual
 * element properties) and the ACC document browser with version history. The viewer is the shared instance, so
 * opening this page after the Overview does not download or rebuild the models.
 */
import { contentUrl, piRequest } from '../ui/api.js';
import { ago, esc, fmtBytes, fmtTime, icon } from '../ui/dom.js';
import { createDrawer, emptyState, errorState, loadingState, pill, sourceChip, subtabs } from '../ui/components.js';
import { mountViewerPanel } from '../ui/viewerPanel.js';
import { createInvestigationModal } from '../ui/investigationModal.js';
import { mountEquipment } from './equipment.js';
import { onViewerProgress, sharedViewer } from '../viewer/sharedViewer.js';
import { colorOf, labelOf } from '../viewer/federatedViewer.js';
import './views.css';

const INLINE_VIEWABLE = new Set(['pdf', 'txt', 'png', 'jpg', 'jpeg']);

export function mountModels(ctx) {
  const { host } = ctx;
  const tab = ['documents', 'equipment'].includes(new URLSearchParams(location.search).get('tab')) ? new URLSearchParams(location.search).get('tab') : 'model';
  host.innerHTML = `<section class="pi-page pi-page-fill mdl">
    <header class="pi-pagehead"><div><h1>Models &amp; Documents</h1><div class="pi-pagehead-meta">${esc(ctx.app?.project?.acc?.projectName ? `${ctx.app.project.acc.projectName}${ctx.app.project.acc.mock && !/MOCK ACC/.test(ctx.app.project.acc.projectName) ? ' (MOCK ACC)' : ''} · read from ACC` : 'read from ACC')}</div></div></header>
    ${subtabs([['model', 'Federated model', 'cube'], ['documents', 'Documents', 'folder'], ['equipment', 'Equipment', 'settings']], tab)}
    <div class="mdl-body"></div></section>`;
  const body = host.querySelector('.mdl-body');
  // Documents and Equipment stay mounted while another tab is shown (their results, filters and scroll are kept; no
  // re-fetch, no loading screen). The Federated Model is mounted when shown: it attaches the shared viewer, whose models
  // stay loaded, and the hidden tabs release it first.
  const panes = new Map();
  let current = null;
  const show = which => {
    if (current === which && panes.has(which)) return;
    const prev = current ? panes.get(current) : null;
    if (prev) { if (current === 'model') { prev.view.destroy?.(); prev.el.remove(); panes.delete(current); } else { prev.view.hide?.(); prev.el.hidden = true; } }
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === which));
    const p = new URLSearchParams(location.search); p.set('tab', which); history.replaceState(null, '', `?${p}`);
    current = which;
    const kept = panes.get(which);
    if (kept) { kept.el.hidden = false; kept.view.show?.(); return; }
    const el = document.createElement('div');
    el.className = `mdl-pane mdl-pane-${which}`;
    body.append(el);
    const view = which === 'model' ? mountModelTab({ ...ctx, host: el }) : which === 'equipment' ? mountEquipment({ ...ctx, host: el }) : mountDocumentsTab({ ...ctx, host: el });
    panes.set(which, { el, view });
  };
  host.addEventListener('click', event => { const t = event.target.closest('[data-subtab]'); if (t) show(t.dataset.subtab); });
  show(tab);
  return { destroy() { for (const { view } of panes.values()) view.destroy?.(); panes.clear(); } };
}

// ------------------------------------------------------------------------------------------------ model
function mountModelTab({ host, app }) {
  // the model is the primary content: the model tree is collapsible (collapsed by default, remembered), floors are a compact menu
  const treeOpen = localStorage.getItem('pi.mdl.tree') === 'open';
  host.innerHTML = `<div class="mdl-ws ${treeOpen ? '' : 'tree-collapsed'}">
    <aside class="pi-panel mdl-tree"><header class="pi-panel-head"><h2>Models</h2><div class="pi-panel-actions"><button type="button" class="pi-icon-btn" data-act="collapse-tree" title="Hide model tree" aria-label="Hide model tree">${icon('menu', 18)}</button></div></header>
      <div class="pi-panel-body pi-panel-scroll" data-tree>${loadingState('Reading models…')}</div></aside>
    <button type="button" class="pi-btn pi-btn-sm mdl-tree-open" data-act="collapse-tree">${icon('layers', 16)} Models</button>
    <section class="pi-panel mdl-stage"><div class="pi-panel-body mdl-viewer"></div></section>
  </div>`;
  const $ = sel => host.querySelector(sel);
  const drawer = createDrawer();
  const st = { models: [], federation: null, disposed: false, colorMode: 'mep' };
  const panel = mountViewerPanel($('.mdl-viewer'), { levels: true, levelsOpen: false, onInspect: sel => openProperties(sel) });
  // Fit the visible models when the canvas changes size (first layout, panels opening or closing), until the user moves
  // the camera: then only the canvas is resized and their view is kept.
  const stageEl = $('.mdl-stage');
  let userMoved = false;
  for (const ev of ['pointerdown', 'wheel']) stageEl.addEventListener(ev, e => { if (e.target.closest('canvas')) userMoved = true; }, { passive: true });
  let fitTimer = null;
  const ro = new ResizeObserver(() => { clearTimeout(fitTimer); fitTimer = setTimeout(() => { const v = panel.viewer; if (!v || st.disposed) return; v.viewer.resize(); if (!userMoved && !new URLSearchParams(location.search).get('show') && !new URLSearchParams(location.search).get('highlight')) v.fitView(); }, 80); });
  ro.observe(stageEl);

  function tree() {
    const viewer = panel.viewer;
    const loaded = viewer?.models();
    const progress = sharedViewer().progress;
    $('[data-tree]').innerHTML = `
      <p class="pi-section-title">Disciplines</p>
      <ul class="mdl-models">${st.models.map(m => {
        const entry = loaded?.get(m.code);
        const c = m.conversion;
        const p = progress.get(m.code);
        const state = c.state !== 'ready' ? (c.state === 'running' ? `Converting · ${c.phase}` : c.state === 'failed' ? 'Conversion failed' : m.status !== 'found' ? `Not in ACC (${m.status})` : 'Not converted')
          : !entry ? 'Waiting' : p?.phase === 'download' ? `Loading ${p.total ? Math.round((p.received / p.total) * 100) : '…'}%` : `${c.diagnostics?.withGeometry?.toLocaleString() ?? ''} elements · V${c.versionNumber}`;
        const onDemand = entry ? [...entry.parts.values()].filter(x => x.onDemand) : [];
        return `<li class="${entry?.visible === false ? 'off' : ''}">
          <label class="pi-check"><input type="checkbox" data-vis="${esc(m.code)}" ${entry?.visible !== false ? 'checked' : ''} ${entry ? '' : 'disabled'}>
            <i class="mdl-sw" style="background:${colorOf(m)}"></i><b>${esc(m.name && m.name !== m.fileName ? m.name : labelOf(m))}</b></label>
          <button type="button" class="pi-btn pi-btn-text pi-btn-sm" data-isolate="${esc(m.code)}" ${entry ? '' : 'disabled'}>Isolate</button>
          <small>${esc(state)}</small>
          ${onDemand.filter(x => !x.model).map(x => `<button type="button" class="pi-link mdl-part" data-part="${esc(m.code)}|${esc(x.id)}" ${x.state === 'loading' ? 'disabled' : ''} title="Large download (${esc(fmtBytes(x.bytes))}); needs a capable machine">${x.state === 'loading' ? 'Loading…' : `+ ${esc(x.label)} · ${esc(fmtBytes(x.bytes))}`}</button>`).join('')}
          ${m.status === 'found' && ['not_converted', 'failed'].includes(c.state) ? `<button type="button" class="pi-btn pi-btn-sm" data-prepare="${esc(m.code)}">Convert from ACC</button>` : ''}
        </li>`;
      }).join('')}</ul>
      <button type="button" class="pi-btn pi-btn-sm" data-act="show-all">Show all</button>
      <p class="pi-section-title" style="margin-top:18px">Display</p>
      <label class="pi-field">Colours<select data-ctl="colour"><option value="mep" ${st.colorMode === 'mep' ? 'selected' : ''}>Services by discipline</option><option value="ifc" ${st.colorMode === 'ifc' ? 'selected' : ''}>IFC materials</option><option value="discipline" ${st.colorMode === 'discipline' ? 'selected' : ''}>Every model by discipline</option></select></label>
      <label class="pi-check"><input type="checkbox" data-ctl="spaces"> Show spaces, openings and survey markers</label>
      <p class="pi-section-title" style="margin-top:18px">Coordination frame</p>
      <p class="pi-small">${st.federation ? `${pill(st.federation.status === 'aligned' ? 'ok' : 'warn', st.federation.status)} ${st.federation.checks.filter(c => c.status === 'pass').length} of ${st.federation.checks.length} checks pass` : '—'}</p>
      <p class="pi-small pi-muted">IFC engineering coordinates as authored; one shared frame, no model centred on its own. No geographic position is claimed.</p>
      <p class="pi-section-title" style="margin-top:18px">Floors</p>
      <p class="pi-small pi-muted">The floor menu lists the models' own storeys. A floor name in another model (e.g. 02_Kerros for Level 2) is matched only by equal IFC elevation; floor aliases proposed from documents are not confirmed and are not applied.</p>
      <p class="pi-small"><button type="button" class="pi-link" data-go-conn>Alignment details</button></p>`;
  }

  function openProperties(sel) {
    if (!sel) return;
    const e = sel.element;
    const psets = e?.properties ?? {};
    const src = sel.source ?? {};
    const el = drawer.open({ title: e?.name ?? sel.globalId, subtitle: `${e?.ifcClass ?? ''} · ${labelOf({ code: sel.code, discipline: sel.discipline })}`, body: `
      <div class="pi-row" style="margin-bottom:12px">${sourceChip(ctx.app?.project?.fixture === 'vtt' || ctx.app?.project?.fixture === 'riverside' ? 'VTT_SOURCE' : ctx.app?.project?.acc?.mock ? 'MOCK_ACC' : 'ACC_MODEL')}</div>
      <dl class="pi-dl"><dt>IFC GlobalId</dt><dd class="pi-mono">${esc(sel.globalId)}</dd><dt>Entity</dt><dd>${esc(e?.ifcClass ?? '—')}${e?.predefinedType && e.predefinedType !== 'NOTDEFINED' ? ` · ${esc(e.predefinedType)}` : ''}</dd>
        ${e?.objectType ? `<dt>Type</dt><dd>${esc(e.objectType)}</dd>` : ''}${e?.tag ? `<dt>Tag</dt><dd class="pi-mono">${esc(e.tag)}</dd>` : ''}
        <dt>Storey</dt><dd>${sel.storey ? `${esc(sel.storey.name)}${sel.storey.elevation !== null ? ` (+${sel.storey.elevation.toFixed(2)} m)` : ''}` : '<span class="pi-muted">Not stated in the IFC</span>'}</dd>
        <dt>Source file</dt><dd>${esc(src.fileName ?? '—')}<br><span class="pi-small pi-muted">ACC V${esc(src.versionNumber ?? '?')} · ${esc(fmtTime(src.createTime))}</span></dd>
        <dt>Authorised revision</dt><dd>${pill('unk', 'Unknown')}</dd></dl>
      <div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-zoom-sel>${icon('zoom', 16)} Zoom to element</button>${src.webViewUrl ? `<a class="pi-btn pi-btn-sm" href="${esc(src.webViewUrl)}" target="_blank" rel="noopener noreferrer">${icon('open', 16)} Open file in ACC</a>` : ''}</div>
      <h4>Property sets</h4>
      ${!e ? '<p class="pi-muted">Loading…</p>' : Object.keys(psets).length ? Object.entries(psets).map(([name, props], i) => `<details ${i === 0 ? 'open' : ''}><summary><b>${esc(name)}</b> <span class="pi-muted">(${Object.keys(props).length})</span></summary>
        <dl class="pi-dl pi-dl-tight">${Object.entries(props).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v === null ? '—' : typeof v === 'object' ? JSON.stringify(v) : v)}</dd>`).join('')}</dl></details>`).join('') : '<p class="pi-muted">No property sets.</p>'}` });
    el.querySelector('[data-zoom-sel]').onclick = () => { panel.viewer?.zoomToSelected(); drawer.close(); };
  }

  /** Elements of a coordination issue or an audit finding (?show=issue:CL-042 · auditFinding:AF-108). */
  async function applyShow(show) {
    const [kind, id] = show.split(':');
    const res = await piRequest(`/intel/highlight/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`).catch(error => ({ error }));
    if (res.error || !res.available) { panel.setHighlight(null, { required: true, requiredText: res.error?.message ?? `${id}: no elements to show for this project.` }); return; }
    const count = Object.values(res.models).reduce((n, g) => n + g.length, 0);
    const pipingModel = res.needsPiping ? [...(panel.viewer?.models().values() ?? [])].find(e => e.parts?.get('piping')) : null;
    const piping = pipingModel?.parts.get('piping');
    const needLoad = piping && !piping.model;
    panel.setHighlight(res.models, { label: `<b>${esc(res.label)}</b> · ${count.toLocaleString()} element${count === 1 ? '' : 's'}${res.stale?.length ? ' · <span class="pi-text-warn">potentially stale</span>' : ''}
      ${needLoad ? ` · <button type="button" class="pi-link" data-part="${esc(pipingModel?.code ?? '')}|piping">Load piping to see the pipe</button>` : ''} <button type="button" class="pi-link" data-act="clear-highlight">Clear</button>` });
    // A clash is a few elements: frame its point closely and cut just above it, so the ceiling does not hide it.
    if (res.box && panel.viewer) { panel.viewer.setSection(true, res.box.max[2] + 0.4); panel.viewer.fitView({ box: res.box, pitch: -52, azimuth: 30 }); }
  }

  async function applyHighlight() {
    const show = new URLSearchParams(location.search).get('show');
    if (show) return applyShow(show);
    const activityId = new URLSearchParams(location.search).get('highlight');
    if (!activityId) return;
    const res = await piRequest(`/intel/model-mappings/${encodeURIComponent(activityId)}/elements`).catch(() => null);
    if (!res || res.status !== 'mapped') {
      panel.setHighlight(null, { required: true, requiredText: `${activityId} has no confirmed link to IFC elements, so nothing is highlighted.` });
      return;
    }
    const summary = Object.entries(res.models).map(([code, m]) => `${code}${m.storey ? ` ${m.storey.name}` : ''}: ${m.globalIds.length.toLocaleString()} elements${m.stale ? ' (older model version)' : ''}`).join(' · ');
    panel.setHighlight(Object.fromEntries(Object.entries(res.models).map(([code, m]) => [code, m.globalIds])),
      { label: `<b>${esc(activityId)}</b> confirmed mapping · ${esc(summary)} <button type="button" class="pi-link" data-act="clear-highlight">Clear</button>` });
  }

  const unsub = onViewerProgress(() => { if (!st.disposed && st.models.length) tree(); });
  (async () => {
    try {
      const [{ models }, fed] = await Promise.all([piRequest('/models'), piRequest('/federation').catch(() => null)]);
      st.models = models; st.federation = fed;
      tree();
      await panel.ready;
      if (st.disposed) return;
      tree();
      await applyHighlight();
    } catch (error) { if (!st.models.length) $('[data-tree]').innerHTML = errorState(error); else tree(); }
  })();

  host.addEventListener('click', async event => {
    const t = event.target.closest('button, a');
    if (!t) return;
    const v = panel.viewer;
    if (t.dataset.isolate) { panel.isolate(t.dataset.isolate); tree(); }
    if (t.dataset.act === 'show-all') { panel.isolate('all'); tree(); }
    if (t.dataset.act === 'collapse-tree') { const ws = host.querySelector('.mdl-ws'); ws.classList.toggle('tree-collapsed'); try { localStorage.setItem('pi.mdl.tree', ws.classList.contains('tree-collapsed') ? 'closed' : 'open'); } catch { /* not kept */ } }
    if (t.dataset.act === 'clear-highlight') { panel.setHighlight(null); const p = new URLSearchParams(location.search); p.delete('highlight'); p.delete('show'); history.replaceState(null, '', `?${p}`); }
    if (t.dataset.part && v) { const [code, part] = t.dataset.part.split('|'); t.disabled = true; await v.loadPart(code, part); tree(); if (new URLSearchParams(location.search).get('show')) void applyHighlight(); }
    if (t.dataset.goConn !== undefined) ctx.app.go('data', { tab: 'connections' });
    if (t.dataset.prepare) {
      t.disabled = true;
      try { await piRequest(`/models/${t.dataset.prepare}/prepare`, { method: 'POST' }); } catch (error) { drawer.open({ title: 'Conversion failed to start', body: `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>` }); return; }
      drawer.open({ title: 'Conversion started', body: '<p>The model is being downloaded from ACC and converted on the server. Reload the page when it finishes to show it.</p><div class="pi-actions"><button type="button" class="pi-btn pi-btn-primary" data-reload>Reload</button></div>' })
        .querySelector('[data-reload]').onclick = () => location.reload();
    }
  });
  host.addEventListener('change', event => {
    const t = event.target, v = panel.viewer;
    if (!v) return;
    if (t.dataset.vis) { v.setVisible(t.dataset.vis, t.checked); tree(); }
    if (t.dataset.ctl === 'colour') { st.colorMode = t.value; v.setColorMode(t.value); }
    if (t.dataset.ctl === 'spaces') v.setShowSpaces(t.checked);
  });
  return { destroy() { st.disposed = true; ro.disconnect(); clearTimeout(fitTimer); unsub(); panel.destroy(); drawer.close(); } };
}

// ------------------------------------------------------------------------------------------------ documents
/**
 * Documents: a full-width, searchable register of the project's ACC files with what has been done with each (available
 * in ACC, parsed, indexed, pending, failed, unsupported). Details in the shared investigation modal: overview, versions
 * (read from ACC on request), related records and source evidence. A file in ACC is never shown as accepted.
 */
const READABLE_FORMATS = new Set(['pdf', 'docx', 'xlsx', 'xls', 'csv', 'txt']);
const PROC = { indexed: ['ok', 'Parsed · indexed'], parsed: ['info', 'Parsed · text only'], pending: ['warn', 'Processing pending'], failed: ['bad', 'Processing failed'], model: ['info', 'Model · converted for the viewer'], available: ['unk', 'Available in ACC · not read'], unsupported: ['unk', 'Unsupported format'] };
function mountDocumentsTab({ host, app }) {
  host.innerHTML = `<section class="pi-panel rq-reg doc-reg"><header class="pi-panel-head rq-reg-head"><h2>Documents <span class="pi-muted pi-small" data-count></span></h2>
      <div class="pi-filterbar" data-filters></div><span class="pi-small pi-muted" data-read></span></header><div class="pi-panel-body flush" data-rows>${loadingState()}</div></section>`;
  const $ = sel => host.querySelector(sel);
  const drawer = createDrawer();
  const st = { inventory: null, kg: null, f: { ph: '1' }, disposed: false, modal: null };
  const procOf = i => {
    const d = st.kg?.documents?.find(x => x.doc_id === i.itemId);
    if (d) return d.status === 'failed' || d.error ? 'failed' : (d.stats?.facts ?? 0) > 0 ? 'indexed' : 'parsed';
    if (st.kg?.pending?.some(x => x.docId === i.itemId)) return 'pending';
    if (/^(ifc|rvt|nwd|nwc)$/i.test(i.extension ?? '')) return 'model';
    return READABLE_FORMATS.has(String(i.extension ?? '').toLowerCase()) ? 'available' : 'unsupported';
  };
  const folderOf = i => i.folderPath.slice(1).join(' / ');
  function rows() {
    const f = st.f, all = st.inventory.items;
    const items = all.filter(i => (!f.ph || i.kind !== 'Placeholder note') && (!f.q || `${i.name} ${folderOf(i)} ${i.kind}`.toLowerCase().includes(f.q.toLowerCase())) && (!f.folder || folderOf(i).startsWith(f.folder))
      && (!f.disc || (i.discipline ?? 'Not stated') === f.disc) && (!f.type || String(i.extension).toLowerCase() === f.type) && (!f.proc || procOf(i) === f.proc));
    const opt = (k, vals, label, lab = v => v) => `<select data-df="${k}" aria-label="${label}"><option value="">${label}</option>${[...new Set(vals.filter(Boolean))].sort().map(v => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(lab(v))}</option>`).join('')}</select>`;
    $('[data-count]').textContent = `${items.length} of ${all.length}`;
    $('[data-filters]').innerHTML = `<input class="pi-input eq-q" data-df="q" value="${esc(f.q ?? '')}" placeholder="Search name, folder, kind" aria-label="Search documents">${opt('folder', all.map(i => i.folderPath[1]), 'All folders')}${opt('disc', all.map(i => i.discipline ?? 'Not stated'), 'All disciplines')}${opt('type', all.map(i => String(i.extension ?? '').toLowerCase()), 'All file types', v => v.toUpperCase())}${opt('proc', all.map(procOf), 'Any processing state', v => PROC[v]?.[1] ?? v)}
      <label class="pi-check pi-small"><input type="checkbox" data-df="ph" ${f.ph ? 'checked' : ''}> Hide placeholder notes</label>`;
    $('[data-rows]').innerHTML = items.length ? `<table class="pi-table rq-table"><thead><tr><th>Document</th><th>Discipline</th><th>File type</th><th>Current version</th><th>Last modified</th><th>Source</th><th>Processing</th><th>Related records</th><th></th></tr></thead><tbody>
      ${items.map(i => { const d = st.kg?.documents?.find(x => x.doc_id === i.itemId); return `<tr class="rq-row" data-item="${esc(i.itemId)}" tabindex="0"><td><b class="pi-ellipsis doc-name" title="${esc(i.name)}">${esc(i.name)}</b><br><span class="pi-small pi-muted">${esc(folderOf(i))} · ${esc(i.kind)}</span></td><td class="pi-small">${esc(i.discipline ?? '—')}</td>
        <td class="pi-small">${esc(String(i.extension ?? '').toUpperCase())}</td><td class="pi-small">V${esc(i.latestVersion?.versionNumber ?? '?')}${i.cdeState ? `<br><span class="pi-muted">${esc(i.cdeState)}</span>` : ''}</td><td class="pi-small">${esc(fmtTime(i.latestVersion?.lastModifiedTime ?? i.latestVersion?.createTime))}</td>
        <td class="pi-small">${i.provenance === 'MOCK_ACC' ? 'MOCK ACC' : 'ACC'}</td><td>${pill(...PROC[procOf(i)])}</td><td class="pi-small">${d?.stats?.facts ? `${d.stats.facts} extracted fact${d.stats.facts === 1 ? '' : 's'}` : '<span class="pi-muted">none established</span>'}</td>
        <td><button type="button" class="pi-btn pi-btn-sm" data-item="${esc(i.itemId)}">View</button></td></tr>`; }).join('')}</tbody></table>`
      : emptyState({ icon: 'folder', title: 'No document matches these filters' });
  }
  function open(item, tab = 'overview') {
    const v = item.latestVersion, d = st.kg?.documents?.find(x => x.doc_id === item.itemId), proc = procOf(item);
    if (!st.modal) st.modal = createInvestigationModal({ label: 'Document', onClick: e => { void modalClick(e); } });
    const tabs = [['overview', 'Overview'], ['versions', 'Versions'], ['related', 'Related records'], ['evidence', 'Source evidence']];
    st.item = item; st.tab = tab;
    st.modal.render({ head: `<span class="ws-ic">${icon('folder', 20)}</span><div class="im-title"><b>${esc(item.name)}</b><span class="pi-small pi-muted">${esc(item.kind)} · ${esc(folderOf(item))}</span></div>${pill(...PROC[proc])}<button type="button" class="pi-icon-btn" data-mclose aria-label="Close">${icon('close')}</button>`,
      tabs: tabs.map(([k, l]) => `<button type="button" role="tab" data-dtab="${k}" aria-selected="${k === tab}">${esc(l)}</button>`).join(''),
      foot: `<span class="im-acts">${INLINE_VIEWABLE.has(item.extension) ? `<a class="pi-btn pi-btn-sm" href="${esc(contentUrl(item.itemId, v.versionId))}" target="_blank" rel="noopener">${icon('eye', 16)} Preview</a>` : ''}<a class="pi-btn pi-btn-sm" href="${esc(contentUrl(item.itemId, v.versionId, true))}">${icon('download', 16)} Download</a>${item.webViewUrl ? `<a class="pi-btn pi-btn-sm pi-btn-primary" href="${esc(item.webViewUrl)}" target="_blank" rel="noopener noreferrer">${icon('open', 16)} Open in ACC</a>` : ''}</span>` });
    const pane = {
      overview: () => `<div class="pi-row" style="margin-bottom:12px">${sourceChip(item.provenance === 'MOCK_ACC' ? 'MOCK_ACC' : 'LIVE_ACC')}</div><dl class="pi-dl"><dt>Discipline</dt><dd>${esc(item.discipline ?? '—')}${item.disciplineBasis ? ` <span class="pi-muted">(from ${esc(item.disciplineBasis)})</span>` : ''}</dd><dt>File type</dt><dd>${esc(String(item.extension ?? '').toUpperCase())}</dd><dt>CDE state</dt><dd>${esc(item.cdeState ?? 'Not in a CDE state folder')}</dd>
        <dt>Current ACC version</dt><dd>V${esc(v?.versionNumber)} · ${esc(fmtTime(v?.createTime))} · ${esc(v?.createUserName ?? '—')} · ${esc(fmtBytes(v?.storageSize))}</dd>
        <dt>Processing</dt><dd>${pill(...PROC[proc])}<br><span class="pi-small pi-muted">${esc({ indexed: 'Read by Project Knowledge; extracted facts are searchable and used as evidence.', parsed: 'Read by Project Knowledge, but no fact was extracted: its text is not analysed beyond reading.', pending: 'Waiting to be read by Project Knowledge: not analysed yet.', failed: `Reading failed${d?.error ? `: ${d.error}` : ''}.`, model: 'An IFC model: converted for the viewer; its content is not text-indexed.', available: 'In ACC but not read: nothing in it has been analysed.', unsupported: 'A format the platform does not read: nothing in it has been analysed.' }[proc])}</span></dd>
        <dt>Authorised revision</dt><dd>${pill('unk', 'Unknown')}<br><span class="pi-small pi-muted">${esc(item.authorisedRevision?.note ?? '')} Availability in ACC is not a formal acceptance.</span></dd>
        ${item.dataset?.note ? `<dt>Dataset</dt><dd class="pi-small">${esc(item.dataset.note)}</dd>` : ''}<dt>Read from ACC</dt><dd>${esc(fmtTime(item.retrievedAt))}</dd></dl>`,
      versions: () => `<div data-versions>${loadingState('Reading the version history from ACC…')}</div>`,
      related: () => (d ? `<dl class="pi-dl"><dt>Classification</dt><dd>${esc(d.classification ?? '—')}</dd><dt>Extracted facts</dt><dd>${d.stats?.facts ?? 0}</dd><dt>Tables read</dt><dd>${(d.stats?.tables ?? []).length}</dd><dt>Text blocks</dt><dd>${d.stats?.blocks ?? 0}</dd></dl>
          <p class="pi-small pi-muted">Records that rest on this document (responsibilities, dependencies, requirements) are listed with their evidence in Project Knowledge. Only established relationships are shown there.</p><div class="pi-actions"><button type="button" class="pi-btn pi-btn-sm" data-goknow>${icon('graph', 14)} Open in Project Knowledge</button></div>`
        : '<p class="pi-small pi-muted">No record is established from this document: it has not been read for project knowledge.</p>'),
      evidence: () => `<dl class="pi-dl"><dt>ACC item</dt><dd class="pi-mono pi-small">${esc(item.itemId)}</dd><dt>Version id</dt><dd class="pi-mono pi-small">${esc(v?.versionId ?? '')}</dd><dt>Folder</dt><dd>${esc(item.folderPath.join(' / '))}</dd>${d ? `<dt>Read</dt><dd>${esc(fmtTime(d.processed_at))} · version ${esc(d.version_number)}${d.sha256 ? ` · sha256 <span class="pi-mono pi-small">${esc(d.sha256.slice(0, 16))}…</span>` : ''}</dd>` : ''}</dl>`,
    }[tab];
    st.modal.body(pane());
    if (!st.modal.isOpen) st.modal.open();
    if (tab === 'versions') void readVersions(item);
  }
  async function readVersions(item) {
    const box = st.modal.root.querySelector('[data-versions]');
    try {
      const r = await piRequest(`/acc/items/${encodeURIComponent(item.itemId)}/versions`);
      if (!box.isConnected) return;
      box.innerHTML = `<table class="pi-table im-table"><thead><tr><th>Version</th><th>Uploaded</th><th>By</th><th>Size</th></tr></thead><tbody>${r.versions.map(x => `<tr><td>V${esc(x.versionNumber)}${x.latest ? ' <span class="pi-badge">latest</span>' : ''}</td><td>${esc(fmtTime(x.createTime))}</td><td>${esc(x.createUserName ?? '—')}</td><td>${esc(fmtBytes(x.storageSize))}</td></tr>`).join('')}</tbody></table>
        <p class="pi-small pi-muted">Read ${esc(fmtTime(r.retrievedAt))}. "Latest" is the newest upload, not an authorised revision.</p>`;
    } catch (error) { if (box.isConnected) box.innerHTML = `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>`; }
  }
  async function modalClick(e) {
    if (e.target.closest('[data-mclose]')) return st.modal.close();
    const t = e.target.closest('[data-dtab], [data-goknow]');
    if (t?.dataset.dtab) return open(st.item, t.dataset.dtab);
    if (t?.dataset.goknow !== undefined) { st.modal.close(); return app?.go?.('knowledge', { tab: 'documents' }); }
    return undefined;
  }
  host.addEventListener('click', event => { if (st.disposed) return; const r = event.target.closest('[data-item]'); if (r && st.inventory) open(st.inventory.items.find(i => i.itemId === r.dataset.item)); });
  host.addEventListener('keydown', e => { const r = e.target.closest('tr[data-item]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); } });
  host.addEventListener('change', event => { const k = event.target.dataset.df; if (!k || k === 'q') return; st.f[k] = event.target.type === 'checkbox' ? (event.target.checked ? '1' : '') : event.target.value; rows(); });
  host.addEventListener('input', event => { if (event.target.dataset.df !== 'q') return; clearTimeout(st.qt); st.qt = setTimeout(() => { st.f.q = event.target.value; rows(); const q = $('[data-df="q"]'); q?.focus(); q?.setSelectionRange(q.value.length, q.value.length); }, 200); });
  (async () => {
    try {
      const [inv, kg] = await Promise.all([piRequest('/acc/inventory'), piRequest('/intel/knowledge/documents').catch(() => null)]);
      if (st.disposed) return;
      if (!inv.items) { $('[data-rows]').innerHTML = emptyState({ icon: 'cloud', title: 'Inventory not read', text: 'Refresh from ACC in Administration › Data & Mapping › Connections.' }); return; }
      st.inventory = inv; st.kg = kg;
      $('[data-read]').textContent = `Read from ACC ${ago(inv.retrievedAt)} · ${inv.foldersWalked} folders`;
      rows();
    } catch (error) { $('[data-rows]').innerHTML = errorState(error); }
  })();
  return { destroy() { st.disposed = true; drawer.close(); st.modal?.close(); }, hide() { st.modal?.close(); } };
}
