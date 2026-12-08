/**
 * VTT ADAPTER (demonstration dataset only; run by the offline tools/pi-vtt-*.mjs, never for another project).
 * Reading the VTT supporting documents (as downloaded from ACC, never modified).
 *
 * - pdfPages: the text of each PDF page (pdf.js), lines rebuilt from text positions.
 * - parseDeviceSchedule: the Granlund "Device Schedule" / "Network components" lists (HVAC 1100, Ventilation 1300,
 *   Domestic Water 1200): devices with their system, type code, location and parameters. Values are kept as printed,
 *   with their unit; an empty parameter stays empty (null), never 0. Each parameter is typed (electrical input power,
 *   thermal capacity, air flow, liquid flow, pump head, voltage, other), so ratings of different kinds are never mixed.
 * - specRequirements: requirements stated in the four BIM specifications and the MEP standardisation guide. Each is
 *   created only when its source text is found on the page cited; nothing generic is added.
 */

/** Generic PDF text extraction now lives in ../pdfText.mjs (re-exported here for the offline VTT tools). */
export { pdfPages } from '../pdfText.mjs';

// ---------------------------------------------------------------- device schedules

const UNITS = ['kW/m³/s', 'dm³/s', 'm³/s', 'dm³', 'm³', 'kPa', 'MPa', 'Pa', 'kW', 'W/m2K', '°C', '%', 'dB(A)', 'dB', 'mm', 'm/s', 'r/s', 'V', 'A'];
const UNIT_RE = UNITS.map(u => u.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|');
const PARAM_RE = new RegExp(`^(.*?)\\s+(${UNIT_RE})(?:\\s+(.*))?$`);
const DEVICE_RE = /^(?:(G\d+) )?(\d{3}) ([A-ZÄÖ]{1,4}) ((?:\d{1,2}|XX|YY)(?:\.(?:\d{1,2}|XX|YY|\.\.\.\d+|\d+\.\.\.\d+))*)(?: (.+))?$/;
const SECTION_RE = /^(?:(G\d+) )?(\d{3}) ([A-ZÄÖa-zäö].+)$/;
/** Network component lists: "KK 01 Lattiakaivo", "21.3 IMS 1 Ilmamääräsäädin". */
const COMPONENT_RE = /^(?:(\d{1,2}\.\d) )?([A-ZÄÖ]{1,4}) (\d{1,2}) ([A-ZÄÖa-zäö].+)$/;

/** What kind of rating a parameter label is (so electrical input power and thermal capacity are never mixed). */
export function ratingKind(label, unit) {
  const l = label.toLowerCase();
  if (/liitäntäteho|sähköteho|ottoteho/.test(l)) return 'electrical_input_power';
  if (/lämpöteho|jäähdytysteho|teho \(lämmitys\)|teho \(jäähdytys\)/.test(l)) return 'thermal_capacity';
  if (/ilmavirta/.test(l)) return 'air_flow';
  if (/nestevirta|tuotto|virtaama/.test(l)) return 'liquid_flow';
  if (/nostokorkeus/.test(l)) return 'pump_head';
  if (/jännite/.test(l) && unit === 'V') return 'voltage';
  if (/sfp/.test(l)) return 'specific_fan_power';
  return 'other';
}

/**
 * Devices of a Granlund device / component list. `pages` from pdfPages; `source` describes the document.
 * Returns { document, devices: [{deviceId, system, systemName, typeCode, name, page, location, serviceArea, parameters:[{label, unit, value, kind, page}]}] }.
 */
export function parseDeviceSchedule(pages, source = {}) {
  const components = source.kind === 'components';
  const devices = [];
  let systemName = null, current = null, header = null;
  for (const { page, lines } of pages) {
    for (const line of lines) {
      if (!header && /^\d+\.\w+ (HVAC|Ventilation|Domestic Water) \d+/.test(line)) header = line;
      if (/^(LAITTEET|Muutos( Toimittaa Asentaa)?|Office_concrete_.*\.xlsx|\d+\.\w+ .* \d+\(\d+\))$/.test(line)) continue;
      const c = components ? COMPONENT_RE.exec(line) : null;
      if (c) {
        current = { deviceId: [c[1], c[2], c[3]].filter(Boolean).join(' '), group: null, system: c[1] ?? null, systemName, typeCode: c[2], number: c[3], name: c[4].trim(),
          page, location: null, serviceArea: null, purpose: null, model: null, manufacturer: null, productType: null, parameters: [] };
        devices.push(current);
        continue;
      }
      const d = components ? null : DEVICE_RE.exec(line);
      if (d && !/^\d+$/.test(d[5] ?? '')) {
        current = { deviceId: [d[1], d[2], d[3], d[4]].filter(Boolean).join(' '), group: d[1] ?? null, system: d[2], systemName, typeCode: d[3], number: d[4], name: (d[5] ?? '').trim(),
          page, location: null, serviceArea: null, purpose: null, model: null, parameters: [] };
        devices.push(current);
        continue;
      }
      const s = SECTION_RE.exec(line);
      if (s && !PARAM_RE.test(line) && line.length < 60) { systemName = s[3].trim(); current = null; continue; }
      if (!current) continue;
      if (/^Sijainti\b/.test(line)) { current.location = line.replace(/^Sijainti\s*/, '') || null; continue; }
      if (/^Palvelualue\b/.test(line)) { current.serviceArea = line.replace(/^Palvelualue\s*/, '') || null; continue; }
      if (/^Käyttötarkoitus\b/.test(line)) { current.purpose = line.replace(/^Käyttötarkoitus\s*/, '') || null; continue; }
      if (/^Malli( \(esimerkki\))?\b/.test(line)) { current.model = line.replace(/^Malli( \(esimerkki\))?\s*/, '') || null; current.modelIsExample = /esimerkki/.test(line); continue; }
      if (/^Valmistaja\b/.test(line)) { current.manufacturer = line.replace(/^Valmistaja\s*/, '') || null; continue; }
      if (components && /^Tyyppi\b/.test(line)) { current.productType = line.replace(/^Tyyppi\s*/, '') || null; continue; }
      const m = PARAM_RE.exec(line);
      if (m) { const value = (m[3] ?? '').trim() || null; current.parameters.push({ label: m[1].trim(), unit: m[2], value, kind: ratingKind(m[1], m[2]), page }); }
      else if (/^[A-ZÄÖ][^>]*$/.test(line) && line.length < 90) {
        const [label, ...rest] = line.split(/\s{1,}(?=[\d-])/);
        current.parameters.push({ label: label.trim(), unit: null, value: rest.join(' ').trim() || null, kind: 'other', page });
      }
    }
  }
  return { document: { ...source, header, pages: pages.length }, devices };
}

// ---------------------------------------------------------------- BIM specifications

const find = (pages, re) => {
  for (const { page, lines } of pages) for (const line of lines) if (re.test(line)) return { page, text: line };
  return null;
};
const LEVEL_RE = /^(?:N2000 system |Floor names and floor elevations )?([A-Za-z_0-9äö]+(?: level)?)\s*\+\s*([\d ]+,\s*\d+)\s*$/i;

/** Level names and elevations stated in a specification (name → metres), with the page. */
export function specLevels(pages) {
  const out = [];
  for (const { page, lines } of pages) {
    for (const raw of lines) {
      const line = raw.replace(/^(Level names and elevation s in the|N2000 system|Floor names and floor elevations)\s*/i, '').trim();
      const m = LEVEL_RE.exec(line);
      if (m && !/^(Orig|Unit|Coordinate)/i.test(m[1])) out.push({ name: m[1], elevation: Number(m[2].replace(/\s/g, '').replace(',', '.')), page });
    }
  }
  return out.filter(l => l.elevation > 0);
}

/**
 * The requirements of one BIM specification. `doc`: {fileName, accItemId, accVersion, discipline, code}.
 * Requirement IDs are this platform's (VTT-<code>-NN); the source document, version and page are kept with each.
 */
export function specRequirements(pages, doc) {
  const reqs = [];
  const add = (n, title, evidence, extra) => {
    if (!evidence) return;
    reqs.push({ id: `VTT-${doc.code}-${String(n).padStart(2, '0')}`, title, sourceDocument: doc.fileName, accItemId: doc.accItemId, accVersion: doc.accVersion, page: evidence.page,
      sourceText: evidence.text, discipline: doc.discipline, model: doc.code, ...extra });
  };
  const ifc = find(pages, /^IFC[- ]version/i);
  add(1, 'IFC schema version', ifc, { elementTypes: ['IfcProject'], expected: /IFC4/.test(ifc?.text ?? '') ? 'IFC4' : ifc?.text, checkable: 'automatic' });
  const levels = specLevels(pages);
  const levelEvidence = find(pages, /Level names|Floor names/i);
  if (levels.length) add(2, 'Storey names and elevations (N2000)', levelEvidence ?? { page: levels[0].page, text: 'Level list' }, { elementTypes: ['IfcBuildingStorey'],
    expected: levels.map(l => `${l.name} +${l.elevation.toFixed(3)}`).join('; '), levels, checkable: 'automatic' });
  const origin = find(pages, /^Orig ?in .*\d{6,}/i);
  add(3, 'Project origin in ETRS-GK25 / N2000', origin, { elementTypes: ['IfcMapConversion', 'IfcSite'], expected: origin?.text.replace(/^Orig ?in( location \(x,y,z\))?\s*/i, ''), checkable: 'automatic' });
  if (doc.code === 'ARK' || doc.code === 'STRUC') {
    const ext = find(pages, /IsExternal/);
    const inside = find(pages, doc.code === 'STRUC' ? /^Elements inside the outer envelope FALSE$/ : /^Elements inside the outer envelope FALSE or empty/);
    add(4, 'IsExternal on building elements (Pset_*Common)', ext, { elementTypes: doc.code === 'STRUC' ? ['IfcBeam', 'IfcColumn', 'IfcSlab', 'IfcWall', 'IfcFooting', 'IfcMember', 'IfcRoof'] : ['IfcWall', 'IfcSlab', 'IfcBeam', 'IfcColumn', 'IfcDoor', 'IfcWindow', 'IfcRoof', 'IfcStair', 'IfcCovering'],
      expected: doc.code === 'STRUC' ? 'TRUE for the outer envelope, FALSE inside (a value is required)' : 'TRUE for the outer envelope; FALSE or empty inside',
      checkable: doc.code === 'STRUC' ? 'automatic' : 'partial', note: doc.code === 'STRUC' ? `Source: "${inside?.text ?? 'Elements inside the outer envelope FALSE'}" (page ${inside?.page ?? ext?.page}).` : 'An empty value is allowed inside the envelope, so absence is not a failure; which elements are external cannot be decided automatically.' });
    const lb = find(pages, /IsLoadBearing/);
    add(5, 'Load-bearing identification (Pset_*Common)', lb, { elementTypes: ['IfcBeam', 'IfcColumn', 'IfcSlab', 'IfcWall'], expected: 'TRUE for load-bearing elements; FALSE or empty otherwise',
      checkable: 'partial', note: 'FALSE or empty is allowed, so absence is not a failure. IFC4 names the property LoadBearing; the specification writes IsLoadBearing.' });
  }
  if (doc.code === 'ARK') {
    const cls = find(pages, /^Classification systems used/);
    add(6, 'Classification system Talo2000', cls, { elementTypes: ['IfcElement'], expected: 'Talo2000', checkable: 'manual', note: 'Classification references are not part of the element extraction; manual review.' });
    const cover = find(pages, /WallCovering|CeilingCovering|FloorCovering/);
    add(7, 'Surface materials (WallCovering / CeilingCovering / FloorCovering)', cover, { elementTypes: ['IfcSpace'], expected: 'Surface materials in text, per the attached materials workbook', checkable: 'manual',
      note: 'The workbook named in the specification (SurfaceMaterials_ARK_NordicLCA_Housing_Concrete_BuildingPermit.xlsx) is not in ACC.' });
  }
  if (doc.code === 'STRUC') {
    const table = find(pages, /^Classification and naming of building/);
    const names = [];
    for (const { lines } of pages) for (const l of lines) { const m = /^(\d{1,4}) ([A-Z_]+) (.+)$/.exec(l); if (m) names.push({ class: Number(m[1]), name: m[2], prefix: m[3].trim() }); }
    add(6, 'Element naming per the Tekla class / name table', table, { elementTypes: ['IfcBeam', 'IfcColumn', 'IfcSlab', 'IfcWall', 'IfcFooting', 'IfcMember', 'IfcRoof', 'IfcStair'], expected: `Name one of: ${names.map(n => n.name).join(', ')}`, names, checkable: 'automatic' });
    const asm = find(pages, /question mark \(\?\)/);
    add(7, 'Element assembly reference "?" until production', asm, { elementTypes: ['IfcElementAssembly'], expected: 'Pset_ElementAssemblyCommon.Reference = "?" (replaced at production phase)', checkable: 'automatic', informational: true });
  }
  if (doc.code === 'ELE' || doc.code === 'HVAC') {
    const comp = find(pages, /^FI_Komponen.* 01 Komponen/);
    add(4, 'Component identification (FI_Komponentti 01–05)', comp, { elementTypes: ['MEP components'], expected: 'FI_Komponentti: 01 Komponentin pääryhmä, 02 alaryhmä, 03 koodi, 04 yleisnimi, 05 yleistunnus populated',
      properties: ['01 Komponentin pääryhmä', '02 Komponentin alaryhmä', '03 Komponentin koodi', '04 Komponentin yleisnimi', '05 Komponentin yleistunnus'], checkable: 'automatic' });
    const sys = find(pages, /^FI_Järjestelmä 01 Järjestelmälaji/);
    add(5, 'System identification (FI_Järjestelmä 01–05)', sys, { elementTypes: ['IfcSystem'], expected: 'FI_Järjestelmä properties on systems', checkable: 'manual',
      note: 'System objects (IfcSystem) and their property sets are not part of the element extraction; components carry FI_Sijainti system names and codes only.' });
  }
  return reqs;
}
