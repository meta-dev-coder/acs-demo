/**
 * Construction Readiness → Activity Investigation → Model: viewer size and automatic activity context (live server,
 * real converted models). Riverside Commercial Building, live assessment, next 12 weeks. Scenarios A–N of the brief,
 * asserted on MEASURED boxes (canvas, footer, body scroll) and on where the framed model projects onto the canvas.
 * The expected floor of an activity comes from the API (its schedule floor), never from a constant in the app.
 */
import { expect, test, type Page } from '@playwright/test';

const BASE = process.env.PI_E2E_BASE;
test.skip(!BASE, 'set PI_E2E_BASE to run the live model viewer checks');
test.use({ baseURL: BASE, channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] }, viewport: { width: 1440, height: 900 } });
test.setTimeout(400_000);
const api = (path: string, init: RequestInit = {}) => fetch(`${BASE}/api/project-intelligence${path}`, { ...init, headers: { 'content-type': 'application/json', 'x-pi-project': 'riverside', ...(init.headers ?? {}) } });
const U = (act: string) => `/?demo=project-intelligence&project=riverside&role=project-manager&section=readiness&sub=investigation&activity=${act}&iatab=model`;
const seed = (page: Page) => page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pi.assessment.riverside', JSON.stringify({ mode: 'live', period: '12w', filters: {} })); sessionStorage.setItem('seeded', '1'); } });
const state = (page: Page) => page.evaluate(() => (window as any).__piIaModel.state());
const contextOf = (page: Page, id: string) => page.waitForFunction(x => { const s = (window as any).__piIaModel?.state(); return s?.context?.id === x && document.querySelector('.pi-vbusy')?.hasAttribute('hidden'); }, id, { timeout: 180_000 });
const storeyOf = async (id: string) => (await (await api(`/intel/activities/${id}`)).json()).activity.storey as string;
/** Measured: canvas vs footer, scrolls, projected bounds inside the canvas, controls on screen. */
const layout = (page: Page) => page.evaluate(() => {
  const cv = [...document.querySelectorAll('.ia-viewer canvas')].find(c => (c as HTMLElement).offsetParent) as HTMLCanvasElement;
  const cb = cv.getBoundingClientRect(), foot = document.querySelector('.ia-foot') as HTMLElement, body = document.querySelector('[data-ia="body"]') as HTMLElement;
  const pf = (window as any).__piViewer.projectedFrame();
  const onScreen = (s: string) => [...document.querySelectorAll(s)].every(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; });
  return { canvas: [Math.round(cb.width), Math.round(cb.height)], canvasBottom: cb.bottom, footTop: foot.offsetParent ? foot.getBoundingClientRect().top : null, bodyScroll: body.scrollHeight - body.clientHeight,
    pageScroll: document.documentElement.scrollHeight - innerHeight, inside: pf && pf.min[0] >= 0 && pf.min[1] >= 0 && pf.max[0] <= pf.canvas[0] + 0.5 && pf.max[1] <= pf.canvas[1] + 0.5, pf,
    controls: onScreen('[data-iamfloor], [data-iammodel], [data-iafit], [data-iareset], [data-iaexpand], .ia-viewer .pi-vtool .pi-icon-btn'), cameraAt: (window as any).__piViewer.viewer.camera.positionWC.clone() };
});

for (const [W, H] of [[1920, 1080], [1440, 900], [1366, 768]] as const) {
  test(`A, B, C at ${W}×${H}: the fitted model inside the canvas, no scrolling, footer outside the canvas, controls visible`, async ({ page }) => {
    await page.setViewportSize({ width: W, height: H }); await seed(page);
    await page.goto(U('ACT-105')); await contextOf(page, 'ACT-105'); await page.waitForTimeout(1200);
    const m = await layout(page);
    expect(m.bodyScroll, 'the Model tab does not scroll').toBe(0);
    expect(m.pageScroll, 'the page does not scroll').toBeLessThanOrEqual(0);
    expect(m.canvasBottom, 'the footer does not cover the canvas').toBeLessThanOrEqual(m.footTop! + 0.5);
    expect(m.inside, `projected model bounds ${JSON.stringify(m.pf)} inside the canvas`).toBe(true);
    expect(m.controls).toBe(true);
    expect(m.canvas[1]).toBeGreaterThan(H === 768 ? 230 : 330);
  });
}

