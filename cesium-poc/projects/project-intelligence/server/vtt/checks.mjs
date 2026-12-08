/**
 * VTT ADAPTER (demonstration dataset only; run by tools/pi-vtt-extract.mjs, never by the application for a project).
 * Model checks against the requirements extracted from the VTT BIM specifications (documents.mjs), and a few
 * platform data-quality observations that are clearly labelled as NOT VTT requirements.
 *
 * Every result keeps: requirement, source document and page, model and version, applicable / passing / failing counts,
 * the failing GlobalIds, expected and actual, and the result: Pass · Fail · Manual review · Informational.
 * "Not applicable" and "missing" are kept apart: a property the specification allows to be empty is never a failure.
 */
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const commonPset = e => Object.entries(e.properties ?? {}).find(([k]) => /^Pset_.*Common$/.test(k) && k !== 'Pset_ElementAssemblyCommon')?.[1] ?? null;
const MEP_SKIP = new Set(['IfcBuildingStorey', 'IfcSite', 'IfcBuilding', 'IfcBuildingElementProxy']);
const MAX_GUIDS = 5000;

function result(base, { applicable, failing = [], result: r, actual, passing }) {
  return { ...base, applicable, passing: passing ?? applicable - failing.length, failing: failing.length, failingGlobalIds: failing.slice(0, MAX_GUIDS).map(e => e.globalId ?? e),
    failingTruncated: failing.length > MAX_GUIDS, actual, result: r ?? (failing.length ? 'Fail' : 'Pass') };
}

/**
 * @param {object} models {code: loadModel()}
 * @param {object[]} requirements from specRequirements()
 */
