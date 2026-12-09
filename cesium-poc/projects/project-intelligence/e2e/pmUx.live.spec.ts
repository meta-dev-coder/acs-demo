/**
 * Project Manager viewport & readiness UX — live browser checks (real server, data and viewer; skipped unless
 * PI_E2E_BASE is set). Scenarios A–P of the brief on Riverside Commercial Building, live assessment, next 12 weeks.
 * Layout is MEASURED (scroll, canvas and container boxes) and the model framing is checked on the rendered frame: the
 * model's pixel bounding box in a capture of the canvas must lie inside it with a margin and be roughly centred.
 * Expected values come from the APIs, never hard-coded counts. The mapping test confirms ACT-105's existing proposal
 * and removes it again (as the Phase 3 mapping test does); nothing else is changed.
 */
import { expect, test, type Page } from '@playwright/test';

const BASE = process.env.PI_E2E_BASE;
test.skip(!BASE, 'set PI_E2E_BASE to run the live Project Manager checks');
test.use({ baseURL: BASE, channel: 'chromium', launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] } });
test.setTimeout(400_000);
const H = { headers: { 'x-pi-project': 'riverside' } };
const Q = 'mode=live&period=12w';
const OV = '/?demo=project-intelligence&project=riverside&role=project-manager&section=overview';
const INV = (extra = '') => `/?demo=project-intelligence&project=riverside&role=project-manager&section=readiness&sub=investigation&activity=ACT-105${extra}`;
async function seed(page: Page) {
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pi.assessment.riverside', JSON.stringify({ mode: 'live', period: '12w', filters: {} })); localStorage.removeItem('pi.ov.mode.riverside'); sessionStorage.setItem('seeded', '1'); } });
}
const models = (page: Page) => page.waitForFunction(() => ((window as any).__piViewer?.models?.()?.size ?? 0) > 0, null, { timeout: 180_000 });
/** No page-level scrolling; the visible canvas lies inside its container and inside the window; CSS size = drawing size / DPR. */
async function layout(page: Page, container: string) {
  await page.waitForFunction(sel => [...document.querySelectorAll(`${sel} canvas`)].some(c => (c as HTMLElement).offsetParent), container, { timeout: 120_000 });
  await page.waitForTimeout(600); // the resize observer settles
  return page.evaluate(sel => {
    const sc = document.querySelector('.pi-content')!;
    const box = document.querySelector(sel)!.getBoundingClientRect();
    const cv = [...document.querySelectorAll(`${sel} canvas`)].find(c => (c as HTMLElement).offsetParent) as HTMLCanvasElement;
    const r = cv.getBoundingClientRect();
    return { scroll: sc.scrollHeight - sc.clientHeight, vh: innerHeight, vw: innerWidth, box: [box.top, box.bottom, box.left, box.right], canvas: [r.top, r.bottom, r.left, r.right], px: [cv.width, cv.height], css: [r.width, r.height], dpr: devicePixelRatio };
  }, container);
}
function inside(l: any) {
  expect(l.scroll).toBeLessThanOrEqual(1);
  expect(l.canvas[1]).toBeLessThanOrEqual(l.vh + 1);
  expect(l.canvas[0]).toBeGreaterThanOrEqual(l.box[0] - 1); expect(l.canvas[1]).toBeLessThanOrEqual(l.box[1] + 1);
  expect(Math.abs(l.px[0] - l.css[0] * l.dpr)).toBeLessThanOrEqual(2); expect(Math.abs(l.px[1] - l.css[1] * l.dpr)).toBeLessThanOrEqual(2);
}
/** The model's pixels in a capture of the canvas: inside it with a margin, and roughly centred. */
async function framed(page: Page) {
  await page.waitForTimeout(2500); // let a camera flight settle
  const f = await page.evaluate(async () => {
    const cap = await (window as any).__piViewer.capture({ maxWidth: 800, background: '#ffffff' });
    const img = new Image(); img.src = cap.dataUrl; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, x1 = -1, y0 = c.height, y1 = -1;
    for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    return { w: c.width, h: c.height, x0, x1, y0, y1 };
  });
  expect(f.x1, 'the model is drawn').toBeGreaterThan(0);
  const m = 2; // the building is not cut by the canvas edges
  expect(f.x0).toBeGreaterThan(m); expect(f.y0).toBeGreaterThan(m); expect(f.x1).toBeLessThan(f.w - m); expect(f.y1).toBeLessThan(f.h - m);
  const cy = (f.y0 + f.y1) / 2 / f.h, cx = (f.x0 + f.x1) / 2 / f.w; // centred, not near the bottom
  expect(Math.abs(cy - 0.5)).toBeLessThan(0.2); expect(Math.abs(cx - 0.5)).toBeLessThan(0.2);
  return f;
}

