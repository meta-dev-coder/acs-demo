/**
 * The BIM viewer panel: the shared federated viewer in a stage with a compact tool rail, a level selector, X-ray
 * (architecture translucent), section, fullscreen, a selection card and a highlight banner. Used by the Overview,
 * Activity Investigation and Models & Documents; the models are loaded once per page (sharedViewer.js).
 */
import { esc, icon } from './dom.js';
import { attachViewer, onViewerProgress, parkViewer, sharedViewer } from '../viewer/sharedViewer.js';
import { colorOf, labelOf } from '../viewer/federatedViewer.js';

const svg = path => `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">${path}</svg>`;
const TOOL = {
  select: svg('<path fill="currentColor" d="M7 2l12 11.2-5.8.5 3.3 7.3-2.2 1-3.2-7.4L7 19z"/>'),
  pan: svg('<path fill="currentColor" d="M23 5.5V20c0 2.2-1.8 4-4 4h-7.3c-1.08 0-2.1-.43-2.85-1.19L1 14.83s1.26-1.23 1.3-1.25c.22-.19.49-.29.79-.29.22 0 .42.06.6.16.04.01 4.31 2.46 4.31 2.46V4c0-.83.67-1.5 1.5-1.5S11 3.17 11 4v7h1V1.5c0-.83.67-1.5 1.5-1.5S15 .67 15 1.5V11h1V2.5c0-.83.67-1.5 1.5-1.5s1.5.67 1.5 1.5V11h1V5.5c0-.83.67-1.5 1.5-1.5s1.5.67 1.5 1.5z"/>'),
  fit: svg('<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5"/>'),
  zoom: svg('<path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zM12 10h-2v2H9v-2H7V9h2V7h1v2h2v1z"/>'),
  xray: svg('<path fill="currentColor" d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zm0 12.5a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" opacity=".9"/>'),
  section: svg('<path fill="currentColor" d="M9.64 7.64c.23-.5.36-1.05.36-1.64 0-2.21-1.79-4-4-4S2 3.79 2 6s1.79 4 4 4c.59 0 1.14-.13 1.64-.36L10 12l-2.36 2.36C7.14 14.13 6.59 14 6 14c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4c0-.59-.13-1.14-.36-1.64L12 14l7 7h3v-1L9.64 7.64zM6 8c-1.1 0-2-.89-2-2s.9-2 2-2 2 .89 2 2-.9 2-2 2zm0 12c-1.1 0-2-.89-2-2s.9-2 2-2 2 .89 2 2-.9 2-2 2zM19 3l-6 6 2 2 7-7V3z"/>'),
  full: svg('<path fill="currentColor" d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/>'),
};

/** "Level_02" → "L2", "Level_02a_Parking" → "L2a Parking", otherwise the IFC name as it is. */
export const levelLabel = name => {
  const m = /^level[_ ]?0?(\d+)([a-z]?)(?:_(.*))?$/i.exec(String(name ?? ''));
  return m ? `L${m[1]}${m[2]}${m[3] ? ` ${m[3].replace(/_/g, ' ')}` : ''}` : String(name ?? '');
};

/**
 * @param {HTMLElement} host
 * @param {object} o
 * @param {boolean} [o.levels]          show the level selector
 * @param {string}  [o.initialLevel]    scenario level to start on ("Level 2"); null = all levels
 * @param {boolean} [o.xray]            start with architecture translucent
 * @param {(sel)=>void} [o.onInspect]   the selection card's "Properties" action
 * @param {(sel)=>void} [o.onSelect]
 */
