/**
 * Live browser checks against a running server with ACC access, the converted VTT models and the demo registers
 * (nothing mocked). Skipped unless PI_E2E_BASE is set, e.g.
 *
 *   APS_AUTH_MODE=app npx vite --port 5199 &      (then)
 *   PI_E2E_BASE=http://localhost:5199 npx playwright test projects/project-intelligence/e2e/workspace.live.spec.ts
 *
 * Uses the machine's GPU (the federated model is ~7 M triangles; software rendering is too slow).
 * The model-mapping test confirms ACT-105's proposal and removes it again, leaving the store as it found it.
 */
import { expect, test, type Page } from '@playwright/test';

const BASE = process.env.PI_E2E_BASE;
test.skip(!BASE, 'set PI_E2E_BASE to run the live Project Intelligence checks');
test.use({ baseURL: BASE, channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }, viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

const api = (path: string, init: RequestInit = {}) => fetch(`${BASE}/api/project-intelligence${path}`, { ...init, headers: { 'content-type': 'application/json', ...(init.headers ?? {}) } });
const viewerReady = (page: Page) => page.waitForFunction(() => {
  const v = (window as any).__piViewer;
  return v && [...v.models().values()].length === 4 && [...v.models().values()].every((e: any) => [...e.parts.values()].every((x: any) => x.onDemand || x.model));
}, null, { timeout: 180_000, polling: 500 });

const viewerOf = (page: Page) => page.waitForFunction(() => {
  const v = (window as any).__piViewer;
  return v && [...v.models().values()].length > 0 && !document.querySelector('.pi-vstatus:not([hidden])');
}, null, { timeout: 120_000, polling: 500 });

test.beforeAll(async () => {
  if (!BASE) return;
  expect((await api('/intel/scenario/load', { method: 'POST', body: '{}' })).status).toBe(200);
  await api('/intel/settings', { method: 'PUT', body: JSON.stringify({ assessmentDate: '2026-12-12' }) });
});

test('overview: live KPIs, ACT-105 first, model cut above its level; the viewer is reused across screens', async ({ page }) => {
  const glb: string[] = [];
  page.on('request', r => { if (/\.glb/.test(r.url())) glb.push(r.url()); });
  await page.goto('/?demo=project-intelligence&role=bim-manager&section=overview'); // a role with Overview, Models and Project Intelligence as primary menus
  await expect(page.locator('.pi-kpi').nth(3)).toContainText('3');
  // UX simplification: compact rows, no expanded first activity; the saved cut is a visible, clearable section
  await expect(page.locator('.ov-rows li').first()).toContainText('ACT-105');
  await expect(page.locator('.ov-rows li').first()).toContainText('7 blockers');
  await viewerReady(page);
  await expect(page.locator('[data-ov="mstate"]')).toContainText('saved view');
  const loads = glb.length;
  await page.selectOption('[data-model]', 'ELE');
  expect(await page.evaluate(() => [...(window as any).__piViewer.models().values()].filter((e: any) => e.visible).map((e: any) => e.code))).toEqual(['ELE']);
  const first = await page.evaluate(() => { (window as any).__firstViewer = (window as any).__piViewer; return true; });
  expect(first).toBe(true);
  await page.locator('[data-section="models"]').click();
  await viewerReady(page);
  // Construction Readiness is a contextual link of the BIM Manager's workspace (not a sidebar item)
  // BIM coverage brief: the BIM Manager's contextual links are model-focused (no Readiness link); open Readiness by URL
  await page.goto('/?demo=project-intelligence&project=riverside&section=readiness');
  await page.locator('[data-hubtab="investigation"]').click();
  await expect(page.locator('.inv-sum')).toContainText('ACT-105');
  expect(await page.evaluate(() => (window as any).__piViewer === (window as any).__firstViewer)).toBe(true);
  expect(glb.length, 'no model is downloaded again when switching screens').toBe(loads);
});

test('the assessment period is recalculated by the server: next 2 weeks, then a custom week', async ({ page }) => {
  await page.goto('/?demo=project-intelligence&project=riverside&section=intelligence&tab=lookahead');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(24);
  const expected = async (q: string) => (await (await api(`/intel/overview?${q}`, { headers: { 'x-pi-project': 'riverside' } })).json()).summary.activities;
  await page.selectOption('[data-ctx="period"]', '2w');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(await expected('period=2w'));
  await page.selectOption('[data-ctx="period"]', '6w');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(24);
});

test('look-ahead: 24 / 16 / 5 / 3, filters and drill-down', async ({ page }) => {
  await page.goto('/?demo=project-intelligence&section=intelligence&tab=lookahead');
  await expect(page.locator('.pi-kpi')).toHaveText([/24\s*Activities/, /16\s*Checks passed/, /5\s*At risk/, /3\s*Blocked/]);
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(24);
  await page.selectOption('[data-f="status"]', 'BLOCKED');
  await expect(page.locator('.la-grid tbody tr')).toHaveCount(3);
  await page.locator('tr', { hasText: 'ACT-105' }).click();
  // PM UX: the investigation summary shows "blockers · risks"; the Prerequisites tab counts the outstanding ones
  await expect(page.locator('.ia-sum')).toContainText('ACT-105');
  await expect(page.locator('[data-iacount="prereqs"]')).toHaveText(' (7)');
});

test('investigation: seven blockers, the upstream chain, the exposed ceiling closure and evidence', async ({ page }) => {
  await page.goto('/?demo=project-intelligence&section=intelligence&tab=investigation&activity=ACT-105&iatab=prereqs');
  // PM UX: compact prerequisite rows (7 outstanding, 8 in all), the dependency graph in its own tab
  await expect(page.locator('tr[data-iapr]')).toHaveCount(7);
  await page.locator('[data-prf="all"]').click();
  await expect(page.locator('tr[data-iapr]')).toHaveCount(8);
  await page.locator('.ia-tabs [data-iatab="dependencies"]').click();
  await expect(page.locator('.dx-svg [data-n="DI-001"]')).toHaveCount(1); // the upstream input behind DEL-025
  await expect(page.locator('.dx-svg [data-n="ACT-110"]')).toHaveCount(1); // the exposed successor
  await page.locator('.ia-tabs [data-iatab="prereqs"]').click();
  await page.locator('tr[data-iapr]', { hasText: 'PO-101' }).click();
  await page.locator('.ia-pr-detail [data-prereq]').click();
  await expect(page.locator('.pi-drawer')).toContainText('18 Dec 2026');
});

test('information delivery: definitions, focused views, DEL-025 not delivered despite a working IFC', async ({ page }) => {
  await page.goto('/?demo=project-intelligence&section=delivery');
  // two separate summaries (lifecycle, health) of the same deliverables replace the five cards
  await expect(page.locator('.del-dim')).toHaveCount(2);
  await expect(page.locator('tr', { hasText: 'DEL-025' })).toContainText('Expected – not submitted');
  await page.locator('[data-view="pending"]').click();
  await expect(page.locator('tbody tr', { hasText: 'DEL-021' })).toContainText('Under review');
  await page.locator('tbody tr', { hasText: 'DEL-021' }).click();
  // the shared investigation modal (not a separate drawer): revision and review records under Review & versions
  await expect(page.locator('.im-title b')).toContainText('electrical layout');
  await page.locator('.im [data-wstab="versions"]').click();
  await expect(page.locator('.im')).toContainText('Review records');
});

test('model mapping: no highlight before confirmation; a confirmed mapping highlights exactly its elements', async ({ page }) => {
  await api('/intel/model-mappings/ACT-105/ELE', { method: 'DELETE' });
  await page.goto('/?demo=project-intelligence&section=models&tab=model&highlight=ACT-105');
  await expect(page.locator('.pi-vbanner')).toContainText('Model mapping required', { timeout: 180_000 });
  await page.goto('/?demo=project-intelligence&section=data&tab=model');
  await expect(page.locator('#model-ACT-105')).toContainText('Proposed');
  await page.locator('#model-ACT-105 [data-review-proposal]').click();
  await expect(page.locator('.pi-drawer')).toContainText('Nothing is highlighted for ACT-105 until you confirm it');
  await expect(page.locator('.pi-drawer')).toContainText('02_Kerros');
  await page.locator('.pi-drawer [data-act="confirm-proposal"]').click();
  await expect(page.locator('#model-ACT-105')).toContainText('Mapped');
  const ids: string[] = (await (await api('/intel/model-mappings/ACT-105/elements')).json()).models.ELE.globalIds;
  await page.goto('/?demo=project-intelligence&section=intelligence&tab=investigation&activity=ACT-105&iatab=model'); // the Model tab loads the viewer
  await expect(page.locator('.ia-mstate')).toContainText(`confirmed element mapping · ELE ${ids.length.toLocaleString()}`, { timeout: 180_000 });
  const check = await page.evaluate(([first, last]) => {
    const v = (window as any).__piViewer;
    return { count: v.highlightCount(), first: v.isHighlighted('ELE', first), last: v.isHighlighted('ELE', last), other: v.isHighlighted('HVAC', first) };
  }, [ids[0], ids[ids.length - 1]]);
  expect(check).toEqual({ count: ids.length, first: true, last: true, other: false });
  await api('/intel/model-mappings/ACT-105/ELE', { method: 'DELETE' });
});

test('an invalid register file is previewed with its errors and not imported', async ({ page }) => {
  await page.goto('/?demo=project-intelligence&section=data&tab=imports');
  const csv = 'PO / item ID,Item,Status,Responsible (role)\nPO-777,Test item,Lost,Procurement lead\n';
  await page.locator('[data-import="procurement"]').setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.locator('.pi-drawer')).toContainText('"Lost" is not one of');
  await expect(page.locator('.pi-drawer [data-act="commit-import"]')).toBeDisabled();
  expect((await (await api('/intel/data')).json()).registers.find((r: any) => r.id === 'procurement').records).toBe(6);
});