test('A, B, C, D, E: the Overview fits the window at three resolutions; the model is framed after model, floor, section, Ask the Twin and sidebar changes', async ({ browser }) => {
  for (const [width, height] of [[1440, 900], [1920, 1080], [1366, 768]]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage(); await seed(page);
    await page.goto(OV); await models(page);
    await expect(page.locator('.ov-kpis .pi-kpi')).toHaveCount(4);
    await expect(page.locator('.ov-attn')).toBeVisible(); await expect(page.locator('.ov-weekly')).toBeVisible();
    inside(await layout(page, '.ov-model'));
    // D: the saved section above Level 2 is on by default; the cut building is framed and centred
    expect((await page.evaluate(() => (window as any).__piViewer.section())).on).toBe(true);
    await framed(page);
    if (width === 1440) {
      // C: discipline and floor changes reframe the visible model
      await page.selectOption('[data-f="discipline"]', 'Electrical'); await framed(page);
      await page.selectOption('[data-f="discipline"]', ''); await page.selectOption('[data-f="level"]', 'Level 3'); await framed(page);
      await page.selectOption('[data-f="level"]', ''); await page.locator('[data-mt="clearcut"]').first().click(); // clear the saved section
      await framed(page);
      // E: Ask the Twin and the sidebar change the canvas; it follows its container and is framed again
      const before = (await layout(page, '.ov-model')).css[0];
      await page.locator('[data-ask="toggle"]').click(); await page.waitForTimeout(1500);
      const open = await layout(page, '.ov-model'); expect(open.css[0]).toBeLessThan(before); inside(open); await framed(page);
      await page.locator('[data-ask="toggle"]').click(); await page.waitForTimeout(1500);
      await page.locator('[data-act="collapse"]').click(); await page.waitForTimeout(1200); inside(await layout(page, '.ov-model')); await framed(page);
      await page.locator('[data-act="collapse"]').click(); await page.waitForTimeout(800);
    }
    await ctx.close();
  }
});

