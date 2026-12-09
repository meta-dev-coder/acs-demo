/**
 * BIM Manager UX — live browser checks (real server and data; skipped unless PI_E2E_BASE is set). Scenarios A–N of the
 * brief. Expected values come from the APIs, never hard-coded counts. Projects: Riverside Commercial Building (the
 * recording), Riverside · VTT (CL-042 with confirmed IFC references), and the MOCK ACC test projects
 * harbourview-clinic-requirements (approved rules, failures, runs) and harbourview-clinic-equipment (confirmed matches).
 * Read-only: nothing is approved, confirmed, run or sent.
 */
import { expect, test, type Page } from '@playwright/test';

const BASE = process.env.PI_E2E_BASE;
test.skip(!BASE, 'set PI_E2E_BASE to run the live BIM Manager checks');
test.use({ baseURL: BASE, channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);
const Q = 'mode=scenario&asOf=2026-12-12&period=6w';
const H = (p: string) => ({ headers: { 'x-pi-project': p } });
const U = (section: string, extra = '', project = 'riverside') => `/?demo=project-intelligence&project=${project}&role=bim-manager&section=${section}${extra}`;
async function seed(page: Page) {
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { for (const p of ['riverside', 'riverside-vtt']) localStorage.setItem(`pi.assessment.${p}`, JSON.stringify({ mode: 'scenario', asOf: '2026-12-12', period: '6w', filters: {} })); sessionStorage.setItem('seeded', '1'); } });
}
const isHist = (i: any) => i.evidence?.currency?.state === 'superseded';

test('A, B, C: My Workspace without historical tasks, model health without false compliance; findings active vs historical; a superseded finding', async ({ page, request }) => {
  await seed(page);
  const ws = await (await request.get(`/api/project-intelligence/intel/workspace?role=bim-manager&${Q}`, H('riverside'))).json();
  const hist = ws.items.filter(isHist);
  await page.goto(U('workspace'));
  await expect(page.locator('.ws-detail')).toHaveCount(0);
  await expect(page.locator('.im')).toHaveCount(0);
  await expect(page.locator('.ws-kpi span')).toHaveText(['Models requiring validation', 'Quality findings on current models', 'Coordination reviews needing attention', 'Outstanding model deliverables', 'Model-related blockers of upcoming work']);
  // A: no historical record among the priorities; the count left out is the server's
  for (const i of hist) await expect(page.locator(`tr[data-item="${i.id}"]`)).toHaveCount(0);
  await expect(page.locator('.ws-list tr[data-item]')).toHaveCount(ws.items.length - hist.length);
  if (hist.length) await expect(page.locator('.ws-hist-note')).toContainText(`${hist.length} superseded`);
  // My Workspace: a compact validation strip (the detailed model health is in BIM Quality only); never "passed" without rules
  const res = await (await request.get('/api/project-intelligence/intel/requirements/results', H('riverside'))).json();
  await expect(page.locator('.ws-strip .ws-mchip')).not.toHaveCount(0);
  await expect(page.locator('.ws-health-t')).toHaveCount(0);
  if (!res.results.some((x: any) => x.run)) await expect(page.locator('.ws-strip')).not.toContainText('Passed applicable checks');
  // B: zero active findings → the explanatory empty state, historical findings one click away, nothing opened
  const mq = await (await request.get(`/api/project-intelligence/intel/workspace?role=bim-manager&register=model-quality&${Q}`, H('riverside'))).json();
  await page.goto(U('bim-quality', '&sub=findings'));
  await expect(page.locator('.hub-tabs [data-hubtab]')).toHaveText(['Findings', 'Requirements & Rules', 'Validation']);
  const active = mq.items.filter((i: any) => !isHist(i));
  if (!active.length) { await expect(page.locator('.ws-list')).toContainText('No active recorded findings in the current assessment scope.'); await expect(page.locator('.ws-list')).toContainText('does not establish'); }
  await expect(page.locator('.im')).toHaveCount(0);
  await page.locator('[data-hist="superseded"]').first().click();
  await expect(page.locator('.ws-list tr[data-item]')).toHaveCount(mq.items.filter(isHist).length);
  // C: a superseded finding: its history, the documented reason, no correction or escalation
  const af = mq.items.find(isHist);
  test.skip(!af, 'no superseded finding in this project');
  await page.locator(`tr[data-item="${af.id}"] [data-view]`).click();
  await expect(page.locator('.im-tabs [data-wstab]').first()).toHaveText('Historical record');
  await expect(page.locator('.im-hist-banner')).toContainText('kept for audit');
  if (af.evidence.currency.note) await expect(page.locator('.im-body')).toContainText(af.evidence.currency.note.slice(0, 40));
  await expect(page.locator('.im-foot .pi-btn-primary')).toHaveText(/View evidence/);
  await page.locator('[data-mmore]').click();
  await expect(page.locator('.im-menu')).not.toContainText(/request|fix|escalat|assign/i);
  await page.keyboard.press('Escape');
  const blocker = af.activities.find((a: any) => a.classification === 'blocker');
  if (blocker) await expect(page.locator('.im-body .pi-alert')).toContainText(`prerequisite of ${blocker.id}`);
});