test('administration: connections carry the capability audit; technical detail stays off the overview', async ({ page }) => {
  await page.goto('/?demo=project-intelligence&section=data&tab=connections');
  await expect(page.locator('.pi-caps')).toContainText('capability audit');
  await page.goto('/?demo=project-intelligence&role=bim-manager&section=overview'); // a role with Overview, Models and Project Intelligence as primary menus
  await expect(page.locator('.pi-content')).not.toContainText(/capability audit|Forbidden|two-legged/);
});

test('VTT-reconciled dataset: reconciliation summary, evidence behind a computed clash, both elements on the model', async ({ page }) => {
  expect((await api('/intel/fixtures/vtt/load', { method: 'POST', body: '{}' })).status).toBe(200);
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&section=data&tab=reconciliation');
  await expect(page.locator('.rc-stat').first()).toContainText('Sources inspected');
  await expect(page.locator('.rc-checks')).toContainText('Storey names and elevations');
  await expect(page.locator('.rc-report')).toContainText('Inconsistent with source data');
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&section=intelligence&tab=investigation&activity=ACT-105&iatab=prereqs');
  await page.locator('tr[data-iapr]', { hasText: 'CL-042' }).click(); // PM UX: expand the row, then its evidence
  await page.locator('.ia-pr-detail [data-prereq]').click();
  await expect(page.locator('.pi-drawer .ev')).toContainText('exact triangle');
  await expect(page.locator('.pi-drawer .ev')).toContainText('Not reviewed by a person');
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&section=models&tab=model&show=issue:CL-042');
  await viewerReady(page);
  await expect(page.locator('.pi-vbanner')).toContainText('CL-042', { timeout: 120_000 });
  expect(await page.evaluate(() => (window as any).__piViewer.highlightCount())).toBe(2);
  const riverside = await (await api('/intel/overview', { headers: { 'x-pi-project': 'riverside' } })).json();
  expect([riverside.summary.PASSES, riverside.summary.AT_RISK, riverside.summary.BLOCKED]).toEqual([16, 5, 3]);
});

