/**
 * `node tools/pi-navigation-screenshots.mjs <admin-key-file>` (dev server on :5199 started with PI_ADMIN_KEY set, so
 * a plain session has NO configuration rights; the key file holds that test key and is read, never printed)
 *
 * Role-based navigation screenshots: the sidebar of each of the seven roles (labels shown, "More" open), the collapsed
 * rail with a tooltip, Administration after the key is accepted, the redirect of an administration URL without
 * rights, a role lens on a shared screen, Personal settings, and a shared screen opened from a link. Read-only.
 */
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const KEY = readFileSync(process.argv[2], 'utf8').trim();
const OUT = 'projects/project-intelligence/docs/phase3-navigation-screenshots';
const U = 'http://localhost:5199/?demo=project-intelligence&project=riverside-vtt';
const ROLES = ['project-manager', 'bim-manager', 'information-manager', 'bim-coordinator', 'document-controller', 'design-engineer', 'bim-modeller'];
const b = await chromium.launch({ channel: 'chromium' });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto(U); await p.evaluate(() => { localStorage.setItem('pi.navOpen', 'true'); localStorage.setItem('pi.navMore', 'true'); sessionStorage.clear(); });
for (const [n, role] of ROLES.entries()) {
  await p.goto(`${U}&role=${role}`); await p.waitForSelector('.ws-detail-title, .ws-detail .pi-state'); await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/${n + 1}-${role}-sidebar.png` });
  console.log(role, (await p.locator('.pi-nav-menus .pi-nav-item').allTextContents()).map(t => t.trim()).join(' | '));
}
// collapsed rail: icons with full-name tooltips
await p.evaluate(() => localStorage.setItem('pi.navOpen', 'false'));
await p.goto(`${U}&role=bim-manager`); await p.waitForSelector('.ws-detail-title');
await p.locator('[data-section="requirements"]').hover(); await p.waitForTimeout(400);
await p.screenshot({ path: `${OUT}/8-collapsed-rail-tooltip-full-name.png` });
await p.evaluate(() => localStorage.setItem('pi.navOpen', 'true'));
// administration URL without rights → My Workspace with a notice
await p.goto(`${U}&role=project-manager&section=setup`); await p.waitForSelector('.pi-toast:not([hidden])'); await p.waitForTimeout(400);
await p.screenshot({ path: `${OUT}/9-admin-url-without-rights-redirected.png` });
// personal settings, then unlock with the administrator key → Administration appears
await p.goto(`${U}&role=bim-manager&section=preferences`); await p.waitForSelector('[data-form="key"]');
await p.screenshot({ path: `${OUT}/10-personal-settings-no-rights.png` });
await p.fill('[data-form="key"] input', KEY); await p.click('[data-form="key"] button[type="submit"]'); await p.waitForSelector('.pi-nav-admin');
await p.waitForTimeout(400);
await p.screenshot({ path: `${OUT}/11-administration-after-key-accepted.png` });
await p.goto(`${U}&role=bim-manager&section=settings`); await p.waitForSelector('.set'); await p.waitForTimeout(800);
await p.screenshot({ path: `${OUT}/12-project-settings-with-rights.png` });
await p.evaluate(() => sessionStorage.clear());
// role lenses on shared screens
for (const [name, role, section] of [['13-lens-document-controller-delivery', 'document-controller', 'delivery'], ['14-lens-information-manager-knowledge', 'information-manager', 'knowledge'], ['15-lens-bim-modeller-models', 'bim-modeller', 'models']]) {
  await p.goto(`${U}&role=${role}&section=${section}`); await p.waitForSelector('.pi-lens'); await p.waitForTimeout(2500);
  await p.screenshot({ path: `${OUT}/${name}.png` });
}
// a role switch away from a screen the new role does not list
await p.goto(`${U}&role=project-manager&section=overview`); await p.waitForSelector('.pi-lens');
await p.selectOption('.pi-role select', 'document-controller'); await p.waitForSelector('.pi-toast:not([hidden])'); await p.waitForTimeout(600);
await p.screenshot({ path: `${OUT}/16-role-switch-redirect.png` });
// a shared screen opened from a link, outside the role's menus
await p.goto(`${U}&role=bim-modeller&section=knowledge&tab=dependencies`); await p.waitForSelector('.pi-nav-temp'); await p.waitForTimeout(1500);
await p.screenshot({ path: `${OUT}/17-link-opened-screen-temporary-entry.png` });
console.log('errors', errs); await b.close();
