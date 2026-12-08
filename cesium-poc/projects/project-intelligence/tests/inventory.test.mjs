import { strict as assert } from 'node:assert';
import test from 'node:test';
import { cdeStateOf, crawlProjectFiles, disciplineOf, inventoryRecord, inventorySummary, kindOf } from '../server/inventory.mjs';
// The VTT file-name knowledge lives in the isolated VTT adapter (Phase 2.4); the generic inventory has none.
import { vttDatasetCheck as datasetCheckOf, locateVttModels as locatePrimaryModels } from '../server/adapters/vtt.mjs';
import { PROVENANCE } from '../src/model/provenance.js';

const tip = (id, n = 1) => ({ id, versionNumber: n, createTime: '2026-12-03T06:00:00Z', createUserName: 'Uploader', storageSize: 100, fileType: 'ifc' });

test('CDE state comes from the ISO 19650 folder names', () => {
  assert.equal(cdeStateOf(['Project Files', 'Project Intelligence POC', '01 - Work in Progress', 'Electrical']), 'WIP');
  assert.equal(cdeStateOf(['Project Files', 'X', '02 - Shared']), 'SHARED');
  assert.equal(cdeStateOf(['Project Files', 'X', '03 - Published', 'HVAC']), 'PUBLISHED');
  assert.equal(cdeStateOf(['Project Files', 'X', '04 - Archive']), 'ARCHIVE');
  assert.equal(cdeStateOf(['Project Files', 'X', '00 - Project Standards', 'BIM Execution Plan']), 'STANDARDS');
  assert.equal(cdeStateOf(['Project Files', 'X', '06 - BIM Coordination']), null);
});

test('discipline: folder first, then the file-name prefix', () => {
  assert.deepEqual(disciplineOf('anything.pdf', ['Project Files', '01 - Work in Progress', 'Fire Protection']), { discipline: 'Fire Protection', basis: 'folder' });
  assert.deepEqual(disciplineOf('HVAC_NordicLCA_Office_Concrete_BuildingPermit.ifc', ['Project Files', '06 - BIM Coordination']), { discipline: 'HVAC', basis: 'file name prefix' });
  assert.deepEqual(disciplineOf('README.txt', ['Project Files']), { discipline: null, basis: null });
});

test('kind is read from the extension and name only', () => {
  assert.equal(kindOf('ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc'), 'IFC model');
  assert.equal(kindOf('ARK_NordicLCA_Office_Concrete_BuildingPermit.rvt'), 'Native model');
  assert.equal(kindOf('Office_concrete_HVAC_Device Schedule_20240611.pdf'), 'Schedule');
  assert.equal(kindOf('BIM_Specification_STRUC_NordicLCA_Office_Concrete_BuildingPermit.pdf'), 'Specification');
  assert.equal(kindOf('Materials_Office_Concrete_BuildingPermit.xlsx'), 'Material information');
  assert.equal(kindOf('README.txt'), 'Placeholder note');
  assert.equal(kindOf('clashes.bcfzip'), 'Coordination issues (BCF)');
});

test('other NordicLCA variants are flagged, not silently used', () => {
  assert.equal(datasetCheckOf('ARK_NordicLCA_Office_Concrete_BuildingPermit_Revit.ifc').status, 'matches');
  assert.equal(datasetCheckOf('ARK_NordicLCA_Housing_Concrete_BuildingPermit.ifc').status, 'other_variant');
  assert.equal(datasetCheckOf('ARK_NordicLCA_Office_Timber_BuildingPermit.ifc').status, 'other_variant');
  assert.equal(datasetCheckOf('ARK_NordicLCA_Office_Concrete_AsBuilt.ifc').status, 'other_variant');
  assert.equal(datasetCheckOf('Office_concrete_HVAC_Device Schedule.pdf').status, 'unstated');
});

