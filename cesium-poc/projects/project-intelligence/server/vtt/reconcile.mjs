/**
 * Phase 2.2: the VTT-reconciled demonstration dataset, built from the engineering inventory (tools/pi-vtt-extract.mjs)
 * and the original Riverside registers (which stay unchanged as the regression fixture).
 *
 * Principle: simulate the construction project and its workflows, not the building's engineering facts.
 *   - Engineering facts (storeys, components, GlobalIds, ratings, document contents, ACC file identities, model findings,
 *     geometric intersections) are LOOKED UP in the inventory here, never typed in.
 *   - Workflow facts the dataset does not contain (planned dates, durations, owners, purchase orders, delivery status,
 *     review decisions, severities, target dates) are simulated and marked so, field by field.
 *
 * Output: { registers: {registerId: rows[]}, fileMappings, report: rows[], summary, evidence } — see writeReconciled().
 */
import { SAMPLE_ROWS } from '../../scenario/riverside.mjs';

const SIM = 'SIMULATED_WORKFLOW', IFC = 'VTT_SOURCE', DOC = 'VTT_DOCUMENT', ACC = 'LIVE_ACC', CALC = 'COMPUTED_FINDING', UNK = 'UNKNOWN';
const fp = obj => Object.entries(obj).map(([k, v]) => `${k}:${v}`).join('; ');
const CLASS = { vtt: 'Supported by VTT information', acc: 'Supported by ACC metadata', derived: 'Derived from model or document analysis', sim: 'Simulated workflow record',
  inconsistent: 'Inconsistent with source data', unverified: 'Unverified (evidence unavailable)' };

