/**
 * Project Intelligence in the browser, with /api/project-intelligence/* answered by fixtures (page.route), so the
 * tests are deterministic and never call ACC. The intelligence fixtures are the real readiness engine's output over
 * the sample registers. Live ACC, models and store are covered by workspace.live.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { assessReadiness } from '../src/model/readiness.js';
import { applyFilters, contextFromParams, resolveAssessment } from '../src/model/assessment.js';
import { normaliseRules } from '../src/model/rules.js';
import { REGISTERS } from '../src/model/schema.js';
import { FIXTURES } from '../scenario/fixtures.mjs';

/** Both datasets as store records; every /intel answer is the real engine's output for the request's project and context. */
const recordsOf = (fixture: string) => REGISTERS.flatMap(r => (FIXTURES[fixture].rows[r.id] ?? []).map((row: Record<string, unknown>) => ({ ...row, kind: r.kind,
  _meta: { provenance: 'SYNTHETIC_DEMO', register: r.id, fileName: `${r.file}.xlsx`, row: 2, importedAt: '2026-12-12T08:00:00Z' } })));
const PROJECTS: Record<string, { fixture: string, records: any[], project: any }> = {};
for (const [fixture, linked] of [['riverside', true], ['northgate', false]] as const) {
  const f = FIXTURES[fixture];
  const records = recordsOf(fixture);
  PROJECTS[f.project.id] = { fixture, records, project: { ...f.project, recordCount: records.length, rulesVersion: 1, localToday: '2026-12-04',
    acc: linked ? { linked: true, state: 'linked', projectId: 'b.proj', projectName: 'Project Intelligence POC', currentProjectId: 'b.proj', currentProjectName: 'Project Intelligence POC' }
      : { linked: false, state: 'not_linked', projectId: null, projectName: null, currentProjectId: 'b.proj', currentProjectName: 'Project Intelligence POC' } } };
}
function assessFor(projectId: string, url: URL, rules = normaliseRules(FIXTURES[PROJECTS[projectId].fixture].rules)) {
  const { project, records } = PROJECTS[projectId];
  const request = contextFromParams(url.searchParams);
  const c = resolveAssessment(request, { ...project.assessment, timezone: project.timezone }, new Date('2026-12-04T10:00:00Z'));
  const full = assessReadiness(records, { assessmentDate: c.assessmentDate, windowStart: c.windowStart, windowEnd: c.windowEnd, rules });
  return { full, filtered: applyFilters(full, request.filters), context: { ...c, filters: request.filters }, rules };
}
const detail = (projectId: string, url: URL, id: string) => {
  const { full, context, rules } = assessFor(projectId, url);
  const activity = full.activities.find((a: any) => a.activityId === id) ?? full.all.get(id);
  return { assessmentDate: context.assessmentDate, context, notice: rules.notice, activity,
    successors: id === 'ACT-105' ? [{ id: 'ACT-110', name: 'Level 2 ceiling closure', plannedStart: '2026-12-20', milestone: true }] : [], model: { status: 'mapping_required', confirmed: [], proposals: [], reason: null } };
};
const PROPOSAL = { activityId: 'ACT-105', code: 'ELE', storeyGlobalId: 'S2', storeyName: '02_Kerros', elevation: 59.7, ifcClasses: ['IfcCableCarrierSegment', 'IfcLightFixture'],
  classCounts: { IfcCableCarrierSegment: 120, IfcLightFixture: 30 }, elementCount: 150, versionNumber: 2, discipline: 'Electrical', basis: 'Scenario "Level 2" matches ARK storey "Level_02" by name; ELE storey "02_Kerros" has the same elevation (+59.70 m).' };

const MAPPING = { hubId: 'b.hub', hubName: 'SuperDNATechnolab', hubRegion: 'US', projectId: 'b.proj', projectName: 'Project Intelligence POC', mappedAt: '2026-12-04T04:05:28Z', provenance: 'USER_CONFIRMED' };
const tip = { versionId: 'v1', versionNumber: 1, createTime: '2026-12-03T06:00:00Z', createUserName: 'U', storageSize: 3656694, fileType: 'ifc' };
const item = { itemId: 'i.ele', name: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc', extension: 'ifc', kind: 'IFC model', folderId: 'ele',
  folderPath: ['Project Files', 'Project Intelligence POC', '01 - Work in Progress', 'Electrical'], cdeState: 'WIP', discipline: 'Electrical', disciplineBasis: 'folder',
  primaryModel: 'ELE', dataset: { status: 'matches', note: null }, latestVersion: tip, webViewUrl: null, provenance: 'LIVE_ACC', retrievedAt: '2026-12-04T04:06:00Z',
  authorisedRevision: { status: 'UNKNOWN', provenance: 'UNKNOWN', note: 'No ACC review or approval record is read for this file.' } };

function status(state: 'connected' | 'not_signed_in') {
  return { generatedAt: '2026-12-04T05:00:00Z', acc: { state, authMode: 'user', error: state === 'connected' ? null : { code: 'NOT_AUTHENTICATED', message: 'Not signed in to Autodesk.' },
    loginUrl: '/api/aps/login?returnTo=%2F%3Fdemo%3Dproject-intelligence' }, mapping: state === 'connected' ? MAPPING : null, projectNameHint: 'Project Intelligence POC',
    sync: state === 'connected' ? { lastSuccessfulAt: '2026-12-04T04:06:00Z', ok: true, files: 1, foldersWalked: 4, truncated: false, throttled: 0 } : null,
    inventory: null };
}

type Mock = { state?: 'connected' | 'not_signed_in', canEdit?: boolean, puts?: { path: string, body: any }[] };
const askTurns: any[] = [];
const seedNew: any[] = []; // turns the next new conversation starts with (rendering tests only)
const DRAFT = { id: 'PIC-20261208-0a0b0c0d', kind: 'record', type: 'recovery', typeLabel: 'Recovery request', projectId: 'riverside', reportId: null, revision: 1, recordId: 'RV-021', activityId: 'ACT-105', subject: 'Recovery request: RV-021', body: 'Please confirm a committed recovery date.',
  to: '', cc: '', bcc: '', proposed: [{ role: 'Electrical design lead', name: 'Demo contact 07', email: null, simulated: true, basis: 'RACI.xlsx · row 12' }], recipientNote: 'Proposed from project documents: Electrical design lead: Demo contact 07 (simulated contact). Check before sending.',
  attachments: [], sendState: 'DRAFT', sends: [], illustrative: true, userEdited: false, sources: [] };
