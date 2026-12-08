/**
 * `node tools/pi-phase3.1-screenshots.mjs` (dev server on :5199, APS_AUTH_MODE=app PI_MOCK_ACC=on; a local session has
 * configuration rights unless PI_ADMIN_KEY is set). Read-only: navigates, selects, opens drafts; never saves.
 *
 * Phase 3.1: the seven role workspaces at 1440×900 and 1920×1080 (coordinator and modeller with the model loaded), the
 * registers (Model Quality, Information Exchanges, Document Register, Submissions & Reviews, Issue Resolution, Design
 * Inputs, Model Corrections), Equipment Intelligence from the Design Engineer's navigation, role mapping, administration
 * vs role preview, and the corrected statuses on the synthetic Riverside project.
 */
import { chromium } from '@playwright/test';

const OUT = 'projects/project-intelligence/docs/phase3.1-screenshots';
const BASE = 'http://localhost:5199/?demo=project-intelligence';
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
const viewerReady = p => p.waitForFunction(() => { const v = window.__piViewer; return v && [...v.models().values()].length > 0 && document.querySelector('.ws-detail .pi-vbanner:not([hidden])'); }, null, { timeout: 180000, polling: 500 }).catch(e => errs.push(`viewer: ${e.message}`));
async function page(w, h) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', e => errs.push(e.message));
  p.on('response', r => r.status() >= 400 && !/favicon/.test(r.url()) && errs.push(`${r.status()} ${r.url()}`));
  await p.goto(BASE); await p.evaluate(() => { localStorage.setItem('pi.navOpen', 'true'); localStorage.removeItem('pi.navMore'); localStorage.removeItem('pi.rolePreview'); });
  return p;
}
const go = async (p, q, wait = '.ws-detail-title, .pi-page h1') => { await p.goto(`${BASE}&${q}`); await p.waitForSelector(wait, { timeout: 60000 }).catch(e => errs.push(`${q}: ${e.message}`)); };
const ROLES = [['01', 'project-manager', ''], ['02', 'bim-manager', ''], ['03', 'information-manager', ''], ['04', 'bim-coordinator', ''], ['05', 'document-controller', ''], ['06', 'design-engineer', 'Electrical'], ['07', 'bim-modeller', 'Electrical']];
for (const [W, H] of [[1440, 900], [1920, 1080]]) {
  const p = await page(W, H);
  for (const [n, role, d] of ROLES) {
    await go(p, `project=riverside-vtt&role=${role}&section=workspace${d ? `&discipline=${d}` : ''}`);
    if (['bim-coordinator', 'bim-modeller'].includes(role)) { await viewerReady(p); await p.waitForTimeout(2500); } else await p.waitForTimeout(800);
    await p.screenshot({ path: `${OUT}/${n}-${role}-workspace-${W}.png` });
  }
  await p.close();
}
const p = await page(1440, 900);
const shot = async (name, q, { wait, viewer = false, then = null, full = false } = {}) => { await go(p, q, wait); if (then) await then(); if (viewer) await viewerReady(p); await p.waitForTimeout(viewer ? 2500 : 1200); await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
await shot('08-design-engineer-equipment-intelligence', 'project=riverside-vtt&role=design-engineer&section=equipment&discipline=Electrical', { wait: '[data-eqtab]' });
await shot('09a-document-controller-document-register', 'project=riverside-vtt&role=document-controller&section=document-register', { wait: '.pi-page h1' });
await shot('09b-document-controller-submissions-reviews', 'project=riverside-vtt&role=document-controller&section=submissions');
await shot('10-bim-manager-model-quality', 'project=riverside-vtt&role=bim-manager&section=model-quality');
await shot('11-information-manager-information-exchanges', 'project=riverside-vtt&role=information-manager&section=exchanges');
await shot('12-data-mapping-role-mapping', 'project=riverside-vtt&role=bim-manager&section=data&tab=personas', { wait: '.rm' });
await shot('13a-administration-visible-with-rights', 'project=riverside-vtt&role=bim-manager&section=workspace');
await p.evaluate(() => localStorage.setItem('pi.rolePreview', 'true'));
await shot('13b-role-preview-end-user-navigation', 'project=riverside-vtt&role=bim-manager&section=workspace');
await p.evaluate(() => localStorage.removeItem('pi.rolePreview'));
await shot('14-bim-coordinator-issue-resolution', 'project=riverside-vtt&role=bim-coordinator&section=issue-resolution', { viewer: true });
await shot('15-design-engineer-design-inputs', 'project=riverside-vtt&role=design-engineer&section=design-inputs&discipline=Electrical');
await shot('16-bim-modeller-model-corrections', 'project=riverside-vtt&role=bim-modeller&section=model-corrections&discipline=Electrical', { viewer: true });
await shot('17-project-manager-issues-risks', 'project=riverside-vtt&role=project-manager&section=issues');
await shot('18-design-engineer-design-deliverables-filtered', 'project=riverside-vtt&role=design-engineer&section=design-deliverables&discipline=Electrical', { wait: '.pi-page h1' });
// the synthetic Riverside project: corrected statuses and evidence currency
await shot('19-synthetic-pm-forecast-late-not-overdue', 'project=riverside&role=project-manager&section=workspace&item=WI-procurement-PO-101');
await shot('20-synthetic-coordinator-superseded-findings', 'project=riverside&role=bim-coordinator&section=coordination');
await shot('21-synthetic-af005-superseded-evidence', 'project=riverside&role=bim-manager&section=model-quality&item=WI-auditFinding-AF-005', { then: async () => { await p.waitForSelector('[data-wstab="evidence"]'); await p.click('[data-wstab="evidence"]'); } });
await shot('22-synthetic-acceptance-required-title', 'project=riverside&role=information-manager&section=workspace&item=WI-deliverable-DEL-025');
await shot('23-personal-settings-role-preview', 'project=riverside-vtt&role=bim-manager&section=preferences', { wait: '.pref' });
for (const [name, url] of [['24-i595-unaffected', 'http://localhost:5199/?demo=i595'], ['25-seagirt-unaffected', 'http://localhost:5199/seagirt/']]) {
  const before = errs.length; await p.goto(url); await p.waitForTimeout(6000); await p.screenshot({ path: `${OUT}/${name}.png` }); console.log(name, errs.length - before, 'errors');
}
console.log('errors', errs); await b.close();
