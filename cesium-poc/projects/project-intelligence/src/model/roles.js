/**
 * The seven Project Intelligence roles, exactly as SuperDNA_Project_Intelligence_Updated.xlsx defines them
 * ("Role Overview" and "Buying Demo Priorities"). No other dashboard role exists.
 *
 * A role is a PERSPECTIVE: it changes which question, priorities and actions are put first. It is not an access
 * level and grants nothing — ACC permissions and the application's own authorisation apply to every role alike,
 * and every role reads the same records and the same readiness assessment.
 */
export const ROLES = Object.freeze([
  Object.freeze({ id: 'project-manager', label: 'Project Manager', question: 'Which activities require intervention?',
    painPoint: 'Difficulty understanding delay impact', service: 'Managed VDC reporting', deliverable: 'Construction look-ahead and weekly action report',
    decision: 'Agree recovery owners and dates; assess exposure of dependent milestones', home: 'intelligence' }),
  Object.freeze({ id: 'bim-manager', label: 'BIM Manager', question: 'Which model quality issues prevent package release?',
    painPoint: 'Manual model audits', service: 'Managed BIM QA and coordination', deliverable: 'Model audit and verified closure report',
    decision: 'Accept findings or request correction; do not grant design approval', home: 'models' }),
  Object.freeze({ id: 'information-manager', label: 'Information Manager', question: 'Which missing or late deliverables threaten upcoming work?',
    painPoint: 'Missing submissions', service: 'Managed information delivery', deliverable: 'MIDP exception and recovery report',
    decision: 'Prioritise late deliverables and agree recovery dates', home: 'delivery' }),
  Object.freeze({ id: 'bim-coordinator', label: 'BIM Coordinator', question: 'Which clashes should be resolved first?',
    painPoint: 'Difficulty prioritising clashes', service: 'Managed multidisciplinary BIM coordination', deliverable: 'Coordinated model and clash closure report',
    decision: 'Accept verified closure within scope; prioritise the clashes that block work', home: 'coordination' }),
  Object.freeze({ id: 'document-controller', label: 'Document Controller', question: 'Which documents are authorised for their intended use?',
    painPoint: 'Revision confusion', service: 'Managed CDE and document control', deliverable: 'Controlled release and acknowledgement register',
    decision: 'Confirm authorised revision for intended use; chase missing acknowledgement', home: 'models' }),
  Object.freeze({ id: 'design-engineer', label: 'Design Engineer', question: 'Which design decisions are waiting for information?',
    painPoint: 'Missing inputs', service: 'Engineering coordination support', deliverable: 'Design input and decision register',
    decision: 'Obtain approved load calculation and confirm equipment selection', home: 'intelligence' }),
  Object.freeze({ id: 'bim-modeller', label: 'BIM Modeller', question: 'What can I work on today, and what is blocked?',
    painPoint: 'Rework', service: 'Managed BIM modelling', deliverable: 'Revised IFC and model validation report',
    decision: 'Progress independent tasks; update affected elements after approved input', home: 'models' }),
]);

export const DEFAULT_ROLE = ROLES[0].id;
export const roleById = id => ROLES.find(role => role.id === id) ?? ROLES[0];

/**
 * The navigation. `group: 'admin'` items sit under Administration (shown only with configuration rights, see
 * navigation.js); `group: 'personal'` items are for everyone. Areas a later phase delivers carry `planned` text
 * and show an unavailable state (no development labels in the navigation itself).
 */
export const SECTIONS = Object.freeze([
  Object.freeze({ id: 'workspace', label: 'My Workspace', icon: 'home', phase: 3 }),
  Object.freeze({ id: 'overview', label: 'Overview', icon: 'dashboard', phase: 1 }),
  Object.freeze({ id: 'intelligence', label: 'Project Intelligence', icon: 'insights', phase: 2 }),
  Object.freeze({ id: 'coordination', label: 'BIM Coordination', icon: 'hub', phase: 4,
    planned: 'BCF clash import, mapping an imported clash to a coordination issue after human confirmation, revised-model comparison and verified closure.' }),
  Object.freeze({ id: 'delivery', label: 'Information Delivery', icon: 'assignment', phase: 2 }),
  Object.freeze({ id: 'models', label: 'Models & Documents', icon: 'layers', phase: 1 }),
  Object.freeze({ id: 'knowledge', label: 'Project Knowledge', icon: 'graph', phase: 2 }),
  Object.freeze({ id: 'requirements', label: 'Requirement Intelligence', short: 'Requirements', icon: 'clipboard', phase: 2 }),
  Object.freeze({ id: 'reports', label: 'Weekly Reports', icon: 'event', phase: 5,
    planned: 'The one-page coordination and VDC action report with print/PDF export, generated from verified evidence only.' }),
  Object.freeze({ id: 'setup', label: 'Project setup', icon: 'cloud', phase: 2, group: 'admin', admin: true }),
  Object.freeze({ id: 'data', label: 'Data & Mapping', icon: 'link', phase: 2, group: 'admin', admin: true }),
  Object.freeze({ id: 'settings', label: 'Project settings', icon: 'tune', phase: 2, group: 'admin', admin: true }),
  Object.freeze({ id: 'preferences', label: 'Personal settings', icon: 'person', phase: 3, group: 'personal' }),
]);
/** Unknown or missing ids open My Workspace, the landing screen. */
export const sectionById = id => SECTIONS.find(section => section.id === id) ?? SECTIONS[0];
/** The sidebar label (a short form where the full name does not fit); tooltips and page titles use `label`. */
export const navLabel = section => section.short ?? section.label;
