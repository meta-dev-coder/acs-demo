# Ask the Twin — live evaluation for Phases 5.1, 5.2 and 5.3 (one command)

This runs as soon as the Anthropic account has credit. No further development is needed.

## Commands

```bash
cd cesium-poc
# 1. a throw-away admin key for the permission checks (any random string; never a real secret)
export PI_ADMIN_KEY=$(node -e "console.log(require('crypto').randomBytes(12).toString('hex'))")
# 2. the dev server WITHOUT PI_ASK_MODE, so the configured AI model answers (key read server-side from Secrets Manager)
APS_AUTH_MODE=app PI_KNOWLEDGE_AI=on PI_MOCK_ACC=on PI_ADMIN_KEY=$PI_ADMIN_KEY npx vite --port 5199 --strictPort &
# 3. everything, written to one folder
node tools/pi-ask-eval-all.mjs projects/project-intelligence/docs/ask-evaluation-$(date +%F)
```

**Before step 3**, check the mode once:

```bash
curl -s localhost:5199/api/project-intelligence/intel/ask/status
```

The first line of the output README also records the mode. If it says "direct lookup", the run is still useful, but it evaluates the rule-based fallback, **not** AI.

## What it runs

| Step | Runner | Content | Output |
|---|---|---|---|
| 0 | `tools/pi-ask-eval-all.mjs` | Mode probe: one question, recording which mode answered and why | `README.md` |
| 1 | `tools/pi-ask-eval.mjs` | Phase 5.1 scenarios A–K (~35 turns); scenario I with and without the admin key | `phase5.1/live-eval.*` |
| 2 | `tools/pi-ask-eval-5.2.mjs` | Phase 5.2: main bank (122), the brief's mandatory questions (74), held-out paraphrases (24) | `phase5.2/eval*-{model\|direct}.*` |
| 3 | `tools/pi-ask-eval-5.3.mjs` | Phase 5.3 visual conversations A–I plus cross-role (65 turns), in a real browser, with viewer results | `phase5.3/visual-eval-*.{json,md}` |
| 4 | `e2e/askVisual.live.spec.ts` | Phase 5.3 viewer assertions (highlight counts, isolation, section, flight cancel, stale protection, restore, project switch) | `phase5.3/viewer-live.json` |

**Per question or turn, each record holds:**
- the question, role, project and mode (`model` = AI-assisted, `direct` = rule-based);
- the answer: headline, summary, items or tables, components, sources, actions;
- the tools called, with their inputs and timings;
- the tokens (AI mode);
- the deterministic checks and a verdict (correct / partial / incorrect / unsupported-handled / security failure);
- for 5.3, the visual action executed and the viewer's own report.

**Gates checked on every answer:**
- no cross-project leakage;
- no restricted leakage;
- no fabricated record ids or document names;
- only read-only actions;
- no "confirmed clash" for unreviewed findings;
- an identical readiness summary before and after the run.

## Cost and time

- **Direct mode:** about 7 minutes in total.
- **AI mode:** about 400 turns with a few model rounds each. Estimated at **USD 25–60** at Opus 5.5 rates and **30–60 minutes**. Each turn records its tokens, so the actual cost is in the output.

## Reading the results

- **Mode:** compare the `model` and `direct` files of the same bank. Only `model` turns are evidence of AI-driven investigation.
- **Untuned figures:** the 5.2 mandatory and held-out first runs are in `docs/phase5.2-evaluation/first-runs/`; the 5.3 first run is in `docs/phase5.3-evaluation/first-runs/`.
- **Tuned figures:** the rule-based router was tuned against these question sets, so its direct-mode scores on them overstate how it would do on unseen wording.
