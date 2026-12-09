/**
 * `node tools/pi-ux-pm-screenshots.mjs [before|after] [--video]` — Project Manager viewport & readiness UX: the 13 views
 * of the brief (Riverside Commercial Building, live assessment 8 Dec 2026, next 12 weeks) at 1440×900, the Overview at
 * 1920×1080 and 1366×768, and with --video the recording. Each step also prints measured layout facts (page scroll,
 * viewer and canvas boxes) so the layout is not judged from pictures alone. Read-only: drafts are not sent.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
const KIND = process.argv[2] === 'before' ? 'before' : 'after', VIDEO = process.argv.includes('--video');
const DIR = 'projects/project-intelligence/docs/ux-pm-screenshots', OUT = `${DIR}/${KIND}`, VID = `${DIR}/recording`;
mkdirSync(OUT, { recursive: true });
const U = (section, extra = '') => `http://localhost:5199/?demo=project-intelligence&project=riverside&role=project-manager&section=${section}${extra}`;
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [], skipped = [], facts = {};
async function page({ width = 1440, height = 900, video = false } = {}) {
  const c = await b.newContext({ viewport: { width, height }, ...(video ? { recordVideo: { dir: `${VID}/tmp`, size: { width, height } } } : {}) });
  await c.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('pi.assessment.riverside', JSON.stringify({ mode: 'live', period: '12w', filters: {} })); localStorage.removeItem('pi.ov.mode.riverside'); sessionStorage.setItem('seeded', '1'); } });
  const p = await c.newPage(); p.on('pageerror', e => errs.push(`${e.message} @ ${(e.stack ?? '').split('\n').slice(1, 3).join(' | ')}`)); return p;
}
const w = (p, ms = 900) => p.waitForTimeout(ms);
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
async function step(name, fn) { try { await fn(); } catch (e) { skipped.push(`${name}: ${e.message.split('\n')[0]}`); } }
const models = p => p.waitForFunction(() => (window.__piViewer?.models?.()?.size ?? 0) > 0, null, { timeout: 120000 }).catch(() => {});
/** Measured layout: page scroll, the viewer and canvas boxes against the window (Overview). */
const measure = (p, name) => p.evaluate(() => {
  const r = s => { const e = document.querySelector(s); if (!e) return null; const x = e.getBoundingClientRect(); return { top: Math.round(x.top), bottom: Math.round(x.bottom), height: Math.round(x.height), width: Math.round(x.width) }; };
  const sc = document.querySelector('.pi-content');
  const cv = [...document.querySelectorAll('.pi-viewer canvas')].find(c => c.offsetParent);
  return { window: [innerWidth, innerHeight], contentScroll: sc ? sc.scrollHeight - sc.clientHeight : null, pageScroll: document.documentElement.scrollHeight - innerHeight, viewer: r('.ov-model .pi-viewer, .ia-model .pi-viewer, .pi-viewer'), canvas: cv ? { css: [Math.round(cv.getBoundingClientRect().width), Math.round(cv.getBoundingClientRect().height)], px: [cv.width, cv.height], bottom: Math.round(cv.getBoundingClientRect().bottom) } : null, attention: r('.ov-attn'), weekly: r('.ov-weekly') };
}).then(m => { facts[name] = m; });
const close = async p => { await p.keyboard.press('Escape'); await w(p, 300); };