test('Project Knowledge: ACC governance documents, the DI-001 chain with its people, and the investigation context', async ({ page }) => {
  const docs = await (await api('/intel/knowledge/documents', { headers: { 'x-pi-project': 'riverside-vtt' } })).json();
  test.skip(!docs.documents.length, 'governance documents not synced on this server');
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&section=knowledge&tab=documents');
  await expect(page.locator('.kg-docs').first()).toContainText('Riverside_Project_Governance_P01.docx');
  await expect(page.locator('.kg-docs').nth(1)).toContainText('Historical reference registers');
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&section=knowledge&tab=dependencies&node=DI-001');
  // the Information Dependency Explorer: the provider in the explanation, the chain in the graph
  await expect(page.locator('.dx-sum')).toContainText('Mechanical design lead');
  await expect(page.locator('.dx-svg')).toContainText('DEL-025');
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&section=knowledge&tab=queue');
  await expect(page.locator('.kg-queue2')).toContainText('Incorrect missing claim');
  // Phase 2.3.1: the prepared review (nothing confirmed by it), location aliases, grouped sections.
  await expect(page.locator('.kg-pack')).toContainText('Phase 2.3.1 review');
  await expect(page.locator('.kg-pack')).toContainText('DEL-071 IS the HVAC device schedule');
  await expect(page.locator('[data-group="reconciliation"]')).toContainText('Location aliases');
  await expect(page.locator('[data-group="reconciliation"]')).toContainText('Level_02');
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&section=knowledge&tab=organisation&krole=Mechanical%20design%20lead');
  await expect(page.locator('.kg-profile')).toContainText('Reporting line not established');
  await page.goto('/?demo=project-intelligence&project=riverside-vtt&section=intelligence&tab=investigation&activity=ACT-105&iatab=prereqs');
  await page.locator('tr[data-iapr]', { hasText: 'DEL-025' }).click(); // PM UX: the expanded row says who provides it
  await expect(page.locator('.ia-pr-detail .inv-pr-who')).toContainText('Needs DI-001 from Mechanical design lead');
  await page.locator('.ia-pr-detail [data-prereq]').click();
  await expect(page.locator('.inv-kg')).toContainText('Escalation criteria met');
  await page.locator('[data-draft-request]').click();
  // Phase 5.4: one compact recipient line (simulated contacts marked, never filled in as an address); sending only from
  // the user's Gmail after a confirmation (Connect Gmail when not connected), never automatically
  await expect(page.locator('.kg-draft-form .rp-recip')).toHaveCount(0);
  await expect(page.locator('.kg-draft-form [data-f="to"]')).toHaveValue('');
  await expect(page.locator('.kg-draft-form [data-f="subject"]')).toHaveValue(/Information request: .*DI-001/);
  await expect(page.locator('.kg-draft-form [data-copy]')).toHaveText(/Copy/);
  await expect(page.locator('.kg-draft-form [data-eml]')).toBeVisible();
  await expect(page.locator('.rp-confirm')).toHaveCount(0);
});

