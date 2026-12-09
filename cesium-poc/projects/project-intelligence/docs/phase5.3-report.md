# Phase 5.3: Ask the Twin — visual and interactive intelligence

**Status:** implemented and tested in **direct lookup mode** (rule-based, no AI) and in a real browser against the real converted models and the shared viewer. Nothing is committed or deployed.

**AI-driven conversations are not tested.** The Anthropic account behind `ASK_TWIN_ANTHROPIC_SECRET_NAME` still has no credit (checked 8 Dec 2026). So:
- the mandatory live conversations (§30) ran in direct mode, not with the AI model;
- acceptance criterion 14 ("actual live conversations demonstrate working visual intelligence") is **met for the viewer and the deterministic pipeline, not for AI-driven conversation**.

One command runs the complete AI evaluation, Phases 5.1–5.3, when credit returns: [phase5.3-evaluation/live-evaluation-process.md](phase5.3-evaluation/live-evaluation-process.md).

## 1. Summary

### What Ask the Twin does now

- **Validated visual components.** Answers carry components built on the server from tool results only: metric group, readiness distribution, interactive table, bar chart, timeline, dependency graph, property comparison, model selection, version history, and property inspector. The model can only choose them by id; it cannot write their data.
- **Validated visual actions.** Actions drive the **existing** shared viewer: show with semantic layers, isolate, show surrounding, focus on the Nth, inspect, restore, clear. They are re-checked in the browser before execution, and the panel reports what the **viewer** actually did.
- **Explicit commands run automatically.** "Show me…", "isolate…", "zoom in…" and "restore…" run on their own. Informational questions ("how many…?", "why…?") answer first and only offer "Show on the model".
- **Result sets are conversation memory.** "Which of these are on Level 2?", "show only those", "which have missing nominal current?" and "zoom in on the first one" work without repeating names. Filters are deterministic server queries, never the model reading a list.
- **Floors are matched across models by equal IFC elevation**, with the basis stated, not by an unvalidated alias. Models a floor doesn't resolve in are reported, never guessed.
- **Every answer is labelled** "AI-assisted investigation" or "Direct lookup (rule-based, no AI)".

### Results

| Check | Result |
|---|---|
| Visual conversations A–I plus cross-role, 65 turns, real browser, direct mode: untuned first run | **96.9%** fully correct (2 partial) |
| Same, final run (consolidated run, 8 Dec 2026 11:12 UTC) | **100%** (58 correct, 7 unsupported-handled; see §12) |
| Phase 5.2 regression in the same run, direct mode: main / mandatory / held-out | **100%** of 122 · **97.3%** of 74 (2 partial) · **100%** of 24; all gates passed |
| Phase 5.1 regression in the same run, direct mode | 34/40 checks, plus permissions 2/3. The 7 unmet checks expect AI understanding; none is a leak (see §12) |
| Viewer assertions (`askVisual.live.spec.ts`) | 4/4 (also 4/4 inside the consolidated run) |
| Existing workspace live suite | 14/14 |
| Unit tests | 168/168 |
| Repository unit tests | 3381/3382 (the pre-existing I-595 road-structure test) |
| Mocked end-to-end tests | 21/21 |
| Build | passes |
| Lint | clean |
| Riverside · VTT readiness | unchanged (25 / 13 / 6 / 4 / 2) |
| Seagirt, I-595, shared code | not changed |

## 2. Audit of Phases 5.1 and 5.2, and the fixes made first (reported separately)

I re-read the 5.1/5.2 orchestration, tools, state, direct mode and UI, and ran the brief's visual scenarios in direct mode before building on them. The defects below come from Phases 5.1 and 5.2.

