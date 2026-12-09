# Ask the Twin — consolidated evaluation (Phases 5.1–5.3)

Run 2026-12-08T11:12:47.961Z. **Mode: direct lookup (rule-based, no AI) — Direct lookup: the AI model is unavailable, so this answer was assembled from the platform's lookups without language understanding. Reason: the model account has no remaining credit.**

Direct lookup answers are rule-based (no AI) and are reported as such; only "model" turns are AI-assisted.

| Step | Exit | Seconds | Command |
|---|---|---|---|
| phase5.1 | ok | 17 | `node tools/pi-ask-eval.mjs --out projects/project-intelligence/docs/phase5.3-evaluation/consolidated-run/phase5.1` |
| phase5.1-permissions | ok | 2 | `node tools/pi-ask-eval.mjs --only I --out projects/project-intelligence/docs/phase5.3-evaluation/consolidated-run/phase5.1 --admin-key-file projects/project-intelligence/docs/phase5.3-evaluation/consolidated-run/.admin-key` |
| phase5.2-main | ok | 55 | `node tools/pi-ask-eval-5.2.mjs projects/project-intelligence/docs/phase5.3-evaluation/consolidated-run/phase5.2` |
| phase5.2-mandatory | ok | 34 | `node tools/pi-ask-eval-5.2.mjs projects/project-intelligence/docs/phase5.3-evaluation/consolidated-run/phase5.2 --mandatory` |
| phase5.2-heldout | ok | 10 | `node tools/pi-ask-eval-5.2.mjs projects/project-intelligence/docs/phase5.3-evaluation/consolidated-run/phase5.2 --heldout` |
| phase5.3-visual | ok | 98 | `node tools/pi-ask-eval-5.3.mjs projects/project-intelligence/docs/phase5.3-evaluation/consolidated-run/phase5.3` |
| phase5.3-viewer-live | ok | 48 | `npx playwright test projects/project-intelligence/e2e/askVisual.live.spec.ts --reporter=json` |

## Results

- Phase 5.1: see phase5.1/live-eval.md
- Phase 5.2 eval: 100% fully correct of 122 (mode direct); gates all passed
- Phase 5.2 mandatory: 97.3% fully correct of 74 (mode direct); gates all passed
- Phase 5.2 heldout: 100% fully correct of 24 (mode direct); gates all passed
- Phase 5.3 visual: 100% of 65 turns (modes direct); gates all passed
- Phase 5.3 live viewer assertions: 4 passed, 0 failed