# BIM Manager: duplicate information removed, actual model quality and coordination coverage

Project: **Riverside Commercial Building** (`riverside`), compared with **Riverside · VTT-reconciled** (`riverside-vtt`).
Assessment: live date 9 Dec 2026 (Europe/London) and scenario 12 Dec 2026. Nothing committed or deployed. No rule
was approved, no relationship confirmed, no readiness calculation changed, and no ACC document or IFC geometry modified.

Screenshots: `docs/ux-bim-coverage-screenshots/before/` and `docs/ux-bim-coverage-screenshots/after/`
(`node tools/pi-ux-bim-coverage-screenshots.mjs`).

---

## 1. Why every active finding is zero

Riverside's findings are zero because its own registers hold no current evidence. Every model and
coordination finding there was replaced by a later, evidence-based reconciliation that lives in a
different project record.

| Source | What Riverside holds | Why it shows 0 active |
|---|---|---|
| Model audit register | AF-005, AF-007, AF-008 | All three are superseded by the VTT reconciliation of 4 Dec 2026 (see §2). |
| Coordination register | CL-042, CL-043, CL-044, CL-045 | All four are superseded by computed geometric intersections (see §2). |
| Approved validation rules | none | No requirement has been extracted from a BIM specification in this project, so there is nothing to approve and nothing to run. Riverside has 1 processed requirement document; its other candidates are CSV registers (communication matrix etc.), not specifications. |
| Equipment schedules | none | 0 equipment documents and 0 candidates, so there are no equipment gaps to report. |

The real findings exist, but in `riverside-vtt`:
- AF-101..110 (model audit);
- CL-042..047 (computed, not reviewed).

That project points at the **same ACC model versions**: all four models are at V1, with identical versionIds. The
evidence is therefore valid for Riverside's current models, but no Riverside screen showed it. This is why the
earlier "Models validated 4" was wrong: nothing in Riverside validated them.

**What changed (no counts hardcoded; all computed from the APIs):**
- New read-only route `GET /intel/reconciliation/evidence`:
  - returns the reconciliation's checks, coordination pairs and per-model findings;
  - marks each model `current` only when its checked versionId equals the current ACC versionId.
- BIM Quality's cards now read:
  - Available models 4;
  - Validated by approved rules **0**;
  - Requiring validation **4**;
  - Active findings **0**, sub-line "+7 failing reconciled requirement checks";
  - Historical findings 3.
- A notice states: "Model compliance has not been established. No approved validation rules have been executed
  against the current model versions…". It names the reconciliation separately (28 checks against 22 requirements,
  10 failing, 6 manual review; recorded in that dataset, not in this project's register).