| # | Defect (phase) | Effect | Fix |
|---|---|---|---|
| F1 | **DI-001 → DI-002 → DI-003 shown as "documented"** (5.2) | A knowledge relation matching the register's dependency hid the register's own basis, "Engineering workflow (inferred)". The 5.2 report said this chain displayed as unconfirmed: that was wrong. | `trace_dependencies`: a record's own inferred / assumed / awaiting basis wins, so the edge is **unconfirmed** and drawn dashed. Unit-tested. |
| F2 | **Classes without geometry counted as 0** (5.2) | The structural model's 1,591 `IfcElementAssembly` (metadata only) read as "0 elements", because the index lists geometry only. | Such classes are counted from the model metadata and reported as "with geometry 0". |
| F3 | **An unknown storey word counted the whole model** (5.2 direct mode) | "How many elements are on the mezzanine?" answered 65,115. | Named storeys are passed to the resolver; an unknown storey answers "no storey matched" with the storey list. |
| F4 | **Two highlight mechanisms** (5.1) | Findings used the Models-screen `show=` banner; the rest had no model action. | One validated `show_elements` action for everything, with discipline layers and the review state in the legend; the 5.1 action is converted server-side. |
| F5 | **Floor coverage across models** (5.2 limitation) | "Level 2" counted only the ARK model; ELE and HVAC (`02_Kerros`) were "not resolved". | Equal IFC elevation, stated per model; see [floor-mapping.md](phase5.3-evaluation/floor-mapping.md). |

Defects I introduced while building 5.3, found by the tests and evaluation and fixed before the final run:
- the decorator overwrote components a tool returned itself (the "no geometry" note vanished);
- the graph schema rejected long validation texts, dropping the graph silently, so I added a test;
- the forecast-late detail was lost when a table replaced a list;
- "which of these are related to coordination" was caught by the new filter rule;
- the 5.2 evaluator's allowed-action list did not know the new read-only viewer actions.

## 3. Visual response architecture

- **Contract.** `answer.components[]` was added to the 5.1 contract. Each component has a **validated schema** (`server/ask/visuals.mjs`, `COMPONENT_TYPES`), bounded sizes and ISO dates. Graph edges must join known nodes, and numbers must be finite. Unknown types (e.g. HTML) are refused, and an invalid component is dropped while the text answer stays.
- **Source of data.** Tools build components from their own results (`server/ask/visualTools.mjs` `decorate`). The orchestrator gives them ids (`V1…`) alongside the action ids. The model's `respond` call may only list `component_ids`; ids it didn't receive are ignored. With none chosen, the primary components of the cited lookups are shown.
- **Rendering.** The browser (`src/ask/components.js`) renders from data only: escaped text, and SVG it draws itself. **No model-written markup, SVG or script is ever rendered.** A component that fails to draw falls back to the text answer.
- **Simplest presentation.**
  - A count gets a metric (one component, nothing else).
  - "Which models have the most findings" gets a bar chart plus a table.
  - "Why is X blocked" gets the status plus a prerequisites table.
  - "Show me…" gets a model selection plus the viewer.
  - In direct mode, components **replace** the plain table / KPI lists instead of repeating them. Repeated actions are de-duplicated.
- **Interactivity.**
  - Tables sort, filter, page and open records (or focus elements) by row.
  - A readiness segment or chart bar filters the answer's own table by the **exact ids** the server put in the component.
  - Graph nodes open records; graph edges show relationship, type, validation state, source excerpt and limitation.
  - Property comparisons filter by status (Failed / Passed / Manual review / Preview).

## 4. Visual action registry

The 5.1 navigation / draft / document actions remain. Added:

| Action | Built by | Carries | Executes (browser) |
|---|---|---|---|
| `show_elements` | tools (`modelAction`) | project, layers `{key, label, colour, byCode}`, model **version ids**, result set, focus (`fit` / `box` / `fly` / `none`), isolate (`true` / `false` / `keep`), dim, section, totals, permission, `auto` | checks project, model loaded, version match and renderable ids (`layerReport`); sets layers; section; animated, cancellable fly-to; legend; pulse; reports highlighted / renderable / without geometry / models left out / camera result |
| `viewer` (`restore` / `clear`) | `model_view` | project, command | restore = the snapshot taken before the assistant's first change (visibility, colours, levels, section, camera); clear = layers off |
| `inspect_element` | tools | project, model, GlobalId | selects it, so the **existing** element inspector shows its properties |
| `select_element`, `navigate`, `open_draft`, `open_document` | 5.1 | unchanged | unchanged (the existing draft editor; never sent) |

