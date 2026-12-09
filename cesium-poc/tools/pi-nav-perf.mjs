/**
 * `node tools/pi-nav-perf.mjs <label>` — navigation responsiveness: for two roles, every sidebar item in turn (twice),
 * the time from the click until the screen is usable (no spinner or skeleton, title present), the main-thread blocking
 * during it (long tasks), and the API requests slower than 300 ms. JSON to docs/ux-bim-manager-screenshots/perf/nav-<label>.json.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const label = process.argv[2] ?? 'run';
const OUT = 'projects/project-intelligence/docs/ux-bim-manager-screenshots/perf';
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const rows = [];
for (const role of (process.env.ROLES ?? 'project-manager,bim-manager').split(',')) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await c.addInitScript(() => { window.__lt = 0; try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt += e.duration; }).observe({ type: 'longtask', buffered: true }); } catch { /* */ } });
  const p = await c.newPage();
  const slow = [];
  p.on('requestfinished', r => { const t = r.timing(); const ms = t.responseEnd; if (ms > 300 && r.url().includes('/api/project-intelligence/')) slow.push(`${r.url().replace(/^.*project-intelligence/, '').split('?')[0]} ${Math.round(ms)} ms`); });
  await p.goto(`http://localhost:5199/?demo=project-intelligence&project=riverside&role=${role}&section=workspace`);
  await p.waitForSelector('[data-view], .ws-list .pi-state', { timeout: 60000 }); await p.waitForTimeout(2000);
  const items = await p.locator('.pi-nav-primary [data-section]').evaluateAll(bs => bs.map(x => x.dataset.section));
  for (let round = 1; round <= 2; round++) {
    for (const id of [...items.slice(1), items[0]]) {
      slow.length = 0;
      await p.evaluate(() => { window.__lt = 0; });
      const t0 = Date.now();
      await p.locator(`.pi-nav-primary [data-section="${id}"]`).click();
      await p.waitForFunction(() => { const m = document.querySelector('.pi-main, main'); if (!m) return false; const busy = [...m.querySelectorAll('.pi-spinner, .eq-skel')].some(x => !x.closest('.pi-viewer, .inv-viewer, .ws-viewer, .mdl-viewer, .ov-model')); return !busy && m.querySelector('h1, h2'); }, null, { timeout: 60000, polling: 50 }).catch(() => {});
      const ready = Date.now() - t0;
      await p.waitForTimeout(1500);
      const lt = await p.evaluate(() => Math.round(window.__lt));
      rows.push({ role, round, section: id, readyMs: ready, longTaskMs: lt, slow: [...slow] });
      console.log(`${role.padEnd(16)} r${round} ${id.padEnd(22)} ready ${String(ready).padStart(5)} ms · main thread blocked ${String(lt).padStart(5)} ms${slow.length ? ` · slow: ${slow.join(', ')}` : ''}`);
    }
  }
  await c.close();
}
writeFileSync(`${OUT}/nav-${label}.json`, JSON.stringify(rows, null, 1));
await b.close();
