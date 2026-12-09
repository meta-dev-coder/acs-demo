/**
 * /api/project-intelligence/*: Project Intelligence's server side — PROJECT-SCOPED (Phase 2.4).
 *
 * Every request works on one Project Intelligence project (x-pi-project header or ?project=; the default project
 * otherwise). Each project has its OWN ACC connection (hub, project, selected root folders), file inventory, file
 * classification, model registry, converted-model cache, sync state and capability audit:
 *   project record (SQLite)  .acc = {hubId, hubName, projectId, projectName, folders[], mappedAt, …}
 *   projects/<id>/acc/        inventory.json · sync-status.json · capabilities.json
 *   projects/<id>/models/KEY/ converted models (one folder per ACC version and converter version)
 *   project settings          acc.models (model registry) · acc.fileClassification (overrides)
 * There is no global ACC selection: two projects may be connected to two different ACC projects at the same time.
 *
 * Reuses the Seagirt Autodesk sign-in (the same `aps` instance): one Autodesk session, or the app's own token with
 * APS_AUTH_MODE=app. Tokens never reach the browser. Access to a project's ACC data is re-checked against the
 * caller's credentials (access to one ACC project never implies access to another). Read-only towards ACC.
 *
 *   GET    /status                         this project's connection, sync, inventory summary
 *   GET    /acc/projects                   hubs and projects these credentials can see
 *   GET    /acc/folders?hubId&projectId[&folder]   folders to choose from (top folders, or a folder's sub-folders)
 *   PUT    /acc/connection                 {hubId, projectId, folders?} connect THIS project (configuration rights)
 *   DELETE /acc/connection                 disconnect it (configuration rights)
 *   PUT    /acc/mapping | DELETE           = /acc/connection (earlier clients)
 *   POST   /acc/sync                       re-read the selected folders
 *   GET    /acc/inventory                  the last inventory (no ACC call)
 *   GET    /acc/files                      discovered files with suggested category, override and limitation
 *   PUT    /acc/files                      {overrides: {itemId: category|null}} (configuration rights)
 *   GET    /acc/items/ITEM/versions        version history · /versions/VER/content[?download=1] the file
 *   GET    /acc/capabilities[?refresh=1]   which ACC APIs these credentials can read in this project
 *   GET    /models                         this project's model registry, IFC candidates and conversion state
 *   PUT    /models                         {models:[{itemId, code, name, discipline, reference?, visible?}]} (configuration rights)
 *   POST   /models/CODE/prepare[?force=1]  convert the model's latest version (background job)
 *   GET    /models/cache/PROJECT/KEY/FILE  model.glb | elements.json | index.json | diagnostics.json | part-*.glb
 *   GET    /federation                     alignment checks across this project's converted models
 *   GET    /onboarding/summary             what this project has, what works and what is not supported
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, createReadStream, createWriteStream, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Worker } from 'node:worker_threads';
import { createGzip } from 'node:zlib';
import { ApsError } from '../../../shared/server/aps/oauth.mjs';
import * as dataManagement from '../../../shared/server/aps/dataManagement.mjs';
import { CONVERTER_VERSION } from '../../../shared/server/ifc/convert.mjs';
import { PI_API_BASE, loadPiConfig } from './config.mjs';
import { createPacer } from './pacing.mjs';
import { cdeStateOf, crawlProjectFiles, disciplineOf, inventorySummary, extensionOf } from './inventory.mjs';
import { auditCapabilities } from './capabilities.mjs';
import { INDEX_VERSION, analyseFederation, buildModelIndex } from './modelIndex.mjs';
import { LARGE_GLB_BYTES } from './glbParts.mjs';
import { createIntelligence } from './intelligence.mjs';
import { FILE_CATEGORIES, MODEL_CODE, suggestCategory, suggestModel, toKnowledgeCategory, unsupportedNote } from './onboarding.mjs';
import { vttModelRegistry } from './adapters/vtt.mjs';
import { METADATA_VERSION } from './requirements/metadata.mjs';
import { MOCK_HUB_ID, MOCK_LABEL, createMockAcc, isMock, mockVersionSources, withMockAcc } from './mockAcc.mjs';
import { PROVENANCE } from '../src/model/provenance.js';

const KEY = /^[a-f0-9]{24}$/;
const CACHE_FILES = { 'model.glb': 'model/gltf-binary', 'elements.json': 'application/json', 'index.json': 'application/json', 'diagnostics.json': 'application/json' };
const INLINE = { pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const DOWNLOAD_TYPES = { ifc: 'application/x-step', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip: 'application/zip' };
const ACCESS_TTL_MS = 10 * 60 * 1000;

/** One cache folder per ACC version and converter version (inside the project's own models folder). */
export const modelCacheKey = versionId => createHash('sha256').update(`pi|${versionId}|c${CONVERTER_VERSION}`).digest('hex').slice(0, 24);

/** Runs a worker module of this folder with `workerData`, resolving with its single message (`{ok:true, ...}`). */
export function runWorker(module, workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(module, import.meta.url), { workerData, resourceLimits: { maxOldGenerationSizeMb: 8192 } });
    let settled = false;
    worker.once('message', message => { settled = true; if (message.ok) resolve(message); else reject(Object.assign(new Error(message.message), { code: message.code ?? 'WORKER_FAILED' })); });
    worker.once('error', error => { if (!settled) { settled = true; reject(error); } });
    worker.once('exit', code => { if (!settled) { settled = true; reject(Object.assign(new Error(`The worker stopped (exit ${code}).`), { code: 'WORKER_FAILED' })); } });
  });
}

export async function convertInWorker(sourcePath, options) {
  const message = await runWorker('./convertWorker.mjs', { sourcePath, options }).catch(error => { throw Object.assign(error, { code: error.code === 'WORKER_FAILED' ? 'CONVERSION_FAILED' : error.code }); });
  return { glb: Buffer.from(message.glb), elements: message.elements, diagnostics: message.diagnostics };
}

