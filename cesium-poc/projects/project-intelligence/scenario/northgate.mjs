/**
 * Northgate Health Centre — a small, isolated TEST dataset (fictional), used to prove that the Project Intelligence
 * platform runs a second project without source-code changes: different activity IDs, dates, disciplines (Medical
 * Gas, Mechanical, Interiors), levels, zones, activity types and prerequisite relationships than Riverside.
 *
 * Assessment date 2027-03-01, project time zone America/Chicago. Expected results (default rules, recovery buffer 1 day):
 *
 *   Next 7 days   (03-01 … 03-07)  3 activities   2 pass · 1 at risk
 *   Next 2 weeks  (… 03-14)        6              2 pass · 2 at risk · 1 blocked · 1 insufficient evidence
 *   Next 4 weeks  (… 03-28)        9              2 pass · 3 at risk · 3 blocked · 1 insufficient
 *   Next 6 weeks  (… 04-11)        11             2 pass · 5 at risk · 3 blocked · 1 insufficient
 *   Next 8 weeks  (… 04-25)        12             2 pass · 5 at risk · 4 blocked · 1 insufficient
 *   Custom 03-08 … 03-17           5              2 at risk · 2 blocked · 1 insufficient
 *
 * Cross-disciplinary: NG-204 (Mechanical) is blocked by a Mechanical / Fire Protection clash; NG-206 (Plumbing) waits
 * for the Fire Protection activity NG-203. NG-205's deliverable has unknown acceptance. NG-212's fire-stopping material
 * is a SAFETY procurement requirement, which no rule set can make advisory.
 *
 * Synthetic records; nothing here is read from ACC, and the project is not linked to any ACC project.
 */
export const NORTHGATE = Object.freeze({
  name: 'Northgate Health Centre (test)',
  assessmentDate: '2027-03-01',
  provenance: 'SYNTHETIC_DEMO',
  note: 'Isolated synthetic test dataset for verifying the platform with a second project.',
});

const PL = 'Plumbing supervisor', MG = 'Medical gas supervisor', FP = 'Fire protection supervisor', MC = 'Mechanical supervisor', EL = 'Electrical supervisor', IN = 'Interiors supervisor';
const act = (id, name, discipline, storey, zone, activityType, plannedStart, durationDays, team, owner, predecessors = [], extra = {}) =>
  ({ id, name, discipline, storey, zone, activityType, plannedStart, durationDays, team, owner, predecessors, milestone: 'No', ...extra });

export const schedule = [
  act('NG-201', 'Ground floor plumbing rough-in', 'Plumbing', 'Ground', 'Zone A', 'Rough-in', '2027-03-02', 3, 'Plumbing', PL),
  act('NG-202', 'Ground floor medical gas pipework', 'Medical Gas', 'Ground', 'Zone A', 'Installation', '2027-03-03', 4, 'Medical Gas', MG),
  act('NG-203', 'Level 01 sprinkler mains', 'Fire Protection', 'Level 01', 'Zone A', 'Installation', '2027-03-04', 4, 'Fire Protection', FP),
  act('NG-204', 'Level 01 supply ductwork', 'Mechanical', 'Level 01', 'Zone B', 'Installation', '2027-03-08', 5, 'Mechanical', MC),
  act('NG-205', 'Level 01 electrical containment', 'Electrical', 'Level 01', 'Zone B', 'Rough-in', '2027-03-09', 3, 'Electrical', EL),
  act('NG-206', 'Level 01 plumbing first fix', 'Plumbing', 'Level 01', 'Zone A', 'Rough-in', '2027-03-10', 4, 'Plumbing', PL, ['NG-203']),
  act('NG-207', 'Level 02 medical gas pipework', 'Medical Gas', 'Level 02', 'Zone A', 'Installation', '2027-03-15', 5, 'Medical Gas', MG),
  act('NG-208', 'Level 02 sprinkler branches', 'Fire Protection', 'Level 02', 'Zone B', 'Installation', '2027-03-17', 4, 'Fire Protection', FP),
  act('NG-209', 'Level 02 air handling unit installation', 'Mechanical', 'Level 02', 'Zone B', 'Installation', '2027-03-22', 3, 'Mechanical', MC),
  act('NG-210', 'Level 02 ceiling close-up', 'Interiors', 'Level 02', 'Zone A', 'Close-up', '2027-03-29', 3, 'Interiors', IN, ['NG-207', 'NG-208'], { milestone: 'Yes' }),
  act('NG-211', 'Medical gas commissioning', 'Medical Gas', 'Ground', 'Zone A', 'Commissioning', '2027-04-05', 2, 'Medical Gas', MG),
  act('NG-212', 'Level 02 fire stopping inspection', 'Fire Protection', 'Level 02', 'Zone B', 'Inspection', '2027-04-20', 1, 'Fire Protection', FP),
];