export function runModelChecks(models, requirements, { checkedAt = new Date().toISOString() } = {}) {
  const out = [];
  for (const req of requirements) {
    const m = models[req.model];
    if (!m) continue;
    const base = { checkId: `CHK-${req.id}`, requirementId: req.id, kind: 'VTT requirement', title: req.title, sourceDocument: req.sourceDocument, accItemId: req.accItemId ?? null,
      accVersion: req.accVersion ?? null, page: req.page, sourceText: req.sourceText, model: req.model, modelFile: m.fileName, modelVersionId: m.versionId, modelVersionNumber: m.versionNumber,
      elementTypes: req.elementTypes, expected: req.expected, checkable: req.checkable, checkedAt, method: null };
    const n = Number(req.id.slice(-2));
    if (n === 1) { out.push(result({ ...base, method: 'IFC header FILE_SCHEMA' }, { applicable: 1, failing: m.index.schema === 'IFC4' ? [] : [{ globalId: m.fileName }], actual: m.index.schema })); continue; }
    if (n === 2 && req.levels) {
      const storeys = m.index.storeys;
      const problems = [];
      for (const lvl of req.levels) {
        const same = storeys.find(s => s.name === lvl.name);
        const atZ = storeys.find(s => s.elevation !== null && Math.abs(s.elevation - lvl.elevation) <= 0.005);
        if (same && atZ === same) continue;
        problems.push(atZ ? `${lvl.name} +${lvl.elevation.toFixed(3)}: named "${atZ.name}" in the model` : same ? `${lvl.name}: at +${same.elevation} in the model, +${lvl.elevation.toFixed(3)} specified` : `${lvl.name} +${lvl.elevation.toFixed(3)}: no storey at this elevation`);
      }
      const extra = storeys.filter(s => s.elevation > 1 && !req.levels.some(l => Math.abs(l.elevation - s.elevation) <= 0.005)).map(s => `${s.name} +${s.elevation}`);
      const failing = problems.map(p => ({ globalId: p }));
      out.push({ ...result({ ...base, method: 'IfcBuildingStorey names and elevations compared with the specification (±5 mm)' }, { applicable: req.levels.length, failing,
        actual: `${storeys.map(s => `${s.name} +${s.elevation}`).join('; ')}${problems.length ? ` · Deviations: ${problems.join('; ')}` : ''}${extra.length ? ` · Not in the specification: ${extra.join(', ')}` : ''}` }),
      failingGlobalIds: storeys.filter(s => problems.some(p => p.includes(`"${s.name}"`) || p.startsWith(s.name))).map(s => s.globalId).concat(
        storeys.length === 1 ? m.elements.filter(e => e.spatialContainer?.name === storeys[0].name && e.bbox).map(e => e.globalId).slice(0, MAX_GUIDS) : []),
      deviations: problems, extraStoreys: extra });
      continue;
    }
    if (n === 3 && /\d{6,}/.test(req.expected ?? '')) {
      const [e, nn] = req.expected.split(/\s+/).map(Number);
      const mc = m.index.georeference?.mapConversion;
      const ok = mc && Math.abs((mc.eastings ?? 0) - e) < 0.01 && Math.abs((mc.northings ?? 0) - nn) < 0.01;
      const bb = m.index.bbox;
      out.push(result({ ...base, method: 'IfcMapConversion eastings / northings compared with the specified origin; model extents inspected' }, { applicable: 1, failing: ok ? [] : [{ globalId: m.fileName }],
        actual: mc ? `IfcMapConversion eastings ${mc.eastings}, northings ${mc.northings}${bb ? `; geometry spans x ${round(bb.min[0])}…${round(bb.max[0])} m, y ${round(bb.min[1])}…${round(bb.max[1])} m (local)` : ''}`
          : `No IfcMapConversion${m.index.georeference?.site?.refLatitude ? '' : '; IfcSite has no reference latitude/longitude'}` }));
      continue;
    }
    if (n === 4 && (req.model === 'STRUC' || req.model === 'ARK')) {
      const els = m.elements.filter(e => req.elementTypes.includes(e.ifcClass));
      const withPset = els.filter(e => commonPset(e));
      const missing = withPset.filter(e => commonPset(e).IsExternal === null || commonPset(e).IsExternal === undefined);
      const t = withPset.filter(e => commonPset(e).IsExternal === true).length, f = withPset.filter(e => commonPset(e).IsExternal === false).length;
      if (req.checkable === 'automatic') out.push(result({ ...base, method: 'Pset_<Class>Common.IsExternal present (TRUE or FALSE)' }, { applicable: withPset.length, failing: missing, actual: `TRUE ${t} · FALSE ${f} · empty ${missing.length}` }));
      else out.push(result({ ...base, method: 'Pset_<Class>Common.IsExternal values counted; empty is allowed inside the envelope' }, { applicable: withPset.length, failing: [], result: 'Manual review', passing: withPset.length,
        actual: `TRUE ${t} · FALSE ${f} · empty ${missing.length} (empty allowed; which elements are external is not decided automatically)` }));
      continue;
    }
    if (n === 5 && (req.model === 'STRUC' || req.model === 'ARK')) {
      const els = m.elements.filter(e => req.elementTypes.includes(e.ifcClass) && commonPset(e));
      const v = k => els.filter(e => (commonPset(e).LoadBearing ?? commonPset(e).IsLoadBearing) === k).length;
      out.push(result({ ...base, method: 'Pset_<Class>Common.LoadBearing values counted (FALSE or empty allowed)' }, { applicable: els.length, failing: [], result: 'Informational', passing: els.length,
        actual: `TRUE ${v(true)} · FALSE ${v(false)} · empty ${els.length - v(true) - v(false)}` }));
      continue;
    }
    if (n === 6 && req.model === 'STRUC' && req.names) {
      const names = new Set(req.names.map(x => x.name));
      const els = m.elements.filter(e => req.elementTypes.includes(e.ifcClass));
      const failing = els.filter(e => !names.has(e.name));
      out.push(result({ ...base, method: 'IfcElement.Name compared with the class / name table' }, { applicable: els.length, failing,
        actual: failing.length ? `Names not in the table: ${[...new Set(failing.map(e => e.name))].slice(0, 8).join(', ')}` : 'All names are in the table' }));
      continue;
    }
    if (n === 7 && req.model === 'STRUC') {
      const els = m.elements.filter(e => e.ifcClass === 'IfcElementAssembly');
      const q = els.filter(e => e.properties?.Pset_ElementAssemblyCommon?.Reference === '?');
      out.push(result({ ...base, method: 'Pset_ElementAssemblyCommon.Reference on assembly occurrences' }, { applicable: els.length, failing: [], result: q.length ? 'Informational' : 'Manual review', passing: q.length,
        actual: q.length ? `${q.length} of ${els.length} assemblies carry "?" (expected at the building-permit phase)` : `No occurrence carries Reference "?"; the specification places it on the assembly TYPE, whose property sets are not in the element extraction.` }));
      continue;
    }
    if (n === 4 && (req.model === 'ELE' || req.model === 'HVAC')) {
      const els = m.elements.filter(e => !MEP_SKIP.has(e.ifcClass));
      const failing = els.filter(e => req.properties.some(p => { const v = e.properties?.FI_Komponentti?.[p]; return v === null || v === undefined || String(v).trim() === ''; }));
      out.push(result({ ...base, method: 'FI_Komponentti 01–05 present and not empty on every component' }, { applicable: els.length, failing,
        actual: failing.length ? `${failing.length} components miss at least one of the five properties` : 'All components carry all five' }));
      continue;
    }
    out.push(result({ ...base, method: 'Not checkable from the element extraction' }, { applicable: 0, failing: [], result: 'Manual review', passing: 0, actual: req.note ?? 'Manual review required.' }));
  }
  return out;
}

/**
 * Platform data-quality observations. These are NOT VTT requirements; each says why it matters to the project.
 */
