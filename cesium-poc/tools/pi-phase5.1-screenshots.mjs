/**
 * `node tools/pi-phase5.1-screenshots.mjs` (dev server on :5199 with the model configured). Read-only: asks questions,
 * opens drafts (never sent), highlights confirmed elements. Uses the live model, so answers vary between runs.
 *
 * Phase 5.1 screenshots of Ask the Twin: header entry point, contextual panel from My Workspace, Project Manager
 * conversation and multi-turn follow-ups, BIM Coordinator conversation, model highlighting from an answer, Design
 * Engineer conversation, structured readiness answer, expandable sources, editable draft, expanded mode, ambiguous and
 * missing-information answers, project switching and role switching.
 */
import { chromium } from '@playwright/test';

const OUT = 'projects/project-intelligence/docs/phase5.1-screenshots';
const B = 'http://localhost:5199/?demo=project-intelligence';
const W = Number(process.argv[2] ?? 1440), H = Number(process.argv[3] ?? 900), SUFFIX = W === 1440 ? '' : `-${W}`;
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [];
const page = async () => { const p = await b.newPage({ viewport: { width: W, height: H } }); p.on('pageerror', e => errs.push(e.message)); return p; };
const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}${SUFFIX}.png` });
async function open(p, q) { await p.goto(`${B}&${q}`); await p.waitForSelector('[data-ask="toggle"]'); await p.waitForTimeout(800); }
async function openPanel(p, fresh = true) { await p.click('[data-ask="toggle"]'); await p.waitForSelector('.ask:not([hidden])'); if (fresh) { await p.click('[data-ask="new"]'); await p.waitForSelector('.ask-empty'); } }
async function ask(p, q) {
  const n = await p.locator('.ask-turn').count();
  await p.fill('.ask-input textarea', q); await p.keyboard.press('Enter');
  await p.waitForFunction(k => { const t = document.querySelectorAll('.ask-turn'); return t.length > k && !t[t.length - 1].querySelector('.ask-pending'); }, n, { timeout: 240000 });
  await p.waitForTimeout(400);
  const last = p.locator('.ask-turn').last();
  console.log(`  Q: ${q}\n  A: ${(await last.locator('.ask-a').textContent()).replace(/\s+/g, ' ').slice(0, 220)}`);
  return last;
}
const scrollTurn = (p, i) => p.evaluate(k => { const t = document.querySelectorAll('.ask-turn')[k]; t?.scrollIntoView({ block: 'start' }); }, i);

// 1–4, 8–11: Project Manager
let p = await page();
await open(p, 'project=riverside-vtt&role=project-manager&section=workspace');
await shot(p, '01-header-entry-point');
await openPanel(p);
await shot(p, '02-contextual-assistant-from-my-workspace');
await ask(p, 'What is blocking construction over the next six weeks?');
await shot(p, '03-project-manager-conversation');
await ask(p, 'What about electrical installation on Level 2?');
await ask(p, 'Why is it blocked?');
await ask(p, 'Which of these are related to coordination?');
await shot(p, '04-multi-turn-follow-up');
await p.click('[data-ask="new"]');
const t8 = await ask(p, 'Can we start Level 2 electrical installation on 16 December?');
await scrollTurn(p, 0); await shot(p, '08-structured-readiness-response');
await t8.locator('.ask-sources summary').click().catch(() => {}); await t8.locator('.ask-sources').scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(300);
await shot(p, '09-expandable-source-evidence');
const draftBtn = t8.locator('.ask-actions button', { hasText: /draft/i }).first();
if (await draftBtn.count()) { await draftBtn.click(); await p.waitForSelector('.pi-drawer textarea', { timeout: 30000 }).catch(() => {}); await p.waitForTimeout(800); await shot(p, '10-editable-communication-draft'); await p.keyboard.press('Escape'); }
await p.click('[data-ask="expand"]'); await p.waitForTimeout(500); await scrollTurn(p, 0);
await shot(p, '11-expanded-assistant-mode');
await p.click('[data-ask="expand"]');
await p.close();

// 5–6: BIM Coordinator with model highlighting
p = await page();
await open(p, 'project=riverside-vtt&role=bim-coordinator&section=coordination&sub=findings');
await openPanel(p);
await ask(p, 'Show me cable tray and duct intersections on Level 2.');
await ask(p, 'Are these verified clashes?');
const t6 = await ask(p, 'Show me the first one.');
await shot(p, '05-bim-coordinator-conversation');
const hl = t6.locator('.ask-actions button', { hasText: /in the model/i }).first();
if (await hl.count()) { await hl.click(); await p.waitForSelector('.ask-done', { timeout: 180000 }).catch(() => {}); await p.waitForTimeout(3000); await shot(p, '06-model-highlighting-from-an-answer'); }
await p.close();

// 7: Design Engineer
p = await page();
await open(p, 'project=riverside-vtt&role=design-engineer&section=workspace&discipline=Electrical');
await openPanel(p);
await ask(p, 'What information am I waiting for?');
await ask(p, 'Who needs to provide it?');
await shot(p, '07-design-engineer-conversation');
await p.close();

// 12–13: ambiguous and missing information
p = await page();
await open(p, 'project=riverside-vtt&role=project-manager&section=workspace');
await openPanel(p);
await ask(p, 'What is the status of the distribution boards?');
await shot(p, '12-ambiguous-question');
await p.click('[data-ask="new"]');
await ask(p, 'What is the nominal current rating of the Level 2 distribution boards?');
await shot(p, '13-missing-information-response');
// 15: role switching (same conversation, new perspective)
await p.click('[data-ask="new"]');
await ask(p, 'Is CL-042 holding anything up?');
await p.selectOption('.pi-role select', 'bim-modeller'); await p.waitForTimeout(1200);
if (await p.locator('.ask').isHidden()) await p.click('[data-ask="toggle"]');
await ask(p, 'What would I need to change in the model for it?');
await shot(p, '15-role-switching');
// 14: project switching (another project's conversation, never Riverside's)
await p.selectOption('.pi-project-pick select', 'harbourview-clinic'); await p.waitForSelector('[data-ask="toggle"]'); await p.waitForTimeout(1500);
await p.click('[data-ask="toggle"]'); await p.waitForSelector('.ask:not([hidden])'); await p.waitForTimeout(800);
await ask(p, 'And who is responsible for it?');
await shot(p, '14-project-switching');
await p.close();
console.log('errors', errs); await b.close();
