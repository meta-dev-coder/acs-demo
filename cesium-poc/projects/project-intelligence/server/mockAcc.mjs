/**
 * MOCK ACC — a TEST INTEGRATION, never a real Autodesk connection.
 *
 * Serves local test files as if they were an ACC hub with projects, folders, items and versions, through the same
 * Data Management function shapes the real client returns (shared/server/aps/dataManagement.mjs). It exists because
 * no second real ACC project is available: multi-project onboarding is tested against it, and every hub, project and
 * file it serves is labelled MOCK. It is enabled only by tests (injected) or PI_MOCK_ACC=on on a development server.
 *
 * withMockAcc({dm, aps}) wraps the real client: ids starting "mock-" / "b.mock-" go to the mock, everything else to
 * real ACC through the real user or app token, exactly as before.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApsError } from '../../../shared/server/aps/oauth.mjs';

export const MOCK_HUB_ID = 'mock-hub';
export const MOCK_LABEL = 'MOCK ACC (test integration)';
const FX = fileURLToPath(new URL('../scenario/agnostic-harbourview/', import.meta.url));

/** The mock projects: [path folders…, file name, source file | Buffer]. Harbourview as delivered, plus an isolation twin. */
export function defaultMockProjects(root = FX) {
  const f = (...p) => join(root, ...p);
  return [
    { id: 'b.mock-harbourview', name: 'Harbourview Clinic (MOCK ACC)', files: [
      [['01 WIP', 'Architecture'], 'HC-ARC-M3-0001.ifc', f('models', 'HC-ARC-M3-0001.ifc')],
      [['01 WIP', 'Structure'], 'HC-STR-M3-0001.ifc', f('models', 'HC-STR-M3-0001.ifc')],
      [['01 WIP', 'Building Services'], 'HC-MEP-M3-0001.ifc', f('models', 'HC-MEP-M3-0001.ifc')],
      [['01 WIP', 'Architecture'], 'HC-ARC-Authoring.rvt', Buffer.from('MOCK: placeholder for a native Revit file (not readable)')],
      [['02 Specifications'], 'HC-BIM-Requirements-RevB.pdf', f('documents', 'HC-BIM-Requirements-RevB.pdf')],
      [['03 Equipment'], 'HC-Mechanical-Equipment-Schedule-RevC.xlsx', f('documents', 'HC-Mechanical-Equipment-Schedule-RevC.xlsx')],
      [['03 Equipment'], 'HC-Electrical-Panel-Schedule.csv', f('documents', 'HC-Electrical-Panel-Schedule.csv')],
      [['03 Equipment'], 'HC-AHU-Schedule.pdf', f('documents', 'HC-AHU-Schedule.pdf')],
      [['04 Governance'], 'HC-Team-Directory.csv', f('governance', 'HC-Team-Directory.csv')],
      [['04 Governance'], 'HC-RASCI.csv', f('governance', 'HC-RASCI.csv')],
      [['04 Governance'], 'HC-Information-Exchange.csv', f('governance', 'HC-Information-Exchange.csv')],
      [['04 Governance'], 'HC-Escalation.csv', f('governance', 'HC-Escalation.csv')],
      [['04 Governance'], 'HC-Org-Chart.csv', f('governance', 'HC-Org-Chart.csv')],
      [['05 Programme'], 'HC-P6-export.csv', f('registers', 'HC-P6-export.csv')],
      [['05 Programme'], 'HC-MIDP.csv', f('registers', 'HC-MIDP.csv')],
      [['05 Programme'], 'HC-Activity-Links.csv', f('registers', 'HC-Activity-Links.csv')],
    ] },
    { id: 'b.mock-harbourview-rq', name: 'Harbourview Clinic requirements test (MOCK ACC)', files: [
      [['01 WIP', 'Architecture'], 'HC-ARC-RQ.ifc', f('requirements', 'models', 'HC-ARC-RQ.ifc')],
      [['01 WIP', 'Structure'], 'HC-STR-RQ.ifc', f('requirements', 'models', 'HC-STR-RQ.ifc')],
      [['01 WIP', 'Building Services'], 'HC-MEP-RQ.ifc', f('requirements', 'models', 'HC-MEP-RQ.ifc')],
      [['02 Specifications'], 'HC-BIM-Requirements.docx', f('requirements', 'documents', 'HC-BIM-Requirements-RevC.docx')],
      [['02 Specifications'], 'HC-Fire-Strategy-Requirements.xlsx', f('requirements', 'documents', 'HC-Fire-Strategy-Requirements.xlsx')],
    ] },
    { id: 'b.mock-harbourview-eq', name: 'Harbourview Clinic equipment test (MOCK ACC)', files: [
      [['01 WIP', 'Building Services'], 'HC-MEP-EQ.ifc', f('equipment', 'models', 'HC-MEP-EQ.ifc')],
      [['02 Specifications'], 'HC-Equipment-Information-Requirements.docx', f('equipment', 'documents', 'HC-Equipment-Information-Requirements.docx')],
      [['03 Equipment'], 'HC-Mechanical-Equipment-Schedule.xlsx', f('equipment', 'documents', 'HC-Mechanical-Equipment-Schedule-RevA.xlsx')],
      [['03 Equipment'], 'HC-Plant-Equipment-Schedule.pdf', f('equipment', 'documents', 'HC-Plant-Equipment-Schedule.pdf')],
      [['03 Equipment'], 'HC-Electrical-Load-Schedule.csv', f('equipment', 'documents', 'HC-Electrical-Load-Schedule.csv')],
      [['04 Governance'], 'HC-Team-Directory.csv', f('governance', 'HC-Team-Directory.csv')],
      [['04 Governance'], 'HC-Equipment-Responsibility.csv', f('equipment', 'governance', 'HC-Equipment-Responsibility.csv')],
      [['05 Programme'], 'HC-P6-export.csv', f('registers', 'HC-schedule-reshaped-ids.csv')],
      [['05 Programme'], 'HC-MIDP.csv', f('registers', 'HC-MIDP.csv')],
      [['05 Programme'], 'HC-Activity-Prerequisites.csv', f('registers', 'HC-Activity-Prerequisites.csv')],
    ] },
    { id: 'b.mock-harbourview-eq-schedules', name: 'Harbourview Clinic schedules only (MOCK ACC)', files: [
      [['02 Specifications'], 'HC-Equipment-Information-Requirements.docx', f('equipment', 'documents', 'HC-Equipment-Information-Requirements.docx')],
      [['03 Equipment'], 'HC-Mechanical-Equipment-Schedule.xlsx', f('equipment', 'documents', 'HC-Mechanical-Equipment-Schedule-RevA.xlsx')],
      [['03 Equipment'], 'HC-Electrical-Load-Schedule.csv', f('equipment', 'documents', 'HC-Electrical-Load-Schedule.csv')],
    ] },
    { id: 'b.mock-project-b', name: 'Isolation test project B (MOCK ACC)', files: [
      [['Models'], 'HC-MEP-M3-0001.ifc', f('models', 'HC-MEP-M3-0001.ifc')],
      [['Programme'], 'HC-P6-export.csv', f('registers', 'HC-P6-export.csv')],
    ] },
  ];
}

