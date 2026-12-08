/**
 * VTT ADAPTER (demonstration dataset only; run by the offline tools/pi-vtt-*.mjs, never for another project).
 * The VTT building as the IFC models state it: storeys and their correspondence across the four models, a component
 * inventory, and the match between device-schedule entries and IFC equipment.
 *
 * Storey correspondence is established by elevation (within 5 mm) and then validated with geometry: the median
 * bottom of the elements a storey contains must lie between that storey and the next. A model without usable storeys
 * (STRUC: one storey "Unknown" at 0.00) has its elements assigned by their own elevation, and that is reported as derived.
 * Nothing is assumed from names: "Level_02" (ARK) and "02_Kerros" (ELE/HVAC) correspond because both are at +59.700 and
 * their elements sit there.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const MODEL_CODES = Object.freeze(['ARK', 'STRUC', 'ELE', 'HVAC']);

/** Reads a converted model's index, elements and metadata from its cache directory. */
export function loadModel(dir) {
  const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
  const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  const { elements, versionId, versionNumber } = JSON.parse(readFileSync(join(dir, 'elements.json'), 'utf8'));
  return { code: meta.code, discipline: meta.discipline, fileName: meta.fileName, itemId: meta.itemId, versionId, versionNumber, sourceSha256: meta.sourceSha256, index, elements, dir };
}

const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const round = (n, d = 3) => (n === null || n === undefined ? null : Math.round(n * 10 ** d) / 10 ** d);

/**
 * Canonical storeys (from the architectural model, which the MEP specifications reference as the origin) and, for each
 * model, how its storeys correspond. `models`: {code: loadModel()}.
 */
export function storeyCorrespondence(models) {
  const ark = models.ARK;
  // VTT adapter: the correspondence is built on the VTT architectural model. Any other project gets a clear answer.
  if (!ark?.index) return { status: 'not_applicable', reason: 'VTT adapter: needs the VTT architectural model (code ARK); not applicable to this project.', canonical: [], models: {} };
  const canonical = ark.index.storeys.filter(s => s.elevation !== null && s.elevation > 1).sort((a, b) => a.elevation - b.elevation)
    .map(s => ({ name: s.name, elevation: s.elevation, globalId: s.globalId }));
  const bandOf = z => { let c = null; for (const s of canonical) if (z >= s.elevation - 0.3) c = s; return c; };
  const out = { canonical, models: {} };
  for (const [code, m] of Object.entries(models)) {
    const byStorey = new Map();
    for (const e of m.elements) {
      const st = e.spatialContainer?.ifcClass === 'IfcBuildingStorey' ? e.spatialContainer.name : null;
      if (!st || !e.bbox) continue;
      if (!byStorey.has(st)) byStorey.set(st, []);
      byStorey.get(st).push(e.bbox.min[2]);
    }
    const rows = m.index.storeys.map(s => {
      const match = canonical.find(c => s.elevation !== null && Math.abs(c.elevation - s.elevation) <= 0.005) ?? null;
      const zs = byStorey.get(s.name) ?? [];
      const med = median(zs);
      const band = med === null ? null : bandOf(med);
      const validated = Boolean(match && band && band.name === match.name);
      return { model: code, name: s.name, globalId: s.globalId, elevation: s.elevation, elements: s.elementCount, canonical: match?.name ?? null,
        basis: match ? `elevation +${s.elevation.toFixed(3)} = ${match.name}` : s.elevation > 1 ? 'no canonical storey at this elevation' : 'reference level (sea level / unknown)',
        medianElementBottom: round(med), geometryCheck: zs.length ? (validated ? 'elements lie on this storey' : match ? `elements' median bottom +${round(med)} is on ${band?.name ?? 'no storey'}` : 'not compared') : 'no contained elements' };
    });
    const usable = rows.some(r => r.canonical);
    out.models[code] = { storeys: rows, derivedFromElevation: !usable };
  }
  return out;
}

