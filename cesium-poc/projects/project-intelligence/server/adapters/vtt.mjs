/**
 * VTT ADAPTER (demonstration dataset only). Everything that knows the VTT NordicLCA Office Concrete BuildingPermit
 * dataset's own file names lives here, and is used in exactly two places:
 *   - the one-time migration of the pre-2.4 single ACC mapping into the Riverside demonstration projects, and
 *   - the offline VTT tools (tools/pi-vtt-*.mjs).
 * No runtime path for another project calls it: a new project's models are whatever IFC files a person selects.
 */
export const VTT_MODELS = Object.freeze([
  Object.freeze({ discipline: 'Architecture', code: 'ARK', fileName: 'ARK_NordicLCA_Office_Concrete_BuildingPermit_Revit.ifc' }),
  Object.freeze({ discipline: 'Structural', code: 'STRUC', fileName: 'STRUC_NordicLCA_Office_Concrete_BuildingPermit.ifc' }),
  Object.freeze({ discipline: 'Electrical', code: 'ELE', fileName: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc' }),
  Object.freeze({ discipline: 'HVAC', code: 'HVAC', fileName: 'HVAC_NordicLCA_Office_Concrete_BuildingPermit.ifc' }),
]);
/** Kept for backward compatibility of the offline tools. */
export const PRIMARY_MODELS = VTT_MODELS;

export const VTT_DATASET = Object.freeze({
  label: 'VTT NordicLCA Office Concrete BuildingPermit',
  excludedMarkers: Object.freeze(['housing', 'timber', 'asbuilt', 'as-built', 'as_built']),
  requiredMarkers: Object.freeze(['office', 'concrete', 'buildingpermit']),
});

const lower = value => String(value ?? '').toLowerCase();

/** The four VTT models located by exact file name (an archive copy is never the working model). */
export function locateVttModels(items) {
  return VTT_MODELS.map(model => {
    const matches = items.filter(item => lower(item.name) === lower(model.fileName));
    const live = matches.filter(item => item.cdeState !== 'ARCHIVE');
    const chosen = live.length === 1 ? live[0] : null;
    return { ...model, status: chosen ? 'found' : matches.length === 0 ? 'missing' : 'ambiguous', item: chosen,
      candidates: matches.length > 1 ? matches.map(item => ({ itemId: item.itemId, folderPath: item.folderPath })) : [] };
  });
}
/** Backward-compatible name for the offline tools. */
export const locatePrimaryModels = locateVttModels;

/** A per-project model registry for a project linked to the VTT ACC project (migration only). */
export function vttModelRegistry(items) {
  return locateVttModels(items).filter(m => m.item).map((m, i) => ({ itemId: m.item.itemId, fileName: m.item.name, code: m.code, name: `${m.discipline} (${m.code})`,
    discipline: m.discipline, reference: m.code === 'ARK' || (i === 0 && !items.some(x => x.name === VTT_MODELS[0].fileName)), visible: true, provenance: 'VTT_SOURCE' }));
}

/** Whether a file name places the file in the VTT dataset variant the demo uses (offline audit only). */
export function vttDatasetCheck(name) {
  const n = lower(name).replace(/[\s_.-]+/g, '');
  if (!n.includes('nordiclca')) return { status: 'unstated', note: 'The name does not reference the NordicLCA dataset.' };
  const excluded = VTT_DATASET.excludedMarkers.find(marker => n.includes(marker.replace(/[\s_.-]+/g, '')));
  if (excluded) return { status: 'other_variant', note: `Name indicates the "${excluded}" variant, not ${VTT_DATASET.label}.` };
  const missing = VTT_DATASET.requiredMarkers.filter(marker => !n.includes(marker));
  if (missing.length) return { status: 'unconfirmed', note: `Name does not state ${missing.join(', ')}.` };
  return { status: 'matches', note: null };
}
