# Information Delivery: UX redesign and dependency intelligence

This is a presentation-layer change. Readiness, delivery reconciliation, priorities, validation states and project data are unchanged. No pending relationship is validated automatically, and nothing is sent.

**Regression reference:** Riverside Commercial Building, scenario 2026-12-12, next 12 weeks. Every figure on the screens comes from the existing engines, not from hard-coded values.

## What changed

| Area | Before | After |
|---|---|---|
| Structure | Critical Deliverables, Delivery Status and Dependencies, each with its own layout and side panel | The same three tabs. Each one is a full-width table or graph; details open on request in **one shared investigation modal** (the My Workspace component). |
| Critical Deliverables | A narrow table beside a permanent detail panel. One "status" mixed lifecycle, lateness and impact | A full-width table with **three separate columns**: Delivery status (lifecycle), Health (dates) and Construction impact. KPI cards filter the table, with a note that the categories overlap. Sortable columns and a **View** button on each row. |
| Deliverable modal | — | Header pills for the three dimensions. Tabs: **Overview** (submission due, site need, revision, responsible, impact, problem, next action), **Review & versions**, **Dependencies**, **Affected activities**, **Evidence**. The primary action depends on the state (see below). **More** lists View dependencies, Open the activity, Ask the Twin, Copy reference and Full investigation. |
| Delivery Status | A single bar whose meaning was unclear; register limited to the work items | **Two summaries of the same N deliverables:** *Delivery lifecycle* (submitted, reviewed, authorised) and *Delivery health* (available when needed, dates as of the assessment). The denominator is stated on both. Below is the **complete MIDP register**: lifecycle segments, responsible role and type filters, search, sort by submission or site need, and View on every row, including authorised ones. |
| Dependencies | A small fixed graph, selected from a list of IDs | The **Dependency Explorer**. It has a searchable picker (names and IDs), a large graph, and zoom, pan, fit, reset and full screen. You can choose upstream, downstream or both, and show or hide used relationships and suggestions. Its metrics are status, direct downstream, all downstream (bounded), construction activities, mandatory blockers and items needing confirmation. A plain-language explanation and node and edge details are included. A node opens in the same shared modal. |
| Cross-screen | — | ACT-105 → DEL-025 → View dependencies → **Return to My Workspace · DEL-025** restores the workspace with ACT-105 selected and reopens it. The assessment stays the same. |

## Three dimensions (`src/ui/deliveryDims.js`)

All three are labels over existing results; no new calculation.

| Dimension | Source | Values |
|---|---|---|
| Lifecycle | `/intel/delivery` `state` and its label | Expected – not submitted, Submitted, Under review, Returned, Authorised for intended use, Unknown |
| Health | `/intel/delivery` `progress` plus dates | Complete; On track; At risk; Forecast late (a promised date after the site need); Due today; **Overdue N d** (planned submission passed and not submitted or returned); Missing / late |
| Construction impact | The readiness engine's prerequisite links (`/intel/overview` activities) | Blocks ACT-x (blocker), At risk: ACT-x (risk), Related to ACT-x (documented only), No confirmed impact |

### Primary action in the modal

The primary action follows the lifecycle state:

| State | Primary action |
|---|---|
| Expected | Draft submission request |
| Submitted, Under review | Draft review reminder |
| Returned | Draft resubmission request |
| Authorised | None |

The server's single suggestion for DEL-025 was "Draft recovery request". That draft is still in **More**. "Recovery" suggests a programme recovery, which is not what an unsubmitted model needs first. All drafts open the existing Phase 5.4 editor. Nothing is sent.

## Calculation audit

Nothing here is a calculation error. Two cases are **different definitions shown under similar words**; the screens now say which definition they use.

1. **Lifecycle 18 / 5 / 4 vs health 18 / 2 / 4 / 3.** These are two dimensions of the same 27 deliverables:
   - Lifecycle: authorised 18; submitted or under review 5 (4 + 1); expected 4.
   - Health: complete 18; on track 2; at risk 4; late 3.

   Both summaries now state "of 27" and "of the same 27".
2. **The earlier recording (4/5/18 and 2/5/2, Overdue 5) vs today's screens.** The recording was made at an assessment date of **8 Dec 2026**, and the screens use 12 Dec. Several submission dates (5 Dec, 8 Dec) fall between the two dates. The figures match their own dates.
3. **"Overdue" KPI 7 vs health "Overdue" 3 — open finding.** The Critical Deliverables KPI counts an open deliverable as overdue when its planned submission date has passed, **whatever its lifecycle state** (`server/workspace/projection.mjs:193`).

   Of the 7, three are not submitted (DEL-025, DEL-071, DEL-072). Four were submitted on time or late and are waiting for acceptance (DEL-021, DEL-022, DEL-027 under review; DEL-026 submitted). Their health reads *At risk* or *On track*.

   The table shows both columns side by side, so a user who filters on "Overdue" will see "Under review / At risk" rows. **Recommendation (not done, server label):** rename the KPI "Past submission date", or split it into "Overdue – not submitted" and "Past due – awaiting acceptance". A decision is needed; the readiness logic was not changed.