export function mountViewerPanel(host, { footnote = true, levels = true, levelsOpen = true, initialLevel = null, xray = false, onInspect = null, onSelect = () => {}, legend = true, compactTools = false } = {}) {
  host.innerHTML = `<div class="pi-viewer">
    <div class="pi-viewer-host"></div>
    <div class="pi-vtool" role="toolbar" aria-label="Model tools">
      <button type="button" class="pi-icon-btn" data-vt="select" aria-pressed="true" title="Select and orbit" aria-label="Select and orbit">${TOOL.select}</button>
      <button type="button" class="pi-icon-btn" data-vt="pan" aria-pressed="false" title="Pan" aria-label="Pan">${TOOL.pan}</button>
      <hr>
      <button type="button" class="pi-icon-btn" data-vt="fit" title="Fit view" aria-label="Fit view">${TOOL.fit}</button>
      <button type="button" class="pi-icon-btn" data-vt="zoom" title="Zoom to selection" aria-label="Zoom to selection" disabled>${TOOL.zoom}</button>
      ${compactTools ? '' : `<button type="button" class="pi-icon-btn" data-vt="xray" aria-pressed="false" title="Reveal services: architecture and structure translucent" aria-label="Reveal services">${TOOL.xray}</button>
      <button type="button" class="pi-icon-btn" data-vt="section" aria-pressed="false" title="Section above the selected level" aria-label="Section">${TOOL.section}</button>`}
      <hr>
      <button type="button" class="pi-icon-btn" data-vt="full" title="Fullscreen" aria-label="Fullscreen">${TOOL.full}</button>
    </div>
    ${levels ? `<div class="pi-levels${levelsOpen ? '' : ' closed'}"><button type="button" data-vt="levels" aria-expanded="${levelsOpen}">Levels <span>▾</span></button><ul></ul><p></p></div>` : ''}
    <div class="pi-vbanner" hidden></div>
    <div class="pi-vpick" hidden></div>
    ${legend ? '<div class="pi-vlegend" data-legend><span><i style="background:#ff7a00"></i>Activity</span></div>' : ''}
    ${footnote ? '<div class="pi-vfoot">Model geometry in its own local coordinates · no geographic position is claimed</div>' : ''}
    <div class="pi-vstatus"><div><span class="pi-spinner"></span><span data-vmsg>Loading models…</span></div></div>
  </div>`;
  const $ = sel => host.querySelector(sel);
  const stage = $('.pi-viewer');
  const st = { viewer: null, levels: [], checked: new Set(), section: false, selection: null, disposed: false, highlightMeta: null };

  const unsub = onViewerProgress(() => progressText());
  function progressText() {
    const s = sharedViewer();
    const ready = [...s.progress.values()].filter(p => p.phase === 'ready').length;
    const total = s.models.filter(m => m.conversion.state === 'ready').length || 4;
    const dl = [...s.progress.values()].find(p => p.phase === 'download' && p.total);
    if (st.disposed) return;
    const msg = $('[data-vmsg]');
    if (msg) msg.textContent = `Loading models ${ready} / ${total}${dl ? ` · ${Math.round((dl.received / dl.total) * 100)}%` : ''}`;
  }

  function renderLevels() {
    if (!levels) return;
    $('.pi-levels ul').innerHTML = st.levels.map(l => `<li><label class="${st.checked.has(l.elevation) ? 'on' : ''}"><input type="checkbox" value="${l.elevation}" ${st.checked.has(l.elevation) ? 'checked' : ''}> ${esc(l.label)}</label></li>`).join('');
    const noStoreys = [...(st.viewer?.models().values() ?? [])].filter(e => (e.index?.storeys?.length ?? 0) <= 1 && e.visible).map(e => labelOf(e));
    $('.pi-levels p').textContent = st.checked.size ? (noStoreys.length ? `${noStoreys.join(', ')}: no storey data, hidden.` : '') : 'All levels shown.';
  }
  function applyLevels({ fit = true } = {}) {
    const v = st.viewer;
    if (!v) return;
    const checked = [...st.checked];
    v.setStoreyLevels(checked);
    if (st.section) v.setSection(true, (checked.length ? Math.max(...checked) : st.cutElevation ?? Math.max(...st.levels.map(l => l.elevation))) + 3.4);
    renderLevels();
    if (fit) v.fitView();
  }
  function setPick(sel) {
    st.selection = sel;
    $('[data-vt="zoom"]').disabled = !sel?.element?.bbox;
    const pick = $('.pi-vpick');
    if (!sel) { pick.hidden = true; return; }
    pick.hidden = false;
    pick.innerHTML = `<span class="pi-grow"><b>${esc(sel.element?.name ?? sel.globalId)}</b> · ${esc(sel.element?.ifcClass ?? '')} · ${esc(labelOf({ code: sel.code, discipline: sel.discipline }))}${sel.storey ? ` · ${esc(sel.storey.name)}` : ''}</span>
      ${onInspect ? '<button type="button" class="pi-btn pi-btn-sm" data-vt="inspect">Properties</button>' : ''}<button type="button" class="pi-icon-btn" data-vt="unpick" aria-label="Clear selection">${icon('close', 16)}</button>`;
  }

  const ready = (async () => {
    progressText();
    const viewer = await attachViewer($('.pi-viewer-host'), { onSelect: sel => { setPick(sel); onSelect(sel); } });
    if (st.disposed) return viewer;
    st.viewer = viewer;
    $('.pi-vstatus').hidden = true;
    if (xray) { viewer.setXray(true); $('[data-vt="xray"]')?.setAttribute('aria-pressed', 'true'); }
    // Levels come from the project's reference model (configured in Project setup), else an architectural model, else any.
    const entries = [...viewer.models().values()];
    const ark = (entries.find(e => e.reference) ?? entries.find(e => /architect/i.test(e.discipline ?? '')) ?? viewer.models().get('ARK') ?? entries[0])?.index;
    const legendEl = host.querySelector('[data-legend]');
    if (legendEl) legendEl.insertAdjacentHTML('afterbegin', entries.filter(e => /electric|hvac|mechanical|plumb|fire|sprinkler|mep|services/i.test(e.discipline ?? '') || ['ELE', 'HVAC'].includes(e.code))
      .map(e => `<span><i style="background:${colorOf(e)}"></i>${esc(labelOf(e))}</span>`).join(''));
    st.levels = (ark?.storeys ?? []).filter(s => s.elevation !== null && s.elementCount > 1).sort((a, b) => b.elevation - a.elevation).map(s => ({ elevation: s.elevation, label: levelLabel(s.name), name: s.name }));
    const n = /(\d+)/.exec(initialLevel ?? '')?.[1];
    const start = n ? st.levels.find(l => l.label === `L${n}`) : null;
    if (start) st.checked.add(start.elevation);
    applyLevels();
    requestAnimationFrame(() => viewer.fitView());
    return viewer;
  })().catch(error => {
    if (st.disposed) throw error;
    const box = $('.pi-vstatus');
    box.hidden = false;
    box.innerHTML = `<div>${icon('warning', 20)}<span>${esc(error.code === 'NO_MODELS' ? error.message : `The model view is unavailable: ${error.message}`)}${error.code === 'NO_MODELS' ? ' <a class="pi-link" href="?demo=project-intelligence&section=models&tab=model">Open Models &amp; Documents</a>' : ''}</span></div>`;
    throw error;
  });
  ready.catch(() => {});

  host.addEventListener('click', event => {
    const t = event.target.closest('[data-vt]');
    if (!t || !st.viewer) return;
    const v = st.viewer;
    switch (t.dataset.vt) {
      case 'select': case 'pan':
        host.querySelectorAll('[data-vt="select"], [data-vt="pan"]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
        v.setNavigationMode(t.dataset.vt === 'pan' ? 'pan' : 'orbit'); break;
      case 'fit': if (st.highlightMeta) v.fitHighlight(); else v.fitView(); break;
      case 'zoom': v.zoomToSelected(); break;
      case 'xray': { const on = t.getAttribute('aria-pressed') !== 'true'; t.setAttribute('aria-pressed', String(on)); v.setXray(on); break; }
      case 'section': { st.section = !st.section; t.setAttribute('aria-pressed', String(st.section)); if (!st.section) v.setSection(false); applyLevels({ fit: false }); break; }
      case 'full': if (document.fullscreenElement) void document.exitFullscreen(); else void stage.requestFullscreen?.().then(() => setTimeout(() => { v.viewer.resize(); v.fitView(); }, 120)); break;
      case 'levels': { const box = $('.pi-levels'); box.classList.toggle('closed'); t.setAttribute('aria-expanded', String(!box.classList.contains('closed'))); break; }
      case 'inspect': onInspect?.(st.selection); break;
      case 'unpick': void v.select(null, null); break;
      default: break;
    }
  });
  host.addEventListener('change', event => {
    if (!event.target.closest('.pi-levels') || event.target.type !== 'checkbox') return;
    const value = Number(event.target.value);
    if (event.target.checked) st.checked.add(value); else st.checked.delete(value);
    applyLevels();
  });
  const onFullscreen = () => { if (st.viewer) setTimeout(() => { st.viewer.viewer.resize(); st.viewer.fitView(); }, 120); };
  document.addEventListener('fullscreenchange', onFullscreen);

  return {
    ready,
    get viewer() { return st.viewer; },
    /** Show only these disciplines ('all' for every model). */
    isolate(code) { if (!st.viewer) return; if (code === 'all') st.viewer.showAll(); else st.viewer.isolate(code); renderLevels(); st.viewer.fitView(); },
    /** Highlight a confirmed mapping ({code: GlobalIds}) with a banner; or show "Model mapping required". */
    setHighlight(byCode, { label = '', required = false, requiredText = '' } = {}) {
      const banner = $('.pi-vbanner');
      if (required) {
        st.highlightMeta = null;
        st.viewer?.setHighlight(null);
        banner.hidden = false; banner.className = 'pi-vbanner required';
        banner.innerHTML = `<span class="pi-grow" title="${esc(requiredText)}"><b>Model mapping required</b> · nothing highlighted</span>`;
        return;
      }
      st.highlightMeta = byCode ? { label } : null;
      st.viewer?.setHighlight(byCode);
      banner.hidden = !byCode; banner.className = 'pi-vbanner';
      if (byCode) {
        banner.innerHTML = `<span class="pi-grow">${label}</span>`;
        st.viewer?.fitHighlight();
      }
    },
    /** Section the model just above a scenario level ("Level 2" → the IFC storey named L2), all levels still shown. */
    cutAbove(scenarioLevel) {
      const n = /(\d+)/.exec(scenarioLevel ?? '')?.[1];
      const l = n ? st.levels.find(x => x.label === `L${Number(n)}`) : null;
      if (!l || !st.viewer) return false;
      st.section = true;
      st.cutElevation = l.elevation;
      host.querySelector('[data-vt="section"]')?.setAttribute('aria-pressed', 'true');
      st.checked.clear();
      renderLevels();
      st.viewer.setStoreyLevels([]);
      st.viewer.setSection(true, l.elevation + 3.4);
      st.viewer.fitView({ pitch: -32 });
      return l;
    },
    setLevel(scenarioLevel) {
      const n = /(\d+)/.exec(scenarioLevel ?? '')?.[1];
      st.checked.clear();
      const l = n ? st.levels.find(x => x.label === `L${Number(n)}`) : null;
      if (l) st.checked.add(l.elevation);
      applyLevels();
    },
    destroy() { st.disposed = true; unsub(); document.removeEventListener('fullscreenchange', onFullscreen); if (st.viewer) { st.viewer.setHighlight(null); void st.viewer.select(null, null); } parkViewer(); },
  };
}