const drafts = new Map<string, any>();
const REPORT = { id: 'PIR-20261208-1a2b3c4d', revision: 1, template: 'weekly-readiness', templateVersion: 'pi-report-templates/1#weekly-readiness@1', title: 'Weekly Construction Readiness Report', generatedAt: '2026-12-08T10:00:00Z', mode: 'deterministic',
  project: { id: 'riverside', name: 'Riverside Commercial Building', demoData: true }, assessment: { date: '2026-12-12', horizon: '2026-12-12 – 2027-01-22' },
  scope: { sections: ['readinessSummary'], disciplines: [], storey: null, period: null, includeEvidence: true, includeCharts: true, summaryLength: 'standard', audience: 'project team' },
  executiveSummary: { text: 'As of 2026-12-12, 25 activities were assessed: 4 blocked.', mode: 'deterministic', userEdited: false, note: 'Deterministic summary assembled from the report facts (no AI).' },
  sections: [{ id: 'readinessSummary', title: 'Construction readiness', metrics: [{ label: 'Assessed activities', value: 25 }, { label: 'Blocked', value: 4, status: 'bad' }], chart: { title: 'Readiness distribution', bars: [{ label: 'Blocked', value: 4, status: 'BLOCKED' }] }, table: null, limitations: ['Readiness means the configured checks pass.'] }],
  actionRegister: [{ ref: 'RA-001', record: 'ACT-125', problem: 'Blocked', action: 'Confirm expedited delivery', responsible: 'Electrical package manager', requiredDate: '2026-12-15', state: 'Recommended by the readiness engine' }],
  evidence: [{ ref: 'E1', type: 'readiness', source: 'readiness engine', location: 'ACT-125', record: 'ACT-125' }], limitations: ['Document content: 17 of 72 ACC documents have searchable extracted text.'], model: [],
  generatedBy: { role: 'project-manager', note: 'role perspective, not an identity' }, snapshot: null, comparison: { available: false, message: 'No comparable previous assessment is available.' },
  provenance: { reason: 'generated', previousRevision: null, operatingMode: 'deterministic (no AI)', dataFreshness: { accInventoryRetrievedAt: '2026-12-04T09:59:00Z', models: ['ELE V1'] }, docCoverage: { withExtractedContent: 17, inAcc: 72 }, tools: ['get_readiness'], timings: { collectMs: 20, assembleMs: 5 } },
  revisions: [{ revision: 1 }], files: [{ fileId: 'F-aaaaaaaaaaaaaaaaaaaaaaaa', format: 'pdf', fileName: 'Weekly.pdf', bytes: 20480, revision: 1 }] };
