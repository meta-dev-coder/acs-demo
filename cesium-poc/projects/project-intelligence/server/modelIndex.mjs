/**
 * The federated-viewer index of one converted model, and the alignment check across models.
 *
 * Built from the shared converter's elements (GlobalId, class, placement, bounding box, spatial container,
 * aggregation) and the IFC text itself for the storey Elevation attribute, which the converter does not keep.
 * Nothing is estimated: a storey without a stated elevation has `elevation: null`, and an element whose spatial
 * container cannot be resolved has no storey.
 */
import { stepArgs } from '../../../shared/server/ifc/georef.mjs';

export const INDEX_VERSION = 6;

/** Classes whose positions two disciplines should agree on (the architect's column is the engineer's column). */
const ANCHOR_CLASSES = Object.freeze(['IfcColumn', 'IfcWall']);
const ALIGNMENT_MARKER = /alignment|kohdistus|survey\s*point|origin\s*marker/i;

/** Classes that answer "does this model contain cable trays / ducts?" (IFC4 names and their IFC2X3 equivalents). */
const MEP_CLASSES = Object.freeze({
  cableCarriers: ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'],
  cables: ['IfcCableSegment', 'IfcCableFitting'],
  ducts: ['IfcDuctSegment', 'IfcDuctFitting', 'IfcDuctSilencer'],
  airTerminals: ['IfcAirTerminal', 'IfcAirTerminalBox'],
  electricalEquipment: ['IfcElectricDistributionBoard', 'IfcElectricDistributionPoint', 'IfcLightFixture', 'IfcOutlet', 'IfcSwitchingDevice', 'IfcProtectiveDevice'],
  genericFlow: ['IfcFlowSegment', 'IfcFlowFitting', 'IfcFlowTerminal', 'IfcFlowController', 'IfcDistributionElement', 'IfcBuildingElementProxy'],
});

/** IFC2X3 exports often model trays and ducts as generic flow segments; the name or object type says which. */
const NAME_HINTS = Object.freeze({ cableCarriers: /cable\s*tray|kaapelihylly|cable\s*ladder|trunking|kouru/i, ducts: /\bduct|kanava|ilmakanava/i });

/** IfcBuildingStorey Elevation (attribute 10) by GlobalId, in metres. */
export function storeyElevations(stepText, unitScale = 1) {
  const out = new Map();
  const re = /^#\d+\s*=\s*IFCBUILDINGSTOREY\s*(\(.*\));\s*$/gim;
  for (const match of String(stepText).matchAll(re)) {
    const args = stepArgs(match[1]);
    const globalId = args[0]?.startsWith("'") ? args[0].slice(1, -1) : null;
    const raw = args[9];
    const elevation = raw && raw !== '$' && raw !== '*' && Number.isFinite(Number(raw)) ? Math.round(Number(raw) * unitScale * 1000) / 1000 : null;
    if (globalId) out.set(globalId, elevation);
  }
  return out;
}

const round = (n, d = 3) => (n === null || n === undefined ? null : Math.round(n * 10 ** d) / 10 ** d);

function unionBox(boxes) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const box of boxes) for (let a = 0; a < 3; a += 1) { min[a] = Math.min(min[a], box.min[a]); max[a] = Math.max(max[a], box.max[a]); }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

