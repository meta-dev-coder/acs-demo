/**
 * Phase 5.4 report template registry: one shared framework, templates are configuration (sections from
 * sections.mjs), reusable across projects. Nothing project-specific is named here.
 */
export const TEMPLATE_VERSION = 'pi-report-templates/1';
const ALL = ['project-manager', 'bim-manager', 'information-manager', 'bim-coordinator', 'document-controller', 'design-engineer', 'bim-modeller'];
const t = (id, title, roles, sections, { optional = [], formats = ['pdf', 'xlsx'], sources, filters = ['period', 'disciplines', 'storey'], permission = 'read', evidence = 'section evidence + appendix', audience = 'project team', narrative = 'summary' } = {}) =>
  Object.freeze({ id, title, roles, sections, optional, formats, sources, filters, permission, evidence, version: 1, audience, narrative });

export const TEMPLATES = Object.freeze([
  // Project Manager
  t('weekly-readiness', 'Weekly Construction Readiness Report', ['project-manager', ...ALL], ['readinessSummary', 'readinessByDiscipline', 'criticalActivities', 'outstandingPrerequisites', 'forecastLate', 'outstandingReviews', 'informationDependencies', 'changesSinceSnapshot'],
    { optional: ['coordinationReviews', 'upcomingDeliverables'], formats: ['pdf', 'xlsx', 'docx'], sources: ['readiness engine', 'delivery reconciliation', 'workspace projection', 'readiness snapshots'] }),
  t('critical-blockers', 'Critical Blockers and Recovery Report', ['project-manager', 'bim-manager'], ['readinessSummary', 'criticalActivities', 'outstandingPrerequisites', 'coordinationReviews', 'upcomingDeliverables', 'forecastLate'],
    { formats: ['xlsx', 'pdf'], sources: ['readiness engine', 'coordination status', 'delivery reconciliation', 'knowledge graph'] }),
  t('management-summary', 'Management Action Summary', ['project-manager'], ['readinessSummary', 'criticalActivities', 'coordinationReviews', 'informationDependencies'],
    { formats: ['pdf', 'docx', 'xlsx'], audience: 'management', sources: ['readiness engine', 'coordination status', 'workspace projection'] }),
  // BIM Manager
  t('bim-quality', 'BIM Quality Report', ['bim-manager', 'bim-coordinator', 'bim-modeller'], ['modelInventory', 'modelFindings', 'validationSummary', 'failedElements', 'staleValidation', 'manualReview'],
    { optional: ['coordinationFindings'], formats: ['pdf', 'xlsx'], filters: ['disciplines'], sources: ['model indexes', 'model findings', 'requirement runs'] }),
  t('model-acceptance', 'Model Acceptance Assessment', ['bim-manager'], ['acceptance', 'modelInventory', 'validationSummary', 'modelFindings', 'coordinationFindings', 'manualReview'],
    { formats: ['pdf', 'xlsx', 'docx'], filters: ['disciplines'], sources: ['model indexes', 'requirement runs', 'model findings', 'coordination status', 'delivery reconciliation'] }),
  t('requirement-compliance', 'Requirement Compliance Report', ['bim-manager', 'bim-modeller'], ['validationSummary', 'requirementCompliance', 'staleValidation'],
    { formats: ['xlsx', 'pdf'], filters: [], sources: ['requirement store', 'requirement runs'] }),
  // Information Manager
  t('information-delivery', 'Information Delivery Report', ['information-manager', 'document-controller', 'project-manager'], ['deliveryRegister', 'overdueDeliverables', 'atRiskDeliverables', 'upcomingDeliverables', 'acknowledgements', 'providersReceivers'],
    { formats: ['xlsx', 'pdf'], filters: ['disciplines'], sources: ['delivery reconciliation', 'knowledge graph'] }),
  t('information-exchange', 'Information Exchange Report', ['information-manager', 'design-engineer'], ['informationExchanges', 'informationDependencies', 'providersReceivers'],
    { formats: ['xlsx', 'pdf'], filters: ['disciplines'], sources: ['knowledge graph', 'delivery reconciliation'] }),
  t('information-governance', 'Information Governance Report', ['information-manager'], ['governance'],
    { formats: ['pdf', 'xlsx', 'docx'], filters: [], sources: ['knowledge graph', 'perspective mappings'] }),
  // BIM Coordinator
  t('bim-coordination', 'BIM Coordination Report', ['bim-coordinator', 'bim-manager'], ['coordinationFindings', 'coordinationReviews', 'modelFindings'],
    { formats: ['pdf', 'xlsx', 'docx'], sources: ['coordination status', 'model indexes', 'readiness engine'] }),
  t('coordination-agenda', 'Coordination Meeting Agenda', ['bim-coordinator', 'bim-manager', 'project-manager'], ['meetingAgenda', 'coordinationReviews'],
    { formats: ['docx', 'pdf'], sources: ['coordination status', 'readiness engine', 'model findings', 'workspace projection'], narrative: 'agenda' }),
  t('finding-detail', 'Coordination Finding Detail Report', ['bim-coordinator'], ['coordinationFindings'],
    { formats: ['pdf', 'docx'], filters: ['records'], sources: ['coordination status', 'model indexes'] }),
  // Document Controller
  t('document-review', 'Document Submission and Review Report', ['document-controller', 'information-manager'], ['deliveryRegister', 'outstandingReviews', 'acknowledgements'],
    { formats: ['xlsx', 'pdf'], filters: ['disciplines'], sources: ['delivery reconciliation'] }),
  t('overdue-documents', 'Overdue Document Report', ['document-controller'], ['overdueDeliverables', 'atRiskDeliverables', 'outstandingReviews', 'acknowledgements', 'providersReceivers'],
    { formats: ['xlsx', 'pdf'], filters: ['disciplines'], sources: ['delivery reconciliation', 'knowledge graph'] }),
  t('document-versions', 'Document Version Report', ['document-controller'], ['documentVersions'],
    { formats: ['xlsx', 'pdf'], filters: [], sources: ['ACC inventory', 'processed document versions'] }),
  // Design Engineer
  t('engineering-gaps', 'Engineering Information Gap Report', ['design-engineer'], ['engineeringInputs', 'equipmentGaps', 'applicableDeviceDiscrepancy', 'informationDependencies'],
    { formats: ['xlsx', 'pdf', 'docx'], filters: [], sources: ['design input register', 'equipment register', 'knowledge graph'] }),
  t('equipment-completeness', 'Equipment Information Completeness Report', ['design-engineer'], ['equipmentCompleteness', 'equipmentGaps'],
    { formats: ['xlsx', 'pdf'], filters: [], sources: ['equipment register'] }),
  t('schedule-vs-model', 'Schedule versus Model Comparison Report', ['design-engineer', 'bim-manager'], ['scheduleVsModel'],
    { formats: ['xlsx', 'pdf'], filters: [], sources: ['equipment register', 'IFC model'] }),
  t('technical-clarification', 'Technical Clarification Report', ['design-engineer'], ['technicalClarification'],
    { formats: ['docx', 'pdf'], filters: ['topic'], sources: ['equipment register', 'requirement store'] }),
  // BIM Modeller
  t('modelling-tasks', 'Modelling Task Summary', ['bim-modeller'], ['modellingTasks', 'failedElements'],
    { formats: ['pdf', 'xlsx'], filters: [], sources: ['modelling task register', 'requirement runs'] }),
  t('model-corrections', 'Model Correction Report', ['bim-modeller', 'bim-manager'], ['modelCorrections'],
    { formats: ['xlsx', 'pdf'], filters: ['disciplines'], sources: ['model findings', 'requirement runs'] }),
  t('element-validation', 'Element Validation Export', ['bim-modeller'], ['elementValidationExport'],
    { formats: ['xlsx'], filters: [], sources: ['requirement runs', 'IFC model'] }),
  // History
  t('readiness-comparison', 'Readiness Comparison Report', ['project-manager', 'bim-manager'], ['readinessSummary', 'changesSinceSnapshot'],
    { formats: ['pdf', 'xlsx'], filters: [], sources: ['readiness snapshots', 'readiness engine'] }),
]);
export const templateById = id => TEMPLATES.find(x => x.id === id) ?? null;
/** The template a role would expect for a short request ("my weekly report"). */
export const defaultTemplateFor = role => ({ 'project-manager': 'weekly-readiness', 'bim-manager': 'bim-quality', 'information-manager': 'information-delivery', 'bim-coordinator': 'bim-coordination', 'document-controller': 'document-review', 'design-engineer': 'engineering-gaps', 'bim-modeller': 'model-corrections' })[role] ?? 'weekly-readiness';

