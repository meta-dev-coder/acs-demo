import { strict as assert } from 'node:assert';
import test from 'node:test';
import { readGlb, readStringColumn, writeGlb } from '../../../shared/server/ifc/glb.mjs';
import { partOfClass, splitGlb } from '../server/glbParts.mjs';

/** One triangle per feature, two colour groups, three IFC classes. */
function sample() {
  const tri = (f, x) => ({ positions: [x, 0, 0, x + 1, 0, 0, x, 1, 0], featureIds: [f, f, f] });
  const group = (rgba, tris) => ({
    rgba, positions: Float32Array.from(tris.flatMap(t => t.positions)), normals: Float32Array.from(tris.flatMap(() => [0, 0, 1, 0, 0, 1, 0, 0, 1])),
    featureIds: Float32Array.from(tris.flatMap(t => t.featureIds)), indices: Uint32Array.from(tris.flatMap((_, i) => [i * 3, i * 3 + 1, i * 3 + 2])),
  });
  const features = [{ globalId: 'DUCT', ifcClass: 'IfcDuctSegment' }, { globalId: 'PIPE', ifcClass: 'IfcPipeSegment' }, { globalId: 'INS', ifcClass: 'IfcCovering' }];
  return writeGlb({ primitives: [group([1, 0, 0, 1], [tri(0, 0), tri(1, 2)]), group([0, 1, 0, 1], [tri(2, 4), tri(0, 6)])], features, extras: { sourceFile: 'hvac.ifc' } });
}

test('classes map to parts; unnamed classes go to the main part', () => {
  assert.equal(partOfClass('IfcPipeSegment'), 'piping');
  assert.equal(partOfClass('IfcCovering'), 'piping');
  assert.equal(partOfClass('IfcDuctSegment'), 'main');
  assert.equal(partOfClass('IfcCableCarrierSegment'), 'main');
});

test('splitting keeps every triangle exactly once and every feature id and GlobalId', () => {
  const glb = sample();
  const classes = ['IfcDuctSegment', 'IfcPipeSegment', 'IfcCovering'];
  const parts = splitGlb(glb, id => classes[id]);
  const byId = Object.fromEntries(parts.map(p => [p.id, p]));
  assert.equal(byId.main.triangles, 2);
  assert.equal(byId.piping.triangles, 2);
  assert.equal(byId.main.onDemand, false);
  assert.equal(byId.piping.onDemand, true);
  for (const part of parts) {
    assert.deepEqual(readStringColumn(part.glb, 'globalId'), ['DUCT', 'PIPE', 'INS'], 'the full property table, so feature ids still resolve');
    const { json, bin } = readGlb(part.glb);
    for (const primitive of json.meshes[0].primitives) {
      const accessor = json.accessors[primitive.attributes._FEATURE_ID_0];
      const view = json.bufferViews[accessor.bufferView];
      const ids = new Float32Array(bin.buffer.slice(bin.byteOffset + view.byteOffset, bin.byteOffset + view.byteOffset + view.byteLength));
      for (const id of ids) assert.equal(part.id === 'main' ? id === 0 : id === 1 || id === 2, true, `feature ${id} in ${part.id}`);
    }
  }
  // Colours are kept per primitive: the duct appears in both colour groups.
  assert.equal(readGlb(byId.main.glb).json.meshes[0].primitives.length, 2);
});
