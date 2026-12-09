# Project Manager: viewport optimisation and Construction Readiness redesign

This is a presentation-layer change. Readiness calculations, prerequisite classifications, dependency validation states, pending mappings, floor aliases, provenance and server permissions are unchanged. No model mapping was fabricated, no dependency was confirmed and nothing was sent.

**Regression reference:** Riverside Commercial Building, live assessment 8 Dec 2026, next 12 weeks. The engine still gives 24 activities: 16 checks passed, 5 at risk and 3 blocked. ACT-105 has 7 blockers and 0 risks, starts 15 Dec, finishes 19 Dec, is owned by the Electrical package manager, and its successor is ACT-110 on 20 Dec. The tests read all of these from the APIs; none is hard-coded.

## 1. Root cause of the model positioning

Measured with `tools/pi-ux-pm-screenshots.mjs` (browser box measurements, not screenshots). Results are in `docs/ux-pm-screenshots/{before,after}/layout-measurements.json`.

| Hypothesis | Finding |
|---|---|
| **Container height (CSS flex / grid)** | **Cause.** The Overview container had `min-height: calc(100vh - 80px)`, a minimum and not a height, so its grid row grew to the right column's content: six Needs attention rows plus the weekly chart. The viewer and its canvas stretched with it. At 1366×768 the canvas ran from y 379 to y 950 in a 768 px window. With Ask the Twin open at 1440×900 it ended at 961 (61 px page scroll). The camera fitted the building into that whole canvas, so the building appeared low and partly below the window |
| **Section clipping in the fit** | **Second cause.** With the saved "section above L2" active, `fitView` framed the full building height. The floors above the cut were invisible but still in the frame, which left an empty band above the visible part. The fit now uses the clipped bounds (below) |
| Camera target or offset, saved camera, bounding volume | Not the cause. The fit solves the range from the frame's corner points with the canvas's real aspect ratio; the error came from the canvas size and the frame height |
| Resize handling | Contributing. The Overview never refitted when its container changed (Ask the Twin, sidebar, window). It now does |

**Fixes**
- **Layout.** The Overview is exactly the window below the 57 px header (`.ov2 { height: calc(100vh - 57px) }`). The page wrapper has no height of its own, so `height: 100%` resolved to auto. The model column fills the remaining height; Needs attention scrolls inside its panel; `min-height: 0` is set along the chain. Windows under 700 px tall fall back to a 460 px model with controlled page scrolling.
- **Framing.** `visibleFrame()` (`federatedViewer.js`) caps the frame's top at the section height when a section is on. The section is a horizontal plane in the same IFC-metre frame that keeps everything below it, so the clipped bounds are reliable. Floors (`storeyLevels`) and hidden models were already accounted for. No geometry or transform is changed.
- **Refit on resize.** A `ResizeObserver` on the viewer resizes the canvas and re-runs the current context's fit instantly when the container size changes (Ask the Twin, sidebar, window, full screen), unless the user has moved the camera since. A filter or context change fits again. The camera is not reset on ordinary renders.
- **Vertical space.** "24 activities" is shown only when filters are active (the Activities card says it otherwise). The "Linked to the filters" row is shown only when it discloses something: floor mapping, a missing mapping or a located activity. KPI cards and the weekly chart are more compact. **Fit view** is a labelled button.

**Measured (CSS px, page scroll inside the content area)**

| View | Before: scroll · canvas bottom / window | After |
|---|---|---|
| Overview 1440×900 | 0 · 823 / 900 (viewer 443 px) | 0 · 846 / 900 (viewer 511 px) |
| Overview + Ask the Twin 1440×900 | **61** · **961** / 900 | 0 · 846 / 900 |
| Overview 1920×1080 | 0 · 1003 / 1080 | 0 · 1026 / 1080 (viewer 724 px) |
| Overview 1366×768 | **237** · **950** / 768 | 0 · 714 / 768 |
| Activity Investigation 1440×900 | **839** · canvas 1,135 px tall | 0 · no viewer until requested |
| Activity Investigation 1920×1080 | **505** | 0 |
| Activity Investigation 1366×768 | **971** | 35 before the 420 px minimum; then fits |

The framing is verified on the rendered frame: the model's pixel bounding box in a capture of the canvas must be inside the canvas and its centre within 20% of the canvas centre. This was checked for the default (saved section), Electrical only, Level 3, section cleared, Ask the Twin open, and the sidebar collapsed (`e2e/pmUx.live.spec.ts`, test A).

## 2. Activity Investigation

The three-column page (long list, 1,135 px viewer, cards on the right, dependency chain below) is replaced by a **fixed-height two-section workspace** sized to the window. The whole page never scrolls.

