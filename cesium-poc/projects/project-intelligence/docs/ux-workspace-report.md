# My Workspace: UX simplification and progressive disclosure

This is a presentation-layer change only. Readiness, priorities, validation, equipment, coordination semantics, responsibilities and project data are unchanged.

**Regression reference:** Riverside Commercial Building, scenario 2026-12-12, next 6 weeks. The screen still shows 24 upcoming, 16 ready, 5 at risk and 3 blocked (shown by the engine, not hardcoded). Superseded findings keep their disclosure.

## Before and after

| | Before | After |
|---|---|---|
| Default layout | Two columns. The left column held KPIs, a widget and a narrow table. The right column held a **permanent, auto-selected** detail panel (the first activity opened on load). | One full-width column: compact header, assessment toolbar, KPI cards, the role's summary widget and a **full-width priority table**. Nothing is selected or opened on load. |
| Table | 9 rows; long text; no View action; no sorting | 15 rows, then "Show more". A concise title with "ID · floor" on a second line. Counts such as "7 blockers · 3 reviews outstanding" instead of descriptions. Sortable columns. Whole row clickable plus an accessible **View** button. |
| Details | Always on screen; the five questions, all blockers and tabs at once | Level 2: **one shared investigation modal** on request. Level 3: **Full investigation** (the existing screens). |

Screenshots are in `docs/ux-workspace-screenshots/`: `before/` (7 roles, default) and `after/`. For each role the "after" set has the default view, the investigation modal and a detailed tab. For the coordinator and the modeller it also has the Riverside · VTT model tab, the full investigation and the return. Plus 1366×768 and 1920×1080 checks.

Recording: `recording/project-manager-workspace-investigation.webm` shows:
1. the workspace;
2. ACT-105;
3. Overview → Blockers → Dependencies → Evidence;
4. DEL-025 opened from the blockers, then Back;
5. closing the modal;
6. ACT-115;
7. Full investigation;
8. Return to My Workspace.

## Components

**New, shared**
- `src/ui/investigationModal.js` and `.css`, the modal framework:
  - fixed header, tabs and footer; only the body scrolls; the background is dimmed and locked with its scroll position kept;
  - Escape and Close; focus moved in, cycled with Tab and returned to the row;
  - one instance only (a new record replaces the content; nothing stacks);
  - `hide()`/`show()` while a draft drawer or report is in front;
  - a secondary-action menu.
- The same module provides the "Return to My Workspace" chip used after a full investigation.

**Reused unchanged**
- The workspace API (`/intel/workspace`, `/intel/workspace/items/…`).
- The five-question summary, next action, outstanding prerequisites, dependency chain, evidence and provenance renderers, and the shared viewer panel with its highlight, fly-to, isolate, restore and properties.
- The role actions and the shared draft editor (Phase 5.4).
- The Phase 5.4 Generate report dialog and preview.
- Ask the Twin and the existing full-investigation screens.

**Changed**
- `src/views/workspace.js`: My Workspace layout, table, modal tabs, state keeping. Hub registers keep their side-panel layout.
- `src/viewer/federatedViewer.js`: unchanged by this work.
- `src/ask/askTwin.js`: a question asked from elsewhere waits for the panel to load. This fixed a race where the new question disappeared.

## Role-specific behaviour

The tabs depend on the record type and role. A tab without content is not shown: no Model tab without confirmed elements, no Blockers tab without prerequisites.

| Role | Default | Modal tabs |
|---|---|---|
| Project Manager | Readiness bar and full-width activity table | Overview · Blockers · Dependencies · Evidence |
| BIM Manager | Model quality by model and findings table | Overview · Validation · Affected elements · Evidence |
| Information Manager | Delivery timeline and delivery/exchange table | Overview · Responsibilities · Dependencies · Evidence |
| BIM Coordinator | Coordination findings table (location, review state, activities) | Overview · Affected elements · Model · Evidence; Full investigation opens Models & Documents with the finding highlighted |
| Document Controller | Delivery timeline and document table | Overview · Review · Versions · Evidence |
| Design Engineer | Inputs and gaps table | Overview · Technical data · Dependencies · Evidence |
| BIM Modeller | Tasks and corrections table | Overview · Properties · Model · Evidence; Full investigation for 3D work |