**Validation**
- **Server.** Element ids come only from tool results or stored result sets of the same project and permission level.
- **Browser.** A different project is refused. A model whose loaded version differs from the answer's is left out and named. Ids without geometry are counted, not drawn.

**Automatic execution.** The **server** decides it from the question (`isVisualCommand`), never the model. Write actions don't exist.

## 5. Components reused (nothing duplicated)

| Reused | How |
|---|---|
| The shared federated viewer (`sharedViewer.js`, `federatedViewer.js`) on the Models & Documents screen | Extended with layers, element isolation, dimming, `boxOf`, `flyToBox`, `pulse`, `snapshot` / `restore` and `layerReport`. No new viewer. |
| The Models screen element inspector (drawer) | Opened through `inspect_element`. |
| IFC indexes (classes, storeys, element → storey) and the model store's element metadata, cached by model version | |
| Coordination highlight boxes (`highlightFor`) | |
| Readiness engine, delivery reconciliation, knowledge graph (`dependencyEdges`, `traverse`), requirement runs, equipment register / profile / gaps | |
| The 5.1 / 5.2 tool registry, orchestrator, state and direct mode | One conversation system: the same panel in contextual and expanded modes. |
| The existing communication draft editor | No second editor. |

**Not reused, by inspection:** Seagirt's and I-595's interactions run on other viewers and stacks. They were looked at for patterns, not imported, and **not modified**.

## 6. Model interaction

- **Semantic colours, always with a text label in the legend.**

  | Colour | Meaning |
  |---|---|
  | Cyan | selected / matching element |
  | Amber | information gap or review required |
  | Red | element failing an **approved** rule |
  | Purple | draft-rule preview, labelled "not an official failure" |
  | Green | passed |
  | Grey | context |

  A coordination finding uses **one colour per discipline** (ELE yellow, HVAC blue). Its legend states "computed intersection · Computed – unreviewed", so red is never used to imply a confirmed clash.
- **Highlight, isolate, dim and restore.**
  - Presentation only: no model material or source geometry changes. Element isolation hides everything else.
  - "Show the surrounding geometry" returns the context; "Restore" returns the user's own view.
  - Zooming keeps the user's isolation choice.
- **Fly-to.**
  - Framing is computed from the elements' bounding box, padded so the camera stays outside the geometry. A coordination finding gets a close frame and a section cut just above it.
  - The camera moves smoothly over about 1.1 s. Any pointer or wheel input cancels the flight ("Camera move cancelled"), and with *prefers-reduced-motion* the move is instant.
  - A short two-beat pulse marks the result, never continuously.
  - Informational follow-ups do not move the camera again.
- **Geometry and mapping truth.**
  - Metadata-only elements are reported as "cannot be highlighted; inspect only". The 1,591 STRUC assemblies are the live example.
  - Activities without a confirmed mapping (all Riverside activities) get "no confirmed link to model elements… no approximate elements are shown".
  - Equipment is highlighted only for **confirmed** IFC matches; the others are listed as "could not be highlighted".
  - Counts shown: matching / with geometry / metadata only / highlighted, the last **as confirmed by the viewer**.
- **Large results.** One batched style per model, not markers. A set keeps up to 3,000 elements, and the selection component shows "N of total". 3,000 highlighted elements with fit took **2.1–4.0 s** (§9).

## 7. Conversational visual state

- **Result sets** (`RS-n`) are stored in the conversation, bounded to 12, with their project, permission level, model versions, filters and parent. The model sees them in the state block; direct mode reads them.
- **`refine_result_set`** filters deterministically:
  - storey (name / level number / equal elevation);
  - exclude storey; model; class; name;
  - a property present / missing / **stated as zero** / equals / contains (zero is never treated as missing, nor as a valid rating);
  - geometry only; record fields; sort; first N.
  It reports before → after and how each filter was applied.
