/**
 * The ACC project's file inventory: a recursive, read-only walk of "Project Files", each item classified
 * (CDE state, discipline, kind) and stamped with where and when it was read.
 *
 * Version history is not read during the walk. The folder listing already carries each item's tip version, and a
 * per-item version call for every file is what exhausts the ACC request quota; history is read on demand.
 *
 * "Latest ACC version" is never "authorised revision". ACC version numbers (V1, V2…) are upload counts; whether a
 * version is authorised for an intended use is a review/approval record, which this walk does not see. Every item
 * therefore carries `authorisedRevision: UNKNOWN` until an accessible approval record says otherwise.
 */
import { DISCIPLINES } from './config.mjs';
import { PROVENANCE } from '../src/model/provenance.js';

const lower = value => String(value ?? '').toLowerCase();
export const extensionOf = name => (/\.([a-z0-9]+)$/i.exec(String(name ?? ''))?.[1] ?? '').toLowerCase();

/** ISO 19650-style CDE state from the folder path ("01 - Work in Progress" → WIP). */
export function cdeStateOf(folderNames) {
  for (const name of folderNames.map(lower)) {
    if (/work in progress|\bwip\b/.test(name)) return 'WIP';
    if (/\bshared\b/.test(name)) return 'SHARED';
    if (/\bpublished\b/.test(name)) return 'PUBLISHED';
    if (/\barchive/.test(name)) return 'ARCHIVE';
    if (/project standards|\bstandards\b/.test(name)) return 'STANDARDS';
  }
  return null;
}

const FILE_PREFIX = [
  [/^(ark|arch|a)[_-]/i, 'Architecture'],
  [/^(struc|str|rak|rak?enne|s)[_-]/i, 'Structural'],
  [/^(ele|elec|sah|säh)[_-]/i, 'Electrical'],
  [/^(hvac|ilm|lvi)[_-]/i, 'HVAC'],
  [/^(mech|mec|m)[_-]/i, 'Mechanical'],
  [/^(mep|bs|services)[_-]/i, 'MEP / Building Services'],
  [/^(plu|plumb|vv)[_-]/i, 'Plumbing'],
  [/^(fp|fire|spr)[_-]/i, 'Fire Protection'],
];

/** Discipline from the folder path first (the CDE structure is authoritative), then the file-name prefix. */
const FOLDER_SYNONYMS = [[/^(architecture|architectural|arch)$/, 'Architecture'], [/^(structural|structure|structures)$/, 'Structural'], [/^(mechanical|hvac)$/, null],
  [/^(building services|mep|services)$/, 'MEP / Building Services'], [/^(electrical|electric)$/, 'Electrical'], [/^(plumbing|public health)$/, 'Plumbing'], [/^(fire protection|sprinkler|fire)$/, 'Fire Protection']];
export function disciplineOf(name, folderNames) {
  for (const folder of [...folderNames].reverse()) {
    const hit = DISCIPLINES.find(discipline => lower(folder) === lower(discipline));
    if (hit) return { discipline: hit, basis: 'folder' };
    const syn = FOLDER_SYNONYMS.find(([re]) => re.test(lower(folder).trim()));
    if (syn) return { discipline: syn[1] ?? (lower(folder).trim() === 'hvac' ? 'HVAC' : 'Mechanical'), basis: 'folder' };
  }
  for (const [pattern, discipline] of FILE_PREFIX) if (pattern.test(String(name ?? ''))) return { discipline, basis: 'file name prefix' };
  return { discipline: null, basis: null };
}

const NATIVE = new Set(['rvt', 'rfa', 'pln', 'pla', 'dwg', 'dgn', 'nwd', 'nwc', 'nwf', 'skp', 'tekla', 'db1', 'mcd']);
const DOCUMENT = new Set(['pdf', 'doc', 'docx', 'txt', 'md', 'rtf']);
const SHEET = new Set(['xlsx', 'xls', 'csv', 'ods']);
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'tif', 'tiff']);