test('F, G, H, I, P: ACT-105 — summary from the engine, independent list scrolling, tabs keep the activity, every prerequisite reachable without page scrolling', async ({ page, request }) => {
  await seed(page); await page.setViewportSize({ width: 1440, height: 900 });
  const d = await (await request.get(`/api/project-intelligence/intel/activities/ACT-105?${Q}`, H)).json();
  const ov = await (await request.get(`/api/project-intelligence/intel/overview?${Q}`, H)).json();
  const a = d.activity, out = a.prerequisites.filter((p: any) => p.classification !== 'passed');
  await page.goto(INV());
  await expect(page.locator('.ia-sum')).toContainText(a.name);
  await expect(page.locator('.ia-facts')).toContainText(a.responsibleOwner);
  await expect(page.locator('.ia-facts')).toContainText(`${a.directBlockerCount} · ${a.riskCount}`);
  await expect(page.locator('.ia-facts')).toContainText(d.successors[0].id);
  // the category counts are the engine's prerequisites by type (no upstream input counted)
  const sum = (await page.locator('.ia-cat b').allTextContents()).reduce((n, x) => n + Number(x), 0);
  expect(sum).toBe(out.length);
  // P: the navigator lists the engine's activities; readiness unchanged
  await expect(page.locator('[data-iaf="all"] span')).toHaveText(String(ov.summary.activities));
  await expect(page.locator('[data-iaf="BLOCKED"] span')).toHaveText(String(ov.summary.BLOCKED));
  // G: the list scrolls on its own; the page does not
  const g = await page.evaluate(() => { const l = document.querySelector('.ia-items')!; const sc = document.querySelector('.pi-content')!; l.scrollTop = 400; return { list: l.scrollTop, page: sc.scrollTop, pageScroll: sc.scrollHeight - sc.clientHeight }; });
  expect(g.list).toBeGreaterThan(0); expect(g.page).toBe(0); expect(g.pageScroll).toBeLessThanOrEqual(1);
  // H: every tab keeps ACT-105 (summary and URL)
  for (const t of ['prereqs', 'dependencies', 'model', 'evidence', 'overview']) {
    await page.locator(`.ia-tabs [data-iatab="${t}"]`).click();
    await expect(page.locator('.ia-sum')).toContainText('ACT-105'); await expect(page).toHaveURL(/activity=ACT-105/);
  }
  // I: all outstanding prerequisites are rows of one scrollable tab body, the page itself never scrolls
  await page.locator('.ia-tabs [data-iatab="prereqs"]').click();
  await expect(page.locator('tr[data-iapr]')).toHaveCount(out.length);
  for (let i = 0; i < out.length; i++) await page.locator('tr[data-iapr]').nth(i).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => { const sc = document.querySelector('.pi-content')!; return sc.scrollHeight - sc.clientHeight; })).toBeLessThanOrEqual(1);
  // expand one: its details in place; the shared modal on View
  await page.locator('tr[data-iapr]', { hasText: 'DEL-025' }).click();
  await expect(page.locator('.ia-pr-detail')).toContainText('Recommended action');
  await page.locator('tr[data-iapr]', { hasText: 'DEL-025' }).locator('[data-iaview]').click();
  await expect(page.locator('.im')).toHaveCount(1); await expect(page.locator('.im-title')).toContainText('DEL-025');
  await page.keyboard.press('Escape');
  // a blocked activity's primary action is a recovery draft; a passed one has none
  await expect(page.locator('.ia-foot .pi-btn-primary')).toHaveText(/Draft recovery request/);
  const passed = ov.activities.find((x: any) => x.status === 'PASSES');
  await page.locator('[data-iaf="PASSES"]').click(); await page.locator(`[data-select="${passed.activityId}"]`).click();
  await expect(page.locator('.ia-sum')).toContainText(passed.activityId);
  await expect(page.locator('.ia-foot .pi-btn-primary')).toHaveCount(0);
});