test('Phase 2.4: an onboarded non-VTT project (Harbourview, MOCK ACC) runs beside Riverside without mixing', async ({ page }) => {
  const projects = (await (await api('/intel/projects')).json()).projects;
  test.skip(!projects.some(p => p.id === 'harbourview-clinic'), 'Harbourview has not been onboarded on this server');
  const H = { headers: { 'x-pi-project': 'harbourview-clinic' } }, R = { headers: { 'x-pi-project': 'riverside-vtt' } };
  const hm = await (await api('/models', H)).json();
  expect(hm.models.map(m => m.code)).toEqual(['ARC', 'STR', 'MEP']);
  expect(hm.models.every(m => m.conversion.state === 'ready' && m.conversion.urls['model.glb'].includes('/models/cache/harbourview-clinic/'))).toBe(true);
  const rm = await (await api('/models', R)).json();
  expect(rm.models.map(m => m.code)).toEqual(['ARK', 'STRUC', 'ELE', 'HVAC']);
  expect((await (await api('/intel/overview', R)).json()).summary.activities).toBe(25);
  await page.goto('/?demo=project-intelligence&project=harbourview-clinic&section=overview');
  await expect(page.locator('.pi-pagehead h1')).toHaveText('Harbourview Clinic');
  await expect(page.locator('.pi-kpi').first()).toContainText('2');
  await expect(page.locator('[data-ov="sources"]')).toContainText('3 / 3 IFC models processed');
  await expect(page.locator('[data-ov="sources"]')).toContainText('MOCK ACC');
  await page.goto('/?demo=project-intelligence&project=harbourview-clinic&section=setup&step=summary');
  await expect(page.locator('.setup')).toContainText('Automated requirement extraction and model validation');
  await expect(page.locator('.setup')).toContainText('Requirement Intelligence: requirements are extracted');
  await expect(page.locator('.setup')).toContainText('Not supported yet'); // equipment schedules and clash tests are still not supported
});