- **Activity navigator (about 23%):**
  - search, plus All / Blocked / At risk / Passed with counts;
  - rows show ID, planned start, a name on up to two lines, the status dot and the number of blockers or risks;
  - the list scrolls on its own, and the selected activity stays in view.
- **Investigation (about 77%):** a fixed summary, five tabs with their own scroll, and a fixed action footer.
  - **Summary:** activity ID, name and status; planned start → finish; responsible; blockers · risks; successor; the engine's explanation.
  - **Overview:**
    - Category counts from the engine's prerequisites, verified against the records: drawing / document reviews 2, model and information delivery 1, coordination 3, procurement 1, giving 7 blockers. Upstream inputs are not counted.
    - Why; the most important outstanding prerequisites, with owners and dates; responsible; successor work; next action.
    - **Inconsistency reported for review:** CL-042, CL-043 and CL-044 are superseded in the coordination register but are still mandatory prerequisites of ACT-105. They are reported, not removed.
  - **Prerequisites:**
    - Compact expandable rows grouped by type: name, ID, type, state (including "review outstanding" for an unreviewed coordination gate), gate and category (contractual / engineering / logistics, protected, cross-disciplinary), responsible, required date, recovery.
    - Filters: Outstanding, Blockers, Risks, Insufficient evidence, Passed, All.
    - Expanding a row shows its condition, why it matters, the recommended action and the source. **View** opens the shared investigation modal (the My Workspace component); **Evidence and responsibility** opens the existing evidence drawer.
    - At 1440×900 all seven ACT-105 rows are in one scrollable tab body.
  - **Dependencies:**
    - The shared Dependency Explorer (from Information Delivery), centred on the activity: upstream inputs, prerequisites, the activity and its successors.
    - Fit, zoom, pan, direction and validation filters, legend, node details.
    - The graph fits the tab: its minimum fit scale went from 0.35 to 0.12, so a tall graph is no longer cut.
    - The explorer's own record summary is hidden here; it only knows information records, so it read "not recorded" for an activity.
    - A note says the upstream inputs explain DEL-025 and are not ACT-105 blockers. DI-001 → DI-002 → DI-003 keeps its recorded validation state.
  - **Model:**
    - The viewer is mounted only here.
    - **With a confirmed mapping:** the exact elements are highlighted and fitted, with model, storey, element count and geometry coverage, plus Isolate and Restore.
    - **Without one (ACT-105):** "Model mapping required — nothing highlighted.", the number of pending proposals (not used), and Review mapping for administrators.
    - **View Level 2 context (approximate):** shows the schedule's floor, labelled "floor context, not an element mapping", with nothing highlighted and the visible floor fitted.
  - **Evidence:**
    - The schedule record and its evidence sources.
    - Each prerequisite's register and row, validation basis and provenance, labelled "Actual ACC data" or "Simulated workflow record".
    - Excerpts open on request; technical metadata (rules version, assessment date, mapping state) is folded.
- **Footer:**
  - Ask the Twin, Generate report, View DEL-025 (in the shared modal) and Dependencies.
  - **One primary action:** **Draft recovery request** for a blocked or at-risk activity, through the existing draft editor; none for a passed activity.

## 3. Look-ahead and Issues & Risks

- **Look-ahead:**
  - window-height; the schedule scrolls inside its panel under a **fixed header**;
  - a **Finish** column was added next to Start; table, Gantt and filters are unchanged;
  - an activity opens the investigation already selected; the look-ahead's scroll position is kept on return.
- **Issues & Risks:**
  - the shared full-width register and modal;
  - an **Active / Superseded / All** switch (no superseded records in this scope);
  - a **Project impact** column ("Blocks ACT-105", "At risk: ACT-106"; for an activity row, the successors it exposes).

**Data observation:** the register counts 5 blocking prerequisites, while ACT-105 alone has 7 blockers. CL-042…044 are superseded and therefore kept out of the active register, but the readiness engine still counts them (see §2). This is reported, not changed.

## 4. Cross-screen navigation

Overview → Needs attention → ACT-105 (shared modal) → Full investigation → Prerequisites → DEL-025 (shared modal) → More → View dependencies (Information Delivery › Dependencies) → **Return** chip back to the investigation.

The investigation tab (`iatab`) is part of the URL, so the return restores the activity and the Prerequisites tab. The project, assessment date and horizon are the shared assessment context.

Needs attention's locate action: when the activity has no confirmed mapping, the disclosure offers **show Level 2 context (approximate, not a mapping)**. It applies the floor filter with its usual "not confirmed as Level 2" disclosure and never moves to unrelated geometry.

## 5. Components reused

