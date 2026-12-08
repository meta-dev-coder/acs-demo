import { strict as assert } from 'node:assert';
import test from 'node:test';
import { analyseFederation, buildModelIndex, storeyElevations } from '../server/modelIndex.mjs';

test('storey elevations are read from IfcBuildingStorey.Elevation and scaled to metres', () => {
  const step = `#10= IFCBUILDINGSTOREY('2abc',#5,'Level_02',$,$,#20,$,'Level_02',.ELEMENT.,59700.);
#11= IFCBUILDINGSTOREY('3def',#5,'Unknown',$,$,#21,$,$,.ELEMENT.,$);`;
  const map = storeyElevations(step, 0.001);
  assert.equal(map.get('2abc'), 59.7);
  assert.equal(map.get('3def'), null);
});

const el = (globalId, ifcClass, extra = {}) => ({ globalId, ifcClass, name: globalId, featureId: extra.featureId === undefined ? 1 : extra.featureId, bbox: { min: [0, 0, 0], max: [1, 1, 1] }, ...extra });

test('an element reaches its storey through a space or an assembly; storeys without stated elevation stay null', () => {
  const elements = [
    el('S1', 'IfcBuildingStorey', { featureId: null, placement: { origin: [0, 0, 55.5] } }),
    el('SP', 'IfcSpace', { aggregatedBy: 'S1' }),
    el('W', 'IfcWall', { spatialContainer: { globalId: 'S1' } }),
    el('T', 'IfcAirTerminal', { spatialContainer: { globalId: 'SP' } }),
    el('PART', 'IfcMember', { aggregatedBy: 'STAIR' }),
    el('STAIR', 'IfcStair', { featureId: null, spatialContainer: { globalId: 'S1' } }),
    el('LOOSE', 'IfcBuildingElementProxy'),
  ];
  const step = "#1= IFCBUILDINGSTOREY('S1',#2,'Level_01',$,$,#3,$,$,.ELEMENT.,55500.);";
  const index = buildModelIndex({ elements, diagnostics: { lengthUnitScale: 0.001 }, stepText: step, code: 'ARK', discipline: 'Architecture' });
  assert.equal(index.storeys[0].elevation, 55.5);
  assert.equal(index.elementStorey.W, 'S1');
  assert.equal(index.elementStorey.T, 'S1');
  assert.equal(index.elementStorey.PART, 'S1');
  assert.equal(index.elementStorey.LOOSE, undefined);
  assert.equal(index.withGeometryNoStorey, 1);
});

function model(code, { shift = [0, 0, 0], storeys = [['Level_01', 55.5], ['Level_02', 59.7]], columns = true, marker = true } = {}) {
  const s = ([x, y, z]) => [x + shift[0], y + shift[1], z + shift[2]];
  const columnsAt = Array.from({ length: 8 }, (_, i) => [i * 6, (i % 3) * 7, 51]);
  return {
    code, discipline: code, lengthUnitScale: 0.001, georeference: { lengthUnit: 'MILLIMETRE' },
    site: { placement: { origin: [0, 0, 0], xAxis: [1, 0, 0] } },
    storeys: storeys.map(([name, elevation], i) => ({ globalId: `${code}${i}`, name, elevation })),
    bbox: { min: s([0, 0, 50]), max: s([60, 30, 78]) },
    anchors: columns ? { IfcColumn: columnsAt.map(p => s(p)) } : {},
    alignmentMarkers: marker ? [{ name: 'Alignment cube', bbox: { min: s([0, 0, 0]), max: s([1, 2, 3]) } }] : [],
  };
}

test('models in one frame are reported aligned, with storeys matched by elevation when names differ', () => {
  const result = analyseFederation([model('ARK'), model('STRUC', { storeys: [['Unknown', null]], marker: false }),
    model('ELE', { storeys: [['01_Kerros', 55.5], ['02_Kerros', 59.7]], columns: false })]);
  assert.equal(result.status, 'aligned');
  const storeys = result.checks.find(c => c.id === 'storeys');
  assert.equal(storeys.status, 'pass');
  assert.ok(storeys.data.some(row => row.storey === '02_Kerros' && row.basis === 'elevation' && row.diffM === 0));
  assert.equal(result.checks.find(c => c.id === 'sharedElements').status, 'pass');
  assert.equal(result.checks.find(c => c.id === 'markers').status, 'pass');
  assert.deepEqual(result.frame.sharedTranslation, [0, 0, 0]);
  assert.equal(result.frame.geographic, false);
});

test('a model shifted in plan is reported misaligned, not silently re-centred', () => {
  const result = analyseFederation([model('ARK'), model('STRUC', { shift: [3.2, 0, 0] })]);
  assert.equal(result.status, 'misaligned');
  assert.equal(result.checks.find(c => c.id === 'sharedElements').status, 'fail');
  assert.equal(result.checks.find(c => c.id === 'markers').status, 'fail');
  assert.deepEqual(result.frame.sharedTranslation, [0, 0, 0], 'one translation for all models, never per model');
});

test('a model whose storeys sit at other elevations needs review', () => {
  const result = analyseFederation([model('ARK'), model('HVAC', { storeys: [['Level_01', 55.9], ['Level_02', 60.1]], columns: false, marker: false })]);
  assert.equal(result.checks.find(c => c.id === 'storeys').status, 'review');
  assert.equal(result.status, 'review');
});

test('very large coordinates get one shared translation applied to every model', () => {
  const far = code => { const m = model(code, { shift: [25_496_000, 6_672_000, 0] }); return m; };
  const result = analyseFederation([far('ARK'), far('ELE')]);
  assert.deepEqual(result.frame.sharedTranslation, [25_496_000, 6_672_000, 0]);
  assert.equal(result.checks.find(c => c.id === 'precision').status, 'review');
});
