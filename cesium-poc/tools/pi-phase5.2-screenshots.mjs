/**
 * `PI_ADMIN_KEY=… node tools/pi-phase5.2-screenshots.mjs` (dev server on :5199 started with the same PI_ADMIN_KEY).
 * Read-only: asks questions, opens drafts (never sent). Pages carry the admin key (configuration rights) except the
 * restricted-permission screenshot. The answers come from whichever mode the server is in (the AI model, or direct
 * lookup when the model is unavailable); the panel labels which.
 */
import { chromium } from '@playwright/test';

const OUT = 'projects/project-intelligence/docs/phase5.2-screenshots';
const B = 'http://localhost:5199/?demo=project-intelligence';
const KEY = process.env.PI_ADMIN_KEY ?? '';
const W = 1440, H = 900;
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
async function page({ rights = true } = {}) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  if (rights && KEY) await ctx.setExtraHTTPHeaders({ 'x-pi-admin-key': KEY });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); return p;
}
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });
async function open(p, q) { await p.goto(`${B}&${q}`); await p.waitForSelector('[data-ask="toggle"]'); await p.waitForTimeout(900); }
async function panel(p, { expand = true } = {}) {
  await p.click('[data-ask="toggle"]'); await p.waitForSelector('.ask:not([hidden])');
  await p.click('[data-ask="new"]'); await p.waitForSelector('.ask-empty');
  if (expand) await p.click('[data-ask="expand"]');
}
async function ask(p, q) {
  const n = await p.locator('.ask-turn').count();
  await p.fill('.ask-input textarea', q); await p.keyboard.press('Enter');
  await p.waitForFunction(k => { const t = document.querySelectorAll('.ask-turn'); return t.length > k && !t[t.length - 1].querySelector('.ask-pending'); }, n, { timeout: 240000 });
  await p.waitForTimeout(500);
  const last = p.locator('.ask-turn').last();
  console.log(`  Q: ${q}\n  A: ${(await last.locator('.ask-a').textContent()).replace(/\s+/g, ' ').slice(0, 200)}`);
  return last;
}
const top = (p, i) => p.evaluate(k => document.querySelectorAll('.ask-turn')[k]?.scrollIntoView({ block: 'start' }), i);
const openSources = async t => { await t.locator('.ask-sources summary').click().catch(() => {}); };
async function one(name, query, role, question, { rights = true, after } = {}) {
  const p = await page({ rights });
  await open(p, `project=${query}&role=${role}&section=workspace`);
  await panel(p);
  const t = await ask(p, question);
  if (after) await after(p, t);
  await top(p, 0); await shot(p, name); await p.close();
}

// 1–7: one investigation per role
await one('01-project-manager-multi-source-readiness', 'riverside-vtt', 'project-manager', 'Why is Level 2 electrical installation blocked?');
await one('02-bim-manager-requirement-investigation', 'harbourview-clinic-requirements', 'bim-manager', 'Which approved requirements are failing?');
await one('03-information-manager-exchange-investigation', 'riverside-vtt', 'information-manager', 'Which deliverables affect upcoming work?');
await one('04-bim-coordinator-finding-investigation', 'riverside-vtt', 'bim-coordinator', 'Which findings require engineering review?');
await one('05-document-controller-review-investigation', 'riverside-vtt', 'document-controller', 'Which documents are awaiting review?');
await one('06-design-engineer-equipment-gap', 'harbourview-clinic-equipment', 'design-engineer', 'Which HVAC devices have missing electrical ratings?');
await one('07-bim-modeller-model-property', 'riverside-vtt', 'bim-modeller', 'Which air terminals have no FI_Productcode property?');
// 8–13: domains
await one('08-document-question-with-source-evidence', 'riverside-vtt', 'information-manager', 'Where do the documents talk about the intended use?', { after: async (p, t) => { await openSources(t); await p.waitForTimeout(300); } });
await one('09-requirement-actual-vs-expected', 'harbourview-clinic-requirements', 'bim-modeller', 'Which elements fail RL-002?');
await one('10-equipment-schedule-vs-model', 'harbourview-clinic-equipment', 'design-engineer', 'What does the schedule say about AHU-01?');
await one('11-dependency-investigation', 'riverside-vtt', 'project-manager', 'What does CL-042 depend on and what depends on it?');
await one('12-model-element-query', 'riverside-vtt', 'bim-coordinator', 'How many cable trays are on Level 2?');
await one('13-version-intelligence', 'harbourview-clinic-equipment', 'document-controller', 'What changed in the latest version of the mechanical equipment schedule?');
// 14: multi-turn
{
  const p = await page();
  await open(p, 'project=harbourview-clinic-requirements&role=bim-manager&section=workspace');
  await panel(p);
  for (const q of ['Which structural requirements are failing?', 'Show me the most relevant failed elements.', 'Is this based on an approved rule?', 'Has the model changed since that validation?']) await ask(p, q);
  await top(p, 1); await shot(p, '14-multi-turn-investigation'); await p.close();
}
await one('15-cross-source-evidence', 'harbourview-clinic-equipment', 'design-engineer', 'What does the schedule say about AHU-02?', { after: async (p, t) => { await openSources(t); } });
await one('16-conflicting-information', 'harbourview-clinic-equipment', 'design-engineer', 'What is the total airflow of the air handling units?');
await one('17-unsupported-engineering-question', 'riverside-vtt', 'design-engineer', 'What cable size should the Level 2 distribution boards use?');
await one('18-harbourview-project-investigation', 'harbourview-clinic', 'project-manager', 'Can we install AHU-01 and AHU-02?');
await one('19-restricted-permission-behaviour', 'riverside-vtt', 'information-manager', 'Search the documents for the contact directory', { rights: false });
// 20: contextual draft from the conversation
{
  const p = await page();
  await open(p, 'project=riverside-vtt&role=project-manager&section=workspace');
  await panel(p, { expand: false });
  await ask(p, 'Why is Level 2 electrical installation blocked?');
  const t = await ask(p, 'Draft a recovery request.');
  const btn = t.locator('.ask-actions button', { hasText: /draft/i }).first();
  if (await btn.count()) { await btn.click(); await p.waitForSelector('.pi-drawer textarea', { timeout: 30000 }).catch(() => {}); await p.waitForTimeout(800); }
  await shot(p, '20-contextual-communication-draft'); await p.close();
}
console.log('errors', errs); await b.close();
