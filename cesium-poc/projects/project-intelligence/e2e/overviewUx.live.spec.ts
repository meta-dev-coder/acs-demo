/**
 * Project Overview UX — live browser checks (real server, real converted models, the shared viewer). Skipped unless
 * PI_E2E_BASE is set. Riverside Commercial Building, scenario 2026-12-12, next 12 weeks. Scenarios A–J of the brief:
 * the dashboard fits the viewport; linked view follows discipline, floor and readiness without marking unrelated
 * geometry; elevation-only floor matches are disclosed, not applied; free view leaves the figures alone; empty results
 * clear stale highlights; the shared investigation modal; section / level controls; rapid changes; project isolation.
 */
import { expect, test, type Page } from '@playwright/test';

const BASE = process.env.PI_E2E_BASE;
test.skip(!BASE, 'set PI_E2E_BASE to run the live Overview checks');
test.use({ baseURL: BASE, channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }, viewport: { width: 1440, height: 900 } });
test.setTimeout(400_000);
const URL0 = '/?demo=project-intelligence&project=riverside&role=project-manager&section=overview';
async function open(page: Page) {
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pi.assessment.riverside', JSON.stringify({ mode: 'scenario', asOf: '2026-12-12', period: '12w', filters: {} })); localStorage.removeItem('pi.ov.viewMode.riverside'); sessionStorage.setItem('seeded', '1'); } });
  await page.goto(URL0);
  await page.waitForSelector('.ov-viewer .pi-vstatus[hidden]', { state: 'attached', timeout: 180_000 });
  // PM UX: the Linked toggle states the mode; the note row only appears when it discloses something
  await expect(page.locator('[data-mode="linked"]')).toHaveAttribute('aria-pressed', 'true');
}
const visible = (page: Page) => page.evaluate(() => [...(window as any).__piViewer.models().values()].filter((e: any) => e.visible !== false).map((e: any) => e.code).sort());
const layers = (page: Page) => page.evaluate(() => (window as any).__piViewer.layerState().layers);
const settle = (page: Page) => page.waitForFunction(() => !/…$/.test(document.querySelector('[data-ov="mnote"]')?.textContent ?? '…'), null, { timeout: 60_000 }).then(() => page.waitForTimeout(1200));