- The reconciliation's failing checks are split into **requirement checks** (AF-101..107, from the VTT BIM
  specification PDFs) and **data-quality observations** (AF-108..110, recorded as "Platform data-quality observation
  (not a VTT requirement)"). Only the first kind counts as a failing check.

## 2. Each superseded finding

| Finding | Classification | Evidence | Meaning |
|---|---|---|---|
| AF-005 | **Incorrect original finding** | DQ-ELE-03: 0 of 378 cable carriers lack a system name | The check passes. Not a correction by the designer; the original finding was wrong. |
| AF-007 | **Not verifiable as recorded** | "Removed: cannot be verified"; the ELE model has no penetration elements | No longer applicable, **not resolved**. Still the only Mandatory blocker of ACT-118 (see §6). |
| AF-008 | **Replaced** by AF-110 | DQ-HVAC-02: 31 of 380 insulation coverings lack a thickness | AF-110 is a data-quality observation, not a requirement failure. |
| CL-042..045 | **Replaced** by computed intersections | Exact triangle–triangle intersection of the converted IFC geometry | The replacements are "Computed – unreviewed": not clashes until a person reviews them. |

The History tab shows the classification and the discrepancy, plus a link to the replacement in the VTT project
(`after/05-superseded-AF-00{5,7,8}.png`, `after/04-mandatory-review-cl-042-historical.png`).

## 3. ACT-105 across screens

| Screen | Riverside | Riverside · VTT |
|---|---|---|
| Readiness / investigation | BLOCKED: 7 Mandatory blockers incl. CL-042, CL-043, CL-044 | BLOCKED: 6 blockers + 3 risks (CL-042, CL-043 blockers; CL-044 risk) |
| Coordination register | CL-042..044 **superseded** | CL-042..047 computed, unreviewed |
| BIM Coordination (new) | "Construction is waiting for N mandatory coordination reviews", from the readiness prerequisites | the same, from its own prerequisites |

**Inconsistency (not fixed silently):**
- Riverside readiness still gates ACT-105 on the superseded synthetic records CL-042..044.
- The coordination register already marks them historical.

Both screens now say so: the investigation shows a reconciliation alert (`after/07-act-105-reconciliation.png`), and
BIM Coordination lists the mandatory reviews. Re-basing the gate is a proposed rule change (§6).

## 4. IFC validation capability matrix (what actually exists)

| Capability | Implementation | Source data | Riverside: applicable requirement | Executed on Riverside V1? | Where results appear | Limitations |
|---|---|---|---|---|---|---|
| Property / attribute presence | Requirement rules engine | IFC metadata (ready, 4 models) | none extracted | **No** (no approved rules) | BIM Quality → Validation | Needs extracted and approved rules |
| Classification | Rules engine | IFC metadata | none | No | same | same |
| Naming pattern | Rules engine | IFC metadata | none | No | same | same |
| Uniqueness | Rules engine | IFC metadata | none | No | same | same |
| Units | Rules engine | IFC metadata | none | No | same | same |
| Equipment vs schedule | Equipment Intelligence | Equipment schedules | none (0 documents) | No | Equipment | No schedules in Riverside |
| Schedule vs model | Readiness / delivery | Programme + model | n/a | Readiness only | Readiness | Not an IFC check |
| Geometric intersections | Reconciliation (offline, exact triangle intersection) | Converted GLB of the IFC | VTT coordination requirements | **Yes, on V1** (in `riverside-vtt`) | BIM Coordination coverage table; VTT register | 19,206 candidates → 343 verified, 829 structural, 360 clearance; 6 in register. Not re-run on new versions automatically. |
| Requirement checks from VTT specifications | Reconciliation | VTT BIM specification PDFs | 22 requirements | **Yes, on V1** (in `riverside-vtt`) | BIM Quality notice and Model health | 28 checks, 10 failing (7 requirement + 3 observations), 6 manual |
| Version staleness | Model registry | ACC version ids | n/a | Yes | Model health "State" | Reports, does not validate |

**Coordination coverage on V1:**
- Electrical / HVAC: 4 findings, all verified geometric intersections, unreviewed;
- Electrical / Structural: 1 structural intersection (opening status not verifiable);
- HVAC / Structural: 1 structural intersection (opening status not verifiable).

No pair is ever described as clash-free. Pairs without records are shown as "not assessed".

## 5. Proposed validation plan for Riverside (each step needs a person)

1. Upload or link Riverside's BIM specification documents in ACC and process them into requirement candidates.
   The VTT specifications are the evident source.
2. A BIM Manager reviews and **approves** rules. Nothing is auto-approved.
3. Run the approved rules on the current V1 models. Model health then shows Validated / Findings per model.
4. Decide whether the reconciliation evidence should be **linked** (as now: read-only, clearly labelled) or
   **imported** into Riverside's registers. Importing changes readiness, so it needs approval (§6).
5. Equipment checks need equipment schedules. None exist in Riverside today.
6. Have AF-108..110 reviewed as information-quality observations, unless a project requirement mandates them.

## 6. Business-rule corrections requiring approval (NOT applied)

| # | Proposal | Readiness impact (computed, not applied) |
|---|---|---|
| R1 | Remove or re-base the AF-007 → ACT-118 Mandatory gate (AF-007 cannot be verified; it is not resolved) | ACT-118 BLOCKED → PASSES. Riverside blocked 3 → 2, passed 16 → 17. |
| R2 | Re-base ACT-105's CL-042..044 prerequisites on the computed findings | ACT-105: 7 blockers → 6 blockers + 1 risk, **still BLOCKED** |
| R3 | Count AF-108..110 as data-quality observations, not requirement failures | None on readiness. Display only (already applied in display, not in any register). |

Current Riverside readiness is unchanged: 24 activities, 16 passes, 5 at risk, 3 blocked.

## 7. Confirmed defects fixed vs enhancements

**Defects fixed:**
- Stale assessment-toolbar date after London midnight. My Workspace didn't call `toolbar.update`, so DEL-026 showed
  "Overdue 1 day" against a different date than the rest of the page.
- DEL-026 label. A submitted deliverable past its date now reads "Submitted · acceptance outstanding" instead of
  "Submission overdue". The overdue flag and the counts are unchanged.
- The full Model Health table appeared in both My Workspace and BIM Quality. My Workspace now has a compact strip
  plus "View model health".
- "Models validated" counted models nothing had validated.
- Mandatory coordination reviews were invisible in BIM Coordination.

**Enhancements:**
- My Workspace now has five model-focused cards:
  - models requiring validation;
  - quality findings on current models;
  - coordination reviews needing attention;
  - outstanding model deliverables;
  - model-related blockers.
- My Workspace also shows the project name and BIM-relevant links (Model health, Coordination assessment, Model
  deliverables).
- The coordination coverage table and the supersession classifications are new.

**Also in this round (user requests):**
- Ask the Twin no longer shows information notices in answers: the answer-mode line ("Direct lookup…" or
  "AI-assisted investigation"), the partial-answer note and warning lines.
- The email draft no longer shows the "Proposed from project documents… Check before sending." box. The To field
  stays empty for the user to fill.
- Refreshing the page starts a new Ask the Twin conversation; history is not restored. Navigation within the app
  keeps it.
  - This exposed a race on a first visit: parallel status and new-conversation requests each got a session cookie,
    and the question was then refused with NOT_FOUND.
  - Fixed by making the two calls in sequence.

## 8. Test results (9 Dec 2026)

| Suite | Result |
|---|---|
| Unit (`node --test tests/*.test.mjs`) | 180 pass, 0 fail (DEL label expectation updated to the new wording) |
| Lint (`src`, `server`, `tests`) | clean |
| Mocked e2e (`projectIntelligence.spec.ts`) | 23 passed |
| Live: bimManagerUx (incl. new "Coverage A–L") | 6 passed |
| Live: workspace | 14 of 14 pass: 12 in the full run, then the 2 updated tests (new BIM links and cards) rerun and passed |
| Live: workspaceUx / deliveryUx / overviewUx / pmUx | 3 / 4 / 2 / 4 passed |
| Live: askVisual / reports | 4 / 1 passed |
| Screenshot run | no page errors |
| Build (`vite build`) | built in 27.85 s (chunk-size warnings only) |

Acceptance A–L are covered in `e2e/bimManagerUx.live.spec.ts` › "Coverage A–L". Its values come from the APIs, not
from constants.
