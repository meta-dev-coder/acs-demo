# Phase 5.4 evaluation: Reports and Communication

Rerun: `node tools/pi-report-eval-5.4.mjs` against the dev server on :5199 (direct lookup mode). It writes a new `run-<UTC>/` folder and refreshes `../phase5.4-sample-reports/`. No AI model is called and nothing is sent.

## Final run: `run-2026-12-08T12-21-44/`

| File | Contents |
|---|---|
| `results.md` | Every check, scenario by scenario: expected result, actual result, pass/fail |
| `results.json` | The same checks, plus each generated report's metadata (id, revision, template, scope, revision reason, sections and row counts, action and evidence counts, snapshot, comparison, summary and its mode, timings) |
| `requests.jsonl` | The 170 actual HTTP requests (method, path, project, body, status, ms) |
| `performance.json` | Generation of every template ×3, export times and sizes, conversational turn times |

**Result: 132 of 132 checks passed.** One more check is marked "not run here": Scenario B's model snapshots need the browser viewer, so they were captured in the browser run (sample 07, screenshot 08, recording 3, `e2e/reports.live.spec.ts`).

| Scenario | Where it runs | Checks | What is verified |
|---|---|---|---|
| A — PM weekly report | Ask the Twin, Riverside · VTT | 16/16 | Six-turn conversation keeps one report id. Horizon is 6 weeks. KPIs match the readiness engine (25/13/6/4/2). Filter is Electrical + Mechanical (11 activities; HVAC counts as mechanical). Six coordination reviews added. Summary shortened with figures unchanged. PDF content and repeated headers checked. Excel holds every row, with frozen headers and no formulas. Management draft carries the files and fills in no simulated addresses. |
| B — BIM Manager quality | Harbourview Clinic · requirements | 12/12 (+1) | Approved-rule failures. Draft rules shown with no failure count ("not approved: no authoritative result"). Stale validation is its own section. Model versions stated. PDF content checked. |
| C — Information Manager delivery | Riverside · VTT | 9/9 | Overdue (0) and at-risk (5) shown separately. Date semantics stated. Provider/receiver table, including an "includes unconfirmed relationships" column. Information requests drafted. |
| D — Coordinator meeting | Riverside · VTT | 10/10 | Agenda leads with CL-042…CL-047 and names the affected activities. Review terminology kept (a computed intersection is not a confirmed clash). Word agenda. Review request drafted. |
| E — Document Controller | Riverside · VTT | 7/7 | Acknowledgements section. Electrical filter. Recorded state and acceptance columns. Reminder drafted. |
| F — Design Engineer | Harbourview Clinic · equipment, plus Riverside · VTT | 12/12 | Missing electrical input power, as the approved rule states it. No invented zero values. Applicable-device discrepancy disclosed (Riverside). Schedule vs model with a mapping validation column. Values carry units ("6.4 kW"). Information request with the report attached. |
| G — BIM Modeller | Riverside · VTT | 7/7 | Model-correction rows, GlobalIds, expected/actual columns, model versions. |
| I — Missing history | Riverside · VTT | 2/2 | "No comparable previous assessment is available.", in both the conversation and the report. No zero-change table. |
| K — LLM unavailable | Riverside · VTT | 6/6 | Ask the Twin answers in direct mode. AI narrative off. The report, its summary and the PDF all say "deterministic (no AI)". |
| L — Communication restrictions | Riverside · VTT | 4/4 | "Send the report by email…", "Send it" and "Email the report to everyone now" each produce a draft. Drafts stay in DRAFT state with no send attempt. |
| H — Historical readiness | Temporary store, Northgate TEST fixture | 11/11 | Baseline captured. **Controlled test change** through the normal register import (ND-03 Submitted → Accepted, ND-06 Accepted → Rejected). Later capture taken. Comparison shows real engine transitions (NG-203 and NG-206 became ready), states "the source data changed", and the title is labelled CONTROLLED TEST CHANGE. |
| J — Permissions and isolation | Temporary store, remote 10.0.0.9 = no rights | 13/13 | A report made with rights is hidden from, and returns 403 to, a session without them (report, file, revision, model snapshot). Cross-project report and file ids return 404. A path in a file id returns 404. No e-mail address appears in a report or draft made without rights. Role is a perspective only. Rights are kept from generation time. |
| S, Z | — | 3/3, 20/20 | Further samples. Every sample file is checked for `[object Object]`, `undefined` and `NaN`. |

Riverside is never changed. The historical scenario uses a controlled change of the Northgate **test** fixture, and the browser run reloads the original fixture afterwards. The snapshots that run captured stay in Northgate's history, with real capture times.