- **Property vocabulary.** Ordinary words map to the authored property names, which the tool reports. For example, "nominal current" → `FI_Tekninen.Nimellisvirta`.
- **`model_view`** turns the latest element set into show / isolate / surrounding / focus N / restore / clear.
- **Screen context.** The request carries the assistant's viewer state and the user's own selection. An element the user selects manually answers "this", without replacing earlier references silently.
- **Permissions and projects.** A set made with configuration rights is refused for a session without them. A project switch reloads the page, so no visual state survives it; the new project's conversation has no set to reuse (tested live: Scenario I).

## 8. Answer modes (requirement 2)

- **"AI-assisted investigation"** (blue): the model chose the lookups.
- **"Direct lookup (rule-based, no AI)"** (amber): deterministic routing.

The evaluation records the mode per turn. Every result in this report is from direct mode unless stated otherwise.

## 9. Performance (measured)

Measured on the dev server (MacBook, Metal GPU) with the real models: ARK 12,477, STRUC 1,635, ELE 3,478 and HVAC 47,525 elements with geometry.

| Measure | Result |
|---|---|
| Question → answer (direct mode, 65 turns) | median **138–491 ms** across runs, worst **1.0–1.5 s** (final run: 464 ms / 1.07 s) |
| Question → viewer action complete (answer + highlight + animated flight) | median **1.1–1.5 s** (final run 1.52 s over 13 actions); worst 4.7–5.1 s (final 5.1 s), the first action of a session, which loads the Models screen and the shared viewer |
| 3,000-element highlight with fit (HVAC) | **2.1 s** in the final run (2,068 ms; 4.0 s in an earlier run; includes the 1.1 s flight) |
| JS heap over 20 show / clear cycles of 500 elements | **unchanged** (final run 1,486 → 1,486 MB; 1,095 → 1,095 MB in an earlier run). The large heap is the loaded HVAC model, not the assistant. |
| Tools (5.2 measurements, unchanged) | 0–100 ms warm; first property query on the 47k-element model ≈0.9 s, then cached |
| Chart / graph / table rendering | synchronous; not separately timed. Each answer re-renders only its own components. |
| Stale protection | a newer action supersedes an older one at its next step; tested with a 2,000-element action followed at once by a 3-element one (the 3 win) |

**AI mode** was not measured; there is no credit. The 5.1 live turns took 8–17 s each.

## 10. Security

- **Project isolation.**
  - Tool data, result sets (project-checked), executor actions (project-checked in the browser) and conversations are all scoped to the project.
  - A project switch reloads the page.
  - Live check: a Riverside selection cannot be reused in Harbourview.
- **Permissions.**
  - Restricted requirements and schedules, and contact e-mails, are hidden without rights.
  - The restricted-permission screenshot shows e-mails as `[contact hidden]`.
  - Result sets made with rights are refused without them.
- **No model-generated code.** Nothing executable comes from the model: components are data; actions are a closed set built by tools.
- **No write actions.** Nothing approves, assigns, closes, sends, runs or modifies anything.
- **Evaluation gates** (both runs): no cross-project leakage, no fabricated record ids, only read-only actions, no unconfirmed-as-confirmed wording, and readiness unchanged.
- **Debug handles.** `window.__piViewer` (5.1), `__piAskVisual` and `__piAsk` are read-only handles for browser tests. `/intel/ask/tool` stays off unless `PI_ASK_TOOL_DEBUG=on`.
- **Autodesk.** The signed-in Autodesk user-level permission audit is still outstanding (app access).

## 11. The additional requirements (8 Dec message)

