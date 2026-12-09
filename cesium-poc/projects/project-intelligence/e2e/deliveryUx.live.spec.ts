/**
 * Information Delivery UX — live browser checks (real server and data; skipped unless PI_E2E_BASE is set). Riverside
 * Commercial Building, scenario 2026-12-12, next 12 weeks. Scenarios A–J of the brief: Critical Deliverables (full width,
 * KPI filters, three separate dimensions), the shared deliverable investigation, Delivery Status (two summaries over one
 * denominator, complete register, the same modal), the Dependency Explorer (search by name, the actual relationships,
 * zoom / fit, validation states), cross-screen navigation with the record and the assessment kept, filter preservation,
 * role routes and project isolation. Read-only: drafts are opened, never sent.
 */
import { expect, test, type Page } from '@playwright/test';

const BASE = process.env.PI_E2E_BASE;
test.skip(!BASE, 'set PI_E2E_BASE to run the live Information Delivery checks');
test.use({ baseURL: BASE, channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);
const Q = 'mode=scenario&asOf=2026-12-12&period=12w';
const H = { headers: { 'x-pi-project': 'riverside' } };
const U = (role: string, sub = '') => `/?demo=project-intelligence&project=riverside&role=${role}&section=delivery${sub ? `&sub=${sub}` : ''}`;
async function seed(page: Page) {
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pi.assessment.riverside', JSON.stringify({ mode: 'scenario', asOf: '2026-12-12', period: '12w', filters: {} })); sessionStorage.setItem('seeded', '1'); } });
}

test('A, B, H: Critical Deliverables — full width, KPI filter, DEL-025 in the shared modal with separate dimensions; state kept', async ({ page, request }) => {
  await seed(page);
  const reg = await (await request.get(`/api/project-intelligence/intel/workspace?role=project-manager&register=critical-deliverables&${Q}`, H)).json();
  await page.goto(U('project-manager', 'critical'));
  await expect(page.locator('.ws-list [data-item]').first()).toBeVisible();
  await expect(page.locator('.ws-detail')).toHaveCount(0);
  await expect(page.locator('.im')).toHaveCount(0);
  await expect(page.locator('.ws-kpi')).toHaveCount(reg.kpis.length);
  await expect(page.locator('.ws-kpi-note')).toContainText('Categories overlap');
  await expect(page.locator('.ws-list [data-item]')).toHaveCount(reg.items.length);
  const blocking = reg.kpis.find((k: any) => k.id === 'blocking');
  await page.locator('[data-kpi="blocking"]').click();
  await expect(page.locator('.ws-list [data-item]')).toHaveCount(blocking.ids.length);
  await page.locator('[data-kpi-clear]').click();
  // the three dimensions are separate columns
  const row = page.locator('tr[data-item="WI-deliverable-DEL-025"]');
  await expect(row).toContainText('Expected – not submitted');
  await expect(row).toContainText(/Overdue \d+ d|Due today|Missing/);
  await expect(row).toContainText('Blocks ACT-105');
  // B — the shared modal: dimensions in the header, dates, tabs, a primary action that matches "not submitted"
  await page.locator('[data-sort="due"]').click();
  const order = await page.locator('.ws-list tr[data-item]').evaluateAll(rs => rs.map(r => (r as HTMLElement).dataset.item));
  await row.locator('[data-view]').click();
  await expect(page.locator('.im-dims')).toContainText('Expected – not submitted');
  await expect(page.locator('.im-dims')).toContainText('Blocks ACT-105');
  await expect(page.locator('.im-facts')).toContainText('Submission due');
  await expect(page.locator('.im-facts')).toContainText('Site need');
  await expect(page.locator('.im-tabs [data-wstab]')).toHaveText([/Overview/, /Review & versions/, /Dependencies/, /Affected activities/, /Evidence/]);
  await expect(page.locator('.im-foot .pi-btn-primary')).toHaveText(/Draft submission request/);
  await page.locator('[data-mmore]').click();
  await expect(page.locator('.im-menu')).not.toContainText('resubmission');
  await page.keyboard.press('Escape');
  await page.locator('.im-tabs [data-wstab="affacts"]').click();
  await expect(page.locator('.im-body')).toContainText('ACT-105');
  await page.locator('.im-tabs [data-wstab="versions"]').click();
  await expect(page.locator('.im-body')).toContainText('simulated workflow');
  // H — closing keeps the sort and the table
  await page.keyboard.press('Escape');
  await expect(page.locator('.im')).toHaveCount(0);
  expect(await page.locator('.ws-list tr[data-item]').evaluateAll(rs => rs.map(r => (r as HTMLElement).dataset.item))).toEqual(order);
});

test('C: Delivery Status — two summaries of the same deliverables, the complete register, the same modal', async ({ page, request }) => {
  await seed(page);
  const d = await (await request.get(`/api/project-intelligence/intel/delivery?${Q}`, H)).json();
  await page.goto(U('project-manager', 'status'));
  await expect(page.locator('.del-reg tbody tr')).toHaveCount(d.total);
  await expect(page.locator('.del-dim')).toHaveCount(2);
  const sum = async (i: number) => (await page.locator('.del-dim').nth(i).locator('.del-legend b').allTextContents()).reduce((n, x) => n + Number(x), 0);
  expect(await sum(0)).toBe(d.total); // lifecycle: every deliverable once
  expect(await sum(1)).toBe(d.total); // health: the same deliverables, once each
  await expect(page.locator('.del-reg thead')).toContainText('Submission due');
  await expect(page.locator('.del-reg thead')).toContainText('Site need');
  await page.locator('[data-life="pending"]').first().click();
  await expect(page.locator('.del-reg tbody tr')).toHaveCount(d.deliverables.filter((x: any) => x.state === 'under_review' || x.state === 'submitted').length);
  await page.locator('[data-life="pending"]').first().click();
  // an authorised deliverable opens in the same modal (the register is complete, not only the work items)
  await page.locator('[data-life="authorised"]').first().click();
  await page.locator('[data-dview]').first().click();
  await expect(page.locator('.im-dims')).toContainText('Authorised');
  await expect(page.locator('.im-foot .pi-btn-primary')).toHaveCount(0);
});

test('D, E, G: Dependency Explorer — search by name, the actual relationships, zoom, validation states, no stacked modals', async ({ page, request }) => {
  await seed(page);
  const g = await (await request.get('/api/project-intelligence/intel/knowledge/dependencies?node=DI-001', H)).json();
  await page.goto(U('project-manager', 'dependencies'));
  await page.locator('[data-dx="q"]').fill('mechanical equipment schedule');
  await page.locator('[data-pick="DI-001"]').click();
  await expect(page.locator('.dx-head')).toContainText('DI-001');
  for (const n of g.downstream.nodes) await expect(page.locator(`.dx-svg [data-n="${n.id}"]`)).toHaveCount(1); // exactly the graph's relationships
  const edges = [...g.upstream.edges, ...g.downstream.edges];
  await expect(page.locator('.dx-svg [data-e]')).toHaveCount(edges.length);
  // E — suggestions are counted as needing confirmation and never as mandatory blockers
  const validated = new Set(['confirmed', 'documented', 'imported', 'register', 'register field', 'routing rule']);
  const sugg = edges.filter((e: any) => !validated.has(e.status)).length;
  await expect(page.locator('.dx-metric', { hasText: 'Need confirmation' })).toContainText(String(sugg));
  // zoom changes the view; fit brings it back
  const t0 = await page.locator('[data-dx="world"]').getAttribute('transform');
  await page.locator('[data-zoom="in"]').click();
  expect(await page.locator('[data-dx="world"]').getAttribute('transform')).not.toBe(t0);
  await page.locator('[data-zoom="fit"]').click();
  // an edge shows its relationship and whether it is a readiness gate
  await page.locator('.dx-svg [data-e]').last().dispatchEvent('click');
  await expect(page.locator('[data-dx="detail"]')).toContainText('Mandatory for readiness');
  // G — a node opens in the ONE shared modal
  await page.locator('.dx-svg [data-n="DEL-025"]').dispatchEvent('click');
  await page.locator('[data-dx="detail"] [data-inv]').click();
  await expect(page.locator('.im')).toHaveCount(1);
  await page.locator('.im-tabs [data-wstab="affacts"]').click();
  await page.locator('.im [data-goact], .im [data-rel]').first().click();
  await expect(page.locator('.im')).toHaveCount(1);
});

test('F, I, J: ACT-105 → DEL-025 → dependencies with the record and assessment kept; role routes; project isolation', async ({ page, request }) => {
  await seed(page);
  await page.goto('/?demo=project-intelligence&project=riverside&role=project-manager&section=workspace');
  await page.locator('tr[data-item="WI-activity-ACT-105"] [data-view]').click();
  await page.locator('.im-tabs [data-wstab="blockers"]').click();
  await page.locator('.im-row', { hasText: 'DEL-025' }).click();
  await page.locator('.im [data-rel]').first().click();
  await expect(page.locator('.im-title b')).toContainText('electrical model');
  await page.locator('[data-mmore]').click();
  await page.locator('.im-menu button', { hasText: 'View dependencies' }).click();
  await expect(page.locator('.dx-head')).toContainText('DEL-025');
  // the graph does not depend on the assessment date, so this tab shows no assessment controls; the shared context is kept
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pi.assessment.riverside') ?? '{}').period)).toBe('12w');
  await expect(page.locator('.im-return')).toContainText('Return to My Workspace');
  await page.locator('.im-return [data-ret]').click();
  await expect(page).toHaveURL(/section=workspace/);
  await expect(page.locator('tr[data-item="WI-activity-ACT-105"]')).toHaveClass(/active/);
  await page.locator('[data-reopen="WI-activity-ACT-105"]').click(); // back to the original investigation
  await expect(page.locator('.im-title b')).toContainText('electrical installation');
  await page.keyboard.press('Escape');
  // I — role routes: Information Manager opens the MIDP register; BIM Manager the model deliverables (shared components)
  await page.goto('/?demo=project-intelligence&project=riverside&role=information-manager&section=delivery');
  await expect(page.locator('.del-reg')).toBeVisible();
  await page.goto('/?demo=project-intelligence&project=riverside&role=bim-manager&section=delivery&sub=models');
  await expect(page.locator('.ws-list [data-item]').first().or(page.locator('.ws-list .pi-state'))).toBeVisible();
  await expect(page.locator('.ws-detail')).toHaveCount(0);
  // J — another project's explorer lists only its own records
  const ng = await (await request.get('/api/project-intelligence/intel/knowledge/dependencies?list=1', { headers: { 'x-pi-project': 'northgate-test' } })).json();
  expect((ng.items ?? []).some((x: any) => x.id === 'DI-001')).toBe(false);
});
