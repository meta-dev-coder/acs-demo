# BIM Manager: UX simplification and investigation experience

This change covers all five BIM Manager menus. Readiness, model quality, coordination validation states, requirement and rule approvals, equipment mappings, pending confirmations and reconciliation items are unchanged. Nothing is approved, confirmed, assigned or sent, and no ACC document or IFC model is modified.

**Projects used.** Each screenshot and test names its project.

| Project | Used for |
|---|---|
| **Riverside Commercial Building** | The recording and the regression reference (scenario 12 Dec 2026, next 6 weeks; readiness 24 / 16 / 5 / 3) |
| **Riverside · VTT-reconciled** | CL-042, the only coordination finding with confirmed IFC references (scenario G) |
| **Harbourview Clinic · requirements** (MOCK ACC test) | Approved rules, failed results and runs (scenarios D and E). Riverside has no requirement rules or runs |
| **Harbourview Clinic · equipment** (MOCK ACC test) | Seven confirmed schedule ↔ IFC matches (scenario L). Riverside has no equipment schedule read |

The MOCK ACC projects are existing, labelled test fixtures. No mapping was created to pass a test.

## 1. What the recording showed, and what the code audit added

**Observed in the recording**

| # | Recording issue (Riverside) | Cause found | Now |
|---|---|---|---|
| R1 | Model Findings: 0 open, 3 superseded; a superseded finding is auto-selected and offers **Request fixing** | The register auto-selected its first row and offered the role's actions whatever the record's currency | Active and historical findings are separate (Active / Superseded / All). Nothing is opened automatically. A superseded record has a historical view with **View evidence** and no correction or escalation action |
| R2 | Coordination: zero open findings, yet superseded records are listed; the whole building is shown with "Model mapping required" | The register ran an integrated viewer for every record | The default screen is a full-width table with an empty state. The viewer appears only in the shared modal, only when confirmed IFC references exist, and only on those elements |
| R3 | Equipment: repeated loading screens; Schedule vs Model shows 0 matches, an empty selector and a large building viewer | See §5 | Cached tabs, no viewer without confirmed matches, and an explanatory empty state |
| R4 | Federated model small, with fixed panels left and right | Fixed 264 px tree and an open floor list; height set by the content | The viewer fills the content area; the tree is collapsible; floors are a compact menu |

**Found in the code audit (not visible in the recording)**

| # | Finding | Kind | Now |
|---|---|---|---|
| A1 | Superseded records were counted as **My priorities** for the BIM Manager (AF-005/007/008), BIM Coordinator (CL-042…045) and BIM Modeller (AF-…) on Riverside | Confirmed defect | My Workspace lists active work only, for every role. "N superseded records not listed · View historical records" keeps them reachable |
| A2 | "Model quality by model" showed a **green tick** for a model with no recorded finding, although no approved rule had checked it | Confirmed defect | **Model health** shows the state from actual evidence: *Not validated*, *Validated and passed*, *Findings outstanding*, *Partially validated*, *Insufficient evidence* or *Stale validation results* |
| A3 | `/intel/requirements/results` re-parsed every model's whole `metadata.json` on each call to read three header fields: 2.8–3.1 s per request on Riverside | Confirmed performance defect | The header is parsed once per file version (keyed by modification time): 8 ms afterwards |
| A4 | Equipment `/register` re-read and re-matched all IFC elements (about 65,000) and `/comparison` rebuilt the IFC property configuration on every request, even with no schedule | Confirmed performance defect | See §5 |
| A5 | Models & Documents destroyed and re-mounted Equipment on every tab switch | Confirmed performance defect | Documents and Equipment stay mounted; only the Federated Model re-attaches the shared viewer |
| A6 | With the model tree collapsed, the 3D stage fell into the zero-width first grid column | Latent layout defect | Fixed: the stage is pinned to its column |
| A7 | Inside BIM Quality, the Requirements, Rules, Results and History tabs each showed a second, hidden tab bar of the same screen | Navigation redundancy | Three primary tabs, with a compact secondary switcher for the two grouped tabs |
| A8 | A link to `section=models&tab=equipment` added a temporary sixth sidebar item | Navigation defect | The owning item (Models & Documents) is highlighted instead; no extra menu |