let p = await page();
await step('01', async () => { await p.goto(U('overview')); await models(p); await w(p, 7000); await shot(p, '01-overview-default'); await measure(p, '01'); });
await step('02', async () => {
  await p.selectOption('[data-f="level"]', 'Level 2'); await w(p, 5000); await shot(p, '02-overview-section-above-level-2'); await measure(p, '02');
  await p.selectOption('[data-f="level"]', ''); await w(p, 2500);
});
await step('03', async () => { await p.selectOption('[data-f="discipline"]', 'Electrical'); await w(p, 5000); await shot(p, '03-overview-electrical-only'); await measure(p, '03'); await p.selectOption('[data-f="discipline"]', ''); await w(p, 2500); });
await step('04', async () => {
  await p.locator('[data-ask="toggle"]').click(); await w(p, 4000); await shot(p, '04-overview-ask-the-twin-open'); await measure(p, '04');
  await p.locator('[data-ask="toggle"]').click(); await w(p, 1500);
});
await step('05', async () => { await p.goto(U('readiness', '&sub=lookahead')); await w(p, 2500); await shot(p, '05-readiness-look-ahead'); });
await step('06', async () => { await p.goto(U('readiness', '&sub=investigation&activity=ACT-105')); await w(p, 4000); await shot(p, '06-activity-investigation-overview'); await measure(p, '06'); });
await step('07', async () => {
  if (KIND === 'after') { await p.locator('.ia-tabs [data-iatab=\"prereqs\"]').click(); await w(p, 800); }
  else await p.locator('.inv-right .pi-panel-body').evaluate(e => e.scrollTo(0, 0));
  await shot(p, '07-activity-investigation-all-prerequisites');
});
await step('08', async () => {
  if (KIND === 'after') { await p.locator('[data-iapr]').first().click(); await w(p, 600); }
  else { await p.locator('[data-prereq]').first().click(); await w(p, 900); }
  await shot(p, '08-expanded-prerequisite-details'); if (KIND === 'before') await close(p);
});
await step('09', async () => {
  if (KIND === 'after') { await p.locator('.ia-tabs [data-iatab=\"dependencies\"]').click(); await p.waitForSelector('.dx-svg', { timeout: 20000 }); await w(p, 1500); }
  else await p.locator('.inv-chain').scrollIntoViewIfNeeded();
  await shot(p, '09-dependency-graph');
});
await step('10', async () => {
  if (KIND === 'after') { await p.locator('.ia-tabs [data-iatab=\"model\"]').click(); await w(p, 1500); }
  else { await p.locator('.inv-model').scrollIntoViewIfNeeded(); await models(p); await w(p, 4000); }
  await shot(p, '10-model-mapping-unavailable');
});
await step('11', async () => {
  if (KIND === 'after') { await models(p); await w(p, 5000); await measure(p, '11'); } // the floor context is shown automatically
  await shot(p, '11-level-2-model-context');
});
await step('12', async () => {
  if (KIND === 'after') { await p.locator('.ia-tabs [data-iatab=\"evidence\"]').click(); await w(p, 1000); }
  else { await p.locator('[data-prereq]').first().click(); await w(p, 900); await p.locator('.pi-drawer').evaluate(e => e.querySelector('.pi-drawer-body')?.scrollTo(0, 99999)); }
  await shot(p, '12-evidence'); if (KIND === 'before') await close(p);
});
await step('13', async () => { await p.goto(U('readiness', '&sub=issues')); await w(p, 2500); await shot(p, '13-issues-and-risks'); });
await p.context().close();
for (const [W, H] of [[1920, 1080], [1366, 768]]) {
  const q = await page({ width: W, height: H });
  await step(`res ${W}`, async () => { await q.goto(U('overview')); await models(q); await w(q, 7000); await q.screenshot({ path: `${OUT}/res-${W}x${H}-overview.png` }); await measure(q, `res-${W}x${H}`); });
  await step(`res ${W} inv`, async () => { await q.goto(U('readiness', '&sub=investigation&activity=ACT-105')); await w(q, 3500); await q.screenshot({ path: `${OUT}/res-${W}x${H}-investigation.png` }); await measure(q, `res-${W}x${H}-inv`); });
  await q.context().close();
}
writeFileSync(`${OUT}/layout-measurements.json`, JSON.stringify(facts, null, 1));

if (VIDEO && KIND === 'after') {
  mkdirSync(VID, { recursive: true });
  const v = await page({ video: true });
  await step('video', async () => {
    await v.goto(U('overview')); await models(v); await w(v, 6000);
    await v.selectOption('[data-f="discipline"]', 'Electrical'); await w(v, 3500);
    await v.selectOption('[data-f="discipline"]', ''); await w(v, 2000);
    await v.selectOption('[data-f="level"]', 'Level 3'); await w(v, 3500);
    await v.selectOption('[data-f="level"]', ''); await w(v, 2500);
    await v.locator('.ov-rows [data-ovinv="ACT-105"], .ov-rows li', { hasText: 'ACT-105' }).first().locator('button').first().click(); await w(v, 2500);
    await v.keyboard.press('Escape'); await w(v, 600);
    await v.goto(U('readiness', '&sub=investigation&activity=ACT-105')); await w(v, 3000);
    await v.locator('.ia-tabs [data-iatab=\"prereqs\"]').click(); await w(v, 2000);
    for (const n of [0, 2, 4]) { await v.locator('[data-iapr]').nth(n).click(); await w(v, 1300); }
    await v.locator('.ia-tabs [data-iatab=\"dependencies\"]').click(); await v.waitForSelector('.dx-svg'); await w(v, 2000);
    await v.locator('[data-zoom="in"]').click(); await w(v, 900); await v.locator('[data-zoom="fit"]').click(); await w(v, 1200);
    await v.locator('.ia-tabs [data-iatab=\"model\"]').click(); await w(v, 1800);
    await models(v); await w(v, 5000);
    await v.locator('.ia-tabs [data-iatab=\"evidence\"]').click(); await w(v, 1500);
    await v.locator('.pi-nav-primary [data-section="overview"]').click(); await models(v); await w(v, 4000);
  });
  const c = v.context(); await v.close(); await c.close();
  const f = readdirSync(`${VID}/tmp`).find(x => x.endsWith('.webm')); if (f) renameSync(`${VID}/tmp/${f}`, `${VID}/project-overview-and-activity-investigation.webm`);
  rmSync(`${VID}/tmp`, { recursive: true, force: true });
}
await b.close();
console.log(JSON.stringify(facts));
console.log('page errors:', errs.length ? errs : 'none');
console.log('skipped steps:', skipped.length ? skipped : 'none');
