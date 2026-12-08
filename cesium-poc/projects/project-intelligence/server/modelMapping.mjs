/**
 * Activity ↔ IFC element mapping.
 *
 * Mappings select REAL elements of the project's converted models: by storey (an IfcBuildingStorey GlobalId from the
 * model's own index), by IFC class, and/or by individual GlobalIds. A mapping is validated against the model version it
 * is made on and stored with that version, the resolved GlobalIds and who confirmed it. Nothing is invented: a
 * GlobalId, storey or class the model does not contain is rejected.
 *
 * Proposals are only suggestions for a person to confirm. An activity's level is not assumed to be any IFC storey: it is
 * matched to a storey of the project's reference model by name, and the other models' storeys at the same elevation are
 * offered with that basis stated. No highlight is shown for a proposal. Nothing here knows any model code or naming.
 */
export class MappingError extends Error { constructor(message, status = 400) { super(message); this.code = 'INVALID_MAPPING'; this.status = status; } }

const norm = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/0(\d)/g, '$1');

/** Storeys of a model with their class counts (elements with geometry only). */
export function catalogOf(index) {
  const counts = new Map(index.storeys.map(s => [s.globalId, {}]));
  for (const [globalId, storey] of Object.entries(index.elementStorey ?? {})) {
    const cls = index.elementClass?.[globalId];
    if (!cls || !counts.has(storey)) continue;
    counts.get(storey)[cls] = (counts.get(storey)[cls] ?? 0) + 1;
  }
  return {
    code: index.code, discipline: index.discipline,
    storeys: index.storeys.map(s => ({ globalId: s.globalId, name: s.name, elevation: s.elevation, elementCount: s.elementCount, classCounts: counts.get(s.globalId) ?? {} })),
  };
}

/** The elements a mapping scope selects, after validating every part of it against the model's index. */
export function resolveMapping(index, { storeyGlobalId = null, ifcClasses = [], globalIds = [] } = {}) {
  const storey = storeyGlobalId ? index.storeys.find(s => s.globalId === storeyGlobalId) : null;
  if (storeyGlobalId && !storey) throw new MappingError(`Storey ${storeyGlobalId} is not in the ${index.code} model.`);
  const known = index.elementClass ?? {};
  const unknownGuids = globalIds.filter(id => !known[id]);
  if (unknownGuids.length) throw new MappingError(`${unknownGuids.length} GlobalId(s) are not elements with geometry in the ${index.code} model: ${unknownGuids.slice(0, 5).join(', ')}.`);
  const classes = new Set(ifcClasses);
  if (classes.size) {
    const present = new Set(Object.values(known));
    const missing = [...classes].filter(c => !present.has(c));
    if (missing.length) throw new MappingError(`The ${index.code} model has no ${missing.join(', ')} elements.`);
  }
  if (!storey && !classes.size && !globalIds.length) throw new MappingError('Choose a storey, IFC classes or individual elements.');
  const selected = new Set(globalIds);
  if (storey || classes.size) {
    for (const [globalId, cls] of Object.entries(known)) {
      if (storey && index.elementStorey?.[globalId] !== storey.globalId) continue;
      if (classes.size && !classes.has(cls)) continue;
      selected.add(globalId);
    }
  }
  if (!selected.size) throw new MappingError(`That scope selects no elements in the ${index.code} model.`);
  return { storey: storey && { globalId: storey.globalId, name: storey.name, elevation: storey.elevation }, ifcClasses: [...classes], explicitGlobalIds: globalIds, globalIds: [...selected] };
}

/**
 * Discipline families and the IFC classes their activities usually install (generic IFC, no project naming). A model's
 * family comes from its configured discipline (or, failing that, its code); an activity's from its discipline field.
 */
const FAMILIES = [
  { id: 'electrical', match: /electric|\bele\b|\belec\b|power|lighting/i, classes: ['IfcCableCarrierSegment', 'IfcCableCarrierFitting', 'IfcCableSegment', 'IfcLightFixture', 'IfcOutlet', 'IfcElectricDistributionBoard', 'IfcSwitchingDevice', 'IfcProtectiveDevice', 'IfcAlarm'] },
  { id: 'mechanical', match: /hvac|mechanical|ventilation|\bmech\b|\bmec\b|heating|cooling/i, classes: ['IfcDuctSegment', 'IfcDuctFitting', 'IfcAirTerminal', 'IfcDamper', 'IfcDuctSilencer', 'IfcFan', 'IfcUnitaryEquipment', 'IfcCoil', 'IfcAirToAirHeatRecovery', 'IfcPump', 'IfcPipeSegment', 'IfcPipeFitting', 'IfcBoiler', 'IfcChiller', 'IfcSpaceHeater', 'IfcValve'] },
  { id: 'plumbing', match: /plumb|drain|sanitary|public health|\bplb\b|domestic water/i, classes: ['IfcPipeSegment', 'IfcPipeFitting', 'IfcSanitaryTerminal', 'IfcValve', 'IfcPump', 'IfcTank', 'IfcWasteTerminal'] },
  { id: 'fire', match: /fire|sprinkler|\bfp\b/i, classes: ['IfcFireSuppressionTerminal', 'IfcPipeSegment', 'IfcPipeFitting', 'IfcValve', 'IfcAlarm'] },
  { id: 'architecture', match: /architect|\barc\b|\bark\b|\barch\b|finish|interior/i, classes: ['IfcWall', 'IfcDoor', 'IfcWindow', 'IfcCovering', 'IfcCurtainWall', 'IfcPlate', 'IfcMember', 'IfcStair', 'IfcRailing'] },
  { id: 'structural', match: /struct|\bstr\b|\bstruc\b|concrete|steel frame/i, classes: ['IfcBeam', 'IfcColumn', 'IfcSlab', 'IfcWall', 'IfcFooting', 'IfcMember', 'IfcPile'] },
];
const MEP = /\bmep\b|building services|\bbs\b|services/i;
const familyOf = text => FAMILIES.find(f => f.match.test(String(text ?? ''))) ?? null;
/** The families a model serves: its discipline's, or all MEP families for a combined services model. */
const modelFamilies = (code, index) => { const t = `${index?.discipline ?? ''} ${code}`; return MEP.test(t) ? ['electrical', 'mechanical', 'plumbing', 'fire'] : [familyOf(t)?.id].filter(Boolean); };

