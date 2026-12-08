/**
 * Riverside Commercial Building — the fictional demonstration scenario (SuperDNA_Project_Intelligence_Buying_Demo.pdf).
 *
 * These rows are the content of the SAMPLE registers (tools/pi-registers.mjs writes them to
 * projects/project-intelligence/registers/samples/). They are synthetic: not VTT construction history, not read from
 * ACC. Nothing reads this file at run time except the sample generator; the application loads the sample registers
 * through the normal import pipeline, and every count on screen is the readiness engine's result over those records.
 *
 * Owners are roles, not people. Dates are ISO (YYYY-MM-DD). Assessment date: 2026-12-12.
 */
export const SCENARIO = Object.freeze({
  name: 'Riverside Commercial Building',
  assessmentDate: '2026-12-12',
  provenance: 'SYNTHETIC_DEMO',
  note: 'Illustrative demonstration records. Not VTT construction history and not read from ACC.',
});

const EL = 'Electrical package manager', ME = 'Mechanical package manager', INT = 'Interiors package manager', FIN = 'Finishes package manager',
  PL = 'Plumbing package manager', FP = 'Fire protection package manager', FA = 'Façade package manager';

const act = (id, name, discipline, storey, plannedStart, durationDays, team, owner, predecessors = [], extra = {}) =>
  ({ id, name, discipline, storey, plannedStart, durationDays, team, owner, predecessors, milestone: 'No', ...extra });

export const schedule = [
  act('ACT-101', 'Level 1 partition framing', 'Architecture', 'Level 1', '2026-12-14', 4, 'Interiors', INT),
  act('ACT-102', 'Level 1 plumbing first fix', 'Plumbing', 'Level 1', '2026-12-14', 5, 'Plumbing', PL),
  act('ACT-103', 'Level 1 electrical first fix', 'Electrical', 'Level 1', '2026-12-15', 4, 'Electrical', EL),
  act('ACT-104', 'Level 2 cable tray supports', 'Electrical', 'Level 2', '2026-12-14', 1, 'Electrical', EL),
  act('ACT-105', 'Level 2 electrical installation', 'Electrical', 'Level 2', '2026-12-15', 5, 'Electrical', EL, ['ACT-104']),
  act('ACT-106', 'Level 2 HVAC installation', 'HVAC', 'Level 2', '2026-12-17', 5, 'Mechanical (HVAC)', ME),
  act('ACT-107', 'Level 2 sprinkler pipework', 'Fire Protection', 'Level 2', '2026-12-16', 4, 'Fire Protection', FP),
  act('ACT-108', 'Level 2 plumbing first fix', 'Plumbing', 'Level 2', '2026-12-16', 4, 'Plumbing', PL),
  act('ACT-109', 'Level 3 drywall partitions', 'Architecture', 'Level 3', '2026-12-18', 5, 'Interiors', INT),
  act('ACT-110', 'Level 2 ceiling closure', 'Architecture', 'Level 2', '2026-12-20', 3, 'Interiors', INT, ['ACT-105', 'ACT-106'], { milestone: 'Yes', notes: 'Linked ceiling closure milestone' }),
  act('ACT-111', 'Level 1 ceiling grid', 'Architecture', 'Level 1', '2026-12-21', 3, 'Interiors', INT, ['ACT-101']),
  act('ACT-112', 'Level 1 painting', 'Architecture', 'Level 1', '2026-12-22', 4, 'Finishes', FIN, ['ACT-111']),
  act('ACT-113', 'Level 3 electrical first fix', 'Electrical', 'Level 3', '2027-01-04', 5, 'Electrical', EL),
  act('ACT-114', 'Level 3 sprinkler pipework', 'Fire Protection', 'Level 3', '2027-01-05', 4, 'Fire Protection', FP),
  act('ACT-115', 'Level 3 HVAC ductwork installation', 'HVAC', 'Level 3', '2027-01-06', 5, 'Mechanical (HVAC)', ME),
  act('ACT-116', 'Roof plant installation', 'HVAC', 'Roof', '2027-01-07', 4, 'Mechanical (HVAC)', ME),
  act('ACT-117', 'Level 4 sprinkler pipework', 'Fire Protection', 'Level 4', '2027-01-11', 4, 'Fire Protection', FP),
  act('ACT-118', 'Level 4 electrical first fix', 'Electrical', 'Level 4', '2027-01-12', 5, 'Electrical', EL),
  act('ACT-119', 'Level 4 drywall partitions', 'Architecture', 'Level 4', '2027-01-13', 5, 'Interiors', INT),
  act('ACT-120', 'Level 5 façade glazing', 'Architecture', 'Level 5', '2027-01-14', 5, 'Façade', FA),
  act('ACT-121', 'Level 5 HVAC installation', 'HVAC', 'Level 5', '2027-01-18', 5, 'Mechanical (HVAC)', ME),
  act('ACT-122', 'Level 1 floor finishes', 'Architecture', 'Level 1', '2027-01-19', 4, 'Finishes', FIN, ['ACT-112']),
  act('ACT-123', 'Level 5 electrical first fix', 'Electrical', 'Level 5', '2027-01-20', 5, 'Electrical', EL),
  act('ACT-124', 'Level 4 ceiling grid', 'Architecture', 'Level 4', '2027-01-21', 3, 'Interiors', INT, ['ACT-119']),
];