test('Phase 2.5.1: Requirement Intelligence on the fictional Harbourview test project (read-only checks)', async ({ page }) => {
  const projects = (await (await api('/intel/projects')).json()).projects;
  test.skip(!projects.some(p => p.id === 'harbourview-clinic-requirements'), 'the Harbourview requirements test project has not been set up on this server');
  const H = { headers: { 'x-pi-project': 'harbourview-clinic-requirements' } };
  const results = (await (await api('/intel/requirements/results', H)).json()).results;
  expect(results.map(r => r.rule.id)).toEqual(['RL-002', 'RL-003', 'RL-004', 'RL-006', 'RL-007', 'RL-008']);
  expect(results.every(r => r.run?.authoritative)).toBe(true);
  // No Riverside rule exists and its readiness is unchanged.
  const R = { headers: { 'x-pi-project': 'riverside-vtt' } };
  expect((await (await api('/intel/requirements/rules', R)).json()).rules).toEqual([]);
  expect((await (await api('/intel/overview', R)).json()).summary.activities).toBe(25);
  const base = '/?demo=project-intelligence&project=harbourview-clinic-requirements&role=bim-manager&section=requirements';
  await page.goto(`${base}&tab=requirements`);
  await expect(page.locator('.pi-alert.pi-tone-warn').first()).toContainText('FD30 vs FD60');
  // BIM Manager UX: validation methods grouped (manual engineering review; specialised check); details in the shared modal
  await expect(page.locator('tr[data-req="RQ-37c2ca8362"]')).toContainText('Manual engineering review');
  await expect(page.locator('tr[data-req="RQ-ffd9cd86d7"]')).toContainText(/specialised/i);
  await page.goto(`${base}&tab=rules&rule=RL-007`);
  await expect(page.locator('tr[data-rule="RL-007"]')).toContainText('Approved');
  await expect(page.locator('.im .rq-trail')).toContainText('does not constitute professional engineering approval');
  await page.keyboard.press('Escape');
  await expect(page.locator('tr[data-rule="RL-001"]')).toContainText(/Draft|Requires clarification/);
  await page.goto(`${base}&tab=results&rule=RL-004`);
  await page.locator('[data-rtab="elements"]').first().click();
  const listed = await page.locator('.im [data-fly]').evaluateAll(bs => bs.map(b => (b as HTMLElement).dataset.fly!.split('|')[1]).sort());
  await page.locator('.im-tabs [data-rtab="model"]').click();
  await viewerOf(page);
  await expect(page.locator('.pi-vbanner')).toContainText('3 elements fail or lack evidence');
  await page.waitForFunction(() => (window as any).__piViewer.highlightCount() > 0);
  const lit = await page.evaluate(() => { const v = (window as any).__piViewer; const ids: string[] = []; for (const e of v.models().values()) for (const g of Object.keys(e.index?.elementClass ?? {})) if (v.isHighlighted(e.code, g)) ids.push(g); return ids.sort(); });
  expect(lit).toEqual(listed);
  await page.locator('.im-tabs [data-rtab="elements"]').click();
  await page.locator('.im [data-fly]').first().click();
  await expect(page.locator('.rq-elcard')).toContainText('Expected');
  await page.keyboard.press('Escape');
  await expect(page.locator('details.rq-manual')).toContainText('not validated by a rule');
  await page.goto(`${base}&tab=history`);
  await expect(page.locator('.pi-table')).toContainText('MEP V1 → MEP V2');
});

