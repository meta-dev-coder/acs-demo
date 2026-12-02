# Seagirt Ask the Twin: conversational orchestration

Working document for turning Seagirt's Ask the Twin from rules-first question answering into a
conversational, tool-using assistant. It records the audit, the decisions, the design and a checklist
kept up to date as phases land. Status words: **done** (built and tested), **in progress**, **planned**.

## Decisions (2026-11-30)

| Question | Decision | Why |
|---|---|---|
| Where the tool loop runs | **The browser executes tools; the server holds the key, the system prompt, the tool list and the limits.** | Every Seagirt engine (electrical graph, outage session, spatial index, status, Select Area, map) runs in the page. Executing tools there reuses them unchanged. |
| Model | **Claude Sonnet 5** (`claude-sonnet-5`), configurable | Multi-step tool use and follow-up references. Same model as I-595. |
| Rules engine | Kept as a fast path for simple, unambiguous questions, and as the source of the tools' facts | Validated engines stay the source of facts; Claude chooses and explains. |

## Audit: confirmed root causes

Replayed in the browser against the current code (`ASK_BASELINE=<file> npx playwright test e2e/ifcSpatial.spec.ts -g "zz ask baseline"`,
rules only, test fixture model). The fixture has no ACC documents and no report server, so "documents could not be
retrieved" and "/reports NOT_FOUND" are fixture effects; everything else is the code's behaviour.

| # | Conversation | What happens | Root cause in code |
|---|---|---|---|
| 1 | "Prepare a transformer report" → "Send this report." | Second turn answers **"Which assets?"** | `parseReportFollowUp` (projects/seagirt/src/ifcSpatial/reportRequest.js) only knows "email/draft" phrasings. "Send this report" falls through to `parseReportRequest`, where `REPORT` matches "report" and `MAKE` matches "send", so it is read as a **new** report with no asset type (`needsTypes`). The previous report is never consulted. |
| 2 | Area selected → "Which assets are degraded in this area?" → "What needs to be fixed?" | First turn: none of 7 monitored assets degraded (correct). Second turn: a maintenance assessment of **all 16 assets in the area**, cables included | `askMaintenance` (networkTwin.js) takes `plan.target.kind === 'SCOPE'` with an area as "every asset inside the area" (`scopeAssets`). The previous turn's filter (degraded) and its (empty) result are not part of `conversationContext()`, so the follow-up loses the objective. |
| 3 | "Which machines are not working?" | **"I can't determine that from the current inventory."** | "machines" is not in `TYPE_WORDS` (projects/seagirt/src/seagirt/askSeagirt.js) and "not working" is not a status phrase in `askIntent.js`, so the engine returns `UNKNOWN` (networkTwin.js `resultView`). Claude's question reading is off unless `SEAGIRT_ASK_LLM=on`, and even then it only rewrites the sentence once. |
| 4 | "Is USS-1 supplying power to USS-2?" | Answers: physically connected, USS-2's normal route passes through USS-1, direction not established (2 connections are SOURCEANDSINK in the IFC) | Works. The hedge is correct for the model's data; it is not a failure. |
| 5 | "How many substations are there?" | **"I can't determine that from the current inventory."** | The engine's `LIST` intent requires `all/every/list/where are/show me …s`; "how many" is not one of them (askSeagirt.js). The facility path (`answerFacilityQuestion`) answers it only when the IFC has `IfcRelAggregates` facility assemblies; the fixture model has none, so nothing answers. |

Common cause: each question is routed on its own words by a cascade of regular expressions (`askQuestion` in
networkTwin.js: report parser → area handlers → facility → spatial → engine). Context is a few fields
(`conversationContext()`), so references ("this report", "the ones with problems") and objectives carried from the
previous turn are lost, and anything outside the patterns ends in the generic "not answerable" view.

## Existing pieces reused