const del = (id, title, discipline, type, dueDate, siteNeedDate, acceptance, team, extra = {}) =>
  ({ id, title, discipline, type, dueDate, siteNeedDate, acceptance, team, intendedUse: 'Construction', ...extra });
const accepted = on => ({ acceptedOn: on, acceptedBy: 'Information manager' });

export const midp = [
  del('DEL-011', 'Level 1 architectural set-out drawing', 'Architecture', 'Drawing', '2026-11-20', '2026-12-14', 'Accepted', 'Architecture', { documentNumber: 'ARK-L01-001', requiredRevision: 'P04', ...accepted('2026-11-24') }),
  del('DEL-012', 'Level 1 plumbing layout', 'Plumbing', 'Drawing', '2026-11-25', '2026-12-14', 'Accepted', 'Plumbing', { documentNumber: 'PLU-L01-001', requiredRevision: 'P03', ...accepted('2026-11-27') }),
  del('DEL-013', 'Level 1 electrical layout', 'Electrical', 'Drawing', '2026-11-25', '2026-12-15', 'Accepted', 'Electrical', { documentNumber: 'ELE-L01-001', requiredRevision: 'P05', ...accepted('2026-11-30') }),
  del('DEL-014', 'Level 1 reflected ceiling plan', 'Architecture', 'Drawing', '2026-12-01', '2026-12-21', 'Accepted', 'Architecture', { documentNumber: 'ARK-L01-020', requiredRevision: 'P02', ...accepted('2026-12-03') }),
  del('DEL-015', 'Level 1 finishes schedule', 'Architecture', 'Schedule', '2026-12-04', '2026-12-22', 'Accepted', 'Architecture', { documentNumber: 'ARK-L01-030', requiredRevision: 'P02', ...accepted('2026-12-07') }),
  del('DEL-021', 'Level 2 electrical layout', 'Electrical', 'Drawing', '2026-12-05', '2026-12-12', 'Submitted', 'Electrical', { documentNumber: 'ELE-L02-001', requiredRevision: 'P03', owner: 'Electrical design lead', expectedFileName: 'ELE-L02-001_P03.pdf' }),
  del('DEL-022', 'Level 2 single-line diagram', 'Electrical', 'Drawing', '2026-12-05', '2026-12-12', 'Submitted', 'Electrical', { documentNumber: 'ELE-L02-002', requiredRevision: 'P02', owner: 'Electrical design lead', expectedFileName: 'ELE-L02-002_P02.pdf' }),
  del('DEL-023', 'Level 2 sprinkler layout', 'Fire Protection', 'Drawing', '2026-11-28', '2026-12-16', 'Accepted', 'Fire Protection', { documentNumber: 'FP-L02-001', requiredRevision: 'P03', ...accepted('2026-12-02') }),
  del('DEL-024', 'Level 2 plumbing layout', 'Plumbing', 'Drawing', '2026-11-28', '2026-12-16', 'Accepted', 'Plumbing', { documentNumber: 'PLU-L02-001', requiredRevision: 'P02', ...accepted('2026-12-02') }),
  del('DEL-025', 'Level 2 electrical model (accepted delivery)', 'Electrical', 'Model', '2026-12-08', '2026-12-15', 'Not submitted', 'Electrical BIM team', { owner: 'Electrical BIM lead', dependsOn: ['DI-003'], intendedUse: 'Coordination and installation' }),
  del('DEL-026', 'Level 2 HVAC model update', 'HVAC', 'Model', '2026-12-08', '2026-12-17', 'Submitted', 'HVAC BIM team', { owner: 'HVAC BIM lead', promisedDate: '2026-12-14', intendedUse: 'Coordination and installation' }),
  del('DEL-027', 'Level 2 HVAC layout', 'HVAC', 'Drawing', '2026-12-05', '2026-12-17', 'Submitted', 'Mechanical (HVAC)', { documentNumber: 'HVAC-L02-001', requiredRevision: 'P03', owner: 'Mechanical design lead' }),
  del('DEL-028', 'Level 2 reflected ceiling plan', 'Architecture', 'Drawing', '2026-12-04', '2026-12-20', 'Accepted', 'Architecture', { documentNumber: 'ARK-L02-020', requiredRevision: 'P02', ...accepted('2026-12-08') }),
  del('DEL-031', 'Level 3 partition layout', 'Architecture', 'Drawing', '2026-12-01', '2026-12-18', 'Accepted', 'Architecture', { documentNumber: 'ARK-L03-010', requiredRevision: 'P02', ...accepted('2026-12-04') }),
  del('DEL-032', 'Level 3 electrical layout', 'Electrical', 'Drawing', '2026-12-18', '2027-01-04', 'Submitted', 'Electrical', { documentNumber: 'ELE-L03-001', requiredRevision: 'P02', owner: 'Electrical design lead' }),
  del('DEL-033', 'Level 3 HVAC ductwork model', 'HVAC', 'Model', '2026-12-10', '2027-01-06', 'Accepted', 'HVAC BIM team', { ...accepted('2026-12-11'), intendedUse: 'Coordination and installation' }),
  del('DEL-034', 'Level 3 sprinkler layout', 'Fire Protection', 'Drawing', '2026-12-10', '2027-01-05', 'Accepted', 'Fire Protection', { documentNumber: 'FP-L03-001', requiredRevision: 'P02', ...accepted('2026-12-11') }),
  del('DEL-041', 'Level 4 sprinkler layout', 'Fire Protection', 'Drawing', '2026-12-11', '2027-01-11', 'Accepted', 'Fire Protection', { documentNumber: 'FP-L04-001', requiredRevision: 'P01', ...accepted('2026-12-11') }),
  del('DEL-042', 'Level 4 electrical model', 'Electrical', 'Model', '2026-12-10', '2027-01-12', 'Accepted', 'Electrical BIM team', { ...accepted('2026-12-10'), intendedUse: 'Coordination and installation' }),
  del('DEL-043', 'Level 4 partition layout', 'Architecture', 'Drawing', '2026-12-09', '2027-01-13', 'Accepted', 'Architecture', { documentNumber: 'ARK-L04-010', requiredRevision: 'P01', ...accepted('2026-12-10') }),
  del('DEL-044', 'Level 4 reflected ceiling plan', 'Architecture', 'Drawing', '2026-12-10', '2027-01-21', 'Accepted', 'Architecture', { documentNumber: 'ARK-L04-020', requiredRevision: 'P01', ...accepted('2026-12-11') }),
  del('DEL-051', 'Level 5 façade shop drawings', 'Architecture', 'Drawing', '2026-12-01', '2027-01-14', 'Accepted', 'Façade', { documentNumber: 'FAC-L05-001', requiredRevision: 'P03', ...accepted('2026-12-05') }),
  del('DEL-052', 'Level 5 HVAC layout', 'HVAC', 'Drawing', '2026-12-08', '2027-01-18', 'Accepted', 'Mechanical (HVAC)', { documentNumber: 'HVAC-L05-001', requiredRevision: 'P02', ...accepted('2026-12-10') }),
  del('DEL-053', 'Level 5 electrical layout', 'Electrical', 'Drawing', '2027-01-08', '2027-01-20', 'Not submitted', 'Electrical', { documentNumber: 'ELE-L05-001', requiredRevision: 'P01', owner: 'Electrical design lead', promisedDate: '2027-01-15', dependsOn: ['DI-005'] }),
  del('DEL-061', 'Roof plant layout', 'HVAC', 'Drawing', '2026-12-01', '2027-01-07', 'Accepted', 'Mechanical (HVAC)', { documentNumber: 'HVAC-RF-001', requiredRevision: 'P02', ...accepted('2026-12-04') }),
  del('DEL-071', 'HVAC device schedule', 'HVAC', 'Schedule', '2026-12-04', '2027-01-06', 'Unknown', 'Mechanical (HVAC)', { expectedFileName: 'Office_concrete_HVAC_Device Schedule_20240611.pdf', owner: 'Mechanical design lead' }),
  del('DEL-072', 'Architecture BIM specification', 'Architecture', 'Specification', '2026-11-15', '2026-12-14', 'Unknown', 'Architecture', { expectedFileName: 'BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf', owner: 'BIM manager' }),
];