test('Phase 2.5.2: Equipment Intelligence on the fictional Harbourview equipment project (read-only checks)', async ({ page }) => {
  const projects = (await (await api('/intel/projects')).json()).projects;
  test.skip(!projects.some(p => p.id === 'harbourview-clinic-equipment'), 'the Harbourview equipment test project has not been set up on this server');
  const H = { headers: { 'x-pi-project': 'harbourview-clinic-equipment' } };
  const gaps = await (await api('/intel/equipment/gaps', H)).json();
  expect(gaps.confirmed.map(g => g.identifier)).toEqual(['AHU-03']);
  expect(gaps.confirmed[0].missing.map(m => m.property)).toEqual(['electrical_input_power']);
  // Riverside: no equipment schedule processed by the generic path, readiness unchanged.
  const R = { headers: { 'x-pi-project': 'riverside-vtt' } };
  expect((await (await api('/intel/equipment/documents', R)).json()).documents).toEqual([]);
  expect((await (await api('/intel/overview', R)).json()).summary.activities).toBe(25);
  const base = '/?demo=project-intelligence&project=harbourview-clinic-equipment&role=bim-manager&section=models&tab=equipment';
  await page.goto(`${base}&eqtab=register`);
  await expect(page.locator('tr[data-eqkey]')).toHaveCount(10); // after RevB: EF-02 and FCU-03 added (FCU-02 still in the load schedule)
  await page.locator('tr[data-eqkey="AHU1"]').click();
  await expect(page.locator('.im')).toContainText('never compared or substituted');
  await expect(page.locator('.im')).toContainText('Building services engineer');
  await page.keyboard.press('Escape');
  // BIM Manager UX: the comparison table first; the viewer only on request, on the exact confirmed elements
  await page.goto(`${base}&eqtab=compare&eq=AHU2`);
  await expect(page.locator('.eq .pi-viewer')).toHaveCount(0);
  await page.locator('[data-eqshow]').click();
  await viewerOf(page);
  await page.waitForFunction(() => (window as any).__piViewer.highlightCount() > 0);
  const confirmed = await (await api('/intel/equipment/comparison', H)).json();
  const want = confirmed.rows.find(r => r.key === 'AHU2').elements.map(e => e.globalId).sort();
  const lit = await page.evaluate(() => { const v = (window as any).__piViewer; const ids: string[] = []; for (const e of v.models().values()) for (const g of Object.keys(e.index?.elementClass ?? {})) if (v.isHighlighted(e.code, g)) ids.push(g); return ids.sort(); });
  expect(lit).toEqual(want);
  await expect(page.locator('[data-eq="cmpdetail"]')).toContainText('Mismatch');
  await page.goto(`${base}&eqtab=sources`);
  await expect(page.locator('.eq-matches')).toContainText('Needs a choice');
});