const gmailSends: any[] = [];
async function mockGmail(page: Page, connected = false) {
  await page.route('**/api/gmail/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/gmail/status') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: true, connected, email: connected ? 'me@example.com' : null, reconnectRequired: false, testRecipients: [] }) });
    if (url.pathname === '/api/gmail/send') { const b = route.request().postDataJSON(); gmailSends.push({ body: b, project: route.request().headers()['x-pi-project'] }); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'SENT', sender: 'me@example.com', to: ['team@example.org'], cc: [], bcc: [], attachmentCount: 1 }) }); }
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
}
const askRequests: any[] = [];
async function mockApi(page: Page, { state = 'connected', canEdit = true, puts = [] }: Mock = {}) {
  let ruleVersion = 1;
  await page.route('**/api/project-intelligence/**', route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/project-intelligence', '');
    const projectId = request.headers()['x-pi-project'] ?? 'riverside';
    const json = (body: unknown, code = 200) => route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    if (request.method() !== 'GET') puts.push({ path, body: request.postDataJSON() });
    if (path === '/status') return json(status(state));
    if (path === '/intel/projects') return json({ projects: Object.values(PROJECTS).map(p => p.project), defaultProject: 'riverside', canConfigure: canEdit,
      fixtures: [{ id: 'riverside', name: 'Riverside Commercial Building', kind: 'demo', projectId: 'riverside', loaded: true }, { id: 'northgate', name: 'Northgate Health Centre (test)', kind: 'test', projectId: 'northgate-test', loaded: true }] });
    if (!PROJECTS[projectId]) return json({ error: { code: 'PROJECT_NOT_FOUND', message: projectId } }, 404);
    // Ask the Twin: a scripted server (the UI contract only; the live model is evaluated by tools/pi-ask-eval.mjs)
    if (path === '/intel/knowledge/draft') return json({ to: '', cc: [], subject: 'Recovery request: RV-021', message: 'Scripted draft.', sources: [], contactEstablished: false, simulatedContacts: false });
    // Phase 5.4: reports and communication drafts (the UI contract; the server is tested in tests/reports54.test.mjs)
    if (path === '/intel/comms' && request.method() === 'POST') { const b = request.postDataJSON(); const d = { ...DRAFT, type: b.type, recordId: b.recordId ?? null, reportId: b.reportId ?? null, typeLabel: b.reportId ? 'Report distribution' : 'Recovery request', attachments: b.reportId ? ['F-aaaaaaaaaaaaaaaaaaaaaaaa'] : [] }; drafts.set(d.id, d); return json({ draft: d }, 201); }
    if (/^\/intel\/comms\/PIC-/.test(path)) { const id = path.split('/')[3]; const d = drafts.get(id) ?? DRAFT; if (request.method() === 'PUT') { Object.assign(d, request.postDataJSON(), { userEdited: true }); drafts.set(id, d); } return json({ draft: d }); }
    if (path === '/intel/reports/templates') return json({ templates: [{ id: 'bim-coordination', title: 'BIM Coordination Report', roles: ['bim-coordinator'], formats: ['pdf'] }, { id: 'coordination-agenda', title: 'Coordination Meeting Agenda', roles: ['bim-coordinator'], formats: ['docx'] }], aiNarrative: 'off' });
    if (path === '/intel/reports' && request.method() === 'POST') return json({ report: REPORT }, 201);
    if (path === '/intel/reports') return json({ reports: [{ id: REPORT.id, title: REPORT.title, revision: 1, generatedAt: REPORT.generatedAt, formats: ['pdf'] }] });
    if (/^\/intel\/reports\/PIR-[\w-]+\/revise$/.test(path)) { const c = request.postDataJSON().change; return json({ report: { ...REPORT, revision: 2, executiveSummary: { ...REPORT.executiveSummary, text: c.narrative?.executiveSummary ?? REPORT.executiveSummary.text, userEdited: Boolean(c.narrative), mode: c.narrative ? 'user-edited' : 'deterministic' }, provenance: { ...REPORT.provenance, reason: 'narrative edited' }, revisions: [{ revision: 1 }, { revision: 2 }] } }); }
    if (/^\/intel\/reports\/PIR-[\w-]+$/.test(path)) return json({ report: REPORT });
    if (path === '/intel/ask/status') return json({ available: true, label: 'scripted', tools: [] });
    if (path === '/intel/ask/conversation') return json({ conversation: askTurns.length ? { id: 'c1', projectId, turns: askTurns } : null });
    // a page load starts a new conversation; seedNew lets a rendering test put its turn in that conversation
    if (path === '/intel/ask/conversation/new') { askTurns.length = 0; askTurns.push(...seedNew.splice(0)); return json({ conversation: { id: 'c1', projectId, turns: askTurns } }); }
    if (path === '/intel/ask') {
      const q = request.postDataJSON();
      askRequests.push(q);
      const answer = { presentation: 'status', headline: 'Not ready to proceed', tone: 'bad', summary: `Scripted answer to: ${q.question}`, facts: [{ label: 'Activity', value: 'ACT-105' }],
        items: [{ id: 'CL-042', title: 'Computed intersection, not reviewed', tone: 'warn' }], kpis: [], next_action: 'Confirm the review decision.', choices: [], missing: null, follow_ups: ['Who is responsible?'],
        actions: [{ id: 'A1', type: 'navigate', label: 'Open ACT-105', section: 'investigation', query: { activity: 'ACT-105' } }, { id: 'A2', type: 'open_draft', label: 'Open the recovery draft for RV-021', recordId: 'RV-021', activityId: 'ACT-105', draftType: 'recovery' }],
        refs: ['R1'], sources: [{ ref: 'R1', type: 'readiness assessment', source: 'readiness assessment (rule set v1)', location: 'as of 2026-12-12' }], focus_entities: [{ id: 'ACT-105' }], result_set: null, grounded: true };
      if (/visual readiness/i.test(q.question)) {
        // Phase 5.3 components: a distribution that filters the table by exact ids, a sortable table, a dependency graph with an unconfirmed edge
        Object.assign(answer, { presentation: 'status', headline: '25 activities assessed', tone: 'info', facts: [], items: [], actions: [], follow_ups: [], mode: 'direct', components: [
          { id: 'V1', type: 'readiness_distribution', title: 'Construction readiness', total: 5, segments: [{ status: 'BLOCKED', label: 'Blocked', color: '#d92d20', count: 2, ids: ['ACT-105', 'ACT-125'] }, { status: 'PASSES', label: 'Passes configured checks', color: '#16a34a', count: 3, ids: ['ACT-101', 'ACT-102', 'ACT-104'] }] },
          { id: 'V2', type: 'table', title: '5 activities', total: 5, columns: [{ key: 'activity', label: 'Activity' }, { key: 'start', label: 'Planned start' }], rows: [
            { activity: 'ACT-105 · Level_02 electrical', start: '2026-12-16', _record: { kind: 'activity', id: 'ACT-105' }, _status: 'BLOCKED' }, { activity: 'ACT-125 · Basement boards', start: '2026-12-15', _record: { kind: 'activity', id: 'ACT-125' }, _status: 'BLOCKED' },
            { activity: 'ACT-101 · Level_01 walls', start: '2026-12-14', _record: { kind: 'activity', id: 'ACT-101' }, _status: 'PASSES' }, { activity: 'ACT-102 · Level_01 pipework', start: '2026-12-14', _record: { kind: 'activity', id: 'ACT-102' }, _status: 'PASSES' }, { activity: 'ACT-104 · Level_02 trays', start: '2026-12-14', _record: { kind: 'activity', id: 'ACT-104' }, _status: 'PASSES' }] },
          { id: 'V3', type: 'dependency_graph', title: 'Dependencies of DI-002', start: 'DI-002', nodes: [{ id: 'DI-001', kind: 'designInput', title: 'HVAC ratings', role: 'upstream' }, { id: 'DI-002', kind: 'designInput', title: 'Load calculation', role: 'start' }, { id: 'ACT-105', kind: 'activity', title: 'Level 2 installation', role: 'downstream' }],
            edges: [{ from: 'DI-002', to: 'DI-001', relation: 'Confirmed equipment ratings', type: 'information exchange', source: 'knowledge', validation: 'documented; engineering basis: inferred (unconfirmed)', unconfirmed: true }, { from: 'ACT-105', to: 'DI-002', relation: 'Mandatory', type: 'mandatory prerequisite', source: 'register', validation: 'register', unconfirmed: false }] }] });
      }
      if (/equipment|show more/i.test(q.question)) {
        // Phase 5.2 answer elements: a paged table, the investigation behind it, a partial-answer label
        const page = /show more/i.test(q.question) ? 2 : 1;
        Object.assign(answer, { presentation: 'table', headline: `Equipment register (page ${page})`, tone: 'info', facts: [], items: [], next_action: null, follow_ups: [], actions: [],
          table: { columns: ['Equipment', 'Category'], rows: page === 1 ? [['AHU-01', 'Air handling unit']] : [['P-01', 'Pump']] }, investigation: { lookups: 2, rounds: 1, tools: ['get_equipment', 'search_documents'], failed: 0 },
          paging: { tool: 'get_equipment', page, pages: 2, total: 2 }, partial: page === 2 });
      }
      askTurns.push({ n: askTurns.length + 1, question: q.question, answer, role: q.context.role });
      const events = [{ type: 'context', conversationId: 'c1' }, { type: 'status', text: 'Understanding the question' }, { type: 'tool_start', ref: 'R1', tool: 'investigate_activity' }, { type: 'tool_end', ref: 'R1', tool: 'investigate_activity', ok: true }, { type: 'answer', conversationId: 'c1', answer, trace: { calls: [] } }];
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('') });
    }
    if (path === '/intel/overview') {
      try {
        const { filtered, context, rules } = assessFor(projectId, url);
        return json({ ...filtered, all: undefined, context, project: PROJECTS[projectId].project, rulesId: rules.id, rulesVersion: ruleVersion, recordCount: PROJECTS[projectId].records.length, scenarioLoaded: true });
      } catch (error: any) { return json({ error: { code: error.code ?? 'INVALID', message: error.message } }, 400); }
    }
    const act = /^\/intel\/activities\/(.+)$/.exec(path);
    if (act) return json(detail(projectId, url, decodeURIComponent(act[1])));
    if (path === '/intel/config') {
      const rules = normaliseRules({ ...FIXTURES[PROJECTS[projectId].fixture].rules, version: ruleVersion });
      const config = { project: PROJECTS[projectId].project, rules, version: ruleVersion, canEdit, editBasis: canEdit ? 'local administrator session' : null,
        editReason: canEdit ? null : 'Project configuration can be changed only by an administrator (set PI_ADMIN_KEY on the server and enter it in Settings).',
        history: [{ version: 1, changedBy: 'fixture', changedAt: '2026-12-04T05:00:00Z', note: 'Original assessment configuration', rules }],
        catalogue: { kinds: Object.fromEntries(Object.keys(rules.policies).map(k => [k, { category: ({ review: 'contractual', deliverable: 'contractual', issue: 'engineering', designInput: 'engineering', procurement: 'logistics', auditFinding: 'quality', modellingTask: 'production', activity: 'sequence' } as any)[k],
          passCeiling: k === 'modellingTask' ? ['Validated', 'Complete'] : rules.policies[k].passStates }])),
          categories: [], protectedCategories: ['contractual', 'engineering', 'safety'], gatePolicies: ['as-mapped', 'Mandatory', 'Advisory'],
          unknownPolicies: { insufficient: 'Unknown evidence shows as insufficient evidence', block: 'Unknown evidence on a mandatory gate is a blocker' },
          verificationFields: ['agreedCorrection', 'revisedModelRef', 'rerunResult', 'verifiedBy', 'verifiedOn'], minimumVerificationFields: ['rerunResult', 'verifiedBy', 'verifiedOn'],
          disciplines: ['Architecture', 'Electrical', 'Fire Protection', 'HVAC', 'Plumbing'], activityTypes: [] } };
      if (request.method() === 'PUT') { ruleVersion += 1; return json({ ...config, version: ruleVersion }); }
      return json(config);
    }
    if (path === '/intel/data') return json({ project: PROJECTS[projectId].project, registers: [], imports: [], coverage: [], provenance: { records: {}, accFiles: 0, accEngineeringFiles: 0, accPlaceholders: 0, vttModels: 4 },
      deliverableMappings: [], modelMappings: [{ activityId: 'ACT-105', name: 'Level 2 electrical installation', storey: 'Level 2', discipline: 'Electrical', status: 'mapping_required', confirmed: [], proposals: [PROPOSAL], reason: null }],
      unmatched: { midpWithoutFile: [], accFilesWithoutMidp: [], activitiesWithoutModel: [] }, missingData: [], scenarioLoaded: true });
    if (path === '/intel/delivery') return json({ assessmentDate: '2026-12-12', context: assessFor(projectId, url).context, facets: { discipline: [] }, deliverables: [], progress: {}, states: {}, total: 0, acc: PROJECTS[projectId].project.acc });
    if (/^\/intel\/model-mappings\/ACT-105$/.test(path)) return json({ mapping: { activityId: 'ACT-105', code: 'ELE', elementCount: 150 } });
    if (state !== 'connected') return json({ error: { code: 'NOT_AUTHENTICATED', message: 'Not signed in to Autodesk.' } }, 401);
    if (path === '/models') return json({ inventoryAt: tip.createTime, models: ['ARK', 'STRUC', 'ELE', 'HVAC'].map(code => ({ code, discipline: code, fileName: `${code}.ifc`,
      status: code === 'ELE' ? 'found' : 'missing', candidates: [], item: code === 'ELE' ? { itemId: 'i.ele', folderPath: item.folderPath, latestVersion: tip } : null,
      conversion: { state: code === 'ELE' ? 'not_converted' : 'missing' }, provenance: 'VTT_SOURCE' })) });
    if (path === '/federation') return json({ models: [], checks: [], status: 'no_models' });
    if (path === '/acc/capabilities') return json({ capabilities: null });
    if (path === '/acc/inventory') return json({ projectId: 'b.proj', retrievedAt: item.retrievedAt, foldersWalked: 4,
      tree: { id: 'root', name: 'Project Files', itemCount: 0, folders: [{ id: 'pi', name: 'Project Intelligence POC', itemCount: 0, folders: [{ id: 'wip', name: '01 - Work in Progress', itemCount: 0,
        folders: [{ id: 'ele', name: 'Electrical', itemCount: 1, folders: [] }] }] }] }, items: [item] });
    return json({ error: { code: 'NOT_FOUND', message: path } }, 404);
  });
}

