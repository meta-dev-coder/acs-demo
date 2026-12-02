# Seagirt Ask the Twin: electrical intelligence and load transfer

Status and checklist for the electrical engineering copilot (capacity, overload, load transfer, backup, transfer
simulation) in the IFC Spatial Twin's Ask the Twin. Built on the conversational architecture in
`projects/seagirt/docs/seagirt_conversational_ask.md` (Claude orchestrates over tools; the page runs them; the server holds the prompt).

## Audit (2026-12-01)

### What the model holds

From the IFC (`SuperDNA_PowerNetwork`, `Pset_TransformerTypeCommon`), as read by `projects/seagirt/src/ifcSpatial/ifcNetwork.js`:

| Data | Where | Example (test fixture) | Kind |
|---|---|---|---|
| Rated apparent power | `Rating` text | TX-M1 "34.5/13.8 kV, 12 MVA"; TX-1 "13.8 kV/480 V, 1500 kVA" | model |
| Primary / secondary voltage | `Rating` text (and `Pset_TransformerTypeCommon`) | 34.5 kV / 13.8 kV | model |
| Recorded active-power capacity | `CapacitykW` | TX-M1, TX-M2 11,000 kW; GEN-1 400 kW; TX-1…TX-7 none | model |
| Consumer demand | `DemandkW` on every consumer | 29 consumers, 11,962 kW in total | model (not measured) |
| Normal switch state | `NormalState` | BT-1, AT-1, AT-2, RS-Y, RS-L open; ATS-1 closed | model |
| Connectivity and direction | IFC port relations | 136 assets, 252 directed connections | model |
| Operational status | `SuperDNA_AssetStatus` | PowerStatus, StatusFlag, StatusDate | reported |
| Inspection findings, restrictions | ACC documents (document intelligence) | per asset | documented |

Not in the model, and never assumed: measured load (no SCADA), power factor, reactive power, feeder and switch
ratings, protection settings, thermal characteristics, switching sequences. The recorded 11,000 kW against 12 MVA
implies a power factor of 0.917 between the two numbers; it is shown as derived, never used as a measurement.

### Existing engines reused

- `networkState` (networkTwin.js): energization with reported no-power equipment passing nothing on.
- `traceSupplyPath`, `CONSUMER_TYPES`, `SWITCHING_TYPES` (seagirt/electricalGraph.js).
- `islandLoads` / `restoreOptions` / `alternateSupplyOf`: the outage feature's capacity check (demand kW against
  `CapacitykW` per source) and restore-by-switching; their method is kept, the new module reuses `networkState` and
  path tracing rather than adding a second network engine.

### Confirmed problems (the client's screenshots)

- A: "switch load between TX-M1 and TX-M2" went to the outage engine (TX-M1 failed). Root cause: the only transfer
  capability was `alternateSupplyOf`, an outage what-if; the rules and Claude both reached it.
- B: "19 of 21 restorable through BT-1" beside "BT-1 overloads TX-M2". Root cause: `restoreOptions` lists every
  reconnectable load per route with an overload flag; the answer text counted them as restorable.
  Reproduced on the fixture: TX-M1 out, BT-1 brings back 13 loads, 6.95 MW, TX-M2 at 11,962 kW of 11,000 kW.
- C: HM-3 (already reporting no power) counted among the affected. Root cause: the affected list is everything dark
  in the scenario; reported baseline and newly interrupted were not separated.
- D: rating and capacity shown without connected demand or utilisation, although `DemandkW` is on every consumer.
- E: long paragraphs and "Understood as…" on every answer. The note comes from the question-reading path
  (`SEAGIRT_ASK_LLM`, a rewrite for the rules); conversations with Claude (`SEAGIRT_CONVERSE=on`) never show it.

## Design