export function dataQualityObservations(models, storeyOf, { checkedAt = new Date().toISOString() } = {}) {
  const out = [];
  // VTT adapter: these observations read the VTT models' Finnish property sets. Without those models they do not apply.
  const missing = ['ARK', 'ELE', 'HVAC'].filter(code => !models?.[code]?.elements);
  if (missing.length) return [{ checkId: 'DQ-VTT', kind: 'Not applicable', result: 'Not applicable', title: 'VTT data-quality observations', actual: `VTT adapter: needs the VTT models ${missing.join(', ')}; not applicable to this project.`, applicable: 0, passing: 0, failing: 0, failingGlobalIds: [], checkedAt }];
  const obs = (code, id, title, why, applicable, failing, actual, extra = {}) => {
    const m = models[code];
    out.push({ ...result({ checkId: id, requirementId: null, kind: 'Data-quality observation (not a VTT requirement)', title, why, sourceDocument: null, page: null, model: code, modelFile: m.fileName,
      modelVersionId: m.versionId, modelVersionNumber: m.versionNumber, elementTypes: extra.elementTypes ?? [], expected: extra.expected ?? null, checkable: 'automatic', checkedAt, method: extra.method ?? null },
    { applicable: applicable.length, failing, actual }), storey: extra.storey ?? null });
  };
  for (const code of ['ELE', 'HVAC']) {
    const m = models[code];
    const els = m.elements.filter(e => !MEP_SKIP.has(e.ifcClass));
    const IDENTITY = ['Laitetunnus, yksilöllinen', 'Status'];
    const placeholder = els.filter(e => IDENTITY.some(k => { const v = e.properties?.FI_Komponentti?.[k]; return typeof v === 'string' && v.replace(/"/g, '') === k; }));
    obs(code, `DQ-${code}-01`, 'Unique device code or status is a template placeholder', 'FI_Komponentti "Laitetunnus, yksilöllinen" (unique device code) and "Status" hold the property name itself, so devices cannot be identified individually.',
      els, placeholder, `${placeholder.length} of ${els.length} components carry the placeholder "Laitetunnus, yksilöllinen" or "Status"`, { method: 'FI_Komponentti value equals the quoted property name', expected: 'A real value, or empty' });
  }
  const ele = models.ELE;
  const boards = ele.elements.filter(e => e.ifcClass === 'IfcElectricDistributionBoard');
  const zero = boards.filter(e => !Number(e.properties?.FI_Tekninen?.Nimellisvirta));
  obs('ELE', 'DQ-ELE-02', 'Distribution boards without a nominal current', 'Board ratings are needed for equipment selection and procurement.', boards, zero,
    `${zero.length} of ${boards.length} boards have FI_Tekninen.Nimellisvirta 0 or empty`, { elementTypes: ['IfcElectricDistributionBoard'], expected: 'Nominal current > 0 A', method: 'FI_Tekninen.Nimellisvirta' });
  const trays2 = ele.elements.filter(e => ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'].includes(e.ifcClass) && storeyOf(e, 'ELE') === 'Level_02');
  const noSys = trays2.filter(e => !e.properties?.FI_Sijainti?.['Järjestelmien nimet']);
  obs('ELE', 'DQ-ELE-03', 'Level_02 cable carriers without a system name', 'Reconciles Riverside AF-005 ("system classification missing on Level 2 cable trays").', trays2, noSys,
    `${noSys.length} of ${trays2.length} Level_02 cable carriers have no FI_Sijainti system name`, { elementTypes: ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'], storey: 'Level_02', expected: 'FI_Sijainti.Järjestelmien nimet populated', method: 'FI_Sijainti.Järjestelmien nimet' });
  const ark = models.ARK;
  const spaces = ark.elements.filter(e => e.ifcClass === 'IfcSpace');
  const unnamed = spaces.filter(e => !String(e.name ?? '').trim() && !String(e.objectType ?? '').trim() && !String(e.description ?? '').trim());
  obs('ARK', 'DQ-ARK-01', 'Spaces without a name', 'Reconciles Riverside AF-003 ("room names missing on 6 spaces").', spaces, unnamed, `${unnamed.length} of ${spaces.length} spaces have no Name, ObjectType or Description`,
    { elementTypes: ['IfcSpace'], expected: 'A space name', method: 'IfcSpace Name / ObjectType / Description' });
  const hvac = models.HVAC;
  const ins3 = hvac.elements.filter(e => e.ifcClass === 'IfcCovering' && storeyOf(e, 'HVAC') === 'Level_03' && /\d{3}(TK|PK)\d/.test(e.properties?.FI_Sijainti?.['Järjestelmien nimet'] ?? ''));
  const noThk = ins3.filter(e => { const t = e.properties?.FI_Geometria?.['Eristeen paksuus'] ?? e.properties?.FI_Tekninen?.['Eristeen paksuus']; return t === null || t === undefined || t === '' || Number(t) === 0; });
  obs('HVAC', 'DQ-HVAC-02', 'Level_03 duct insulation without a thickness', 'Reconciles Riverside AF-008 ("duct insulation thickness parameter missing on Level 3").', ins3, noThk,
    `${noThk.length} of ${ins3.length} Level_03 ventilation insulation coverings have no insulation thickness`, { elementTypes: ['IfcCovering'], storey: 'Level_03', expected: 'Eristeen paksuus > 0', method: 'FI_Tekninen / FI_Geometria Eristeen paksuus' });
  return out;
}
