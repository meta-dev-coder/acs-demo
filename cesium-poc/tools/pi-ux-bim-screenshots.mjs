/**
 * `node tools/pi-ux-bim-screenshots.mjs [before|after] [--video]` — BIM Manager UX: the 24 views of the brief at 1440×900
 * (plus 1920×1080 and 1366×768 checks of the default screens) and, with --video, the three recordings.
 *
 * Projects, each labelled in the report:
 *   riverside                          Riverside Commercial Building (the recording; regression reference)
 *   riverside-vtt                      Riverside · VTT-reconciled: CL-042 has confirmed IFC references (scenario G)
 *   harbourview-clinic-requirements    MOCK ACC test project with extracted requirements, approved rules, runs and failures
 *   harbourview-clinic-equipment       MOCK ACC test project with confirmed schedule ↔ IFC matches (scenario L)
 * Read-only: drafts are opened, never sent; nothing is approved, confirmed or run.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
const KIND = process.argv[2] === 'before' ? 'before' : 'after', VIDEO = process.argv.includes('--video');
const DIR = 'projects/project-intelligence/docs/ux-bim-manager-screenshots', OUT = `${DIR}/${KIND}`, VID = `${DIR}/recording`;
mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:5199/?demo=project-intelligence';
const U = (section, extra = '', project = 'riverside') => `${BASE}&project=${project}&role=bim-manager&section=${section}${extra}`;
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const errs = [], skipped = [];
async function page({ video = false, width = 1440, height = 900 } = {}) {
  const c = await b.newContext({ viewport: { width, height }, ...(video ? { recordVideo: { dir: `${VID}/tmp`, size: { width, height } } } : {}) });
  await c.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    for (const p of ['riverside', 'riverside-vtt']) localStorage.setItem(`pi.assessment.${p}`, JSON.stringify({ mode: 'scenario', asOf: '2026-12-12', period: '6w', filters: {} }));
    sessionStorage.setItem('seeded', '1');
  });
  const p = await c.newPage(); p.on('pageerror', e => errs.push(`${e.message} @ ${(e.stack ?? '').split('\n').slice(1, 3).join(' | ')}`)); return p;
}
const w = (p, ms = 900) => p.waitForTimeout(ms);
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
const ready = p => p.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
async function step(name, fn) { try { await fn(); } catch (e) { skipped.push(`${name}: ${e.message.split('\n')[0]}`); } }
const open = async (p, url, sel = 'main, .pi-app') => { await p.goto(url); await p.waitForSelector(sel, { timeout: 30000 }).catch(() => {}); await ready(p); await w(p, 1200); };
/** Close whatever investigation surface is open (the shared modal or an older drawer). */
const close = async p => { await p.keyboard.press('Escape'); await w(p, 300); await p.keyboard.press('Escape'); await w(p, 300); };
const clickRow = async (p, id) => { const r = p.locator(`tr[data-item="${id}"]`); const v = r.locator('[data-view]'); if (await v.count()) await v.click(); else await r.click(); await w(p, 1200); };

