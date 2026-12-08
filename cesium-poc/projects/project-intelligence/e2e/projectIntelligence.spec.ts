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
  await expect(page.locator('.pi-project-pick select')).toHaveValue('riverside');
  await expect(page.locator('.pi-project-pick select option:checked')).toHaveText('Riverside Commercial Building');
  await expect(page.locator('.pi-data-chip')).toHaveText('Demo data');
  await expect(page.locator('.pi-data-chip')).toHaveAttribute('title', /fictional demonstration scenario/);
  await expect(page.locator('.pi-status-ind')).toContainText(/ACC connected · data from|ACC/);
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
  const focus = page.locator('.pi-priority-focus');
  await expect(focus).toContainText('ACT-105');
  await expect(focus).toContainText('7 blockers');
  await expect(focus).toContainText('Electrical package manager');
  await expect(focus).toContainText('Level 2 ceiling closure');
  await expect(page.locator('.pi-week')).toHaveCount(6);
  await focus.locator('[data-investigate]').click();
  await expect(page).toHaveURL(/tab=investigation/);
  await expect(page.locator('.inv-sum')).toContainText('ACT-105');
});

test('investigation: seven blockers, evidence drawer, upstream chain not counted, exposed successor', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&section=intelligence&tab=investigation&activity=ACT-105');
  await expect(page.locator('[data-inv="ptitle"]')).toHaveText('Outstanding prerequisites (7)');
  await expect(page.locator('.inv-group').first().locator('.inv-pr')).toHaveCount(7);
  await expect(page.locator('.pi-chain')).toContainText('Mechanical equipment schedule');
  await expect(page.locator('.pi-chain .pi-node.exposed')).toContainText('ACT-110');
  await page.locator('.inv-pr', { hasText: 'PO-101' }).click();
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

test('documents: folder tree, file drawer, unknown authorised revision', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?demo=project-intelligence&section=models&tab=documents');
  await page.locator('.doc-folder', { hasText: 'Electrical' }).click();
  await page.locator('tr', { hasText: 'ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc' }).click();
  const drawer = page.locator('.pi-drawer');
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
  await expect(page.locator('.pi-pagehead-meta')).toContainText('Construction look-ahead · Next 4 weeks · 1 Mar 2027 – 28 Mar 2027');
  await expect.poll(() => kpiNumbers(page)).toEqual([9, 2, 3, 3]);
  await page.selectOption('[data-ctx="period"]', '7d');
  await expect.poll(() => kpiNumbers(page)).toEqual([3, 2, 1, 0]);
  await page.selectOption('[data-ctx="period"]', '8w');
  await expect.poll(() => kpiNumbers(page)).toEqual([12, 2, 5, 4]);
  await expect(page.locator('.pi-week')).toHaveCount(8);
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
  await expect(page.locator('.inv-pr', { hasText: 'NC-01' })).toContainText('Cross-disciplinary · Mechanical / Fire Protection');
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
  await expect(page.locator('[data-hubtab]')).toHaveText(['Model Findings', 'Requirements', 'Rule Library', 'Validation Results', 'Run History']);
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
