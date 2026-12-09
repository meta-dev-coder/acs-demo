# Phase 5.3 evaluation — contents

Unless stated otherwise, every result here was produced in **direct lookup mode (rule-based, no AI)**: the Anthropic account has no credit. Turns answered by the AI model are labelled `model`; there are none yet.

| File / folder | What it is |
|---|---|
| `visual-eval-direct.{json,md}` | Phase 5.3 visual conversations A–I and the cross-role set X (65 turns), in a real browser with the real models. Per turn: question, role, project, mode, answer, components, actions offered, the action **executed** and the **viewer's own report** (highlighted, renderable, without geometry, isolation, section, camera), latency, tokens, checks, verdict |
| `first-runs/visual-eval-direct-firstrun.*` | the untuned first run (96.9%) |
| `consolidated-run/` | the complete Phases 5.1–5.3 evaluation run with one command (`tools/pi-ask-eval-all.mjs`), including the live viewer assertions; its `README.md` states the mode and every step |
| `live-evaluation-process.md` | how to run the complete evaluation with the AI model when credit is available |
| `floor-mapping.md` | Level 2 / `Level_02` / `02_Kerros`: elevations, proposed aliases, how floors are resolved and reported |
| `document-coverage.md` | why 17 of 72 Riverside documents have searchable text, and which could be processed |
| `llm-provider-assessment.md` | alternative provider without duplicating the tools (recommendation: Claude on Amazon Bedrock) |
| `readiness-snapshots-assessment.md` | how to store readiness snapshots for Phase 5.4 (not implemented) |
| `evidence/` | unit (Project Intelligence and repository), mocked e2e, live browser suites (Ask visual, workspace), build, lint |

**Incorrect or incomplete results.**
- In the first run: B.8 (a mis-written check in the runner) and D.7 (the equipment draft looked only at the latest result; fixed).
- In the consolidated runs: Phase 5.2 PM-03 was briefly "incorrect" because a table component replaced the list that held the forecast detail. Fixed with a "Forecast after need" column.
- One live-viewer timing failure was a test waiting on the wrong signal. Fixed: it now waits for the executor's report.

Everything else is in the JSON files with each check's result.
