import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1366, height: 768 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:5199/?demo=project-intelligence&project=riverside&role=project-manager&section=readiness&sub=investigation&activity=ACT-105&iatab=model');
await p.waitForFunction(() => window.__piIaModel?.state().context, null, { timeout: 180000 }); await p.waitForTimeout(2500);
const m = () => p.evaluate(() => { const cv = [...document.querySelectorAll('.ia-viewer canvas')].find(c => c.offsetParent); const cb = cv.getBoundingClientRect(); const f = document.querySelector('.ia-foot').getBoundingClientRect(); const pf = window.__piViewer.projectedFrame(); return { st: window.__piIaModel.state(), canvas: [Math.round(cb.width), Math.round(cb.height), Math.round(cb.bottom)], footTop: Math.round(f.top), bodyScroll: (b => b.scrollHeight - b.clientHeight)(document.querySelector('[data-ia="body"]')), pf: pf && [pf.min.map(Math.round), pf.max.map(Math.round), pf.canvas], banner: document.querySelector('.ia-viewer .pi-vbanner')?.textContent.trim().replace(/\s+/g, ' '), busy: !document.querySelector('.pi-vbusy').hidden }; });
console.log(JSON.stringify(await m()));
for (const a of ['ACT-115', 'ACT-118', 'ACT-106', 'ACT-110']) { await p.locator(`[data-select="${a}"]`).click(); await p.waitForFunction(id => window.__piIaModel.state().context?.id === id, a, { timeout: 30000 }); await p.waitForTimeout(800); console.log(a, JSON.stringify(await m())); }
await p.screenshot({ path: '/private/tmp/claude-501/-Users-deepakgera-acs-demo/50893039-16af-4ced-8aad-bce0883a91d4/scratchpad/mvq.png' });
console.log('errors', errs); await b.close();
