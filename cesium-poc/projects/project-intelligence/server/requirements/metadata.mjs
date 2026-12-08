/**
 * IFC element METADATA for rule validation (Phase 2.5.1), read from a model's cached source IFC WITHOUT geometry, so a
 * model's geometry conversion (and its cache) is never redone to add properties. Written next to the conversion as
 * metadata.json with its own version (METADATA_VERSION): a rule that needs these data never reads an older version.
 *
 * Per element (by GlobalId):
 *   attributes        Name, LongName, ObjectType, Tag, Description, PredefinedType
 *   instance          instance property sets: {pset: {prop: {v, t, u}}}  (v value, t IFC value type, u unit symbol)
 *   type              the type object's property sets (same shape) and its name/class
 *   quantities        element quantity sets (same shape)
 *   materials         [{name, category, layer?, via: 'element'|'type', structure}]
 *   classifications   [{system, edition, identification, name, via}]
 * and the project's default units by measure. Supported: IFC2X3 / IFC4 / IFC4X3 (whatever web-ifc opens).
 *
 * Material structures read: IfcMaterial, IfcMaterialList, IfcMaterialLayerSet(Usage), IfcMaterialProfileSet(Usage),
 * IfcMaterialConstituentSet. Not read (reported in the report as unsupported): material properties
 * (IfcMaterialProperties), IfcMaterialLayer offsets, presentation styles. Classifications: IfcClassificationReference
 * (Identification / IFC2X3 ItemReference, Name, ReferencedSource → IfcClassification Name / Edition, nested references
 * followed to the root classification) and a directly associated IfcClassification. Not read: classification notation
 * (IFC2X3 IfcClassificationNotation facets).
 */
export const METADATA_VERSION = 2; // 2: derived units (IfcDerivedUnit, e.g. m3/s) are read (Phase 2.5.2)

const SI_PREFIX = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 1e1, DECI: 1e-1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9 };
const PREFIX_SYMBOL = { KILO: 'k', MEGA: 'M', MILLI: 'm', CENTI: 'c', DECI: 'd', MICRO: 'µ', GIGA: 'G' };
const SI_SYMBOL = { METRE: 'm', SQUARE_METRE: 'm2', CUBIC_METRE: 'm3', WATT: 'W', AMPERE: 'A', VOLT: 'V', SECOND: 's', GRAM: 'g', PASCAL: 'Pa', DEGREE_CELSIUS: '°C', KELVIN: 'K', HERTZ: 'Hz', NEWTON: 'N', JOULE: 'J', LUMEN: 'lm', LUX: 'lx', RADIAN: 'rad' };
/** IFC measure value types → the IfcUnitAssignment unit type that applies when a property states no unit. */
export const MEASURE_UNIT = { IFCLENGTHMEASURE: 'LENGTHUNIT', IFCPOSITIVELENGTHMEASURE: 'LENGTHUNIT', IFCAREAMEASURE: 'AREAUNIT', IFCVOLUMEMEASURE: 'VOLUMEUNIT', IFCPOWERMEASURE: 'POWERUNIT',
  IFCELECTRICCURRENTMEASURE: 'ELECTRICCURRENTUNIT', IFCELECTRICVOLTAGEMEASURE: 'ELECTRICVOLTAGEUNIT', IFCTIMEMEASURE: 'TIMEUNIT', IFCMASSMEASURE: 'MASSUNIT', IFCPRESSUREMEASURE: 'PRESSUREUNIT',
  IFCTHERMODYNAMICTEMPERATUREMEASURE: 'THERMODYNAMICTEMPERATUREUNIT', IFCVOLUMETRICFLOWRATEMEASURE: 'VOLUMETRICFLOWRATEUNIT', IFCFREQUENCYMEASURE: 'FREQUENCYUNIT', IFCFORCEMEASURE: 'FORCEUNIT',
  IFCPOSITIVEPLANEANGLEMEASURE: 'PLANEANGLEUNIT', IFCPLANEANGLEMEASURE: 'PLANEANGLEUNIT' };

const val = a => (a && typeof a === 'object' && 'value' in a ? a.value : a ?? null);
const txt = a => { const v = val(a); return v === null || v === undefined ? null : String(v); };
const refOf = a => (a && typeof a === 'object' && a.type === 5 ? a.value : Number.isInteger(a) ? a : null);
const refsOf = list => (Array.isArray(list) ? list : list ? [list] : []).map(refOf).filter(x => x !== null);

