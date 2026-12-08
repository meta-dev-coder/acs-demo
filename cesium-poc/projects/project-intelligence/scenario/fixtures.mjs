/**
 * The datasets the platform can load into their OWN projects. Each fixture is data: a project description (name,
 * kind, time zone, assessment defaults, saved views, disclosure), its rule set, and its register rows. The product code
 * contains no project-specific values; everything Riverside-specific (name, 2026-12-12, six weeks, the Level 2 view,
 * the disclosure) is here, labelled as a demonstration fixture.
 *
 * `acc: 'link-current'` links the project to the ACC project mapped when the fixture is loaded (Riverside's geometry is
 * the VTT dataset read from that ACC project). A fixture without it is never linked to ACC.
 */
import { existsSync, readFileSync } from 'node:fs';
import { SAMPLE_ROWS, SCENARIO } from './riverside.mjs';
import { NORTHGATE, NORTHGATE_ROWS } from './northgate.mjs';

/** The VTT-reconciled dataset (tools/pi-vtt-reconcile.mjs), read when first used. */
const RECONCILED_URL = new URL('./vtt/reconciled.json', import.meta.url);
let reconciled;
export const reconciledDataset = () => (reconciled ??= existsSync(RECONCILED_URL) ? JSON.parse(readFileSync(RECONCILED_URL, 'utf8')) : null);

export const FIXTURES = Object.freeze({
  riverside: Object.freeze({
    project: Object.freeze({
      id: 'riverside', name: SCENARIO.name, kind: 'demo', fixture: 'riverside', timezone: 'Europe/London',
      assessment: Object.freeze({ mode: 'scenario', asOf: SCENARIO.assessmentDate, period: '6w' }),
      savedViews: Object.freeze({ overviewCut: Object.freeze({ storey: 'Level 2', note: 'Saved demo view: model cut above Level 2, the level of the key blocked activity' }) }),
      disclosure: 'Riverside Commercial Building is a fictional demonstration scenario. The building geometry comes from the VTT NordicLCA Office Concrete BuildingPermit IFC dataset, read from ACC. Schedule, procurement, approval and clash records for the scenario are not VTT construction history and are labelled as demo records where shown.',
    }),
    acc: 'link-current',
    /** The original Riverside assessment configuration (24 activities · 16 pass · 5 at risk · 3 blocked). */
    rules: Object.freeze({ id: 'riverside-baseline', lookaheadDays: 42, recoveryMarginDays: 1, unknownEvidence: 'insufficient' }),
    /** Riverside loads from the generated sample workbooks, exactly as a user would import them. */
    source: 'sample-workbooks', rows: SAMPLE_ROWS, provenance: SCENARIO.provenance,
    /** These synthetic records were later reconciled against the actual VTT data (reconciled.json `report`): the
     *  workspace shows each record's reconciliation outcome (superseded, unverified, simulated) next to it. */
    reconciledBy: 'vtt',
  }),
  vtt: Object.freeze({
    project: Object.freeze({
      id: 'riverside-vtt', name: 'Riverside · VTT-reconciled', kind: 'demo', fixture: 'vtt', timezone: 'Europe/London',
      assessment: Object.freeze({ mode: 'scenario', asOf: SCENARIO.assessmentDate, period: '6w' }),
      savedViews: Object.freeze({ overviewCut: Object.freeze({ storey: 'Level_02', note: 'Saved demo view: model cut above Level_02 (+59.700)' }) }),
      disclosure: 'Riverside · VTT-reconciled runs on the actual VTT NordicLCA Office Concrete BuildingPermit dataset in ACC. The building, its components, documents, model checks and geometric findings are actual; construction dates, owners, purchase orders, approvals and review decisions are simulated and marked as such, field by field.',
    }),
    acc: 'link-current',
    rules: Object.freeze({ id: 'vtt-reconciled', lookaheadDays: 42, recoveryMarginDays: 1, unknownEvidence: 'insufficient' }),
    source: 'rows', get rows() { return reconciledDataset()?.registers ?? {}; }, provenance: 'SIMULATED_WORKFLOW', rowProvenance: true,
    get fileMappings() { return reconciledDataset()?.fileMappings ?? []; },
  }),
  /** Phase 2.3.1: an isolated copy of the VTT-reconciled records for document-change tests. Not linked to ACC: its
   *  governance documents are local test files uploaded as versions, so the ACC project is never changed. */
  'vtt-kg-test': Object.freeze({
    project: Object.freeze({
      id: 'riverside-kg-test', name: 'Knowledge change test · copy of Riverside VTT', kind: 'test', fixture: 'vtt-kg-test', timezone: 'Europe/London',
      assessment: Object.freeze({ mode: 'scenario', asOf: SCENARIO.assessmentDate, period: '6w' }),
      savedViews: Object.freeze({}),
      disclosure: 'Isolated test project: a copy of the Riverside · VTT-reconciled records with local test versions of the governance documents. Not linked to ACC; nothing here changes the ACC project or the Riverside · VTT project.',
    }),
    acc: null,
    rules: Object.freeze({ id: 'vtt-kg-test', lookaheadDays: 42, recoveryMarginDays: 1, unknownEvidence: 'insufficient' }),
    source: 'rows', get rows() { return reconciledDataset()?.registers ?? {}; }, provenance: 'SIMULATED_WORKFLOW', rowProvenance: true,
  }),
  northgate: Object.freeze({
    project: Object.freeze({
      id: 'northgate-test', name: NORTHGATE.name, kind: 'test', fixture: 'northgate', timezone: 'America/Chicago',
      assessment: Object.freeze({ mode: 'scenario', asOf: NORTHGATE.assessmentDate, period: '4w' }),
      savedViews: Object.freeze({}),
      disclosure: 'Northgate Health Centre is a fictional, isolated test dataset used to verify the platform with a second project. It is not linked to ACC and has no BIM models.',
    }),
    acc: null,
    rules: Object.freeze({ id: 'northgate-default', lookaheadDays: 28, recoveryMarginDays: 1, unknownEvidence: 'insufficient' }),
    source: 'rows', rows: NORTHGATE_ROWS, provenance: NORTHGATE.provenance,
  }),
});
export const fixtureById = id => FIXTURES[id] ?? null;