test('an inventory record is live ACC data and never claims an authorised revision', () => {
  const record = inventoryRecord({ id: 'item1', name: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc', tip: tip('v1', 3), webViewUrl: 'https://acc.autodesk.com/x' },
    [{ id: 'f0', name: 'Project Files' }, { id: 'f1', name: '01 - Work in Progress' }, { id: 'f2', name: 'Electrical' }], '2026-12-04T00:00:00Z');
  assert.equal(record.provenance, PROVENANCE.LIVE_ACC);
  assert.equal(record.latestVersion.versionNumber, 3);
  assert.equal(record.authorisedRevision.status, 'UNKNOWN');
  assert.equal(record.authorisedRevision.provenance, PROVENANCE.UNKNOWN);
  assert.equal(record.primaryModel, undefined, 'the generic inventory does not recognise any dataset\'s model names');
  assert.equal(record.folderId, 'f2');
  assert.equal(record.retrievedAt, '2026-12-04T00:00:00Z');
});

function fakeTree() {
  const folders = {
    root: { folders: [{ id: 'pi', name: 'Project Intelligence POC' }], items: [] },
    pi: { folders: [{ id: 'wip', name: '01 - Work in Progress' }, { id: 'arc', name: '04 - Archive' }], items: [] },
    wip: { folders: [{ id: 'ark', name: 'Architecture' }, { id: 'ele', name: 'Electrical' }], items: [] },
    ark: { folders: [], items: [{ id: 'a', name: 'ARK_NordicLCA_Office_Concrete_BuildingPermit_Revit.ifc', tip: tip('va') }] },
    ele: { folders: [], items: [{ id: 'e', name: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc', tip: tip('ve') }, { id: 'r', name: 'README.txt', tip: tip('vr') }] },
    arc: { folders: [], items: [{ id: 'a-old', name: 'ARK_NordicLCA_Office_Concrete_BuildingPermit_Revit.ifc', tip: tip('va0') }] },
  };
  const calls = [];
  return { calls, list: async id => { calls.push(id); return folders[id]; } };
}

test('the crawl walks every folder recursively and records each item with its path', async () => {
  const { list, calls } = fakeTree();
  const result = await crawlProjectFiles({ list, rootFolder: { id: 'root', name: 'Project Files' }, now: () => Date.parse('2026-12-04T00:00:00Z') });
  assert.equal(result.items.length, 4);
  assert.equal(result.foldersWalked, 6);
  assert.equal(result.truncated, false);
  assert.deepEqual(calls.sort(), ['arc', 'ark', 'ele', 'pi', 'root', 'wip']);
  assert.deepEqual(result.items.find(i => i.itemId === 'e').folderPath, ['Project Files', 'Project Intelligence POC', '01 - Work in Progress', 'Electrical']);
  assert.equal(result.tree.folders[0].folders[0].folders[1].itemCount, 2);
});

test('the folder budget stops the walk and says so', async () => {
  const { list } = fakeTree();
  const result = await crawlProjectFiles({ list, rootFolder: { id: 'root', name: 'Project Files' }, maxFolders: 2 });
  assert.equal(result.truncated, true);
  assert.equal(result.foldersWalked, 2);
});

test('primary models: found, missing, and an archived copy is not the working model', async () => {
  const { list } = fakeTree();
  const { items } = await crawlProjectFiles({ list, rootFolder: { id: 'root', name: 'Project Files' } });
  const located = Object.fromEntries(locatePrimaryModels(items).map(m => [m.code, m]));
  assert.equal(located.ARK.status, 'found');
  assert.equal(located.ARK.item.itemId, 'a');
  assert.equal(located.ARK.candidates.length, 2);
  assert.equal(located.ELE.status, 'found');
  assert.equal(located.STRUC.status, 'missing');
  assert.equal(located.HVAC.status, 'missing');
});

test('two live copies of a primary model are ambiguous, not guessed', () => {
  const at = name => [{ id: 'p', name: 'Project Files' }, { id: name, name }];
  const items = [inventoryRecord({ id: '1', name: 'HVAC_NordicLCA_Office_Concrete_BuildingPermit.ifc', tip: tip('x') }, at('HVAC'), null),
    inventoryRecord({ id: '2', name: 'HVAC_NordicLCA_Office_Concrete_BuildingPermit.ifc', tip: tip('y') }, at('02 - Shared'), null)];
  const hvac = locatePrimaryModels(items).find(m => m.code === 'HVAC');
  assert.equal(hvac.status, 'ambiguous');
  assert.equal(hvac.item, null);
});

test('summary counts are computed from the records', async () => {
  const { list } = fakeTree();
  const { items } = await crawlProjectFiles({ list, rootFolder: { id: 'root', name: 'Project Files' } });
  const summary = inventorySummary(items);
  assert.equal(summary.files, 4);
  assert.equal(summary.placeholders, 1);
  assert.equal(summary.byKind['IFC model'], 3);
  assert.equal(summary.byCdeState.WIP, 3);
  assert.equal(summary.byCdeState.ARCHIVE, 1);
});