export function buildReconciled(E) {
  const C = E.components;
  const src = name => E.sources.find(s => s.fileName === name);
  const model = code => E.models[code];
  const accRef = name => { const s = src(name); return s ? `ACC ${s.fileName} V${s.accVersion} (${s.accItemId})` : `ACC ${name} (not found)`; };
  const count = (m, classes, storey, pred = () => true) => C.filter(c => c.model === m && classes.includes(c.ifcClass) && (!storey || c.storey === storey) && pred(c)).length;
  const guids = (m, classes, storey, pred = () => true) => C.filter(c => c.model === m && classes.includes(c.ifcClass) && (!storey || c.storey === storey) && pred(c)).map(c => c.globalId);
  const check = id => E.checks.find(c => c.checkId === id);
  const device = id => E.schedules.flatMap(s => s.devices.map(d => ({ ...d, fileName: s.fileName }))).find(d => d.deviceId === id);
  const PLUMB = /^(KV|LV|JV|SV|KL|J-LVI-03-03)\b/;
  const plumbing = c => PLUMB.test(c.systems[0] ?? '');
  const report = [];
  const rep = (register, recordId, existing, actual, discrepancy, correction, evidence, classification) => report.push({ register, recordId, existingValue: existing, actualSource: actual, discrepancy, correction, evidence, classification });

  // ------------------------------------------------------------------ 01 schedule
  const EL = 'Electrical package manager', ME = 'Mechanical package manager', INT = 'Interiors package manager', FIN = 'Finishes package manager', PL = 'Plumbing package manager', FP = 'Fire protection package manager', FA = 'Façade package manager';
  const cov = (m, classes, storey, label, pred) => { const n = count(m, classes, storey, pred); return n ? `${m} ${storey}: ${n} ${label} (${model(m).fileName} V${model(m).versionNumber})` : `No ${label} in ${m} on ${storey}`; };
  const NOSPRINK = 'Not modelled: the VTT dataset has no sprinkler model (Fire Protection folders in ACC hold only placeholder notes; no IFC element is in a sprinkler system).';
  const S = [
    ['ACT-101', 'Level_01 internal partition walls', 'Architecture', 'Level_01', 'Installation', '2026-12-14', 4, 'Interiors', INT, [], cov('ARK', ['IfcWall'], 'Level_01', 'walls')],
    ['ACT-102', 'Level_01 domestic water and drainage pipework', 'Plumbing', 'Level_01', 'First fix', '2026-12-14', 5, 'Plumbing', PL, [], cov('HVAC', ['IfcPipeSegment'], 'Level_01', 'water / drainage pipe segments (KV, LV, JV, SV systems)', plumbing)],
    ['ACT-103', 'Level_01 electrical first fix (cable carriers and outlets)', 'Electrical', 'Level_01', 'First fix', '2026-12-15', 4, 'Electrical', EL, [], cov('ELE', ['IfcCableCarrierSegment', 'IfcCableCarrierFitting', 'IfcOutlet'], 'Level_01', 'cable carriers and outlets')],
    ['ACT-104', 'Level_02 cable trays and suspension rails', 'Electrical', 'Level_02', 'Installation', '2026-12-14', 2, 'Electrical', EL, [], cov('ELE', ['IfcCableCarrierSegment', 'IfcCableCarrierFitting'], 'Level_02', 'cable carrier segments and fittings')],
    ['ACT-105', 'Level_02 electrical installation (distribution boards and lighting)', 'Electrical', 'Level_02', 'Installation', '2026-12-16', 5, 'Electrical', EL, ['ACT-104'], cov('ELE', ['IfcElectricDistributionBoard', 'IfcLightFixture', 'IfcOutlet'], 'Level_02', 'boards, light fixtures and outlets')],
    ['ACT-106', 'Level_02 ventilation ductwork and cooled beams', 'HVAC', 'Level_02', 'Installation', '2026-12-17', 5, 'Mechanical (HVAC)', ME, [], cov('HVAC', ['IfcDuctSegment', 'IfcDuctFitting', 'IfcCooledBeam', 'IfcAirTerminal'], 'Level_02', 'ducts, fittings, cooled beams and air terminals')],
    ['ACT-107', 'Level_02 sprinkler pipework', 'Fire Protection', 'Level_02', 'First fix', '2026-12-16', 4, 'Fire Protection', FP, [], NOSPRINK],
    ['ACT-108', 'Level_02 domestic water and drainage pipework', 'Plumbing', 'Level_02', 'First fix', '2026-12-16', 4, 'Plumbing', PL, [], cov('HVAC', ['IfcPipeSegment'], 'Level_02', 'water / drainage pipe segments', plumbing)],
    ['ACT-109', 'Level_03 internal partition walls', 'Architecture', 'Level_03', 'Installation', '2026-12-18', 5, 'Interiors', INT, [], cov('ARK', ['IfcWall'], 'Level_03', 'walls')],
    ['ACT-110', 'Level_02 ceiling closure', 'Architecture', 'Level_02', 'Close-up', '2026-12-21', 3, 'Interiors', INT, ['ACT-105', 'ACT-106', 'ACT-108'], cov('ARK', ['IfcCovering'], 'Level_02', 'ceiling coverings', c => c.predefinedType === 'CEILING'), { milestone: 'Yes' }],
    ['ACT-111', 'Level_01 ceilings', 'Architecture', 'Level_01', 'Close-up', '2026-12-21', 3, 'Interiors', INT, ['ACT-101'], cov('ARK', ['IfcCovering'], 'Level_01', 'ceiling coverings', c => c.predefinedType === 'CEILING')],
    ['ACT-112', 'Level_01 painting', 'Architecture', 'Level_01', 'Finishes', '2026-12-22', 4, 'Finishes', FIN, ['ACT-111'], 'Not modelled: surface finishes are not separate IFC elements; the surface-materials workbook named in the ARK specification is not in ACC.'],
    ['ACT-113', 'Level_03 electrical first fix', 'Electrical', 'Level_03', 'First fix', '2027-01-04', 5, 'Electrical', EL, [], cov('ELE', ['IfcCableCarrierSegment', 'IfcCableCarrierFitting', 'IfcOutlet'], 'Level_03', 'cable carriers and outlets')],
    ['ACT-114', 'Level_03 sprinkler pipework', 'Fire Protection', 'Level_03', 'First fix', '2027-01-05', 4, 'Fire Protection', FP, [], NOSPRINK],
    ['ACT-115', 'Level_03 ventilation ductwork', 'HVAC', 'Level_03', 'Installation', '2027-01-06', 5, 'Mechanical (HVAC)', ME, [], cov('HVAC', ['IfcDuctSegment', 'IfcDuctFitting'], 'Level_03', 'ducts and fittings')],
    ['ACT-116', 'Level_05 air handling units (technical room TEKN.IV)', 'HVAC', 'Level_05', 'Installation', '2027-01-07', 4, 'Mechanical (HVAC)', ME, [], cov('HVAC', ['IfcFan', 'IfcCoil', 'IfcFilter'], 'Level_05', 'AHU fans, coils and filters')],
    ['ACT-117', 'Level_04 sprinkler pipework', 'Fire Protection', 'Level_04', 'First fix', '2027-01-11', 4, 'Fire Protection', FP, [], NOSPRINK],
    ['ACT-118', 'Level_04 electrical first fix', 'Electrical', 'Level_04', 'First fix', '2027-01-12', 5, 'Electrical', EL, [], cov('ELE', ['IfcCableCarrierSegment', 'IfcCableCarrierFitting', 'IfcOutlet'], 'Level_04', 'cable carriers and outlets')],
    ['ACT-119', 'Level_04 internal partition walls', 'Architecture', 'Level_04', 'Installation', '2027-01-13', 5, 'Interiors', INT, [], cov('ARK', ['IfcWall'], 'Level_04', 'walls')],
    ['ACT-120', 'Level_05 windows and curtain wall', 'Architecture', 'Level_05', 'Installation', '2027-01-14', 5, 'Façade', FA, [], cov('ARK', ['IfcWindow', 'IfcCurtainWall'], 'Level_05', 'windows and curtain walls')],
    ['ACT-121', 'Level_05 ventilation ductwork', 'HVAC', 'Level_05', 'Installation', '2027-01-18', 5, 'Mechanical (HVAC)', ME, ['ACT-116'], cov('HVAC', ['IfcDuctSegment', 'IfcDuctFitting'], 'Level_05', 'ducts and fittings')],
    ['ACT-122', 'Level_01 floor finishes', 'Architecture', 'Level_01', 'Finishes', '2027-01-19', 4, 'Finishes', FIN, ['ACT-112'], 'Not modelled: floor finishes are not separate IFC elements in the ARK model.'],
    ['ACT-123', 'Level_05 electrical first fix', 'Electrical', 'Level_05', 'First fix', '2027-01-20', 5, 'Electrical', EL, [], cov('ELE', ['IfcCableCarrierSegment', 'IfcCableCarrierFitting', 'IfcOutlet'], 'Level_05', 'cable carriers and outlets')],
    ['ACT-124', 'Level_04 ceilings', 'Architecture', 'Level_04', 'Close-up', '2027-01-21', 3, 'Interiors', INT, ['ACT-119'], cov('ARK', ['IfcCovering'], 'Level_04', 'ceiling coverings', c => c.predefinedType === 'CEILING')],
    ['ACT-125', 'Basement main switchboard and distribution boards', 'Electrical', 'Basement', 'Installation', '2026-12-15', 5, 'Electrical', EL, [], cov('ELE', ['IfcElectricDistributionBoard'], 'Basement', 'distribution boards (incl. PKE01 Pääkeskus, UPS)')],
  ];
  const schedule = S.map(([id, name, discipline, storey, activityType, plannedStart, durationDays, team, owner, predecessors, modelCoverage, extra = {}]) => ({
    id, name, discipline, storey, activityType, plannedStart, durationDays, team, owner, predecessors, milestone: 'No', ...extra, modelCoverage,
    recordProvenance: SIM, fieldProvenance: fp({ storey: IFC, modelCoverage: /^Not modelled/.test(modelCoverage) ? UNK : IFC, plannedStart: SIM, durationDays: SIM, owner: SIM, predecessors: SIM, name: 'SIMULATED_WORKFLOW (component types from VTT_SOURCE)' }),
    sourceRefs: /^Not modelled/.test(modelCoverage) ? 'No VTT source' : `IFC ${modelCoverage.split(':')[0]} storey correspondence (engineering.json)`,
  }));
  const original = Object.fromEntries(SAMPLE_ROWS.schedule.map(a => [a.id, a]));
  for (const a of schedule) {
    const o = original[a.id];
    if (!o) { rep('01 Construction Schedule', a.id, '—', a.modelCoverage, 'Not in the original schedule', 'Added: the actual basement holds the main switchboard PKE01 and UPS equipment', a.modelCoverage, CLASS.sim); continue; }
    const changed = [o.name !== a.name && `name "${o.name}" → "${a.name}"`, o.storey !== a.storey && `storey "${o.storey}" → "${a.storey}" (actual IFC storey)`, o.plannedStart !== a.plannedStart && `start ${o.plannedStart} → ${a.plannedStart}`,
      JSON.stringify(o.predecessors ?? []) !== JSON.stringify(a.predecessors) && `predecessors ${JSON.stringify(o.predecessors ?? [])} → ${JSON.stringify(a.predecessors)}`].filter(Boolean);
    const discrepancy = a.id === 'ACT-116' ? 'The device schedule locates the air handling units at "5.krs, TEKN.IV" (Level_05 technical room) and the IFC fans are on 05_Kerros; there is no roof plant.'
      : /^Not modelled: the VTT dataset has no sprinkler/.test(a.modelCoverage) ? 'Implied a sprinkler model; none exists in the VTT dataset.' : `Storey "${o.storey}" is not an IFC storey name.`;
    rep('01 Construction Schedule', a.id, `${o.name} · ${o.storey} · ${o.plannedStart}`, a.modelCoverage, discrepancy, changed.join('; ') || 'Storey reference only', a.sourceRefs, /^Not modelled/.test(a.modelCoverage) ? CLASS.unverified : CLASS.sim);
  }

  // ------------------------------------------------------------------ 02 MIDP
  const accDel = (id, title, discipline, type, fileName, acceptance, extra = {}) => {
    const s = src(fileName);
    return { id, title, discipline, type, documentNumber: null, intendedUse: extra.intendedUse ?? 'Construction', dueDate: extra.dueDate ?? '2026-12-01', siteNeedDate: extra.siteNeedDate ?? null,
      promisedDate: extra.promisedDate ?? null, acceptance, acceptedOn: extra.acceptedOn ?? null, acceptedBy: extra.acceptedOn ? 'Information manager' : null, team: extra.team ?? discipline, owner: extra.owner ?? null,
      expectedFileName: fileName, dependsOn: extra.dependsOn ?? [], deliverableSource: 'ACC document', accItemId: s?.accItemId ?? null, accFileName: s?.fileName ?? null, accVersion: s ? `V${s.accVersion}` : null,
      recordProvenance: ACC, fieldProvenance: fp({ accFileName: ACC, accItemId: ACC, accVersion: ACC, acceptance: acceptance === 'Unknown' ? UNK : SIM, dueDate: SIM, siteNeedDate: SIM, owner: SIM }), sourceRefs: accRef(fileName) };
  };
  const exp = (o, source = 'Expected – not in ACC', note = '') => ({ ...o, deliverableSource: source, accItemId: null, accFileName: null, accVersion: null, recordProvenance: SIM,
    fieldProvenance: fp({ title: SIM, documentNumber: SIM, acceptance: SIM, dueDate: SIM }), sourceRefs: note || 'No ACC file: 2D drawings are not part of the VTT dataset' });
  const O = Object.fromEntries(SAMPLE_ROWS.midp.map(d => [d.id, d]));
  const midp = [
    ...['DEL-011', 'DEL-012', 'DEL-013', 'DEL-014', 'DEL-015', 'DEL-021', 'DEL-022', 'DEL-024', 'DEL-027', 'DEL-028', 'DEL-031', 'DEL-032', 'DEL-043', 'DEL-044', 'DEL-051', 'DEL-052', 'DEL-053']
      .map(id => exp({ ...O[id], title: O[id].title.replace(/^Level (\d)/, 'Level_0$1') })),
    ...['DEL-023', 'DEL-034', 'DEL-041'].map(id => exp({ ...O[id], title: O[id].title.replace(/^Level (\d)/, 'Level_0$1') }, 'Simulated requirement', 'No sprinkler design exists in the VTT dataset; simulated requirement')),
    exp({ ...O['DEL-061'], title: 'Level_05 AHU technical room layout' }),
    accDel('DEL-025', 'Electrical IFC model (whole building), accepted for installation', 'Electrical', 'Model', 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc', 'Submitted',
      { dueDate: '2026-12-08', siteNeedDate: '2026-12-15', owner: 'Electrical BIM lead', team: 'Electrical BIM team', dependsOn: ['DI-003'], intendedUse: 'Coordination and installation' }),
    accDel('DEL-026', 'HVAC IFC model (whole building), accepted for installation', 'HVAC', 'Model', 'HVAC_NordicLCA_Office_Concrete_BuildingPermit.ifc', 'Submitted',
      { dueDate: '2026-12-08', siteNeedDate: '2026-12-17', promisedDate: '2026-12-14', owner: 'HVAC BIM lead', team: 'HVAC BIM team', intendedUse: 'Coordination and installation' }),
    accDel('DEL-081', 'Architectural IFC model (whole building)', 'Architecture', 'Model', 'ARK_NordicLCA_Office_Concrete_BuildingPermit_Revit.ifc', 'Accepted', { acceptedOn: '2026-11-24', intendedUse: 'Coordination' }),
    accDel('DEL-082', 'Structural IFC model (whole building)', 'Structural', 'Model', 'STRUC_NordicLCA_Office_Concrete_BuildingPermit.ifc', 'Accepted', { acceptedOn: '2026-11-24', intendedUse: 'Coordination' }),
    accDel('DEL-071', 'HVAC device schedule (HVAC 1100)', 'HVAC', 'Schedule', 'Office_concrete_HVAC_Device Schedule_20240611.pdf', 'Unknown', { siteNeedDate: '2027-01-07', owner: 'Mechanical design lead' }),
    accDel('DEL-072', 'Architecture BIM specification', 'Architecture', 'Specification', 'BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf', 'Unknown', { owner: 'BIM manager' }),
    accDel('DEL-073', 'Structural BIM specification', 'Structural', 'Specification', 'BIM_Specification_STRUC_NordicLCA_Office_Concrete_BuildingPermit.pdf', 'Unknown', { owner: 'BIM manager' }),
    accDel('DEL-074', 'Electrical BIM specification', 'Electrical', 'Specification', 'ELE_NordicLCA_Office_Concrete_BuildingPermit_BIM_Specification.pdf', 'Unknown', { owner: 'BIM manager' }),
    accDel('DEL-075', 'HVAC BIM specification', 'HVAC', 'Specification', 'HVAC_NordicLCA_Office_Concrete_BuildingPermit_BIM_Specification.pdf', 'Unknown', { owner: 'BIM manager' }),
    accDel('DEL-076', 'Ventilation network components (Ventilation 1300)', 'HVAC', 'Specification', 'Office_concrete_Ventilation_Network components_20240611.pdf', 'Unknown', { owner: 'Mechanical design lead' }),
    accDel('DEL-077', 'Domestic water network components (Domestic Water 1200)', 'Plumbing', 'Specification', 'Office_concrete_Domestic Water_Network components_20240611.pdf', 'Unknown', { owner: 'Plumbing design lead' }),
    accDel('DEL-078', 'HVAC materials by systems (HVAC 1400)', 'HVAC', 'Specification', 'Office_concrete_HVAC_Materials by systems_20240611.pdf', 'Unknown', { owner: 'Mechanical design lead' }),
    accDel('DEL-079', 'Materials and products workbook (ARK)', 'Architecture', 'Schedule', 'Materials_Office_Concrete_BuildingPermit.xlsx', 'Unknown', { owner: 'Architecture design lead' }),
    accDel('DEL-080', 'MEP standardisation guide', 'HVAC', 'Specification', '0_MEP_standardization_2024.pdf', 'Unknown', { owner: 'BIM manager' }),
  ];
  for (const o of SAMPLE_ROWS.midp) {
    const r = midp.find(d => d.id === o.id);
    if (o.id === 'DEL-033' || o.id === 'DEL-042') { rep('02 MIDP', o.id, `${o.title} · ${o.acceptance}`, o.id === 'DEL-033' ? accRef('HVAC_NordicLCA_Office_Concrete_BuildingPermit.ifc') : accRef('ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc'),
      'A level-specific model deliverable, but the VTT model is one whole-building IFC whose acceptance cannot differ by level.', `Merged into ${o.id === 'DEL-033' ? 'DEL-026' : 'DEL-025'}`, 'ACC inventory', CLASS.inconsistent); continue; }
    if (!r) continue;
    const accDoc = r.deliverableSource === 'ACC document';
    rep('02 MIDP', o.id, `${o.title} · ${o.acceptance}${o.expectedFileName ? ` · expects ${o.expectedFileName}` : ''}`, accDoc ? accRef(r.accFileName) : r.sourceRefs,
      accDoc ? (o.acceptance === 'Not submitted' ? 'Reported as not submitted, but the file exists in ACC (WIP, V1).' : o.type === 'Model' ? 'Level-specific; the actual model is whole-building.' : 'Matched to the actual ACC file.') : 'No corresponding ACC file (2D drawings are not in the VTT dataset).',
      accDoc ? `Linked to ACC item ${r.accItemId} ${r.accVersion}; acceptance ${r.acceptance}${r.acceptance === 'Unknown' ? ' (no approval information available)' : ' (simulated workflow)'}` : 'Kept as an expected deliverable, labelled not in ACC',
      r.sourceRefs, accDoc ? CLASS.acc : CLASS.sim);
  }
  for (const r of midp.filter(d => !O[d.id])) rep('02 MIDP', r.id, '—', accRef(r.accFileName), 'Actual ACC document not in the original MIDP', 'Added from the ACC inventory', r.sourceRefs, CLASS.acc);

  // ------------------------------------------------------------------ 03 reviews
  const reviews = SAMPLE_ROWS.reviews.map(r => ({ ...r, title: r.title.replace(/^Level (\d)/, 'Level_0$1'), approvalSource: 'Simulated', accItemId: null, accVersion: null,
    ...(r.id === 'RV-061' ? { title: 'Level_05 AHU technical room layout' } : {}),
    recordProvenance: SIM, fieldProvenance: fp({ status: SIM, reviewer: 'SIMULATED_WORKFLOW (role, not a person)', decidedOn: SIM, revision: 'SIMULATED_WORKFLOW (engineering revision, not an ACC version)' }),
    sourceRefs: 'Simulated review of an expected drawing; ACC review and approval data is not accessible (capability audit: Docs reviews refused for app access).' }));
  for (const r of reviews) rep('03 Document Review Register', r.id, `${r.documentNumber} ${r.revision} · ${SAMPLE_ROWS.reviews.find(x => x.id === r.id).status}`, 'ACC reviews API: refused for the app token (capability audit); no user-session audit yet',
    'Approval status is not from ACC.', 'Kept, marked "Approval source: Simulated"; revision identifiers are engineering revisions, not ACC versions', r.sourceRefs, CLASS.sim);

  // ------------------------------------------------------------------ 04 coordination issues
  const sel = E.clashes.selected;
  const pick = (rule, n) => sel.filter(s => s.rule === rule && s.storey === 'Level_02')[n];
  const ISSUES = [
    ['CL-042', pick('tray-duct', 0), 'Hard clash', 'High', 'ACT-105'], ['CL-043', pick('tray-pipe', 0), 'Hard clash', 'High', 'ACT-105'], ['CL-044', pick('ele-beam', 0), 'Design query', 'Medium', 'ACT-105'],
    ['CL-045', pick('duct-struct', 0), 'Design query', 'Medium', 'ACT-106'], ['CL-046', pick('tray-duct', 1), 'Hard clash', 'Medium', 'ACT-105'], ['CL-047', pick('tray-pipe', 1), 'Hard clash', 'Medium', 'ACT-108'],
  ].filter(x => x[1]);
  const nice = s => s.replace(/^G\d+-/, '').replace(/-/g, ' ');
  const issues = ISSUES.map(([id, f, type, severity, activityId]) => ({
    id, title: `${nice(f.a.name)} (${f.a.code}) vs ${f.b.name} (${f.b.code})${f.b.systems[0] ? ` · ${f.b.systems[0]}` : ''}`, type, severity, disciplines: f.responsible, storey: f.storey, status: 'Open', owner: 'BIM coordinator (SuperDNA)',
    sourceTool: 'SuperDNA geometric check (exact triangle intersection)', sourceIssueId: `${f.rule}:${f.a.globalId}:${f.b.globalId}`, elementGuids: [f.a.globalId, f.b.globalId],
    sourceRevisions: [`${f.a.code} V${f.a.versionNumber}`, `${f.b.code} V${f.b.versionNumber}`], evidenceStatus: 'Computed – unreviewed', findingCategory: f.category === 'verified_intersection' ? 'Verified geometric intersection' : 'Structural intersection (opening status not verifiable)',
    detectionMethod: `${f.evidence.method}; ${f.evidence.intersectingTrianglePairs ?? 0}${f.evidence.capped ? '+' : ''} intersecting triangle pairs; overlap extent ${f.evidence.overlapExtent?.map(v => `${Math.round(v * 1000)} mm`).join(' × ') ?? '—'}${f.evidence.openingStatus ? `; ${f.evidence.openingStatus}` : ''}`,
    clashPoint: f.point.join(', '), activityId,
    recordProvenance: CALC, fieldProvenance: fp({ elementGuids: IFC, findingCategory: CALC, clashPoint: CALC, status: 'COMPUTED_FINDING (unreviewed)', severity: SIM, owner: SIM, targetDate: SIM, activityId: 'SUGGESTED (same storey and trade)' }),
    sourceRefs: `IFC ${f.a.code} V${f.a.versionNumber} ${f.a.globalId}; IFC ${f.b.code} V${f.b.versionNumber} ${f.b.globalId}`,
  }));
  for (const o of SAMPLE_ROWS.issues) {
    const r = issues.find(i => i.id === o.id);
    rep('04 Coordination Issue Register', o.id, `${o.title} · ${o.storey} · ${o.evidenceStatus}`, r ? `${r.findingCategory}: ${r.elementGuids.join(' × ')}` : 'No corresponding geometry (no sprinkler model)',
      'Synthetic clash with no IFC element references, presented as a detected clash.', r ? `Replaced by a computed finding between actual elements (${r.title}); review status "Computed – unreviewed"; severity, owner and dates simulated` : 'Removed: the sprinkler main does not exist in the VTT models',
      r?.sourceRefs ?? '—', CLASS.inconsistent);
  }
  for (const r of issues.filter(i => !SAMPLE_ROWS.issues.some(o => o.id === i.id))) rep('04 Coordination Issue Register', r.id, '—', `${r.findingCategory}: ${r.elementGuids.join(' × ')}`, 'New', 'Added from the computed coordination check', r.sourceRefs, CLASS.derived);

  // ------------------------------------------------------------------ 05 procurement
  const boards2 = C.filter(c => c.ifcClass === 'IfcElectricDistributionBoard' && c.storey === 'Level_02' && c.deviceCode === 'RKE01');
  const trays2 = C.filter(c => c.model === 'ELE' && c.ifcClass === 'IfcCableCarrierSegment' && c.storey === 'Level_02');
  const traySizes = Object.entries(trays2.reduce((a, c) => { const k = c.dimensions.Koko ?? c.name; a[k] = (a[k] ?? 0) + (c.dimensions.Pituus ?? 0) / 1000; return a; }, {})).map(([k, v]) => `${k} ${Math.round(v)} m`).join(', ');
  const ahus = E.scheduleMatches.filter(m => m.status === 'matched');
  const ahuRatings = ahus.map(m => { const d = device(m.deviceId); const af = d?.parameters.find(p => p.kind === 'air_flow' && p.value); return `${m.deviceId}: ${af ? `${af.label} ${af.value} ${af.unit}` : 'air flow not stated'}`; }).join('; ');
  const pke = C.filter(c => c.ifcClass === 'IfcElectricDistributionBoard' && c.storey === 'Basement' && ['PKE01', 'UPS01', 'UPS02'].includes(c.deviceCode));
  const ducts3 = count('HVAC', ['IfcDuctSegment', 'IfcDuctFitting'], 'Level_03'), dampers3 = count('HVAC', ['IfcDamper'], 'Level_03');
  const win5 = C.filter(c => c.model === 'ARK' && ['IfcWindow', 'IfcCurtainWall'].includes(c.ifcClass) && c.storey === 'Level_05');
  const po = (o, x) => ({ ...SAMPLE_ROWS.procurement.find(p => p.id === o) ?? {}, id: o, ...x });
  const procurement = [
    po('PO-101', { item: `Level_02 distribution boards RKE01 × ${boards2.length} (${boards2[0]?.description ?? ''})`, equipmentId: 'RKE01 (device code shared by all four; unique code is a placeholder)', ifcGlobalIds: boards2.map(c => c.globalId),
      equipmentType: 'IfcElectricDistributionBoard', technicalRating: `${boards2[0]?.technical?.Jännite ?? '?'} V, ${boards2[0]?.technical?.['Vaiheiden lukumäärä'] ?? '?'}-phase; nominal current not stated (Nimellisvirta 0 in the model)`,
      sourceDocument: `${model('ELE').fileName} V${model('ELE').versionNumber}`, storey: 'Level_02', activityId: 'ACT-105', supplier: 'Switchboard supplier (simulated)', recordProvenance: IFC }),
    po('PO-102', { item: `Level_02 cable carriers: ${traySizes}`, equipmentId: null, ifcGlobalIds: trays2.slice(0, 40).map(c => c.globalId), equipmentType: 'IfcCableCarrierSegment', technicalRating: `${trays2.length} segments; lengths summed from FI_Geometria.Pituus`,
      sourceDocument: `${model('ELE').fileName} V${model('ELE').versionNumber}`, storey: 'Level_02', activityId: 'ACT-104', supplier: 'Containment supplier (simulated)', recordProvenance: IFC }),
    po('PO-103', { item: `Air handling units ${ahus.map(m => m.deviceId.replace('G3 ', '')).join(', ')} (Level_05 TEKN.IV)`, equipmentId: ahus.map(m => m.deviceId).join('; '), ifcGlobalIds: ahus.map(m => m.candidates[0].globalId),
      equipmentType: 'Supply / exhaust air handling unit (HVAC 1100 "Tuloilmakone"; IFC IfcFan)', technicalRating: `${ahuRatings}; electrical input power not stated in the schedule`, sourceDocument: 'Office_concrete_HVAC_Device Schedule_20240611.pdf V1',
      storey: 'Level_05', activityId: 'ACT-116', status: 'Ordered', forecastDelivery: '2027-01-05', deliveredOn: null, requiredOnSite: '2027-01-07', supplier: 'AHU supplier (simulated)', recordProvenance: DOC }),
    po('PO-104', { item: `Level_03 ventilation ducts, fittings and dampers (${ducts3} ducts / fittings, ${dampers3} dampers in the HVAC model)`, equipmentType: 'IfcDuctSegment / IfcDuctFitting / IfcDamper', ifcGlobalIds: [],
      technicalRating: 'Quantities from the HVAC IFC; sizes per element', sourceDocument: `${model('HVAC').fileName} V${model('HVAC').versionNumber}`, storey: 'Level_03', activityId: 'ACT-115', supplier: 'Ductwork supplier (simulated)', recordProvenance: IFC }),
    po('PO-105', { item: 'Level_02 sprinkler pipe and fittings (unverified: no sprinkler model or schedule in the VTT dataset)', equipmentType: null, ifcGlobalIds: [], technicalRating: null, sourceDocument: null, storey: 'Level_02', activityId: 'ACT-107', recordProvenance: SIM }),
    po('PO-108', { item: `Level_05 windows and curtain wall units (${win5.length} in the ARK model)`, ifcGlobalIds: win5.slice(0, 40).map(c => c.globalId), equipmentType: 'IfcWindow / IfcCurtainWall',
      technicalRating: null, sourceDocument: `${model('ARK').fileName} V${model('ARK').versionNumber}`, storey: 'Level_05', activityId: 'ACT-120', supplier: 'Glazing supplier (simulated)', recordProvenance: IFC }),
    { id: 'PO-106', item: `Basement main switchboard PKE01 and UPS (${pke.map(c => `${c.deviceCode} ${c.description}`).join('; ')})`, equipmentId: [...new Set(pke.map(c => c.deviceCode))].join(', '), ifcGlobalIds: pke.map(c => c.globalId),
      equipmentType: 'IfcElectricDistributionBoard', technicalRating: 'Ratings not stated in the model', sourceDocument: `${model('ELE').fileName} V${model('ELE').versionNumber}`, storey: 'Basement', activityId: 'ACT-125',
      supplier: 'Switchboard supplier (simulated)', status: 'In transit', submittal: 'Approved', requiredOnSite: '2026-12-15', forecastDelivery: '2026-12-11', owner: 'Procurement lead', recordProvenance: IFC },
  ].map(p => ({ ...p, fieldProvenance: fp({ item: p.recordProvenance === SIM ? SIM : p.recordProvenance, ifcGlobalIds: p.ifcGlobalIds?.length ? IFC : UNK, technicalRating: p.technicalRating ? (p.recordProvenance === DOC ? DOC : IFC) : UNK,
    id: 'SIMULATED_WORKFLOW (purchase order number)', supplier: SIM, status: SIM, forecastDelivery: SIM, deliveredOn: SIM, owner: SIM }), sourceRefs: p.sourceDocument ? `${p.sourceDocument}${p.ifcGlobalIds?.length ? `; ${p.ifcGlobalIds.length} GlobalIds` : ''}` : 'No VTT source' }));
  for (const p of procurement) {
    const o = SAMPLE_ROWS.procurement.find(x => x.id === p.id);
    rep('05 Procurement Register', p.id, o ? o.item : '—', p.sourceRefs, !o ? 'New: actual equipment not in the original register' : p.recordProvenance === SIM ? 'Equipment not in any VTT model or schedule' : 'Generic item, not linked to actual equipment',
      p.recordProvenance === SIM ? 'Kept, labelled unverified (no VTT source)' : 'Linked to actual equipment; PO number, supplier, dates and status simulated', p.sourceRefs, p.recordProvenance === SIM ? CLASS.unverified : p.recordProvenance === DOC ? CLASS.vtt : CLASS.vtt);
  }

  // ------------------------------------------------------------------ 06 design inputs
  const hv = E.schedules.find(s => s.role === 'device-schedule');
  const params = hv.devices.flatMap(d => d.parameters);
  const kindStat = k => { const xs = params.filter(p => p.kind === k); return `${xs.filter(p => p.value).length} of ${xs.length}`; };
  const pwrPage = params.find(p => p.kind === 'electrical_input_power')?.page;
  const dq2 = check('DQ-ELE-02');
  const designInputs = [
    { id: 'DI-001', title: 'HVAC device electrical input power (HVAC 1100 device schedule)', type: 'Input', discipline: 'HVAC', status: 'Incomplete', revision: `ACC V${src('Office_concrete_HVAC_Device Schedule_20240611.pdf')?.accVersion} (document dated 16.6.2024)`,
      owner: 'Mechanical design lead', requiredBy: '2026-12-01', sourceDocument: 'Office_concrete_HVAC_Device Schedule_20240611.pdf', dependencyBasis: 'Source document',
      evidence: `The schedule exists (${hv.devices.length} devices, ${E.sources.find(s => s.fileName === 'Office_concrete_HVAC_Device Schedule_20240611.pdf')?.extraction}). Electrical input power (Liitäntäteho/P kW) is stated for ${kindStat('electrical_input_power')} devices and voltage for ${kindStat('voltage')}; thermal capacity for ${kindStat('thermal_capacity')}, air flow for ${kindStat('air_flow')}, liquid flow for ${kindStat('liquid_flow')}. First blank power field on page ${pwrPage}.`,
      recordProvenance: DOC, fieldProvenance: fp({ status: 'VTT_DOCUMENT (derived: fields blank)', evidence: DOC, owner: SIM, requiredBy: SIM }), sourceRefs: `${accRef('Office_concrete_HVAC_Device Schedule_20240611.pdf')}, page ${pwrPage}` },
    { id: 'DI-002', title: 'Electrical load calculation', type: 'Calculation', discipline: 'Electrical', status: 'Incomplete', revision: 'Draft B', dependsOn: ['DI-001'], owner: 'Electrical design engineer', approver: 'Electrical engineer of record',
      requiredBy: '2026-12-04', sourceDocument: null, dependencyBasis: 'Engineering workflow (inferred)', evidence: 'Not in ACC. A load calculation needs the electrical input power of mechanical equipment (DI-001); that dependency is inferred from engineering practice, not stated in a VTT document.',
      recordProvenance: SIM, fieldProvenance: fp({ status: SIM, dependsOn: 'SIMULATED_WORKFLOW (inferred dependency)', owner: SIM }), sourceRefs: 'No VTT source' },
    { id: 'DI-003', title: 'Electrical equipment selection (distribution board ratings)', type: 'Decision', discipline: 'Electrical', status: 'Incomplete', dependsOn: ['DI-002'], owner: 'Electrical design engineer', approver: 'Electrical engineer of record',
      requiredBy: '2026-12-08', sourceDocument: `${model('ELE').fileName} V${model('ELE').versionNumber}`, dependencyBasis: 'Engineering workflow (inferred)',
      evidence: `${dq2.actual}. Ratings cannot be confirmed from the model.`, recordProvenance: CALC, fieldProvenance: fp({ status: 'COMPUTED_FINDING (ratings 0 in the model)', dependsOn: 'SIMULATED_WORKFLOW (inferred dependency)', owner: SIM }),
      sourceRefs: `IFC ELE V${model('ELE').versionNumber}; check DQ-ELE-02` },
    { ...SAMPLE_ROWS.designInputs.find(d => d.id === 'DI-004'), title: 'Level_03 lighting design', sourceDocument: `${model('ELE').fileName} V${model('ELE').versionNumber}`, dependencyBasis: 'Demonstration only',
      evidence: `${count('ELE', ['IfcLightFixture'], 'Level_03')} Level_03 light fixtures in the ELE model with power and voltage stated; luminous flux (Valovirta) is 0. The approval is simulated.`,
      recordProvenance: SIM, fieldProvenance: fp({ status: 'SIMULATED_WORKFLOW (approval)', evidence: IFC, approvedOn: SIM }), sourceRefs: `IFC ELE V${model('ELE').versionNumber}` },
    { ...SAMPLE_ROWS.designInputs.find(d => d.id === 'DI-005'), title: 'Level_05 lighting calculation', sourceDocument: null, dependencyBasis: 'Demonstration only', evidence: 'Not in ACC; simulated approval workflow.',
      recordProvenance: SIM, fieldProvenance: fp({ status: SIM, promisedDate: SIM }), sourceRefs: 'No VTT source' },
  ];
  for (const d of designInputs) {
    const o = SAMPLE_ROWS.designInputs.find(x => x.id === d.id);
    rep('06 Design Input Register', d.id, o ? `${o.title} · ${o.status}` : '—', d.sourceRefs,
      d.id === 'DI-001' ? 'Claimed the mechanical equipment schedule is MISSING; the schedule exists in ACC. What is missing is the electrical input power of every device.' : d.id === 'DI-003' ? 'Generic claim; now evidenced by the board ratings in the model.' : 'No VTT document; workflow record.',
      d.id === 'DI-001' ? 'Status Missing → Incomplete, with the actual gap stated and the page cited' : d.id === 'DI-003' ? 'Evidence from the ELE model added' : 'Kept; dependency basis stated',
      d.evidence, d.id === 'DI-001' ? CLASS.vtt : d.id === 'DI-003' ? CLASS.derived : CLASS.sim);
  }

  // ------------------------------------------------------------------ 07 model audit (actual findings)
  const AF = [['AF-101', 'CHK-VTT-STRUC-02', 'Correction requested', '2026-12-18'], ['AF-102', 'CHK-VTT-STRUC-03', 'Open', null], ['AF-103', 'CHK-VTT-ARK-03', 'Open', null], ['AF-104', 'CHK-VTT-ELE-02', 'Correction requested', '2026-12-14'],
    ['AF-105', 'CHK-VTT-HVAC-02', 'Correction requested', '2026-12-14'], ['AF-106', 'CHK-VTT-STRUC-04', 'Open', null], ['AF-107', 'CHK-VTT-STRUC-06', 'Open', null], ['AF-108', 'DQ-ELE-02', 'Open', null],
    ['AF-109', 'DQ-ELE-01', 'Correction requested', '2027-01-08'], ['AF-110', 'DQ-HVAC-02', 'Correction requested', '2027-01-03']];
  const modelAudit = AF.map(([id, chk, status, correctionDate]) => {
    const c = check(chk);
    return { id, requirementId: c.requirementId ?? c.checkId, model: c.model, revision: `V${c.modelVersionNumber}`, description: `${c.title}: ${c.actual}`.slice(0, 480), status, checkTool: 'SuperDNA model check (reproducible)',
      owner: { ARK: 'Architecture BIM lead', STRUC: 'Structural BIM lead', ELE: 'Electrical BIM lead', HVAC: 'HVAC BIM lead' }[c.model], correctionDate, clearedInRevision: null, reviewer: 'BIM manager',
      requirementSource: c.sourceDocument ?? 'Platform data-quality observation (not a VTT requirement)', sourcePage: c.page ? `page ${c.page}` : null, elementTypes: (c.elementTypes ?? []).join(', '),
      applicable: c.applicable, passing: c.passing, failing: c.failing, affectedGlobalIds: c.failingGlobalIds.filter(g => /^[0-9A-Za-z_$]{22}$/.test(g)).slice(0, 25), expected: String(c.expected ?? ''), actual: String(c.actual ?? '').slice(0, 480),
      checkResult: c.result, modelVersionId: c.modelVersionId, recordProvenance: CALC,
      fieldProvenance: fp({ applicable: CALC, failing: CALC, affectedGlobalIds: IFC, requirementSource: c.sourceDocument ? DOC : 'COMPUTED_FINDING (platform observation)', status: SIM, correctionDate: SIM, owner: SIM }),
      sourceRefs: `${c.sourceDocument ? `${c.sourceDocument} p${c.page}; ` : ''}IFC ${c.model} V${c.modelVersionNumber}; check ${c.checkId}` };
  });
  const auditReplacement = { 'AF-003': ['DQ-ARK-01', 'Claimed 6 spaces without names; the ARK model names all spaces.'], 'AF-005': ['DQ-ELE-03', 'Claimed missing system classification on Level 2 trays; all Level_02 cable carriers carry a system name.'],
    'AF-007': [null, 'Claimed Level 4 penetrations without fire rating; the ELE model contains no penetration elements, so this cannot be checked.'], 'AF-008': ['DQ-HVAC-02', 'Generic claim; the actual check finds the exact affected insulation coverings.'] };
  for (const o of SAMPLE_ROWS.modelAudit) {
    const [chk, why] = auditReplacement[o.id];
    const c = chk && check(chk);
    rep('07 Model Audit Register', o.id, `${o.description} (${o.status})`, c ? `${c.checkId}: ${c.actual}` : 'Not checkable', why, o.id === 'AF-008' ? 'Replaced by AF-110 (actual check)' : c && c.result === 'Pass' ? 'Removed: the actual check passes' : 'Removed: cannot be verified',
      c ? `IFC ${c.model} V${c.modelVersionNumber}` : '—', c ? CLASS.inconsistent : CLASS.unverified);
  }
  for (const a of modelAudit) rep('07 Model Audit Register', a.id, '—', `${a.requirementId}: ${a.checkResult} (${a.failing} of ${a.applicable})`, 'New actual finding', 'Added from the model checks', a.sourceRefs, CLASS.derived);

  // ------------------------------------------------------------------ 08 modelling tasks
  const t = (id, title, mdl, storey, status, waitingFor, x) => ({ id, title, model: mdl, storey, status, waitingFor, assignee: `${mdl} BIM modeller`, outputRevision: `V${model(mdl).versionNumber + 1}`,
    recordProvenance: SIM, fieldProvenance: fp({ title: 'SIMULATED_WORKFLOW (task) on COMPUTED_FINDING', ifcGlobalIds: IFC, status: SIM, dueDate: SIM, assignee: SIM }), ...x });
  const modellingTasks = [
    t('MT-011', 'Provide nominal current for the Level_02 distribution boards (RKE01 × 4)', 'ELE', 'Level_02', 'Waiting for input', ['DI-003'], { dueDate: '2026-12-14', ifcGlobalIds: boards2.map(c => c.globalId), relatedFinding: 'AF-108', relatedIssue: null, requirementId: 'DQ-ELE-02', discipline: 'Electrical', activityId: 'ACT-105' }),
    t('MT-012', `Investigate computed clash CL-042 (${issues[0]?.title ?? ''})`, 'ELE', 'Level_02', 'Waiting for input', ['CL-042'], { dueDate: '2026-12-14', ifcGlobalIds: issues[0]?.elementGuids ?? [], relatedFinding: null, relatedIssue: 'CL-042', requirementId: null, discipline: 'Electrical / HVAC', activityId: 'ACT-105' }),
    t('MT-013', 'Rename the basement storey 00_Kellari → Kellari (ELE and HVAC)', 'ELE', 'Basement', 'Ready', [], { dueDate: '2026-12-14', ifcGlobalIds: [], relatedFinding: 'AF-104', relatedIssue: null, requirementId: 'VTT-ELE-02', discipline: 'Electrical', activityId: null }),
    t('MT-014', 'Assign STRUC elements to storeys Basement – Roof', 'STRUC', null, 'In progress', [], { dueDate: '2026-12-18', ifcGlobalIds: [], relatedFinding: 'AF-101', relatedIssue: null, requirementId: 'VTT-STRUC-02', discipline: 'Structural', activityId: null }),
    t('MT-015', 'Replace placeholder unique device codes (ELE)', 'ELE', null, 'Ready', [], { dueDate: '2027-01-08', ifcGlobalIds: [], relatedFinding: 'AF-109', relatedIssue: null, requirementId: 'DQ-ELE-01', discipline: 'Electrical', activityId: null }),
    t('MT-016', 'Add insulation thickness to Level_03 ventilation insulation', 'HVAC', 'Level_03', 'Ready', [], { dueDate: '2027-01-03', ifcGlobalIds: check('DQ-HVAC-02').failingGlobalIds.slice(0, 31), relatedFinding: 'AF-110', relatedIssue: null, requirementId: 'DQ-HVAC-02', discipline: 'HVAC', activityId: 'ACT-115' }),
  ].map(x => ({ ...x, sourceRefs: `Related ${[x.relatedFinding, x.relatedIssue, x.requirementId].filter(Boolean).join(', ')}` }));
  for (const o of SAMPLE_ROWS.modellingTasks) rep('08 Modelling Task Register', o.id, `${o.title} (${o.status})`, modellingTasks.find(x => x.id === o.id)?.sourceRefs ?? 'No actual finding',
    'Task not tied to an actual finding or element.', modellingTasks.some(x => x.id === o.id) ? `Re-tied: ${modellingTasks.find(x => x.id === o.id).title}` : 'Removed (no actual finding)', '—', modellingTasks.some(x => x.id === o.id) ? CLASS.sim : CLASS.unverified);
  for (const x of modellingTasks.filter(m => !SAMPLE_ROWS.modellingTasks.some(o => o.id === m.id))) rep('08 Modelling Task Register', x.id, '—', x.sourceRefs, 'New', 'Added for an actual finding', x.sourceRefs, CLASS.sim);

  // ------------------------------------------------------------------ 09 prerequisites
  let n = 0;
  const link = (activityId, kind, id, gate = 'Mandatory', x = {}) => ({ id: `VMAP-${String(++n).padStart(3, '0')}`, activityId, prerequisiteKind: kind, prerequisiteId: id, gate, recordProvenance: SIM,
    fieldProvenance: fp({ gate: SIM, applicability: x.applicability ? 'SUGGESTED (same storey / trade)' : SIM }), sourceRefs: 'Reconciled mapping (Phase 2.2)', ...x });
  const has = (kind, id) => ({ issue: issues, auditFinding: modelAudit, deliverable: midp, review: reviews, procurement, designInput: designInputs, activity: schedule, modellingTask: modellingTasks }[kind]).some(r => r.id === id);
  const prerequisites = [
    link('ACT-101', 'deliverable', 'DEL-011'), link('ACT-101', 'review', 'RV-011'),
    link('ACT-102', 'review', 'RV-012'),
    link('ACT-103', 'review', 'RV-013'),
    link('ACT-104', 'procurement', 'PO-102'),
    link('ACT-105', 'review', 'RV-021', 'Mandatory', { condition: 'Layout approved for construction (simulated approval)' }),
    link('ACT-105', 'review', 'RV-022', 'Mandatory', { condition: 'Single-line diagram approved (simulated approval)' }),
    link('ACT-105', 'deliverable', 'DEL-025', 'Mandatory', { condition: 'Electrical IFC model accepted for installation' }),
    link('ACT-105', 'issue', 'CL-042', 'Mandatory', { condition: 'Computed intersection reviewed and resolved', applicability: 'Level_02 ELE element in the clash' }),
    link('ACT-105', 'issue', 'CL-043', 'Mandatory', { condition: 'Computed intersection reviewed and resolved', applicability: 'Level_02 ELE element in the clash' }),
    link('ACT-105', 'issue', 'CL-044', 'Advisory', { condition: 'Tray through beam: confirm provision with structural engineer', applicability: 'Level_02; opening status not verifiable', category: 'Engineering' }),
    link('ACT-105', 'issue', 'CL-046', 'Advisory', { condition: 'Computed intersection reviewed', applicability: 'Level_02 ELE element in the clash' }),
    link('ACT-105', 'procurement', 'PO-101', 'Mandatory', { condition: 'Boards delivered to site' }),
    link('ACT-105', 'auditFinding', 'AF-108', 'Advisory', { condition: 'Board ratings stated in the model', applicability: 'Level_02 boards in this activity' }),
    link('ACT-105', 'activity', 'ACT-104', 'Advisory', { condition: 'Predecessor ready' }),
    link('ACT-106', 'review', 'RV-027'), link('ACT-106', 'deliverable', 'DEL-026'),
    link('ACT-106', 'issue', 'CL-045', 'Advisory', { condition: 'Duct through wall: confirm provision', applicability: 'Level_02; opening status not verifiable', category: 'Engineering' }),
    link('ACT-107', 'review', 'RV-023'), link('ACT-107', 'procurement', 'PO-105'),
    link('ACT-108', 'review', 'RV-024'), link('ACT-108', 'issue', 'CL-047', 'Advisory', { condition: 'Computed intersection reviewed', applicability: 'Level_02 pipe in the clash' }),
    link('ACT-109', 'review', 'RV-031'), link('ACT-109', 'deliverable', 'DEL-031'),
    link('ACT-110', 'activity', 'ACT-105', 'Advisory'), link('ACT-110', 'activity', 'ACT-106', 'Advisory'), link('ACT-110', 'activity', 'ACT-108', 'Advisory'), link('ACT-110', 'deliverable', 'DEL-028'),
    link('ACT-111', 'review', 'RV-014'), link('ACT-111', 'activity', 'ACT-101', 'Advisory'),
    link('ACT-112', 'deliverable', 'DEL-015'), link('ACT-112', 'activity', 'ACT-111', 'Advisory'),
    link('ACT-113', 'review', 'RV-032'),
    link('ACT-114', 'deliverable', 'DEL-034'),
    link('ACT-115', 'deliverable', 'DEL-026'), link('ACT-115', 'procurement', 'PO-104'), link('ACT-115', 'auditFinding', 'AF-110', 'Advisory', { applicability: 'Level_03 ventilation insulation' }),
    link('ACT-116', 'review', 'RV-061'), link('ACT-116', 'procurement', 'PO-103'), link('ACT-116', 'deliverable', 'DEL-071', 'Mandatory', { condition: 'Device schedule authorised for procurement and installation' }),
    link('ACT-117', 'review', 'RV-041'),
    link('ACT-118', 'deliverable', 'DEL-025'),
    link('ACT-119', 'review', 'RV-043'), link('ACT-119', 'deliverable', 'DEL-043'),
    link('ACT-120', 'review', 'RV-051'), link('ACT-120', 'procurement', 'PO-108'),
    link('ACT-121', 'review', 'RV-052'), link('ACT-121', 'activity', 'ACT-116', 'Advisory'),
    link('ACT-122', 'deliverable', 'DEL-015'), link('ACT-122', 'activity', 'ACT-112', 'Advisory'),
    link('ACT-123', 'deliverable', 'DEL-053'),
    link('ACT-124', 'deliverable', 'DEL-044'), link('ACT-124', 'activity', 'ACT-119', 'Advisory'),
    link('ACT-125', 'procurement', 'PO-106'), link('ACT-125', 'deliverable', 'DEL-025'), link('ACT-125', 'auditFinding', 'AF-108', 'Advisory', { applicability: 'Basement boards' }),
  ].filter(l => has(l.prerequisiteKind, l.prerequisiteId));
  rep('09 Activity Prerequisite Mapping', 'MAP-001…MAP-046', `${SAMPLE_ROWS.prerequisites.length} links`, `${prerequisites.length} links over reconciled records`,
    'Links pointed at synthetic clashes, level-specific model deliverables and audit findings the models contradict.', 'Rebuilt over the reconciled records; unreviewed or unverifiable findings are Advisory; mandatory only where the activity cannot proceed', 'reconciled.json', CLASS.sim);

  // ------------------------------------------------------------------ file mappings, summary
  const fileMappings = midp.filter(d => d.accItemId).map(d => ({ deliverableId: d.id, itemId: d.accItemId, itemName: d.accFileName, method: 'exact ACC item (VTT reconciliation)' }));
  const registers = { schedule, midp, reviews, issues, procurement, designInputs, modelAudit, modellingTasks, prerequisites };
  const recs = Object.values(registers).flat();
  const byProv = recs.reduce((a, r) => ({ ...a, [r.recordProvenance]: (a[r.recordProvenance] ?? 0) + 1 }), {});
  const summary = {
    sourcesInspected: E.sources.length, documentsParsed: E.sources.filter(s => /^parsed/.test(s.extraction ?? '')).length, modelsParsed: Object.keys(E.models).length,
    ifcElements: Object.values(E.models).reduce((s, m) => s + m.elements, 0), componentsInventoried: E.components.length,
    requirements: E.requirements.length, checks: E.checks.length, checksFailing: E.checks.filter(c => c.result === 'Fail').length, checksManual: E.checks.filter(c => c.result === 'Manual review').length,
    coordination: { candidates: E.clashes.rules.reduce((s, r) => s + (r.candidates ?? 0), 0), verified: E.clashes.rules.reduce((s, r) => s + (r.verified_intersection ?? 0), 0),
      structural: E.clashes.rules.reduce((s, r) => s + (r.structural_intersection ?? 0), 0), clearance: E.clashes.rules.reduce((s, r) => s + (r.clearance ?? 0), 0), inRegister: issues.length },
    scheduleDevices: hv.devices.length, scheduleMatched: E.scheduleMatches.filter(m => m.status === 'matched').length, scheduleToConfirm: E.scheduleMatches.filter(m => m.status === 'requires confirmation').length,
    records: recs.length, recordsByProvenance: byProv, deliverablesLinkedToAcc: fileMappings.length,
    reportByClassification: report.reduce((a, r) => ({ ...a, [r.classification]: (a[r.classification] ?? 0) + 1 }), {}),
  };
  return { registers, fileMappings, report, summary };
}