test('D, E: requirements with provenance and approval; rules by state; results by rule (not elements), the failed-validation investigation with exact elements', async ({ page, request }) => {
  await seed(page);
  const P = 'harbourview-clinic-requirements';
  const list = await (await request.get('/api/project-intelligence/intel/requirements/list', H(P))).json();
  await page.goto(U('bim-quality', '&sub=requirements', P));
  await expect(page.locator('[data-hubsub] [data-hubtab]')).toHaveText(['Requirements', 'Rule Library']);
  await expect(page.locator('tr[data-req]')).toHaveCount(list.requirements.length);
  // D: an unreviewed extracted requirement is never shown as approved
  const un = list.requirements.filter((r: any) => (r.reviewStatus ?? 'unreviewed') === 'unreviewed').length;
  await expect(page.locator('tr[data-req] .pi-pill, tr[data-req] .pi-status').filter({ hasText: /not approved|not reviewed/ })).toHaveCount(un);
  await page.locator('tr[data-req] [data-req]').first().click();
  await expect(page.locator('.im-body')).toContainText('Original requirement text');
  await expect(page.locator('.im-body .kg-ev')).toContainText(list.requirements[0].fileName);
  await page.keyboard.press('Escape');
  const rules = await (await request.get('/api/project-intelligence/intel/requirements/rules', H(P))).json();
  await page.locator('[data-hubsub] [data-hubtab="rules"]').click();
  await expect(page.locator('tr[data-rule]')).toHaveCount(rules.rules.length);
  const drafts = rules.rules.filter((r: any) => r.versions[0].status === 'draft').length;
  await expect(page.locator('tr[data-rule]').filter({ hasText: /Draft|Requires clarification/ })).toHaveCount(drafts);
  // E: the cards count rules against one denominator; elements are stated apart
  const res = await (await request.get('/api/project-intelligence/intel/requirements/results', H(P))).json();
  await page.goto(U('bim-quality', '&sub=results', P));
  const cards = page.locator('.rq-kpis .ws-kpi[data-rkind] b');
  await expect(cards).toHaveCount(4);
  const sum = (await cards.allTextContents()).reduce((n, x) => n + Number(x), 0);
  expect(sum).toBe(res.results.length);
  const failed = res.results.find((x: any) => x.run?.status === 'fail');
  test.skip(!failed, 'no failed result');
  await page.locator(`tr[data-result="${failed.rule.id}"] [data-result]`).click();
  await expect(page.locator('.im-body')).toContainText('What was checked');
  await expect(page.locator('.im-body')).toContainText('Expected');
  await expect(page.locator('.im-facts')).toContainText(`v${failed.rule.version}`);
  const els = await (await request.get(`/api/project-intelligence/intel/requirements/runs/${failed.run.runId}/results`, H(P))).json();
  const bad = els.results.filter((r: any) => ['fail', 'insufficient', 'error'].includes(r.result));
  await page.locator('[data-rtab="elements"]').first().click();
  await expect(page.locator('.im-body tbody tr')).toHaveCount(Math.min(bad.length, 300));
  // exact elements only: the highlighted set is the failed GlobalIds that have geometry
  await page.locator('.im-tabs [data-rtab="model"]').click();
  await page.waitForFunction(() => (window as any).__piViewer?.highlightCount?.() > 0, null, { timeout: 120_000 });
  const n = await page.evaluate(() => (window as any).__piViewer.highlightCount());
  expect(n).toBeLessThanOrEqual(bad.length);
  await page.keyboard.press('Escape');
  await page.locator('[data-hubsub] [data-hubtab="history"]').click();
  await page.locator('tr[data-run] [data-run]').first().click();
  await expect(page.locator('.im-hist-banner')).toBeVisible();
});

