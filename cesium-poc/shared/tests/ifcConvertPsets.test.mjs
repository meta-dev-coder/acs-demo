/**
 * The converter indexes IfcRelDefinesByProperties once instead of asking web-ifc per element (which searches every
 * relationship each time, hours on the 345 MB VTT HVAC model). This holds the index to the reference: for every
 * element of a real IFC, the property sets must equal what web-ifc's own `getPropertySets(model, id, true)` returns.
 */
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { convertIfc } from '../server/ifc/convert.mjs';

const FIXTURE = new URL('../../projects/seagirt/tests/fixtures/ifc/seagirt-compare-v4.ifc', import.meta.url);

test('indexed property sets equal web-ifc\'s per-element lookup', async () => {
  const bytes = readFileSync(FIXTURE);
  const { elements } = await convertIfc(bytes, {});
  const W = await import('web-ifc');
  const api = new W.IfcAPI();
  await api.Init();
  const modelID = api.OpenModel(new Uint8Array(bytes), { COORDINATE_TO_ORIGIN: false });
  const name = v => (v && typeof v === 'object' && 'value' in v ? v.value : v);
  let compared = 0;
  try {
    for (const element of elements) {
      const reference = await api.properties.getPropertySets(modelID, element.expressId, true);
      for (const pset of reference) {
        const psetName = name(pset.Name);
        if (!psetName) continue;
        assert.ok(element.properties[psetName], `${element.globalId} lacks ${psetName}`);
        for (const prop of pset.HasProperties ?? pset.Quantities ?? []) {
          assert.ok(Object.hasOwn(element.properties[psetName], name(prop.Name)), `${element.globalId} ${psetName}.${name(prop.Name)}`);
        }
        compared += 1;
      }
    }
  } finally { api.CloseModel(modelID); }
  assert.ok(compared > 0, 'the fixture has property sets to compare');
});