/** The evidence the app shows for reconciled records (a bounded subset of engineering.json). */
export function evidenceSnapshot(E, reconciled) {
  const { registers } = reconciled;
  const cited = new Set();
  const guids = new Set([...registers.issues.flatMap(i => i.elementGuids), ...registers.procurement.flatMap(p => p.ifcGlobalIds ?? []), ...registers.modellingTasks.flatMap(m => m.ifcGlobalIds ?? [])]);
  const pages = {};
  const cite = (file, page) => { if (!file || !page || !E.documents[file]?.pages) return; pages[file] ??= {}; pages[file][page] = E.documents[file].pages.find(p => p.page === page)?.lines ?? []; cited.add(file); };
  for (const r of E.requirements) cite(r.sourceDocument, r.page);
  const hv = E.schedules.find(s => s.role === 'device-schedule');
  const pwr = hv.devices.flatMap(d => d.parameters).find(p => p.kind === 'electrical_input_power');
  if (pwr) cite(hv.fileName, pwr.page);
  const matched = E.scheduleMatches.filter(m => m.status === 'matched').map(m => m.deviceId);
  for (const d of hv.devices.filter(d => matched.includes(d.deviceId))) cite(hv.fileName, d.page);
  return {
    generatedAt: E.generatedAt, accProject: E.accProject, models: E.models, sources: E.sources, correspondence: E.correspondence, requirements: E.requirements,
    checks: E.checks, componentSummary: E.componentSummary,
    components: E.components.filter(c => guids.has(c.globalId) || c.ifcClass === 'IfcElectricDistributionBoard' || ['IfcFan', 'IfcPump'].includes(c.ifcClass)).map(({ bbox, ...c }) => c),
    schedule: { fileName: hv.fileName, header: hv.header, devices: hv.devices.filter(d => matched.includes(d.deviceId) || ['TK', 'PK', 'P'].includes(d.typeCode)), matches: E.scheduleMatches.filter(m => m.status !== 'not matchable') },
    componentLists: E.schedules.filter(s => s.role === 'component-list').map(s => ({ fileName: s.fileName, header: s.header, devices: s.devices })),
    clashes: { rules: E.clashes.rules, selected: E.clashes.selected }, pages,
  };
}