const del = (id, title, discipline, dueDate, acceptance, team, extra = {}) => ({ id, title, discipline, type: 'Drawing', dueDate, acceptance, team, intendedUse: 'Construction', ...extra });
export const midp = [
  del('ND-01', 'Ground floor plumbing layout', 'Plumbing', '2027-02-15', 'Accepted', 'Plumbing design', { siteNeedDate: '2027-03-02', acceptedOn: '2027-02-18' }),
  del('ND-02', 'Medical gas schematic', 'Medical Gas', '2027-02-10', 'Accepted', 'Medical gas design', { siteNeedDate: '2027-03-03', acceptedOn: '2027-02-12' }),
  del('ND-03', 'Level 01 sprinkler layout', 'Fire Protection', '2027-02-20', 'Submitted', 'Fire protection design', { siteNeedDate: '2027-03-04', promisedDate: '2027-03-02', owner: 'Fire engineer' }),
  del('ND-04', 'Level 01 ductwork layout', 'Mechanical', '2027-02-20', 'Accepted', 'Mechanical design', { siteNeedDate: '2027-03-08', acceptedOn: '2027-02-24' }),
  del('ND-05', 'Level 01 containment layout', 'Electrical', '2027-02-22', 'Unknown', 'Electrical design', { siteNeedDate: '2027-03-09', owner: 'Electrical engineer' }),
  del('ND-06', 'Level 01 plumbing layout', 'Plumbing', '2027-02-22', 'Accepted', 'Plumbing design', { siteNeedDate: '2027-03-10', acceptedOn: '2027-02-25' }),
  del('ND-12', 'Level 02 fire stopping schedule', 'Fire Protection', '2027-03-30', 'Accepted', 'Fire protection design', { siteNeedDate: '2027-04-20', acceptedOn: '2027-02-26', type: 'Schedule' }),
];

const rv = (id, deliverableId, documentNumber, title, status, reviewer, extra = {}) => ({ id, deliverableId, documentNumber, title, revision: 'C01', intendedUse: 'Construction', status, reviewer, ...extra });
export const reviews = [
  rv('NR-02', 'ND-02', 'NG-MG-001', 'Medical gas schematic', 'Approved', 'Medical gas engineer', { decidedOn: '2027-02-12' }),
  rv('NR-04', 'ND-04', 'NG-ME-101', 'Level 01 ductwork layout', 'Approved', 'Mechanical engineer', { decidedOn: '2027-02-24' }),
  rv('NR-06', 'ND-06', 'NG-PL-101', 'Level 01 plumbing layout', 'Approved', 'Plumbing engineer', { decidedOn: '2027-02-25' }),
  rv('NR-12', 'ND-12', 'NG-FP-201', 'Level 02 fire stopping schedule', 'Approved', 'Fire engineer', { decidedOn: '2027-02-26' }),
];

export const issues = [
  { id: 'NC-01', title: 'Supply duct vs sprinkler main at gridline C', type: 'Hard clash', severity: 'High', disciplines: 'Mechanical / Fire Protection', storey: 'Level 01', status: 'Open', owner: 'MEP coordinator',
    sourceTool: 'Synthetic test issue', evidenceStatus: 'Synthetic – unverified' },
];

export const procurement = [
  { id: 'NP-01', item: 'Medical gas copper pipe and fittings', status: 'Delivered', requiredOnSite: '2027-03-03', deliveredOn: '2027-02-20', owner: 'Site procurement' },
  { id: 'NP-02', item: 'Level 02 medical gas outlets', status: 'In transit', requiredOnSite: '2027-03-15', forecastDelivery: '2027-03-12', owner: 'Site procurement' },
  { id: 'NP-03', item: 'Level 02 air handling unit', status: 'In production', requiredOnSite: '2027-03-22', owner: 'Site procurement' },
  { id: 'NP-04', item: 'Level 02 fire stopping sealant and collars', status: 'Ordered', requiredOnSite: '2027-04-20', owner: 'Site procurement' },
];

export const designInputs = [
  { id: 'NI-01', title: 'Level 02 sprinkler hydraulic calculation', type: 'Calculation', discipline: 'Fire Protection', status: 'Pending approval', owner: 'Fire engineer', approver: 'Fire engineer of record', promisedDate: '2027-03-20' },
];

export const modelAudit = [
  { id: 'NA-01', requirementId: 'NG-REQ-01', model: 'MEP', revision: 'C02', description: 'Medical gas outlets missing system tag.', status: 'Cleared', owner: 'MEP BIM lead', clearedInRevision: 'C03' },
];

export const modellingTasks = [
  { id: 'NT-01', title: 'Medical gas as-installed model', model: 'MEP', storey: 'Ground', status: 'Complete', assignee: 'MEP modeller', dueDate: '2027-03-25' },
];

let n = 0;
const link = (activityId, prerequisiteKind, prerequisiteId, gate = 'Mandatory', extra = {}) =>
  ({ id: `NGL-${String(++n).padStart(3, '0')}`, activityId, prerequisiteKind, prerequisiteId, gate, ...extra });

export const prerequisites = [
  link('NG-201', 'deliverable', 'ND-01'),
  link('NG-202', 'review', 'NR-02'), link('NG-202', 'procurement', 'NP-01'),
  link('NG-203', 'deliverable', 'ND-03'),
  link('NG-204', 'issue', 'NC-01'), link('NG-204', 'review', 'NR-04'),
  link('NG-205', 'deliverable', 'ND-05'),
  link('NG-206', 'review', 'NR-06'), link('NG-206', 'activity', 'NG-203', 'Advisory'),
  link('NG-207', 'procurement', 'NP-02'),
  link('NG-208', 'designInput', 'NI-01'),
  link('NG-209', 'procurement', 'NP-03'),
  link('NG-210', 'activity', 'NG-207', 'Advisory'), link('NG-210', 'activity', 'NG-208', 'Advisory'),
  link('NG-211', 'auditFinding', 'NA-01'), link('NG-211', 'modellingTask', 'NT-01'),
  link('NG-212', 'review', 'NR-12'), link('NG-212', 'procurement', 'NP-04', 'Mandatory', { category: 'Safety', condition: 'Fire stopping material on site' }),
];

export const NORTHGATE_ROWS = Object.freeze({ schedule, midp, reviews, issues, procurement, designInputs, modelAudit, modellingTasks, prerequisites });
