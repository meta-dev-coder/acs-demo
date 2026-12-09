/**
 * `node tools/pi-equipment-perf.mjs <label> [project]` — measures Equipment tab switching in the real application:
 * per switch, the API requests made (and bytes), the time from the click until the tab's content is shown (no loading
 * state), whether a full loading state appeared, and whether a 3D viewer was mounted. Writes JSON to
 * docs/ux-bim-manager-screenshots/perf/<label>-<project>.json and prints a summary. Read-only.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const [label = 'run', project = 'harbourview-clinic-equipment'] = process.argv.slice(2);
const OUT = 'projects/project-intelligence/docs/ux-bim-manager-screenshots/perf';
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await c.newPage();
let reqs = [];
p.on('requestfinished', async r => { const u = r.url(); if (!u.includes('/api/project-intelligence/')) return; const t = r.timing(); let size = 0; try { size = (await r.sizes()).responseBodySize; } catch { /* */ } reqs.push({ path: u.replace(/^.*\/api\/project-intelligence/, '').split('?')[0], ms: Math.round(t.responseEnd), size }); });
const ready = (before = null) => p.waitForFunction(prev => { const body = document.querySelector('.eq-body'); if (!body || [...body.querySelectorAll('.pi-spinner')].some(x => !x.closest('.pi-viewer, .inv-viewer, .eq-viewer'))) return false; const txt = body.innerText.trim(); return txt.length > 20 && txt !== prev; }, before, { timeout: 20000 });
const bodyText = () => p.evaluate(() => document.querySelector('.eq-body')?.innerText.trim() ?? '');
const viewers = () => p.evaluate(() => document.querySelectorAll('.eq .pi-viewer, .eq canvas').length);
await p.goto(`http://localhost:5199/?demo=project-intelligence&project=${project}&role=bim-manager&section=models&tab=equipment&eqtab=register`);
const t0 = Date.now(); await ready(); const first = { ms: Date.now() - t0 };
await p.waitForTimeout(800);
first.requests = reqs; reqs = [];
const switches = [];
const seq = ['gaps', 'compare', 'register', 'gaps', 'compare', 'register', 'compare'];
for (const tab of seq) {
  reqs = [];
  let sawLoading = false;
  const prev = await bodyText();
  const watch = p.evaluate(() => new Promise(res => { const o = new MutationObserver(() => { if ([...document.querySelectorAll('.eq-body .pi-spinner')].some(x => !x.closest('.pi-viewer, .inv-viewer, .eq-viewer'))) { o.disconnect(); res(true); } }); o.observe(document.body, { subtree: true, childList: true }); setTimeout(() => { o.disconnect(); res(false); }, 4000); }));
  const s = Date.now();
  await p.locator(`[data-eqtab="${tab}"]`).first().click();
  await ready(prev).catch(() => {});
  const ms = Date.now() - s;
  await p.waitForTimeout(700);
  sawLoading = await watch;
  switches.push({ tab, ms, loadingState: sawLoading, requests: reqs.map(r => r.path), serverMs: reqs.filter(r => r.path.startsWith('/intel/')).map(r => `${r.path.split('/').pop()} ${r.ms} ms`), bytes: reqs.reduce((n, r) => n + r.size, 0), viewers: await viewers() });
}
// outer tab: Federated model → Equipment
reqs = [];
await p.locator('[data-subtab="model"]').click(); await p.waitForTimeout(1500);
const toModel = reqs.map(r => r.path); reqs = [];
const prev2 = await bodyText().catch(() => ''); const s2 = Date.now(); await p.locator('[data-subtab="equipment"]').click(); await ready(prev2 === '' ? null : '__never__').catch(() => {}); const back = { ms: Date.now() - s2 }; await p.waitForTimeout(700); back.requests = reqs.map(r => r.path);
const result = { label, project, at: new Date().toISOString(), first, switches, outer: { toModel, backToEquipment: back } };
writeFileSync(`${OUT}/${label}-${project}.json`, JSON.stringify(result, null, 1));
console.log(`first load ${first.ms} ms, ${first.requests.length} requests`);
for (const x of switches) console.log(`${x.tab.padEnd(9)} ${String(x.ms).padStart(5)} ms · ${x.requests.length} requests [${x.serverMs.join(', ')}]${x.requests.length > x.serverMs.length ? ` + ${x.requests.length - x.serverMs.length} model/viewer` : ''} · ${Math.round(x.bytes / 1024)} KB · full loading state ${x.loadingState} · viewers ${x.viewers}`);
console.log(`Federated model → Equipment: ${back.ms} ms · requests ${back.requests.length} (${back.requests.join(', ')})`);
await b.close();
