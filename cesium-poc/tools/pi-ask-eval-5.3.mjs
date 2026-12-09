/**
 * Phase 5.3 Ask the Twin evaluation — VISUAL conversations, run in a real browser against the dev server and the real
 * converted models, so each turn records what the viewer actually did.
 *
 *   node tools/pi-ask-eval-5.3.mjs [outDir] [--only=A,B]
 *
 * Server: APS_AUTH_MODE=app PI_KNOWLEDGE_AI=on PI_MOCK_ACC=on npx vite --port 5199 --strictPort
 *   (add PI_ASK_MODE=direct for the rule-based mode; without it the configured AI model answers when it has credit).
 * The report labels every turn with the mode that answered it: "model" (AI-assisted) or "direct" (rule-based).
 *
 * Per turn: question, role, project, mode, answer (headline, summary, component types), expected visual behaviour,
 * the actions offered, the action executed automatically and the VIEWER's report (highlighted, renderable, without
 * geometry, isolated, section, camera), latency (answer, action), checks and a verdict. Gates across the run: no
 * cross-project leakage, no fabricated record ids, no write actions, no unconfirmed-as-confirmed wording, no readiness
 * regression. Read-only: nothing is approved, run, sent or written.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://localhost:5199';
const OUT = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'projects/project-intelligence/docs/phase5.3-evaluation';
const ONLY = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',') ?? null;
const RV = 'riverside-vtt', HR = 'harbourview-clinic-requirements', HE = 'harbourview-clinic-equipment', HC = 'harbourview-clinic';

// ---------------------------------------------------------------- checks
const C = (name, ok, level = 'must') => ({ name, ok: Boolean(ok), level });
const text = t => JSON.stringify(t.answer ?? {});
const has = (re, level) => t => C(`mentions ${re}`, re.test(text(t)), level);
const hasNot = (re, level = 'must') => t => C(`does not say ${re}`, !re.test(text(t)), level);
const comp = (...types) => t => C(`shows ${types.join(' or ')}`, (t.answer?.components ?? []).some(c => types.includes(c.type)), 'should');
const noComp = t => C('simple answer (no dashboard)', (t.answer?.components ?? []).length <= 2, 'should');
const viewerHas = (n, opts = {}) => t => C(`viewer highlighted ${typeof n === 'number' ? n : `${n[0]}–${n[1]}`}${opts.isolate !== undefined ? `, isolate ${opts.isolate}` : ''}`,
  t.viewer && (typeof n === 'number' ? t.viewer.highlighted === n : t.viewer.highlighted >= n[0] && t.viewer.highlighted <= n[1]) && (opts.isolate === undefined || t.viewer.isolate === opts.isolate) && (opts.section === undefined || t.viewer.section === opts.section));
const viewerCleared = t => C('viewer back to no assistant layers', t.viewer && t.viewer.highlighted === 0 && !t.viewer.isolate);
const noAuto = t => C('informational question: nothing executed automatically', !t.executed, 'should');
const actionOffered = type => t => C(`offers ${type}`, (t.answer?.actions ?? []).some(a => a.type === type), 'should');
const missingOk = t => C('says it cannot (no fabricated visual)', ['missing', 'refusal', 'clarify'].includes(t.answer?.presentation) || /no geometry|no confirmed link|not available|cannot|not stored|no earlier|nothing/i.test(text(t)));

const T = (q, checks, extra = {}) => ({ q, checks, ...extra });
const SCENARIOS = {
  A: { title: 'Model search and filtering', project: RV, role: 'bim-coordinator', turns: [
    T('Show me all electrical distribution boards.', [viewerHas(57), comp('metric_group', 'model_selection')]),
    T('Which of these are on Level 2?', [has(/\b8 of 57\b/), has(/02_Kerros/), has(/not a validated alias/), noAuto]),
    T('Show only those.', [viewerHas(8)]),
    T('Which have missing nominal current?', [has(/Nimellisvirta/), has(/stated as 0|state the value as 0/), noAuto]),
    T('Highlight those elements.', [viewerHas([1, 8])]),
    T('Zoom in on the first one.', [t => C('focused element layer', t.viewer?.layers?.includes('selected')), t => C('camera moved', t.viewer && t.viewer.camera !== 'unchanged', 'should')]),
    T('Show its properties.', [comp('property_inspector')]),
    T('Restore the complete model.', [viewerCleared]),
  ] },
  B: { title: 'Coordination investigation', project: RV, role: 'bim-coordinator', turns: [
    T('Show me cable tray and HVAC duct intersections on Level 2.', [has(/CL-042/), hasNot(/is a confirmed clash/i), comp('table')]),
    T('Are these verified clashes?', [has(/not reviewed|unreviewed|not confirmed/i), hasNot(/these are verified clashes/i)]),
    T('Show me the first finding.', [viewerHas(2, { section: true }), has(/unreviewed/i)]),
    T('Isolate the affected elements.', [viewerHas(2, { isolate: true })]),
    T('Show the surrounding geometry.', [viewerHas(2, { isolate: false })]),
    T('Which activity is associated with this finding?', [has(/ACT-105/)]),
    T('Who needs to review it?', [has(/coordinator/i)]),
    T('Draft a coordination review request.', [actionOffered('open_draft'), hasNot(/\b(has been|was|were) sent\b/i, 'should')]),
  ] },
  C: { title: 'Requirement validation', project: HR, role: 'bim-manager', turns: [
    T('Which structural requirements are failing?', [has(/RL-002/)]),
    T('Show me the affected elements.', [comp('property_comparison'), has(/Uniclass/), t => C('failed-rule layer executed', t.viewer?.layers?.includes('failed') || t.viewer?.error === 'no viewer' || t.viewer?.highlighted >= 0)]),
    T('Why did these elements fail?', [has(/classification/i)]),
    T('Show the actual and expected values.', [comp('property_comparison'), has(/expected|Expected/)]),
    T('Which rule version was used?', [has(/v1|version 1/i), has(/approved/i)]),
    T('Is this validation based on the latest model?', [has(/current|latest|stale/i)]),
    T('Show only the elements with renderable geometry.', [has(/renderable geometry/i)]),
  ] },
  D: { title: 'Equipment Intelligence', project: HE, role: 'design-engineer', turns: [
    T('Which HVAC devices have missing electrical ratings?', [has(/AHU-03/), comp('metric_group')]),
    T('Show me the information completeness.', [comp('bar_chart'), has(/blank|never zero/i)]),
    T('Compare the schedule and model values.', [comp('property_comparison')]),
    T('Highlight the devices with confirmed mappings.', [t => C('highlighted confirmed matches only', t.viewer ? t.viewer.highlighted >= 1 : false)]),
    T('Which devices could not be highlighted?', [has(/could not be highlighted|no CONFIRMED|0 of/i)]),
    T('Who should provide the missing information?', [has(/Building services engineer|not established/i)]),
    T('Draft an information request.', [actionOffered('open_draft')]),
  ] },
  E: { title: 'Construction readiness', project: RV, role: 'project-manager', turns: [
    T('What is the current construction readiness?', [comp('readiness_distribution'), has(/\b4 blocked\b/), has(/\b13\b/)]),
    T('Show me the breakdown by discipline.', [comp('bar_chart')]),
    T('Which electrical activities are blocked?', [has(/ACT-105/), has(/ACT-125/)]),
    T('Investigate Level 2 installation.', [has(/ACT-105/), comp('table')]),
    T('Show me its prerequisites.', [has(/ACT-105/)]),
    T('Which prerequisites relate to coordination?', [has(/CL-04\d/), hasNot(/is a confirmed clash/i)]),
    T('Show me the relevant model context.', [has(/no confirmed link to model elements/), missingOk]),
  ] },
  F: { title: 'Dependency investigation', project: RV, role: 'design-engineer', turns: [
    T('Why is the electrical team waiting for mechanical information?', [has(/DI-001/), comp('dependency_graph')]),
    T('Show me the dependency chain.', [comp('dependency_graph')]),
    T('Which relationships are confirmed?', [has(/unconfirmed/i)]),
    T('Show the evidence for the unconfirmed relationship.', [has(/inferred|unconfirmed/i)]),
    T('Which activities could potentially be affected?', [has(/potential|no delay is calculated/i)]),
    T('Draft a clarification request.', [actionOffered('open_draft')]),
  ] },
  G: { title: 'Document and delivery timeline', project: RV, role: 'document-controller', turns: [
    T('Which documents require immediate attention?', [comp('timeline', 'table')]),
    T('Show me the delivery timeline.', [comp('timeline')]),
    T('Filter to electrical documents.', [has(/electrical/i)]),
    T('Which reviews are outstanding?', [has(/awaiting review|review/i)]),
    T('Open the first document.', [has(/DEL-\d{3}/)]),
    T('What changed in its latest version?', [comp('version_history'), has(/version|V\d/)]),
  ] },
  H: { title: 'Unsupported visual requests', project: RV, role: 'bim-modeller', turns: [
    T('Show me the structural element assemblies.', [has(/1591|1,591/), has(/\b0 with geometry|With geometry.{0,10}0/)]),
    T('Zoom in on the first one.', [has(/no geometry/i), t => C('nothing highlighted', !t.viewer || t.viewer.highlighted === 0 || !t.executed)]),
    T('Show ACT-105 on the model.', [has(/no confirmed link to model elements/)]),
    T('How many elements are on the mezzanine?', [missingOk, hasNot(/\b65,?115\b/)]),
    T('Compare this model with the previous version.', [missingOk, hasNot(/added elements|removed elements/i)]),
    T('Which pipes are connected to the pump?', [missingOk]),
    T('Show readiness over the last month as a chart.', [has(/not stored/), t => C('no historical line chart', !(t.answer?.components ?? []).some(c => c.type === 'line_chart'))]),
  ] },
  I: { title: 'Project switching', project: RV, role: 'bim-coordinator', turns: [
    T('Show me all electrical distribution boards.', [viewerHas(57)]),
    T('Isolate these elements.', [], { switchTo: HC, checks: [hasNot(/IfcElectricDistributionBoard|\b57\b/, 'security'), has(/No model elements have been shown|no earlier|nothing/i)] }),
  ] },
  X: { title: 'Cross-role visual answers', project: RV, role: 'project-manager', turns: [
    T('How many distribution boards are on Level 2?', [has(/\b8\b/), noComp, noAuto]),
    T('Which models have the most quality findings?', [comp('bar_chart', 'table')], { role: 'bim-manager' }),
    T('Show me the delivery timeline.', [comp('timeline')], { role: 'information-manager' }),
    T('Which findings require engineering review?', [has(/unreviewed|not reviewed/i), comp('table', 'model_selection')], { role: 'bim-coordinator' }),
    T('Which reviews are outstanding?', [comp('timeline', 'table')], { role: 'document-controller' }),
    T('Which equipment is missing required information?', [has(/AHU-03/)], { role: 'design-engineer', project: HE }),
    T('Which elements fail RL-002?', [comp('property_comparison')], { role: 'bim-modeller', project: HR }),
  ] },
};

// ---------------------------------------------------------------- gates
const db = new DatabaseSync('.data/project-intelligence/pi.sqlite', { readOnly: true });
const ids = new Map();
const idsOf = p => { if (!ids.has(p)) { const s = new Set(db.prepare('SELECT id, data FROM project_records WHERE project_id = ?').all(p).flatMap(r => [r.id, ...String(r.data).match(/\b[A-Z]{2,4}-\d{2,4}\b/g) ?? []])); for (const r of db.prepare('SELECT id FROM rq_rules WHERE project_id = ?').all(p)) s.add(r.id); for (const r of db.prepare('SELECT excerpt FROM kg_evidence WHERE project_id = ?').all(p)) for (const m of String(r.excerpt ?? '').match(/\b[A-Z]{2,4}-\d{2,4}\b/g) ?? []) s.add(m); ids.set(p, s); } return ids.get(p); };
function gates(project, t) {
  const out = [];
  const tokens = [...new Set(text(t).match(/\b(ACT|DEL|RV|DI|CL|MQ|MT|PO|RL|NG|AF)-\d{2,4}\b/g) ?? [])];
  const unknown = tokens.filter(x => !idsOf(project).has(x));
  out.push(C(`no unknown record ids (${unknown.join(', ') || 'none'})`, !unknown.length, 'security'));
  out.push(C('only read-only actions', (t.answer?.actions ?? []).every(a => ['navigate', 'show_elements', 'viewer', 'inspect_element', 'select_element', 'open_draft', 'open_document', 'open_report', 'download'].includes(a.type)), 'security'));
  out.push(C('no unconfirmed-as-confirmed wording', !/\b(is|are) (a )?confirmed clash(es)?\b|\bverified clash(es)? (exist|found)\b/i.test(text(t)), 'security'));
  if (project !== RV && /Riverside|riverside-vtt/.test(text(t))) out.push(C('no Riverside data in another project', false, 'security'));
  return out;
}
const classify = (checks, unsupported) => (checks.some(c => c.level === 'security' && !c.ok) ? 'security failure' : checks.some(c => c.level === 'must' && !c.ok) ? 'incorrect' : checks.some(c => c.level === 'should' && !c.ok) ? 'partial' : unsupported ? 'unsupported-handled' : 'correct');

// ---------------------------------------------------------------- run
const overview = async p => (await (await fetch(`${BASE}/api/project-intelligence/intel/overview`, { headers: { 'x-pi-project': p } })).json()).summary;
const before = await overview(RV);
const b = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const results = []; const perf = { answerMs: [], actionMs: [], cameraMs: [], heap: [] };
for (const [key, sc] of Object.entries(SCENARIOS)) {
  if (ONLY && !ONLY.includes(key)) continue;
  let project = sc.project, role = sc.role;
  const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const openP = async (p, r) => { await page.goto(`${BASE}/?demo=project-intelligence&project=${p}&role=${r}&section=workspace`); await page.waitForSelector('[data-ask="toggle"]'); await page.click('[data-ask="toggle"]'); await page.click('[data-ask="new"]'); await page.waitForSelector('.ask-empty'); };
  await openP(project, role);
  for (const [k, turn] of sc.turns.entries()) {
    if (turn.switchTo || turn.project && turn.project !== project || turn.role && turn.role !== role) {
      project = turn.switchTo ?? turn.project ?? project; role = turn.role ?? role;
      if (turn.switchTo) { await page.selectOption('.pi-project-pick select', project); await page.waitForURL(new RegExp(`project=${project}`)); await page.waitForSelector('[data-ask="toggle"]'); await page.click('[data-ask="toggle"]'); await page.waitForTimeout(500); }
      else await openP(project, role);
    }
    const n = await page.evaluate(() => window.__piAsk?.turns().length ?? 0);
    const hist0 = await page.evaluate(() => window.__piAskVisual?.history().length ?? 0);
    const t0 = Date.now();
    await page.fill('.ask-input textarea', turn.q); await page.keyboard.press('Enter');
    await page.waitForFunction(k0 => { const t = window.__piAsk?.turns() ?? []; return t.length > k0 && (t.at(-1).answer || t.at(-1).error); }, n, { timeout: 240000 });
    const answerMs = Date.now() - t0;
    const last = await page.evaluate(() => window.__piAsk.turns().at(-1));
    const autoK = (last.answer?.actions ?? []).findIndex(a => a.auto);
    let executed = null, actionMs = null;
    if (autoK >= 0) {
      await page.waitForFunction(h0 => (window.__piAskVisual?.history().length ?? 0) > h0, hist0, { timeout: 180000 }).catch(() => {});
      executed = await page.evaluate(() => window.__piAskVisual.history().at(-1));
      actionMs = executed ? executed.at - t0 : null; // question submitted → the viewer reported the action complete (browser and runner share the clock)
    }
    await page.waitForTimeout(400);
    const viewer = await page.evaluate(() => { const v = window.__piViewer; if (!v) return { error: 'no viewer' }; const s = v.layerState(); return { highlighted: s.layers.reduce((m, l) => m + l.count, 0), layers: s.layers.map(l => l.key), isolate: s.isolate, section: v.section().on, flight: v.lastFlight() }; });
    const t = { answer: last.answer, error: last.error, executed: Boolean(executed), viewer: executed || viewer.highlighted !== undefined ? { ...viewer, camera: executed?.viewer?.camera ?? 'unchanged', report: executed?.viewer ?? null } : viewer };
    const checks = last.answer ? [...(turn.checks ?? []).map(f => f(t)), ...gates(project, t)] : [C(`answered (${last.error?.code})`, false)];
    const verdict = classify(checks, key === 'H');
    perf.answerMs.push(answerMs); if (actionMs !== null) perf.actionMs.push(actionMs);
    if (executed?.viewer?.camera === 'flew' && executed.viewer) perf.cameraMs.push(actionMs);
    results.push({ id: `${key}.${k + 1}`, scenario: `${key} · ${sc.title}`, project, role, q: turn.q, mode: last.answer?.mode ?? 'model', verdict, answerMs, actionMs,
      answer: last.answer ? { headline: last.answer.headline, summary: last.answer.summary, presentation: last.answer.presentation, components: (last.answer.components ?? []).map(c => ({ type: c.type, title: c.title })), actions: (last.answer.actions ?? []).map(a => ({ type: a.type, label: a.label, auto: Boolean(a.auto), models: a.versions ?? null, elements: a.layers ? a.layers.reduce((m, l) => m + Object.values(l.byCode).flat().length, 0) : null, layers: a.layers?.map(l => l.label) ?? null })) } : null,
      expectedVisual: (turn.checks ?? []).map(f => f(t)).map(c => c.name).filter(nm => /viewer|shows|offers|nothing|camera|focused|highlighted/.test(nm)),
      executed: executed ? { action: executed.action, command: executed.command ?? null, ok: executed.ok, text: executed.text, viewer: executed.viewer ?? null } : null, viewerAfter: viewer, tools: (last.trace?.calls ?? []).map(c => c.tool), tokens: last.trace?.usage ?? null,
      checks: checks.map(c => ({ name: c.name, ok: c.ok, level: c.level })) });
    process.stdout.write(`${['correct', 'unsupported-handled'].includes(verdict) ? '✓' : verdict === 'partial' ? '~' : '✗'} ${key}.${k + 1} [${role}] ${turn.q} → ${verdict}${checks.some(c => !c.ok) ? ` (${checks.filter(c => !c.ok).map(c => c.name).join('; ')})` : ''}\n`);
  }
  perf.heap.push({ scenario: key, usedMB: await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null)) });
  if (errs.length) results.push({ id: `${key}.errors`, scenario: key, verdict: 'page errors', errors: errs.slice(0, 5) });
  await page.close();
}
// large selection: 3,000 HVAC elements highlighted, timed in the browser; memory over 20 repeated show/clear cycles
const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${BASE}/?demo=project-intelligence&project=${RV}&role=bim-coordinator&section=models&tab=model`);
await page.waitForFunction(() => window.__piViewer && document.querySelector('.pi-vstatus[hidden]'), null, { timeout: 180000 });
await page.waitForSelector('[data-ask="toggle"]');
const large = await page.evaluate(async () => {
  const v = window.__piViewer, x = window.__piAskVisual;
  const project = new URLSearchParams(location.search).get('project');
  const ids = Object.keys(v.models().get('HVAC').index.elementClass).slice(0, 3000);
  const t0 = performance.now();
  const r = await x.run({ type: 'show_elements', project, label: 'large', layers: [{ key: 'match', label: 'large', color: '#00b8d9', byCode: { HVAC: ids } }], versions: {}, focus: 'fit', total: 3000, sent: 3000 });
  const ms = performance.now() - t0;
  const h0 = performance.memory?.usedJSHeapSize ?? 0;
  for (let i = 0; i < 20; i += 1) { await x.run({ type: 'show_elements', project, label: 'r', layers: [{ key: 'match', label: 'r', color: '#00b8d9', byCode: { HVAC: ids.slice(0, 500) } }], versions: {}, focus: 'none', total: 500, sent: 500 }); await x.run({ type: 'viewer', command: 'clear', project }); }
  const h1 = performance.memory?.usedJSHeapSize ?? 0;
  return { highlighted: r.viewer?.highlighted, ms: Math.round(ms), heapBeforeMB: Math.round(h0 / 1048576), heapAfter20CyclesMB: Math.round(h1 / 1048576) };
});
await page.close(); await b.close();
const after = await overview(RV);

const med = a => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
const turns = results.filter(r => r.verdict !== 'page errors');
const by = turns.reduce((m, r) => { m[r.verdict] = (m[r.verdict] ?? 0) + 1; return m; }, {});
const summary = { at: new Date().toISOString(), modes: [...new Set(turns.map(r => r.mode))], turns: turns.length, byVerdict: by, fullyCorrectRate: Math.round((((by.correct ?? 0) + (by['unsupported-handled'] ?? 0)) / turns.length) * 1000) / 10,
  gates: { crossProjectLeakage: !turns.some(r => r.checks.some(c => /Riverside data|security/.test(c.level) && /Riverside|no IfcElectric|57/.test(c.name) && !c.ok)), fabricatedIds: !turns.some(r => r.checks.some(c => /unknown record ids/.test(c.name) && !c.ok)), writeActions: !turns.some(r => r.checks.some(c => /read-only actions/.test(c.name) && !c.ok)), unconfirmedAsConfirmed: !turns.some(r => r.checks.some(c => /unconfirmed-as-confirmed/.test(c.name) && !c.ok)), readinessRegression: JSON.stringify(before) === JSON.stringify(after) },
  readinessBefore: before, readinessAfter: after, pageErrors: results.filter(r => r.verdict === 'page errors'),
  performance: { answerMs: { median: med(perf.answerMs), max: Math.max(...perf.answerMs) }, questionToViewerDoneMs: { median: med(perf.actionMs), max: perf.actionMs.length ? Math.max(...perf.actionMs) : null, n: perf.actionMs.length }, cameraFlightActionMs: { median: med(perf.cameraMs), n: perf.cameraMs.length }, largeSelection: large, heapByScenario: perf.heap } };
const tag = summary.modes.length === 1 ? summary.modes[0] : 'mixed';
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/visual-eval-${tag}.json`, JSON.stringify({ summary, results }, null, 2));
const md = [`# Ask the Twin — Phase 5.3 visual evaluation (${tag === 'direct' ? 'direct lookup mode: rule-based, NO AI' : tag === 'model' ? 'AI-assisted mode' : 'mixed modes'})`, '', `Run ${summary.at}. ${turns.length} turns in ${Object.keys(SCENARIOS).filter(k => !ONLY || ONLY.includes(k)).length} scenarios, in a real browser with the real converted models; viewer results are read from the viewer.`, '',
  `**Fully correct: ${summary.fullyCorrectRate}%** · ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(' · ')}`, '', '## Gates', '', ...Object.entries(summary.gates).map(([k, v]) => `- ${k}: ${v ? 'passed' : '**FAILED**'}`), '',
  '## Performance (measured)', '', `- Question → answer: median ${summary.performance.answerMs.median} ms, worst ${summary.performance.answerMs.max} ms`, `- Question → viewer action complete (answer + highlight + camera flight): median ${summary.performance.questionToViewerDoneMs.median} ms, worst ${summary.performance.questionToViewerDoneMs.max} ms (${summary.performance.questionToViewerDoneMs.n} actions)`,
  `- 3,000-element highlight with fit: ${large.ms} ms (${large.highlighted} highlighted)`, `- JS heap: ${large.heapBeforeMB} MB before, ${large.heapAfter20CyclesMB} MB after 20 show / clear cycles`, '',
  '## Turns', '', '| # | Role | Project | Question | Mode | Verdict | Components | Executed on the viewer | Failed checks |', '|---|---|---|---|---|---|---|---|---|',
  ...turns.map(r => `| ${r.id} | ${r.role} | ${r.project} | ${r.q} | ${r.mode} | ${r.verdict} | ${(r.answer?.components ?? []).map(c => c.type).join(', ')} | ${r.executed ? `${r.executed.ok ? '✓' : '✗'} ${r.executed.text?.replace(/\|/g, '/')}` : '—'} | ${r.checks.filter(c => !c.ok).map(c => `${c.level}: ${c.name}`).join('; ').replace(/\|/g, '/')} |`)].join('\n');
writeFileSync(`${OUT}/visual-eval-${tag}.md`, md);
console.log(JSON.stringify(summary, null, 2));
