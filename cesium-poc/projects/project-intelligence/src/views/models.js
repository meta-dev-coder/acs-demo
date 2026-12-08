/**
 * Models & Documents: the BIM viewer workspace (collapsible model tree, large viewer, level selector, contextual
 * element properties) and the ACC document browser with version history. The viewer is the shared instance, so
 * opening this page after the Overview does not download or rebuild the models.
 */
import { contentUrl, piRequest } from '../ui/api.js';
import { ago, esc, fmtBytes, fmtTime, icon } from '../ui/dom.js';
import { createDrawer, emptyState, errorState, loadingState, pill, sourceChip, subtabs } from '../ui/components.js';
import { mountViewerPanel } from '../ui/viewerPanel.js';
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
  let current = null;
  const show = which => {
    current?.destroy?.();
    body.innerHTML = '';
    for (const b of host.querySelectorAll('[data-subtab]')) b.setAttribute('aria-selected', String(b.dataset.subtab === which));
    const p = new URLSearchParams(location.search); p.set('tab', which); history.replaceState(null, '', `?${p}`);
    current = which === 'model' ? mountModelTab({ ...ctx, host: body }) : which === 'equipment' ? mountEquipment({ ...ctx, host: body }) : mountDocumentsTab({ ...ctx, host: body });
  };
  host.addEventListener('click', event => { const t = event.target.closest('[data-subtab]'); if (t) show(t.dataset.subtab); });
  show(tab);
  return { destroy() { current?.destroy?.(); } };
}

// ------------------------------------------------------------------------------------------------ model
function mountModelTab({ host, app }) {
  host.innerHTML = `<div class="mdl-ws">
    <aside class="pi-panel mdl-tree"><header class="pi-panel-head"><h2>Models</h2><div class="pi-panel-actions"><button type="button" class="pi-icon-btn" data-act="collapse-tree" title="Hide model tree" aria-label="Hide model tree">${icon('menu', 18)}</button></div></header>
      <div class="pi-panel-body pi-panel-scroll" data-tree>${loadingState('Reading models…')}</div></aside>
    <button type="button" class="pi-btn pi-btn-sm mdl-tree-open" data-act="collapse-tree">${icon('layers', 16)} Models</button>
    <section class="pi-panel mdl-stage"><div class="pi-panel-body mdl-viewer"></div></section>
  </div>`;
  const $ = sel => host.querySelector(sel);
  const drawer = createDrawer();
  const st = { models: [], federation: null, disposed: false, colorMode: 'mep' };
  const panel = mountViewerPanel($('.mdl-viewer'), { levels: true, onInspect: sel => openProperties(sel) });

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
    if (t.dataset.act === 'collapse-tree') { host.querySelector('.mdl-ws').classList.toggle('tree-collapsed'); setTimeout(() => { v?.viewer.resize(); v?.fitView(); }, 60); }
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
  return { destroy() { st.disposed = true; unsub(); panel.destroy(); drawer.close(); } };
}

