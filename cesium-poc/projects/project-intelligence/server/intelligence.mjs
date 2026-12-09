/**
 * /api/project-intelligence/intel/*: the shared intelligence layer.
 *
 * Every route works on ONE Project Intelligence project, named by the `x-pi-project` header (or `?project=`); without
 * one, the store's default project. Records, imports, mappings, settings and rule sets never cross projects. ACC files
 * and the converted BIM models belong to the ACC project currently mapped (Phase 1): a PI project uses them only while
 * it is LINKED to that ACC project, so switching the ACC mapping never associates one project's records with another
 * project's files or models.
 *
 * Read routes take an assessment context (see src/model/assessment.js):
 *   mode=scenario|live · asOf=YYYY-MM-DD · period=7d|2w|4w|6w|8w|12w|custom · start · end · discipline · level · zone · owner · status
 * Missing values come from the project's defaults. `date=` is accepted as asOf (earlier clients).
 *
 *   GET    /intel/projects                         projects, the default, loadable fixtures
 *   POST   /intel/projects                         {name, timezone} create (configuration rights)
 *   PUT    /intel/projects/ID                      {name?, timezone?, assessment?, savedViews?, linkAcc?} (configuration rights)
 *   DELETE /intel/projects/ID                      remove a project and all its data (configuration rights)
 *   POST   /intel/fixtures/ID/load                 load a demo or test dataset into its own project
 *   GET    /intel/config                           the project's readiness rule set, history, whether this user may edit
 *   PUT    /intel/config                           {rules, note[, assessment]} save a new version (configuration rights; validated)
 *   GET    /intel/overview?ctx                     the assessment: window, KPIs, activities, facets, cross-disciplinary links
 *   GET    /intel/activities/ID?ctx                one activity: prerequisites, upstream chains, downstream exposure, model mapping
 *   GET    /intel/delivery?ctx                     MIDP reconciliation in the assessment window
 *   GET    /intel/data                             registers, imports, coverage, provenance, mappings, unmatched records, missing data
 *   GET    /intel/perspectives/ROLE?ctx            a role's filtered view of the same records
 *   PUT    /intel/settings                         {assessmentDate} the project's default scenario date
 *   POST   /intel/registers/ID/preview | import    register files (see registers.mjs)
 *   GET    /intel/registers/ID/template.xlsx | sample.xlsx | sample.csv
 *   POST   /intel/scenario/load                    {fixture?} = /intel/fixtures/riverside/load (earlier clients)
 *   DELETE /intel/scenario                         remove the project's synthetic records
 *   PUT    /intel/file-mappings/DEL                {itemId} confirm a MIDP ↔ ACC file mapping   ·   DELETE to remove
 *   GET    /intel/model-catalog                    storeys and class counts of the converted models
 *   PUT    /intel/model-mappings/ACT               {code, storeyGlobalId?, ifcClasses?, globalIds?} confirm   ·   DELETE .../ACT/CODE
 *   GET    /intel/model-mappings/ACT/elements      GlobalIds to highlight, per model (confirmed mappings only)
 *
 * Nothing here writes to ACC. Synthetic records are never uploaded anywhere.
 */
import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApsError } from '../../../shared/server/aps/oauth.mjs';
import { REGISTERS, registerById } from '../src/model/schema.js';
import { PROVENANCE } from '../src/model/provenance.js';
import { assessReadiness, indexRecords } from '../src/model/readiness.js';
import { AssessmentError, applyFilters, contextFromParams, localDate, resolveAssessment } from '../src/model/assessment.js';
import { deliveryProgress, deliveryState, suggestFiles } from '../src/model/reconcile.js';
import { PERSPECTIVES } from '../src/model/perspectives.js';
import {
  ALL_VERIFICATION_FIELDS, CATEGORIES, GATE_POLICIES, KIND_DEFAULTS, MIN_VERIFICATION_FIELDS, PROTECTED_CATEGORIES, STATUS, UNKNOWN_POLICIES, normaliseRules, validateRules,
} from '../src/model/rules.js';
import { FIXTURES, fixtureById, reconciledDataset } from '../scenario/fixtures.mjs';
import { DATE_FORMATS, IMPORT_ORDER, RegisterError, processRegisterFile, readRegisterFile, suggestMapping, toCsv } from './registers.mjs';
import { MappingError, catalogOf, proposeMappings, resolveMapping } from './modelMapping.mjs';
import { PROJECT_ID, openStore } from './store.mjs';
import { createKnowledgeRoutes } from './knowledge/routes.mjs';
import { createRequirementRoutes } from './requirements/routes.mjs';
import { createEquipmentRoutes } from './equipment/routes.mjs';
import { annotate, disciplineOf, peopleFor, personaRoles, projectRoleNames, projectWorkItems, reconciliationIndex, registerItems, registerKpis, roleKpis, waitingViews, PERSONA_PATTERNS, WORK_REGISTERS } from './workspace/projection.mjs';
import { ROLES } from '../src/model/roles.js';
import { createAskRoutes } from './ask/routes.mjs';
import { createReportRoutes } from './reports/routes.mjs';

export const REGISTERS_DIR = fileURLToPath(new URL('../registers/', import.meta.url));
const REVIEW_PACK = fileURLToPath(new URL('../scenario/vtt/knowledge-review-2.3.1.json', import.meta.url));
/** The prepared Phase 2.3.1 review for the VTT project: proposed decisions only, applied by an authorised person. */
const readReviewPack = () => (existsSync(REVIEW_PACK) ? JSON.parse(readFileSync(REVIEW_PACK, 'utf8')) : null);
const EVIDENCE_URL = new URL('../scenario/vtt/evidence.json', import.meta.url);
const SIMULATED = new Set([PROVENANCE.SYNTHETIC_DEMO, PROVENANCE.SIMULATED_WORKFLOW]);
/** Classes held in the HVAC model's on-demand piping part (a highlight on them needs that part loaded). */
const PIPING_CLASSES = new Set(['IfcPipeSegment', 'IfcPipeFitting', 'IfcValve', 'IfcCovering', 'IfcPump', 'IfcFlowMeter', 'IfcSanitaryTerminal', 'IfcWasteTerminal', 'IfcSpaceHeater']);
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Who may change project configuration (rule sets, project settings). Dashboard roles are perspectives, not rights:
 * with PI_ADMIN_KEY set, the request must carry it (`x-pi-admin-key`); otherwise only requests from the server itself
 * (a local development session) may configure. Everyone may read the configuration.
 */
export function defaultCanConfigure(req, env = process.env) {
  const key = String(env.PI_ADMIN_KEY ?? '');
  if (key) {
    const given = Buffer.from(String(req.headers?.['x-pi-admin-key'] ?? ''));
    const ok = given.length === Buffer.byteLength(key) && timingSafeEqual(given, Buffer.from(key));
    return ok ? { ok: true, basis: 'administrator key' } : { ok: false, reason: 'Changing project configuration needs the administrator key.' };
  }
  return LOOPBACK.has(req.socket?.remoteAddress) ? { ok: true, basis: 'local administrator session' }
    : { ok: false, reason: 'Project configuration can be changed only by an administrator (set PI_ADMIN_KEY on the server and enter it in Settings).' };
}

