# Phase 3.1: role-based workspaces and navigation refinement

**Status:** complete and waiting for review. Nothing is committed or deployed.

**Not done, by instruction:**
- No pending validation was confirmed.
- No ACC document or VTT model was modified.
- No email was sent.
- Readiness calculations were not changed.

**Projects used:**
- Riverside · VTT-reconciled is the actual-data project. It was used read-only.
- Riverside Commercial Building is the synthetic project the user's screenshots came from.
- The isolated test projects ran the API tests.

## 1. What changed

| Area | Change |
|---|---|
| Navigation | One central configuration of **entries** (`src/model/navigation.js`). Each entry has a stable route, label, icon, the screen it opens, a default tab/view or work register, default filters and a permission. Several labels open the same screen: Construction Readiness → look-ahead, Document Register → Models & Documents › Documents, Equipment Intelligence → Models & Documents › Equipment. Each role's menus and order follow the brief; supporting entries sit under a collapsed **More**. Older deep links still work (`section=intelligence` → Construction Readiness). Report entries (Weekly, Coordination, Document Reports) are Phase 5: they are configured but never shown as empty screens, and a link to one opens My Workspace with "not available yet (Phase 5)". |
| Header | SuperDNA + Project Intelligence; the **active project and a project selector**; a **Demo/Test data** chip (disclosure in its tooltip); an **ACC chip** that separates "can be reached now" from "data last read" (`ACC connected · data from 4 Dec`, `ACC disconnected · cached 4 Dec`; tooltip: "not updated live"); a Role preview badge; the role; a profile button that opens Personal settings. The ACC and demo chips are no longer repeated inside My Workspace. |
| Assessment | "Live" is renamed **Current date** ("the project's local date today; ACC data is still the last synced copy"). The assessment date, the period, the last successful sync and cached data are labelled separately. |
| My Workspace | One shared view laid out per role (section 2). The selected item answers **Problem / Why it matters / Responsible / When / Next action**, with **one primary action**. Empty fields are left out. "Contact not established" appears only where a message would need a recipient. Dependencies, reasons, evidence and original text are in tabs. Lists show 9 items with "Show more" (no nested scrolling). |
| New register screens | Issues & Risks, BIM Coordination, Issue Resolution, Model Quality, Information Exchanges, Design Inputs, Submissions & Reviews, My Modelling Tasks, Model Corrections. They are the same view in "register" mode over the same projection, each with its own KPIs and columns. |
| Model interaction | For the BIM Coordinator (workspace, BIM Coordination, Issue Resolution) and the BIM Modeller (workspace, My Modelling Tasks, Model Corrections), the federated viewer is **integrated** in the selected item and kept across selections. Available: highlight confirmed elements (from the existing `/intel/highlight` or the record's GlobalIds), Fly to, Isolate, Restore context, Properties (IFC property sets of the picked element), Open in Models. When a record has no element references, a panel says so and nothing is highlighted. |
| Role mapping | **Data & Mapping › Role mapping** shows, per perspective: Confirmed (by an authorised person, with history: who, when, why), Suggested (role-name match), or Unmapped. Only roles named in the project's documents and registers can be chosen. It shows "authenticated user: not identified (app access)" separately from the demonstration perspective. The workspace header shows the mapping state; an unmapped perspective shows "Role perspective — not mapped" and a notice that the list is the project-wide workflow, not assigned work. |
| Administration | Shown only with server-reported configuration rights. **Role preview** (Personal settings) hides Administration to show the end-user experience and changes no server permission. Personal settings stay available to everyone. |
| Drafts | Two new types, `submission` (submission reminder) and `acknowledgement`. A deliverable that was never submitted gets a submission reminder, never a resubmission request. |

## 2. The seven workspaces

| Role | Layout | KPIs (Riverside · VTT, 12 Dec, 6 weeks) |
|---|---|---|
| Project Manager | Readiness distribution bar with a link to the look-ahead; critical-activity table (start, readiness, outstanding prerequisites, responsible package manager); the selected activity shows blocking conditions (release condition, owner, recovery date or "none committed"), potential impact on successors, responsible parties | Upcoming 25 · Needing intervention 12 · Blocked 4 · At risk 6 · Insufficient evidence 2 |
| BIM Manager | Model quality by model (from the project's loaded models, not a fixed list); findings and model deliveries; a never-submitted model gets "Draft submission reminder", a finding gets "Draft correction request" | Open findings 10 · Corrections requested 5 · Manual reviews 0 · Models with findings 4 · Outstanding model deliveries 2 |
| Information Manager | Delivery timeline (next items against the assessment date); exchange table (provider, date, status, dependency validation) | Outstanding 17 · Overdue 15 · Pending exchanges 4 · Insufficient evidence 10 · Governance items 5 |
| BIM Coordinator | Issue list plus the integrated model; review state shown separately from geometry | Open 6 · Awaiting review 6 · Confirmed unresolved 0 · Linked to upcoming 6 · Awaiting verification 0 |
| Document Controller | Delivery timeline plus a document workflow table (reference, responsible, review/submission date, workflow status); actions are a submission, review or acknowledgement reminder depending on the state | Awaiting review 4 · Overdue reviews 0 · Outstanding submissions 1 · Acknowledgements missing 2 · Returned 0 |
| Design Engineer (discipline) | Inputs, gaps, reviews and coordination needing an engineering decision; DI-001 stays "awaiting confirmation"; Equipment Intelligence is one click away | Mine 10 · Waiting for 1 · Overdue inputs 3 · Deliverables waiting 2 · Reviews 3 |
| BIM Modeller (discipline) | Task and correction queue plus the integrated model; correction shows expected/found values and the requirement; unassigned findings are not made the modeller's | Assigned 4 · Corrections 3 · Waiting for information 2 · Unassigned 0 · Ready 2 |

Full role responses for both projects, register KPIs and queue counts are in `phase3.1-evidence/role-workspaces.json`.

## 3. Inconsistencies investigated and corrected

**Coordination status (§13).**
- **Cause:** the Phase 3 KPI "Verified unresolved clashes" matched `/verified/i`, which also matches "Synthetic – **un**verified". The synthetic project's four unverified issues were therefore counted as verified.
- **Second source of confusion:** Riverside · VTT records carry `findingCategory: "Verified geometric intersection"`, which describes the geometry check, next to `evidenceStatus: "Computed – unreviewed"`.
- **Correction:** `coordinationState()` keeps **geometry** (computed intersection, geometry verified, not computed, imported) apart from **review**. The review states are:
  - unreviewed;
  - confirmed actionable clash;
  - intentional;
  - correction requested;
  - awaiting verification;
  - verified resolved.

  "Open" alone is never taken as reviewed, and "unverified" is never "verified".
- KPIs, list labels, the selected item and the registers all use this one function plus one display label per item (`displayOf`).

**Blocker terminology (§14).**
- CL-042 and CL-043 gate ACT-105 as **Mandatory** with the release condition "Computed intersection reviewed and resolved" (mapping VMAP-009/010, simulated workflow). CL-044 and CL-046 are Advisory.
- The block is therefore the outstanding **mandatory review**, which the project's (simulated) governance supports. It is not a confirmed physical clash.
- These items now read **"Blocked — review outstanding"**, and the reason reads "mandatory coordination review outstanding for ACT-105 …; the intersection is not confirmed as a physical clash".
- Readiness is unchanged: ACT-105 stays BLOCKED, which the release condition supports.

**Dates and "overdue" (§15).**
- **Cause:** the Project Manager relevance text was hard-coded as "overdue mandatory prerequisite of an upcoming activity" for every prerequisite.
- **What the data says:** PO-101 (distribution panels) is required on site 15 Dec with forecast delivery 18 Dec. It is **forecast late, not overdue**.
- **Correction:**
  - relevance comes from the dates ("mandatory prerequisite …, not met" / "overdue prerequisite …");
  - a "forecast delivery … is after the required-on-site date" reason and a **Forecast late** label;
  - every date carries its meaning (Submission due, Review due, Required by, Required on site, Target resolution, Correction due, Starts);
  - site need and recovery dates are shown separately;
  - overdue durations come from the applicable date and the one assessment date.

**Titles (§15).**
- Deliverables not yet accepted no longer claim acceptance: "Level 2 electrical model (accepted delivery)" → **"Level 2 electrical model — acceptance required"**, and "…, accepted for installation" likewise. The register text is kept under Evidence ("Register title").
- Long raw IFC names are not used as titles ("Hard clash · Electrical × HVAC · Level_02"); the names stay in the details.

**Current and historical evidence (§16).**
- The synthetic project's records were later reconciled against the actual VTT data. The fixture now declares this (`reconciledBy: 'vtt'`).
- Each record shows its outcome:
  - **superseded:** the reconciliation removed, replaced or merged it;
  - **unverified;**
  - **synthetic** or **simulated workflow;**
  - **current (computed).**
- Superseded records stay visible but greyed, last in the list, out of the KPIs, and without draft actions. Model Quality counts them separately.
- **AF-005 ("System classification missing on Level 2 cable trays", requirement BIMREQ-CLS-04):** the reconciliation removed it because "all Level_02 cable carriers carry a system name" (check DQ-ELE-03, 0 of 378 without `FI_Sijainti`). That check tests the **system name** property, not a formal **classification**. The equivalence has not been established, so the workspace shows it as superseded with the caveat "the later check may test a different property than the original requirement". It is unresolved (§5).
- **DI-001, 70 vs 71:** the design input register (Phase 2.2) says electrical input power is stated for "0 of 71 devices"; the Phase 2.5.2 generic re-verification counted 70 applicable records. Both values are preserved:
  - the register text in the workspace evidence;
  - the 70 in `phase2.5.2-evidence`.

  The applicability difference is not resolved (§5).

## 4. Evidence-backed correction proposals (for approval, not applied)

1. **Synthetic Riverside, ACT-105:** three of its seven blockers (CL-042, CL-043, CL-044) are synthetic issues that the reconciliation replaced with computed findings. **Proposal:** treat the synthetic project as a historical demonstration baseline, use Riverside · VTT for current evidence, or remap ACT-105's coordination prerequisites to the computed findings.
2. **Synthetic Riverside, ACT-118:** BLOCKED solely by AF-007 ("Level 4 penetrations have no fire-rating property"). The reconciliation found it cannot be checked: the ELE model has no penetration elements, and the record was removed. **Proposal:** an authorised reviewer decides whether ACT-118 stays blocked (the requirement still applies but cannot be evidenced) or the link is removed.
3. **Riverside · VTT, CL-042/043 gates:** the Mandatory gate and release condition are simulated workflow data. **Proposal:** confirm them against the project's coordination procedure before the demo relies on "Blocked — review outstanding".

## 5. Unresolved evidence discrepancies

- **AF-005:** is `FI_Sijainti` (system name) an acceptable evidence of BIMREQ-CLS-04 (system classification)? It needs the requirement owner's decision.
- **DI-001:** 70 vs 71 applicable devices. One device differs in applicability between the register derivation and the generic extraction. It needs the 71st device identified against the schedule.

## 6. Reused, not duplicated

**Reused:**
- the readiness engine and assessment (not recomputed);
- the knowledge service (`resolveRecord`, `traverse`, `queueOf`, `draft`);
- equipment gaps; `highlightFor`;
- the federated viewer panel;
- the assessment toolbar; the draft editor;
- Models & Documents, Information Delivery, Project Knowledge, Requirement Intelligence and Equipment Intelligence, opened through entries with default tabs and filters.

**Design Deliverables** is Information Delivery with the role's discipline applied as the shared assessment filter, matched to the project's own value (Mechanical ↔ HVAC).

**New:**
- the navigation configuration;
- the register mode of the workspace;
- `coordinationState` / `displayOf` / `currencyOf`;
- the role-mapping API (`GET`/`PUT /intel/workspace/personas`, the PUT needs configuration rights);
- `roleMapping.js`;
- the header.

## 7. Remaining limitations

- **Issue Resolution:** reads the coordination register. Assignment, correction, verification and closure are Phase 4 and are not simulated; a banner says so.
- **Reports** (Weekly, Coordination, Document Reports): Phase 5, not shown.
- **Signed-in Autodesk permission audit:** not done (app access, no user identity). This remains a **production deployment blocker**. Role mapping is a project configuration, not an identity binding.
- **Design Deliverables discipline filter:** the shared assessment filter, so it stays set when the user moves to Information Delivery (visible in its filter bar).
- **Properties:** shows the property sets of the element picked in the viewer, not a guaranteed list of every affected element.
- **Contacts:** simulated in both Riverside projects (labelled).
- **Pre-existing:** the I-595 `roadStructureData` unit test; I-595's request to its CloudFront status file returns 403 on the dev server; `/favicon.ico` 404.

## 8. Tests and build

| Suite | Result |
|---|---|
| Project Intelligence unit tests | 140 / 140 (28 in `workspace` + `navigation`, 13 of them new or rewritten for 3.1: status classifier, blocker wording, dates, titles, evidence currency, registers, role-mapping API incl. rights/invented roles/isolation, central navigation, role preview, unavailable entries, discipline matching) |
| Repository unit tests | 3353 / 3354 (the existing I-595 failure) |
| Mocked e2e | 18 / 18 (menus of all seven roles, header and project selector, Phase 5 entries not shown, administration redirects, Document Register default tab, role switch, More, direct links) |
| Live e2e | 14 / 14 (seven workspaces from one projection, one primary action, KPI filters, KPI/status consistency, DI-001 awaiting confirmation, draft never sent, Equipment Intelligence navigation, integrated model highlights exactly the confirmed elements, registers, Phase 4 notice, readiness baseline 25/13/6/4/2) |
| Lint | 0 problems |
| Build | passes (50 s) |
| Agnosticism audit | 30 / 4 / 3 / 5, unchanged |
| Validation queue (Riverside · VTT) | 14 AI suggestions · 16 memberships · 5 aliases · 2 inferred: unchanged, nothing confirmed |

**Screenshots** (`phase3.1-screenshots/`, `tools/pi-phase3.1-screenshots.mjs`):
- 01–07: the seven workspaces at 1440 and 1920 (coordinator and modeller with the model loaded);
- 08: Equipment Intelligence;
- 09a/b: Document Register, Submissions & Reviews;
- 10: Model Quality;
- 11: Information Exchanges;
- 12: Role mapping;
- 13a–d: Administration with rights, role preview, a real non-administrator session, an admin URL redirected;
- 14–18: Issue Resolution, Design Inputs, Model Corrections, Issues & Risks, Design Deliverables (filtered);
- 19–22: synthetic project corrections (forecast late, superseded findings, AF-005 evidence, acceptance title);
- 23: Personal settings;
- 24–25: I-595 and Seagirt load.