| # | Requirement | Where |
|---|---|---|
| 1 | Visual intelligence from deterministic results and mocked AI; tested vs untested kept apart | §1, §13; scripted-model unit test; direct-mode browser evaluation |
| 2 | Operating mode clearly shown | §8; e2e test asserts the label |
| 3 | Floor mapping (Level 2 / `Level_02` / `02_Kerros`) | [floor-mapping.md](phase5.3-evaluation/floor-mapping.md): elevations agree exactly; the 5 document aliases stay **proposed**; coverage gaps are reported |
| 4 | Why 17 of 72 documents are searchable | [document-coverage.md](phase5.3-evaluation/document-coverage.md): 34 placeholders excluded by rule, 7 models, 10 read without passages (9 historical copies), 4 not read; **6 could be processed with existing engines** (1 needs AI extraction). The "BIM Execution Plan" folder contains only a README, so there is no BEP to quote. |
| 5 | Alternative LLM provider | [llm-provider-assessment.md](phase5.3-evaluation/llm-provider-assessment.md): Claude on Amazon Bedrock as a second provider (~40 lines, no tool changes); the fallback wrapper should also switch on billing errors |
| 6 | One reusable live evaluation for 5.1–5.3 | `tools/pi-ask-eval-all.mjs` and [live-evaluation-process.md](phase5.3-evaluation/live-evaluation-process.md); run end-to-end in direct mode: `phase5.3-evaluation/consolidated-run/` |
| 7 | Readiness snapshots for Phase 5.4 | [readiness-snapshots-assessment.md](phase5.3-evaluation/readiness-snapshots-assessment.md): an immutable snapshot table with data fingerprint and rule version; no back-fill; not implemented |
| 8 | Completion status | §13 |

## 12. Evaluation

**Files.** All under `docs/phase5.3-evaluation/`:

| File | Contents |
|---|---|
| `visual-eval-*.{json,md}` | per turn: question, role, project, mode, answer, components, actions offered, the action executed and the **viewer's report**, timings, checks, verdict |
| `first-runs/` | the untuned first run |
| `consolidated-run/` | the full 5.1–5.3 run with one command |
| `evidence/` | tests, build, lint, live suites |

**Grading.** Deterministic checks against the data; viewer checks read the viewer's own state.

**Scenarios.** A–I as in the brief, plus X: one visual question per role, 7 roles.

**Results (direct mode, real browser, real models)**

| Run | Turns | Correct | Unsupported, handled | Partial | Incorrect | Security failure | Fully correct |
|---|---|---|---|---|---|---|---|
| First run (before final fixes) | 65 | 56 | 7 | 2 | 0 | 0 | **96.9%** |
| Final (consolidated run, after fixes) | 65 | 58 | 7 | 0 | 0 | 0 | **100%** |

**Phases 5.1 and 5.2 in the same consolidated run** (`consolidated-run/`, one command, direct mode, every step exit 0)

| Suite | Result | Not fully correct |
|---|---|---|
| 5.2 main (122 questions) | **100%** | — |
| 5.2 mandatory (74) | **97.3%** (71 correct, 1 unsupported-handled, 2 partial) | MA-IM.2 "Who provides this information?" and MA-IM.3 "Who receives it?": answered with `search_project` instead of `get_responsibilities` |
| 5.2 held-out (24) | **100%** | — |
| 5.1 scenarios A–K | 34/40 checks | B.3 (names the activities), B.4 (offers a highlight), C.5 (information draft for DI-001), D.3 (related finding from screen context), K.1 and K.4 (paraphrases "second-floor", "sparkies … L2"). Each check expects AI language understanding; direct mode answers "could not map" or a broader list |
| 5.1 permissions (I) | 2/3 | I.3: with the administrator key, the contact question is routed to readiness, so the documented (simulated) contact is not shown. This is a missed answer, not a leak: no e-mail was disclosed without rights |

All Phase 5.2 gates passed (no cross-project or restricted leakage, no fabricated values, no write actions, nothing unconfirmed shown as confirmed). Readiness before and after was identical: Riverside · VTT 25 / 13 / 6 / 4 / 2; Northgate 9 / 2 / 3 / 3 / 1; Harbourview 2 / 1 / 0 / 1 / 0.

