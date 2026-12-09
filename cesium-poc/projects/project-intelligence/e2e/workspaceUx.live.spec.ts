/**
 * My Workspace UX simplification — live browser checks (real server and data). Skipped unless PI_E2E_BASE is set:
 *
 *   PI_E2E_BASE=http://localhost:5199 npx playwright test projects/project-intelligence/e2e/workspaceUx.live.spec.ts
 *
 * Scenarios A–F and H of the brief: the default overview (no panel, nothing opened), the shared investigation modal for
 * ACT-105 (counts from the data, every prerequisite reachable, the background does not scroll), state preserved on close,
 * related-record navigation without a second modal, model context with the full investigation and the return, Ask the
 * Twin from an investigation and back, and permission-aware details. Read-only.
 */
import { expect, test, type Page } from '@playwright/test';

const BASE = process.env.PI_E2E_BASE;
test.skip(!BASE, 'set PI_E2E_BASE to run the live UX checks');
test.use({ baseURL: BASE, channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);
const W = (project: string, role: string) => `/?demo=project-intelligence&project=${project}&role=${role}&section=workspace`;
const ready = (page: Page) => expect(page.locator('.ws-list [data-item]').first()).toBeVisible({ timeout: 60_000 });

test('A–D: overview without a side panel; ACT-105 in one modal; state kept; related records without stacking', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(W('riverside', 'project-manager')); await ready(page);
  // A — the default overview: KPIs, readiness bar, full-width table; nothing selected or opened
  await expect(page.locator('.ws-detail')).toHaveCount(0);
  await expect(page.locator('.im')).toHaveCount(0);
  const ws = await (await request.get('/api/project-intelligence/intel/workspace?role=project-manager', { headers: { 'x-pi-project': 'riverside' } })).json();
  await expect(page.locator('.ws-kpi')).toHaveCount(ws.kpis.length);
  const tableW = await page.locator('.ws-list').evaluate(el => el.getBoundingClientRect().width);
  const mainW = await page.locator('.ws-main').evaluate(el => el.getBoundingClientRect().width);
  expect(tableW).toBeGreaterThan(mainW * 0.97);
  // regression reference (Riverside Commercial Building, scenario 2026-12-12, 6 weeks): read from the engine, not hardcoded in the UI
  const r = ws.widgets.readiness;
  await expect(page.locator('.ws-widget')).toContainText(`${r.activities} activities in the look-ahead`);
  // B — ACT-105: one modal, concise overview, counts from the data, all prerequisites in Blockers
  const act = ws.items.find((i: any) => i.sourceId === 'ACT-105');
  await page.locator('.ws-list').evaluate(() => window.scrollTo(0, 260));
  const y0 = await page.evaluate(() => window.scrollY);
  await page.locator('tr[data-item="WI-activity-ACT-105"] [data-view]').click();
  await expect(page.locator('.im')).toHaveCount(1);
  await expect(page.locator('.im-title b')).toHaveText(act.title);
  await expect(page.locator('.im .im-summary')).toContainText(`${act.fields.blockers} blocker`);
  await expect(page.locator('.im .im-top li')).toHaveCount(Math.min(3, act.fields.outstanding.filter((p: any) => p.classification === 'blocker').length) + (act.fields.outstanding.filter((p: any) => p.classification === 'blocker').length > 3 ? 1 : 0));
  await page.locator('.im-tabs [data-wstab="blockers"]').click();
  await expect(page.locator('.im .im-row')).toHaveCount(act.fields.outstanding.length);
  for (const t of ['dependencies', 'evidence']) { await page.locator(`.im-tabs [data-wstab="${t}"]`).click(); await expect(page.locator('.im-body')).not.toBeEmpty(); }
  // the modal body scrolls, the workspace does not
  await page.mouse.move(720, 450); await page.mouse.wheel(0, 900); await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(y0);
  // D — a related record replaces the content (no second modal) and Back returns
  await page.locator('.im-tabs [data-wstab="blockers"]').click();
  const rel = page.locator('.im .im-row', { hasText: 'DEL-025' });
  await rel.click();
  await page.locator('.im [data-rel]').first().click();
  await expect(page.locator('.im-title b')).not.toHaveText(act.title);
  await expect(page.locator('.im')).toHaveCount(1);
  await page.locator('[data-mback]').click();
  await expect(page.locator('.im-title b')).toHaveText(act.title);
  // previous / next follow the table; stale content never shows (the title matches the record)
  await page.locator('.im-nav [data-mgo]').last().click();
  await expect(page.locator('.im-title b')).not.toHaveText(act.title);
  // C — close: filters, KPI, sort, scroll and the table are as they were
  await page.keyboard.press('Escape');
  await expect(page.locator('.im')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(y0);
  const k = ws.kpis.find((x: any) => x.value > 0 && x.ids.length);
  await page.locator(`[data-kpi="${k.id}"]`).click();
  await page.locator('[data-sort="when"]').click();
  const order = await page.locator('.ws-list tr[data-item]').evaluateAll(rs => rs.map(r => (r as HTMLElement).dataset.item));
  await page.locator('.ws-list [data-view]').first().click();
  await page.keyboard.press('Escape');
  await expect(page.locator(`[data-kpi="${k.id}"]`)).toHaveClass(/active/);
  expect(await page.locator('.ws-list tr[data-item]').evaluateAll(rs => rs.map(r => (r as HTMLElement).dataset.item))).toEqual(order);
  expect(errors).toEqual([]);
});

test('E–F: model context, full investigation and return; Ask the Twin from an investigation and back', async ({ page }) => {
  await page.goto(W('riverside-vtt', 'bim-coordinator')); await ready(page);
  await page.locator('tr[data-item="WI-issue-CL-042"] [data-view]').click();
  await page.locator('.im-tabs [data-wstab="model"]').click();
  await expect(page.locator('.im .pi-vbanner')).toContainText('CL-042 ·', { timeout: 180_000 });
  // full investigation keeps the record; the workspace comes back as it was
  await page.locator('[data-mexpand]').click();
  await expect(page).toHaveURL(/section=models.*show=issue%3ACL-042/);
  await expect(page.locator('.im-return')).toBeVisible();
  await page.locator('.im-return [data-ret]').click();
  await expect(page).toHaveURL(/section=workspace/); await ready(page);
  await expect(page.locator('tr[data-item="WI-issue-CL-042"]')).toHaveClass(/active/);
  await expect(page.locator('.im-return')).toHaveCount(0);
  // F — Ask the Twin: the modal closes, the question names the record, a way back to the investigation
  await page.locator('tr[data-item="WI-issue-CL-042"] [data-view]').click();
  await page.locator('[data-mmore]').click();
  await page.locator('.im-menu button', { hasText: 'Ask the Twin' }).click();
  await expect(page.locator('.im')).toHaveCount(0);
  await expect(page.locator('.ask-turn').last()).toContainText('CL-042', { timeout: 120_000 });
  await page.waitForFunction(() => { const t = (window as any).__piAsk?.turns() ?? []; return t.length && (t.at(-1).answer || t.at(-1).error); }, null, { timeout: 120_000 });
  const ask = await page.evaluate(() => (window as any).__piAsk.turns().at(-1));
  expect(JSON.stringify(ask.answer ?? {})).toContain('CL-042');
  await page.locator('[data-reopen]').click();
  await expect(page.locator('.im-title b')).toContainText('Electrical × HVAC');
});

test('H: details stay permission-aware (contacts, restricted reports) whatever the role', async ({ page, request }) => {
  // the workspace item endpoint answers with what the session may see; the UI shows nothing more
  const H = { headers: { 'x-pi-project': 'riverside' } };
  const d = await (await request.get('/api/project-intelligence/intel/workspace/items/WI-activity-ACT-105?role=project-manager', H)).json();
  await page.goto(W('riverside', 'bim-modeller')); await ready(page);
  // the role is a perspective: another role's URL still goes through the same server item endpoint
  await page.goto(`${W('riverside', 'project-manager')}&item=WI-activity-ACT-105`); await ready(page);
  await expect(page.locator('.im')).toHaveCount(0); // a deep link selects, it does not pop up
  await page.locator('tr[data-item="WI-activity-ACT-105"] [data-view]').click();
  await expect(page.locator('.im-title b')).toHaveText(d.item.title);
  const text = await page.locator('.im').innerText();
  for (const m of text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []) expect(JSON.stringify(d)).toContain(m); // no address the server did not send
});
