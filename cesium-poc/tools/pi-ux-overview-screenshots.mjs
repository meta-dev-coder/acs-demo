/**
 * `node tools/pi-ux-overview-screenshots.mjs [--video]` — Project Overview UX: the eight "after" views (Riverside
 * Commercial Building, scenario 2026-12-12, next 12 weeks) and the recording of the same interactions as the original
 * recordings. The "before" views are in docs/ux-overview-screenshots/before/ (taken with the previous overview.js).
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
const DIR = 'projects/project-intelligence/docs/ux-overview-screenshots', OUT = `${DIR}/after`, VID = `${DIR}/recording`;
mkdirSync(OUT, { recursive: true });
const URL0 = 'http://localhost:5199/?demo=project-intelligence&project=riverside&role=project-manager&section=overview';
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
async function page(video = false) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, ...(video ? { recordVideo: { dir: `${VID}/tmp`, size: { width: 1440, height: 900 } } } : {}) });
  await c.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pi.assessment.riverside', JSON.stringify({ mode: 'scenario', asOf: '2026-12-12', period: '12w', filters: {} })); localStorage.removeItem('pi.ov.viewMode.riverside'); sessionStorage.setItem('seeded', '1'); } });
  const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); return p;
}
const ready = async p => { await p.waitForSelector('.ov-viewer .pi-vstatus[hidden]', { state: 'attached', timeout: 180000 }); await p.waitForTimeout(2500); };
const settle = p => p.waitForTimeout(3500);
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
async function run(p, record = false) {
  await p.goto(URL0); await ready(p);
  if (!record) await shot(p, '1-default');
  await p.selectOption('[data-f="discipline"]', 'Electrical'); await settle(p); if (!record) await shot(p, '2-electrical-linked');
  await p.selectOption('[data-f="level"]', 'Level 2'); await settle(p); await p.selectOption('[data-f="status"]', 'BLOCKED'); await settle(p); if (!record) await shot(p, '3-electrical-level2-blocked');
  await p.selectOption('[data-model]', 'HVAC'); await settle(p); if (!record) await shot(p, '4-free-hvac');
  console.log('  free note:', (await p.textContent('[data-ov="mnote"]')).trim().slice(0, 120), '| KPI blocked:', (await p.locator('.pi-kpi').nth(3).textContent()).replace(/\s+/g, ' ').trim());
  await p.locator('[data-ov="mnote"] [data-mode="linked"]').click(); await settle(p);
  await p.selectOption('[data-f="level"]', 'Roof'); await settle(p); if (!record) await shot(p, '5-empty-results');
  console.log('  empty:', (await p.textContent('[data-ov="priority"]')).replace(/\s+/g, ' ').trim().slice(0, 140));
  await p.locator('[data-resetall]').first().click(); await settle(p);
  await p.selectOption('[data-f="level"]', 'Level 2'); await settle(p);
  await p.click('.ov-viewer [data-vt="levels"]'); await p.waitForTimeout(600); if (!record) await shot(p, '6-section-and-floor-controls');
  await p.click('.ov-viewer [data-vt="levels"]');
  await p.locator('[data-resetall]').first().click(); await settle(p);
  await p.locator('[data-view="ACT-105"]').click(); await p.waitForSelector('.im-tabs [data-wstab]', { timeout: 60000 }); await p.waitForTimeout(800); if (!record) await shot(p, '7-act-105-investigation');
  await p.locator('.im-tabs [data-wstab="blockers"]').click(); await p.waitForTimeout(1200);
  await p.keyboard.press('Escape'); await p.waitForTimeout(800);
  await p.click('.ov-viewer [data-vt="full"]'); await p.waitForTimeout(2500); if (!record) await shot(p, '8-full-screen-model');
  await p.keyboard.press('Escape'); await p.waitForTimeout(800);
}
let p = await page(); await run(p); await p.context().close();
// other resolutions
for (const [w, h] of [[1920, 1080], [1366, 768]]) {
  const c = await b.newContext({ viewport: { width: w, height: h } }); const q = await c.newPage();
  await q.goto(URL0); await ready(q);
  const fit = await q.evaluate(() => ({ scroll: document.documentElement.scrollHeight - innerHeight, weekly: document.querySelector('.ov-weekly').getBoundingClientRect().bottom <= innerHeight, viewer: document.querySelector('.ov-viewer').getBoundingClientRect().height }));
  await q.screenshot({ path: `${OUT}/res-${w}x${h}.png` });
  console.log(`  ${w}×${h}: page scroll ${fit.scroll}px · weekly chart in view: ${fit.weekly} · viewer ${Math.round(fit.viewer)} px high`);
  await c.close();
}
if (process.argv.includes('--video')) {
  mkdirSync(VID, { recursive: true });
  p = await page(true); await run(p, true);
  const c = p.context(); await p.close(); await c.close();
  const f = readdirSync(`${VID}/tmp`)[0]; renameSync(`${VID}/tmp/${f}`, `${VID}/project-overview-linked-free-investigation.webm`); rmSync(`${VID}/tmp`, { recursive: true, force: true });
}
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
