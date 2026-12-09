/**
 * `node tools/pi-ux-model-viewer.mjs [before|after] [--video]` — Construction Readiness → Activity Investigation → Model:
 * the deliverable screenshots (Riverside Commercial Building, live assessment, next 12 weeks) and MEASURED layout at
 * 1920×1080, 1440×900 and 1366×768: the workspace, summary, tabs, body, viewer, canvas and footer boxes, page scroll,
 * and where the framed model's projected bounds land on the canvas. In `before`, the floor context needs the
 * "View … context" click (that was the old flow). Read-only: nothing is confirmed, approved or sent.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
const KIND = process.argv[2] === 'before' ? 'before' : 'after', VIDEO = process.argv.includes('--video');
const DIR = 'projects/project-intelligence/docs/ux-model-viewer-screenshots', OUT = `${DIR}/${KIND}`, VID = `${DIR}/recording`;
mkdirSync(OUT, { recursive: true });
const U = (act, project = 'riverside') => `http://localhost:5199/?demo=project-intelligence&project=${project}&role=project-manager&section=readiness&sub=investigation&activity=${act}&iatab=model`;
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [], skipped = [], facts = {};
async function page({ width = 1440, height = 900, video = false } = {}) {
  const c = await b.newContext({ viewport: { width, height }, ...(video ? { recordVideo: { dir: `${VID}/tmp`, size: { width, height } } } : {}) });
  await c.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { for (const p of ['riverside', 'riverside-vtt']) localStorage.setItem(`pi.assessment.${p}`, JSON.stringify({ mode: 'live', period: '12w', filters: {} })); sessionStorage.setItem('seeded', '1'); } });
  const p = await c.newPage(); p.on('pageerror', e => errs.push(`${e.message} @ ${(e.stack ?? '').split('\n').slice(1, 3).join(' | ')}`)); return p;
}
const w = (p, ms = 900) => p.waitForTimeout(ms);
async function step(name, fn) { try { await fn(); } catch (e) { skipped.push(`${name}: ${e.message.split('\n')[0]}`); } }
const models = p => p.waitForFunction(() => (window.__piViewer?.models?.()?.size ?? 0) > 0 && document.querySelector('.ia-viewer .pi-vstatus')?.hidden !== false && (!window.__piIaModel || window.__piIaModel.state().context || window.__piIaModel.state().tab !== 'model'), null, { timeout: 180000 }).catch(() => {});
async function floorClick(p) { if (KIND === 'before') { const f = p.locator('[data-iafloor]'); if (await f.count()) { await f.click(); await models(p); } } }
/** Measured: boxes of the layout parts, page scroll, the canvas and the projected model bounds on it. */
const measure = (p, name) => p.evaluate(() => {
  const r = s => { const e = document.querySelector(s); if (!e || !e.offsetParent && getComputedStyle(e).position !== 'fixed') return null; const x = e.getBoundingClientRect(); return { top: Math.round(x.top), bottom: Math.round(x.bottom), height: Math.round(x.height), width: Math.round(x.width) }; };
  const cv = [...document.querySelectorAll('.ia-viewer canvas, .ia canvas')].find(c => c.offsetParent);
  const body = document.querySelector('[data-ia="body"]');
  const pf = window.__piViewer?.projectedFrame?.();
  const cb = cv?.getBoundingClientRect();
  return { window: [innerWidth, innerHeight], pageScroll: document.documentElement.scrollHeight - innerHeight, bodyScroll: body ? body.scrollHeight - body.clientHeight : null,
    ia: r('.ia'), summary: r('.ia-sum'), tabs: r('.ia-tabs'), body: r('[data-ia="body"]'), toolbar: r('.ia-mbar'), viewer: r('.ia-viewer'), footer: r('.ia-foot'),
    canvas: cv ? { top: Math.round(cb.top), bottom: Math.round(cb.bottom), css: [Math.round(cb.width), Math.round(cb.height)], px: [cv.width, cv.height] } : null,
    footerOverlapsCanvas: cv && document.querySelector('.ia-foot')?.offsetParent ? document.querySelector('.ia-foot').getBoundingClientRect().top < cb.bottom - 0.5 : false,
    canvasBelowWindow: cv ? cb.bottom > innerHeight + 0.5 : null,
    projected: pf ? { min: pf.min.map(Math.round), max: pf.max.map(Math.round), canvas: pf.canvas, inside: pf.min[0] >= 0 && pf.min[1] >= 0 && pf.max[0] <= pf.canvas[0] && pf.max[1] <= pf.canvas[1] } : null,
    banner: document.querySelector('.ia-mstate, .ia-viewer .pi-vbanner:not([hidden])')?.textContent.trim().replace(/\s+/g, ' ') ?? null, context: window.__piIaModel?.state() ?? null,
    nomap: document.querySelector('.ia-nomap')?.textContent.trim().replace(/\s+/g, ' ').slice(0, 80) ?? null };
}).then(m => { facts[name] = m; return m; });
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
const select = async (p, act) => { await p.locator(`[data-select="${act}"]`).click(); await w(p, 400); await models(p); await w(p, 3500); };