test('D, E, F, G, H: the activity floor follows the selection without a click; same floor keeps the viewer and camera; nothing highlighted', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await seed(page);
  await page.goto(U('ACT-105')); await contextOf(page, 'ACT-105');
  const check = async (id: string) => {
    const s = await state(page), storey = await storeyOf(id);
    expect(s.context).toMatchObject({ id, kind: 'floor', floor: storey });
    await expect(page.locator('.ia-mstate')).toContainText(`${storey} context · Exact element mapping pending`);
    await expect(page.locator('.ia-nomap, [data-iafloor]')).toHaveCount(0); // no intermediate card or button
    expect(await page.evaluate(() => (window as any).__piViewer.highlightCount())).toBe(0); // floor context is not a mapping
    expect(await page.locator('[data-iamfloor]').inputValue()).toBe(String(s.context.elevation));
    return s;
  };
  await check('ACT-105');
  for (const id of ['ACT-115', 'ACT-118', 'ACT-106']) { await page.locator(`[data-select="${id}"]`).click(); await contextOf(page, id); await check(id); }
  expect((await state(page)).mounts, 'one viewer for every selection').toBe(1);
  // G — ACT-106 → ACT-110 share the floor: no refit, no reload
  await page.waitForTimeout(1500); // the view has settled (a debounced resize refit, if any, has run)
  const before = (await layout(page)).cameraAt;
  await page.locator('[data-select="ACT-110"]').click(); await contextOf(page, 'ACT-110'); await check('ACT-110'); await page.waitForTimeout(1500);
  const after = (await layout(page)).cameraAt;
  for (const k of ['x', 'y', 'z']) expect(Math.abs(after[k] - before[k]), `camera ${k} unchanged (within 1 mm)`).toBeLessThan(0.001);
  expect((await state(page)).mounts).toBe(1);
  expect(errors).toEqual([]);
});

test('I: no reliable location → the full building with the disclosure (schedule floor removed by a test override)', async ({ page }) => {
  await seed(page);
  // every Riverside floor resolves, so the detail of one activity is changed in the browser only (no server data changes)
  await page.route('**/intel/activities/ACT-101*', async route => { const r = await route.fetch(); const j = await r.json(); j.activity.storey = null; await route.fulfill({ response: r, json: j }); });
  await page.goto(U('ACT-101')); await contextOf(page, 'ACT-101');
  expect((await state(page)).context.kind).toBe('none');
  await expect(page.locator('.ia-mstate')).toContainText('Activity location not established — showing full building');
  expect(await page.locator('[data-iamfloor]').inputValue()).toBe('');
  expect(await page.evaluate(() => (window as any).__piViewer.storeyLevels())).toEqual([]);
  expect((await layout(page)).inside).toBe(true);
  // the user can still choose a floor and a discipline
  await page.locator('[data-iamfloor]').selectOption({ index: 2 });
  await page.locator('[data-iammodel]').selectOption('ELE');
  expect(await page.evaluate(() => [...(window as any).__piViewer.models().values()].filter((e: any) => e.visible !== false).map((e: any) => e.code))).toEqual(['ELE']);
});

test('J: a confirmed mapping highlights exactly its elements (confirmed in this test through the UI, removed afterwards)', async ({ page }) => {
  await seed(page);
  await api('/intel/model-mappings/ACT-105/ELE', { method: 'DELETE' });
  try {
    await page.goto('/?demo=project-intelligence&project=riverside&section=data&tab=model');
    await page.locator('#model-ACT-105 [data-review-proposal]').click();
    await page.locator('.pi-drawer [data-act="confirm-proposal"]').click();
    await expect(page.locator('#model-ACT-105')).toContainText('Mapped');
    const ids: string[] = (await (await api('/intel/model-mappings/ACT-105/elements')).json()).models.ELE.globalIds;
    await page.goto(U('ACT-105')); await contextOf(page, 'ACT-105');
    expect((await state(page)).context.kind).toBe('mapped');
    await expect(page.locator('.ia-mstate')).toContainText(`confirmed element mapping · ELE ${ids.length.toLocaleString()}`);
    const hl = await page.evaluate(([first, last]) => { const v = (window as any).__piViewer; return { count: v.highlightCount(), first: v.isHighlighted('ELE', first), last: v.isHighlighted('ELE', last), other: v.isHighlighted('HVAC', first) }; }, [ids[0], ids.at(-1)]);
    expect(hl).toEqual({ count: ids.length, first: true, last: true, other: false });
    expect((await layout(page)).inside).toBe(true);
    await page.locator('[data-iaiso]').click();
    expect(await page.evaluate(() => [...(window as any).__piViewer.models().values()].filter((e: any) => e.visible !== false).map((e: any) => e.code))).toEqual(['ELE']);
    await page.locator('[data-iarestore]').click();
    expect(await page.evaluate(() => [...(window as any).__piViewer.models().values()].filter((e: any) => e.visible === false).length)).toBe(0);
    // switching to an unmapped activity clears the highlight
    await page.locator('[data-select="ACT-115"]').click(); await contextOf(page, 'ACT-115');
    expect(await page.evaluate(() => (window as any).__piViewer.highlightCount())).toBe(0);
  } finally { await api('/intel/model-mappings/ACT-105/ELE', { method: 'DELETE' }); }
  expect((await (await api('/intel/activities/ACT-105')).json()).model.status).not.toBe('mapped');
});

