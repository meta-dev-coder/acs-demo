/**
 * `PI_ADMIN_KEY=… node tools/pi-phase5.4-screenshots.mjs [--videos]` — Phase 5.4 screenshots and screen recordings of the
 * real application (dev server on :5199 started with the same PI_ADMIN_KEY, direct lookup mode, the real converted
 * models). Pages carry the admin key except the restricted-permission one.
 *
 * Historical comparison: a CONTROLLED TEST CHANGE of the Northgate TEST project (never Riverside): two MIDP rows are
 * changed through the normal register import, the assessment is captured before and after, and the original fixture is
 * reloaded at the end. Nothing is sent: drafts are opened, the Gmail send confirmation is never confirmed.
 * Also writes sample 07 (BIM Coordination Report with a model view, PDF) to docs/phase5.4-sample-reports/.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { toCsv } from '../projects/project-intelligence/server/registers.mjs';
import { registerById } from '../projects/project-intelligence/src/model/schema.js';
import { NORTHGATE_ROWS } from '../projects/project-intelligence/scenario/northgate.mjs';

const DOCS = 'projects/project-intelligence/docs';
const OUT = `${DOCS}/phase5.4-screenshots`, VID = `${DOCS}/phase5.4-recordings`, SAMPLES = `${DOCS}/phase5.4-sample-reports`;
const B = 'http://localhost:5199/?demo=project-intelligence';
const API = 'http://localhost:5199/api/project-intelligence';
const KEY = process.env.PI_ADMIN_KEY ?? '';
const VIDEOS = process.argv.includes('--videos');
mkdirSync(OUT, { recursive: true }); if (VIDEOS) mkdirSync(VID, { recursive: true });
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
async function page({ rights = true, video = null } = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, ...(video ? { recordVideo: { dir: `${VID}/tmp-${video}`, size: { width: 1440, height: 900 } } } : {}) });
  if (rights && KEY) await ctx.setExtraHTTPHeaders({ 'x-pi-admin-key': KEY });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.videoName = video; return p;
}
async function close(p) { const ctx = p.context(); await p.close(); await ctx.close(); if (p.videoName) { const dir = `${VID}/tmp-${p.videoName}`; const f = readdirSync(dir)[0]; if (f) renameSync(`${dir}/${f}`, `${VID}/${p.videoName}.webm`); rmSync(dir, { recursive: true, force: true }); } }
async function open(p, project, role, section = 'workspace') {
  await p.goto(`${B}&project=${project}&role=${role}&section=${section}`); await p.waitForSelector('[data-ask="toggle"]'); await p.waitForTimeout(800);
}
async function openAsk(p) { await p.click('[data-ask="toggle"]'); await p.click('[data-ask="new"]'); await p.waitForSelector('.ask-empty'); }
async function ask(p, q) {
  const n = await p.evaluate(() => window.__piAsk?.turns().length ?? 0);
  await p.fill('.ask-input textarea', q); await p.keyboard.press('Enter');
  await p.waitForFunction(k => { const t = window.__piAsk?.turns() ?? []; return t.length > k && (t.at(-1).answer || t.at(-1).error); }, n, { timeout: 180000 });
  await p.waitForTimeout(700);
  console.log(`  ${q} → ${(await p.locator('.ask-turn').last().locator('.ask-head-line').textContent().catch(() => '')).trim().slice(0, 90)}`);
}
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });
const api = async (method, path, project, body) => { const r = await fetch(API + path, { method, headers: { 'x-pi-project': project, 'content-type': 'application/json', ...(KEY ? { 'x-pi-admin-key': KEY } : {}) }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
const msg = p => p.waitForFunction(() => document.querySelector('.rp-msg')?.textContent && !/…$/.test(document.querySelector('.rp-msg').textContent), null, { timeout: 180000 });

// ---- 1 Ask → weekly report and conversational revision (recording 1); screenshots 01, 04, 05, 06, 09, 14
let p = await page({ video: VIDEOS ? '1-weekly-report-generation-and-conversational-revision' : null });
await open(p, 'riverside-vtt', 'project-manager'); await openAsk(p);
await ask(p, 'Prepare my weekly construction readiness report for the next six weeks');
await shot(p, '01-report-generation-from-ask-the-twin');
await ask(p, 'Filter to electrical and mechanical activities');
await ask(p, 'Add critical coordination reviews');
await ask(p, 'Shorten the executive summary');
await ask(p, 'Export PDF and Excel');
await ask(p, 'Draft a management distribution email');
await p.locator('.ask-turn').last().evaluate(el => el.scrollIntoView({ block: 'start' }));
await p.waitForTimeout(500);
await p.locator('.ask-c-report_card [data-rp-open]').last().click(); await p.waitForSelector('.rp-doc'); await p.waitForTimeout(700);
await shot(p, '04-report-preview');
await p.locator('.rp-head-acts').evaluate(el => el.scrollIntoView());
await shot(p, '09-download-options');
await p.fill('[data-narr]', 'Electrical remains the critical path: four activities are blocked and the Level_02 distribution boards need a recovery date this week.');
await p.click('[data-savenarr]'); await msg(p); await p.waitForTimeout(500);
await shot(p, '05-editable-executive-summary');
await p.locator('.rp-mode').evaluate(el => el.scrollIntoView({ block: 'start' }));
await shot(p, '14-llm-unavailable-deterministic-mode');
await p.click('.rp [data-close]');
await close(p);

// ---- 2 report from a workspace (configuration popover, filtering); screenshots 02, 03, 06
p = await page();
await open(p, 'riverside-vtt', 'project-manager', 'readiness');
await p.click('[data-genreport]'); await p.waitForSelector('.rp-gen'); await p.waitForTimeout(300);
await shot(p, '02-report-generation-from-workspace');
await p.selectOption('.rp-gen [data-tpl]', 'critical-blockers');
await p.selectOption('.rp-gen [data-period]', '4w');
await p.check('.rp-gen [data-disc="Electrical"]'); await p.check('.rp-gen [data-fmt="xlsx"]');
await shot(p, '03-report-configuration');
await p.click('.rp-gen [data-go]'); await p.waitForSelector('.rp-doc', { timeout: 120000 }); await p.waitForTimeout(700);
await p.check('[data-disc="Mechanical"]'); await p.fill('[data-storey]', 'Level_02');
await p.click('[data-rescope]'); await msg(p); await p.waitForTimeout(500);
await shot(p, '06-report-filtering');
await p.click('.rp [data-close]');
// report history
await openAsk(p); await p.click('[data-ask="reports"]'); await p.waitForSelector('.rp-hist'); await p.waitForTimeout(400);
await shot(p, '10-report-history');
await close(p);

// ---- 3 coordination report with a model view (recording 3); screenshot 08; sample 07
p = await page({ video: VIDEOS ? '3-coordination-report-with-model-snapshots' : null });
await open(p, 'riverside-vtt', 'bim-coordinator'); await openAsk(p);
await ask(p, 'Generate a BIM coordination report');
await p.locator('.ask-c-report_card [data-rp-open]').last().click(); await p.waitForSelector('.rp-doc');
for (const rec of ['issue:CL-042', 'issue:CL-043']) { await p.selectOption('[data-snaprec]', rec); await p.click('[data-snap]'); await p.waitForFunction(() => /Model view (added|not captured)|not added/.test(document.querySelector('.rp-msg')?.textContent ?? ''), null, { timeout: 240000 }); console.log(`  model view ${rec}: ${await p.textContent('.rp-msg')}`); }
await p.locator('.rp-snap img').first().scrollIntoViewIfNeeded(); await p.waitForTimeout(1500);
await shot(p, '08-model-snapshots-in-report');
const repId = await p.evaluate(() => document.querySelector('.rp-title small')?.textContent?.match(/PIR-[\w-]+/)?.[0]);
const ex = await api('POST', `/intel/reports/${repId}/export`, 'riverside-vtt', { formats: ['pdf', 'docx'] });
for (const f of ex.files ?? []) { const r = await fetch(`${API}/intel/reports/files/${f.fileId}`, { headers: { 'x-pi-project': 'riverside-vtt', ...(KEY ? { 'x-pi-admin-key': KEY } : {}) } }); writeFileSync(`${SAMPLES}/07_BIM_Coordination_Report_with_model_views.${f.format}`, Buffer.from(await r.arrayBuffer())); }
console.log(`  sample 07: ${(ex.files ?? []).map(f => `${f.format} ${f.bytes} bytes`).join(', ')}`);
// a communication draft with the proposed attachments; screenshots 11, 12
await p.selectOption('[data-dtype]', 'coordination_review'); await p.click('[data-draft]'); await p.waitForSelector('.pi-drawer .rp-draft form'); await p.waitForTimeout(800);
await shot(p, '11-communication-draft');
await p.locator('.pi-drawer .rp-atts').scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
await shot(p, '12-proposed-report-attachment');
await close(p);

// ---- 4 equipment gap report and an information request (recording 2)
p = await page({ video: VIDEOS ? '2-equipment-gap-report-and-email-drafting' : null });
await open(p, 'harbourview-clinic-equipment', 'design-engineer'); await openAsk(p);
await ask(p, 'Generate an equipment information gap report');
await ask(p, 'Export it as Excel');
await p.locator('.ask-c-report_card [data-rp-open]').last().click(); await p.waitForSelector('.rp-doc'); await p.waitForTimeout(800);
await p.locator('#rp-equipmentGaps').scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
await p.selectOption('[data-dtype]', 'report_distribution'); await p.click('[data-draft]'); await p.waitForSelector('.pi-drawer .rp-draft form'); await p.waitForTimeout(1500);
await close(p);

// ---- 5 missing recipient handling: a record draft whose role has no documented person; screenshot 13
p = await page();
await open(p, 'riverside-vtt', 'information-manager');
// AF-101: its responsible role (Structural BIM lead) has no documented person
const picked = (await api('POST', '/intel/comms', 'riverside-vtt', { type: 'correction', recordId: 'AF-101' })).draft;
await p.evaluate(async id => { const m = await import('/projects/project-intelligence/src/reports/commEditor.js'); const { createDrawer } = await import('/projects/project-intelligence/src/ui/components.js'); await m.openCommDraft(createDrawer(), id); }, picked.id).catch(async () => {
  // fallback: through Ask the Twin's open-draft action
  await openAsk(p); await ask(p, `Draft an information request for ${picked.recordId}`);
});
await p.waitForSelector('.pi-drawer .rp-recip'); await p.waitForTimeout(600);
await shot(p, '13-missing-recipient-handling');
console.log(`  missing-recipient draft: ${picked.recordId}: ${picked.recipientNote}`);
await close(p);

// ---- 6 historical comparison: CONTROLLED TEST CHANGE of the Northgate TEST project (recording 4); screenshot 07
p = await page({ video: VIDEOS ? '4-historical-readiness-comparison' : null });
const NG = { role: 'project-manager', assessment: { mode: 'scenario', asOf: '2027-03-01', period: '4w' } };
await api('POST', '/intel/fixtures/northgate/load', 'northgate-test');
await api('POST', '/intel/reports/snapshots', 'northgate-test', { context: NG });
const rows = NORTHGATE_ROWS.midp.map(r => (r.id === 'ND-03' ? { ...r, acceptance: 'Accepted', acceptedOn: '2027-02-28' } : r.id === 'ND-06' ? { ...r, acceptance: 'Rejected', acceptedOn: '' } : r));
await api('POST', '/intel/registers/midp/import', 'northgate-test', { fileName: 'midp-CONTROLLED-TEST-CHANGE.csv', contentBase64: Buffer.from(toCsv(registerById('midp'), rows)).toString('base64'), provenance: 'SYNTHETIC_DEMO' });
await api('POST', '/intel/reports/snapshots', 'northgate-test', { context: NG });
await p.goto(`${B}&project=northgate-test&role=project-manager&section=workspace&mode=scenario&asOf=2027-03-01&period=4w`); await p.waitForSelector('[data-ask="toggle"]'); await p.waitForTimeout(800);
await openAsk(p);
await ask(p, 'What changed since the previous assessment?');
await p.locator('.ask-turn').last().evaluate(el => el.scrollIntoView({ block: 'start' }));
const cmp = (await api('POST', '/intel/reports', 'northgate-test', { template: 'readiness-comparison', context: NG, title: 'Readiness Comparison — CONTROLLED TEST CHANGE (Northgate test fixture)' })).report;
await p.evaluate(async id => { const m = await import('/projects/project-intelligence/src/reports/reportPreview.js'); await m.openReportPreview(id, {}); }, cmp.id);
await p.waitForSelector('.rp-doc'); await p.waitForTimeout(700);
await p.locator('#rp-changesSinceSnapshot').scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
await shot(p, '07-historical-comparison');
await p.waitForTimeout(1500);
await close(p);
await api('POST', '/intel/fixtures/northgate/load', 'northgate-test'); // the original test fixture again

// ---- 7 restricted permission behaviour: a session WITHOUT configuration rights opens a report made with them; screenshot 15
const rid = (await api('POST', '/intel/reports', 'riverside-vtt', { template: 'weekly-readiness', context: { role: 'project-manager' } })).report.id;
p = await page({ rights: false });
await open(p, 'riverside-vtt', 'project-manager');
await p.evaluate(async id => { const m = await import('/projects/project-intelligence/src/reports/reportPreview.js'); await m.openReportPreview(id, {}); }, rid);
await p.waitForSelector('.rp .pi-state.error'); await p.waitForTimeout(400);
await shot(p, '15-restricted-permission-behaviour');
await close(p);

console.log('page errors:', errs.length ? errs.slice(0, 10) : 'none');
await b.close();