| Capability | Where | How it is used |
|---|---|---|
| Claude client with tools, caching, typed errors | projects/i595/server/ask/modelProvider.mjs | Server side of the loop |
| Daily token budget, rate limit | projects/i595/server/ask/spendGuard.mjs, interpret.mjs limiter | Same limits for conversations |
| Key from Secrets Manager | shared/server/liveDc/awsSecret.mjs, `ASK_TWIN_ANTHROPIC_SECRET_NAME` | Same key as I-595 and question reading |
| Electrical graph, supply paths, relationships | projects/seagirt/src/seagirt/electricalGraph.js, projects/seagirt/src/ifcSpatial/topology.js | Electrical tools |
| Outage session and simulation | projects/seagirt/src/seagirt/outageScenario.js, networkTwin simulation | Outage tool |
| Status and alerts | projects/seagirt/src/ifcSpatial/operations.js | Status tools |
| Spatial index, Select Area | projects/seagirt/src/ifcSpatial/spatialIndex.js, areaQuery.js, server `/area` | Spatial tools |
| ACC documents and inspection analysis | projects/seagirt/server/ifcSpatial (documents, analysis), docAnswer.js | Document tools |
| Maintenance assessment | askOrchestrator.js, maintenance.js | Maintenance tool |
| Reports (PDF, Excel), email drafts, Gmail send | projects/seagirt/server/ifcSpatial/reports, projects/seagirt/server/gmail | Report and email tools; sending stays a user click |
| Map highlights, framing, focus | askHighlights.js, networkTwin `setAskResults`, `frame`, `focusAsset` | Map actions |

## Design

```
Browser (Ask the Twin panel)                       live-dc server                     Anthropic
  question ─► conversation state (turns, refs,      POST /api/ifc-spatial/converse
              collections, area, report, draft)       validate body, roles, tool names,
  loop:  send messages + context ───────────────►     round/tool budgets per turn,     ─► Claude Sonnet 5
         ◄── text and tool calls ──────────────────   daily tokens, rate limit, log     ◄─ (tools, cached prompt)
         run tools on the existing engines (validated
         arguments, asset ids checked, timeouts, parallel where independent)
         send results ─────────────────────────────►
  final: give_answer / ask_clarification ─► rendered with the existing answer views, map actions validated
```

- **Server** (`projects/seagirt/server/ifcSpatial/converse.mjs`): owns the system prompt (versioned), the tool definitions
  (`projects/seagirt/src/ifcSpatial/converse/toolSpecs.js`, shared with the page) and the model. The page cannot change either.
  It checks every request: message shape, allowed tool names, tool-use/tool-result pairing, size limits, rounds
  and tool calls per turn, the daily token budget and a per-session rate limit. One JSON log line per round, with
  no question text.
- **Page** (`projects/seagirt/src/ifcSpatial/converse/`): the loop, the tool handlers (adapters over the existing engines), the
  conversation state and the rendering. Tool arguments are validated against the same schemas; asset ids against
  the loaded inventory. Tools return facts and evidence, never HTML.
- **Final answer** is a tool call (`give_answer`): message, response type, assets for the map, follow-ups,
  limitations. `ask_clarification` asks one question with real options and keeps the pending task.
