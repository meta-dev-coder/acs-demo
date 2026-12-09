/**
 * One federated viewer per page load, shared by every screen that shows the model (Overview, Activity
 * Investigation, Models & Documents). The four models are downloaded and built once; moving between screens moves
 * the canvas (`attach`) and resets the presentation (`resetState`), it never reloads geometry.
 */
import { piRequest } from '../ui/api.js';

let shared = null;

/** `{ viewer, ready: Promise<{models, federation}>, progress: Map(code → last progress) }`, created on first use. */
export function sharedViewer() {
  if (shared) return shared;
  const parking = document.createElement('div');
  parking.className = 'pi-viewer-parking';
  document.body.append(parking);
  const progress = new Map();
  const listeners = new Set();
  const state = { progress, listeners, viewer: null, ready: null, models: [], federation: null, error: null };
  state.ready = (async () => {
    const [{ models }, federation] = await Promise.all([piRequest('/models'), piRequest('/federation').catch(() => null)]);
    state.models = models;
    state.federation = federation;
    const ready = models.filter(m => m.conversion.state === 'ready');
    if (!ready.length) throw Object.assign(new Error('No converted models yet. Convert them in Models & Documents.'), { code: 'NO_MODELS' });
    const { createFederatedViewer } = await import('./federatedViewer.js');
    const viewer = createFederatedViewer({ host: parking });
    state.viewer = viewer;
    const report = (code, p) => { progress.set(code, p); for (const fn of listeners) fn(code, p); };
    viewer.setHandlers({ onProgress: report });
    window.__piViewer = viewer;
    await viewer.load(ready.map(m => ({ code: m.code, discipline: m.discipline, reference: Boolean(m.reference), urls: m.conversion.urls, parts: m.conversion.parts,
      glbBytes: m.conversion.parts ? m.conversion.parts.filter(p => !p.onDemand).reduce((sum, p) => sum + p.bytes, 0) : m.conversion.diagnostics?.glbBytes,
      source: { fileName: m.fileName, versionNumber: m.item?.latestVersion?.versionNumber, versionId: m.item?.latestVersion?.versionId, createTime: m.item?.latestVersion?.createTime, webViewUrl: m.item?.webViewUrl } })),
    { translation: federation?.frame?.sharedTranslation ?? [0, 0, 0], extent: federation?.extent ?? null });
    // Keep reporting progress for parts loaded later (on demand).
    viewer.setHandlers({ onProgress: report });
    return { models, federation };
  })().catch(error => { state.error = error; throw error; });
  shared = state;
  return shared;
}

/** Subscribe to model loading progress; returns an unsubscribe function. */
export function onViewerProgress(fn) {
  const s = sharedViewer();
  s.listeners.add(fn);
  return () => s.listeners.delete(fn);
}

/** Return the canvas to the off-screen parking element when a screen closes, so it is never destroyed. */
export function parkViewer() {
  if (!shared?.viewer) return;
  const parking = document.querySelector('.pi-viewer-parking');
  if (parking && shared.viewer.container.parentElement !== parking) parking.append(shared.viewer.container);
  // Parked, nothing shows the canvas: stop its render loop. It kept drawing the whole federated model off-screen at
  // about 55 frames a second, slowing every other screen and making the next attach wait for the GPU (seconds).
  shared.viewer.viewer.useDefaultRenderLoop = false;
}

/**
 * Put the shared viewer into `host` for a screen: the canvas moves there, the previous screen's presentation is
 * cleared and `onSelect` becomes this screen's. Resolves with the viewer once the models are loaded.
 */
export async function attachViewer(host, { onSelect = () => {} } = {}) {
  const s = sharedViewer();
  await s.ready;
  const viewer = s.viewer;
  const report = (code, p) => { s.progress.set(code, p); for (const fn of s.listeners) fn(code, p); };
  viewer.setHandlers({ onSelect, onProgress: report });
  viewer.resetState();
  viewer.attach(host);
  return viewer;
}

/** After a failed load only: forget it, so the next screen that shows the model loads it again (Retry). */
export function resetFailedViewer() {
  if (shared?.error && !shared.viewer) { document.querySelector('.pi-viewer-parking')?.remove(); shared = null; }
}