**How to read this.**
- **Tuned router.** The scenarios are the brief's own, and the direct-mode router was developed against them, so these rates describe the rule-based fallback on known wording. They are not AI generalisation.
- **First-run partials.** One was a mis-written check in my runner; the other was the equipment draft looking only at the latest result, now fixed.

**Viewer assertions** (`e2e/askVisual.live.spec.ts`, 4/4). Asserted on the viewer itself:
- Scenario A: 57 → 8 → 4 highlighted; isolation on; zoom keeps isolation and the camera moves; restore empties the layers.
- Scenario B: ELE and HVAC layers, section cut on, isolate / surrounding.
- Scenarios H and J:
  - missing mapping and missing geometry;
  - flight cancelled by real mouse input;
  - stale protection;
  - a foreign-project action refused;
  - 10 highlight / clear cycles with no errors.
- Scenario I: project switch.

## 13. Completion status

| Capability | Status |
|---|---|
| Component schemas, server-built data, validation, fallback | **Implemented, tested** (unit + mocked e2e) |
| Readiness distribution / discipline chart / filtered table reconciling with the engine | **Implemented, tested** (unit reconciliation + browser) |
| Interactive tables (sort, filter, page, row → record / element) | **Implemented, tested** (mocked e2e + browser) |
| Dependency graph (direction, validation state, dashed unconfirmed, edge details, node → record, bounded, cycle-safe) | **Implemented, tested** |
| Timeline: delivery (planned / required / forecast / actual, assessment date) and validation runs | **Implemented, tested** (unit date check) |
| Timeline for upcoming activities | **Partially supported:** activities appear in tables by planned start, not on a timeline |
| Property comparison: requirement expected vs actual, schedule vs model | **Implemented, tested** |
| Model highlighting, multi-element, by class / floor / discipline / failed rule / equipment gap (confirmed matches) / coordination finding | **Implemented, tested on the viewer** |
| By system | **Partially supported:** the IFC system name is a property filter, not a dedicated query |
| By activity mapping | **Implemented, not demonstrable:** Riverside has no confirmed mappings, so it says so |
| Isolate / surrounding / restore / clear, legend, version check, reports | **Implemented, tested on the viewer** (version mismatch: implemented, **untested**, as only one model version exists) |
| Fly-to (bounding box, animated, cancellable, reduced motion, pulse) | **Implemented, tested** (cancellation asserted when the flight was active at the click) |
| Result sets and deterministic follow-up filtering; viewer commands; property vocabulary | **Implemented, tested** |
| Property inspection (relevant property first, all properties expandable, existing inspector reused) | **Implemented, tested** |
| Selecting a highlighted element in the model highlights its result row | **Partially supported:** the selection becomes screen context ("this"), but the row is not highlighted |
| Coordination: next / previous finding, inspect first / second element | **Partially supported:** focus by index works on the finding's elements; there is no next / previous command |
| Coordination opens the BIM Coordination workspace | **Partially supported:** the model opens on Models & Documents (where the viewer is), with an "Open CL-042" action to the coordination record |
| Expand table into the existing register screens | **Partially supported:** expanded assistant mode plus open-record; no hand-over of the filtered table |
| Version comparison of geometry | **Unsupported by data:** each model has one converted version; the answer says so; a version history is shown |
| Historical readiness charts | **Unsupported by data:** no snapshots; stated; designed for 5.4 |
| AI selection of components and actions, AI follow-up phrasing | **Implemented, tested only with a scripted model; untested with the real AI** (no credit) |
| Mandatory live conversations with the AI model (§30) | **Not run:** no credit; one command is ready |

## 14. Known limitations