export function createProjectIntelligenceApi({ aps: realAps, env = process.env, logger = console, now = Date.now, dm: realDm = dataManagement,
  convert = convertInWorker, pacer = createPacer(), config = loadPiConfig(env), mockAcc = /^(on|1|true)$/i.test(String(env.PI_MOCK_ACC ?? '')) ? undefined : null, canConfigure } = {}) {
  // The mock ACC test integration is added only when asked for (tests, or PI_MOCK_ACC=on); real ACC is unchanged.
  const mockInstance = mockAcc === null ? null : (mockAcc ?? createMockAcc());
  const mocked = mockInstance ? withMockAcc({ dm: realDm, aps: realAps, mock: mockInstance }) : null;
  const aps = mocked?.aps ?? realAps;
  const dm = mocked?.dm ?? realDm;
  if (mocked) logger.info?.(`project-intelligence: ${MOCK_LABEL} enabled (test integration; every mock hub and project is labelled MOCK).`);
  const dataDir = config.dataDir;
  // Test versions published into the MOCK ACC are kept here and replayed at start, so a restart does not roll mock files back.
  const mockVersionsFile = join(dataDir, 'mock-acc-versions.json');
  if (mockInstance) {
    for (const v of (() => { try { return JSON.parse(readFileSync(mockVersionsFile, 'utf8')); } catch { return []; } })()) {
      const source = mockVersionSources()[v.projectId]?.[v.name]?.[v.label];
      if (source) try { mockInstance.addVersion(v.projectId, v.name, source); } catch (error) { logger.warn?.(`project-intelligence: mock version not replayed: ${error.message}`); }
    }
  }
  const readJson = path => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };
  const writeJson = (path, value) => { mkdirSync(join(path, '..'), { recursive: true }); const temp = `${path}.${process.pid}.tmp`; writeFileSync(temp, JSON.stringify(value, null, 1)); renameSync(temp, path); };
  const iso = () => new Date(now()).toISOString();
  const pace = task => pacer.run(task);
  const jobs = new Map();
  const gzipping = new Set();
  const splitting = new Set();
  const syncing = new Map();
  const access = new Map();
  let intel = null; // assigned below; callbacks run after construction

  // ---- per-project locations ----
  const projectDir = pid => join(dataDir, 'projects', pid);
  const accFile = (pid, name) => join(projectDir(pid), 'acc', name);
  const modelDir = (pid, key) => join(projectDir(pid), 'models', key);
  const setting = (project, key, fallback) => { const v = intel.root.forProject(project.id).setting(key); try { return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
  const saveSetting = (project, key, value) => intel.root.forProject(project.id).setSetting(key, JSON.stringify(value));
  const connectionOf = project => project?.acc?.projectId ? project.acc : null;

  // ---- connection ----

  function connection(req) {
    try {
      const client = aps.dataClient(req);
      if (client?.mock && !client.real) return { state: 'mock_only', client, authMode: aps.authMode, error: client.realError ? { code: client.realError.code ?? 'ERROR', message: client.realError.message, hint: client.realError.hint ?? null } : null };
      return { state: 'connected', client, authMode: aps.authMode };
    } catch (error) {
      const state = error.code === 'APS_NOT_CONFIGURED' ? 'not_configured' : error.code === 'NOT_AUTHENTICATED' || error.code === 'TOKEN_EXPIRED' ? 'not_signed_in' : 'error';
      return { state, client: null, authMode: aps.authMode, error: { code: error.code ?? 'ERROR', message: error.message, hint: error.hint ?? null } };
    }
  }
  function clientOrThrow(req) {
    const c = connection(req);
    if (!c.client) throw new ApsError(c.error.code, c.state === 'not_configured' ? 503 : 401, c.error.message, c.error.hint);
    return c.client;
  }
  function connectionOrThrow(project) {
    const acc = connectionOf(project);
    if (!acc) throw new ApsError('NOT_MAPPED', 409, `"${project.name}" is not connected to an ACC project.`, 'Connect it in Project setup › Connect ACC.');
    return acc;
  }
  /**
   * Whether THESE credentials may read this project's ACC project: the project must be listed for them in its hub.
   * Checked per credential and project, cached for 10 minutes. Mock projects need no Autodesk credentials.
   */
  async function requireAccAccess(req, project) {
    const acc = connectionOrThrow(project);
    if (isMock(acc.projectId)) return clientOrThrow(req);
    const client = clientOrThrow(req);
    if (client?.mock && !client.real) throw client.realError ?? new ApsError('NOT_AUTHENTICATED', 401, 'Sign in to Autodesk to read this project.');
    const who = aps.authMode === 'app' ? 'app' : createHash('sha256').update(String(req.headers?.cookie ?? req.headers?.authorization ?? 'anonymous')).digest('hex').slice(0, 16);
    const k = `${who}|${acc.hubId}|${acc.projectId}`;
    const hit = access.get(k);
    if (hit && now() - hit.at < ACCESS_TTL_MS) { if (!hit.ok) throw new ApsError('ACC_PROJECT_FORBIDDEN', 403, 'These Autodesk credentials cannot read this project\'s ACC project.'); return client; }
    let ok = false;
    try { ok = (await pace(() => dm.listProjects(client, acc.hubId))).some(p => p.id === acc.projectId); } catch (error) { if (['TOKEN_EXPIRED', 'NOT_AUTHENTICATED', 'RATE_LIMITED'].includes(error.code)) throw error; ok = false; }
    access.set(k, { ok, at: now() });
    if (!ok) throw new ApsError('ACC_PROJECT_FORBIDDEN', 403, 'These Autodesk credentials cannot read this project\'s ACC project.');
    return client;
  }

  // ---- state migration and inheritance ----

  function linkTree(src, dst) {
    if (!existsSync(src)) return 0;
    mkdirSync(dst, { recursive: true });
    let n = 0;
    for (const name of readdirSync(src)) {
      const from = join(src, name), to = join(dst, name);
      if (existsSync(to) || statSync(from).isDirectory()) continue;
      try { linkSync(from, to); } catch { copyFileSync(from, to); }
      n += 1;
    }
    return n;
  }
  /**
   * One-time migration of the pre-2.4 single ACC mapping: each project that pointed at that ACC project gets its own
   * connection, a copy of the inventory, the VTT model registry (adapters/vtt.mjs) and hard links to the converted
   * models (nothing is converted again). The old files stay where they are for the offline VTT tools.
   */
  function migrateLegacy() {
    const legacy = readJson(join(dataDir, 'acc-mapping.json'));
    if (!legacy || intel.root.meta('accMigrated')) return;
    const inv = readJson(join(dataDir, 'inventory.json'));
    for (const project of intel.root.projects().filter(p => p.accProjectId && p.accProjectId === legacy.projectId && !p.acc)) {
      intel.root.saveProject({ ...project, acc: { ...legacy, folders: [], migratedFrom: 'acc-mapping.json' } });
      for (const name of ['inventory.json', 'sync-status.json', 'capabilities.json']) if (existsSync(join(dataDir, name))) { mkdirSync(join(projectDir(project.id), 'acc'), { recursive: true }); copyFileSync(join(dataDir, name), accFile(project.id, name)); }
      const registry = inv?.projectId === legacy.projectId ? vttModelRegistry(inv.items) : [];
      saveSetting(project, 'acc.models', registry);
      for (const m of registry) {
        const item = inv.items.find(i => i.itemId === m.itemId);
        if (item?.latestVersion?.versionId) linkTree(join(dataDir, 'models', modelCacheKey(item.latestVersion.versionId)), modelDir(project.id, modelCacheKey(item.latestVersion.versionId)));
      }
      logger.info?.(`project-intelligence: migrated the ACC connection of "${project.name}" to project scope (${registry.length} models).`);
    }
    intel.root.setMeta('accMigrated', iso());
  }
  /** A demonstration fixture linked "like" an existing project inherits its connection, inventory and models once. */
  function ensureState(project) {
    const from = project?.acc?.inheritFrom;
    if (!from || from === project.id) return project;
    const source = intel.root.project(from);
    if (source) {
      for (const name of ['inventory.json', 'sync-status.json', 'capabilities.json']) if (existsSync(accFile(from, name))) { mkdirSync(join(projectDir(project.id), 'acc'), { recursive: true }); copyFileSync(accFile(from, name), accFile(project.id, name)); }
      const registry = setting(source, 'acc.models', []);
      saveSetting(project, 'acc.models', registry);
      const inv = readJson(accFile(from, 'inventory.json'));
      for (const m of registry) { const v = inv?.items.find(i => i.itemId === m.itemId)?.latestVersion?.versionId; if (v) linkTree(modelDir(from, modelCacheKey(v)), modelDir(project.id, modelCacheKey(v))); }
    }
    const { inheritFrom, ...acc } = project.acc;
    return intel.root.saveProject({ ...project, acc });
  }
  /** The connection a demonstration fixture links to ("link-current"): an existing demo project's, or the legacy one. */
  function templateConnection() {
    if (!intel) { const legacy = readJson(join(dataDir, 'acc-mapping.json')); return legacy ? { ...legacy, folders: [] } : null; }
    const demo = intel.root.projects().find(p => p.acc?.projectId && ['riverside', 'vtt'].includes(p.fixture));
    if (demo) return { ...demo.acc, inheritFrom: demo.id };
    const legacy = readJson(join(dataDir, 'acc-mapping.json'));
    return legacy ? { ...legacy, folders: [] } : null;
  }

  // ---- inventory, classification ----

  function registry(project) { return setting(project, 'acc.models', []); }
  function inventory(project) {
    const acc = connectionOf(project);
    const snapshot = acc ? readJson(accFile(project.id, 'inventory.json')) : null;
    if (!snapshot || snapshot.projectId !== acc.projectId) return null;
    const codes = new Map(registry(project).map(m => [m.itemId, m.code]));
    return { ...snapshot, items: snapshot.items.map(i => ({ ...i, primaryModel: codes.get(i.itemId) ?? null })) };
  }
  const overrides = project => setting(project, 'acc.fileClassification', {});
  function classified(project) {
    const snapshot = inventory(project);
    if (!snapshot) return null;
    const o = overrides(project);
    return snapshot.items.map(item => { const s = suggestCategory(item); const category = o[item.itemId] ?? s.category;
      return { itemId: item.itemId, name: item.name, folderPath: item.folderPath, extension: item.extension, kind: item.kind, discipline: item.discipline, latestVersion: item.latestVersion,
        suggested: s.category, suggestedBasis: s.basis, category, categoryLabel: FILE_CATEGORIES[category] ?? category, overridden: Boolean(o[item.itemId]), limitation: unsupportedNote(item), knowledge: toKnowledgeCategory(category) }; });
  }

  // ---- ACC discovery, connection and sync ----

  async function discoverProjects(req, project) {
    const client = clientOrThrow(req);
    const hint = config.projectNameHint.trim().toLowerCase();
    const hubs = await pace(() => dm.listHubs(client));
    if (!hubs.length) throw new ApsError('HUB_INACCESSIBLE', 403, 'These Autodesk credentials can see no ACC hub.', 'In the hub\'s Account Admin, add the APS client id as a Custom Integration.');
    const out = [];
    for (const hub of hubs) {
      try {
        const projects = await pace(() => dm.listProjects(client, hub.id));
        out.push({ id: hub.id, name: hub.name, region: hub.region, accessible: true, mock: hub.id === MOCK_HUB_ID,
          projects: projects.map(p => ({ id: p.id, name: p.name, type: p.type, suggested: Boolean(hint) && String(p.name ?? '').trim().replace(/\.$/, '').toLowerCase() === hint,
            usedBy: intel.root.projects().filter(x => x.acc?.projectId === p.id).map(x => x.name) })) });
      } catch (error) {
        if (['TOKEN_EXPIRED', 'NOT_AUTHENTICATED', 'RATE_LIMITED'].includes(error.code)) throw error;
        out.push({ id: hub.id, name: hub.name, region: hub.region, accessible: false, error: { code: error.code, message: error.message }, projects: [] });
      }
    }
    return { projectNameHint: config.projectNameHint, hubs: out, current: connectionOf(project), retrievedAt: iso() };
  }

  async function listFolders(req, hubId, projectId, folderId) {
    const client = clientOrThrow(req);
    if (!hubId || !projectId) throw new ApsError('INVALID_REQUEST', 400, 'hubId and projectId are required.');
    if (!(await pace(() => dm.listProjects(client, hubId))).some(p => p.id === projectId)) throw new ApsError('ACC_PROJECT_FORBIDDEN', 403, 'That ACC project is not accessible to these credentials.');
    if (!folderId) return { folders: await pace(() => dm.topFolders(client, hubId, projectId)), items: [] };
    const c = await pace(() => dm.folderContents(client, projectId, folderId));
    return { folders: c.folders, items: c.items.map(i => ({ id: i.id, name: i.name, versionNumber: i.tip?.versionNumber ?? null, size: i.tip?.storageSize ?? null })) };
  }

  async function saveConnection(req, project, body) {
    const client = clientOrThrow(req);
    const hubId = String(body?.hubId ?? ''), projectId = String(body?.projectId ?? '');
    if (!hubId || !projectId) throw new ApsError('INVALID_MAPPING', 400, 'hubId and projectId are required.');
    const hub = (await pace(() => dm.listHubs(client))).find(entry => entry.id === hubId);
    if (!hub) throw new ApsError('HUB_INACCESSIBLE', 403, 'That hub is not accessible to these credentials.');
    const accProject = (await pace(() => dm.listProjects(client, hubId))).find(entry => entry.id === projectId);
    if (!accProject) throw new ApsError('PROJECT_NOT_FOUND', 404, 'That project is not accessible in the hub.');
    const folders = Array.isArray(body.folders) ? body.folders.slice(0, 20).map(f => ({ id: String(f.id), name: String(f.name ?? '').slice(0, 200), path: (Array.isArray(f.path) ? f.path : []).map(String).slice(0, 20) })) : [];
    for (const f of folders) await pace(() => dm.folderContents(client, projectId, f.id)); // throws when the folder is not in that project / not readable
    const previous = connectionOf(project);
    const acc = { hubId, hubName: hub.name, hubRegion: hub.region, projectId, projectName: accProject.name, rootFolderId: accProject.rootFolderId, folders,
      mappedAt: iso(), provenance: PROVENANCE.USER_CONFIRMED, mock: isMock(projectId), confirmedBy: isMock(projectId) ? MOCK_LABEL : aps.authMode === 'app' ? 'app access (no named user)' : 'signed-in Autodesk user' };
    const saved = intel.root.saveProject({ ...project, acc, accProjectId: projectId, accProjectName: accProject.name });
    if (previous?.projectId !== projectId) {
      for (const name of ['inventory.json', 'capabilities.json', 'sync-status.json']) rmSync(accFile(project.id, name), { force: true });
      saveSetting(project, 'acc.models', []); saveSetting(project, 'acc.fileClassification', {});
    }
    logger.info?.(`project-intelligence: "${project.name}" connected to ACC project "${accProject.name}"${isMock(projectId) ? ' (MOCK)' : ''}.`);
    return saved.acc;
  }
  function disconnect(project) {
    for (const name of ['inventory.json', 'capabilities.json', 'sync-status.json']) rmSync(accFile(project.id, name), { force: true });
    saveSetting(project, 'acc.models', []); saveSetting(project, 'acc.fileClassification', {});
    const { acc, ...rest } = project;
    intel.root.saveProject({ ...rest, accProjectId: null, accProjectName: null });
  }

  async function sync(req, project) {
    const client = await requireAccAccess(req, project);
    const acc = connectionOrThrow(project);
    if (syncing.has(project.id)) return syncing.get(project.id);
    const started = now();
    const previous = readJson(accFile(project.id, 'sync-status.json')) ?? {};
    const run = (async () => {
      try {
        let roots;
        if (acc.folders?.length) roots = acc.folders.map(f => ({ folder: { id: f.id, name: f.name }, prefix: f.path?.length ? f.path.slice(0, -1) : ['Project Files'] }));
        else {
          const tops = await pace(() => dm.topFolders(client, acc.hubId, acc.projectId));
          const root = tops.find(folder => folder.name === 'Project Files');
          if (!root) throw new ApsError('NO_PROJECT_FILES', 404, 'The ACC project has no "Project Files" folder visible to these credentials.');
          roots = [{ folder: root, prefix: [] }];
        }
        const items = new Map(); let foldersWalked = 0, truncated = false; let retrievedAt = iso(); const trees = [];
        for (const r of roots) {
          const result = await crawlProjectFiles({ list: folderId => pace(() => dm.folderContents(client, acc.projectId, folderId)), rootFolder: r.folder, maxFolders: config.maxFolders, now });
          foldersWalked += result.foldersWalked; truncated ||= result.truncated; retrievedAt = result.retrievedAt; trees.push(result.tree);
          for (const item of result.items) {
            const folderPath = [...r.prefix, ...item.folderPath];
            const { discipline, basis } = disciplineOf(item.name, folderPath);
            items.set(item.itemId, { ...item, folderPath, cdeState: cdeStateOf(folderPath), discipline, disciplineBasis: basis });
          }
        }
        const list = [...items.values()];
        const snapshot = { projectId: acc.projectId, projectName: acc.projectName, retrievedAt, foldersWalked, truncated, tree: trees.length === 1 ? trees[0] : { name: 'Selected folders', folders: trees }, items: list,
          summary: inventorySummary(list), provenance: acc.mock ? 'MOCK_ACC' : PROVENANCE.LIVE_ACC, mock: Boolean(acc.mock) };
        writeJson(accFile(project.id, 'inventory.json'), snapshot);
        const status = { lastAttemptAt: new Date(started).toISOString(), lastSuccessfulAt: retrievedAt, ok: true, durationMs: now() - started, foldersWalked, truncated, files: list.length, error: null, throttled: pacer.stats().throttledCount };
        writeJson(accFile(project.id, 'sync-status.json'), status);
        logger.info?.(`project-intelligence: "${project.name}" ACC sync read ${list.length} files in ${foldersWalked} folders (${status.durationMs} ms).`);
        return { status, snapshot };
      } catch (error) {
        writeJson(accFile(project.id, 'sync-status.json'), { ...previous, lastAttemptAt: new Date(started).toISOString(), ok: false, error: { code: error.code ?? 'SYNC_FAILED', message: error.message, hint: error.hint ?? null } });
        throw error;
      } finally { syncing.delete(project.id); }
    })();
    syncing.set(project.id, run);
    return run;
  }

  function itemOrThrow(project, itemId) {
    const snapshot = inventory(project);
    if (!snapshot) throw new ApsError('NO_INVENTORY', 409, 'This project\'s ACC inventory has not been read yet.', 'Refresh from ACC first.');
    const item = snapshot.items.find(entry => entry.itemId === itemId);
    if (!item) throw new ApsError('ITEM_NOT_IN_PROJECT', 404, 'That file is not in this project\'s inventory.');
    return item;
  }

  async function versions(req, project, itemId) {
    const client = await requireAccAccess(req, project);
    const item = itemOrThrow(project, itemId);
    const list = await pace(() => dm.itemVersions(client, project.acc.projectId, itemId));
    return { itemId, name: item.name, retrievedAt: iso(), provenance: PROVENANCE.LIVE_ACC, latestVersionId: item.latestVersion?.versionId ?? null, authorisedRevision: item.authorisedRevision,
      versions: list.map(({ derivativeUrn, ...version }) => ({ ...version, latest: version.id === item.latestVersion?.versionId })).sort((a, b) => (b.versionNumber ?? 0) - (a.versionNumber ?? 0)) };
  }

  async function content(req, res, project, itemId, versionId, download) {
    const client = await requireAccAccess(req, project);
    const item = itemOrThrow(project, itemId);
    if (versionId !== item.latestVersion?.versionId) {
      const list = await pace(() => dm.itemVersions(client, project.acc.projectId, itemId));
      if (!list.some(version => version.id === versionId)) throw new ApsError('VERSION_NOT_FOUND', 404, 'That version does not belong to this file.');
    }
    const stream = await pace(() => dm.openVersionStream(client, project.acc.projectId, versionId));
    const ext = extensionOf(item.name);
    const inline = !download && INLINE[ext];
    const safeName = String(stream.fileName ?? item.name).replace(/[^\w.\- ()]+/g, '_');
    res.writeHead(200, { 'content-type': inline || DOWNLOAD_TYPES[ext] || 'application/octet-stream', 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`,
      ...(stream.contentLength ? { 'content-length': String(stream.contentLength) } : {}), 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox', 'referrer-policy': 'no-referrer' });
    if (req.method === 'HEAD') { res.end(); stream.body?.cancel?.(); return; }
    Readable.fromWeb(stream.body).on('error', () => res.destroy()).pipe(res);
  }

  async function capabilities(req, project, refresh) {
    const acc = connectionOf(project);
    const stored = acc ? readJson(accFile(project.id, 'capabilities.json')) : null;
    if (!refresh) return stored && stored.projectId === acc?.projectId ? stored : null;
    if (acc && isMock(acc.projectId)) throw new ApsError('MOCK_PROJECT', 409, 'The capability audit probes real ACC APIs; this is a MOCK ACC project.');
    const client = await requireAccAccess(req, project);
    const result = { projectId: acc.projectId, projectName: acc.projectName, ...await auditCapabilities({ client, pace, hubId: acc.hubId, projectId: acc.projectId, authMode: aps.authMode, now }) };
    writeJson(accFile(project.id, 'capabilities.json'), result);
    return result;
  }

  // ---- models ----

  const cachedMeta = (pid, key) => {
    const meta = readJson(join(modelDir(pid, key), 'meta.json'));
    if (!meta || !['model.glb', 'elements.json', 'diagnostics.json'].every(name => existsSync(join(modelDir(pid, key), name)))) return null;
    return refreshDerived(pid, key, meta);
  };
  function refreshDerived(pid, key, meta) {
    const dir = modelDir(pid, key);
    if (meta.indexVersion !== INDEX_VERSION || !existsSync(join(dir, 'index.json'))) {
      const { elements } = readJson(join(dir, 'elements.json')) ?? {};
      const diagnostics = readJson(join(dir, 'diagnostics.json'));
      const sourcePath = join(dir, 'source.ifc');
      if (!elements || !existsSync(sourcePath)) return null;
      rmSync(join(dir, 'index.json'), { force: true }); // never rewrite a hard-linked file in place
      writeFileSync(join(dir, 'index.json'), JSON.stringify(buildModelIndex({ elements, diagnostics, stepText: readFileSync(sourcePath, 'latin1'), code: meta.code, discipline: meta.discipline })));
      meta = { ...meta, indexVersion: INDEX_VERSION };
      rmSync(join(dir, 'meta.json'), { force: true });
      writeJson(join(dir, 'meta.json'), meta);
    }
    const glbBytes = statSync(join(dir, 'model.glb')).size;
    if (glbBytes <= LARGE_GLB_BYTES) gzipOnce(`${pid}/${key}`, join(dir, 'model.glb'));
    else if (!existsSync(join(dir, 'parts.json')) && !splitting.has(`${pid}/${key}`)) {
      splitting.add(`${pid}/${key}`);
      const started = now();
      runWorker('./partsWorker.mjs', { dir })
        .then(result => { writeJson(join(dir, 'parts.json'), { parts: result.parts, splitAt: iso(), durationMs: now() - started }); for (const part of result.parts) gzipOnce(`${pid}/${key}/${part.id}`, join(dir, part.file)); })
        .catch(error => { writeJson(join(dir, 'parts-error.json'), { message: error.message, at: iso() }); logger.warn?.(`project-intelligence: split of ${meta.fileName} failed: ${error.message}`); })
        .finally(() => splitting.delete(`${pid}/${key}`));
    }
    return meta;
  }
  function gzipOnce(id, path) {
    if (existsSync(`${path}.gz`) || gzipping.has(id)) return;
    gzipping.add(id);
    pipeline(createReadStream(path), createGzip({ level: 6 }), createWriteStream(`${path}.gz.part`))
      .then(() => renameSync(`${path}.gz.part`, `${path}.gz`))
      .catch(error => logger.warn?.(`project-intelligence: gzip of ${path} failed: ${error.message}`))
      .finally(() => gzipping.delete(id));
  }

  const jobKey = (pid, key) => `${pid}/${key}`;
  function modelState(project, item) {
    const version = item?.latestVersion ?? null;
    if (!item) return { state: 'missing' };
    if (!version) return { state: 'no_version' };
    const key = modelCacheKey(version.versionId);
    const job = jobs.get(jobKey(project.id, key));
    if (job) return { state: 'running', key, phase: job.phase, startedAt: job.startedAt };
    const meta = cachedMeta(project.id, key);
    const base = `${PI_API_BASE}/models/cache/${project.id}/${key}`;
    if (meta) {
      const diagnostics = readJson(join(modelDir(project.id, key), 'diagnostics.json'));
      const large = (diagnostics?.glbBytes ?? 0) > LARGE_GLB_BYTES;
      const partsFile = large ? readJson(join(modelDir(project.id, key), 'parts.json')) : null;
      if (large && !partsFile) {
        const failed = readJson(join(modelDir(project.id, key), 'parts-error.json'));
        return failed ? { state: 'failed', key, error: { code: 'SPLIT_FAILED', message: failed.message } } : { state: 'running', key, phase: 'preparing display parts' };
      }
      return { state: 'ready', key, versionNumber: meta.versionNumber, convertedAt: meta.convertedAt, sourceBytes: meta.sourceBytes, sourceSha256: meta.sourceSha256,
        parts: partsFile ? partsFile.parts.map(part => ({ id: part.id, label: part.label, onDemand: part.onDemand, bytes: part.bytes, triangles: part.triangles, features: part.features, url: `${base}/${part.file}` })) : null,
        urls: Object.fromEntries(Object.keys(CACHE_FILES).map(name => [name, `${base}/${name}`])),
        diagnostics: diagnostics && { schema: diagnostics.schema, elements: diagnostics.elements, withGeometry: diagnostics.withGeometry, triangles: diagnostics.triangles,
          glbBytes: diagnostics.glbBytes, durationMs: diagnostics.durationMs, warnings: diagnostics.warnings?.length ?? 0, lengthUnitScale: diagnostics.lengthUnitScale, georeference: diagnostics.georeference ? { crs: diagnostics.georeference.projectedCrs?.name ?? null, mapConversion: Boolean(diagnostics.georeference.mapConversion) } : null } };
    }
    const failure = readJson(join(modelDir(project.id, key), 'error.json'));
    return failure ? { state: 'failed', key, error: failure } : { state: 'not_converted', key };
  }

  function models(project) {
    const snapshot = inventory(project);
    const items = new Map((snapshot?.items ?? []).map(i => [i.itemId, i]));
    const reg = registry(project);
    const taken = new Set(reg.map(m => m.code));
    return {
      inventoryAt: snapshot?.retrievedAt ?? null, connected: Boolean(connectionOf(project)),
      models: reg.map(m => {
        const item = items.get(m.itemId) ?? null;
        return { code: m.code, name: m.name, discipline: m.discipline, fileName: item?.name ?? m.fileName, reference: Boolean(m.reference), visible: m.visible !== false, status: item ? 'found' : snapshot ? 'missing' : 'not_synced',
          item: item && { itemId: item.itemId, folderPath: item.folderPath, cdeState: item.cdeState, latestVersion: item.latestVersion, webViewUrl: item.webViewUrl, authorisedRevision: item.authorisedRevision },
          conversion: modelState(project, item), provenance: m.provenance ?? (connectionOf(project)?.mock ? 'MOCK_ACC' : 'ACC_MODEL') };
      }),
      candidates: (snapshot?.items ?? []).filter(i => i.kind === 'IFC model' && i.cdeState !== 'ARCHIVE').map(i => ({ itemId: i.itemId, name: i.name, folderPath: i.folderPath, latestVersion: i.latestVersion,
        configured: reg.some(m => m.itemId === i.itemId), suggestion: suggestModel(i, taken) })),
    };
  }

  function saveRegistry(project, body) {
    const snapshot = inventory(project);
    if (!snapshot) throw new ApsError('NO_INVENTORY', 409, 'Read the ACC inventory before configuring models.');
    const list = Array.isArray(body?.models) ? body.models : null;
    if (!list || list.length > 60) throw new ApsError('INVALID_MODELS', 400, 'models is a list of at most 60 entries.');
    const codes = new Set(), out = [];
    for (const m of list) {
      const item = snapshot.items.find(i => i.itemId === m.itemId);
      if (!item || item.kind !== 'IFC model') throw new ApsError('INVALID_MODELS', 400, `${m.itemId} is not an IFC file of this project.`);
      const code = String(m.code ?? '').trim();
      if (!MODEL_CODE.test(code)) throw new ApsError('INVALID_MODELS', 400, `"${code}" is not a valid model code (letters, digits, _ or -, up to 16, starting with a letter).`);
      if (codes.has(code.toLowerCase())) throw new ApsError('INVALID_MODELS', 400, `Model code "${code}" is used twice.`);
      codes.add(code.toLowerCase());
      const discipline = String(m.discipline ?? '').trim().slice(0, 40);
      if (!discipline) throw new ApsError('INVALID_MODELS', 400, `Choose a discipline for ${item.name}.`);
      out.push({ itemId: item.itemId, fileName: item.name, code, name: String(m.name ?? item.name).trim().slice(0, 80) || item.name, discipline, reference: Boolean(m.reference), visible: m.visible !== false,
        provenance: registry(project).find(x => x.itemId === item.itemId)?.provenance ?? (snapshot.mock ? 'MOCK_ACC' : 'ACC_MODEL') });
    }
    if (out.filter(m => m.reference).length > 1) throw new ApsError('INVALID_MODELS', 400, 'Choose at most one reference model.');
    saveSetting(project, 'acc.models', out);
    return models(project);
  }

  async function prepare(req, project, code, { force = false } = {}) {
    const client = await requireAccAccess(req, project);
    const acc = connectionOrThrow(project);
    const snapshot = inventory(project);
    if (!snapshot) throw new ApsError('NO_INVENTORY', 409, 'This project\'s ACC inventory has not been read yet.', 'Refresh from ACC first.');
    const entry = registry(project).find(m => m.code === code);
    if (!entry) throw new ApsError('UNKNOWN_MODEL', 404, `No configured model "${code}" in this project.`);
    const item = snapshot.items.find(i => i.itemId === entry.itemId);
    if (!item) throw new ApsError('MODEL_NOT_FOUND', 404, `${entry.fileName} is no longer in the ACC inventory.`);
    const version = item.latestVersion;
    const key = modelCacheKey(version.versionId);
    const jk = jobKey(project.id, key);
    if (jobs.has(jk) || (!force && cachedMeta(project.id, key))) return modelState(project, item);
    const job = { phase: 'downloading', startedAt: iso() };
    jobs.set(jk, job);
    (async () => {
      const dir = modelDir(project.id, key);
      mkdirSync(dir, { recursive: true });
      rmSync(join(dir, 'error.json'), { force: true });
      rmSync(join(dir, 'meta.json'), { force: true });
      const started = now();
      try {
        const sourcePath = join(dir, 'source.ifc');
        const source = await downloadToFile(client, acc.projectId, version.versionId, sourcePath);
        job.phase = 'converting';
        const result = await convert(sourcePath, { sourceFile: item.name, versionId: version.versionId, versionNumber: version.versionNumber });
        job.phase = 'indexing';
        for (const f of ['model.glb', 'elements.json', 'diagnostics.json', 'index.json', 'model.glb.gz', 'parts.json']) rmSync(join(dir, f), { force: true });
        writeFileSync(join(dir, 'model.glb'), result.glb);
        writeFileSync(join(dir, 'elements.json'), JSON.stringify({ code, discipline: entry.discipline, fileName: item.name, versionId: version.versionId, versionNumber: version.versionNumber, elements: result.elements }));
        writeFileSync(join(dir, 'diagnostics.json'), JSON.stringify({ ...result.diagnostics, sourceSha256: source.sha256 }, null, 1));
        writeFileSync(join(dir, 'index.json'), JSON.stringify(buildModelIndex({ elements: result.elements, diagnostics: result.diagnostics, stepText: readFileSync(sourcePath, 'latin1'), code, discipline: entry.discipline })));
        writeJson(join(dir, 'meta.json'), { code, discipline: entry.discipline, fileName: item.name, itemId: item.itemId, versionId: version.versionId, versionNumber: version.versionNumber, projectId: acc.projectId,
          piProject: project.id, sourceSha256: source.sha256, sourceBytes: source.bytes, converterVersion: CONVERTER_VERSION, indexVersion: INDEX_VERSION, convertedAt: iso(), durationMs: now() - started,
          provenance: entry.provenance ?? 'ACC_MODEL', retrievedFrom: acc.mock ? 'MOCK_ACC' : PROVENANCE.LIVE_ACC });
        dataCache.clear();
        if (intel.root.forProject(project.id).setting('rq.autoRerun') === 'on') {
          const store = intel.root.forProject(project.id);
          for (const rule of intel.requirements.activeRules(store)) intel.requirements.execute(intel.root.project(project.id), store, rule, { authoritative: true, req: null });
        }
        logger.info?.(`project-intelligence: [${project.id}] ${item.name} v${version.versionNumber} converted (${result.diagnostics.withGeometry}/${result.diagnostics.elements} elements with geometry) in ${now() - started} ms.`);
      } catch (error) {
        writeJson(join(dir, 'error.json'), { code: error.code ?? 'CONVERSION_FAILED', message: error.message, phase: job.phase, at: iso() });
        logger.warn?.(`project-intelligence: [${project.id}] ${item.name} failed while ${job.phase}: ${error.code ?? ''} ${error.message}`);
      } finally { jobs.delete(jk); }
    })();
    return modelState(project, item);
  }

  async function downloadToFile(client, projectId, versionId, path) {
    const stream = await pace(() => dm.openVersionStream(client, projectId, versionId, { timeoutMs: 30 * 60 * 1000 }));
    if (stream.contentLength && stream.contentLength > config.maxModelBytes) throw new ApsError('DOWNLOAD_FAILED', 413, `The file is larger than ${config.maxModelBytes} bytes.`);
    const hash = createHash('sha256');
    let bytes = 0;
    const counter = new Transform({ transform(chunk, _enc, done) { bytes += chunk.length; hash.update(chunk); done(bytes > config.maxModelBytes ? new Error('The file exceeds the size limit.') : null, chunk); } });
    await pipeline(Readable.fromWeb(stream.body), counter, createWriteStream(`${path}.part`));
    renameSync(`${path}.part`, path);
    return { bytes, sha256: hash.digest('hex') };
  }

  function readyModels(project) {
    return models(project).models.filter(m => m.conversion.state === 'ready')
      .map(m => ({ code: m.code, key: m.conversion.key, discipline: m.discipline, reference: m.reference, versionId: m.item?.latestVersion?.versionId ?? null, versionNumber: m.conversion.versionNumber }));
  }
  // ---- model data for Requirement Intelligence (Phase 2.5.1): elements, separately extracted metadata, jobs ----

  const dataCache = new Map(); // small LRU of parsed elements / metadata (the large VTT models are ~10⁴–10⁵ elements)
  const cached = (k, load) => { if (dataCache.has(k)) { const v = dataCache.get(k); dataCache.delete(k); dataCache.set(k, v); return v; } const v = load(); if (v) { dataCache.set(k, v); while (dataCache.size > 8) dataCache.delete(dataCache.keys().next().value); } return v; };
  const metaJobs = new Map();
  const loadElements = (project, key) => cached(`${project.id}|${key}|elements`, () => readJson(join(modelDir(project.id, key), 'elements.json'))?.elements ?? null);
  const loadMetadata = (project, key) => cached(`${project.id}|${key}|metadata`, () => { const m = readJson(join(modelDir(project.id, key), 'metadata.json')); return m?.metadataVersion === METADATA_VERSION ? m : null; });
  /** The header fields of a metadata file, parsed once per file version (the file can be hundreds of MB; it was re-read on every request). */
  const heads = new Map();
  function metadataHead(path) {
    let mtime = 0; try { mtime = statSync(path).mtimeMs; } catch { return null; }
    const hit = heads.get(path);
    if (hit?.mtime === mtime) return hit.head;
    const m = readJson(path);
    const head = m ? { metadataVersion: m.metadataVersion, elementCount: m.elementCount, durationMs: m.durationMs, units: m.units } : null;
    heads.set(path, { mtime, head });
    return head;
  }
  function metadataState(project) {
    return readyModels(project).map(m => {
      const job = metaJobs.get(`${project.id}|${m.key}`);
      if (job) return { code: m.code, key: m.key, state: 'running', progress: job.progress, startedAt: job.startedAt };
      const path = join(modelDir(project.id, m.key), 'metadata.json');
      const failed = readJson(join(modelDir(project.id, m.key), 'metadata-error.json'));
      if (existsSync(path)) { const head = metadataHead(path); if (head?.metadataVersion === METADATA_VERSION) return { code: m.code, key: m.key, state: 'ready', elementCount: head.elementCount, durationMs: head.durationMs, units: head.units }; return { code: m.code, key: m.key, state: 'outdated', note: `metadata v${head?.metadataVersion} is older than v${METADATA_VERSION}` }; }
      return failed ? { code: m.code, key: m.key, state: 'failed', error: failed.message } : { code: m.code, key: m.key, state: 'not_extracted' };
    });
  }
  function startMetadata(project, code) {
    const m = readyModels(project).find(x => x.code === code);
    if (!m) throw new ApsError('UNKNOWN_MODEL', 404, `No processed model "${code}" in this project.`);
    const k = `${project.id}|${m.key}`;
    if (metaJobs.has(k)) return;
    const dir = modelDir(project.id, m.key);
    if (!existsSync(join(dir, 'source.ifc'))) throw new ApsError('NO_SOURCE', 409, `The source IFC of ${code} is not cached; reprocess the model.`);
    rmSync(join(dir, 'metadata-error.json'), { force: true });
    const job = { progress: 0, startedAt: iso(), worker: new Worker(new URL('./metadataWorker.mjs', import.meta.url), { workerData: { sourcePath: join(dir, 'source.ifc'), outPath: join(dir, 'metadata.json') }, resourceLimits: { maxOldGenerationSizeMb: 8192 } }) };
    metaJobs.set(k, job);
    const done = () => { metaJobs.delete(k); dataCache.delete(`${k}|metadata`); };
    job.worker.on('message', msg => {
      if (msg.progress !== undefined) { job.progress = Math.round(msg.progress * 100); return; }
      if (msg.ok) logger.info?.(`project-intelligence: [${project.id}] metadata of ${code} extracted (${msg.elementCount} elements) in ${msg.durationMs} ms, worker RSS ${msg.rssMb} MB.`);
      else writeJson(join(dir, 'metadata-error.json'), { message: msg.message, at: iso() });
      done();
    });
    job.worker.on('error', error => { writeJson(join(dir, 'metadata-error.json'), { message: error.message, at: iso() }); done(); });
    job.worker.on('exit', () => { if (metaJobs.get(k) === job) done(); });
  }
  function cancelMetadata(project, code) {
    const m = readyModels(project).find(x => x.code === code);
    const job = m && metaJobs.get(`${project.id}|${m.key}`);
    if (!job) return false;
    void job.worker.terminate();
    metaJobs.delete(`${project.id}|${m.key}`);
    return true;
  }

  function federation(project) {
    const ready = readyModels(project);
    const indexes = ready.map(m => readJson(join(modelDir(project.id, m.key), 'index.json'))).filter(Boolean);
    const reference = ready.find(m => m.reference)?.code ?? indexes.slice().sort((a, b) => (b.storeys?.length ?? 0) - (a.storeys?.length ?? 0))[0]?.code;
    return { generatedAt: iso(), models: ready.map(m => m.code), reference: reference ?? null, ...analyseFederation(indexes, reference ? { reference } : {}) };
  }

  async function serveCache(req, res, pid, key, file) {
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(pid) || !KEY.test(key)) throw new ApsError('NOT_FOUND', 404, 'No such cached file.');
    const project = intel.root.project(pid);
    if (!project) throw new ApsError('PROJECT_NOT_FOUND', 404, 'No such project.');
    const isPart = /^part-[a-z]+\.glb$/.test(file);
    if (!(CACHE_FILES[file] || isPart)) throw new ApsError('NOT_FOUND', 404, 'No such cached file.');
    await requireAccAccess(req, project);
    const path = join(modelDir(pid, key), file);
    if (!cachedMeta(pid, key) || !existsSync(path)) throw new ApsError('NOT_FOUND', 404, 'That model has not been converted in this project.');
    const etag = `"${pid}-${key}-${file}"`;
    const headers = { 'content-type': CACHE_FILES[file] ?? 'model/gltf-binary', 'cache-control': 'private, max-age=31536000, immutable', etag, 'x-content-type-options': 'nosniff' };
    if (req.headers?.['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
    const gz = `${path}.gz`;
    const useGzip = file.endsWith('.glb') && /\bgzip\b/.test(String(req.headers?.['accept-encoding'] ?? '')) && existsSync(gz);
    res.writeHead(200, { ...headers, vary: 'accept-encoding', 'x-decoded-length': String(statSync(path).size),
      ...(useGzip ? { 'content-encoding': 'gzip', 'content-length': String(statSync(gz).size) } : { 'content-length': String(statSync(path).size) }) });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(useGzip ? gz : path).pipe(res);
  }

  // ---- shared intelligence (registers, readiness, knowledge …), project-scoped callbacks ----

  intel = createIntelligence({
    dataDir, now: iso, ...(canConfigure ? { canConfigure } : {}),
    getInventory: project => (project ? inventory(ensureState(project)) : null),
    getReadyModels: project => (project ? readyModels(ensureState(project)) : []),
    readModelIndex: (project, key) => readJson(join(modelDir(project.id, key), 'index.json')),
    requireAps: clientOrThrow,
    getAccProject: project => (project ? connectionOf(project) : templateConnection()),
    actor: () => (aps.authMode === 'app' ? 'APS app access (no named user)' : 'Signed-in Autodesk user'),
    fileCategories: project => Object.fromEntries((classified(project) ?? []).map(f => [f.itemId, { category: f.knowledge, explicit: f.overridden }])),
    modelStore: { list: project => readyModels(ensureState(project)),
      /** The newest version of each registered model in ACC (processed or not), for staleness. */
      latest: project => models(ensureState(project)).models.map(m => ({ code: m.code, versionId: m.item?.latestVersion?.versionId ?? null, versionNumber: m.item?.latestVersion?.versionNumber ?? null, converted: m.conversion?.state === 'ready' })), elements: loadElements, metadata: loadMetadata, metadataState, startMetadata, cancelMetadata },
    equipmentDocuments: project => (classified(project) ?? []).filter(f => f.category === 'equipment_schedule' && f.latestVersion?.versionId)
      .map(f => ({ itemId: f.itemId, name: f.name, versionId: f.latestVersion.versionId, versionNumber: f.latestVersion.versionNumber, category: f.category })),
    requirementDocuments: project => (classified(project) ?? []).filter(f => ['specification', 'governance', 'information_delivery'].includes(f.category) && f.latestVersion?.versionId)
      .map(f => ({ itemId: f.itemId, name: f.name, versionId: f.latestVersion.versionId, versionNumber: f.latestVersion.versionNumber, category: f.category, suggested: f.category === 'specification' || f.overridden })),
    readAccFile: async (req, itemId, versionId, project) => {
      const client = await requireAccAccess(req, project);
      itemOrThrow(project, itemId);
      const stream = await pace(() => dm.openVersionStream(client, project.acc.projectId, versionId));
      return Buffer.from(await new Response(stream.body).arrayBuffer());
    },
    env,
  });
  migrateLegacy();

  // ---- status and onboarding summary ----

  function status(req, project) {
    const c = connection(req);
    const snapshot = project ? inventory(project) : null;
    const acc = connectionOf(project);
    return {
      generatedAt: iso(), project: project ? { id: project.id, name: project.name } : null,
      acc: { state: c.state, authMode: c.authMode, error: c.error ?? null, mockEnabled: Boolean(mocked), loginUrl: '/api/aps/login?returnTo=' + encodeURIComponent('/?demo=project-intelligence') },
      mapping: acc, projectNameHint: config.projectNameHint,
      sync: project ? readJson(accFile(project.id, 'sync-status.json')) : null, syncing: Boolean(project && syncing.has(project.id)),
      inventory: snapshot ? { retrievedAt: snapshot.retrievedAt, summary: inventorySummary(snapshot.items), foldersWalked: snapshot.foldersWalked, truncated: snapshot.truncated } : null,
      capabilitiesCheckedAt: project ? readJson(accFile(project.id, 'capabilities.json'))?.checkedAt ?? null : null,
    };
  }

  function onboardingSummary(req, project) {
    const files = classified(project) ?? [];
    const m = models(project);
    const store = intel.root.forProject(project.id);
    const records = store.records();
    const count = kind => records.filter(r => r.kind === kind).length;
    const kdocs = store.knowledge.documents().filter(d => d.current && d.source !== 'user');
    const kst = intel.knowledgeState(store);
    const usableRel = type => kst.relations.filter(r => r.type === type && ['documented', 'imported', 'confirmed'].includes(r.status)).length;
    const pendingValidation = kst.relations.filter(r => ['ai_suggested', 'inferred', 'conflict', 'pending_change'].includes(r.status)).length;
    const byCat = files.reduce((a, f) => ({ ...a, [f.category]: (a[f.category] ?? 0) + 1 }), {});
    const ready = m.models.filter(x => x.conversion.state === 'ready').length;
    const hasSchedule = count('activity') > 0, hasPrereq = count('prerequisite') > 0;
    const responsibilities = usableRel('responsible_for') + usableRel('accountable_for'), people = [...kst.nodes.values()].filter(n => n.type === 'person').length;
    const has = { models: ready > 0, specifications: (byCat.specification ?? 0) > 0, schedule: hasSchedule, prerequisites: hasPrereq, governance: responsibilities > 0 };
    const cap = (id, label, state, detail) => ({ id, label, state, detail });
    return {
      project: { id: project.id, name: project.name },
      acc: { connected: Boolean(connectionOf(project)), mock: Boolean(connectionOf(project)?.mock), projectName: connectionOf(project)?.projectName ?? null, folders: connectionOf(project)?.folders ?? [],
        lastSync: readJson(accFile(project.id, 'sync-status.json'))?.lastSuccessfulAt ?? null },
      files: { discovered: files.length, byCategory: Object.entries(byCat).map(([k, n]) => ({ category: k, label: FILE_CATEGORIES[k] ?? k, count: n })), unsupported: files.filter(f => f.limitation).map(f => ({ name: f.name, limitation: f.limitation })) },
      models: { candidates: m.candidates.length, configured: m.models.length, processed: ready, failed: m.models.filter(x => x.conversion.state === 'failed').length },
      documents: { processed: kdocs.length, governance: kdocs.filter(d => /governance/i.test(d.classification ?? '')).length },
      registers: { activities: count('activity'), deliverables: count('deliverable'), prerequisites: count('prerequisite'), other: records.length - count('activity') - count('deliverable') - count('prerequisite') },
      knowledge: { people: [...kst.nodes.values()].filter(n => n.type === 'person').length, responsibilities: usableRel('responsible_for') + usableRel('accountable_for'), dependencies: usableRel('depends_on') + usableRel('provides'), pendingValidation },
      capabilities: [
        cap('viewer', 'Model viewing, element properties, model inventory', has.models ? 'available' : 'needs', has.models ? `${ready} model(s) processed` : 'Configure and process at least one IFC model.'),
        cap('alignment', 'Model alignment assessment', ready >= 2 ? 'available' : 'needs', ready >= 2 ? 'Federation checks run on the processed models; misalignment is reported, never corrected automatically.' : 'Needs two or more processed models.'),
        cap('documents', 'Document discovery, parsing and source evidence', files.length ? 'available' : 'needs', `${files.length} file(s) discovered; specifications and governance documents are parsed in Project Knowledge.`),
        cap('lookahead', 'Construction look-ahead', has.schedule ? 'available' : 'needs', has.schedule ? `${count('activity')} activities` : 'Import a construction schedule (CSV / Excel with a column mapping).'),
        cap('readiness', 'Readiness assessment, blockers and risks, recommended actions', has.schedule && has.prerequisites ? 'available' : 'needs', has.schedule && has.prerequisites ? `${count('prerequisite')} prerequisite link(s)` : 'Needs a schedule AND prerequisite links (which records each activity needs). Readiness is not generated without them.'),
        cap('responsibility', 'Responsibility, contact and escalation resolution, information requests', has.governance ? 'available' : 'needs', has.governance ? `${responsibilities} responsibility relationship(s) from the project's governance documents (validated relationships only).`
          : people ? `${people} contact(s) found, but no document assigns responsibilities in a supported structure (contact directory + RACI or interface matrix). Responsibilities are not invented.` : 'Needs governance documents with a recognised structure (contact directory, RACI, interface, escalation, org chart).'),
        cap('requirements', 'Automated requirement extraction and model validation', has.specifications && has.models ? 'available' : 'needs',
          has.specifications && has.models ? 'Requirement Intelligence: requirements are extracted from the project\'s specifications, rules are reviewed and approved by an authorised user, and approved rules run on the processed models. Model-level checks (schema, storeys, georeferencing), calculations and inspections stay manual or specialised.'
            : 'Needs at least one specification document and one processed IFC model. (The VTT checks are a demonstration adapter and never run here.)'),
        cap('equipment', 'Equipment schedule extraction', 'not_supported', 'Schedules are discovered and listed; structured extraction is not supported yet (Priority 1).'),
        cap('clashes', 'Configurable clash tests in the application', 'not_supported', 'The clash engine accepts tests as data, but tests cannot be configured or run in the application yet (Priority 1).'),
        cap('rasci', 'RASCI matrices and information-exchange tables', 'not_supported', 'Not recognised by the governance reader; they are listed with that limitation (Priority 2).'),
      ],
    };
  }

  // ---- HTTP ----

  const baseHeaders = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
  const sendJson = (res, code, payload) => { res.writeHead(code, { ...baseHeaders, 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(payload)); };
  function sendError(res, error) {
    if (!(error instanceof ApsError)) { logger.error?.(`project-intelligence: unexpected failure: ${error?.stack ?? error}`); error = new ApsError('INTERNAL', 500, 'Unexpected server error.'); }
    if (res.headersSent) { res.destroy(); return; }
    sendJson(res, error.status, { error: { code: error.code, message: error.message, ...(error.hint ? { hint: error.hint } : {}) } });
  }
  async function readBody(req, limit = 65_536) {
    let size = 0; const chunks = [];
    for await (const chunk of req) { size += chunk.length; if (size > limit) throw new ApsError('BODY_TOO_LARGE', 413, 'Request body too large.'); chunks.push(chunk); }
    try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { throw new ApsError('INVALID_JSON', 400, 'The request body is not JSON.'); }
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== PI_API_BASE && !url.pathname.startsWith(`${PI_API_BASE}/`)) return false;
    const path = url.pathname.slice(PI_API_BASE.length) || '/';
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    try {
      if (method !== 'GET' && !/^application\/json\b/i.test(String(req.headers?.['content-type'] ?? ''))) throw new ApsError('CONTENT_TYPE_REQUIRED', 415, 'Send changes as application/json.');
      let match;
      if (method === 'GET' && (match = /^\/models\/cache\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(path))) { await serveCache(req, res, match[1], match[2], match[3]); return true; }
      if (path.startsWith('/intel/') && await intel.handle(req, res, path, url, method)) return true;
      // Everything below works on ONE project: the one the request names (unknown ids are refused).
      const named = intel.projectOf(req, url);
      if (method === 'GET' && (path === '/' || path === '/status')) return sendJson(res, 200, status(req, named && ensureState(named))), true;
      const project = ensureState(intel.requireProject(named));
      // ACC discovery and onboarding are Administration screens: configuration rights (the server decides, not the role).
      if (method === 'GET' && path === '/acc/projects') return intel.requireConfigure(req), sendJson(res, 200, await discoverProjects(req, project)), true;
      if (method === 'GET' && path === '/acc/folders') return intel.requireConfigure(req), sendJson(res, 200, await listFolders(req, url.searchParams.get('hubId'), url.searchParams.get('projectId'), url.searchParams.get('folder'))), true;
      if (method === 'PUT' && (path === '/acc/connection' || path === '/acc/mapping')) { intel.requireConfigure(req); return sendJson(res, 200, { mapping: await saveConnection(req, project, await readBody(req)) }), true; }
      if (method === 'DELETE' && (path === '/acc/connection' || path === '/acc/mapping')) { intel.requireConfigure(req); disconnect(project); return sendJson(res, 200, { mapping: null }), true; }
      // MOCK ACC only (test integration): publish one of the allow-listed fixture files as a new version of a mock file.
      if (method === 'POST' && path === '/acc/mock/versions') {
        intel.requireConfigure(req);
        const conn = connectionOf(project);
        if (!mockInstance || !conn?.mock) throw new ApsError('NOT_MOCK', 404, 'Only a project connected to the MOCK ACC test integration can publish test versions.');
        const body = await readBody(req);
        const source = mockVersionSources()[conn.projectId]?.[String(body.name ?? '')]?.[String(body.label ?? '')];
        if (!source) throw new ApsError('UNKNOWN_TEST_VERSION', 400, `No test version "${body.label}" of "${body.name}" for this mock project.`);
        const tip = mockInstance.addVersion(conn.projectId, String(body.name), source);
        const kept = (() => { try { return JSON.parse(readFileSync(mockVersionsFile, 'utf8')); } catch { return []; } })();
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(mockVersionsFile, JSON.stringify([...kept, { projectId: conn.projectId, name: String(body.name), label: String(body.label), at: new Date().toISOString() }], null, 2));
        logger.info?.(`project-intelligence: ${MOCK_LABEL}: published ${body.name} ${body.label} as version ${tip.versionNumber} in ${conn.projectId}`);
        return sendJson(res, 200, { mock: true, name: body.name, label: body.label, versionId: tip.id, versionNumber: tip.versionNumber }), true;
      }
      if (method === 'POST' && path === '/acc/sync') { const { status: s, snapshot } = await sync(req, project); return sendJson(res, 200, { status: s, summary: snapshot.summary, retrievedAt: snapshot.retrievedAt }), true; }
      if (method === 'GET' && path === '/acc/inventory') { await requireAccAccess(req, project); return sendJson(res, 200, inventory(project) ?? { items: null }), true; }
      if (method === 'GET' && path === '/acc/files') { await requireAccAccess(req, project); return sendJson(res, 200, { files: classified(project), categories: FILE_CATEGORIES }), true; }
      if (method === 'PUT' && path === '/acc/files') {
        intel.requireConfigure(req);
        const body = await readBody(req);
        const o = { ...overrides(project) };
        for (const [itemId, cat] of Object.entries(body.overrides ?? {})) { if (cat === null) delete o[itemId]; else if (FILE_CATEGORIES[cat]) o[itemId] = cat; else throw new ApsError('INVALID_CATEGORY', 400, `Unknown category "${cat}".`); }
        saveSetting(project, 'acc.fileClassification', o);
        return sendJson(res, 200, { files: classified(project) }), true;
      }
      if (method === 'GET' && (match = /^\/acc\/items\/([^/]+)\/versions$/.exec(path))) return sendJson(res, 200, await versions(req, project, decodeURIComponent(match[1]))), true;
      if (method === 'GET' && (match = /^\/acc\/items\/([^/]+)\/versions\/([^/]+)\/content$/.exec(path))) { await content(req, res, project, decodeURIComponent(match[1]), decodeURIComponent(match[2]), url.searchParams.get('download') === '1'); return true; }
      if (method === 'GET' && path === '/acc/capabilities') return intel.requireConfigure(req), sendJson(res, 200, { capabilities: await capabilities(req, project, url.searchParams.get('refresh') === '1') }), true;
      if (method === 'GET' && path === '/models') { if (connectionOf(project)) await requireAccAccess(req, project); return sendJson(res, 200, models(project)), true; }
      if (method === 'PUT' && path === '/models') { intel.requireConfigure(req); await requireAccAccess(req, project); return sendJson(res, 200, saveRegistry(project, await readBody(req))), true; }
      if (method === 'POST' && (match = /^\/models\/([A-Za-z][A-Za-z0-9_-]{0,15})\/prepare$/.exec(path))) return sendJson(res, 202, await prepare(req, project, match[1], { force: url.searchParams.get('force') === '1' })), true;
      if (method === 'GET' && path === '/federation') { await requireAccAccess(req, project); return sendJson(res, 200, federation(project)), true; }
      if (method === 'GET' && path === '/onboarding/summary') return intel.requireConfigure(req), sendJson(res, 200, onboardingSummary(req, project)), true;
      throw new ApsError('NOT_FOUND', 404, `Unknown Project Intelligence route ${req.method} ${path}.`);
    } catch (error) {
      sendError(res, error);
      return true;
    }
  }

  return {
    handle,
    middleware: (req, res, next) => { handle(req, res).then(handled => { if (!handled) next(); }, next); },
    /** Communication drafts (PIC-…) for the Gmail integration shared with Seagirt. */
    gmailAccess: intel.reportGmailAccess,
    /** For tools and tests. */
    internals: { sync, prepare, models, federation, status, inventory, classified, jobs, metaJobs, intel, modelDir, projectDir, connectionOf },
  };
}