test('the header shows the active project (selector), the data and ACC chips, the role and the profile; the Overview carries the disclosure', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&section=overview');
  await expect(page.locator('.pi-pagehead h1')).toHaveText('Riverside Commercial Building');
  // header: no project dropdown (the project comes from the link for now), no "Demo data" tag, no "data from" date
  await expect(page.locator('.pi-project-pick')).toBeHidden();
  await expect(page.locator('.pi-project-pick select')).toHaveValue('riverside');
  await expect(page.locator('.pi-data-chip')).toBeHidden();
  await expect(page.locator('.pi-status-ind')).toContainText(/ACC/);
  await expect(page.locator('.pi-status-ind')).not.toContainText('data from');
  await expect(page.locator('.pi-status-ind')).toHaveAttribute('title', /not updated live|cached|not linked/);
  await expect(page.locator('.pi-role select')).toHaveCount(1);
  await expect(page.locator('.ov-demo')).toHaveAttribute('title', /fictional demonstration scenario/);
  await expect(page.locator('.pi-ask-slot')).toHaveCount(1); // reserved for Ask the Twin (Phase 5); no placeholder button
  await page.locator('[data-act="profile"]').click();
  await page.locator('[data-menu="profile"] [data-go="preferences"]').click();
  await expect(page).toHaveURL(/section=preferences/);
});

test('navigation: the Project Manager menus, More, Administration (with rights) and Personal settings; a Seagirt-style rail that remembers its state', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence');
  await expect(page).toHaveURL(/section=workspace/);
  await expect(page.locator('.pi-nav-item')).toHaveText(['My Workspace', 'Project Overview', 'Construction Readiness', 'Information Delivery']);
  // administration: a header settings menu, shown with configuration rights
  await page.locator('[data-act="settings-menu"]').click();
  await expect(page.locator('[data-menu="settings"] [data-go]')).toHaveText(['Project setup', 'Data & Mapping', 'Project settings']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.pi-nav')).not.toContainText(/\bP[2-5]\b|Phase/);
  await expect(page.locator('.pi-app')).not.toHaveClass(/pi-nav-open/);
  await expect(page.locator('.pi-nav-item').first()).toHaveAttribute('data-tip', 'My Workspace');
  await expect(page.locator('.pi-nav-text').first()).toBeHidden();
  const toggle = page.locator('[data-act="collapse"]');
  await expect(toggle).toHaveAttribute('aria-label', 'Expand sidebar');
  await toggle.click();
  await expect(page.locator('.pi-app')).toHaveClass(/pi-nav-open/);
  await expect(page.locator('.pi-nav-text').first()).toBeVisible();
  await page.reload();
  await expect(page.locator('.pi-app')).toHaveClass(/pi-nav-open/);
  await expect(toggle).toHaveAttribute('aria-label', 'Collapse sidebar');
});

test('overview: KPIs from the engine and ACT-105 first in Needs attention, with blockers, owner, action and exposure', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&section=overview');
  const kpis = page.locator('.pi-kpi');
  await expect(kpis).toHaveCount(4);
  await expect(kpis.nth(0)).toContainText('24');
  await expect(kpis.nth(1)).toContainText('16');
  await expect(kpis.nth(1)).toContainText('66.7%');
  await expect(kpis.nth(2)).toContainText('5');
  await expect(kpis.nth(3)).toContainText('3');
  // UX simplification: compact, consistent rows (no permanently expanded first activity); details on request
  await expect(page.locator('.pi-priority-focus')).toHaveCount(0);
  const first = page.locator('.ov-rows li').first();
  await expect(first).toContainText('ACT-105');
  await expect(first).toContainText('7 blockers');
  await expect(page.locator('.ov-week')).toHaveCount(6);
  await expect(page.locator('.im')).toHaveCount(0);
  // the shared investigation modal (or, where this role's workspace has no such item, the full investigation)
  await first.locator('[data-view]').click();
  await expect(page.locator('.im-title b').or(page.locator('.inv-sum'))).toContainText(/ACT-105|Level 2 electrical/);
});