export function buildModelIndex({ elements, diagnostics, stepText, code, discipline }) {
  const byGlobalId = new Map(elements.filter(element => element.globalId).map(element => [element.globalId, element]));
  const elevations = storeyElevations(stepText, diagnostics?.lengthUnitScale ?? 1);
  const storeys = elements.filter(element => element.ifcClass === 'IfcBuildingStorey').map(element => ({
    globalId: element.globalId, name: element.name, longName: null,
    elevation: elevations.get(element.globalId) ?? null,
    elevationBasis: elevations.get(element.globalId) !== undefined && elevations.get(element.globalId) !== null ? 'IfcBuildingStorey.Elevation' : null,
    placementZ: element.placement?.origin?.[2] ?? null,
    elementCount: 0,
  }));
  const storeyIds = new Set(storeys.map(storey => storey.globalId));
  const buildings = elements.filter(element => element.ifcClass === 'IfcBuilding').map(element => ({ globalId: element.globalId, name: element.name }));
  const site = elements.find(element => element.ifcClass === 'IfcSite') ?? null;

  /** The storey an element belongs to: its spatial container, walking up through spaces and assemblies. */
  const storeyOf = element => {
    let current = element;
    for (let depth = 0; current && depth < 8; depth += 1) {
      const container = current.spatialContainer?.globalId;
      if (container && storeyIds.has(container)) return container;
      const next = (container && byGlobalId.get(container)) || (current.aggregatedBy && byGlobalId.get(current.aggregatedBy)) || null;
      if (next && storeyIds.has(next.globalId)) return next.globalId;
      current = next;
    }
    return null;
  };
  const elementStorey = {};
  /** IFC class of every element with geometry, so activity mappings can be validated and resolved from the index alone. */
  const elementClass = {};
  const storeyCounts = new Map();
  let withGeometryNoStorey = 0;
  for (const element of elements) {
    if (element.featureId === null || element.featureId === undefined || !element.globalId) continue;
    elementClass[element.globalId] = element.ifcClass;
    const storey = storeyOf(element);
    if (storey) { elementStorey[element.globalId] = storey; storeyCounts.set(storey, (storeyCounts.get(storey) ?? 0) + 1); } else withGeometryNoStorey += 1;
  }
  for (const storey of storeys) storey.elementCount = storeyCounts.get(storey.globalId) ?? 0;
  storeys.sort((a, b) => (a.elevation ?? a.placementZ ?? 0) - (b.elevation ?? b.placementZ ?? 0));

  const classCounts = {};
  for (const element of elements) if (element.featureId !== null && element.featureId !== undefined) classCounts[element.ifcClass] = (classCounts[element.ifcClass] ?? 0) + 1;
  const mep = {};
  for (const [group, classes] of Object.entries(MEP_CLASSES)) mep[group] = classes.reduce((sum, name) => sum + (classCounts[name] ?? 0), 0);
  const hinted = group => elements.filter(element => element.featureId !== null && element.featureId !== undefined
    && MEP_CLASSES.genericFlow.includes(element.ifcClass) && NAME_HINTS[group].test(`${element.name ?? ''} ${element.objectType ?? ''}`)).length;
  mep.cableCarriersByName = hinted('cableCarriers');
  mep.ductsByName = hinted('ducts');

  const bbox = unionBox(elements.filter(element => element.bbox && element.featureId !== null).map(element => element.bbox));
  // The box the viewer frames on first open: element centres trimmed to the 1st–99th percentile per axis (so a survey
  // marker at the IFC origin or a stray proxy does not shrink the building), padded by the median element half-size.
  // Display only; alignment checks use the untrimmed geometry.
  const centres = elements.filter(e => e.bbox && e.featureId !== null && e.featureId !== undefined && !ALIGNMENT_MARKER.test(`${e.name ?? ''} ${e.objectType ?? ''}`))
    .map(e => [0, 1, 2].map(a => (e.bbox.min[a] + e.bbox.max[a]) / 2));
  let fitBox = null;
  if (centres.length) {
    const q = (a, f) => { const v = centres.map(c => c[a]).sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.max(0, Math.floor(f * (v.length - 1))))]; };
    fitBox = { min: [0, 1, 2].map(a => round(q(a, 0.01) - 1)), max: [0, 1, 2].map(a => round(q(a, 0.99) + 1)) };
  }
  // The same trimmed extent in the building's own plan axes (principal axis of the element centres), so the viewer can
  // frame a building that is rotated in the IFC frame without the empty corners of an axis-aligned box.
  let fitFrame = null;
  if (centres.length > 10) {
    const mx = centres.reduce((s, c) => s + c[0], 0) / centres.length, my = centres.reduce((s, c) => s + c[1], 0) / centres.length;
    let sxx = 0, syy = 0, sxy = 0;
    for (const [x, y] of centres) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const [ca, sa] = [Math.cos(angle), Math.sin(angle)];
    const uvz = centres.map(([x, y, z]) => [x * ca + y * sa, -x * sa + y * ca, z]);
    const q = (a, f) => { const v = uvz.map(c => c[a]).sort((x, y) => x - y); return v[Math.min(v.length - 1, Math.max(0, Math.floor(f * (v.length - 1))))]; };
    fitFrame = { angle: round(angle, 6), min: [0, 1, 2].map(a => round(q(a, 0.01) - 1)), max: [0, 1, 2].map(a => round(q(a, 0.99) + 1)) };
  }
  // Plan centroids of load-bearing elements, for the geometric alignment check (the same column in two models).
  const anchors = {};
  for (const cls of ANCHOR_CLASSES) {
    const list = elements.filter(element => element.ifcClass === cls && element.bbox).map(element => [
      round((element.bbox.min[0] + element.bbox.max[0]) / 2), round((element.bbox.min[1] + element.bbox.max[1]) / 2), round(element.bbox.min[2])]);
    if (list.length) anchors[cls] = list;
  }
  return {
    indexVersion: INDEX_VERSION, code, discipline,
    schema: diagnostics?.schema ?? null, lengthUnitScale: diagnostics?.lengthUnitScale ?? null,
    georeference: diagnostics?.georeference ?? null,
    site: site ? { globalId: site.globalId, name: site.name, placement: site.placement ?? null } : null,
    buildings, storeys, elementStorey, elementClass, withGeometryNoStorey,
    classCounts, mep, bbox, fitBox, fitFrame, anchors,
    // Survey/alignment objects some authoring teams place at the shared origin (VTT: "Kohdistuskappale", "Alignment_Cube").
    alignmentMarkers: elements.filter(element => element.bbox && ALIGNMENT_MARKER.test(`${element.name ?? ''} ${element.objectType ?? ''}`))
      .map(element => ({ globalId: element.globalId, name: element.name, ifcClass: element.ifcClass, bbox: element.bbox })),
    elements: diagnostics?.elements ?? elements.length, withGeometry: diagnostics?.withGeometry ?? null,
  };
}

