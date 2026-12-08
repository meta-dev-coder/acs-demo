/**
 * `node --max-old-space-size=12000 tools/pi-vtt-extract.mjs [--fetch http://localhost:5199]`
 *
 * Phase 2.2: audits the actual VTT dataset in ACC and writes the engineering information inventory.
 *
 *   reads   .data/project-intelligence/inventory.json            the last ACC inventory (file ids, versions)
 *           .data/project-intelligence/models/<key>/            the converted IFC models (original source.ifc untouched)
 *           .data/project-intelligence/sources/<file>            supporting documents downloaded from ACC
 *   writes  .data/project-intelligence/vtt/engineering.json      the full inventory (all components, all findings)
 *
 * With --fetch, documents not yet cached are downloaded through the running app's ACC content route (read-only).
 * Nothing is written to ACC and no VTT source file is modified.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pdfPages, parseDeviceSchedule, specRequirements } from '../projects/project-intelligence/server/vtt/documents.mjs';
import { componentInventory, componentSummary, loadModel, matchSchedule, storeyCorrespondence, storeyResolver } from '../projects/project-intelligence/server/vtt/model.mjs';
import { dataQualityObservations, runModelChecks } from '../projects/project-intelligence/server/vtt/checks.mjs';
import { detectClashes, selectFindings } from '../projects/project-intelligence/server/vtt/clashes.mjs';

const DATA = fileURLToPath(new URL('../.data/project-intelligence/', import.meta.url));
const SOURCES = join(DATA, 'sources');
const OUT = join(DATA, 'vtt');
const fetchBase = process.argv.includes('--fetch') ? process.argv[process.argv.indexOf('--fetch') + 1] : null;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
mkdirSync(OUT, { recursive: true }); mkdirSync(SOURCES, { recursive: true });

const inventory = JSON.parse(readFileSync(join(DATA, 'inventory.json'), 'utf8'));
const items = inventory.items.filter(i => i.kind !== 'Placeholder note');
const sha = buf => createHash('sha256').update(buf).digest('hex');

// ---------------------------------------------------------------- models
const models = {};
for (const key of readdirSync(join(DATA, 'models'))) {
  const dir = join(DATA, 'models', key);
  if (!existsSync(join(dir, 'elements.json'))) continue;
  const m = loadModel(dir);
  if (m.versionId !== items.find(i => i.itemId === m.itemId)?.latestVersion?.versionId) log(`note: ${m.fileName} cache is not the latest ACC version`);
  models[m.code] = m; m.key = key;
  log(`model ${m.code} V${m.versionNumber}: ${m.elements.length} elements`);
}
const correspondence = storeyCorrespondence(models);
const storeyOf = storeyResolver(models, correspondence);

// ---------------------------------------------------------------- documents
const DOC_ROLES = {
  'Office_concrete_HVAC_Device Schedule_20240611.pdf': { role: 'device-schedule', kind: 'devices' },
  'Office_concrete_Ventilation_Network components_20240611.pdf': { role: 'component-list', kind: 'components' },
  'Office_concrete_Domestic Water_Network components_20240611.pdf': { role: 'component-list', kind: 'components' },
  'BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf': { role: 'bim-specification', code: 'ARK' },
  'BIM_Specification_STRUC_NordicLCA_Office_Concrete_BuildingPermit.pdf': { role: 'bim-specification', code: 'STRUC' },
  'ELE_NordicLCA_Office_Concrete_BuildingPermit_BIM_Specification.pdf': { role: 'bim-specification', code: 'ELE' },
  'HVAC_NordicLCA_Office_Concrete_BuildingPermit_BIM_Specification.pdf': { role: 'bim-specification', code: 'HVAC' },
  '0_MEP_standardization_2024.pdf': { role: 'mep-standard' },
  'Office_concrete_HVAC_Materials by systems_20240611.pdf': { role: 'materials-by-system' },
};
const sources = [], documents = {}, requirements = [], schedules = [];
for (const item of items) {
  const v = item.latestVersion ?? {};
  const row = { fileName: item.name, accItemId: item.itemId, accVersionId: v.versionId, accVersion: v.versionNumber, accCreated: v.createTime ?? null, sizeBytes: v.storageSize ?? null,
    discipline: item.discipline ?? null, documentType: item.kind, folder: (item.folderPath ?? []).slice(2).join(' / '), cdeState: item.cdeState ?? null,
    information: null, levels: null, extraction: null, limitations: [], sha256: null };
  const model = Object.values(models).find(m => m.itemId === item.itemId);
  if (model) {
    const c = correspondence.models[model.code];
    row.extraction = model.versionId === v.versionId ? 'parsed (IFC)' : 'parsed (IFC, older version)';
    row.sha256 = model.sourceSha256;
    row.information = `${model.index.schema}; ${model.elements.length} elements; ${Object.keys(model.index.classCounts ?? {}).length} IFC classes; storeys ${model.index.storeys.map(s => s.name).join(', ')}`;
    row.levels = c.storeys.filter(s => s.canonical).map(s => s.canonical).join(', ') || 'none (derived from element elevations)';
    if (c.derivedFromElevation) row.limitations.push('The IFC has no usable storey structure (one storey "Unknown" at 0.00); storeys are derived from element elevations.');
    const openings = model.elements.filter(e => e.ifcClass === 'IfcOpeningElement');
    if (openings.length && !openings.some(e => e.bbox)) row.limitations.push(`${openings.length} opening elements have no extracted geometry; provided openings cannot be verified.`);
    sources.push(row); continue;
  }
  if (item.name.endsWith('.rvt')) {
    row.extraction = 'not parsed (native Revit)'; row.information = 'Native Revit model; its IFC export is the model read.'; row.limitations.push('Native Revit file; not downloaded or parsed.');
    sources.push(row); continue;
  }
  const path = join(SOURCES, item.name);
  if (!existsSync(path) && fetchBase && v.versionId) {
    const url = `${fetchBase}/api/project-intelligence/acc/items/${encodeURIComponent(item.itemId)}/versions/${encodeURIComponent(v.versionId)}/content?download=1`;
    const r = await fetch(url);
    if (r.ok) writeFileSync(path, Buffer.from(await r.arrayBuffer()));
  }
  if (!existsSync(path)) { row.extraction = 'not cached (run with --fetch)'; sources.push(row); continue; }
  const buf = readFileSync(path);
  row.sha256 = sha(buf);
  if (v.storageSize && buf.length !== v.storageSize) row.limitations.push(`Cached size ${buf.length} differs from ACC ${v.storageSize}.`);
  const role = DOC_ROLES[item.name] ?? {};
  try {
    if (item.name.endsWith('.pdf')) {
      const pages = await pdfPages(buf);
      documents[item.name] = { fileName: item.name, accItemId: item.itemId, accVersion: v.versionNumber, pages };
      row.extraction = `parsed (PDF text, ${pages.length} pages)`;
      const header = pages[0]?.lines.slice(0, 12).join(' ');
      if (role.role === 'bim-specification') {
        const reqs = specRequirements(pages, { fileName: item.name, accItemId: item.itemId, accVersion: v.versionNumber, discipline: item.discipline, code: role.code });
        requirements.push(...reqs);
        row.information = `BIM specification: ${reqs.length} requirements (${reqs.filter(r => r.checkable === 'automatic').length} automatically checkable)`;
        row.levels = reqs.find(r => r.levels)?.levels.map(l => l.name).join(', ') ?? null;
      } else if (role.kind) {
        const parsed = parseDeviceSchedule(pages, { fileName: item.name, kind: role.kind });
        schedules.push({ fileName: item.name, accItemId: item.itemId, accVersion: v.versionNumber, role: role.role, header: parsed.document.header, devices: parsed.devices });
        const blank = parsed.devices.flatMap(d => d.parameters).filter(p => p.kind === 'electrical_input_power');
        row.information = `${role.role === 'device-schedule' ? 'Device schedule' : 'Component list'}: ${parsed.devices.length} entries${blank.length ? `; electrical input power stated for ${blank.filter(p => p.value).length} of ${blank.length}` : ''}`;
        if (blank.length && !blank.some(p => p.value)) row.limitations.push('No electrical input power (Liitäntäteho) or voltage is filled in for any device.');
        row.limitations.push('Printed from an .xlsx that is not in ACC; parsed from PDF text.');
      } else if (role.role === 'mep-standard') {
        row.information = 'MEP standardisation guide: Finnish component / system naming, FI_ property sets and properties (translation tables).';
      } else if (role.role === 'materials-by-system') {
        row.information = `HVAC materials and example products by system (${pages.length} pages of requirements text).`;
        row.limitations.push('Requirements prose; not parsed into structured records in this phase.');
      } else row.information = header;
    } else if (item.name.endsWith('.xlsx')) {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
      const sheets = wb.worksheets.map(ws => ({ name: ws.name, rows: ws.actualRowCount, columns: ws.actualColumnCount, header: (ws.getRow(1).values ?? []).slice(1, 12).map(String) }));
      documents[item.name] = { fileName: item.name, accItemId: item.itemId, accVersion: v.versionNumber, sheets };
      row.extraction = `parsed (xlsx, ${sheets.length} sheets)`;
      row.information = sheets.map(s => `${s.name}: ${s.rows} rows`).join('; ');
    } else if (item.name.endsWith('.zip')) {
      row.extraction = 'listed (archive)'; row.information = 'Tekla Structures native model files (.db1, profiles, materials).';
      row.limitations.push('Native Tekla database; not readable without Tekla Structures.');
    } else if (item.name.endsWith('.rvt')) {
      row.extraction = 'not parsed (native Revit)'; row.information = 'Native Revit model'; row.limitations.push('Native Revit file; the IFC export is used instead.');
    } else row.extraction = 'not parsed';
  } catch (error) { row.extraction = `failed: ${error.message}`; }
  sources.push(row);
}
log(`sources: ${sources.length}; requirements: ${requirements.length}; schedules: ${schedules.length}`);

// ---------------------------------------------------------------- engineering inventory
const components = componentInventory(models, storeyOf);
const hvacSchedule = schedules.find(s => s.role === 'device-schedule');
const scheduleMatches = hvacSchedule ? matchSchedule(hvacSchedule.devices, components) : [];
log(`components: ${components.length}; schedule matches: ${JSON.stringify(scheduleMatches.reduce((a, m) => ({ ...a, [m.status]: (a[m.status] ?? 0) + 1 }), {}))}`);
const checks = [...runModelChecks(models, requirements), ...dataQualityObservations(models, storeyOf)];
for (const c of checks) log(`check ${c.checkId} ${c.model}: ${c.result} · applicable ${c.applicable} · failing ${c.failing} · ${String(c.actual).slice(0, 140)}`);
const openings = Object.values(models).flatMap(m => m.elements.filter(e => e.ifcClass === 'IfcOpeningElement'));
const clashModels = Object.fromEntries(Object.entries(models).map(([code, m]) => [code, { elements: m.elements, versionId: m.versionId, versionNumber: m.versionNumber,
  glbs: code === 'HVAC' && existsSync(join(m.dir, 'part-main.glb')) ? [join(m.dir, 'part-main.glb'), join(m.dir, 'part-piping.glb')] : [join(m.dir, 'model.glb')] }]));
const clash = detectClashes({ models: clashModels, storeyOf, openings, log });
const selected = selectFindings(clash.results, { focusStorey: 'Level_02' });

writeFileSync(join(OUT, 'engineering.json'), JSON.stringify({
  generatedAt: new Date().toISOString(), accProject: { id: inventory.projectId, name: inventory.projectName, inventoryAt: inventory.retrievedAt },
  models: Object.fromEntries(Object.entries(models).map(([code, m]) => [code, { code, fileName: m.fileName, itemId: m.itemId, versionId: m.versionId, versionNumber: m.versionNumber, sha256: m.sourceSha256,
    schema: m.index.schema, elements: m.elements.length, key: m.key }])),
  sources, correspondence, components, componentSummary: componentSummary(components), schedules, scheduleMatches, requirements, checks,
  clashes: { rules: clash.summary, results: clash.results, selected },
  documents: Object.fromEntries(Object.entries(documents).map(([k, d]) => [k, d])),
}));
log(`wrote ${join(OUT, 'engineering.json')}`);