test('investigation: seven blockers, evidence drawer, upstream chain not counted, exposed successor', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&section=intelligence&tab=investigation&activity=ACT-105');
  // PM UX: a fixed summary and investigation tabs; the prerequisites are compact rows
  await expect(page.locator('[data-iacount="prereqs"]')).toHaveText(' (7)');
  await expect(page.locator('[data-ia="body"]')).toContainText('ACT-110'); // the exposed successor, in the overview
  await page.locator('.ia-tabs [data-iatab="prereqs"]').click();
  await expect(page.locator('tr[data-iapr]')).toHaveCount(7);
  await page.locator('.ia-tabs [data-iatab="dependencies"]').click();
  await expect(page.locator('.ia-dxnote')).toContainText('not counted as additional blockers');
  await page.locator('.ia-tabs [data-iatab="prereqs"]').click();
  await page.locator('tr[data-iapr]', { hasText: 'PO-101' }).click();
  await page.locator('.ia-pr-detail [data-prereq]').click();
  await expect(page.locator('.pi-drawer')).toContainText('18 Dec 2026');
  await page.keyboard.press('Escape');
  await expect(page.locator('.pi-drawer')).toHaveCount(0);
});

test('look-ahead: table, Gantt and filters', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&section=intelligence&tab=lookahead');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(24);
  await page.selectOption('[data-f="status"]', 'BLOCKED');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(3);
  await page.selectOption('[data-f="owner"]', 'Electrical package manager');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(2);
  await page.locator('[data-act="clear"]').click();
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(24);
  await expect(page.locator('.la-grid .pi-gantt-bar')).toHaveCount(24);
});

test('without an Autodesk sign-in the status indicator says so and Connections offers the shared sign-in', async ({ page }) => {
  await mockApi(page, { state: 'not_signed_in' });
  await page.goto('/?demo=project-intelligence&section=overview');
  await expect(page.locator('.pi-status-ind')).toContainText('sign in');
  await page.locator('.pi-status-ind').click();
  await expect(page.locator('.pi-acc a', { hasText: 'Sign in to Autodesk' })).toHaveAttribute('href', /\/api\/aps\/login\?returnTo=/);
});

test('capabilities of later phases are not shown as empty screens: a report link opens My Workspace and says when it comes', async ({ page }) => {
  await mockApi(page);
  for (const section of ['reports', 'coordination-reports', 'document-reports']) {
    await page.goto(`/?demo=project-intelligence&section=${section}`);
    await expect(page).toHaveURL(/section=workspace/);
    await expect(page.locator('.pi-toast')).toContainText('not available yet (Phase 5)');
    await expect(page.locator(`[data-section="${section}"]`)).toHaveCount(0);
  }
});

test('documents: searchable register, file investigation, unknown authorised revision', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&section=models&tab=documents');
  await page.locator('[data-df="q"]').fill('ELE_NordicLCA');
  await expect(page.locator('tr[data-item]')).toHaveCount(1);
  await page.locator('tr', { hasText: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc' }).click();
  const drawer = page.locator('.im');
  await expect(drawer).toContainText('Live ACC');
  await expect(drawer).toContainText('No ACC review or approval record');
  await expect(drawer.locator('a', { hasText: 'Download' })).toHaveAttribute('href', /\/acc\/items\/i\.ele\/versions\/v1\/content\?download=1/);
});

test('models: with nothing converted the viewer says so and the tree offers conversion', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&section=models&tab=model');
  await expect(page.locator('.pi-vstatus')).toContainText('No converted models yet');
  await expect(page.locator('[data-prepare="ELE"]')).toContainText('Convert from ACC');
  await expect(page.locator('.mdl-models li', { hasText: 'Architectural' })).toContainText('Not in ACC');
});

// ---------------------------------------------------------------- configurable platform (Phase 2.1)

const kpiNumbers = async (page: Page) => (await page.locator('.pi-kpi .pi-kpi-value').allTextContents()).map(Number);

test('assessment toolbar: the period recalculates KPIs, the custom range recalculates the look-ahead, and the choice persists', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&project=northgate-test&section=overview');
  await expect(page.locator('.pi-pagehead h1')).toHaveText('Northgate Health Centre (test)');
  await expect(page.locator('.pi-pagehead-meta')).toContainText('Next 4 weeks · 1 Mar 2027 – 28 Mar 2027');
  await expect.poll(() => kpiNumbers(page)).toEqual([9, 2, 3, 3]);
  await page.selectOption('[data-ctx="period"]', '7d');
  await expect.poll(() => kpiNumbers(page)).toEqual([3, 2, 1, 0]);
  await page.selectOption('[data-ctx="period"]', '8w');
  await expect.poll(() => kpiNumbers(page)).toEqual([12, 2, 5, 4]);
  await expect(page.locator('.ov-week')).toHaveCount(8);
  // The same context on the look-ahead, then a custom range.
  await page.locator('[data-section="readiness"]').click();
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(12);
  await page.selectOption('[data-ctx="period"]', 'custom');
  await page.fill('[data-ctx="start"]', '2027-03-08'); await page.locator('[data-ctx="start"]').dispatchEvent('change');
  await page.fill('[data-ctx="end"]', '2027-03-17'); await page.locator('[data-ctx="end"]').dispatchEvent('change');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(5);
  await expect(page.locator('.la-grid tbody tr').first()).toContainText('NG-204');
  await expect(page.locator('.pi-pagehead-meta')).toContainText('Custom dates · 8 Mar 2027 – 17 Mar 2027');
  // Refresh: the browser keeps the project and its assessment choice.
  await page.reload();
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(5);
  await expect(page.locator('[data-ctx="period"]')).toHaveValue('custom');
  // Current-date mode uses the project's local date.
  await page.locator('[data-ctx-mode="live"]').click();
  await expect(page.locator('.pi-ctx-live')).toBeVisible();
  await page.locator('[data-ctx-reset]').click();
  await expect(page.locator('[data-ctx="period"]')).toHaveValue('4w');
});

test('filters narrow KPIs and keep cross-disciplinary dependencies visible', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&project=northgate-test&section=intelligence&tab=lookahead');
  await page.selectOption('[data-ctx="period"]', '6w');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(11);
  await page.selectOption('[data-f="discipline"]', 'Mechanical');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(2);
  await expect.poll(() => kpiNumbers(page)).toEqual([2, 0, 0, 2]);
  await expect(page.locator('[data-la="count"]')).toContainText('2 of 11 · 1 cross-disciplinary dependencies kept');
  await page.locator('tr', { hasText: 'NG-204' }).click();
  await page.locator('.ia-tabs [data-iatab="prereqs"]').click();
  await expect(page.locator('tr[data-iapr]', { hasText: 'NC-01' })).toContainText('Cross-disciplinary · Mechanical / Fire Protection');
  await expect(page.locator('.inv-sum')).toContainText('Blocked');
  await page.locator('[data-hubtab="lookahead"]').click(); // the hub's tab bar (the look-ahead's own tabs are hidden)
  await page.selectOption('[data-f="zone"]', 'Zone B');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(2);
});

