/**
 * uc1-flow.spec.ts — UC1 Lane Closure Revenue Optimizer, the decide flow (P4-c) + Task C's
 * demo-mode entry (startup tile / stepper / ?uc1=1 auto-enter — see uc1-ux-storyboard.md §1/§5).
 *
 * Modelled on dataconnect-assets.spec.ts: spawns tools/dataconnect_shim.py itself in `beforeAll`
 * (playwright.config's webServer stays vite-only) and loads the app with `?dc=http://localhost:8787`
 * so cesium-poc/src/dataconnect.js talks to our spawned shim.
 *
 * Drives the hero work order via the "UC1 demo" button (config/uc1Demo.json's pinned
 * heroWorkOrderId) rather than a scene.pick() click, for determinism (per task instructions) —
 * DC3 in dataconnect-assets.spec.ts already exercises the real pick path for this DataConnect
 * layer family.
 *
 * Flow: `?uc1=1` auto-enters the 5-step demo (skips the startup tile) -> Step 1 Trigger (WO layer
 * auto-on) -> click hero WO (UC1 demo button) -> Step 2 Context panel shows ticket + accidents ->
 * "Evaluate closure windows" -> Step 3 Simulate (visible SUMO run for the winning window) -> Step 4
 * Compare (3 ranked rows, the money shot) -> "Why trust this?" -> backtest tab honesty line ->
 * Assumptions tab slider -> table re-ranks live -> exec KPI strip (4 tiles + seeded label) ->
 * "Schedule this window" -> Step 5 Decide: decision POSTs to the shim's write endpoint (asserted
 * via a direct shim read-back AND the #uc1-decisions-status badge) -> visible SUMO run (P5-e
 * Decision 6, reuses the existing __closeLane/work-zone machinery — asserted via window.__kpi.workzone).
 *
 * Run:
 *   cd cesium-poc && npx playwright test e2e/uc1-flow.spec.ts
 */
import { test, expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { shoot } from './helpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const REPO_ROOT  = path.join(__dirname, '..', '..', '..', '..'); // cesium-poc/projects/sumo-toll-plaza/e2e -> repo root

// Overridable via UC1_E2E_SHIM_PORT for a fully isolated throwaway run (a dev shim may already own
// the default 8787 outside this spec's control) — defaults to 8787, unchanged for normal CI runs.
const SHIM_PORT = Number(process.env.UC1_E2E_SHIM_PORT) || 8787;
const SHIM_URL  = `http://localhost:${SHIM_PORT}`;
// ?uc1=1 auto-enters the demo (Task C, storyboard §5) — skips the startup tile entirely.
const APP_URL   = `/?dc=${SHIM_URL}&uc1=1`;

// The hero work order pinned in config/uc1Demo.json — kept in sync manually (not imported: this
// spec runs under ts-node/Playwright, the JSON is a repo fixture whoever changes uc1Demo.json is
// expected to update this one string, same posture as ASSET_REGISTRY_PATH in dataconnect-assets).
const HERO_WORK_ORDER_ID = 'WO-900002';

// ---------------------------------------------------------------------------
// Shim lifecycle — one process shared by every test in this file.
// ---------------------------------------------------------------------------
let shim: ChildProcess | null = null;

async function waitForShimReady(timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${SHIM_URL}/api/data-mgmt/v1/class`);
      if (res.status === 401 || res.ok) return;
    } catch {
      // ECONNREFUSED while the process is still starting up — keep polling.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`dataconnect_shim.py did not become ready on ${SHIM_URL} within ${timeoutMs}ms`);
}

test.beforeAll(async () => {
  shim = spawn('python3', ['tools/dataconnect_shim.py', '--port', String(SHIM_PORT)], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  shim.stdout?.on('data', (d) => process.stdout.write(`[dataconnect_shim] ${d}`));
  shim.stderr?.on('data', (d) => process.stdout.write(`[dataconnect_shim] ${d}`));
  await waitForShimReady();
});

test.afterAll(async () => {
  if (shim && !shim.killed) {
    shim.kill('SIGTERM');
  }
  shim = null;
});

// ---------------------------------------------------------------------------
// Shim helpers (plain Node fetch — no CORS concern outside the browser context).
// ---------------------------------------------------------------------------

async function shimToken(): Promise<string> {
  const res = await fetch(`${SHIM_URL}/api/authenticate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'demo', password: 'demo' }),
  });
  const body = await res.json();
  return body.token;
}