test('K, L, M, N: expanded viewer and Esc; rapid switching shows the last selection only; Ask the Twin; other tabs unchanged', async ({ page }) => {
  await seed(page);
  await page.goto(U('ACT-105')); await contextOf(page, 'ACT-105');
  const small = await layout(page);
  // K
  await page.locator('[data-iaexpand]').click(); await page.waitForTimeout(800);
  const big = await layout(page);
  expect(big.canvas[0] * big.canvas[1]).toBeGreaterThan(small.canvas[0] * small.canvas[1] * 1.8);
  await expect(page.locator('.ia-tabs')).toBeHidden(); await expect(page.locator('.ia-foot')).toBeHidden(); await expect(page.locator('.ia-sum')).toBeHidden();
  await expect(page.locator('.ia-xtitle')).toContainText('ACT-105');
  await expect(page.locator('.ia-mstate')).toContainText('Level 2 context');
  expect(big.controls).toBe(true); expect(big.inside).toBe(true);
  expect(await page.locator('.ia-viewer canvas').count(), 'the same canvas, no second WebGL context').toBe(1);
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  await expect(page.locator('.ia-tabs [data-iatab="model"]')).toHaveAttribute('aria-selected', 'true');
  const back = await state(page);
  expect(back).toMatchObject({ activity: 'ACT-105', expanded: false, mounts: 1, context: { floor: 'Level 2' } });
  expect((await layout(page)).inside).toBe(true);
  // L — rapid selections: only the last one is shown
  for (const id of ['ACT-115', 'ACT-118', 'ACT-106', 'ACT-115']) await page.locator(`[data-select="${id}"]`).click();
  await contextOf(page, 'ACT-115'); await page.waitForTimeout(1500);
  expect((await state(page)).context).toMatchObject({ id: 'ACT-115', floor: await storeyOf('ACT-115') });
  await expect(page.locator('.ia-sum h2')).toContainText((await (await api('/intel/activities/ACT-115')).json()).activity.name);
  // M — Ask the Twin narrows the page: the model is refitted, not clipped
  await page.locator('[data-ask="toggle"]').click(); await page.waitForTimeout(2500);
  const ask = await layout(page);
  expect(ask.inside).toBe(true); expect(ask.canvasBottom).toBeLessThanOrEqual(ask.footTop! + 0.5); expect(ask.bodyScroll).toBe(0);
  await page.locator('[data-ask="toggle"]').click(); await page.waitForTimeout(1500);
  // N — the other tabs keep their layout (full summary with the explanation again)
  await page.locator('.ia-tabs [data-iatab="overview"]').click();
  await expect(page.locator('.ia-sum .inv-explain')).toBeVisible();
  await expect(page.locator('.ia-main')).not.toHaveClass(/ia-compact/);
  await page.locator('.ia-tabs [data-iatab="prereqs"]').click(); await expect(page.locator('tr[data-iapr]').first()).toBeVisible();
  await page.locator('.ia-tabs [data-iatab="dependencies"]').click(); await expect(page.locator('.dx-svg')).toBeVisible({ timeout: 30_000 });
  await page.locator('.ia-tabs [data-iatab="evidence"]').click(); await expect(page.locator('.ia-ev')).toBeVisible();
  await page.locator('.ia-tabs [data-iatab="model"]').click(); await contextOf(page, 'ACT-115');
  await expect(page.locator('.ia-sum .inv-explain')).toBeHidden(); // compact on the Model tab; Details shows it
  await page.locator('[data-iasummore]').click(); await expect(page.locator('.ia-sum .inv-explain')).toBeVisible();
});