const rv = (id, deliverableId, documentNumber, title, revision, status, reviewer, extra = {}) =>
  ({ id, deliverableId, documentNumber, title, revision, intendedUse: 'Construction', status, reviewer, ...extra });
const approved = (on, submittedOn) => ({ submittedOn, decidedOn: on, evidenceRef: 'Review register (synthetic)' });

export const reviews = [
  rv('RV-010', 'DEL-013', 'ELE-L01-001', 'Level 1 electrical layout', 'P04', 'Superseded', 'Electrical design lead', { submittedOn: '2026-11-10', decidedOn: '2026-11-30', supersededRecipients: 'Electrical subcontractor; Site team', acknowledgement: 'Yes' }),
  rv('RV-011', 'DEL-011', 'ARK-L01-001', 'Level 1 architectural set-out', 'P04', 'Approved', 'Architect of record', approved('2026-11-24', '2026-11-20')),
  rv('RV-012', 'DEL-012', 'PLU-L01-001', 'Level 1 plumbing layout', 'P03', 'Approved', 'Plumbing design lead', approved('2026-11-27', '2026-11-25')),
  rv('RV-013', 'DEL-013', 'ELE-L01-001', 'Level 1 electrical layout', 'P05', 'Approved', 'Electrical design lead', { ...approved('2026-11-30', '2026-11-25'), supersedes: 'P04', supersededRecipients: 'Electrical subcontractor; Site team', acknowledgement: 'Yes' }),
  rv('RV-014', 'DEL-014', 'ARK-L01-020', 'Level 1 reflected ceiling plan', 'P02', 'Approved', 'Architect of record', approved('2026-12-03', '2026-12-01')),
  rv('RV-021', 'DEL-021', 'ELE-L02-001', 'Level 2 electrical layout', 'P03', 'Pending approval', 'Electrical design lead', { submittedOn: '2026-12-05', requiredBy: '2026-12-12', supersedes: 'P02', supersededRecipients: 'Electrical subcontractor; Site team', acknowledgement: 'No' }),
  rv('RV-022', 'DEL-022', 'ELE-L02-002', 'Level 2 single-line diagram', 'P02', 'Pending approval', 'Electrical engineer of record', { submittedOn: '2026-12-05', requiredBy: '2026-12-12', supersedes: 'P01', supersededRecipients: 'Electrical subcontractor', acknowledgement: 'No' }),
  rv('RV-023', 'DEL-023', 'FP-L02-001', 'Level 2 sprinkler layout', 'P03', 'Approved', 'Fire engineer', approved('2026-12-02', '2026-11-28')),
  rv('RV-024', 'DEL-024', 'PLU-L02-001', 'Level 2 plumbing layout', 'P02', 'Approved', 'Plumbing design lead', approved('2026-12-02', '2026-11-28')),
  rv('RV-027', 'DEL-027', 'HVAC-L02-001', 'Level 2 HVAC layout', 'P03', 'Pending approval', 'Mechanical design lead', { submittedOn: '2026-12-08', requiredBy: '2026-12-16', promisedDecisionDate: '2026-12-15' }),
  rv('RV-031', 'DEL-031', 'ARK-L03-010', 'Level 3 partition layout', 'P02', 'Approved with comments', 'Architect of record', approved('2026-12-04', '2026-12-01')),
  rv('RV-032', 'DEL-032', 'ELE-L03-001', 'Level 3 electrical layout', 'P02', 'Pending approval', 'Electrical design lead', { submittedOn: '2026-12-11', requiredBy: '2027-01-02', promisedDecisionDate: '2026-12-30' }),
  rv('RV-041', 'DEL-041', 'FP-L04-001', 'Level 4 sprinkler layout', 'P01', 'Approved', 'Fire engineer', approved('2026-12-11', '2026-12-09')),
  rv('RV-043', 'DEL-043', 'ARK-L04-010', 'Level 4 partition layout', 'P01', 'Approved', 'Architect of record', approved('2026-12-10', '2026-12-08')),
  rv('RV-051', 'DEL-051', 'FAC-L05-001', 'Level 5 façade shop drawings', 'P03', 'Approved', 'Façade engineer', approved('2026-12-05', '2026-12-01')),
  rv('RV-052', 'DEL-052', 'HVAC-L05-001', 'Level 5 HVAC layout', 'P02', 'Approved', 'Mechanical design lead', approved('2026-12-10', '2026-12-08')),
  rv('RV-061', 'DEL-061', 'HVAC-RF-001', 'Roof plant layout', 'P02', 'Approved', 'Mechanical design lead', approved('2026-12-04', '2026-12-01')),
];

