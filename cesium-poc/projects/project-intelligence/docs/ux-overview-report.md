# Project Overview: UX simplification and model synchronisation

This is a presentation-layer change only. Readiness, coordination semantics, engineering dependencies, validation states, mappings and project data are unchanged.

**Regression reference:** Riverside Commercial Building, scenario 2026-12-12, next 12 weeks. The screen still shows 24 activities, 16 checks passed, 5 at risk and 3 blocked (from the engine, not hardcoded).

## What changed

| Area | Before | After |
|---|---|---|
| Header | Role banner, project heading, Import registers and Open look-ahead | One compact line: project, assessment, horizon, demo tag. **Open look-ahead** is the primary action. Import registers and Data sources sit under "⋯", for administrators only. The Overview role banners (PM, BIM Manager, Information Manager) are removed; their shortcuts are covered by the filters and Needs attention. |
| Filters | Discipline, level, zone, owner and status side by side; one Reset | Discipline, floor, readiness. Zone and owner are under **More filters**. Each active filter is a chip with ×, plus **Reset all**, plus the scope ("1 of 24 activities"). KPI percentages say whether they are of the filtered activities. |
| Layout | Model and Needs attention, then the chart below the fold | The model at about 65%, Needs attention and the weekly readiness at about 35%, and a compact sources footer. At 1440×900 and 1920×1080 everything is visible without page scrolling; at 1366×768 the weekly chart needs a short scroll. |
| Needs attention | First activity permanently expanded, with a long next action | Consistent compact rows: name, ID, date, floor, status, and blocker/risk counts. Existing priority order, 6 rows, View all. **View** opens the shared investigation modal (the same component as My Workspace: Overview, Blockers, Dependencies, Evidence, actions, full investigation). **⬡ Locate in model** where supported. |
| Weekly readiness | Distribution and chart; a click left for the look-ahead | Compact distribution and weekly planned-start columns. **A status click filters readiness; a week click filters** Needs attention and the model, shown as a chip. Labelled "planned starts · not a history". |
| Model | Independent of the filters; generic "Levels"; a saved cut shown only as a footnote | **Linked / Free** toggle. The active models, levels ("All levels", "L2", "2 levels selected") and **section** are shown, with **Clear section**. Added: Fit all, Fit selection, Restore visibility, Clear highlights, and Open in Models. Existing kept: fullscreen, xray, section, pan/orbit, with tooltips. |
| Sources | One line | Expandable. It separates the ACC connection, last successful read, the assessment, actual IFC geometry and simulated workflow records, and notes that a connection does not mean every register is current. |

## Linked view

Linked is the default; the choice is remembered per project.

| Filter | Model behaviour |
|---|---|
| Discipline | The discipline's models, plus the reference model (ARK) as translucent context. Matching uses the project's own model metadata, any codes. A discipline without a model is disclosed. |
| Floor | A section above the **reference model's storey of that name** (Level 2 → ARK `Level_02`). Other models are cut geometrically and are **not** claimed to be on that floor. Example message: "Not confirmed as Level 2: ELE 02_Kerros (same elevation) — shown only by the geometric cut". Pending mappings are not approved. Without a same-name reference storey, the floor is not applied and that is said. |
| Readiness, week or Locate | Only **confirmed** activity elements (`/intel/model-mappings/<activity>/elements`), coloured by readiness, for up to 12 activities. Activities without a confirmed mapping are listed; nothing is shown for them and no location is guessed. Unrelated geometry is never marked. Example for Electrical + Level 2 + Blocked on Riverside: "0 of 1 matching activity has confirmed model elements … ACT-105". |
| No floor filter | The project's saved view (Riverside: a cut above Level_02) is applied as a **visible** "Section above L2 (saved view)" with **Clear section**. Once cleared it stays off; a floor filter replaces it. |
| No matching activities | Stale highlights are removed. The discipline and floor context stays, with "Geometry exists, but no scheduled activities match these filters". |
| Camera | Moves only when the shown context changes (a signature check), with cancellable flights. A sequence number means an older asynchronous update never overwrites a newer one (Scenario I). |

**Free view:** switching models, levels, X-ray or the section, or clearing highlights, never changes the figures. A manual model change in linked view switches to free view and says so. **Sync with dashboard** links it again.

## Reused components

- **Readiness:** `/intel/overview`, `readinessKpis`, `prioritise` (unchanged priority).
- **Assessment toolbar:** gained the options `more` and `reset`.
- **Viewer:** the shared viewer and its panel, which gained a manual-change callback, per-model visibility, `sectionAt`, `state()`, `restoreAll()` and the levels label.
- **Investigation:** the My Workspace investigation modal, through a headless workspace instance (`investigate(id)`), not a copy.
- **Mappings:** the Phase 5.3 model mapping endpoint.

## Screenshots and recording

`docs/ux-overview-screenshots/before/` and `after/` contain:
1. the default view;
2. the Electrical linked view;
3. Electrical + Level 2 + Blocked;
4. free HVAC view;
5. empty results;
6. section and floor controls;
7. the ACT-105 modal;
8. full-screen model.

`after/` also has `res-1920x1080.png` and `res-1366x768.png`. The recording is `recording/project-overview-linked-free-investigation.webm`, showing the same interactions.

## Tests

- **`e2e/overviewUx.live.spec.ts` (new, 2/2):**
  - Scenario A: the viewport fit and no expanded activity.
  - B: Electrical → ARK + ELE visible, no highlights.
  - C: Level 2 section, ELE 02_Kerros disclosed as unconfirmed.
  - D: counts equal the engine's filtered summary; ACT-105 without a mapping is disclosed and not highlighted.
  - E: free HVAC changes no KPI text; Sync relinks.
  - F: the empty state, no layers.
  - H: Clear section, the levels label, a manual level change → free view.
  - I: four rapid discipline changes, the last one wins.
  - G: the ACT-105 modal with its four tabs; closing keeps the filters and visible models.
  - J: Northgate has its own filters.
- **Mocked e2e (23/23):** the overview tests were updated for compact rows, the modal and the header text.

## Limitations and mappings

- **No confirmed activity mappings on Riverside:** Riverside Commercial Building has no confirmed activity → element mappings, so readiness filters highlight nothing there and say so. Riverside · VTT has finding highlights, used in My Workspace.
- **Floors:** only ARK storeys match dashboard floor names (`Level_0N`). The ELE `0N_Kerros` storeys are disclosed as elevation matches, not confirmed. STRUC and HVAC have no storey of that name, and the cut is geometric.
- **Colours in free view:** the viewer's existing "services by discipline" colouring shows some HVAC systems in red. That is a system colour, not a readiness state; changing the viewer palette was out of scope.
- **Ask the Twin:** it receives the dashboard context through the URL and screen state (project, role, assessment, filters). The linked/free mode and the located activity are not yet passed as structured context. The Phase 5.3 visual actions still drive the same viewer. Live LLM behaviour remains untested (no credit); only deterministic interactions were tested.
- **Small screens:** at 1366×768 the weekly chart sits below the fold.
