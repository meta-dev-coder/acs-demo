/**
 * `node tools/pi-ux-bim-coverage-screenshots.mjs` — BIM Manager coverage & consistency: the "after" views (Riverside
 * Commercial Building, scenario 12 Dec 2026, next 6 weeks; the evidence-backed finding from Riverside · VTT, the
 * reconciled dataset of the same model versions). "Before": the previous round's screenshots. Read-only.
 */
import { chromium } from '@playwright/test';
const OUT = 'projects/project-intelligence/docs/ux-bim-coverage-screenshots/after';
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
await c.addInitScript(() => { if (!sessionStorage.getItem('s')) { for (const p of ['riverside', 'riverside-vtt']) localStorage.setItem(`pi.assessment.${p}`, JSON.stringify({ mode: 'scenario', asOf: '2026-12-12', period: '6w', filters: {} })); sessionStorage.setItem('s', '1'); } });
const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
const U = (q, project = 'riverside', role = 'bim-manager') => `http://localhost:5199/?demo=project-intelligence&project=${project}&role=${role}&${q}`;
const open = async (q, sel, project, role) => { await p.goto(U(q, project, role)); await p.waitForSelector(sel, { timeout: 60000 }); await p.waitForTimeout(1200); };
const shot = n => p.screenshot({ path: `${OUT}/${n}.png` });
await open('section=workspace', '.ws-strip'); await shot('01-my-workspace');
await open('section=bim-quality&sub=findings', '.ws-health-t'); await shot('02-bim-quality');
await open('section=coordination&sub=findings', '.ws-coordcov .ws-cc-pairs'); await shot('03-bim-coordination');
await p.locator('.ws-cc-rev [data-view]').first().click(); await p.waitForTimeout(1500); await shot('04-mandatory-review-cl-042-historical'); await p.keyboard.press('Escape');
await open('section=bim-quality&sub=findings&hist=superseded', 'tr[data-item]');
for (const id of ['AF-005', 'AF-007', 'AF-008']) { await p.locator(`tr[data-item="WI-auditFinding-${id}"] [data-view]`).click(); await p.waitForTimeout(1500); await shot(`05-superseded-${id}`); await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
await open('section=bim-quality&sub=findings', 'tr[data-item]', 'riverside-vtt');
await p.locator('tr[data-item="WI-auditFinding-AF-110"] [data-view]').click(); await p.waitForTimeout(1200); await p.locator('.im-tabs [data-wstab="details"]').click(); await p.waitForTimeout(700); await shot('06-evidence-backed-finding-AF-110-vtt'); await p.keyboard.press('Escape');
await open('section=readiness&sub=investigation&activity=ACT-105', '.ia-sum .inv-sum', 'riverside', 'project-manager'); await shot('07-act-105-reconciliation');
await open('section=delivery&sub=models', 'tr[data-item]'); await shot('08-model-deliverables-del-026');
console.log('page errors:', errs.length ? errs : 'none'); await b.close();