/** Words → template (deterministic routing; the AI model may pick a template id directly). */
export function templateFromWords(q, role) {
  const s = String(q ?? '').toLowerCase();
  const R = [[/agenda|meeting/, 'coordination-agenda'], [/finding detail|detail report/, 'finding-detail'], [/coordination/, 'bim-coordination'], [/compliance|failed approved requirement|failing requirement/, 'requirement-compliance'], [/acceptance/, 'model-acceptance'], [/quality/, 'bim-quality'],
    [/element validation|validation export/, 'element-validation'], [/correction/, 'model-corrections'], [/modelling task|modeling task/, 'modelling-tasks'], [/schedule (vs|versus|and) model|comparison of schedule/, 'schedule-vs-model'], [/completeness/, 'equipment-completeness'],
    [/(missing|equipment).*(rating|gap|equipment)|engineering (information )?gap|information gap/, 'engineering-gaps'], [/clarification/, 'technical-clarification'], [/governance/, 'information-governance'], [/exchange/, 'information-exchange'], [/overdue doc|overdue submission|overdue/, 'overdue-documents'],
    [/version report|document version/, 'document-versions'], [/document (review|submission)|submission and review|review report/, 'document-review'], [/delivery/, 'information-delivery'], [/blocker|recovery/, 'critical-blockers'], [/management|executive|intervention/, 'management-summary'], [/compar|previous week|since last|history/, 'readiness-comparison'], [/weekly|readiness/, 'weekly-readiness']];
  return R.find(([re]) => re.test(s))?.[1] ?? defaultTemplateFor(role);
}