/** Which discipline family and IFC classes an activity points to (generic word rules); null when nothing fits. */
export function scopeRule(activity) {
  const name = String(activity.name ?? '').toLowerCase();
  const family = familyOf(activity.discipline) ?? familyOf(name);
  if (!family) return null;
  let classes = family.classes;
  if (family.id === 'electrical' && /tray|containment|support/.test(name)) classes = ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'];
  if (family.id === 'mechanical' && /duct/.test(name)) classes = classes.filter(c => /Duct|AirTerminal|Damper|Fan/.test(c));
  if (family.id === 'mechanical' && /\b(ahu|air handling|plant|unit)\b/.test(name)) classes = ['IfcUnitaryEquipment', 'IfcAirToAirHeatRecovery', 'IfcFan', 'IfcCoil'];
  if (family.id === 'architecture') {
    if (/ceiling/.test(name)) classes = ['IfcCovering'];
    else if (/partition|drywall|framing/.test(name)) classes = ['IfcWall', 'IfcDoor'];
    else if (/glazing|façade|facade|curtain|window/.test(name)) classes = ['IfcWindow', 'IfcPlate', 'IfcMember', 'IfcCurtainWall'];
  }
  return { family: family.id, classes };
}

/**
 * Proposed mappings for one activity. `indexes` are the project's converted model indexes by model code; the
 * reference model (the one marked reference, else an architectural model, else the one with most storeys) relates storey
 * names to elevations.
 */
export function proposeMappings(activity, indexes) {
  const rule = scopeRule(activity);
  if (!rule) return { proposals: [], reason: `No model scope rule for ${activity.discipline} "${activity.name}"; map it by hand.` };
  const codes = Object.keys(indexes).filter(code => modelFamilies(code, indexes[code]).includes(rule.family));
  if (!codes.length) return { proposals: [], reason: `No converted model of this project serves ${rule.family} work (check the models' disciplines in Project setup).` };
  const refCode = Object.keys(indexes).find(c => indexes[c].reference) ?? Object.keys(indexes).find(c => modelFamilies(c, indexes[c]).includes('architecture'))
    ?? Object.keys(indexes).sort((a, b) => (indexes[b].storeys?.length ?? 0) - (indexes[a].storeys?.length ?? 0))[0];
  const ref = indexes[refCode];
  const wanted = norm(activity.storey);
  const refStorey = ref?.storeys.find(s => norm(s.name) === wanted) ?? null;
  const proposals = [], reasons = [];
  for (const code of codes) {
    const index = indexes[code];
    let storey = index.storeys.find(s => norm(s.name) === wanted) ?? null;
    let basis = storey ? `"${activity.storey}" matches ${code} storey "${storey.name}" by name.` : null;
    if (!storey && refStorey && refStorey.elevation !== null) {
      storey = index.storeys.find(s => s.elevation !== null && Math.abs(s.elevation - refStorey.elevation) <= 0.05) ?? null;
      if (storey) basis = `"${activity.storey}" matches reference model ${refCode} storey "${refStorey.name}" by name; ${code} storey "${storey.name}" has the same elevation (+${storey.elevation.toFixed(2)} m).`;
    }
    if (!storey) { reasons.push(`No ${code} storey matches "${activity.storey}" by name or by the reference model's elevation.`); continue; }
    const catalog = catalogOf(index).storeys.find(s => s.globalId === storey.globalId);
    const classes = rule.classes.filter(c => catalog.classCounts[c]);
    if (!classes.length) { reasons.push(`${code} storey "${storey.name}" has none of ${rule.classes.join(', ')}.`); continue; }
    const count = classes.reduce((sum, c) => sum + catalog.classCounts[c], 0);
    proposals.push({ activityId: activity.id, code, storeyGlobalId: storey.globalId, storeyName: storey.name, elevation: storey.elevation, ifcClasses: classes, elementCount: count,
      classCounts: Object.fromEntries(classes.map(c => [c, catalog.classCounts[c]])), basis });
  }
  return { proposals, reason: proposals.length ? null : reasons.join(' ') };
}