/** The canonical storey of an element: its container's canonical storey, else its own elevation. */
export function storeyResolver(models, correspondence) {
  const maps = Object.fromEntries(Object.entries(correspondence.models).map(([code, m]) => [code, new Map(m.storeys.map(s => [s.name, s.canonical]))]));
  const canonical = correspondence.canonical;
  const byZ = z => { let c = null; for (const s of canonical) if (z >= s.elevation - 0.3) c = s.name; return c; };
  return (e, code) => {
    const st = e.spatialContainer?.ifcClass === 'IfcBuildingStorey' ? maps[code]?.get(e.spatialContainer.name) : null;
    if (st) return st;
    return e.bbox ? byZ(e.bbox.min[2]) : null;
  };
}

const COMPONENT_CLASSES = Object.freeze({
  ELE: ['IfcElectricDistributionBoard', 'IfcCableCarrierSegment', 'IfcCableCarrierFitting', 'IfcLightFixture', 'IfcOutlet', 'IfcAlarm'],
  HVAC: ['IfcPump', 'IfcFan', 'IfcCoil', 'IfcChiller', 'IfcFilter', 'IfcFlowMeter', 'IfcSpaceHeater', 'IfcCooledBeam', 'IfcAirTerminal', 'IfcDamper', 'IfcDuctSilencer', 'IfcValve',
    'IfcSanitaryTerminal', 'IfcWasteTerminal', 'IfcDuctSegment', 'IfcDuctFitting', 'IfcPipeSegment', 'IfcPipeFitting'],
  STRUC: ['IfcBeam', 'IfcColumn', 'IfcSlab', 'IfcWall', 'IfcFooting', 'IfcMember', 'IfcRoof', 'IfcStair'],
  ARK: ['IfcSpace', 'IfcWall', 'IfcDoor', 'IfcWindow', 'IfcCurtainWall', 'IfcCovering', 'IfcColumn', 'IfcSlab', 'IfcStair', 'IfcRoof', 'IfcSanitaryTerminal'],
});
/** Equipment-like classes kept in full in the snapshot (the rest are summarised by storey and class). */
export const EQUIPMENT_CLASSES = Object.freeze(['IfcElectricDistributionBoard', 'IfcPump', 'IfcFan', 'IfcCoil', 'IfcChiller', 'IfcFilter', 'IfcFlowMeter', 'IfcSpaceHeater', 'IfcAlarm']);

const tech = e => Object.fromEntries(Object.entries(e.properties?.FI_Tekninen ?? {}).filter(([, v]) => v !== null && v !== '' && v !== undefined));
const comp = e => e.properties?.FI_Komponentti ?? {};
function dimensions(e) {
  const g = e.properties?.FI_Geometria;
  if (g) return Object.fromEntries(Object.entries(g).filter(([, v]) => v !== null && v !== ''));
  const q = Object.entries(e.properties ?? {}).find(([k]) => k.startsWith('Qto_'))?.[1];
  if (q) return Object.fromEntries(Object.entries(q).filter(([k, v]) => ['Length', 'Width', 'Height', 'Depth', 'GrossVolume', 'NetArea', 'GrossFloorArea'].includes(k) && v !== null));
  return e.bbox ? { bboxExtent_m: e.bbox.max.map((v, k) => round(v - e.bbox.min[k])) } : {};
}

/** Component records (one per relevant IFC element). */
export function componentInventory(models, storeyOf) {
  const out = [];
  for (const [code, m] of Object.entries(models)) {
    const classes = new Set(COMPONENT_CLASSES[code] ?? []);
    for (const e of m.elements) {
      if (!classes.has(e.ifcClass)) continue;
      const c = comp(e);
      const loc = e.properties?.FI_Sijainti ?? {};
      out.push({ globalId: e.globalId, model: code, versionId: m.versionId, versionNumber: m.versionNumber, ifcClass: e.ifcClass, predefinedType: e.predefinedType ?? null, name: e.name ?? null, tag: e.tag ?? null,
        description: e.description ?? null, objectType: e.objectType || null, deviceCode: c.Laitetunnus || null, commonName: c['04 Komponentin yleisnimi'] || null,
        componentCode: c['03 Komponentin koodi'] || null, systems: e.systems ?? [], systemCodes: loc['Järjestelmien tunnukset'] || null,
        storeyNative: e.spatialContainer?.name ?? null, storey: storeyOf(e, code), technical: tech(e), dimensions: dimensions(e),
        position: e.bbox ? e.bbox.min.map((v, k) => round((v + e.bbox.max[k]) / 2)) : null, bbox: e.bbox ?? null });
    }
  }
  return out;
}

