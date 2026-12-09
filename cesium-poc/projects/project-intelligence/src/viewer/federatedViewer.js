/**
 * The federated BIM viewer: a project's selected discipline models (any number, any codes) in one Cesium scene, in ONE
 * shared coordinate frame.
 *
 * Coordinate frame. The models are drawn in their IFC engineering coordinates as authored (metres, Z up), with one
 * translation (the server's federation `sharedTranslation`, [0,0,0] for this dataset) applied identically to every
 * model. No model is centred on its own. The scene is attached to a fixed display anchor on the ellipsoid only
 * because Cesium needs one; the globe, imagery and terrain are switched off and no geographic position is claimed.
 *
 * Identity. Each GLB vertex carries its IFC element's feature id; a pick returns the feature, whose `globalId`
 * property is the IFC GlobalId. Visibility, highlight, colour and transparency are one Cesium3DTileStyle per model,
 * keyed by it. Presentation (colour, X-ray, camera) never changes the source geometry.
 *
 * One instance can serve several screens: `attach(host)` moves its canvas into a panel and `resetState()` clears
 * the previous screen's filters, so the models are downloaded and built once per page load (see sharedViewer.js).
 */
import {
  Axis, Cartesian2, Cartesian3, ClippingPlane, ClippingPlaneCollection, Color, ColorBlendMode, Cesium3DTileStyle, DirectionalLight,
  HeadingPitchRange, Math as CMath, Matrix4, Model, SceneTransforms, ScreenSpaceEventHandler, ScreenSpaceEventType, Transforms, Viewer,
} from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';

/** Where the local frame is attached. A display anchor, not a location: the globe is not drawn. */
const DISPLAY_ANCHOR = Cartesian3.fromDegrees(0, 0, 0);
const ANCHOR_FRAME = Transforms.eastNorthUpToFixedFrame(DISPLAY_ANCHOR);

/** Discipline colours: architecture and structure stay neutral so electrical (yellow) and HVAC (blue) read clearly. */
export const DISCIPLINE_COLORS = Object.freeze({ ARK: '#c9ced6', STRUC: '#a9aeb6', ELE: '#f2b705', HVAC: '#2f80ed' });
export const DISCIPLINE_LABELS = Object.freeze({ ARK: 'Architectural', STRUC: 'Structural', ELE: 'Electrical', HVAC: 'HVAC' });
/** Colours by discipline family, for any project's model codes (the VTT codes above keep their colours). */
const FAMILY = [[/architect/i, '#c9ced6', 0.09], [/struct/i, '#a9aeb6', 0.42], [/electric/i, '#f2b705'], [/hvac|mechanical|ventilation/i, '#2f80ed'], [/plumb|drain|water/i, '#1aa39a'],
  [/fire|sprinkler/i, '#e0453a'], [/mep|services/i, '#7b5cd6'], [/civil|landscape/i, '#8a9a5b']];
const familyOf = entry => FAMILY.find(([re]) => re.test(entry?.discipline ?? '')) ?? null;
export const colorOf = entry => DISCIPLINE_COLORS[entry.code] ?? familyOf(entry)?.[1] ?? '#888888';
export const labelOf = entry => DISCIPLINE_LABELS[entry.code] ?? entry.discipline ?? entry.code;
/** Services models are shown in colour over neutral architecture and structure (X-ray, "MEP" colour mode). */
const isServices = entry => MEP.has(entry.code) || /electric|hvac|mechanical|plumb|fire|sprinkler|mep|services/i.test(entry.discipline ?? '');
const MEP = new Set(['ELE', 'HVAC']);
/** Classes hidden by default: room volumes and openings hide what is inside them. */
const HIDDEN_BY_DEFAULT = new Set(['IfcSpace', 'IfcOpeningElement', 'IfcVirtualElement']);
const SELECTED = Color.fromCssColorString('#ff3d71');
const MAPPED = Color.fromCssColorString('#ff7a00');
const GHOST = new Color(0.74, 0.78, 0.83, 0.12);
const XRAY_ALPHA = { ARK: 0.09, STRUC: 0.42 };
const xrayAlpha = entry => XRAY_ALPHA[entry.code] ?? familyOf(entry)?.[2] ?? 1;
/** Survey / alignment objects (VTT's 1×2×3 m cube at the IFC origin): real elements, hidden by default like spaces. */
const MARKER = /alignment|kohdistus/i;
/** The three-quarter view every fit uses (degrees). */
export const DEFAULT_VIEW = Object.freeze({ heading: -38, pitch: -24 });

export function sharedModelMatrix(translation = [0, 0, 0]) {
  return Matrix4.multiply(ANCHOR_FRAME, Matrix4.fromTranslation(new Cartesian3(-translation[0], -translation[1], -translation[2])), new Matrix4());
}