test('Phase 3 / 3.1: My Workspace for all seven roles from the same items; registers; waiting views, draft, integrated model and navigation', async ({ page }) => {
  const W = '/?demo=project-intelligence&project=riverside-vtt&section=workspace';
  const R = { headers: { 'x-pi-project': 'riverside-vtt' } };
  const roles: [string, string][] = [['project-manager', ''], ['bim-manager', ''], ['information-manager', ''], ['bim-coordinator', ''], ['document-controller', ''], ['design-engineer', 'Electrical'], ['bim-modeller', 'Electrical']];
  const statusById = new Map<string, string>();
  for (const [role, discipline] of roles) {
    const data = await (await api(`/intel/workspace?role=${role}${discipline ? `&discipline=${discipline}` : ''}`, R)).json();
    for (const i of data.items) { const f = `${i.status}|${i.due}|${i.priority.tier}|${i.display.label}`; if (statusById.has(i.id)) expect(statusById.get(i.id), `${i.id} is the same in every role`).toBe(f); statusById.set(i.id, f); }
    await page.goto(`${W}&role=${role}${discipline ? `&discipline=${discipline}` : ''}`);
    // UX simplification: a full-width overview; nothing is selected or opened until the user chooses a record
    await expect(page.locator('.ws-list [data-item]').first()).toBeVisible();
    await expect(page.locator('.ws-detail')).toHaveCount(0);
    await expect(page.locator('.im')).toHaveCount(0);
    await expect(page.locator('.pi-project-pick select option:checked')).toHaveText('Riverside · VTT-reconciled');
    // the BIM Manager's cards are model-focused and computed on the page (checked in bimManagerUx.live.spec.ts)
    const bim = role === 'bim-manager';
    if (!bim) await expect(page.locator('.ws-kpi')).toHaveCount(data.kpis.length);
    await expect(page.locator('.ws-list [data-item]')).toHaveCount(Math.min(15, data.items.length));
    const first = role === 'project-manager' ? data.items.find((i: any) => i.type === 'activity_readiness') : data.items[0];
    await page.locator('.ws-list [data-view]').first().click();
    await expect(page.locator('.im-title b')).toContainText(first.title.slice(0, 30));
    await expect(page.locator('.im-foot .pi-btn-primary')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.im')).toHaveCount(0);
    // a KPI filters the list to the items it counts
    const k = data.kpis.find((x: any) => x.value > 0 && x.ids.length);
    if (!bim) {
      await page.locator(`[data-kpi="${k.id}"]`).click();
      await expect(page.locator('.ws-list [data-item]')).toHaveCount(Math.min(15, k.ids.length));
    }
  }
  // KPIs and statuses use one definition: nothing unverified is counted as a confirmed clash
  const coord = await (await api('/intel/workspace?role=bim-coordinator', R)).json();
  expect(coord.kpis.find((x: any) => x.id === 'verified').value).toBe(coord.items.filter((i: any) => ['confirmed', 'correction_requested'].includes(i.fields?.coordination?.review?.key)).length);
  // Design engineer (Electrical): waiting for the HVAC input, awaiting confirmation; a draft, never sent
  await page.goto(`${W}&role=design-engineer&discipline=Electrical`);
  await page.locator('[data-wsview="others"]').first().click();
  await page.locator('.ws-list [data-item="WI-designInput-DI-001"]').click();
  await expect(page.locator('.im')).toContainText('Mechanical design lead');
  await page.locator('.im [data-wstab="dependencies"]').click();
  await expect(page.locator('.im .ws-chain')).toContainText('awaiting confirmation');
  const draftBtn = page.locator('.im-foot .pi-btn-primary', { hasText: 'Draft information request' });
  if (await draftBtn.count()) await draftBtn.click(); else { await page.locator('[data-mmore]').click(); await page.locator('.im-menu button', { hasText: 'Draft information request' }).click(); }
  await expect(page.locator('.pi-drawer')).toContainText('Information request (draft)');
  await expect(page.locator('.pi-drawer .rp-recip')).toHaveCount(0);
  await expect(page.locator('.im-scrim')).toBeHidden(); // the investigation steps aside while the draft is open…
  await page.keyboard.press('Escape');
  await expect(page.locator('.im')).toBeVisible(); // …and comes back unchanged when the draft closes
  await page.keyboard.press('Escape');
  await expect(page.locator('.im')).toHaveCount(0);
  // Equipment Intelligence is one click away for the Design Engineer
  await page.locator('[data-section="engineering"]').click();
  await page.locator('[data-hubtab="equipment"]').click();
  await expect(page).toHaveURL(/section=engineering.*sub=equipment|sub=equipment.*section=engineering/);
  await expect(page.locator('[data-eqtab]').first()).toBeVisible();
  // BIM coordinator: the model is integrated; it highlights exactly the confirmed elements of the finding
  await page.goto(`${W}&role=bim-coordinator`);
  const firstItem = await page.locator('.ws-list [data-item]').first().getAttribute('data-item');
  const id = firstItem!.replace(/^WI-issue-/, '');
  const hl = await (await api(`/intel/highlight/issue/${id}`, R)).json();
  await page.locator('.ws-list [data-view]').first().click();
  await page.locator('.im [data-wstab="model"]').click();
  await viewerOf(page);
  await expect(page.locator('.im .pi-vbanner')).toContainText(`${id} ·`);
  const want = Object.values(hl.models as Record<string, string[]>).flat().sort();
  const lit = await page.evaluate(() => { const v = (window as any).__piViewer; const ids: string[] = []; for (const e of v.models().values()) for (const g of Object.keys(e.index?.elementClass ?? {})) if (v.isHighlighted(e.code, g)) ids.push(g); return ids.sort(); });
  expect(lit).toEqual(want);
  await page.locator('.im [data-wstab="overview"]').click();
  await expect(page.locator('.im')).toContainText(/review outstanding/i);
  await page.locator('[data-mexpand]').click();
  await expect(page).toHaveURL(new RegExp(`section=models.*show=issue%3A${id}`));
  // registers open from the navigation with their own KPIs
  // old register links open the right consolidated workspace and tab
  for (const [role, entry, hub, tab] of [['bim-manager', 'model-quality', 'BIM Quality', 'findings'], ['information-manager', 'exchanges', 'Information Delivery', 'exchanges'], ['document-controller', 'submissions', 'Document Management', 'submissions'], ['bim-coordinator', 'issue-resolution', 'BIM Coordination', 'resolution']]) {
    await page.goto(`/?demo=project-intelligence&project=riverside-vtt&role=${role}&section=${entry}`);
    await expect(page.locator('.hub-bar h1')).toHaveText(hub);
    await expect(page.locator(`[data-hubtab="${tab}"]`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.hub-child .ws-kpi').first()).toBeVisible();
  }
  await expect(page.locator('.ws-limit')).toContainText('Phase 4');
  // the workspace wrote nothing: the look-ahead baseline is unchanged
  expect((await (await api('/intel/overview', R)).json()).summary).toMatchObject({ activities: 25, PASSES: 13, AT_RISK: 6, BLOCKED: 4, INSUFFICIENT_EVIDENCE: 2 });
});
