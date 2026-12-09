/**
 * ONE command for the complete Ask the Twin evaluation (Phases 5.1, 5.2, 5.3), reusable without further development.
 *
 *   PI_ADMIN_KEY=<test key> node tools/pi-ask-eval-all.mjs [outDir] [--skip-live-viewer]
 *
 * Start the server first (same PI_ADMIN_KEY; WITHOUT PI_ASK_MODE so the configured AI model answers when it has credit):
 *   APS_AUTH_MODE=app PI_KNOWLEDGE_AI=on PI_MOCK_ACC=on PI_ADMIN_KEY=<test key> npx vite --port 5199 --strictPort
 *
 * Steps (each writes its own files under outDir, nothing is overwritten elsewhere):
 *   0. mode probe: asks one question and records which mode answered (AI model, or direct lookup and why)
 *   1. Phase 5.1 live scenarios A–K            tools/pi-ask-eval.mjs            → outDir/phase5.1/
 *   2. Phase 5.2 banks: main, mandatory, held-out tools/pi-ask-eval-5.2.mjs    → outDir/phase5.2/
 *   3. Phase 5.3 visual conversations A–I, X     tools/pi-ask-eval-5.3.mjs      → outDir/phase5.3/
 *   4. Phase 5.3 live viewer assertions          e2e/askVisual.live.spec.ts      → outDir/phase5.3/viewer-live.json
 * and outDir/README.md with every phase's result, the mode that produced it, and the commands used.
 *
 * Read-only throughout. With the AI model, the run costs model tokens (each turn records them).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv.slice(2).find(a => !a.startsWith('--')) ?? `projects/project-intelligence/docs/ask-evaluation-${new Date().toISOString().slice(0, 10)}`;
const KEY = process.env.PI_ADMIN_KEY ?? '';
const BASE = 'http://localhost:5199';
mkdirSync(OUT, { recursive: true });
const log = [];
const step = (name, cmd, args, env = {}) => {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  writeFileSync(join(OUT, `${name}.log`), `${r.stdout ?? ''}\n${r.stderr ?? ''}`);
  log.push({ name, status: r.status, seconds: Math.round((Date.now() - t0) / 1000), command: [cmd, ...args].join(' ') });
  process.stdout.write(`${r.status === 0 ? '✓' : '✗'} ${name} (${Math.round((Date.now() - t0) / 1000)} s)\n`);
};

// 0. which mode answers
const probe = await fetch(`${BASE}/api/project-intelligence/intel/ask`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-pi-project': 'riverside-vtt', 'x-pi-ask-session': crypto.randomUUID(), ...(KEY ? { 'x-pi-admin-key': KEY } : {}) },
  body: JSON.stringify({ question: 'How many deliverables are at risk?', context: { role: 'project-manager' } }) }).then(r => r.json()).catch(e => ({ error: e.message }));
const mode = probe.answer ? (probe.answer.mode === 'direct' ? `direct lookup (rule-based, no AI) — ${probe.answer.notice ?? ''}` : 'AI-assisted (model answered)') : `no answer: ${JSON.stringify(probe.error ?? probe).slice(0, 200)}`;
process.stdout.write(`mode: ${mode}\n`);

if (KEY) writeFileSync(join(OUT, '.admin-key'), KEY); // for the 5.1 permission scenario; removed at the end
step('phase5.1', 'node', ['tools/pi-ask-eval.mjs', '--out', join(OUT, 'phase5.1')]);
if (KEY) step('phase5.1-permissions', 'node', ['tools/pi-ask-eval.mjs', '--only', 'I', '--out', join(OUT, 'phase5.1'), '--admin-key-file', join(OUT, '.admin-key')]);
step('phase5.2-main', 'node', ['tools/pi-ask-eval-5.2.mjs', join(OUT, 'phase5.2')]);
step('phase5.2-mandatory', 'node', ['tools/pi-ask-eval-5.2.mjs', join(OUT, 'phase5.2'), '--mandatory']);
step('phase5.2-heldout', 'node', ['tools/pi-ask-eval-5.2.mjs', join(OUT, 'phase5.2'), '--heldout']);
step('phase5.3-visual', 'node', ['tools/pi-ask-eval-5.3.mjs', join(OUT, 'phase5.3')]);
if (!process.argv.includes('--skip-live-viewer')) step('phase5.3-viewer-live', 'npx', ['playwright', 'test', 'projects/project-intelligence/e2e/askVisual.live.spec.ts', '--reporter=json'], { PI_E2E_BASE: BASE, PLAYWRIGHT_JSON_OUTPUT_NAME: join(OUT, 'phase5.3', 'viewer-live.json') });
try { execFileSync('rm', ['-f', join(OUT, '.admin-key')]); } catch { /* none */ }

const read = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const s52 = n => read(join(OUT, 'phase5.2', n))?.summary;
const v53 = ['visual-eval-model.json', 'visual-eval-direct.json', 'visual-eval-mixed.json'].map(f => read(join(OUT, 'phase5.3', f))?.summary).find(Boolean);
const md = ['# Ask the Twin — consolidated evaluation (Phases 5.1–5.3)', '', `Run ${new Date().toISOString()}. **Mode: ${mode}**`, '', 'Direct lookup answers are rule-based (no AI) and are reported as such; only "model" turns are AI-assisted.', '',
  '| Step | Exit | Seconds | Command |', '|---|---|---|---|', ...log.map(l => `| ${l.name} | ${l.status === 0 ? 'ok' : `**${l.status}**`} | ${l.seconds} | \`${l.command}\` |`), '',
  '## Results', '',
  `- Phase 5.1: see phase5.1/live-eval.md${existsSync(join(OUT, 'phase5.1', 'live-eval.json')) ? '' : ' (not produced)'}`,
  ...['eval', 'eval-mandatory', 'eval-heldout'].map(n => { const s = s52(`${n}-model.json`) ?? s52(`${n}-direct.json`); return `- Phase 5.2 ${n.replace('eval-', '') || 'main'}: ${s ? `${s.fullyCorrectRate}% fully correct of ${s.questions} (mode ${s.mode}); gates ${Object.values(s.gates).every(Boolean) ? 'all passed' : 'FAILED'}` : 'not produced'}`; }),
  `- Phase 5.3 visual: ${v53 ? `${v53.fullyCorrectRate}% of ${v53.turns} turns (modes ${v53.modes.join(', ')}); gates ${Object.values(v53.gates).every(Boolean) ? 'all passed' : 'FAILED'}` : 'not produced'}`,
  `- Phase 5.3 live viewer assertions: ${(() => { const j = read(join(OUT, 'phase5.3', 'viewer-live.json')); return j ? `${j.stats?.expected ?? '?'} passed, ${j.stats?.unexpected ?? '?'} failed` : 'not run'; })()}`];
writeFileSync(join(OUT, 'README.md'), md.join('\n'));
console.log(`\nWritten ${join(OUT, 'README.md')}`);