async function fetchWithProgress(url, onProgress, signal) {
  const response = await fetch(url, { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const total = Number(response.headers.get('x-decoded-length')) || Number(response.headers.get('content-length')) || 0;
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(received, total);
  }
  const out = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
  return out;
}

export function createFederatedViewer({ host, onSelect = () => {}, onProgress = () => {} }) {
  const handlers = { onSelect, onProgress };
  const container = document.createElement('div');
  container.className = 'pi-cesium';
  host?.append(container);
  const viewer = new Viewer(container, {
    globe: false, skyBox: false, skyAtmosphere: false, baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false,
    sceneModePicker: false, navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: false,
    selectionIndicator: false, requestRenderMode: true, maximumRenderTimeChange: Infinity,
    contextOptions: { webgl: { alpha: true, antialias: true } }, useBrowserRecommendedResolution: false,
  });
  const { scene, camera } = viewer;
  // A transparent canvas over the panel's own neutral background (CSS), so every screen controls its backdrop.
  scene.backgroundColor = new Color(0, 0, 0, 0);
  scene.highDynamicRange = false;
  scene.postProcessStages.fxaa.enabled = true;
  viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 2);
  // A fixed key light from above and the south-west, in the building frame.
  const lightDir = Matrix4.multiplyByPointAsVector(ANCHOR_FRAME, Cartesian3.normalize(new Cartesian3(0.42, 0.62, -0.66), new Cartesian3()), new Cartesian3());
  scene.light = new DirectionalLight({ direction: lightDir, intensity: 2.7 });
  viewer.cesiumWidget.creditContainer.style.display = 'none';
  scene.screenSpaceCameraController.enableCollisionDetection = false;

  const st = {
    matrix: sharedModelMatrix(), models: new Map(), selected: null, storeyLevels: null, showSpaces: false,
    colorMode: 'mep', xray: false, section: { on: false, height: 0 }, extent: null, abort: new AbortController(), pan: false,
    /** Activity highlight: Map(code → Set of GlobalIds) from a CONFIRMED mapping, or null. */
    highlight: null,
    /** Ask the Twin layers: [{ key, color, ids: Map(code → Set) }] in priority order, or null; isolate hides the rest. */
    layers: null, isolate: false, dim: true, pulse: false, flight: null,
  };
  const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const layerOf = (code, globalId) => st.layers?.find(l => l.ids.get(code)?.has(globalId)) ?? null;
  const toWorld = p => Matrix4.multiplyByPoint(st.matrix, new Cartesian3(p[0], p[1], p[2]), new Cartesian3());

  /** Orbit around a point of the building (camera controls then rotate around it, not around the Earth's centre). */
  function orbit(centerLocal, range, heading = CMath.toRadians(DEFAULT_VIEW.heading), pitch = CMath.toRadians(DEFAULT_VIEW.pitch)) {
    const frame = Transforms.eastNorthUpToFixedFrame(toWorld(centerLocal));
    camera.lookAtTransform(frame, new HeadingPitchRange(heading, pitch, range));
    scene.requestRender();
  }

  const colorFor = entry => {
    if (st.xray && !isServices(entry)) return Color.fromCssColorString(colorOf(entry));
    if (st.colorMode === 'discipline' || (st.colorMode === 'mep' && isServices(entry))) return Color.fromCssColorString(colorOf(entry));
    return Color.WHITE; // with HIGHLIGHT blending: the IFC material unchanged
  };
  const replaces = entry => Boolean(st.highlight) || Boolean(st.layers) || (st.xray && !isServices(entry)) || st.colorMode === 'discipline' || (st.colorMode === 'mep' && isServices(entry));

  function styleFor(entry) {
    const base = colorFor(entry);
    const alpha = st.xray ? xrayAlpha(entry) : 1;
    const tint = alpha < 1 ? Color.fromAlpha(base, alpha) : base;
    const storeyElevation = entry.storeyElevation;
    const style = new Cesium3DTileStyle();
    style.show = { evaluate: feature => {
      const globalId = feature.getProperty('globalId');
      // Spaces and helper objects are hidden unless shown, or unless they are among the highlighted elements (e.g. rooms failing a check).
      const inLayer = Boolean(st.layers && layerOf(entry.code, globalId));
      if (st.layers && st.isolate && !inLayer) return false;
      if (!st.showSpaces && !inLayer && !st.highlight?.get(entry.code)?.has(globalId) && (HIDDEN_BY_DEFAULT.has(feature.getProperty('ifcClass')) || MARKER.test(feature.getProperty('name') ?? ''))) return false;
      if (st.storeyLevels) {
        const storey = entry.index?.elementStorey?.[globalId];
        const elevation = storey ? storeyElevation.get(storey) : undefined;
        if (elevation === undefined || elevation === null || ![...st.storeyLevels].some(level => Math.abs(elevation - level) <= 0.01)) return false;
      }
      return true;
    } };
    style.color = {
      evaluateColor: (feature, result) => {
        const globalId = feature.getProperty('globalId');
        if (st.selected && st.selected.code === entry.code && st.selected.globalId === globalId) return Color.clone(SELECTED, result ?? new Color());
        if (st.layers) {
          const l = layerOf(entry.code, globalId);
          if (l) return Color.clone(st.pulse ? Color.lerp(l.color, Color.WHITE, 0.55, new Color()) : l.color, result ?? new Color());
          return Color.clone(st.dim ? GHOST : tint, result ?? new Color());
        }
        if (st.highlight) return Color.clone(st.highlight.get(entry.code)?.has(globalId) ? MAPPED : GHOST, result ?? new Color());
        return Color.clone(tint, result ?? new Color());
      },
      evaluate(feature) { return this.evaluateColor(feature); },
    };
    return style;
  }

  /** The Cesium models of an entry: one per loaded display part (a single part for most models). */
  const cesiumModels = entry => [...entry.parts.values()].map(part => part.model).filter(Boolean);
  function restyle(entry) {
    for (const model of cesiumModels(entry)) {
      model.colorBlendMode = replaces(entry) ? ColorBlendMode.REPLACE : ColorBlendMode.HIGHLIGHT;
      model.style = styleFor(entry);
    }
  }
  const showEntry = entry => { for (const model of cesiumModels(entry)) model.show = entry.visible; };
  function restyleAll() { for (const entry of st.models.values()) restyle(entry); scene.requestRender(); }

  function applySection() {
    for (const entry of st.models.values()) {
      for (const model of cesiumModels(entry)) {
        if (!st.section.on) { if (model.clippingPlanes) model.clippingPlanes.enabled = false; continue; }
        // Clipping planes are in the model's modelMatrix frame, i.e. IFC metres: keep everything below the cut.
        model.clippingPlanes = new ClippingPlaneCollection({
          planes: [new ClippingPlane(new Cartesian3(0, 0, -1), st.section.height)], edgeWidth: 1.2, edgeColor: Color.fromCssColorString('#d33b2f'),
        });
      }
    }
    scene.requestRender();
  }

  /**
   * What to frame: the visible models' trimmed extents in the building's own plan axes (index.fitFrame, principal axis
   * of the element centres), merged in the architecture model's axes. Returns { angle, center, points } or null.
   */
  function visibleFrame() {
    const entries = [...st.models.values()].filter(e => e.visible && (e.index?.fitFrame || e.index?.fitBox));
    if (!entries.length) return st.extent ? frameOfBox(st.extent) : null;
    const ref = entries.find(e => e.reference && e.index.fitFrame) ?? entries.find(e => /architect/i.test(e.discipline ?? '') && e.index.fitFrame) ?? entries.find(e => e.index.fitFrame);
    const angle = ref?.index.fitFrame.angle ?? 0;
    const [ca, sa] = [Math.cos(angle), Math.sin(angle)];
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const e of entries) {
      const f = e.index.fitFrame ?? { angle: 0, min: e.index.fitBox.min, max: e.index.fitBox.max };
      const [cb, sb] = [Math.cos(f.angle), Math.sin(f.angle)];
      for (const u of [f.min[0], f.max[0]]) for (const v of [f.min[1], f.max[1]]) {
        const x = u * cb - v * sb, y = u * sb + v * cb;
        const uu = x * ca + y * sa, vv = -x * sa + y * ca;
        u0 = Math.min(u0, uu); u1 = Math.max(u1, uu); v0 = Math.min(v0, vv); v1 = Math.max(v1, vv);
      }
      z0 = Math.min(z0, f.min[2]); z1 = Math.max(z1, f.max[2]);
    }
    if (st.storeyLevels?.size) { const levels = [...st.storeyLevels]; z0 = Math.min(...levels) - 0.5; z1 = Math.max(...levels) + 4; }
    // A section keeps everything below its horizontal plane (same IFC-metre frame): frame only what remains visible, so
    // the cut building is centred instead of sitting low under the empty height of the removed floors.
    if (st.section.on && st.section.height > z0 && st.section.height < z1) z1 = st.section.height;
    return frameOf(angle, [u0, v0, z0], [u1, v1, z1]);
  }
  function frameOf(angle, min, max) {
    const [ca, sa] = [Math.cos(angle), Math.sin(angle)];
    const points = [];
    for (const u of [min[0], max[0]]) for (const v of [min[1], max[1]]) for (const z of [min[2], max[2]]) points.push([u * ca - v * sa, u * sa + v * ca, z]);
    const center = [0, 1, 2].map(a => points.reduce((s, p) => s + p[a], 0) / points.length);
    return { angle, center, points };
  }
  const frameOfBox = box => (box ? frameOf(0, box.min, box.max) : null);

  /**
   * Frames `frame` so its larger projected dimension fills `fill` of the viewer, from a three-quarter view of the
   * building's long side (heading follows the building's plan axis). Range is solved from the corner points.
   */
  function fitView({ box = null, frame = box ? frameOfBox(box) : visibleFrame(), azimuth = 36, pitch = DEFAULT_VIEW.pitch, fill = 1, insets = null } = {}) {
    if (!frame) return;
    // Long axis u is at `angle` (counter-clockwise from east); look across it, turned by `azimuth`.
    const lookAngle = frame.angle + Math.PI / 2 + CMath.toRadians(azimuth);
    const heading = Math.atan2(Math.cos(lookAngle), Math.sin(lookAngle)); // Cesium heading: clockwise from north
    const { center } = frame;
    orbit(center, 1, heading, CMath.toRadians(pitch));
    const { right, up, direction } = camera; // in the orbit frame while lookAtTransform is set
    const canvas = scene.canvas;
    const aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
    const half = (camera.frustum.fov ?? CMath.toRadians(60)) / 2;
    const tanX = aspect >= 1 ? Math.tan(half) : Math.tan(half) * aspect;
    const tanY = aspect >= 1 ? Math.tan(half) / aspect : Math.tan(half);
    // Overlays on the canvas (insets, CSS px): fit into the free rectangle, then shift the target so the frame is centred
    // in it rather than in the canvas (an off-centre fit without changing the projection).
    const W = canvas.clientWidth || 1, H = canvas.clientHeight || 1;
    const ins = { left: 0, right: 0, top: 0, bottom: 0, ...(insets ?? {}) };
    const fx = Math.max(0.3, (W - ins.left - ins.right) / W), fy = Math.max(0.3, (H - ins.top - ins.bottom) / H);
    const r = [right.x, right.y, right.z], u = [up.x, up.y, up.z];
    let range = 1;
    for (const p of frame.points) {
      const c = new Cartesian3(p[0] - center[0], p[1] - center[1], p[2] - center[2]);
      const depth = Cartesian3.dot(c, direction);
      range = Math.max(range, Math.abs(Cartesian3.dot(c, right)) / (fill * fx * tanX) - depth, Math.abs(Cartesian3.dot(c, up)) / (fill * fy * tanY) - depth);
    }
    const ox = (ins.left - ins.right) / 2 / (W / 2) * tanX * range, oy = (ins.top - ins.bottom) / 2 / (H / 2) * tanY * range;
    const target = [0, 1, 2].map(a => center[a] - r[a] * ox + u[a] * oy);
    orbit(target, range, heading, CMath.toRadians(pitch));
  }

  async function load(entries, { translation = [0, 0, 0], extent = null } = {}) {
    st.matrix = sharedModelMatrix(translation);
    st.extent = extent;
    if (extent) fitView({ box: extent });
    const queue = [...entries].sort((a, b) => (a.glbBytes ?? 0) - (b.glbBytes ?? 0));
    const runOne = async model => {
      const entry = { ...model, parts: new Map(), index: null, elements: null, storeyElevation: new Map(), visible: true };
      st.models.set(model.code, entry);
      try {
        handlers.onProgress(model.code, { phase: 'index' });
        entry.index = await (await fetch(model.urls['index.json'], { credentials: 'same-origin', signal: st.abort.signal })).json();
        for (const storey of entry.index.storeys ?? []) entry.storeyElevation.set(storey.globalId, storey.elevation);
        // A very large model comes as display parts; the default ones load now, the others on request (loadPart).
        const parts = model.parts ?? [{ id: 'model', label: 'Model', onDemand: false, url: model.urls['model.glb'] }];
        for (const part of parts) entry.parts.set(part.id, { ...part, model: null, state: part.onDemand ? 'not_loaded' : 'queued' });
        for (const part of parts.filter(p => !p.onDemand)) await loadPart(entry, part.id);
        handlers.onProgress(model.code, { phase: 'ready' });
      } catch (error) {
        if (error?.name === 'AbortError') return;
        entry.error = String(error?.message ?? error);
        handlers.onProgress(model.code, { phase: 'failed', error: entry.error });
      }
      scene.requestRender();
    };
    // Two at a time: the large architecture model does not hold the small ones back.
    const workers = [0, 1].map(async () => { while (queue.length) await runOne(queue.shift()); });
    await Promise.all(workers);
    fitView();
  }

  async function loadPart(entry, partId) {
    const part = entry.parts.get(partId);
    if (!part || part.model || part.state === 'loading') return;
    part.state = 'loading';
    const bytes = await fetchWithProgress(part.url, (received, total) => handlers.onProgress(entry.code, { phase: 'download', part: partId, received, total }), st.abort.signal);
    handlers.onProgress(entry.code, { phase: 'build', part: partId });
    const url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
    try {
      const model = await Model.fromGltfAsync({ url, modelMatrix: st.matrix, upAxis: Axis.Z, forwardAxis: Axis.X, backFaceCulling: false });
      scene.primitives.add(model);
      await new Promise(resolve => { const remove = model.readyEvent.addEventListener(() => { remove(); resolve(); }); scene.requestRender(); });
      part.model = model;
      part.state = 'loaded';
    } catch (error) { part.state = 'failed'; throw error; } finally { URL.revokeObjectURL(url); }
    showEntry(entry);
    restyle(entry);
    applySection();
    scene.requestRender();
  }

  async function elementsOf(code) {
    const entry = st.models.get(code);
    if (!entry) return null;
    entry.elementsPromise ??= fetch(entry.urls['elements.json'], { credentials: 'same-origin' }).then(r => r.json()).then(json => {
      entry.elements = new Map(json.elements.filter(e => e.globalId).map(e => [e.globalId, e]));
      return entry.elements;
    });
    return entry.elementsPromise;
  }

  async function select(code, globalId) {
    st.selected = code && globalId ? { code, globalId } : null;
    restyleAll();
    if (!st.selected) { handlers.onSelect(null); return; }
    const entry = st.models.get(code);
    const element = (await elementsOf(code))?.get(globalId) ?? null;
    const storeyId = entry.index?.elementStorey?.[globalId] ?? null;
    const storey = entry.index?.storeys?.find(s => s.globalId === storeyId) ?? null;
    handlers.onSelect({ code, discipline: entry.discipline, globalId, element, storey, source: entry.source });
  }

  const handler = new ScreenSpaceEventHandler(scene.canvas);
  // Any manual camera input cancels an assistant camera flight (the user is in control).
  for (const type of ['pointerdown', 'wheel']) scene.canvas.addEventListener(type, () => st.flight?.cancel?.(), { passive: true });
  handler.setInputAction(click => {
    if (st.pan) return;
    const picked = scene.pick(click.position);
    if (picked && typeof picked.getProperty === 'function') {
      const entry = [...st.models.values()].find(candidate => cesiumModels(candidate).includes(picked.primitive));
      if (entry) { void select(entry.code, picked.getProperty('globalId')); return; }
    }
    void select(null, null);
  }, ScreenSpaceEventType.LEFT_CLICK);

  // Pan mode: a left-drag moves the camera in its own plane, scaled by the distance to the orbit centre.
  let drag = null;
  handler.setInputAction(down => { if (st.pan) drag = Cartesian2.clone(down.position); }, ScreenSpaceEventType.LEFT_DOWN);
  handler.setInputAction(() => { drag = null; }, ScreenSpaceEventType.LEFT_UP);
  handler.setInputAction(move => {
    if (!st.pan || !drag) return;
    const range = Cartesian3.magnitude(camera.position);
    camera.moveLeft((move.endPosition.x - drag.x) * range * 0.0016);
    camera.moveUp((move.endPosition.y - drag.y) * range * 0.0016);
    drag = Cartesian2.clone(move.endPosition);
    scene.requestRender();
  }, ScreenSpaceEventType.MOUSE_MOVE);

  function zoomToSelected() {
    const entry = st.selected && st.models.get(st.selected.code);
    const element = entry?.elements?.get(st.selected.globalId);
    if (!element?.bbox) return false;
    fitView({ box: { min: element.bbox.min.map(v => v - 1.5), max: element.bbox.max.map(v => v + 1.5) }, fill: 0.45 });
    return true;
  }

  /** The highlighted elements' storeys: their elevation band across the visible frame. */
  function highlightFrame() {
    const base = visibleFrame();
    if (!base || !st.highlight) return base;
    const elevations = [];
    for (const e of st.models.values()) {
      const ids = st.highlight.get(e.code);
      if (!ids) continue;
      for (const id of ids) { const s = e.index?.elementStorey?.[id]; const z = s ? e.storeyElevation.get(s) : null; if (z !== null && z !== undefined) elevations.push(z); if (elevations.length > 400) break; }
    }
    if (!elevations.length) return base;
    const [ca, sa] = [Math.cos(base.angle), Math.sin(base.angle)];
    const uv = base.points.map(([x, y]) => [x * ca + y * sa, -x * sa + y * ca]);
    return frameOf(base.angle, [Math.min(...uv.map(p => p[0])), Math.min(...uv.map(p => p[1])), Math.min(...elevations) - 0.5],
      [Math.max(...uv.map(p => p[0])), Math.max(...uv.map(p => p[1])), Math.max(...elevations) + 4]);
  }

  return {
    viewer, load, select, zoomToSelected,
    /** Fit the visible models (or a given box) in the three-quarter view. */
    fitView, resetView: () => fitView(),
    fitHighlight: (o = {}) => fitView({ frame: highlightFrame(), pitch: -34, ...o }),
    /**
     * Where the framed geometry lands on the canvas (read-only, for checks): the screen box of the visible frame's
     * corners (the highlighted elements when a mapping is shown) in CSS pixels relative to the canvas, and the canvas size.
     */
    projectedFrame() {
      const frame = st.highlight ? highlightFrame() : visibleFrame();
      if (!frame) return null;
      scene.render?.(); // the camera of this frame
      const pts = frame.points.map(p => SceneTransforms.worldToWindowCoordinates(scene, toWorld(p))).filter(Boolean);
      if (!pts.length) return null;
      const c = scene.canvas;
      return { canvas: [c.clientWidth, c.clientHeight], min: [Math.min(...pts.map(q => q.x)), Math.min(...pts.map(q => q.y))], max: [Math.max(...pts.map(q => q.x)), Math.max(...pts.map(q => q.y))] };
    },
    /** The selected element ({ code, globalId }) or null (read-only; used as screen context by Ask the Twin). */
    selection: () => (st.selected ? { ...st.selected } : null),
    models: () => st.models,
    container,
    /** Move the canvas into another panel (the models stay loaded). */
    attach(target) { if (container.parentElement !== target) target.append(container); viewer.useDefaultRenderLoop = true; viewer.resize(); scene.requestRender(); },
    setHandlers(next) { Object.assign(handlers, { onSelect: () => {}, onProgress: () => {} }, next); },
    /** Back to the default presentation: all models, all levels, MEP colours, no highlight, selection, X-ray or section. */
    resetState() {
      st.flight?.cancel?.(); st.layers = null; st.isolate = false; st.dim = true; st.pulse = false;
      st.selected = null; st.highlight = null; st.storeyLevels = null; st.showSpaces = false; st.colorMode = 'mep'; st.xray = false; st.pan = false;
      scene.screenSpaceCameraController.enableRotate = true;
      for (const entry of st.models.values()) { entry.visible = true; showEntry(entry); }
      st.section = { on: false, height: 0 };
      applySection(); restyleAll();
    },
    setVisible(code, visible) { const entry = st.models.get(code); if (!entry) return; entry.visible = visible; showEntry(entry); scene.requestRender(); },
    isolate(code) { for (const [c, entry] of st.models) { entry.visible = c === code; showEntry(entry); } scene.requestRender(); },
    showAll() { for (const entry of st.models.values()) { entry.visible = true; showEntry(entry); } scene.requestRender(); },
    async loadPart(code, partId) {
      const entry = st.models.get(code);
      if (!entry) return;
      try { await loadPart(entry, partId); handlers.onProgress(code, { phase: 'ready' }); } catch (error) { if (error?.name !== 'AbortError') handlers.onProgress(code, { phase: 'part_failed', part: partId, error: String(error?.message ?? error) }); }
    },
    /** Highlight the elements of a confirmed activity mapping ({code: [GlobalIds]}); null clears it. */
    setHighlight(byCode) { st.highlight = byCode ? new Map(Object.entries(byCode).map(([code, ids]) => [code, new Set(ids)])) : null; restyleAll(); },
    /** How many highlighted GlobalIds exist in the loaded models (for checks and the banner). */
    highlightCount() {
      if (!st.highlight) return 0;
      let n = 0;
      for (const [code, ids] of st.highlight) { const known = st.models.get(code)?.index?.elementClass; if (known) for (const id of ids) if (known[id]) n += 1; }
      return n;
    },
    isHighlighted: (code, globalId) => Boolean(st.highlight?.get(code)?.has(globalId)),
    /** Camera around a point of the building (IFC metres), for scripted views. */
    orbitTo(centerLocal, range, headingDeg = DEFAULT_VIEW.heading, pitchDeg = DEFAULT_VIEW.pitch) { orbit(centerLocal, range, CMath.toRadians(headingDeg), CMath.toRadians(pitchDeg)); },
    setStoreyLevel(elevation) { st.storeyLevels = elevation === null || elevation === undefined ? null : new Set([elevation]); restyleAll(); },
    /** Show only elements on these storey elevations (metres); null or empty shows every storey. */
    setStoreyLevels(elevations) { st.storeyLevels = elevations?.length ? new Set(elevations) : null; restyleAll(); },
    storeyLevels: () => (st.storeyLevels ? [...st.storeyLevels] : []),
    /** 'orbit' (left-drag rotates around the building) or 'pan' (left-drag moves the view sideways and up/down). */
    setNavigationMode(mode) { st.pan = mode === 'pan'; scene.screenSpaceCameraController.enableRotate = !st.pan; },
    setShowSpaces(on) { st.showSpaces = on; restyleAll(); },
    /** 'ifc' (source materials) · 'mep' (electrical and HVAC in discipline colours) · 'discipline' (every model). */
    setColorMode(mode) { st.colorMode = mode; restyleAll(); },
    colorMode: () => st.colorMode,
    /** Architecture and structure made translucent to show the services inside. Presentation only. */
    setXray(on) { st.xray = on; restyleAll(); },
    xray: () => st.xray,
    setSection(on, height = st.section.height) { st.section = { on, height }; applySection(); },
    section: () => ({ ...st.section }),
    // ---------------------------------------------------------------- Ask the Twin visual actions (Phase 5.3)
    /**
     * Semantic highlight layers, e.g. [{ key: 'failed', color: '#d92d20', byCode: { STR: [ids] } }]; null clears them.
     * `isolate` hides everything else, `dim` ghosts it (otherwise the context keeps its normal colours). Presentation only.
     */
    setLayers(layers, { isolate = false, dim = true } = {}) {
      st.layers = layers?.length ? layers.map(l => ({ key: l.key, color: Color.fromCssColorString(l.color), ids: new Map(Object.entries(l.byCode ?? {}).map(([code, ids]) => [code, new Set(ids)])) })) : null;
      st.isolate = Boolean(st.layers && isolate); st.dim = dim; restyleAll();
    },
    setIsolate(on) { st.isolate = Boolean(st.layers && on); restyleAll(); },
    setDim(on) { st.dim = on; restyleAll(); },
    layerState: () => ({ layers: (st.layers ?? []).map(l => ({ key: l.key, count: [...l.ids.values()].reduce((n, s) => n + s.size, 0) })), isolate: st.isolate, dim: st.dim }),
    /** What a layer request actually shows: requested ids, ids with geometry in the loaded model, models not loaded. */
    layerReport(byCode) {
      const out = { requested: 0, renderable: 0, notRenderable: 0, modelsNotLoaded: [], byModel: {} };
      for (const [code, ids] of Object.entries(byCode ?? {})) {
        const entry = st.models.get(code);
        const known = entry?.index?.elementClass;
        const loaded = Boolean(entry && cesiumModels(entry).length);
        const r = known && loaded ? ids.filter(id => known[id]).length : 0;
        out.requested += ids.length; out.renderable += r; out.notRenderable += ids.length - r;
        if (!loaded) out.modelsNotLoaded.push(code);
        out.byModel[code] = { requested: ids.length, renderable: r, loaded, versionId: entry?.source?.versionId ?? null };
      }
      return out;
    },
    /** Elements' bounding box (IFC metres) from the element metadata; at most `limit` elements are read. */
    async boxOf(byCode, limit = 3000) {
      let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], n = 0;
      for (const [code, ids] of Object.entries(byCode ?? {})) {
        const els = await elementsOf(code);
        for (const id of ids) {
          if (n >= limit) break;
          const b = els?.get(id)?.bbox;
          if (!b) continue;
          n += 1; min = min.map((v, i) => Math.min(v, b.min[i])); max = max.map((v, i) => Math.max(v, b.max[i]));
        }
      }
      return n ? { min, max, count: n } : null;
    },
    /**
     * Animated camera move to frame a box (bounding-volume based; padded so the camera stays outside the geometry).
     * Cancelled by any user camera input or by a newer flight; instant with prefers-reduced-motion. Resolves
     * { done: true } or { done: false, cancelled: true }.
     */
    flyToBox(box, { pitch = -38, azimuth = 30, fill = 0.55, padding = 1.5, duration = 1.1 } = {}) {
      if (!box) return Promise.resolve({ done: false, reason: 'no box' });
      const padded = { min: box.min.map(v => v - padding), max: box.max.map(v => v + padding) };
      const prev = { position: Cartesian3.clone(camera.positionWC), direction: Cartesian3.clone(camera.directionWC), up: Cartesian3.clone(camera.upWC) };
      fitView({ box: padded, pitch, azimuth, fill });
      const target = { position: Cartesian3.clone(camera.positionWC), direction: Cartesian3.clone(camera.directionWC), up: Cartesian3.clone(camera.upWC), transform: Matrix4.clone(camera.transform), local: { position: Cartesian3.clone(camera.position), direction: Cartesian3.clone(camera.direction), up: Cartesian3.clone(camera.up) } };
      const settle = () => { camera.lookAtTransform(target.transform); camera.position = Cartesian3.clone(target.local.position, camera.position); camera.direction = Cartesian3.clone(target.local.direction, camera.direction); camera.up = Cartesian3.clone(target.local.up, camera.up); scene.requestRender(); };
      st.flight?.cancel?.();
      if (reducedMotion() || duration <= 0) { st.lastFlight = { center: frameOfBox(padded).center, at: Date.now(), animated: false }; return Promise.resolve({ done: true, animated: false }); }
      camera.lookAtTransform(Matrix4.IDENTITY);
      camera.setView({ destination: prev.position, orientation: { direction: prev.direction, up: prev.up } });
      return new Promise(resolve => {
        let finished = false;
        const end = res => { if (finished) return; finished = true; st.flight = null; resolve(res); };
        st.flight = { cancel: () => { camera.cancelFlight(); end({ done: false, cancelled: true }); } };
        camera.flyTo({ destination: target.position, orientation: { direction: target.direction, up: target.up }, duration,
          complete: () => { settle(); st.lastFlight = { center: frameOfBox(padded).center, at: Date.now(), animated: true }; end({ done: true, animated: true }); },
          cancel: () => end({ done: false, cancelled: true }) });
        scene.requestRender();
      });
    },
    cancelFlight() { const f = st.flight; if (f) f.cancel(); return Boolean(f); },
    flightActive: () => Boolean(st.flight),
    lastFlight: () => (st.lastFlight ? { ...st.lastFlight } : null),
    /** A short pulse of the highlighted layers (twice), never continuous; none with prefers-reduced-motion. */
    pulse(times = 2) {
      if (reducedMotion() || !st.layers) return;
      let k = 0;
      const tick = () => { st.pulse = !st.pulse; restyleAll(); k += 1; if (k < times * 2) setTimeout(tick, 280); else { st.pulse = false; restyleAll(); } };
      tick();
    },
    /** Everything Ask the Twin may change, to put the viewer back exactly as the user had it. */
    snapshot() {
      return { layers: st.layers?.map(l => ({ key: l.key, color: l.color.toCssColorString(), byCode: Object.fromEntries([...l.ids].map(([c, ids]) => [c, [...ids]])) })) ?? null, isolate: st.isolate, dim: st.dim,
        highlight: st.highlight ? Object.fromEntries([...st.highlight].map(([c, ids]) => [c, [...ids]])) : null, storeyLevels: st.storeyLevels ? [...st.storeyLevels] : null, xray: st.xray, colorMode: st.colorMode,
        visible: Object.fromEntries([...st.models].map(([c, e]) => [c, e.visible])), selected: st.selected ? { ...st.selected } : null, section: { ...st.section },
        camera: { transform: Matrix4.clone(camera.transform), position: Cartesian3.clone(camera.position), direction: Cartesian3.clone(camera.direction), up: Cartesian3.clone(camera.up) } };
    },
    restore(snap, { camera: withCamera = true } = {}) {
      if (!snap) return;
      st.flight?.cancel?.();
      st.layers = null; st.isolate = false; st.dim = true;
      if (snap.layers) this.setLayers(snap.layers, { isolate: snap.isolate, dim: snap.dim });
      st.highlight = snap.highlight ? new Map(Object.entries(snap.highlight).map(([c, ids]) => [c, new Set(ids)])) : null;
      st.storeyLevels = snap.storeyLevels ? new Set(snap.storeyLevels) : null; st.xray = snap.xray; st.colorMode = snap.colorMode; st.selected = snap.selected;
      for (const [c, v] of Object.entries(snap.visible)) { const e = st.models.get(c); if (e) { e.visible = v; showEntry(e); } }
      st.section = { ...snap.section }; applySection(); restyleAll();
      if (withCamera && snap.camera) { camera.lookAtTransform(snap.camera.transform); camera.position = Cartesian3.clone(snap.camera.position, camera.position); camera.direction = Cartesian3.clone(snap.camera.direction, camera.direction); camera.up = Cartesian3.clone(snap.camera.up, camera.up); scene.requestRender(); }
    },
    /**
     * Phase 5.4: the current view as a PNG data URL, read inside the next rendered frame (the WebGL buffer is not
     * preserved, so it is only readable while the frame is current), on a light background since the scene is
     * transparent, scaled to at most maxWidth. It changes nothing in the viewer. → Promise<{ dataUrl, width, height } | null>
     */
    capture({ maxWidth = 1600, background = '#eef1f5', timeoutMs = 4000 } = {}) {
      return new Promise(resolve => {
        let done = false;
        const finish = v => { if (!done) { done = true; remove(); clearTimeout(timer); resolve(v); } };
        const remove = scene.postRender.addEventListener(() => {
          try {
            const c = scene.canvas;
            if (!c.width || !c.height) return finish(null);
            const k = Math.min(1, maxWidth / c.width);
            const o = document.createElement('canvas'); o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
            const g = o.getContext('2d'); g.fillStyle = background; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0, o.width, o.height);
            return finish({ dataUrl: o.toDataURL('image/png'), width: o.width, height: o.height });
          } catch { return finish(null); }
        });
        const timer = setTimeout(() => finish(null), timeoutMs);
        scene.requestRender();
        if (!viewer.useDefaultRenderLoop) viewer.render(); // parked (no render loop): draw the one frame to capture
      });
    },
    /** The camera's world position (for tests: did the camera move?). */
    cameraPosition: () => { const p = camera.positionWC; return [p.x, p.y, p.z]; },
    destroy() { st.abort.abort(); handler.destroy(); viewer.destroy(); container.remove(); },
  };
}