test('J, K, L, M: the dependency graph fits; no model without mapping; Level 2 as approximate context; a confirmed mapping highlights exactly its elements', async ({ page, request }) => {
  await seed(page); await page.setViewportSize({ width: 1440, height: 900 });
  const g = await (await request.get('/api/project-intelligence/intel/knowledge/dependencies?node=ACT-105', H)).json();
  await page.goto(INV('&iatab=dependencies'));
  await page.waitForSelector('.dx-svg [data-n]');
  for (const n of [...g.upstream.nodes, ...g.downstream.nodes]) await expect(page.locator(`.dx-svg [data-n="${n.id}"]`)).toHaveCount(1);
  // J: the fitted graph lies inside its stage (no horizontal scrolling as navigation)
  const fit = await page.evaluate(() => { const s = document.querySelector('.dx-svg')!.getBoundingClientRect(), w = (document.querySelector('[data-dx="world"]') as SVGGElement).getBoundingClientRect(); return [w.left >= s.left - 1, w.right <= s.right + 1, w.top >= s.top - 1, w.bottom <= s.bottom + 1]; });
  expect(fit).toEqual([true, true, true, true]);
  // K, L (model viewer brief): no confirmed mapping → the Level 2 context at once (no intermediate card or click), stated as
  // floor context with the element mapping pending, nothing highlighted, the visible floor framed
  await page.locator('.ia-tabs [data-iatab="model"]').click(); await models(page);
  await page.waitForFunction(() => (window as any).__piIaModel?.state().context?.kind === 'floor', null, { timeout: 180_000 });
  await expect(page.locator('.ia-nomap, [data-iafloor]')).toHaveCount(0);
  await expect(page.locator('.ia-mstate')).toContainText('Level 2 context · Exact element mapping pending');
  expect(await page.evaluate(() => (window as any).__piViewer.highlightCount())).toBe(0);
  expect((await page.evaluate(() => (window as any).__piViewer.storeyLevels())).length).toBeGreaterThan(0);
  inside(await layout(page, '.ia-model')); await framed(page);
  // M: confirm the existing proposal, check exact highlighting, and remove it again
  // changes are sent as JSON (the server refuses a DELETE without it: the cleanup must not fail silently)
  const api = (path: string, init: any = {}) => request.fetch(`/api/project-intelligence${path}`, { ...init, ...(init.method && init.method !== 'GET' ? { data: init.data ?? {} } : {}), headers: { 'x-pi-project': 'riverside', 'content-type': 'application/json', ...(init.headers ?? {}) } });
  const mm = await (await api(`/intel/activities/ACT-105?${Q}`)).json();
  const prop = (mm.model.proposals ?? []).find((p: any) => p.code === 'ELE');
  test.skip(!prop, 'no ELE proposal for ACT-105 in this data');
  try {
    // the same request the Data & Mapping screen sends when an administrator confirms the proposal
    const put = await api('/intel/model-mappings/ACT-105', { method: 'PUT', data: { code: prop.code, storeyGlobalId: prop.storeyGlobalId, ifcClasses: prop.ifcClasses, basis: prop.basis } });
    test.skip(!put.ok(), `the mapping could not be confirmed here (${put.status()})`);
    const ids: string[] = (await (await api('/intel/model-mappings/ACT-105/elements')).json()).models.ELE.globalIds;
    await page.goto(INV('&iatab=model'));
    await expect(page.locator('.ia-mstate')).toContainText('confirmed element mapping', { timeout: 180_000 });
    await page.waitForFunction(() => (window as any).__piViewer.highlightCount() > 0, null, { timeout: 180_000 });
    const c = await page.evaluate(([first, last]) => { const v = (window as any).__piViewer; return { count: v.highlightCount(), first: v.isHighlighted('ELE', first), last: v.isHighlighted('ELE', last), other: v.isHighlighted('HVAC', first) }; }, [ids[0], ids[ids.length - 1]]);
    expect(c).toEqual({ count: ids.length, first: true, last: true, other: false });
  } finally {
    const del = await api('/intel/model-mappings/ACT-105/ELE', { method: 'DELETE' });
    expect(del.ok(), 'the temporary mapping is removed again').toBe(true);
    expect((await (await api(`/intel/activities/ACT-105?${Q}`)).json()).model.status).toBe('mapping_required');
  }
});

test('N, O: Overview → ACT-105 → prerequisites → DEL-025 → dependencies and back with the context kept; a project switch shows no stale content', async ({ page }) => {
  await seed(page); await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(OV);
  await page.locator('.ov-rows li', { hasText: 'ACT-105' }).locator('.ov-row').click();
  await expect(page.locator('.im-title')).toContainText('ACT-105');
  await page.locator('[data-mexpand]').click(); // full investigation
  await expect(page).toHaveURL(/section=readiness/); await expect(page).toHaveURL(/activity=ACT-105/);
  await page.locator('.ia-tabs [data-iatab="prereqs"]').click();
  await page.locator('tr[data-iapr]', { hasText: 'DEL-025' }).locator('[data-iaview]').click();
  await expect(page.locator('.im-title')).toContainText('DEL-025');
  await page.locator('[data-mmore]').click(); await page.locator('.im-menu button', { hasText: 'View dependencies' }).click();
  await expect(page.locator('.dx-head, .dx-svg').first()).toBeVisible();
  await expect(page.locator('.im-return')).toBeVisible();
  await page.locator('.im-return [data-ret]').click();
  await expect(page).toHaveURL(/section=readiness/); await expect(page).toHaveURL(/activity=ACT-105/); await expect(page).toHaveURL(/iatab=prereqs/);
  await expect(page.locator('.ia-sum')).toContainText('ACT-105');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pi.assessment.riverside') ?? '{}').period)).toBe('12w');
  // O: switching project while the investigation is open never shows Riverside's records in the other project
  await page.goto('/?demo=project-intelligence&project=northgate-test&role=project-manager&section=readiness&sub=investigation');
  await expect(page.locator('.ia-sum')).not.toContainText('ACT-105', { timeout: 20_000 });
  await expect(page.locator('.ia-items')).not.toContainText('ACT-105');
});