/**
 * New versions a development server may publish into a mock project (dynamic-behaviour tests): only these named
 * fixture files, never an arbitrary path. {projectId: {fileName: {label: source}}}.
 */
export function mockVersionSources(root = FX) {
  const f = (...p) => join(root, ...p);
  return { 'b.mock-harbourview-rq': {
    'HC-BIM-Requirements.docx': { RevD: f('requirements', 'documents', 'HC-BIM-Requirements-RevD.docx') },
    'HC-MEP-RQ.ifc': { V2: f('requirements', 'models', 'versions', 'HC-MEP-RQ-V2.ifc') },
  }, 'b.mock-harbourview-eq': {
    'HC-Mechanical-Equipment-Schedule.xlsx': { RevB: f('equipment', 'documents', 'HC-Mechanical-Equipment-Schedule-RevB.xlsx') },
  } };
}

const urlSafe = s => encodeURIComponent(s);
export function createMockAcc({ projects = defaultMockProjects(), createTime = '2026-11-20T10:00:00.000Z' } = {}) {
  const folders = new Map(), items = new Map();
  for (const p of projects) {
    const rootId = `mock-folder:${p.id}:Project Files`;
    folders.set(rootId, { id: rootId, name: 'Project Files', projectId: p.id, path: ['Project Files'] });
    for (const [path, name, source] of p.files) {
      let parent = ['Project Files'];
      for (const segment of path) {
        const full = [...parent, segment];
        const id = `mock-folder:${p.id}:${full.join('/')}`;
        if (!folders.has(id)) folders.set(id, { id, name: segment, projectId: p.id, path: full });
        parent = full;
      }
      const id = `urn:mock:${p.id}:${urlSafe([...path, name].join('/'))}`;
      const bytes = () => (Buffer.isBuffer(source) ? source : readFileSync(source));
      const size = Buffer.isBuffer(source) ? source.length : statSync(source).size;
      const tip = { id: `${id}?version=1`, versionNumber: 1, name, fileType: name.split('.').pop(), storageSize: size, createTime, createUserName: 'MOCK uploader', lastModifiedTime: createTime, derivativeUrn: null };
      items.set(id, { id, name, projectId: p.id, folder: ['Project Files', ...path].join('/'), bytes, tip, versions: [{ tip, bytes }] });
    }
  }
  const project = id => { const p = projects.find(x => x.id === id); if (!p) throw new ApsError('PROJECT_NOT_FOUND', 404, `No mock project ${id}.`); return p; };
  const itemByVersion = versionId => { for (const i of items.values()) { const v = i.versions.find(x => x.tip.id === versionId); if (v) return { ...i, tip: v.tip, bytes: v.bytes }; } return null; };
  return {
    label: MOCK_LABEL,
    listHubs: async () => [{ id: MOCK_HUB_ID, name: MOCK_LABEL, region: 'MOCK', type: 'mock' }],
    listProjects: async (_c, hubId) => (hubId === MOCK_HUB_ID ? projects.map(p => ({ id: p.id, name: p.name, hubId, type: 'MOCK', rootFolderId: `mock-folder:${p.id}:Project Files` })) : []),
    topFolders: async (_c, _h, projectId) => { project(projectId); return [{ id: `mock-folder:${projectId}:Project Files`, name: 'Project Files' }]; },
    folderContents: async (_c, projectId, folderId) => {
      const f = folders.get(folderId);
      if (!f || f.projectId !== projectId) throw new ApsError('FOLDER_NOT_FOUND', 404, 'That folder is not in this mock project.');
      const key = f.path.join('/');
      return { folders: [...folders.values()].filter(x => x.projectId === projectId && x.path.length === f.path.length + 1 && x.path.slice(0, -1).join('/') === key).map(x => ({ id: x.id, name: x.name })),
        items: [...items.values()].filter(i => i.projectId === projectId && i.folder === key).map(i => ({ id: i.id, name: i.name, tipVersionId: i.tip.id, tip: i.tip, webViewUrl: null })) };
    },
    itemVersions: async (_c, projectId, itemId) => { const i = items.get(itemId); if (!i || i.projectId !== projectId) throw new ApsError('ITEM_NOT_FOUND', 404, 'No such mock item.'); return i.versions.map(v => v.tip).reverse(); },
    /** Test helper: publishes a new version of a mock file (its bytes from `source`, a path or a Buffer). */
    addVersion(projectId, name, source) {
      const i = [...items.values()].find(x => x.projectId === projectId && x.name === name);
      if (!i) throw new Error(`No mock file ${name} in ${projectId}`);
      const n = i.versions.length + 1, b = Buffer.isBuffer(source) ? source : readFileSync(source);
      const tip = { ...i.tip, id: `${i.id}?version=${n}`, versionNumber: n, storageSize: b.length, createTime: new Date(Date.parse(createTime) + n * 86400000).toISOString() };
      i.versions.push({ tip, bytes: () => b }); i.tip = tip; i.bytes = () => b;
      return tip;
    },
    openVersionStream: async (_c, projectId, versionId) => {
      const i = itemByVersion(versionId);
      if (!i || i.projectId !== projectId) throw new ApsError('VERSION_NOT_FOUND', 404, 'That version is not in this mock project.');
      const b = i.bytes();
      return { body: new Blob([b]).stream(), contentLength: b.length, fileName: i.name, versionNumber: i.tip.versionNumber };
    },
  };
}