### Inconsistencies reported for review (not changed)

1. **Superseded records that are still mandatory readiness blockers (Riverside).**
   - The records:

     | Superseded record | Still a mandatory blocker of |
     |---|---|
     | AF-007 | ACT-118 |
     | CL-042, CL-043, CL-044 | ACT-105 |

   - *Existing behaviour:* the readiness engine still counts them as blocking prerequisites.
   - *Source records:*
     - `07_Model_Audit_Register.xlsx` (AF-007) and the coordination register (CL-04x);
     - the currency notes ("Removed: cannot be verified"; "Replaced by a computed finding between actual elements").
   - *Expected:* a superseded record should not block on its own; the current evidence should.
   - *Proposed correction:* an authorised user removes the prerequisite link, or re-bases it on the replacement finding, through the existing prerequisite process.
   - *Potential impact:* ACT-105 and ACT-118 may be shown as blocked partly on non-current evidence. The modal says this as "Inconsistency reported for review", and the table shows "Still linked to ACT-118 (review)". Readiness was **not** changed.
2. **The replacement of CL-042 is described in text only.** The supersession note names the replacing computed finding (two GlobalIds), but no work item in Riverside carries it. The modal says "No replacement finding is recorded as a work item in this project" rather than linking a guess.
3. **DEL-026 is "Submitted" without a submission record.** The delivery state is *submitted*, but there is no submission date, revision or review record. The acceptance tab says so and does not infer a submission.
4. **The equipment denominator: 70 vs 71.** The Riverside · VTT figure ("electrical input power stated for 0 of 71 devices") comes from Project Knowledge's reading of the HVAC device schedule PDF, not from the equipment store. It is unchanged and not reconciled. Information Gaps uses the denominators of the approved equipment rules and says that differing document totals are not reconciled automatically.
5. **The KPI "Overdue" definition** (from the Information Delivery report) still applies to Model Deliverables: it counts open deliverables past their submission date in any lifecycle state.

## 2. Components reused

- **The shared investigation modal** (`src/ui/investigationModal.js`), for:
  - coordination and model findings, historical records and model deliverables (through `workspace.js`);
  - requirements, rules, validation results and runs (`requirements.js`);
  - equipment and information-gap groups (`equipment.js`);
  - documents (`models.js`).

  It is one framework, one instance at a time, with internal Back.
- **Workspace registers.** `model-quality`, `coordination` and `issue-resolution` now use the full-width table and modal already used by My Workspace and the delivery registers. They read the same `/intel/workspace` projections.
- **Information Delivery.** The shared deliverable modal, `deliveryDims.js` (lifecycle / health / impact) and the Delivery Status register, with a model-first default filter for the BIM Manager.
- **Viewer.**
  - Shared viewer and viewer panel: `setLayers` for distinct colours, `layerReport`/`highlightCount` for exactness, `boxOf` + `flyToBox` for camera focus, `setSection`, `setIsolate`.
  - Nothing new in the viewer itself.
- **Rule editor and actions.** The existing rule editor (unchanged permissions, review and approval), the Phase 5.4 draft editor (the `correction` / `submission` / `review_reminder` types) and the hub Generate report (BIM Quality, BIM Coordination and Information Delivery templates).
- **Equipment.**
  - The existing equipment engine, matching and comparison: the same tolerances, nothing invented.
  - The existing Mapping & Sources editor, moved behind a contextual action, with its permission checks unchanged.

## 3. Before and after, by menu

Screenshots: `docs/ux-bim-manager-screenshots/before/` and `after/` (24 views each, plus 1920×1080 and 1366×768 checks).