test('A–F, H, I: layout, linked discipline / floor / readiness, free view, empty results, controls, rapid changes', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await open(page);
  // A — the model, Needs attention and the weekly chart in one 1440×900 view; no expanded first activity
  const fits = await page.evaluate(() => ['.ov-viewer', '.ov-attn', '.ov-weekly'].every(s => document.querySelector(s)!.getBoundingClientRect().bottom <= innerHeight));
  expect(fits).toBe(true);
  await expect(page.locator('.pi-priority-focus')).toHaveCount(0);
  await expect(page.locator('.im')).toHaveCount(0);
  const H = { headers: { 'x-pi-project': 'riverside' } };
  const all = await (await request.get('/api/project-intelligence/intel/overview?mode=scenario&asOf=2026-12-12&period=12w', H)).json();
  // PM UX: without filters the Activities card states the scope (no separate scope line)
  await expect(page.locator('.ov-scope')).toHaveCount(0); await expect(page.locator('.ov-kpis .pi-kpi').first()).toContainText(String(all.summary.activities));
  // B — Electrical: the electrical model plus the reference model as context; nothing highlighted as defective
  await page.selectOption('[data-f="discipline"]', 'Electrical'); await settle(page);
  expect(await visible(page)).toEqual(['ARK', 'ELE']);
  expect(await layers(page)).toEqual([]);
  // C — Level 2: section from the reference storey of that name; ELE's 02_Kerros disclosed as not confirmed
  await page.selectOption('[data-f="level"]', 'Level 2'); await settle(page);
  await expect(page.locator('[data-ov="mstate"]')).toContainText('Section Level 2');
  await expect(page.locator('[data-ov="mnote"]')).toContainText('Not confirmed as Level 2: ELE 02_Kerros');
  // D — Blocked: counts as the engine; only confirmed elements could be highlighted (ACT-105 has none here: disclosed)
  await page.selectOption('[data-f="status"]', 'BLOCKED'); await settle(page);
  const f = await (await request.get('/api/project-intelligence/intel/overview?mode=scenario&asOf=2026-12-12&period=12w&discipline=Electrical&level=Level%202&status=BLOCKED', H)).json();
  await expect(page.locator('.ov-scope')).toHaveText(`${f.summary.activities} of ${all.summary.activities} activities`);
  await expect(page.locator('.ov-rows li')).toHaveCount(f.activities.length);
  const m = await (await request.get('/api/project-intelligence/intel/model-mappings/ACT-105/elements', H)).json();
  if (m.status !== 'mapped') { expect(await layers(page)).toEqual([]); await expect(page.locator('[data-ov="mnote"]')).toContainText('No confirmed mapping'); }
  // E — free HVAC: the figures do not move; free view is stated; Sync relinks
  const kpiBefore = await page.locator('.ov-kpis').innerText();
  await page.selectOption('[data-model]', 'HVAC'); await settle(page);
  await expect(page.locator('[data-ov="mnote"]')).toContainText('Free view');
  expect(await visible(page)).toEqual(['HVAC']);
  expect(await page.locator('.ov-kpis').innerText()).toBe(kpiBefore);
  await page.locator('[data-ov="mnote"] [data-mode="linked"]').click(); await settle(page);
  expect(await visible(page)).toEqual(['ARK', 'ELE']);
  // F — no matching activities: explained, filters removable, no stale highlight
  await page.selectOption('[data-f="level"]', 'Roof'); await settle(page);
  await expect(page.locator('.ov-empty')).toContainText('No matching activities');
  await expect(page.locator('.ov-empty')).toContainText('geometry on the floor or in the discipline can exist');
  expect(await layers(page)).toEqual([]);
  await page.locator('.ov-empty [data-resetall]').click(); await settle(page);
  // PM UX: without filters the Activities card states the scope (no separate scope line)
  await expect(page.locator('.ov-scope')).toHaveCount(0); await expect(page.locator('.ov-kpis .pi-kpi').first()).toContainText(String(all.summary.activities));
  // H — section and level controls: a visible, clearable section; the levels label says what is shown
  await page.selectOption('[data-f="level"]', 'Level 2'); await settle(page);
  await page.locator('[data-ov="mstate"] [data-mt="clearcut"]').click();
  await expect(page.locator('[data-ov="mstate"]')).not.toContainText('Section');
  await page.locator('.ov-viewer [data-vt="levels"]').click();
  await page.locator('.ov-viewer .pi-levels input').first().check();
  await expect(page.locator('.ov-viewer [data-levels-label]')).not.toHaveText('All levels');
  await expect(page.locator('[data-ov="mnote"]')).toContainText('Free view'); // a manual level change hands the model to the user
  // I — rapid changes: the last filter wins
  await page.locator('[data-ov="mnote"] [data-mode="linked"]').click(); await settle(page);
  await page.locator('[data-resetall]').first().click(); await settle(page);
  for (const d of ['Electrical', 'HVAC', 'Plumbing', 'Electrical']) await page.selectOption('[data-f="discipline"]', d);
  await settle(page); await page.waitForTimeout(1500);
  expect(await visible(page)).toEqual(['ARK', 'ELE']);
  expect(errors).toEqual([]);
});

test('G, J: ACT-105 in the shared modal (filters and viewer kept); project-scoped state', async ({ page }) => {
  await open(page);
  await page.selectOption('[data-f="discipline"]', 'Electrical'); await settle(page);
  const before = { vis: await visible(page), scope: await page.locator('.ov-scope').innerText() };
  await page.locator('[data-view="ACT-105"]').click();
  await expect(page.locator('.im-title b')).toContainText('electrical installation');
  await expect(page.locator('.im-tabs [data-wstab]')).toHaveText([/Overview/, /Blockers/, /Dependencies/, /Evidence/]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.im')).toHaveCount(0);
  expect(await visible(page)).toEqual(before.vis);
  await expect(page.locator('.ov-scope')).toHaveText(before.scope);
  // J — another project: its own filters (none carried over), its own view mode
  await page.goto('/?demo=project-intelligence&project=northgate-test&role=project-manager&section=overview');
  await expect(page.locator('.ov-head h1')).toContainText('Northgate');
  await expect(page.locator('.ov-chip')).toHaveCount(0);
  await expect(page.locator('[data-f="discipline"]')).toHaveValue('');
});