const isMockProject = id => String(id ?? '').startsWith('b.mock-');
/** Real ACC plus the mock hub. Real calls use the real client (and fail as before when there is none). */
export function withMockAcc({ dm, aps, mock = createMockAcc() }) {
  const real = client => { if (!client?.real) throw client?.realError ?? new ApsError('NOT_AUTHENTICATED', 401, 'Not signed in to Autodesk.'); return client.real; };
  const tryReal = async (client, fn) => { if (!client?.real) return []; try { return await fn(client.real); } catch (error) { if (['NOT_AUTHENTICATED', 'TOKEN_EXPIRED'].includes(error.code)) return []; throw error; } };
  return {
    aps: { ...aps, authMode: aps?.authMode ?? 'app', mockEnabled: true,
      dataClient(req) { let r = null, realError = null; try { r = aps?.dataClient(req) ?? null; } catch (error) { realError = error; } return { real: r, realError, mock: true }; } },
    dm: {
      ...dm,
      listHubs: async client => [...await tryReal(client, c => dm.listHubs(c)), ...await mock.listHubs()],
      listProjects: async (client, hubId) => (hubId === MOCK_HUB_ID ? mock.listProjects(null, hubId) : dm.listProjects(real(client), hubId)),
      topFolders: async (client, hubId, projectId) => (isMockProject(projectId) ? mock.topFolders(null, hubId, projectId) : dm.topFolders(real(client), hubId, projectId)),
      folderContents: async (client, projectId, folderId) => (isMockProject(projectId) ? mock.folderContents(null, projectId, folderId) : dm.folderContents(real(client), projectId, folderId)),
      itemVersions: async (client, projectId, itemId) => (isMockProject(projectId) ? mock.itemVersions(null, projectId, itemId) : dm.itemVersions(real(client), projectId, itemId)),
      openVersionStream: async (client, projectId, versionId, opts) => (isMockProject(projectId) ? mock.openVersionStream(null, projectId, versionId) : dm.openVersionStream(real(client), projectId, versionId, opts)),
    },
  };
}
export const isMock = isMockProject;