const synthetic = { sourceTool: 'Not yet imported — synthetic demonstration issue', evidenceStatus: 'Synthetic – unverified' };
export const issues = [
  { id: 'CL-042', title: 'Cable tray vs supply air duct', type: 'Hard clash', severity: 'High', disciplines: 'Electrical / HVAC', storey: 'Level 2', status: 'Open', owner: 'BIM coordinator (SuperDNA)', ...synthetic },
  { id: 'CL-043', title: 'Cable tray vs heating pipe', type: 'Hard clash', severity: 'High', disciplines: 'Electrical / HVAC', storey: 'Level 2', status: 'Open', owner: 'BIM coordinator (SuperDNA)', ...synthetic },
  { id: 'CL-044', title: 'Cable tray vs concrete beam', type: 'Hard clash', severity: 'Medium', disciplines: 'Electrical / Structural', storey: 'Level 2', status: 'Open', owner: 'BIM coordinator (SuperDNA)', ...synthetic },
  { id: 'CL-045', title: 'Supply duct vs sprinkler main', type: 'Clearance', severity: 'Medium', disciplines: 'HVAC / Fire Protection', storey: 'Level 3', status: 'Correction agreed', owner: 'BIM coordinator (SuperDNA)', targetDate: '2027-01-02', agreedCorrection: 'Lower sprinkler main 150 mm (to be verified)', ...synthetic },
];