let p = await page();
await step('01', async () => { await p.goto(U('ACT-105')); await models(p); await w(p, 2500); await floorClick(p); await w(p, 4000); await shot(p, '01-act-105-level-2'); await measure(p, '01 ACT-105 1440'); });
await step('02', async () => { await select(p, 'ACT-115'); await floorClick(p); await w(p, 2500); await shot(p, '02-act-115-level-3'); await measure(p, '02 ACT-115'); });
await step('03', async () => { await select(p, 'ACT-118'); await floorClick(p); await w(p, 2500); await shot(p, '03-act-118-level-4'); await measure(p, '03 ACT-118'); });
await step('05', async () => {
  if (KIND === 'before') { await p.goto(U('ACT-101')); await models(p); await w(p, 4000); await shot(p, '05-activity-without-reliable-location'); await measure(p, '05 ACT-101 (before: every unmapped activity)'); return; }
  // Every Riverside schedule floor (Level 1-5, Roof) has a same-name storey in the reference model, so no real activity
  // lacks a reliable location. State C is shown by a TEST-ONLY override of one activity's detail: its schedule floor
  // removed in the browser (the server and the data are unchanged). The file name says so.
  await p.route('**/intel/activities/ACT-101*', async route => { const r = await route.fetch(); const j = await r.json(); j.activity.storey = null; await route.fulfill({ response: r, json: j }); });
  await p.locator('[data-select="ACT-101"]').click(); await w(p, 400); await models(p); await w(p, 3500);
  await shot(p, '05-activity-without-reliable-location-TEST-OVERRIDE'); await measure(p, '05 ACT-101 storey removed by test override');
  await p.unroute('**/intel/activities/ACT-101*');
});
if (KIND === 'after') {
  await step('06', async () => { await p.goto(U('ACT-105')); await models(p); await w(p, 3500); await p.locator('[data-iaexpand]').click(); await w(p, 2500); await shot(p, '06-expanded-viewer'); await measure(p, '06 expanded'); await p.keyboard.press('Escape'); await w(p, 1500); await measure(p, '06 after exit'); });
  await step('M', async () => { await p.locator('[data-ask="toggle"]').click(); await w(p, 3000); await shot(p, '09-ask-the-twin-open'); await measure(p, 'M ask the twin open'); await p.locator('[data-ask="toggle"]').click(); await w(p, 2000); await measure(p, 'M ask the twin closed'); });
}
await p.context().close();
// 04: a confirmed element mapping where one exists (read-only: an existing confirmed mapping is looked up, none is made)
await step('04', async () => {
  const q = await page();
  const found = await q.evaluate(async () => { for (const project of ['riverside', 'riverside-vtt']) { const o = await fetch('/api/project-intelligence/intel/overview', { headers: { 'x-pi-project': project } }).then(x => x.json()).catch(() => null); const a = o?.activities?.find(x => x.modelStatus === 'mapped' || x.model?.status === 'mapped'); if (a) return { project, id: a.activityId }; } return null; }).catch(() => null)
    ?? await (async () => { await q.goto('http://localhost:5199/?demo=project-intelligence&project=riverside'); return q.evaluate(async () => { for (const project of ['riverside', 'riverside-vtt']) { const o = await fetch('/api/project-intelligence/intel/overview', { headers: { 'x-pi-project': project } }).then(x => x.json()).catch(() => null); for (const a of (o?.activities ?? []).slice(0, 30)) { const d = await fetch(`/api/project-intelligence/intel/activities/${a.activityId}`, { headers: { 'x-pi-project': project } }).then(x => x.json()).catch(() => null); if (d?.model?.status === 'mapped') return { project, id: a.activityId }; } } return null; }); })();
  facts['04 mapped activity'] = found;
  if (!found) { await q.context().close(); throw new Error('no confirmed element mapping exists in Riverside or Riverside · VTT'); }
  await q.goto(U(found.id, found.project)); await models(q); await w(q, 6000); await q.screenshot({ path: `${OUT}/04-confirmed-element-mapping.png` }); await measure(q, `04 ${found.project} ${found.id}`);
  await q.context().close();
});
for (const [W, H] of [[1920, 1080], [1366, 768]]) {
  const q = await page({ width: W, height: H });
  await step(`res ${W}`, async () => { await q.goto(U('ACT-105')); await models(q); await w(q, 2500); await floorClick(q); await w(q, 4000); await q.screenshot({ path: `${OUT}/${W === 1366 ? '07' : 'res'}-${W}x${H}-act-105.png` }); await measure(q, `ACT-105 ${W}x${H}`); });
  await q.context().close();
}
writeFileSync(`${OUT}/layout-measurements.json`, JSON.stringify(facts, null, 1));

if (VIDEO && KIND === 'after') {
  mkdirSync(VID, { recursive: true });
  const v = await page({ video: true });
  await step('video', async () => {
    await v.goto(U('ACT-105')); await models(v); await w(v, 4500);
    for (const act of ['ACT-115', 'ACT-118', 'ACT-106', 'ACT-110', 'ACT-105']) { await v.locator(`[data-select="${act}"]`).click(); await w(v, 3200); }
    await v.locator('[data-iaexpand]').click(); await w(v, 3000); await v.keyboard.press('Escape'); await w(v, 2000);
  });
  const c = v.context(); await v.close(); await c.close();
  const f = readdirSync(`${VID}/tmp`).find(x => x.endsWith('.webm')); if (f) renameSync(`${VID}/tmp/${f}`, `${VID}/model-context-activity-switching.webm`);
  rmSync(`${VID}/tmp`, { recursive: true, force: true });
}
await b.close();
console.log(JSON.stringify(facts, null, 1));
console.log('page errors:', errs.length ? errs : 'none');
console.log('skipped steps:', skipped.length ? skipped : 'none');