**My Workspace**

| Before | After |
|---|---|
| KPIs: manual reviews, models with findings | Cards: open model quality findings, corrections outstanding, coordination findings needing attention (opens BIM Coordination), outstanding model deliverables, model-related blockers of upcoming work |
| Green "no open findings" per model | **Model health**: version, validation coverage, quality findings, coordination, acceptance, state |
| Superseded audit findings among the priorities | Active work only. The table adds model, responsible, due date and project impact. Historical records are one click away |

**BIM Quality**

| Before | After |
|---|---|
| Five tabs plus a hidden inner tab bar | **Findings · Requirements & Rules · Validation**, each with a compact switcher; old `sub=` links keep working |
| Model Findings with an auto-selected side panel | Full-width table: ID and title, model, level, finding type, state, responsible, impact. Active / Superseded / All |
| Empty findings not explained | "No active recorded findings in the current assessment scope." plus "zero findings does not establish compliance" |
| Requirements in a narrow table with a drawer | Full-width register: ID, requirement, source, discipline / model, category, validation method, rule, **approval** ("AI-extracted · not approved", "Extracted · not reviewed"). Five filters and method cards (automatic / configurable / awaiting clarification / manual / unsupported). The modal shows the original text, document version and location, applicable models, linked rules and the review controls (with rights) |
| Rule Library as a list with an editor beside it | Full-width table: rule, linked requirement, applies to, method, version (plus superseded versions), approval state (Draft / Requires clarification / Approved / Superseded), last execution. The editor opens on request in the modal |
| Validation Results with KPIs mixing rules and elements, and a permanent viewer | Five rule cards with one denominator ("of 6 approved rules"); elements are stated apart ("8 failed elements"). Stale is shown when the engine or a newer model version says so. The modal shows what was checked, expected vs actual, why, affected elements (model · version · GlobalId), the source requirement and the next action. **Show in model** loads the viewer only then: failed elements red, insufficient amber, exact GlobalIds |
| Run History in a dense table | An audit table, with "Change from previous" kept. A run opens in a labelled **historical** context with its own element results |

**BIM Coordination**

| Before | After |
|---|---|
| Table plus a permanent whole-building viewer | Full-width table: disciplines, level, review state, responsible, impact. Active / Superseded / All. Empty state: "No active coordination findings… does not mean the federated model is clash-free" |
| — | **Without confirmed references:** no viewer and nothing highlighted; "Affected elements cannot be located because confirmed IFC references are unavailable" (Review mapping only with rights) |
| — | **With confirmed references (VTT CL-042):** opens on the model view, with a concise summary beside it. Each model's elements in its own colour, with a legend. The camera frames the elements, with a cut just above them. Fly to, fit selected, isolate, restore visibility, reset camera, properties |
| Issue Resolution with a viewer | A register by **resolution stage** derived from the recorded review state (Identified → Reviewed → Assigned → Corrected → Verified, only the states recorded). Phase 4 assignment, correction and closure are not built; the existing notice says so |

**Information Delivery**
- Model Deliverables (the default) keeps lifecycle, health and impact separate.
- **Acceptance evidence** tab:
  - required vs actual submission;
  - the current model in ACC ("a file in ACC is not an acceptance");
  - validation by approved rules;
  - active coordination findings;
  - formal acceptance and construction activities;
  - "Acceptance requirements have not been fully established from available project evidence."
- The primary draft follows the state:
  - DEL-025 *Expected* → Draft submission request;
  - DEL-026 *Submitted* → Draft review reminder;
  - plus View model quality, View coordination findings and Draft correction request.
- Delivery Status starts on model deliverables, with **Show all deliverables**.

**Models & Documents**
- **Federated model:**
  - the viewer fills the content area (704 px of the 900 px window, no page scroll);
  - the tree is collapsible (collapsed by default, remembered); the floor menu is closed by default;
  - the model is fitted on load and on resize until the user moves the camera.
  - A note explains that floors match across models only by equal IFC elevation, and that proposed aliases are not applied.
