/**
 * The Project Intelligence API against fake APS and Data Management clients: no network, no Autodesk account.
 * Covers the connection states, project mapping, sync, inventory, version and content routes, model preparation and
 * the federation route, and the guarantees around them (read-only, latest ≠ authorised, JSON-only mutations).
 * Phase 2.4: every route works on one Project Intelligence project (x-pi-project); each test creates its own.
 */
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ApsError } from '../../../shared/server/aps/oauth.mjs';
import { createProjectIntelligenceApi } from '../server/api.mjs';
import { createPacer } from '../server/pacing.mjs';
import { auditCapabilities, outcomeOf } from '../server/capabilities.mjs';

const HUB = { id: 'b.hub', name: 'Hub', region: 'US' };
const PROJECTS = [{ id: 'b.proj', name: 'Project Intelligence POC', rootFolderId: 'root' }, { id: 'b.other', name: 'Other' }];
const tip = (id, n = 1) => ({ id, versionNumber: n, createTime: '2026-12-03T06:00:00Z', createUserName: 'U', storageSize: 10, fileType: 'ifc' });
const FOLDERS = {
  pf: { folders: [{ id: 'wip', name: '01 - Work in Progress' }], items: [] },
  wip: { folders: [{ id: 'ele', name: 'Electrical' }], items: [] },
  ele: { folders: [], items: [{ id: 'i.ele', name: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc', tip: tip('v.ele.2', 2) },
    { id: 'i.pdf', name: 'ELE_spec.pdf', tip: tip('v.pdf', 1) }] },
};

function fakeDm() {
  const calls = [];
  const dm = {
    listHubs: async () => { calls.push('hubs'); return [HUB]; },
    listProjects: async () => { calls.push('projects'); return PROJECTS; },
    topFolders: async () => [{ id: 'pf', name: 'Project Files' }, { id: 'x', name: 'issues' }],
    folderContents: async (_c, _p, id) => { calls.push(`folder:${id}`); return FOLDERS[id]; },
    itemVersions: async (_c, _p, itemId) => (itemId === 'i.ele' ? [tip('v.ele.2', 2), tip('v.ele.1', 1)] : [tip('v.pdf', 1)]),
    openVersionStream: async (_c, _p, versionId) => ({ body: new Blob([`bytes of ${versionId}`]).stream(), contentLength: null, fileName: 'ELE_spec.pdf' }),
  };
  return { dm, calls };
}

async function start({ signedIn = true, convert } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-api-'));
  const aps = {
    authMode: 'user',
    dataClient: () => { if (!signedIn) throw new ApsError('NOT_AUTHENTICATED', 401, 'Not signed in to Autodesk.'); return { get: async () => ({}) }; },
  };
  const { dm, calls } = fakeDm();
  const api = createProjectIntelligenceApi({ aps, dm, convert, logger: { info() {}, warn() {}, error() {} }, pacer: createPacer({ minGapMs: 0 }),
    config: { dataDir: dir, projectNameHint: 'Project Intelligence POC', maxFolders: 50, maxModelBytes: 1e9 } });
  const server = createServer((req, res) => api.middleware(req, res, () => { res.statusCode = 404; res.end('next'); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/project-intelligence`;
  let pid = null;
  const call = async (method, path, body, headers = { 'content-type': 'application/json' }) => {
    const project = pid ? { 'x-pi-project': pid } : {};
    const response = await fetch(`${base}${path}`, { method, headers: method === 'GET' ? project : { ...headers, ...project }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
    const text = await response.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: response.status, json, text, headers: response.headers };
  };
  pid = (await call('POST', '/intel/projects', { name: 'Test project' })).json.project.id;
  return { call, calls, api, pid, close: () => { server.close(); api.internals.intel.root.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('without an Autodesk sign-in the status says so and ACC routes refuse', async () => {
  const t = await start({ signedIn: false });
  try {
    const status = await t.call('GET', '/status');
    assert.equal(status.json.acc.state, 'not_signed_in');
    assert.match(status.json.acc.loginUrl, /^\/api\/aps\/login\?returnTo=/);
    assert.equal((await t.call('GET', '/acc/projects')).status, 401);
    assert.equal((await t.call('POST', '/acc/sync')).status, 409, 'this project is not connected to ACC');
  } finally { t.close(); }
});

test('mapping: discovered projects suggest the configured name; only an accessible project can be mapped', async () => {
  const t = await start();
  try {
    const found = await t.call('GET', '/acc/projects');
    assert.deepEqual(found.json.hubs[0].projects.map(p => p.suggested), [true, false]);
    assert.equal((await t.call('PUT', '/acc/mapping', { hubId: 'b.hub', projectId: 'b.nope' })).status, 404);
    const mapped = await t.call('PUT', '/acc/mapping', { hubId: 'b.hub', projectId: 'b.proj' });
    assert.equal(mapped.json.mapping.projectName, 'Project Intelligence POC');
    assert.equal(mapped.json.mapping.provenance, 'USER_CONFIRMED');
    assert.equal((await t.call('GET', '/status')).json.mapping.projectId, 'b.proj');
  } finally { t.close(); }
});

test('changes must be sent as JSON (no cross-site form posts)', async () => {
  const t = await start();
  try {
    const refused = await t.call('PUT', '/acc/mapping', { hubId: 'b.hub', projectId: 'b.proj' }, { 'content-type': 'text/plain' });
    assert.equal(refused.status, 415);
    assert.equal((await t.call('POST', '/acc/sync', {}, { 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
  } finally { t.close(); }
});

test('sync reads "Project Files" recursively and records the last successful sync', async () => {
  const t = await start();
  try {
    assert.equal((await t.call('POST', '/acc/sync')).status, 409, 'not mapped yet');
    await t.call('PUT', '/acc/mapping', { hubId: 'b.hub', projectId: 'b.proj' });
    const synced = await t.call('POST', '/acc/sync');
    assert.equal(synced.status, 200);
    assert.equal(synced.json.status.files, 2);
    assert.equal(synced.json.status.ok, true);
    assert.ok(t.calls.includes('folder:ele'));
    assert.ok(!t.calls.includes('folder:x'), 'system folders outside Project Files are not walked');
    const inventory = await t.call('GET', '/acc/inventory');
    const ele = inventory.json.items.find(i => i.itemId === 'i.ele');
    assert.equal(ele.latestVersion.versionNumber, 2);
    assert.equal(ele.authorisedRevision.status, 'UNKNOWN', 'the latest upload is never treated as authorised');
    assert.equal(ele.provenance, 'LIVE_ACC');
    const status = await t.call('GET', '/status');
    assert.ok(status.json.sync.lastSuccessfulAt);
    assert.equal(status.json.inventory.summary.files, 2);
  } finally { t.close(); }
});

test('version history and file content are served only for files in the mapped project', async () => {
  const t = await start();
  try {
    await t.call('PUT', '/acc/mapping', { hubId: 'b.hub', projectId: 'b.proj' });
    await t.call('POST', '/acc/sync');
    const versions = await t.call('GET', '/acc/items/i.ele/versions');
    assert.deepEqual(versions.json.versions.map(v => [v.versionNumber, v.latest]), [[2, true], [1, false]]);
    assert.equal(versions.json.authorisedRevision.status, 'UNKNOWN');
    assert.equal((await t.call('GET', '/acc/items/i.unknown/versions')).status, 404);
    const pdf = await t.call('GET', '/acc/items/i.pdf/versions/v.pdf/content');
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.match(pdf.headers.get('content-disposition'), /^inline/);
    assert.equal(pdf.headers.get('content-security-policy'), 'sandbox');
    assert.equal(pdf.text, 'bytes of v.pdf');
    const download = await t.call('GET', '/acc/items/i.pdf/versions/v.pdf/content?download=1');
    assert.match(download.headers.get('content-disposition'), /^attachment/);
    assert.equal((await t.call('GET', '/acc/items/i.ele/versions/v.other/content')).status, 404, 'a version of another file is refused');
  } finally { t.close(); }
});

test('models: missing primary models are reported, a found one converts once and is cached', async () => {
  let conversions = 0;
  const convert = async () => {
    conversions += 1;
    return { glb: Buffer.from('glTF-fake'), diagnostics: { schema: 'IFC4', elements: 1, withGeometry: 1, triangles: 12, glbBytes: 9, lengthUnitScale: 0.001, georeference: null },
      elements: [{ globalId: 'G1', ifcClass: 'IfcCableCarrierSegment', name: 'Tray', featureId: 0, bbox: { min: [0, 0, 55], max: [3, 0.3, 55.1] } }] };
  };
  const t = await start({ convert });
  try {
    await t.call('PUT', '/acc/mapping', { hubId: 'b.hub', projectId: 'b.proj' });
    await t.call('POST', '/acc/sync');
    const listed = await t.call('GET', '/models');
    assert.deepEqual(listed.json.models, [], 'no model is assumed: a person selects them');
    assert.deepEqual(listed.json.candidates.map(c => c.itemId), ['i.ele'], 'every IFC file of the project is a candidate (no file-name list)');
    assert.equal((await t.call('PUT', '/models', { models: [{ itemId: 'i.pdf', code: 'X', discipline: 'Electrical' }] })).status, 400, 'only IFC files can be models');
    await t.call('PUT', '/models', { models: [{ itemId: 'i.ele', code: 'ELE', discipline: 'Electrical' }] });
    const before = await t.call('GET', '/models');
    const byCode = Object.fromEntries(before.json.models.map(m => [m.code, m]));
    assert.equal(byCode.ELE.status, 'found');
    assert.equal(byCode.ELE.conversion.state, 'not_converted');
    assert.equal((await t.call('POST', '/models/ARK/prepare')).status, 404, 'an unconfigured model code is refused');
    // The download is the fake stream; the conversion is the fake converter.
    assert.equal((await t.call('POST', '/models/ELE/prepare')).status, 202);
    for (let i = 0; i < 50 && t.api.internals.jobs.size; i += 1) await new Promise(r => setTimeout(r, 20));
    const after = Object.fromEntries((await t.call('GET', '/models')).json.models.map(m => [m.code, m]));
    assert.equal(after.ELE.conversion.state, 'ready', JSON.stringify(after.ELE.conversion));
    assert.equal(after.ELE.conversion.versionNumber, 2);
    const index = await t.call('GET', after.ELE.conversion.urls['index.json'].replace('/api/project-intelligence', ''));
    assert.equal(index.json.mep.cableCarriers, 1);
    assert.equal(index.headers.get('cache-control'), 'private, max-age=31536000, immutable');
    await t.call('POST', '/models/ELE/prepare');
    assert.equal(conversions, 1, 'a converted version is not converted again');
    const federation = await t.call('GET', '/federation');
    assert.deepEqual(federation.json.models, ['ELE']);
    assert.equal((await t.call('GET', '/models/cache/zzz/model.glb')).status, 404);
    assert.equal((await t.call('GET', `/models/cache/${t.pid}/${after.ELE.conversion.key}/source.ifc`)).status, 404, 'the source IFC is not served from the cache');
    assert.match(after.ELE.conversion.urls['model.glb'], new RegExp(`/models/cache/${t.pid}/`), 'cache URLs name the project');
  } finally { t.close(); }
});

test('the capability audit reports what each probe returned', async () => {
  const answers = {
    topFolders: () => ({}),
    reviews: () => { throw new ApsError('FORBIDDEN', 403, 'Autodesk refused access to Docs reviews: no access'); },
    transmittals: () => { throw new ApsError('NOT_FOUND', 404, 'Autodesk could not find it.'); },
    issues: () => { throw new ApsError('APS_ERROR', 502, 'Autodesk answered 400 for Issues: x-user-id required'); },
    modelset: () => { throw new ApsError('TOKEN_EXPIRED', 401, 'The Autodesk access token was rejected.'); },
  };
  const client = { get: async path => (answers[Object.keys(answers).find(key => path.includes(key))] ?? (() => ({})))() };
  const result = await auditCapabilities({ client, pace: task => task(), hubId: 'b.hub', projectId: 'b.proj', authMode: 'app' });
  const status = Object.fromEntries(result.probes.map(p => [p.id, p.status]));
  assert.equal(status.docs, 'available');
  assert.equal(status.reviews, 'forbidden');
  assert.equal(status.transmittals, 'not_available');
  assert.equal(status.issues, 'unsupported_context');
  assert.equal(status.modelCoordination, 'user_token_required', 'a 401 after Docs succeeded is that API refusing app tokens');
  assert.equal(status.projectUsers, 'available', 'the audit continues after it');
  assert.ok(result.notProbed.some(p => p.id === 'schedule'));
  assert.equal(outcomeOf(new ApsError('RATE_LIMITED', 429, 'x')).status, 'throttled');
});