export const procurement = [
  { id: 'PO-101', item: 'Level 2 electrical distribution panels', supplier: 'Panel supplier (fictional)', status: 'In production', submittal: 'Approved', requiredOnSite: '2026-12-15', forecastDelivery: '2026-12-18', owner: 'Procurement lead' },
  { id: 'PO-102', item: 'Level 2 cable tray and fixings', supplier: 'Containment supplier (fictional)', status: 'Delivered', submittal: 'Approved', requiredOnSite: '2026-12-14', deliveredOn: '2026-12-08', owner: 'Procurement lead' },
  { id: 'PO-103', item: 'Roof air handling unit', supplier: 'AHU supplier (fictional)', status: 'Delivered', submittal: 'Approved', requiredOnSite: '2027-01-07', deliveredOn: '2026-12-10', owner: 'Procurement lead' },
  { id: 'PO-104', item: 'Level 3 duct sections and fire dampers', supplier: 'Ductwork supplier (fictional)', status: 'Ordered', submittal: 'Pending', requiredOnSite: '2027-01-06', forecastDelivery: '2027-01-15', owner: 'Procurement lead' },
  { id: 'PO-105', item: 'Level 2 sprinkler pipe and fittings', supplier: 'Fire protection supplier (fictional)', status: 'Delivered', submittal: 'Approved', requiredOnSite: '2026-12-16', deliveredOn: '2026-12-09', owner: 'Procurement lead' },
  { id: 'PO-108', item: 'Level 5 glazing units', supplier: 'Glazing supplier (fictional)', status: 'In transit', submittal: 'Approved', requiredOnSite: '2027-01-14', forecastDelivery: '2027-01-12', owner: 'Procurement lead' },
];