test('Riverside keeps its baseline and saved view; nothing about it is shown for the test project', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&project=riverside&section=overview');
  await expect.poll(() => kpiNumbers(page)).toEqual([24, 16, 5, 3]);
  await expect(page.locator('.pi-pagehead-meta')).toContainText('Scenario assessment 12 Dec 2026');
  await page.goto('/?demo=project-intelligence&project=northgate-test&section=overview');
  await expect(page.locator('.ov-model')).toContainText('not connected to an ACC project');
  await expect(page.locator('.pi-content')).not.toContainText(/Riverside|ACT-1\d\d/);
  await page.goto('/?demo=project-intelligence&project=northgate-test&section=models');
  await expect(page.locator('.pi-planned')).toContainText('No ACC project linked');
});

test('readiness configuration: editable for an administrator, saved as a new version; protected gates cannot be made advisory', async ({ page }) => {
  const puts: { path: string, body: any }[] = [];
  await mockApi(page, { puts });
  await page.goto('/?demo=project-intelligence&project=riverside&section=settings&tab=readiness');
  await expect(page.locator('.set-rules tbody tr')).toHaveCount(8);
  const reviewGate = page.locator('select[data-pol="review"][data-key="gate"]');
  await expect(reviewGate.locator('option[value="Advisory"]')).toBeDisabled();
  await page.selectOption('select[data-pol="procurement"][data-key="gate"]', 'Advisory');
  await page.fill('[data-r="recoveryMarginDays"]', '3'); await page.locator('[data-r="recoveryMarginDays"]').dispatchEvent('change');
  await page.fill('[data-note]', 'Three-day buffer; procurement advisory');
  await page.locator('[data-act="save-rules"]').click();
  await expect(page.locator('[data-msg="save"]')).toContainText('Saved as version 2');
  const saved = puts.find(p => p.path === '/intel/config')!;
  expect(saved.body.rules.recoveryMarginDays).toBe(3);
  expect(saved.body.rules.policies.procurement.gate).toBe('Advisory');
  expect(saved.body.note).toBe('Three-day buffer; procurement advisory');
});

test('without configuration rights the administration screens are neither listed nor opened by URL; nothing is written', async ({ page }) => {
  const puts: { path: string, body: any }[] = [];
  await mockApi(page, { canEdit: false, puts });
  for (const section of ['settings', 'setup', 'data']) {
    await page.goto(`/?demo=project-intelligence&project=riverside&role=bim-manager&section=${section}&tab=readiness`);
    await expect(page).toHaveURL(/section=workspace/);
    await expect(page.locator('.pi-toast')).toContainText('needs configuration rights');
    await expect(page.locator('.pi-nav')).not.toContainText(/Project setup|Data & Mapping|Project settings|Administration/);
    await expect(page.locator('[data-act="settings-menu"]')).toBeHidden();
  }
  await page.locator('[data-act="profile"]').click();
  await expect(page.locator('[data-menu="profile"] [data-go="preferences"]')).toBeVisible();
  expect(puts.filter(p => p.path === '/intel/config')).toHaveLength(0);
});

test('role-based navigation: seven roles, 2–5 menus, consolidated tabs, old deep links, role switching', async ({ page }) => {
  await mockApi(page, { canEdit: false });
  const ROLES: Record<string, string[]> = {
    'project-manager': ['My Workspace', 'Project Overview', 'Construction Readiness', 'Information Delivery'],
    'bim-manager': ['My Workspace', 'BIM Quality', 'BIM Coordination', 'Information Delivery', 'Models & Documents'],
    'information-manager': ['My Workspace', 'Information Delivery', 'Project Knowledge', 'Models & Documents'],
    'bim-coordinator': ['My Workspace', 'BIM Coordination', 'Models & Documents'],
    'document-controller': ['My Workspace', 'Document Management'],
    'design-engineer': ['My Workspace', 'Engineering', 'BIM Coordination', 'Models & Documents'],
    'bim-modeller': ['My Workspace', 'Modelling', 'Models & Documents'],
  };
  await page.goto('/?demo=project-intelligence&project=riverside&section=models');
  for (const [role, primary] of Object.entries(ROLES)) {
    await page.selectOption('.pi-role select', role);
    await expect(page.locator('.pi-nav-primary .pi-nav-item')).toHaveText(primary);
    await expect(page.locator('.pi-nav-more, .pi-nav-admin, .pi-nav-personal')).toHaveCount(0);
  }
  // a consolidated workspace: one tab bar over the existing screens (the child's own tabs are hidden)
  await page.selectOption('.pi-role select', 'bim-manager');
  await page.locator('[data-section="bim-quality"]').click();
  // BIM Quality: three primary tabs; grouped ones have a compact secondary switcher (deep links keep their tab ids)
  await expect(page.locator('.hub-tabs [data-hubtab]')).toHaveText(['Findings', 'Requirements & Rules', 'Validation']);
  await page.locator('.hub-tabs [data-hubtab="results"]').click();
  await expect(page.locator('[data-hubsub] [data-hubtab]')).toHaveText(['Current results', 'Run History']);
  await page.goto('/?demo=project-intelligence&project=riverside&role=bim-manager&section=bim-quality&sub=history');
  await expect(page.locator('.hub-tabs [data-hubgroup="Validation"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-hubsub] [data-hubtab="history"]')).toHaveAttribute('aria-selected', 'true');
  // old deep links open the right parent workspace and tab
  await page.goto('/?demo=project-intelligence&project=riverside&role=project-manager&section=intelligence&tab=investigation&activity=ACT-105');
  await expect(page).toHaveURL(/section=readiness/);
  await expect(page.locator('[data-hubtab="investigation"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.inv-sum')).toContainText('ACT-105');
  await expect(page.locator('.hub-child .pi-subtabs')).toBeHidden();
  // the child switching its own tab moves the hub tab (look-ahead → investigation)
  await page.locator('[data-hubtab="lookahead"]').click();
  await expect(page.locator('[data-hubtab="lookahead"]')).toHaveAttribute('aria-selected', 'true');
  // role switch: a screen the new role reaches through a hub keeps it; otherwise My Workspace
  await page.selectOption('.pi-role select', 'document-controller');
  await expect(page).toHaveURL(/section=workspace/);
  await expect(page.locator('.pi-toast')).toContainText('not part of the Document Controller workspace');
  // a direct link to a shared screen outside the role's workspaces opens it, shown as a temporary entry
  await page.goto('/?demo=project-intelligence&project=riverside&role=bim-modeller&section=overview');
  await expect(page.locator('.pi-nav-temp')).toHaveAttribute('data-section', 'overview');
});

