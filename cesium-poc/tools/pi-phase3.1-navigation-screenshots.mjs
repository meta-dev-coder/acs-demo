/**
 * `node tools/pi-phase3.1-navigation-screenshots.mjs` (dev server on :5199; a local session has configuration rights
 * unless PI_ADMIN_KEY is set). Read-only.
 *
 * Final navigation simplification: the sidebar of the seven roles (1440×900 and 1920×1080), the consolidated
 * workspaces with their tabs (BIM Quality, Engineering, Document Management, Modelling), the header administration and
 * profile menus, role preview, and an old deep link opening its parent workspace and tab.
 */
import { chromium } from '@playwright/test';

const OUT = 'projects/project-intelligence/docs/phase3.1-navigation-screenshots';
const B = 'http://localhost:5199/?demo=project-intelligence&project=riverside-vtt';
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
const ROLES = [['1', 'project-manager', ''], ['2', 'bim-manager', ''], ['3', 'information-manager', ''], ['4', 'bim-coordinator', ''], ['5', 'document-controller', ''], ['6', 'design-engineer', 'Electrical'], ['7', 'bim-modeller', 'Electrical']];
async function page(w, h) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', e => errs.push(e.message));
  p.on('response', r => r.status() >= 400 && !/favicon/.test(r.url()) && errs.push(`${r.status()} ${r.url()}`));
  await p.goto(B); await p.evaluate(() => { localStorage.setItem('pi.navOpen', 'true'); localStorage.removeItem('pi.rolePreview'); });
  return p;
}
for (const [W, H] of [[1440, 900], [1920, 1080]]) {
  const p = await page(W, H);
  for (const [n, role, d] of ROLES) {
    await p.goto(`${B}&role=${role}&section=workspace${d ? `&discipline=${d}` : ''}`); await p.waitForSelector('.ws-detail-title, .ws-detail .pi-state'); await p.waitForTimeout(900);
    await p.screenshot({ path: `${OUT}/${n}-${role}-navigation-${W}.png` });
    console.log(W, role, (await p.locator('.pi-nav-menus .pi-nav-item').allTextContents()).map(x => x.trim()).join(' / '));
  }
  await p.close();
}
const p = await page(1440, 900);
const hub = async (name, role, section, tab, disc = '') => {
  await p.goto(`${B}&role=${role}&section=${section}&sub=${tab}${disc ? `&discipline=${disc}` : ''}`); await p.waitForSelector('.hub-tabs'); await p.waitForTimeout(2500);
  await p.screenshot({ path: `${OUT}/${name}.png` });
};
await hub('10a-bim-quality-model-findings', 'bim-manager', 'bim-quality', 'findings');
await hub('10b-bim-quality-rule-library', 'bim-manager', 'bim-quality', 'rules');
await hub('11a-engineering-design-inputs', 'design-engineer', 'engineering', 'inputs', 'Electrical');
await hub('11b-engineering-equipment-intelligence', 'design-engineer', 'engineering', 'equipment', 'Electrical');
await hub('12a-document-management-register', 'document-controller', 'document-management', 'register');
await hub('12b-document-management-acknowledgements', 'document-controller', 'document-management', 'acknowledgements');
await hub('13a-modelling-tasks', 'bim-modeller', 'modelling', 'tasks', 'Electrical');
await hub('13b-modelling-corrections-model', 'bim-modeller', 'modelling', 'corrections', 'Electrical');
await p.waitForTimeout(6000); await p.screenshot({ path: `${OUT}/13b-modelling-corrections-model.png` });
await hub('14-construction-readiness-issues', 'project-manager', 'readiness', 'issues');
await hub('15-information-delivery-information-manager', 'information-manager', 'delivery', 'exchanges');
await p.goto(`${B}&role=bim-manager&section=workspace`); await p.waitForSelector('.ws-detail-title');
await p.click('[data-act="settings-menu"]'); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/16-header-administration-menu.png` });
await p.keyboard.press('Escape'); await p.click('[data-act="profile"]'); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/17-header-profile-menu.png` });
await p.click('[data-menu="profile"] [data-act="preview-on"]'); await p.waitForTimeout(800); await p.screenshot({ path: `${OUT}/18-role-preview-no-administration.png` });
await p.click('[data-act="exit-preview"]');
await p.goto(`${B}&role=project-manager&section=intelligence&tab=investigation&activity=ACT-105`); await p.waitForSelector('.inv-sum'); await p.waitForTimeout(1500);
await p.screenshot({ path: `${OUT}/19-old-deep-link-opens-parent-and-tab.png` });
await p.goto(`${B}&role=information-manager&section=workspace`); await p.waitForSelector('.ws-detail-title'); await p.waitForTimeout(800);
await p.screenshot({ path: `${OUT}/20-contextual-links-from-my-workspace.png` });
console.log('errors', errs); await b.close();