4. **DEL-025 primary action.** The server says "Draft recovery request"; the client shows "Draft submission request" by state (above). This is a presentation override, not a logic change.
5. **DI-001 chain.** DI-001 → DI-002 → DI-003 → DEL-025 → ACT-105 → ACT-110 are all **imported register** relationships, so they are *used* (solid lines). Riverside has no suggestions on that chain, and "Need confirmation" shows 0. Suggestions elsewhere are dashed, counted separately, and never shown as mandatory blockers.

## Reused components

- The **investigation modal** and headless workspace (`mountWorkspace({ headless: true })`, `investigate(id)`) from My Workspace; the return chip is now section-aware ("Return to My Workspace · DEL-025").
- The **item endpoint** `/intel/workspace/items/:id` now also returns an authorised (done) deliverable when asked by ID (`alsoInclude`). Priority lists are unchanged.
- `/intel/delivery`, `/intel/overview`, `/intel/knowledge/dependencies` (new `?list=1` gives labelled items for the picker; same rights checks).
- The Phase 5.4 draft editor, reports and Ask the Twin.

## Roles

The role tab sets (`src/model/navigation.js`) are unchanged. Each role's tabs now use the shared components.

| Role | Information Delivery tabs | What changed |
|---|---|---|
| Project Manager | Critical Deliverables · Delivery Status · Dependencies | All three redesigned tabs |
| Information Manager | MIDP / TIDP · Exchanges · Delivery Status | The MIDP register with two summaries and the shared modal |
| BIM Manager | Model Deliverables · Delivery Status | The full-width table with three dimensions and the shared modal |
| Document Controller, others | No Information Delivery hub (Document Management, Engineering, …) | Not changed. Their MIDP-based tabs (e.g. Delivery Deadlines) get the new register |

## Screenshots and recording

- `docs/ux-delivery-screenshots/before/`: 8 views.
- `after/`: 15 views:
  1. Critical default
  2. Blocking work filter
  3. DEL-025 Overview
  4. Review & versions
  5. Affected activities
  6. Delivery Status default
  7. Pending approval
  8. Explorer default
  9. DI-001 dependencies
  10. Selected relationship
  11. Information Manager
  - 12a: ACT-105 → DEL-025
  - 12b: DEL-025 dependencies with the return chip
  - 1366×768 and 1920×1080 checks
- Recording: `recording/information-delivery-tabs-investigation-dependencies.webm`. It shows the tabs, KPI filter, modal tabs, Delivery Status filters, Explorer search, zoom and fit, edge details, and the round trip ACT-105 → DEL-025 → dependencies → return. The run had no page errors.

## Tests

| Suite | Result |
|---|---|
| `e2e/deliveryUx.live.spec.ts` (new) | 4/4. Covers: **A, B, H** (full width, KPI counts and filters from the engine, three dimensions on DEL-025, modal tabs and primary action, sort kept after closing); **C** (both summaries sum to `/intel/delivery` total; complete register; Pending filter; an authorised deliverable opens with no primary action); **D, E, G** (picker by name; exactly the graph's nodes and edges; suggestions counted from the API; zoom and fit; edge "Mandatory for readiness"; one modal only); **F, I, J** (the round trip with the assessment and record kept; role routes; another project does not list DI-001) |
| `e2e/workspace.live.spec.ts` | Delivery and knowledge tests updated for the new layout |
| Regression run on a quiet server (8 Dec 2026) | Live: workspace 14/14, workspaceUx 3/3, overviewUx 2/2, askVisual 4/4, reports 1/1, deliveryUx 4/4. Mocked e2e 23/23. Unit 180/180. Lint clean (src, server). `npm run build` passes. |

## Limitations and open decisions

- **Overdue KPI definition** (audit item 3): a product decision is needed.
- **Dependencies tab:** no assessment toolbar. The graph does not depend on the assessment date. The shared assessment is kept and used again on the other tabs.
- **Explorer depth:** the graph is bounded to 4 steps each way ("All downstream (bounded)"); no delay is calculated along the chain.
- **Column selector:** not added; columns are fixed per register.
- **Ask the Twin:** it receives the record through the URL and screen context; the selected graph node is not passed as structured context. Live LLM answers were not tested (no API credit); only deterministic paths were tested.
- **Synthetic records:** Riverside deliverables are labelled "synthetic record" / "Synthetic demonstration record (unverified)", as before.
- **Stability fix:** view click and change handlers now return early after a view is destroyed. Fast tab switching had produced a null-element error in `delivery.js` during the recording; the same guard was added to the workspace and knowledge views.