export const designInputs = [
  { id: 'DI-001', title: 'Mechanical equipment schedule (confirmed ratings)', type: 'Input', discipline: 'HVAC', status: 'Missing', owner: 'Mechanical design lead', requiredBy: '2026-12-01' },
  { id: 'DI-002', title: 'Electrical load calculation', type: 'Calculation', discipline: 'Electrical', status: 'Incomplete', revision: 'Draft B', dependsOn: ['DI-001'], owner: 'Electrical design engineer', approver: 'Electrical engineer of record', requiredBy: '2026-12-04' },
  { id: 'DI-003', title: 'Electrical equipment selection', type: 'Decision', discipline: 'Electrical', status: 'Incomplete', dependsOn: ['DI-002'], owner: 'Electrical design engineer', approver: 'Electrical engineer of record', requiredBy: '2026-12-08' },
  { id: 'DI-004', title: 'Level 3 lighting design', type: 'Calculation', discipline: 'Electrical', status: 'Approved', revision: 'Rev 2', owner: 'Electrical design engineer', approver: 'Electrical engineer of record', approvedOn: '2026-12-02' },
  { id: 'DI-005', title: 'Level 5 lighting calculation', type: 'Calculation', discipline: 'Electrical', status: 'Pending approval', revision: 'Rev 1', owner: 'Electrical design engineer', approver: 'Electrical engineer of record', requiredBy: '2027-01-08', promisedDate: '2027-01-12' },
];

export const modelAudit = [
  { id: 'AF-003', requirementId: 'BIMREQ-NAM-02', model: 'ARK', revision: 'P03', description: 'Room names missing on 6 spaces.', status: 'Cleared', checkTool: 'Model checker (imported)', owner: 'Architecture BIM lead', clearedInRevision: 'P04', reviewer: 'BIM manager' },
  { id: 'AF-005', requirementId: 'BIMREQ-CLS-04', model: 'ELE', revision: 'P02', description: 'System classification missing on Level 2 cable trays.', status: 'Correction requested', checkTool: 'Model checker (imported)', owner: 'Electrical BIM lead', correctionDate: '2026-12-14', reviewer: 'BIM manager' },
  { id: 'AF-007', requirementId: 'BIMREQ-FIRE-01', model: 'ELE', revision: 'P02', description: 'Level 4 penetrations have no fire-rating property.', status: 'Open', checkTool: 'Model checker (imported)', owner: 'Electrical BIM lead', reviewer: 'BIM manager' },
  { id: 'AF-008', requirementId: 'BIMREQ-INS-03', model: 'HVAC', revision: 'P03', description: 'Duct insulation thickness parameter missing on Level 3.', status: 'Correction requested', checkTool: 'Model checker (imported)', owner: 'HVAC BIM lead', correctionDate: '2027-01-03', reviewer: 'BIM manager' },
];

export const modellingTasks = [
  { id: 'MT-011', title: 'Level 2 electrical equipment modelling', model: 'ELE', storey: 'Level 2', status: 'Waiting for input', waitingFor: ['DI-003'], assignee: 'Electrical BIM modeller', dueDate: '2026-12-14', outputRevision: 'P03' },
  { id: 'MT-012', title: 'Level 2 cable tray reroute for CL-042', model: 'ELE', storey: 'Level 2', status: 'Waiting for input', waitingFor: ['CL-042'], assignee: 'Electrical BIM modeller', dueDate: '2026-12-14', outputRevision: 'P03' },
  { id: 'MT-013', title: 'Level 1 lighting modelling', model: 'ELE', storey: 'Level 1', status: 'Ready', assignee: 'Electrical BIM modeller', dueDate: '2026-12-18', outputRevision: 'P03' },
  { id: 'MT-014', title: 'Level 3 electrical model update for review comments', model: 'ELE', storey: 'Level 3', status: 'In progress', waitingFor: ['RV-032'], assignee: 'Electrical BIM modeller', dueDate: '2026-12-28', outputRevision: 'P03' },
  { id: 'MT-015', title: 'Level 4 penetration fire-rating parameters', model: 'ELE', storey: 'Level 4', status: 'Waiting for input', waitingFor: ['AF-007'], assignee: 'Electrical BIM modeller', dueDate: '2027-01-08', outputRevision: 'P03' },
];

