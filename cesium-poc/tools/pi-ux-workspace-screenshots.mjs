/**
 * `node tools/pi-ux-workspace-screenshots.mjs [--video]` — My Workspace UX simplification: "after" screenshots for the
 * seven roles (default workspace, investigation modal, a detailed tab or the full investigation) on Riverside Commercial
 * Building, the 1366×768 and 1920×1080 checks, and the Project Manager screen recording. The "before" screenshots were
 * taken with the previous workspace.js (docs/ux-workspace-screenshots/before/). Read-only: drafts are not created.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';

const DIR = 'projects/project-intelligence/docs/ux-workspace-screenshots';
const OUT = `${DIR}/after`, VID = `${DIR}/recording`;
mkdirSync(OUT, { recursive: true });
const B = 'http://localhost:5199/?demo=project-intelligence&project=riverside&section=workspace';
const ROLES = [['project-manager', 'blockers'], ['bim-manager', 'details'], ['information-manager', 'responsibilities'], ['bim-coordinator', 'model'], ['document-controller', 'details'], ['design-engineer', 'details'], ['bim-modeller', 'model']];
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
async function page(w = 1440, h = 900, video = false) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, ...(video ? { recordVideo: { dir: `${VID}/tmp`, size: { width: w, height: h } } } : {}) });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); return p;
}
const ready = p => p.waitForSelector('[data-ws="list"] [data-item], [data-ws="list"] .pi-state', { timeout: 60000 }).then(() => p.waitForTimeout(1200));
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });

let p = await page();
for (const [n, [role, tab]] of ROLES.entries()) {
  await p.goto(`${B}&role=${role}`); await ready(p);
  await shot(p, `${n + 1}-${role}-1-default`);
  if (!(await p.locator('[data-view]').count())) { console.log(`  ${role}: no items`); continue; }
  await p.locator('[data-view]').first().click(); await p.waitForSelector('.im-tabs [data-wstab]'); await p.waitForTimeout(500);
  await shot(p, `${n + 1}-${role}-2-investigation`);
  const want = (await p.locator(`.im-tabs [data-wstab="${tab}"]`).count()) ? tab : (await p.locator('.im-tabs [data-wstab]').nth(1).getAttribute('data-wstab'));
  await p.locator(`.im-tabs [data-wstab="${want}"]`).click(); await p.waitForTimeout(want === 'model' ? 9000 : 600);
  if (want === 'blockers') { await p.locator('.im-row').first().click(); await p.waitForTimeout(300); }
  await shot(p, `${n + 1}-${role}-3-${want}`);
  console.log(`  ${role}: ${await p.locator('.im-title b').textContent()} · tabs ${(await p.locator('.im-tabs [data-wstab]').allTextContents()).join(' | ')}`);
  await p.keyboard.press('Escape');
}
await p.context().close();

// model-centric roles on Riverside · VTT (the project with confirmed element references): Model tab, full investigation, return
const V = 'http://localhost:5199/?demo=project-intelligence&project=riverside-vtt&section=workspace';
for (const [n, role] of [[4, 'bim-coordinator'], [7, 'bim-modeller']]) {
  p = await page(); await p.goto(`${V}&role=${role}`); await ready(p);
  const rows = await p.locator('[data-view]').count(); let found = false;
  for (let k = 0; k < Math.min(rows, 8) && !found; k += 1) {
    await p.locator('[data-view]').nth(k).click(); await p.waitForSelector('.im-tabs [data-wstab]');
    if (await p.locator('.im-tabs [data-wstab="model"]').count()) found = true; else await p.keyboard.press('Escape');
  }
  if (!found) { console.log(`  ${role} (VTT): no record with confirmed model elements`); await p.context().close(); continue; }
  await shot(p, `${n}-${role}-4-vtt-investigation`);
  await p.locator('.im-tabs [data-wstab="model"]').click();
  await p.waitForFunction(() => document.querySelector('.im .pi-vbanner')?.textContent?.includes('·') && !/Loading models/.test(document.querySelector('.im .ws-model')?.textContent ?? ''), null, { timeout: 180000 }).catch(() => {}); await p.waitForTimeout(3000);
  await shot(p, `${n}-${role}-5-vtt-model-tab`);
  console.log(`  ${role} (VTT): ${await p.locator('.im-title b').textContent()} · ${await p.locator('.im .pi-vbanner').textContent().catch(() => 'no banner')}`);
  await p.locator('[data-mexpand]').click(); await p.waitForURL(/section=models|section=readiness|section=requirements|section=knowledge/); await p.waitForTimeout(6000);
  await shot(p, `${n}-${role}-6-vtt-full-investigation`);
  await p.locator('.im-return [data-ret]').click(); await p.waitForURL(/section=workspace/); await ready(p);
  await shot(p, `${n}-${role}-7-vtt-returned`);
  await p.context().close();
}

// resolution checks (Project Manager)
for (const [w, h] of [[1366, 768], [1920, 1080]]) {
  p = await page(w, h); await p.goto(`${B}&role=project-manager`); await ready(p);
  const rows = await p.evaluate(() => [...document.querySelectorAll('.ws-list tr[data-item]')].filter(r => r.getBoundingClientRect().bottom <= innerHeight).length);
  await shot(p, `res-${w}x${h}-default`);
  await p.locator('[data-view]').first().click(); await p.waitForSelector('.im-foot'); await p.waitForTimeout(400);
  const box = await p.evaluate(() => { const r = document.querySelector('.im').getBoundingClientRect(); const f = document.querySelector('.im-foot').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, footBottom: f.bottom, vh: innerHeight, w: r.width }; });
  await shot(p, `res-${w}x${h}-investigation`);
  console.log(`  ${w}×${h}: ${rows} priority rows visible without scrolling; modal ${Math.round(box.w)} px wide, ${Math.round(box.top)}–${Math.round(box.bottom)} of ${box.vh}, footer inside: ${box.footBottom <= box.vh}`);
  await p.context().close();
}

// recording: PM workspace → ACT-105 → tabs → related prerequisite → close → another activity → full investigation → return
if (process.argv.includes('--video')) {
  mkdirSync(VID, { recursive: true });
  p = await page(1440, 900, true);
  await p.goto(`${B}&role=project-manager`); await ready(p); await p.waitForTimeout(800);
  await p.locator('tr[data-item="WI-activity-ACT-105"] [data-view]').click(); await p.waitForSelector('.im-tabs'); await p.waitForTimeout(1500);
  for (const t of ['blockers', 'dependencies', 'evidence', 'blockers']) { await p.locator(`.im-tabs [data-wstab="${t}"]`).click(); await p.waitForTimeout(1300); }
  await p.locator('.im-row', { hasText: 'DEL-025' }).click(); await p.waitForTimeout(900);
  await p.locator('[data-rel]').first().click(); await p.waitForSelector('[data-mback]'); await p.waitForTimeout(1600);
  await p.locator('[data-mback]').click(); await p.waitForTimeout(1200);
  await p.keyboard.press('Escape'); await p.waitForTimeout(900);
  await p.locator('tr[data-item="WI-activity-ACT-115"] [data-view]').click(); await p.waitForSelector('.im-tabs'); await p.waitForTimeout(1500);
  await p.locator('[data-mexpand]').click(); await p.waitForURL(/section=readiness/); await p.waitForTimeout(2500);
  await p.locator('.im-return [data-ret]').click(); await p.waitForURL(/section=workspace/); await ready(p); await p.waitForTimeout(1800);
  const ctx = p.context(); await p.close(); await ctx.close();
  const f = readdirSync(`${VID}/tmp`)[0]; renameSync(`${VID}/tmp/${f}`, `${VID}/project-manager-workspace-investigation.webm`); rmSync(`${VID}/tmp`, { recursive: true, force: true });
}
console.log('page errors:', errs.length ? errs : 'none');
await b.close();
