/**
 * `PI_ADMIN_KEY=… node tools/pi-phase5.3-screenshots.mjs [--videos]` — Phase 5.3 screenshots (and screen recordings) of
 * the real application: the dev server on :5199 (same PI_ADMIN_KEY), the real converted models and the shared viewer.
 * Pages carry the admin key except the restricted-permission one. Answers come from whichever mode the server is in;
 * every answer shows its mode label. Read-only: drafts are opened, never sent.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, renameSync, readdirSync } from 'node:fs';

const OUT = 'projects/project-intelligence/docs/phase5.3-screenshots';
const VID = 'projects/project-intelligence/docs/phase5.3-recordings';
const B = 'http://localhost:5199/?demo=project-intelligence';
const KEY = process.env.PI_ADMIN_KEY ?? '';
const VIDEOS = process.argv.includes('--videos');
mkdirSync(OUT, { recursive: true }); if (VIDEOS) mkdirSync(VID, { recursive: true });
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
async function page({ rights = true, w = 1440, h = 900, video = null } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, ...(video ? { recordVideo: { dir: `${VID}/tmp-${video}`, size: { width: w, height: h } } } : {}) });
  if (rights && KEY) await ctx.setExtraHTTPHeaders({ 'x-pi-admin-key': KEY });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.videoName = video; return p;
}
async function close(p) { const ctx = p.context(); await p.close(); await ctx.close(); if (p.videoName) { const dir = `${VID}/tmp-${p.videoName}`; const f = readdirSync(dir)[0]; if (f) renameSync(`${dir}/${f}`, `${VID}/${p.videoName}.webm`); } }
async function open(p, project, role, { expand = false } = {}) {
  await p.goto(`${B}&project=${project}&role=${role}&section=workspace`); await p.waitForSelector('[data-ask="toggle"]'); await p.waitForTimeout(700);
  await p.click('[data-ask="toggle"]'); await p.click('[data-ask="new"]'); await p.waitForSelector('.ask-empty');
  if (expand) await p.click('[data-ask="expand"]');
}
async function ask(p, q) {
  const n = await p.evaluate(() => window.__piAsk?.turns().length ?? 0);
  const h0 = await p.evaluate(() => window.__piAskVisual?.history().length ?? 0);
  await p.fill('.ask-input textarea', q); await p.keyboard.press('Enter');
  await p.waitForFunction(k => { const t = window.__piAsk?.turns() ?? []; return t.length > k && (t.at(-1).answer || t.at(-1).error); }, n, { timeout: 240000 });
  const auto = await p.evaluate(() => (window.__piAsk.turns().at(-1).answer?.actions ?? []).some(a => a.auto));
  if (auto) await p.waitForFunction(k => (window.__piAskVisual?.history().length ?? 0) > k, h0, { timeout: 180000 }).catch(() => {});
  await p.waitForTimeout(auto ? 1600 : 600);
  const last = p.locator('.ask-turn').last();
  console.log(`  ${q} → ${(await last.locator('.ask-head-line').textContent().catch(() => '')).trim().slice(0, 90)}`);
  return last;
}
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });
const showTurn = (p, t) => t.evaluate(el => el.scrollIntoView({ block: 'start' }));

// ---- A: model search (01–04, 08, 22) + recording 1
let p = await page({ video: VIDEOS ? '1-model-search-highlight-filter-flyto-restore' : null });
await open(p, 'riverside-vtt', 'bim-coordinator');
await shot(p, '01-contextual-panel');
let t = await ask(p, 'Show me all electrical distribution boards.'); await shot(p, '03-multiple-element-highlighting');
await ask(p, 'Which of these are on Level 2?');
t = await ask(p, 'Show only those.'); await shot(p, '04-floor-specific-model-selection');
await ask(p, 'Which have missing nominal current?');
await ask(p, 'Highlight those elements.');
t = await ask(p, 'Zoom in on the first one.'); await shot(p, '02-single-element-highlighting');
t = await ask(p, 'Show its properties.'); await showTurn(p, t); await shot(p, '08-element-property-inspection');
await ask(p, 'Restore the complete model.');
await p.evaluate(() => { const b = document.querySelector('.ask-body, [data-ask="body"]') ?? document.querySelector('.ask-turn')?.parentElement; if (b) b.scrollTop = 0; });
await p.locator('.ask-turn').nth(1).evaluate(el => el.scrollIntoView({ block: 'start' }));
await shot(p, '22-multi-turn-visual-investigation');
await close(p);

// ---- B: coordination (05–07) + recording 2
p = await page({ video: VIDEOS ? '2-coordination-both-elements-isolate-surrounding' : null });
await open(p, 'riverside-vtt', 'bim-coordinator');
await ask(p, 'Show me cable tray and HVAC duct intersections on Level 2.');
t = await ask(p, 'Show me the first finding.'); await shot(p, '05-coordination-finding-both-elements');
await ask(p, 'Isolate the affected elements.'); await shot(p, '06-isolated-coordination-elements');
await ask(p, 'Show the surrounding geometry.'); await shot(p, '07-restored-surrounding-geometry');
await close(p);

// ---- C: requirement validation (09–10) + recording 3
p = await page({ video: VIDEOS ? '3-requirement-failed-elements-property-inspection' : null });
await open(p, 'harbourview-clinic-requirements', 'bim-manager');
await ask(p, 'Which structural requirements are failing?');
t = await ask(p, 'Show me the affected elements.'); await shot(p, '09-requirement-validation-highlighting');
t = await ask(p, 'Show the actual and expected values.'); await p.click('[data-ask="expand"]'); await p.waitForTimeout(500); await t.evaluate(el => el.scrollIntoView({ block: 'start' })); await shot(p, '10-actual-versus-expected-table');
await p.click('[data-ask="expand"]');
if (VIDEOS) { const row = p.locator('.ask-turn').last().locator('.ask-row').first(); if (await row.count()) { await row.click(); await p.waitForTimeout(2500); } }
await close(p);

// ---- D: equipment (11–12, 23)
p = await page();
await open(p, 'harbourview-clinic-equipment', 'design-engineer');
await ask(p, 'Which HVAC devices have missing electrical ratings?');
t = await ask(p, 'Show me the information completeness.'); await showTurn(p, t); await shot(p, '11-equipment-information-completeness');
t = await ask(p, 'Compare the schedule and model values.'); await showTurn(p, t); await shot(p, '12-schedule-versus-model-comparison');
await ask(p, 'Highlight the devices with confirmed mappings.'); await shot(p, '23-harbourview-project-investigation');
await close(p);

// ---- E: readiness (13–15) + recording 4
p = await page({ video: VIDEOS ? '4-multi-source-readiness-investigation' : null });
await open(p, 'riverside-vtt', 'project-manager', { expand: true });
t = await ask(p, 'What is the current construction readiness?'); await showTurn(p, t); await shot(p, '13-construction-readiness-summary');
t = await ask(p, 'Show me the breakdown by discipline.'); await showTurn(p, t); await shot(p, '14-interactive-discipline-chart');
await t.locator('.ask-bar', { hasText: 'Electrical' }).first().click(); await p.waitForTimeout(400); await showTurn(p, t); await shot(p, '15-filtered-activity-table');
if (VIDEOS) { await ask(p, 'Investigate Level 2 installation.'); await ask(p, 'Which prerequisites relate to coordination?'); await p.waitForTimeout(800); }
await close(p);

// ---- F: dependency graph (16, 21) + recording 5
p = await page({ video: VIDEOS ? '5-dependency-graph-interaction' : null });
await open(p, 'riverside-vtt', 'design-engineer', { expand: true });
t = await ask(p, 'Why is the electrical team waiting for mechanical information?');
const edge = t.locator('.ask-g-edge.unconf').first(); if (await edge.count()) { await edge.click(); await p.waitForTimeout(400); }
await showTurn(p, t); await shot(p, '16-dependency-graph-confirmed-and-unconfirmed');
await shot(p, '21-expanded-assistant-mode');
if (VIDEOS) { await ask(p, 'Which relationships are confirmed?'); await ask(p, 'Which activities could potentially be affected?'); await p.waitForTimeout(800); }
await close(p);

// ---- G: delivery timeline, version history (17–18)
p = await page();
await open(p, 'riverside-vtt', 'document-controller', { expand: true });
t = await ask(p, 'Show me the delivery timeline.'); await showTurn(p, t); await shot(p, '17-information-delivery-timeline');
await close(p);
p = await page();
await open(p, 'harbourview-clinic-equipment', 'document-controller', { expand: true });
t = await ask(p, 'What changed in the latest version of the mechanical equipment schedule?'); await showTurn(p, t); await shot(p, '18-version-history');
await close(p);

// ---- H: missing geometry / mapping (19–20)
p = await page();
await open(p, 'riverside-vtt', 'bim-modeller');
await ask(p, 'Show me the structural element assemblies.');
t = await ask(p, 'Zoom in on the first one.'); await shot(p, '19-missing-geometry-response');
t = await ask(p, 'Show ACT-105 on the model.'); await showTurn(p, t); await shot(p, '20-missing-mapping-response');
await close(p);

// ---- restricted permission (24): no admin key in this browser
p = await page({ rights: false });
await open(p, 'riverside-vtt', 'information-manager');
t = await ask(p, 'Search the documents for the contact directory'); await shot(p, '24-restricted-permission-behaviour');
await close(p);

// ---- 1920 × 1080 representative layouts
for (const [name, project, role, qs, expand] of [['03-multiple-element-highlighting-1920', 'riverside-vtt', 'bim-coordinator', ['Show me all electrical distribution boards.'], false], ['05-coordination-finding-both-elements-1920', 'riverside-vtt', 'bim-coordinator', ['Show me cable tray and HVAC duct intersections on Level 2.', 'Show me the first finding.'], false],
  ['16-dependency-graph-1920', 'riverside-vtt', 'design-engineer', ['Why is the electrical team waiting for mechanical information?'], true], ['13-construction-readiness-summary-1920', 'riverside-vtt', 'project-manager', ['What is the current construction readiness?'], false]]) {
  p = await page({ w: 1920, h: 1080 });
  await open(p, project, role, { expand });
  for (const q of qs) t = await ask(p, q);
  await shot(p, name); await close(p);
}
console.log('page errors', errs); await b.close();
