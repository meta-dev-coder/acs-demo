/**
 * Display parts of a very large converted model.
 *
 * The VTT HVAC IFC converts to a 1.17 GB GLB (13.9 M triangles), which no browser loads. Its triangles are mostly
 * piping, valves and insulation; the ventilation that coordination is about is under a quarter. A model whose GLB is
 * larger than LARGE_GLB_BYTES is therefore split by IFC class into display parts: the default part is loaded with the
 * model, the others only when asked for. Nothing is simplified or dropped: every triangle of the converted model is
 * in exactly one part, and every vertex keeps its original feature id, so a pick returns the same IFC GlobalId.
 */
import { readGlb, readStringColumn, writeGlb, METADATA_PROPERTIES } from '../../../shared/server/ifc/glb.mjs';

export const LARGE_GLB_BYTES = 400_000_000;

/** Part rules, first match wins; `rest: true` takes every class no other rule names. */
export const PART_RULES = Object.freeze([
  Object.freeze({ id: 'piping', label: 'Piping, valves and insulation', onDemand: true,
    classes: Object.freeze(['IfcPipeSegment', 'IfcPipeFitting', 'IfcValve', 'IfcCovering', 'IfcFlowMeter', 'IfcPump', 'IfcSanitaryTerminal',
      'IfcWasteTerminal', 'IfcTank', 'IfcFlowInstrument', 'IfcSpaceHeater', 'IfcBoiler', 'IfcChiller']) }),
  Object.freeze({ id: 'main', label: 'Ventilation and other elements', onDemand: false, rest: true }),
]);

export const partOfClass = (ifcClass, rules = PART_RULES) => (rules.find(rule => rule.classes?.includes(ifcClass)) ?? rules.find(rule => rule.rest)).id;

function typed(bin, view, accessor, Type) {
  const start = bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const count = accessor.count * ({ SCALAR: 1, VEC3: 3 }[accessor.type]);
  if (start % Type.BYTES_PER_ELEMENT === 0) return new Type(bin.buffer, start, count);
  return new Type(bin.buffer.slice(start, start + count * Type.BYTES_PER_ELEMENT));
}

/**
 * Split a GLB written by shared/server/ifc/glb.mjs into parts. `classOfFeature(featureId)` gives the IFC class.
 * Returns `[{ id, label, onDemand, glb, triangles, features }]` for the parts that have geometry.
 */
export function splitGlb(buffer, classOfFeature, { rules = PART_RULES, extras = {} } = {}) {
  const { json, bin } = readGlb(buffer);
  const featureCount = json.extensions.EXT_structural_metadata.propertyTables[0].count;
  const columns = Object.fromEntries(METADATA_PROPERTIES.map(name => [name, readStringColumn(buffer, name)]));
  const features = Array.from({ length: featureCount }, (_, i) => Object.fromEntries(METADATA_PROPERTIES.map(name => [name, columns[name][i] || null])));
  const partOfFeature = new Array(featureCount);
  for (let i = 0; i < featureCount; i += 1) partOfFeature[i] = partOfClass(classOfFeature(i) ?? features[i].ifcClass, rules);

  const out = new Map(rules.map(rule => [rule.id, { rule, primitives: [], triangles: 0, features: new Set() }]));
  for (const primitive of json.meshes[0].primitives) {
    const acc = index => json.accessors[index];
    const read = (index, Type) => typed(bin, json.bufferViews[acc(index).bufferView], acc(index), Type);
    const positions = read(primitive.attributes.POSITION, Float32Array);
    const normals = read(primitive.attributes.NORMAL, Float32Array);
    const featureIds = read(primitive.attributes._FEATURE_ID_0, Float32Array);
    const indexAccessor = acc(primitive.indices);
    const indices = read(primitive.indices, indexAccessor.componentType === 5123 ? Uint16Array : Uint32Array);
    const rgba = json.materials[primitive.material].pbrMetallicRoughness.baseColorFactor;
    const builders = new Map();
    for (let t = 0; t < indices.length; t += 3) {
      const feature = featureIds[indices[t]];
      const part = partOfFeature[feature];
      let b = builders.get(part);
      if (!b) { b = { remap: new Map(), positions: [], normals: [], featureIds: [], indices: [] }; builders.set(part, b); }
      for (let k = 0; k < 3; k += 1) {
        const v = indices[t + k];
        let n = b.remap.get(v);
        if (n === undefined) {
          n = b.featureIds.length;
          b.remap.set(v, n);
          b.positions.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
          b.normals.push(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]);
          b.featureIds.push(featureIds[v]);
        }
        b.indices.push(n);
      }
      const target = out.get(part);
      target.triangles += 1;
      target.features.add(feature);
    }
    for (const [part, b] of builders) {
      out.get(part).primitives.push({ rgba, positions: Float32Array.from(b.positions), normals: Float32Array.from(b.normals),
        featureIds: Float32Array.from(b.featureIds), indices: Uint32Array.from(b.indices) });
    }
  }
  return [...out.values()].filter(part => part.triangles > 0).map(({ rule, primitives, triangles, features: used }) => ({
    id: rule.id, label: rule.label, onDemand: rule.onDemand, triangles, features: used.size,
    glb: writeGlb({ primitives, features, extras: { ...(json.asset?.extras ?? {}), ...extras, displayPart: rule.id } }),
  }));
}