/** A unit entity → {symbol, factor} (factor to the SI base of its dimension, e.g. kW → 1000 W). */
function unitOf(api, modelID, id, depth = 0) {
  if (!id || depth > 3) return null;
  const u = api.GetLine(modelID, id);
  const name = txt(u.Name);
  if (u.UnitType !== undefined && u.Prefix !== undefined) { // IfcSIUnit
    const prefix = txt(u.Prefix);
    const base = SI_SYMBOL[name] ?? name?.toLowerCase();
    if (name === 'GRAM') return { symbol: `${PREFIX_SYMBOL[prefix] ?? ''}g`, factor: (SI_PREFIX[prefix] ?? 1) / 1000, unitType: txt(u.UnitType) };
    return { symbol: `${PREFIX_SYMBOL[prefix] ?? ''}${base}`, factor: SI_PREFIX[prefix] ?? 1, unitType: txt(u.UnitType) };
  }
  if (u.ConversionFactor !== undefined) { // IfcConversionBasedUnit
    const cf = api.GetLine(modelID, refOf(u.ConversionFactor));
    const inner = unitOf(api, modelID, refOf(cf?.UnitComponent), depth + 1);
    return { symbol: name?.toLowerCase() ?? '?', factor: Number(val(cf?.ValueComponent)) * (inner?.factor ?? 1), unitType: txt(u.UnitType) };
  }
  if (u.Elements !== undefined) { // IfcDerivedUnit (e.g. m3/s, l/s, kW/(m3/s)): numerator / denominator from its elements
    const parts = refsOf(u.Elements).map(e => { const el = api.GetLine(modelID, e); return { unit: unitOf(api, modelID, refOf(el?.Unit), depth + 1), exp: Number(val(el?.Exponent)) }; }).filter(p => p.unit && p.exp);
    if (!parts.length) return null;
    const term = p => `${p.unit.symbol}${Math.abs(p.exp) === 1 ? '' : Math.abs(p.exp)}`;
    const num = parts.filter(p => p.exp > 0).map(term).join('·') || '1', den = parts.filter(p => p.exp < 0).map(term).join('·');
    const factor = parts.every(p => p.unit.factor !== null) ? parts.reduce((f, p) => f * p.unit.factor ** p.exp, 1) : null;
    return { symbol: den ? `${num}/${den}` : num, factor, unitType: txt(u.UnitType) ?? txt(u.UserDefinedType) };
  }
  return name ? { symbol: name, factor: null, unitType: txt(u.UnitType) } : null;
}

/** web-ifc's IfcAPI, initialised once per process. */
let engine = null;
async function webIfc() {
  engine ??= (async () => { const W = await import('web-ifc'); const api = new W.IfcAPI(); await api.Init(); return { W, api }; })().catch(e => { engine = null; throw e; });
  return engine;
}