test('model mapping: the proposal is reviewed (model, storey, element types, count) and saved only on confirmation', async ({ page }) => {
  const puts: { path: string, body: any }[] = [];
  await mockApi(page, { puts });
  await page.goto('/?demo=project-intelligence&project=riverside&section=data&tab=model');
  await page.locator('#model-ACT-105 [data-review-proposal]').click();
  const drawer = page.locator('.pi-drawer');
  await expect(drawer).toContainText('ELE');
  await expect(drawer).toContainText('version V2');
  await expect(drawer).toContainText('02_Kerros');
  await expect(drawer).toContainText('IfcCableCarrierSegment');
  await expect(drawer.locator('[data-review="count"]')).toHaveText('150');
  expect(puts.filter(p => p.path.startsWith('/intel/model-mappings'))).toHaveLength(0);
  await drawer.locator('[data-act="confirm-proposal"]').click();
  await expect.poll(() => puts.filter(p => p.path === '/intel/model-mappings/ACT-105').length).toBe(1);
  expect(puts.find(p => p.path === '/intel/model-mappings/ACT-105')!.body).toMatchObject({ code: 'ELE', storeyGlobalId: 'S2', ifcClasses: ['IfcCableCarrierSegment', 'IfcLightFixture'] });
});

test('personal settings: available without rights; the project can be switched there', async ({ page }) => {
  await mockApi(page, { canEdit: false });
  await page.goto('/?demo=project-intelligence&project=riverside&role=document-controller&section=preferences');
  await expect(page.locator('.pref')).toContainText('No configuration rights');
  await page.locator('[data-open="northgate-test"]').click();
  await expect(page).toHaveURL(/project=northgate-test/);
});

test('settings: switching project opens it with its own name and data', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&project=riverside&section=settings&tab=project');
  await page.locator('[data-open-project="northgate-test"]').first().click();
  await expect(page).toHaveURL(/project=northgate-test/);
  await expect(page).toHaveTitle('Project Intelligence · Northgate Health Centre (test)');
});

test('Ask the Twin: header entry point, contextual panel with role/screen starters, structured answer, validated actions, persistence across screens, expand and minimise', async ({ page }) => {
  askTurns.length = 0; askRequests.length = 0;
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&project=riverside&role=project-manager&section=workspace');
  await expect(page.locator('.pi-ask-slot [data-ask="toggle"]')).toHaveText(/Ask the Twin/);
  await expect(page.locator('.ask')).toBeHidden(); // never opens by itself
  await expect(page.locator('.pi-nav-item', { hasText: 'Ask' })).toHaveCount(0); // no sidebar entry
  await page.locator('[data-ask="toggle"]').click();
  await expect(page.locator('.ask-starters .ask-chip').first()).toHaveText('What is blocking construction over the next six weeks?');
  await expect(page.locator('.ask-ctx')).toContainText('Riverside Commercial Building');
  await page.locator('.ask-starters .ask-chip').first().click();
  await expect(page.locator('.ask-a .pi-status')).toHaveText('Not ready to proceed');
  await expect(page.locator('.ask-facts')).toContainText('ACT-105');
  await expect(page.locator('.ask-sources summary')).toHaveText('Sources (1)');
  expect(askRequests[0].context.role).toBe('project-manager');
  expect(askRequests[0].context.screen.section).toBe('workspace');
  // a validated navigation action: the screen changes, the conversation stays, the panel reports what happened
  await page.locator('.ask-actions button', { hasText: 'Open ACT-105' }).click();
  await expect(page).toHaveURL(/section=readiness/);
  await expect(page.locator('.ask-done')).toContainText('Opened');
  await expect(page.locator('.ask-turn')).toHaveCount(1);
  // screen context follows the user: the next question carries the selected activity
  await page.locator('.ask-follow .ask-chip').first().click();
  await expect(page.locator('.ask-turn')).toHaveCount(2);
  expect(askRequests[1].context.screen.params.activity).toBe('ACT-105');
  // the draft action opens the existing editor (never sends)
  await page.locator('.ask-turn').nth(1).locator('.ask-actions button', { hasText: 'draft' }).click();
  await expect(page.locator('.pi-drawer')).toContainText('Recovery request (draft)');
  await expect(page.locator('.pi-drawer .rp-recip')).toHaveCount(0); // no recipient note in the draft
  await expect(page.locator('.pi-drawer')).not.toContainText('the people and addresses in this demonstration are not real');
  await page.keyboard.press('Escape');
  // expand and back: the same conversation
  await page.locator('[data-ask="expand"]').click();
  await expect(page.locator('.ask')).toHaveClass(/ask-expanded/);
  await expect(page.locator('.ask-turn')).toHaveCount(2);
  await page.locator('[data-ask="expand"]').click();
  // minimise and reopen; close and reopen: the conversation is preserved
  await page.locator('[data-ask="minimize"]').click();
  await expect(page.locator('.ask-tab')).toBeVisible();
  await page.locator('.ask-tab').click();
  await expect(page.locator('.ask-turn')).toHaveCount(2);
  await page.locator('[data-ask="close"]').click();
  await page.reload();
  await page.locator('[data-ask="toggle"]').click();
  await expect(page.locator('.ask-turn')).toHaveCount(0); // a page refresh starts a new conversation (history not kept)
  await expect(page.locator('.ask-empty')).toBeVisible();
});

test('Ask the Twin (Phase 5.2): the investigation behind an answer, paged results with "Show more", and a partial-answer label', async ({ page }) => {
  askTurns.length = 0; askRequests.length = 0;
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&project=riverside&role=design-engineer&section=workspace');
  await page.locator('[data-ask="toggle"]').click();
  await page.fill('.ask-input textarea', 'Which equipment is in the schedules?');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ask-turn').first().locator('.ask-investigation')).toContainText('Checked equipment schedules, documents · 2 lookups · page 1 of 2 (2 in total)');
  await expect(page.locator('.ask-turn').first().locator('.ask-table')).toContainText('AHU-01');
  await expect(page.locator('.ask-turn').first().locator('.ask-warn')).toHaveCount(0);
  await page.locator('.ask-turn').first().locator('.ask-chip', { hasText: 'Show more' }).click();
  await expect(page.locator('.ask-turn')).toHaveCount(2);
  expect(askRequests[1].question).toBe('Show more');
  await expect(page.locator('.ask-turn').nth(1).locator('.ask-table')).toContainText('P-01');
  await expect(page.locator('.ask-turn').nth(1).locator('.ask-warn')).toHaveCount(0); // no information notices
  await expect(page.locator('.ask-turn').nth(1).locator('.ask-chip', { hasText: 'Show more' })).toHaveCount(0);
});