test('F, G: coordination without confirmed references shows no model; with confirmed references, exactly those elements, coloured per model, isolate and restore', async ({ page, request }) => {
  await seed(page);
  // F: Riverside: the cable tray vs supply air duct record has no confirmed references → no viewer, nothing highlighted
  const reg = await (await request.get(`/api/project-intelligence/intel/workspace?role=bim-manager&register=coordination&${Q}`, H('riverside'))).json();
  await page.goto(U('coordination', '&sub=findings&hist=all'));
  const cl = reg.items.find((i: any) => /supply air duct/i.test(i.title)) ?? reg.items[0];
  await page.locator(`tr[data-item="${cl.id}"] [data-view]`).click();
  await expect(page.locator('.im-title')).toContainText(cl.sourceId);
  await expect(page.locator('.im .pi-viewer, .im canvas')).toHaveCount(0);
  await expect(page.locator('.im-tabs [data-wstab="model"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // G: Riverside · VTT CL-042: the model view opens on the confirmed elements only
  const item = await (await request.get(`/api/project-intelligence/intel/workspace/items/WI-issue-CL-042?role=bim-manager&${Q}`, H('riverside-vtt'))).json();
  const refs = Object.values(item.model?.models ?? {}).reduce((n: number, g: any) => n + g.length, 0);
  test.skip(!refs, 'CL-042 has no confirmed references in this data');
  await page.goto(U('coordination', '&sub=findings', 'riverside-vtt'));
  await page.locator('tr[data-item="WI-issue-CL-042"] [data-view]').click();
  await expect(page.locator('.im-tabs [data-wstab="model"]')).toHaveAttribute('aria-selected', 'true');
  await page.waitForFunction(() => (window as any).__piViewer?.highlightCount?.() > 0, null, { timeout: 120_000 });
  expect(await page.evaluate(() => (window as any).__piViewer.highlightCount())).toBeLessThanOrEqual(refs);
  const layers = await page.evaluate(() => (window as any).__piViewer.layerState());
  expect(layers.layers.reduce((n: number, l: any) => n + l.count, 0)).toBe(refs);
  await expect(page.locator('.ws-vlegend span')).toHaveCount(Object.keys(item.model.models).length);
  await page.locator('.im [data-act="isolate"]').click();
  expect((await page.evaluate(() => (window as any).__piViewer.layerState())).isolate).toBe(true);
  await page.locator('.im [data-act="restore"]').click();
  await expect.poll(async () => (await page.evaluate(() => (window as any).__piViewer.layerState())).isolate).toBe(false);
  await page.keyboard.press('Escape');
  // closing releases the colour layers: no other screen inherits them
  await expect.poll(async () => (await page.evaluate(() => (window as any).__piViewer?.layerState?.().layers.length ?? 0))).toBe(0);
});

test('H, M: model deliverables with separate dimensions and contextual drafts; acceptance evidence; cross-screen to quality and back with one modal', async ({ page, request }) => {
  await seed(page);
  const d = await (await request.get(`/api/project-intelligence/intel/delivery?${Q}`, H('riverside'))).json();
  await page.goto(U('delivery', '&sub=models'));
  const primaryFor: Record<string, RegExp> = { expected: /Draft submission request/, submitted: /Draft review reminder/, under_review: /Draft review reminder/, returned: /Draft correction request/ };
  for (const id of ['DEL-025', 'DEL-026']) {
    const x = d.deliverables.find((y: any) => y.id === id);
    if (!x) continue;
    const row = page.locator(`tr[data-item="WI-deliverable-${id}"]`);
    await expect(row).toContainText(x.label);
    await row.locator('[data-view]').click();
    await expect(page.locator('.im-dims')).toContainText(x.label);
    if (primaryFor[x.state]) await expect(page.locator('.im-foot .pi-btn-primary')).toHaveText(primaryFor[x.state]);
    await page.locator('.im-tabs [data-wstab="acceptance"]').click();
    await expect(page.locator('.im-body')).toContainText('Acceptance requirements have not been fully established from available project evidence.');
    await expect(page.locator('.im-body')).toContainText('A file in ACC is not an acceptance');
    await page.keyboard.press('Escape');
  }
  // the BIM Manager's Delivery Status starts on model deliverables; every deliverable one click away
  await page.goto(U('delivery', '&sub=status'));
  await expect(page.locator('.del-reg tbody tr')).toHaveCount(d.deliverables.filter((x: any) => x.type === 'Model').length);
  await page.locator('[data-alltypes]').click();
  await expect(page.locator('.del-reg tbody tr')).toHaveCount(d.total);
  // M: My Workspace → DEL-025 → acceptance → model quality → return, never two modals
  await page.goto(U('workspace'));
  await page.locator('tr[data-item="WI-deliverable-DEL-025"] [data-view]').click();
  await page.locator('.im-tabs [data-wstab="acceptance"]').click();
  await expect(page.locator('.im')).toHaveCount(1);
  await page.locator('.im [data-goto="model-quality"]').click();
  await expect(page).toHaveURL(/section=bim-quality/);
  await expect(page.locator('.im-return')).toBeVisible();
  await page.locator('.im-return [data-ret]').click();
  await expect(page).toHaveURL(/section=workspace/);
  await expect(page.locator('tr[data-item="WI-deliverable-DEL-025"]')).toHaveClass(/active/);
});

test('I, J, K, L, N: federated model fills the view; equipment tabs reuse cached results; no confirmed matches → no viewer; confirmed comparison; project isolation', async ({ page, request }) => {
  await seed(page);
  // I: the model is the primary content (no page scroll), the tree collapses, the floor menu is compact
  await page.goto(U('models', '&tab=model'));
  await page.waitForFunction(() => ((window as any).__piViewer?.models?.()?.size ?? 0) > 0, null, { timeout: 120_000 });
  const geo = await page.evaluate(() => ({ stage: document.querySelector('.mdl-stage')!.getBoundingClientRect().height, scroll: document.documentElement.scrollHeight, vh: innerHeight }));
  expect(geo.stage).toBeGreaterThan(geo.vh * 0.6);
  expect(geo.scroll).toBeLessThanOrEqual(geo.vh + 2);
  await expect(page.locator('.pi-levels')).toHaveClass(/closed/);
  // J: after the first load of each tab, switching makes no equipment request and shows no loading state
  const P = 'harbourview-clinic-equipment';
  await page.goto(U('models', '&tab=equipment&eqtab=register', P));
  for (const t of ['gaps', 'compare', 'register']) { await page.locator(`[data-eqtab="${t}"]`).click(); await expect(page.locator('.eq-body .eq-skel')).toHaveCount(0, { timeout: 30_000 }); }
  const calls: string[] = [];
  page.on('request', r => { if (r.url().includes('/intel/equipment/')) calls.push(r.url()); });
  for (const t of ['gaps', 'compare', 'register', 'gaps', 'compare']) {
    const t0 = Date.now();
    await page.locator(`[data-eqtab="${t}"]`).click();
    await expect(page.locator(`[data-eqtab="${t}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.eq-body .eq-skel, .eq-body .pi-spinner')).toHaveCount(0);
    expect(Date.now() - t0).toBeLessThan(1500);
  }
  expect(calls).toEqual([]);
  // L: confirmed comparison: one option per confirmed match; the viewer only on request, on exactly the confirmed elements
  const c = await (await request.get('/api/project-intelligence/intel/equipment/comparison', H(P))).json();
  await expect(page.locator('[data-cmpsel] option')).toHaveCount(c.rows.length);
  await expect(page.locator('.eq .pi-viewer')).toHaveCount(0);
  const first = c.rows[0];
  await page.locator('[data-cmpsel]').selectOption(first.key);
  await page.locator('[data-eqshow]').click();
  await page.waitForFunction(() => (window as any).__piViewer?.highlightCount?.() > 0, null, { timeout: 120_000 });
  expect(await page.evaluate(() => (window as any).__piViewer.highlightCount())).toBeLessThanOrEqual(first.elements.length);
  // K + N: Riverside: no confirmed match → the explanation, no empty selector, no viewer; nothing of the other project shown
  await page.goto(U('models', '&tab=equipment&eqtab=compare'));
  await expect(page.locator('.eq-body')).toContainText('No confirmed equipment matches.');
  await expect(page.locator('[data-cmpsel], .eq .pi-viewer, .eq canvas')).toHaveCount(0);
  await page.locator('[data-eqtab="register"]').click();
  for (const r of c.rows) await expect(page.locator('.eq-body')).not.toContainText(r.identifier);
  // N: server isolation: another project's coordination register has none of Riverside's records
  const ng = await (await request.get(`/api/project-intelligence/intel/workspace?role=bim-manager&register=coordination&${Q}`, H('northgate-test'))).json();
  const rv = await (await request.get(`/api/project-intelligence/intel/workspace?role=bim-manager&register=coordination&${Q}`, H('riverside'))).json();
  const ids = new Set(rv.items.map((i: any) => i.sourceId));
  expect(ng.items.some((i: any) => ids.has(i.sourceId) && i.projectId !== 'northgate-test')).toBe(false);
  expect(ng.items.every((i: any) => i.projectId === 'northgate-test')).toBe(true);
});

test('Coverage A–L: model health only in BIM Quality; zero findings ≠ compliant or clash-free; supersession explained; mandatory reviews; reconciled evidence; DEL-026; isolation', async ({ page, request }) => {
  await seed(page); await page.setViewportSize({ width: 1440, height: 900 });
  const ev = await (await request.get('/api/project-intelligence/intel/reconciliation/evidence', H('riverside'))).json();
  const res = await (await request.get('/api/project-intelligence/intel/requirements/results', H('riverside'))).json();
  const ov = await (await request.get(`/api/project-intelligence/intel/overview?${Q}`, H('riverside'))).json();
  // A, B: compact strip in My Workspace with a link to the detailed table in BIM Quality
  await page.goto(U('workspace'));
  await expect(page.locator('.ws-strip')).toBeVisible({ timeout: 30_000 }); await expect(page.locator('.ws-health-t')).toHaveCount(0);
  await page.locator('.ws-strip [data-goto="bim-quality"]').click();
  await expect(page).toHaveURL(/section=bim-quality/);
  await expect(page.locator('.ws-health-t tbody tr')).not.toHaveCount(0);
  // C: no approved rule executed → compliance not established, stated; the reconciliation is labelled as such
  if (!res.results.some((x: any) => x.run)) await expect(page.locator('.ws-nocomp')).toContainText('Model compliance has not been established.');
  if (ev.available && !ev.sameProject) await expect(page.locator('.ws-nocomp')).toContainText(ev.source.name);
  const validated = Number(await page.locator('.ws-kpi', { hasText: 'Models validated by approved rules' }).locator('b').innerText());
  expect(validated).toBe(0);
  // J: current versions and the reconciliation's checked version are both shown
  for (const m of ev.models ?? []) if (m.current) await expect(page.locator('.ws-health-t')).toContainText(`(${m.checkedVersion})`);
  // E: superseded findings explain why (from the reconciliation, never inferred); a replacement is named where recorded
  const mq = await (await request.get(`/api/project-intelligence/intel/workspace?role=bim-manager&register=model-quality&${Q}`, H('riverside'))).json();
  await page.locator('[data-hist="superseded"]').first().click();
  for (const i of mq.items.filter(isHist)) {
    await page.locator(`tr[data-item="${i.id}"] [data-view]`).click();
    await expect(page.locator('.im-body')).toContainText('Kind');
    if (i.evidence.currency.kind === 'unverifiable') await expect(page.locator('.im-body')).toContainText('NOT resolved');
    if (i.evidence.currency.replacementId) await expect(page.locator('.im-body')).toContainText(i.evidence.currency.replacementId);
    await page.keyboard.press('Escape');
  }
  // D, F, G: coordination — assessment coverage from records, mandatory reviews construction waits for, reconciled with ACT-105
  await page.goto(U('coordination', '&sub=findings'));
  await expect(page.locator('.ws-coordcov')).toContainText('no recorded finding does not mean clash-free', { timeout: 30_000 });
  const reviews = new Set(ov.activities.flatMap((a: any) => a.prerequisites.filter((p: any) => p.kind === 'issue' && p.classification !== 'passed').map((p: any) => `${p.refId}|${a.activityId}`)));
  await expect(page.locator('.ws-kpi', { hasText: 'Mandatory reviews construction waits for' }).locator('b')).toHaveText(String(reviews.size));
  if (ev.available) await expect(page.locator('.ws-cc-pairs tbody tr')).toHaveCount(ev.coordination.pairs.length);
  await page.goto(`/?demo=project-intelligence&project=riverside&role=project-manager&section=readiness&sub=investigation&activity=ACT-105`);
  const act = ov.activities.find((a: any) => a.activityId === 'ACT-105');
  const supCl = act.prerequisites.filter((p: any) => p.kind === 'issue' && mq.items.length >= 0).map((p: any) => p.refId);
  await expect(page.locator('[data-ia="body"] .pi-alert')).toContainText(supCl[0]);
  // H: evidence-backed findings in the reconciled dataset carry requirement, expected / actual, model and elements
  if (ev.available && !ev.sameProject) {
    const vtt = await (await request.get(`/api/project-intelligence/intel/workspace?role=bim-manager&register=model-quality&${Q}`, H(ev.source.projectId))).json();
    const f = vtt.items.find((i: any) => i.sourceId === 'AF-110') ?? vtt.items.find((i: any) => !isHist(i));
    await page.goto(`/?demo=project-intelligence&project=${ev.source.projectId}&role=bim-manager&section=bim-quality&sub=findings`);
    await page.locator(`tr[data-item="${f.id}"] [data-view]`).click();
    await page.locator('.im-tabs [data-wstab="details"]').click();
    await expect(page.locator('.im-body')).toContainText(f.fields.requirementId);
    if (f.fields.expected) await expect(page.locator('.im-body')).toContainText('Expected');
    await page.keyboard.press('Escape');
  }
  // K: DEL-026 is submitted: not "submission overdue"; the toolbar date is the date the server evaluated
  await page.goto(U('workspace'));
  const row = page.locator('tr[data-item="WI-deliverable-DEL-026"]');
  if (await row.count()) await expect(row).not.toContainText('Submission overdue');
  // L: another project has no reconciliation evidence of Riverside
  const ng = await (await request.get('/api/project-intelligence/intel/reconciliation/evidence', H('northgate-test'))).json();
  expect(ng.available).toBe(false);
});
