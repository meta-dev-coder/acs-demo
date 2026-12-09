/**
 * Ask the Twin (Phase 5.3): the visual action executor. It runs the server's validated visual actions on the EXISTING
 * shared viewer (Models & Documents screen) and reports what the viewer actually did.
 *
 * Before anything executes it checks: the action is for the open project; each model is loaded and at the version the
 * answer was computed on (otherwise that model is left out and the report says so); element ids exist with geometry
 * (layerReport). Only then are layers set and the camera moved. The first change of a project's viewer takes a
 * snapshot, so "restore" puts back exactly what the user had (visibility, colours, levels, section, camera).
 *
 * Stale protection: every execution takes a token; a newer action or a project switch makes older ones stop at their
 * next step, so a slow fly-to never overwrites a newer selection. Manual camera input cancels a flight.
 */
const wait = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms = 60000, step = 150) { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await wait(step); } }

export function createVisualExecutor({ app }) {
  const st = { seq: 0, snapshot: null, snapshotProject: null, legend: null, last: null, history: [], returnTo: null };
  const projectId = () => app?.project?.id ?? new URLSearchParams(location.search).get('project');
  const viewerVisible = v => Boolean(v?.container?.isConnected && !v.container.closest('.pi-viewer-parking') && v.container.offsetParent !== null);

  /** The viewer on screen, or the Models screen opened for it (the conversation stays; a way back is offered). */
  async function ensureViewer(token, { full = false } = {}) {
    let v = window.__piViewer;
    // `full`: the Models screen's viewer (a report capture), not a small viewer embedded in another screen
    if (!viewerVisible(v) || (full && new URLSearchParams(location.search).get('section') !== 'models')) {
      st.returnTo = location.search;
      app.go('models', { tab: 'model' });
      v = await waitFor(() => { const x = window.__piViewer; return viewerVisible(x) && document.querySelector('.pi-vstatus[hidden]') ? x : null; }, 90000);
      if (!v) return { error: 'The model viewer did not load.' };
      await wait(250); // the screen attaches the viewer and resets its presentation
    }
    if (token !== st.seq) return { stale: true };
    if (st.snapshotProject !== projectId()) { st.snapshot = v.snapshot(); st.snapshotProject = projectId(); }
    return { v };
  }
  function legend(v, a, report) {
    st.legend?.remove();
    const el = document.createElement('div');
    el.className = 'ask-legend';
    el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Ask the Twin model selection');
    el.innerHTML = `<b>Ask the Twin</b>${a.layers.map(l => `<span><i style="background:${l.color}"></i>${String(l.label).replace(/[<>&]/g, '')} (${Object.values(l.byCode).reduce((n, ids) => n + ids.length, 0)})</span>`).join('')}
      ${report.notRenderable ? `<small>${report.notRenderable} without geometry not shown</small>` : ''}
      <span class="ask-legend-acts"><button type="button" data-lg="isolate">${a.isolate ? 'Show surrounding' : 'Isolate'}</button><button type="button" data-lg="clear">Clear</button><button type="button" data-lg="restore">Restore</button>${st.returnTo ? '<button type="button" data-lg="back">Back</button>' : ''}</span>`;
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-lg]'); if (!b) return;
      if (b.dataset.lg === 'isolate') { const on = !v.layerState().isolate; v.setIsolate(on); b.textContent = on ? 'Show surrounding' : 'Isolate'; }
      if (b.dataset.lg === 'clear') void run({ type: 'viewer', command: 'clear', project: projectId() });
      if (b.dataset.lg === 'restore') void run({ type: 'viewer', command: 'restore', project: projectId() });
      if (b.dataset.lg === 'back') goBack();
    });
    v.container.append(el);
    st.legend = el;
  }
  function goBack() {
    if (!st.returnTo) return;
    const p = new URLSearchParams(st.returnTo);
    const section = p.get('section') ?? 'workspace';
    const q = Object.fromEntries([...p].filter(([k]) => !['section', 'project', 'role', 'demo'].includes(k)));
    st.returnTo = null; st.legend?.remove();
    app.go(section, q);
  }

  /** Runs one validated action. → { ok, text, viewer?: { requested, renderable, highlighted, notRenderable, modelsNotLoaded, versionMismatch, camera } } */
  async function run(a) {
    const token = ++st.seq;
    window.__piViewer?.cancelFlight?.();
    if (!a || a.project !== projectId()) return done({ ok: false, text: 'This action belongs to another project and was not run.' });
    if (a.type === 'viewer') {
      const v = window.__piViewer;
      if (!v) return done({ ok: false, text: 'No model is open.' });
      if (a.command === 'clear') { v.setLayers(null); v.setSection(false); st.legend?.remove(); return done({ ok: true, text: 'Highlighting cleared.', viewer: { highlighted: 0 } }); }
      if (a.command === 'restore') {
        if (st.snapshot && st.snapshotProject === projectId()) { v.restore(st.snapshot); st.legend?.remove(); return done({ ok: true, text: 'The model is back as it was before the assistant changed it.', viewer: { highlighted: v.layerState().layers.length } }); }
        v.setLayers(null); v.setSection(false); v.showAll(); v.setStoreyLevels(null); v.fitView(); st.legend?.remove();
        return done({ ok: true, text: 'Complete model shown.', viewer: { highlighted: 0 } });
      }
      return done({ ok: false, text: 'Unsupported viewer command.' });
    }
    if (a.type === 'inspect_element' || a.type === 'select_element') {
      const g = await ensureViewer(token); if (g.stale) return { ok: false, stale: true }; if (g.error) return done({ ok: false, text: g.error });
      const model = a.model, gid = a.globalId;
      if (!g.v.models().get(model)) return done({ ok: false, text: `Model ${model} is not loaded.` });
      await g.v.select(model, gid);
      const ok = g.v.selection()?.globalId === gid;
      return done({ ok, text: ok ? `Selected in ${model}: its properties are in the element inspector.` : 'The element could not be selected.', viewer: { selected: ok ? { model, globalId: gid } : null } });
    }
    if (a.type !== 'show_elements') return done({ ok: false, text: 'This action is not supported.' });
    const g = await ensureViewer(token, { full: Boolean(a.fullViewer) });
    if (g.stale) return { ok: false, stale: true };
    if (g.error) return done({ ok: false, text: g.error });
    const v = g.v;
    // model versions: a model whose loaded version differs from the one the answer was computed on is left out
    const mismatch = Object.entries(a.versions ?? {}).filter(([code, vid]) => vid && v.models().get(code)?.source?.versionId && v.models().get(code).source.versionId !== vid).map(([c]) => c);
    const layers = a.layers.map(l => ({ ...l, byCode: Object.fromEntries(Object.entries(l.byCode).filter(([code]) => !mismatch.includes(code))) }));
    const all = {}; for (const l of layers) for (const [c, ids] of Object.entries(l.byCode)) (all[c] ??= []).push(...ids);
    const report = v.layerReport(all);
    if (!report.renderable) return done({ ok: false, text: `Nothing could be highlighted: ${report.modelsNotLoaded.length ? `model ${report.modelsNotLoaded.join(', ')} is not loaded` : mismatch.length ? `the loaded ${mismatch.join(', ')} model is a different version from the one the answer used` : 'none of these elements has geometry in the loaded models'}.`, viewer: { ...report, highlighted: 0, versionMismatch: mismatch } });
    const isolate = a.isolate === 'keep' ? v.layerState().isolate : Boolean(a.isolate);
    v.setLayers(layers, { isolate, dim: a.dim !== false });
    if (a.section !== null && a.section !== undefined) v.setSection(true, a.section); else if (a.isolate) v.setSection(false);
    const highlighted = v.layerState().layers.reduce((n, l) => n + l.count, 0);
    legend(v, { ...a, isolate, layers }, report);
    let camera = 'unchanged';
    if (a.focus !== 'none') {
      const box = a.focus === 'box' && a.box ? a.box : await v.boxOf(a.focusIds ?? all);
      if (token !== st.seq) return { ok: false, stale: true };
      if (box) { const r = await v.flyToBox(box, a.focus === 'fly' ? { fill: 0.35, padding: 1 } : { fill: 0.6, padding: 1.5 }); camera = r.done ? (r.animated ? 'flew' : 'moved') : 'cancelled by the user'; }
      if (token !== st.seq) return { ok: false, stale: true };
    }
    v.pulse();
    const shown = report.renderable;
    const text = `Highlighted ${shown.toLocaleString()} element${shown === 1 ? '' : 's'}${isolate ? ' (isolated)' : ''}${report.notRenderable ? `; ${report.notRenderable} without geometry could not be shown` : ''}${mismatch.length ? `; ${mismatch.join(', ')} left out (a newer model version is loaded)` : ''}${a.total > a.sent ? `; ${a.sent.toLocaleString()} of ${a.total.toLocaleString()} matching were sent to the viewer` : ''}.${camera === 'cancelled by the user' ? ' Camera move cancelled.' : ''}`;
    return done({ ok: true, text, viewer: { ...report, highlighted, layers: layers.map(l => l.key), isolate, camera, versionMismatch: mismatch, resultSet: a.resultSet } });
    function done(r) { if (token === st.seq) { st.last = { at: Date.now(), action: a?.type, command: a?.command, resultSet: a?.resultSet ?? null, ...r }; st.history.push(st.last); if (st.history.length > 40) st.history.shift(); } return r; }
  }

  return {
    run,
    goBack,
    /** For the next question's screen context: what the assistant last showed on the model. */
    state: () => { const v = window.__piViewer; return v ? { resultSet: st.last?.viewer?.resultSet ?? st.last?.resultSet ?? null, layers: v.layerState?.() ?? null, selected: v.selection?.() ?? null, lastAction: st.last ? { action: st.last.action, ok: st.last.ok, text: st.last.text } : null } : null; },
    history: () => [...st.history],
    /** Project switched: nothing of the previous project's visual state may remain. */
    reset() { st.seq += 1; const v = window.__piViewer; v?.cancelFlight?.(); if (v && st.snapshot) { v.setLayers(null); v.setSection(false); } st.legend?.remove(); st.snapshot = null; st.snapshotProject = null; st.last = null; st.returnTo = null; },
    cancel() { st.seq += 1; window.__piViewer?.cancelFlight?.(); },
  };
}
