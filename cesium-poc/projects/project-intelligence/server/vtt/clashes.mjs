/**
 * VTT ADAPTER (demonstration dataset only; run by the offline tools/pi-vtt-*.mjs, never for another project).
 * A limited, reproducible geometric coordination check across the VTT models (Option B of Phase 2.2).
 *
 * Rules (priority pairs only): cable trays vs ducts, cable trays vs pipes, electrical components vs structural beams,
 * ducts vs structural elements. For each rule:
 *   1. broadphase: element bounding boxes overlap (with the rule's clearance tolerance) → CANDIDATE, never a finding
 *   2. narrowphase: the elements' actual triangles (from the converted GLBs) are tested exactly:
 *        - penetrating triangles → VERIFIED INTERSECTION
 *        - no penetration but within the clearance tolerance → CLEARANCE (an assumption of this check, not a VTT rule)
 *        - neither → dropped (bounding boxes overlapped, geometry does not)
 *   3. structural rules: a clash point inside a modelled opening (when openings have geometry) is a PROVIDED OPENING.
 *      Otherwise it is a STRUCTURAL INTERSECTION whose opening status is NOT VERIFIABLE: in the VTT extraction, opening
 *      elements carry no geometry, so the absence of a provision cannot be claimed. An electrical suspension rail
 *      ("Ripustuskisko", VTT MEP naming list) embedded in a beam is a POSSIBLE SUPPORT CONTACT, not a clash.
 * Nothing here is "reviewed": every finding is a computed, unreviewed result until a person reviews it.
 */
import { meshDistance, meshesIntersect, readFeatureTriangles } from './geometry.mjs';