/** Metadata of every IfcProduct of an IFC (bytes). `onProgress(fraction)` is called while reading. */
export async function extractMetadata(bytes, { onProgress = () => {} } = {}) {
  const started = Date.now();
  const { W, api } = await webIfc();
  const modelID = api.OpenModel(new Uint8Array(bytes), { COORDINATE_TO_ORIGIN: false });
  if (modelID < 0) throw new Error('web-ifc could not open the file.');
  try {
    const each = (type, fn) => { const ids = api.GetLineIDsWithType(modelID, type); for (let i = 0; i < ids.size(); i += 1) fn(api.GetLine(modelID, ids.get(i)), ids.get(i)); };
    // Project default units.
    const units = {};
    each(W.IFCUNITASSIGNMENT, ua => { for (const id of refsOf(ua.Units)) { const u = unitOf(api, modelID, id); if (u?.unitType) units[u.unitType] = u; } });
    const psetCache = new Map();
    const readSet = id => {
      if (psetCache.has(id)) return psetCache.get(id);
      const ps = api.GetLine(modelID, id);
      const name = txt(ps.Name);
      const out = {};
      for (const pid of refsOf(ps.HasProperties ?? ps.Quantities)) {
        const p = api.GetLine(modelID, pid);
        const key = txt(p.Name);
        if (!key) continue;
        const nominal = p.NominalValue ?? p.LengthValue ?? p.AreaValue ?? p.VolumeValue ?? p.CountValue ?? p.WeightValue ?? p.TimeValue;
        if (p.EnumerationValues !== undefined) { out[key] = { v: (Array.isArray(p.EnumerationValues) ? p.EnumerationValues : []).map(val).join(';') || null, t: 'IFCPROPERTYENUMERATEDVALUE', u: null }; continue; }
        if (p.ListValues !== undefined) { out[key] = { v: (Array.isArray(p.ListValues) ? p.ListValues : []).map(val).join(';') || null, t: 'IFCPROPERTYLISTVALUE', u: null }; continue; }
        const t = nominal?.name ?? (p.LengthValue !== undefined ? 'IFCLENGTHMEASURE' : p.AreaValue !== undefined ? 'IFCAREAMEASURE' : p.VolumeValue !== undefined ? 'IFCVOLUMEMEASURE' : p.CountValue !== undefined ? 'IFCCOUNTMEASURE' : p.WeightValue !== undefined ? 'IFCMASSMEASURE' : null);
        const own = refOf(p.Unit);
        const unit = own ? unitOf(api, modelID, own) : MEASURE_UNIT[t] ? units[MEASURE_UNIT[t]] ?? null : null;
        out[key] = { v: nominal === undefined || nominal === null ? null : val(nominal), t, u: unit?.symbol ?? null, f: unit?.factor ?? null };
      }
      const r = name ? { name, props: out, quantities: ps.Quantities !== undefined } : null;
      psetCache.set(id, r);
      return r;
    };
    const objectSets = new Map();
    each(W.IFCRELDEFINESBYPROPERTIES, rel => {
      const defs = refsOf(rel.RelatingPropertyDefinition);
      for (const o of refsOf(rel.RelatedObjects)) { if (!objectSets.has(o)) objectSets.set(o, []); objectSets.get(o).push(...defs); }
    });
    const typeOf = new Map();
    each(W.IFCRELDEFINESBYTYPE, rel => { for (const o of refsOf(rel.RelatedObjects)) typeOf.set(o, refOf(rel.RelatingType)); });
    // IFC2X3 type relationship is IfcRelDefinesByProperties pointing at a type? No: IFC2X3 also uses IfcRelDefinesByType.
    const materialsOf = new Map();
    const matNames = id => {
      const m = api.GetLine(modelID, id);
      const cls = api.GetNameFromTypeCode(api.GetLineType(modelID, id));
      const mat = x => ({ name: txt(x.Name), category: txt(x.Category) ?? null });
      if (/^IFCMATERIAL$/i.test(cls)) return [{ ...mat(m), structure: 'IfcMaterial' }];
      if (/IFCMATERIALLIST/i.test(cls)) return refsOf(m.Materials).map(x => ({ ...mat(api.GetLine(modelID, x)), structure: 'IfcMaterialList' }));
      if (/IFCMATERIALLAYERSETUSAGE/i.test(cls)) return matNames(refOf(m.ForLayerSet)).map(x => ({ ...x, structure: 'IfcMaterialLayerSetUsage' }));
      if (/IFCMATERIALLAYERSET$/i.test(cls)) return refsOf(m.MaterialLayers).flatMap(l => { const layer = api.GetLine(modelID, l); const mm = refOf(layer.Material); return mm ? [{ ...mat(api.GetLine(modelID, mm)), layer: txt(layer.Name) ?? null, thickness: Number(val(layer.LayerThickness)) || null, structure: 'IfcMaterialLayerSet' }] : []; });
      if (/IFCMATERIALPROFILESETUSAGE/i.test(cls)) return matNames(refOf(m.ForProfileSet)).map(x => ({ ...x, structure: 'IfcMaterialProfileSetUsage' }));
      if (/IFCMATERIALPROFILESET$/i.test(cls)) return refsOf(m.MaterialProfiles).flatMap(pid => { const pr = api.GetLine(modelID, pid); const mm = refOf(pr.Material); return mm ? [{ ...mat(api.GetLine(modelID, mm)), profile: txt(pr.Name) ?? null, structure: 'IfcMaterialProfileSet' }] : []; });
      if (/IFCMATERIALCONSTITUENTSET/i.test(cls)) return refsOf(m.MaterialConstituents).flatMap(cid => { const c = api.GetLine(modelID, cid); const mm = refOf(c.Material); return mm ? [{ ...mat(api.GetLine(modelID, mm)), constituent: txt(c.Name) ?? null, structure: 'IfcMaterialConstituentSet' }] : []; });
      return [{ name: null, category: null, structure: `${cls} (not read)` }];
    };
    each(W.IFCRELASSOCIATESMATERIAL, rel => { const ms = matNames(refOf(rel.RelatingMaterial)); for (const o of refsOf(rel.RelatedObjects)) materialsOf.set(o, [...(materialsOf.get(o) ?? []), ...ms]); });
    const classOf = new Map();
    const classification = (id, depth = 0) => {
      const c = api.GetLine(modelID, id);
      const cls = api.GetNameFromTypeCode(api.GetLineType(modelID, id));
      if (/IFCCLASSIFICATIONREFERENCE/i.test(cls)) {
        let src = refOf(c.ReferencedSource), system = null, edition = null;
        for (let d = 0; src && d < 6; d += 1) { const s = api.GetLine(modelID, src); const scls = api.GetNameFromTypeCode(api.GetLineType(modelID, src)); if (/IFCCLASSIFICATIONREFERENCE/i.test(scls)) { src = refOf(s.ReferencedSource); continue; } system = txt(s.Name); edition = txt(s.Edition); break; }
        return { system, edition, identification: txt(c.Identification) ?? txt(c.ItemReference), name: txt(c.Name) };
      }
      if (/IFCCLASSIFICATION$/i.test(cls)) return { system: txt(c.Name), edition: txt(c.Edition), identification: null, name: null };
      return { system: null, edition: null, identification: null, name: `${cls} (not read)` };
    };
    each(W.IFCRELASSOCIATESCLASSIFICATION, rel => { const c = classification(refOf(rel.RelatingClassification)); for (const o of refsOf(rel.RelatedObjects)) classOf.set(o, [...(classOf.get(o) ?? []), c]); });

    const setsOf = ids => { const props = {}, quantities = {}; for (const id of ids ?? []) { const s = readSet(id); if (s) (s.quantities ? quantities : props)[s.name] = { ...((s.quantities ? quantities : props)[s.name] ?? {}), ...s.props }; } return { props, quantities }; };
    const products = api.GetLineIDsWithType(modelID, W.IFCPRODUCT, true);
    const elements = {};
    const total = products.size();
    for (let i = 0; i < total; i += 1) {
      const id = products.get(i);
      const line = api.GetLine(modelID, id);
      const gid = txt(line.GlobalId);
      if (!gid) continue;
      const own = setsOf(objectSets.get(id));
      const typeId = typeOf.get(id);
      let type = null;
      if (typeId) {
        const t = api.GetLine(modelID, typeId);
        const viaRel = setsOf(objectSets.get(typeId));
        const viaHas = setsOf(refsOf(t.HasPropertySets));
        type = { name: txt(t.Name), ifcClass: api.GetNameFromTypeCode(api.GetLineType(modelID, typeId)), props: { ...viaRel.props, ...viaHas.props } };
      }
      const mats = [...(materialsOf.get(id) ?? []).map(m => ({ ...m, via: 'element' })), ...(typeId ? (materialsOf.get(typeId) ?? []).map(m => ({ ...m, via: 'type' })) : [])];
      const cls = [...(classOf.get(id) ?? []).map(c => ({ ...c, via: 'element' })), ...(typeId ? (classOf.get(typeId) ?? []).map(c => ({ ...c, via: 'type' })) : [])];
      elements[gid] = { attributes: { Name: txt(line.Name), LongName: txt(line.LongName), ObjectType: txt(line.ObjectType), Tag: txt(line.Tag), Description: txt(line.Description), PredefinedType: txt(line.PredefinedType) },
        instance: own.props, quantities: own.quantities, type, materials: mats, classifications: cls };
      if (i % 2000 === 0) onProgress(i / total);
    }
    onProgress(1);
    return { metadataVersion: METADATA_VERSION, units: Object.fromEntries(Object.entries(units).map(([k, u]) => [k, u.symbol])), elementCount: Object.keys(elements).length, durationMs: Date.now() - started, elements };
  } finally { api.CloseModel(modelID); }
}
