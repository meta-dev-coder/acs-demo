/**
 * `node tools/pi-agnostic-fixture.mjs`
 *
 * Writes an isolated, NON-VTT test dataset for the project-agnosticism audit: "Harbourview Clinic", a fictional
 * two-storey clinic. It deliberately uses none of the Riverside / VTT conventions:
 *   - floor names "Ground Floor" / "First Floor" / "Roof" (ARC) and "00 Ground" / "01 First" (MEP);
 *   - model codes ARC / STR / MEP; disciplines Mechanical, Building Services, Structure;
 *   - P6-style activity IDs (A1010), document-number deliverable IDs (HC-ARC-DR-0101), TQ design inputs;
 *   - English property sets (Pset_DoorCommon, Pset_ManufacturerTypeInformation, HC_AssetData), materials on columns;
 *   - a specification with five requirements in plain English, an Excel equipment schedule with title rows and three
 *     worksheets in different layouts, a PDF schedule, and governance tables with different headers (RASCI, staff list).
 * Output: projects/project-intelligence/scenario/agnostic-harbourview/ (generated; safe to delete and regenerate).
 * Everything is fictional. Nothing is read from or written to ACC.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

const OUT = fileURLToPath(new URL('../projects/project-intelligence/scenario/agnostic-harbourview/', import.meta.url));
for (const d of ['models', 'documents', 'governance', 'registers']) mkdirSync(join(OUT, d), { recursive: true });

// ---------------------------------------------------------------- IFC writer (IFC4, extruded rectangles)
const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
const guid = s => { const h = createHash('sha256').update(s).digest(); let out = ''; for (let i = 0; i < 22; i += 1) out += B64[h[i] % 64]; return `${'0123'[h[22] % 4]}${out.slice(1)}`; };
const f = n => (Number.isInteger(n) ? `${n}.` : String(n));
const str = s => (s === null || s === undefined ? '$' : `'${String(s).replace(/'/g, "''")}'`);

function ifc({ file, project, storeys, elements }) {
  const lines = []; let n = 0;
  const add = text => { n += 1; lines.push(`#${n}=${text};`); return `#${n}`; };
  const pt = (x, y, z) => add(`IFCCARTESIANPOINT((${f(x)},${f(y)},${f(z)}))`);
  const dir = (x, y, z) => add(`IFCDIRECTION((${f(x)},${f(y)},${f(z)}))`);
  const origin = pt(0, 0, 0), zUp = dir(0, 0, 1), xDir = dir(1, 0, 0);
  const world = add(`IFCAXIS2PLACEMENT3D(${origin},${zUp},${xDir})`);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${world},$)`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const unit = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const units = add(`IFCUNITASSIGNMENT((${unit}))`);
  const proj = add(`IFCPROJECT('${guid(`${file}:project`)}',$,${str(project)},$,$,$,$,(${ctx}),${units})`);
  const sitePl = add(`IFCLOCALPLACEMENT($,${world})`);
  const site = add(`IFCSITE('${guid(`${file}:site`)}',$,'Site',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = add(`IFCLOCALPLACEMENT(${sitePl},${world})`);
  const bld = add(`IFCBUILDING('${guid(`${file}:building`)}',$,'Harbourview Clinic',$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  add(`IFCRELAGGREGATES('${guid(`${file}:agg1`)}',$,$,$,${proj},(${site}))`);
  add(`IFCRELAGGREGATES('${guid(`${file}:agg2`)}',$,$,$,${site},(${bld}))`);
  const st = new Map();
  for (const s of storeys) {
    const pl = add(`IFCLOCALPLACEMENT(${bldPl},${add(`IFCAXIS2PLACEMENT3D(${pt(0, 0, s.elevation)},$,$)`)})`);
    st.set(s.name, { id: add(`IFCBUILDINGSTOREY('${guid(`${file}:storey:${s.name}`)}',$,${str(s.name)},$,$,${pl},$,$,.ELEMENT.,${f(s.elevation)})`), pl, elevation: s.elevation, members: [] });
  }
  add(`IFCRELAGGREGATES('${guid(`${file}:agg3`)}',$,$,$,${bld},(${[...st.values()].map(s => s.id).join(',')}))`);
  const materials = new Map();
  for (const e of elements) {
    const s = st.get(e.storey);
    // Box from (x, y, z) relative to the storey, size (dx, dy, dz): a rectangle profile extruded upwards.
    const [x, y, z] = e.at, [dx, dy, dz] = e.size;
    const pos = add(`IFCAXIS2PLACEMENT3D(${pt(x + dx / 2, y + dy / 2, z)},${zUp},${xDir})`);
    const prof = add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${add(`IFCAXIS2PLACEMENT2D(${add('IFCCARTESIANPOINT((0.,0.))')},$)`)},${f(dx)},${f(dy)})`);
    const solid = add(`IFCEXTRUDEDAREASOLID(${prof},${add(`IFCAXIS2PLACEMENT3D(${origin},$,$)`)},${zUp},${f(dz)})`);
    const shape = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`);
    const pl = add(`IFCLOCALPLACEMENT(${s.pl},${pos})`);
    const g = `'${guid(`${file}:${e.name}`)}'`;
    const common = `${g},$,${str(e.name)},${str(e.description)},${str(e.objectType)},${pl},${shape},${str(e.tag)}`;
    const id = e.cls === 'IFCDOOR' ? add(`IFCDOOR(${common},2.1,0.9,.DOOR.,.SINGLE_SWING_LEFT.,$)`)
      : e.cls === 'IFCSPACE' ? add(`IFCSPACE(${g},$,${str(e.name)},$,${str(e.objectType)},${pl},${shape},${str(e.longName)},.ELEMENT.,.INTERNAL.,$)`)
        : add(`${e.cls}(${common},${e.predefined ?? '.NOTDEFINED.'})`);
    s.members.push(id);
    for (const [pset, props] of Object.entries(e.psets ?? {})) {
      const ps = Object.entries(props).map(([k, v]) => add(`IFCPROPERTYSINGLEVALUE(${str(k)},$,${typeof v === 'number' ? `IFCREAL(${f(v)})` : typeof v === 'boolean' ? `IFCBOOLEAN(.${v ? 'T' : 'F'}.)` : `IFCLABEL(${str(v)})`},$)`));
      const set = add(`IFCPROPERTYSET('${guid(`${file}:${e.name}:${pset}`)}',$,${str(pset)},$,(${ps.join(',')}))`);
      add(`IFCRELDEFINESBYPROPERTIES('${guid(`${file}:${e.name}:${pset}:rel`)}',$,$,$,(${id}),${set})`);
    }
    if (e.material) {
      if (!materials.has(e.material)) materials.set(e.material, { mat: add(`IFCMATERIAL(${str(e.material)},$,'Concrete')`), els: [] });
      materials.get(e.material).els.push(id);
    }
  }
  for (const [name, m] of materials) add(`IFCRELASSOCIATESMATERIAL('${guid(`${file}:mat:${name}`)}',$,$,$,(${m.els.join(',')}),${m.mat})`);
  for (const [name, s] of st) if (s.members.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE('${guid(`${file}:contained:${name}`)}',$,$,$,(${s.members.join(',')}),${s.id})`);
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');\nFILE_NAME('${file}','2026-11-20T10:00:00',('Fictional'),('Harbourview test'),'','pi-agnostic-fixture','');\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n${lines.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

const ARC_STOREYS = [{ name: 'Ground Floor', elevation: 0 }, { name: 'First Floor', elevation: 4.2 }, { name: 'Roof', elevation: 8.4 }];
const MEP_STOREYS = [{ name: '00 Ground', elevation: 0 }, { name: '01 First', elevation: 4.2 }];
const models = {
  'HC-ARC-M3-0001.ifc': ifc({ file: 'HC-ARC-M3-0001.ifc', project: 'Harbourview Clinic', storeys: ARC_STOREYS, elements: [
    { cls: 'IFCSPACE', name: 'G.01', longName: 'Reception', storey: 'Ground Floor', at: [0, 0, 0], size: [5, 4, 3], objectType: 'Room' },
    { cls: 'IFCSPACE', name: 'G.02', longName: 'Consulting room 1', storey: 'Ground Floor', at: [5, 0, 0], size: [5, 4, 3], objectType: 'Room' },
    { cls: 'IFCSPACE', name: null, longName: null, storey: 'Ground Floor', at: [0, 4, 0], size: [10, 2, 3] },
    { cls: 'IFCSPACE', name: 'F.01', longName: 'Plant room', storey: 'First Floor', at: [0, 0, 0], size: [10, 6, 3], objectType: 'Room' },
    { cls: 'IFCDOOR', name: 'D-G01', objectType: 'Fire door FD60', storey: 'Ground Floor', at: [4.9, 1, 0], size: [0.1, 0.9, 2.1], psets: { Pset_DoorCommon: { FireRating: 'FD60', IsExternal: false } } },
    { cls: 'IFCDOOR', name: 'D-G02', objectType: 'Fire door FD30', storey: 'Ground Floor', at: [4.9, 2.5, 0], size: [0.1, 0.9, 2.1], psets: { Pset_DoorCommon: { IsExternal: false } } },
    { cls: 'IFCDOOR', name: 'D-G03', objectType: 'Internal door', storey: 'Ground Floor', at: [2, 3.9, 0], size: [0.9, 0.1, 2.1], psets: { Pset_DoorCommon: { IsExternal: false } } },
    { cls: 'IFCWALL', name: 'Wall 01', storey: 'Ground Floor', at: [4.9, 0, 0], size: [0.1, 4, 3], predefined: '.PARTITIONING.' },
  ] }),
  'HC-STR-M3-0001.ifc': ifc({ file: 'HC-STR-M3-0001.ifc', project: 'Harbourview Clinic', storeys: ARC_STOREYS, elements: [
    { cls: 'IFCCOLUMN', name: 'C1', storey: 'Ground Floor', at: [-0.2, -0.2, 0], size: [0.4, 0.4, 4.2], material: 'C32/40', predefined: '.COLUMN.' },
    { cls: 'IFCCOLUMN', name: 'C2', storey: 'Ground Floor', at: [9.8, -0.2, 0], size: [0.4, 0.4, 4.2], predefined: '.COLUMN.' },
    { cls: 'IFCBEAM', name: 'B1', storey: 'Ground Floor', at: [0, -0.15, 3.7], size: [10, 0.3, 0.5], material: 'C32/40', predefined: '.BEAM.' },
    { cls: 'IFCSLAB', name: 'S1', storey: 'First Floor', at: [-0.2, -0.2, -0.25], size: [10.4, 6.4, 0.25], predefined: '.FLOOR.' },
  ] }),
  'HC-MEP-M3-0001.ifc': ifc({ file: 'HC-MEP-M3-0001.ifc', project: 'Harbourview Clinic', storeys: MEP_STOREYS, elements: [
    // Supply duct running north–south, crossing beam B1 (a real penetration, no opening modelled).
    { cls: 'IFCDUCTSEGMENT', name: 'SA duct 400x300', storey: '00 Ground', at: [4.8, -1, 3.75], size: [0.4, 6, 0.3], psets: { HC_Services: { System: 'Supply air' } } },
    // A pipe that passes through column C1.
    { cls: 'IFCPIPESEGMENT', name: 'LTHW flow 54', storey: '00 Ground', at: [0.1, -1, 3.0], size: [0.06, 3, 0.06], psets: { HC_Services: { System: 'Heating' } } },
    // A cable tray crossing the duct.
    { cls: 'IFCCABLECARRIERSEGMENT', name: 'Tray 300', storey: '00 Ground', at: [2, 1.5, 3.8], size: [6, 0.3, 0.1], psets: { HC_Services: { System: 'Containment' } } },
    // A sprinkler main crossing the tray.
    { cls: 'IFCPIPESEGMENT', name: 'Sprinkler main 65', storey: '00 Ground', at: [3, 0, 3.82], size: [0.08, 4, 0.08], predefined: '.RIGIDSEGMENT.', psets: { HC_Services: { System: 'Sprinkler' } } },
    { cls: 'IFCELECTRICDISTRIBUTIONBOARD', name: 'DB-G1', tag: 'DB-G1', storey: '00 Ground', at: [8, 5, 0.5], size: [0.6, 0.25, 1.2], psets: { HC_AssetData: { AssetID: 'EL-0001' } } },
    { cls: 'IFCELECTRICDISTRIBUTIONBOARD', name: 'DB-G2', tag: 'DB-G2', storey: '00 Ground', at: [8.8, 5, 0.5], size: [0.6, 0.25, 1.2], psets: { HC_AssetData: { AssetID: 'EL-0001' } } },
    { cls: 'IFCELECTRICDISTRIBUTIONBOARD', name: 'DB-F1', tag: 'DB-F1', storey: '01 First', at: [8, 5, 0.5], size: [0.6, 0.25, 1.2] },
    { cls: 'IFCUNITARYEQUIPMENT', name: 'AHU-01', tag: 'AHU-01', storey: '01 First', at: [1, 1, 0.2], size: [3, 1.2, 1.6], psets: { Pset_ManufacturerTypeInformation: { Manufacturer: 'Northwind Air', ModelLabel: 'NW-AHU-12' } } },
    { cls: 'IFCUNITARYEQUIPMENT', name: 'AHU-02', tag: 'AHU-02', storey: '01 First', at: [5, 1, 0.2], size: [3, 1.2, 1.6], psets: { Pset_ManufacturerTypeInformation: { ModelLabel: 'NW-AHU-08' } } },
    { cls: 'IFCPUMP', name: 'P-01', tag: 'P-01', storey: '01 First', at: [1, 4, 0.2], size: [0.5, 0.5, 0.6], psets: { Pset_ManufacturerTypeInformation: { Manufacturer: 'Fluxo' } } },
    { cls: 'IFCDAMPER', name: 'FD-01', tag: 'FD-01', storey: '00 Ground', at: [4.8, 3, 3.75], size: [0.4, 0.2, 0.3], predefined: '.FIREDAMPER.' },
  ] }),
};
for (const [name, text] of Object.entries(models)) writeFileSync(join(OUT, 'models', name), text);

// ---------------------------------------------------------------- specification (PDF + DOCX-free text)
const pdf = (file, write) => new Promise(resolve => { const d = new PDFDocument({ size: 'A4', margin: 50 }); const parts = []; d.on('data', c => parts.push(c)); d.on('end', () => { writeFileSync(file, Buffer.concat(parts)); resolve(); }); write(d); d.end(); });
const SPEC = [
  'Harbourview Clinic - BIM Model Requirements, Revision B (fictional test document)',
  '1. Exchange format: all models shall be delivered as IFC 4 (Reference View).',
  '2. Storeys: Ground Floor at 0.000 m; First Floor at +4.200 m; Roof at +8.400 m.',
  '3. Coordinates: British National Grid (EPSG:27700); project base point E 530000.000, N 180000.000.',
  'R1. Every fire-rated door must have a fire resistance rating (Pset_DoorCommon.FireRating).',
  'R2. Every electrical panel must have a unique asset identifier (HC_AssetData.AssetID).',
  'R3. All mechanical equipment must have manufacturer information (Pset_ManufacturerTypeInformation.Manufacturer).',
  'R4. All rooms must have a room number (IfcSpace Name).',
  'R5. All structural columns must have a material classification.',
  'R6. Fire dampers shall be accessible for inspection (manual verification on site).',
];
await pdf(join(OUT, 'documents', 'HC-BIM-Requirements-RevB.pdf'), d => { for (const l of SPEC) { d.fontSize(11).text(l); d.moveDown(0.5); } });
writeFileSync(join(OUT, 'documents', 'HC-BIM-Requirements-RevB.txt'), `${SPEC.join('\n\n')}\n`);

// ---------------------------------------------------------------- equipment schedules
const wb = new ExcelJS.Workbook();
const sheet = (name, title, header, rows) => { const s = wb.addWorksheet(name); s.addRow([title]); s.addRow([]); s.addRow(header); for (const r of rows) s.addRow(r); };
sheet('AHUs', 'Harbourview Clinic - Air Handling Unit Schedule (Rev C)', ['Tag', 'Description', 'Manufacturer', 'Model', 'Supply Air (l/s)', 'Fan Motor (kW)', 'Electrical Supply', 'Location'], [
  ['AHU-01', 'Supply/extract AHU, plate HX', 'Northwind Air', 'NW-AHU-12', 1200, 5.5, '400V/3ph/50Hz', 'First Floor plant room F.01'],
  ['AHU-02', 'Supply AHU, theatres', '', 'NW-AHU-08', 800, '', '400V/3ph/50Hz', 'First Floor plant room F.01']]);
sheet('Pumps', 'Pump schedule', ['Equipment Ref', 'Service', 'Duty (l/s)', 'Head (kPa)', 'Rated Power', 'Volts/Ph/Hz'], [
  ['P-01', 'LTHW primary', 2.4, 120, '1.1 kW', '230/1/50'], ['P-02', 'LTHW secondary', 1.8, 90, '', '230/1/50']]);
sheet('Fire dampers', 'Fire damper schedule', ['Ref', 'Size (mm)', 'Rating', 'Actuator', 'Location'], [['FD-01', '400x300', 'E60', 'Fusible link (no power)', 'Ground Floor corridor']]);
await wb.xlsx.writeFile(join(OUT, 'documents', 'HC-Mechanical-Equipment-Schedule-RevC.xlsx'));
writeFileSync(join(OUT, 'documents', 'HC-Electrical-Panel-Schedule.csv'), 'Panel ID,Rating (A),Fed From,Room,Asset Tag\nDB-G1,100,MSB,G.02,EL-0001\nDB-G2,63,MSB,G.02,EL-0001\nDB-F1,63,DB-G1,F.01,\n');
await pdf(join(OUT, 'documents', 'HC-AHU-Schedule.pdf'), d => { d.fontSize(10).text('Air Handling Unit Schedule'); for (const l of ['AHU-01 Supply/extract AHU  Northwind Air NW-AHU-12  Supply air 1200 l/s  Motor 5.5 kW  400V/3ph', 'AHU-02 Supply AHU theatres  NW-AHU-08  Supply air 800 l/s  Motor  kW  400V/3ph']) d.text(l); });

// ---------------------------------------------------------------- governance (different headers and terminology)
const csv = (file, rows) => writeFileSync(join(OUT, 'governance', file), `${rows.map(r => r.map(v => (/[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\n')}\n`);
csv('HC-Team-Directory.csv', [['Staff No.', 'Full Name', 'Position', 'Department', 'Email'],
  ['S-101', 'Test person A', 'Building services engineer', 'Services', 'a@harbourview.test'], ['S-102', 'Test person B', 'Structural engineer', 'Structures', 'b@harbourview.test'],
  ['S-103', 'Test person C', 'Lead architect', 'Architecture', 'c@harbourview.test'], ['S-104', 'Test person D', 'Project director', 'Management', 'd@harbourview.test']]);
csv('HC-RASCI.csv', [['Deliverable', 'Lead (R)', 'Sign-off (A)', 'Support (S)', 'Consult (C)', 'Inform (I)'],
  ['HC-MEP-SCH-0001', 'Building services engineer', 'Project director', 'Commissioning manager', 'Lead architect', 'Facilities manager'],
  ['HC-ARC-DR-0101', 'Lead architect', 'Project director', '', 'Building services engineer', '']]);
csv('HC-Information-Exchange.csv', [['Exchange Ref', 'Information', 'Supplier', 'Receiver', 'Supplied Item', 'Receiving Item', 'Date Required'],
  ['IX-01', 'AHU electrical loads', 'Building services engineer', 'Electrical designer', 'HC-MEP-SCH-0001', 'TQ-007', '2027-02-01']]);
csv('HC-Escalation.csv', [['Situation', 'First Point of Contact', 'Escalate To', 'Trigger'], ['Late design information', 'Supplier role', 'Project director', 'Two weeks overdue']]);
csv('HC-Org-Chart.csv', [['Position', 'Line Manager', 'Reporting Type'], ['Building services engineer', 'Project director', 'Technical'], ['Structural engineer', 'Project director', 'Technical']]);

// ---------------------------------------------------------------- registers: a native P6 export and the template shape with P6 IDs
writeFileSync(join(OUT, 'registers', 'HC-P6-export.csv'), 'Activity ID,Activity Name,Original Duration,Start,Finish,Predecessors,WBS\nA1010,Install AHU-01 and AHU-02,5,2027-03-01,2027-03-05,,HC.MEP.L1\nA1020,First fix ductwork Ground Floor,10,2027-03-08,2027-03-19,A1010,HC.MEP.L0\n');
writeFileSync(join(OUT, 'registers', 'HC-schedule-template-shape.csv'), 'Activity ID,Activity,Discipline,Level / zone,Planned start,Duration (days),Responsible team\nA1010,Install AHU-01 and AHU-02,Mechanical,First Floor,2027-03-01,5,Services contractor\nA1020,First fix ductwork Ground Floor,Mechanical,Ground Floor,2027-03-08,10,Services contractor\n');
writeFileSync(join(OUT, 'registers', 'HC-schedule-reshaped-ids.csv'), 'Activity ID,Activity,Discipline,Level / zone,Planned start,Duration (days),Responsible team,Predecessors\nHC-1010,Install AHU-01 and AHU-02,Mechanical,First Floor,2027-03-01,5,Services contractor,\nHC-1020,First fix ductwork Ground Floor,Mechanical,Ground Floor,2027-03-08,10,Services contractor,HC-1010\n');
writeFileSync(join(OUT, 'registers', 'HC-MIDP.csv'), 'Deliverable ID,Deliverable,Discipline,Type,Contractual due date,Site need date,Acceptance status,Responsible team\nHC-MEP-SCH-0001,Mechanical equipment schedule,Mechanical,Schedule,2027-02-01,2027-02-20,Submitted,Services\nHC-ARC-DR-0101,Ground floor GA plan,Architecture,Drawing,2027-01-15,2027-02-15,Accepted,Architecture\n');
writeFileSync(join(OUT, 'registers', 'HC-Activity-Prerequisites.csv'), 'Mapping ID,Activity ID,Prerequisite type,Prerequisite ID,Release gate,Release condition\nMP-1,HC-1010,deliverable,HC-MEP-SCH-0001,Mandatory,Equipment schedule accepted\nMP-2,HC-1020,deliverable,HC-ARC-DR-0101,Mandatory,GA plan accepted\n');
// Phase 2.4: activity links in the client's own shape, referencing the P6 activity IDs (no reshaping to a template).
writeFileSync(join(OUT, 'registers', 'HC-Activity-Links.csv'), 'Link Ref,Task ID,Needs (type),Needs (ref),Gate,Notes\nL-01,A1010,Deliverable,HC-MEP-SCH-0001,Mandatory,AHU schedule accepted before installation\nL-02,A1020,Deliverable,HC-ARC-DR-0101,Mandatory,GA plan accepted before first fix\n');
console.log(`written to ${OUT}`);