// ------------------------------------------------------------------------------------------------ documents
function mountDocumentsTab({ host }) {
  host.innerHTML = `<div class="doc-ws">
    <aside class="pi-panel doc-tree"><header class="pi-panel-head"><h2>ACC folders</h2></header><div class="pi-panel-body pi-panel-scroll" data-tree>${loadingState()}</div></aside>
    <section class="pi-panel doc-main"><header class="pi-panel-head"><div class="doc-crumbs pi-grow"></div><div class="pi-panel-actions"><label class="pi-check pi-small"><input type="checkbox" data-ctl="hide-ph" checked> Hide placeholder notes</label></div></header>
      <div class="pi-panel-body flush pi-panel-scroll" data-rows></div></section></div>`;
  const $ = sel => host.querySelector(sel);
  const drawer = createDrawer();
  const st = { inventory: null, folderId: null, disposed: false };
  const pathOf = id => { const walk = (node, path) => { if (node.id === id) return [...path, node]; for (const child of node.folders) { const hit = walk(child, [...path, node]); if (hit) return hit; } return null; }; return walk(st.inventory.tree, []); };
  const idsUnder = node => [node.id, ...node.folders.flatMap(idsUnder)];

  function tree() {
    const total = node => node.itemCount + node.folders.reduce((s, c) => s + total(c), 0);
    const render = (node, depth) => `<li><button type="button" class="doc-folder ${node.id === st.folderId ? 'active' : ''}" data-folder="${esc(node.id)}" style="padding-left:${6 + depth * 14}px">${icon('folder', 16)}<span class="pi-ellipsis">${esc(node.name)}</span><small>${total(node) || ''}</small></button>${node.folders.length ? `<ul>${node.folders.map(c => render(c, depth + 1)).join('')}</ul>` : ''}</li>`;
    $('[data-tree]').innerHTML = `<ul class="doc-folders">${render(st.inventory.tree, 0)}</ul><p class="pi-small pi-muted">Read ${esc(ago(st.inventory.retrievedAt))} · ${st.inventory.foldersWalked} folders</p>`;
  }
  function rows() {
    const path = pathOf(st.folderId) ?? [st.inventory.tree];
    const ids = new Set(idsUnder(path.at(-1)));
    const hide = $('[data-ctl="hide-ph"]').checked;
    const items = st.inventory.items.filter(i => ids.has(i.folderId) && (!hide || i.kind !== 'Placeholder note'));
    $('.doc-crumbs').innerHTML = path.map(p => esc(p.name)).join(' <span class="pi-muted">/</span> ');
    $('[data-rows]').innerHTML = items.length ? `<table class="pi-table pi-table-click"><thead><tr><th>Name</th><th>Kind</th><th>Discipline</th><th>CDE state</th><th>Latest ACC version</th><th>Authorised</th><th class="num">Size</th></tr></thead><tbody>
      ${items.map(i => `<tr data-item="${esc(i.itemId)}"><td class="pi-ellipsis" style="max-width:360px" title="${esc(i.name)}">${esc(i.name)}</td><td>${esc(i.kind)}</td><td>${esc(i.discipline ?? '—')}</td><td>${esc(i.cdeState ?? '—')}</td>
        <td>V${esc(i.latestVersion?.versionNumber ?? '?')} · ${esc(fmtTime(i.latestVersion?.createTime))}</td><td>${pill('unk', 'Unknown')}</td><td class="num">${esc(fmtBytes(i.latestVersion?.storageSize))}</td></tr>`).join('')}</tbody></table>`
      : emptyState({ icon: 'folder', title: 'No files here' });
  }
  function open(item) {
    const v = item.latestVersion;
    const el = drawer.open({ title: item.name, subtitle: `${item.kind} · ${item.folderPath.slice(1).join(' / ')}`, body: `
      <div class="pi-row" style="margin-bottom:12px">${sourceChip('LIVE_ACC')}</div>
      <dl class="pi-dl"><dt>Discipline</dt><dd>${esc(item.discipline ?? '—')}${item.disciplineBasis ? ` <span class="pi-muted">(from ${esc(item.disciplineBasis)})</span>` : ''}</dd><dt>CDE state</dt><dd>${esc(item.cdeState ?? 'Not in a CDE state folder')}</dd>
        <dt>Latest ACC version</dt><dd>V${esc(v?.versionNumber)} · ${esc(fmtTime(v?.createTime))} · ${esc(v?.createUserName ?? '—')} · ${esc(fmtBytes(v?.storageSize))}</dd>
        <dt>Authorised revision</dt><dd>${pill('unk', 'Unknown')}<br><span class="pi-small pi-muted">${esc(item.authorisedRevision.note)}</span></dd>
        ${item.dataset.note ? `<dt>Dataset</dt><dd class="pi-small">${esc(item.dataset.note)}</dd>` : ''}<dt>Read from ACC</dt><dd>${esc(fmtTime(item.retrievedAt))}</dd></dl>
      <div class="pi-actions">${INLINE_VIEWABLE.has(item.extension) ? `<a class="pi-btn pi-btn-sm" href="${esc(contentUrl(item.itemId, v.versionId))}" target="_blank" rel="noopener">${icon('eye', 16)} View</a>` : ''}
        <a class="pi-btn pi-btn-sm" href="${esc(contentUrl(item.itemId, v.versionId, true))}">${icon('download', 16)} Download</a>
        ${item.webViewUrl ? `<a class="pi-btn pi-btn-sm" href="${esc(item.webViewUrl)}" target="_blank" rel="noopener noreferrer">${icon('open', 16)} Open in ACC</a>` : ''}</div>
      <h4>Version history</h4><div data-versions><button type="button" class="pi-btn pi-btn-sm" data-read-versions>Read version history from ACC</button></div>` });
    el.querySelector('[data-read-versions]').onclick = async () => {
      const box = el.querySelector('[data-versions]');
      box.innerHTML = loadingState('Reading ACC…');
      try {
        const r = await piRequest(`/acc/items/${encodeURIComponent(item.itemId)}/versions`);
        box.innerHTML = `<table class="pi-table"><thead><tr><th>Version</th><th>Uploaded</th><th>By</th><th></th></tr></thead><tbody>${r.versions.map(x => `<tr><td>V${esc(x.versionNumber)}${x.latest ? ' <span class="pi-badge">latest</span>' : ''}</td><td class="pi-small">${esc(fmtTime(x.createTime))}</td><td class="pi-small">${esc(x.createUserName ?? '—')}</td><td><a class="pi-link" href="${esc(contentUrl(item.itemId, x.id, true))}">Download</a></td></tr>`).join('')}</tbody></table>
          <p class="pi-small pi-muted">Read ${esc(fmtTime(r.retrievedAt))}. "Latest" is the newest upload, not an authorised revision.</p>`;
      } catch (error) { box.innerHTML = `<p class="pi-alert pi-tone-bad">${esc(error.message)}</p>`; }
    };
  }
  host.addEventListener('click', event => {
    const f = event.target.closest('[data-folder]');
    if (f) { st.folderId = f.dataset.folder; tree(); rows(); return; }
    const r = event.target.closest('[data-item]');
    if (r) open(st.inventory.items.find(i => i.itemId === r.dataset.item));
  });
  host.addEventListener('change', event => { if (event.target.dataset.ctl === 'hide-ph') rows(); });
  (async () => {
    try {
      const inv = await piRequest('/acc/inventory');
      if (st.disposed) return;
      if (!inv.items) { $('[data-tree]').innerHTML = emptyState({ icon: 'cloud', title: 'Inventory not read', text: 'Refresh from ACC in Administration › Data & Mapping › Connections.' }); return; }
      st.inventory = inv; st.folderId = inv.tree.folders[0]?.id ?? inv.tree.id;
      tree(); rows();
    } catch (error) { $('[data-tree]').innerHTML = errorState(error); }
  })();
  return { destroy() { st.disposed = true; drawer.close(); } };
}