const p = await page();
await step('01', async () => { await open(p, U('workspace')); await shot(p, '01-my-workspace'); });
await step('02', async () => { await open(p, U('bim-quality', '&sub=findings')); await shot(p, '02-bim-quality-active-findings'); });
await step('03', async () => {
  if (KIND === 'after') await p.locator('[data-hist="superseded"]').first().click(); else await p.locator('[data-kpi="superseded"]').click();
  await w(p); await shot(p, '03-bim-quality-historical-findings');
});
await step('04', async () => { await clickRow(p, 'WI-auditFinding-AF-007'); await shot(p, '04-superseded-finding-investigation'); await close(p); });
const RQ = 'harbourview-clinic-requirements';
await step('05', async () => { await open(p, U('bim-quality', '&sub=requirements', RQ)); await shot(p, '05-requirements'); });
await step('06', async () => { await open(p, U('bim-quality', '&sub=rules', RQ)); await shot(p, '06-rule-library'); });
await step('07', async () => { await open(p, U('bim-quality', '&sub=results', RQ)); await shot(p, '07-validation-results'); });
await step('08', async () => {
  const row = p.locator('tr[data-result]', { has: p.locator('.pi-status', { hasText: /^Fail$/ }) }).first();
  await (await row.count() ? row : p.locator('tr[data-result]').first()).click(); await w(p, 2500); await shot(p, '08-failed-validation-investigation'); await close(p);
});
await step('09', async () => { await open(p, U('bim-quality', '&sub=history', RQ)); await shot(p, '09-run-history'); });
await step('10', async () => { await open(p, U('coordination', '&sub=findings')); await shot(p, '10-bim-coordination-default'); });
await step('11', async () => {
  if (KIND === 'after') { await p.locator('[data-hist="superseded"], [data-hist="all"]').first().click().catch(() => {}); await w(p, 500); }
  await clickRow(p, 'WI-issue-CL-042'); await w(p, 1500); await shot(p, '11-coordination-without-confirmed-mapping'); await close(p);
});
await step('12', async () => {
  await open(p, U('coordination', '&sub=findings', 'riverside-vtt'));
  await clickRow(p, 'WI-issue-CL-042');
  if (KIND === 'after') { await p.locator('.im-tabs [data-wstab="model"]').click(); await p.waitForFunction(() => (window.__piViewer?.highlightCount?.() ?? 0) > 0, null, { timeout: 90000 }).catch(() => {}); }
  await w(p, 3500); await shot(p, '12-coordination-with-confirmed-geometry'); await close(p);
});
await step('13', async () => { await open(p, U('coordination', '&sub=resolution')); await shot(p, '13-issue-resolution'); });
await step('14', async () => { await open(p, U('delivery', '&sub=models')); await shot(p, '14-model-deliverables'); });
await step('15', async () => {
  await clickRow(p, 'WI-deliverable-DEL-025');
  if (KIND === 'after') { await p.locator('.im-tabs [data-wstab="acceptance"]').click().catch(() => {}); await w(p, 800); }
  await shot(p, '15-model-acceptance-investigation'); await close(p);
});
await step('16', async () => { await open(p, U('delivery', '&sub=status')); await shot(p, '16-delivery-status'); });
await step('17', async () => {
  await open(p, U('models', '&tab=model'));
  await p.waitForFunction(() => (window.__piViewer?.models?.()?.size ?? 0) > 0, null, { timeout: 120000 }).catch(() => {}); await w(p, 6000);
  await shot(p, '17-federated-model');
});
await step('18', async () => { await open(p, U('models', '&tab=documents')); await w(p, 1500); await shot(p, '18-documents'); });
await step('19', async () => { await open(p, U('models', '&tab=equipment&eqtab=register')); await w(p, 1500); await shot(p, '19-equipment-register'); });
await step('20', async () => { await open(p, U('models', '&tab=equipment&eqtab=gaps', KIND === 'after' ? 'harbourview-clinic-equipment' : 'riverside-vtt')); await w(p, 1500); await shot(p, '20-information-gaps'); });
await step('21', async () => { await open(p, U('models', '&tab=equipment&eqtab=compare')); await w(p, 3000); await shot(p, '21-schedule-vs-model-no-confirmed-mappings'); });
await step('22', async () => {
  await open(p, U('models', '&tab=equipment&eqtab=compare', 'harbourview-clinic-equipment')); await w(p, 3000);
  if (KIND === 'after') { await p.locator('[data-eqshow]').click(); await p.waitForFunction(() => (window.__piViewer?.highlightCount?.() ?? 0) > 0, null, { timeout: 90000 }).catch(() => {}); await w(p, 2500); }
  await shot(p, '22-schedule-vs-model-confirmed-mappings');
});
await step('23', async () => {
  if (KIND === 'after') { await open(p, U('models', '&tab=equipment&eqtab=register', 'harbourview-clinic-equipment')); await p.locator('[data-eqmap]').click(); await w(p, 2000); }
  else { await open(p, U('models', '&tab=equipment&eqtab=sources', 'harbourview-clinic-equipment')); await w(p, 2000); }
  await shot(p, '23-equipment-mapping-access');
});
await step('24', async () => {
  await open(p, U('bim-quality', '&sub=findings'));
  if (KIND === 'after') { await p.locator('[data-hist="superseded"]').first().click(); await w(p, 400); }
  await clickRow(p, 'WI-auditFinding-AF-007');
  if (KIND === 'after') { await p.locator('[data-mmore]').click(); await p.locator('.im-menu button', { hasText: 'Ask the Twin' }).click(); }
  else { await p.locator('[data-ask="toggle"]').click(); }
  await p.waitForSelector('.ask-input, [data-ask="input"], textarea', { timeout: 20000 });
  const input = p.locator('[data-ask="input"], .ask-input textarea, .ask textarea').first();
  await input.fill('Why is this finding superseded?'); await input.press('Enter');
  await p.waitForFunction(() => { const t = window.__piAsk?.turns?.() ?? []; return t.length && (t.at(-1).answer || t.at(-1).error); }, null, { timeout: 60000 }).catch(() => {});
  await w(p, 1500); await shot(p, '24-ask-the-twin-contextual');
});
await p.context().close();
for (const [W, H] of [[1920, 1080], [1366, 768]]) {
  const q = await page({ width: W, height: H });
  for (const [n, url] of [['my-workspace', U('workspace')], ['bim-quality', U('bim-quality', '&sub=findings')], ['coordination', U('coordination', '&sub=findings')], ['model-deliverables', U('delivery', '&sub=models')]]) await step(`res ${W} ${n}`, async () => { await open(q, url); await q.screenshot({ path: `${OUT}/res-${W}x${H}-${n}.png` }); });
  await q.context().close();
}