export const CLASH_RULES = Object.freeze([
  { id: 'tray-duct', label: 'Cable trays vs ducts', a: { code: 'ELE', classes: ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'] },
    b: { code: 'HVAC', classes: ['IfcDuctSegment', 'IfcDuctFitting'] }, clearance: 0.025, structural: false, responsible: 'Electrical / HVAC' },
  { id: 'tray-pipe', label: 'Cable trays vs pipes', a: { code: 'ELE', classes: ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'] },
    b: { code: 'HVAC', classes: ['IfcPipeSegment', 'IfcPipeFitting'] }, clearance: 0.025, structural: false, responsible: 'Electrical / HVAC (piping)' },
  { id: 'ele-beam', label: 'Electrical components vs structural beams', a: { code: 'ELE', classes: ['IfcCableCarrierSegment', 'IfcCableCarrierFitting', 'IfcElectricDistributionBoard', 'IfcLightFixture'] },
    b: { code: 'STRUC', classes: ['IfcBeam'] }, clearance: 0, structural: true, responsible: 'Electrical / Structural' },
  { id: 'duct-struct', label: 'Ducts vs structural elements', a: { code: 'HVAC', classes: ['IfcDuctSegment', 'IfcDuctFitting'] },
    b: { code: 'STRUC', classes: ['IfcBeam', 'IfcColumn', 'IfcSlab', 'IfcWall'] }, clearance: 0, structural: true, responsible: 'HVAC / Structural' },
]);

const overlap = (a, b, pad) => a.min[0] <= b.max[0] + pad && a.max[0] + pad >= b.min[0] && a.min[1] <= b.max[1] + pad && a.max[1] + pad >= b.min[1] && a.min[2] <= b.max[2] + pad && a.max[2] + pad >= b.min[2];
const inside = (p, box, pad = 0.05) => Boolean(p && box) && [0, 1, 2].every(k => p[k] >= box.min[k] - pad && p[k] <= box.max[k] + pad);
const overlapBox = (a, b) => ({ min: [0, 1, 2].map(k => Math.max(a.min[k], b.min[k])), max: [0, 1, 2].map(k => Math.min(a.max[k], b.max[k])) });
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

/** Box-overlap pairs between two element lists (sweep on x). */
function candidatePairs(A, B, pad) {
  const bs = [...B].sort((x, y) => x.bbox.min[0] - y.bbox.min[0]);
  const out = [];
  for (const a of A) {
    let lo = 0, hi = bs.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (bs[mid].bbox.min[0] > a.bbox.max[0] + pad) hi = mid; else lo = mid + 1; }
    for (let i = 0; i < lo; i += 1) if (bs[i].bbox.max[0] + pad >= a.bbox.min[0] && overlap(a.bbox, bs[i].bbox, pad)) out.push([a, bs[i]]);
  }
  return out;
}

/**
 * @param {object} o
 * @param {Record<string, {elements:object[], versionId:string, versionNumber:number, glbs:string[]}>} o.models  by code
 * @param {(element:object, code:string) => string|null} o.storeyOf  canonical storey of an element
 * @param {object[]} o.openings  opening elements (IfcOpeningElement) of any model, with bbox
 */
export function detectClashes({ models, storeyOf, openings = [], rules = CLASH_RULES, log = () => {} }) {
  const results = [];
  const summary = [];
  for (const rule of rules) {
    const ma = models[rule.a.code], mb = models[rule.b.code];
    if (!ma || !mb) { summary.push({ rule: rule.id, label: rule.label, skipped: 'model not available' }); continue; }
    const A = ma.elements.filter(e => rule.a.classes.includes(e.ifcClass) && e.bbox && e.featureId !== undefined);
    const B = mb.elements.filter(e => rule.b.classes.includes(e.ifcClass) && e.bbox && e.featureId !== undefined);
    const pairs = candidatePairs(A, B, rule.clearance);
    log(`${rule.id}: ${A.length} × ${B.length} elements, ${pairs.length} bounding-box candidates`);
    const trisA = new Map(), trisB = new Map();
    const needA = new Set(pairs.map(p => p[0].featureId)), needB = new Set(pairs.map(p => p[1].featureId));
    for (const glb of ma.glbs) for (const [k, v] of readFeatureTriangles(glb, needA)) trisA.set(k, v);
    for (const glb of mb.glbs) for (const [k, v] of readFeatureTriangles(glb, needB)) trisB.set(k, v);
    const counts = { candidates: pairs.length, verified_intersection: 0, clearance: 0, provided_opening: 0, structural_intersection: 0, possible_support_contact: 0, geometry_clear: 0, no_geometry: 0 };
    for (const [a, b] of pairs) {
      const ta = trisA.get(a.featureId), tb = trisB.get(b.featureId);
      if (!ta || !tb) { counts.no_geometry += 1; continue; }
      const hit = meshesIntersect(ta, tb);
      let category, evidence;
      const ob = overlapBox(a.bbox, b.bbox);
      if (hit.pairs) {
        const opening = rule.structural ? openings.find(o => inside(hit.point, o.bbox)) : null;
        category = !rule.structural ? 'verified_intersection' : opening ? 'provided_opening'
          : /ripustuskisko/i.test(a.name ?? '') ? 'possible_support_contact' : 'structural_intersection';
        evidence = { method: 'exact triangle–triangle intersection of the IFC geometry (converted GLB)', intersectingTrianglePairs: hit.pairs, capped: hit.capped,
          overlapExtent: ob.max.map((v, k) => round(Math.max(0, v - ob.min[k]))), openingGlobalId: opening?.globalId ?? null,
          ...(rule.structural && !opening ? { openingStatus: openings.some(o => o.bbox) ? 'no modelled opening at the clash point' : 'not verifiable: opening elements have no extracted geometry' } : {}) };
      } else if (rule.clearance > 0) {
        const d = meshDistance(ta, tb, rule.clearance);
        if (!Number.isFinite(d)) { counts.geometry_clear += 1; continue; }
        category = 'clearance';
        evidence = { method: `minimum distance below ${rule.clearance * 1000} mm (vertex-to-triangle, approximate); tolerance is an assumption of this check, not a VTT requirement`, minDistance: round(d, 4) };
      } else { counts.geometry_clear += 1; continue; }
      counts[category] += 1;
      const point = hit.point ?? ob.min.map((v, k) => (v + ob.max[k]) / 2);
      results.push({ rule: rule.id, ruleLabel: rule.label, category, responsible: rule.responsible,
        a: { code: rule.a.code, globalId: a.globalId, ifcClass: a.ifcClass, name: a.name, tag: a.tag ?? null, systems: a.systems ?? [], versionId: ma.versionId, versionNumber: ma.versionNumber },
        b: { code: rule.b.code, globalId: b.globalId, ifcClass: b.ifcClass, name: b.name, tag: b.tag ?? null, systems: b.systems ?? [], versionId: mb.versionId, versionNumber: mb.versionNumber },
        storey: storeyOf(a, rule.a.code) ?? storeyOf(b, rule.b.code), point: point.map(v => round(v)), evidence });
    }
    summary.push({ rule: rule.id, label: rule.label, elementsA: A.length, elementsB: B.length, ...counts });
    log(`${rule.id}: ${JSON.stringify(counts)}`);
  }
  return { results, summary };
}

/**
 * A manageable demonstration set: verified intersections and penetrations without openings, grouped so one element
 * touching a run of adjacent elements is one finding, ranked by the scenario storey first, then by evidence strength.
 */
export function selectFindings(results, { focusStorey = null, perRule = 4 } = {}) {
  const groups = new Map();
  for (const r of results.filter(x => ['verified_intersection', 'structural_intersection', 'clearance'].includes(x.category))) {
    const key = `${r.rule}|${r.a.globalId}`;
    if (!groups.has(key)) groups.set(key, { ...r, related: [] });
    else groups.get(key).related.push(r.b.globalId);
  }
  const rank = r => (r.storey === focusStorey ? 0 : 1) * 1e6 + (r.category === 'verified_intersection' ? 0 : r.category === 'structural_intersection' ? 1 : 2) * 1e5 - (r.evidence.intersectingTrianglePairs ?? 0);
  const out = [];
  for (const rule of [...new Set([...groups.values()].map(g => g.rule))]) {
    out.push(...[...groups.values()].filter(g => g.rule === rule).sort((x, y) => rank(x) - rank(y)).slice(0, perRule));
  }
  return out;
}
