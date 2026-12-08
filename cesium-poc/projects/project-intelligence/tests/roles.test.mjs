import { strict as assert } from 'node:assert';
import test from 'node:test';
import { ROLES, SECTIONS, roleById, sectionById } from '../src/model/roles.js';
import { FIXTURES } from '../scenario/fixtures.mjs';
import { PROVENANCE, PROVENANCE_INFO, sourced, unknown } from '../src/model/provenance.js';

test('exactly the seven workbook roles, in order', () => {
  assert.deepEqual(ROLES.map(role => role.label), ['Project Manager', 'BIM Manager', 'Information Manager', 'BIM Coordinator', 'Document Controller', 'Design Engineer', 'BIM Modeller']);
  for (const role of ROLES) for (const key of ['question', 'painPoint', 'service', 'deliverable', 'decision']) assert.ok(role[key], `${role.id} ${key}`);
  assert.equal(roleById('nonesuch').id, 'project-manager');
});

test('navigation: My Workspace first, six project areas and an Administration group, no development labels; later phases say what they will hold', () => {
  assert.deepEqual(SECTIONS.filter(s => !s.group).map(s => s.label), ['My Workspace', 'Overview', 'Project Intelligence', 'BIM Coordination', 'Information Delivery', 'Models & Documents', 'Project Knowledge', 'Requirement Intelligence', 'Weekly Reports']);
  assert.deepEqual(SECTIONS.filter(s => s.group === 'admin').map(s => s.label), ['Project setup', 'Data & Mapping', 'Project settings']);
  assert.deepEqual(SECTIONS.filter(s => s.group === 'personal').map(s => s.label), ['Personal settings']);
  for (const section of SECTIONS.filter(s => s.phase > 3)) assert.ok(section.planned, `${section.id} says what it will hold`);
  assert.ok(SECTIONS.every(s => !/\bP\d\b/.test(s.label)), 'no phase codes in labels');
  assert.equal(sectionById('bogus').id, 'workspace', 'My Workspace is the landing screen');
  assert.equal(sectionById(null).id, 'workspace');
});

test('the Riverside disclosure belongs to its fixture; the product roles carry no scenario identifiers', () => {
  const riverside = FIXTURES.riverside.project;
  assert.equal(riverside.name, 'Riverside Commercial Building');
  assert.match(riverside.disclosure, /fictional/);
  assert.match(riverside.disclosure, /VTT NordicLCA Office Concrete BuildingPermit/);
  assert.match(FIXTURES.northgate.project.disclosure, /test dataset/);
  const text = JSON.stringify({ ROLES, SECTIONS });
  for (const id of ['Riverside', 'ACT-105', 'DEL-025', 'CL-042', 'CL-043', 'Level 2', 'Six-week', 'six-week']) assert.ok(!text.includes(id), `roles and sections do not mention ${id}`);
});

test('every provenance has a label; missing evidence is unknown, never passed', () => {
  assert.deepEqual(Object.keys(PROVENANCE_INFO).sort(), Object.keys(PROVENANCE).sort());
  assert.deepEqual(unknown('no record'), { value: null, provenance: 'UNKNOWN', at: null, source: null, note: 'no record' });
  assert.throws(() => sourced(true, 'LIVE'), TypeError);
  assert.equal(sourced('V2', PROVENANCE.LIVE_ACC, { at: '2026-12-04T00:00:00Z' }).provenance, 'LIVE_ACC');
});