export function createIntelligence({ dataDir, getInventory, getReadyModels, readModelIndex, requireAps, getAccProject = () => null,
  actor = () => 'user', registersDir = REGISTERS_DIR, now, clock = () => new Date(), canConfigure = defaultCanConfigure,
  readAccFile = async () => { throw new ApsError('ACC_UNAVAILABLE', 503, 'ACC file reading is not configured.'); }, env = process.env, knowledgeProvider = undefined, askProvider = undefined, askLimits = {}, logger = console, fileCategories = () => ({}),
  modelStore = { list: () => [], elements: () => [], metadata: () => null, metadataState: () => [], startMetadata: () => {}, cancelMetadata: () => false }, requirementDocuments = () => [], equipmentDocuments = () => [] }) {
  const root = openStore(join(dataDir, 'pi.sqlite'), now ? { now } : {});
  const indexCache = new Map();

  // ---- projects ----

  /** The project record a fixture creates (ACC link per the fixture). */
  function fixtureProject(fixture) {
    const acc = fixture.acc === 'link-current' ? getAccProject() : null;
    return { ...structuredClone(fixture.project), ...(acc ? { acc } : {}), accProjectId: acc?.projectId ?? null, accProjectName: acc?.projectName ?? null };
  }
  function ensureFixtureProject(fixture) {
    let project = root.project(fixture.project.id);
    if (!project) {
      project = root.saveProject(fixtureProject(fixture));
      root.forProject(project.id).saveRules(normaliseRules(fixture.rules), 'fixture', `${fixture.project.name}: original assessment configuration`);
    }
    if (!root.meta('defaultProject')) root.setMeta('defaultProject', project.id);
    return project;
  }

  // A store from before projects existed: its data becomes a project of its own, never shared.
  const legacy = root.legacyProvenance();
  if (legacy) {
    const demo = Boolean(legacy[PROVENANCE.SYNTHETIC_DEMO]) && Object.keys(legacy).every(p => p === PROVENANCE.SYNTHETIC_DEMO);
    const project = demo ? ensureFixtureProject(FIXTURES.riverside)
      : root.saveProject({ id: 'project-1', name: 'Imported project', kind: 'project', timezone: 'UTC', assessment: { mode: 'live', period: '6w' }, savedViews: {}, ...(getAccProject() ? { acc: getAccProject() } : {}), accProjectId: getAccProject()?.projectId ?? null, accProjectName: getAccProject()?.projectName ?? null });
    root.migrateLegacy(project.id);
    if (!root.meta('defaultProject')) root.setMeta('defaultProject', project.id);
  }

  function projectOf(req, url) {
    const requested = String(req.headers?.['x-pi-project'] ?? '') || url.searchParams.get('project') || '';
    if (requested) {
      if (!PROJECT_ID.test(requested)) throw new ApsError('INVALID_PROJECT', 400, 'Invalid project id.');
      const project = root.project(requested);
      if (!project) throw new ApsError('PROJECT_NOT_FOUND', 404, `No Project Intelligence project "${requested}".`);
      return project;
    }
    const fallback = root.meta('defaultProject');
    return (fallback && root.project(fallback)) || root.projects()[0] || null;
  }
  const requireProject = project => {
    if (!project) throw new ApsError('NO_PROJECT', 409, 'No Project Intelligence project exists yet.', 'Create a project or load the demonstration dataset in Settings.');
    return project;
  };

  /** The project's OWN ACC connection (Phase 2.4: one per project, no global selection). */
  function accLink(project) {
    const acc = project ? getAccProject(project) : null;
    const linked = Boolean(acc?.projectId);
    return { linked, projectId: acc?.projectId ?? null, projectName: acc?.projectName ?? null, hubName: acc?.hubName ?? null, mock: Boolean(acc?.mock), folders: acc?.folders ?? [],
      state: linked ? 'linked' : 'not_linked' };
  }
  const itemsFor = project => (accLink(project).linked ? getInventory(project)?.items ?? [] : []);

  function publicProject(project) {
    if (!project) return null;
    const store = root.forProject(project.id);
    const saved = store.rules();
    return { id: project.id, name: project.name, kind: project.kind ?? 'project', fixture: project.fixture ?? null, timezone: project.timezone ?? 'UTC', type: project.type ?? null, description: project.description ?? null,
      assessment: project.assessment ?? { mode: 'live', period: '6w' }, savedViews: project.savedViews ?? {}, disclosure: project.disclosure ?? null,
      acc: accLink(project), recordCount: store.records().length, rulesVersion: saved?.version ?? 0, localToday: localDate(project.timezone ?? 'UTC', clock()) };
  }

  function rulesOf(project) {
    const saved = root.forProject(project.id).rules();
    return normaliseRules(saved ? { ...saved.rules, version: saved.version } : { id: `${project.id}-default`, version: 0 });
  }

  // ---- models (only for a project linked to the mapped ACC project) ----

  const indexes = project => {
    if (!accLink(project).linked) return {};
    const out = {};
    for (const model of getReadyModels(project)) {
      const ck = `${project.id}|${model.key}`;
      if (!indexCache.has(ck)) { const index = readModelIndex(project, model.key); if (index) indexCache.set(ck, index); }
      if (indexCache.has(ck)) out[model.code] = { ...indexCache.get(ck), code: model.code, discipline: model.discipline ?? indexCache.get(ck).discipline, reference: Boolean(model.reference), key: model.key, versionId: model.versionId, versionNumber: model.versionNumber };
    }
    return out;
  };

  // ---- assessment ----

  function assessmentContext(project, url) {
    const request = url ? contextFromParams(url.searchParams) : { filters: {} };
    const defaults = { ...(project.assessment ?? {}), timezone: project.timezone ?? 'UTC' };
    return { ...resolveAssessment(request, defaults, clock()), filters: request.filters };
  }

  function context(project, url) {
    const store = root.forProject(project.id);
    // Confirmed Project Knowledge dependencies join the engine's inputs (nothing unconfirmed does).
    const kg = knowledge.derived(store);
    const replaced = new Map(kg.replaced.map(r => [`${r.kind}|${r.id}`, r]));
    // Approved-rule validation findings (Phase 2.5.1) join as Model Audit records: they affect readiness only where a
    // prerequisite link the project validated points at them.
    const records = [...store.records().map(r => replaced.get(`${r.kind}|${r.id}`) ?? r), ...kg.added, ...requirements.derived(project, store)];
    const db = indexRecords(records);
    const rules = rulesOf(project);
    const ctx = assessmentContext(project, url);
    const full = assessReadiness(records, { assessmentDate: ctx.assessmentDate, windowStart: ctx.windowStart, windowEnd: ctx.windowEnd, rules });
    const assessment = applyFilters(full, ctx.filters);
    const items = itemsFor(project);
    const fileMappings = new Map(store.mappings('file').map(m => [m.key, m]));
    const reviews = [...db.review.values()];
    const delivery = [...db.deliverable.values()].map(d => {
      const mapping = fileMappings.get(d.id) ?? null;
      const item = mapping ? items.find(i => i.itemId === mapping.itemId) ?? null : null;
      const fileMapping = mapping && { ...mapping, itemName: item?.name ?? mapping.itemName, versionNumber: item?.latestVersion?.versionNumber ?? null, cdeState: item?.cdeState ?? null,
        webViewUrl: item?.webViewUrl ?? null, versionId: item?.latestVersion?.versionId ?? null, missingFromInventory: !item };
      const state = deliveryState(d, reviews, fileMapping, { rules });
      return { id: d.id, title: d.title, discipline: d.discipline, type: d.type, documentNumber: d.documentNumber ?? null, requiredRevision: d.requiredRevision ?? null,
        dueDate: d.dueDate, siteNeedDate: d.siteNeedDate ?? null, promisedDate: d.promisedDate ?? null, acceptance: d.acceptance, team: d.team, owner: d.owner ?? null,
        dependsOn: d.dependsOn ?? [], ...state,
        /** Every review record of this deliverable, newest revision first (revision history for the detail drawer). */
        reviews: reviews.filter(r => r.deliverableId === d.id).map(r => ({ id: r.id, revision: r.revision, status: r.status, reviewer: r.reviewer, intendedUse: r.intendedUse,
          submittedOn: r.submittedOn ?? null, decidedOn: r.decidedOn ?? null, promisedDecisionDate: r.promisedDecisionDate ?? null, supersedes: r.supersedes ?? null,
          supersededRecipients: r.supersededRecipients ?? null, acknowledgement: r.acknowledgement ?? null, provenance: r._meta?.provenance }))
          .sort((x, y) => String(y.revision).localeCompare(String(x.revision), undefined, { numeric: true })),
        progress: deliveryProgress(d, state.state, { assessmentDate: ctx.assessmentDate, windowEnd: ctx.windowEnd, rules }), fileMapping,
        suggestions: mapping ? [] : suggestFiles(d, items).map(s => ({ itemId: s.item.itemId, name: s.item.name, cdeState: s.item.cdeState, version: s.item.latestVersion?.versionNumber, basis: s.basis, confidence: s.confidence })),
        relatedActivities: full.activities.filter(a => a.prerequisites.some(p => (p.kind === 'deliverable' && p.refId === d.id) || (p.kind === 'review' && db.review.get(p.refId)?.deliverableId === d.id))).map(a => a.activityId),
        provenance: d._meta?.provenance, source: { register: d._meta?.register, fileName: d._meta?.fileName, row: d._meta?.row, importedAt: d._meta?.importedAt } };
    });
    return { project, store, records, db, rules, ctx, full, assessment, items, delivery, fileMappings };
  }

  const contextOut = ctx => ({ mode: ctx.mode, assessmentDate: ctx.assessmentDate, windowStart: ctx.windowStart, windowEnd: ctx.windowEnd, period: ctx.period,
    periodLabel: ctx.periodLabel, timezone: ctx.timezone, localToday: ctx.localToday, filters: ctx.filters });

  function modelMappingsFor(store, activityId) {
    return store.mappings('model').filter(m => m.activityId === activityId);
  }
  function mappingSummary(store, activity, idx) {
    const confirmed = modelMappingsFor(store, activity.activityId ?? activity.id).map(m => ({ code: m.code, storeyName: m.storey?.name ?? null, elevation: m.storey?.elevation ?? null,
      ifcClasses: m.ifcClasses, elementCount: m.globalIds.length, confirmedBy: m.confirmedBy, confirmedAt: m.confirmedAt, versionNumber: m.versionNumber,
      stale: Boolean(idx[m.code] && idx[m.code].versionId !== m.versionId), modelAvailable: Boolean(idx[m.code]) }));
    const record = { id: activity.activityId ?? activity.id, name: activity.name, discipline: activity.discipline, storey: activity.storey };
    const { proposals, reason } = confirmed.length ? { proposals: [], reason: null } : Object.keys(idx).length ? proposeMappings(record, idx) : { proposals: [], reason: 'No BIM models are available to this project.' };
    return { status: confirmed.length ? 'mapped' : 'mapping_required', confirmed,
      proposals: proposals.map(p => ({ ...p, versionNumber: idx[p.code]?.versionNumber ?? null, discipline: idx[p.code]?.discipline ?? null })), reason };
  }

  const strip = assessment => ({ ...assessment, all: undefined });

  // ---- datasets ----

  async function loadFixture(id) {
    const fixture = fixtureById(id);
    if (!fixture) throw new ApsError('NOT_FOUND', 404, `No dataset "${id}".`);
    const project = ensureFixtureProject(fixture);
    const store = root.forProject(project.id);
    const results = [];
    for (const registerId of IMPORT_ORDER) {
      const register = registerById(registerId);
      const fileName = fixture.source === 'sample-workbooks' ? `${register.file}.xlsx` : `${register.file}.csv`;
      const bytes = fixture.source === 'sample-workbooks' ? readFileSync(join(registersDir, 'samples', fileName)) : Buffer.from(toCsv(register, fixture.rows[registerId] ?? []));
      if (fixture.source !== 'sample-workbooks' && !(fixture.rows[registerId] ?? []).length) continue;
      const { committed } = await processRegisterFile(store, registerId, { bytes, fileName, provenance: fixture.provenance, commit: true, rowProvenance: Boolean(fixture.rowProvenance) });
      results.push({ register: registerId, ...committed });
    }
    // Deliverables reconciled to an exact ACC item are mapped to it (identity of the file, not its authorisation).
    for (const m of fixture.fileMappings ?? []) if (store.record('deliverable', m.deliverableId) && !store.mapping('file', m.deliverableId)) {
      store.setMapping('file', m.deliverableId, { itemId: m.itemId, itemName: m.itemName, method: m.method }, 'VTT reconciliation (exact ACC item)');
    }
    return { project: publicProject(root.project(project.id)), imports: results };
  }

  // ---- My Workspace (Phase 3): role perspectives projected from the SAME records, assessment and knowledge ----
  const GOVERNANCE = [['aiSuggested', 'AI-suggested relationships awaiting review', 'Suggestions from document text: nothing is applied until an authorised person confirms it.'],
    ['inferred', 'Engineering dependencies awaiting confirmation', 'Documented or inferred dependencies whose engineering applicability an authorised engineer has not confirmed.'],
    ['memberships', 'Role-to-group memberships awaiting review', 'Group memberships the documents imply but do not establish.'], ['aliases', 'Location aliases awaiting review', 'Different names for the same floor or zone; not merged until validated.'],
    ['conflicts', 'Conflicting document statements', 'Documents disagree; not resolved automatically.'], ['missingContacts', 'Roles without an established contact', 'No document assigns a person to the role.'],
    ['versionChanges', 'Document version changes to review', 'Relationships changed in a newer document version.']];
  function workspaceFacts(project, url, req, { alsoInclude = null } = {}) {
    const c = context(project, url);
    const rights = canConfigure(req).ok;
    const st = knowledge.state(c.store, { full: rights });
    const q = knowledge.queueOf(project, c.store, { full: rights });
    const governance = GOVERNANCE.map(([key, label, why]) => ({ category: key, label, why, count: Array.isArray(q[key]) ? q[key].length : 0 })).filter(g => g.count);
    let equipmentGaps = [];
    try { equipmentGaps = equipment.gapsFor(project, requirements, rights).confirmed; } catch { /* no equipment schedules */ }
    // a fixture whose records were later reconciled against actual data shows each record's reconciliation outcome
    const reconciliation = FIXTURES[project.fixture]?.reconciledBy ? reconciliationIndex(reconciledDataset()?.report) : null;
    const items = projectWorkItems({ project, records: c.records, assessment: c.full, assessmentDate: c.ctx.assessmentDate, windowEnd: c.ctx.windowEnd, delivery: c.delivery, st,
      engineeringPending: new Set(q.inferred.map(x => x.relationId)), equipmentGaps, governance, showContacts: rights, reconciliation, alsoInclude });
    return { c, st, q, items, rights };
  }
  function persona(project, f, url) {
    const role = PERSONA_PATTERNS[url.searchParams.get('role')] ? url.searchParams.get('role') : 'project-manager';
    const names = projectRoleNames(f.c.records, f.st);
    const discipline = url.searchParams.get('discipline') || null;
    const override = (() => { try { return JSON.parse(root.forProject(project.id).setting('workspace.personas') ?? 'null'); } catch { return null; } })();
    const acting = (url.searchParams.get('acting') ?? '').split('|').filter(n => names.includes(n));
    const roles = acting.length ? acting : personaRoles(role, discipline, names, override);
    const confirmed = override?.[role]?.length ? override[role].filter(n => names.includes(n)) : null;
    // confirmed: an authorised person mapped the perspective; suggested: matched by role name; unmapped: nothing matches
    const mapping = acting.length ? 'chosen' : confirmed?.length ? 'confirmed' : roles.length ? 'suggested' : 'unmapped';
    return { role, discipline, names, roles, mapping, options: confirmed?.length ? confirmed : names.filter(n => PERSONA_PATTERNS[role].test(n)) };
  }
  function workspaceView(project, url, req) {
    const f = workspaceFacts(project, url, req);
    const p = persona(project, f, url);
    const register = url.searchParams.get('register');
    if (register && !WORK_REGISTERS[register]) throw new ApsError('NOT_FOUND', 404, `No register "${register}".`);
    const view = register ? registerItems(register, f.items, p.role, p.roles, p.discipline) : f.items.map(i => annotate(i, p.role, p.roles, p.discipline)).filter(Boolean);
    const kpis = register ? registerKpis(register, view) : roleKpis(p.role, view, f.items, { activities: f.c.full.summary.activities });
    const waiting = waitingViews(f.items, p.roles);
    const disciplines = [...new Set([...f.items.flatMap(i => i.disciplines), ...p.names.map(disciplineOf)].filter(Boolean))].sort();
    const people = p.roles.map(r => ({ role: r, contact: peopleFor(f.st, r, { showContacts: f.rights }) }));
    const prov = view.reduce((o, i) => ({ ...o, [i.evidence.provenance]: (o[i.evidence.provenance] ?? 0) + 1 }), {});
    return { project: { id: project.id, name: project.name, kind: project.kind, disclosure: project.disclosure ?? null }, role: ROLES.find(r => r.id === p.role), discipline: p.discipline, disciplines,
      persona: { roles: p.roles, options: p.options, people, mapping: p.mapping, basis: { chosen: 'chosen in this view', confirmed: 'confirmed project role mapping', suggested: 'suggested from the role names in the project\'s documents (not confirmed)', unmapped: 'no project role matches this perspective' }[p.mapping] },
      register: register ? { id: register, ...WORK_REGISTERS[register], filter: undefined } : null,
      assessment: f.c.ctx, summary: f.c.full.summary, kpis, items: view, waiting, provenance: prov, canEdit: f.rights, widgets: widgets(project, f, view, p) };
  }
  /** Compact summaries a role's workspace shows next to its list (all from the same items, delivery and models). */
  function widgets(project, f, view, p) {
    const out = { readiness: f.c.full.summary };
    if (['bim-manager'].includes(p.role)) {
      const models = (accLink(project).linked ? getReadyModels(project) : []).filter(m => !m.reference);
      const findings = view.filter(i => i.type === 'model_finding' && i.evidence.currency?.state !== 'superseded');
      const codes = [...new Set([...models.map(m => m.code), ...findings.map(i => i.fields.model).filter(Boolean)])];
      out.modelQuality = codes.map(code => { const m = models.find(x => x.code === code); const fs = findings.filter(i => i.fields.model === code);
        return { code, discipline: m?.discipline ?? disciplineOf(code) ?? code, model: Boolean(m), findings: fs.length, blocking: fs.filter(i => i.priority.tier <= 3).length, ids: fs.map(i => i.id) }; });
    }
    if (['information-manager', 'document-controller', 'design-engineer'].includes(p.role)) {
      const counts = {};
      for (const d of f.c.delivery) counts[d.state] = (counts[d.state] ?? 0) + 1;
      const upcoming = f.c.delivery.filter(d => d.state !== 'authorised' && (d.dueDate ?? d.siteNeedDate)).sort((a, b) => String(a.dueDate ?? a.siteNeedDate).localeCompare(String(b.dueDate ?? b.siteNeedDate))).slice(0, 8)
        .map(d => ({ id: d.id, title: d.title, due: d.dueDate ?? null, siteNeed: d.siteNeedDate ?? null, state: d.state, item: view.find(i => i.sourceId === d.id)?.id ?? null }));
      out.delivery = { counts, total: f.c.delivery.length, upcoming, assessmentDate: f.c.ctx.assessmentDate, windowEnd: f.c.ctx.windowEnd };
    }
    return out;
  }
  /**
   * Role mapping (Data & Mapping › Role mapping): for each perspective, the project roles it acts for: CONFIRMED by an
   * authorised person (setting workspace.personas), else SUGGESTED by role-name match, else UNMAPPED. Who is signed in
   * is reported separately: the demonstration perspective is never an identity.
   */
  function personaMappings(project, url, req) {
    const f = workspaceFacts(project, url, req);
    const names = projectRoleNames(f.c.records, f.st);
    const store = root.forProject(project.id);
    const override = (() => { try { return JSON.parse(store.setting('workspace.personas') ?? 'null') ?? {}; } catch { return {}; } })();
    const history = (() => { try { return JSON.parse(store.setting('workspace.personas.history') ?? '[]'); } catch { return []; } })();
    const perspectives = ROLES.map(r => {
      const confirmed = (override[r.id] ?? []).filter(n => names.includes(n));
      const suggested = personaRoles(r.id, null, names, null);
      return { role: r.id, label: r.label, state: confirmed.length ? 'confirmed' : suggested.length ? 'suggested' : 'unmapped', confirmed, suggested,
        people: (confirmed.length ? confirmed : suggested).map(n => ({ role: n, contact: peopleFor(f.st, n, { showContacts: f.rights }) })) };
    });
    return { project: { id: project.id, name: project.name }, perspectives, projectRoles: names, history: history.slice(0, 20), canEdit: f.rights,
      user: { authenticated: null, basis: 'No signed-in Autodesk user is identified in this session (app access). The role selector is a demonstration perspective, not an identity.' } };
  }
  function savePersonaMapping(project, body, rights, url, req) {
    const role = String(body?.role ?? '');
    if (!ROLES.some(r => r.id === role)) throw new ApsError('INVALID_ROLE', 400, 'Unknown perspective.');
    const f = workspaceFacts(project, url, req);
    const names = projectRoleNames(f.c.records, f.st);
    const chosen = Array.isArray(body?.names) ? [...new Set(body.names.map(String))] : [];
    const unknown = chosen.filter(n => !names.includes(n));
    if (unknown.length) throw new ApsError('UNKNOWN_PROJECT_ROLE', 400, `Not a role named in this project's documents or registers: ${unknown.join(', ')}. No role is invented.`);
    const store = root.forProject(project.id);
    const current = (() => { try { return JSON.parse(store.setting('workspace.personas') ?? 'null') ?? {}; } catch { return {}; } })();
    if (chosen.length) current[role] = chosen; else delete current[role];
    store.setSetting('workspace.personas', JSON.stringify(current));
    const history = (() => { try { return JSON.parse(store.setting('workspace.personas.history') ?? '[]'); } catch { return []; } })();
    history.unshift({ at: new Date().toISOString(), by: actor(req), basis: rights.basis, role, names: chosen, note: String(body?.note ?? '').slice(0, 300) });
    store.setSetting('workspace.personas.history', JSON.stringify(history.slice(0, 50)));
    return personaMappings(project, url, req);
  }
  function workspaceItem(project, url, req, id) {
    const m = /^WI-[A-Za-z]+-(.+)$/.exec(String(id));
    const f = workspaceFacts(project, url, req, { alsoInclude: m ? new Set([m[1]]) : null });
    const p = persona(project, f, url);
    const item = f.items.find(i => i.id === id);
    if (!item) throw new ApsError('NOT_FOUND', 404, 'No such work item in this project.');
    const annotated = annotate(item, p.role, p.roles, p.discipline) ?? { ...item, role: { id: p.role, relevance: 'not in this perspective', actions: [] } };
    const store = root.forProject(project.id);
    const rec = store.records().find(r => r.id === item.sourceId) ?? null;
    let model = null;
    if (['issue', 'auditFinding'].includes(item.sourceKind)) { try { model = highlightFor(project, item.sourceKind, item.sourceId); } catch { model = null; } }
    else if (item.model?.globalIds?.length) { const code = item.model.model ?? null; model = { models: code ? { [code]: item.model.globalIds } : {}, label: `${item.model.globalIds.length} element(s) named by the record`, unmapped: !code }; }
    const inv = itemsFor(project);
    const docName = item.evidence.source;
    const doc = docName ? inv.find(i => i.name === docName) ?? null : null;
    const activity = item.sourceKind === 'activity' ? f.c.full.activities.find(a => a.activityId === item.sourceId) : null;
    const knowledgeCtx = activity ? knowledge.blockerContext(project, store, activity, { showContacts: f.rights }) : null;
    return { item: annotated, record: rec && { kind: rec.kind, id: rec.id, provenance: rec._meta?.provenance ?? rec.recordProvenance ?? null, fieldProvenance: rec.fieldProvenance ?? null, sourceRefs: rec.sourceRefs ?? null, file: rec._meta?.fileName ?? null, row: rec._meta?.row ?? null, importedAt: rec._meta?.importedAt ?? null },
      model, document: doc && { itemId: doc.itemId, name: doc.name, versionNumber: doc.latestVersion?.versionNumber ?? null, versionId: doc.latestVersion?.versionId ?? null, webViewUrl: doc.webViewUrl ?? null, cdeState: doc.cdeState ?? null },
      knowledge: knowledgeCtx, draftable: Boolean(rec), assessment: f.c.ctx };
  }

  function dataView(project) {
    const c = context(project, null);
    const idx = indexes(project);
    const imports = c.store.imports();
    const records = c.records;
    const kindCount = kind => records.filter(r => r.kind === kind).length;
    const registers = REGISTERS.map(register => {
      const last = imports.find(i => i.register === register.id) ?? null;
      return { id: register.id, label: register.label, kind: register.kind, description: register.description, records: kindCount(register.kind),
        lastImport: last && { fileName: last.file_name, importedAt: last.imported_at, provenance: last.provenance, rows: last.rows, created: last.created, updated: last.updated, unchanged: last.unchanged, rejected: last.rejected, errors: last.errors.slice(0, 20) },
        // records computed by approved validation rules (provenance COMPUTED_FINDING) are not an import: say so
        computed: records.filter(r => r.kind === register.kind && r._meta?.provenance === 'COMPUTED_FINDING').length,
        status: !last ? (records.some(r => r.kind === register.kind && r._meta?.provenance === 'COMPUTED_FINDING') ? 'computed' : 'not_imported') : last.rejected ? 'rows_rejected' : 'valid' };
    });
    const provenance = {};
    for (const r of records) provenance[r._meta.provenance] = (provenance[r._meta.provenance] ?? 0) + 1;
    const engineering = c.items.filter(i => i.kind !== 'Placeholder note');
    const mappedItems = new Set([...c.fileMappings.values()].map(m => m.itemId));
    const activities = c.assessment.activities;
    const mappingRows = activities.map(a => ({ activityId: a.activityId, name: a.name, storey: a.storey, discipline: a.discipline, ...mappingSummary(c.store, a, idx) }));
    const missingData = [];
    for (const a of activities.filter(a => a.status === STATUS.INSUFFICIENT_EVIDENCE)) missingData.push({ ref: a.activityId, text: a.explanation });
    const outstandingNoDate = activities.flatMap(a => a.prerequisites.filter(p => ['blocker', 'risk'].includes(p.classification) && !p.recoveryDate && p.kind !== 'activity').map(p => ({ ref: `${a.activityId} → ${p.refId}`, text: `No committed ${p.recoverySource ?? 'recovery date'}.` })));
    missingData.push(...outstandingNoDate);
    for (const d of c.delivery.filter(d => !d.siteNeedDate)) missingData.push({ ref: d.id, text: 'No site need date in the MIDP.' });
    return {
      project: publicProject(project), assessmentDate: c.ctx.assessmentDate, context: contextOut(c.ctx),
      registers, imports: imports.slice(0, 30).map(i => ({ id: i.id, register: i.register, fileName: i.file_name, importedAt: i.imported_at, provenance: i.provenance, rows: i.rows, created: i.created, updated: i.updated, unchanged: i.unchanged, rejected: i.rejected })),
      coverage: [
        ...REGISTERS.map(r => ({ kind: r.kind, label: r.label, count: kindCount(r.kind) })),
        { kind: 'modelMapping', label: 'Activities with confirmed model mapping', count: mappingRows.filter(m => m.status === 'mapped').length, of: activities.length },
        { kind: 'fileMapping', label: 'MIDP deliverables mapped to ACC files', count: c.fileMappings.size, of: kindCount('deliverable') },
      ],
      provenance: { records: provenance, accFiles: c.items.length, accEngineeringFiles: engineering.length, accPlaceholders: c.items.length - engineering.length, vttModels: Object.keys(idx).length,
        inventoryAt: accLink(project).linked ? getInventory(project)?.retrievedAt ?? null : null },
      deliverableMappings: activities.map(a => ({ activityId: a.activityId, name: a.name, status: a.status, links: a.prerequisites.map(p => ({ kind: p.kind, refId: p.refId, classification: p.classification })),
        outstanding: a.directBlockerCount + a.riskCount + a.unknownCount })),
      modelMappings: mappingRows,
      unmatched: {
        midpWithoutFile: c.delivery.filter(d => !d.fileMapping).map(d => ({ id: d.id, title: d.title, state: d.state, suggestions: d.suggestions })),
        accFilesWithoutMidp: engineering.filter(i => !mappedItems.has(i.itemId)).map(i => ({ itemId: i.itemId, name: i.name, kind: i.kind, discipline: i.discipline, cdeState: i.cdeState })),
        activitiesWithoutModel: mappingRows.filter(m => m.status !== 'mapped').map(m => ({ activityId: m.activityId, name: m.name, proposals: m.proposals.length, reason: m.reason })),
      },
      missingData,
      scenarioLoaded: records.some(r => SIMULATED.has(r._meta.provenance)),
    };
  }

  function configView(project, req) {
    const store = root.forProject(project.id);
    const saved = store.rules();
    const rights = canConfigure(req);
    const activities = store.records().filter(r => r.kind === 'activity');
    const values = key => [...new Set(activities.map(a => a[key]).filter(Boolean))].sort();
    return {
      project: publicProject(project), rules: rulesOf(project), version: saved?.version ?? 0,
      history: store.ruleHistory().map(h => ({ version: h.version, changedBy: h.changedBy, changedAt: h.changedAt, note: h.note, rules: h.rules })),
      canEdit: rights.ok, editBasis: rights.ok ? rights.basis : null, editReason: rights.ok ? null : rights.reason,
      catalogue: { kinds: KIND_DEFAULTS, categories: CATEGORIES, protectedCategories: PROTECTED_CATEGORIES, gatePolicies: GATE_POLICIES, unknownPolicies: UNKNOWN_POLICIES,
        verificationFields: ALL_VERIFICATION_FIELDS, minimumVerificationFields: MIN_VERIFICATION_FIELDS, disciplines: values('discipline'), activityTypes: values('activityType') },
    };
  }

  function requireConfigure(req) {
    const rights = canConfigure(req);
    if (!rights.ok) throw new ApsError('FORBIDDEN', 403, rights.reason);
    return rights;
  }

  /** Validates assessment defaults by resolving them; returns the cleaned defaults. */
  function cleanAssessment(input, project) {
    const a = { mode: input?.mode ?? 'scenario', asOf: input?.asOf ?? null, period: input?.period ?? '6w', start: input?.start ?? null, end: input?.end ?? null };
    resolveAssessment({}, { ...a, timezone: project.timezone ?? 'UTC' }, clock());
    return Object.fromEntries(Object.entries(a).filter(([, v]) => v !== null));
  }

  // ---- Project Knowledge (Phase 2.3) ----
  const requirements = createRequirementRoutes({ root, requireConfigure: req => requireConfigure(req), canConfigure, actor, env, provider: knowledgeProvider, models: modelStore, documents: requirementDocuments, readAccFile });
  const knowledge = createKnowledgeRoutes({ root, getInventory, accLink, readAccFile, fileCategories, requireConfigure: req => requireConfigure(req), canConfigure, actor, env,
    provider: knowledgeProvider, reconciledReport: project => (project.fixture === 'vtt' ? reconciledDataset()?.report ?? [] : []),
    reviewPack: project => (project.fixture === 'vtt' ? readReviewPack() : null),
    storeys: project => Object.entries(indexes(project)).flatMap(([model, index]) => (index.storeys ?? []).map(s => ({ model, name: s.name, elevation: s.elevation ?? null }))) });
  // ---- Equipment Intelligence (Phase 2.5.2): schedules → records → the same rule engine, matching and comparison ----
  /** What Ask the Twin's tools may call: the same engines the screens use (read-only), scoped per call to one project. */
  const askFacade = {
    context: (project, url) => context(project, url), workspaceFacts: (project, url, req) => workspaceFacts(project, url, req), workspaceView: (project, url, req) => workspaceView(project, url, req),
    workspaceItem: (project, url, req, id) => workspaceItem(project, url, req, id), highlightFor: (project, kind, id) => highlightFor(project, kind, id),
    knowledge: { state: (store, o) => knowledge.state(store, o), blockerContext: (...a) => knowledge.blockerContext(...a), redact: x => knowledge.redact(x), draft: (...a) => knowledge.draft(...a) },
    store: project => root.forProject(project.id), inventory: project => itemsFor(project), inventoryAt: project => (accLink(project).linked ? getInventory(project)?.retrievedAt ?? null : null),
    models: { list: project => (accLink(project).linked ? modelStore.list(project) : []), elements: (project, key) => modelStore.elements(project, key) }, indexes: project => indexes(project),
    mappingSummary: (store, a, idx) => mappingSummary(store, a, idx),
    // Phase 5.2 (read-only views of the existing engines)
    requirements: { latestResults: (project, store) => requirements.latestResults(project, store), activeRules: store => requirements.activeRules(store) },
    equipment: { register: (project, rights) => equipment.registerFor(project, requirements, rights), profile: (project, key, rights) => equipment.profileFor(project, key, requirements, rights), gaps: (project, rights) => equipment.gapsFor(project, requirements, rights) },
    vttEvidence: project => (project.fixture === 'vtt' ? evidence() : null), staleness: (project, record) => staleness(project, record), personas: (project, url, req) => personaMappings(project, url, req),
  };
  const ask = createAskRoutes({ facade: askFacade, root, canConfigure: req => canConfigure(req), env, provider: askProvider, dataDir, limits: askLimits, logger });
  // ---- Reports and communication (Phase 5.4): the same facade and tools as Ask the Twin; deterministic unless PI_REPORT_AI=on ----
  const reports = createReportRoutes({ facade: askFacade, getTools: () => ask.tools, toolContext: (...a) => ask.toolContext(...a), canConfigure: req => canConfigure(req), actor: req => actor(req), dataDir, env, logger,
    aiProvider: () => ask.providerInfo().provider });
  askFacade.reports = reports;
  const equipment = createEquipmentRoutes({ root, requireConfigure: req => requireConfigure(req), canConfigure, actor, env, provider: knowledgeProvider, models: modelStore, documents: equipmentDocuments, readAccFile,
    knowledgeState: (store, opts) => knowledge.state(store, opts), projectContext: project => { const c = context(project, new URL('http://local/')); return { ...c, assessAt: day => assessReadiness(c.records, { assessmentDate: c.ctx.assessmentDate, windowStart: day, windowEnd: day, rules: c.rules }) }; } });
  requirements.setEquipment({ models: project => equipment.engineModels(project), latest: project => equipment.latest(project) });

  // ---- VTT reconciliation evidence (Phase 2.2) ----

  let evidenceCache;
  const evidence = () => (evidenceCache ??= existsSync(EVIDENCE_URL) ? JSON.parse(readFileSync(EVIDENCE_URL, 'utf8')) : null);
  const currentVersions = project => Object.fromEntries((accLink(project).linked ? getReadyModels(project) : []).map(m => [m.code, { versionId: m.versionId, versionNumber: m.versionNumber }]));
  /** A finding made on a model version that is no longer the current one is potentially stale. */
  function staleness(project, record) {
    const now = currentVersions(project);
    const refs = record.kind === 'auditFinding' ? [{ code: record.model, versionId: record.modelVersionId }]
      : (record.sourceRevisions ?? []).map(r => { const m = /^(\w+) V(\d+)$/.exec(r); return m ? { code: m[1], versionNumber: Number(m[2]) } : null; }).filter(Boolean);
    const stale = refs.filter(r => now[r.code] && (r.versionId ? now[r.code].versionId !== r.versionId : now[r.code].versionNumber !== r.versionNumber));
    return stale.length ? stale.map(r => `${r.code}: finding made on ${r.versionId ? 'an earlier version' : `V${r.versionNumber}`}, current is V${now[r.code].versionNumber}`) : [];
  }
  const fieldProvenance = record => Object.fromEntries(String(record.fieldProvenance ?? '').split(';').map(x => x.trim()).filter(Boolean).map(x => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; }));

  function reconciliationView(project) {
    const ev = evidence(), data = reconciledDataset();
    const fixtures = Object.entries(FIXTURES).map(([id, f]) => ({ id, name: f.project.name, projectId: f.project.id, loaded: Boolean(root.project(f.project.id)) }));
    if (!ev || !data || project.fixture !== 'vtt') return { available: false, project: publicProject(project), fixtures, hasDataset: Boolean(ev && data) };
    const store = root.forProject(project.id);
    const records = store.records();
    const byProv = {};
    for (const r of records) byProv[r._meta.provenance] = (byProv[r._meta.provenance] ?? 0) + 1;
    const idx = indexes(project);
    const activities = records.filter(r => r.kind === 'activity');
    const confirmations = activities.map(a => ({ id: a.id, name: a.name, ...mappingSummary(store, a, idx) })).filter(m => m.status !== 'mapped');
    const stale = records.filter(r => ['auditFinding', 'issue'].includes(r.kind)).map(r => ({ id: r.id, kind: r.kind, stale: staleness(project, r) })).filter(x => x.stale.length);
    return { available: true, project: publicProject(project), fixtures, generatedAt: data.generatedAt, accProject: data.accProject, summary: data.summary,
      live: { records: records.length, byProvenance: byProv, fileMappings: store.mappings('file').length, modelMappingsConfirmed: store.mappings('model').length,
        mappingConfirmationsOutstanding: confirmations.filter(c => c.proposals.length).length, activitiesWithoutModelCoverage: confirmations.filter(c => !c.proposals.length).length,
        scheduleMatchesToConfirm: ev.schedule.matches.filter(m => m.status === 'requires confirmation').length, stale },
      sources: ev.sources, correspondence: ev.correspondence, checks: ev.checks.map(({ failingGlobalIds, ...c }) => ({ ...c, failingSample: failingGlobalIds.slice(0, 5) })),
      clashRules: ev.clashes.rules, requirements: ev.requirements.map(({ levels, names, ...r }) => r), report: data.report };
  }

  /** Everything behind one reconciled record: its fields with provenance, and the actual sources it cites. */
  function evidenceFor(project, kind, id) {
    const store = root.forProject(project.id);
    const record = store.record(kind, id);
    if (!record) throw new ApsError('NOT_FOUND', 404, `No ${kind} ${id}.`);
    const ev = evidence();
    const out = { kind, id, record, fieldProvenance: fieldProvenance(record), provenance: record._meta.provenance, stale: staleness(project, record), sources: [] };
    if (!ev) return out;
    const component = g => ev.components.find(c => c.globalId === g) ?? null;
    const pageOf = (file, page) => (ev.pages[file]?.[page] ? { fileName: file, page, lines: ev.pages[file][page], source: ev.sources.find(s => s.fileName === file) ?? null } : null);
    if (kind === 'issue') {
      const f = ev.clashes.selected.find(x => `${x.rule}:${x.a.globalId}:${x.b.globalId}` === record.sourceIssueId);
      out.finding = f ?? null;
      out.elements = (record.elementGuids ?? []).map(g => component(g) ?? { globalId: g, note: 'Element not in the evidence snapshot' });
    }
    if (kind === 'auditFinding') {
      const c = ev.checks.find(x => x.checkId === `CHK-${record.requirementId}` || x.checkId === record.requirementId);
      out.check = c ? { ...c, failingGlobalIds: c.failingGlobalIds.slice(0, 50) } : null;
      if (c?.sourceDocument) out.sources.push(pageOf(c.sourceDocument, c.page));
    }
    if (kind === 'procurement') {
      out.elements = (record.ifcGlobalIds ?? []).slice(0, 12).map(g => component(g)).filter(Boolean);
      const devices = ev.schedule.devices.filter(d => String(record.equipmentId ?? '').includes(d.deviceId));
      out.scheduleEntries = devices.map(d => ({ ...d, match: ev.schedule.matches.find(m => m.deviceId === d.deviceId) ?? null }));
      for (const d of devices) out.sources.push(pageOf(ev.schedule.fileName, d.page));
    }
    if (kind === 'designInput' && record.sourceDocument) {
      const doc = ev.pages[record.sourceDocument];
      if (doc) for (const p of Object.keys(doc).slice(0, 2)) out.sources.push(pageOf(record.sourceDocument, Number(p)));
    }
    if (kind === 'deliverable' && record.accItemId) {
      out.accFile = ev.sources.find(s => s.accItemId === record.accItemId) ?? null;
      out.accLive = itemsFor(project).find(i => i.itemId === record.accItemId) ?? null;
    }
    if (kind === 'review') out.approval = { source: record.approvalSource ?? 'Simulated', note: 'ACC reviews and approvals were refused for the app token in the capability audit; no ACC approval is shown or inferred.' };
    out.sources = out.sources.filter(Boolean);
    return out;
  }

  /** GlobalIds to show for an issue or an audit finding ({code: [GlobalId]}), and whether the piping part is needed. */
  function highlightFor(project, kind, id) {
    const store = root.forProject(project.id);
    const record = store.record(kind, id);
    if (!record) throw new ApsError('NOT_FOUND', 404, `No ${kind} ${id}.`);
    const ev = evidence();
    const models = {};
    const add = (code, g) => { (models[code] ??= []).push(g); };
    let needsPiping = false, label = '', box = null;
    if (kind === 'issue') {
      const f = ev?.clashes.selected.find(x => `${x.rule}:${x.a.globalId}:${x.b.globalId}` === record.sourceIssueId);
      if (f) { box = { min: [f.point[0] - 4, f.point[1] - 4, f.point[2] - 1.5], max: [f.point[0] + 4, f.point[1] + 4, f.point[2] + 0.6] }; add(f.a.code, f.a.globalId); add(f.b.code, f.b.globalId); needsPiping = [f.a, f.b].some(e => e.code === 'HVAC' && PIPING_CLASSES.has(e.ifcClass)); label = `${record.id} · ${f.a.ifcClass} × ${f.b.ifcClass} · ${record.findingCategory}`; }
    } else if (kind === 'auditFinding') {
      const c = ev?.checks.find(x => x.checkId === `CHK-${record.requirementId}` || x.checkId === record.requirementId);
      for (const g of (c?.failingGlobalIds ?? []).filter(x => /^[0-9A-Za-z_$]{22}$/.test(x))) add(record.model, g);
      label = `${record.id} · ${c?.failing ?? 0} of ${c?.applicable ?? 0} ${record.model} elements fail`;
      needsPiping = record.model === 'HVAC' && /insulation|eriste/i.test(`${record.description}`);
    } else throw new ApsError('NOT_FOUND', 404, 'Only issues and audit findings have model highlights.');
    return { kind, id, models, label, needsPiping, box, stale: staleness(project, record), available: Object.keys(models).length > 0 && accLink(project).linked };
  }

  // ---- HTTP ----

  const sendJson = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(body)); };
  async function readBody(req, limit = 12_000_000) {
    let size = 0; const chunks = [];
    for await (const chunk of req) { size += chunk.length; if (size > limit) throw new ApsError('BODY_TOO_LARGE', 413, 'File too large (limit 8 MB).'); chunks.push(chunk); }
    try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { throw new ApsError('INVALID_JSON', 400, 'The request body is not JSON.'); }
  }
  const importProfiles = store => { try { return JSON.parse(store.setting('import.profiles') ?? '[]'); } catch { return []; } };
  /** A mapping as sent by the client: {columns: {key: {source} | {value}}, dateFormat}; anything else is dropped. */
  const cleanMapping = mapping => {
    if (!mapping || typeof mapping !== 'object') return null;
    const columns = {};
    for (const [k, c] of Object.entries(mapping.columns ?? {})) {
      if (c?.source) columns[k] = { source: String(c.source).slice(0, 200) };
      else if (c?.value !== undefined && String(c.value).trim() !== '') columns[k] = { value: String(c.value).slice(0, 200) };
    }
    return { columns, dateFormat: DATE_FORMATS[mapping.dateFormat] !== undefined ? mapping.dateFormat : 'auto' };
  };
  const fileBody = body => {
    if (!body?.fileName || !body?.contentBase64) throw new ApsError('FILE_REQUIRED', 400, 'fileName and contentBase64 are required.');
    return { fileName: String(body.fileName).slice(0, 200), bytes: Buffer.from(String(body.contentBase64), 'base64') };
  };
  /** An uploaded file, or a file of THIS project's ACC inventory ({accItemId}) read through the project's own connection. */
  const fileFrom = async (req, body, project) => {
    if (!body?.accItemId) return fileBody(body);
    const item = itemsFor(project).find(i => i.itemId === body.accItemId);
    if (!item) throw new ApsError('ITEM_NOT_IN_PROJECT', 404, 'That file is not in this project\'s ACC inventory.');
    return { fileName: item.name, bytes: await readAccFile(req, item.itemId, item.latestVersion.versionId, project) };
  };
  const wrap = error => {
    if (error instanceof RegisterError || error instanceof MappingError || error instanceof AssessmentError) return new ApsError(error.code, error.status, error.message);
    return error;
  };
  const slug = name => String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';

  async function handle(req, res, path, url, method) {
    if (!path.startsWith('/intel/')) return false;
    try {
      let m;
      // -- projects --
      if (method === 'GET' && path === '/intel/projects') {
        sendJson(res, 200, { projects: root.projects().map(publicProject), defaultProject: root.meta('defaultProject'),
          fixtures: Object.entries(FIXTURES).map(([id, f]) => ({ id, name: f.project.name, kind: f.project.kind, projectId: f.project.id, loaded: Boolean(root.project(f.project.id)) })),
          canConfigure: canConfigure(req).ok });
        return true;
      }
      if (method === 'POST' && path === '/intel/projects') {
        requireConfigure(req);
        const body = await readBody(req, 8192);
        const name = String(body.name ?? '').trim();
        if (!name) throw new ApsError('INVALID_PROJECT', 400, 'A project name is required.');
        const timezone = String(body.timezone ?? 'UTC');
        localDate(timezone);
        let id = slug(name); for (let i = 2; root.project(id); i += 1) id = `${slug(name).slice(0, 36)}-${i}`;
        if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(id)) throw new ApsError('INVALID_PROJECT', 400, 'The project name must contain at least two letters or digits.');
        const draft = { id, name, kind: 'project', timezone, assessment: { mode: 'live', period: '6w' }, savedViews: {}, accProjectId: null, accProjectName: null,
          type: String(body.type ?? '').slice(0, 60) || null, description: String(body.description ?? '').slice(0, 500) || null };
        if (body.assessment) draft.assessment = cleanAssessment(body.assessment, draft);
        const project = root.saveProject(draft);
        if (!root.meta('defaultProject')) root.setMeta('defaultProject', id);
        sendJson(res, 201, { project: publicProject(project) });
        return true;
      }
      if ((m = /^\/intel\/projects\/([a-z0-9-]+)$/.exec(path)) && ['PUT', 'DELETE'].includes(method)) {
        requireConfigure(req);
        const project = root.project(m[1]);
        if (!project) throw new ApsError('PROJECT_NOT_FOUND', 404, `No Project Intelligence project "${m[1]}".`);
        if (method === 'DELETE') {
          root.deleteProject(project.id);
          if (root.meta('defaultProject') === project.id) root.setMeta('defaultProject', root.projects()[0]?.id ?? null);
          sendJson(res, 200, { removed: true });
          return true;
        }
        const body = await readBody(req, 16_384);
        const next = { ...project };
        if (body.name !== undefined) { if (!String(body.name).trim()) throw new ApsError('INVALID_PROJECT', 400, 'A project name is required.'); next.name = String(body.name).trim(); }
        if (body.timezone !== undefined) { localDate(String(body.timezone)); next.timezone = String(body.timezone); }
        if (body.assessment !== undefined) next.assessment = cleanAssessment(body.assessment, next);
        if (body.linkAcc === true) {
          // Link to the demonstration ACC connection (earlier clients); a project's own connection is set in Project setup.
          const acc = getAccProject();
          if (!acc) throw new ApsError('NOT_MAPPED', 409, 'No ACC connection to link to; connect this project in Project setup.');
          next.acc = acc; next.accProjectId = acc.projectId; next.accProjectName = acc.projectName;
        } else if (body.linkAcc === false) { delete next.acc; next.accProjectId = null; next.accProjectName = null; }
        for (const k of ['type', 'description']) if (body[k] !== undefined) next[k] = String(body[k] ?? '').slice(0, k === 'type' ? 60 : 500) || null;
        sendJson(res, 200, { project: publicProject(root.saveProject(next)) });
        return true;
      }
      if (method === 'POST' && (m = /^\/intel\/fixtures\/([a-z][a-z0-9-]{0,40})\/load$/.exec(path))) { sendJson(res, 200, await loadFixture(m[1])); return true; }
      if (method === 'POST' && path === '/intel/scenario/load') {
        const body = await readBody(req, 4096);
        const result = await loadFixture(body.fixture ?? 'riverside');
        sendJson(res, 200, result);
        return true;
      }

      const project = projectOf(req, url);

      // -- Ask the Twin (Phase 5.1): server-side model calls and read-only tools, scoped to this project --
      if (path.startsWith('/intel/ask')) return await ask.handle(req, res, path, url, method, project, readBody);
      if (path.startsWith('/intel/reports') || path.startsWith('/intel/comms')) return await reports.handle(req, res, path, url, method, project, sendJson, readBody);

      // -- configuration --
      if (method === 'GET' && path === '/intel/config') { sendJson(res, 200, configView(requireProject(project), req)); return true; }
      if (method === 'PUT' && path === '/intel/config') {
        requireProject(project);
        const rights = requireConfigure(req);
        const body = await readBody(req, 65_536);
        const current = rulesOf(project);
        const policies = Object.fromEntries(Object.keys(current.policies).map(k => [k, { ...current.policies[k], ...(body.rules?.policies?.[k] ?? {}) }]));
        const rules = normaliseRules({ ...current, ...(body.rules ?? {}), policies, id: current.id });
        const errors = validateRules(rules);
        if (errors.length) { sendJson(res, 400, { error: { code: 'INVALID_RULES', message: errors[0], errors } }); return true; }
        let saved = project;
        if (body.assessment) saved = root.saveProject({ ...project, assessment: cleanAssessment(body.assessment, project) });
        const note = String(body.note ?? '').trim().slice(0, 500) || 'Rule set updated';
        const version = root.forProject(project.id).saveRules(rules, `${actor(req)} (${rights.basis})`, note);
        sendJson(res, 200, { version, ...configView(saved, req) });
        return true;
      }

      if (method === 'GET' && path === '/intel/overview') {
        if (!project) { sendJson(res, 200, { project: null, recordCount: 0, summary: null, activities: [] }); return true; }
        const c = context(project, url);
        sendJson(res, 200, { ...strip(c.assessment), project: publicProject(project), context: contextOut(c.ctx), rulesVersion: c.rules.version,
          scenarioLoaded: c.records.some(r => SIMULATED.has(r._meta.provenance)), recordCount: c.records.length,
          groundedRecords: c.records.filter(r => !SIMULATED.has(r._meta.provenance) && r._meta.provenance !== PROVENANCE.UNKNOWN).length });
        return true;
      }
      if (method === 'GET' && (m = /^\/intel\/activities\/([^/]+)$/.exec(path))) {
        const c = context(requireProject(project), url);
        const id = decodeURIComponent(m[1]);
        const a = c.full.activities.find(x => x.activityId === id) ?? c.full.all.get(id);
        if (!a) throw new ApsError('NOT_FOUND', 404, `No activity ${id}.`);
        const successors = [...c.db.activity.values()].filter(x => (x.predecessors ?? []).includes(id)).map(x => ({ id: x.id, name: x.name, plannedStart: x.plannedStart, milestone: x.milestone === 'Yes' }));
        sendJson(res, 200, { assessmentDate: c.ctx.assessmentDate, context: contextOut(c.ctx), notice: c.full.notice, rulesId: c.rules.id, rulesVersion: c.rules.version,
          activity: { ...a, affectedSuccessors: a.affectedSuccessors ?? [] }, successors, model: mappingSummary(c.store, a, indexes(project)),
          knowledge: canConfigure(req).ok ? knowledge.blockerContext(project, c.store, a, { showContacts: true }) : knowledge.redact(knowledge.blockerContext(project, c.store, a, { showContacts: false })) });
        return true;
      }
      /**
       * Validation and coordination evidence for this project's CURRENT model versions recorded by its reconciliation
       * (Riverside Commercial Building is reconciled by the Riverside · VTT dataset, which ran the IFC data-quality checks
       * and the geometric intersection assessment on the same ACC model versions). Read-only; only models whose version
       * matches the checked version are reported as covered; nothing is imported into this project's registers.
       */
      if (method === 'GET' && path === '/intel/reconciliation/evidence') {
        requireProject(project);
        const fx = FIXTURES[project.fixture];
        const sourceFixture = fx?.reconciledBy ?? (project.fixture === 'vtt' ? 'vtt' : null);
        const ds = sourceFixture ? reconciledDataset() : null;
        if (!ds) { sendJson(res, 200, { available: false, note: 'No reconciliation or assessment evidence is recorded for this project.' }); return true; }
        const versions = currentVersions(project);
        const src = FIXTURES[sourceFixture].project;
        const audits = ds.registers.modelAudit ?? [], issues = ds.registers.issues ?? [];
        const sameVersion = code => Boolean(versions[code]?.versionId) && audits.concat([]).some(x => x.model === code && x.modelVersionId === versions[code].versionId);
        const models = Object.entries(versions).map(([code, v]) => ({ code, versionNumber: v.versionNumber, checkedVersion: audits.find(x => x.model === code)?.modelVersionId ? `V${String(audits.find(x => x.model === code).modelVersionId).replace(/^.*version=/, '')}` : null, current: sameVersion(code),
          findings: audits.filter(x => x.model === code).map(x => ({ id: x.id, requirementId: x.requirementId, description: x.description, status: x.status, checkResult: x.checkResult, applicable: x.applicable, passing: x.passing, failing: x.failing, expected: x.expected, actual: x.actual, checkTool: x.checkTool, requirementSource: x.requirementSource, sourcePage: x.sourcePage, affected: (x.affectedGlobalIds ?? []).length, provenance: x.recordProvenance })) }));
        // model pairs from the recorded assessment (its register findings), never assumed
        const pairs = {};
        for (const i of issues) { const k = String(i.disciplines ?? '').replace(/\s*\(.*?\)/g, ''); const e = (pairs[k] ??= { pair: k, findings: 0, unreviewed: 0, categories: new Set(), revisions: new Set() }); e.findings += 1; if (/unreviewed/i.test(i.evidenceStatus ?? '')) e.unreviewed += 1; if (i.findingCategory) e.categories.add(i.findingCategory); for (const r of i.sourceRevisions ?? []) e.revisions.add(r); }
        sendJson(res, 200, { available: true, sameProject: project.fixture === sourceFixture, source: { projectId: src.id, name: src.name }, generatedAt: ds.generatedAt,
          validation: { requirements: ds.summary.requirements, checks: ds.summary.checks, failing: ds.summary.checksFailing, manual: ds.summary.checksManual },
          coordination: { ...ds.summary.coordination, method: issues[0]?.detectionMethod ?? null, tool: issues[0]?.sourceTool ?? null, pairs: Object.values(pairs).map(x => ({ ...x, categories: [...x.categories], revisions: [...x.revisions] })),
            findings: issues.map(i => ({ id: i.id, title: i.title, disciplines: i.disciplines, storey: i.storey, category: i.findingCategory, evidenceStatus: i.evidenceStatus, revisions: i.sourceRevisions ?? [], elements: (i.elementGuids ?? []).length })) },
          models, allCurrent: models.length > 0 && models.every(m => m.current || !m.findings.length) });
        return true;
      }
      if (method === 'GET' && path === '/intel/delivery') {
        const c = context(requireProject(project), url);
        const discipline = c.ctx.filters.discipline;
        const list = c.delivery.filter(d => !discipline || d.discipline === discipline);
        const counts = {};
        for (const d of list) counts[d.progress] = (counts[d.progress] ?? 0) + 1;
        const states = {};
        for (const d of list) states[d.state] = (states[d.state] ?? 0) + 1;
        sendJson(res, 200, { assessmentDate: c.ctx.assessmentDate, context: contextOut(c.ctx), facets: { discipline: [...new Set(c.delivery.map(d => d.discipline).filter(Boolean))].sort() }, deliverables: list.sort((a, b) => (a.siteNeedDate ?? '9').localeCompare(b.siteNeedDate ?? '9')), progress: counts, states, total: list.length,
          inventoryAt: accLink(project).linked ? getInventory(project)?.retrievedAt ?? null : null, acc: accLink(project) });
        return true;
      }
      // Administration views (Data & Mapping, Project setup): configuration rights, decided here, never by the role.
      if (method === 'GET' && path === '/intel/data') { requireConfigure(req); sendJson(res, 200, dataView(requireProject(project))); return true; }
      if (method === 'GET' && path === '/intel/reconciliation') { requireConfigure(req); sendJson(res, 200, reconciliationView(requireProject(project))); return true; }
      if (method === 'GET' && (m = /^\/intel\/evidence\/([a-zA-Z]+)\/([^/]+)$/.exec(path))) { sendJson(res, 200, evidenceFor(requireProject(project), m[1], decodeURIComponent(m[2]))); return true; }
      if (method === 'GET' && (m = /^\/intel\/highlight\/(issue|auditFinding)\/([^/]+)$/.exec(path))) { sendJson(res, 200, highlightFor(requireProject(project), m[1], decodeURIComponent(m[2]))); return true; }
      if (method === 'GET' && path === '/intel/workspace') { sendJson(res, 200, workspaceView(requireProject(project), url, req)); return true; }
      if (method === 'GET' && path === '/intel/workspace/personas') { sendJson(res, 200, personaMappings(requireProject(project), url, req)); return true; }
      if (method === 'PUT' && path === '/intel/workspace/personas') {
        const rights = requireConfigure(req);
        const pr = requireProject(project);
        const body = await readBody(req, 100_000);
        sendJson(res, 200, savePersonaMapping(pr, body, rights, url, req));
        return true;
      }
      if (method === 'GET' && (m = /^\/intel\/workspace\/items\/([^/]+)$/.exec(path))) { sendJson(res, 200, workspaceItem(requireProject(project), url, req, decodeURIComponent(m[1]))); return true; }
      if (method === 'GET' && (m = /^\/intel\/perspectives\/([a-z-]+)$/.exec(path))) {
        const fn = PERSPECTIVES[m[1]];
        if (!fn) throw new ApsError('NOT_FOUND', 404, `No perspective "${m[1]}".`);
        const c = context(requireProject(project), url);
        sendJson(res, 200, { role: m[1], assessmentDate: c.ctx.assessmentDate, summary: c.assessment.summary, ...fn({ db: c.db, assessment: c.assessment, delivery: c.delivery }) });
        return true;
      }
      if (method === 'PUT' && path === '/intel/settings') {
        requireProject(project);
        const body = await readBody(req, 4096);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.assessmentDate ?? ''))) throw new ApsError('INVALID_DATE', 400, 'assessmentDate must be YYYY-MM-DD.');
        const assessment = cleanAssessment({ ...(project.assessment ?? {}), mode: 'scenario', asOf: body.assessmentDate }, project);
        root.saveProject({ ...project, assessment });
        sendJson(res, 200, { assessmentDate: body.assessmentDate, assessment });
        return true;
      }
      if (method === 'POST' && (m = /^\/intel\/registers\/([a-zA-Z]+)\/(preview|import)$/.exec(path))) {
        const store = root.forProject(requireProject(project).id);
        const body = await readBody(req);
        if (m[2] === 'import') requireConfigure(req);
        const { fileName, bytes } = await fileFrom(req, body, requireProject(project));
        const result = await processRegisterFile(store, m[1], { bytes, fileName, provenance: body.provenance, commit: m[2] === 'import', acceptPartial: Boolean(body.acceptPartial), mapping: cleanMapping(body.mapping) });
        sendJson(res, 200, result);
        return true;
      }
      // Column mapping (Phase 2.4): the file's headers, sample rows and a suggested mapping; nothing is imported.
      if (method === 'POST' && (m = /^\/intel\/registers\/([a-zA-Z]+)\/suggest$/.exec(path))) {
        const store = root.forProject(requireProject(project).id);
        const register = registerById(m[1]);
        if (!register) throw new ApsError('NOT_FOUND', 404, 'Unknown register.');
        const { fileName, bytes } = await fileFrom(req, await readBody(req), requireProject(project));
        const parsed = await readRegisterFile(bytes, fileName).catch(error => { throw wrap(error); });
        const profiles = importProfiles(store).filter(p => p.register === register.id);
        const matching = profiles.find(p => Object.values(p.mapping.columns ?? {}).every(c => !c.source || parsed.headers.includes(c.source)));
        sendJson(res, 200, { register: register.id, headers: parsed.headers, sample: parsed.rows.slice(0, 5).map(r => r.cells), rows: parsed.rows.length,
          targets: register.columns.map(c => ({ key: c.key, header: c.header, type: c.type, required: Boolean(c.required), values: c.values ?? null, ref: c.ref ?? null })),
          suggestion: { columns: suggestMapping(register.id, parsed.headers), dateFormat: 'auto' }, profile: matching ?? null, profiles: profiles.map(p => p.name), dateFormats: Object.keys(DATE_FORMATS) });
        return true;
      }
      if (method === 'GET' && path === '/intel/import-profiles') { requireConfigure(req); sendJson(res, 200, { profiles: importProfiles(root.forProject(requireProject(project).id)) }); return true; }
      if (method === 'PUT' && path === '/intel/import-profiles') {
        requireConfigure(req);
        const store = root.forProject(requireProject(project).id);
        const body = await readBody(req, 32_768);
        const name = String(body.name ?? '').trim().slice(0, 80);
        if (!name || !registerById(body.register)) throw new ApsError('INVALID_PROFILE', 400, 'A profile needs a name and a register.');
        const list = importProfiles(store).filter(p => !(p.name === name && p.register === body.register));
        list.push({ name, register: body.register, mapping: cleanMapping(body.mapping), savedAt: new Date().toISOString(), savedBy: actor(req) });
        store.setSetting('import.profiles', JSON.stringify(list.slice(-50)));
        sendJson(res, 200, { profiles: list });
        return true;
      }
      if (method === 'GET' && (m = /^\/intel\/registers\/([a-zA-Z]+)\/(template\.xlsx|sample\.xlsx|sample\.csv)$/.exec(path))) {
        const register = registerById(m[1]);
        if (!register) throw new ApsError('NOT_FOUND', 404, 'Unknown register.');
        const file = m[2] === 'template.xlsx' ? join(registersDir, 'templates', `${register.file}.xlsx`) : m[2] === 'sample.xlsx' ? join(registersDir, 'samples', `${register.file}.xlsx`) : join(registersDir, 'samples', 'csv', `${register.file}.csv`);
        if (!existsSync(file)) throw new ApsError('NOT_FOUND', 404, 'File not generated. Run node tools/pi-registers.mjs.');
        const name = `${register.file}${m[2].startsWith('template') ? '_TEMPLATE' : '_SAMPLE'}.${m[2].split('.').pop()}`;
        res.writeHead(200, { 'content-type': m[2].endsWith('csv') ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(readFileSync(file));
        return true;
      }
      if (method === 'DELETE' && path === '/intel/scenario') { sendJson(res, 200, { removed: root.forProject(requireProject(project).id).deleteWhere(PROVENANCE.SYNTHETIC_DEMO) }); return true; }
      if ((m = /^\/intel\/file-mappings\/([^/]+)$/.exec(path)) && ['PUT', 'DELETE'].includes(method)) {
        const store = root.forProject(requireProject(project).id);
        const deliverableId = decodeURIComponent(m[1]);
        if (!store.record('deliverable', deliverableId)) throw new ApsError('NOT_FOUND', 404, `No MIDP deliverable ${deliverableId}.`);
        if (method === 'DELETE') { store.deleteMapping('file', deliverableId); sendJson(res, 200, { removed: true }); return true; }
        if (!accLink(project).linked) throw new ApsError('ACC_NOT_LINKED', 409, 'This project is not linked to the mapped ACC project, so its files cannot be mapped.');
        const body = await readBody(req, 4096);
        const item = itemsFor(project).find(i => i.itemId === body.itemId);
        if (!item) throw new ApsError('INVALID_MAPPING', 400, 'That file is not in the ACC inventory.');
        if (item.kind === 'Placeholder note') throw new ApsError('INVALID_MAPPING', 400, 'Placeholder README notes cannot be mapped to deliverables.');
        store.setMapping('file', deliverableId, { itemId: item.itemId, itemName: item.name, method: 'manual confirmation' }, actor(req));
        sendJson(res, 200, { mapping: store.mapping('file', deliverableId) });
        return true;
      }
      if (method === 'GET' && path === '/intel/model-catalog') {
        requireAps(req);
        const idx = indexes(requireProject(project));
        sendJson(res, 200, { models: Object.values(idx).map(index => ({ ...catalogOf(index), versionNumber: index.versionNumber })) });
        return true;
      }
      if (method === 'PUT' && (m = /^\/intel\/model-mappings\/([^/]+)$/.exec(path))) {
        requireAps(req);
        const store = root.forProject(requireProject(project).id);
        const activityId = decodeURIComponent(m[1]);
        if (!store.record('activity', activityId)) throw new ApsError('INVALID_MAPPING', 400, `No activity ${activityId}.`);
        const body = await readBody(req, 2_000_000);
        const index = indexes(project)[body.code];
        if (!index) throw new ApsError('INVALID_MAPPING', 400, accLink(project).linked ? `Model ${body.code} is not converted.` : 'This project is not linked to the ACC project whose models are converted.');
        const resolved = resolveMapping(index, { storeyGlobalId: body.storeyGlobalId || null, ifcClasses: [].concat(body.ifcClasses ?? []), globalIds: [].concat(body.globalIds ?? []) });
        store.setMapping('model', `${activityId}|${body.code}`, { activityId, code: body.code, versionId: index.versionId, versionNumber: index.versionNumber, modelKey: index.key,
          ...resolved, basis: body.basis ?? null }, actor(req));
        sendJson(res, 200, { mapping: { activityId, code: body.code, elementCount: resolved.globalIds.length, storey: resolved.storey, ifcClasses: resolved.ifcClasses } });
        return true;
      }
      if (method === 'DELETE' && (m = /^\/intel\/model-mappings\/([^/]+)\/([A-Z]+)$/.exec(path))) {
        const store = root.forProject(requireProject(project).id);
        sendJson(res, 200, { removed: store.deleteMapping('model', `${decodeURIComponent(m[1])}|${m[2]}`) > 0 });
        return true;
      }
      if (method === 'GET' && (m = /^\/intel\/model-mappings\/([^/]+)\/elements$/.exec(path))) {
        requireAps(req);
        const store = root.forProject(requireProject(project).id);
        const activityId = decodeURIComponent(m[1]);
        const idx = indexes(project);
        const mappings = accLink(project).linked ? modelMappingsFor(store, activityId) : [];
        sendJson(res, 200, { activityId, status: mappings.length ? 'mapped' : 'mapping_required',
          models: Object.fromEntries(mappings.map(mp => [mp.code, { globalIds: mp.globalIds, versionNumber: mp.versionNumber, stale: Boolean(idx[mp.code] && idx[mp.code].versionId !== mp.versionId),
            storey: mp.storey, ifcClasses: mp.ifcClasses, confirmedAt: mp.confirmedAt, confirmedBy: mp.confirmedBy }])) });
        return true;
      }
      if (path.startsWith('/intel/knowledge/') && await knowledge.handle(req, res, path, url, method, requireProject(project), sendJson, readBody)) return true;
      if (path.startsWith('/intel/requirements/') && await requirements.handle(req, res, path, url, method, requireProject(project), sendJson, readBody)) return true;
      if (path.startsWith('/intel/equipment/') && await equipment.handle(req, res, path, url, method, requireProject(project), sendJson, readBody, requirements)) return true;
      throw new ApsError('NOT_FOUND', 404, `Unknown route ${method} ${path}.`);
    } catch (error) {
      throw wrap(error);
    }
  }

  return { handle, root, equipment, askFacade, ask, reports, reportGmailAccess: reports.gmailAccess(req => projectOf(req, new URL(req.url ?? '/', 'http://local'))), loadFixture, dataView, context, indexes, projectOf, requireProject, requireConfigure, canConfigure: req => canConfigure(req), publicProject, knowledgeState: store => knowledge.state(store), requirements };
}