- **Documents:**
  - Columns: document, discipline, file type, version, last modified, source, processing, related records.
  - Processing states: parsed · indexed, parsed · text only, pending, failed, model, available in ACC (not read), unsupported.
  - The modal has Overview, Versions (read from ACC on request), Related records and Source evidence; previews only for supported formats.
- **Equipment:**
  - Equipment Register, Information Gaps and Schedule vs Model; Mapping & Sources is a contextual action (still `?eqtab=sources`).
  - The register has five filters and opens the modal; no viewer is loaded.
  - Information Gaps is grouped by missing parameter: applicable, populated, missing, actual zero, N/A, unavailable (TBC), conflicting. Example: "Electrical input power: 2 of 3 populated". Other groupings: by type, schedule or responsible role. A group opens its equipment, who provides the information, who needs it and validated work links.
  - Schedule vs Model shows the table first, the viewer only on **Show in model**, and an empty state without a selector or viewer when nothing is confirmed.

## 4. State, navigation, Ask the Twin, reports

- **State kept.** Closing a modal keeps filters, sort, page and scroll. Full investigations and cross-screen links use the existing return chip, and the record is re-selected on return.
- **Return chip fix.** A register mounted on the way (Model Findings, opened from DEL-025's acceptance evidence) used to clear another screen's return point. Only the screen a return point belongs to takes it now.
- **One modal.** A related record replaces the content, with Back; drafts open in front with the modal set aside.
- **Ask the Twin.**
  - It receives the screen context through the URL: project, role, section and tab, `item`, `hist`, `eq` and the assessment.
  - "Ask the Twin about this" closes the modal, asks about the record ("Why is AF-007 superseded, and what is the current evidence?") and offers "Back to AF-007".
  - Only deterministic direct-lookup answers were tested; live AI is still unavailable.
- **Reports.** The hub Generate report (BIM Quality: bim-quality, model-acceptance, requirement-compliance, model-corrections, element-validation; BIM Coordination; Information Delivery) is unchanged and respects scope and permissions. The equipment-completeness and schedule-vs-model templates belong to the Engineering hub and were not added to Models & Documents.

## 5. Equipment performance: root cause and measurements

Method: `tools/pi-equipment-perf.mjs`, a real browser on the dev server. Each run is a first load, then seven switches (gaps, compare, register, gaps, compare, register, compare), then Federated model → Equipment. Raw JSON is in `docs/ux-bim-manager-screenshots/perf/`.

**Root causes (measured)**
1. **Client:**
   - every switch replaced the tab with a full loading state and re-fetched both `/documents` and the tab's endpoint;
   - no result was kept;
   - leaving Equipment for the Federated model destroyed it.
2. **Client:** Schedule vs Model mounted the shared 3D viewer even with zero confirmed matches. On Riverside that started downloading the federated model: 4 MB, 16 MB, 56 MB and 61 MB `.glb` files during the switches.
3. **Server:** `/register` ran the matcher over every IFC element and its metadata, even with no schedule record. `/comparison` rebuilt the IFC property configuration on every call. Nothing was kept between requests.

**Fixes**
- **Server: results kept under a signature of their sources.** The signature covers:
  - schedule versions and mappings;
  - match, link, comparison and mapping decisions;
  - settings;
  - IFC model versions;
  - the permission scope.

  A new version or decision changes the signature, so a result is never reused after its sources change.
- **Server: less work when there is nothing to do.**
  - No approved schedule record → no IFC read.
  - The comparison configuration is computed only when Mapping & Sources asks for it (`?config=1`) or when there is something to compare.
- **Client: project-scoped cache.**
  - Keyed by project, permission scope and path.
  - Cached results are shown at once with no request.
  - After a minute, cached results show at once and refresh in the background, with a small "Refreshing…" indicator.
  - Any change made in Mapping & Sources clears the cache.
  - Failures show Retry; responses for an earlier tab or project are ignored.
  - A skeleton appears only on a first load.
- **Client: less mounting.**
  - The viewer appears only on request.
  - Documents and Equipment stay mounted while another tab is shown.

| Measure (dev server) | Before | After |
|---|---|---|
| Riverside, previously loaded tab switch | 0.5–2.3 s · full loading state every time · 1–4 requests · viewer mounted on Compare · 4–61 MB model downloads | **≈100 ms · no request · no loading state · no viewer** |
| Harbourview equipment, previously loaded tab switch | 0.14–0.30 s · 2 requests each · loading state · 2 viewers mounted on Compare | **≈100–160 ms · no request · no loading state · no viewer** |
| Federated model → Equipment | 1.1–1.3 s (Riverside), 2 requests | Equipment: no request (Harbourview 260 ms). The only request seen is the Federated model's own model file still loading |
| Server `/register`, Riverside (repeat) | 1.4–1.5 s | 8–15 ms |
| Server `/comparison`, Riverside (repeat) | 0.5–1.8 s | 6–27 ms (configuration only on request: 4.3 s once, then 27 ms) |
| Server `/intel/requirements/results`, Riverside (repeat) | 2.8–3.1 s | 8 ms (2.8 s once per metadata file version) |

The about-300 ms target for previously loaded tabs is met in these measurements. The first load after a server restart is still bound by reading the converted model files (1–14 s, once per process); that is outside the equipment code.

## 6. Tests

| Suite | Result |
|---|---|
| `e2e/bimManagerUx.live.spec.ts` (new) | 5/5. See the scenario list below |
| `e2e/workspace.live.spec.ts` | Updated for the new layouts; the intent of every check is kept: requirement methods, the rule in the modal, exact failed GlobalIds highlighted, the equipment profile in the modal, the comparison viewer on request, "Mismatch". Results are in §6a |
| Other live suites (workspaceUx, deliveryUx, overviewUx, askVisual, reports) | §6a |
| Mocked e2e | The documents test is now the searchable register with the modal; BIM Quality tabs are three primary tabs plus the switcher; deep link `sub=history` |
| Unit | `tests/navigation.test.mjs`: the new tab labels |

Scenarios covered by the new spec:
- **A:** no superseded record among the priorities, counts from the API, model health never "passed" without rules.
- **B:** the active-findings empty state, and the historical count.
- **C:** the superseded modal: documented reason, View evidence, no request, fix, escalate or assign, and the ACT inconsistency.
- **D:** requirement provenance and approval, rule states.
- **E:** rule cards sum to the approved rules, the failed result modal, element count, exact highlight, the historical run.
- **F:** no viewer without references.
- **G:** VTT CL-042, layers = confirmed references, one legend entry per model, isolate and restore, layers released on close.
- **H:** DEL-025 and DEL-026 dimensions and drafts, acceptance evidence, model-first Delivery Status.
- **M:** DEL-025 → model quality → return with the record selected, one modal.
- **I:** the viewer fills the view without page scroll, floor menu closed.
- **J:** no equipment request when switching cached tabs, each under 1.5 s.
- **K:** no selector or viewer without matches.
- **L:** one option per confirmed match, exact elements.
- **N:** no cross-project content in the UI or the API.

### 6a. Regression run (quiet server)

| Suite | Result |
|---|---|
| Unit (`projects/project-intelligence/tests`) | 180/180 |
| Lint (src, server, new tools) | clean |
| Mocked e2e | 23/23 |
| Live: bimManagerUx (new) | 5/5 |
| Live: workspace | 14/14 |
| Live: workspaceUx · deliveryUx · overviewUx · askVisual · reports | 3/3 · 4/4 · 2/2 · 4/4 · 1/1 |
| `npm run build` | passes |

## 7. Known limitations and open decisions

- **Permissions.** The dev server runs without `PI_ADMIN_KEY`, so every local session has rights. Read-only behaviour was checked through the server's existing checks, which are unchanged; the client never widens them. The equipment cache key includes the session's permission scope.
- **Riverside has no approved rules or equipment schedules.** Model health is honestly "Not validated", and Equipment shows empty states. Populated screens use the labelled Harbourview test projects.
- **Issue Resolution.** Stages are a presentation of the existing review states; Phase 4 closed-loop actions are not built.
- **Floors.** The Federated model explains how floors are matched; it does not show a per-floor confirmed / proposed badge, because the viewer's floor menu lists each model's own storeys.
- **Documents.** "Related records" is the number of facts extracted from the document; the records themselves are in Project Knowledge.
- **Model health coordination counts.** Active coordination findings are matched to a model by discipline name (e.g. "Electrical / HVAC").
- **Ask the Twin.** Only deterministic direct-lookup answers were tested; the selected equipment and model are passed through the URL, not as a structured result-set reference.
- **Decisions needed:**
  1. the four superseded mandatory prerequisites (§1);
  2. whether "Overdue" should be split (Information Delivery report);
  3. whether the replacement of CL-042 should become its own Riverside work item.

## 8. Follow-up changes (8 Dec, after review)

| Request | Done |
|---|---|
| Every table with details on the right should open the record in a popup, as My Workspace does | **Every work register** now uses the full-width table and the shared investigation modal, with a View action and nothing opened automatically. The registers are Issues & Risks, Information Exchanges, Design Inputs, Submissions & Reviews, Acknowledgements, Modelling Tasks and Model Corrections, besides the BIM and delivery registers. A link that opens a register with `item=` (e.g. "full investigation") opens that record once. The Activity Investigation and the Project Knowledge organisation browser are investigation screens, not table + side panel, and are unchanged |
| The application often hangs for a few seconds when changing menu | **Root cause measured** (`tools/pi-nav-perf.mjs`, CPU profile): the shared 3D viewer kept **rendering the whole federated model off-screen at about 55 frames a second while parked**, on every screen without a model. A return to a model screen then waited for the GPU inside Cesium's `configureCanvasSize`: 4.6–5.6 s per return. Two server routes also blocked the single Node process: `/intel/requirements/results` (2.8–3.1 s) and the Equipment routes (up to 1.5 s), both fixed earlier (§1 A3, §5). **Fix:** the viewer's render loop stops while it is parked and resumes when a screen attaches it; the models stay loaded. **Measured, 7 roles, 50 navigations:** mean 239 ms until usable, mean 34 ms main-thread blocking, worst 573 ms / 346 ms. Before: up to 6.0 s / 5.5 s |
| Connect to ACC like Seagirt, with no sign-in in the front end | Project Intelligence now has its own Autodesk instance in **app access** (two-legged, `APS_AUTH_MODE=app`) by default, as Seagirt runs on EC2. Seagirt's own sign-in mode is unchanged. A dev server started without `APS_AUTH_MODE` now reports this project as "connected (app access)" while `/api/aps/status` still reports user mode for Seagirt. `PI_APS_AUTH_MODE=user` restores per-user sign-in. The app's client id must remain a Custom Integration of the ACC account |
| Remove the project dropdown; remove "Demo data"; remove "data from 4 Dec" | The header shows only "ACC connected" (the last read time stays in its tooltip). There is no project selector or demo tag. The project is taken from the link (`?project=`), so the switching code is kept for later |
| Project Manager, My Workspace: remove "Project Manager · 7 project roles · suggested mapping · Map roles" | Removed from My Workspace **for every role**, since it is the same component. The role is chosen in the header. Discipline roles keep their discipline selector, and the related-screen links stay. Role mapping remains in Administration › Data & Mapping |

Note: a report snapshot taken while the viewer is parked draws one frame itself, so the stopped render loop cannot block a capture.