## The modal

**Overview:** for an activity, a count line, the first three blocking prerequisites and "See all N prerequisites". Then Problem, Potential impact, Responsible, Starts, and one Next action line.

**Blockers:** a table of prerequisite, type and gate, status, required date, responsible and recovery commitment. Blocking, risk and missing evidence are told apart, and "review outstanding" is labelled. A row expands in place to show the release condition, why and source. **Investigate DEL-025** replaces the modal content, with **Back**.

**Footer:**
- previous and next records, in the table's order;
- **More**: the remaining role actions, Ask the Twin about this, Generate report…, Copy record reference, Open full investigation;
- **one primary action**, for example "Draft recovery request".

**Hand-offs:**
- **Drafts:** the modal steps aside while the draft drawer is open and returns unchanged.
- **Ask the Twin:** the modal closes, so there is never a large chat and a large modal at once. The record stays selected in the URL context, so Ask the Twin receives it; a "Back to CL-042" button reopens the investigation.
- **Generate report:** opens the existing Phase 5.4 dialog (filter scope). A per-record report scope is not offered, because only some report sections honour a record filter.
- **Full investigation:** saves the workspace state (KPI filter, type, sort, page size, scroll, selection) and navigates. A chip returns to the workspace with that state restored.

## State and security

- **What is kept:** closing the modal keeps filters, KPI, sort, pagination and scroll; the workspace is not reloaded.
- **Stale content:** a sequence number discards a slower response for an earlier record.
- **Assessment changes:** a change of assessment context closes the modal.
- **Permissions:** details come only from the server's item endpoint, which applies the session's rights; the role is a perspective. A deep link (`item=`) selects a row but does not pop up.

## Tests

| Suite | Result |
|---|---|
| `e2e/workspaceUx.live.spec.ts` (new) | 3/3. Covers Scenario A (no panel, nothing opened, full width, KPIs from the engine); B (ACT-105 in one modal, counts and prerequisite rows from the data, the background does not scroll); C (KPI, sort, scroll and selection kept); D (related record without a second modal, Back, previous/next); E (CL-042 Model tab, full investigation, return with the row selected); F (Ask the Twin names CL-042, Back to the investigation); H (no data the server did not send) |
| `e2e/workspace.live.spec.ts` | 14/14. The seven-role test was rewritten for the new behaviour: no auto-select, 15-row page, modal primary action, the draft drawer in front and the modal back, the coordinator's Model tab highlighting exactly the confirmed elements, full investigation |
| `e2e/askVisual.live.spec.ts`, `e2e/reports.live.spec.ts` | 4/4, 1/1 |
| `e2e/projectIntelligence.spec.ts` (mocked) | 23/23. In one full run under load, the navigation deep-link step was flaky; it passes 2/2 on its own |
| Unit (`projects/project-intelligence/tests`) | 180/180 |

One note on load. When live suites ran while another heavy browser loaded the models on the same dev server, 3 timing-sensitive tests failed: a Phase 5.3 flight cancellation that completed before the mouse press, and two text waits. All passed (18/18) when re-run on a quiet server.

Measured at 1366×768: 7 priority rows are visible without scrolling; the modal is 1065 px wide and fits the viewport with the footer visible. At 1920×1080: 12 rows; the modal is 1200 px wide.

## Known limitations

- **Coordinator view:** the optional inline model on the default coordinator view was not added. The model is one click away in the modal's Model tab, and in the full investigation (Models & Documents with the finding highlighted).
- **Riverside Commercial Building:** its coordinator and modeller items carry no confirmed element references, so their Model tab is hidden. Riverside · VTT has them (CL-042, AF-108) and is used for the model screenshots.
- **Column configuration:** not added; each role's columns are fixed.
- **Hub registers:** they keep their side panel (unchanged).
