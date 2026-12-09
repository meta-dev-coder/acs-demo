/**
 * `node tools/pi-ux-delivery-screenshots.mjs [--video]` — Information Delivery UX: the twelve "after" views (Riverside
 * Commercial Building, scenario 2026-12-12, next 12 weeks) and the recording. "Before" views: docs/ux-delivery-screenshots/before/.
 * Read-only: the information request draft is opened, never sent.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
const DIR = 'projects/project-intelligence/docs/ux-delivery-screenshots', OUT = `${DIR}/after`, VID = `${DIR}/recording`;
mkdirSync(OUT, { recursive: true });
const U = (role, sub = '', extra = '') => `http://localhost:5199/?demo=project-intelligence&project=riverside&role=${role}&section=delivery${sub ? `&sub=${sub}` : ''}${extra}`;
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
async function page(video = false) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, ...(video ? { recordVideo: { dir: `${VID}/tmp`, size: { width: 1440, height: 900 } } } : {}) });
  await c.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pi.assessment.riverside', JSON.stringify({ mode: 'scenario', asOf: '2026-12-12', period: '12w', filters: {} })); sessionStorage.setItem('seeded', '1'); } });
  const p = await c.newPage(); p.on('pageerror', e => errs.push(`${e.message} @ ${(e.stack ?? '').split('\n').slice(1, 3).join(' | ')}`)); return p;
}
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
const w = (p, ms = 900) => p.waitForTimeout(ms);
let p = await page();
await p.goto(U('project-manager', 'critical')); await p.waitForSelector('[data-view]'); await w(p); await shot(p, '01-critical-default');
await p.locator('[data-kpi="blocking"]').click(); await w(p, 500); await shot(p, '02-critical-blocking-work'); await p.locator('[data-kpi-clear]').click();
await p.locator('tr[data-item="WI-deliverable-DEL-025"] [data-view]').click(); await p.waitForSelector('.im-tabs'); await w(p, 600); await shot(p, '03-del-025-overview');
await p.locator('[data-wstab="versions"]').click(); await w(p, 400); await shot(p, '04-del-025-review-and-versions');
await p.locator('[data-wstab="affacts"]').click(); await w(p, 400); await shot(p, '05-del-025-affected-activities');
await p.keyboard.press('Escape');
await p.goto(U('project-manager', 'status')); await p.waitForSelector('.del-reg'); await w(p); await shot(p, '06-delivery-status-default');
await p.locator('[data-life="pending"]').first().click(); await w(p, 500); await shot(p, '07-delivery-status-pending-approval');
await p.goto(U('project-manager', 'dependencies')); await p.waitForSelector('.dx-svg'); await w(p); await shot(p, '08-dependency-explorer-default');
await p.fill('[data-dx="q"]', 'mechanical equipment schedule'); await w(p, 300); await p.locator('[data-pick="DI-001"]').click(); await p.waitForSelector('.dx-svg'); await w(p); await shot(p, '09-di-001-dependencies');
await p.locator('.dx-svg [data-n="DI-002"]').dispatchEvent('click'); await w(p, 300); await p.locator('.dx-svg [data-e]').first().dispatchEvent('click'); await w(p, 400); await shot(p, '10-selected-relationship-evidence');
await p.goto(U('information-manager')); await p.waitForSelector('.del-reg, .ws-list'); await w(p); await shot(p, '11-information-manager');
// 12: cross-screen ACT-105 → DEL-025 → dependencies
await p.goto('http://localhost:5199/?demo=project-intelligence&project=riverside&role=project-manager&section=workspace'); await p.waitForSelector('[data-view]');
await p.locator('tr[data-item="WI-activity-ACT-105"] [data-view]').click(); await p.locator('.im-tabs [data-wstab="blockers"]').click(); await p.locator('.im-row', { hasText: 'DEL-025' }).click(); await p.locator('.im [data-rel]').first().click(); await p.waitForSelector('[data-mback]'); await w(p, 600);
await shot(p, '12a-act-105-to-del-025');
await p.locator('[data-mmore]').click(); await p.locator('.im-menu button', { hasText: 'View dependencies' }).click(); await p.waitForSelector('.dx-svg'); await w(p); await shot(p, '12b-del-025-dependencies-with-return');
await p.context().close();
for (const [W, H] of [[1920, 1080], [1366, 768]]) { const c = await b.newContext({ viewport: { width: W, height: H } }); const q = await c.newPage(); await q.goto(U('project-manager', 'critical').replace('?', '?')); await q.waitForSelector('[data-view]'); await q.waitForTimeout(800); await q.screenshot({ path: `${OUT}/res-${W}x${H}-critical.png` }); await c.close(); }
if (process.argv.includes('--video')) {
  mkdirSync(VID, { recursive: true });
  p = await page(true);
  await p.goto(U('project-manager', 'critical')); await p.waitForSelector('[data-view]'); await w(p, 1500);
  await p.locator('[data-hubtab="status"]').click(); await p.waitForSelector('.del-reg'); await w(p, 1500);
  await p.locator('[data-hubtab="dependencies"]').click(); await p.waitForSelector('.dx-svg'); await w(p, 1500);
  await p.locator('[data-hubtab="critical"]').click(); await p.waitForSelector('[data-view]'); await w(p);
  await p.locator('tr[data-item="WI-deliverable-DEL-025"] [data-view]').click(); await p.waitForSelector('.im-tabs'); await w(p, 1500);
  for (const t of ['versions', 'dependencies', 'affacts']) { await p.locator(`[data-wstab="${t}"]`).click(); await w(p, 1200); }
  await p.keyboard.press('Escape'); await w(p);
  await p.locator('[data-hubtab="status"]').click(); await p.waitForSelector('.del-reg'); await w(p);
  await p.locator('[data-life="pending"]').first().click(); await w(p, 1200); await p.selectOption('[data-fresp]', { index: 1 }); await w(p, 1200); await p.selectOption('[data-fresp]', ''); await p.locator('[data-life="pending"]').first().click(); await w(p);
  await p.locator('[data-hubtab="dependencies"]').click(); await p.waitForSelector('.dx-svg'); await w(p);
  await p.fill('[data-dx="q"]', 'mechanical equipment'); await w(p, 600); await p.locator('[data-pick="DI-001"]').click(); await w(p, 1500);
  await p.locator('[data-dir="down"]').click(); await w(p, 1000); await p.locator('[data-dir="both"]').click(); await w(p, 800);
  await p.locator('.dx-svg [data-n="ACT-105"]').dispatchEvent('click'); await w(p, 800);
  await p.locator('[data-dx="detail"] [data-inv]').click(); await p.waitForSelector('.im-tabs'); await w(p, 1500); await p.keyboard.press('Escape'); await w(p);
  await p.locator('.dx-svg [data-n="DI-001"]').dispatchEvent('click'); await w(p, 600);
  await p.locator('[data-dx="detail"] [data-dx-draft]').click(); await p.waitForSelector('.pi-drawer .rp-draft form'); await w(p, 2000); await p.keyboard.press('Escape'); await w(p);
  const c = p.context(); await p.close(); await c.close();
  const f = readdirSync(`${VID}/tmp`)[0]; renameSync(`${VID}/tmp/${f}`, `${VID}/information-delivery-tabs-investigation-dependencies.webm`); rmSync(`${VID}/tmp`, { recursive: true, force: true });
}
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
