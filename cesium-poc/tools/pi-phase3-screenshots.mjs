/**
 * `node tools/pi-phase3-screenshots.mjs` (dev server on :5199 with APS_AUTH_MODE=app PI_MOCK_ACC=on)
 *
 * Phase 3 screenshots: My Workspace for the seven roles at 1440×900 and 1920×1080, the waiting views, investigation
 * and model interaction, drafting (opened, never sent) and the empty state; then a smoke load of I-595 and Seagirt.
 * Read-only: it only navigates and opens drafts.
 */
import { chromium } from '@playwright/test';
const OUT = 'projects/project-intelligence/docs/phase3-screenshots';
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
const U = 'http://localhost:5199/?demo=project-intelligence&project=riverside-vtt&section=workspace';
const ROLES = [['01', 'project-manager', ''], ['02', 'bim-manager', ''], ['03', 'information-manager', ''], ['04', 'bim-coordinator', ''], ['05', 'document-controller', ''], ['06', 'design-engineer', 'Electrical'], ['07', 'bim-modeller', 'Electrical']];
for (const [W, H] of [[1440, 900], [1920, 1080]]) {
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on('pageerror', e => errs.push(`${W}: ${e.message}`));
  for (const [n, role, d] of ROLES) {
    await p.goto(`${U}&role=${role}${d ? `&discipline=${d}` : ''}`); await p.waitForSelector('.ws-detail-title'); await p.waitForTimeout(400);
    await p.screenshot({ path: `${OUT}/${n}-${role}${d ? `-${d.toLowerCase()}` : ''}-${W}.png` });
  }
  if (W !== 1440) { await p.close(); continue; }
  // waiting views, dependencies, draft (design engineer, Electrical)
  await p.goto(`${U}&role=design-engineer&discipline=Electrical`); await p.waitForSelector('.ws-detail-title');
  await p.click('[data-wsview="others"]'); await p.click('[data-item="WI-designInput-DI-001"]'); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/10-waiting-for-others-di001.png` });
  await p.screenshot({ path: `${OUT}/11-di001-full-page-with-dependency-chain.png`, fullPage: true });
  await p.click('[data-wstab="dependencies"]'); await p.waitForTimeout(300); await p.locator('.ws-tab').scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${OUT}/12-di001-dependencies-tab.png` });
  await p.click('[data-wsview="me"]'); await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/13-waiting-on-me.png` });
  await p.click('[data-wsview="others"]'); await p.click('[data-item="WI-designInput-DI-001"]'); await p.waitForTimeout(800);
  await p.locator('.ws-actions button', { hasText: 'Draft information request' }).click(); await p.waitForSelector('.pi-drawer textarea'); await p.waitForTimeout(600);
  await p.screenshot({ path: `${OUT}/14-draft-information-request.png` });
  // mechanical perspective owes DI-001
  await p.goto(`${U}&role=design-engineer&discipline=Mechanical&wsview=me`); await p.waitForSelector('.ws-detail-title'); await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/15-mechanical-others-waiting-on-me.png` });
  // PM: KPI filter, escalation draft, investigate navigation
  await p.goto(`${U}&role=project-manager`); await p.waitForSelector('.ws-detail-title');
  await p.click('[data-kpi="blocked"]'); await p.waitForTimeout(300); await p.click('.ws-list [data-item]'); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/16-pm-kpi-filter-blocked.png` });
  await p.click('[data-wstab="activities"]'); await p.waitForTimeout(300); await p.locator('.ws-tab').scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${OUT}/17-pm-affected-activities.png` });
  await p.locator('.ws-actions button', { hasText: 'Draft escalation' }).click(); await p.waitForSelector('.pi-drawer textarea'); await p.waitForTimeout(600);
  await p.screenshot({ path: `${OUT}/18-pm-draft-escalation.png` });
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.locator('.ws-actions button', { hasText: 'Investigate activity' }).click(); await p.waitForSelector('.inv-sum', { timeout: 60000 }); await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/19-navigated-to-activity-investigation.png` });
  // coordinator model context and navigation
  await p.goto(`${U}&role=bim-coordinator`); await p.waitForSelector('.ws-detail-title');
  await p.click('[data-wstab="model"]'); await p.waitForSelector('.ws-tab .pi-vbanner:not([hidden])', { timeout: 180000 }); await p.waitForTimeout(4000);
  await p.locator('.ws-tab').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${OUT}/20-coordinator-model-context-cl042.png` });
  await p.locator('.ws-actions button', { hasText: 'Inspect finding' }).click(); await p.waitForTimeout(6000);
  await p.screenshot({ path: `${OUT}/21-navigated-to-models-show-cl042.png` });
  // BIM modeller model context (audit finding)
  await p.goto(`${U}&role=bim-manager`); await p.waitForSelector('.ws-detail-title');
  const mf = p.locator('.ws-list [data-item^="WI-auditFinding"]').first(); if (await mf.count()) { await mf.click(); await p.waitForTimeout(800); }
  await p.screenshot({ path: `${OUT}/22-bim-manager-model-finding.png` });
  // information manager: governance review item
  await p.goto(`${U}&role=information-manager`); await p.waitForSelector('.ws-detail-title');
  await p.selectOption('[data-ws-type]', 'governance_review'); await p.click('.ws-list [data-item]'); await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/23-information-manager-governance-review.png` });
  // empty state: a discipline with no work
  await p.goto(`${U}&role=design-engineer&discipline=Civil`); await p.waitForSelector('.ws-detail .pi-state, .ws-detail-title'); await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/24-empty-state-discipline-without-work.png` });
  // the other apps still load
  for (const [name, url, sel] of [['25-i595-unaffected', 'http://localhost:5199/?demo=i595', 'canvas'], ['26-seagirt-unaffected', 'http://localhost:5199/seagirt/', 'body']]) {
    const before = errs.length; await p.goto(url); await p.waitForSelector(sel, { timeout: 60000 }); await p.waitForTimeout(5000); await p.screenshot({ path: `${OUT}/${name}.png` });
    console.log(name, errs.length - before, 'page errors');
  }
  await p.close();
}
console.log('errors', errs); await b.close();