if (VIDEO && KIND === 'after') {
  mkdirSync(VID, { recursive: true });
  const rec = async (name, fn) => {
    const v = await page({ video: true });
    await step(`video ${name}`, () => fn(v));
    const c = v.context(); await v.close(); await c.close();
    const f = readdirSync(`${VID}/tmp`).find(x => x.endsWith('.webm')); if (f) renameSync(`${VID}/tmp/${f}`, `${VID}/${name}.webm`);
    rmSync(`${VID}/tmp`, { recursive: true, force: true });
  };
  await rec('1-bim-quality-and-coordination', async v => {
    await open(v, U('bim-quality', '&sub=findings')); await w(v, 1500);
    await v.locator('[data-hist="superseded"]').first().click(); await w(v, 1200); await clickRow(v, 'WI-auditFinding-AF-007'); await w(v, 2500);
    for (const t of ['evidence', 'affacts']) { await v.locator(`.im-tabs [data-wstab="${t}"]`).click().catch(() => {}); await w(v, 1200); }
    await close(v);
    await v.locator('.hub-tabs [data-hubtab="results"]').click(); await ready(v); await w(v, 1500);
    await open(v, U('bim-quality', '&sub=results', RQ)); await w(v, 1200);
    await v.locator('tr[data-result]').first().click(); await w(v, 3000); await close(v);
    await open(v, U('coordination', '&sub=findings')); await w(v, 1500);
    await v.locator('[data-hist="superseded"]').first().click(); await w(v, 800); await clickRow(v, 'WI-issue-CL-042'); await w(v, 2500); await close(v);
    await open(v, U('coordination', '&sub=findings', 'riverside-vtt')); await clickRow(v, 'WI-issue-CL-042');
    await v.locator('.im-tabs [data-wstab="model"]').click(); await v.waitForFunction(() => (window.__piViewer?.highlightCount?.() ?? 0) > 0, null, { timeout: 90000 }).catch(() => {}); await w(v, 3000);
    await close(v);
  });
  await rec('2-model-deliverables-cross-screen', async v => {
    await open(v, U('workspace')); await w(v, 1500);
    await clickRow(v, 'WI-deliverable-DEL-025'); await w(v, 1500);
    await v.locator('.im-tabs [data-wstab="acceptance"]').click(); await w(v, 2500);
    await v.locator('.im [data-goto="model-quality"]').first().click(); await ready(v); await w(v, 2000);
    await v.locator('.im-return [data-ret]').click().catch(() => {}); await ready(v); await w(v, 2000);
    await open(v, U('delivery', '&sub=models')); await w(v, 1200); await clickRow(v, 'WI-deliverable-DEL-026'); await w(v, 2000); await close(v);
    await v.locator('[data-hubtab="status"]').click(); await ready(v); await w(v, 2000);
  });
  await rec('3-federated-model-and-equipment', async v => {
    await open(v, U('models', '&tab=model'));
    await v.waitForFunction(() => (window.__piViewer?.models?.()?.size ?? 0) > 0, null, { timeout: 120000 }).catch(() => {}); await w(v, 5000);
    await open(v, U('models', '&tab=equipment&eqtab=register', 'harbourview-clinic-equipment')); await w(v, 1500);
    for (let i = 0; i < 2; i++) for (const t of ['gaps', 'compare', 'register']) { await v.locator(`[data-eqtab="${t}"]`).click(); await w(v, 900); }
    await v.locator('[data-eqtab="compare"]').click(); await w(v, 1200);
    await v.locator('[data-eqshow]').first().click().catch(() => {}); await w(v, 5000);
    await open(v, U('models', '&tab=equipment&eqtab=compare')); await w(v, 2500);
  });
}
await b.close();
console.log('page errors:', errs.length ? errs : 'none');
console.log('skipped steps:', skipped.length ? skipped : 'none');