| Component | Use |
|---|---|
| Shared viewer and viewer panel | `setLevel`, `setHighlight`, `boxOf` / `flyToBox`, `fitView`; one viewer, re-attached, never duplicated |
| Shared investigation modal | Through the headless My Workspace instance |
| Dependency Explorer | The same explorer as Information Delivery |
| Existing tools | Evidence drawer and knowledge section, draft editor (`recovery`), Generate report (readiness templates), Ask the Twin |
| Engine endpoints | `/intel/activities/:id`, `/intel/overview` |
| Registers | Coordination and model-quality registers, used to identify superseded records |

## 6. Tests

- **`e2e/pmUx.live.spec.ts` (new), scenarios A–P.** All four pass. They cover:
  - **A, B, D:** three resolutions, no page scroll, canvas inside its container and the window, drawing size = CSS size × DPR, the model's pixels inside and centred, the saved section on.
  - **C:** Electrical only, Level 3 and section cleared, each reframed.
  - **E:** Ask the Twin open (narrower canvas, still framed) and sidebar collapsed.
  - **F:** the summary from `/intel/activities/ACT-105`; category counts sum to the engine's outstanding prerequisites.
  - **G:** the activity list scrolls while the page does not.
  - **H:** every tab keeps ACT-105.
  - **I:** every outstanding prerequisite reachable without page scrolling; expanded details; DEL-025 in one modal; recovery as primary action only when not passed.
  - **J:** every graph node from the API is drawn, and the fitted graph lies inside its stage.
  - **K:** no viewer without a mapping.
  - **L:** Level 2 context labelled approximate, 0 highlighted, a floor filter set, framed.
  - **M:** ACT-105's existing proposal is confirmed with the Data & Mapping request; exactly its ELE elements are highlighted (count, first, last, none in HVAC); the mapping is removed and the state checked.
  - **N:** the cross-screen round trip with the return chip, the activity, `iatab` and the assessment period kept.
  - **O:** Northgate shows no Riverside records.
  - **P:** the navigator's counts equal the engine's summary.
- **Updated:**
  - mocked investigation tests: tabs and compact rows, the cross-disciplinary tag kept;
  - live investigation and mapping tests: the dependency graph and the Model tab.
- **Regression:** see §8.

**Incident during testing, fixed:**
- The first version of test M sent its cleanup DELETE without a JSON content type. The server refused it (415), so ACT-105's mapping stayed confirmed.
- It was found by the next screenshot run, removed by hand, and the state verified as back to `mapping_required` with the ELE proposal pending again.
- The test now sends JSON and asserts the cleanup.

## 7. Limitations

- **No confirmed activity → element mappings** exist in this data, so the Model tab normally shows the mapping-required state. Exact highlighting is verified with a temporarily confirmed existing proposal.
- **Floor context** is the schedule's level, filtered by storey elevation in the viewer. It is approximate by design and labelled so.
- **Dependency graph:** text is small when the whole graph is fitted; zoom gives detail. The explorer's own summary is hidden inside the investigation (§2).
- **Ask the Twin** receives the activity through the URL context. Live AI was not tested; only deterministic interactions were.
- **Windows under 700 px tall:** the Overview falls back to controlled page scrolling and the investigation to a 420 px minimum height.

## 8. Regression run

| Suite | Result |
|---|---|
| Unit | 180/180 |
| Lint (src, server, tools) | clean |
| Mocked e2e | 23/23 |
| Live: pmUx (new) | 4/4 |
| Live: workspace · overviewUx | 14/14 · 2/2, after updating assertions to the new layout: the investigation tabs and rows; the linked note and scope line shown only when they add information |
| Live: bimManagerUx · workspaceUx · deliveryUx · askVisual · reports | 5/5 · 3/3 · 4/4 · 4/4 · 1/1 |
| `npm run build` | passes |
| ACT-105 mapping state after all runs | `mapping_required` (unchanged) |

A first full run overnight timed out broadly: 15-minute test timeouts, a browser launch timeout and a 77-minute build, from the machine being suspended. It was re-run on an active machine with the results above.

## Deliverables

- `docs/ux-pm-screenshots/before/` and `after/`:
  - 13 views (Overview default, section above Level 2, Electrical only, Ask the Twin open, Look-ahead, investigation Overview, all prerequisites, expanded prerequisite, dependency graph, mapping unavailable, Level 2 context, Evidence, Issues & Risks);
  - 1920×1080 and 1366×768 Overview and investigation;
  - `layout-measurements.json`.
- Recording: `recording/project-overview-and-activity-investigation.webm`. It shows the Overview without page scrolling, discipline and floor changes, ACT-105, its blockers, the dependency graph, Level 2 context, Evidence and the return to the Overview.