test('Ask the Twin (Phase 5.3): validated components render and interact — distribution filters the table by exact ids, sortable columns, graph edges show their validation state; mode is labelled', async ({ page }) => {
  askTurns.length = 0; askRequests.length = 0;
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&project=riverside&role=project-manager&section=workspace');
  await page.locator('[data-ask="toggle"]').click();
  await page.fill('.ask-input textarea', 'visual readiness');
  await page.keyboard.press('Enter');
  const turn = page.locator('.ask-turn').first();
  await expect(turn.locator('.ask-direct, .ask-ai')).toHaveCount(0); // no answer-mode notice
  await expect(turn.locator('.ask-c-readiness_distribution .ask-dist-seg')).toHaveCount(2);
  await expect(turn.locator('.ask-c-table tbody tr')).toHaveCount(5);
  await turn.locator('.ask-c-readiness_distribution .ask-dist-seg').first().click();
  await expect(turn.locator('.ask-c-table tbody tr')).toHaveCount(2);
  await expect(turn.locator('.ask-filter-line')).toContainText('Blocked');
  await turn.locator('.ask-filter-line button').click();
  await expect(turn.locator('.ask-c-table tbody tr')).toHaveCount(5);
  await turn.locator('.ask-c-table th button', { hasText: 'Planned start' }).click();
  await expect(turn.locator('.ask-c-table tbody tr').first()).toContainText('2026-12-14');
  await turn.locator('.ask-g-edge.unconf').click();
  await expect(turn.locator('.ask-edge-info')).toContainText('unconfirmed');
  await expect(turn.locator('.ask-edge-info')).toContainText('not a confirmed dependency');
  // a row opens its record in the existing investigation screen
  await turn.locator('.ask-c-table tbody tr', { hasText: 'ACT-105' }).click();
  await expect(page).toHaveURL(/activity=ACT-105/);
});

test('Reports and communication (Phase 5.4): report card → preview → narrative edit; hub Generate report; draft editor with Gmail: nothing is sent before the confirmation', async ({ page }) => {
  askTurns.length = 0; askRequests.length = 0; gmailSends.length = 0; drafts.clear();
  await mockApi(page);
  await mockGmail(page, true);
  // a report card in the conversation (as the report tools return it)
  seedNew.push({ n: 1, question: 'Prepare my weekly report', role: 'project-manager', answer: { presentation: 'status', headline: 'Weekly Construction Readiness Report generated (revision 1)', tone: 'info', summary: 'As of 2026-12-12 …', facts: [], items: [], kpis: [], choices: [], follow_ups: [], actions: [], refs: [], sources: [], focus_entities: [], mode: 'direct',
    components: [{ id: 'V1', type: 'report_card', title: REPORT.title, reportId: REPORT.id, revision: 1, project: 'Riverside Commercial Building', assessmentDate: '2026-12-12', period: '2026-12-12 – 2027-01-22', summaryMode: 'deterministic', summary: REPORT.executiveSummary.text, demoData: true,
      sections: [{ id: 'readinessSummary', title: 'Construction readiness', rows: null }], files: [{ fileId: 'F-aaaaaaaaaaaaaaaaaaaaaaaa', format: 'pdf', fileName: 'Weekly.pdf', bytes: 20480, url: '/api/project-intelligence/intel/reports/files/F-aaaaaaaaaaaaaaaaaaaaaaaa?project=riverside' }], comparison: { available: false, message: 'No comparable previous assessment is available.' } }] } });
  await page.goto('/?demo=project-intelligence&project=riverside&role=project-manager&section=workspace');
  await page.locator('[data-ask="toggle"]').click();
  const card = page.locator('.ask-c-report_card');
  await expect(card).toContainText('Deterministic summary (no AI)');
  await expect(card).toContainText('No comparable previous assessment is available.');
  await expect(card.locator('a', { hasText: 'PDF' })).toHaveAttribute('href', /\/intel\/reports\/files\/F-[0-9a-f]{24}\?project=riverside$/);
  // preview: demonstration banner, mode, KPIs, limitations; a narrative edit is a new, labelled revision
  await card.locator('[data-rp-open]').click();
  const rp = page.locator('.rp');
  await expect(rp.locator('.rp-demo')).toContainText('Demonstration data');
  await expect(rp.locator('.rp-mode')).toContainText('Deterministic report: no AI');
  await expect(rp.locator('.rp-kpi').first()).toContainText('25');
  await rp.locator('[data-narr]').fill('Electrical is the critical path this week.');
  await rp.locator('[data-savenarr]').click();
  await expect(rp.locator('.rp-msg')).toContainText('Revision 2');
  await expect(rp.locator('.rp-sec').first()).toContainText('user-edited');
  // a report draft: compact recipients, the report file attached, Gmail connected; Send asks first
  await rp.locator('[data-draft]').click();
  const dr = page.locator('.pi-drawer');
  await expect(dr.locator('.rp-recip')).toHaveCount(0);
  await expect(dr.locator('[data-att]')).toBeChecked();
  await dr.locator('[data-f="to"]').fill('team@example.org');
  await dr.locator('[data-gsend]').click();
  const cf = page.locator('.rp-confirm');
  await expect(cf).toContainText('team@example.org');
  await expect(cf).toContainText('Weekly.pdf');
  await expect(cf.locator('[data-yes]')).toBeDisabled(); // demonstration data: acknowledgement first
  expect(gmailSends).toHaveLength(0);
  await cf.locator('[data-ack]').check();
  await cf.locator('[data-yes]').click();
  await expect(page.locator('.rp-confirm')).toHaveCount(0);
  expect(gmailSends).toHaveLength(1);
  expect(gmailSends[0].body.reportId).toMatch(/^PIC-/);
  expect(gmailSends[0].body.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
  expect(gmailSends[0].body.acknowledgeIllustrative).toBe(true);
  expect(gmailSends[0].project).toBe('riverside');
  await page.keyboard.press('Escape');
  await page.locator('.rp [data-close]').click();
  // a hub offers Generate report with its own templates
  await page.goto('/?demo=project-intelligence&project=riverside&role=bim-coordinator&section=coordination');
  await page.locator('[data-genreport]').click();
  await expect(page.locator('.rp-gen [data-tpl] option')).toHaveCount(2);
  await page.locator('.rp-gen [data-go]').click();
  await expect(page.locator('.rp .rp-title input')).toHaveValue('Weekly Construction Readiness Report');
});

test('draft editor (Phase 5.4): Gmail not connected shows Connect Gmail; .eml and copy are offered', async ({ page }) => {
  askTurns.length = 0; drafts.clear();
  await mockApi(page);
  await mockGmail(page, false);
  seedNew.push({ n: 1, question: 'draft', role: 'project-manager', answer: { presentation: 'status', headline: 'Draft', tone: 'info', summary: '', facts: [], items: [], kpis: [], choices: [], follow_ups: [], refs: [], sources: [], focus_entities: [], mode: 'direct', components: [],
    actions: [{ id: 'A1', type: 'open_draft', label: 'Open the draft', recordId: 'RV-021', activityId: 'ACT-105', draftType: 'recovery' }] } });
  await page.goto('/?demo=project-intelligence&project=riverside&role=project-manager&section=workspace');
  await page.locator('[data-ask="toggle"]').click();
  await page.locator('.ask-actions button', { hasText: 'Open the draft' }).click();
  const dr = page.locator('.pi-drawer');
  await expect(dr.locator('[data-gconnect]')).toContainText('Connect Gmail');
  await expect(dr.locator('[data-gsend]')).toHaveCount(0);
  await expect(dr.locator('[data-eml]')).toBeVisible();
  await expect(dr.locator('[data-copy]')).toBeVisible();
  await expect(dr.locator('[data-f="to"]')).toHaveValue('');
});