- **Engine** `projects/seagirt/src/ifcSpatial/electrical/loadAnalysis.js` (pure, deterministic): units and provenance; capacity;
  overload scenario; transfer by direction and scenario; transfer between two sources (both directions); restoration
  categories; backup (preventive and emergency); simulation; comparison.
  - Power in W and VA. kW demand is compared only with kW capacity; MVA ratings only with apparent power
    (S = √(P² + Q²), or S = P / PF with the user's PF). Without a PF: a labelled sensitivity at 0.85, 0.90, 0.95.
  - Every value carries its kind: model, documented, derived, user, simulated, unavailable.
  - Each consumer counted once (a consumer on two cables is one consumer).
  - Transfer scenarios: BOTH_OPERATIONAL (preventive, balancing: nothing fails), PLANNED_OUTAGE, FAILURE.
  - A route is a normally-open device that, with the source side isolated, supplies a whole group from the receiver.
    Status per route: within modeled limits, overload (known demand already above a capacity), capacity unverified
    (missing demand, on either side), engineering validation required (paralleling energized sources; no device in
    the model to separate the group; different voltages). Routes are evaluated alone, never combined.
  - Restoration: newly interrupted, already without power, still supplied over another route; restorable within
    limits (some route alone, within limits), reconnectable only with an overload or unverified capacity, not
    reconnectable.
  - Nothing is called recommended or safe; no switching sequence; no trip, temperature or duration predicted.
- **Tools** (`converse/toolSpecs.js`, `converse/twinTools.js`): `get_transformer_capacity`, `assess_overload`,
  `analyse_load_transfer`, `analyse_backup_supply`, `simulate_load_transfer`, `compare_transfer_options`. Each result
  is saved as an analysis (E1, E2…) of the conversation; Claude gets a compact copy with its `analysisId`, and
  finishes with `give_answer {analysisId}`: the card is drawn from the saved result, never from Claude's text.
- **Context**: the app context lists the conversation's analyses (tool, inputs, kind, newest), so "what if it reaches
  15 MVA" re-runs the newest analysis's asset with the new value.
- **Prompt** `seagirt-converse-6`: which tool for which question; transfer is not failure; MW is not MVA; no
  assumed power factor; topology is not feasibility; finish with the analysis card and one or two sentences.

## Checklist

### Phase 1: deterministic engine and tools
- [x] Audit: data, engines, root causes (above)
- [x] Engine: units, provenance, capacity, overload, transfer (three scenarios, both directions), restoration categories, backup, simulation, comparison
- [x] Six Claude tools over the engine; analyses saved per conversation; `give_answer.analysisId` checked
- [x] App context: the conversation's electrical analyses
- [x] Prompt `seagirt-converse-6`
- [x] Unit tests (tests/seagirtLoadAnalysis.test.mjs, 12, synthetic network): units and conversions, PF handling, missing live load, partial demand coverage, 13.5 on 12 MVA, exactly rated, documented limit below the rating, both directions, preventive vs outage, receiving overload, connectivity vs capacity, paralleling, already unpowered vs newly affected, duplicate consumers, simulation, comparison, tool validation

Phase 1 regression (2026-12-01): unit 3205/3206 (the existing road-structure failure).

### Phase 2: response components and map
- [x] Cards drawn from the saved analysis (`projects/seagirt/src/ifcSpatial/electrical/cards.js`, HTML strings as the panel does; no React in this app): every value escaped, its source tagged (IFC model, calculated, your value, document, assumed PF, not available)
- [x] TRANSFORMER_CAPACITY: gauge of model-estimated utilisation (kW basis), a neutral "Live loading unavailable" gauge when there is no kW capacity (never 0%), rating, recorded capacity, voltages, modelled demand, headroom, measured load "Unavailable", the PF sensitivity; collapsible consumers, demand by type, assumptions, sources; actions (analyse connected loads, simulate overload, view specifications, locate)
- [x] LOAD_TRANSFER_ANALYSIS: two transformer cards with loading bars, route counts per direction, the four facts (connectivity, capacity feasibility, restrictions, validation), direction and scenario selectors (recalculated by the engine in place), route rows with statuses, the selected route's blockers always visible, the overload warning; actions (view routes, simulate, compare)
- [x] OVERLOAD_SIMULATION: slider and value (the gauge and figures redrawn while dragging, the controls kept), unit, power factor for MW, documented-limit tick, status, risks without predictions, the not-a-thermal-simulation note visible; actions (explore load reduction, check alternate supply, simulate load transfer)
- [x] BACKUP_SUPPLY_ANALYSIS: strategy A (prevent overload) and B (restore after failure) cards, KPI tiles, the segmented restoration bar, an overloaded route named as "not a restoration plan"; actions
- [x] LOAD_TRANSFER_SIMULATION (Before / After / Compare / Reset, route selector, before→after bars, transferred, remaining, violations, unverified) and ELECTRICAL_SCENARIO_COMPARISON (sort by violations, consumers, transferred, remaining, completeness; a row simulates it)
- [x] Card actions make a new turn from the engine (no model call) and are noted in the conversation; inputs recalculate in place
- [x] Normal and expanded layouts (container query `askp ≥ 560px`: side-by-side strategies and before/after, more metric columns, full tables); no horizontal overflow (tested); collapsed mode keeps the turns as before. The Ask panel is always dark by design (its tokens are scoped dark in both themes), so the cards use those tokens
- [x] Map: the transformer; transfer routes (devices) and a selected route's modeled path with the consumers it moves; receiving overloads and already-dark consumers with the alert ring; the overload scenario labelled "simulated …"; Reset clears only the highlights
- [x] "Understood as" only when the reading resolved an asset, set a scope or added a number (`materialRewrite`); Claude's hand-offs likewise unless Claude adds a note
- [x] The card headline is not repeated when the answer's sentence is the same
- [ ] Not done: directional arrows drawn on the map along a route (the path and devices are highlighted; the direction is in the card)

Phase 2 tests: unit 14 (cards render from every result kind without undefined/NaN, escaping, the neutral gauge, warnings visible, no
"recommended"; the interpretation rule), browser test E-1 with a scripted Claude: the four client questions (transfer not an outage,
both directions, scenario switch, a route on the map; capacity 63.2% with measured load unavailable; overload 112.5%, the slider to 100% and
75% in place without a new turn; backup with newly interrupted and the split; a card action without a model call, noted; Before view;
comparison), and the expanded panel (no overflow, strategies side by side). Screenshots in the test's output folder.

Phase 2 regression (2026-12-01): unit 3207/3208 (the existing road-structure failure); Seagirt, IFC Spatial and IFC Explorer browser
suites 58/58 with E-1, first run (2 skipped: the opt-in baseline and live evaluation).

### Phase 3: reports, follow-ups, validation
- [x] Report kind ELECTRICAL (`projects/seagirt/server/ifcSpatial/reports/electricalSnapshot.mjs`): the analysis as calculated in the twin (bounded plain data, under 400 kB, validated), frozen in the snapshot and never recalculated; sections (key figures with their source, tables, lists) drawn once and used by the PDF, the Excel workbook (Summary, Key Figures, one sheet per table, Notes) and the email draft; no ACC document reading; the illustrative-model notice kept
- [x] From the conversation: `create_report {kind: ELECTRICAL, analysisId}`; "Prepare report" on every card (no model call); the email through `draft_email` as for any report (drafts only, addresses only as typed); prompt `seagirt-converse-7`
- [x] The report card for ELECTRICAL (headline, scenario, analysis id, show its assets on the map, file descriptions, the workbook preview)
- [x] Stale analyses: a new IFC version rebuilds the twin and its conversation, so the analyses of the old version are gone (tested: the context lists none after the update)
- [x] A map action Claude takes in the turn is kept; the card's default map view is not applied over it
- [x] Browser test E-2 on the real report service, the example conversation: capacity → 13.5 MVA (TX-M1 from the conversation) → "the other transformer" (TX-M2 resolved) → 15 MVA (125%) → which assets can be transferred (on the map) → a report of the analysis (PDF and Excel, the snapshot's headline is the analysis's) → the email to the Maintenance Team (both files, no address, not sent) → "Prepare report" on a card without a model call
- [x] Live evaluation set: the client's four questions and electrical paraphrases ("how much extra power can it take", "can the other main transformer take some of its load", "will it trip at 13 MVA", "which equipment could be moved…"), checked on tools and arguments (transfer never as an outage, the asset from the conversation, no trip prediction)
- [ ] Live evaluation run with real Claude (needs a key; spends tokens)

Phase 3 tests: unit (tests/seagirtLoadAnalysis.test.mjs, 17 in all): the snapshot, PDF text, workbook sheets and email of a transfer
analysis; every analysis kind renders; request validation (missing or unknown analysis, too large) and bounding of the data.

Phase 3 regression (2026-12-01): unit 3209/3210 (the existing road-structure failure); Seagirt, IFC Spatial and IFC Explorer browser
suites 59/61 on the full run: S-G and S-K failed on a test-helper name clash introduced in this phase (the mock's call record attached
over the scripted Claude's `calls()`), fixed and rerun with E-1: 3/3. 2 skipped (the opt-in baseline and live evaluation).

## Remaining limitations

- No measured loading, power factor, reactive power, feeder or switch ratings, or protection settings exist in the model: utilisation is
  model-estimated (kW against recorded kW capacity); MVA comparisons need the user's power factor or show a labelled sensitivity.
- Partial transfers: the model has no normally-closed device that separates part of a source's load, so groups move whole and every
  preventive transfer needs engineering validation; switching sequences are never produced.
- Routes are evaluated one at a time; combinations of routes are not.
- Documented operating limits are used only when passed from a cited document (Claude reads them with analyse_asset_documents); they
  are not parsed from documents automatically.
- Direction arrows along a route on the map are not drawn (the path is highlighted; the direction is in the card).
- These answers need conversations with Claude (`SEAGIRT_CONVERSE=on`); with it off, the earlier rules answer.
- The live evaluation with real Claude has not been run (needs a key and spends tokens).