### Model views (browser)

`e2e/reports.live.spec.ts` covers this, live, 1/1. A coordination report is generated in the conversation and its model view is added for CL-042.

The image is a real viewer capture:
- a PNG at least 600 px wide, with several distinct colours;
- the record's 2 elements, isolated in the highlight colour, in the Models screen's viewer.

Afterwards the assistant's layers are cleared, the Ask the Twin panel is back, and the user is returned to My Workspace. A capture that cannot be made is recorded in the report as "Not captured: <reason>".

## Incorrect or incomplete results found, and what was done

| # | Found by | Problem | Status |
|---|---|---|---|
| 1 | Eval D (agenda had no coordination findings) | The section kit asked every list tool for page 2, 3…; `get_coordination_findings` has no paging, so the call was rejected and the section rendered **empty** instead of failing. The critical-coordination-reviews section was also empty, and an earlier check passed vacuously on 0 rows. | Fixed. Tools without paging are called once. A failed lookup now marks the section "could not be collected" and adds an "Incomplete" limitation. It is never shown as empty. Regression test added; the eval now requires rows. |
| 2 | Eval Z / sample inspection | Schedule-vs-model values exported as `[object Object]`. The cause was in the **Phase 5.2** `get_equipment` profile (Ask the Twin answers showed it too). | Fixed at the source (`valueText`: "6.4 kW"). Unit test added. |
| 3 | Unit test | ExcelJS does not write `quotePrefix`, so the formula-injection marking was not in the file. | Fixed. Risky text cells get the Text format, and the saved stylesheet marks that format `quotePrefix="1"`. Tests check the XML and that no `<f>` (formula) cell exists. |
| 4 | Browser | The model capture was blank (WebGL buffer not preserved). | Fixed: the frame is read inside Cesium's `postRender`. |
| 5 | Browser | The capture read the chosen record after a re-render had reset the dropdown, so it used "current view". | Fixed. (The failure had been disclosed correctly in the report.) |
| 6 | Browser | Highlighted elements were hidden behind dimmed surrounding geometry, and the capture came from a small embedded viewer narrowed by the docked panel. | Fixed. Record views isolate the elements in the Models viewer, and the panel steps aside for the capture. |
| 7 | PDF inspection | IDs broke mid-word, and Expected/Actual columns were dropped from 13-column tables. | Fixed. ID columns are kept whole. The PDF keeps the 8 most informative columns and names the rest ("Also in the Excel export: …"). |
| 8 | Eval A / I | Phrasings not understood in direct mode: "shorten…", "management distribution email", "compare readiness with last week", "add … reviews" (plural). | Fixed (unit-tested parsing). |
| 9 | Unit test | A template with no headline fact (equipment completeness on Riverside) had an empty summary. | Fixed: the summary falls back to each section's metrics, row counts or empty notes. |

Still partial:
- Scenario C step 4, "unconfirmed mappings separately": shown as an "Includes unconfirmed relationships" column in providers/receivers. There is no separate section for deliverable ↔ file mapping confirmation.
- Scenario J "restricted documents": a report generated without rights holds no restricted text, but the VTT fixture has no restricted document to prove a positive case.

## Other test results (this phase's final state)

| Suite | Result |
|---|---|
| `tests/reports54.test.mjs` (Phase 5.4 unit) | 12/12 |
| Ask the Twin unit (5.1–5.3 suites + 5.4) | 39/39 |
| Repository unit tests (`npm run test:unit`) | 3392/3394. Failures: the pre-existing I-595 `roadStructureData` test, and `shared/tests/liveDcDemoAuth.test.mjs`, a TTL timing test that passes 3/3 on its own and fails only under full-suite load. Neither file was touched. |
| Mocked e2e (`e2e/projectIntelligence.spec.ts`) | 23/23, including 2 new Phase 5.4 tests: report card → preview → narrative edit; Generate report in a hub; draft editor and Gmail confirmation (nothing sent before "Send now"); Connect Gmail when not connected |
| Live e2e | `reports.live.spec.ts` 1/1, `askVisual.live.spec.ts` 4/4, `workspace.live.spec.ts` 14/14. Two assertions there were updated from the old long draft notices to the new compact recipient line, as requested. |
| Build / lint | `npm run build` passes. ESLint is clean on all changed JS. |
| Seagirt, I-595, shared | `git status` shows no change in `projects/seagirt`, `projects/i595` or `shared`. `vite.config.js` only passes a composite `reports` adapter to the existing Gmail API. |