/** Counts by model, canonical storey and class (for the summary and the snapshot). */
export function componentSummary(components) {
  const out = {};
  for (const c of components) { const k = `${c.model}|${c.storey ?? '—'}|${c.ifcClass}`; out[k] = (out[k] ?? 0) + 1; }
  return Object.entries(out).map(([k, n]) => { const [model, storey, ifcClass] = k.split('|'); return { model, storey, ifcClass, count: n }; })
    .sort((a, b) => a.model.localeCompare(b.model) || String(a.storey).localeCompare(String(b.storey)) || a.ifcClass.localeCompare(b.ifcClass));
}

const EQUIPMENT_FOR_TYPE = { TK: ['IfcFan', 'IfcUnitaryEquipment', 'IfcCoil', 'IfcFilter'], PK: ['IfcFan', 'IfcUnitaryEquipment', 'IfcCoil', 'IfcFilter'], TF: ['IfcFan'], PF: ['IfcFan'],
  P: ['IfcPump'], LP: ['IfcCoil'], JP: ['IfcCoil'], VM: ['IfcFlowMeter'], KSK: ['IfcCoil', 'IfcUnitaryEquipment'] };

/**
 * Device schedule entry ↔ IFC element, with the evidence. A unique candidate on device code or system code is
 * 'matched'; several candidates 'requires confirmation'; none 'no IFC counterpart found'. Never auto-confirmed.
 */
export function matchSchedule(devices, components) {
  return devices.map(d => {
    const classes = EQUIPMENT_FOR_TYPE[d.typeCode];
    if (!classes || !d.system) return { deviceId: d.deviceId, status: 'not matchable', reason: `No IFC equipment class is associated with device type ${d.typeCode}.`, candidates: [] };
    const key = `${d.system}${d.typeCode}`.toLowerCase();
    const pool = components.filter(c => classes.includes(c.ifcClass));
    // Only the device code identifies a device; system membership alone is shared by several devices (a fan can serve
    // several systems), so it yields candidates that need confirmation, never a match.
    const strong = pool.filter(c => (c.deviceCode ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(key));
    const bySystem = pool.filter(c => !strong.includes(c) && c.systems.some(s => s.toLowerCase().replace(/\s/g, '').startsWith(`${key}${d.number}`.replace(/\s/g, ''))));
    const candidates = (strong.length ? strong : bySystem.length ? bySystem : d.typeCode === 'P' || d.typeCode === 'VM' ? pool : []).map(c => ({ globalId: c.globalId, model: c.model, ifcClass: c.ifcClass, deviceCode: c.deviceCode, systems: c.systems, storey: c.storey }));
    const status = strong.length === 1 ? 'matched' : candidates.length ? 'requires confirmation' : 'no IFC counterpart found';
    const reason = strong.length === 1 ? `IFC ${strong[0].ifcClass} with device code "${strong[0].deviceCode ?? ''}" / systems ${strong[0].systems.join(', ')} carries ${d.system} ${d.typeCode}.`
      : strong.length > 1 ? `${strong.length} IFC elements carry ${d.system} ${d.typeCode}; which one is this device needs confirmation.`
        : bySystem.length ? `${bySystem.length} IFC ${classes.join('/')} element(s) list system ${d.system} ${d.typeCode} ${d.number} among their systems, but their device codes name other units; needs confirmation.`
        : candidates.length ? `IFC ${classes.join('/')} elements have only a generic device code (e.g. "${candidates[0].deviceCode ?? ''}"); the device cannot be identified among them.` : `No IFC ${classes.join('/')} element carries ${d.system} ${d.typeCode}.`;
    return { deviceId: d.deviceId, status, reason, candidates: candidates.slice(0, 20), candidateCount: candidates.length };
  });
}
