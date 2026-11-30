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
| 1 | "Prepare a transformer report" → "Send this report." | Second turn answers **"Which assets?"** | `parseReportFollowUp` (src/ifcSpatial/reportRequest.js) only knows "email/draft" phrasings. "Send this report" falls through to `parseReportRequest`, where `REPORT` matches "report" and `MAKE` matches "send", so it is read as a **new** report with no asset type (`needsTypes`). The previous report is never consulted. |
| 2 | Area selected → "Which assets are degraded in this area?" → "What needs to be fixed?" | First turn: none of 7 monitored assets degraded (correct). Second turn: a maintenance assessment of **all 16 assets in the area**, cables included | `askMaintenance` (networkTwin.js) takes `plan.target.kind === 'SCOPE'` with an area as "every asset inside the area" (`scopeAssets`). The previous turn's filter (degraded) and its (empty) result are not part of `conversationContext()`, so the follow-up loses the objective. |
| 3 | "Which machines are not working?" | **"I can't determine that from the current inventory."** | "machines" is not in `TYPE_WORDS` (src/seagirt/askSeagirt.js) and "not working" is not a status phrase in `askIntent.js`, so the engine returns `UNKNOWN` (networkTwin.js `resultView`). Claude's question reading is off unless `SEAGIRT_ASK_LLM=on`, and even then it only rewrites the sentence once. |
| 4 | "Is USS-1 supplying power to USS-2?" | Answers: physically connected, USS-2's normal route passes through USS-1, direction not established (2 connections are SOURCEANDSINK in the IFC) | Works. The hedge is correct for the model's data; it is not a failure. |
| 5 | "How many substations are there?" | **"I can't determine that from the current inventory."** | The engine's `LIST` intent requires `all/every/list/where are/show me …s`; "how many" is not one of them (askSeagirt.js). The facility path (`answerFacilityQuestion`) answers it only when the IFC has `IfcRelAggregates` facility assemblies; the fixture model has none, so nothing answers. |

Common cause: each question is routed on its own words by a cascade of regular expressions (`askQuestion` in
networkTwin.js: report parser → area handlers → facility → spatial → engine). Context is a few fields
(`conversationContext()`), so references ("this report", "the ones with problems") and objectives carried from the
previous turn are lost, and anything outside the patterns ends in the generic "not answerable" view.

## Existing pieces reused

| Capability | Where | How it is used |
|---|---|---|
| Claude client with tools, caching, typed errors | server/ask/modelProvider.mjs | Server side of the loop |
| Daily token budget, rate limit | server/ask/spendGuard.mjs, interpret.mjs limiter | Same limits for conversations |
| Key from Secrets Manager | server/liveDc/awsSecret.mjs, `ASK_TWIN_ANTHROPIC_SECRET_NAME` | Same key as I-595 and question reading |
| Electrical graph, supply paths, relationships | src/seagirt/electricalGraph.js, src/ifcSpatial/topology.js | Electrical tools |
| Outage session and simulation | src/seagirt/outageScenario.js, networkTwin simulation | Outage tool |
| Status and alerts | src/ifcSpatial/operations.js | Status tools |
| Spatial index, Select Area | src/ifcSpatial/spatialIndex.js, areaQuery.js, server `/area` | Spatial tools |
| ACC documents and inspection analysis | server/ifcSpatial (documents, analysis), docAnswer.js | Document tools |
| Maintenance assessment | askOrchestrator.js, maintenance.js | Maintenance tool |
| Reports (PDF, Excel), email drafts, Gmail send | server/ifcSpatial/reports, server/gmail | Report and email tools; sending stays a user click |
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

- **Server** (`server/ifcSpatial/converse.mjs`): owns the system prompt (versioned), the tool definitions
  (`src/ifcSpatial/converse/toolSpecs.js`, shared with the page) and the model. The page cannot change either.
  It checks every request: message shape, allowed tool names, tool-use/tool-result pairing, size limits, rounds
  and tool calls per turn, the daily token budget and a per-session rate limit. One JSON log line per round, with
  no question text.
- **Page** (`src/ifcSpatial/converse/`): the loop, the tool handlers (adapters over the existing engines), the
  conversation state and the rendering. Tool arguments are validated against the same schemas; asset ids against
  the loaded inventory. Tools return facts and evidence, never HTML.
- **Final answer** is a tool call (`give_answer`): message, response type, assets for the map, follow-ups,
  limitations. `ask_clarification` asks one question with real options and keeps the pending task.
- **Safety**: no tool sends email (drafts only, sending stays the user's click in the composer), switches anything,
  or changes data. Simulations are labelled as simulated.

## Checklist

### Phase 1: conversational foundation
- [x] Audit and confirmed root causes (above)
- [x] Shared tool specifications and argument validator (src/ifcSpatial/converse/toolSpecs.js)
- [x] Server endpoint `/api/ifc-spatial/converse` with validation, limits, budget, logging (`SEAGIRT_CONVERSE=on`; server/ifcSpatial/converse.mjs)
- [x] Versioned system prompt (server/ifcSpatial/conversePrompt.mjs, `seagirt-converse-1`)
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
- [ ] Outage simulation and alternate supply tools
- [ ] Document, inspection history, defects, corrective actions, specifications tools
- [ ] Maintenance assessment tool
- [ ] IFC version comparison tool

### Phase 4: reports and communication
- [ ] Report tool from the conversation's investigation, artifact references
- [ ] Email draft tool: create, attachments, shorter/longer, recipient; never send

### Phase 5: UI and validation
- [ ] Progress lines, clarification cards, follow-ups from context
- [ ] Acceptance scenarios A–M as browser tests with a scripted model
- [ ] Live evaluation suite (real Claude, opt-in) with measured accuracy, latency, tokens and cost
- [ ] Regression runs (Seagirt, IFC Spatial, I-595 shared components)