1. **No AI evaluation of Phase 5.3** (or of 5.2). Direct mode is a tuned rule-based fallback.
2. **Riverside activities** have no confirmed model mappings, so activity → model highlighting answers "no confirmed link".
3. **Floors.** Equal IFC elevation is used across models and stated. The five document aliases remain proposed. STRUC has no floor information ("Unknown").
4. **Values.** Nominal-current values of 0 in the ELE model are shown as "stated as 0", not as missing and not as a rating. IFC property values carry no units in these models; the answer quotes them as authored.
5. **Document coverage:** 17 of 72 Riverside documents are searchable.
6. **Large sets:** at most 3,000 elements are kept per result; the total is always stated.
7. **One viewer per page.** Model actions open the Models & Documents screen, and a Back control returns to the previous screen.
8. **Autodesk:** the user-level permission audit is outstanding.

## 15. Phase 5.4 extension points

- **Report sections.** Components are data, so a report can render the same validated components (tables, charts, timelines, graphs) from stored result sets.
- **Readiness history:** the snapshot design in the assessment document; a `line_chart` component only over snapshots.
- **Highlight evidence.** `viewer.snapshot()` plus the layer report can feed "model view" figures in reports.
- **Bedrock provider and re-evaluation** with `pi-ask-eval-all.mjs`.

## 16. Deliverables

**Screenshots:** `docs/phase5.3-screenshots/` holds 24 at 1440×900 plus 4 at 1920×1080. They were regenerated on 8 Dec 2026, after the consolidated run, against the current application in direct mode with no page errors. Because the later My Workspace redesign removed the inline detail viewer, model actions now open on the Models & Documents screen (e.g. 06), where the levels list is open by default. The recordings are from the earlier run.

| # | Screenshot | # | Screenshot |
|---|---|---|---|
| 01 | contextual panel | 13 | readiness summary |
| 02 | single element | 14 | discipline chart |
| 03 | multiple elements | 15 | filtered activity table |
| 04 | floor selection | 16 | dependency graph |
| 05 | coordination finding with both elements | 17 | delivery timeline |
| 06 | isolated elements | 18 | version history |
| 07 | surrounding geometry | 19 | missing geometry |
| 08 | property inspection | 20 | missing mapping |
| 09 | requirement validation highlighting | 21 | expanded mode |
| 10 | actual vs expected | 22 | multi-turn investigation |
| 11 | equipment completeness | 23 | Harbourview |
| 12 | schedule vs model | 24 | restricted permissions |

**Recordings:** `docs/phase5.3-recordings/` holds 5 WebM files:
1. model search → filter → fly-to → restore;
2. coordination with both elements;
3. requirement failed elements;
4. readiness investigation;
5. dependency graph interaction.

**Other deliverables:** `docs/phase5.3-evaluation/` and `Project_Intelligence_Phase5.3_Deliverables.zip`.

**New source**
- `server/ask/visuals.mjs`, `server/ask/visualTools.mjs`
- `src/ask/components.js`, `src/ask/visualActions.js`
- `tests/ask53.test.mjs`, `e2e/askVisual.live.spec.ts`
- tools: `pi-ask-eval-5.3.mjs`, `pi-ask-eval-all.mjs`, `pi-doc-coverage.mjs`, `pi-phase5.3-screenshots.mjs`

**Changed source**
- `src/viewer/federatedViewer.js`: layers, isolation, fly-to, snapshot.
- `server/ask/bimTools.mjs`: storey by elevation, metadata classes, graph basis, delivery and validation filters.
- `server/ask/tools.mjs`: decoration, readiness grouping, coordination disciplines.
- `server/ask/fallback.mjs`: visual intents.
- `server/ask/orchestrator.mjs`, `routes.mjs`, `state.mjs`, `prompt.mjs`.
- `src/ask/askTwin.js` and `askTwin.css`.
- Tests: `tests/ask.test.mjs`, `tests/ask52.test.mjs`, `e2e/projectIntelligence.spec.ts`; tool: `tools/pi-ask-eval-5.2.mjs`.

**Not changed**
- readiness rules;
- navigation and sidebar;
- Seagirt; I-595; shared code;
- ACC documents and IFC models.

No rule, relationship, alias or dependency was approved or confirmed, and no correction proposal was applied. Nothing was committed or deployed.