let n = 0;
const link = (activityId, prerequisiteKind, prerequisiteId, gate = 'Mandatory', extra = {}) =>
  ({ id: `MAP-${String(++n).padStart(3, '0')}`, activityId, prerequisiteKind, prerequisiteId, gate, ...extra });

export const prerequisites = [
  link('ACT-101', 'deliverable', 'DEL-011'), link('ACT-101', 'review', 'RV-011'),
  link('ACT-102', 'review', 'RV-012'),
  link('ACT-103', 'review', 'RV-013'),
  link('ACT-104', 'procurement', 'PO-102'),
  link('ACT-105', 'review', 'RV-021', 'Mandatory', { condition: 'Layout approved for construction' }),
  link('ACT-105', 'review', 'RV-022', 'Mandatory', { condition: 'Single-line diagram approved for construction' }),
  link('ACT-105', 'deliverable', 'DEL-025', 'Mandatory', { condition: 'Accepted electrical model delivery' }),
  link('ACT-105', 'issue', 'CL-042', 'Mandatory', { condition: 'Clash verified closed' }),
  link('ACT-105', 'issue', 'CL-043', 'Mandatory', { condition: 'Clash verified closed' }),
  link('ACT-105', 'issue', 'CL-044', 'Mandatory', { condition: 'Clash verified closed' }),
  link('ACT-105', 'procurement', 'PO-101', 'Mandatory', { condition: 'Panels delivered to site' }),
  link('ACT-105', 'activity', 'ACT-104', 'Advisory', { condition: 'Predecessor ready' }),
  link('ACT-106', 'review', 'RV-027'), link('ACT-106', 'deliverable', 'DEL-026'),
  link('ACT-107', 'review', 'RV-023'), link('ACT-107', 'procurement', 'PO-105'),
  link('ACT-108', 'review', 'RV-024'),
  link('ACT-109', 'review', 'RV-031'), link('ACT-109', 'deliverable', 'DEL-031'),
  link('ACT-110', 'activity', 'ACT-105', 'Advisory', { condition: 'Predecessor ready' }), link('ACT-110', 'activity', 'ACT-106', 'Advisory', { condition: 'Predecessor ready' }),
  link('ACT-110', 'deliverable', 'DEL-028'),
  link('ACT-111', 'review', 'RV-014'), link('ACT-111', 'activity', 'ACT-101', 'Advisory'),
  link('ACT-112', 'deliverable', 'DEL-015'), link('ACT-112', 'activity', 'ACT-111', 'Advisory'),
  link('ACT-113', 'review', 'RV-032'),
  link('ACT-114', 'deliverable', 'DEL-034'),
  link('ACT-115', 'deliverable', 'DEL-033'), link('ACT-115', 'procurement', 'PO-104'),
  link('ACT-116', 'review', 'RV-061'), link('ACT-116', 'procurement', 'PO-103'),
  link('ACT-117', 'review', 'RV-041'),
  link('ACT-118', 'deliverable', 'DEL-042'), link('ACT-118', 'auditFinding', 'AF-007'),
  link('ACT-119', 'review', 'RV-043'), link('ACT-119', 'deliverable', 'DEL-043'),
  link('ACT-120', 'review', 'RV-051'), link('ACT-120', 'procurement', 'PO-108'),
  link('ACT-121', 'review', 'RV-052'),
  link('ACT-122', 'deliverable', 'DEL-015'), link('ACT-122', 'activity', 'ACT-112', 'Advisory'),
  link('ACT-123', 'deliverable', 'DEL-053'),
  link('ACT-124', 'deliverable', 'DEL-044'), link('ACT-124', 'activity', 'ACT-119', 'Advisory'),
];

export const SAMPLE_ROWS = Object.freeze({ schedule, midp, reviews, issues, procurement, designInputs, modelAudit, modellingTasks, prerequisites });