/** Total row count of the shim's "decisions" class (committed seed + gitignored runtime log). */
async function decisionsTotal(token: string): Promise<number> {
  const res = await fetch(`${SHIM_URL}/api/data-mgmt/v1/curated-data/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ className: 'decisions', page: 1, pageSize: 1 }),
  });
  const body = await res.json();
  return body.total;
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------

async function gotoWithDc(page: Page, url = APP_URL): Promise<void> {
  page.on('console', (msg) => console.log(`[browser:${msg.type()}] ${msg.text()}`));
  page.on('pageerror', (err) => console.log(`[browser:pageerror] ${err.stack || err.message}`));
  await page.goto(url);
  await page.waitForFunction(() => !!(window as any).__viewer, { timeout: 30_000 });
  await page.waitForFunction(
    () => {
      const viewer = (window as any).__viewer;
      return !!viewer && viewer.entities.values.some((e: any) => e.model != null);
    },
    { timeout: 45_000, polling: 500 },
  );
}

/** Clicks "UC1 demo" and waits for the hero work order's context panel to be populated
 * (window.__uc1Context, main.js's openUc1WorkOrderContext debug hook). Generous timeout — this
 * triggers the shared DataConnect fetch (7 paginated classes) if it hasn't already run. */
async function clickUc1Demo(page: Page, timeout = 60_000): Promise<void> {
  await page.click('#btn-uc1-demo');
  await page.waitForFunction(
    (heroId) => {
      const ctx = (window as any).__uc1Context;
      return !!ctx && ctx.workOrderId === heroId;
    },
    HERO_WORK_ORDER_ID,
    { timeout, polling: 500 },
  );
}

// ---------------------------------------------------------------------------
// UC1-STARTUP: the entry tile is suppressed under navigator.webdriver on a plain nav (no ?uc1)
// (Task C — every OTHER e2e spec in this repo navigates with no ?uc1 param and must see today's
// sandbox with no overlay in the way).
// ---------------------------------------------------------------------------
test('UC1-STARTUP: startup tile stays suppressed on a default nav (no ?uc1 param) under navigator.webdriver', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!(window as any).__viewer, { timeout: 30_000 });
  await expect(page.locator('#uc1-startup-tile')).toBeHidden();
  // Sandbox chrome untouched — no uc1-mode body class, stepper not shown.
  await expect(page.locator('body')).not.toHaveClass(/uc1-mode/);
  await expect(page.locator('#uc1-stepper')).toBeHidden();
});

// ---------------------------------------------------------------------------
// UC1-FLOW: full decide flow, end to end, driven via ?uc1=1's demo-mode auto-entry
// ---------------------------------------------------------------------------
test('UC1-FLOW: ?uc1=1 auto-enters demo -> hero WO context -> evaluate -> 3 ranked windows -> schedule -> decision logged -> stepper reaches Step 5', async ({ page }) => {
  test.setTimeout(120_000); // DataConnect load (7 paginated classes) + evaluate + schedule, on top of swiftshader warmup

  await gotoWithDc(page);

  // ---- Step 1 (Trigger): ?uc1=1 auto-entered the demo — stepper live, generic HUD suppressed,
  // the WO layer auto-toggled on (design spec §4 bullet 1, now driven by demo-mode entry rather
  // than a manual click). ----
  await page.waitForFunction(() => (window as any).__uc1Step === 1, { timeout: 15_000 });
  await expect(page.locator('#uc1-stepper')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/uc1-mode/);

  // Regression: demo mode must force the site to i595 (I-595 Ft Lauderdale, where the UC1
  // work-order/segment data lives) even though SITES[0] ("dnt") is the app's default — assert via
  // the hidden #site-select's value (kept in sync with siteId even though it's CSS-hidden in UC1 mode).
  await expect(page.locator('#site-select')).toHaveValue('i595');

  // The legacy work-zone/MUTCD HUD stays in the DOM (closure.spec.ts still drives it directly in
  // default mode) but is CSS-hidden while UC1 demo mode is active (storyboard §7).
  const wzHud = page.locator('#workzone-hud');
  await expect(wzHud).toBeAttached();
  await expect(wzHud).toBeHidden();

  await page.waitForFunction(() => (window as any).__uc1DemoReady === true, { timeout: 60_000 });
  const woBtn = page.locator('#btn-uc1-wo');
  await expect(woBtn).toHaveClass(/on/);

  // ---- drive the hero WO via the UC1 demo button (deterministic — no scene.pick() needed) ----
  await clickUc1Demo(page);

  // Step 1 -> Step 2 (Context).
  await page.waitForFunction(() => (window as any).__uc1Step === 2, { timeout: 10_000 });

  const panel = page.locator('#uc1-context-panel');
  await expect(panel).toBeVisible();

  // Context panel shows the linked ticket + a non-zero accident count (uc1Demo.json's rationale:
  // WO-900002 has a linked ticket, a failed inspection, and >=2 accidents within 500m — Phase 14
  // hero, chosen via uc1_hero_scan.py's --prefer-asset-type-substring/--prefer-segment flags for
  // an "Attenuetors" asset on the Central Segment).
  const ctx = await page.evaluate(() => (window as any).__uc1Context);
  expect(ctx).toBeTruthy();
  expect(ctx.counts.hasTicket).toBe(true);
  expect(ctx.counts.accidents).toBeGreaterThan(0);
  await expect(panel.locator('.uc1-ctx-section', { hasText: 'Linked ticket' })).not.toContainText('No linked ticket');
  await expect(panel.locator('.uc1-ctx-section', { hasText: 'Accident history' })).toContainText(String(ctx.counts.accidents));

  // ---- Task F1 bullet 1: rows carry real content (asset id/type, finding snippet, risk badge,
  // date, distance), not just a badge + date (uc1-panel-diagnosis.md #1). ----
  const firstInspectionRow = panel.locator('.uc1-ctx-section', { hasText: 'Failed inspections' }).locator('.uc1-ctx-row').first();
  await expect(firstInspectionRow.locator('.uc1-ctx-badge')).toBeVisible();
  await expect(firstInspectionRow.locator('.uc1-ctx-row-id')).not.toHaveText('');

  // ---- Task F1 bullet 2: rows are clickable -> expand an inline detail block with the full
  // record, and drive onRowFocus (main.js's focusUc1ContextRow -> flyTo + pulse, asserted via the
  // window.__uc1LastRowFocus debug hook). ----
  const firstDetail = firstInspectionRow.locator('xpath=following-sibling::div[1]');
  await expect(firstDetail).toBeHidden();
  await firstInspectionRow.click();
  await expect(firstDetail).toBeVisible();
  await expect(firstDetail).toContainText('Risk rating');
  await expect(firstInspectionRow).toHaveClass(/expanded/);
  await page.waitForFunction(() => (window as any).__uc1LastRowFocus != null, { timeout: 5_000 });

  // Clicking again collapses the detail back.
  await firstInspectionRow.click();
  await expect(firstDetail).toBeHidden();
  await expect(firstInspectionRow).not.toHaveClass(/expanded/);

  // ---- Task F1 bullet 3: the "Evaluate closure windows" CTA is pinned/always-visible — no
  // scrolling required to reach it the instant the context panel opens (uc1-panel-diagnosis.md #2:
  // it used to sit 8266px down behind 438 unlabeled rows). ----
  const evalBtn = page.locator('#uc1-evaluate-btn');
  await expect(evalBtn).toBeVisible();
  await expect(evalBtn).toBeInViewport();
  const [panelBox, btnBox] = await Promise.all([panel.boundingBox(), evalBtn.boundingBox()]);
  expect(panelBox && btnBox, 'both the panel and the CTA must have a resolvable bounding box').toBeTruthy();
  expect(btnBox!.y + btnBox!.height, 'CTA must not extend past the panel\'s own bottom edge').toBeLessThanOrEqual(panelBox!.y + panelBox!.height + 1);
  expect(btnBox!.y + btnBox!.height, 'CTA must be visible within the 900px viewport with no scrolling').toBeLessThanOrEqual(900);

  await shoot(page, 'uc1-flow-1-context-panel');

  // ---- Evaluate closure windows -> Step 2 -> 3 (Simulate, visible SUMO run for the winning
  // window) -> Step 3 -> 4 (Compare, the ranked table) -> 3 ranked rows ----
  await evalBtn.click();

  await page.waitForFunction(() => {
    const w = (window as any).__uc1Windows;
    return !!w && w.count === 3;
  }, { timeout: 10_000 });

  await page.waitForFunction(() => (window as any).__uc1Step === 4, { timeout: 10_000 });

  const windowPanel = page.locator('#uc1-window-panel');
  await expect(windowPanel).toBeVisible();
  await expect(windowPanel.locator('.uc1-win-row')).toHaveCount(3);

  await shoot(page, 'uc1-flow-2-window-panel');

  // ---- Phase 13 (deck-parity item 6, "glass box"): the winning row's Revenue-loss cell "ⓘ"
  // affordance toggles an inline popover of windowIngredientLines("revenue", result) — a toll-rate
  // line and a work-zone-capacity line, both traceable to the config actually used for this
  // evaluation (not a re-read of the static default). ----
  const winnerRow = windowPanel.locator('.uc1-win-row-winner');
  const revenueInfoBtn = winnerRow.locator('.uc1-win-cell[data-field="revenue"] .uc1-win-info-btn');
  await expect(revenueInfoBtn).toBeVisible();
  const revenuePopover = winnerRow.locator('.uc1-win-cell[data-field="revenue"] .uc1-win-ingredient-popover');
  await expect(revenuePopover).toBeHidden();
  await revenueInfoBtn.click();
  await expect(revenuePopover).toBeVisible();
  await expect(revenuePopover).toContainText('Toll rate');
  await expect(revenuePopover).toContainText('capacity');
  // Clicking again collapses it back (same click-to-expand idiom as the context panel's rows).
  await revenueInfoBtn.click();
  await expect(revenuePopover).toBeHidden();

  await shoot(page, 'uc1-flow-2g-glassbox-popover');

  // ---- Phase 4 (deck-parity item 1): debug-hook extension — window.__uc1Windows now also
  // exposes a small sample of the winning window's result.timeseries (Phase 2 data). ----
  const uc1WindowsDebug = await page.evaluate(() => (window as any).__uc1Windows);
  expect(uc1WindowsDebug.count).toBe(3);
  expect(Array.isArray(uc1WindowsDebug.sampleTimeseries)).toBe(true);
  expect(uc1WindowsDebug.sampleTimeseries.length).toBeGreaterThan(0);
  expect(typeof uc1WindowsDebug.sampleTimeseries[0].queueVeh).toBe('number');
  expect(typeof uc1WindowsDebug.sampleTimeseries[0].cumulativeRevenueUsd).toBe('number');

  // ---- Phase 4: per-window SUMO playback — any ranked row can be Played, not just the winner
  // (the winner's own auto-triggered run at evaluate-time, asserted above via __uc1Step === 4,
  // stays untouched). Click a NON-winning row's "▶ Play" button and confirm the playback strip
  // renders and its counters land in a well-formed end state. ----
  const nonWinnerRow = windowPanel.locator('.uc1-win-row:not(.uc1-win-row-winner)').first();
  await expect(nonWinnerRow).toBeVisible();
  await nonWinnerRow.locator('.uc1-win-play-btn').click();

  const playbackStrip = windowPanel.locator('.uc1-win-playback');
  await expect(playbackStrip).toBeVisible();
  await expect(playbackStrip).not.toHaveClass(/hidden/);

  // Playback runs over the surrogate duration (config default 8000ms) — wait for the progress
  // bar to reach the end, then assert the counters landed on a well-formed end state
  // (deterministic end-state contract per the plan, rather than racing a mid-animation snapshot).
  await page.waitForFunction(
    () => {
      const el = document.querySelector('#uc1-window-panel .uc1-win-playback [data-role="bar"]') as HTMLElement | null;
      return !!el && el.style.width === '100%';
    },
    { timeout: 15_000 },
  );
  const revenueAfter = await playbackStrip.locator('[data-role="revenue"]').textContent();
  expect(revenueAfter).toMatch(/^\$[\d,]+$/);
  const queueAfter = await playbackStrip.locator('[data-role="queue"]').textContent();
  expect(queueAfter).toMatch(/^\d+/);

  await shoot(page, 'uc1-flow-2e-playback');

  // ---- P5-e item 1: "Why trust this?" -> backtest tab renders the honesty line verbatim ----
  const trustBtn = page.locator('#uc1-trust-btn');
  await expect(trustBtn).toBeVisible();
  await trustBtn.click();

  const trustPanel = page.locator('#uc1-trust-panel');
  await expect(trustPanel).toBeVisible();
  await expect(trustPanel.locator('.uc1-trust-honesty')).toContainText(
    'traffic delay and exact revenue figures are calibrated in the pilot',
  );

  await shoot(page, 'uc1-flow-2b-trust-backtest');

  // ---- P5-e item 1: Assumptions tab slider -> window table re-ranks live (slide-11 stress test) ----
  const scoresBefore = await windowPanel.locator('.uc1-win-score').allTextContents();
  const orderBefore = await windowPanel.locator('.uc1-win-row').evaluateAll((rows) =>
    rows.map((r) => r.getAttribute('data-window-id')),
  );

  await trustPanel.locator('.uc1-trust-tab[data-tab="assumptions"]').click();
  const revenueSlider = trustPanel.locator('input.uc1-trust-slider[data-path="weights.revenue"]');
  await expect(revenueSlider).toBeVisible();
  await revenueSlider.evaluate((el) => {
    const input = el as HTMLInputElement;
    input.value = '0';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  await page.waitForFunction(
    (before) => {
      const scores = Array.from(document.querySelectorAll('#uc1-window-panel .uc1-win-score')).map((n) => n.textContent);
      return JSON.stringify(scores) !== JSON.stringify(before);
    },
    scoresBefore,
    { timeout: 10_000 },
  );

  const scoresAfter = await windowPanel.locator('.uc1-win-score').allTextContents();
  const orderAfter = await windowPanel.locator('.uc1-win-row').evaluateAll((rows) =>
    rows.map((r) => r.getAttribute('data-window-id')),
  );
  expect(scoresAfter, 'zeroing the revenue weight must change the recomputed scores').not.toEqual(scoresBefore);
  console.log(`[uc1-flow] rank order before=${orderBefore.join(',')} after=${orderAfter.join(',')}`);

  await shoot(page, 'uc1-flow-2c-assumptions-rerank');

  // ---- Deck-parity item 4 (Phase 9): "Track record" tab — the prediction ledger + honest
  // "pending" grading (no fabricated predicted-vs-actual), reusing the already-open trust panel
  // and already-spawned shim (uc1Decisions module state has ≥1 seeded decision at this point).
  // Wait for the decisions fetch (fired on UC1 activation, well before this point in the flow) to
  // have resolved into module state before reading the ledger — window.__uc1ExecKpis is the
  // existing debug hook that's set unconditionally once uc1Decisions is populated. ----
  await page.waitForFunction(() => !!(window as any).__uc1ExecKpis, { timeout: 20_000 });
  await trustPanel.locator('.uc1-trust-tab[data-tab="trackrecord"]').click();
  const ledgerTable = trustPanel.locator('.uc1-trust-ledger');
  await expect(ledgerTable).toBeVisible();
  const ledgerRows = ledgerTable.locator('.uc1-trust-row');
  await expect(ledgerRows.first()).toBeVisible();
  expect(await ledgerRows.count()).toBeGreaterThan(0);

  const actualCells = trustPanel.locator('.uc1-trust-pending-pill');
  await expect(actualCells.first()).toBeVisible();
  const actualTexts = await actualCells.allTextContents();
  expect(actualTexts.length).toBeGreaterThan(0);
  for (const t of actualTexts) expect(t.trim()).toBe('Pending');

  const complianceStat = trustPanel.locator('.uc1-trust-trend-stat .uc1-trust-stat-v');
  await expect(complianceStat).toBeVisible();
  const complianceText = (await complianceStat.textContent()) ?? '';
  expect(complianceText).toMatch(/\d/);
  expect(complianceText).not.toMatch(/NaN/);

  await shoot(page, 'uc1-flow-2f-track-record');

  // Back to the backtest tab — leave the trust panel in its original tab state for the rest of
  // the flow (matches how a real operator would return to the money-shot table).
  await trustPanel.locator('.uc1-trust-tab[data-tab="backtest"]').click();

  // ---- P5-e item 2: exec KPI strip — 4 tiles + the seeded-history honesty label ----
  await page.waitForFunction(() => !!(window as any).__uc1ExecKpis, { timeout: 20_000 });
  const execStrip = page.locator('#uc1-exec-kpi-strip');
  await expect(execStrip.locator('.uc1-exec-kpi')).toHaveCount(4);
  await expect(execStrip.locator('.uc1-exec-kpi-note')).toContainText(/seeded/i);

  await shoot(page, 'uc1-flow-2d-exec-kpi-strip');

  // ---- Schedule the top-ranked window -> decision POSTs to the shim's write endpoint ----
  const token = await shimToken();
  const totalBefore = await decisionsTotal(token);

  await windowPanel.locator('.uc1-win-schedule-btn').first().click();

  await page.waitForFunction(() => (window as any).__uc1Decisions != null, { timeout: 15_000 });
  const decisions = await page.evaluate(() => (window as any).__uc1Decisions);
  expect(decisions.lastRecord).toBeTruthy();
  expect(decisions.lastRecord.workOrderId).toBe(HERO_WORK_ORDER_ID);
  expect(decisions.lastRecord.historyCounts.accidents).toBeGreaterThan(0);
  expect(decisions.queued).toBe(0); // write succeeded — nothing left in the offline queue

  await expect(page.locator('#uc1-decisions-status')).toHaveClass(/online/, { timeout: 10_000 });

  const totalAfter = await decisionsTotal(token);
  expect(totalAfter).toBe(totalBefore + 1);

  // ---- Step 4 -> Step 5 (Decide): a successful schedule advances the stepper to its terminal
  // step and shows the corridor-scale heat-map zoom-out coda (storyboard §8 Mic-Drop 3). ----
  await page.waitForFunction(() => (window as any).__uc1Step === 5, { timeout: 10_000 });

  // ---- P5-e item 3: a successful schedule reuses the existing closure machinery for a visible
  // SUMO run (offline here -> the same work-zone overlay/RILCA KPIs closeLaneHook always produces). ----
  await page.waitForFunction(() => !!(window as any).__kpi?.workzone, { timeout: 15_000 });
  const workzoneAfterSchedule = await page.evaluate(() => (window as any).__kpi?.workzone);
  expect(workzoneAfterSchedule).toBeTruthy();

  // ---- exec KPI strip refreshed with the just-scheduled decision (Decision 5: live appends to seed) ----
  const execKpisAfterSchedule = await page.evaluate(() => (window as any).__uc1ExecKpis);
  expect(execKpisAfterSchedule.decisionCount).toBeGreaterThan(0);

  // ---- Phase 13 (deck-parity item 6, "glass box"): the exec-KPI strip's "Revenue protected"
  // tile "ⓘ" affordance toggles a popover listing the per-decision breakdown behind that tile's
  // total — must include the decision just scheduled above (its decisionId embeds the hero WO id,
  // main.js's buildUc1DecisionRecord()). #uc1-window-panel and #uc1-panel (the exec-kpi-strip's
  // host) share the same top:16/left:16 floating-panel slot by pre-existing layout design (the
  // window panel is meant to be closed to reveal the HUD underneath) — a real click on its own
  // close button is itself obstructed by the (also pre-existing, unrelated) fixed stepper bar at
  // this viewport size, so close it the same way its own close-button handler does rather than
  // fighting that separate layering issue, which is out of this phase's scope.
  await page.evaluate(() => document.getElementById('uc1-window-panel')?.classList.add('hidden'));
  await expect(windowPanel).toBeHidden();
  const revenueProtectedInfoBtn = execStrip.locator('.uc1-exec-kpi-info-btn[data-tile-key="revenueProtected"]');
  await expect(revenueProtectedInfoBtn).toBeVisible();
  const revenueProtectedPopover = execStrip.locator('.uc1-exec-kpi-popover').first();
  await expect(revenueProtectedPopover).toBeHidden();
  await revenueProtectedInfoBtn.click();
  await expect(revenueProtectedPopover).toBeVisible();
  await expect(revenueProtectedPopover).toContainText(HERO_WORK_ORDER_ID);

  await shoot(page, 'uc1-flow-3-decision-logged');
});

// ---------------------------------------------------------------------------
// UC1-PICKER: deck-parity item 2 (Phase 7) — "Pick your own windows" renders the same ranked
// table shape the heuristic "Evaluate closure windows" path produces. Uses "Use suggested windows
// instead" (rather than simulated click-to-place drags) for determinism under Playwright, per the
// plan's own note. Must run before UC1-OFFLINE (below), which kills the shared shim.
// ---------------------------------------------------------------------------
test('UC1-PICKER: "Pick your own windows" -> prefill ghost windows -> evaluate -> same ranked-table shape', async ({ page }) => {
  test.setTimeout(90_000);

  await gotoWithDc(page);
  await page.waitForFunction(() => (window as any).__uc1DemoReady === true, { timeout: 60_000 });
  await clickUc1Demo(page);

  await page.waitForFunction(() => (window as any).__uc1Step === 2, { timeout: 10_000 });

  // ---- open the picker: 3 dimmed ghost marks are prefilled from candidateWindows(), 0 planner
  // windows placed yet. ----
  const pickBtn = page.locator('#uc1-pick-windows-btn');
  await expect(pickBtn).toBeVisible();
  await pickBtn.click();

  const picker = page.locator('#uc1-window-picker');
  await expect(picker).toBeVisible();
  await expect(picker.locator('rect[data-kind="ghost"]')).toHaveCount(3);
  await expect(picker.locator('rect[data-kind="planner"]')).toHaveCount(0);
  await expect(picker.locator('.uc1-picker-status')).toContainText('0/3 placed');
  await expect(picker.locator('.uc1-picker-evaluate-btn')).toBeDisabled();

  await shoot(page, 'uc1-flow-picker-1-ghosts');

  // ---- "Use suggested windows instead" -> 3/3 planner windows placed, Evaluate enabled ----
  await picker.locator('.uc1-picker-prefill-btn').click();
  await expect(picker.locator('rect[data-kind="planner"]')).toHaveCount(3);
  await expect(picker.locator('.uc1-picker-status')).toContainText('3/3 placed');
  await expect(picker.locator('.uc1-picker-evaluate-btn')).toBeEnabled();

  // ---- Evaluate these windows -> routes through the same evaluateUc1Windows() path -> the
  // picker hides -> the ranked window table renders the same 3-row shape as the heuristic path. ----
  await picker.locator('.uc1-picker-evaluate-btn').click();
  await expect(picker).toBeHidden();

  await page.waitForFunction(() => {
    const w = (window as any).__uc1Windows;
    return !!w && w.count === 3;
  }, { timeout: 10_000 });

  const windowPanel = page.locator('#uc1-window-panel');
  await expect(windowPanel).toBeVisible();
  await expect(windowPanel.locator('.uc1-win-row')).toHaveCount(3);

  // Same stepper-advance path as the heuristic evaluate flow (no duplicated stepper logic).
  await page.waitForFunction(() => (window as any).__uc1Step === 4, { timeout: 10_000 });

  await shoot(page, 'uc1-flow-picker-2-ranked-table');
});

// ---------------------------------------------------------------------------
// UC1-ASSETS: Task C — the left-docked "ASSET VIEW" browser (assetBrowser.js), wired in main.js off
// the same raw DataConnect asset_registry rows the map layers plot (window.__uc1AssetBrowser is the
// exposed debug hook, mirroring window.__dcAssets's own convention). Must run before UC1-OFFLINE
// (below), which kills the shared shim.
// ---------------------------------------------------------------------------
test('UC1-ASSETS: browser is visible, "By type" groups sum to the full registry, search narrows, item click does not error', async ({ page }) => {
  test.setTimeout(90_000);

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await gotoWithDc(page);
  await page.waitForFunction(() => (window as any).__uc1DemoReady === true, { timeout: 60_000 });

  const browser = page.locator('#uc1-asset-browser');
  await expect(browser).toBeVisible();

  // "By type" groups' counts sum to the full registry row count (window.__uc1AssetBrowser, set
  // by main.js's renderUc1AssetBrowser alongside every render — same debug-hook convention as
  // window.__dcAssets).
  await page.waitForFunction(() => {
    const ab = (window as any).__uc1AssetBrowser;
    return !!ab && ab.total > 5000;
  }, { timeout: 10_000 });
  const summary = await page.evaluate(() => (window as any).__uc1AssetBrowser);
  const byTypeSum = summary.byType.reduce((sum: number, g: { count: number }) => sum + g.count, 0);
  const byAreaSum = summary.byArea.reduce((sum: number, g: { count: number }) => sum + g.count, 0);
  expect(byTypeSum).toBe(summary.total);
  expect(byAreaSum).toBe(summary.total);

  await expect(browser.locator('.uc1-ab-tab-active')).toContainText('By type');
  const groupCountBefore = await browser.locator('.uc1-ab-group').count();
  expect(groupCountBefore).toBeGreaterThan(0);

  // Search narrows: a nonsense query drops every group to the "no assets match" empty state.
  await browser.locator('.uc1-ab-search').fill('zzz-no-such-asset-zzz');
  await expect(browser.locator('.uc1-ab-empty')).toBeVisible();
  await expect(browser.locator('.uc1-ab-group')).toHaveCount(0);

  // Clearing the search restores the full group list.
  await browser.locator('.uc1-ab-search').fill('');
  await expect(browser.locator('.uc1-ab-group')).toHaveCount(groupCountBefore);

  // Item click (expand the first group, click its first item) doesn't throw — flies the camera +
  // either opens the existing asset detail panel or posts a status-line toast (main.js's
  // focusUc1AssetBrowserItem), asserted via the window.__uc1LastAssetFocus debug hook.
  await browser.locator('.uc1-ab-group-head').first().click();
  const firstItem = browser.locator('.uc1-ab-item').first();
  await expect(firstItem).toBeVisible();
  await firstItem.click();
  await page.waitForFunction(() => (window as any).__uc1LastAssetFocus != null, { timeout: 5_000 });

  await shoot(page, 'uc1-flow-asset-browser');

  expect(errors, `page errors:\n${errors.join('\n')}`).toEqual([]);
});

// ---------------------------------------------------------------------------
// UC1-OFFLINE: schedule while the shim is down -> offline badge + in-memory queue
// (Runs LAST: it kills the one shim process this whole file shares.)
// ---------------------------------------------------------------------------
test('UC1-OFFLINE: scheduling while the shim is down queues the decision and flips the badge offline', async ({ page }) => {
  test.setTimeout(90_000);

  await gotoWithDc(page);
  await page.waitForFunction(() => (window as any).__uc1DemoReady === true, { timeout: 60_000 }); // ?uc1=1 auto-toggles the WO layer on
  await clickUc1Demo(page);

  await page.locator('#uc1-evaluate-btn').click();
  await page.waitForFunction(() => {
    const w = (window as any).__uc1Windows;
    return !!w && w.count === 3;
  }, { timeout: 10_000 });

  expect(shim, 'shim child process must still be running before we can kill it').toBeTruthy();
  shim!.kill('SIGTERM');
  shim = null;

  const windowPanel = page.locator('#uc1-window-panel');
  await windowPanel.locator('.uc1-win-schedule-btn').first().click();

  await page.waitForFunction(() => {
    const d = (window as any).__uc1Decisions;
    return !!d && d.queued > 0;
  }, { timeout: 30_000, polling: 500 });

  await expect(page.locator('#uc1-decisions-status')).toHaveClass(/offline/, { timeout: 10_000 });

  const decisions = await page.evaluate(() => (window as any).__uc1Decisions);
  expect(decisions.queued).toBe(1);
  expect(decisions.lastRecord.workOrderId).toBe(HERO_WORK_ORDER_ID);

  await shoot(page, 'uc1-flow-4-offline-badge');
});