/** What the file is, from its extension and name. Only words in the name are used; content is not inspected. */
export function kindOf(name) {
  const ext = extensionOf(name);
  const n = lower(name);
  if (ext === 'ifc' || ext === 'ifczip' || ext === 'ifcxml') return 'IFC model';
  if (ext === 'bcf' || ext === 'bcfzip') return 'Coordination issues (BCF)';
  if (NATIVE.has(ext)) return 'Native model';
  if (SHEET.has(ext) || DOCUMENT.has(ext)) {
    if (/schedule|device list|equipment list|luettelo/.test(n)) return 'Schedule';
    if (/specification|requirement|bim spec|ohje|vaatimus|\bbep\b|execution plan/.test(n)) return 'Specification';
    if (/material|lca|quantit|bill of/.test(n)) return 'Material information';
    if (/readme/.test(n)) return 'Placeholder note';
    return SHEET.has(ext) ? 'Spreadsheet' : 'Document';
  }
  if (IMAGE.has(ext)) return 'Image';
  if (ext === 'zip') return 'Archive';
  return 'Other';
}

/** One inventory record from a Data Management folder item and the folder path it was found in. */
export function inventoryRecord(item, folderPath, retrievedAt) {
  const folderNames = folderPath.map(folder => folder.name);
  const { discipline, basis } = disciplineOf(item.name, folderNames);
  const tip = item.tip ?? null;
  return {
    itemId: item.id,
    name: item.name,
    extension: extensionOf(item.name),
    kind: kindOf(item.name),
    folderId: folderPath.at(-1)?.id ?? null,
    folderPath: folderNames,
    cdeState: cdeStateOf(folderNames),
    discipline, disciplineBasis: basis,
    latestVersion: tip ? {
      versionId: tip.id, versionNumber: tip.versionNumber ?? null, createTime: tip.createTime ?? null,
      lastModifiedTime: tip.lastModifiedTime ?? null, createUserName: tip.createUserName ?? null,
      storageSize: tip.storageSize ?? null, fileType: tip.fileType ?? null,
    } : null,
    authorisedRevision: { status: 'UNKNOWN', provenance: PROVENANCE.UNKNOWN,
      note: 'No ACC review or approval record is read for this file. The latest version is not treated as authorised.' },
    webViewUrl: item.webViewUrl ?? null,
    provenance: PROVENANCE.LIVE_ACC,
    retrievedAt,
  };
}

/**
 * Walks "Project Files" breadth-first. `list(folderId)` returns `{folders, items}` (Data Management folder contents).
 * Returns the folder tree, every item as an inventory record, and whether the folder budget cut the walk short.
 */
export async function crawlProjectFiles({ list, rootFolder, maxFolders = 400, now = Date.now }) {
  const retrievedAt = new Date(now()).toISOString();
  const tree = { id: rootFolder.id, name: rootFolder.name, folders: [], itemCount: 0 };
  const queue = [{ folder: rootFolder, node: tree, path: [{ id: rootFolder.id, name: rootFolder.name }] }];
  const items = [];
  let walked = 0;
  while (queue.length && walked < maxFolders) {
    const { node, path } = queue.shift();
    walked += 1;
    const contents = await list(node.id);
    for (const item of contents.items) items.push(inventoryRecord(item, path, retrievedAt));
    node.itemCount = contents.items.length;
    for (const child of contents.folders) {
      const childNode = { id: child.id, name: child.name, folders: [], itemCount: 0 };
      node.folders.push(childNode);
      queue.push({ folder: child, node: childNode, path: [...path, { id: child.id, name: child.name }] });
    }
  }
  return { tree, items, foldersWalked: walked, truncated: queue.length > 0, retrievedAt };
}

/** Counts for the overview, computed from the records (never stored separately). */
export function inventorySummary(items) {
  const count = (key, list = items) => list.reduce((acc, item) => { const k = item[key] ?? 'Unclassified'; acc[k] = (acc[k] ?? 0) + 1; return acc; }, {});
  const engineering = items.filter(item => item.kind !== 'Placeholder note');
  return {
    files: items.length,
    /** Files that count as engineering information: everything except the placeholder README notes. */
    engineeringFiles: engineering.length,
    engineeringByKind: count('kind', engineering),
    byKind: count('kind'),
    byDiscipline: count('discipline'),
    byCdeState: count('cdeState'),
    placeholders: items.filter(item => item.kind === 'Placeholder note').length,
  };
}

