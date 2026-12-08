/**
 * Project onboarding (Phase 2.4): generic, dataset-independent suggestions a person confirms or overrides.
 *
 *   suggestCategory(item)        what a discovered file is (BIM model, specification, governance, schedule …)
 *   unsupportedNote(item)        why a file cannot be processed, when it cannot
 *   suggestModel(item, taken)    display name, discipline and model code for an IFC file
 *   toKnowledgeCategory(cat)     how Project Knowledge treats a file of that category
 *
 * Suggestions use only the file name, folder path and extension (and, for models, the IFC header once converted);
 * nothing here knows any particular project, dataset or naming convention.
 */
import { DISCIPLINES } from './config.mjs';
import { extensionOf } from './inventory.mjs';

export const FILE_CATEGORIES = Object.freeze({
  bim_model: 'BIM model',
  specification: 'Project specification',
  governance: 'Governance document',
  information_delivery: 'Information delivery plan',
  construction_schedule: 'Construction schedule',
  equipment_schedule: 'Equipment schedule',
  coordination_record: 'Coordination record',
  engineering_document: 'Engineering document',
  reference: 'Other reference document',
  unsupported: 'Not processable',
});

const lower = v => String(v ?? '').toLowerCase();
const NATIVE = new Set(['rvt', 'rfa', 'pln', 'pla', 'dwg', 'dgn', 'nwd', 'nwc', 'nwf', 'skp', 'db1', 'mcd', 'tekla', 'xer', 'mpp', 'pp']);
const READABLE = new Set(['pdf', 'docx', 'xlsx', 'csv', 'txt', 'md']);

/** Processing limitation of a file, or null when it can be processed. */
export function unsupportedNote(item) {
  const ext = extensionOf(item.name);
  if (['ifc'].includes(ext)) return null;
  if (['ifczip', 'ifcxml'].includes(ext)) return `.${ext} is not converted: export the model as plain .ifc.`;
  if (['xer'].includes(ext)) return 'Primavera XER is not read natively: export the schedule as CSV or Excel and import it with a column mapping.';
  if (['mpp'].includes(ext)) return 'MS Project files are not read natively: export as CSV or Excel and import with a column mapping.';
  if (NATIVE.has(ext)) return `Native authoring file (.${ext}): not read. Export an IFC for models, or PDF / Excel for documents.`;
  if (['bcf', 'bcfzip'].includes(ext)) return 'BCF coordination issues are listed but not imported yet.';
  if (['doc', 'xls', 'rtf', 'ods'].includes(ext)) return `Legacy .${ext} is not read: save as .docx / .xlsx.`;
  if (['png', 'jpg', 'jpeg', 'tif', 'tiff', 'gif', 'svg'].includes(ext)) return 'Images are listed only (no text recognition).';
  if (!READABLE.has(ext)) return `.${ext || 'unknown'} files are listed only.`;
  return null;
}

/** A suggested category for a discovered file (a person can override it). */
export function suggestCategory(item) {
  const ext = extensionOf(item.name);
  const n = lower(item.name), path = lower((item.folderPath ?? []).join(' / '));
  const both = `${path} / ${n}`;
  if (ext === 'ifc') return { category: 'bim_model', basis: 'IFC file' };
  if (['bcf', 'bcfzip'].includes(ext)) return { category: 'coordination_record', basis: 'BCF file' };
  if (unsupportedNote(item) && !['xer', 'mpp'].includes(ext)) return { category: 'unsupported', basis: unsupportedNote(item) };
  if (/readme|placeholder/.test(n)) return { category: 'reference', basis: 'note file' };
  const rules = [
    [/\b(midp|tidp|information delivery|delivery plan|deliverables? (register|schedule|list))\b/, 'information_delivery', 'name mentions a delivery plan'],
    [/\b(programme|program|p6|gantt|look-?ahead|construction schedule|master schedule|activity)\b|\bxer\b/, 'construction_schedule', 'name mentions a programme'],
    [/\b(equipment|device|panel|plant|valve|damper|fan|pump|luettelo)\b.*\b(schedule|list|register)\b|\b(schedule|list) of (equipment|plant)\b|\b(electrical )?load schedule\b/, 'equipment_schedule', 'name mentions an equipment or load schedule'],
    [/\b(raci|rasci|responsib\w*|contact|directory|team|staff|organi[sz]ation|org chart|escalat|communication|interface|exchange|rfi|governance|bep|execution plan|procedure)\b/, 'governance', 'name mentions governance'],
    [/\b(spec(ification)?s?|requirements?|eir|air|oir|bim (manual|standard|guide)|standard|ohje|vaatimus)\b/, 'specification', 'name mentions a specification'],
    [/\b(clash|coordination|issue|bcf|nc[rs]?|snag)\b/, 'coordination_record', 'name mentions coordination'],
  ];
  for (const [re, category, basis] of rules) if (re.test(both)) return { category, basis };
  if (['pdf', 'docx', 'xlsx', 'csv'].includes(ext)) return { category: 'engineering_document', basis: 'document with no governance or schedule markers' };
  return { category: 'reference', basis: 'other file' };
}

/** Project Knowledge reads governance-type documents; everything else is listed. */
export const toKnowledgeCategory = category => (['governance', 'information_delivery', 'specification'].includes(category) ? 'governance' : category === 'unsupported' ? 'ignore' : 'engineering');

const CODE_HINTS = [
  [/(^|[_\-\s.])(ark|arc|arch|a)([_\-\s.]|$)|architect/i, 'Architecture', 'ARC'],
  [/(^|[_\-\s.])(struc|str|s|rak)([_\-\s.]|$)|structur/i, 'Structural', 'STR'],
  [/(^|[_\-\s.])(hvac|ilm|vent)([_\-\s.]|$)|ventilation/i, 'HVAC', 'HVAC'],
  [/(^|[_\-\s.])(mech|mec|m)([_\-\s.]|$)|mechanical/i, 'Mechanical', 'MECH'],
  [/(^|[_\-\s.])(ele|elec|e|sah)([_\-\s.]|$)|electrical/i, 'Electrical', 'ELE'],
  [/(^|[_\-\s.])(plu|plb|p|vv|lvi)([_\-\s.]|$)|plumbing|drainage/i, 'Plumbing', 'PLB'],
  [/(^|[_\-\s.])(fp|spr|fire)([_\-\s.]|$)|sprinkler/i, 'Fire Protection', 'FP'],
  [/(^|[_\-\s.])(mep|bs)([_\-\s.]|$)|building services/i, 'MEP / Building Services', 'MEP'],
  [/(^|[_\-\s.])(civ|c)([_\-\s.]|$)|civil/i, 'Civil', 'CIV'],
];

/** Suggested display name, discipline and unique model code for an IFC file (suggestions only). */
export function suggestModel(item, takenCodes = new Set()) {
  const base = String(item.name).replace(/\.ifc$/i, '');
  const hit = CODE_HINTS.find(([re]) => re.test(base));
  const folderDiscipline = item.discipline && DISCIPLINES.includes(item.discipline) ? item.discipline : null;
  const discipline = folderDiscipline ?? hit?.[1] ?? 'Unassigned';
  let code = (hit?.[2] ?? (base.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'MODEL'));
  for (let i = 2; takenCodes.has(code); i += 1) code = `${code.replace(/\d+$/, '')}${i}`;
  return { name: base, discipline, code, basis: folderDiscipline ? `discipline from folder "${item.folderPath?.at(-1)}"` : hit ? `discipline from file name "${base}"` : 'no discipline marker: choose one' };
}

export const MODEL_CODE = /^[A-Za-z][A-Za-z0-9_-]{0,15}$/;