const normaliseStorey = name => String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Whether the converted models share one coordinate frame. The models are never re-centred individually; this
 * check reports what the files state and how well they agree, and picks one translation applied to all of them.
 */
export function analyseFederation(indexes, { reference = 'ARK', storeyToleranceM = 0.05, overlapThreshold = 0.8 } = {}) {
  const ref = indexes.find(index => index.code === reference) ?? indexes[0] ?? null;
  if (!ref) return { status: 'no_models', models: [], checks: [], frame: null };
  const checks = [];
  const push = (id, label, status, detail, data) => checks.push({ id, label, status, detail, ...(data ? { data } : {}) });

  // Units: the converter writes metres; the files' own units are reported.
  const units = indexes.map(index => ({ code: index.code, lengthUnitScale: index.lengthUnitScale, lengthUnit: index.georeference?.lengthUnit ?? null }));
  push('units', 'Length units', 'pass', `All geometry is written in metres. Source units: ${units.map(u => `${u.code} ${u.lengthUnit ?? 'unstated'} (×${u.lengthUnitScale})`).join(', ')}.`, units);

  // Georeferencing.
  const conversions = indexes.map(index => ({ code: index.code, mapConversion: index.georeference?.mapConversion ?? null, crs: index.georeference?.projectedCrs?.name ?? null,
    siteRef: index.georeference?.site ? { lat: index.georeference.site.refLatitude, lon: index.georeference.site.refLongitude, elevation: index.georeference.site.refElevation } : null }));
  const withConversion = conversions.filter(c => c.mapConversion);
  push('georef', 'Georeferencing (IfcMapConversion)', withConversion.length === indexes.length ? 'pass' : 'info',
    withConversion.length === 0
      ? 'No model states an IfcMapConversion. The models are shown in their shared local engineering coordinates; no geographic position is claimed.'
      : `${withConversion.length} of ${indexes.length} models state an IfcMapConversion (${[...new Set(withConversion.map(c => c.crs ?? 'unnamed CRS'))].join(', ')}). Shown in local engineering coordinates.`,
    conversions);

  // Site placement: the same origin and rotation in every file means one shared project base point.
  const sitePlacements = indexes.map(index => ({ code: index.code, origin: index.site?.placement?.origin ?? null, xAxis: index.site?.placement?.xAxis ?? null }));
  const refSite = sitePlacements.find(s => s.code === ref.code);
  const siteDiff = sitePlacements.filter(s => s.origin && refSite?.origin).map(s => ({
    code: s.code, offsetM: round(Math.hypot(...s.origin.map((v, i) => v - refSite.origin[i]))),
    rotationDeg: s.xAxis && refSite.xAxis ? round(Math.acos(Math.max(-1, Math.min(1, s.xAxis[0] * refSite.xAxis[0] + s.xAxis[1] * refSite.xAxis[1] + s.xAxis[2] * refSite.xAxis[2]))) * 180 / Math.PI, 3) : null,
  }));
  const siteMismatch = siteDiff.filter(d => d.offsetM > 0.01 || (d.rotationDeg ?? 0) > 0.01);
  // Informational: files exported from different tools may state the rotation on IfcSite or in the elements' own
  // placements. Whether the geometry agrees is decided by the shared-element, extent and storey checks.
  push('site', 'IfcSite placement (project base point)', siteMismatch.length ? 'info' : sitePlacements.every(s => s.origin) ? 'pass' : 'info',
    siteMismatch.length ? `IfcSite placement differs from ${ref.code} in ${siteMismatch.map(d => `${d.code} (${d.offsetM} m, ${d.rotationDeg}°)`).join(', ')}. Element geometry is still compared below.`
      : sitePlacements.every(s => s.origin) ? `Every model places IfcSite at the same origin and rotation as ${ref.code}.` : 'Not every model has an IfcSite placement.', siteDiff);

  // Extent overlap: each model's plan extent should sit inside the architecture's.
  const overlaps = indexes.filter(index => index.bbox && ref.bbox).map(index => {
    const [a, b] = [index.bbox, ref.bbox];
    const ix = Math.max(0, Math.min(a.max[0], b.max[0] + 1) - Math.max(a.min[0], b.min[0] - 1));
    const iy = Math.max(0, Math.min(a.max[1], b.max[1] + 1) - Math.max(a.min[1], b.min[1] - 1));
    const area = Math.max(1e-9, (a.max[0] - a.min[0]) * (a.max[1] - a.min[1]));
    return { code: index.code, insideReference: round(Math.min(1, (ix * iy) / area), 3), bbox: { min: a.min.map(v => round(v, 2)), max: a.max.map(v => round(v, 2)) } };
  });
  const poor = overlaps.filter(o => o.code !== ref.code && o.insideReference < overlapThreshold);
  push('extent', `Plan extent within ${ref.code}`, poor.length ? 'fail' : 'pass',
    poor.length ? `${poor.map(o => `${o.code} ${Math.round(o.insideReference * 100)}%`).join(', ')} of the plan extent lies within ${ref.code}: the models do not share a frame as authored.`
      : `Every model's plan extent lies within ${ref.code} (≥ ${Math.round(overlapThreshold * 100)}%).`, overlaps);

  // Storey elevations: matched by name, else by the nearest reference storey within 0.5 m (disciplines often name
  // storeys differently, e.g. "02_Kerros" and "Level_02").
  const refWithElevation = ref.storeys.filter(s => s.elevation !== null);
  const refByName = new Map(refWithElevation.map(s => [normaliseStorey(s.name), s]));
  const storeyRows = [];
  for (const index of indexes) {
    if (index === ref) continue;
    for (const storey of index.storeys) {
      let match = refByName.get(normaliseStorey(storey.name)) ?? null, basis = match ? 'name' : null;
      if (!match && storey.elevation !== null) {
        const nearest = refWithElevation.reduce((best, s) => (!best || Math.abs(s.elevation - storey.elevation) < Math.abs(best.elevation - storey.elevation) ? s : best), null);
        if (nearest && Math.abs(nearest.elevation - storey.elevation) <= 0.5) { match = nearest; basis = 'elevation'; }
      }
      storeyRows.push({ code: index.code, storey: storey.name, elevation: storey.elevation, reference: match?.name ?? null, referenceElevation: match?.elevation ?? null,
        basis, diffM: match && storey.elevation !== null ? round(storey.elevation - match.elevation) : null });
    }
  }
  const compared = storeyRows.filter(row => row.diffM !== null);
  const unmatched = storeyRows.filter(row => row.diffM === null);
  const off = compared.filter(row => Math.abs(row.diffM) > storeyToleranceM);
  push('storeys', `Storey elevations against ${ref.code}`, !compared.length ? 'info' : off.length ? 'review' : 'pass',
    (!compared.length ? 'No storey could be matched to the reference model by name or elevation.'
      : off.length ? `${off.length} of ${compared.length} matched storeys differ by more than ${storeyToleranceM} m (largest ${Math.max(...off.map(r => Math.abs(r.diffM)))} m).`
        : `${compared.length} storeys agree with ${ref.code} within ${storeyToleranceM} m.`)
      + (unmatched.length ? ` Not matched: ${unmatched.map(r => `${r.code} "${r.storey}"${r.elevation === null ? ' (no elevation stated)' : ''}`).join(', ')}.` : ''), storeyRows);

  // Shared elements: the same column or wall modelled by two disciplines should sit at the same plan position.
  const shared = [];
  for (const index of indexes) {
    if (index === ref) continue;
    for (const cls of ANCHOR_CLASSES) {
      const mine = index.anchors?.[cls] ?? [], theirs = ref.anchors?.[cls] ?? [];
      if (mine.length < 5 || theirs.length < 5) continue;
      const distances = mine.map(p => Math.min(...theirs.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))).sort((a, b) => a - b);
      shared.push({ code: index.code, ifcClass: cls, count: mine.length, medianM: round(distances[distances.length >> 1]), p25M: round(distances[Math.floor(distances.length / 4)]) });
    }
  }
  const sharedBad = shared.filter(row => row.p25M > 0.05);
  push('sharedElements', `Shared elements against ${ref.code}`, !shared.length ? 'info' : sharedBad.length ? 'fail' : 'pass',
    !shared.length ? `No other model shares column or wall elements with ${ref.code}, so plan alignment is checked by extent and storeys only.`
      : sharedBad.length ? `Elements expected to coincide do not: ${sharedBad.map(r => `${r.code} ${r.ifcClass} median ${r.medianM} m`).join(', ')}.`
        : shared.map(r => `${r.code} ${r.ifcClass}: ${r.count} elements, median plan offset ${r.medianM} m to the nearest ${ref.code} ${r.ifcClass}`).join('; ') + '.', shared);

  // Alignment markers: the same marker object modelled in several files must sit at the same coordinates.
  const markers = indexes.flatMap(index => (index.alignmentMarkers ?? []).map(marker => ({ code: index.code, name: marker.name, min: marker.bbox.min, max: marker.bbox.max })));
  const refMarker = markers.find(marker => marker.code === ref.code);
  const markerRows = refMarker ? markers.filter(marker => marker.code !== ref.code).map(marker => ({ ...marker,
    offsetM: round(Math.max(...[0, 1, 2].flatMap(a => [Math.abs(marker.min[a] - refMarker.min[a]), Math.abs(marker.max[a] - refMarker.max[a])]))) })) : [];
  push('markers', 'Alignment marker objects', !markerRows.length ? 'info' : markerRows.some(row => row.offsetM > 0.01) ? 'fail' : 'pass',
    !markers.length ? 'No alignment marker object found in the models.'
      : !markerRows.length ? `Only ${[...new Set(markers.map(m => m.code))].join(', ')} contain an alignment marker; nothing to compare.`
        : markerRows.map(row => `${row.code} "${row.name}" ${row.offsetM <= 0.01 ? 'coincides with' : `is ${row.offsetM} m from`} ${ref.code} "${refMarker.name}"`).join('; ')
          + ` (marker box ${refMarker.min.join(', ')} → ${refMarker.max.join(', ')} m). Models without one: ${indexes.filter(i => !(i.alignmentMarkers ?? []).length).map(i => i.code).join(', ') || 'none'}.`, markers);

  // One translation for all models: only when the coordinates are large enough to lose precision on the GPU.
  const all = indexes.map(index => index.bbox).filter(Boolean);
  const extent = unionBox(all);
  const magnitude = extent ? Math.max(...extent.min.map(Math.abs), ...extent.max.map(Math.abs)) : 0;
  const shift = magnitude > 10_000 && ref.bbox ? [Math.floor(ref.bbox.min[0]), Math.floor(ref.bbox.min[1]), 0] : [0, 0, 0];
  push('precision', 'Coordinate magnitude', magnitude > 100_000 ? 'review' : 'pass',
    magnitude > 100_000 ? `Coordinates reach ${Math.round(magnitude)} m; single-precision vertex positions lose centimetres at this range.`
      : `Largest coordinate ${round(magnitude, 1)} m from the IFC origin.`);

  const failed = checks.some(c => c.status === 'fail');
  const review = checks.some(c => c.status === 'review');
  return {
    status: failed ? 'misaligned' : review ? 'review' : 'aligned',
    reference: ref.code,
    frame: {
      kind: withConversion.length === indexes.length && new Set(withConversion.map(c => JSON.stringify(c.mapConversion))).size === 1 ? 'IFC_MAP_CONVERSION_SHARED' : 'LOCAL_ENGINEERING',
      description: 'IFC engineering coordinates as authored (metres, Z up). One translation is applied identically to every model; no model is centred on its own.',
      sharedTranslation: shift,
      geographic: false,
    },
    extent: extent && { min: extent.min.map(v => round(v, 2)), max: extent.max.map(v => round(v, 2)) },
    checks,
  };
}