- **Safety**: no tool sends email (drafts only, sending stays the user's click in the composer), switches anything,
  or changes data. Simulations are labelled as simulated.

## Checklist

### Phase 1: conversational foundation
- [x] Audit and confirmed root causes (above)
- [x] Shared tool specifications and argument validator (projects/seagirt/src/ifcSpatial/converse/toolSpecs.js)
- [x] Server endpoint `/api/ifc-spatial/converse` with validation, limits, budget, logging (`SEAGIRT_CONVERSE=on`; projects/seagirt/server/ifcSpatial/converse.mjs)
- [x] Versioned system prompt (projects/seagirt/server/ifcSpatial/conversePrompt.mjs, `seagirt-converse-1`)
- [x] Page orchestrator loop with round, time and concurrency limits; stop and stale-answer protection (converse/orchestrator.js)
- [x] First tools over existing engines (converse/twinTools.js): find_assets, get_overview, get_asset, trace_supply, check_supply_relationship, get_downstream, show_on_map
- [x] Finals: `give_answer`, `ask_clarification`, and `use_twin_feature` (hands an explicit request to the built-in report, email, document, maintenance, outage, alternate-supply, version and area features until Phases 3–4 replace them with tools)
- [x] Rules fallback when Claude is off, unreachable, over budget or out of steps
- [x] Unit tests with a fake Claude (tests/seagirtConverse.test.mjs, 13); browser test with a scripted Claude (e2e test 25)
- [ ] Live smoke test with the real model (needs approval: spends API tokens)

Phase 1 results (2026-11-30): unit suite 3184/3185 (the one failure is the existing road-structure test), Seagirt and IFC
Spatial browser suites 35/35.

### Phase 2: conversational understanding
- [x] Structured conversation memory in the page (`memory` in networkTwin.js): numbered asset collections from every answer, Claude's or the rules' (newest 5, 40 ids each); the last single asset; the pending clarification with numbered options; the selected area; every report of the session in order, with its files and draft state. Sent as the turn's APP CONTEXT
- [x] Reference resolution through that memory, guided by the prompt (`seagirt-converse-2`): "these/those" = newest collection, "the second one" = option or collection order, "it" = last/selected asset, "the earlier report" = report order; `find_assets` takes a `collectionId` for "which of these…"
- [x] Clarification cards: numbered options (highlighted on the map when they are assets), one click or a typed reply; a new request instead drops the clarification
- [x] Fast path: chips made by the rules and the question bank (canonical questions) go to the rules directly and are noted in the conversation (`(The twin answered: …)`); typed questions and Claude's own chips go to Claude
- [ ] Not yet: the conversation survives a model or version switch (the network twin is rebuilt, so it starts afresh)

Phase 2 tests: unit 15 (tests/seagirtConverse.test.mjs), browser test 26 (clarification card and typed reply, rules chip noted,
"which of these" within a collection, changed subject).

### Phase 3: multi-tool investigations
- [x] `simulate_outage`: a what-if over the outage engine (`compareScenario`, `restoreOptions`) for 1–5 assets: what loses supply, consumers lost, rerouted, restore-by-switching options with capacity overloads and unmodelled capacity. The map and reported status are unchanged; the on-map simulation stays the outage feature
- [x] `find_alternate_supply`: the existing `alternateSupplyOf` (target, candidate source)
- [x] `analyse_asset_documents`: the server's ACC document intelligence (INSPECTION_HISTORY, CONDITION_TRENDS, MAINTENANCE_HISTORY, TECHNICAL_SPECIFICATIONS, REPLACEMENT_READINESS, DOCUMENT_SUMMARY), shared cache with the document answers, condensed by `converse/digests.js` to findings (trend, recurring), corrective actions with documented closure, restrictions, specifications and what is missing, each with file and page
- [x] `find_recurring_inspection_issues`: recurring findings across assets
- [x] `compare_model_versions`: previous vs latest (or any two), counts by kind, changes filtered by kind, status updates apart
- [x] Prompt `seagirt-converse-3`: investigation patterns (maintenance, outage and repair impact, near vs connected, replacement, versions); tools for answers, features for the full views
- [x] Maintenance assessment: done by Claude over the tools (assets → documents → findings and actions); the full assessment view stays the maintenance feature
- [x] Progress lines per tool ("Retrieving inspection records from ACC…", "Analysing the outage impact…")

Phase 3 tests: unit 18 (outage, alternate supply, documents, versions, digests with citations), browser test 28 (two tools in one
step, the what-if leaves the map unchanged, ACC evidence reaches Claude with its citation, an ACC failure reaches it as an error and
the answer is partial).

Phase 3 regression (2026-11-30): unit 3188/3190 (the existing road-structure failure; the I-595 heartbeat timing test failed under
load and passes alone, 11/11); Seagirt and IFC Spatial browser suites 38/38 (7 timed out during a machine load spike, load
average 47–64, and passed on rerun).

### Phase 4: reports and communication
- [x] `create_report`: the report engine (INSPECTION, ASSET_LIST, MAINTENANCE) for the assets Claude names (ids, a collection, or types, statuses and scope, the selected area included), PDF and/or Excel, optional draft and recipient group, the request's filters and options, and revisions (`revisionOf`). Waits up to 55 s, then the job goes on under the answer; Stop cancels a job the turn started
- [x] `get_report`: a report's status, steps, outcome per asset, files (artifactId, type, filename) and draft (group, attachments, a preview, sent or not), by reference: no file URLs and no addresses reach Claude
- [x] `draft_email`: create or change a draft: recipient group, short or standard, which files to attach ("only the PDF"), a rewrite, and addresses only when the user typed them in the conversation (otherwise refused, `ADDRESS_NOT_GIVEN`). An edited draft keeps its text when only the group changes. No tool sends; there is no send argument
- [x] The report's card (progress, files, the draft in its composer) under Claude's answer, with Claude's text, follow-ups and sources; the rules' report follow-ups work on Claude's reports too
- [x] `use_twin_feature` no longer takes reports or email; prompt `seagirt-converse-4` (reports of the investigation, revisions, drafts, never send, never an untyped address)

Phase 4 tests: unit 21 (asset selection, outputs, filters, revisions, unknown ids, collections and reports refused; addresses typed or
refused; no send anywhere in the tools; report and draft digests by reference), browser test 29 on the real report service with a
scripted Claude (report with draft under the answer, "only the PDF and shorter" without a new job, a guessed address refused, a typed
one on the To line, "send it" sends nothing, a revision). Test 15's setup is shared as `reportTwin()`.

Phase 4 regression (2026-11-30): unit 3192/3193 (the existing road-structure failure); Seagirt, IFC Spatial and IFC Explorer
browser suites 44/44 (8 timed out under machine load, load average 17–26, and passed on rerun, 8/8 in 4.2 min).

### Phase 5: UI and validation
- [x] Progress lines per tool (Phase 3), clarification cards (Phase 2), Claude's own follow-ups; the report card and composer under Claude's answers (Phase 4)
- [x] Scope chip on Claude's answers when an area is selected: the area, or "Entire terminal" when the tools widened it (the area stays selected)
- [x] `find_nearby`: straight-line distance from an asset or the selected area (types, radius), nearest first, never read as connection; prompt `seagirt-converse-5` (near vs connected, "why" investigated without inventing a cause)
- [x] Development diagnostics (state hook only, never in the panel): per turn the outcome, tools with their time and error code, rounds, tokens and duration (`state().network.converse.last`)
- [x] Acceptance scenarios A–M as browser tests with a scripted Claude (tests `S-A` … `S-M`): the model is scripted, everything else real. A, B and L on the real report service; the rest on the network fixture
- [x] Live evaluation suite (`zz live eval`, opt-in, real Claude through the server's own handler): 10 conversations, 30 turns (direct, ambiguous, informal, contextual, spatial, electrical, document, report, email, paraphrases), graded on tool calls, arguments, endings, ids, map, reports and drafts; measures turn pass rate, tool selection, reference resolution, conversation completion, clarification appropriateness, unsupported ids, "cannot determine" answers, citations, report-to-email, latency, tool calls, rounds, tokens and estimated cost. Harness verified with a canned model (`SEAGIRT_LIVE_EVAL_DRYRUN=1`)
- [ ] Live evaluation run with real Claude (needs a key: `ANTHROPIC_API_KEY` in the shell or `.env.local`; spends tokens)
- [x] Regression runs (below)

Scenario tests (2026-12-01): 13/13 (S-A report to email, S-B selected-area maintenance, S-C electrical investigation, S-D clarification,
S-E layman terms, S-F spatial follow-up, S-G document intelligence, S-H version comparison, S-I missing evidence, S-J scope override,
S-K interruption, S-L multiple reports, S-M unseen phrasing). S-H's report step checks the request (the moved assets only); the report
itself is refused by the test, as an IFC-change report is not a report kind (the register of those assets is what can be made).

Live evaluation: `SEAGIRT_LIVE_EVAL=1 npx playwright test e2e/ifcSpatial.spec.ts -g "zz live eval"`; options
`SEAGIRT_LIVE_EVAL_ONLY=<regex of conversation ids>`, `SEAGIRT_LIVE_EVAL_FIXTURES=network|reports`, `SEAGIRT_LIVE_EVAL_TOKENS` (cap, default
3,000,000), `SEAGIRT_EVAL_PRICE="in,cachedRead,out"` per MTok (default 2,0.2,10), `SEAGIRT_LIVE_EVAL_OUT`. Results: graded turns and the
summary in JSON. The dataset is e2e/seagirtLiveEval.data.ts.

Phase 5 regression (2026-12-01): unit 3193/3194 (the existing road-structure failure); Seagirt, IFC Spatial and IFC Explorer browser
suites 57/57 with the 13 scenarios, first run, 22 min (2 skipped: the opt-in baseline and live evaluation).

### Fix (2026-12-02): document analysis failed in conversations
Reported on the client's model: "Why is TX-M2 degraded?" — Claude said the document analysis tool "failed to return results".
Root cause: `documentDigest` (converse/digests.js) was written against an assumed analysis shape and tested only with hand-made
data. The server's real analysis (docIntel `analyzeAssetDocuments`) has `review.nextSteps` as an object of lists, so
`.slice` threw for every asset with readable documents, and the tool returned an error. Other mismatches: the timeline is
newest first (the digest took the oldest inspection as the latest), the condition trend is a list of dated points, outstanding
items are `{kind, text, status, closure}`, missing specifications come back as "Not documented" key fields.
Fixed: the digest follows the real shape (latest inspection by date, the trend as cited points, actions with closure,
restrictions, documented specifications only, next steps for the question's focus first, the documented operating load), and
each section is guarded (an unexpected shape drops that section and says so, never the whole result). The fleet and version
comparison digests were checked against their real shapes too (recurring trend and history; moved-and-modified counted as both;
distance from `displacement.distanceM`; unchanged from the summary).
Tests: a unit test runs the real docIntel over inspection PDFs for every focus; browser test E-3 reads TX-M2's and TX-M1's ACC
documents through the real document pipeline (report service fixture) and checks the tool returns the digest.
